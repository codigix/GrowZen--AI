"""SEO autopilot API: the policy per action, a run now, and what the last runs did.

GET  /businesses/{id}/seo-autopilot            settings, the action list, the last runs and the journey
PUT  /businesses/{id}/seo-autopilot            {enabled?, policy?: {action: auto|ask|never}}
POST /businesses/{id}/seo-autopilot/run        do what is due now
"""
import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db
from ..deps import get_business
from ..models import Business
from ..services import flow, seo_autopilot as sa
from ..services.activity import log

router = APIRouter(prefix="/businesses/{business_id}/seo-autopilot", tags=["seo-autopilot"])

_JOURNEY: dict[int, tuple[float, dict]] = {}
_JOURNEY_TTL = 60  # flow.evaluate() matches every tracked keyword against every crawled page (O(keywords x pages)): on a project with a few hundred of each
                   # that is seconds of CPU, so the root settings view (opened on every dashboard load) keeps it briefly instead of working it out on each request.


def _journey(db: Session, b: Business) -> dict[str, Any]:
    hit = _JOURNEY.get(b.id)
    if hit and time.monotonic() - hit[0] < _JOURNEY_TTL:
        return hit[1]
    j = flow.evaluate(db, b)
    _JOURNEY[b.id] = (time.monotonic(), j)
    return j


class SettingsIn(BaseModel):
    enabled: bool | None = None
    policy: dict[str, str] = Field(default_factory=dict)
    head_changes: str | None = None  # "auto" | "ask": canonical, share tags and structured data
    keyword_wave: str | None = None  # "next" (when the active wave is ready) | "force" (start the next wave anyway)
    preset: str | None = None  # "full": switch on and set every action to automatic
    digest_to: list[str] | None = None  # who gets the weekly review email
    blog_stage: str | None = None  # "auto" or a website stage: how many blog posts a week the agent keeps to


def _view(db: Session, b: Business) -> dict[str, Any]:
    st = sa.settings(b)
    return {**st, "actions": [{"key": k, "label": v["label"], "step": v["step"], "modes": list(v["modes"]), "live": v["live"], "why": v["why"]} for k, v in sa.ACTIONS.items()],
            "journey": _journey(db, b),
            "phases": [{"key": k, "title": t, "sub": s, "actions": a} for k, t, s, a in sa.PHASES]}


@router.get("")
def get_settings(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    return _view(db, b)


@router.get("/overview")
def get_overview(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    return sa.overview(db, b)


@router.get("/agent")
def agent_get(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    from ..services import agent_profile
    a = (b.seo_autopilot or {}).get("agent")
    return {"agent": a, "ready": agent_profile.readiness(db, b) if a else None, "allowed": (b.seo_autopilot or {}).get("allowed"), "enabled": sa.settings(b)["enabled"]}


@router.post("/agent/train")
def agent_train(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    from ..services import agent_profile
    return {"agent": agent_profile.build(db, b)}


class SetupIn(BaseModel):
    allow: bool = False  # the person's explicit yes for THIS project


@router.post("/agent/setup")
def agent_setup(body: SetupIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    from fastapi import HTTPException
    from ..services import agent_profile
    if not body.allow:
        raise HTTPException(400, "Automation starts only when you allow it for this project: confirm it on the page.")
    out = agent_profile.setup(db, b, who=user.name)
    log(db, user.name, "seo_autopilot_allowed", b.id)
    db.commit()
    return out


class GoalsIn(BaseModel):
    goals: list[str]


@router.post("/agent/goals")
def use_goals(body: GoalsIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """The owner accepts the goals the agent suggested (only values from the fixed list are stored)."""
    from ..services import agent_profile
    keep = [g for g in body.goals if g in agent_profile.GOALS][:3]
    if not keep:
        raise HTTPException(400, "Choose at least one goal from the list.")
    b.goals = keep
    log(db, user.name, "seo_autopilot_goals", b.id, goals=keep)
    db.commit()
    return {"goals": keep}


@router.get("/rankings")
def rankings(days: int = 30, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    from ..services import rank_tracker
    return rank_tracker.overview(db, b, max(7, min(days, 90)))


@router.post("/rankings/refresh")
def rankings_refresh(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    from fastapi import HTTPException
    from ..services import rank_tracker
    from ..services.google_rank import RankCheckError
    try:
        return rank_tracker.sync(db, b)
    except RankCheckError as exc:
        raise HTTPException(400, str(exc)[:300])


@router.get("/work")
def work(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The monitor board: each critical and serious problem, and whether it is fixed, being worked on, queued for the agent, or waiting for a person."""
    return sa.work_board(db, b)


@router.get("/critical")
def critical(level: str = "critical", b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The critical problems of the latest audits, grouped, each with who solves it: the agent or the person."""
    return sa.critical_report(db, b, level if level in ("critical", "serious", "warning") else "critical")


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
    if body.keyword_wave in ("next", "force"):
        from ..services import keyword_intel
        res = keyword_intel.advance_wave(db, b, force=body.keyword_wave == "force")
        if not res["ok"]:
            raise HTTPException(400, res["message"])
    sa.save_settings(db, b, body.model_dump(), who=user.name)
    log(db, user.name, "seo_autopilot_settings", b.id, enabled=body.enabled, policy=body.policy)
    db.commit()
    _JOURNEY.pop(b.id, None)
    return _view(db, b)


@router.post("/run")
def run_now(only: str | None = None, resume: bool = False, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Starts the run in the background and answers at once: watch GET /live. `only` runs a single step (a test)."""
    from fastapi import HTTPException
    if only and only not in sa.RUNNERS:
        raise HTTPException(400, "Unknown step.")
    started = sa.start_in_background(b.id, only, resume=resume)
    return {"started": started, "message": None if started else "A run is already in progress."}


@router.post("/stop")
def stop_now(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Stops the run that is going: the step in progress ends at its next progress line, the rest is not started. Nothing already done is undone; POST /run?resume=true goes on from there."""
    res = sa.request_stop(db, b, user.name)
    log(db, user.name, "seo_autopilot_stop", b.id, stopping=res["stopping"])
    db.commit()
    return res


@router.post("/skip")
def skip_step(step: str, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Skips one step of the run that is going (the others go on). A step not started yet is not started; the one running ends at its next check."""
    return sa.request_skip(db, b, step, user.name)


@router.get("/live")
def live(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    db.refresh(b)
    return {"live": sa.live_state(b), "last_run": sa.settings(b)["last_run"], "paused": sa.paused_info(b)}