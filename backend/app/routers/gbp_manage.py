"""Everything editable on a client's Google Business Profile, written to Google from here: categories, address,
attributes, photos, live posts and review replies. Profile text, hours and services go through PATCH /businesses/{id}."""
import base64
from datetime import date, timedelta
from typing import Any

import hashlib

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import access
from ..auth import User, current_user
from ..db import get_db
from ..deps import get_business
from ..models import AgentTask, Business, InsightDay, Post, Review
from ..schemas import POST_CTA_TYPES, check_post_dates, clean_url
from ..serialize import row
from ..services import agent, gbp, google_changes, preflight
from ..services.activity import log

router = APIRouter(prefix="/businesses/{business_id}/gbp", tags=["gbp-manage"])

MEDIA_CATEGORIES = {"COVER", "PROFILE", "LOGO", "EXTERIOR", "INTERIOR", "PRODUCT", "AT_WORK", "FOOD_AND_DRINK", "MENU", "COMMON_AREA", "ROOMS", "TEAMS", "ADDITIONAL"}


def _client(b: Business) -> gbp.GbpClient:
    if not (b.connection and b.gbp_account and b.gbp_location):
        raise HTTPException(409, "This client is not linked to a Google Business Profile yet. Connect the Google account first.")
    return gbp.GbpClient(b.connection)


def _google(fn, *a, **kw):
    try:
        return fn(*a, **kw)
    except gbp.GbpError as exc:
        raise HTTPException(502, f"Google did not accept this: {exc}") from exc


def _drop_from_snapshot(b: Business, part: str, item_id: str) -> None:
    """The page reads the last synced copy of the profile; take a deleted photo or post out of it so the list is right at once."""
    status = dict(b.gbp_status or {})
    live = dict(status.get("live") or {})
    if part in live:
        live[part] = [x for x in live[part] if x.get("id") != item_id]
        status["live"] = live
        b.gbp_status = status


def _refresh(b: Business, client: gbp.GbpClient) -> None:
    """Bring the saved copy in line with what Google now holds."""
    loc = _google(client.location, b.gbp_location)
    for k, v in gbp.location_to_fields(loc).items():
        if k not in ("gbp_status", "gbp_account", "gbp_location") and v not in (None, "", [], {}):
            setattr(b, k, v)


