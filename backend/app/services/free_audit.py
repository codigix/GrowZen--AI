"""The free audits on the public site: SEO and Google Business Profile, for anyone, 3 runs per visitor per tool.

What is free: 3 audits per tool (website, Google profile), and the summary of each (the scores and the three biggest findings by name). What needs a Google sign-in: every finding with
its fix, the PDF and the data download. The summary is cut on the SERVER (`trim_seo`, `trim_gmb`): an anonymous visitor is never sent the full report.

Signing in does not give more runs: an account has the same 3 per tool, for good. The count for an account is kept in the shared rate-limit table (one row per account and tool, no audit
content), so it follows the account to any browser. A visitor who has not signed in is counted by a signed cookie (`bv_free`) and, as a ceiling against cleared cookies, by network address.
The 3 runs a visitor made before signing in count towards the account's 3. Nothing about an audit itself is ever stored.
"""
from __future__ import annotations

import os
import secrets
import threading
import time
from typing import Any

import jwt

from . import ratelimit

FREE_RUNS = 3            # free audits per visitor, per tool, without signing in
ADDRESS_DAILY = 15       # per network address, per tool per day, whoever it is (cookies cleared, many browsers)
SEARCH_PER_HOUR = 40     # business name look-ups per address per hour
COOKIE = "bv_free"
COOKIE_DAYS = 180
TOOLS = ("seo", "gmb")
LOCKED_NOTE = "Sign in with Google to see every finding with its fix, and to download the report."
LIMIT_ON = os.environ.get("FREE_AUDIT_LIMIT", "on").strip().lower() not in ("off", "false", "0", "no")  # TESTING ONLY: start the server with FREE_AUDIT_LIMIT=off to run any number of free audits. Unset means the limits apply.
LIFETIME = 5 * 365 * 86400  # one counting window of five years: a count per account that does not reset
_account = ratelimit.Hits("free_audit_acct")

_lock = threading.Lock()
_hits: dict[str, list[float]] = {}


def _within(key: str, limit: int, window: float) -> bool:
    """Count one use of `key`; False when `limit` uses already happened in the last `window` seconds."""
    now = time.time()
    with _lock:
        for k in [k for k, v in _hits.items() if not v or now - v[-1] > 86400]:
            del _hits[k]
        recent = [t for t in _hits.get(key, []) if now - t < window]
        if len(recent) >= limit:
            _hits[key] = recent
            return False
        recent.append(now)
        _hits[key] = recent
        return True


def _used(key: str, window: float) -> int:
    now = time.time()
    with _lock:
        return len([t for t in _hits.get(key, []) if now - t < window])


# ── the visitor ─────────────────────────────────────────────────────────────

def read_cookie(raw: str | None, secret: str) -> dict[str, Any]:
    """The visitor's signed record: {"v": id, "seo": runs, "gmb": runs}. A missing or forged cookie is a new visitor."""
    try:
        d = jwt.decode(raw or "", secret, algorithms=["HS256"])
        return {"v": str(d["v"]), **{t: max(0, int(d.get(t) or 0)) for t in TOOLS}}
    except Exception:  # noqa: BLE001 - anything wrong with it means: a new visitor
        return {"v": secrets.token_urlsafe(12), **{t: 0 for t in TOOLS}}


def write_cookie(response: Any, state: dict[str, Any], secret: str, secure: bool) -> None:
    token = jwt.encode({"v": state["v"], **{t: state[t] for t in TOOLS}, "exp": int(time.time()) + COOKIE_DAYS * 86400}, secret, algorithm="HS256")
    response.set_cookie(COOKIE, token, httponly=True, samesite="lax", secure=secure, max_age=COOKIE_DAYS * 86400, path="/")


def owner_key(state: dict[str, Any], user: Any) -> str:
    """Who an in-memory audit belongs to: the signed-in account, or the anonymous visitor."""
    return f"u{user.id}" if user is not None else f"v{state['v']}"


