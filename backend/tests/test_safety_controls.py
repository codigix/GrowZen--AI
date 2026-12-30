"""Pause holds what would go to Google on its own, and reviews about serious matters are flagged."""
from datetime import datetime, timedelta, timezone

from app.db import SessionLocal
from app.models import AgentTask, Business, Post
from app.services import auto_publish, autopilot as ap
from test_autopilot import project  # noqa: F401 - fixture


def _scheduled(bid, due):
    with SessionLocal() as db:
        p = Post(business_id=bid, body="A post waiting for its time.", status="scheduled", scheduled_for=due)
        db.add(p)
        db.flush()
        t = AgentTask(business_id=bid, agent="gbp", kind="gbp_post", title="Post", status="scheduled", requires_approval=True,
                      detail={"post_id": p.id, "publish_at": due.isoformat(), "approved_by": "owner"})
        db.add(t)
        db.commit()
        return t.id, p.id


def _pause(client, bid, paused):
    assert client.put(f"/api/v1/businesses/{bid}/autopilot/settings", json={"paused": paused}).status_code == 200


def test_paused_holds_scheduled_items_and_resuming_asks_again_for_late_ones(client, project):
    now = datetime.now(timezone.utc)
    late, late_post = _scheduled(project, now - timedelta(hours=1))
    later, _ = _scheduled(project, now + timedelta(days=2))
    _pause(client, project, True)
    with SessionLocal() as db:
        ap.publish_due(db)
        assert db.get(AgentTask, late).status == "scheduled"
        assert not auto_publish.allowed(db.get(Business, project), "gbp_post")
    _pause(client, project, False)
    with SessionLocal() as db:
        assert db.get(AgentTask, late).status == "pending" and db.get(Post, late_post).status == "draft"
        assert db.get(AgentTask, later).status == "scheduled"
        db.get(AgentTask, later).status = "rejected"  # leave nothing for other tests to publish
        db.commit()


def test_serious_reviews_are_flagged_and_ordinary_ones_are_not():
    assert auto_publish.risk_flags("The staff harassed me and I will go to the police") == ["legal", "harassment or discrimination"]
    assert auto_publish.risk_flags("Lovely collection, friendly staff and on time") == []
