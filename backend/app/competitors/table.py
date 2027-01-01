"""The competitor list as ONE finished table, made on the server.

The page used to read four things and stitch them together in the browser: the last research (who ranks and who is on Google Maps), the saved competitors, the distance and match of each
(worked out for the place searched) and, on top, what the page itself had found and not saved. That stitching is now here, so every screen gets the same rows with the same meaning:

    {key, host, name, website, profile, maps, reg}
        profile  what the research read for it on Google (visibility, positions), or None
        maps     where it is on Google Maps: address, distance, rating, match score and its nine factors, or None
        reg      the saved competitor (id, chosen = reg.selected, listing and analysis fields), or None

Only the businesses a search just showed and nobody saved are still held by the page (they are not stored anywhere); the page adds those on top of these rows."""
from __future__ import annotations

import logging
import re
import time
from typing import Any
from urllib.parse import urlsplit

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Audit, Business, Competitor
from ..serialize import row
from . import hygiene

log = logging.getLogger("seo.competitor_table")


def base_site(d: str | None) -> str:
    return re.sub(r"^(www|in|en|m)\.", "", (d or "").strip().lower())


def host_of(url: str | None) -> str:
    if not url:
        return ""
    try:
        return base_site(urlsplit(url if re.match(r"^https?://", url) else f"https://{url}").hostname or "")
    except ValueError:
        return ""


def clean_name(s: str | None) -> str:
    """A business's name without the page title it was found under: "Rent For Now | Clothes on rent in Pune" is "Rent For Now"."""
    n = (s or "").strip()
    parts = [re.sub(r"^[\s,.-]+|[\s,.-]+$", "", x.strip()) for x in re.split(r"\s*[|•·�]\s*|\s+[-–—]\s+", n)]
    first = next((x for x in parts if x), "")
    return (first if len(first) >= 2 else n)[:90]


def registered_rows(db: Session, b: Business, comps: list[Competitor] | None = None) -> list[dict[str, Any]]:
    """The competitors saved for a project, as the list endpoint returns them."""
    out = []
    rows_src = sorted(comps, key=lambda c: c.name or "") if comps is not None else db.scalars(select(Competitor).where(Competitor.business_id == b.id).order_by(Competitor.name))
    for c in rows_src:
        r = row(c, {"listing"})
        r["name"] = hygiene.clean_name(c.name) or c.name  # saved names that carry a business's keywords are shown as the business name only
        r["listing_done"] = bool(c.listing)
        r["listing_score"] = (c.listing or {}).get("score")
        out.append(r)
    return out


def latest_result(db: Session, b: Business) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """(the result of the last finished research, that run) - empty when none was run."""
    a = db.scalar(select(Audit).where(Audit.kind == "intel", Audit.target == f"business:{b.id}", Audit.status == "done").order_by(Audit.id.desc()))
    return ((a.result or {}) if a else {}), (row(a) if a else None)


def build(db: Session, b: Business, place: str | None = None, rate: bool = True) -> dict[str, Any]:
    from ..services import competitor_analysis as ca  # noqa: PLC0415 (it imports this package)
    t0 = time.monotonic()
    result, _run = latest_result(db, b)
    comps = list(db.scalars(select(Competitor).where(Competitor.business_id == b.id).order_by(Competitor.id)))
    registered = registered_rows(db, b, comps)
    log.info("competitor-table business=%s: db reads took %.0f ms (%d saved competitors)", b.id, (time.monotonic() - t0) * 1000, len(comps))
    t_rate = time.monotonic()
    try:
        rating = ca.ratings(db, b, (place or "").strip() or None, comps) if rate else {"by_id": {}}
    except Exception:  # noqa: BLE001 -- the table still opens, without distances and match scores
        rating = {"by_id": {}}
    if rate:
        log.info("competitor-table business=%s: ratings() took %.0f ms", b.id, (time.monotonic() - t_rate) * 1000)
    by_id = rating.get("by_id") or {}

    rows: dict[str, dict[str, Any]] = {}
    for p in result.get("profiles") or []:
        h = base_site(p.get("domain"))
        rows[h] = {"host": h, "name": (p.get("local") or {}).get("name") or p.get("domain"), "website": f"https://{p.get('domain')}", "profile": p, "maps": None, "reg": None}
    for e in result.get("local_competitors") or []:  # everything found on Google Maps is a row too, with its match rating
        h = base_site(e.get("domain")) if e.get("domain") else (host_of(e.get("website")) or f"maps:{e.get('name')}")
        r = rows.get(h) or {"host": h, "name": e.get("name"), "website": e.get("website") or None, "profile": None, "maps": None, "reg": None}
        r["maps"] = e
        r["website"] = r["website"] or e.get("website") or None
        rows[h] = r
    for c in registered:
        h = host_of(c.get("website"))
        if not h and c.get("place_id"):
            h = next((k for k, x in rows.items() if (x.get("maps") or {}).get("cid") == c["place_id"]), "")
        h = h or f"maps:{c.get('name')}"
        r = rows.get(h) or {"host": h, "name": c.get("name"), "website": c.get("website"), "profile": None, "maps": None, "reg": None}
        r["reg"] = c
        r["name"] = r["name"] if r["profile"] else c.get("name")
        rows[h] = r

    # A business listed only by name (keyed maps:NAME) and the same business with its website are one row: they were listed twice.
    def name_key(s: str | None) -> str:
        return re.sub(r"[^a-z0-9]", "", clean_name(s).lower())
    seen: dict[str, tuple[str, dict[str, Any]]] = {}
    for k, r in list(rows.items()):
        r["name"] = clean_name(r.get("name"))
        n = name_key(r["name"])
        other = seen.get(n) if n else None
        if not other or not (k.startswith("maps:") or other[0].startswith("maps:")):
            if n and not other:
                seen[n] = (k, r)
            continue
        real, gone = (other, (k, r)) if k.startswith("maps:") else ((k, r), other)
        for f in ("profile", "maps", "reg", "website"):
            real[1][f] = real[1].get(f) or gone[1].get(f)
        rows.pop(gone[0], None)
        seen[n] = real

    def rank(r: dict[str, Any]) -> float:
        vis = (r["profile"] or {}).get("visibility")
        if vis is None:
            vis = (r["maps"] or {}).get("visibility")
        return (vis if vis is not None else -1) + (((r["maps"] or {}).get("relevance") or {}).get("score") or 0) / 1000

    out = []
    for r in sorted(rows.values(), key=rank, reverse=True):
        rt = by_id.get(str((r["reg"] or {}).get("id"))) if r["reg"] else None
        maps = r["maps"]
        if maps or r["reg"] or rt:  # distance and match come from the place searched; the address is the freshest one known
            base = dict(maps or r["reg"] or {})
            maps = {**base, "address": (rt or {}).get("address") or base.get("address") or (r["reg"] or {}).get("address"),
                    "distance_m": (rt or {}).get("distance_m") if (rt or {}).get("distance_m") is not None else base.get("distance_m"),
                    "relevance": (rt or {}).get("relevance") or base.get("relevance")}
        out.append({"key": r["host"], "host": "" if r["host"].startswith("maps:") else r["host"], "name": r["name"], "website": r["website"], "profile": r["profile"], "maps": maps, "reg": r["reg"]})
    return {"rows": out, "rating": rating, "location": result.get("location")}
