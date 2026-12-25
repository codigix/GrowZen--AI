"""Tables in articles and the final review: Markdown and pasted tables become semantic tables, each website draws them its own way, and only the reviewed version is published (no network: websites are fakes)."""
import json
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from bs4 import BeautifulSoup

from app.db import SessionLocal
from app.models import Article, ReactSiteConnection, ScheduledPost, SiteIntegration
from app.services import article_schedule as asch, articles as svc, blog_tables as bt, crypto, elementor_layout as el, final_review as fr, react_site as rs, site_preview as sp, site_publish


def grid(html, n=0):
    t = BeautifulSoup(html, "html.parser").find_all("table")[n]
    return [[c.decode_contents().replace("<br/>", "<br>") for c in r.find_all(["th", "td"])] for r in t.find_all("tr")]


MD = "| Feature | Basic | Pro |\n|---|:---:|--:|\n| **Users** | 5 | 50 |\n| Support |  | [Chat](https://x.example/chat) |"


@pytest.mark.parametrize("body", [MD, "<p>" + MD.replace("\n", "<br>") + "</p>", "".join(f"<p>{x}</p>" for x in MD.split("\n"))])
def test_a_markdown_table_becomes_a_semantic_table_however_it_was_saved(body):
    out = svc.sanitize_html(f"<p>Before.</p>\n{body}\n<p>After.</p>")
    assert grid(out) == [["Feature", "Basic", "Pro"], ["<strong>Users</strong>", "5", "50"], ["Support", "", '<a href="https://x.example/chat">Chat</a>']]
    s = BeautifulSoup(out, "html.parser")
    assert len(s.select("thead th")) == 3 and len(s.select("tbody tr")) == 2 and "|" not in s.get_text()
    assert s.get_text().index("Before.") < s.get_text().index("Feature") < s.get_text().index("After.")
    assert [c.get("align") for c in s.select("thead th")] == [None, "center", "right"] and svc.sanitize_html(out) == out


def test_any_size_long_text_and_several_tables_keep_every_value():
    wide = "| " + " | ".join(f"H{i}" for i in range(12)) + " |\n|" + "---|" * 12 + "\n" + "\n".join("| " + " | ".join(f"r{r}c{i}" for i in range(12)) + " |" for r in range(40))
    out = svc.sanitize_html(f"{wide}\n\n<p>Between.</p>\n\nA | B\n--- | ---\n{'long words ' * 80} | x \\| y")
    assert len(grid(out)) == 41 and grid(out)[40] == [f"r39c{i}" for i in range(12)]
    assert grid(out, 1) == [["A", "B"], [("long words " * 80).strip(), "x | y"]]


def test_a_table_an_older_version_flattened_is_rebuilt_and_plain_text_with_a_pipe_is_not_touched():
    cells = ["Symptom", "|", "Pattern", "Pain", "|", "At night", "Swelling", "|", "After meals"]
    assert grid(bt.convert("".join(f"<p>{c}</p>" for c in cells))) == [["Symptom", "Pattern"], ["Pain", "At night"], ["Swelling", "After meals"]]
    for text in ("<p>Home | About</p>", "<p>a | b</p><p>Some text.</p>", "<p>No table.</p>"):
        assert bt.convert(text).replace("\n", "") == text


def test_a_pasted_table_keeps_merged_cells_and_loses_styles_scripts_and_unsafe_links():
    out = svc.sanitize_html('<table style="color:red" onclick="x()"><tr><td colspan="2">Plan</td></tr><tr><td>a<p>b</p><script>steal()</script></td><td><a href="javascript:steal()" onclick="x()">c</a> <a href="/ok">d</a></td></tr></table>')
    assert grid(out) == [["Plan"], ["a<br>b", 'c <a href="/ok">d</a>']] and 'colspan="2"' in out
    assert not any(x in out for x in ("style", "onclick", "steal", "javascript"))


