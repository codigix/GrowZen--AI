"""Ways the Google Business Profile automation could send something wrong, or lose a change without saying (offline)."""
from datetime import datetime, timedelta, timezone

import pytest

from app.db import SessionLocal
from app.models import AgentTask, Business, Notification, Post, Review
from app.services import agent, ai, autopilot as ap, gbp
from test_autopilot import FakeGoogle, fake_google, link, project  # noqa: F401 - fixtures


@pytest.fixture(autouse=True)
def _leave_nothing_waiting():
    """The publisher reads every project: an item left scheduled here would be picked up by a later test once its time (or retry time) comes."""
    yield
    with SessionLocal() as db:
        for t in db.query(AgentTask).filter(AgentTask.status == "scheduled"):
            t.status = "rejected"
        db.commit()


def _iso(d):
    return d.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _post_task(db, bid, publish_at, status):
    now = datetime.now(timezone.utc)
    p = Post(business_id=bid, body="Book a trial of our designer lehengas in Pune this week.", status="scheduled" if status == "scheduled" else "draft",
             approved_at=now if status == "scheduled" else None, approved_by="owner" if status == "scheduled" else None)
    db.add(p)
    db.flush()
    detail = {"post_id": p.id, "publish_at": publish_at.isoformat()}
    if status == "scheduled":
        detail |= {"approved_by": "owner", "approved_at": now.isoformat()}
    t = AgentTask(business_id=bid, agent="gbp", kind="gbp_post", title=f"Post {p.id}", status=status, requires_approval=True, detail=detail)
    db.add(t)
    db.commit()
    return t, p


def _reply_task(db, bid, ext="r1", body="Lovely collection"):
    r = Review(business_id=bid, external_id=ext, author="Asha", rating=5, body=body, reply_status="draft", reply_text="Thank you, Asha.")
    db.add(r)
    db.flush()
    t = AgentTask(business_id=bid, agent="review", kind="review_reply", title=f"Reply {r.id}", status="pending", requires_approval=True,
                  detail={"review_id": r.id, "rating": 5, "text": "Thank you, Asha."})
    db.add(t)
    db.commit()
    return t, r


# 1 ------------------------------------------------------------------------------------------------------ one approval, one send
def test_two_workers_holding_the_same_due_item_send_it_once(project):
    first, second = SessionLocal(), SessionLocal()
    try:
        link(first, project)
        t, _ = _post_task(first, project, datetime.now(timezone.utc) - timedelta(minutes=1), "scheduled")
        mine = first.get(AgentTask, t.id)
        theirs = second.get(AgentTask, t.id)  # read before either of them sends
        second.commit()
        agent.apply(first, mine, "tick")
        agent.apply(second, theirs, "posts_tick")
        assert [c[0] for c in FakeGoogle.calls].count("post") == 1
    finally:
        first.close()
        second.close()


def test_a_second_approval_of_the_same_item_sends_nothing_more(project):
    first, second = SessionLocal(), SessionLocal()
    try:
        link(first, project)
        t, _ = _post_task(first, project, datetime.now(timezone.utc) - timedelta(minutes=1), "pending")
        theirs = second.get(AgentTask, t.id)
        second.commit()
        agent.decide(first, first.get(AgentTask, t.id), True, "owner")
        agent.decide(second, theirs, True, "owner")
        assert [c[0] for c in FakeGoogle.calls].count("post") == 1
    finally:
        first.close()
        second.close()


# 2 ------------------------------------------------------------------------------------------------------ never overwrite a reply
def test_an_old_draft_does_not_replace_a_reply_written_on_google_since(project, monkeypatch):
    db = SessionLocal()
    try:
        link(db, project)
        t, r = _reply_task(db, project)
        theirs = {"reviewId": "r1", "reviewReply": {"comment": "Thanks Asha, see you at the fitting!", "updateTime": _iso(datetime.now(timezone.utc) + timedelta(minutes=5))}}
        monkeypatch.setattr(FakeGoogle, "reviews", lambda self, a, l: [theirs], raising=False)
        agent.decide(db, t, True, "owner")
        assert FakeGoogle.calls == []
        assert t.status == "failed" and "already" in t.result["error"]
        assert r.reply_status == "posted" and r.reply_text == "Thanks Asha, see you at the fitting!"
    finally:
        db.close()


