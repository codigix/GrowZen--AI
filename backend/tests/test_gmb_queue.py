"""The approval queue: every open item is there, a post shows its button and dates, and a reason for a rejection reaches the AI for that project only (offline)."""
from datetime import datetime, timedelta, timezone

import pytest

from app.db import SessionLocal
from app.models import AgentTask, Business, Post, Review
from app.services import agent, ai, autopilot as ap, lessons, localtime, post_image_host, post_pictures
from test_autopilot import FakeGoogle, fake_ai, fake_google, link, project  # noqa: F401 - fixtures


@pytest.fixture
def db():
    s = SessionLocal()
    yield s
    s.rollback()
    s.close()


def _task(db, bid, kind="gbp_post", status="pending", **detail):
    t = AgentTask(business_id=bid, agent="gbp", kind=kind, title="An item", status=status, requires_approval=True, detail={"source": "autopilot", **detail})
    db.add(t)
    db.commit()
    return t


def test_an_old_waiting_item_is_never_pushed_out_by_newer_history(client, project, db):
    old = _task(db, project, "keyword_add", keyword="lehenga on rent")
    db.add_all([AgentTask(business_id=project, agent="gbp", kind="keyword_add", title=f"Done {i}", status="applied", detail={}, applied_at=datetime.now(timezone.utc) - timedelta(minutes=i)) for i in range(320)])
    db.commit()
    unknown = _task(db, project, status="unknown")
    d = client.get(f"/api/v1/businesses/{project}/autopilot").json()
    assert [i["id"] for i in d["inbox"]] == [old.id] and [i["id"] for i in d["checking"]] == [unknown.id]
    assert len(d["recent"]) == 25 and d["recent"][0]["title"] == "Done 0"


def test_a_post_shows_where_its_button_leads_and_its_dates(client, project, db):
    p = Post(business_id=project, title="Winter offer", body="A winter offer at the studio in Pune.", post_type="Offer", cta_type="LEARN_MORE", cta_url="https://shop.example/winter", coupon_code="WIN", ends_on=(datetime.now() + timedelta(days=9)).date(), status="draft")
    db.add(p)
    db.commit()
    _task(db, project, post_id=p.id)
    it, = client.get(f"/api/v1/businesses/{project}/autopilot").json()["inbox"]
    assert (it["post_type"], it["cta_url"], it["coupon_code"], it["ends_on"]) == ("Offer", "https://shop.example/winter", "WIN", p.ends_on.isoformat())


def test_a_reason_is_kept_on_its_project_and_reaches_the_next_draft(client, project, db, monkeypatch):
    b = link(db, project)
    b.services, other = [{"name": "Lehenga rental"}], Business(name="Another shop", owner_id=b.owner_id, source="manual")
    db.add(other)
    db.commit()
    first, reply = _task(db, project), _task(db, project, "review_reply")
    assert client.post(f"/api/v1/businesses/{project}/autopilot/items/{first.id}/reject", json={"note": "Too  formal for us"}).status_code == 200
    assert client.post(f"/api/v1/tasks/{reply.id}/reject", json={"note": "Do not say sorry twice"}).status_code == 200
    d = client.get(f"/api/v1/businesses/{project}/autopilot").json()
    assert {(x["kind"], x["note"]) for x in d["lessons"]} == {("gbp_post", "Too formal for us"), ("review_reply", "Do not say sorry twice")}
    assert {x["reject_note"] for x in d["recent"]} == {"Too formal for us", "Do not say sorry twice"}
    assert lessons.recent(db, other.id) == [] and lessons.for_prompt(db, other.id, "gbp_post") == ""

    asked = []
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    monkeypatch.setattr(ai, "complete_json", lambda system, user, **k: asked.append(user) or {"posts": []})
    monkeypatch.setattr(ai, "complete", lambda system, user, **k: asked.append(user) or "")
    ap.save_settings(db, b, {"enabled": True, "posts_per_week": 1})
    ap.plan_posts(db, b)
    db.add(Review(business_id=project, author="Meena", rating=5, body="Lovely", reply_status="none"))
    db.commit()
    agent.draft_review_replies(db, b)
    post, answer = asked
    assert "Too formal for us" in post and "sorry twice" not in post
    assert "Do not say sorry twice" in answer and "Too formal" not in answer


