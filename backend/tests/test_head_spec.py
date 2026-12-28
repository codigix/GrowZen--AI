from types import SimpleNamespace

from app.services import head_spec as hs
from app.services import site_changes as sc

B = SimpleNamespace(name="vastrbhushan Rental", city="Pune", address="Kesnand Road, Wagholi", phone="+91 99999 99999", place_id="x", lat=18.58, lng=73.98, country="IN")
BARE = "<html lang='en'><head><title>Saree on Rent in Pune</title><meta name='description' content='Rent designer sarees.'></head><body><h1>Sarees</h1><img src='/img/saree.jpg' width='800'></body></html>"


def test_missing_head_values_are_found_and_nothing_is_invented():
    out = hs.build("https://x.com/rent/sarees/", BARE, B, "Saree on Rent in Pune", "Rent designer sarees.")
    assert out["canonical"] == "https://x.com/rent/sarees/"
    assert out["og_image"] == "https://x.com/img/saree.jpg" and out["twitter_card"] == "summary_large_image"
    types = [n["@type"] for n in out["jsonld"]]
    assert types == ["Service", "BreadcrumbList"]
    svc = out["jsonld"][0]
    assert svc["areaServed"]["name"] == "Pune" and "offers" not in svc and "aggregateRating" not in svc   # no price, no rating


def test_home_page_gets_the_business_markup():
    out = hs.build("https://x.com/", BARE, B, "Clothes on Rent in Pune", "Rent designer clothes.")
    biz = out["jsonld"][0]
    assert biz["@type"] == "LocalBusiness" and biz["telephone"] == B.phone and biz["geo"]["latitude"] == 18.58


def test_a_page_that_is_complete_gets_nothing_added():
    done = ("<html lang='en'><head><title>T</title><link rel='canonical' href='https://x.com/p/'><meta property='og:title' content='T'><meta property='og:description' content='D'>"
            "<meta property='og:type' content='website'><meta property='og:url' content='https://x.com/p/'><meta property='og:site_name' content='S'><meta property='og:image' content='https://x.com/i.jpg'>"
            "<meta name='twitter:card' content='summary'><meta name='twitter:title' content='T'><meta name='twitter:description' content='D'><meta name='twitter:image' content='https://x.com/i.jpg'>"
            "<script type='application/ld+json'>{\"@type\":\"Service\"}</script><script type='application/ld+json'>{\"@type\":\"BreadcrumbList\"}</script></head></html>")
    assert hs.build("https://x.com/p/", done, B, "T", "D") == {}


def test_wrong_canonical_is_fixed():
    html = "<head><title>T</title><link rel='canonical' href='https://x.com/other/'></head>"
    assert hs.build("https://x.com/p/", html, B, "T", "D")["canonical"] == "https://x.com/p/"


def test_html_edit_replaces_or_adds_each_tag_once_and_keeps_existing_schema():
    fields = {"canonical": "https://x.com/p/", "og_title": "T", "og_image": "https://x.com/i.jpg", "twitter_card": "summary_large_image", "jsonld": [{"@type": "Service", "name": "S"}]}
    once = hs.edit_head_html(BARE, fields)
    twice = hs.edit_head_html(once, fields)
    assert once.count('rel="canonical"') == 1 and once.count('og:title') == 1 and 'twitter:card' in once
    assert twice.count("data-growzen") == 1 and twice.count('og:title') == 1          # a second run does not duplicate
    assert "<h1>Sarees</h1>" in twice                                                # the body is untouched


def test_react_seo_component_takes_only_the_props_it_supports():
    comp = "export default function SEO({ title, description, ogImage, canonical, schema }) {}"
    props = hs.supported_props(comp)
    assert props == {"canonical": "canonical", "og_image": "ogImage", "jsonld": "schema"}
    src = "export default function P() { return (\n  <div>\n    <SEO title=\"Old\" description=\"Old d\" />\n  </div>\n); }"
    out = sc._edit_seo_component(src, "New title here for the page", "New description", {"ogImage": "https://x.com/i.jpg", "schema": [{"@type": "Service"}]})
    assert 'ogImage="https://x.com/i.jpg"' in out and "schema={[{" in out and 'title="New title here for the page"' in out


class _Dep:
    rebuilds = False

    def __init__(self, files):
        self.files, self.log = dict(files), []

    def read(self, p):
        v = self.files.get(p)
        return v.encode("utf-8") if v is not None else None

    def write(self, d, msg):
        for k, v in d.items():
            self.files[k] = v.decode("utf-8")
        self.log.append(msg)


class _Db:
    def commit(self):
        pass

    def scalar(self, *_a, **_k):
        return None


