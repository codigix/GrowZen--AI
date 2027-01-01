"""The festival calendar: only months that are on, only for businesses that rent out clothes, and always on the usual posting days."""
from datetime import date, datetime, timedelta, timezone

import pytest

from app.models import AgentTask, Notification, Post
from app.services import ai, autopilot as ap, gmb_month, localtime, photo_requests, season
from tests.test_autopilot import link, project  # noqa: F401
from tests.test_gmb_engine import db  # noqa: F401

API = "/api/v1/businesses"


@pytest.fixture()
def b(project, db, monkeypatch):
    """A dress rental on Friday 1 January 2027."""
    b = link(db, project)
    b.primary_category, b.secondary_categories = "Dress rental service", []
    db.commit()
    now = datetime(2027, 1, 1, 7, tzinfo=timezone.utc)

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return now.astimezone(tz) if tz else now.replace(tzinfo=None)
    monkeypatch.setattr(ap, "datetime", Clock)
    monkeypatch.setattr(localtime, "today", lambda b: date(2027, 1, 1))
    monkeypatch.setattr(photo_requests, "gallery", lambda b: [])
    ap.save_settings(db, b, {"enabled": True, "posts_per_week": 3, "post_days": ["mon", "wed", "fri"], "post_time": "10:00", "photos_per_week": 0})
    db.commit()
    return b


def _writer(monkeypatch, good=True):
    asked = []

    def write(system, user, **k):
        lines = [x for x in user.split("\n") if x[:2] in ("1.", "2.", "3.") and "Topic:" in x]
        asked.extend(lines)
        posts = []
        for x in lines:
            n = len(asked) * 10 + len(posts)
            name = next((f["name"] for f in season.FESTIVALS if f"The post is for {f['name']}:" in x), "") if good else ""
            posts.append({"title": f"{name or 'Look'} {n}", "body": f"{n} words for {name or 'the day'}: come to our studio, try the outfits we have and choose the one that suits you."})
        return {"posts": posts}
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    monkeypatch.setattr(ai, "profile_text", lambda b: "We rent dresses")
    monkeypatch.setattr(ai, "complete_json", write)
    return asked


def _by_day(db, b):
    return {ap.parse_when(t.detail["publish_at"]).astimezone(localtime.tz_of(b)).date(): t for t in db.query(AgentTask).filter_by(business_id=b.id, kind="gbp_post") if t.status in ("pending", "scheduled")}


def _post(db, b, day, by="auto: owner", auto=True):
    at = ap.slot_utc(b, day, "10:00")
    p = Post(business_id=b.id, title=f"Plain {day}", body="Plain words about our rentals for any day.", status="scheduled", scheduled_for=at, approved_by=by, approved_at=at - timedelta(days=9), ai_generated=True)
    db.add(p)
    db.flush()
    t = AgentTask(business_id=b.id, agent="gbp", kind="gbp_post", title="x", status="scheduled", requires_approval=True, decided_by=by, detail={"post_id": p.id, "publish_at": at.isoformat(), "source": "autopilot", "auto": auto, "approved_by": by})
    db.add(t)
    db.commit()
    return t


def test_january_has_its_festivals_and_one_wedding_post_a_week(b, db, monkeypatch):
    asked = _writer(monkeypatch)
    ap.plan_month(db, b)
    days = _by_day(db, b)
    marks = {d: (t.detail["season"]["key"], t.detail["season"]["part"]) for d, t in days.items() if t.detail.get("season")}
    assert marks[date(2027, 1, 13)] == ("makar-sankranti-2027", "last") and marks[date(2027, 1, 4)] == ("makar-sankranti-2027", "first")
    assert marks[date(2027, 1, 25)] == ("republic-day-2027", "last")
    weddings = [d for d, m in marks.items() if m[0] == "wedding"]
    assert len({d.isocalendar()[1] for d in weddings}) == len(weddings) == 3 and min(weddings) >= date(2027, 1, 15)
    assert len(days) == 12 and sum(1 for d in days if d < date(2027, 1, 9)) == 3  # no extra posts
    assert any("name it in the title" in x for x in asked) and "indigo" not in " ".join(asked)  # the stock notes never reach the writer
    shown = {d["date"]: d["festival"] for d in gmb_month.build(db, b, "2027-01")["days"]}
    assert shown["2027-01-15"] == "Makar Sankranti" and shown["2027-01-14"] is None and shown["2027-01-26"] == "Republic Day"


