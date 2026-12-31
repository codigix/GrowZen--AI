"""Guardrails: nothing about another project is queued or sent, high-risk items are decided one by one, failures carry a code and a time, and a change can be put back (offline)."""
from datetime import date, datetime, timedelta, timezone

import httpx
import pytest

from app.db import SessionLocal
from app.models import ActivityLog, AgentTask, AppUser, Business, Notification, Post, Review
from app.services import autopilot as ap, failures, gbp, google_changes, notify
from app.services.preflight import Guard
from test_autopilot import FakeGoogle, fake_google, link, png, project  # noqa: F401 - fixtures

CLEAN = "Come and try our new wedding collection this week, our team will help you choose the outfit and the size."


@pytest.fixture
def other(client, project):
    """Another client of the same owner."""
    with SessionLocal() as db:  # leftovers of earlier tests use the same websites
        for b in db.query(Business).filter(Business.id != project):
            b.website = b.phone = None
        me = db.get(Business, project)
        me.phone, me.owner_id = "+91 90000 11111", "guard"
        db.commit()
    bid = client.post("/api/v1/businesses", json={"name": "Codigix Test", "city": "Pune", "website": "https://codigix-test.example", "phone": "+91 98765 43210"}).json()["id"]
    with SessionLocal() as db:
        db.get(Business, bid).owner_id = "guard"
        db.commit()
    return bid


def _url(bid, rest):
    return f"/api/v1/businesses/{bid}/{rest}"


def _tasks(bid):
    with SessionLocal() as db:
        return db.query(AgentTask).filter(AgentTask.business_id == bid, AgentTask.kind.in_(ap.GATED_KINDS)).count()


def _queue(db, bid, body=CLEAN, **post):
    p = Post(business_id=bid, post_type=post.pop("post_type", "Update"), body=body, status="draft", **post)
    db.add(p)
    db.flush()
    at = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
    t = AgentTask(business_id=bid, agent="gbp", kind="gbp_post", title=f"Post {p.id}", detail={"post_id": p.id, "body": body, "publish_at": at, "source": "autopilot"})
    db.add(t)
    db.commit()
    return t


# ---- 1. pre-flight
@pytest.mark.parametrize("post", [
    {"body": CLEAN, "cta_type": "LEARN_MORE", "cta_url": "https://www.codigix-test.example/services"},
    {"body": CLEAN + " See codigix-test.example"},
    {"body": CLEAN + " Call 098765-43210"}])
def test_a_post_with_another_clients_website_or_number_never_reaches_the_queue(client, project, other, post):
    r = client.post(_url(project, "posts"), json=post)
    assert r.status_code == 422 and "Codigix Test" in r.json()["detail"] and r.json()["code"] == "preflight"
    assert _tasks(project) == 0
    with SessionLocal() as db:
        assert db.query(Post).filter_by(business_id=project).count() == 0
    assert client.post(_url(project, "posts"), json={"body": CLEAN, "cta_type": "LEARN_MORE", "cta_url": "https://rental.example/book"}).status_code == 201


def test_links_and_numbers_of_another_client_are_not_saved_on_the_profile(client, project, other):
    with SessionLocal() as db:
        link(db, project)
    for body in ({"booking_url": "https://codigix-test.example/book"}, {"phone": "9876543210"}, {"description": "Visit codigix-test.example for more."}, {"services": [{"name": "Rental", "description": "codigix-test.example"}]}):
        r = client.patch(f"/api/v1/businesses/{project}", json=body)
        assert r.status_code == 422 and "Codigix Test" in r.json()["detail"], (body, r.text)
    assert FakeGoogle.calls == []


def test_a_waiting_item_is_checked_again_when_it_is_approved_edited_and_sent(client, project, other):
    with SessionLocal() as db:
        b = link(db, project)
        good, bad = _queue(db, project), _queue(db, project, body=CLEAN + " codigix-test.example")
        good, bad = good.id, bad.id
        r = client.post(_url(project, f"autopilot/items/{bad}/approve"), json={"now": True})
        assert r.status_code == 409 and "codigix-test.example" in r.json()["detail"]
        assert client.post(f"/api/v1/tasks/{bad}/approve").status_code == 422
        assert client.patch(_url(project, f"autopilot/items/{good}"), json={"text": "Now at codigix-test.example"}).status_code == 422
        assert client.post(_url(project, f"autopilot/items/{good}/approve"), json={}).status_code == 200
        db.expire_all()
        # it was fine when it was approved: the text names the website of a project added afterwards
        db.get(Business, other).website = "https://collection.example"
        t = db.get(AgentTask, good)
        p = db.get(Post, t.detail["post_id"])
        assert p.body == CLEAN  # the refused edit was not kept
        p.cta_url = "https://collection.example"
        from app.services import approvals
        approvals.record(db, t, "Meera")
        t.detail = {**t.detail, "publish_at": datetime.now(timezone.utc).isoformat()}
        db.commit()
        ap.publish_due(db)
        db.refresh(t)
        assert t.status == "pending" and "collection.example" in t.result["note"] and FakeGoogle.calls == []
        assert db.query(ActivityLog).filter_by(business_id=b.id, action="task_blocked").one().detail["code"] == "WRONG_BUSINESS"


