"""Google profile automation: the weekly number, the daily review read, crash safety, stale approvals and who may do what (offline)."""
from datetime import datetime, timedelta, timezone

import pytest

from app.db import SessionLocal
from app.models import AgentTask, AppUser, Business, Notification, Post, Review, Schedule
from app.services import agent, ai, approvals, auto_publish, autopilot as ap, gbp, post_image_host as ph, reconcile
from test_autopilot import FakeGoogle, fake_ai, fake_google, link, png, project  # noqa: F401 - fixtures
from test_gmb_loopholes import SyncGoogle, _leave_nothing_waiting, _post_task, _refuse, _reply_task, syncing  # noqa: F401 - fixtures

REAL_SOURCE, REAL_REVIEWS, REAL_CLIENT = ph.source_url, gbp.GbpClient.reviews, gbp.GbpClient


def _now():
    return datetime.now(timezone.utc)


def _sent(kind):
    return [c[0] for c in FakeGoogle.calls].count(kind)


@pytest.fixture
def db():
    s = SessionLocal()
    yield s
    s.rollback()
    s.close()


@pytest.fixture
def picture(monkeypatch):
    monkeypatch.setattr(ph, "picture_bytes", lambda b, p: b"x")


# --------------------------------------------------------------------------------------------------------- the daily read of Google
def _reviews_job(db, bid, every="off"):
    s = db.query(Schedule).filter_by(business_id=bid, job="reviews").first() or Schedule(business_id=bid, job="reviews")
    s.every, s.next_run_at = every, None
    db.add(s)
    db.commit()
    return s


def test_turning_automation_on_turns_the_daily_review_read_on(project, client, db):
    link(db, project)
    s = _reviews_job(db, project)
    assert client.put(f"/api/v1/businesses/{project}/autopilot/settings", json={"enabled": True}).status_code == 200
    db.refresh(s)
    assert s.every == "daily" and s.next_run_at is not None


def test_a_weekly_review_read_is_left_as_the_owner_set_it(project, client, db):
    link(db, project)
    s = _reviews_job(db, project, "weekly")
    client.put(f"/api/v1/businesses/{project}/autopilot/settings", json={"enabled": True})
    db.refresh(s)
    assert s.every == "weekly"


def test_the_owner_is_told_when_google_suspends_the_profile(project, db):
    from app.services import google_changes
    b = link(db, project)
    google_changes.report_state(db, b, {"verification": "verified"}, {"verification": "suspended"})
    db.commit()
    assert db.query(Notification).filter_by(business_id=project).count() == 1


# --------------------------------------------------------------------------------------------------------- how many a week
def _weeks(db, bid, kind):
    out = {}
    for t in db.query(AgentTask).filter_by(business_id=bid, kind=kind):
        if t.detail.get("publish_at"):
            w = datetime.fromisoformat(t.detail["publish_at"]).isocalendar()[:2]
            out[w] = out.get(w, 0) + 1
    return out


def test_one_post_a_week_stays_one_a_week_however_often_the_job_runs(project, db, monkeypatch):
    b = link(db, project)
    fake_ai(monkeypatch)
    k = iter(range(99))
    monkeypatch.setattr(ai, "complete_json", lambda *a, **kw: {"posts": [{"topic": "t", "title": "T", "body": f"{next(k)} different words about our lehenga rental in Pune, book a trial today please.", "cta_type": "BOOK"}]})
    ap.save_settings(db, b, {"enabled": True, "posts_per_week": 1, "post_days": ["mon", "wed", "fri"]})
    db.commit()
    for _ in range(6):
        ap.plan_posts(db, b)
    weeks = _weeks(db, project, "gbp_post")
    assert weeks and max(weeks.values()) == 1


def test_a_post_already_sent_this_week_counts(project, db):
    b = link(db, project)
    start = _now().date() + timedelta(days=7 - _now().weekday())  # next Monday
    at = datetime(start.year, start.month, start.day, 6, tzinfo=timezone.utc)
    db.add(AgentTask(business_id=project, agent="gbp", kind="gbp_post", title="x", status="applied", detail={"publish_at": at.isoformat()}))
    db.commit()
    slots = ap._free_slots(b, ["wed"], "10:00", 1, set(), start=start, per_week=1, weeks=ap._by_week(db, b, "gbp_post"))
    assert slots and slots[0].isocalendar()[:2] != at.isocalendar()[:2]


