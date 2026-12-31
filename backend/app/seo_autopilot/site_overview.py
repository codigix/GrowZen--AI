"""The business overview: the only thing kept from a website audit.

An audit itself (pages, issues, Lighthouse) is never stored, it lives in memory while the server runs. After each audit this keeps a few measured facts inside
`Business.seo_autopilot["site_overview"]` for the screens and agents that need to know where the site stood: when it was last checked, for which address, the scores,
how many problems by level, and which basics are in place. Nothing here lists pages or issue text.
"""
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlsplit

from sqlalchemy.orm import Session

from ..models import Business

KINDS = ("onpage", "technical", "backlinks")
LEVELS = ("critical", "serious", "warning")


def _host(url: str | None) -> str | None:
    host = urlsplit(url if "//" in (url or "") else f"//{url or ''}").netloc.lower().removeprefix("www.")
    return host or None


def build(db: Session, b: Business) -> dict[str, Any]:
    from ..services import audits
    found = audits.latest(db, b, with_result=True)
    out: dict[str, Any] = {"at": datetime.now(timezone.utc).isoformat(), "host": _host(b.website), "score": audits.overall(db, b), "areas": {}}
    for kind in KINDS:
        a = found.get(kind)
        if a is None:
            continue
        issues = [i for i in (a.issues or []) if isinstance(i, dict)]
        out["areas"][kind] = {"score": a.score, "at": a.finished_at.isoformat() if a.finished_at else None, "target_host": _host(a.target),
                              **{lv: sum(1 for i in issues if i.get("level") == lv) for lv in LEVELS}}
    crawl = getattr(found.get("onpage"), "result", None) or {}
    if crawl:
        out["setup"] = {k: bool(crawl[k]) for k in ("https", "robots_txt", "sitemap", "llms_txt") if k in crawl}
        out["pages_read"] = len(crawl.get("pages") or [])
    return out


def merge(old: dict[str, Any] | None, new: dict[str, Any]) -> dict[str, Any] | None:
    """The one stored overview after an audit: the new audit replaces what it measured, and what it did not measure stays from the last audit.
    An audit that measured nothing (after a restart the audits are gone from memory) changes nothing: None. Only one overview is ever kept."""
    if not new.get("areas") and new.get("score") is None:
        return None
    if not old:
        return new
    out = {**old, **{k: v for k, v in new.items() if v is not None and k != "areas"}}
    out["areas"] = {**(old.get("areas") or {}), **(new.get("areas") or {})}
    return out


def record(db: Session, b: Business) -> None:
    """Keep the overview after an audit finished (one copy, replaced by each audit, never emptied by an audit that read nothing).
    Never raises: it must not turn a good audit into a failed one."""
    try:
        kept = merge((b.seo_autopilot or {}).get("site_overview"), build(db, b))
        if kept is None:
            return
        ap = {**(b.seo_autopilot or {}), "site_overview": kept}
        if kept.get("score") is not None:  # one score per day, from every audit (manual or automatic): the history the dashboard charts are drawn from
            hist = {**(ap.get("score_history") or {}), datetime.now(timezone.utc).date().isoformat(): kept["score"]}
            ap["score_history"] = dict(sorted(hist.items())[-800:])
        b.seo_autopilot = ap
        db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()


def get(b: Business) -> dict[str, Any] | None:
    return (b.seo_autopilot or {}).get("site_overview")


def last_audit(b: Business) -> dict[str, Any] | None:
    """The last website audit as the project kept it (the audit itself lives in memory only): when, the score and how many problems by level.
    Read from the saved overview, else the autopilot's audit summary, else the last line of the audit trend. Nothing is estimated; a figure that was not kept is None."""
    ap = b.seo_autopilot or {}
    so = ap.get("site_overview") or {}
    areas = so.get("areas") or {}
    if areas or so.get("score") is not None:
        s = lambda k: sum(int(a.get(k) or 0) for a in areas.values())  # noqa: E731
        return {"at": so.get("at"), "score": so.get("score"), "critical": s("critical"), "serious": s("serious"), "warnings": s("warning"), "pages": so.get("pages_read"), "source": "overview"}
    sm = ap.get("audit_summary") or {}
    if sm.get("score") is not None or sm.get("at"):
        return {"at": sm.get("at"), "score": sm.get("score"), "critical": sm.get("critical"), "serious": sm.get("serious"), "warnings": sm.get("warning"), "pages": None, "source": "summary"}
    tr = [t for t in (ap.get("audit_trend") or []) if t.get("score") is not None]
    if tr:
        t = tr[-1]
        tot = t.get("totals") or {}
        return {"at": t.get("day"), "score": t.get("score"), "critical": None, "serious": None, "warnings": tot.get("warn"), "failed_checks": tot.get("fail"), "pages": None, "source": "trend"}
    return None
