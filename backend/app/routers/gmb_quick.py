"""GET /gmb-quick/search?q=   POST /gmb-quick/audit {place_id}: audit any Google Business Profile from public data. Nothing is saved."""
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from sqlalchemy.orm import Session

from ..db import get_db
from ..auth import User, current_user
from ..services import gmb_quick

router = APIRouter(prefix="/gmb-quick", tags=["gmb-quick"])


@router.get("/search")
def search(q: str = Query(min_length=3, max_length=160), user: User = Depends(current_user)):
    try:
        return {"results": gmb_quick.search(q)}
    except gmb_quick.QuickError as exc:
        raise HTTPException(502, str(exc)) from exc


class AuditIn(BaseModel):
    place_id: str = Field(min_length=5, max_length=200)


@router.post("/audit")
def audit(body: AuditIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    try:
        return gmb_quick.audit(body.place_id, db, user)
    except gmb_quick.QuickError as exc:
        raise HTTPException(502, str(exc)) from exc
