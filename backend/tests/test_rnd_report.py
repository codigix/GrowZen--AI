"""The R&D audit of a project is built from what the project holds: nothing is made up, and what is missing is listed."""
from datetime import datetime, timezone


def _site(bid):
    from app.db import SessionLocal
    from app.models import Audit
    page = {"url": "https://rnd.example/", "status": 200, "title": "Home", "title_length": 4, "meta_description": "", "meta_description_length": 0, "h1_count": 1, "word_count": 120,
            "images": 2, "images_missing_alt": 1, "has_viewport": True, "noindex": False, "schema_types": [], "canonical": "https://rnd.example/", "inbound": 0, "internal_out": 2, "depth": 0,
            "elapsed_ms": 300, "javascript_only": False}
    with SessionLocal() as s:
        a = Audit(kind="website", target="https://rnd.example/", status="done", score=70, workspace_id=bid, finished_at=datetime.now(timezone.utc), issues=[],
                  result={"crawl": {"start_url": "https://rnd.example/", "pages": [page], "https": True, "sitemap": False, "robots_txt": True}})
        s.add(a)
        s.commit()


def test_a_project_without_an_audit_says_what_is_missing(client):
    bid = client.post("/api/v1/businesses", json={"name": "Rnd Co", "website": "https://rnd.example/", "country": "OM", "languages": "English, Arabic"}).json()["id"]
    r = client.get(f"/api/v1/businesses/{bid}/rnd-report?authority=false")
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["website"] is None and d["audit"] is None
    assert d["market"]["country"] == "Oman" and d["market"]["rtl"] is True and d["market"]["listing_sites"]
    assert any("Website audit" in m for m in d["not_measured"]) and any("Competitors" in m for m in d["not_measured"])
    assert len(d["plan"]) == 12 and d["plan"][0]["week"] == 1


def test_a_project_with_an_audit_gets_its_findings_in_the_plan(client):
    bid = client.post("/api/v1/businesses", json={"name": "Rnd Two", "website": "https://rnd.example/"}).json()["id"]
    _site(bid)
    d = client.get(f"/api/v1/businesses/{bid}/rnd-report?authority=false").json()
    assert d["audit"] and d["website"]["host"] == "rnd.example"
    assert any("rnd.example" in t for w in d["plan"] if w["week"] == 3 for t in w["tasks"])  # the on-page week names the real page


def test_competitor_review_uses_only_what_the_crawl_measured(client, monkeypatch):
    from app.db import SessionLocal
    from app.models import Competitor
    from app.services import crawler
    bid = client.post("/api/v1/businesses", json={"name": "Rnd Three", "website": "https://rnd.example/", "services": [{"name": "Garden Pots"}]}).json()["id"]
    _site(bid)
    with SessionLocal() as s:
        s.add(Competitor(business_id=bid, name="Rival", website="https://rival.example/"))
        s.add(Competitor(business_id=bid, name="Down", website="https://down.example/"))
        s.commit()

    def fake(url, max_pages=25, timeout=15, **kw):
        if "down" in url:
            raise RuntimeError("unreachable")
        return {"https": True, "sitemap_pages": 40, "pages": [
            {"status": 200, "title": "Rival", "lang": "ar", "hreflang": 1, "schema_types": ["FAQPage"], "question_headings": 2, "mentions_contact": True, "word_count": 300, "h1": "Rival"},
            {"status": 200, "title": "Wholesale Planters", "h1": "Wholesale Planters", "lang": "en"}]}
    monkeypatch.setattr(crawler, "crawl", fake)
    d = client.get(f"/api/v1/businesses/{bid}/rnd-report?authority=false&review=true").json()
    rv = {r["name"]: r for r in d["reviews"]}
    assert rv["Rival"]["reachable"] and rv["Rival"]["languages"] == ["ar", "en"] and rv["Rival"]["faq_pages"] == 1 and rv["Rival"]["sitemap_pages"] == 40
    assert rv["Down"]["reachable"] is False
    assert any("Wholesale Planters" == c["topic"] for c in d["calendar"])
    assert any(c["topic"] == "Garden Pots" for c in d["calendar"])
    assert not any("Competitor website review" in m for m in d["not_measured"])