def test_a_person_can_still_change_a_reply_they_already_know_about(project, monkeypatch):
    db = SessionLocal()
    try:
        link(db, project)
        t, r = _reply_task(db, project)
        r.replied_at = datetime.now(timezone.utc) - timedelta(days=2)  # the app has seen the earlier reply
        db.commit()
        theirs = {"reviewId": "r1", "reviewReply": {"comment": "The earlier reply", "updateTime": _iso(r.replied_at)}}
        monkeypatch.setattr(FakeGoogle, "reviews", lambda self, a, l: [theirs], raising=False)
        agent.decide(db, t, True, "owner")
        assert FakeGoogle.calls == [("reply", "Thank you, Asha.")] and t.status == "applied"
    finally:
        db.close()


# 3 ------------------------------------------------------------------------------------------------------ the planned time holds
def test_approving_from_the_general_task_screen_keeps_the_planned_time(project, client):
    db = SessionLocal()
    try:
        link(db, project)
        when = datetime.now(timezone.utc) + timedelta(days=2)
        t, p = _post_task(db, project, when, "pending")
        res = client.post(f"/api/v1/tasks/{t.id}/approve")
        assert res.status_code == 200, res.text
        assert res.json()["status"] == "scheduled" and FakeGoogle.calls == []
        db.refresh(p)
        assert p.status == "scheduled" and p.approved_at is not None
    finally:
        db.close()


def test_publish_now_still_sends_a_post_planned_for_later(project, client):
    db = SessionLocal()
    try:
        link(db, project)
        _, p = _post_task(db, project, datetime.now(timezone.utc) + timedelta(days=2), "pending")
        res = client.post(f"/api/v1/businesses/{project}/gbp/posts/{p.id}/publish")
        assert res.status_code == 200, res.text
        assert [c[0] for c in FakeGoogle.calls].count("post") == 1
    finally:
        db.close()


# 4 and 5 ------------------------------------------------------------------------------------------------ what a sync finds
class SyncGoogle(FakeGoogle):
    loc: dict = {}
    listed: list = []

    def location(self, name):
        return SyncGoogle.loc

    def voice_of_merchant(self, name):
        return {}

    def reviews(self, account, location):
        return SyncGoogle.listed

    def place_action_links(self, location):
        return []

    def attributes(self, location):
        return []

    def _req(self, method, url, **kw):
        return {}

    def daily_metrics(self, location, start, end):
        return {}


@pytest.fixture
def syncing(monkeypatch):
    monkeypatch.setattr(gbp, "GbpClient", SyncGoogle)
    monkeypatch.setattr(gbp, "fetch_live", lambda client, b, loc: {"special_hours": [], "errors": {"media": "not read"}, "posts": [], "search_keywords": []})
    monkeypatch.setattr(gbp, "fill_pin_from_maps", lambda b: False)
    SyncGoogle.loc = {"title": "Rental Co", "websiteUri": "https://rental.example", "phoneNumbers": {"primaryPhone": "+91 98765 43210"},
                      "regularHours": {"periods": [{"openDay": "MONDAY", "openTime": {"hours": 10}, "closeDay": "MONDAY", "closeTime": {"hours": 19}}]}}
    SyncGoogle.listed = [{"reviewId": "r1", "starRating": "FIVE", "comment": "Lovely collection", "reviewer": {"displayName": "Asha"}}]


def test_a_draft_is_dropped_when_the_customer_changes_the_review(project, syncing):
    db = SessionLocal()
    try:
        b = link(db, project)
        t, r = _reply_task(db, project)
        SyncGoogle.listed = [{"reviewId": "r1", "starRating": "ONE", "comment": "The outfit arrived torn", "reviewer": {"displayName": "Asha"}}]
        gbp.sync_business(db, b)
        db.refresh(t)
        db.refresh(r)
        assert t.status == "rejected" and r.reply_status == "none" and r.reply_text is None and r.rating == 1
    finally:
        db.close()


