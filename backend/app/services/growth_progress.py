"""The Growth Plan's progress graph: how the website moved day by day, and what was changed on each day, by a person or by the automation.

Everything is read from rows that already exist, nothing is estimated:
  - the daily Growth snapshots (presence and the six area scores: Website SEO, AEO, GEO, Google profile, local, ChatGPT),
  - the audit trend the SEO autopilot keeps (the audit score and the twenty category scores, one line per day),
  - the change log: website changes the autopilot applied (SiteChange), fix tasks closed, tasks a person marked done, autopilot runs.
A day with no measurement is simply missing from a series (the chart leaves a gap); no value is carried over or invented.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Business, GrowthAction, SiteChange

# The search-experience (SXO) line is the average of the audit's own category scores that describe how the page feels to a visitor.
SXO_CATS = ("performance", "mobile", "accessibility", "js")
# What each group of the audit's categories is called on the graph.
CAT_GROUPS = {
    "seo": ("core", "technical", "links", "crawl", "url", "redirects", "html", "images"),
    "security": ("security", "legal"),
}
AREA_SERIES = [("presence", "Overall presence"), ("seo", "Website SEO"), ("geo", "GEO (AI search)"), ("aeo", "AEO (answer engines)"), ("gmb", "Google Business Profile"), ("local", "Local SEO"), ("chatgpt", "ChatGPT")]


def _day(t: datetime | None) -> str | None:
    if t is None:
        return None
    return (t if t.tzinfo else t.replace(tzinfo=timezone.utc)).astimezone(timezone.utc).date().isoformat()


def _avg(vals: list[Any]) -> int | None:
    v = [x for x in vals if isinstance(x, (int, float))]
    return round(sum(v) / len(v)) if v else None


def _events(db: Session, b: Business, since: date) -> list[dict[str, Any]]:
    from . import growth_issues
    out: list[dict[str, Any]] = []
    for c in db.scalars(select(SiteChange).where(SiteChange.business_id == b.id, SiteChange.applied_at.is_not(None))):
        d = _day(c.applied_at)
        if not d or d < since.isoformat() or c.status not in ("applied", "verified", "reverted", "failed"):
            continue
        who = "manual" if c.method == "manual" else "automation"
        fields = ", ".join(sorted((c.fields or {}).keys())) or "page"
        verb = {"applied": "Applied", "verified": "Applied and checked live", "reverted": "Reverted", "failed": "Failed"}[c.status]
        out.append({"day": d, "who": who, "kind": "website_change", "status": c.status, "title": f"{verb}: {fields}", "detail": c.url, "at": c.applied_at.isoformat()})
    for a in db.scalars(select(GrowthAction).where(GrowthAction.business_id == b.id, GrowthAction.status.in_(("done", "verified")))):
        t = a.verified_at or a.updated_at
        d = _day(t)
        if not d or d < since.isoformat():
            continue
        person = bool(a.completed_by)
        mode = growth_issues.fix_mode(a.key or "") if a.period == "fix" else a.mode
        who = "manual" if person or mode in ("manual", "assisted") else "automation"
        out.append({"day": d, "who": who, "kind": "task", "status": a.status, "title": a.title, "detail": (a.completed_by or ("the software" if who == "automation" else "")), "at": t.isoformat() if t else d, "area": a.area})
    for r in ((b.seo_autopilot or {}).get("runs") or []):
        d = str(r.get("at") or "")[:10]
        if len(d) != 10 or d < since.isoformat():
            continue
        steps = r.get("steps") or []
        done = sum(1 for s in steps if s.get("status") == "done")
        out.append({"day": d, "who": "automation", "kind": "run", "status": "done", "title": f"SEO autopilot run: {done} step{'s' if done != 1 else ''} done", "detail": "", "at": str(r.get("at"))})
    out.sort(key=lambda e: e["at"])
    return out


def build(db: Session, b: Business, days: int = 90) -> dict[str, Any]:
    from . import growth_metrics, localtime
    from .seo_categories import CATEGORIES
    days = max(7, min(int(days), 365))
    today = localtime.today(b)
    since = today - timedelta(days=days)
    rows: dict[str, dict[str, Any]] = {}
    for s in growth_metrics.snapshots(db, b.id, days):
        r = rows.setdefault(s.day.isoformat(), {"day": s.day.isoformat()})
        r["presence"] = s.presence
        for k, v in (s.areas or {}).items():
            r[k] = v
    for t in (b.seo_autopilot or {}).get("audit_trend") or []:
        d = t.get("day")
        if not d or d < since.isoformat():
            continue
        r = rows.setdefault(d, {"day": d})
        r["audit"] = t.get("score")
        cats = t.get("cats") or {}
        for k, v in cats.items():
            r[f"cat_{k}"] = v
        r["sxo"] = _avg([cats.get(k) for k in SXO_CATS])
        r["security"] = _avg([cats.get(k) for k in CAT_GROUPS["security"]])
        r["checks_fail"] = (t.get("totals") or {}).get("fail")
        r["checks_ok"] = (t.get("totals") or {}).get("ok")
    series = [{"key": k, "label": lbl, "group": "area"} for k, lbl in AREA_SERIES]
    series += [{"key": "sxo", "label": "SXO (search experience)", "group": "audit", "note": "Average of the audit's Performance, Mobile, Accessibility and JavaScript rendering scores."},
               {"key": "audit", "label": "Website audit score", "group": "audit"}, {"key": "security", "label": "Security & legal", "group": "audit"}]
    series += [{"key": f"cat_{k}", "label": lbl, "group": "category"} for k, lbl in CATEGORIES]
    data = [rows[d] for d in sorted(rows)]
    events = _events(db, b, since)
    by_day: dict[str, dict[str, int]] = {}
    for e in events:
        if e["kind"] == "run":
            continue
        c = by_day.setdefault(e["day"], {"manual": 0, "automation": 0})
        if e["status"] in ("failed",):
            continue
        c[e["who"]] += 1
    for r in data:
        c = by_day.get(r["day"]) or {}
        r["manual"], r["automation"] = c.get("manual", 0), c.get("automation", 0)
    # a day that changed something but has no measurement still shows its changes
    for d, c in by_day.items():
        if d not in rows:
            data.append({"day": d, "manual": c["manual"], "automation": c["automation"]})
    data.sort(key=lambda r: r["day"])
    summary = []
    for s in series:
        pts = [(r["day"], r[s["key"]]) for r in data if isinstance(r.get(s["key"]), (int, float))]
        first, last = (pts[0], pts[-1]) if pts else (None, None)
        summary.append({"key": s["key"], "label": s["label"], "group": s["group"], "start": first[1] if first else None, "end": last[1] if last else None, "from": first[0] if first else None, "to": last[0] if last else None,
                        "delta": (last[1] - first[1]) if first and last and first is not last else None, "points": len(pts)})
    real = [e for e in events if e["kind"] != "run" and e["status"] != "failed"]
    return {"days": days, "today": today.isoformat(), "series": series, "data": data, "events": events[-300:], "summary": summary,
            "totals": {"manual": sum(1 for e in real if e["who"] == "manual"), "automation": sum(1 for e in real if e["who"] == "automation"), "runs": sum(1 for e in events if e["kind"] == "run"),
                       "measured_days": sum(1 for r in data if any(isinstance(r.get(k), (int, float)) for k in ("presence", "audit")))}}