def _undo(monkeypatch, dep, before, url="https://x.com/p/"):
    from app.services import html_deploy as hd
    monkeypatch.setattr(hd, "for_site", lambda *a, **k: dep)
    monkeypatch.setattr(sc, "_integration", lambda *a, **k: None)
    monkeypatch.setattr(sc, "_deploy_of", lambda *a, **k: None)
    monkeypatch.setattr(sc, "_plan_status", lambda *a, **k: None)
    ch = SimpleNamespace(id=1, status="applied", method="git", before=before, note="", url=url)
    sc.revert(_Db(), SimpleNamespace(website="https://x.com"), ch)
    return ch


def test_undo_puts_back_the_whole_old_file_including_the_head_tags(monkeypatch):
    new = hs.edit_head_html(BARE, {"canonical": "https://x.com/p/", "og_title": "T"})
    dep = _Dep({"p/index.html": new})
    ch = _undo(monkeypatch, dep, {"_file": "p/index.html", "_source": BARE, "_after_sha": sc._sha(new)})
    assert ch.status == "reverted" and dep.files["p/index.html"] == BARE and "canonical" not in dep.files["p/index.html"]


def test_undo_does_not_erase_edits_made_after_the_change(monkeypatch):
    new = hs.edit_head_html(BARE, {"canonical": "https://x.com/p/"})
    dep = _Dep({"p/index.html": new + "<!-- later edit -->"})
    ch = _undo(monkeypatch, dep, {"_file": "p/index.html", "_source": BARE, "_after_sha": sc._sha(new)})
    assert ch.status == "applied" and "later edit" in dep.files["p/index.html"] and "Undo it by hand" in ch.note


def test_undo_of_a_category_change_only_touches_that_category(monkeypatch):
    import json
    old = {"sarees": {"title": "Old"}, "lehengas": {"title": "L"}}
    after = {"sarees": {"title": "New"}, "lehengas": {"title": "L"}}
    later = {"sarees": {"title": "New"}, "lehengas": {"title": "L changed later"}}
    dep = _Dep({"src/seo-category.json": json.dumps(later)})
    ch = _undo(monkeypatch, dep, {"_file": "src/seo-category.json", "_source": json.dumps(old), "_after_sha": sc._sha(json.dumps(after))}, "https://x.com/rent/sarees/")
    got = json.loads(dep.files["src/seo-category.json"])
    assert ch.status == "reverted" and got["sarees"]["title"] == "Old" and got["lehengas"]["title"] == "L changed later"


def test_a_shared_app_shell_never_gets_address_tags():
    assert hs.is_shell("<body><div id=\"root\"></div><script type=module src=/a.js></script></body>")
    assert not hs.is_shell("<body><div id=\"root\"><h1>Sarees</h1></div></body>")
    assert set(hs.PAGE_ONLY) == {"canonical", "og_url"}


def test_head_guard_rejects_unsafe_values():
    from app.services import guards as g
    u = "https://x.com/p/"
    ok = lambda f, **k: g.head_ok(u, f, image_ok=lambda _s: True, **k)[0]  # noqa: E731
    assert ok({"canonical": "https://x.com/p/", "og_image": "https://x.com/i.jpg"})
    assert not ok({"canonical": "https://other.com/p/"})                       # another site
    assert not ok({"canonical": "https://x.com/p/?a=1"})                       # query string
    assert not ok({"og_image": "http://x.com/i.jpg"})                          # not https
    assert not g.head_ok(u, {"og_image": "https://x.com/i.jpg"}, image_ok=lambda _s: False)[0]
    svc = {"@context": "https://schema.org", "@type": "Service", "name": "S"}
    assert ok({"jsonld": [svc]})
    assert not ok({"jsonld": [svc]}, live_schema_types={"Service"})            # the page already has it
    assert not ok({"jsonld": [{**svc, "offers": {"price": "10"}}]})            # a price we did not read
    assert not ok({"jsonld": [{**svc, "aggregateRating": {"ratingValue": 5}}]})
    assert not ok({"jsonld": [{"@type": "Service"}]})                          # no @context


