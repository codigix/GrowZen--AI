"""Keyword mapping and the competitors' top pages."""
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db
from ..deps import get_business
from ..models import Business
from ..services import competitor_pages, dev_brief, keyword_mapping, keyword_placement, page_meta
from ..services.activity import log

router = APIRouter(prefix="/businesses/{business_id}", tags=["keyword-mapping"])


@router.get("/keyword-mapping")
def get_mapping(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    return keyword_mapping.plan(db, b)


class AssignIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=500)
    target_url: str | None = Field(default=None, max_length=500)
    role: str | None = None  # primary | secondary
    status: str | None = None  # mapped | not_mapped | optimization | new_page | completed


@router.post("/keyword-mapping/assign")
def assign_mapping(body: AssignIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Map keywords by hand, many at once: a page, main or supporting, and a status. Returns the new plan."""
    try:
        out = keyword_mapping.assign(db, b, body.ids, body.target_url, body.role, body.status)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    log(db, user.name, "keyword_mapping_assigned", b.id, keywords=out["updated"])
    db.commit()
    return out | keyword_mapping.plan(db, b)


@router.post("/keyword-mapping/apply")
def apply_mapping(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    out = keyword_mapping.apply(db, b)
    log(db, user.name, "keyword_mapping_saved", b.id, mapped=out["mapped"])
    db.commit()
    return out | keyword_mapping.plan(db, b)


@router.get("/competitor-pages")
def get_competitor_pages(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    return competitor_pages.report(db, b)


@router.post("/page-meta")
def write_page_meta(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """A title, description, heading and canonical address for every page of the site (current beside proposed), from the page's address, its main keyword and the profile."""
    out = page_meta.build(db, b)
    if not out["crawled"]:
        raise HTTPException(409, "The website has not been scanned yet: run the Website Audit first.")
    return out


class MetaRow(BaseModel):
    path: str = Field(max_length=300)
    title: str = Field(max_length=200)
    description: str = Field(max_length=400)
    h1: str = Field(default="", max_length=200)
    canonical: str = Field(default="", max_length=500)


class MetaFiles(BaseModel):
    pages: list[MetaRow] = Field(min_length=1, max_length=300)


@router.post("/page-meta/files")
def page_meta_files(body: MetaFiles, b: Business = Depends(get_business)):
    """The (edited) metadata as seo-meta.json and the React component that applies it."""
    return page_meta.files([r.model_dump() for r in body.pages])


class PreparedIn(BaseModel):
    keyword: str = Field(min_length=2, max_length=120)
    purpose: str = Field(min_length=2, max_length=20)


@router.post("/keyword-placement/prepare")
def keyword_placement_prepare(body: PreparedIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The exact text to use a keyword for one purpose (FAQ, meta data, a new page, a blog post, a Google post, the Google profile), written from the business's own facts."""
    from ..services import keyword_placement  # noqa: PLC0415
    return keyword_placement.prepared(db, b, body.keyword, body.purpose)


@router.get("/keyword-placement")
def keyword_placement_overview(ids: str = "", b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Every picked keyword (or only those in `ids`, comma separated): the pages that already use it and where, the page it is meant for, other pages that fit it, and what to use it for (from the last site crawl)."""
    chosen = [int(x) for x in ids.split(",") if x.strip().isdigit()][:200]
    return keyword_placement.by_keyword(db, b, chosen or None)


class PlacementIn(BaseModel):
    url: str = Field(min_length=1, max_length=1000)
    focus: str | None = Field(default=None, max_length=200)


@router.post("/keyword-placement/page")
def keyword_placement_page(body: PlacementIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """One page of the site read live: what it says, which picked keywords it uses and where, and exactly where to add the missing ones (with a line to paste)."""
    try:
        return keyword_placement.page_detail(db, b, body.url, body.focus)
    except keyword_placement.PlacementError as exc:
        raise HTTPException(422, str(exc)) from exc


class BriefIn(BaseModel):
    format: str = Field(default="pdf", pattern="^(pdf|md)$")
    page: str | None = Field(default=None, max_length=1000)
    focus: str | None = Field(default=None, max_length=200)  # the keyword the page overview was opened for


@router.post("/keyword-mapping/dev-brief")
def developer_brief(body: BriefIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """A document for the developer: for each page with keywords mapped to it, what to replace or add (where, what is there now, what to change it to), the keywords that still need a page, and what to check
    afterwards. PDF to send, Markdown to paste into a ticket. Pass `page` for one page only."""
    try:
        data = dev_brief.collect(db, b, body.page, body.focus)
    except keyword_placement.PlacementError as exc:
        raise HTTPException(422, str(exc)) from exc
    if not data["pages"]:
        raise HTTPException(409, "No keyword is mapped to a page yet. Map the keywords first (My Keywords > Map).")
    log(db, user.name, "dev_brief_made", b.id, pages=data["totals"]["pages"], changes=data["totals"]["changes"])
    db.commit()
    if body.format == "md":
        return Response(dev_brief.render_md(data).encode("utf-8"), media_type="text/markdown; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{dev_brief.filename(b, "md", body.page)}"'})
    return Response(dev_brief.render_pdf(data), media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="{dev_brief.filename(b, "pdf", body.page)}"'})


class IntelRunIn(BaseModel):
    discover: bool = False  # also look for new keywords (the weekly autopilot job does this)
    force: bool = False     # evaluate again even if nothing changed


@router.post("/keyword-intel/new-page-plans")
def keyword_intel_new_page_plans(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Saves the evaluation's new-page proposals as draft page plans (only when a person asks). A plan is not a page: nothing is created on the website."""
    from ..services import keyword_intel
    return {"saved": keyword_intel.save_new_page_plans(db, b)}


@router.get("/keyword-intel")
def keyword_intel_state(b: Business = Depends(get_business)):
    """Latest keyword evaluation: groups, main keywords, page decisions, cannibalization and signals."""
    from ..services import keyword_intel
    return {"weights": keyword_intel.weights_of(b), **((b.seo_autopilot or {}).get("keyword_intel") or {})}


class WaveIn(BaseModel):
    size: int | None = None  # primary keywords per wave (3 to 30)
    advance: bool = False  # start the next wave
    force: bool = False  # even though the active wave is not ready


@router.get("/keyword-intel/plan")
def keyword_plan(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The keyword plan in waves: the primary keywords (one per page) with their secondary keywords, the active wave, and whether the next one may start."""
    from ..services import keyword_intel
    plan = keyword_intel.wave_plan(db, b)
    return {**plan, "progress": keyword_intel.wave_progress(db, b, plan)}


@router.post("/keyword-intel/plan")
def keyword_plan_change(body: WaveIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    from ..services import keyword_intel
    if body.size is not None:
        keyword_intel.set_wave_size(db, b, body.size)
    out = keyword_intel.advance_wave(db, b, body.force) if body.advance else {"ok": True}
    plan = keyword_intel.wave_plan(db, b)
    return {**out, **plan, "progress": keyword_intel.wave_progress(db, b, plan)}


@router.post("/keyword-intel/run")
def keyword_intel_run(body: IntelRunIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """The manual flow runs the very same evaluation as the autopilot."""
    from ..services import keyword_intel
    out = keyword_intel.run(db, b, discover=body.discover, force=body.force, trigger="manual")
    return out
