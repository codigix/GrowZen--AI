"""GET /public/growth: bevisibe's own totals for the landing page (no sign-in; totals only, see services/public_growth.py)."""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..db import get_db
from ..services import public_growth

router = APIRouter(tags=["public"])


@router.get("/public/growth")
def growth(db: Session = Depends(get_db)):
    return public_growth.get(db)
