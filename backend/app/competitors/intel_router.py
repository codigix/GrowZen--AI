"""Competitor research for a business (see intel.py): start a run, follow its progress, read the
latest result. A run is saved on an Audit row (kind "intel", target "business:<id>") without a
business_id, so it never counts towards the business's own audit scores."""
import logging
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..config import get_settings
from ..db import get_db
from ..deps import can_access, get_business
from ..services.durable import alive, durable
from ..models import Audit, Business
from ..serialize import row
from . import intel

router = APIRouter(tags=["competitor-research"])
log = logging.getLogger("seo.competitors")

Keyword = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]


class ResearchIn(BaseModel):
    keywords: list[Keyword] = Field(min_length=1, max_length=10)
    location: str | None = Field(default=None, max_length=160)
    radius_km: float | None = Field(default=None, ge=1, le=30)  # how far around the place a competitor may be


def _target(business_id: int) -> str:
    return f"business:{business_id}"


STALE = timedelta(minutes=4)  # a run reports progress every few seconds; silence this long means its worker died


def _expire_stale(db: Session, a: Audit | None) -> Audit | None:
    """A run still "running" after its worker died (the server restarted or reloaded mid-run) would spin on the
    page forever and block new runs: mark it failed so the page shows the reason and a new run can start."""
    if a and a.status in ("queued", "running") and not alive(f"audit:{getattr(a, 'id', None)}"):  # a run that a job (in any backend process) is running, or is about to take over after a crash, is not dead
        seen = a.updated_at or a.created_at
        if seen and datetime.now(timezone.utc) - (seen if seen.tzinfo else seen.replace(tzinfo=timezone.utc)) > STALE:
            a.status, a.error, a.finished_at = "failed", "The research was interrupted (the server restarted while it ran). Run it again.", datetime.now(timezone.utc)
            db.commit()
    return a


MAX_SAVED_PER_RUN = 25  # most new competitors one research run may add to the business's list


def save_found(db: Session, b: Any, result: dict) -> int:
    """Save every competitor a finished research run found (Maps and Google results) as one of the business's competitors. They are then tracked for
    backlinks and sent to our backlink crawler, so the saved list, this page and the crawler are the same list. Never raises. Returns how many were new."""
    return 0  # a research run no longer saves what it found: the results are shown on the page, and only a competitor the person chooses is saved
    from ..models import Competitor
    from . import hygiene
    try:
        have = {hygiene.host_of(c.website) for c in db.scalars(select(Competitor).where(Competitor.business_id == b.id)) if c.website}
        added = 0
        tagged = [(x, "google_places") for x in (result.get("local_competitors") or [])] + [(x, "organic_serp") for x in (result.get("organic_competitors") or [])]
        for item, how in tagged:
            site = (item.get("website") or "").strip() or (f"https://{item['domain']}" if item.get("domain") else "")
            host = hygiene.host_of(site)
            if not host or host in have or hygiene.skip_reason(b, site):
                continue
            # found, not chosen: it appears in the Competitors list, and only feeds Competitor Watch and the later steps once the owner chooses it
            db.add(Competitor(business_id=b.id, website=site, name=item.get("name") or host, address=item.get("address"), phone=item.get("phone"),
                              rating=item.get("rating") if isinstance(item.get("rating"), (int, float)) else None, reviews=item.get("reviews"), source="research",
                              selected=False, domain=host, discovery=[how]))
            have.add(host)
            added += 1
            if added >= MAX_SAVED_PER_RUN:
                break
        db.commit()
        from ..backlinks import sync as backlink_sync
        backlink_sync.after_competitors_saved(db, b)  # every saved competitor, new or not, is tracked and sent to the crawler with its business
        return added
    except Exception:  # noqa: BLE001 - saving them must never fail the research itself
        db.rollback()
        return 0


def _is_own_place(b: Business, low: str, code: str) -> bool:
    """Whether the chosen place is the business's own area or city (and nothing more specific). "Wakad, Pimpri-Chinchwad" is a different place from a business whose city is
    Pimpri-Chinchwad: it is looked up on the map, so the search and the distances are around Wakad, not around the business's pin."""
    from ..services import countries  # noqa: PLC0415
    skip = {countries.name(code).lower(), code.lower(), "india" if code.upper() == "IN" else ""}
    toks = [x.strip() for x in low.split(",") if x.strip() and x.strip() not in skip]
    city, area = (b.city or "").lower().strip(), ((b.area or "").split(",")[0]).lower().strip()
    if not toks:
        return True
    if len(toks) == 1:
        return toks[0] in {x for x in (city, area) if x}
    return bool(area) and toks[0] == area and (not city or toks[1] == city)