def test_the_shared_playbook_does_not_show_other_owners_notes(client, db):
    from app.auth import User, current_user
    from app.main import app
    from app.services.playbook import get_playbook
    pb = get_playbook(db)
    pb.learnt = [{"task": "Reply to 1-star review by Asha", "kind": "review_reply", "note": "Wrong name", "by": "Someone"}]
    db.commit()
    try:
        app.dependency_overrides[current_user] = lambda: User(id="9002", name="Owner", email="owner@example.in", role="manager")
        assert client.get("/api/v1/playbook").json()["learnt"] == []
        app.dependency_overrides[current_user] = lambda: User(id="1", name="Admin", email="admin@example.in", role="admin")
        assert len(client.get("/api/v1/playbook").json()["learnt"]) == 1
    finally:
        app.dependency_overrides.pop(current_user, None)
        pb.learnt = []
        db.commit()


def test_the_next_free_day_skips_a_day_whose_hour_a_person_changed(project, db):
    b = link(db, project)
    b.timezone = "Asia/Kolkata"
    ap.save_settings(db, b, {"enabled": True, "posts_per_week": 3, "post_days": ["mon", "wed", "fri"], "post_time": "10:00"})
    late = _task(db, project, publish_at=(datetime.now(timezone.utc) - timedelta(days=2)).isoformat())
    first = ap.next_day(db, b, late)
    _task(db, project, status="scheduled", publish_at=(first - timedelta(hours=5)).isoformat())  # the same day in Pune, the day before in UTC
    assert ap.next_day(db, b, late).date() > first.date()


def test_an_item_that_failed_can_be_changed_and_approved_again(client, project, db):
    b = link(db, project)
    p = Post(business_id=b.id, title="Lehengas", body="Try a lehenga on at our studio in Pune this week.", status="failed")
    db.add(p)
    db.commit()
    t = _task(db, project, status="failed", post_id=p.id, approved_by="Team", approved_at="2026-12-30T10:00:00+00:00", tries=3, publish_at=(datetime.now(timezone.utc) + timedelta(days=3)).isoformat())
    t.result = {"error": "Google could not read the photo."}
    db.commit()
    url = f"/api/v1/businesses/{project}/autopilot/items/{t.id}"
    back = client.post(f"{url}/unschedule").json()
    assert (back["status"], back["approved_by"], back["result"]) == ("pending", None, {})
    assert client.patch(url, json={"text": "Try a lehenga on at our studio in Wagholi this week."}).status_code == 200
    assert client.post(f"{url}/approve", json={}).json()["status"] == "scheduled"
    db.expire_all()
    assert "tries" not in db.get(AgentTask, t.id).detail
    p.status = "published"
    db.get(AgentTask, t.id).status = "failed"
    db.commit()
    assert client.post(f"{url}/unschedule").status_code == 409  # never a second time


def _post(db, bid, title="Lehengas", **detail):
    p = Post(business_id=bid, title=title, body=f"{title}: try one on at our studio in Pune this week.", post_type="Update", status="draft", image_url="https://pub.example/old.jpg")
    db.add(p)
    db.commit()
    return p, _task(db, bid, post_id=p.id, body=p.body, **detail)


def test_an_item_without_a_day_goes_to_the_next_posting_day_that_has_none(client, project, db):
    b = link(db, project)
    ap.save_settings(db, b, {"enabled": True, "posts_per_week": 3, "post_days": ["mon", "wed", "fri"], "post_time": "10:00"})
    url = f"/api/v1/businesses/{project}/autopilot"
    (p, one), (_, two), (_, three) = _post(db, project, "Lehengas"), _post(db, project, "Sherwanis"), _post(db, project, "Blouses", publish_at=(datetime.now(timezone.utc) - timedelta(days=3)).isoformat())
    assert client.post(f"{url}/items/{one.id}/approve", json={}).status_code == 409  # no day was chosen
    first = client.post(f"{url}/items/{one.id}/approve", json={"free": True}).json()
    out = client.post(f"{url}/approve-low-risk", json={"ids": [two.id, three.id]}).json()
    assert first["status"] == "scheduled" and out == {"approved": [two.id, three.id], "errors": []}
    db.expire_all()
    days = [ap.parse_when(db.get(AgentTask, t.id).detail["publish_at"]) for t in (one, two, three)]
    local = [d.astimezone(localtime.tz_of(b)) for d in days]
    assert len({d.date() for d in local}) == 3 and all(d.weekday() in (0, 2, 4) and (d.hour, d.minute) == (10, 0) for d in local) and min(days) > datetime.now(timezone.utc)
    assert ap._aware(db.get(Post, p.id).scheduled_for) == days[0]


