"""The competitor step of the autopilot, in the order a person would do it: find who ranks for what the business sells, keep only the most relevant few, save them, then study each
(its services, keywords and visibility) with the analysis that already exists. Nothing Google returns is saved except the chosen few.
"""
from __future__ import annotations

import logging
import math
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Business, Competitor

log = logging.getLogger("seo.competitor_flow")

KEEP = 5           # competitors followed at once
FIND_EVERY_DAYS = 60


def relevance(c: dict[str, Any], own_lat: float | None = None, own_lng: float | None = None) -> float:
    """0-100: how relevant a found competitor is. Google showing it for several of the business's own searches counts most, then its position, then how close it is
    and how established (reviews). Pure function: the same input always gives the same score."""
    appear = min(int(c.get("appearances") or 1), 4) / 4 * 45
    rank = c.get("best_rank")
    pos = (max(0.0, 1 - (int(rank) - 1) / 10) * 25) if rank else 8.0
    near = 10.0
    if own_lat is not None and own_lng is not None and c.get("lat") is not None and c.get("lng") is not None:
        d = _km((own_lat, own_lng), (float(c["lat"]), float(c["lng"])))
        near = max(0.0, 1 - d / 25) * 20
    rev = min(math.log10(1 + int(c.get("reviews") or 0)) / 3, 1) * 10
    return round(appear + pos + near + rev, 1)


def _km(a: tuple[float, float], b: tuple[float, float]) -> float:
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def choose(found: list[dict[str, Any]], own_lat: float | None, own_lng: float | None, keep: int = KEEP) -> list[dict[str, Any]]:
    """The `keep` most relevant competitors that have a website (nothing can be studied without one), best first, each with its score."""
    ranked = sorted(({**c, "relevance": relevance(c, own_lat, own_lng)} for c in found if (c.get("website") or "").strip()), key=lambda x: -x["relevance"])
    return ranked[:keep]


def run(db: Session, b: Business) -> dict[str, Any]:
    from ..competitors import router as cr
    from ..schemas import CompetitorRegisterIn
    from . import competitor_analysis as ca
    notes: list[str] = []
    chosen = list(db.scalars(select(Competitor).where(Competitor.business_id == b.id, Competitor.selected.is_(True))))
    if len(chosen) < 3:
        place = (b.city or b.address or "").strip()
        kind = (b.primary_category or "").strip()
        if not (kind and place):
            return {"skipped": "The business type or the place is missing, so competitors cannot be searched for."}
        services = [s.get("name") for s in (b.services or []) if isinstance(s, dict) and s.get("name")][:3]
        body = CompetitorRegisterIn(business_id=b.id, business_type=kind[:160], location=place[:200], own_firm_name=b.name or "", top_n=12, services=services)
        try:
            found, requests = cr.discover(b, body)
        except Exception as exc:  # noqa: BLE001 - a provider problem is reported; the rest of the run goes on
            log.warning("Competitor search failed: %s", exc)
            return {"skipped": f"The competitor search could not run: {str(exc)[:160]}"}
        top = choose(found, getattr(b, "lat", None), getattr(b, "lng", None), KEEP - len(chosen))
        known = {cr._host(c.website) for c in chosen if c.website}
        top = [c for c in top if cr._host(c.get("website")) not in known]
        saved = cr._upsert(db, b.id, top)
        by_host = {cr._host(c.get("website")): c for c in top}
        for c in saved:
            c.selected = True
            c.kind = c.kind or "direct"
            c.discovery = list(dict.fromkeys([*(c.discovery or []), "autopilot"]))
        db.commit()
        chosen = [*chosen, *saved]
        notes.append(f"Found {len(found)} businesses; kept the {len(saved)} most relevant: " + ", ".join(f"{c.name} ({by_host.get(cr._host(c.website), {}).get('relevance', '?')})" for c in saved) + ".")
    domains = [c.domain or cr._host(c.website) for c in chosen if c.website]
    if domains:
        prog = ca.start_auto(db, b, domains)
        notes.append(f"Studying {prog.get('total', 0)} competitor site(s): services, keywords and visibility." if prog.get("running") else "Their analysis is up to date or the daily limit was reached.")
    if not notes:
        return {"skipped": "No competitors to study."}
    return {"done": len(chosen), "note": " ".join(notes)[:600]}
