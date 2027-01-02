"""The month on the GMB Automation page: where the profile stands, the saved plan, and each day with what was done or is planned (offline)."""
from collections import Counter
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.models import ActivityLog, AgentTask, Business, InsightDay, Post, Review, ReviewCustomer, Schedule, SearchSnapshot
from app.services import autopilot as ap, gmb_month, gmb_strategy, localtime
from test_autopilot import fake_google, link, project  # noqa: F401 - fixtures

LONG = "We rent bridal lehengas, sherwanis and jewellery in Pune for weddings and functions. " * 4


@pytest.fixture
def db():
    s = SessionLocal()
    yield s
    s.rollback()
    s.close()


def _now():
    return datetime.now(timezone.utc)


def _on(db, bid, **settings):
    b = link(db, bid)
    b.place_id = "ChIJ-month"  # Google's review form can be built from it
    ap.save_settings(db, b, {"enabled": True, **settings})
    db.commit()
    return b


def _get(client, bid, month=None):
    r = client.get(f"/api/v1/businesses/{bid}/gmb-engine/month" + (f"?month={month}" if month else ""))
    assert r.status_code == 200, r.text
    return r.json()


def _items(out, kind=None, state=None):
    return [(d["date"], x) for d in out["days"] for x in d["items"] if (kind is None or x["type"] == kind) and (state is None or x["state"] == state)]


def _kept(db, bid):
    db.expire_all()
    return list(db.scalars(select(SearchSnapshot).where(SearchSnapshot.business_id == bid, SearchSnapshot.kind.startswith("gmb_plan:", autoescape=True))))


def test_this_month_shows_what_was_done_and_counts_it_in_the_plan(project, db, client):
    b = _on(db, project)
    today = localtime.today(b)
    db.add_all([Post(business_id=project, body="We rent bridal lehengas.", title="Bridal lehengas", status="published", published_at=_now()),
                Review(business_id=project, rating=5, author="Asha", review_date=today), Review(business_id=project, rating=4, author="Ravi", review_date=today),
                ReviewCustomer(business_id=project, name="Meera", phone="919800000001", status="asked", asked_at=_now()),
                InsightDay(business_id=project, day=today, calls=2, directions=1, website_clicks=3, views_search=20, views_maps=11),
                ActivityLog(actor="automatic", action="gmb_step", business_id=project, detail={"step": "drafts", "status": "ok", "note": "Written: 2 posts."}),
                ActivityLog(actor="automatic", action="gmb_step", business_id=project, detail={"step": "maps", "status": "failed", "note": "Places quota is used up"}),
                ActivityLog(actor="automatic", action="gmb_step", business_id=project, detail={"step": "ask", "status": "waiting", "note": "1 customer to remind"})])
    db.commit()
    out = _get(client, project)
    assert out["kind"] == "current" and out["month"] == f"{today:%Y-%m}" and out["today"] == today.isoformat() and len(out["days"]) == (gmb_month.add_months(today, 1) - today.replace(day=1)).days
    day = next(d for d in out["days"] if d["date"] == today.isoformat())
    done = {x["type"]: x["text"] for x in day["items"] if x["state"] == "done"}
    assert done["post"] == "Post published: Bridal lehengas" and done["review"] in ("2 new reviews: 5★, 4★", "2 new reviews: 4★, 5★")
    assert done["ask"] == "Asked 1 customer for a review" and done["draft"] == "Written: 2 posts"
    assert day["figures"] == {"views": 31, "calls": 2, "directions": 1, "website_clicks": 3}
    failed = [x for x in day["items"] if x["state"] == "failed"]
    assert [x["text"] for x in failed] == ["Maps check"] and failed[0]["note"] == "Places quota is used up"
    assert not [x for x in day["items"] if x["type"] == "check" and "remind" in str(x["note"])]  # the daily steps are not listed one by one
    assert out["results"] == {"posts": 1, "replies": 0, "photos": 0, "reviews": 2, "asked": 1, "figure_days": 1, "views": 31, "calls": 2, "directions": 1, "website_clicks": 3}
    plan = out["plan"]
    assert plan["saved"] == today.isoformat() and plan["reviews"] == {"planned": gmb_strategy.STEADY, "done": 2}
    assert plan["posts"]["done"] == 1 and plan["posts"]["planned"] >= 1
    assert list(out["levers"]) == ["profile", "website", "listings"] and plan["improvements"] and {i["lever"] for i in plan["improvements"]} <= set(out["levers"])
    assert out["stand"]["reviews"]["unanswered"] == 2 and 0 <= out["stand"]["score"] <= 100


