"""The client is told what changed, only after it is switched on; disconnecting cancels the access and holds what was scheduled."""
from datetime import datetime, timedelta, timezone

from app.db import SessionLocal
from app.models import AgentTask, Business, Post
from app.services import client_notice, gbp
from app.services.activity import log
from test_autopilot import link, project  # noqa: F401 - fixture


def test_only_changes_after_the_switch_are_mailed_once(client, project, monkeypatch):
    sent = []
    monkeypatch.setattr(client_notice, "mail_ready", lambda: True)
    monkeypatch.setattr(client_notice, "send_email", lambda to, subject, body, **kw: sent.append((to, body)) or True)
    url = f"/api/v1/businesses/{project}/autopilot/settings"
    assert client.put(url, json={"client_notice": True}).status_code == 422  # no email yet
    with SessionLocal() as db:
        log(db, "owner", "gbp_media_deleted", project)
        db.commit()
    assert client.put(url, json={"client_email": "owner@client.example", "client_notice": True}).status_code == 200
    with SessionLocal() as db:
        log(db, "owner", "gbp_categories_updated", project)
        db.commit()
        client_notice.send_due(db)
        client_notice.send_due(db)
    assert len(sent) == 1 and sent[0][0] == "owner@client.example"
    assert "categories" in sent[0][1] and "removed" not in sent[0][1]
    client.put(url, json={"client_notice": False})


def test_disconnect_revokes_at_google_and_holds_scheduled_items(client, project, monkeypatch):
    asked = []
    monkeypatch.setattr(gbp, "revoke", lambda conn: asked.append(conn.id) or True)
    with SessionLocal() as db:
        cid = link(db, project).connection_id
        p = Post(business_id=project, body="Waiting for its time.", status="scheduled")
        db.add(p)
        db.flush()
        due = datetime.now(timezone.utc) + timedelta(days=1)
        t = AgentTask(business_id=project, agent="gbp", kind="gbp_post", title="Post", status="scheduled", requires_approval=True, detail={"post_id": p.id, "publish_at": due.isoformat()})
        db.add(t)
        db.commit()
        tid = t.id
    assert client.delete(f"/api/v1/connections/{cid}").status_code == 204
    with SessionLocal() as db:
        assert asked == [cid] and db.get(AgentTask, tid).status == "pending"