def test_a_shared_number_or_a_social_page_is_not_another_clients(client, project, other):
    with SessionLocal() as db:
        o = db.get(Business, other)
        o.phone, o.website = "+91 90000 11111", "https://facebook.com/codigix"
        db.commit()
        g = Guard(db, db.get(Business, project))
        assert g.foreign("Call 90000 11111", "https://facebook.com/rental") is None


def test_a_reply_does_not_share_private_contact_details(client, project, other):
    with SessionLocal() as db:
        db.add(Review(business_id=project, external_id="r1", author="Asha", rating=5, body="Lovely", reply_status="none"))
        db.commit()
        rid = db.query(Review).filter_by(business_id=project).one().id
        g = Guard(db, db.get(Business, project))
        assert g.private("Thank you Asha, call us on +91 90000 11111 or write to hello@rental.example. See you on 2026-12-31 10:00") is None
    for text, word in (("Thank you, your number 91234 56789 is noted", "phone number"), ("We wrote to asha@mail.example", "email")):
        r = client.post(_url(project, f"reviews/{rid}/approve"), json={"text": text})
        assert r.status_code == 422 and word in r.json()["detail"]
    assert _tasks(project) == 0


def test_an_offer_that_has_ended_is_not_sent(client, project):
    with SessionLocal() as db:
        b = link(db, project)
        old = _queue(db, project, post_type="Offer", title="Sale", starts_on=date.today() - timedelta(days=9), ends_on=date.today() - timedelta(days=3))
        late = _queue(db, project, post_type="Offer", title="Sale", starts_on=date.today(), ends_on=date.today() + timedelta(days=1))
        with pytest.raises(ap.AutopilotError, match="ended on"):
            ap.approve(db, b, old, "Meera")
        with pytest.raises(ap.AutopilotError, match="after it has ended"):
            ap.approve(db, b, late, "Meera", publish_at=datetime.now(timezone.utc) + timedelta(days=4))


# ---- 2. risk
def test_risk_levels_and_the_counts_agree_on_every_screen(client, project, other):
    with SessionLocal() as db:
        link(db, project)
        low = _queue(db, project).id
        for body in ("We are the best rental shop in Pune, come and see it for yourself today.", "Flat 20% discount on every outfit in the shop until Sunday evening."):
            _queue(db, project, body=body)
        _queue(db, project, body="We worked with Codigix Test on a new look for the shop, come and see it.")
        revs = [(5, "Lovely outfit", "low"), (4, "Nice people", "low"), (2, "Poor fit", "high"), (5, "Good but they kept my deposit, this is fraud", "high")]
        want = {}
        for i, (stars, body, level) in enumerate(revs):
            r = Review(business_id=project, external_id=f"x{i}", author=f"A{i}", rating=stars, body=body, reply_status="draft", reply_text="Thank you for coming.")
            db.add(r)
            db.flush()
            t = AgentTask(business_id=project, agent="review", kind="review_reply", title=f"Reply {i}", detail={"review_id": r.id, "text": "Thank you for coming.", "rating": stars})
            db.add(t)
            db.flush()
            want[t.id] = level
        db.add(AgentTask(business_id=project, agent="gbp", kind="profile_edit", title="Rewrite", detail={"source": "autopilot", "changes": {"description": "New words"}}))
        db.add(AgentTask(business_id=project, agent="gbp", kind="profile_edit", title="Photos (2 of 10+)", detail={}))  # a finding of the audit
        db.add(AgentTask(business_id=project, agent="gbp", kind="gbp_photo", title="Lost", status="failed", detail={"file": f"autopilot/{project}/a.jpg"}))
        db.commit()
    auto = client.get(_url(project, "autopilot")).json()
    page = client.get(_url(project, "gbp/tasks")).json()
    q = f"?business_id={project}&decisions=true"
    counts, items = client.get(f"/api/v1/tasks/counts{q}").json(), client.get(f"/api/v1/tasks{q}&status=pending").json()
    assert auto["counts"]["inbox"] == page["counts"]["approve"] == counts["pending"] == len(items) == 9
    assert auto["counts"]["failed"] == page["counts"]["failed"] == counts["failed"] == 1
    assert (auto["counts"]["low"], auto["counts"]["high"]) == (page["counts"]["low"], page["counts"]["high"]) == (3, 6)
    level = {i["id"]: i["risk"] for i in items}
    assert level == {i["id"]: i["risk"] for i in auto["inbox"]} == {i["id"]: i["risk"] for i in page["approve"]}
    assert level[low] == "low" and all(level[i] == v for i, v in want.items()) and all(i["risk_why"] for i in items)

    r = client.post(_url(project, "autopilot/approve-low-risk"), json={"ids": list(level)}).json()
    assert low in r["approved"] and not {i for i, v in level.items() if v == "high"} & set(r["approved"])
    assert sum("by itself" in e["error"] for e in r["errors"]) == 6


