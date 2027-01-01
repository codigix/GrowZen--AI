"""Photos the profile is missing (services/photo_requests.py).

Signed-in side:  GET   /businesses/{id}/photo-requests            what is missing, the phone link and the message to send it with
                 POST  /businesses/{id}/photo-requests/link       a new link: every older one stops working
                 GET   /businesses/{id}/photo-requests/website    {page?}  the pictures on the business's own website
                 POST  /businesses/{id}/photo-requests/website    {category, pictures: [{url, name}]}  puts the chosen ones in the approval queue
Public side:     GET   /public/photos/{token}                     what the phone page shows
                 POST  /public/photos/{token}                     {category, data}  one photo, into the approval queue

The public side needs no sign-in: it tells only the business's name, logo and which types are missing, and takes only photos. Nothing here sends anything to Google."""
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db
from ..deps import get_business
from ..models import Business
from ..services import autopilot as ap, growth_plan, photo_requests as service
from ..services.activity import log

router = APIRouter(prefix="/businesses/{business_id}/photo-requests", tags=["photo-requests"])
public_router = APIRouter(prefix="/public/photos", tags=["public-photos"])
_reads = growth_plan.RateLimit(20, name="photo_website")  # each one opens the website in Chrome
_uploads = growth_plan.RateLimit(60, name="photo_phone")  # for one project in an hour, whoever holds its link
DEAD = "This link does not work any more. Ask for a new one."


@router.get("")
def overview(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    miss = service.missing(db, b)
    url = service.link(b)
    return {"types": service.coverage(db, b), "missing": miss, "link": url, "message": service.message(b, miss, url), "days": service.LINK_DAYS, "anywhere": service.works_anywhere(url), "website": b.website}


@router.post("/link")
def new_link(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    service.new_link(db, b)
    log(db, user.name, "photo_link_renewed", b.id)
    db.commit()
    return overview(b, db)


@router.get("/website")
def website(page: str | None = Query(None, max_length=500), b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    if not _reads.hit(user.id):
        raise HTTPException(429, "The website has been read many times this hour. Try again later.")
    try:
        return service.website_pictures(db, b, page)
    except ap.AutopilotError as exc:
        raise HTTPException(409, str(exc)) from exc


class Picture(BaseModel):
    url: str = Field(max_length=2000)
    name: str = Field(default="", max_length=200)


class PicturesIn(BaseModel):
    category: str = Field(default="PRODUCT", max_length=20)
    pictures: list[Picture] = Field(min_length=1, max_length=6)


@router.post("/website", status_code=201)
def add_from_website(body: PicturesIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    try:
        out = service.add_from_website(db, b, body.category, [p.model_dump() for p in body.pictures])
    except ap.AutopilotError as exc:
        raise HTTPException(409, str(exc)) from exc
    log(db, user.name, "autopilot_photos_queued", b.id, count=len(out["added"]))
    db.commit()
    return out


# ------------------------------------------------------------------------------------------------------------------- the phone page (no sign-in)
def _who(db: Session, token: str) -> Business:
    b = service.business_for(db, token)
    if b is None:
        raise HTTPException(404, DEAD)
    return b


def _page(db: Session, b: Business) -> dict:
    return {"name": b.name, "logo": b.logo, "types": service.coverage(db, b), "room": max(0, ap.MAX_PENDING_PHOTOS - ap._count_pending(db, b, "gbp_photo"))}


@public_router.get("/{token}")
def phone_page(token: str, db: Session = Depends(get_db)):
    return _page(db, _who(db, token))


class PhoneIn(BaseModel):
    category: str = Field(max_length=20)
    data: str = Field(max_length=21_000_000)  # about 15 MB of picture; the page makes it much smaller before sending


@public_router.post("/{token}", status_code=201)
def phone_photo(token: str, body: PhoneIn, db: Session = Depends(get_db)):
    b = _who(db, token)
    if not _uploads.hit(b.id):
        raise HTTPException(429, "Too many photos in one hour. Try again later.")
    try:
        service.add_from_phone(db, b, body.category, body.data)
    except ap.AutopilotError as exc:
        raise HTTPException(409, str(exc)) from exc
    return _page(db, b)