def test_a_run_is_written_as_one_commit_and_each_page_is_then_checked(monkeypatch):
    dep = _Dep({"a/index.html": BARE, "b/index.html": BARE})
    sc.begin_batch(SimpleNamespace(id=99))
    batch = sc._BATCH[99]
    batch.dep = dep
    batch.write({"a/index.html": b"A2"}, "m")
    batch.write({"b/index.html": b"B2"}, "m")
    assert dep.log == [] and batch.read("a/index.html") == b"A2"       # nothing is written while edits are queued
    rows = {1: SimpleNamespace(id=1, status="pending", note=" Queued for this run's single commit.", applied_at=None), 2: SimpleNamespace(id=2, status="pending", note="", applied_at=None)}
    batch.ids = [1, 2]
    db = SimpleNamespace(get=lambda _m, i: rows[i], commit=lambda: None, rollback=lambda: None)
    monkeypatch.setattr(sc, "verify", lambda _d, _c: True)
    monkeypatch.setattr(sc, "_plan_status", lambda *a, **k: None)
    out = sc.end_batch(db, SimpleNamespace(id=99))
    assert out == {"applied": 2, "failed": 0} and len(dep.log) == 1 and dep.files["a/index.html"] == "A2"
    assert 99 not in sc._BATCH and rows[1].status == "applied"


def test_a_failed_commit_fails_every_queued_change(monkeypatch):
    class Bad(_Dep):
        def write(self, d, m):
            raise RuntimeError("deploy refused")
    sc.begin_batch(SimpleNamespace(id=98))
    sc._BATCH[98].dep, sc._BATCH[98].ids = Bad({}), [1]
    row = SimpleNamespace(id=1, status="pending", note="")
    db = SimpleNamespace(get=lambda _m, i: row, commit=lambda: None, rollback=lambda: None)
    assert sc.end_batch(db, SimpleNamespace(id=98)) == {"applied": 0, "failed": 1} and row.status == "failed" and "deploy refused" in row.note


def test_recheck_shows_which_page_checks_turned_green():
    from app.services import page_checks as pc
    bare = "<html lang='en'><head><meta name='viewport' content='width=device-width'></head><body><h1>Sarees</h1><h2>x</h2><img src='/a.jpg'></body></html>"
    new = hs.edit_head_html("<html lang='en'><head><title>Designer Sarees on Rent in Pune</title><meta name='description' content='" + "Rent designer sarees for weddings in Pune with free trial and fast delivery across the city today.' >"
                            "<meta name='viewport' content='width=device-width'></head><body><h1>Sarees</h1><h2>x</h2><img src='/a.jpg'></body></html>", {"canonical": "https://x.com/p/", "og_image": "https://x.com/a.jpg", "jsonld": [{"@context": "https://schema.org", "@type": "Service"}]})
    b, a = pc.of_html("https://x.com/p/", 200, bare), pc.of_html("https://x.com/p/", 200, new)
    r = pc.compare(b, a)
    assert {"Title length", "Meta description", "Canonical URL", "Structured data", "Share image (Open Graph)"} <= set(r["fixed"])
    assert r["worse"] == [] and r["red_after"] < r["red_before"]
    assert any(x["check"] == "Image alt text" and x["level"] == "amber" for x in r["still"])   # a check this change does not touch stays listed


class _Resp:
    def __init__(self, code, data):
        self.status_code, self._d, self.text = code, data, ""

    def json(self):
        return self._d


class _Client:
    def __init__(self, version):
        self.version, self.posted = version, None

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def get(self, url, **k):
        return _Resp(200, {"version": self.version} if url.endswith("/ping") else {"title": "", "description": "", "focus_keyword": ""})

    def post(self, url, json=None, **k):
        self.posted = json
        return _Resp(200, {})


def _wp_apply(monkeypatch, version):
    cl = _Client(version)
    monkeypatch.setattr(sc, "site_client", lambda *_a, **_k: cl)
    monkeypatch.setattr(sc, "_wp", lambda *_a: ("https://wp.example", ("u", "p")))
    monkeypatch.setattr(sc, "_integration", lambda *_a, **_k: None)
    ch = SimpleNamespace(url="https://wp.example/p/", before={}, note="", fields={"title": "T title here for the page", "canonical": "https://wp.example/p/", "jsonld": [{"@type": "Service"}]})
    sc._apply_wordpress(None, SimpleNamespace(), ch)
    return cl, ch


def test_wordpress_bridge_1_1_receives_the_head_values(monkeypatch):
    cl, ch = _wp_apply(monkeypatch, "1.1")
    assert cl.posted["head"]["canonical"] == "https://wp.example/p/" and cl.posted["title"].startswith("T title")
    assert "_skipped" not in ch.before


def test_an_old_wordpress_bridge_is_not_sent_the_head_values_and_the_change_says_so(monkeypatch):
    cl, ch = _wp_apply(monkeypatch, "1.0")
    assert "head" not in cl.posted and set(ch.before["_skipped"]) == {"canonical", "jsonld"} and "version 1.0" in ch.note


