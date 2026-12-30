"""Verifies the GET /api/v1/businesses/{id}/overview optimization: the unused `business` field (shown by a frontend
consumer audit to be read by no screen) is dropped from the response, and `overall()` no longer recomputes
`audits.latest()` a second time. Every other section must keep returning exactly what it returned before."""
from datetime import date, timedelta

from app.db import SessionLocal
from app.models import AgentTask, Business, InsightDay, Lead, Post, Review
from app.services import audits, site_overview
from app.services.profile_score import score_profile


def _project(client, **extra):
    r = client.post("/api/v1/businesses", json={"name": "Asha Rentals", "city": "Pune", **extra})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _fill(bid):
    """A business with the kind of data that made the old response huge: a sizeable seo_autopilot blob,
    gbp_status, services, reviews, posts, leads, insights and pending tasks."""
    db = SessionLocal()
    try:
        b = db.get(Business, bid)
        b.seo_autopilot = {"site_overview": {"at": "2026-01-01T00:00:00+00:00", "score": 72, "pages_read": 12,
                                              "areas": {"technical": {"critical": 1, "serious": 2, "warning": 3}}},
                            "history": ["x" * 500] * 50}  # the bulk the real data had: large and irrelevant to this response
        b.gbp_status = {"open_status": "open", "live": {"junk": "y" * 500}}
        b.services = [{"name": "Lehenga rental", "price": 999}, {"name": "Sherwani rental"}]
        db.add_all([
            Review(business_id=bid, rating=5, reply_status="posted"),
            Review(business_id=bid, rating=4, reply_status="posted"),
            Review(business_id=bid, rating=3, reply_status="none"),
            Post(business_id=bid, body="hi", status="published", published_at=date.today()),
            Lead(business_id=bid, lead_date=date.today() - timedelta(days=1)),
            Lead(business_id=bid, lead_date=date.today() - timedelta(days=40)),  # outside the 30-day window
            AgentTask(business_id=bid, agent="gbp", kind="profile_edit", title="Fix hours", status="pending"),
            AgentTask(business_id=bid, agent="gbp", kind="profile_edit", title="Reply to review", status="approved"),
            InsightDay(business_id=bid, day=date.today() - timedelta(days=5), calls=3, directions=1, website_clicks=2),
            InsightDay(business_id=bid, day=date.today() - timedelta(days=40), calls=7, directions=2, website_clicks=1),  # in the previous 30 days, not the last 30
        ])
        db.commit()
    finally:
        db.close()


def test_overview_drops_the_unused_business_field_but_keeps_everything_else(client):
    bid = _project(client)
    _fill(bid)
    d = client.get(f"/api/v1/businesses/{bid}/overview").json()

    assert "business" not in d  # the frontend's Overview screen never reads it; this is the intended contract change

    db = SessionLocal()
    try:
        b = db.get(Business, bid)
        expected_profile = score_profile(b, audits.profile_stats(db, b))
        expected_latest = audits.latest(db, b, with_result=False)
        assert d["profile"] == {"score": expected_profile.score, "factors": expected_profile.factors,
                                 "top_fixes": expected_profile.top_fixes, "alerts": expected_profile.alerts}
        assert d["overall"] == audits.overall(db, b, expected_latest)
        assert d["seo_score"] == audits.seo_score(db, b, expected_latest)
        assert d["last_audit"] == site_overview.last_audit(b)
    finally:
        db.close()

    assert d["insights"]["last_30"] == {"calls": 3, "directions": 1, "website_clicks": 2}
    assert d["insights"]["previous_30"] == {"calls": 7, "directions": 2, "website_clicks": 1}
    assert len(d["daily"]) == 1 and d["daily"][0]["calls"] == 3
    assert d["leads_30"] == 1
    assert len(d["pending_tasks"]) == 1 and d["pending_tasks"][0]["status"] == "pending"


def test_overall_is_not_recomputed_a_second_time(client, monkeypatch):
    """overview() used to call audits.latest() once directly and once more inside audits.overall(): the route must
    now call it exactly once and hand the result to overall()."""
    bid = _project(client)
    _fill(bid)
    calls = []
    real_latest = audits.latest

    def counted(db, b, with_result=True):
        calls.append(1)
        return real_latest(db, b, with_result=with_result)
    monkeypatch.setattr(audits, "latest", counted)

    assert client.get(f"/api/v1/businesses/{bid}/overview").status_code == 200
    assert len(calls) == 1
