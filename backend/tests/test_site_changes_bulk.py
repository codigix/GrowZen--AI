"""Several website changes can be handled in one request; a change in the wrong state is skipped, never forced."""
from app.db import SessionLocal
from app.models import SiteChange


def _project(client):
    return client.post("/api/v1/businesses", json={"name": "Bulk Co", "website": "https://bulk.example/"}).json()["id"]


def _change(bid, path, status):
    with SessionLocal() as db:
        ch = SiteChange(business_id=bid, url=f"https://bulk.example{path}", fields={"title": "T", "description": "D"}, status=status)
        db.add(ch)
        db.commit()
        return ch.id


def test_reject_several_at_once_and_skip_the_ones_that_cannot(client):
    bid = _project(client)
    a, b2, live = _change(bid, "/a", "manual"), _change(bid, "/b", "pending"), _change(bid, "/c", "verified")
    r = client.post(f"/api/v1/businesses/{bid}/site-changes/bulk", json={"ids": [a, b2, live, 999999], "action": "reject"})
    assert r.status_code == 200
    body = r.json()
    assert sorted(x["id"] for x in body["done"]) == sorted([a, b2]) and body["summary"] == {"rejected": 2}
    assert [s["id"] for s in body["skipped"]] == [live]
    with SessionLocal() as db:
        assert db.get(SiteChange, live).status == "verified" and db.get(SiteChange, a).status == "rejected"


def test_it_refuses_an_empty_or_unknown_request(client):
    bid = _project(client)
    assert client.post(f"/api/v1/businesses/{bid}/site-changes/bulk", json={"ids": [], "action": "apply"}).status_code == 422
    assert client.post(f"/api/v1/businesses/{bid}/site-changes/bulk", json={"ids": [1], "action": "delete"}).status_code == 422