@pytest.mark.parametrize("per_week", [0, 1])
def test_photos_follow_their_own_number_a_week(project, db, per_week):
    b = link(db, project)
    ap.save_settings(db, b, {"photos_per_week": per_week, "photo_days": ["tue", "sat"]})
    db.commit()
    out = ap.add_photos(db, b, [{"name": f"{i}.png", "data": png(400 + i, 300)} for i in range(4)])
    assert len(out["added"]) == 4, out
    weeks = _weeks(db, project, "gbp_photo")
    assert weeks == {} if per_week == 0 else (len(weeks) == 4 and max(weeks.values()) == 1)


# --------------------------------------------------------------------------------------------------------- the right words on the right review
def test_the_edited_reply_is_the_one_that_is_sent(project, client, db):
    t, r = (link(db, project), _reply_task(db, project))[1]
    t.title = "Reply to 5★ review by Asha"
    db.commit()
    res = client.post(f"/api/v1/businesses/{project}/reviews/{r.id}/approve", json={"text": "My own words"})
    assert res.status_code == 200, res.text
    assert FakeGoogle.calls == [("reply", "My own words")]


def test_two_reviews_with_the_same_title_get_their_own_cards(project, client, db):
    b = link(db, project)
    a, c = [Review(business_id=project, external_id=x, author=None, rating=5, body="Great", reply_status="none") for x in ("a", "c")]
    db.add_all([a, c])
    db.commit()
    one = agent._task(db, b, "review", "review_reply", "Same title", "Medium", review_id=a.id, rating=5, text="for a")
    db.flush()
    two = agent._task(db, b, "review", "review_reply", "Same title", "Medium", review_id=c.id, rating=5, text="for c")
    db.commit()
    assert one.id != two.id
    client.post(f"/api/v1/businesses/{project}/reviews/{c.id}/approve", json={"text": "for c, edited"})
    db.expire_all()
    assert FakeGoogle.calls == [("reply", "for c, edited")]
    assert one.status == "pending" and one.detail["text"] == "for a" and two.status == "applied"


def test_a_new_draft_changes_the_waiting_card_too(project, client, db, monkeypatch):
    link(db, project)
    t, r = _reply_task(db, project)
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    monkeypatch.setattr(ai, "profile_text", lambda b: "x")
    monkeypatch.setattr(ai, "complete", lambda *a, **k: "A newer draft")
    res = client.post(f"/api/v1/businesses/{project}/reviews/{r.id}/draft", json={})
    assert res.status_code == 200, res.text
    db.refresh(t)
    assert t.detail["text"] == res.json()["reply_text"]


# --------------------------------------------------------------------------------------------------------- a stop in the middle
class Killed(BaseException):
    pass


@pytest.mark.parametrize("where", ["create_post", "add_media"])
def test_a_server_stop_while_sending_never_posts_twice(project, monkeypatch, picture, where):
    with SessionLocal() as db:
        link(db, project)
        t, p = _post_task(db, project, _now() - timedelta(minutes=1), "scheduled")
        tid, pid = t.id, p.id
        real = getattr(FakeGoogle, where)

        def die(self, *a, **k):
            if where == "create_post":
                real(self, *a, **k)  # Google took it; the answer never got back
            raise Killed()
        monkeypatch.setattr(FakeGoogle, where, die)
        with pytest.raises(Killed):
            ap.publish_due(db)
        db.rollback()
    monkeypatch.setattr(FakeGoogle, where, real)
    with SessionLocal() as db:
        ap.publish_due(db)
        t = db.get(AgentTask, tid)
        assert _sent("post") == 1
        if where == "add_media":
            assert t.status == "applied" and db.get(Post, pid).status == "published"
        else:  # looked up on Google, not sent again
            assert t.status == "unknown"
            t.result = {**t.result, "looked_at": (_now() - timedelta(minutes=5)).isoformat()}
            db.commit()
            listed = [{"name": "x/localPosts/1", "summary": gbp.post_summary(db.get(Post, pid).body), "createTime": _now().isoformat()}]
            monkeypatch.setattr(FakeGoogle, "local_posts", lambda self, a, l: listed, raising=False)
            assert reconcile.run(db) >= 1
            assert db.get(AgentTask, tid).status == "applied" and _sent("post") == 1


