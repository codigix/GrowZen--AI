"""A send whose answer was lost is checked on Google and never resent by itself."""
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from app.db import SessionLocal
from app.models import AgentTask, Business, Post
from app.services import gbp, reconcile
from test_autopilot import link, project  # noqa: F401 - fixtures


class Shown:
    posts: list = []

    def __init__(self, conn):
        pass

    def local_posts(self, account, location):
        return self.posts


def _held(bid):
    old = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
    with SessionLocal() as db:
        p = Post(business_id=bid, body="Lehengas on rent in Wagholi this week.", status="scheduled")
        db.add(p)
        db.flush()
        t = AgentTask(business_id=bid, agent="gbp", kind="gbp_post", title="Post", status="unknown", requires_approval=True, detail={"post_id": p.id},
                      result={"since": old, "looked_at": old, "looks": 2})
        db.add(t)
        db.commit()
        return t.id, p.id


def test_only_answers_that_could_have_arrived_are_unknown():
    assert reconcile.lost(httpx.ReadTimeout("x"))
    assert not reconcile.lost(httpx.ConnectError("x")) and not reconcile.lost(gbp.GbpError("refused"))


@pytest.mark.parametrize("there", [True, False])
def test_found_is_done_and_missing_goes_back_to_a_person(client, project, monkeypatch, there):
    with SessionLocal() as db:
        link(db, project)
    tid, pid = _held(project)
    now = datetime.now(timezone.utc).isoformat()
    Shown.posts = [{"name": "accounts/1/locations/2/localPosts/9", "summary": gbp.post_summary("Lehengas on rent in Wagholi this week."), "createTime": now}] if there else []
    monkeypatch.setattr(gbp, "GbpClient", Shown)
    with SessionLocal() as db:
        assert reconcile.run(db) >= 1
        assert db.get(AgentTask, tid).status == ("applied" if there else "pending")
        assert db.get(Post, pid).status == ("published" if there else "draft")
