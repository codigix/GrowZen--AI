"""A quick audit: any website, no project and no onboarding. The scan belongs to the person who ran it."""


def test_a_quick_audit_is_never_written_to_the_database(client):
    from sqlalchemy import func, select

    from app.db import SessionLocal
    from app.models import Audit
    with SessionLocal() as s:
        before = s.scalar(select(func.count()).select_from(Audit))
    r = client.post("/api/v1/website-audits/quick", json={"url": "https://quick-audit.example/", "crawl_pages": 2})
    assert r.status_code == 202, r.text
    token = r.json()["id"]
    assert isinstance(token, str) and not token.isdigit()
    st = client.get(f"/api/v1/website-audits/quick/{token}")
    assert st.status_code == 200 and st.json()["status"] in ("queued", "running", "done", "failed")
    with SessionLocal() as s:
        assert s.scalar(select(func.count()).select_from(Audit)) == before  # nothing was stored
    assert client.get("/api/v1/website-audits/quick").status_code in (404, 405, 422)  # no list of past audits


def test_a_quick_audit_is_not_open_to_someone_else(client):
    import time

    import jwt
    from starlette.testclient import TestClient

    from app.main import app
    token = client.post("/api/v1/website-audits/quick", json={"url": "https://private-quick.example/", "crawl_pages": 2}).json()["id"]
    other = TestClient(app)
    other.cookies.set("crm_session", jwt.encode({"sub": "777", "exp": int(time.time()) + 3600}, "test-secret-0123456789-abcdefghijklmnop", algorithm="HS256"))
    assert other.get(f"/api/v1/website-audits/quick/{token}").status_code == 404
    assert client.get("/api/v1/website-audits/quick/not-a-real-token").status_code == 404


def test_the_full_report_is_built_only_from_what_the_audit_stored(client):
    from datetime import datetime, timezone

    from app.models import Audit
    page = {"url": "https://rep.example/", "status": 200, "title": "Home", "title_length": 4, "meta_description": "", "meta_description_length": 0, "h1_count": 1, "word_count": 120,
            "images": 4, "images_missing_alt": 2, "has_viewport": True, "noindex": False, "schema_types": ["Organization"], "canonical": "https://rep.example/", "inbound": 0,
            "internal_out": 3, "depth": 0, "elapsed_ms": 400, "javascript_only": False}
    lh = {"scores": {"performance": 61, "seo": 90, "accessibility": 80, "best_practices": 70}, "metrics": {"lcp": "3.1 s", "fcp": "1.2 s", "cls": "0.02", "tbt": "310 ms", "si": "2.0 s"}, "opportunities": [{"title": "Serve images in next-gen formats", "savings_ms": 900}]}
    from app.services import quick_store
    uid = str(client.get("/api/v1/me").json()["id"])
    a = Audit(kind="website", target="https://rep.example/", status="done", score=70, finished_at=datetime.now(timezone.utc), issues=[],
              result={"crawl": {"start_url": "https://rep.example/", "pages": [page], "https": True, "sitemap": False, "robots_txt": True}, "pagespeed_devices": {"mobile": lh}})
    aid = quick_store.put(uid, a)
    r = client.get(f"/api/v1/website-audits/quick/{aid}/report")
    assert r.status_code == 200, r.text
    d = r.json()
    cats = {c["key"]: c["score"] for c in d["categories"]}
    assert cats["performance"] == 61 and cats["ux"] == 75 and cats["offpage"] is None  # authority was never measured: no number is made up
    lcp = next(v for v in d["performance"]["mobile"]["vitals"] if v["key"] == "lcp")
    assert lcp["status"] == "needs_improvement" and d["performance"]["desktop"] is None
    assert d["technical"]["facts"]["response_ms"] == 400 and d["onpage"]["content"]["with_meta"] == 0
    assert d["roadmap"][0]["week"] == "Week 1" and any("Domain authority" in x for x in d["not_measured"])
