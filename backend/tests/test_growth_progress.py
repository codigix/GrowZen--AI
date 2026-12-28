"""The Growth Plan progress graph reads the daily snapshots, the audit trend and the change log; a day nobody measured stays empty and manual work is told apart from automation."""
from datetime import datetime, timedelta, timezone

from app.db import SessionLocal
from app.models import Business, GrowthAction, GrowthSnapshot, SiteChange
from app.services import growth_progress, localtime


def test_series_gaps_summary_and_who_changed_it():
    with SessionLocal() as db:
        b = Business(name="Progress test", website="https://pg.example/")
        db.add(b)
        db.flush()
        today = localtime.today(b)
        d1, d2, d3 = today - timedelta(days=4), today - timedelta(days=2), today
        b.seo_autopilot = {"runs": [{"at": datetime.now(timezone.utc).isoformat(), "steps": [{"status": "done"}]}],
                           "audit_trend": [{"day": d1.isoformat(), "score": 50, "cats": {"performance": 40, "mobile": 60, "accessibility": 80, "js": 100}, "totals": {"fail": 9, "ok": 90}},
                                           {"day": d3.isoformat(), "score": 70, "cats": {"performance": 60, "mobile": 80, "accessibility": 80, "js": 100}, "totals": {"fail": 3, "ok": 96}}]}
        db.add_all([GrowthSnapshot(business_id=b.id, day=d1, presence=40, areas={"seo": 50, "geo": None}),
                    GrowthSnapshot(business_id=b.id, day=d3, presence=55, areas={"seo": 70, "geo": 30})])
        now = datetime.now(timezone.utc)
        db.add_all([SiteChange(business_id=b.id, url="https://pg.example/a", fields={"title": "x"}, method="git", status="verified", applied_at=now),
                    SiteChange(business_id=b.id, url="https://pg.example/b", fields={"title": "x"}, method="manual", status="applied", applied_at=now),
                    GrowthAction(business_id=b.id, area="seo", key="x.y", period="daily", due_on=today, title="Reply to reviews", mode="manual", status="done", completed_by="Asha", updated_at=now)])
        db.flush()
        r = growth_progress.build(db, b, 30)
        days = [x["day"] for x in r["data"]]
        assert d2.isoformat() not in days  # nobody measured it: no invented point
        s = {x["key"]: x for x in r["summary"]}
        assert s["presence"]["start"] == 40 and s["presence"]["end"] == 55 and s["presence"]["delta"] == 15
        assert s["sxo"]["start"] == 70 and s["sxo"]["end"] == 80 and s["sxo"]["delta"] == 10  # average of performance, mobile, accessibility, js
        assert s["geo"]["points"] == 1 and s["geo"]["delta"] is None
        assert s["aeo"]["end"] is None
        assert r["totals"]["automation"] == 1 and r["totals"]["manual"] == 2 and r["totals"]["runs"] == 1
        last = [x for x in r["data"] if x["day"] == today.isoformat()][0]
        assert last["automation"] == 1 and last["manual"] == 2
        db.rollback()
