"""GET /businesses/{id}/sector-plan/{sector}: the growth plan of one sector (blogs, traffic, sxo, aipr, chatgpt, ads, social), from the project's own stored data."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import get_business
from ..models import Business
from ..services import sector_plan

router = APIRouter(prefix="/businesses/{business_id}/sector-plan", tags=["growth"])


@router.get("/{sector}")
def get_sector_plan(sector: str, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    try:
        return sector_plan.plan(db, b, sector)
    except ValueError as exc:
        raise HTTPException(404, str(exc)) from exc
