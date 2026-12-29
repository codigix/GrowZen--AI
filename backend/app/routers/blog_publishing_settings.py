"""GET /blog-publishing: every project of the user with how its blog posts are published (services/blog_publishing_settings.py)."""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db
from ..deps import my_business_ids
from ..models import Business
from ..services import blog_publishing_settings as bps

router = APIRouter(prefix="/blog-publishing", tags=["blog-publishing"])


@router.get("")
def overview(db: Session = Depends(get_db), user: User = Depends(current_user)):
    ids = my_business_ids(db, user)
    q = select(Business).order_by(Business.name)
    if ids is not None:
        q = q.where(Business.id.in_(ids))
    return {"projects": bps.rows(db, list(db.scalars(q)))}