def test_a_markdown_table_from_the_ai_writer_is_kept():
    assert grid(svc._html_paragraphs("Here is a list.\n\n" + MD))[1][:2] == ["<strong>Users</strong>", "5"]


# ---- each website's own design

def page(css="", post="<p>Text of the post.</p>"):
    return f"<html><head><style>{css}</style></head><body><article><div class='entry-content'>{post}</div></article></body></html>"


def test_two_websites_draw_the_same_table_their_own_way(monkeypatch):
    monkeypatch.setattr(bt, "_stylesheets", lambda s, base: "\n".join(x.get_text() for x in s.find_all("style")))
    own = page(post='<table class="price-grid"><tr style="background:#123456"><th style="color:#fff">A</th></tr><tr><td class="cell">1</td></tr><tr class="odd"><td>2</td></tr></table>')
    sites = {"sample": own, "theme": page(".entry-content table td,.entry-content th{border:1px solid #ccc}"), "block": page(".wp-block-table td{border:1px solid}"), "fallback": page(".cart table td{border:1px solid red} table{border:0}")}
    body = bt.convert(MD)
    shown = {}
    for kind, html in sites.items():
        d = bt.read_design([("https://site.example/p/", html)], "#ff6600")
        assert d["kind"] == kind
        shown[kind] = bt.decorate(body, d)
        assert [[BeautifulSoup(c, "html.parser").get_text() for c in r] for r in grid(shown[kind])] == [["Feature", "Basic", "Pro"], ["Users", "5", "50"], ["Support", "", "Chat"]]
        assert "overflow:auto" in shown[kind]  # scrolls inside its own box on a phone
        assert BeautifulSoup(el.clean_body(shown[kind]), "html.parser").table.attrs == BeautifulSoup(shown[kind], "html.parser").table.attrs  # the look survives the website's own cleaning
    assert len(set(shown.values())) == 4 and 'class="price-grid"' in shown["sample"] and "#123456" in shown["sample"] and "wp-block-table" in shown["block"] and "#ff6600" in shown["fallback"]


# ---- final review

@pytest.fixture()
def db():
    s = SessionLocal()

    def clear():
        for m in (ScheduledPost, ReactSiteConnection, SiteIntegration, Article):
            s.query(m).delete()
        s.commit()
    clear()
    yield s
    s.rollback()
    clear()
    s.close()


@pytest.fixture()
def site(client, db, monkeypatch):
    """A connected React.js website whose publishes are recorded."""
    sent = []

    def publish(conn, a, mode, when):
        sent.append(bt.site_body(a))
        return {"id": "9", "url": "https://acme.com/blog/9", "status": "publish", "image_url": None, "steps": []}
    monkeypatch.setattr(rs, "publish", publish)
    monkeypatch.setattr(sp, "_fetch", lambda u, *a, **k: (_ for _ in ()).throw(sp.PreviewError("down")))
    monkeypatch.setattr(bt, "design_for", lambda db, b, d=None: bt._fallback("#ff6600"))
    monkeypatch.setattr(sp, "build", lambda db, b, a, **k: {"html": bt.decorate(k["body"], bt.design_for(db, b)), "notes": [], "url": "https://acme.com/blog/x", "title": k["title"]})
    bid = client.post("/api/v1/businesses", json={"name": "Acme Dental", "website": "https://acme.com", "primary_category": "Dentist"}).json()["id"]
    db.add(ReactSiteConnection(business_id=bid, website_url="https://acme.com", api_base_url="https://acme.com", publish_endpoint="/api/blogs", auth_endpoint="/api/login", auth_scheme="login", login_username="bot@acme.com", password_enc=crypto.seal("pw"), status="connected"))
    a = Article(business_id=bid, keyword="teeth whitening pune", title="SEO title here", body="<h1>The blog title</h1><p>Teeth whitening is safe.</p>" + bt.convert(MD), meta_description="A short guide.", status="completed")
    db.add(a)
    db.commit()
    return a, f"/api/v1/businesses/{bid}/articles/{a.id}", sent


