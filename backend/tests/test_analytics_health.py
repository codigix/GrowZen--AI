from datetime import date, timedelta

from app import models
from app.db import SessionLocal
from app.services import analytics


def test_weekly_health_comes_from_what_projects_kept():
    db = SessionLocal()
    today = date.today()
    last_week = (today - timedelta(days=7)).isoformat()
    b = models.Business(name="Health Co", website="https://h.example", last_audit_score=80,
                        seo_autopilot={"audit_trend": [{"day": last_week, "score": 60}, {"day": (today - timedelta(days=8)).isoformat(), "score": 50}]})
    db.add(b); db.commit()
    out = analytics.summary(db, 12, ids=[b.id])
    series = [p["health"] for p in out["series"]]
    assert series[-1] == 80 and series[-2] == 60  # this week: the newest audit; last week: that week's last audit
    assert series[0] is None  # a week with nothing kept is a gap, not a zero
    assert out["change"]["health"] == 20


def test_slots_for_each_tab():
    from app.services.analytics import slots
    today = date(2026, 12, 29)
    g, starts, idx, first = slots("day", today)
    assert g == "day" and len(starts) == 30 and idx(today) == 29 and idx(today - timedelta(days=30)) is None
    g, starts, idx, first = slots("week", today, 12)
    assert g == "week" and len(starts) == 12 and starts[-1] == date(2026, 12, 28) and idx(date(2026, 12, 29)) == 11 and idx(date(2026, 12, 27)) == 10
    g, starts, idx, first = slots("month", today)
    assert g == "month" and len(starts) == 12 and starts[0] == date(2026, 1, 1) and starts[-1] == date(2026, 12, 1) and idx(date(2026, 3, 31)) == 2
    g, starts, idx, first = slots("year", today)
    assert g == "year" and [s.year for s in starts] == [2022, 2023, 2024, 2025, 2026]
    g, starts, idx, first = slots("custom", today, 12, date(2026, 12, 1), date(2026, 12, 20))
    assert g == "day" and starts[0] == date(2026, 12, 1) and starts[-1] == date(2026, 12, 20)  # a short custom range is shown day by day
    g, *_ = slots("custom", today, 12, date(2025, 1, 1), today)
    assert g == "month"
    assert idx(today) is None  # beyond a custom range's end


def test_summary_in_each_size():
    db = SessionLocal()
    b = models.Business(name="Size Co", website="https://s.example", last_audit_score=70)
    db.add(b); db.commit()
    for g, n in (("day", 30), ("week", 12), ("month", 12), ("year", 5)):
        out = analytics.summary(db, 12, ids=[b.id], granularity=g)
        assert out["granularity"] == g and len(out["series"]) == n and out["series"][-1]["health"] == 70
    out = analytics.summary(db, 12, ids=[b.id], granularity="custom", date_from=date.today() - timedelta(days=10), date_to=date.today())
    assert out["granularity"] == "day" and len(out["series"]) == 11


def test_every_audit_keeps_the_days_score(monkeypatch):
    from app.services import site_overview
    db = SessionLocal()
    b = models.Business(name="Hist Co", website="https://hist.example", last_audit_score=55)
    db.add(b); db.commit()
    monkeypatch.setattr(site_overview, "build", lambda db_, b_: {"at": "2026-12-29T00:00:00+00:00", "host": "hist.example", "score": 55, "areas": {"onpage": {"score": 55}}})
    site_overview.record(db, b)
    db.refresh(b)
    assert b.seo_autopilot["score_history"] == {date.today().isoformat(): 55}
    out = analytics.summary(db, 12, ids=[b.id], granularity="day")
    assert out["series"][-1]["health"] == 55