def test_a_draft_stays_when_the_review_is_unchanged(project, syncing):
    db = SessionLocal()
    try:
        b = link(db, project)
        t, r = _reply_task(db, project)
        gbp.sync_business(db, b)
        db.refresh(t)
        db.refresh(r)
        assert t.status == "pending" and r.reply_status == "draft"
    finally:
        db.close()


def test_the_owner_is_told_when_google_changes_their_details(project, syncing):
    db = SessionLocal()
    try:
        b = link(db, project)

        def told():
            return db.query(Notification).filter_by(business_id=project, kind="google_changes").all()

        gbp.sync_business(db, b)  # the first read brings Google's copy in: nothing to report
        assert told() == []
        gbp.sync_business(db, b)
        assert told() == []
        SyncGoogle.loc = {**SyncGoogle.loc, "phoneNumbers": {"primaryPhone": "+91 90000 00000"}}
        gbp.sync_business(db, b)
        assert len(told()) == 1 and "phone" in told()[0].body and "90000" in told()[0].body
    finally:
        db.close()


# 6 and 7 ------------------------------------------------------------------------------------------------ a reply that was not sent is not forgotten
def _refuse(status):
    def send(self, *a, **kw):
        err = gbp.GbpError("Google is not available just now.")
        err.status = status
        raise err
    return send


def _drafting(monkeypatch):
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    monkeypatch.setattr(ai, "profile_text", lambda b: "Rental Co")
    monkeypatch.setattr(ai, "complete", lambda system, user, **kw: "Thank you, we hope to see you again soon.")


def test_a_failed_reply_can_be_tried_again(project, client, monkeypatch):
    db = SessionLocal()
    try:
        link(db, project)
        t, r = _reply_task(db, project)
        monkeypatch.setattr(FakeGoogle, "reply_review", _refuse(503))
        agent.decide(db, t, True, "owner")
        assert t.status == "failed"
        shown = client.get(f"/api/v1/businesses/{project}/autopilot").json()["failed"]
        assert [i["id"] for i in shown] == [t.id] and shown[0]["approved_by"] == "owner"
        monkeypatch.undo()
        monkeypatch.setattr(gbp, "GbpClient", FakeGoogle)
        res = client.post(f"/api/v1/businesses/{project}/autopilot/items/{t.id}/retry")
        assert res.status_code == 200, res.text
        assert res.json()["status"] == "applied" and FakeGoogle.calls == [("reply", "Thank you, Asha.")]
    finally:
        db.close()


def test_dismissing_a_failed_reply_lets_a_new_one_be_written(project, client, monkeypatch):
    db = SessionLocal()
    try:
        b = link(db, project)
        t, r = _reply_task(db, project)
        monkeypatch.setattr(FakeGoogle, "reply_review", _refuse(400))
        agent.decide(db, t, True, "owner")
        assert client.post(f"/api/v1/businesses/{project}/autopilot/items/{t.id}/reject", json={}).status_code == 200
        _drafting(monkeypatch)
        db.expire_all()
        assert agent.draft_review_replies(db, b) == 1
    finally:
        db.close()


def test_a_rejected_reply_is_drafted_again_but_not_for_ever(project, monkeypatch):
    db = SessionLocal()
    try:
        b = link(db, project)
        t, r = _reply_task(db, project)
        _drafting(monkeypatch)
        for _ in range(3):
            agent.decide(db, t, False, "owner")
            db.refresh(r)
            assert r.reply_status == "none" and r.reply_text is None
            if not agent.draft_review_replies(db, b):
                break
            t = db.query(AgentTask).filter_by(business_id=project, kind="review_reply", status="pending").one()
        assert agent.draft_review_replies(db, b) == 0
        assert db.query(AgentTask).filter_by(business_id=project, kind="review_reply").count() == 3
    finally:
        db.close()