def test_pages_are_done_home_first_then_menu_then_the_most_seen():
    from app.services.seo_autopilot import page_order
    imp = {"https://x.com/a": 5, "https://x.com/b": 900}
    pages = [("https://x.com/a", 999), ("https://x.com/b", 999), ("https://x.com/menu2", 2), ("https://x.com/", 0), ("https://x.com/menu1", 1), ("https://x.com/c", 999)]
    got = [u for u, m in sorted(pages, key=lambda t: page_order(t[0], imp, t[1]))]
    assert got == ["https://x.com/", "https://x.com/menu1", "https://x.com/menu2", "https://x.com/b", "https://x.com/a", "https://x.com/c"]


FAQ = "<body><h1>Rent a saree</h1><h2>How long can I keep a saree?</h2><p>You can keep a rented saree for three days and extend by a day.</p><h2>Is cleaning included?</h2><p>Yes, dry cleaning is included in the rent for every outfit.</p></body>"


def test_faq_schema_is_built_only_from_questions_written_on_the_page():
    node = hs.faq_schema(FAQ)
    assert node["@type"] == "FAQPage" and [q["name"] for q in node["mainEntity"]] == ["How long can I keep a saree?", "Is cleaning included?"]
    assert hs.faq_schema("<body><h2>Why us?</h2><p>Because we are good at what we do every day.</p></body>") is None   # one question is not a FAQ
    assert hs.faq_schema("<body><h2>Our story</h2><p>Text</p><h2>Contact</h2><p>Text</p></body>") is None             # headings that are not questions


def test_article_schema_uses_only_what_the_post_states():
    html = "<head><meta property='article:published_time' content='2026-12-01T09:00:00+05:30'></head><body><h1>How to pick a lehenga</h1></body>"
    art = hs.article_schema("https://x.com/blog/pick/", html, B, None)
    assert art["headline"] == "How to pick a lehenga" and art["datePublished"].startswith("2026-12-01") and "author" not in art and "dateModified" not in art
    from app.services import guards as g
    ok = lambda n, h: g.head_ok("https://x.com/blog/pick/", {"jsonld": [n]}, page_html=h)[0]  # noqa: E731
    assert ok(art, html) and not ok(art, "<body>no date here</body>")


def test_analytics_tags_are_read_not_installed():
    assert hs.analytics_in("<script src='https://www.googletagmanager.com/gtag/js?id=G-ABC123XYZ'></script>") == ["Google Analytics 4"]
    assert hs.analytics_in("<script async src='https://www.googletagmanager.com/gtm.js?id=GTM-ABCD12'></script>") == ["Google Tag Manager"]
    assert hs.analytics_in("<html><body>nothing</body></html>") == []


def test_impact_waits_14_days_and_then_reads_before_and_after():
    from datetime import date, datetime, timedelta, timezone
    from app.services import change_impact as ci
    day = date(2026, 12, 1)
    ch = SimpleNamespace(id=1, url="https://x.com/p/", status="verified", applied_at=datetime(2026, 12, 1, 10, tzinfo=timezone.utc), business_id=1)
    log = lambda d, imp, clk, pos: SimpleNamespace(url="https://x.com/p", day=day + timedelta(days=d), impressions=imp, clicks=clk, position=pos)  # noqa: E731
    assert ci.impact([], ch, day + timedelta(days=5))["ready"] is False
    logs = [log(-3, 100, 4, 18.0), log(-2, 100, 6, 18.0), log(2, 160, 9, 12.0), log(3, 140, 11, 12.0)]
    out = ci.impact(logs, ch, day + timedelta(days=20))
    assert out["before"]["impressions"] == 200 and out["after"]["impressions"] == 300 and out["verdict"].startswith("Up")
    assert ci.impact([], ch, day + timedelta(days=20))["verdict"].startswith("Not measured")   # no readings: never guessed


def test_the_best_keyword_s_page_comes_right_after_home_and_done_ones_drop_out():
    from app.services import keyword_intel as ki
    from app.services.seo_autopilot import page_order
    b = SimpleNamespace(id=1, seo_autopilot={"keyword_intel": {"clusters": [
        {"primary": "saree rental", "decision": "optimize_existing", "url": "https://x.com/rent/sarees/"},
        {"primary": "lehenga rental", "decision": "map_existing", "url": "https://x.com/rent/lehengas/"},
        {"primary": "blog idea", "decision": "create_new", "url": None}]}})
    kws = [SimpleNamespace(keyword="saree rental", source={"eval": {"score": 80}}), SimpleNamespace(keyword="lehenga rental", source={"eval": {"score": 55}})]

    class Db:
        n = 0

        def scalars(self, *_a, **_k):
            return kws

        def execute(self, *_a, **_k):
            return [("https://x.com/rent/sarees/",)]   # the saree page already has a confirmed change
    q = ki.focus_queue(Db(), b)
    assert [r["keyword"] for r in q] == ["saree rental", "lehenga rental"] and q[0]["done"] and q[1]["current"] and not q[0]["current"]
    foc = {"https://x.com/rent/lehengas": 0}
    got = sorted(["https://x.com/menu", "https://x.com/rent/lehengas/", "https://x.com/"], key=lambda u: page_order(u, {}, 5 if u.endswith("menu") else 999, 0, foc))
    assert got == ["https://x.com/", "https://x.com/rent/lehengas/", "https://x.com/menu"]


