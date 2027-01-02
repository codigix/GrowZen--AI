"""The live state of the Google profile automation: a run is followed step by step, goes on without the page, can be stopped, and never seems to run after its server went away (offline)."""
import time
from datetime import timedelta

import pytest

from app.db import SessionLocal
from app.models import ActivityLog, AgentTask
from app.services import autopilot as ap, gmb_engine as engine, gmb_feed
from test_autopilot import fake_google, link, project  # noqa: F401 - fixtures
from test_gmb_engine import _now, _on, db, steps  # noqa: F401 - fixtures


def _live(client, bid):
    r = client.get(f"/api/v1/businesses/{bid}/gmb-engine/live")
    assert r.status_code == 200, r.text
    return r.json()


def _wait(client, bid, until, seconds=8):
    end = time.time() + seconds
    while time.time() < end:
        d = _live(client, bid)
        if until(d["run"] or {}):
            return d
        time.sleep(0.05)
    raise AssertionError(f"not reached: {d['run']}")


@pytest.fixture
def slow(steps, monkeypatch):
    """Each step waits for its turn: `slow.append(key)` lets it finish."""
    go: list[str] = []
    inner = {s[0]: s[4] for s in engine.STEPS}

    def held(key):
        def run(d, b):
            engine.say(b.id, f"Working on {key}", 1, 2)
            for _ in range(400):
                if key in go or "all" in go:
                    return inner[key](d, b)
                time.sleep(0.02)
            raise RuntimeError("never released")
        return run
    table = [(*s[:4], held(s[0])) for s in engine.STEPS]
    monkeypatch.setattr(engine, "STEPS", table)
    monkeypatch.setattr(engine, "_BY", {s[0]: s for s in table})
    yield go
    go.append("all")
    time.sleep(0.2)


def test_a_run_goes_on_in_the_background_and_is_followed_step_by_step(project, client, db, slow, steps):
    _on(db, project)
    db.commit()
    url = f"/api/v1/businesses/{project}/gmb-engine"
    assert _live(client, project)["run"] is None
    r = client.post(f"{url}/start", json={})
    assert r.status_code == 202 and r.json()["state"] == "running" and r.json()["plan"][0] == "sync"
    d = _wait(client, project, lambda x: x.get("now") == "sync" and x.get("stage"))
    assert d["run"]["stage"] == {"text": "Working on sync", "n": 1, "of": 2} and d["run"]["at"] and d["run"]["results"] == {}
    assert client.post(f"{url}/start", json={}).status_code == 409 and client.post(f"{url}/run", json={"step": "audit"}).status_code == 409
    slow.append("sync")
    d = _wait(client, project, lambda x: x.get("now") == "audit")
    assert d["run"]["results"]["sync"] == {"status": "ok", "note": "sync done"}
    slow.append("all")
    d = _wait(client, project, lambda x: x.get("state") == "done")
    assert list(d["run"]["results"]) == d["run"]["plan"] == steps and d["run"]["now"] is None and d["run"]["ended"] and d["run"]["stage"] is None
    titles = [x["title"] for x in d["feed"]]
    assert titles[0] == "Run finished" and "Run started" in titles and "Checked the profile" in titles


def test_stop_ends_the_run_after_the_step_it_is_at(project, client, db, slow, steps):
    _on(db, project)
    db.commit()
    url = f"/api/v1/businesses/{project}/gmb-engine"
    assert client.post(f"{url}/stop").status_code == 409
    client.post(f"{url}/start", json={})
    _wait(client, project, lambda x: x.get("now") == "sync")
    r = client.post(f"{url}/stop")
    assert r.status_code == 200 and r.json()["stopping"] is True
    slow.append("sync")
    d = _wait(client, project, lambda x: x.get("state") == "stopped")
    assert steps == ["sync"] and list(d["run"]["results"]) == ["sync"] and d["feed"][0]["title"] == "Run stopped"


def test_a_round_skips_what_is_not_due_and_one_step_can_run_alone(project, client, db, steps):
    b = _on(db, project)
    engine.run(db, b)
    steps.clear()
    url = f"/api/v1/businesses/{project}/gmb-engine/start"
    assert client.post(url, json={}).json()["plan"] == ["sync", "audit", "drafts", "ask"] + (["report"] if _now().day < 3 else [])
    _wait(client, project, lambda x: x.get("state") == "done")
    assert client.post(url, json={"step": "maps"}).json()["plan"] == ["maps"]
    _wait(client, project, lambda x: x.get("state") == "done" and x.get("plan") == ["maps"])
    ap.save_settings(db, b, {"enabled": False})
    db.commit()
    assert client.post(url, json={}).status_code == 409


def test_a_run_whose_server_went_away_is_interrupted_and_another_can_start(project, client, db, steps):
    b = _on(db, project)
    row = ActivityLog(actor="automatic", action="gmb_run", business_id=project, detail={"plan": ["sync", "audit"], "now": "sync", "state": "running", "proc": "another", "beat": _now().isoformat()})
    db.add(row)
    db.commit()
    assert _live(client, project)["run"]["state"] == "running"
    with pytest.raises(engine.Busy):
        engine.run(db, b)  # another server is at it
    assert b.id not in engine._busy
    row.detail = {**row.detail, "beat": (_now() - timedelta(minutes=5)).isoformat()}
    db.commit()
    run = _live(client, project)["run"]
    assert run["state"] == "interrupted" and run["now"] == "sync"
    assert engine.run(db, b)


def test_the_feed_leaves_out_other_departments_and_names_what_happened(project, client, db):
    link(db, project)
    mine = AgentTask(business_id=project, agent="gbp", kind="gbp_post", title="Post for Mon 04 Jan: Lehengas", status="scheduled", requires_approval=True, detail={})
    seo = AgentTask(business_id=project, agent="seo", kind="meta_fix", title="Fix the title", status="approved", requires_approval=True, detail={})
    db.add_all([mine, seo])
    db.flush()
    for t in (mine, seo):
        db.add(ActivityLog(actor="Asha", action="task_approved", business_id=project, detail={"task_id": t.id, "title": t.title}))
    db.add(ActivityLog(actor="scheduled:Asha", action="task_failed", business_id=project, detail={"task_id": mine.id, "kind": "gbp_post", "error": "Google refused the photo"}))
    db.commit()
    rows = gmb_feed.feed(db, db.get(type(link(db, project)), project))
    assert [(r["tone"], r["title"], r["text"], r["by"]) for r in rows if r["title"] != "Post written"] == [
        ("bad", "Could not be sent: post", "Google refused the photo", None), ("ok", "Approved: post", "Post for Mon 04 Jan: Lehengas", "Asha")]
    said = client.get(f"/api/v1/businesses/{project}/gmb-engine/feed")  # the History tab reads the same lines, further back
    assert said.status_code == 200 and said.json() == rows
    assert len(client.get(f"/api/v1/businesses/{project}/gmb-engine/feed?limit=1").json()) == 1
    assert client.get(f"/api/v1/businesses/{project}/gmb-engine/feed?limit=5000").status_code == 422
