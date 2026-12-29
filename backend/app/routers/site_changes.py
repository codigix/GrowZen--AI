"""SEO changes to the project's own website: how they can reach it, the queue, apply / check / undo.

GET  /businesses/{id}/site-changes                     how changes reach the site now, and the changes
POST /businesses/{id}/site-changes/propose  {url}      a change for the page from its saved SEO plan
POST /businesses/{id}/site-changes/{cid}/apply | verify | revert | reject
GET  /businesses/{id}/site-changes/bridge-plugin       the GrowZen SEO Bridge file for WordPress sites
"""
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db
from ..deps import get_business
from ..models import Business, PagePlan, SiteChange
from ..services import change_impact as ci
from ..services import site_changes as sc
from ..services.activity import log

router = APIRouter(prefix="/businesses/{business_id}/site-changes", tags=["site-changes"])


class ProposeIn(BaseModel):
    url: str = Field(min_length=4, max_length=1000)


class FilesIn(BaseModel):
    adapter: str
    fields: dict[str, Any] = Field(default_factory=dict)


def _get(db: Session, b: Business, cid: int) -> SiteChange:
    ch = db.get(SiteChange, cid)
    if ch is None or ch.business_id != b.id:
        raise HTTPException(404, "Change not found")
    return ch


@router.get("")
def overview(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict[str, Any]:
    rows = db.scalars(select(SiteChange).where(SiteChange.business_id == b.id).order_by(SiteChange.id.desc()).limit(60)).all()
    im = ci.impacts(db, list(rows))
    return {"capabilities": sc.capabilities(db, b), "changes": [{**sc.public(r), "impact": im.get(r.id)} for r in rows]}


@router.post("/connect-files")
def connect_files(body: FilesIn, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict[str, Any]:
    """Tests the login to the site's files, then saves it (secrets encrypted)."""
    try:
        res = sc.connect_files(db, b, body.adapter, body.fields)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {**res, "capabilities": sc.capabilities(db, b)}


@router.post("/propose")
def propose(body: ProposeIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    plan = db.scalar(select(PagePlan).where(PagePlan.business_id == b.id, PagePlan.url == body.url))
    if plan is None:
        raise HTTPException(400, "This page has no SEO plan yet: write it on the Page SEO page first.")
    if (plan.plan or {}).get("new_page"):
        raise HTTPException(400, "This is the plan for a page that does not exist on the website yet, so there is no page to change. The software does not create new pages by itself: "
                                 "add the page on the website first (its address will be the one in this plan), then this plan can be applied to it.")
    ch = sc.propose(db, b, body.url, plan.plan or {})
    return {"change": sc.public(ch) if ch else None, "note": None if ch else "The live page already says this."}


class BulkIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=100)
    action: Literal["apply", "verify", "revert", "reject"]


@router.post("/bulk")
def bulk(body: BulkIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """The same action on several changes at once. Applying goes into one commit for a site kept in a repository (one deploy), each change is then read back from its live page.
    A change that cannot take the action (wrong state) is skipped and named in `skipped`; one failing change never stops the others."""
    ids = list(dict.fromkeys(body.ids))
    rows = [ch for ch in (db.get(SiteChange, i) for i in ids) if ch is not None and ch.business_id == b.id]
    ok_states = {"apply": ("pending", "manual", "failed"), "reject": ("pending", "manual", "failed"), "verify": ("applied", "failed", "manual"), "revert": ("applied", "verified", "failed")}[body.action]
    todo = [ch for ch in rows if ch.status in ok_states]
    skipped = [{"id": ch.id, "url": ch.url, "status": ch.status} for ch in rows if ch.status not in ok_states]
    if body.action == "apply":
        sc.begin_batch(b)
        try:
            for ch in todo:
                sc.apply(db, b, ch)
        finally:
            sc.end_batch(db, b)
    else:
        for ch in todo:
            if body.action == "verify":
                sc.verify(db, ch)
            elif body.action == "revert":
                sc.revert(db, b, ch)
            else:
                ch.status, ch.note = "rejected", "Rejected."
                db.commit()
    log(db, user.name, f"site_change_bulk_{body.action}", b.id, count=len(todo))
    db.commit()
    out = [db.get(SiteChange, ch.id) for ch in todo]
    for ch in out:
        db.refresh(ch)
    if body.action == "apply":  # nobody has to press Verify: the software looks at the live pages itself until they show the change
        sc.follow_up(b.id, [ch.id for ch in out if ch.status == "applied"])
    return {"done": [sc.public(ch) for ch in out], "skipped": skipped, "summary": {s: sum(1 for ch in out if ch.status == s) for s in {ch.status for ch in out}}}


@router.post("/{cid}/apply")
def apply(cid: int, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    ch = sc.apply(db, b, _get(db, b, cid))
    log(db, user.name, "site_change_apply", b.id, url=ch.url, status=ch.status)
    db.commit()
    if ch.status == "applied":
        sc.follow_up(b.id, [ch.id])
    return sc.public(ch)


@router.post("/{cid}/verify")
def verify(cid: int, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    ch = _get(db, b, cid)
    sc.verify(db, ch)
    return sc.public(ch)


@router.post("/{cid}/revert")
def revert(cid: int, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    ch = sc.revert(db, b, _get(db, b, cid))
    log(db, user.name, "site_change_revert", b.id, url=ch.url, status=ch.status)
    db.commit()
    return sc.public(ch)


@router.post("/{cid}/reject")
def reject(cid: int, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    ch = _get(db, b, cid)
    if ch.status in ("pending", "manual", "failed"):
        ch.status, ch.note = "rejected", "Rejected."
        db.commit()
    return sc.public(ch)


@router.post("/bridge-check")
def bridge_check(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Asks the WordPress site right now whether the GrowZen SEO Bridge is uploaded and current."""
    return sc.bridge_check(db, b)


@router.get("/bridge-plugin")
def bridge_plugin(b: Business = Depends(get_business)):
    from fastapi import Response
    return Response(sc.bridge_zip(), media_type="application/zip", headers={"Content-Disposition": 'attachment; filename="growzen-seo-bridge.zip"'})
