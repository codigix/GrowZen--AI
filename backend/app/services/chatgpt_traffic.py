"""Real visits that came from ChatGPT, read from the project's Google Analytics 4 property, and a plan built only from those numbers and the project's own ChatGPT readiness.

ChatGPT tags the links it shows (utm_source=chatgpt.com), so Analytics records them under a source that holds "chatgpt" or "openai". Nothing here is estimated:
a figure Analytics did not return is left out, and with no visits the plan says so.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from . import ga4

SOURCE_FILTER = {"filter": {"fieldName": "sessionSource", "stringFilter": {"matchType": "PARTIAL_REGEXP", "value": "chatgpt|openai", "caseSensitive": False}}}
AI_FILTER = {"filter": {"fieldName": "sessionSource", "stringFilter": {"matchType": "PARTIAL_REGEXP", "value": "chatgpt|openai|perplexity|gemini|copilot|claude|bard|you\\.com|phind", "caseSensitive": False}}}
PLATFORMS = (("ChatGPT", ("chatgpt", "openai")), ("Perplexity", ("perplexity",)), ("Gemini", ("gemini", "bard")), ("Copilot", ("copilot",)), ("Claude", ("claude",)), ("Other AI", ("you.com", "phind")))


def platform_of(source: str) -> str:
    s = (source or "").lower()
    return next((name for name, keys in PLATFORMS if any(k in s for k in keys)), "Other AI")


METRICS = ["sessions", "activeUsers", "newUsers", "engagedSessions", "engagementRate", "keyEvents"]


def _q(ga: ga4.Ga4, prop: str, start: date, end: date, metrics: list[str], dims: list[str] | None, limit: int, only_chatgpt: bool = True, order: str | None = "sessions", every_ai: bool = False) -> list[dict[str, Any]]:
    body = ga4._body(start, end, metrics, dims, limit, order)
    if every_ai:
        body["dimensionFilter"] = AI_FILTER
    elif only_chatgpt:
        body["dimensionFilter"] = SOURCE_FILTER
    return ga.run(prop, body)


def _sum(rows: list[dict[str, Any]], key: str) -> float:
    return sum(float(r.get(key) or 0) for r in rows)


def _pct(now: float, prev: float) -> float | None:
    return round((now - prev) * 100 / prev, 1) if prev else None


def report(ga: ga4.Ga4, prop: str, days: int = 90) -> dict[str, Any]:
    today = datetime.now(ga.timezone(prop)).date()
    end = today - timedelta(days=1)
    start = end - timedelta(days=days - 1)
    p_end, p_start = start - timedelta(days=1), start - timedelta(days=days)
    errors: dict[str, str] = {}

    def part(name: str, fn):
        try:
            return fn()
        except ga4.Ga4Error as exc:
            errors[name] = str(exc)
            return []

    now = part("now", lambda: _q(ga, prop, start, end, METRICS, None, 1))
    prev = part("prev", lambda: _q(ga, prop, p_start, p_end, ["sessions"], None, 1))
    site = part("site", lambda: _q(ga, prop, start, end, ["sessions", "engagedSessions", "engagementRate", "keyEvents"], None, 1, only_chatgpt=False))
    daily = part("daily", lambda: _q(ga, prop, start, end, ["sessions", "activeUsers"], ["date"], 400, order=None))
    sources = part("sources", lambda: _q(ga, prop, start, end, ["sessions", "activeUsers"], ["sessionSource"], 10))
    pages = part("pages", lambda: _q(ga, prop, start, end, ["sessions", "engagedSessions", "engagementRate", "keyEvents"], ["landingPage"], 25))
    ai_now = part("ai", lambda: _q(ga, prop, start, end, ["sessions", "activeUsers", "keyEvents"], ["sessionSource"], 100, every_ai=True))
    ai_prev = part("ai_prev", lambda: _q(ga, prop, p_start, p_end, ["sessions"], ["sessionSource"], 100, every_ai=True))
    ai_daily = part("ai_daily", lambda: _q(ga, prop, start, end, ["sessions"], ["date", "sessionSource"], 5000, order=None, every_ai=True))
    n, s = (now[0] if now else {}), (site[0] if site else {})
    sessions, site_sessions = int(n.get("sessions") or 0), int(s.get("sessions") or 0)
    by_day = {r["date"]: r for r in daily}
    series = []
    d = start
    while d <= end:  # every day of the period, so a quiet day shows as zero, not as a gap
        r = by_day.get(d.strftime("%Y%m%d"), {})
        series.append({"day": d.isoformat(), "sessions": int(r.get("sessions") or 0), "users": int(r.get("activeUsers") or 0)})
        d += timedelta(days=1)
    plat: dict[str, dict[str, Any]] = {}
    for r in ai_now:
        p = plat.setdefault(platform_of(r["sessionSource"]), {"platform": platform_of(r["sessionSource"]), "sessions": 0, "users": 0, "key_events": 0, "previous": 0})
        p["sessions"] += int(r["sessions"]); p["users"] += int(r["activeUsers"]); p["key_events"] += int(r.get("keyEvents") or 0)
    for r in ai_prev:
        if platform_of(r["sessionSource"]) in plat:
            plat[platform_of(r["sessionSource"])]["previous"] += int(r["sessions"])
    ai_total = sum(p["sessions"] for p in plat.values())
    platforms = sorted(({**p, "share_pct": round(100 * p["sessions"] / ai_total, 1) if ai_total else 0, "change_pct": _pct(p["sessions"], p["previous"]) if "ai_prev" not in errors else None} for p in plat.values()), key=lambda p: -p["sessions"])
    names = [p["platform"] for p in platforms]
    grid: dict[str, dict[str, int]] = {}
    for r in ai_daily:
        g = grid.setdefault(r["date"], {})
        g[platform_of(r["sessionSource"])] = g.get(platform_of(r["sessionSource"]), 0) + int(r["sessions"])
    ai_series = []
    d = start
    while d <= end:
        g = grid.get(d.strftime("%Y%m%d"), {})
        ai_series.append({"day": d.isoformat(), **{nm: g.get(nm, 0) for nm in names}})
        d += timedelta(days=1)
    return {
        "ai": {"sessions": ai_total, "key_events": sum(p["key_events"] for p in platforms), "previous_sessions": sum(p["previous"] for p in platforms) if "ai_prev" not in errors else None,
               "change_pct": _pct(ai_total, sum(p["previous"] for p in platforms)) if "ai_prev" not in errors else None, "platforms": platforms, "series": ai_series, "names": names},
        "period": {"start": start.isoformat(), "end": end.isoformat(), "days": days},
        "sessions": sessions, "users": int(n.get("activeUsers") or 0), "new_users": int(n.get("newUsers") or 0),
        "engaged_sessions": int(n.get("engagedSessions") or 0), "engagement_rate": round(float(n.get("engagementRate") or 0) * 100, 1) if sessions else None,
        "key_events": int(n.get("keyEvents") or 0), "previous_sessions": int((prev[0] if prev else {}).get("sessions") or 0) if "prev" not in errors else None,
        "change_pct": _pct(sessions, float((prev[0] if prev else {}).get("sessions") or 0)) if "prev" not in errors else None,
        "site_sessions": site_sessions, "share_pct": round(100 * sessions / site_sessions, 2) if site_sessions else None,
        "site_engagement_rate": round(float(s.get("engagementRate") or 0) * 100, 1) if site_sessions else None,
        "site_key_events": int(s.get("keyEvents") or 0),
        "series": series,
        "sources": [{"source": r["sessionSource"], "sessions": int(r["sessions"]), "users": int(r["activeUsers"])} for r in sources],
        "pages": [{"page": r["landingPage"], "sessions": int(r["sessions"]), "engagement_rate": round(float(r.get("engagementRate") or 0) * 100, 1), "key_events": int(r.get("keyEvents") or 0)} for r in pages if r.get("landingPage") not in (None, "(not set)")],
        "errors": errors,
    }


def strategy(t: dict[str, Any] | None, readiness: dict[str, Any]) -> list[dict[str, Any]]:
    """What to do next to be featured and to turn ChatGPT visits into leads: every line carries the number or the missing item that caused it."""
    out: list[dict[str, Any]] = []
    for it in readiness.get("items", []):
        if not it["done"]:
            out.append({"priority": "high" if it["core"] else "medium", "title": it["label"], "why": it["hint"], "evidence": "Business Hub readiness", "go": it["key"]})
    if t is None:
        return out
    sessions = t["sessions"]
    days = t["period"]["days"]
    if sessions == 0:
        out.append({"priority": "high", "title": "No visits from ChatGPT were recorded yet",
                    "why": f"Analytics shows 0 sessions from chatgpt.com in the last {days} days. Finish the claim and the feed so ChatGPT has facts to show, then answer the questions customers ask on your service pages in plain sentences.",
                    "evidence": f"0 of {t['site_sessions']:,} sessions", "go": "feed"})
        return out
    top = t["pages"][0] if t["pages"] else None
    if top:
        out.append({"priority": "medium", "title": f"Keep {top['page']} accurate: it is where ChatGPT sends people",
                    "why": f"{top['sessions']} of the {sessions} ChatGPT visits landed here. Check its price, address, hours and contact details are current and the answer a customer wants is in the first screen.",
                    "evidence": f"{top['sessions']} sessions", "go": "page"})
    site_er = t.get("site_engagement_rate")
    if t["engagement_rate"] is not None and site_er is not None and sessions >= 20 and t["engagement_rate"] + 10 < site_er:
        out.append({"priority": "high", "title": "ChatGPT visitors leave sooner than your other visitors",
                    "why": f"{t['engagement_rate']}% of ChatGPT visits were engaged against {site_er}% for the whole site. The landing pages below do not match what ChatGPT promised: make the headline and first paragraph answer the question directly.",
                    "evidence": f"{t['engagement_rate']}% vs {site_er}%", "go": "page"})
    if sessions >= 20 and t["key_events"] == 0:
        out.append({"priority": "high", "title": "ChatGPT visits are not turning into leads",
                    "why": f"{sessions} visits and no key event (form, call, booking) recorded. Put a clear call button and contact form on the landing pages, and mark the lead events as key events in Analytics so they are counted.",
                    "evidence": f"{sessions} sessions, 0 key events", "go": "page"})
    if t["change_pct"] is not None and t["change_pct"] <= -20:
        out.append({"priority": "medium", "title": "Visits from ChatGPT fell compared with the period before",
                    "why": f"{sessions} sessions against {t['previous_sessions']} before ({t['change_pct']}%). Re-check the Business Hub listing, the feed and the pages ChatGPT used to send people to.",
                    "evidence": f"{t['change_pct']}%", "go": "claim"})
    return out
