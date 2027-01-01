"""Paid services in ONE place: which Apify keys can be used now, which are resting, how much credit is left, and what to tell the person.

Before this, five files each looped over the Apify keys their own way: they asked keys that had no credit left, and a key Apify had just refused was asked again by the next call. Now:

    usable_keys()          the keys to try, in order: not resting after a refusal, and with credit left; one at a time in key order (key 1 until its credit is gone, then key 2 ...)
    note_status(n, code)   every call tells what Apify answered; a refusal (no credit, limit reached, invalid, too many requests) lets that key rest for a while
    state()                one summary for the page: how many keys work, the credit left, when it resets, what is paused, and a sentence to show

Nothing is spent by asking: the credit of a key is read from Apify's limits page (free), kept for two minutes."""
from __future__ import annotations

import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import httpx

from . import apify_metrics

CACHE_SECONDS = 120
LOW_USD = 2.0  # less credit than this in total is "low"
REFUSED = (401, 402, 403, 429)
_lock = threading.Lock()
_rows: dict[str, Any] = {"at": 0.0, "rows": {}}


def _read_key(n: int, token: str) -> dict[str, Any]:
    row: dict[str, Any] = {"key": n or "main", "n": n}
    try:
        r = httpx.get("https://api.apify.com/v2/users/me/limits", headers={"Authorization": f"Bearer {token}"}, timeout=8)
        if r.status_code == 200:
            d = r.json()["data"]
            used, cap = float(d["current"].get("monthlyUsageUsd") or 0), float(d["limits"].get("maxMonthlyUsageUsd") or 0)
            row.update(used_usd=round(used, 2), limit_usd=cap, left_usd=round(max(0.0, cap - used), 2) if cap else None, resets=(d.get("monthlyUsageCycle") or {}).get("endAt"))
        elif r.status_code in REFUSED:
            row.update(error=f"HTTP {r.status_code}", refused=True)
        else:
            row["error"] = f"HTTP {r.status_code}"
    except (httpx.HTTPError, ValueError, KeyError):
        row["error"] = "not reachable"
    return row


def key_rows(force: bool = False) -> dict[int, dict[str, Any]]:
    """What each configured key has used of its monthly limit (Apify's limits page, kept for two minutes)."""
    import logging
    _log = logging.getLogger("seo.paid")
    with _lock:
        if not force and time.time() - _rows["at"] < CACHE_SECONDS and _rows["rows"]:
            _log.info("key_rows: cache HIT (%d keys)", len(_rows["rows"]))
            return _rows["rows"]
    ks = apify_metrics.keys()
    if not ks:
        _log.info("key_rows: no keys configured")
        return {}
    t0 = time.monotonic()
    with ThreadPoolExecutor(max_workers=min(8, len(ks))) as pool:
        got = list(pool.map(lambda kv: _read_key(*kv), ks))
    _log.info("key_rows: fetched %d keys from Apify in %.0f ms", len(got), (time.monotonic() - t0) * 1000)
    rows = {r["n"]: r for r in got}
    with _lock:
        _rows.update(at=time.time(), rows=rows)
    return rows


def _has_credit(row: dict[str, Any] | None) -> bool:
    if not row:
        return True  # not read yet: it may work, try it
    if row.get("refused"):
        return False
    left = row.get("left_usd")
    return True if left is None else left > 0.02  # no limit set, or credit left (an unreadable key is tried last)


def usable_keys() -> list[tuple[int, str]]:
    """The keys to try, in order. A key resting after a refusal, or with no credit left, is not asked at all. The keys are used one by one in their own order: the first one
    with credit is used until it has none, then the next, instead of spreading every call over all of them."""
    rows = key_rows()
    now = time.time()
    ready = []
    for n, tok in apify_metrics.keys():
        if apify_metrics._cool.get(n, 0) > now:
            continue
        row = rows.get(n)
        if not _has_credit(row):
            continue
        ready.append((n, tok, (row or {}).get("left_usd"), bool(row and "error" in row)))
    # one by one in key order (main key, then 1, 2, 3 ...); a key whose credit could not be read goes last
    ready.sort(key=lambda x: (x[3], x[0]))
    return [(n, tok) for n, tok, _l, _e in ready]


def note_status(n: int, code: int | None) -> None:
    """Call after every Apify answer: a refusal lets that key rest, and the credit figures are read again next time."""
    if code in REFUSED:
        apify_metrics.set_aside(n)
        with _lock:
            _rows["at"] = 0.0


def state() -> dict[str, Any]:
    """One summary of the Apify credit for the page."""
    ks = apify_metrics.keys()
    if not ks:
        return {"service": "apify", "state": "not_set", "keys_total": 0, "keys_usable": 0, "left_usd": 0, "message": "Apify is not connected: competitor keywords, authority and the Google results cannot be read."}
    rows = key_rows()
    now = time.time()
    resting = {n for n, _t in ks if apify_metrics._cool.get(n, 0) > now}
    ok = [n for n, _t in ks if n not in resting and _has_credit(rows.get(n))]
    left = round(sum((rows[n].get("left_usd") or 0) for n in ok if n in rows and rows[n].get("left_usd") is not None), 2)
    resets = sorted(r["resets"] for n, r in rows.items() if r.get("resets") and n not in ok)
    total = len(ks)
    if not ok:
        st = "exhausted"
        msg = (f"All {total} Apify keys are out of credit or resting, so competitor keywords, authority and Google results cannot be read now."
               + (f" The first one resets on {resets[0][:10]}." if resets else " Add credit or raise a key's limit at apify.com."))
    elif left < LOW_USD:
        st = "low"
        msg = f"Apify credit is nearly used up: {len(ok)} of {total} keys work, about ${left:.2f} left."
    else:
        st = "ok"
        msg = f"{len(ok)} of {total} Apify keys work, about ${left:.2f} of credit left."
    return {"service": "apify", "state": st, "keys_total": total, "keys_usable": len(ok), "left_usd": left, "next_reset": resets[0] if resets else None, "message": msg}
