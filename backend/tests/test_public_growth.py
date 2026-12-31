"""The landing page's growth panel: public, and only bevisibe's own project (never a client's)."""
from fastapi.testclient import TestClient

from app.main import app
from app.services import public_growth


def test_public_growth_is_open_and_only_bevisibes_own_project():
    public_growth._cache.update(at=0.0, data=None)
    with TestClient(app) as c:
        r = c.get("/api/v1/public/growth")
    assert r.status_code == 200
    body = r.json()
    if body["found"]:
        assert body["host"] == public_growth.OWN_HOST
        assert set(body) >= {"seo", "local", "site_audit", "actions", "tracked_days"}
        assert body["actions"]["verified"] <= body["actions"]["total"]


def test_host_is_matched_exactly():
    assert public_growth._host("https://www.bevisibe.codigixinfotech.com/x") == public_growth.OWN_HOST
    assert public_growth._host("https://bevisibe.codigixinfotech.com.evil.example") != public_growth.OWN_HOST