def _centre(b: Business, location: str | None) -> tuple[float, float] | None:
    """The map point of the chosen place, so competitors are found around it. The business's own area keeps the business's own pin; any other place is looked up on the map."""
    if not location:
        return None
    low = location.lower().strip()
    from ..services import countries, market  # noqa: PLC0415
    code = market.serp_country(b)
    if low in {countries.name(code).lower(), code.lower(), "india" if code.upper() == "IN" else ""}:
        return None  # a whole country has no centre that means anything: the business's own pin is used
    if _is_own_place(b, low, code) and getattr(b, "lat", None) is not None:
        return None  # the business's own area: its own pin
    try:
        from ..services import keyword_locations, market  # noqa: PLC0415
        pin = keyword_locations.place_pin(location, market.serp_country(b))
    except Exception:  # noqa: BLE001 -- without a point the search still reads the place by name
        return None
    return (pin["lat"], pin["lng"]) if pin else None


def _context(db: Session, b: Business, own: dict) -> dict[str, dict[str, int]]:
    """From the kept keyword reads of the competitors: how many searches each ranks for that this business does not (opportunity) and its estimated organic traffic. Only what was read counts."""
    import math  # noqa: PLC0415

    from ..models import CompetitorKeyword, Keyword  # noqa: PLC0415
    ranked = {kw for kw, rank in db.execute(select(Keyword.keyword, Keyword.rank).where(Keyword.business_id == b.id)) if rank} | set(own)
    by: dict[str, list[tuple[str, int | None, float | None]]] = {}
    q = select(CompetitorKeyword.domain, CompetitorKeyword.keyword, CompetitorKeyword.position, CompetitorKeyword.traffic).where(CompetitorKeyword.business_id == b.id)
    for domain, keyword, position, traffic in db.execute(q):  # only the 4 columns used below, not the whole row
        by.setdefault(domain.replace("www.", ""), []).append((keyword, position, traffic))
    out: dict[str, dict[str, int]] = {"opportunity": {}, "traffic": {}}
    for dom, rows in by.items():
        if len(rows) >= 5:
            gap = sum(1 for keyword, position, _traffic in rows if keyword not in ranked and position and position <= 50)
            out["opportunity"][dom] = min(100, round(100 * gap / len(rows)))
        out["traffic"][dom] = min(100, round(25 * math.log10(1 + sum(traffic or 0 for _keyword, _position, traffic in rows))))
    return out


def _run(db: Session, audit_id: int, business_id: int, keywords: list[str], location: str | None, radius_km: float | None = None) -> None:
    audit = db.get(Audit, audit_id)
    b = db.get(Business, business_id)
    if not audit or not b:
        return
    audit.status, audit.started_at = "running", datetime.now(timezone.utc)
    db.commit()

    def progress(event: dict) -> None:
        audit.result = {"keywords": keywords, "progress": event}  # a new dict, so SQLAlchemy sees the JSON change
        db.commit()

    try:
        own = {}
        try:
            from ..services import google_rank
            from ..db import release_connection
            release_connection(db)  # the Search Console read takes seconds: no connection is held while it runs
            own = google_rank.organic_positions(db, b, keywords) if b.website else {}
        except Exception:  # noqa: BLE001 - Search Console not connected: the Maps research still stands
            own = {}
        authority: dict[str, int] = {}
        try:  # Domain Authority already read for these domains (cached by Backlink Intelligence): nothing new is bought here
            from ..backlinks.models import BiDomainMetric
            authority = {d.lower(): da for d, da in db.execute(select(BiDomainMetric.domain, BiDomainMetric.da).where(BiDomainMetric.da.is_not(None))) if d}  # two columns, not every full row
        except Exception:  # noqa: BLE001 - authority is a small factor: the rating stands without it
            authority = {}
        try:
            extra = _context(db, b, own)
        except Exception:  # noqa: BLE001 -- these two factors are left out when they cannot be worked out
            extra = {}
        result = intel.analyse(b, keywords, location, progress, own, authority, _centre(b, location), (radius_km * 1000) if radius_km else None, extra)
        audit.result, audit.status, audit.score = result, "done", round(result["summary"]["visibility"])
        b.competitor_research_at = datetime.now(timezone.utc)
        db.commit()
        save_found(db, b, result)  # every competitor found is saved, tracked and sent to the backlink crawler
        try:  # the research already stands (audit.status is "done"): judging must never turn it into a failure
            from ..services import competitor_analysis as ca  # noqa: PLC0415
            ca.judge_found(b.id, result.get("local_competitors") or [], keywords)  # judges, once, anything this search did not already judge (competitor-table reads its answers, it never asks the AI itself)
        except Exception:  # noqa: BLE001
            log.warning("judge_found failed after a competitor research run", exc_info=True)
    except intel.IntelError as exc:
        audit.status, audit.error = "failed", str(exc)
    except Exception as exc:  # noqa: BLE001 - the page shows the reason instead of spinning forever
        audit.status, audit.error = "failed", f"The research stopped: {exc}"[:500]
    audit.finished_at = datetime.now(timezone.utc)
    db.commit()