def account_used(user_id: Any, tool: str) -> int:
    """How many of its free runs this account has used, from the shared counter."""
    from sqlalchemy import select

    from ..db import SessionLocal
    from ..models import RateHit
    try:
        with SessionLocal() as db:
            n = db.scalar(select(RateHit.count).where(RateHit.name == _account.name, RateHit.caller == f"{user_id}:{tool}", RateHit.ends_at > int(time.time())))
        return int(n or 0)
    except Exception:  # noqa: BLE001 - a database problem must not break the page; the run itself is still checked
        return 0


def carry_over(user_id: Any, state: dict[str, Any]) -> None:
    """At sign-in: the runs this browser already made count towards the account's 3 (only what the account has not counted yet, so signing in twice adds nothing)."""
    for t in TOOLS:
        for _ in range(max(0, min(state[t], FREE_RUNS) - account_used(user_id, t))):
            _account.hit(f"{user_id}:{t}", FREE_RUNS, LIFETIME)


def allowance(state: dict[str, Any], user: Any, ip: str) -> dict[str, Any]:
    out: dict[str, Any] = {"signed_in": user is not None, "free_runs": FREE_RUNS, "tools": {}}
    for t in TOOLS:
        used = max(state[t], account_used(user.id, t)) if user is not None else state[t]  # runs made before signing in count too
        out["tools"][t] = {"used": min(used, FREE_RUNS), "limit": FREE_RUNS, "left": max(0, FREE_RUNS - used)}
    return out


def spend(state: dict[str, Any], user: Any, ip: str, tool: str) -> str | None:
    """Use one run of `tool`. None when it is allowed, otherwise the reason it is not (shown to the visitor)."""
    if not LIMIT_ON:  # testing switch: nothing is counted and nothing is refused
        return None
    if not _within(f"ip:{ip}:{tool}", ADDRESS_DAILY, 86400):
        return "Too many free audits from this network today. Try again tomorrow."
    if state[tool] >= FREE_RUNS:  # this browser has made its 3 (before or after signing in)
        return f"You have used your {FREE_RUNS} free audits." + ("" if user is not None else " Sign in with Google to unlock the full reports.")
    if user is not None and not _account.hit(f"{user.id}:{tool}", FREE_RUNS, LIFETIME):
        return f"You have used your {FREE_RUNS} free audits."
    state[tool] += 1
    return None


def search_allowed(ip: str) -> bool:
    return _within(f"search:{ip}", SEARCH_PER_HOUR, 3600)


# ── what a visitor who has not signed in is allowed to see ──────────────────

def trim_seo(r: dict[str, Any]) -> dict[str, Any]:
    """The summary of a website audit: score, the category scores, the counts, and the three biggest findings by name (no fixes, no pages, no detail)."""
    issues = (r.get("technical") or {}).get("issues") or []
    return {
        "locked": True, "unlock": LOCKED_NOTE,
        "id": r.get("id"), "target": r.get("target"), "host": r.get("host"), "finished_at": r.get("finished_at"), "crawled": r.get("crawled"),
        "health": r.get("health"), "errors": r.get("errors"), "warnings": r.get("warnings"),
        "categories": [{"key": c.get("key"), "label": c.get("label"), "score": c.get("score")} for c in r.get("categories") or []],
        "top_findings": [{"title": i.get("title"), "priority": i.get("priority")} for i in issues[:3]],
        "hidden": {"findings": max(0, len(issues) - 3), "pages": len((r.get("onpage") or {}).get("pages_to_fix") or [])},
    }


def trim_gmb(r: dict[str, Any]) -> dict[str, Any]:
    """The summary of a Google Business Profile audit: the profile's headline facts, the score, the score per area, and the three biggest problems by name."""
    problems = r.get("problems") or []
    return {
        "locked": True, "unlock": LOCKED_NOTE,
        "place_id": r.get("place_id"), "name": r.get("name"), "category": r.get("category"), "address": r.get("address"), "maps_url": r.get("maps_url"),
        "score": r.get("score"), "verdict": r.get("verdict"), "rating": r.get("rating"), "reviews": r.get("reviews"), "photos": r.get("photos"),
        "report_card": [{"area": c.get("area"), "score": c.get("score")} for c in r.get("report_card") or []],
        "top_findings": [{"title": p.get("label"), "priority": p.get("priority")} for p in problems[:3]],
        "hidden": {"findings": max(0, len(problems) - 3), "strengths": len(r.get("wins") or [])},
    }