def test_the_months_plan_is_saved_and_followed(project, db, client):
    b = _on(db, project, posts_per_week=2, post_days=["mon", "wed", "fri"], photos_per_week=2, photo_days=["tue", "sat"])
    b.verification = "unverified"
    db.commit()
    first = _get(client, project)["plan"]
    rows = _kept(db, project)
    assert [r.kind for r in rows] == [f"gmb_plan:{localtime.today(b):%Y-%m}"] and rows[0].fetched_at is None  # not a reading of Google
    assert rows[0].payload["posts"] == first["posts"]["planned"] and rows[0].payload["photos"] == first["photos"]["planned"]
    asked = {i["title"]: i for i in first["improvements"]}
    about = "Description of 250 characters or more"
    assert asked[about]["done"] is False and asked[about]["to"] and asked[about]["do"]
    assert asked["Verified by Google"]["lever"] == "profile" and not asked["Verified by Google"]["done"]
    assert first["photos"]["types"] and not any(t["done"] for t in first["photos"]["types"])

    db.get(Business, project).description = LONG
    db.commit()
    later = _get(client, project)["plan"]
    assert {i["title"]: i["done"] for i in later["improvements"]}[about] is True  # ticked, and still in the list
    assert later["posts"]["planned"] == first["posts"]["planned"] and later["photos"]["planned"] == first["photos"]["planned"]

    ap.save_settings(db, db.get(Business, project), {"posts_per_week": 1})
    db.commit()
    fewer = _get(client, project)["plan"]
    assert fewer["posts"]["planned"] <= first["posts"]["planned"] and _kept(db, project)[0].payload["basis"][1] == 1  # new settings, new aim

    ap.save_settings(db, db.get(Business, project), {"enabled": False})
    db.commit()
    off = _get(client, project)["plan"]
    assert off["posts"]["planned"] == fewer["posts"]["planned"] and len(_kept(db, project)) == 1  # switched off: the aim stays


def test_the_coming_month_is_a_preview_with_its_post_and_photo_days(project, db, client):
    b = _on(db, project, posts_per_week=2, post_days=["mon", "wed", "fri"], post_time="10:00", photos_per_week=2, photo_days=["tue", "sat"])
    ahead = gmb_month.add_months(localtime.today(b), 1)
    out = _get(client, project, f"{ahead:%Y-%m}")
    assert out["kind"] == "next" and out["next"] is None and out["prev"] == f"{localtime.today(b):%Y-%m}"
    posts, photos = _items(out, "post", "planned"), _items(out, "photo", "planned")
    days = [date.fromisoformat(d) for d, _ in posts]
    assert len(days) >= 6 and all(d.weekday() in (0, 2, 4) for d in days) and max(Counter(d.isocalendar()[:2] for d in days).values()) <= 2
    assert all(x["time"] == "10:00" for _, x in posts)
    assert len(photos) >= 6 and all(date.fromisoformat(d).weekday() in (1, 5) for d, _ in photos) and all(x["you"] for _, x in photos)
    checks = Counter(x["short"] for _, x in _items(out, "check"))
    assert checks["Profile check"] >= 4 and checks["Maps check"] >= 4 and checks["Report"] == 1
    assert next(d for d, x in _items(out, "check") if x["short"] == "Report").endswith("-03")
    plan = out["plan"]
    assert plan["saved"] is None and not _kept(db, project)  # saved only once the month starts
    assert plan["posts"] == {"planned": len(posts), "done": 0, "approved": 0, "waiting": 0} and plan["photos"]["planned"] == len(photos) and plan["reviews"]["done"] == 0