# 8 ------------------------------------------------------------------------------------------------------ old drafts make room
def test_a_post_or_photo_nobody_approved_in_time_gets_a_new_day_and_a_two_months_old_post_is_closed(project):
    db = SessionLocal()
    try:
        b = link(db, project)
        past = datetime.now(timezone.utc) - timedelta(days=5)
        old, p = _post_task(db, project, past, "pending")
        old.detail = {**old.detail, "source": "autopilot"}
        fresh, _ = _post_task(db, project, datetime.now(timezone.utc) - timedelta(hours=3), "pending")
        fresh.detail = {**fresh.detail, "source": "autopilot"}
        photo = AgentTask(business_id=project, agent="gbp", kind="gbp_photo", title="Photo", status="pending", requires_approval=True,
                          detail={"source": "autopilot", "file": "x.jpg", "publish_at": past.isoformat()})
        db.add(photo)
        stale, sp = _post_task(db, project, past, "pending")
        stale.detail, stale.created_at = {**stale.detail, "source": "autopilot"}, datetime.now(timezone.utc) - timedelta(days=70)
        db.commit()
        ap.tidy_waiting(db, b)
        for row in (old, fresh, photo, p, stale, sp):
            db.refresh(row)
        assert stale.status == "rejected" and sp.status == "draft"
        days = [ap.parse_when(t.detail["publish_at"]) for t in (old, fresh)]
        assert old.status == fresh.status == "pending" and p.status == "draft" and min(days) > datetime.now(timezone.utc) and days[0] != days[1]
        assert photo.status == "pending" and ap.parse_when(photo.detail["publish_at"]) > datetime.now(timezone.utc)
    finally:
        db.close()


# 9 ------------------------------------------------------------------------------------------------------ a passing Google error
def _due(db, project, monkeypatch, status):
    link(db, project)
    t, p = _post_task(db, project, datetime.now(timezone.utc) - timedelta(minutes=1), "scheduled")
    monkeypatch.setattr(FakeGoogle, "create_post", _refuse(status))
    ap.publish_due(db)
    db.refresh(t)
    db.refresh(p)
    failed = db.query(Notification).filter_by(business_id=project, kind="post_failed").count()
    return t, p, failed


def test_a_post_google_could_not_take_just_now_is_tried_again(project, monkeypatch):
    db = SessionLocal()
    try:
        t, p, told = _due(db, project, monkeypatch, 503)
        assert t.status == "scheduled" and p.status == "scheduled" and t.detail["tries"] == 1 and told == 0
    finally:
        db.close()


def test_a_post_that_may_have_reached_google_is_not_sent_again_by_itself(project, monkeypatch):
    db = SessionLocal()
    try:
        t, p, told = _due(db, project, monkeypatch, 500)
        assert t.status == "unknown" and p.status == "scheduled"  # held until Google is read: see services/reconcile.py
    finally:
        db.close()


def test_the_owner_is_told_when_a_reply_could_not_be_sent(project, monkeypatch):
    db = SessionLocal()
    try:
        link(db, project)
        t, _ = _reply_task(db, project)
        monkeypatch.setattr(FakeGoogle, "reply_review", _refuse(500))
        agent.decide(db, t, True, "owner")
        assert db.query(Notification).filter_by(business_id=project, kind="publish_failed").count() == 1
    finally:
        db.close()


def test_a_failed_send_of_a_post_that_is_live_by_now_cannot_be_retried(project, client):
    db = SessionLocal()
    try:
        link(db, project)
        t, p = _post_task(db, project, datetime.now(timezone.utc), "scheduled")
        t.status, p.status, p.external_id = "failed", "published", "locations/x/localPosts/9"
        db.commit()
        assert client.post(f"/api/v1/businesses/{project}/autopilot/items/{t.id}/retry").status_code == 409
        assert FakeGoogle.calls == []
    finally:
        db.close()


# 10 to 15 ----------------------------------------------------------------------------------------------- the dashboard says what is true
def _card(client, bid):
    return next(x for x in client.get("/api/v1/gbp/portfolio").json()["projects"] if x["id"] == bid)


