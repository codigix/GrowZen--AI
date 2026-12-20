"""SEO autopilot API: the policy per action, a run now, and what the last runs did.

GET  /businesses/{id}/seo-autopilot            settings, the action list, the last runs and the journey
PUT  /businesses/{id}/seo-autopilot            {enabled?, policy?: {action: auto|ask|never}}
POST /businesses/{id}/seo-autopilot/run        do what is due now
"""
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db
from ..deps import get_business
from ..models import Business
from ..services import flow, seo_autopilot as sa
from ..services.activity import log

router = APIRouter(prefix="/businesses/{business_id}/seo-autopilot", tags=["seo-autopilot"])


class SettingsIn(BaseModel):
    enabled: bool | None = None
    policy: dict[str, str] = Field(default_factory=dict)
    preset: str | None = None  # "full": switch on and set every action to automatic
    digest_to: list[str] | None = None  # who gets the weekly review email


def _view(db: Session, b: Business) -> dict[str, Any]:
    st = sa.settings(b)
    return {**st, "actions": [{"key": k, "label": v["label"], "step": v["step"], "modes": list(v["modes"]), "live": v["live"], "why": v["why"]} for k, v in sa.ACTIONS.items()],
            "journey": flow.evaluate(db, b)}


@router.get("")
def get_settings(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    return _view(db, b)


@router.get("/overview")
def get_overview(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    return sa.overview(db, b)


@router.get("/code-fixes")
def code_fixes(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    from ..services import fix_agent
    return {"items": fix_agent.plan(db, b), "undo": bool((((b.seo_autopilot or {}).get("fixes") or {}).get("_undo")))}


@router.post("/code-fixes/undo")
def code_fixes_undo(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    from fastapi import HTTPException
    from ..services import fix_agent
    try:
        return {"note": fix_agent.undo(db, b)}
    except (fix_agent.Skip, Exception) as exc:  # noqa: BLE001
        raise HTTPException(400, str(exc)[:300])


class LinkActIn(BaseModel):
    domain: str
    what: str  # send | skip


@router.post("/link-drafts")
def link_draft_act(body: LinkActIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    from fastapi import HTTPException
    from ..services import link_agent
    if body.what not in ("send", "skip"):
        raise HTTPException(400, "Choose send or skip.")
    try:
        return link_agent.act(db, b, body.domain, body.what)
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@router.put("")
def put_settings(body: SettingsIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    sa.save_settings(db, b, body.model_dump())
    log(db, user.name, "seo_autopilot_settings", b.id, enabled=body.enabled, policy=body.policy)
    db.commit()
    return _view(db, b)


@router.post("/run")
def run_now(only: str | None = None, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Starts the run in the background and answers at once: watch GET /live. `only` runs a single step (a test)."""
    from fastapi import HTTPException
    if only and only not in sa.RUNNERS:
        raise HTTPException(400, "Unknown step.")
    started = sa.start_in_background(b.id, only)
    return {"started": started, "message": None if started else "A run is already in progress."}


@router.get("/live")
def live(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    db.refresh(b)
    return {"live": sa.live_state(b), "last_run": sa.settings(b)["last_run"]}