def test_waiting_and_approved_items_show_on_their_day_and_the_rest_today(project, db, client):
    b = _on(db, project)
    at = _now() + timedelta(days=1)
    post = Post(business_id=project, body="Try a sherwani this week.", title="Sherwani trial", status="draft")
    db.add(post)
    db.flush()
    db.add_all([AgentTask(business_id=project, agent="gbp", kind="gbp_post", title="Post", requires_approval=True, status="pending", detail={"post_id": post.id, "publish_at": at.isoformat(), "source": "autopilot"}),
                AgentTask(business_id=project, agent="review", kind="review_reply", title="Reply", requires_approval=True, status="pending", detail={"review_id": 1, "text": "Thank you", "source": "autopilot"})])
    db.commit()
    today = localtime.today(b)
    month = f"{at.astimezone(localtime.tz_of(b)):%Y-%m}"
    out = _get(client, project, month)
    waiting = _items(out, "post", "waiting")
    assert [x["text"] for _, x in waiting] == ["Post: Sherwani trial"] and waiting[0][1]["you"] and waiting[0][1]["to"].startswith("?tab=queue&item=")
    assert out["plan"]["posts"]["waiting"] == 1
    todo = _items(_get(client, project), "approve")
    assert [(d, x["text"]) for d, x in todo] == [(today.isoformat(), "Approve what waits: 1 reply")]


def test_customers_to_ask_are_spread_over_the_coming_days_at_the_apps_own_pace(project, db, client):
    b = _on(db, project)
    today = localtime.today(b)
    for i in range(12):
        db.add(ReviewCustomer(business_id=project, name=f"Customer {i}", phone=f"9198000001{i:02d}", status="waiting", served_on=today - timedelta(days=9)))
    db.add(ReviewCustomer(business_id=project, name="Asked before", phone="919800000200", status="asked", asked_at=_now()))
    db.commit()
    asks, reminds = [], []
    for month in (today, gmb_month.add_months(today, 1)):
        out = _get(client, project, f"{month:%Y-%m}")
        asks += _items(out, "ask", "planned")
        reminds += _items(out, "remind", "planned")
    assert [x["short"] for _, x in asks] == ["Ask 4", "Ask 5", "Ask 3"]  # five a day, and one of today's five is used
    assert asks[0][0] == today.isoformat() and asks[1][0] == (today + timedelta(days=1)).isoformat() and all(x["you"] for _, x in asks)
    assert [(d, x["short"]) for d, x in reminds] == [((today + timedelta(days=3)).isoformat(), "Remind 1")]


def test_a_past_month_tells_what_happened_and_plans_nothing(project, db, client):
    b = _on(db, project)
    was = gmb_month.add_months(localtime.today(b), -1)
    db.add_all([Review(business_id=project, rating=5, author="Asha", review_date=was.replace(day=10)),
                Post(business_id=project, body="Old post", title="Old post", status="published", published_at=datetime.combine(was.replace(day=12), datetime.min.time(), tzinfo=timezone.utc) + timedelta(hours=6))])
    db.commit()
    out = _get(client, project, f"{was:%Y-%m}")
    assert out["kind"] == "past" and out["plan"] is None and out["results"]["reviews"] == 1 and out["results"]["posts"] == 1
    assert not _items(out, state="planned") and not _kept(db, project)
    assert _get(client, project, "2001-01")["month"] == f"{gmb_month.add_months(localtime.today(b), -12):%Y-%m}"  # no further back than a year


def test_a_past_month_shows_the_plan_that_was_saved_for_it(project, db, client):
    b = _on(db, project)
    was = gmb_month.add_months(localtime.today(b), -1)
    db.add_all([Review(business_id=project, rating=5, author="Asha", review_date=was.replace(day=10)),
                SearchSnapshot(business_id=project, kind=f"gmb_plan:{was:%Y-%m}", payload={
                    "made": was.isoformat(), "basis": [True, 2, [], 2, []], "posts": 8, "photos": 6, "reviews": 4,
                    "areas": [{"id": 1, "name": "Kharadi", "km": 2.0, "start": 0, "top": 2, "of": 3}],
                    "improvements": [{"id": "profile:x", "lever": "profile", "title": "2 more categories or more", "done": True, "value": None, "todo": None, "to": None, "do": None}],
                    "types": [{"name": "Outside", "done": True}], "start": {"score": 50, "reviews": 20, "first3": 1, "cells": 9}, "end": {"score": 62, "reviews": 24, "first3": 3, "cells": 9}})])
    db.commit()
    plan = _get(client, project, f"{was:%Y-%m}")["plan"]
    assert plan["saved"] == was.isoformat() and plan["posts"] == {"planned": 8, "done": 0, "approved": 0, "waiting": 0} and plan["reviews"] == {"planned": 4, "done": 1}
    assert plan["areas"] == [{"id": 1, "name": "Kharadi", "km": 2.0, "start": 0, "top": 2, "of": 3, "focus": False}]
    assert plan["improvements"][0]["done"] and plan["start"]["score"] == 50 and plan["end"]["score"] == 62