def test_a_post_is_not_approved_while_its_picture_is_being_drawn(client, project, db):
    link(db, project)
    p, t = _post(db, project, publish_at=(datetime.now(timezone.utc) + timedelta(days=2)).isoformat())
    post_pictures.hold(t)
    db.commit()
    url = f"/api/v1/businesses/{project}/autopilot"
    assert client.get(url).json()["inbox"][0]["drawing"] is True
    refused = [client.post(f"{url}/items/{t.id}/approve", json=x) for x in ({}, {"now": True}, {"free": True})] + [client.post(f"/api/v1/tasks/{t.id}/approve"), client.post(f"/api/v1/businesses/{project}/gbp/posts/{p.id}/publish")]
    assert [r.status_code for r in refused] == [409, 409, 409, 422, 422] and all("being drawn" in r.json()["detail"] for r in refused)
    assert client.post(f"{url}/approve-low-risk", json={"ids": [t.id]}).json()["approved"] == [] and FakeGoogle.calls == []
    assert client.patch(f"{url}/items/{t.id}", json={"text": "Try a lehenga on at our studio in Wagholi."}).status_code == 200  # its words can be changed meanwhile
    post_pictures.release(db, t)
    it = client.get(url).json()["inbox"][0]
    assert it["drawing"] is False and it["text"] == "Try a lehenga on at our studio in Wagholi."
    assert client.post(f"{url}/items/{t.id}/approve", json={}).json()["status"] == "scheduled"
    post_pictures.hold(t, minutes=-1)
    assert post_pictures.being_drawn(t) is False  # the server stopped halfway: the mark runs out by itself


def test_the_picture_a_person_approved_is_never_changed_afterwards(client, project, db, monkeypatch):
    b = link(db, project)
    from app.routers import profile
    monkeypatch.setattr(profile, "compose_post", lambda body, b, db: {"title": "Heading", "body": "A post written about exactly this, long enough to use.", "used_picture": bool(body.image_url)})
    monkeypatch.setattr(post_pictures, "available", lambda: True)
    monkeypatch.setattr(post_image_host, "_public_bases", lambda: ["https://pub.example"])
    monkeypatch.setattr(post_pictures, "save", lambda b, data, base="": "https://pub.example/new.jpg")
    meanwhile = {"on": False}

    def draw(b, p, card=True):
        if meanwhile["on"]:  # approved in another window while the picture is drawn
            with SessionLocal() as other:
                x = other.get(Post, p.id)
                x.status, x.approved_at = "scheduled", datetime.now(timezone.utc)
                other.commit()
        return b"picture"
    monkeypatch.setattr(post_pictures, "draw", draw)

    p, t = _post(db, project)
    post_pictures.hold(t)
    db.commit()
    assert post_pictures.attach(db, b, [p], {p.id: t}) == 1 and p.image_url == "https://pub.example/new.jpg" and "drawing_until" not in t.detail
    made = client.post(f"/api/v1/businesses/{project}/posts/from-idea", json={"topic": "Party wear"}).json()
    db.expire_all()
    assert db.get(Post, made["post_id"]).image_url == "https://pub.example/new.jpg" and not post_pictures.being_drawn(db.get(AgentTask, made["task_id"]))

    meanwhile["on"] = True
    p, t = _post(db, project)
    assert post_pictures.attach(db, b, [p], {p.id: t}) == 0
    q, _ = _post(db, project)
    assert client.post(f"/api/v1/businesses/{project}/posts/{q.id}/picture", json={}).status_code == 409
    made = client.post(f"/api/v1/businesses/{project}/posts/from-idea", json={"topic": "Party wear"}).json()
    db.expire_all()
    assert [db.get(Post, x).image_url for x in (p.id, q.id, made["post_id"])] == ["https://pub.example/old.jpg", "https://pub.example/old.jpg", None]