def test_a_repeat_of_a_recent_post_waits_for_a_person(project):
    with SessionLocal() as db:
        b = link(db, project)
        db.add(Post(business_id=project, post_type="Update", body=CLEAN, status="published"))
        t = _queue(db, project, body=CLEAN.replace("this week", "this month"))
        level, why = Guard(db, b).risk(t)
        assert level == "high" and "30 days" in why


# ---- 3. failures
@pytest.fixture
def mails(monkeypatch):
    sent = []
    monkeypatch.setattr(notify, "send_email", lambda to, subject, body, **kw: sent.append((to, subject, body)) or True)
    from app.config import get_settings
    s = get_settings()
    monkeypatch.setattr(s, "smtp_host", "smtp.example")
    monkeypatch.setattr(s, "smtp_from", "app@example.com")
    return sent


def _owned(db, bid):
    u = db.query(AppUser).filter_by(email="owner@guard.example").first()
    if not u:
        u = AppUser(email="owner@guard.example", name="Owner", role="editor", password_hash="x")
        db.add(u)
        db.flush()
    b = db.get(Business, bid)
    b.owner_id, b.contact_email = str(u.id), "client@guard.example"
    db.commit()


@pytest.mark.parametrize("exc,status,code", [("google", 400, "GOOGLE_403"), ("time", 502, "TIMEOUT"), ("bug", 500, "NOT_SENT")])
def test_a_failed_sync_shows_a_code_and_the_time_and_is_told_once(client, project, mails, monkeypatch, exc, status, code):
    def fail(db, b, days=60):
        if exc == "google":
            e = gbp.GbpError("Google refused access")
            e.status = 403
            raise e
        raise httpx.ReadTimeout("slow") if exc == "time" else KeyError("reviews")
    monkeypatch.setattr(gbp, "sync_business", fail)
    with SessionLocal() as db:
        link(db, project)
        _owned(db, project)
    for _ in range(2):
        if exc == "bug":
            with pytest.raises(KeyError):
                client.post(_url(project, "sync"))
        else:
            assert client.post(_url(project, "sync")).status_code == status
    f = client.get(_url(project, "gbp/sync-status")).json()["failed"]
    assert f["code"] == code and f["error"] and datetime.fromisoformat(f["at"])
    assert [(to, "sync failed" in s, f"Error code: {code}" in b and "Time: " in b) for to, s, b in mails] == [("owner@guard.example", True, True)]  # once, and not to the client
    with SessionLocal() as db:
        assert db.query(Notification).filter(Notification.business_id == project, Notification.title.like("Google sync failed%")).count() == 1


def test_a_post_google_refuses_is_failed_with_a_code_a_time_and_an_email(client, project, mails, monkeypatch):
    def refuse(self, *a, **k):
        e = gbp.GbpError("Google API 400: bad picture")
        e.status = 400
        raise e
    monkeypatch.setattr(FakeGoogle, "create_post", refuse)
    with SessionLocal() as db:
        link(db, project)
        _owned(db, project)
        tid = _queue(db, project).id
    it = client.post(_url(project, f"autopilot/items/{tid}/approve"), json={"now": True}).json()
    assert it["status"] == "failed" and it["result"]["code"] == "GOOGLE_400" and datetime.fromisoformat(it["result"]["at"])
    log = next(a for a in client.get(f"/api/v1/activity?business_id={project}").json() if a["action"] == "task_failed")
    assert log["detail"]["code"] == "GOOGLE_400" and log["detail"]["kind"] == "gbp_post" and len(mails) == 1