def test_the_overview_warns_only_of_what_stops_the_work(project, db, client):
    _on(db, project)
    db.add_all([AgentTask(business_id=project, agent="gbp", kind="gbp_post", title="Post", requires_approval=True, status=status, detail={"source": "autopilot"}) for status in ("failed", "pending")])
    db.commit()
    needs = client.get(f"/api/v1/businesses/{project}/gmb-engine").json()["needs"]
    urgent = [n["title"] for n in needs if n["urgent"]]
    assert "1 item could not be sent" in urgent and any(n["title"] == "Approve 1 waiting item" for n in needs) and "Approve 1 waiting item" not in urgent


def test_a_verification_google_has_not_told_us_about_is_not_asked_for(project, db, client):
    b = _on(db, project)
    b.verification = "unknown"
    db.commit()
    assert "Verified by Google" not in [i["title"] for i in _get(client, project)["plan"]["improvements"]]


def test_clearing_the_cache_keeps_the_saved_plan(project, db, client):
    from app.services import cache_clear
    b = _on(db, project)
    _get(client, project)
    db.add(SearchSnapshot(business_id=project, kind="insights", payload={}))  # a reading of Google, which goes
    db.commit()
    cache_clear.clear(db, db.get(Business, project))
    db.commit()
    db.expire_all()
    assert list(db.scalars(select(SearchSnapshot.kind).where(SearchSnapshot.business_id == project))) == [f"gmb_plan:{localtime.today(b):%Y-%m}"]


def test_the_daily_run_saves_the_months_plan(project, db, client, monkeypatch):
    from app.services import gmb_engine, schedules
    b = _on(db, project)
    monkeypatch.setattr(gmb_engine, "run", lambda *a, **k: [])  # the steps themselves have their own tests
    schedules.run_job(db, Schedule(business_id=project, job="autopilot"))
    assert [r.kind for r in _kept(db, project)] == [f"gmb_plan:{localtime.today(b):%Y-%m}"]


def test_a_profile_that_is_off_or_not_connected_has_no_saved_plan(project, db, client):
    out = _get(client, project)
    assert out["linked"] is False and out["plan"] is None and not _items(out, state="planned")
    b = link(db, project)
    out = _get(client, project)
    assert out["linked"] and not out["enabled"] and out["run_at"] is None and not _items(out, "post", "planned") and not _items(out, "check", "planned")
    assert out["plan"]["saved"] is None and not _kept(db, project)  # what is to improve shows; it is saved once automation is on
    assert client.get(f"/api/v1/businesses/{b.id}/gmb-engine/month?month=2027-13").status_code == 422


def _planned(db, bid, title, when, status="pending", image="https://pub.example/a.jpg"):
    """A post with its card, approved through the real approval when `status` is scheduled."""
    p = Post(business_id=bid, title=title, body=f"{title}: try one on at our studio in Pune.", post_type="Update", status="draft", image_url=image, scheduled_for=when)
    db.add(p)
    db.flush()
    t = AgentTask(business_id=bid, agent="gbp", kind="gbp_post", title=f"Post for Mon 01 Jan: {title}", status="pending", requires_approval=True, detail={"source": "autopilot", "post_id": p.id, "body": p.body, "publish_at": when.isoformat()})
    db.add(t)
    db.commit()
    if status == "scheduled":
        ap.approve(db, db.get(Business, bid), t, "Owner")
    return p, t