def test_an_item_being_sent_right_now_is_not_looked_up(project, db, monkeypatch):
    link(db, project)
    t, _ = _post_task(db, project, _now(), "scheduled")
    old = (_now() - timedelta(hours=30)).isoformat()
    t.status, t.result = "unknown", {"since": old, "looked_at": old, "looks": 2}
    db.commit()
    monkeypatch.setattr(agent, "_SENDING", {t.id})
    reconcile.run(db)
    db.refresh(t)
    assert t.status == "unknown"
    t.status = "rejected"
    db.commit()


# --------------------------------------------------------------------------------------------------------- a rewrite approved late
def _rewrite(db, b, monkeypatch):
    fake_ai(monkeypatch)
    ap.propose_profile(db, b, force=True)
    return db.query(AgentTask).filter_by(business_id=b.id, kind="profile_edit", status="pending").order_by(AgentTask.id.desc()).first()


def test_a_late_rewrite_keeps_the_service_added_since(project, db, monkeypatch):
    b = link(db, project)
    t = _rewrite(db, b, monkeypatch)
    b.services = [*b.services, {"name": "Added later", "description": "z"}]
    db.commit()
    ap.approve(db, b, t, "owner")
    names = [s["name"] for s in b.services]
    assert t.status == "applied", t.result
    assert "Added later" in names and "Bridal lehenga rental" in names and len(names) == len(set(names))


def test_a_description_changed_since_is_not_replaced_without_asking_again(project, db, monkeypatch):
    b = link(db, project)
    t = _rewrite(db, b, monkeypatch)
    b.description = "The owner wrote this themselves."
    db.commit()
    ap.approve(db, b, t, "owner")
    assert t.status == "pending" and "description" in t.result["note"]
    assert b.description == "The owner wrote this themselves." and _sent("profile") == 0
    ap.approve(db, b, t, "owner")  # they compared the two and still want it
    assert t.status == "applied" and b.description.startswith("Rental Co rents")
    assert b.google_watch  # Google's review of it is followed


# --------------------------------------------------------------------------------------------------------- who may do what
def test_the_clients_email_cannot_delete_the_profile_or_change_its_managers(project, db, monkeypatch):
    from fastapi import Response
    from fastapi.testclient import TestClient

    from app.auth import issue_session
    from app.config import get_settings
    from app.main import app
    b = link(db, project)
    b.contact_email = email = f"client{project}@shop.example"
    u = AppUser(email=email, name="Client", password_hash="x", role="manager", active=True, self_signup=True)
    db.add(u)
    db.commit()
    s, resp = get_settings(), Response()
    issue_session(resp, u.id, s, "x")
    for name in ("delete_location", "create_admin", "delete_admin", "add_admin", "remove_admin"):
        monkeypatch.setattr(FakeGoogle, name, lambda self, *a, **k: FakeGoogle.calls.append(("admin",)), raising=False)
    c = TestClient(app)
    c.cookies.set(s.session_cookie, resp.headers["set-cookie"].split(";")[0].split("=", 1)[1])
    base = f"/api/v1/businesses/{project}/gbp"
    assert c.get(f"/api/v1/businesses/{project}").status_code == 200  # the project itself stays open to them
    assert c.request("DELETE", f"{base}/profile", json={"confirm_name": b.name}).status_code == 403
    assert c.post(f"{base}/managers", json={"email": "friend@shop.example"}).status_code == 403
    assert c.request("DELETE", f"{base}/managers", params={"name": f"{b.gbp_location}/admins/1"}).status_code == 403
    assert FakeGoogle.calls == []


