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
    from ..services import competitor_analysis as ca  # noqa: PLC0415
    out = paid.state()
    paused = ca.paused_providers()
    if paused and out["state"] == "ok":
        out = {**out, "state": "low", "message": f"{out['message']} Reading for {', '.join(sorted(paused))} rests until {max(paused.values())}."}
    return {**out, "paused": paused}