def test_pages_seen_often_but_clicked_rarely_are_done_before_the_menu_order():
    from app.services.seo_autopilot import page_order
    weak = {"https://x.com/slow"}
    got = sorted(["https://x.com/menu", "https://x.com/slow", "https://x.com/"], key=lambda u: page_order(u, {}, 3 if u.endswith("menu") else 999, 0, {}, weak))
    assert got == ["https://x.com/", "https://x.com/slow", "https://x.com/menu"]


def test_seo_score_is_the_website_audits_only_and_shows_their_age():
    from datetime import datetime, timezone
    from app.services import audits
    at = datetime(2026, 12, 1, tzinfo=timezone.utc)
    A = lambda score, src="live": SimpleNamespace(score=score, data_source=src, finished_at=at)  # noqa: E731
    found = {"technical": A(80), "onpage": A(60), "gbp": A(10), "citations": A(5), "backlinks": A(90, "sample")}
    out = audits.seo_score(None, SimpleNamespace(), found)
    assert out["score"] == 70 and [p["kind"] for p in out["parts"]] == ["technical", "onpage"] and out["not_audited"] == ["Backlinks"]   # gbp and citations are not website SEO; sample data never counts
    assert audits.seo_score(None, SimpleNamespace(), {})["score"] is None


def test_google_tag_is_added_only_where_the_page_has_none_and_only_with_a_real_measurement_id():
    page = "<html><head><title>T</title></head><body><h1>A</h1></body></html>"
    assert hs.build("https://x.com/p/", page, B, "T", "D", analytics_id="G-ABC123XYZ")["analytics_id"] == "G-ABC123XYZ"
    assert "analytics_id" not in hs.build("https://x.com/p/", page, B, "T", "D", analytics_id="not-an-id")
    tagged = page.replace("</head>", "<script async src='https://www.googletagmanager.com/gtag/js?id=G-OLD111222'></script></head>")
    assert "analytics_id" not in hs.build("https://x.com/p/", tagged, B, "T", "D", analytics_id="G-ABC123XYZ")      # never a second tag
    out = hs.edit_head_html(page, {"analytics_id": "G-ABC123XYZ"})
    assert out.count("gtag/js?id=G-ABC123XYZ") == 1 and hs.edit_head_html(out, {"analytics_id": "G-ABC123XYZ"}).count("gtag/js?id=") == 1
    from app.services import guards as g
    assert not g.head_ok("https://x.com/p/", {"analytics_id": "UA-1234-1"})[0]


def test_product_schema_needs_exactly_one_price_written_on_the_page():
    one = "<body><h1>Silk saree</h1><span class='price'>₹1,499</span></body>"
    node = hs.product_schema("https://x.com/product/1/", one, None, "")
    assert node["offers"]["price"] == "1499" and node["offers"]["priceCurrency"] == "INR" and "aggregateRating" not in node
    from app.services import guards as g
    assert g.head_ok("https://x.com/product/1/", {"jsonld": [node]}, page_html=one)[0]
    assert not g.head_ok("https://x.com/product/1/", {"jsonld": [node]}, page_html="<body>no price here</body>")[0]
    assert hs.product_schema("https://x.com/p/", "<body><h1>A</h1><span class='price'>₹100</span><span class='price'>₹200</span></body>", None, "") is None   # two prices: unclear
    assert hs.product_schema("https://x.com/p/", "<body><h1>A</h1></body>", None, "") is None


def test_a_site_that_cannot_be_edited_gets_the_whole_head_as_text_to_paste():
    text = hs.snippet({"canonical": "https://x.com/p/", "og_title": "T", "jsonld": [{"@type": "Service"}]}, "My title here for the page", "My description")
    assert text.startswith("<title>My title here for the page</title>") and 'rel="canonical"' in text and 'og:title' in text and "application/ld+json" in text


