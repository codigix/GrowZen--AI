"""The check after the changes: did what the automation put on the site actually reach the live pages, and did the AI answers move?

Reads nothing from our database except the project and its AI-answer measurements. What was written is read from the site's own files or record:
  Next.js / Vite  src/content/growzen-answers.json | growzenAnswers.ts   (services/next_answers.py)
  WordPress       the bridge ledger entries with answers               (services/wp_pages.py)
Then each page is fetched and must show the answer block (and FAQPage markup when it has questions). A page changed less than a day ago may still be deploying, so it is "waiting", not "missing".
The measure: the share of the weekly AI questions that name the business, before the first answers were added and since (services/geo.py results)."""
from __future__ import annotations

import json
import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx


def _fetch(url: str) -> dict[str, Any]:
    try:
        r = httpx.get(url, timeout=15, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0 (compatible; PageCheck)"})
    except Exception as exc:  # noqa: BLE001
        return {"error": str(exc)[:60]}
    return {"status": r.status_code, "block": "Quick answers" in r.text or "growzen-answers" in r.text, "faq": "FAQPage" in r.text}


def written(db, b) -> dict[str, dict[str, Any]]:
    """{page address: {"updated": "YYYY-MM-DD", "faq": n}} for every page the automation added answers to, read from the site itself."""
    from . import fix_agent, next_answers as na, site_ledger, wp_bridge
    site = (b.website or "").rstrip("/")
    out: dict[str, dict[str, Any]] = {}
    if wp_bridge.WpBridge.for_business(db, b) is not None:
        for url, e in (site_ledger.snapshot(db, b) or {}).items():
            a = (e.get("fields") or {}).get("answers")
            if isinstance(a, dict) and e.get("status") == "applied":
                out[url] = {"updated": (e.get("applied_at") or "")[:10], "faq": len(a.get("faq") or [])}
        return out
    dep = fix_agent._site(db, b)
    paths = dep.list_paths()
    for p in paths:
        if p.endswith("src/content/growzen-answers.json"):
            data = json.loads((dep.read(p) or b"{}").decode("utf-8", "replace") or "{}")
        elif p.endswith("src/content/growzenAnswers.ts"):
            data = na.parse_ts((dep.read(p) or b"").decode("utf-8", "replace"))
        else:
            continue
        for route, e in data.items():
            if e.get("answer") or e.get("faq"):
                out[site + (route if route != "/" else "/")] = {"updated": e.get("updated") or "", "faq": len(e.get("faq") or [])}
    return out


def copy_written(db, b) -> dict[str, dict[str, Any]]:
    """WordPress pages whose text the automation edited: {page address: {"samples": [new wording]}} from the site's own record."""
    from . import site_ledger, wp_bridge
    if wp_bridge.WpBridge.for_business(db, b) is None:
        return {}
    out = {}
    for key, e in (site_ledger.snapshot(db, b) or {}).items():
        f = e.get("fields") or {}
        if key.endswith("#copy") and e.get("status") == "applied" and f.get("samples"):
            out[key[:-5]] = {"samples": f["samples"]}
    return out


def _fetch_text(url: str) -> str | None:
    try:
        r = httpx.get(url, timeout=15, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0 (compatible; PageCheck)"})
    except Exception:  # noqa: BLE001
        return None
    if r.status_code != 200:
        return None
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", r.text)).lower()


def geo_share(db, b, since: str | None) -> dict[str, Any]:
    """Share of AI answers that name the business: before `since` (the day the first answers were added) and from then on."""
    from sqlalchemy import select
    from ..models import GeoResult
    rows = db.execute(select(GeoResult.created_at, GeoResult.mentioned).where(GeoResult.business_id == b.id, GeoResult.data_source == "live")).all()
    if not rows:
        return {}
    cut = datetime.fromisoformat(since).replace(tzinfo=timezone.utc) if since else None
    before, after = [0, 0], [0, 0]
    for at, m in rows:
        t = at if at.tzinfo else at.replace(tzinfo=timezone.utc)
        bucket = after if (cut and t >= cut) else before
        bucket[0] += int(bool(m))
        bucket[1] += 1
    pct = lambda x: round(100 * x[0] / x[1]) if x[1] else None  # noqa: E731
    return {"before": pct(before), "before_n": before[1], "after": pct(after) if cut else None, "after_n": after[1] if cut else 0}


def run(db, b) -> dict[str, Any]:
    pages = written(db, b)
    if not pages:
        return {"skipped": "No answers have been added to the site's pages yet, so there is nothing to check."}
    now = datetime.now(timezone.utc)
    live = waiting = 0
    missing: list[str] = []
    no_faq: list[str] = []
    for url, e in list(pages.items())[:20]:
        r = _fetch(url)
        if r.get("error") or r.get("status") != 200:
            waiting += 1
            continue
        if r["block"]:
            live += 1
            if e["faq"] and not r["faq"]:
                no_faq.append(url)
            continue
        young = False
        try:
            young = bool(e["updated"]) and now - datetime.fromisoformat(e["updated"]).replace(tzinfo=timezone.utc) < timedelta(days=2)
        except ValueError:
            pass
        if young:
            waiting += 1
        else:
            missing.append(url)
    text_ok = text_bad = 0
    for url, e in list(copy_written(db, b).items())[:10]:  # text edits on WordPress pages: the new wording must be on the live page
        r = _fetch_text(url)
        if r is None:
            continue
        got = sum(1 for sm in e["samples"] if re.sub(r"\s+", " ", sm.lower())[:60] in r)
        text_ok, text_bad = text_ok + int(got > 0), text_bad + int(got == 0)
    first = min((e["updated"] for e in pages.values() if e["updated"]), default=None)
    g = geo_share(db, b, first)
    parts = [f"{live} of {len(pages)} pages show their answers on the live site"]
    if waiting:
        parts.append(f"{waiting} not visible yet (deploying, or not reachable)")
    if missing:
        parts.append(f"{len(missing)} still missing after 2 days: " + ", ".join(re.sub(r"^https?://[^/]+", "", u) or "/" for u in missing[:4]) + " (the change may not be merged or built)")
    if no_faq:
        parts.append(f"{len(no_faq)} show the answer without the FAQ markup")
    if text_ok or text_bad:
        parts.append(f"text edits visible on {text_ok} of {text_ok + text_bad} WordPress pages" + (" (the rest may be cached)" if text_bad else ""))
    if g.get("before") is not None and g.get("after_n"):
        parts.append(f"AI answers naming the business: {g['before']}% before ({g['before_n']} checks), {g['after']}% since {first} ({g['after_n']} checks)")
    elif g.get("before") is not None:
        parts.append(f"AI answers naming the business: {g['before']}% so far; the next weekly check will show the change")
    else:
        parts.append("AI answers: not measured yet")
    return {"done": live, "note": "; ".join(parts) + ".", "problems": len(missing) + len(no_faq)}
