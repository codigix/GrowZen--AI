"""The Sync History page: how fresh Google's data is, what changed since an earlier day, and which reported searches are new."""
from datetime import datetime, timedelta, timezone

from app.db import SessionLocal
from app.models import ActivityLog, Business, Schedule
from app.routers.gbp_sync import _months

NOW = datetime.now(timezone.utc)


def _project(client, **live):
    bid = client.post("/api/v1/businesses", json={"name": "Asha Rentals", "primary_category": "Clothing rental service", "city": "Pune", "services": [{"name": "Lehenga rental"}]}).json()["id"]
    with SessionLocal() as db:  # SQLite gives a deleted project's number to the next one, and an earlier test's log lines and schedules with it
        for left in (ActivityLog, Schedule):
            db.query(left).filter_by(business_id=bid).delete()
        db.commit()
    if live:
        with SessionLocal() as db:
            db.get(Business, bid).gbp_status = {"live": {"synced_at": NOW.isoformat(), "errors": {}, **live}}
            db.commit()
    return bid, f"/api/v1/businesses/{bid}/gbp/sync-status"


def _log(bid, days, action="gbp_synced", **detail):
    with SessionLocal() as db:
        db.add(ActivityLog(business_id=bid, actor="Asha", action=action, detail=detail, created_at=NOW - timedelta(days=days)))
        db.commit()


def test_a_project_that_was_never_synced_says_so(client):
    _, url = _project(client)
    d = client.get(url).json()
    assert d["synced_at"] is None and d["parts"] == [] and d["searches"] == [] and d["linked"] is False and d["automatic"] is None


def test_parts_are_compared_with_an_earlier_day_and_searches_are_sorted(client):
    bid, url = _project(client, posts=[{"created": "2026-12-01T00:00:00Z"}, {"created": "2026-12-20T00:00:00Z"}], errors={"attributes": "Not allowed"},
                        search_keywords=[{"keyword": "Lehenga on rent", "impressions": 40}, {"keyword": "car wash", "impressions": 90}, {"keyword": "rental lehenga pune", "below": 15}])
    _log(bid, 0, posts=2, keywords=3)
    _log(bid, 3, posts=1, keywords=2, new_searches=["Lehenga on rent"])
    _log(bid, 60, posts=0, new_searches=["car wash"])
    d = client.get(url).json()
    p = {x["key"]: x for x in d["parts"]}
    assert (p["posts"]["count"], p["posts"]["before"], p["posts"]["latest"][:10]) == (2, 1, "2026-12-20") and p["attributes"]["error"] == "Not allowed" and p["services"]["before"] is None
    assert [(s["keyword"], s["new"], s["fits"]) for s in d["searches"]] == [("lehenga on rent", True, True), ("rental lehenga pune", False, True), ("car wash", False, False)]


def test_a_failed_sync_is_kept_in_the_history(client):
    bid, url = _project(client, posts=[])
    _log(bid, 2, "gbp_sync_failed", error="old")
    assert client.get(url).json()["failed"] is None  # a later sync worked
    _log(bid, -1, "gbp_sync_failed", error="Google said no")
    assert client.get(url).json()["failed"]["error"] == "Google said no"


def test_the_months_of_the_search_terms():
    assert _months(datetime(2026, 12, 30, tzinfo=timezone.utc)) == {"from": "2026-08-01", "to": "2026-11-30"}
    assert _months(datetime(2027, 1, 2, tzinfo=timezone.utc)) == {"from": "2026-09-01", "to": "2026-12-31"}


def test_the_page_of_another_owner_is_not_shown(client):
    from test_security import login, user
    user("gs1@x.in", "editor")
    user("gs2@x.in", "editor")
    a, _ = login("gs1@x.in")
    o, _ = login("gs2@x.in")
    _, url = _project(a)
    assert a.get(url).status_code == 200 and o.get(url).status_code == 404
