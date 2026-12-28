"""The Clear cache button drops what is rebuilt by itself and keeps everything the person saved."""
from app.db import SessionLocal
from app.models import Business, Keyword, SearchSnapshot


def _project(client):
    return client.post("/api/v1/businesses", json={"name": "Cache Co", "website": "https://cache.example/"}).json()["id"]


def test_it_drops_the_remembered_readings_and_keeps_the_saved_work(client):
    bid = _project(client)
    with SessionLocal() as db:
        db.add(SearchSnapshot(business_id=bid, kind="insights", payload={"search_console": {"state": "ok"}}))
        db.add(Keyword(business_id=bid, keyword="keep me"))
        b = db.get(Business, bid)
        b.seo_autopilot = {"site_overview": {"score": 80}, "audit_summary": {"score": 80}, "audit_trend": [{"day": "2026-12-01", "score": 70}], "runs": [{"at": "2026-12-01T00:00:00+00:00"}], "enabled": True}
        db.commit()
    r = client.post(f"/api/v1/businesses/{bid}/clear-cache")
    assert r.status_code == 200
    assert r.json()["cleared"]["google_readings"] == 1
    with SessionLocal() as db:
        assert db.query(SearchSnapshot).filter_by(business_id=bid).count() == 0
        assert db.query(Keyword).filter_by(business_id=bid, keyword="keep me").count() == 1
        ap = db.get(Business, bid).seo_autopilot
        assert ap["site_overview"] and ap["audit_summary"]  # what the last audit found is kept
        assert ap["audit_trend"] and ap["runs"] and ap["enabled"] is True


def test_it_waits_while_the_autopilot_is_running(client):
    bid = _project(client)
    with SessionLocal() as db:
        b = db.get(Business, bid)
        b.seo_autopilot = {"live": {"running": True}, "site_overview": {"score": 1}}
        db.commit()
    r = client.post(f"/api/v1/businesses/{bid}/clear-cache")
    assert r.status_code == 409 and "running" in r.json()["detail"]
    with SessionLocal() as db:
        assert "site_overview" in db.get(Business, bid).seo_autopilot
