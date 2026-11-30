"""What the Apify calls of the app cost and where they come from: one line per call, so a limit that is reached fast can be traced to the area that spent it.

The cost of a call is an estimate (the average Apify charged per run of that actor in this app), not a bill: Apify's own page is the bill."""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, select

log = logging.getLogger("seo.apify_usage")

# provider -> (what it is for, estimated USD a run)
AREAS: dict[str, tuple[str, float]] = {
    "apify_moz": ("Domain Authority of sites (competitors, the top 10 of a keyword)", 0.003),
    "apify_serp": ("The Google results page of a keyword (SEO difficulty, Keyword Magic Tool)", 0.006),
    "apify_serp_slow": ("The Google results page, the slower fallback reader", 0.007),
    "apify_ranked": ("The keywords a competitor ranks for (competitor analysis)", 0.144),
    "apify_other": ("Other Apify reads (traffic, backlinks)", 0.002),
}


def log_call(provider: str, target: str, ok: bool, detail: str | None = None, cost: float | None = None) -> None:
    """Writes one line. Uses its own session and never raises: keeping the log must not break the read."""
    try:
        from ..db import SessionLocal  # noqa: PLC0415
        from ..models import ApiUsageLog  # noqa: PLC0415
        with SessionLocal() as db:
            db.add(ApiUsageLog(business_id=None, provider=provider[:30], target=(target or "")[:255], ok=bool(ok), detail=(detail or "")[:300] or None,
                               cost=cost if cost is not None else (AREAS.get(provider, ("", 0.0))[1] if ok else 0.0), at=datetime.now(timezone.utc)))
            db.commit()
    except Exception as exc:  # noqa: BLE001
        log.debug("usage line not kept: %s", exc)


def summary(db: Any, days: int = 7) -> dict[str, Any]:
    from ..models import ApiUsageLog  # noqa: PLC0415
    since = datetime.now(timezone.utc) - timedelta(days=max(1, days))
    today = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    out = []
    for prov, (what, _c) in AREAS.items():
        q = select(func.count(), func.coalesce(func.sum(ApiUsageLog.cost), 0.0)).where(ApiUsageLog.provider == prov, ApiUsageLog.at >= since)
        n, usd = db.execute(q).one()
        failed = db.scalar(select(func.count()).where(ApiUsageLog.provider == prov, ApiUsageLog.at >= since, ApiUsageLog.ok.is_(False))) or 0
        n_today, usd_today = db.execute(select(func.count(), func.coalesce(func.sum(ApiUsageLog.cost), 0.0)).where(ApiUsageLog.provider == prov, ApiUsageLog.at >= today)).one()
        out.append({"provider": prov, "area": what, "calls": n, "failed": failed, "estimated_usd": round(float(usd or 0), 2), "calls_today": n_today, "estimated_usd_today": round(float(usd_today or 0), 2)})
    out.sort(key=lambda x: -x["estimated_usd"])
    return {"days": days, "areas": out, "estimated_usd": round(sum(x["estimated_usd"] for x in out), 2), "note": "Estimated from the number of calls; Apify's own usage page is the bill."}
