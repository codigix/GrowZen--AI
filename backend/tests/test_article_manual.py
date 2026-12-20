"""Paste my own blog: a blog written outside the app is saved as a draft (no AI writing) and then edited, scheduled and published like any other."""
import pytest

PARA = " ".join(["Digital marketing helps a small business reach the right people at the right time."] * 4)


@pytest.fixture()
def bid(client):
    return client.post("/api/v1/businesses", json={"name": "Manual Co", "website": "https://manual.example/"}).json()["id"]


def url(bid, path=""):
    return f"/api/v1/businesses/{bid}/articles{path}"


def test_pasted_html_is_saved_as_a_finished_draft_with_an_h1_and_checks(client, bid):
    r = client.post(url(bid, "/manual"), json={
        "title": "How to choose a digital marketing agency", "keyword": "Digital  Marketing Agency",
        "secondary_keywords": ["SEO services", "digital marketing agency", "seo services"], "meta_description": "Pick the right agency.",
        "body": f"<h2>Why it matters</h2><p style='color:red'>{PARA}</p><ul><li>Point one</li></ul><iframe src='x'></iframe>"})
    assert r.status_code == 201, r.text
    a = r.json()
    assert a["status"] == "completed" and a["keyword"] == "digital marketing agency"
    assert a["secondary_keywords"] == ["seo services"]  # cleaned, deduped, primary left out
    assert a["title"] == "How to choose a digital marketing agency" and a["meta_description"] == "Pick the right agency."
    assert a["body"].startswith("<h1>How to choose a digital marketing agency</h1>")
    assert "<h2>Why it matters</h2>" in a["body"] and "<iframe" not in a["body"] and "style=" not in a["body"]
    assert a["slug"] == "digital-marketing-agency" and a["stats"]["source"] == "manual" and a["stats"]["words"] > 50
    assert isinstance(a["warnings"], list)
    listed = {x["id"]: x for x in client.get(url(bid)).json()["articles"]}
    assert listed[a["id"]]["publishing_status"] == "draft"  # shows under Written, Not Posted; publish / schedule are the existing steps


def test_plain_text_becomes_paragraphs_and_an_existing_h1_is_kept(client, bid):
    a = client.post(url(bid, "/manual"), json={"title": "Plain text blog", "keyword": "plain blog", "body": f"First line here.\n\n{PARA}\nLast line."}).json()
    assert "<p>First line here.</p>" in a["body"] and a["body"].count("<p>") == 3 and a["body"].startswith("<h1>Plain text blog</h1>")
    b2 = client.post(url(bid, "/manual"), json={"title": "Own heading", "keyword": "plain blog", "body": f"<h1>My own H1</h1><p>{PARA}</p>"}).json()
    assert b2["body"].count("<h1>") == 1 and "My own H1" in b2["body"]
    assert b2["slug"] == "plain-blog-2"  # "plain-blog" is taken by the first one: never a clash


def test_missing_fields_are_refused(client, bid):
    assert client.post(url(bid, "/manual"), json={"title": "ab", "keyword": "k", "body": "short"}).status_code == 422


def test_slug_from_the_title_label_lines_left_out_and_the_title_line_becomes_the_h1(client, bid):
    a = client.post(url(bid, "/manual"), json={"title": "Best SEO Tips for 2027", "keyword": "seo tips", "slug": "Best SEO Tips for 2027",
                                                "body": f"<p>Best SEO Tips for 2027</p><p>Meta description: Short summary.</p><h2>Start here</h2><p>{PARA}</p>"}).json()
    assert a["slug"] == "best-seo-tips-for-2027"
    visible = a["body"].split("<script")[0]  # the JSON-LD schema repeats the title for Google
    assert visible.count("Best SEO Tips for 2027") == 1 and visible.startswith("<h1>Best SEO Tips for 2027</h1>")
    assert "Meta description:" not in a["body"] and "<h2>Start here</h2>" in a["body"]