def test_a_picture_that_could_not_be_drawn_does_not_block_the_post(client, project, db, monkeypatch):
    b = link(db, project)

    def fails(b, p, card=True):
        raise RuntimeError("quota")
    monkeypatch.setattr(post_image_host, "_public_bases", lambda: ["https://pub.example"])
    monkeypatch.setattr(post_pictures, "available", lambda: True)
    monkeypatch.setattr(post_pictures, "draw", fails)
    items = [_post(db, project, x, publish_at=(datetime.now(timezone.utc) + timedelta(days=n)).isoformat()) for n, x in enumerate(("Lehengas", "Sherwanis"), 2)]
    for _, t in items:
        post_pictures.hold(t)
    db.commit()
    assert post_pictures.attach(db, b, [p for p, _ in items], {p.id: t for p, t in items}) == 0
    assert client.post(f"/api/v1/businesses/{project}/posts/{items[0][0].id}/picture", json={}).status_code == 502
    d = client.get(f"/api/v1/businesses/{project}/autopilot").json()
    assert [i["drawing"] for i in d["inbox"]] == [False, False] and {i["image_url"] for i in d["inbox"]} == {"https://pub.example/old.jpg"}
    assert client.post(f"/api/v1/businesses/{project}/autopilot/items/{items[0][1].id}/approve", json={}).json()["status"] == "scheduled"


def test_no_picture_is_paid_for_when_this_server_could_not_keep_it(project, db, monkeypatch):
    b, drawn = link(db, project), []
    monkeypatch.setattr(post_image_host, "_public_bases", lambda: [])
    monkeypatch.setattr(post_pictures, "available", lambda: True)
    monkeypatch.setattr(post_pictures, "draw", lambda b, p: drawn.append(p.id) or b"picture")
    p, t = _post(db, project)
    post_pictures.hold(t)
    db.commit()
    assert post_pictures.attach(db, b, [p], {p.id: t}) == 0 and drawn == []
    assert p.image_url == "https://pub.example/old.jpg" and not post_pictures.being_drawn(t)  # it can be approved at once, with the picture it has


def test_an_item_on_its_way_to_google_is_shown_as_being_sent(client, project, db):
    sending = _task(db, project, status="approved")
    d = client.get(f"/api/v1/businesses/{project}/autopilot").json()
    assert [i["id"] for i in d["checking"]] == [sending.id] and d["inbox"] == []


def test_a_post_without_a_picture_shows_the_card_it_would_be_sent_with(client, project, db):
    p, t = _post(db, project)
    p.image_url = None
    db.commit()
    url = f"/api/v1/businesses/{project}/autopilot"
    it, = client.get(url).json()["inbox"]
    card = client.get(f"/api/v1{it['card']}")
    assert card.status_code == 200 and card.headers["content-type"] == "image/jpeg" and card.content[:2] == b"\xff\xd8" and it["image_url"] is None
    after = client.patch(f"{url}/items/{t.id}", json={"text": "Try a sherwani on at our studio in Wagholi."}).json()
    assert after["card"].split("?")[0] == it["card"].split("?")[0] and after["card"] != it["card"]  # other words, another card
    post_pictures.hold(db.get(AgentTask, t.id, populate_existing=True))
    db.commit()
    assert "card" not in client.get(url).json()["inbox"][0]  # its own picture is on the way
    p.image_url = "https://pub.example/own.jpg"
    db.commit()
    assert "card" not in client.get(url).json()["inbox"][0]


def test_an_item_somebody_else_decided_says_so_in_plain_words(client, project, db):
    link(db, project)
    _, t = _post(db, project, publish_at=(datetime.now(timezone.utc) + timedelta(days=2)).isoformat())
    url = f"/api/v1/businesses/{project}/autopilot/items/{t.id}"
    assert client.post(f"{url}/approve", json={}).status_code == 200
    again = client.post(f"{url}/approve", json={})
    assert again.status_code == 409 and again.json()["detail"] == "This one was already approved."
    assert client.post(f"{url}/reject", json={}).status_code == 200
    assert client.post(f"{url}/reject", json={}).json()["detail"] == "This one was already rejected."