def test_hours_that_came_from_google_show_on_the_card():
    from app.routers.gbp_portfolio import _hours_line
    def day(n, o, c):
        return {"openDay": n, "openTime": o, "closeDay": n, "closeTime": c}
    names = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]
    today = names[datetime.now().weekday()]
    assert _hours_line({"periods": [day(today, {"hours": 10}, {"hours": 19, "minutes": 30})]}) == "10:00 – 19:30"
    assert _hours_line({"periods": [day(today, {"hours": 9}, {"hours": 13}), day(today, {"hours": 16}, {"hours": 20})]}) == "09:00 – 13:00, 16:00 – 20:00"
    assert _hours_line({"periods": [day(today, {}, {"hours": 24})]}) == "Open 24 hours"
    assert _hours_line({"periods": [day(names[(names.index(today) + 1) % 7], {"hours": 10}, {"hours": 19})]}) == "Closed"
    assert _hours_line({}) is None


def test_every_screen_counts_the_same_unanswered_reviews(project, client):
    db = SessionLocal()
    try:
        link(db, project)
        for i, (status, gone) in enumerate([("none", False), ("draft", False), ("posted", False), ("none", True)]):
            db.add(Review(business_id=project, external_id=f"c{i}", rating=5, reply_status=status, gone_at=datetime.now(timezone.utc) if gone else None))
        db.commit()
        side = client.get(f"/api/v1/businesses/{project}/sidebar-health").json()["items"]["/reviews"]["label"]
        auto = client.get(f"/api/v1/businesses/{project}/autopilot").json()["results"]["reviews"]["unanswered"]
        assert (side, auto, _card(client, project)["reviews"]["waiting"]) == ("2 to reply", 2, 2)
    finally:
        db.close()


def test_the_pending_number_is_what_the_approval_queue_lists(project, client):
    db = SessionLocal()
    try:
        link(db, project)
        for agent_name, kind in [("gbp", "gbp_post"), ("review", "review_reply"), ("audit", "website_fix"), ("outreach", "outreach_email")]:
            db.add(AgentTask(business_id=project, agent=agent_name, kind=kind, title=kind, status="pending", detail={}))
        db.commit()
        assert _card(client, project)["pending"] == 2
    finally:
        db.close()


def test_a_reply_that_could_not_go_to_google_is_not_marked_as_sent(project):
    db = SessionLocal()
    try:
        t, r = _reply_task(db, project)  # the project is not linked
        agent.decide(db, t, True, "owner")
        assert t.status == "handoff" and t.applied_at is None and r.reply_status == "draft" and FakeGoogle.calls == []
    finally:
        db.close()


def test_a_reply_deleted_on_google_is_not_shown_as_answered(project, syncing):
    db = SessionLocal()
    try:
        b = link(db, project)
        _, r = _reply_task(db, project)
        r.reply_status, r.replied_at = "posted", datetime.now(timezone.utc) - timedelta(days=3)
        just = Review(business_id=project, external_id="r2", author="Ravi", rating=4, body="Good", reply_status="posted", reply_text="Thanks", replied_at=datetime.now(timezone.utc))
        db.add(just)
        db.commit()
        SyncGoogle.listed = [*SyncGoogle.listed, {"reviewId": "r2", "starRating": "FOUR", "comment": "Good", "reviewer": {"displayName": "Ravi"}}]
        gbp.sync_business(db, b)
        db.refresh(r)
        db.refresh(just)
        assert r.reply_status == "none" and r.reply_text is None
        assert just.reply_status == "posted"  # sent minutes ago: Google's list may not show it yet
    finally:
        db.close()


def test_the_daily_review_job_respects_replies_switched_off(project, monkeypatch):
    from app.models import Schedule
    from app.services import schedules
    _drafting(monkeypatch)
    db = SessionLocal()
    try:
        b = db.get(Business, project)
        db.add(Review(business_id=project, external_id="off1", rating=5, reply_status="none"))
        ap.save_settings(db, b, {"replies": False})
        db.commit()
        schedules.run_job(db, Schedule(business_id=project, job="reviews", every="daily"))
        assert db.query(AgentTask).filter_by(business_id=project, kind="review_reply").count() == 0
    finally:
        db.close()
