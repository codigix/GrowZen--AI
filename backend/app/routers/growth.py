"""Keywords, rank grids, GEO / AEO, backlinks and citations for a business."""
import re
from datetime import timedelta
from statistics import mean

from fastapi import APIRouter, BackgroundTasks, Body, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db, release_connection
from ..deps import get_business
from ..services.durable import durable
from ..models import Business, GeoPrompt, GeoResult, Keyword, RankScan
from ..schemas import GeoPromptIn, KeywordDiscoverIn, KeywordIdeasIn, KeywordIn, RankScanIn
from ..serialize import row, rows
from ..services import ai, audits, geo, keyword_metrics, keywords, market, providers
from ..services.providers.base import intent_of

router = APIRouter(prefix="/businesses/{business_id}", tags=["growth"])


# Keywords
@router.get("/keywords")
def list_keywords(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    found = list(db.scalars(select(Keyword).where(Keyword.business_id == b.id).order_by(Keyword.cluster, Keyword.volume.desc().nullslast())))
    if any(k.volume is None for k in found) and keyword_metrics.enabled():  # saved before Google Ads was connected: fill once, cached for a day
        country = market.serp_country(b)
        release_connection(db)  # the keywords are read: the connection is not held while Google Ads answers
        keyword_metrics.fill(found[:300], country)
        db.commit()
    clusters: dict[str, dict] = {}
    for k in found:
        c = clusters.setdefault(k.cluster or "Not grouped", {"name": k.cluster or "Not grouped", "keywords": 0, "volume": 0, "mapped": 0})
        c["keywords"] += 1
        c["volume"] += k.volume or 0
        c["mapped"] += 1 if k.target_url else 0
    return {"keywords": rows(found), "clusters": sorted(clusters.values(), key=lambda c: -c["volume"])}


@router.post("/keywords/ai-suggestions")
def keyword_ai_suggestions(body: dict | None = Body(default=None), b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """AI keyword and topic suggestions from what this business has really done and could grow into, each with why and where to use it. Nothing is saved."""
    from ..services import keyword_ai  # noqa: PLC0415
    try:
        return keyword_ai.suggest(db, b, str((body or {}).get("topic") or ""))
    except ai.AiUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except Exception as exc:  # noqa: BLE001 - a failed AI call is said plainly, not a server error
        raise HTTPException(502, f"The AI could not write suggestions right now: {str(exc)[:160]}") from exc


@router.get("/keywords/usage")
def keyword_usage(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Where each saved keyword is used already (website, blog, Google posts, AI questions) and where it is meant to be used."""
    from ..services import keyword_ai  # noqa: PLC0415
    return keyword_ai.usage(db, b)


@router.get("/keywords/table")
def keyword_table(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """The My Keywords table: each chosen keyword with its source, Google position, Search Console figures, AI mentions, mapped page against the page Google shows, index status and Analytics for the page.
    The slow figures are stored and refreshed in the background (poll while `refreshing`); the fast ones are live."""
    from ..services import keyword_table as kt  # noqa: PLC0415
    from ..services import search_insights  # noqa: PLC0415
    snap = search_insights.snapshot(db, user, b, "kwtable")
    return {**kt.merge(db, b, snap["data"]), "fetched_at": snap["fetched_at"], "refreshing": snap["refreshing"], "error": snap["error"], "every_minutes": snap.get("every_minutes", 30)}


@router.get("/keywords/site-pages")
def keyword_site_pages(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Every page of the project's own website (last crawl, Page Indexing, and the sitemap read now when the scan knows little), for choosing a keyword's page."""
    from ..services import growth_content as gc  # noqa: PLC0415
    from ..services import keyword_status as ks  # noqa: PLC0415
    crawled = [p for p in (gc._crawl(db, b).get("pages") or []) if p.get("status") == 200 and p.get("url")]
    return {"pages": ks.site_pages(db, b, crawled, live=True)}


@router.get("/keywords/pages")
def keyword_pages(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The website pages that use each tracked keyword (title, heading or description), from the last site crawl."""
    from ..services import keyword_status as ks  # noqa: PLC0415
    return ks.pages_for_keywords(db, b)


@router.get("/keywords/status")
def keyword_status(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Every tracked keyword in one view: position now, impressions and clicks, where it is used, whether it is worth pushing, and what to do next."""
    from ..services import keyword_status as ks  # noqa: PLC0415
    return ks.status(db, b)


@router.post("/keywords/{keyword_id}/geo-prompt", status_code=201)
def keyword_to_geo_prompt(keyword_id: int, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Turn a saved keyword into a customer question that the AI-search (GEO/AEO) tracker asks the AI engines."""
    from ..services import keyword_ai  # noqa: PLC0415
    k = db.get(Keyword, keyword_id)
    if not k or k.business_id != b.id:
        raise HTTPException(404, "Keyword not found")
    q = keyword_ai.polished_question(k.keyword)
    exists = db.scalar(select(GeoPrompt).where(GeoPrompt.business_id == b.id, GeoPrompt.prompt == q))
    if not exists:
        db.add(GeoPrompt(business_id=b.id, prompt=q))
        if "geo" not in (k.uses or []):
            k.uses = [*(k.uses or []), "geo"]
        db.commit()
    return {"prompt": q, "added": not exists}


@router.get("/keywords/progress")
def keyword_progress(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The four-step keyword path (find, save, group, track) and the next thing to do."""
    from ..services import keywords as kwsvc  # noqa: PLC0415
    return kwsvc.progress(db, b)


@router.post("/keywords", status_code=201)
def add_keywords(body: list[KeywordIn], b: Business = Depends(get_business), db: Session = Depends(get_db)):
    added, existing, updated = 0, [], 0
    from ..services import keyword_workspace as kws  # noqa: PLC0415
    batch: dict[str, Keyword] = {}  # keywords already handled in this request: the same keyword twice (two competitors rank for it) is one record, and the session does not autoflush
    for k in body:
        text = " ".join(k.keyword.lower().split())
        row_ = batch.get(text) or db.scalar(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword == text))
        if not row_:
            row_ = Keyword(business_id=b.id, keyword=text)
            added += 1
        else:
            if text not in existing and text not in batch:
                existing.append(text)  # it was saved before this request
            if k.source:  # already saved: the new place it was found is added, nothing is duplicated
                updated += 1 if kws.merge_sources(row_, [{"kind": k.source.get("kind"), "label": k.source.get("label"), "detail": k.source.get("detail") or k.source.get("from")}], [k.source.get("competitor")] if k.source.get("competitor") else []) else 0
        for f, v in k.model_dump(exclude={"keyword"}).items():
            if v is not None and not (f == "source" and row_.source):  # the first place a keyword was found is kept
                setattr(row_, f, v)
        row_.intent = row_.intent or intent_of(text)
        db.add(row_)
        batch[text] = row_
    db.flush()
    note = keyword_metrics.fill([r for r in (db.scalar(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword == " ".join(k.keyword.lower().split()))) for k in body) if r], market.serp_country(b))
    from ..services import keyword_workspace  # noqa: PLC0415
    keyword_workspace.mirror(db, b, [r for r in (db.scalar(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword == " ".join(k.keyword.lower().split()))) for k in body) if r])
    db.commit()
    return {"added": added, "total": len(body), "existing": existing, "updated": updated, "metrics_note": note}


@router.patch("/keywords/{keyword_id}")
def update_keyword(keyword_id: int, body: KeywordIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    k = db.get(Keyword, keyword_id)
    if not k or k.business_id != b.id:
        raise HTTPException(404, "Keyword not found")
    for f, v in body.model_dump(exclude={"keyword"}, exclude_unset=True).items():
        setattr(k, f, v)
    if k.role == "primary" and k.target_url:  # one primary keyword per page: the one that held it before becomes secondary
        from urllib.parse import urlsplit  # noqa: PLC0415
        path = lambda u: (urlsplit(u or "").path or "/").rstrip("/") or "/"  # noqa: E731
        for other in db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.id != k.id, Keyword.role == "primary", Keyword.tracked.is_(True))):
            if other.target_url and path(other.target_url) == path(k.target_url):
                other.role = "secondary"
    db.commit()
    return row(k)


@router.delete("/keywords/{keyword_id}", status_code=204)
def delete_keyword(keyword_id: int, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    k = db.get(Keyword, keyword_id)
    if k and k.business_id == b.id:
        db.delete(k)
        db.commit()


@router.post("/keywords/ideas")
def keyword_ideas(body: KeywordIdeasIn, b: Business = Depends(get_business)):
    prov = providers.keyword_provider()
    try:
        ideas = prov.ideas(body.seed, body.location or ", ".join(x for x in [b.area, b.city] if x), b)
    except Exception as exc:  # Google Ads refused or is unreachable: say so rather than return invented numbers
        raise HTTPException(502, f"Google Ads Keyword Planner did not answer: {str(exc)[:200]}") from exc
    return {"data_source": prov.source, "ideas": ideas}


@router.get("/keywords/context")
def keyword_context(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """What keyword discovery starts from: category and services, area and nearby localities, the website's topics."""
    return keywords.context(db, b)


@router.post("/keywords/discover")
def discover_keywords(body: KeywordDiscoverIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Real searches from Google Autocomplete for the seeds and areas, grouped, scored and checked against the website."""
    return keywords.discover(db, b, body.seeds, body.areas)


@router.post("/keywords/cluster")
def cluster_keywords(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    found = list(db.scalars(select(Keyword).where(Keyword.business_id == b.id).limit(300)))
    if not found:
        return {"updated": 0}
    if not ai.is_configured():
        raise HTTPException(503, "AI is not set up on the SEO platform.")
    release_connection(db)  # the keywords are read: no connection is held while the AI groups them
    out = ai.complete_json("You group search keywords into topic clusters (one page per cluster). Return JSON only.",
                           "Group these into clusters with short names (2-4 words). Return {\"items\":[{\"id\":number,\"cluster\":string}]}\n\n" + "\n".join(f"#{k.id} {k.keyword}" for k in found),
                           temperature=0.2, max_tokens=3000)
    by_id = {k.id: k for k in found}
    n = 0
    for it in out.get("items", []):
        k = by_id.get(int(it.get("id", 0)))
        if k and it.get("cluster"):
            k.cluster = str(it["cluster"])[:160]
            n += 1
    db.commit()
    return {"updated": n}


# Rank grid
def _scan(db: Session, business_id: int, keyword: str, size: int, radius: float) -> None:
    b = db.get(Business, business_id)
    prov = providers.rank_provider()
    release_connection(db)  # the project is read: no connection is held while the grid of Google searches runs
    out = prov.scan_grid(b, keyword, size, radius)
    found = [p["rank"] for p in out["points"] if p["rank"]]
    db.add(RankScan(business_id=b.id, keyword=keyword, grid_size=out.get("grid_size", size), radius_km=radius, points=out["points"], competitors=out["competitors"],
                    avg_rank=round(mean(found), 1) if found else None, top3=sum(1 for r in found if r <= 3), found=len(found), data_source=prov.source))
    db.commit()


@router.post("/rank-scans", status_code=202)
def rank_scan(body: RankScanIn, tasks: BackgroundTasks, b: Business = Depends(get_business)):
    providers.rank_provider()  # no live Google results key: 503 data_unavailable now, not a scan that fails in the background
    tasks.add_task(durable(_scan, b.id, body.keyword, body.grid_size, body.radius_km))
    return {"queued": True, "points": body.grid_size ** 2}


@router.get("/rank-scans")
def list_scans(keyword: str | None = None, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    q = select(RankScan).where(RankScan.business_id == b.id)
    if keyword:
        q = q.where(RankScan.keyword == keyword)
    return rows(db.scalars(q.order_by(RankScan.created_at.desc()).limit(50)))


# GEO / AEO
@router.get("/geo")
def geo_overview(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    prompts = rows(db.scalars(select(GeoPrompt).where(GeoPrompt.business_id == b.id)))
    latest = {}
    for g in db.scalars(select(GeoResult).where(GeoResult.business_id == b.id).order_by(GeoResult.created_at.desc()).limit(2000)):
        latest.setdefault((g.prompt_id, g.engine), row(g))
    own = re.sub(r"^https?://(www\.)?", "", b.website or "").split("/")[0].lower()
    weeks: dict = {}
    for g in db.scalars(select(GeoResult).where(GeoResult.business_id == b.id).order_by(GeoResult.created_at).limit(5000)):
        day = g.created_at.date()
        w = weeks.setdefault(day - timedelta(days=day.weekday()), {"m": 0, "n": 0, "eng": {}, "cites": 0})
        w["m"] += 1 if g.mentioned else 0
        w["n"] += 1
        pe = w["eng"].setdefault(g.engine, [0, 0])
        pe[0] += 1 if g.mentioned else 0
        pe[1] += 1
        for u in g.cited_urls or []:
            h = re.sub(r"^https?://(www\.)?", "", u).split("/")[0].lower()
            if own and (h == own or h.endswith("." + own)):
                w["cites"] += 1
    history = [{"week": k.isoformat(), "share": round(v["m"] / v["n"] * 100), "checks": v["n"], "mentions": v["m"], "citations": v["cites"],
                "per_engine": {e: round(x[0] / x[1] * 100) for e, x in v["eng"].items()}} for k, v in sorted(weeks.items())]
    return {"share_of_voice": geo.share_of_voice(db, b), "prompts": prompts, "results": list(latest.values()), "engines": geo.engine_status(), "history": history}


@router.post("/geo/prompts", status_code=201)
def add_prompt(body: GeoPromptIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    p = GeoPrompt(business_id=b.id, prompt=body.prompt.strip())
    db.add(p)
    db.commit()
    return row(p)


@router.delete("/geo/prompts/{prompt_id}", status_code=204)
def delete_prompt(prompt_id: int, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    p = db.get(GeoPrompt, prompt_id)
    if p and p.business_id == b.id:
        db.delete(p)
        db.commit()


def _geo_job(db: Session, business_id: int) -> None:
    geo.run_prompts(db, db.get(Business, business_id))


@router.post("/geo/run", status_code=202)
def geo_run(tasks: BackgroundTasks, b: Business = Depends(get_business)):
    geo.require_engines()  # no AI engine key: 503 data_unavailable now, not a run that stores nothing
    tasks.add_task(durable(_geo_job, b.id))
    return {"queued": True}


@router.post("/geo/engines/{engine}/test")
def geo_engine_test(engine: str, b: Business = Depends(get_business)):
    return geo.test_engine(engine)


# Backlinks & citations (latest audit results)
@router.get("/backlinks")
def backlinks(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    a = audits.latest(db, b).get("backlinks")
    return row(a) if a else {"result": None, "note": "Run the backlinks audit first"}


@router.get("/citations")
def citations(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    a = audits.latest(db, b).get("citations")
    return row(a) if a else {"result": None, "note": "Run the citations audit first"}