def test_a_lone_keyword_never_gets_a_blog_post_of_its_own():
    from app.services import keyword_intel as ki
    b = SimpleNamespace(id=1, seo_autopilot={"keyword_intel": {"clusters": [{"primary": "saree rental", "decision": "map_existing", "intent": "transactional", "url": "/rent/sarees/"}]},
                                              "strategy": {"topics": [{"topic": "saree", "pages": [{"lead": "how to wear a saree", "volume": 900}, {"lead": "saree rental", "volume": 5000}, {"lead": "saree price", "volume": 20}]}]}})

    class Db:
        def scalars(self, *_a, **_k):
            return []
    plan = ki.blog_plan(Db(), b)
    assert plan == []  # strategy topics that are one keyword alone are not turned into posts


def _wave_b():
    cl = lambda p, url, sec=(), lt=(), q=(): {"primary": p, "decision": "map_existing", "url": url, "intent": "transactional", "secondary": list(sec), "long_tail": list(lt), "questions": list(q)}  # noqa: E731
    clusters = [cl("rent dress", "https://x.com/products/", ["rent dress shop"]), cl("clothes on rent", "https://x.com/products/"), cl("lehenga rental", "https://x.com/rent/lehengas/", ["bridal lehenga rental"], ["lehenga on rent near me"]),
                cl("saree rental", "https://x.com/rent/sarees/", ["rent saree"]), cl("gown rental", "https://x.com/rent/gowns/"), cl("suit rental", "https://x.com/rent/suits/")]
    return SimpleNamespace(id=1, seo_autopilot={"keyword_intel": {"clusters": clusters}}), {c["primary"]: s for c, s in zip(clusters, [90, 80, 85, 70, 60, 50])}


class _WDb:
    def __init__(self, scores, verified=()):
        self.scores, self.verified = scores, verified

    def scalars(self, *_a, **_k):
        return [SimpleNamespace(keyword=k, rank=None, source={"eval": {"score": v}}) for k, v in self.scores.items()]

    def execute(self, *_a, **_k):
        return list(self.verified)


def test_waves_hold_one_primary_per_page_and_share_the_secondaries_out():
    from app.services import keyword_intel as ki
    b, scores = _wave_b()
    plan = ki.wave_plan(_WDb(scores), b, size=3)
    first = [w["keyword"] for w in plan["waves"][0]]
    assert first == ["rent dress", "lehenga rental", "saree rental"] and len(plan["waves"]) == 2           # best of each page, best score first
    allp = [w for ws in plan["waves"] for w in ws]
    assert len({w["url"] for w in allp}) == len(allp)                                                       # never two primaries on one page
    rd = allp[0]
    assert "clothes on rent" in rd["secondary"] and "rent dress shop" in rd["secondary"]                    # the other group of the same page is a secondary
    secs = [k for w in allp for k in w["secondary"]]
    assert len(secs) == len(set(secs)) and not set(secs) & {w["keyword"] for w in allp}                     # no secondary is given twice or is also a primary


def test_the_next_wave_starts_only_when_the_active_one_has_results():
    from datetime import datetime, timedelta, timezone
    from app.services import keyword_intel as ki
    b, scores = _wave_b()
    b.seo_autopilot["keyword_plan"] = {"size": 3, "active": 1}
    assert [r["keyword"] for r in ki.focus_queue(_WDb(scores), b)] == ["rent dress", "lehenga rental", "saree rental"]   # wave 2 is not queued yet
    out = ki.advance_wave(SimpleNamespace(commit=lambda: None, scalars=_WDb(scores).scalars, execute=lambda *_a, **_k: []), b)
    assert out["ok"] is False and "Not yet" in out["message"]
    old = datetime.now(timezone.utc) - timedelta(days=30)
    ver = [("https://x.com/products/", old), ("https://x.com/rent/lehengas/", old), ("https://x.com/rent/sarees/", old)]
    db = SimpleNamespace(commit=lambda: None, execute=lambda *_a, **_k: ver, scalars=lambda *_a, **_k: [SimpleNamespace(keyword=k, rank=5 if k in ("rent dress", "lehenga rental") else None, source={"eval": {"score": v}}) for k, v in scores.items()])
    assert ki.wave_progress(db, b)["ready"] is True
    assert ki.advance_wave(db, b)["ok"] is True and b.seo_autopilot["keyword_plan"]["active"] == 2
    assert len(ki.focus_queue(db, b)) == 5 and ki.advance_wave(db, b)["ok"] is False                       # the last wave: nothing more to start