LOGO = "https://lh3.googleusercontent.com/grass-cs/logo=s0"


def test_a_post_gets_its_own_picture_before_it_can_be_approved(client, project, db, monkeypatch):
    b = link(db, project)
    monkeypatch.setattr(post_pictures, "available", lambda: True)
    monkeypatch.setattr(post_pictures, "draw", lambda b, p: b"picture")
    url, soon = f"/api/v1/businesses/{project}/autopilot", (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()
    made = [_post(db, project, x, publish_at=soon) for x in ("Lehengas", "Sherwanis", "Blouses")]
    for (p, _), pic in zip(made, (LOGO, None, LOGO)):
        p.image_url, p.ai_generated = pic, True
    made[2][0].ai_generated = False  # a person wrote this one and chose the photo
    db.commit()
    shown = {i["id"]: i for i in client.get(url).json()["inbox"]}
    assert [shown[t.id]["needs_picture"] for _, t in made] == [True, True, False] and "card" not in shown[made[1][1].id]
    p, t = made[0]
    refused = [client.post(f"{url}/items/{t.id}/approve", json=x) for x in ({}, {"now": True}, {"free": True})] + [client.post(f"/api/v1/tasks/{t.id}/approve")]
    assert [r.status_code for r in refused] == [409, 409, 409, 422] and all("no picture of its own" in r.json()["detail"] for r in refused) and FakeGoogle.calls == []
    assert client.post(f"/api/v1/businesses/{project}/posts/{p.id}/picture", json={}).status_code == 200
    now = {i["id"]: i for i in client.get(url).json()["inbox"]}[t.id]
    assert now["needs_picture"] is False and now["publish_at"] == soon
    done = client.post(f"{url}/items/{t.id}/approve", json={}).json()
    assert done["status"] == "scheduled" and done["publish_at"] == soon  # the day it was planned for


def test_a_round_draws_the_pictures_still_missing_the_soonest_first(project, db, monkeypatch):
    b, drawn = link(db, project), []
    monkeypatch.setattr(post_pictures, "available", lambda: True)
    monkeypatch.setattr(post_pictures, "draw", lambda b, p: drawn.append(p.id) or b"picture")
    when = lambda n: (datetime.now(timezone.utc) + timedelta(days=n)).isoformat()  # noqa: E731
    (late, _), (soon, t), (own, _) = (_post(db, project, x, publish_at=when(n)) for x, n in (("Lehengas", 6), ("Sherwanis", 2), ("Blouses", 1)))
    for p, pic in ((late, LOGO), (soon, None), (own, "https://pub.example/own.jpg")):
        p.image_url, p.ai_generated = pic, True
    db.commit()
    monkeypatch.setattr(post_image_host, "_public_bases", lambda: [])
    assert post_pictures.fill(db, b) == 0 and drawn == []  # nowhere to keep them
    monkeypatch.setattr(post_image_host, "_public_bases", lambda: ["https://pub.example"])
    assert post_pictures.fill(db, b) == 2 and drawn == [soon.id, late.id]
    assert "/public/gbp-post-image/upload/" in soon.image_url and own.image_url == "https://pub.example/own.jpg"
    assert not post_pictures.being_drawn(db.get(AgentTask, t.id)) and post_pictures.fill(db, b) == 0  # never paid for twice


def test_a_post_waits_for_the_computer_that_has_its_picture(client, project, db):
    link(db, project)
    ago = lambda h: (datetime.now(timezone.utc) - timedelta(hours=h)).isoformat()  # noqa: E731
    p, t = _post(db, project, publish_at=ago(1), approved_by="A person", approved_at=ago(5))
    p.image_url = f"http://localhost:3100/api/v1/public/gbp-post-image/upload/{project}/{'b' * 24}.jpg"
    p.status, p.approved_at, t.status = "scheduled", datetime.now(timezone.utc), "scheduled"
    db.commit()
    assert client.get(f"/api/v1/businesses/{project}/autopilot").json()["scheduled"][0]["picture_local"] is True
    ap.publish_due(db)
    db.refresh(t)
    assert t.status == "scheduled" and not t.result and FakeGoogle.calls == []
