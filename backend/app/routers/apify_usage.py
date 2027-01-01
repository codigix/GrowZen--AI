"""Where the Apify credit goes: calls and estimated cost by area, and how much each key has used this month."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db
from ..services import apify_usage, paid

router = APIRouter(prefix="/apify", tags=["apify"])


def _key_status() -> list[dict[str, Any]]:
    return [{k: v for k, v in r.items() if k not in ("n", "refused")} for r in paid.key_rows().values()]


@router.get("/usage")
def usage(days: int = 7, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """The calls the app made to Apify in the last `days`, by area, with an estimated cost, and what each configured key has used of its monthly limit."""
    return {**apify_usage.summary(db, days), "keys": _key_status()}


@router.get("/status")
def status(user: User = Depends(current_user)):
    """One summary of the paid Apify service for the page banner: how many keys work, the credit left, what is paused, and a sentence to show. See services/paid.py."""
    import logging, time as _t  # noqa: E401
    _log = logging.getLogger("seo.apify_status")
    t0 = _t.monotonic()
    from ..services import competitor_analysis as ca  # noqa: PLC0415
    t1 = _t.monotonic()
    out = paid.state()
    t2 = _t.monotonic()
    paused = ca.paused_providers()
    t3 = _t.monotonic()
    _log.info("apify/status: paid.state()=%.0f ms, paused_providers=%.0f ms, total=%.0f ms, keys_total=%s, keys_usable=%s, state=%s",
              (t2 - t1) * 1000, (t3 - t2) * 1000, (t3 - t0) * 1000, out.get("keys_total"), out.get("keys_usable"), out.get("state"))
    if paused and out["state"] == "ok":
        out = {**out, "state": "low", "message": f"{out['message']} Reading for {', '.join(sorted(paused))} rests until {max(paused.values())}."}
    return {**out, "paused": paused}