def test_the_wave_grows_with_the_site_s_stage_unless_a_person_sets_it(monkeypatch):
    from app.services import keyword_intel as ki
    b, scores = _wave_b()
    for key, want in (("new", 10), ("growing", 15), ("established", 20), ("competitive", 25)):
        monkeypatch.setattr("app.services.blog_agent.stage", lambda _d, _b, key=key: {"key": key, "label": key, "why": "w", "auto": True})
        assert ki.wave_plan(_WDb(scores), b)["size"] == want
    b.seo_autopilot["keyword_plan"] = {"size": 4}
    plan = ki.wave_plan(_WDb(scores), b)
    assert plan["size"] == 4 and plan["size_is_manual"] is True and len(plan["waves"][0]) == 4


def test_the_disavow_draft_lists_only_toxic_sites_nobody_has_decided_about(monkeypatch):
    from app.backlinks import audit as ba
    doms = [{"domain": "spam-links.biz", "band": "toxic", "group": "review", "toxicity": 90, "links": 4, "markers": ["network"], "reason": "link network"},
            {"domain": "decided.biz", "band": "toxic", "group": "disavow", "toxicity": 80, "links": 1, "markers": [], "reason": None},
            {"domain": "good.com", "band": "clean", "group": "review", "toxicity": 5, "links": 2, "markers": [], "reason": None}]
    monkeypatch.setattr(ba, "report", lambda *_a: {"state": "ok", "domain": "x.com", "domains": doms})
    out = ba.disavow_draft(None, SimpleNamespace())
    assert out["count"] == 1 and "domain:spam-links.biz" in out["text"] and "decided.biz" not in out["text"] and "good.com" not in out["text"] and "review every site" in out["text"]
    monkeypatch.setattr(ba, "report", lambda *_a: {"state": "no_target"})
    assert ba.disavow_draft(None, SimpleNamespace())["count"] == 0


def test_toxic_trend_rising_only_with_two_more_sites():
    from app.backlinks.audit import toxic_trend
    tl = [{"toxic": n} for n in (1, 2, 4, 9)]  # last entry is the unfinished week
    assert toxic_trend(tl) == {"change": 3, "weeks": 2, "rising": True}
    assert toxic_trend([{"toxic": n} for n in (1, 1, 2, 9)])["rising"] is False
    assert toxic_trend([{"toxic": 1}, {"toxic": 5}])["change"] is None


def test_stop_ends_the_step_and_resume_skips_what_was_done(monkeypatch):
    from types import SimpleNamespace
    from app.services import seo_autopilot as sa
    b = SimpleNamespace(id=999001, seo_autopilot={"live": {"running": True, "started": "T1", "current": "keywords", "updated": "x"}})
    sa._STOPS[999001] = "T1"
    try:
        sa._check_stop(b, b.seo_autopilot["live"])
        raise AssertionError("should have stopped")
    except sa.StopRun:
        pass
    assert not isinstance(sa.StopRun(), Exception)  # `except Exception` inside a step cannot swallow it
    sa._STOPS.pop(999001, None)
    steps = [{"action": "audit", "label": "Audit", "status": "done", "note": "ok"}, {"action": "keywords", "label": "Keywords", "status": "stopped"}, {"action": "mapping", "label": "Map", "status": "waiting"}, {"action": "social", "label": "Social", "status": "off"}]
    p = sa._pause_of(steps, "keywords", "Sam", "now", "Stopped by a person.")
    assert (p["step"], p["number"], p["total"], p["done"], p["left"]) == ("keywords", 2, 3, ["audit"], ["keywords", "mapping"])


def test_stop_closes_a_dead_run_at_once_and_a_crawl_notices_the_stop():
    from datetime import datetime, timedelta, timezone
    from types import SimpleNamespace
    from app.services import cancel, seo_autopilot as sa

    class Db:
        def add(self, _): pass
        def commit(self): pass
    old = (datetime.now(timezone.utc) - timedelta(minutes=3)).isoformat()
    steps = [{"action": "audit", "label": "Audit", "status": "running"}, {"action": "keywords", "label": "Keywords", "status": "waiting"}]
    b = SimpleNamespace(id=999002, seo_autopilot={"live": {"running": True, "started": "T9", "current": "audit", "updated": old, "steps": steps}})
    assert sa.request_stop(Db(), b, "Sam") == {"stopping": False, "stopped": True}
    assert b.seo_autopilot["live"]["running"] is False and b.seo_autopilot["paused"]["step"] == "audit"
    calls = []
    cancel.set_check(lambda: calls.append(1))
    cancel.check()
    cancel.set_check(None)
    cancel.check()
    assert calls == [1]


