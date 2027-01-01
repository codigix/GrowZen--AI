"""The Google profile automation: each step at its own pace, one failure never stops the rest, posts carry search words and hashtags, and the page's plan (offline)."""
from datetime import datetime, timedelta, timezone

import pytest

from app.db import SessionLocal
from app.models import ActivityLog, AgentTask, Business, InsightDay, Keyword, Notification, Post, Schedule
from app.services import ai, autopilot as ap, gmb_engine as engine, post_plan, schedules
from test_autopilot import FakeGoogle, fake_ai, fake_google, link, project  # noqa: F401 - fixtures


def _now():
    return datetime.now(timezone.utc)


@pytest.fixture
def db():
    s = SessionLocal()
    yield s
    s.rollback()
    s.close()


@pytest.fixture
def steps(monkeypatch):
    """Every step replaced by one that only notes it ran."""
    ran: list[str] = []

    def fake(key):
        def go(db, b):
            ran.append(key)
            return {"note": f"{key} done"} | ({"month": engine._last_month(_now().date())} if key == "report" else {})
        return go
    table = [(k, n, w, d, fake(k)) for k, n, w, d, _ in engine.STEPS]
    monkeypatch.setattr(engine, "STEPS", table)
    monkeypatch.setattr(engine, "_BY", {s[0]: s for s in table})
    return ran


def _on(db, bid):
    b = link(db, bid)
    ap.save_settings(db, b, {"enabled": True})
    return b


def _age(db, bid, **delta):
    for r in db.query(ActivityLog).filter_by(business_id=bid, action="gmb_step"):
        r.created_at = _now() - timedelta(**delta)
    db.commit()


def test_steps_run_in_order_then_each_at_its_own_pace(project, db, steps):
    b = _on(db, project)
    engine.run(db, b)
    first = [k for k in engine.KEYS if k != "report" or _now().day >= 3]
    assert steps == first
    steps.clear()
    engine.run(db, b)
    assert steps == []  # the same day: nothing is read (or paid for) twice
    _age(db, project, days=1)
    engine.run(db, b)
    assert steps == ["sync", "drafts", "ask"]
    steps.clear()
    _age(db, project, days=7)
    engine.run(db, b)
    assert steps == ["sync", "audit", "maps", "areas", "drafts", "photos", "ask"]


def test_nothing_runs_when_automation_is_off_or_the_profile_is_not_linked(project, db, steps):
    b = db.get(Business, project)
    ap.save_settings(db, b, {"enabled": True})
    db.commit()
    assert engine.run(db, b) == [] and steps == []
    b = link(db, project)
    ap.save_settings(db, b, {"enabled": False})
    assert engine.run(db, b) == [] and steps == []


def test_one_failure_is_told_and_the_rest_still_run_and_it_is_tried_again(project, db, steps, monkeypatch):
    b = _on(db, project)

    def broken(db_, b_):
        raise RuntimeError("Places quota is used up")
    table = [(k, n, w, d, broken if k == "maps" else f) for k, n, w, d, f in engine.STEPS]
    monkeypatch.setattr(engine, "STEPS", table)
    monkeypatch.setattr(engine, "_BY", {s[0]: s for s in table})
    out = {r["step"]: r for r in engine.run(db, b)}
    assert out["maps"]["status"] == "failed" and "quota" in out["maps"]["note"] and out["drafts"]["status"] == "ok"
    assert db.query(Notification).filter(Notification.business_id == project, Notification.title.like("Maps positions did not finish%")).count() == 1
    _age(db, project, days=1)
    assert [r["step"] for r in engine.run(db, b)] == ["sync", "maps", "drafts", "ask"]


def test_a_step_that_needs_a_person_is_waiting_not_failed(project, db):
    b = _on(db, project)
    r = engine.run(db, b, "citations")[0]
    assert r["status"] == "waiting" and "links" in r["note"]
    assert not db.query(Notification).filter(Notification.business_id == project, Notification.kind == "publish_failed").count()


