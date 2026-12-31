"""Publishing without asking: only what the owner switched on, only the routine items, never the backlog or a health business (offline)."""
from datetime import datetime, timedelta, timezone

import pytest

from app.db import SessionLocal
from app.models import AgentTask, Business, Post, Review
from app.services import agent, ai, auto_publish, autopilot as ap
from test_autopilot import FakeGoogle, fake_ai, fake_google, link, project  # noqa: F401 - fixtures


@pytest.fixture(autouse=True)
def _leave_nothing_waiting():
    """The publisher reads every project: an item left scheduled here would be picked up by a later test once its time (or retry time) comes."""
    yield
    with SessionLocal() as db:
        for t in db.query(AgentTask).filter(AgentTask.status == "scheduled"):
            t.status = "rejected"
        db.commit()


def _setup(db, project, monkeypatch, **auto):
    fake_ai(monkeypatch)
    monkeypatch.setattr(ai, "complete", lambda system, user, **kw: "Thank you so much, we hope to see you again soon.")
    b = link(db, project)
    ap.save_settings(db, b, {"enabled": True, "posts_per_week": 1, "post_days": list(ap.DAYS), "keywords": False, "profile": False, **auto}, "Meera")
    db.commit()
    return b


def _review(db, project, ext, rating=5, body="Lovely outfit", at=None):
    at = at or datetime.now(timezone.utc) + timedelta(seconds=1)
    db.add(Review(business_id=project, external_id=ext, author=ext, rating=rating, body=body, reply_status="none", review_at=at, review_date=at.date()))
    db.commit()


def _replies():
    return [c for c in FakeGoogle.calls if c[0] == "reply"]


def test_it_is_off_until_switched_on(project, monkeypatch):
    db = SessionLocal()
    try:
        b = _setup(db, project, monkeypatch)
        _review(db, project, "a")
        ap.run_job(db, b)
        assert FakeGoogle.calls == [] and {t.status for t in db.query(AgentTask).filter_by(business_id=project)} == {"pending"}
    finally:
        db.close()


def test_only_a_new_five_star_review_without_a_complaint_is_answered_by_itself(project, monkeypatch):
    db = SessionLocal()
    try:
        b = _setup(db, project, monkeypatch, auto_replies=True, posts_per_week=0)
        _review(db, project, "good")
        _review(db, project, "four", rating=4)
        _review(db, project, "grumble", body="Nice clothes but the delivery was late")
        _review(db, project, "old", at=datetime.now(timezone.utc) - timedelta(days=30))
        ap.run_job(db, b)
        sent = {r.external_id for r in db.query(Review).filter_by(business_id=project, reply_status="posted")}
        assert sent == {"good"} and len(_replies()) == 1
        t = next(t for t in db.query(AgentTask).filter_by(business_id=project, status="applied"))
        assert t.decided_by == "auto: Meera" and t.detail["auto"] is True
    finally:
        db.close()


def test_drafts_that_were_already_waiting_are_left_alone(project, monkeypatch):
    db = SessionLocal()
    try:
        b = _setup(db, project, monkeypatch, posts_per_week=0)
        _review(db, project, "a")
        agent.draft_review_replies(db, b)
        ap.save_settings(db, b, {"auto_replies": True}, "Meera")
        db.commit()
        ap.run_job(db, b)
        assert _replies() == []
    finally:
        db.close()


def test_a_post_is_scheduled_by_itself_and_switching_off_stops_it(project, monkeypatch):
    db = SessionLocal()
    try:
        b = _setup(db, project, monkeypatch, auto_posts=True, replies=False)
        ap.run_job(db, b)
        t = db.query(AgentTask).filter_by(business_id=project, kind="gbp_post").one()
        assert t.status == "scheduled" and t.detail["approved_by"] == "auto: Meera" and FakeGoogle.calls == []
        ap.save_settings(db, b, {"auto_posts": False})
        t.detail = {**t.detail, "publish_at": (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()}
        db.commit()
        assert ap.publish_due(db) == 0 and FakeGoogle.calls == []
        db.refresh(t)
        assert t.status == "pending" and db.get(Post, t.detail["post_id"]).status == "draft"
    finally:
        db.close()


def test_a_post_with_a_price_or_offer_waits(project, monkeypatch):
    db = SessionLocal()
    try:
        b = _setup(db, project, monkeypatch, auto_posts=True, replies=False)
        monkeypatch.setattr(ai, "complete_json", lambda system, user, **kw: {"posts": [{"title": "T", "body": "Get 20% off every designer lehenga in Pune this week, book your trial today.", "cta_type": "BOOK"}]})
        ap.run_job(db, b)
        assert db.query(AgentTask).filter_by(business_id=project, kind="gbp_post").one().status == "pending"
    finally:
        db.close()


def test_a_health_business_can_never_switch_it_on(project, client, monkeypatch):
    db = SessionLocal()
    try:
        link(db, project)
        b = db.get(Business, project)
        b.primary_category = "Skin care clinic"
        db.commit()
        res = client.put(f"/api/v1/businesses/{project}/autopilot/settings", json={"enabled": True, "auto_replies": True})
        assert res.status_code == 409 and "approval" in res.json()["detail"]
        ap.save_settings(db, b, {"enabled": True, "auto_replies": True}, "x")  # even a saved setting does not count
        assert auto_publish.allowed(b, "review_reply") is False
    finally:
        db.close()