@router.get("/businesses/{business_id}/competitor-research")
def latest(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The latest run (done, running or failed) and the defaults for a new one."""
    a = _expire_stale(db, db.scalar(select(Audit).where(Audit.kind == "intel", Audit.target == _target(b.id)).order_by(Audit.id.desc())))
    s = get_settings()
    last_done = None
    if a and a.status != "done":  # a new run is going (or failed): the page keeps showing the last finished one
        last_done = db.scalar(select(Audit).where(Audit.kind == "intel", Audit.target == _target(b.id), Audit.status == "done").order_by(Audit.id.desc()))
    monthly_used = _same_calendar_month(b.competitor_research_at)
    return {
        "run": row(a) if a else None,
        "last_done": row(last_done) if last_done else None,
        "defaults": {"keywords": intel.default_keywords(b), "location": intel.default_location(b)},
        "setup": {"google_results": intel.places_enabled(), "maps_only": True, "backlinks": False},
        "monthly_limit": {"used": monthly_used, "next_eligible": _next_eligible(b.competitor_research_at) if monthly_used else None},
    }


@router.get("/businesses/{business_id}/competitor-table")
def competitor_table(place: str | None = None, rate: bool = True, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The competitor list as one finished table (research + saved + distance and match for `place`): see competitors/table.py."""
    from . import table  # noqa: PLC0415
    return table.build(db, b, place, rate)  # rate=false: the rows at once, without the distances and match scores (a second call with rate=true adds them)


def _same_calendar_month(dt: datetime | None) -> bool:
    """Whether dt falls in the current calendar month (UTC)."""
    if not dt:
        return False
    now = datetime.now(timezone.utc)
    t = dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    return t.year == now.year and t.month == now.month


def _next_eligible(dt: datetime | None) -> str | None:
    """The first day of the next calendar month as ISO date, for display."""
    if not dt:
        return None
    t = dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    if t.month == 12:
        return f"{t.year + 1}-01-01"
    return f"{t.year}-{t.month + 1:02d}-01"


@router.post("/businesses/{business_id}/competitor-research", status_code=202)
def start(body: ResearchIn, tasks: BackgroundTasks, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    if not intel.places_enabled():
        raise HTTPException(400, "Competitor research requires Serper: set SERPER_API_KEY on the SEO backend.")
    if _same_calendar_month(b.competitor_research_at):
        raise HTTPException(429, f"Competitor research already completed this month. Next refresh available from {_next_eligible(b.competitor_research_at)}.")
    busy = _expire_stale(db, db.scalar(select(Audit).where(Audit.kind == "intel", Audit.target == _target(b.id), Audit.status.in_(("queued", "running")))))
    if busy and busy.status in ("queued", "running"):
        return row(busy)
    keywords = list(dict.fromkeys(k for k in body.keywords))
    a = Audit(kind="intel", target=_target(b.id), status="queued", result={"keywords": keywords})
    db.add(a)
    db.commit()
    tasks.add_task(durable(_run, a.id, b.id, keywords, (body.location or "").strip() or None, body.radius_km, refs=[f"audit:{a.id}"]))
    return row(a)


@router.get("/competitor-research/{run_id}")
def get_run(run_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    a = _expire_stale(db, db.get(Audit, run_id))
    # the run belongs to the project named in its target ("business:<id>"): only that project's owner may read it
    owner = db.get(Business, int(a.target.split(":")[1])) if a and a.target and a.target.startswith("business:") and a.target.split(":")[1].isdigit() else None
    if not a or a.kind != "intel" or not can_access(user, owner):
        raise HTTPException(404, "Competitor research not found")
    return row(a)