def test_other_months_are_stored_and_used_only_once_switched_on(b, db, client):
    assert {f["key"][:-5] for f in season.festivals(b)} == {"makar-sankranti", "republic-day"}
    feb = [ap.slot_utc(b, date(2027, 2, d), "10:00") for d in (1, 3, 5, 8, 10, 12, 15, 17)]
    assert season.plan(db, b, feb) == {}
    got = client.get(f"{API}/{b.id}/autopilot/season").json()
    assert len(got["months"]) == 12 and [m["month"] for m in got["months"] if m["on"]] == ["2027-01"] and sum(m["weddings"] for m in got["months"]) == 97
    got = client.put(f"{API}/{b.id}/autopilot/season", json={"month": "2027-02", "on": True}).json()
    assert [m["month"] for m in got["months"] if m["on"]] == ["2027-01", "2027-02"]
    db.expire_all()
    marks = [(x["key"], x["part"]) for x in season.plan(db, b, feb).values()]
    assert ("shiv-jayanti-2027", "last") in marks and ("shiv-jayanti-2027", "first") in marks
    assert client.put(f"{API}/{b.id}/autopilot/season", json={"month": "2031-02", "on": True}).status_code == 422


def test_another_kind_of_business_has_no_festival_posts(b, db, client):
    for name in ("Marketing agency", "Car rental agency", "Clothing store"):
        b.primary_category = name
        db.commit()
        assert not season.applies(b) and season.festivals(b) == [] and client.get(f"{API}/{b.id}/autopilot/season").json() == {"applies": False, "months": []}


def test_a_text_without_the_festival_or_with_a_date_is_not_used(b, db, monkeypatch):
    f = {"words": ("sankranti",), "name": "Makar Sankranti"}
    assert season.misses(f, "Makar Sankranti Outfits", "Try them on") is None
    assert season.misses(f, "Outfits", "Try them on") and season.misses(f, "Makar Sankranti", "On 14 January") and season.misses(f, "Makar Sankranti", "On January 15th")
    _writer(monkeypatch, good=False)
    ap.plan_month(db, b)
    assert not [t for t in _by_day(db, b).values() if (t.detail.get("season") or {}).get("words")]


def test_a_full_calendar_gives_a_day_of_the_apps_own_posts_never_of_a_persons(b, db):
    person = [_post(db, b, date(2027, 1, d), by="owner", auto=False) for d in (4, 6, 8, 11, 15)]
    own = _post(db, b, date(2027, 1, 13))
    assert season.make_room(db, b) == 1
    days = _by_day(db, b)
    assert date(2027, 1, 13) not in days and days[date(2027, 1, 18)].id == own.id and own.status == "scheduled" and own.detail["auto"]
    assert all(t.detail["publish_at"].startswith(f"2027-01-{d:02d}") for t, d in zip(person, (4, 6, 8, 11, 15)))
    assert season.make_room(db, b) == 0  # its day is free now


def test_a_festival_post_is_never_sent_after_the_festival(b, db, monkeypatch):
    t = _post(db, b, date(2027, 1, 13))
    t.detail = {**t.detail, "season": {"key": "makar-sankranti-2027", "part": "last", "name": "Makar Sankranti", "words": ["sankranti"], "until": "2027-01-15"}}
    db.commit()
    with pytest.raises(ap.AutopilotError, match="over by then"):
        ap.reschedule(db, b, t, "owner", ap.slot_utc(b, date(2027, 1, 18), "10:00"))
    db.rollback()
    t.status, t.detail = "pending", {**t.detail, "publish_at": "2026-12-30T04:30:00+00:00"}
    for d in (4, 6, 8, 11, 13, 15):
        _post(db, b, date(2027, 1, d))
    db.commit()
    ap.tidy_waiting(db, b)
    assert t.status == "rejected"


def test_the_owner_is_asked_once_about_an_offer(b, db):
    assert season.remind(db, b) == 1 and season.remind(db, b) == 0  # Sankranti is near, Republic Day not yet
    n = db.query(Notification).filter(Notification.business_id == b.id, Notification.title.like("Makar Sankranti%")).one()
    assert n.link.endswith("festival=makar-sankranti-2027")


def test_the_stored_year_is_sound():
    for f in season.FESTIVALS:
        assert f["promote"] < f["start"] <= f["end"] and f["level"] in ("peak", "high", "moderate") and f["words"] and len(f["name"]) <= 30
    assert len({f["key"] for f in season.FESTIVALS}) == len(season.FESTIVALS)
    for m, days in season.WEDDINGS.items():
        for d in days:
            assert any(k == "wedding" and a <= date(2027, m, d) <= z for k, _, a, z, _ in season.PERIODS)


def test_harmless_words_are_settled_and_real_claims_stay():
    from app.services.post_plan import settle
    from app.services.preflight import CLAIM
    for text, want in (("Find the one that suits you best.", "Find the one that suits you."), ("so you look your best", "so you look good"), ("Rental Co offers designer wear", "Rental Co has designer wear"), ("we also offer sarees", "we also have sarees")):
        assert settle(text, "Rental Co") == want and not CLAIM.search(want)
    for text in ("We are the best shop in Pune.", "Our range offers up to half off", "We offer discounts today", "This offer ends soon"):
        assert settle(text, "Rental Co") == text
