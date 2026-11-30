"""POST /businesses/{id}/audit/screenshot {url}: a screenshot of one page of the project's own website, for the audit report's "where to change it"."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..auth import User, current_user
from ..deps import get_business
from ..models import Business
from ..services import page_shot, ratelimit
from ..backlinks.renderer import RenderError

router = APIRouter(prefix="/businesses/{business_id}/audit", tags=["audit"])
_hits = ratelimit.Hits("audit_shot")


class ShotIn(BaseModel):
    url: str = Field(min_length=3, max_length=2048)
    mobile: bool = False


@router.post("/screenshot")
def screenshot(body: ShotIn, b: Business = Depends(get_business), user: User = Depends(current_user)):
    if not page_shot.same_site(body.url, b.website or ""):
        raise HTTPException(400, "Screenshots are only taken of pages on this project's own website.")
    if not _hits.hit(str(user.id), 40, 3600):
        raise HTTPException(429, "You can take 40 screenshots per hour. Try again later.")
    try:
        return {"url": body.url, "image": page_shot.capture_b64(body.url, body.mobile)}
    except RenderError as e:
        raise HTTPException(422, str(e))