# --------------------------------------------------------------------------------------------------------- what Google says about the post
def test_a_post_google_rejects_at_once_is_not_called_published(project, db, monkeypatch, picture):
    link(db, project)
    monkeypatch.setattr(FakeGoogle, "create_post", lambda self, *a, **k: {"name": "x/localPosts/1", "state": "REJECTED"})
    t, p = _post_task(db, project, _now() - timedelta(minutes=1), "scheduled")
    ap.publish_due(db)
    assert t.status == "failed" and p.status == "failed" and p.external_id is None and _sent("photo") == 0


def test_a_post_google_rejects_later_is_reported_once(project, db, syncing, monkeypatch):
    b = link(db, project)
    p = Post(business_id=project, body="Our new collection", status="published", external_id="x/localPosts/9")
    db.add(p)
    db.commit()
    monkeypatch.setattr(gbp, "fetch_live", lambda client, b, loc: {"special_hours": [], "errors": {"media": "not read"}, "posts": [{"id": "x/localPosts/9", "state": "REJECTED"}], "search_keywords": []})
    gbp.sync_business(db, b, 1)
    gbp.sync_business(db, b, 1)
    db.refresh(p)
    assert p.status == "failed" and p.external_id is None
    assert len([n for n in db.query(Notification).filter_by(business_id=project) if "rejected your post" in n.title]) == 1


@pytest.mark.parametrize("state,words", [("PROCESSING", "sent to Google"), ("LIVE", "is live")])
def test_live_is_said_only_when_it_is_live(project, db, monkeypatch, picture, state, words):
    link(db, project)
    monkeypatch.setattr(FakeGoogle, "create_post", lambda self, *a, **k: {"name": "x/localPosts/1", "state": state})
    _post_task(db, project, _now() - timedelta(minutes=1), "scheduled")
    ap.publish_due(db)
    n = db.query(Notification).filter_by(business_id=project, kind="post_published").one()
    assert words in n.title


def test_nothing_is_sent_to_a_suspended_profile(project, db, picture):
    b = link(db, project)
    b.verification = "suspended"
    db.commit()
    t, _ = _post_task(db, project, _now() - timedelta(minutes=1), "scheduled")
    ap.publish_due(db)
    assert FakeGoogle.calls == [] and t.status == "pending" and "suspended" in t.result["note"]


# --------------------------------------------------------------------------------------------------------- answering without asking
@pytest.mark.parametrize("body,alone", [("", True), ("Loved it", True), ("Lovely outfit", True), ("Great staff 😊", True), ("Bahut bakwas service, paisa barbaad", False),
                                        ("Good but bakwas staff", False), ("खराब सेवा, पैसे वापस करा", False), ("खूप छान", False), ("Theek tha", False), ("great खराब", False)])
def test_only_plain_praise_is_answered_without_asking(project, db, body, alone):
    b = link(db, project)
    r = Review(business_id=project, external_id=f"q{abs(hash(body))}", rating=5, author="Z", body=body, review_at=_now(), reply_status="draft")
    db.add(r)
    db.flush()
    t = AgentTask(business_id=project, agent="review", kind="review_reply", title="x", detail={"review_id": r.id, "text": "Thank you"})
    db.add(t)
    db.flush()
    assert bool(auto_publish._qualifies(db, b, t, _now() - timedelta(days=1))) is alone


# --------------------------------------------------------------------------------------------------------- long lists and lost sign-ins
class Pager:
    def __init__(self, total):
        self.all = [{"reviewId": f"m{i}", "starRating": "FIVE", "reviewer": {"displayName": f"P{i}"}, "comment": f"c{i}"} for i in range(total)]

    def _req(self, method, url, params=None, **k):
        o = int((params or {}).get("pageToken") or 0)
        return {"reviews": self.all[o:o + 50], **({"nextPageToken": str(o + 50)} if o + 50 < len(self.all) else {})}


def test_more_than_500_reviews_are_all_read():
    assert len(REAL_REVIEWS(Pager(620), "a", "l")) == 620


