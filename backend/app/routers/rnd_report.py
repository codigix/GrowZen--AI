"""GET /businesses/{id}/rnd-report: the project's R&D audit (website, market, competitors, keywords, 90-day plan) built from what the project already holds."""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import get_business
from ..models import Business
from ..services import rnd_report

router = APIRouter(prefix="/businesses/{business_id}/rnd-report", tags=["rnd-report"])


@router.get("")
def get_report(authority: bool = True, review: bool = False, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    return rnd_report.build(db, b, authority, review)
