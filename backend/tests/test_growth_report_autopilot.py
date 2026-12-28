"""The Growth Plan's report shows what the SEO autopilot did in the window (changes applied, issues fixed by software, runs, audit movement), read from its own records."""
from datetime import date, datetime, timedelta, timezone

from app.db import SessionLocal
from app.models import Business, GrowthAction, SiteChange
from app.services import growth_report


def _biz(db, ap):
    b = Business(name="Autopilot report test", website="https://ap.example/", seo_autopilot=ap)
    db.add(b)
    db.flush()
    return b


def test_the_report_block_counts_only_the_windows_own_records():
    start, end = date(2026, 12, 21), date(2026, 12, 27)
    inside = datetime(2026, 12, 23, 9, tzinfo=timezone.utc)
    with SessionLocal() as db:
        b = _biz(db, {"enabled": True, "runs": [{"at": inside.isoformat(), "steps": [{"status": "done"}, {"status": "done"}, {"status": "failed"}]},
                                                  {"at": "2026-12-01T09:00:00+00:00", "steps": [{"status": "done"}]}],
                      "audit_trend": [{"day": "2026-12-20", "score": 60, "cats": {"core": 70, "links": 90}, "totals": {"fail": 10, "warn": 5, "ok": 100, "na": 8}},
                                      {"day": "2026-12-26", "score": 72, "cats": {"core": 95, "links": 90}, "totals": {"fail": 4, "warn": 5, "ok": 106, "na": 8}}]})
        db.add_all([SiteChange(business_id=b.id, url="https://ap.example/a", fields={"title": "x"}, status="applied", applied_at=inside),
                    SiteChange(business_id=b.id, url="https://ap.example/old", fields={"title": "x"}, status="applied", applied_at=inside - timedelta(days=40)),
                    SiteChange(business_id=b.id, url="https://ap.example/bad", fields={"description": "x"}, status="failed", applied_at=inside)])
        db.add(GrowthAction(business_id=b.id, area="seo", key="audit.no_title", period="fix", due_on=end, title="t", status="verified", verified_at=inside))
        db.flush()
        a = growth_report._autopilot(db, b, start, end)
        assert a["runs"] == 1 and a["steps_done"] == 2 and a["steps_failed"] == 1
        assert a["changes_applied"] == 1 and a["changes_failed"] == 1 and a["changes"][0]["url"].endswith("/a")
        assert a["audit"]["start"] == 60 and a["audit"]["end"] == 72
        assert a["audit"]["categories"][0] == {"key": "core", "label": "Core SEO", "start": 70, "end": 95, "delta": 25}
        d = {"period": "week", "presence": {"end": 50, "delta": 1}, "areas": [], "targets": {"total": 0}, "tasks": {"total": 0}, "issues": {"resolved": 0, "open_total": 0}, "autopilot": a}
        lines = growth_report.narrate(d)[1]
        assert any("1 website change applied" in x for x in lines) and any("60 to 72" in x for x in lines)
        db.rollback()


def test_a_project_the_autopilot_never_touched_gets_an_empty_block_and_no_extra_lines():
    with SessionLocal() as db:
        b = _biz(db, None)
        a = growth_report._autopilot(db, b, date(2026, 12, 21), date(2026, 12, 27))
        assert a["runs"] == 0 and a["changes_applied"] == 0 and a["audit"] is None
        d = {"period": "week", "presence": {"end": None, "delta": None}, "areas": [], "targets": {"total": 0}, "tasks": {"total": 0}, "issues": {"resolved": 0, "open_total": 0}, "autopilot": a}
        assert not any("autopilot" in x.lower() for x in growth_report.narrate(d)[1])
        db.rollback()
