"""Where the Apify credit goes: calls and estimated cost by area, and how much each key has used this month."""
from __future__ import annotations

import time
from typing import Any

import httpx
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db
from ..services import apify_metrics, apify_usage

router = APIRouter(prefix="/apify", tags=["apify"])
_keys_cache: dict[str, Any] = {"at": 0.0, "rows": []}


def _key_status() -> list[dict[str, Any]]:
    if time.time() - _keys_cache["at"] < 60:
        return _keys_cache["rows"]
    rows = []
    for n, tok in apify_metrics.keys():
        row: dict[str, Any] = {"key": n or "main"}
        try:
            r = httpx.get("https://api.apify.com/v2/users/me/limits", headers={"Authorization": f"Bearer {tok}"}, timeout=15)
            if r.status_code == 200:
                d = r.json()["data"]
                used, cap = float(d["current"].get("monthlyUsageUsd") or 0), float(d["limits"].get("maxMonthlyUsageUsd") or 0)
                row.update(used_usd=round(used, 2), limit_usd=cap, left_usd=round(max(0.0, cap - used), 2), resets=(d.get("monthlyUsageCycle") or {}).get("endAt"))
            else:
                row["error"] = f"HTTP {r.status_code}"
        except httpx.HTTPError:
            row["error"] = "not reachable"
        rows.append(row)
    _keys_cache.update(at=time.time(), rows=rows)
    return rows


@router.get("/usage")
def usage(days: int = 7, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """The calls the app made to Apify in the last `days`, by area, with an estimated cost, and what each configured key has used of its monthly limit."""
    return {**apify_usage.summary(db, days), "keys": _key_status()}