def test_a_post_moves_to_a_free_day_or_changes_places_and_stays_approved(project, db, client):
    b = _on(db, project, posts_per_week=3, post_days=["mon", "wed", "fri"])
    one, two, three = (ap.slot_utc(b, localtime.today(b) + timedelta(days=n), "10:00") for n in (3, 5, 8))
    (pa, a), (pb, w) = _planned(db, project, "Lehengas", one, "scheduled"), _planned(db, project, "Sherwanis", two)
    url = f"/api/v1/businesses/{project}/autopilot/items"
    assert client.post(f"{url}/{a.id}/move", json={"publish_at": two.isoformat()}).status_code == 409  # that day is taken
    r = client.post(f"{url}/{a.id}/move", json={"publish_at": two.isoformat(), "swap": True}).json()
    assert (r["item"]["status"], r["item"]["publish_at"], r["swapped"]["status"], r["swapped"]["publish_at"]) == ("scheduled", two.isoformat(), "pending", one.isoformat())
    r = client.post(f"{url}/{a.id}/move", json={"publish_at": three.isoformat()}).json()
    db.expire_all()
    assert r["swapped"] is None and ap._aware(pa.scheduled_for) == three and ap._aware(pb.scheduled_for) == one and a.title == f"Post for {three.astimezone(localtime.tz_of(b)):%a %d %b}: Lehengas"
    from app.services import approvals
    assert approvals.problem(db, a, True) is None and pa.approved_at and not pb.approved_at
    assert client.post(f"{url}/{a.id}/move", json={"publish_at": (_now() - timedelta(days=1)).isoformat()}).status_code == 409
    pa.body = "Other words than the approved ones."
    db.commit()
    assert "changed after it was approved" in client.post(f"{url}/{a.id}/move", json={"publish_at": one.isoformat(), "swap": True}).json()["detail"]
    db.expire_all()
    assert a.detail["publish_at"] == three.isoformat() and w.detail["publish_at"] == one.isoformat()  # neither was moved
    a.status = "applied"
    db.commit()
    assert client.post(f"{url}/{a.id}/move", json={"publish_at": two.isoformat()}).status_code == 409


def test_a_post_changed_after_its_yes_is_shown_as_waiting_for_a_new_one(project, db, client):
    b = _on(db, project, posts_per_week=3, post_days=["mon", "wed", "fri"])
    when = ap.slot_utc(b, localtime.today(b) + timedelta(days=3), "10:00")
    p, t = _planned(db, project, "Lehengas", when, "scheduled")
    month = f"{when.astimezone(localtime.tz_of(b)):%Y-%m}"

    def look():
        out = _get(client, project, month)
        (_, item), = [(d, x) for d, x in _items(out, "post") if x.get("id") == t.id]
        card = next(i for i in client.get(f"/api/v1/businesses/{project}/autopilot").json()["scheduled"] if i["id"] == t.id)
        return item, card, out["plan"]["posts"]

    item, card, posts = look()
    assert item["state"] == "approved" and not item["again"] and card["changed"] is False and (posts["approved"], posts["waiting"]) == (1, 0)
    p.image_url = "https://pub.example/b.jpg"  # the picture's address changed after the yes
    db.commit()
    item, card, posts = look()
    assert item["state"] == "waiting" and item["again"] and "changed after you approved it" in item["warn"] and item["to"].endswith(f"&item={t.id}&show=approved")
    assert card["changed"] is True and card["status"] == "scheduled" and (posts["approved"], posts["waiting"]) == (0, 1)  # its record stays; only the yes no longer covers it


def test_the_calendar_names_each_post_and_says_what_could_stop_it(project, db, client):
    b = _on(db, project, posts_per_week=3, post_days=["mon", "wed", "fri"], photos_per_week=3, photo_days=["tue", "sat"], auto_posts=True)
    when = ap.slot_utc(b, localtime.today(b) + timedelta(days=3), "10:00")
    _, t = _planned(db, project, "Lehengas", when, image=f"http://localhost:3100/api/v1/public/gbp-post-image/upload/{project}/{'a' * 24}.jpg")
    out = _get(client, project, f"{when.astimezone(localtime.tz_of(b)):%Y-%m}")
    (day, it), = [(d, x) for d, x in _items(out, "post") if x.get("id")]
    assert day == when.astimezone(localtime.tz_of(b)).date().isoformat() and (it["id"], it["name"], datetime.fromisoformat(it["when"]), it["time"]) == (t.id, "Lehengas", when, "10:00")
    assert "only on the computer" in it["warn"] and it["image"].endswith(".jpg")
    assert out["per_week"] == {"posts": 3, "photos": 2} and out["times"]["photos"]["days"] == ["tue", "sat"]  # one a day: two days never give three a week
    assert all("without asking" in x["note"] for _, x in _items(_get(client, project, f"{gmb_month.add_months(localtime.today(b), 1):%Y-%m}"), "post", "planned"))