def test_xray_reuses_the_pages_the_audit_crawled():
    from types import SimpleNamespace
    from app.services import page_xray_history as hist
    b = SimpleNamespace(website="https://shop.example/", seo_autopilot={}, audit_config={})
    pages = [{"url": "https://shop.example/", "status": 200}, {"url": "https://shop.example/a/", "status": 200}, {"url": "https://shop.example/a/?x=1", "status": 200},
             {"url": "https://shop.example/gone/", "status": 404}, {"url": "https://other.example/", "status": 200}, {"url": "https://shop.example/admin/", "status": 200},
             {"url": "https://shop.example/b/", "status": 200, "canonical": "https://shop.example/a/"}]
    assert hist.pick_urls(b, pages, 60) == ["https://shop.example/", "https://shop.example/a/"]


def test_bridge_check_confirms_only_a_current_bridge(monkeypatch):
    from types import SimpleNamespace
    from app.services import site_changes as sc
    want = sc.bridge_version()  # the version this server hands out (the header of the bridge file)
    assert want[0].isdigit()
    row = SimpleNamespace(platform="wordpress", method="wordpress", status="connected")
    monkeypatch.setattr(sc, "_integration", lambda db, b: row)
    for answer, ok, state in [({"installed": False, "note": "The bridge file is not on the site yet."}, False, "missing"),
                              ({"installed": True, "version": "1.0", "rank_math": True}, False, "old"),
                              ({"installed": True, "version": "1.1", "rank_math": True}, False, "old"),
                              ({"installed": True, "version": "1.9", "rank_math": True}, False, "old"),
                              ({"installed": True, "version": want, "rank_math": True}, True, "ok")]:
        monkeypatch.setattr(sc, "bridge_state", lambda r, a=answer: a)
        out = sc.bridge_check(None, SimpleNamespace(id=1))
        assert (out["ok"], out["state"]) == (ok, state)
    assert "Rank Math" in out["message"]


def test_noindex_tag_pages_are_not_critical_and_real_categories_are_not_ignored():
    from app.services import crawler
    base = {"status": 200, "noindex": True, "title_length": 0, "meta_description_length": 0, "h1_count": 0, "word_count": 20, "canonical": None, "images_missing_alt": 0, "has_viewport": True}
    tag = crawler._page_issues({**base, "url": "https://x.example/tag/kitchen-design/"})
    assert [i["code"] for i in tag] == ["archive_noindex"] and tag[0]["level"] == "info"
    assert crawler.is_archive("https://x.example/category/uncategorized/") and crawler.is_archive("https://x.example/blog/page/3/")
    cat = crawler._page_issues({**base, "url": "https://x.example/category/modular-kitchens/"})
    assert [i for i in cat if i["code"] == "noindex"][0]["level"] == "serious"
    assert [i for i in crawler._page_issues({**base, "url": "https://x.example/contact/"}) if i["code"] == "noindex"][0]["level"] == "critical"


def test_skip_ends_only_that_step_and_a_waiting_step_is_not_started():
    from datetime import datetime, timezone
    from types import SimpleNamespace
    from app.services import seo_autopilot as sa

    class Db:
        def add(self, _): pass
        def commit(self): pass
    now = datetime.now(timezone.utc).isoformat()
    steps = [{"action": "audit", "label": "Audit", "status": "running"}, {"action": "keywords", "label": "Keywords", "status": "waiting"}, {"action": "mapping", "label": "Map", "status": "done"}]
    b = SimpleNamespace(id=999003, seo_autopilot={"live": {"running": True, "started": "T7", "current": "audit", "updated": now, "steps": steps}})
    assert sa.request_skip(Db(), b, "mapping", "Sam")["ok"] is False  # finished steps cannot be skipped
    assert sa.request_skip(Db(), b, "keywords", "Sam")["ok"] is True
    live = {"running": True, "started": "T7", "current": "audit"}
    sa._check_stop(b, live)  # the running step is not the skipped one: no exception
    assert sa.request_skip(Db(), b, "audit", "Sam")["ok"] is True
    try:
        sa._check_stop(b, live)
        raise AssertionError("should skip")
    except sa.StepSkip:
        pass
    assert not isinstance(sa.StepSkip(), Exception) and b.seo_autopilot["live"]["skip_asked"] == ["audit", "keywords"]
    sa._SKIPS.pop("T7", None)


def test_the_agent_comes_back_soon_while_it_has_work_and_later_when_it_has_none(monkeypatch):
    from types import SimpleNamespace
    from app.services import seo_autopilot as sa
    b = SimpleNamespace(id=1)
    monkeypatch.setattr(sa, "work_left", lambda db, b: 5)
    assert sa.wake_after(None, b) == sa.WAKE_BUSY_MINUTES == 30
    monkeypatch.setattr(sa, "work_left", lambda db, b: 0)
    assert sa.wake_after(None, b) == sa.WAKE_QUIET_MINUTES == 180