def review(client, url):
    r = client.post(f"{url}/final-review", json={"destination": "react"})
    assert r.status_code == 200, r.text
    return r.json()


def test_the_reviewed_version_is_published_and_a_later_change_needs_a_new_review(client, site):
    a, url, sent = site
    r = review(client, url)
    assert (r["blog_title"], r["seo_title"]) == ("The blog title", "SEO title here") and "<table" in r["html"]
    assert review(client, url)["version"] == r["version"]  # looking again changes nothing
    for change in ({"body": "<h1>The blog title</h1><p>Changed.</p>"}, {"title": "Another SEO title"}, {"meta_description": "Other."}):
        assert client.patch(url, json=change).status_code == 200
        no = client.post(f"{url}/publish-react", json={"mode": "publish", "reviewed_version": r["version"]})
        assert no.status_code == 409 and no.json()["detail"] == fr.CHANGED and not sent
        r = review(client, url)
    assert client.post(f"{url}/publish-react", json={"mode": "publish", "reviewed_version": r["version"]}).json()["url"] == "https://acme.com/blog/9"
    assert len(sent) == 1 and "Changed." in sent[0]


def test_a_website_that_cannot_be_read_does_not_block_the_review(client, site, monkeypatch):
    _a, url, sent = site
    monkeypatch.setattr(sp, "build", lambda *x, **k: (_ for _ in ()).throw(sp.PreviewError("The website refused.")))
    r = review(client, url)
    assert "<table" in r["html"] and "The blog title" in r["html"] and "plain page" in r["notes"][0]
    assert client.post(f"{url}/publish-react", json={"mode": "publish", "reviewed_version": r["version"]}).status_code == 200 and len(sent) == 1


def test_what_is_published_is_the_table_that_was_reviewed(client, site):
    a, url, sent = site
    r = review(client, url)
    assert client.post(f"{url}/publish-react", json={"mode": "publish", "reviewed_version": r["version"]}).status_code == 200
    table = lambda h: str(BeautifulSoup(h, "html.parser").table)  # noqa: E731
    assert table(sent[0]) == table(r["html"]) and "#ff6600" in table(sent[0])


def test_a_schedule_publishes_only_the_reviewed_version(client, db, site):
    a, url, sent = site
    when = datetime.now(timezone(timedelta(hours=5, minutes=30))) + timedelta(hours=1)
    slot = {"date": when.strftime("%Y-%m-%d"), "time": when.strftime("%H:%M"), "destination": "react"}
    v = review(client, url)["version"]
    assert client.put(f"{url}/schedule", json={**slot, "reviewed_version": v}).status_code == 200
    client.patch(url, json={"meta_description": "Changed after the review."})
    assert client.put(f"{url}/schedule", json={**slot, "reviewed_version": v}).status_code == 409
    site_publish.run_due_scheduled(db, datetime.now(timezone.utc) + timedelta(hours=2))
    db.expire_all()
    p = db.query(ScheduledPost).filter_by(article_id=a.id).one()
    assert (p.status, sent) == ("failed", []) and "review it again" in p.error
    v = review(client, url)["version"]
    assert client.put(f"{url}/schedule", json={**slot, "reviewed_version": v}).status_code == 200
    db.expire_all()  # the server uses a new session for every run
    site_publish.run_due_scheduled(db, datetime.now(timezone.utc) + timedelta(hours=2))
    db.expire_all()
    p = db.query(ScheduledPost).filter_by(article_id=a.id).one()
    assert p.status == "published" and len(sent) == 1, p.error


def test_a_review_for_a_second_website_keeps_the_first_websites_design(db, site, monkeypatch):
    a, _url, _sent = site
    a = db.get(Article, a.id)
    from app.models import Business
    b = db.get(Business, a.business_id)
    v = fr.start(db, b, a, "react")
    monkeypatch.setattr(bt, "design_for", lambda *x, **k: {"kind": "theme"})
    fr.start(db, b, a, "wordpress")
    fr.check(a, "react", v)
    with pytest.raises(fr.ReviewOutdated):
        fr.check(a, "wordpress", v)
    bt.remember_design(db, b, a, "react")
    assert "#ff6600" in bt.site_body(a)


