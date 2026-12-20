"""Social networks for the project: connect an account, write drafts, approve, publish.

GET    /businesses/{id}/social                         accounts (no tokens), posts, how to connect each network
PUT    /businesses/{id}/social/accounts/{network}      {token, external_id?}   checks the token with the network, then keeps it encrypted
DELETE /businesses/{id}/social/accounts/{network}
POST   /businesses/{id}/social/posts/draft             {networks, topic?, link?}   AI drafts, one per network (nothing is posted)
PATCH  /businesses/{id}/social/posts/{pid}             {text?, link?, image_url?}  edit a draft
POST   /businesses/{id}/social/posts/{pid}/approve     {at?, now?}   approve ONE post for a time (or now)
POST   /businesses/{id}/social/posts/{pid}/reject | retry
"""
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db
from ..deps import get_business
from ..models import Business, SocialAccount, SocialPost
from ..services import social
from ..services.activity import log

router = APIRouter(prefix="/businesses/{business_id}/social", tags=["social"])


class AccountIn(BaseModel):
    token: str = Field(min_length=10, max_length=4000)
    external_id: str | None = Field(default=None, max_length=120)


class DraftIn(BaseModel):
    networks: list[str] = Field(min_length=1, max_length=4)
    topic: str | None = Field(default=None, max_length=300)
    link: str | None = Field(default=None, max_length=1000)


class PatchIn(BaseModel):
    text: str | None = Field(default=None, max_length=63206)
    link: str | None = Field(default=None, max_length=1000)
    image_url: str | None = Field(default=None, max_length=1000)


class ApproveIn(BaseModel):
    at: datetime | None = None
    now: bool = False


def _post(db: Session, b: Business, pid: int) -> SocialPost:
    p = db.get(SocialPost, pid)
    if p is None or p.business_id != b.id:
        raise HTTPException(404, "Post not found")
    return p


@router.get("")
def overview(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict[str, Any]:
    accts = {a.network: a for a in db.scalars(select(SocialAccount).where(SocialAccount.business_id == b.id))}
    posts = db.scalars(select(SocialPost).where(SocialPost.business_id == b.id).order_by(SocialPost.id.desc()).limit(60)).all()
    return {"networks": [{"key": k, "label": v["label"], "id_label": v["id_label"], "how": v["how"], "needs_image": v["needs_image"], "limit": social.LIMITS[k],
                          "account": ({"label": accts[k].label, "external_id": accts[k].external_id, "status": accts[k].status, "error": accts[k].last_error} if k in accts else None)}
                         for k, v in social.NETWORKS.items()], "posts": [social.public(p) for p in posts]}


@router.put("/accounts/{network}")
def connect(network: str, body: AccountIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    try:
        a = social.connect(db, b, network, body.token, body.external_id)
    except social.SocialError as exc:
        raise HTTPException(400, f"The network did not accept it: {exc}") from exc
    log(db, user.name, "social_connect", b.id, network=network)
    db.commit()
    return {"label": a.label, "status": a.status}


@router.delete("/accounts/{network}")
def disconnect(network: str, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    a = db.scalar(select(SocialAccount).where(SocialAccount.business_id == b.id, SocialAccount.network == network))
    if a is not None:
        db.delete(a)
        log(db, user.name, "social_disconnect", b.id, network=network)
        db.commit()
    return {"ok": True}


@router.post("/posts/draft")
def make_drafts(body: DraftIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    try:
        made = social.draft(db, b, body.networks, body.topic, body.link)
    except social.SocialError as exc:
        raise HTTPException(503, str(exc)) from exc
    return {"posts": [social.public(p) for p in made]}


@router.patch("/posts/{pid}")
def edit(pid: int, body: PatchIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    p = _post(db, b, pid)
    if p.status not in ("draft", "scheduled", "failed"):
        raise HTTPException(400, "A published post cannot be edited.")
    for k in ("text", "link", "image_url"):
        v = getattr(body, k)
        if v is not None:
            setattr(p, k, v.strip() or None)
    if p.status == "scheduled":  # an edit needs a new approval
        p.status = "draft"
    db.commit()
    return social.public(p)


@router.post("/posts/{pid}/approve")
def approve(pid: int, body: ApproveIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    p = _post(db, b, pid)
    if p.status not in ("draft", "failed"):
        raise HTTPException(400, "Only a draft or a failed post can be approved.")
    if len(p.text) > social.LIMITS[p.network]:
        raise HTTPException(400, f"The text is longer than the {social.LIMITS[p.network]} characters {p.network} allows.")
    if p.network == "instagram" and not p.image_url:
        raise HTTPException(400, "An Instagram post needs a public image address: add it before approving.")
    due = datetime.now(timezone.utc) if body.now else (body.at.astimezone(timezone.utc) if body.at and body.at.tzinfo else body.at.replace(tzinfo=timezone.utc) if body.at else social.next_slot(db, b, p.network))
    p.status, p.due_at, p.decided_by, p.error = "scheduled", due, user.name, None
    log(db, user.name, "social_approve", b.id, network=p.network, post=p.id)
    db.commit()
    if body.now:
        social.publish_one(db, p)
    return social.public(p)


@router.post("/posts/{pid}/reject")
def reject(pid: int, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    p = _post(db, b, pid)
    if p.status in ("draft", "scheduled", "failed"):
        p.status, p.decided_by = "rejected", user.name
        db.commit()
    return social.public(p)
