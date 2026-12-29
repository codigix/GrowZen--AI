"""The problem ledger: every problem the website audit finds, from the day it was first seen until a later audit no longer finds it.

The rule is simple: **the audit decides when a problem is solved, never the fix.** A fix that was written but whose problem the next audit still finds is
not "done": it is put back on the agent's list, up to MAX_TRIES times, and after that it is handed to a person with the reason. This is the loop that was
missing: a recorded fix used to mark the problem done for ever, whether or not the live site changed.

States of an open problem:
  queued        the agent has a fix (or covers it) and will do it on the next run
  waiting       a fix was made less than WAIT_HOURS ago: the deploy may still be running, the audit's verdict is not taken yet
  retrying      the fix was made, the audit still finds the problem: the fix runs again (try n of MAX_TRIES)
  stalled       the agent covers it and has not run on it, but it has stayed open for STALL_DAYS audits: its changes are not reaching the live page
  needs_connection  the agent has a fix but cannot reach the site: the person is asked to connect it (Project settings)
  needs_person  no fix exists, the site is not connected, or the fix was tried MAX_TRIES times without the audit agreeing: a person must act
A problem that a later audit no longer lists is "solved" and stays listed for KEEP_SOLVED_DAYS.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

from sqlalchemy.orm import Session

from ..models import Business

logger = logging.getLogger("seo.problem_ledger")
WAIT_HOURS = 20  # a deploy has had time to finish; before this the audit's verdict on a fresh fix is not taken
MAX_TRIES = 3
STALL_DAYS = 3
KEEP_SOLVED_DAYS = 14
LEVELS = ("critical", "serious", "warning")
RANK = {"critical": 0, "serious": 1, "warning": 2}


def _t(v: str | None) -> datetime | None:
    try:
        d = datetime.fromisoformat(v) if v else None
    except ValueError:
        return None
    return d if d is None or d.tzinfo else d.replace(tzinfo=timezone.utc)


def step(ledger: dict[str, dict[str, Any]], issues: list[dict[str, Any]], fixes: dict[str, Any], route: Callable[[str], tuple[str, str]], now: datetime, conn: Callable[[str], bool] = lambda c: False, idle: dict[str, Any] | None = None) -> tuple[dict[str, dict[str, Any]], set[str]]:
    """One audit's verdict applied to the ledger. Returns the new ledger and the fix codes to forget so the fixer runs them again. Pure: no database."""
    groups: dict[str, dict[str, Any]] = {}
    for i in issues:
        if i.get("level") not in LEVELS:
            continue
        code = i.get("code")
        if not code:
            continue
        g = groups.setdefault(code, {"title": i.get("title"), "level": i.get("level"), "area": i.get("area") or i.get("audit"), "count": 0})
        g["count"] += 1
    day, stamp = now.date().isoformat(), now.isoformat()
    out: dict[str, dict[str, Any]] = {}
    forget: set[str] = set()
    for code, rec in ledger.items():  # a problem the audit no longer lists is solved
        if code in groups:
            continue
        if rec.get("state") != "solved":
            rec = {**rec, "state": "solved", "reason": "The latest audit no longer finds it.", "solved_at": stamp}
        if (now - (_t(rec.get("solved_at")) or now)) <= timedelta(days=KEEP_SOLVED_DAYS):
            out[code] = rec
    for code, g in groups.items():
        rec = dict(ledger.get(code) or {})
        if rec.get("state") == "solved":  # it came back
            rec = {"first_seen": stamp, "tries": 0, "days": [], "reopened_at": stamp}
        days = list(rec.get("days") or [])
        if day not in days:
            days.append(day)
        rec.update(title=g["title"], level=g["level"], area=g["area"], count=g["count"], first_seen=rec.get("first_seen") or stamp, last_seen=stamp, days=days[-30:], tries=int(rec.get("tries") or 0))
        who, why = route(code)
        fix = fixes.get(code) if isinstance(fixes.get(code), dict) else None
        fixed_at = _t((fix or {}).get("at"))
        if conn(code):
            state, reason = "needs_connection", "The agent has a fix for this but cannot reach the site's code yet. Connect the website (GitHub is the recommended way) and it fixes this on the next run."
        elif who != "agent":
            state, reason = "needs_person", why
        elif fix and fixed_at and now - fixed_at < timedelta(hours=WAIT_HOURS):
            state, reason = "waiting", f"Fixed {fixed_at.date().isoformat()}. The next audit decides whether it worked."
        elif fix and fixed_at:
            if rec["tries"] >= MAX_TRIES:
                state, reason = "needs_person", f"The agent fixed this {rec['tries']} times and the audit still finds it. The change is probably not reaching the live site (a deploy that does not run, or a page that builds this itself): check the site's deploy."
            else:
                rec["tries"] += 1
                forget.add(code)
                state, reason = "retrying", f"Fixed on {fixed_at.date().isoformat()} but the audit still finds it: running the fix again (try {rec['tries']} of {MAX_TRIES})."
        elif not fix and who == "agent" and (idle or {}).get(code):
            state, reason = "needs_person", f"The agent looked at the site's code on {str(idle[code].get('at'))[:10]} and found nothing it can change safely for this kind of site. {why}. A developer, or you in the site's editor, needs to make this change."
        elif not fix and who == "agent" and len(days) >= STALL_DAYS:
            state, reason = "stalled", f"On the list for {len(days)} audits. {why}. Its changes are not reaching the live page: open Website changes to see what is waiting or held."
        else:
            state, reason = "queued", f"The agent fixes this on the next run: {why}."
        rec.update(state=state, reason=reason)
        out[code] = rec
    return out, forget


def reconcile(db: Session, b: Business) -> dict[str, Any]:
    """Apply the newest audit to this project's ledger (kept inside its SEO autopilot record) and re-open fixes the audit did not confirm."""
    from . import seo_autopilot as sa
    connected, github, wp = sa.reach(db, b)
    ap = dict(b.seo_autopilot or {})
    fixes = dict(ap.get("fixes") or {})
    issues = sa.split_server_errors(sa._issues(db, b))
    if not issues:  # no finished audit in memory (a restart clears them): nothing is concluded from silence
        return summary(ap.get("problems") or {})
    ledger, forget = step(ap.get("problems") or {}, issues, fixes, lambda c: sa.who_fixes(c, connected, github, wp), datetime.now(timezone.utc), lambda c: sa.needs_connection(c, connected, github, wp), ap.get("idle") or {})
    for code in forget:
        fixes.pop(code, None)
    ap["problems"], ap["fixes"] = ledger, fixes
    b.seo_autopilot = ap
    db.add(b)
    db.commit()
    return summary(ledger)


def summary(ledger: dict[str, dict[str, Any]]) -> dict[str, Any]:
    rows = sorted(({"code": c, **r} for c, r in ledger.items()), key=lambda r: (r["state"] == "solved", RANK.get(r.get("level"), 9), -(r.get("count") or 0)))
    counts: dict[str, int] = {}
    for r in rows:
        counts[r["state"]] = counts.get(r["state"], 0) + 1
    return {"counts": counts, "rows": [{k: r.get(k) for k in ("code", "title", "level", "area", "count", "state", "reason", "first_seen", "last_seen", "tries")} | {"days_open": len(r.get("days") or [])} for r in rows]}