def test_the_daily_job_runs_the_steps(project, db, steps):
    _on(db, project)
    s = db.query(Schedule).filter_by(business_id=project, job="autopilot").first() or Schedule(business_id=project, job="autopilot", every="daily")
    schedules.run_job(db, s)
    assert steps[0] == "sync" and "drafts" in steps


def test_the_same_profile_is_not_run_twice_at_once(project, db, steps):
    b = _on(db, project)
    engine._busy.add(project)
    try:
        with pytest.raises(engine.Busy):
            engine.run(db, b)
    finally:
        engine._busy.discard(project)
    assert steps == []


def test_maps_reads_a_few_searches_and_keeps_the_places(project, db, monkeypatch):
    from app.competitors import service
    b = _on(db, project)
    b.lat, b.lng, b.primary_category = 18.5, 73.8, "Clothing rental service"
    for i in range(7):
        db.add(Keyword(business_id=project, keyword=f"lehenga rental style{i} pune", tracked=True))
    db.commit()
    asked = []

    def places(q, *a, **k):
        asked.append(q)
        return [{"position": 1, "title": "Other Shop", "placeId": "x1", "rating": 4.5, "ratingCount": 9}, {"position": 2, "title": "Rental Co", "placeId": "own", "website": "https://rental.example"}]
    monkeypatch.setattr(service, "places_search", places)
    r = engine.run(db, b, "maps")[0]
    assert r["status"] == "ok" and len(asked) == engine.MAPS_SEARCHES == len(r["places"])
    second = engine.searches(db, db.get(Business, project))
    assert set(second[:2]).isdisjoint(asked)  # the ones not read yet come first next week


def test_searches_are_followed_until_there_are_five_and_a_no_is_kept(project, db):
    b = link(db, project)
    db.add_all([Keyword(business_id=project, keyword="stopped one", tracked=False), Keyword(business_id=project, keyword="kept one", tracked=True),
                AgentTask(business_id=project, agent="seo", kind="keyword_add", title="x", status="rejected", detail={"keyword": "refused one"})])
    db.commit()
    assert engine.follow(db, b, ["stopped one", "refused one", "a one", "b one", "c one", "d one", "e one"]) == 4
    assert {k.keyword for k in db.query(Keyword).filter_by(business_id=project, tracked=True)} == {"kept one", "a one", "b one", "c one", "d one"}
    assert engine.follow(db, b, ["f one"]) == 0


# ---- the posts
def test_a_search_with_another_companys_name_is_not_written_about(project, db):
    b = link(db, project)
    b.gbp_status = {"live": {"search_keywords": [{"keyword": "lehenga rental zorvex", "impressions": 90}, {"keyword": "lehenga rental in pune zorvex", "impressions": 80}, {"keyword": "designer lehenga rental", "impressions": 40}]}}
    db.commit()
    text = post_plan.lines(post_plan.briefs(db, b, 5, [], []))
    assert "zorvex" not in text and "lehenga" in text.lower()


def test_posts_are_written_for_searches_and_end_with_real_hashtags(project, db, monkeypatch):
    b = link(db, project)
    db.add(Keyword(business_id=project, keyword="best sherwani rental near me", tracked=True))
    db.commit()
    fake_ai(monkeypatch)
    seen, answer = [], ai.complete_json
    monkeypatch.setattr(ai, "complete_json", lambda s, u, **k: (seen.append(u), answer(s, u, **k))[1])
    ap.save_settings(db, b, {"enabled": True, "posts_per_week": 2})
    assert ap.plan_posts(db, b)["made"] == 2
    asked = next(u for u in seen if '"posts"' in u)
    assert "near me" not in asked and "Search words to use once" in asked
    t = db.query(AgentTask).filter_by(business_id=project, kind="gbp_post").order_by(AgentTask.id).first()
    p = db.get(Post, t.detail["post_id"])
    tags = p.body.rsplit("\n\n", 1)[1].split()
    assert 1 <= len(tags) <= 3 and all(x.startswith("#") for x in tags) and "#Pune" in tags and p.body == t.detail["body"]
    assert t.detail["topic"] in ("Sherwani rental", "Lehenga rental") and t.detail["keyword"]


