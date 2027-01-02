"""The customers who are asked for a Google review, and what came of it (services/review_requests.py).

GET     /businesses/{id}/review-requests                          whom to ask today, the settings, the counts and the results
POST    /businesses/{id}/review-requests/read                     {text}  what a pasted list holds, before anything is saved
GET     /businesses/{id}/review-requests/customers                ?show=all|waiting|asked|reviewed|out&q=&limit=&offset=
POST    /businesses/{id}/review-requests/customers                {people, consent}  put customers on the list
PATCH   /businesses/{id}/review-requests/customers/{cid}          correct one
DELETE  /businesses/{id}/review-requests/customers/{cid}          take one off the list
POST    /businesses/{id}/review-requests/customers/{cid}/{what}   what a person did or found out: asked, reminded, undo, wrote, not_wrote, unreachable, stop, not_stop
PUT     /businesses/{id}/review-requests/settings                 {on?, days?, text?, again?}

WhatsApp messages are sent by a person, in WhatsApp: nothing here sends one. Only counts go to the activity log, never a name or a number."""
from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db
from ..deps import get_business
from ..models import Business, ReviewCustomer
from ..services import review_requests as rr
from ..services.activity import log

router = APIRouter(prefix="/businesses/{business_id}/review-requests", tags=["reviews"])


class TextIn(BaseModel):
    text: str = Field(max_length=120_000)


class Person(BaseModel):
    name: str | None = Field(default=None, max_length=300)
    phone: str | None = Field(default=None, max_length=60)
    email: str | None = Field(default=None, max_length=300)
    note: str | None = Field(default=None, max_length=500)
    served_on: date | None = None


class PeopleIn(BaseModel):
    people: list[Person] = Field(min_length=1, max_length=rr.MAX_ROWS)
    consent: bool = False


class SettingsIn(BaseModel):
    on: bool | None = None
    days: int | None = Field(default=None, ge=0, le=30)
    text: str | None = Field(default=None, max_length=600)
    again: str | None = Field(default=None, max_length=600)


def _customer(cid: int, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> ReviewCustomer:
    r = db.get(ReviewCustomer, cid)
    if r is None or r.business_id != b.id:
        raise HTTPException(404, "This customer is not on the list any more.")
    return r


@router.get("")
def overview(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict[str, Any]:
    return rr.view(db, b)


@router.post("/read")
def read(body: TextIn, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict[str, Any]:
    return rr.read(db, b, body.text)


@router.get("/customers")
def customers(show: Literal["all", "waiting", "asked", "reviewed", "out"] = "all", q: str = Query(default="", max_length=120), limit: int = Query(default=25, ge=1, le=200), offset: int = Query(default=0, ge=0),
              b: Business = Depends(get_business), db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return rr.customers(db, b, show, q, limit, offset)


@router.post("/customers", status_code=201)
def add(body: PeopleIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    if not body.consent:
        raise HTTPException(422, "Confirm that these customers agreed to get a message from you.")
    try:
        out = rr.add(db, b, [p.model_dump() for p in body.people], user.name)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    if out["added"]:
        log(db, user.name, "review_customers_added", b.id, added=out["added"], skipped=len(out["skipped"]))
        db.commit()
    return {**out, "view": rr.view(db, b)}


@router.patch("/customers/{cid}")
def edit(body: Person, r: ReviewCustomer = Depends(_customer), b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict[str, Any]:
    try:
        rr.edit(db, b, r, body.model_dump(exclude_unset=True))
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"row": rr.one(b, r), "view": rr.view(db, b)}


@router.delete("/customers/{cid}")
def remove(r: ReviewCustomer = Depends(_customer), b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict[str, Any]:
    if r.status == "stopped":
        raise HTTPException(409, "They stay on the list, so that nobody asks them again.")
    db.delete(r)
    db.commit()
    return {"view": rr.view(db, b)}


@router.post("/customers/{cid}/{what}")
def act(what: Literal["asked", "reminded", "undo", "wrote", "not_wrote", "unreachable", "stop", "not_stop"], r: ReviewCustomer = Depends(_customer), b: Business = Depends(get_business),
        db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    try:
        rr.act(db, b, r, what, user.name)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    return {"row": rr.one(b, r), "view": rr.view(db, b)}


@router.put("/settings")
def save(body: SettingsIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    try:
        rr.save_settings(b, body.on, body.days, body.text, body.again)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    log(db, user.name, "review_requests_changed", b.id, **({"on": body.on} if body.on is not None else {}))
    db.commit()
    return rr.view(db, b)