def test_reviews_beyond_the_reading_limit_are_not_marked_as_gone(project, db, syncing, monkeypatch):
    b = link(db, project)
    old = Review(business_id=project, external_id="old", author="P", rating=5, body="c", reply_status="posted")
    db.add(old)
    db.commit()
    monkeypatch.setattr(gbp, "MAX_REVIEWS", 1)  # the list stops at one review
    gbp.sync_business(db, b, 1)
    db.refresh(old)
    assert old.gone_at is None
    monkeypatch.setattr(gbp, "MAX_REVIEWS", 5000)  # the whole list was read, and it is not there
    gbp.sync_business(db, b, 1)
    db.refresh(old)
    assert old.gone_at is not None


def test_a_scheduled_post_waits_for_the_sign_in_and_then_goes_out(project, db, monkeypatch, picture):
    b = link(db, project)
    t, _ = _post_task(db, project, _now() - timedelta(minutes=1), "scheduled")

    def lost(self, *a, **k):
        raise gbp.SignInLost("Google access was revoked or expired")
    real = FakeGoogle.create_post
    monkeypatch.setattr(FakeGoogle, "create_post", lost)
    ap.publish_due(db)
    assert t.status == "scheduled"  # not a failure: nothing was sent
    b.connection.status = "error"
    t.detail = {k: v for k, v in t.detail.items() if k != "retry_at"}
    db.commit()
    monkeypatch.setattr(FakeGoogle, "create_post", real)
    ap.publish_due(db)
    assert t.status == "scheduled" and _sent("post") == 0
    b.connection.status = "active"
    db.commit()
    ap.publish_due(db)
    assert t.status == "applied" and _sent("post") == 1


def test_googles_revoked_answer_is_the_lost_sign_in(monkeypatch):
    class Conn:
        id, email, refresh_token_enc = None, "x@y.example", "x"

    class Answer:
        status_code = 400

        def __init__(self, error):
            self.error = error

        def json(self):
            return {"error": self.error}
    monkeypatch.setattr(gbp.crypto, "unseal", lambda v: "t")
    for error, kind in (("invalid_grant", gbp.SignInLost), ("temporarily_unavailable", gbp.GbpError)):
        monkeypatch.setattr(gbp.httpx, "post", lambda *a, **k: Answer(error))
        with pytest.raises(gbp.GbpError) as e:
            REAL_CLIENT(Conn())._token()
        assert type(e.value) is kind and e.value.status == 401


# --------------------------------------------------------------------------------------------------------- the queue
def test_a_due_post_is_not_stuck_behind_many_later_ones(project, db, picture):
    link(db, project)
    db.add_all([AgentTask(business_id=project, agent="gbp", kind="gbp_photo", title="later", status="scheduled", requires_approval=True, detail={"publish_at": (_now() + timedelta(days=30)).isoformat()}) for _ in range(210)])
    db.commit()
    t, _ = _post_task(db, project, _now() - timedelta(minutes=1), "scheduled")
    ap.publish_due(db)
    assert t.status == "applied"


def test_a_retry_keeps_its_approval_when_the_picture_moved_to_google(project, db, monkeypatch, picture):
    link(db, project)
    t, p = _post_task(db, project, _now() - timedelta(minutes=1), "scheduled")
    p.image_url = "http://localhost/upload/a.jpg"
    db.commit()
    approvals.record(db, t, "owner", _now())
    db.commit()

    def hosted(db_, b, post):
        post.image_url = "https://pub.example/post.jpg"
        return post.image_url
    monkeypatch.setattr(ph, "source_url", hosted)
    real = FakeGoogle.create_post
    monkeypatch.setattr(FakeGoogle, "create_post", _refuse(503))
    ap.publish_due(db)
    assert t.status == "scheduled"
    t.detail = {**t.detail, "retry_at": (_now() - timedelta(minutes=1)).isoformat()}
    db.commit()
    monkeypatch.setattr(FakeGoogle, "create_post", real)
    ap.publish_due(db)
    assert t.status == "applied", t.result
    p.image_url = "https://other.example/swapped.jpg"  # another picture is still another picture
    assert approvals.problem(db, t, False)