def test_words_and_hashtags():
    class B:
        city, name = "Pune", "Rental Co"
    assert post_plan.clean("best bridal lehenga near me") == "bridal lehenga"
    assert post_plan.hashtags(B, "Lehenga on rent in Pune") == ["#LehengaRent", "#Pune", "#RentalCo"]
    assert post_plan.with_hashtags("Text #Own", ["#Pune"]) == "Text #Own"
    assert post_plan.with_hashtags("x" * 1498, ["#Pune"]) == "x" * 1498  # never over Google's limit
    assert post_plan.without_hashtags("Hello.\n\n#Pune #RentalCo") == "Hello."


# ---- the page
def _plan(client, bid):
    r = client.get(f"/api/v1/businesses/{bid}/gmb-engine")
    assert r.status_code == 200, r.text
    return r.json()


def test_the_plan_says_what_is_missing_for_a_profile_that_is_not_connected(project, client):
    d = _plan(client, project)
    assert not d["linked"] and d["needs"][0]["title"].startswith("Connect") and all(s["next"] is None and s["status"] == "never" for s in d["steps"]) and d["coming"] == []
    assert d["strategy"]["moves"][0] == {"key": "connect", "title": "Connected and switched on", "state": "now", "done": 0, "of": 4} and d["strategy"]["focus"] is None


def test_the_plan_shows_results_times_and_what_waits(project, client, db):
    b = _on(db, project)
    b.verification = "verified"
    b.gbp_status = {"live": {"synced_at": _now().isoformat()}}
    s = db.query(Schedule).filter_by(business_id=project, job="autopilot").first() or Schedule(business_id=project, job="autopilot")
    s.every, s.next_run_at = "daily", _now() + timedelta(hours=5)
    db.add(s)
    p = Post(business_id=project, post_type="Update", title="Sherwani week", body="Try one on.", status="draft")
    db.add(p)
    db.flush()
    at = (_now() + timedelta(days=2)).isoformat()
    db.add(AgentTask(business_id=project, agent="gbp", kind="gbp_post", title="Post", status="pending", detail={"source": "autopilot", "post_id": p.id, "publish_at": at}))
    today = _now().date()
    for i in range(56):
        db.add(InsightDay(business_id=project, day=today - timedelta(days=i), calls=2 if i < 28 else 1, views_search=10 if i < 28 else 5))
    db.commit()
    engine.run(db, b, "audit")
    d = _plan(client, project)
    by = {x["key"]: x for x in d["steps"]}
    assert by["sync"]["status"] == "ok" and by["audit"]["status"] == "ok" and by["audit"]["note"].startswith("Profile score")
    assert datetime.fromisoformat(by["audit"]["next"]) > _now() + timedelta(days=5) and by["maps"]["status"] == "never" and datetime.fromisoformat(by["maps"]["next"]) < _now() + timedelta(hours=6)
    assert any(x["state"] == "waiting" and x["title"] == "Sherwani week" for x in d["coming"]) and any(x["title"].startswith("A new post") for x in d["coming"])
    assert [x["at"] for x in d["coming"]] == sorted(x["at"] for x in d["coming"])
    assert d["counts"]["waiting"] == 1 and any(n["title"].startswith("Approve 1") for n in d["needs"])
    moves = {x["key"]: x for x in client.get(f"/api/v1/businesses/{project}/gmb-engine/strategy").json()["moves"]}
    assert moves["connect"]["state"] == "done" and [c["ok"] for c in moves["results"]["checks"][-2:]] == [True, True]  # more views and more actions than the 28 days before


def test_running_a_step_by_hand(project, client, db):
    url = f"/api/v1/businesses/{project}/gmb-engine/run"
    assert client.post(url, json={"step": "audit"}).status_code == 409  # not connected
    link(db, project)
    assert client.post(url, json={"step": "drafts"}).status_code == 409  # automation is off
    assert client.post(url, json={"step": "nothing"}).status_code == 422
    r = client.post(url, json={"step": "audit"})
    assert r.status_code == 200 and r.json()["status"] == "ok"
    assert not FakeGoogle.calls  # nothing was sent to Google
