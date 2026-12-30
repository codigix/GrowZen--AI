"""bevisibe's OWN growth, for the public landing page: the history of the one project that is bevisibe's own website. No other project is read or shown.

Read from the database: the daily score snapshots the growth tracker keeps for that project, its latest site audit, and the state of its growth actions.
A figure that was not measured comes back as None and the page says so. The project is found by its website address (OWN_HOST), so nothing is picked by id.
"""
import time
from urllib.parse import urlsplit

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Business, GrowthAction, GrowthSnapshot

OWN_HOST = "bevisibe.codigixinfotech.com"
TTL = 600
_cache: dict = {"at": 0.0, "data": None}


def _host(url: str | None) -> str:
    return (urlsplit(url if "//" in (url or "") else f"//{url or ''}").hostname or "").removeprefix("www.").lower()


def _own(db: Session) -> Business | None:
    for b in db.execute(select(Business).where(Business.website.ilike(f"%{OWN_HOST}%"))).scalars():
        if _host(b.website) == OWN_HOST:
            return b
    return None


def compute(db: Session) -> dict:
    b = _own(db)
    if b is None:
        return {"found": False}
    snaps = db.execute(select(GrowthSnapshot.day, GrowthSnapshot.areas).where(GrowthSnapshot.business_id == b.id).order_by(GrowthSnapshot.day)).all()
    seo = [{"day": d.isoformat(), "score": (a or {}).get("seo")} for d, a in snaps if (a or {}).get("seo") is not None]
    local = [{"day": d.isoformat(), "score": (a or {}).get("local")} for d, a in snaps if (a or {}).get("local") is not None]
    so = ((b.seo_autopilot or {}).get("site_overview") or {})
    counts = dict(db.execute(select(GrowthAction.status, func.count()).where(GrowthAction.business_id == b.id).group_by(GrowthAction.status)).all())
    total = sum(counts.values())
    return {
        "found": True, "name": b.name, "host": OWN_HOST,
        "tracked_days": len(snaps), "since": snaps[0][0].isoformat() if snaps else None, "until": snaps[-1][0].isoformat() if snaps else None,
        "seo": seo, "local": local,
        "site_audit": {"score": so.get("score") if so.get("score") is not None else b.last_audit_score, "at": (so.get("at") or "")[:10] or None},
        "actions": {"total": total, "verified": int(counts.get("verified", 0)), "failed": int(counts.get("failed", 0)), "blocked": int(counts.get("blocked", 0)), "todo": int(counts.get("todo", 0))},
    }


def get(db: Session) -> dict:
    now = time.time()
    if _cache["data"] is None or now - _cache["at"] > TTL:
        _cache["data"], _cache["at"] = compute(db), now
    return _cache["data"]