@router.post("/changes-check")
def changes_check(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Ask Google now whether it has finished reviewing the edits that are waiting (the scheduler also asks every 10 minutes)."""
    _client(b)
    result = google_changes.check(db, b, force=True)
    return {"result": result, "waiting": bool(b.google_watch)}


class RulesIn(BaseModel):
    name: str | None = None
    description: str | None = None
    phone: str | None = None
    additional_phones: list[str] | None = None
    website: str | None = None
    booking_url: str | None = None
    action_links: list[dict[str, Any]] | None = None
    secondary_categories: list[str] | None = None
    services: list[dict[str, Any]] | None = None


@router.post("/rules-check")
def rules_check(body: RulesIn, b: Business = Depends(get_business)):
    """The profile details as typed, checked against Google's content rules (nothing is saved or sent)."""
    from ..services import profile_rules
    return {"issues": profile_rules.check(body.model_dump(exclude_none=True))}


# Products: Google's Business Profile API has no Products endpoint, so the catalogue is kept here and each product goes to Google as a post (photo, price and a button)
class ProductIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    price: str | None = Field(default=None, max_length=40)
    description: str | None = Field(default=None, max_length=1000)
    category: str | None = Field(default=None, max_length=80)
    url: str | None = Field(default=None, max_length=500)
    image_url: str | None = Field(default=None, max_length=1000)

    @field_validator("name", "price", "description", "category", mode="before")
    @classmethod
    def _strip(cls, v):
        return " ".join(str(v).split()) if isinstance(v, str) else v

    @field_validator("url", "image_url", mode="before")
    @classmethod
    def _url(cls, v):
        return clean_url(v) if v else None


class ProductsIn(BaseModel):
    products: list[ProductIn] = Field(max_length=100)


@router.get("/products")
def get_products(b: Business = Depends(get_business)):
    return {"products": list(b.products or []), "synced_to_google": False}


@router.put("/products")
def set_products(body: ProductsIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    b.products = [p.model_dump() for p in body.products]
    log(db, user.name, "products.updated", b.id, count=len(b.products))
    db.commit()
    return {"products": b.products}


@router.post("/products/{index}/post")
def post_product(index: int, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Publish one product to Google as a post: its name, price and description, the photo and a Learn more button."""
    items = list(b.products or [])
    if not 0 <= index < len(items):
        raise HTTPException(404, "Product not found")
    it = items[index]
    _client(b)
    desc = it.get("description")
    text = it["name"] + (f" - {it['price']}" if it.get("price") else "") + ("\n\n" + desc if desc else "")
    p = Post(business_id=b.id, post_type="Update", title=it["name"][:255], body=text[:1500], cta_type="LEARN_MORE" if it.get("url") else None,
             cta_url=it.get("url"), image_url=it.get("image_url"), status="draft")
    preflight.require(preflight.Guard(db, b).post(p))
    db.add(p)
    db.commit()
    return publish_now(p.id, b, db, user)


# Categories
@router.get("/categories/current")
def current_categories(b: Business = Depends(get_business)):
    """The categories live on Google, with the ids saving needs."""
    loc = _google(_client(b).location, b.gbp_location)
    cats = loc.get("categories") or {}
    pick = lambda c: {"name": c.get("name"), "displayName": c.get("displayName")}
    return {"primary": pick(cats["primaryCategory"]) if cats.get("primaryCategory") else None,
            "additional": [pick(c) for c in cats.get("additionalCategories") or []]}


@router.get("/categories")
def search_categories(q: str, b: Business = Depends(get_business)):
    if len(q.strip()) < 2:
        return []
    return _google(_client(b).search_categories, q.strip(), (b.country or "IN").upper())


class Category(BaseModel):
    name: str = Field(pattern=r"^categories/")
    displayName: str = ""


class CategoriesIn(BaseModel):
    primary: Category
    additional: list[Category] = Field(default_factory=list, max_length=9)


@router.put("/categories")
def set_categories(body: CategoriesIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    c = _client(b)
    old = {"primary_category": b.primary_category, "secondary_categories": b.secondary_categories or []}
    _google(c.update_location, b.gbp_location, {"categories": {"primaryCategory": {"name": body.primary.name}, "additionalCategories": [{"name": x.name} for x in body.additional if x.name != body.primary.name]}})
    b.primary_category, b.secondary_categories = body.primary.displayName or b.primary_category, [x.displayName for x in body.additional if x.displayName]
    _refresh(b, c)
    log(db, user.name, "gbp_categories_updated", b.id, changes={k: {"before": v, "after": getattr(b, k)} for k, v in old.items() if v != (getattr(b, k) or [])})
    google_changes.record(b, ["categories"])
    db.commit()
    return {"primary_category": b.primary_category, "secondary_categories": b.secondary_categories}


# Address
class AddressIn(BaseModel):
    address_lines: list[str] = Field(min_length=1, max_length=5)
    locality: str = ""
    postal_code: str = ""
    administrative_area: str = ""
    region_code: str = ""


@router.get("/address")
def get_address(b: Business = Depends(get_business)):
    a = _google(_client(b).location, b.gbp_location).get("storefrontAddress") or {}
    return {"address_lines": a.get("addressLines", []), "locality": a.get("locality", ""), "postal_code": a.get("postalCode", ""), "administrative_area": a.get("administrativeArea", ""), "region_code": a.get("regionCode", "")}


@router.put("/address")
def set_address(body: AddressIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    c = _client(b)
    loc = _google(c.location, b.gbp_location)
    meta = loc.get("metadata") or {}
    if meta.get("hasPendingEdits") or meta.get("hasGoogleUpdated"):
        # Google refuses an address change ("invalid argument") while an earlier change is still being reviewed or Google has changed the profile itself and the owner has not accepted it.
        raise HTTPException(409, "Google is still reviewing an earlier change to this profile" + (", and has also updated it itself" if meta.get("hasGoogleUpdated") else "")
                            + ", so it will not take an address change yet. Open the profile in Google Maps or Google Business Profile, go to Edits (or accept or reject Google's update), then try again. "
                            "Other fields such as the description, hours and phone can still be saved.")
    cur = loc.get("storefrontAddress")
    try:
        new = gbp.address_body(cur, body.model_dump())
    except gbp.GbpError as exc:
        raise HTTPException(400, str(exc)) from exc
    old = b.address
    _google(c.update_location, b.gbp_location, {"storefrontAddress": new})
    _refresh(b, c)
    log(db, user.name, "gbp_address_updated", b.id, changes={"address": {"before": old, "after": b.address}})
    google_changes.record(b, ["storefrontAddress"])
    db.commit()
    return {"address": b.address, "city": b.city}


# Performance: the daily numbers Google reports, this period against the one before it
PERF_METRICS = [("views_search", "Google Search impressions", "How many times your profile showed in Google Search"), ("views_maps", "Google Maps impressions", "How many times your profile showed in Google Maps"),
                ("website_clicks", "Website clicks", "People who tapped your website link"), ("calls", "Phone call clicks", "People who tapped Call"),
                ("directions", "Direction requests", "People who asked for directions"), ("bookings", "Booking interactions", "People who used a Book button (only where the category has one)")]


@router.get("/performance")
def performance(days: int = 28, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Every Business Profile number for the last `days` days with the change against the `days` before, and a value for each day (for the small graphs).
    Counts are Google's own daily figures kept by the sync; the last two days are not available yet (Google reports them late)."""
    access.require(db, user, b, "gmb")
    days = days if days in (7, 14, 28, 30) else 28
    rows = list(db.scalars(select(InsightDay).where(InsightDay.business_id == b.id).order_by(InsightDay.day)))
    if not rows:
        return {"has_data": False, "days": days, "metrics": []}
    end = rows[-1].day  # the newest day Google has reported
    cur_start, prev_start = end - timedelta(days=days - 1), end - timedelta(days=2 * days - 1)
    by_day = {r.day: r for r in rows}
    oldest = rows[0].day
    has_prev = oldest <= prev_start + timedelta(days=max(0, days // 4))  # the earlier period is (nearly) all there

    def series(key: str, start: date, n: int) -> list[int]:
        return [int(getattr(by_day[d], key, 0) or 0) if d in by_day else 0 for d in (start + timedelta(days=i) for i in range(n))]

    def build(key: str, label: str, hint: str, parts: list[str] | None = None) -> dict[str, Any]:
        keys = parts or [key]
        cur = [sum(x) for x in zip(*(series(k, cur_start, days) for k in keys))]
        prev = [sum(x) for x in zip(*(series(k, prev_start, days) for k in keys))]
        total, before = sum(cur), sum(prev)
        change = None if not has_prev else (None if before == 0 and total == 0 else (100.0 if before == 0 else round((total - before) / before * 100, 1)))
        return {"key": key, "label": label, "hint": hint, "total": total, "previous": before if has_prev else None, "change_pct": change, "series": cur,
                "best_day": {"day": (cur_start + timedelta(days=cur.index(max(cur)))).isoformat(), "value": max(cur)} if total else None}

    metrics = [build(k, label, hint) for k, label, hint in PERF_METRICS]
    metrics.insert(0, build("views", "Total profile views", "Search and Maps together", ["views_search", "views_maps"]))
    metrics.insert(1, build("interactions", "Customer actions", "Website clicks, calls, directions and bookings together", ["website_clicks", "calls", "directions", "bookings"]))
    return {"has_data": True, "days": days, "start": cur_start.isoformat(), "end": end.isoformat(), "previous_start": prev_start.isoformat(), "has_previous": has_prev,
            "days_dates": [(cur_start + timedelta(days=i)).isoformat() for i in range(days)], "metrics": metrics}


# Booking and order buttons: which ones Google offers this listing (it depends on the category)
@router.get("/action-types")
def action_types(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    access.require(db, user, b, "gmb")
    offered = _client(b).place_action_types(b.gbp_location)
    return {"known": bool(offered), "category": b.primary_category,
            "offered": [{"type": k, "name": gbp.BUTTON_NAME.get(k, v)} for k, v in sorted(offered.items(), key=lambda x: gbp.BUTTON_NAME.get(x[0], x[1]))]}


# Attributes
@router.get("/attributes")
def attributes(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    access.require(db, user, b, "gmb")
    c = _client(b)
    current = {a["name"].split("/")[-1]: a.get("values") for a in _google(c.attributes, b.gbp_location)}
    out = []
    for m in _google(c.available_attributes, b.gbp_location, (b.country or "IN").upper()):
        aid = (m.get("parent") or "").split("/")[-1]
        if not aid:
            continue
        out.append({"id": aid, "name": m.get("displayName", aid), "group": m.get("groupDisplayName", ""), "type": m.get("valueType"),
                    "options": [{"value": v.get("value"), "label": v.get("displayName")} for v in m.get("valueMetadata", [])] if m.get("valueType") == "ENUM" else [],
                    "value": (current.get(aid) or [None])[0] if aid in current else None, "deprecated": m.get("deprecated", False)})
    return [a for a in out if not a["deprecated"] and a["type"] in ("BOOL", "ENUM")]


class AttributesIn(BaseModel):
    values: dict[str, Any] = Field(min_length=1)


@router.put("/attributes")
def set_attributes(body: AttributesIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    _google(_client(b).set_attributes, b.gbp_location, body.values)
    log(db, user.name, "gbp_attributes_updated", b.id, count=len(body.values))
    db.commit()
    return {"updated": list(body.values)}


# Photos
class MediaIn(BaseModel):
    category: str = "ADDITIONAL"
    url: str | None = None
    data_base64: str | None = None
    content_type: str = "image/jpeg"


@router.post("/media", status_code=201)
def add_media(body: MediaIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    if body.category not in MEDIA_CATEGORIES:
        raise HTTPException(400, f"Category must be one of {sorted(MEDIA_CATEGORIES)}")
    data = None
    if body.data_base64:
        try:
            data = base64.b64decode(body.data_base64, validate=True)
        except ValueError as exc:
            raise HTTPException(400, "The photo could not be read.") from exc
        if len(data) > 25 * 1024 * 1024:
            raise HTTPException(413, "Photos must be under 25 MB.")
    created = _google(_client(b).add_media, b.gbp_account, b.gbp_location, body.category, body.url, data, body.content_type)
    shown = created.get("googleUrl") or body.url
    if shown and body.category == "COVER":
        b.cover_photo = shown
    elif shown and body.category in ("PROFILE", "LOGO"):
        b.logo = shown
    b.photo_count = (b.photo_count or 0) + 1
    log(db, user.name, "gbp_media_added", b.id, category=body.category)
    db.commit()
    return {"name": created.get("name"), "googleUrl": created.get("googleUrl")}


@router.delete("/media", status_code=204)
def delete_media(name: str, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    if not name.startswith(f"{b.gbp_account}/{b.gbp_location}/media/"):
        raise HTTPException(400, "That photo does not belong to this client's profile.")
    _google(_client(b).delete_media, name)
    _drop_from_snapshot(b, "media", name)
    b.photo_count = max(0, (b.photo_count or 1) - 1)
    log(db, user.name, "gbp_media_deleted", b.id)
    db.commit()


# Posts
def _post(db: Session, b: Business, post_id: int) -> Post:
    p = db.get(Post, post_id)
    if not p or p.business_id != b.id:
        raise HTTPException(404, "Post not found")
    return p


class PostEditIn(BaseModel):
    body: str = Field(min_length=1, max_length=1500)
    cta_type: str | None = None
    cta_url: str | None = None


class PostPictureIn(BaseModel):
    data_base64: str = Field(max_length=40_000_000)
    name: str | None = Field(default=None, max_length=120)


@router.post("/post-picture")
def upload_post_picture(body: PostPictureIn, request: Request, b: Business = Depends(get_business), user: User = Depends(current_user)):
    """A picture for ONE post. It is kept on this server and only attached to the post: it is NOT added to the profile's Photos (that is what /media does).
    Returns the address of the picture; when the post is published, Google fetches it from a public address (see post_image_host)."""
    from ..config import get_settings
    from ..services import autopilot, featured_images as fi, post_image_host as ph
    try:
        data, info = autopilot._jpeg(f"data:image/jpeg;base64,{body.data_base64}", body.name)
    except fi.ImageError as exc:
        raise HTTPException(422, str(exc)) from exc
    digest = hashlib.sha256(data).hexdigest()[:24]
    folder = fi.UPLOAD_ROOT / "post-pictures" / str(int(b.id))
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{digest}.jpg").write_bytes(data)
    path = f"{get_settings().api_prefix}/public/gbp-post-image/upload/{int(b.id)}/{digest}.jpg"
    bases = ph._public_bases()
    base = bases[0] if bases else str(request.base_url).rstrip("/")
    return {"url": f"{base}{path}", "width": info.get("width"), "height": info.get("height")}


@router.post("/posts/{post_id}/publish")
def publish_now(post_id: int, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Publish a waiting post to Google now, without waiting in the approval queue."""
    p = _post(db, b, post_id)
    _client(b)
    task = next((t for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_post", AgentTask.status.in_(("pending", "scheduled")))) if (t.detail or {}).get("post_id") == p.id), None)
    if not task:
        task = agent._task(db, b, "gbp", "gbp_post", f"Post: {p.body[:60]}…", "Medium", post_id=p.id, body=p.body)
        db.flush()
    else:  # posting now replaces the planned time: the same item is sent once, now, and the scheduler has nothing left to send
        task.detail = {k: v for k, v in (task.detail or {}).items() if k != "publish_at"}
    agent.decide(db, task, True, user.name)
    db.refresh(p)
    if p.status != "published":
        raise HTTPException(502, f"Google did not publish the post: {(task.result or {}).get('error') or (task.result or {}).get('note') or 'unknown error'}")
    return row(p)


@router.patch("/posts/{post_id}")
def edit_live_post(post_id: int, body: PostEditIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    p = _post(db, b, post_id)
    cta_type, cta_url = body.cta_type or p.cta_type, body.cta_url or p.cta_url
    preflight.require(preflight.Guard(db, b).post({"title": p.title, "body": body.body, "cta_url": cta_url}))
    old = p.body
    if p.external_id:
        _google(_client(b).update_post, p.external_id, {"body": body.body, "cta_type": cta_type, "cta_url": cta_url})
    p.body, p.cta_type, p.cta_url = body.body, cta_type, cta_url
    log(db, user.name, "gbp_post_edited", b.id, post_id=p.id, **({"changes": {"post": {"before": old, "after": p.body}}} if old != p.body else {}))
    db.commit()
    return row(p)


@router.delete("/posts/{post_id}", status_code=204)
def delete_live_post(post_id: int, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    p = _post(db, b, post_id)
    if p.external_id:
        _google(_client(b).delete_post, p.external_id)
    from ..services import autopilot
    autopilot.cancel_for_post(db, p.id)
    db.delete(p)
    log(db, user.name, "gbp_post_deleted", b.id, post_id=post_id)
    db.commit()


@router.delete("/live-post", status_code=204)
def delete_google_post(name: str, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Delete any post on the profile, including ones made outside this software."""
    if not name.startswith(f"{b.gbp_account}/{b.gbp_location}/localPosts/"):
        raise HTTPException(400, "That post does not belong to this client's profile.")
    _google(_client(b).delete_post, name)
    _drop_from_snapshot(b, "posts", name)
    for p in db.scalars(select(Post).where(Post.business_id == b.id, Post.external_id == name)):
        db.delete(p)
    log(db, user.name, "gbp_post_deleted", b.id)
    db.commit()


class LivePostEditIn(BaseModel):
    name: str
    summary: str = Field(min_length=1, max_length=1500)
    cta_type: str | None = None
    cta_url: str | None = None
    title: str | None = None
    starts_on: date | None = None
    ends_on: date | None = None
    start_time: str | None = None
    end_time: str | None = None
    image_url: str | None = Field(default=None, max_length=1000)  # a new picture for the post (one from the profile's photos)

    @field_validator("cta_url")
    @classmethod
    def _url(cls, v):
        return clean_url(v) or None

    @model_validator(mode="after")
    def _rules(self):
        if self.cta_type and self.cta_type not in POST_CTA_TYPES:
            raise ValueError(f"Button must be one of {', '.join(sorted(POST_CTA_TYPES))}.")
        if self.cta_type and self.cta_type != "CALL" and not self.cta_url:
            raise ValueError("A button other than Call needs a link.")
        if self.starts_on or self.ends_on:
            check_post_dates("Event" if (self.start_time or self.end_time) else "Offer", self.title, self.starts_on, self.ends_on, self.start_time, self.end_time)
        return self


def _patch_snapshot(b: Business, part: str, item_id: str, fields: dict[str, Any]) -> None:
    """After an edit, change the post in the last synced copy so the list shows it at once (like _drop_from_snapshot does for a delete)."""
    status = dict(b.gbp_status or {})
    live = dict(status.get("live") or {})
    if part in live:
        live[part] = [({**x, **fields} if x.get("id") == item_id else x) for x in live[part]]
        status["live"] = live
        b.gbp_status = status


@router.patch("/live-post")
def edit_google_post(body: LivePostEditIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Change a post that is already on the profile (text, button, and the dates of an offer or event), including ones made outside this software."""
    if not body.name.startswith(f"{b.gbp_account}/{b.gbp_location}/localPosts/"):
        raise HTTPException(400, "That post does not belong to this client's profile.")
    preflight.require(preflight.Guard(db, b).post({"title": body.title, "body": body.summary, "cta_url": body.cta_url, "image_url": body.image_url}))
    old = next((x.get("summary") for x in ((b.gbp_status or {}).get("live") or {}).get("posts") or [] if x.get("id") == body.name), None)
    image = body.image_url
    if image:
        from ..services import post_image_host as ph
        if not (ph.is_public_address(image) or ph._is_profile_photo(image)):  # a picture made or uploaded here: Google fetches a post's picture from a public address, so it is put in the profile's Photos first
            try:
                image = ph._host_on_google(db, b, Post(business_id=b.id, post_type="Update", body=body.summary, image_url=image)) or image
            except ph.HostError as exc:
                raise HTTPException(502, str(exc)) from exc
    post = {"body": body.summary, "cta_type": body.cta_type, "cta_url": body.cta_url, "title": body.title, "starts_on": body.starts_on, "ends_on": body.ends_on, "start_time": body.start_time, "end_time": body.end_time, "image_url": image}
    picture_error = None
    try:
        _client(b).update_post(body.name, post)
    except gbp.GbpError as exc:
        # Google answers "no permission" when it will not take the new picture for a live post (or the address it was given). The text and button are still saved, and the reason is returned.
        if image and any(w in str(exc).lower() for w in ("permission", "invalid argument")):
            picture_error = str(exc)
            image = None
            try:
                _client(b).update_post(body.name, {**post, "image_url": None})
            except gbp.GbpError as exc2:
                raise HTTPException(502, f"Google did not accept this: {exc2}. If the button link is only your home page or a link Google cannot open, change it to a full page address and try again.") from exc2
        else:
            raise HTTPException(502, f"Google did not accept this: {exc}") from exc
    fields = {"summary": body.summary, "cta": body.cta_type, "cta_url": body.cta_url, **({"image": image} if image else {}),
              **({"title": body.title, "starts_on": body.starts_on.isoformat() if body.starts_on else None, "ends_on": body.ends_on.isoformat() if body.ends_on else None,
                  "start_time": body.start_time, "end_time": body.end_time} if (body.starts_on or body.ends_on) else {})}
    _patch_snapshot(b, "posts", body.name, fields)
    for p in db.scalars(select(Post).where(Post.business_id == b.id, Post.external_id == body.name)):
        p.body, p.cta_type, p.cta_url = body.summary, body.cta_type, body.cta_url
    log(db, user.name, "gbp_post_edited", b.id, **({"changes": {"post": {"before": old, "after": body.summary}}} if old != body.summary else {}))
    db.commit()
    return {"id": body.name, **fields, **({"picture_error": picture_error} if picture_error else {})}


# Review replies
@router.delete("/reviews/{review_id}/reply", status_code=204)
def delete_reply(review_id: int, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    r = db.get(Review, review_id)
    if not r or r.business_id != b.id:
        raise HTTPException(404, "Review not found")
    if r.external_id:
        _google(_client(b).delete_reply, b.gbp_account, b.gbp_location, r.external_id.split("/")[-1])
    r.reply_text, r.reply_status, r.replied_at = None, "none", None
    log(db, user.name, "gbp_reply_deleted", b.id, review_id=r.id)
    db.commit()