def test_an_approved_post_of_an_unlinked_profile_is_not_dropped_silently(project, mails):
    with SessionLocal() as db:
        b = link(db, project)
        _owned(db, project)
        t = _queue(db, project)
        ap.approve(db, b, t, "Meera")
        b.gbp_location = None
        t.detail = {**t.detail, "publish_at": datetime.now(timezone.utc).isoformat()}
        db.commit()
        ap.publish_due(db)
        db.refresh(t)
        assert t.status == "failed" and t.result["code"] == "NOT_SENT" and len(mails) == 1
        assert db.query(ActivityLog).filter_by(business_id=project, action="task_failed").count() == 1


def test_the_owner_is_told_when_the_profile_is_suspended_or_closed(project):
    with SessionLocal() as db:
        b = db.get(Business, project)
        google_changes.report_state(db, b, {}, {"verification": "suspended", "open_status": "open"})  # first sync: nothing to compare with
        google_changes.report_state(db, b, {"verification": "verified", "open_status": "open"}, {"verification": "unknown", "open_status": "open"})
        assert db.query(Notification).filter_by(business_id=project).count() == 0
        google_changes.report_state(db, b, {"verification": "verified", "open_status": "open"}, {"verification": "suspended", "open_status": "closed_permanently"})
        db.commit()
        assert [n.title for n in db.query(Notification).filter_by(business_id=project).order_by(Notification.id)] == ["Google suspended the profile: Rental Co", "Google shows Rental Co as closed permanently"]


# ---- before, after and undo
def _entry(client, bid, action):
    return next(a for a in client.get(f"/api/v1/activity?business_id={bid}").json() if a["action"] == action and (a["detail"] or {}).get("changes"))


def test_a_change_keeps_before_and_after_and_can_be_put_back_once(client, project):
    with SessionLocal() as db:
        link(db, project)
    old = "We rent designer lehengas for weddings in Pune."
    assert client.patch(f"/api/v1/businesses/{project}", json={"description": "Something else entirely.", "tone": "warm"}).status_code == 200
    e = _entry(client, project, "business_updated")
    assert e["actor"] and e["detail"]["changes"] == {"description": {"before": old, "after": "Something else entirely."}} and e["detail"]["undo"] is True
    undo = _url(project, f"gbp/history/{e['id']}/undo")
    FakeGoogle.calls = []
    assert client.post(undo).status_code == 200
    assert client.get(f"/api/v1/businesses/{project}").json()["description"] == old and ("profile", ["profile"]) in FakeGoogle.calls  # it went to Google too
    assert client.post(undo).status_code == 409
    assert _entry(client, project, "business_updated")["detail"]["changes"]["description"]["after"] == old  # an entry of its own


def test_a_change_that_was_changed_again_is_not_undone(client, project, other):
    client.patch(f"/api/v1/businesses/{project}", json={"description": "Second text."})
    e = _entry(client, project, "business_updated")
    client.patch(f"/api/v1/businesses/{project}", json={"description": "Third text."})
    r = client.post(_url(project, f"gbp/history/{e['id']}/undo"))
    assert r.status_code == 409 and "changed again" in r.json()["detail"]
    assert client.post(_url(other, f"gbp/history/{e['id']}/undo")).status_code == 404


def test_an_approved_rewrite_and_a_value_google_replaced_can_be_put_back(client, project):
    with SessionLocal() as db:
        b = link(db, project)
        t = AgentTask(business_id=project, agent="gbp", kind="profile_edit", title="Rewrite", detail={"source": "autopilot", "changes": {"description": "A better text."}})
        db.add(t)
        db.commit()
        ap.approve(db, b, t, "Meera")
        assert t.status == "applied"
    e = _entry(client, project, "task_applied")
    assert e["detail"]["changes"]["description"]["after"] == "A better text." and e["detail"]["undo"]
    assert client.post(_url(project, f"gbp/history/{e['id']}/undo")).status_code == 200
    with SessionLocal() as db:
        b = db.get(Business, project)
        b.name = "Rental Co Cheap Lehenga"
        google_changes.report_overwritten(db, b, {"name": "Rental Co"})
        db.commit()
    e = _entry(client, project, "google_replaced")
    assert client.post(_url(project, f"gbp/history/{e['id']}/undo")).status_code == 200
    assert client.get(f"/api/v1/businesses/{project}").json()["name"] == "Rental Co"


def test_small_and_already_sent_photos_are_refused(project):
    with SessionLocal() as db:
        b = link(db, project)
        assert "too small" in ap.add_photos(db, b, [{"name": "s.png", "data": png(200, 180)}])["errors"][0]
        assert ap.add_photos(db, b, [{"name": "a.png", "data": png()}])["added"] == ["a.png"]
        db.query(AgentTask).filter_by(business_id=project, kind="gbp_photo").one().status = "applied"
        db.commit()
        assert "already sent" in ap.add_photos(db, b, [{"name": "b.png", "data": png()}])["errors"][0]