def test_the_article_page_gets_tables_without_saving_and_the_draft_is_cleaned(client, db, site):
    a, url, _ = site
    old = "<p>A | B</p><p>--- | ---</p><p>1 | 2</p>"
    db.get(Article, a.id).body = old
    db.commit()
    assert grid(client.get(url).json()["body"]) == [["A", "B"], ["1", "2"]]
    db.expire_all()
    assert db.get(Article, a.id).body == old
    out = client.post(url.rsplit("/", 1)[0] + "/render-body", json={"body": MD + "<script>x()</script>"}).json()["body"]
    assert len(grid(out)) == 3 and "x()" not in out


# ---- WordPress: the Blog title is on the page, the SEO title goes to the SEO plugin

@pytest.mark.parametrize("plugin", [True, False])
def test_wordpress_gets_the_blog_title_and_the_seo_title_goes_to_the_seo_plugin(monkeypatch, plugin):
    posts, meta = [], []

    def fake(req):
        path = req.url.path
        if path == "/wp-json/wp/v2/posts" and req.method == "POST":
            posts.append(json.loads(req.content))
            return httpx.Response(201, json={"id": 77, "status": "publish", "link": "https://wp.example.org/p/"})
        if path == "/wp-json/rankmath/v1/updateMeta" and plugin:
            meta.append(json.loads(req.content))
            return httpx.Response(200, json={})
        return httpx.Response(200, text="<html></html>") if path == "/p/" else httpx.Response(404)
    monkeypatch.setattr(site_publish, "site_client", lambda timeout=15: httpx.Client(transport=httpx.MockTransport(fake), follow_redirects=True))
    row = SiteIntegration(business_id=1, method="wordpress", platform="wordpress", base_url="https://wp.example.org", username="e", secret_enc=crypto.seal("p"), status="connected")
    a = Article(business_id=1, keyword="k", title="SEO title here", body="<h1>The blog title</h1><p>" + "word " * 60 + "</p>" + bt.convert(MD), stats={"table_design": bt._fallback("#ff6600")})
    out = site_publish.publish(row, a, "publish", None)
    assert posts[0]["title"] == "The blog title" and "#ff6600" in posts[0]["content"] and "SEO title here" not in posts[0]["content"]
    step = next(s for s in out["steps"] if s["step"] == "Set the SEO title")
    assert step["ok"] is plugin and "SEO title here" in step["detail"] and [m["meta"]["rank_math_title"] for m in meta] == (["SEO title here"] if plugin else [])


def _widget(kind, **settings):
    return {"id": kind[:7], "elType": "widget", "widgetType": kind, "settings": settings, "elements": []}


@pytest.mark.parametrize("known", [True, False])
def test_the_reference_posts_old_questions_never_reach_the_new_post(known):
    old = _widget("jkit_accordion", sg_accordion_list=[{"sg_accordion_list_title": "Old question?", "sg_accordion_list_content": "Old answer", "_id": "1"}]) if known else _widget("other-faq", rows="Old question?")
    layout = [{"id": "a", "elType": "container", "settings": {}, "elements": [_widget("heading", title="Old heading"), _widget("text-editor", editor="<p>Old text.</p>")]},
              {"id": "b", "elType": "container", "settings": {}, "elements": [_widget("heading", title="Frequently Asked Questions"), old]}]
    body = "<p>Intro text.</p><h2>Cost</h2><p>Text.</p><h2>Frequently Asked Questions</h2><h3>New question?</h3><p>New answer.</p>"
    out, _report = el.build(layout, article_key="k", body=body)
    text = json.dumps(out)
    assert "Old question" not in text and "Old answer" not in text and "New question?" in text and "New answer." in text
