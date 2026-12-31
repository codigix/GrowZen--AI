"""Full automation with permission: the owner is asked, a late approval still goes out, only the approved picture is sent, and the citation step tells the truth (offline)."""
from datetime import datetime, timedelta, timezone

import pytest

from app.db import SessionLocal
from app.models import AgentTask, Business, Notification, Post
from app.routers import gmb_engine as page
from app.services import autopilot as ap, citation_sites, failures, gmb_engine as engine, post_image_host as ph
from test_autopilot import FakeGoogle, fake_ai, fake_google, link, project  # noqa: F401 - fixtures

SOURCE_URL = ph.source_url  # the real one: the shared fixture replaces it


def _now():
    return datetime.now(timezone.utc)


@pytest.fixture
def db():
    s = SessionLocal()
    yield s
    s.rollback()
    s.close()


def _waiting(db, bid, at, **post):
    p = Post(business_id=bid, title="Lehengas for a winter wedding", body="Try our designer lehengas on at the studio in Pune this week.", status="draft", **post)
    db.add(p)
    db.flush()
    t = AgentTask(business_id=bid, agent="gbp", kind="gbp_post", title="Post for Mon 01 Jan: Lehengas", status="pending", requires_approval=True, detail={"source": "autopilot", "post_id": p.id, "publish_at": at.isoformat()})
    db.add(t)
    db.commit()
    return t, p


# ---------------------------------------------------------------------------------------------------- asking for permission
@pytest.fixture
def mails(monkeypatch):
    sent = []
    monkeypatch.setattr(failures, "alerts_to", lambda db, b: "owner@example.in")
    monkeypatch.setattr(failures, "mail", lambda to, title, body, link, err="": sent.append((to, title, body, link)) or True)
    return sent


def test_the_owner_is_asked_by_email_once_and_only_for_new_items(project, db, mails, monkeypatch):
    b = link(db, project)
    b.contact_email = "client@example.in"
    fake_ai(monkeypatch)
    ap.save_settings(db, b, {"enabled": True, "posts_per_week": 1, "replies": False, "profile": False, "keywords": False})
    db.commit()
    before = db.query(AgentTask.id).order_by(AgentTask.id.desc()).limit(1).scalar() or 0
    assert ap.run_job(db, b)["posts"]["made"] == 1
    (to, title, body, to_page), = mails
    assert to == "owner@example.in" and "waits for your approval" in title and "Google post" in body and "Goes out:" in body and to_page == "/gmb-automation?tab=queue"
    bell = db.query(Notification).filter_by(business_id=project, kind="autopilot").order_by(Notification.id.desc()).first()
    assert bell.link == to_page and bell.emailed is True
    assert db.query(AgentTask).filter_by(business_id=project, kind="gbp_post").one().status == "pending"  # asking is not approving
    db.add(AgentTask(business_id=project, agent="gbp", kind="profile_edit", title="Photos (2 of 10+)", status="pending", requires_approval=True, detail={}))  # a finding of the audit
    db.commit()
    ap.ask_by_email(db, b, before)
    assert "1 item waits" in mails[-1][1] and "Photos (2 of 10+)" not in mails[-1][2]


def test_the_email_can_be_switched_off_and_a_mail_problem_never_stops_the_drafts(project, db, mails, monkeypatch, client):
    assert client.put(f"/api/v1/businesses/{project}/autopilot/settings", json={"approval_email": False}).json()["approval_email"] is False
    fake_ai(monkeypatch)
    b = link(db, project)
    ap.save_settings(db, b, {"enabled": True, "posts_per_week": 1, "replies": False, "profile": False, "keywords": False})
    db.commit()
    ap.run_job(db, b)
    assert mails == [] and db.query(AgentTask).filter_by(business_id=project, kind="gbp_post").count() == 1


# ---------------------------------------------------------------------------------------------------- approving late
def test_a_post_approved_after_its_day_goes_out_on_the_next_free_day(project, db):
    b = link(db, project)
    ap.save_settings(db, b, {"enabled": True, "posts_per_week": 1})
    t, p = _waiting(db, project, _now() - timedelta(hours=5))
    ap.approve(db, b, t, "owner")
    at = ap.parse_when(t.detail["publish_at"])
    assert t.status == "scheduled" and at > _now() and ap._aware(p.scheduled_for) == at and t.title.startswith(f"Post for {at.astimezone(ap.localtime.tz_of(b)):%a %d %b}:")


def test_a_time_the_person_chose_in_the_past_is_still_refused(project, db):
    b = link(db, project)
    t, _ = _waiting(db, project, _now() + timedelta(days=2))
    with pytest.raises(ap.AutopilotError, match="future"):
        ap.approve(db, b, t, "owner", _now() - timedelta(hours=1))


# ---------------------------------------------------------------------------------------------------- the approved picture or nothing
def test_a_picture_made_on_another_computer_is_never_swapped_for_a_different_one(project, db, client, monkeypatch):
    monkeypatch.setattr(ph, "_public_bases", lambda: [])
    monkeypatch.setattr(ph, "source_url", SOURCE_URL)
    b = link(db, project)
    t, p = _waiting(db, project, _now() + timedelta(days=1), image_url=f"http://localhost:8000/api/v1/public/gbp-post-image/upload/{project}/{'a' * 24}.jpg")
    with pytest.raises(ph.HostError, match="another computer"):
        ph.picture_bytes(b, p)
    assert client.get(f"/api/v1/public/gbp-post-image/{ph.token_for(p.id)}.jpg").status_code == 404
    sent = []
    monkeypatch.setattr(FakeGoogle, "create_post", lambda self, *a, **k: sent.append(a) or {"name": "x"})
    ap.approve(db, b, t, "owner", now=True)
    db.refresh(t)
    assert t.status == "failed" and "approved picture" in t.result["error"] and sent == []


# ---------------------------------------------------------------------------------------------------- citations
def test_the_citation_step_counts_only_what_was_compared(project, db, monkeypatch):
    b = link(db, project)
    b.citation_listings = {"bing": {"url": "https://www.bing.com/forbusiness/singleEntity?bizid=1", "status": "listed"}}
    db.commit()
    assert engine.run(db, b, "citations")[0] == {"step": "citations", "status": "waiting", "note": "None of the saved links could be compared. 1 link opens your own account page: add the public listing links instead."}
    b.citation_listings = {**b.citation_listings, "facebook": {"url": "https://www.facebook.com/some.page"}}
    db.commit()
    monkeypatch.setattr(citation_sites, "fetch_page", lambda url: (200, f"<title>{b.name}</title>{b.name}"))
    out = engine.run(db, b, "citations")[0]
    assert out["status"] == "ok" and out["note"].startswith("1 of 2 saved listings compared, 0 with different details. 1 link opens your own account page")
    assert any(n["title"] == "Replace 1 listing link" for n in page.plan(b, db)["needs"])
