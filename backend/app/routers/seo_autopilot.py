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


@router.put("")
def put_settings(body: SettingsIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    sa.save_settings(db, b, body.model_dump())
    log(db, user.name, "seo_autopilot_settings", b.id, enabled=body.enabled, policy=body.policy)
    db.commit()
    return _view(db, b)


@router.post("/run")
def run_now(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    out = sa.run(db, b, force=True)
    return {"run": out, **_view(db, b)}
