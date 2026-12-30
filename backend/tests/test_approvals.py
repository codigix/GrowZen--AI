"""An approval covers exactly what was approved, for a limited time."""
from datetime import datetime, timedelta, timezone

from app.db import SessionLocal
from app.models import AgentTask, Approval, Post
from app.services import approvals
from test_autopilot import project  # noqa: F401 - fixture


def _approved(bid):
    with SessionLocal() as db:
        p = Post(business_id=bid, body="The text the owner read.", status="draft")
        db.add(p)
        db.flush()
        t = AgentTask(business_id=bid, agent="gbp", kind="gbp_post", title="Post", status="pending", requires_approval=True, detail={"post_id": p.id})
        db.add(t)
        db.flush()
        approvals.record(db, t, "owner")
        db.commit()
        return t.id, p.id


def test_unchanged_is_covered_and_a_change_is_not(client, project):
    tid, pid = _approved(project)
    with SessionLocal() as db:
        t = db.get(AgentTask, tid)
        assert approvals.problem(db, t, True) is None
        db.get(Post, pid).image_url = "https://x.example/added-while-sending.jpg"
        assert approvals.problem(db, t, True) is None
        db.get(Post, pid).body = "Another text."
        assert "changed" in approvals.problem(db, t, True)


def test_a_missed_time_expires_and_history_is_listed(client, project):
    tid, _ = _approved(project)
    with SessionLocal() as db:
        db.query(Approval).filter(Approval.task_id == tid).one().expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        t = db.get(AgentTask, tid)
        assert "expired" in approvals.problem(db, t, True)
        assert approvals.problem(db, t, False) is None  # a person sending it by hand
    rows = client.get(f"/api/v1/businesses/{project}/autopilot/approvals").json()
    assert rows[0]["task_id"] == tid and rows[0]["text"] == "The text the owner read."