def test_extract_takes_labelled_lines_and_the_h1_as_written(client, bid, monkeypatch):
    from app.services import articles as svc
    monkeypatch.setattr(svc, "_chat", lambda *a, **k: (_ for _ in ()).throw(AssertionError("no AI call needed")))
    body = (f"<h1>How to Pick a Dentist in Pune</h1><p>Focus keyword: Dentist in Pune</p><p>Secondary keywords: dental clinic pune, root canal pune</p>"
            f"<p>Meta description: Find a good dentist in Pune with these five checks.</p><p>{PARA}</p>")
    r = client.post(url(bid, "/manual/extract"), json={"body": body}).json()
    assert r["title"] == "How to Pick a Dentist in Pune" and r["keyword"] == "dentist in pune"
    assert r["secondary"] == ["dental clinic pune", "root canal pune"] and r["meta"] == "Find a good dentist in Pune with these five checks."
    assert r["slug"] == "how-to-pick-a-dentist-in-pune" and all(r["found"].values()) and r["labels_removed"] == 3 and r["ai"] is False


def test_extract_asks_the_ai_only_for_what_is_missing_and_never_returns_rewritten_text(client, bid, monkeypatch):
    from app.services import articles as svc
    seen = []
    monkeypatch.setattr(svc, "_chat", lambda prompt, **k: seen.append(prompt) or '{"title": "AI title", "primary": "Digital Marketing", "secondary": ["seo services", "digital marketing"], "meta": "AI meta."}')
    r = client.post(url(bid, "/manual/extract"), json={"body": f"<h1>My Own Title</h1><p>{PARA}</p>"}).json()
    assert len(seen) == 1 and PARA[:60] in seen[0]
    assert r["title"] == "My Own Title" and r["found"]["title"] is True  # the H1 wins over the AI
    assert r["keyword"] == "digital marketing" and r["secondary"] == ["seo services"] and r["meta"] == "AI meta." and r["found"]["meta"] is False
    assert r["body"] == f"<h1>My Own Title</h1><p>{PARA}</p>"  # the blog text comes back as it was pasted


def test_seo_metadata_block_goes_into_the_fields_and_only_the_main_content_is_kept(client, bid, monkeypatch):
    from app.services import articles as svc
    monkeypatch.setattr(svc, "_chat", lambda *a, **k: '{"secondary": ["kitchen ergonomics", "modular kitchen pune"]}')
    h1 = "Beyond Beautiful Interiors: The Science of Creating a Kitchen That Works Around Your Lifestyle"
    pasted = ("SEO Metadata\nSEO Title: Modular Kitchen Design: Creating a Kitchen Around Your Lifestyle\n"
              f"H1: {h1}\nMeta Description: Explore modular kitchen design in Pune and PCMC.\nURL Slug: modular-kitchen-design-pune-pcmc\n"
              f"Primary Keyword: Modular Kitchen Design\n{h1}\n{PARA}")
    r = client.post(url(bid, "/manual/extract"), json={"body": pasted}).json()
    assert r["title"] == "Modular Kitchen Design: Creating a Kitchen Around Your Lifestyle" and r["blog_title"] == h1
    assert r["keyword"] == "modular kitchen design" and r["slug"] == "modular-kitchen-design-pune-pcmc" and r["meta"] == "Explore modular kitchen design in Pune and PCMC."
    assert r["labels_removed"] == 6 and r["body"] == f"<h1>{h1}</h1>\n<p>{PARA}</p>"  # only the main content, its first line the H1
    for gone in ("SEO Metadata", "SEO Title:", "H1:", "Meta Description:", "URL Slug:", "Primary Keyword:"):
        assert gone not in r["body"]
    a = client.post(url(bid, "/manual"), json={"title": r["title"], "blog_title": r["blog_title"], "keyword": r["keyword"], "slug": r["slug"],
                                                "secondary_keywords": r["secondary"], "meta_description": r["meta"], "body": r["body"]}).json()
    visible = a["body"].split("<script")[0]
    assert a["title"] == r["title"] and a["stats"]["blog_title"] == h1 and visible.count("<h1>") == 1 and visible.startswith("<h1>Beyond Beautiful Interiors")
    assert a["slug"] == "modular-kitchen-design-pune-pcmc"


def test_extract_without_ai_still_fills_every_field(client, bid, monkeypatch):
    from app.services import articles as svc
    monkeypatch.setattr(svc, "_chat", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("Claude API is not configured")))
    r = client.post(url(bid, "/manual/extract"), json={"body": f"Growing a Garden in Small Spaces\n\n{PARA}"}).json()
    assert r["title"] == "Growing a Garden in Small Spaces" and r["keyword"] == "growing a garden in small"
    assert r["meta"].startswith("Digital marketing helps") and len(r["meta"]) <= 160 and r["slug"] == "growing-a-garden-in-small-spaces" and r["ai"] is False
