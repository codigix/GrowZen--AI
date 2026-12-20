"""The operator's weekly review across the projects this user may open.

GET  /review                       one row per project: journey, what was done, what waits, what failed, what moved
POST /businesses/{id}/review/email  send this project's weekly summary to the signed-in user
"""
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db
from ..deps import get_business, only_mine
from ..models import Business
from ..services import weekly_review as wr
from ..services.notify import send_email

router = APIRouter(tags=["review"])


@router.get("/review")
def review(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    rows = []
    for b in db.scalars(only_mine(select(Business).where(Business.status != "paused").order_by(Business.name), user)):
        try:
            rows.append(wr.project(db, b))
        except Exception as exc:  # noqa: BLE001 -- one project that cannot be read never hides the others
            db.rollback()
            rows.append({"id": b.id, "name": b.name, "error": str(exc)[:160]})
    rows.sort(key=lambda r: (-len(r.get("problems") or []), -(r.get("waiting_total") or 0)))
    return {"projects": rows}


@router.post("/businesses/{business_id}/review/email")
def email_me(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    if not user.email:
        raise HTTPException(400, "Your account has no email address.")
    subject, body = wr.digest_text(wr.project(db, b))
    if not send_email(user.email, subject, body):
        raise HTTPException(503, "Email is not set up on the server, or it could not be sent.")
    return {"sent_to": user.email}
