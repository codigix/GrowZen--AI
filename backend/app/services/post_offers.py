"""Festival offers: the owner fills in the discount, the dates and the products once, and the posts about it are written, priced and sent from that.

Nothing is invented and no AI writes the numbers: the old price is read from the product's page, the new one is worked out from the discount. Saving the offer is the owner's approval for its posts.
One post when it starts, one shortly before it ends. An offer that is taken away takes its unsent posts with it."""
import logging
import secrets
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import release_connection
from ..models import AgentTask, Business, Post
from . import autopilot, localtime, picture_check, post_image_host, post_pictures, post_products
from .activity import log

logger = logging.getLogger(__name__)
AHEAD = timedelta(days=10)  # its posts are written this long before they go out
LONG = timedelta(days=6)    # an offer this long also gets a reminder
MOST = 8


def saved(b: Business) -> list[dict[str, Any]]:
    return list(autopilot.settings(b)["offers"] or [])


def _store(db: Session, b: Business, offers: list[dict[str, Any]]) -> None:
    b.autopilot = {**autopilot.settings(b), "offers": offers}
    db.add(b)


def add(db: Session, b: Business, name: str, percent: int | None, amount: int | None, starts: date, ends: date, pages: list[str], code: str, terms: str, actor: str) -> dict[str, Any]:
    from .preflight import Guard
    name, code, terms = " ".join(name.split()), code.strip(), " ".join(terms.split())
    if not name:
        raise autopilot.AutopilotError("Give the festival or offer a name.")
    if bool(percent) == bool(amount):
        raise autopilot.AutopilotError("Give the discount as a percentage or as an amount in rupees.")
    if ends < starts or ends < localtime.today(b):
        raise autopilot.AutopilotError("The last day must be after the first day, and not in the past.")
    if (ends - starts).days > 90:
        raise autopilot.AutopilotError("An offer can run for 90 days at most.")
    now = [x for x in saved(b) if x["ends_on"] >= localtime.today(b).isoformat()]
    if len(now) >= MOST:
        raise autopilot.AutopilotError(f"At most {MOST} offers can wait or run at once.")
    if why := Guard(db, b).foreign(name, terms):
        raise autopilot.AutopilotError(why)
    offer = {"id": secrets.token_hex(4), "name": name[:30], "percent": percent or None, "amount": amount or None, "starts_on": starts.isoformat(), "ends_on": ends.isoformat(), "pages": pages, "code": code[:58], "terms": terms[:300],
             "by": actor, "at": datetime.now(timezone.utc).isoformat()}
    _store(db, b, [*now, offer])
    log(db, actor, "offer_saved", b.id, **{k: offer[k] for k in ("id", "name", "percent", "amount", "starts_on", "ends_on")})
    db.commit()
    return offer


def cards(db: Session, b: Business) -> list[AgentTask]:
    return [t for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_post")).all() if (t.detail or {}).get("offer")]


def remove(db: Session, b: Business, offer_id: str, actor: str) -> int:
    """Take the offer away, with its posts that are not sent yet. Returns how many of its posts are already on Google: those a person deletes there."""
    offers = saved(b)
    if not any(x["id"] == offer_id for x in offers):
        raise autopilot.AutopilotError("This offer is not there any more.")
    _store(db, b, [x for x in offers if x["id"] != offer_id])
    sent = 0
    for t in cards(db, b):
        if t.detail["offer"]["id"] != offer_id:
            continue
        if t.status in ("pending", "scheduled", "failed"):
            t.status, t.decided_by, t.decided_at, t.result = "rejected", actor, datetime.now(timezone.utc), {"note": "The offer was taken away, so this post was not sent."}
            p = db.get(Post, t.detail.get("post_id"))
            if p is not None and p.status != "published":
                p.status, p.approved_at, p.approved_by, p.scheduled_for = "draft", None, None, None
        elif t.status == "applied":
            sent += 1
    log(db, actor, "offer_removed", b.id, id=offer_id)
    db.commit()
    return sent


def reduced(price: int, offer: dict[str, Any]) -> int:
    return round(price * (100 - offer["percent"]) / 100) if offer.get("percent") else price - int(offer["amount"])


def _day(d: date) -> str:
    return f"{d.day} {d:%B %Y}"


def _text(b: Business, offer: dict[str, Any], product: dict[str, Any], price: dict[str, Any], last: bool) -> tuple[str, str, str]:
    """(heading, text, the price line)."""
    off = f"{offer['percent']}% off" if offer.get("percent") else f"{post_products.rupees(offer['amount'])} off"
    rent = " on rent" if price["label"] == "Rent" else ""
    starts, ends = date.fromisoformat(offer["starts_on"]), date.fromisoformat(offer["ends_on"])
    line = post_products.price_line(price, reduced(price["amount"], offer))
    title = f"{offer['name']}: {off}{rent}"[:58]
    what = ("all products" if not rent else "all our rentals") if not offer["pages"] else "this one" if len(offer["pages"]) == 1 else "selected products"
    use = f"Use code {offer['code']}" if offer["code"] else "Mention this offer"
    body = (f"{'Last days: get' if last else 'Get'} {off}{rent} at {b.name} for {offer['name']}, on {what}.\n\n{product['name']}\n{line}\n\nValid from {_day(starts)} to {_day(ends)}. {use} when you book.")
    return title, body + (f" {offer['terms'].rstrip('.')}." if offer["terms"] else ""), line


def _slot(db: Session, b: Business, first: date, until: date) -> datetime | None:
    """The first day from `first` that has no post yet; the first day itself when all have one."""
    zone, now = localtime.tz_of(b), datetime.now(timezone.utc) + timedelta(minutes=30)
    taken = {at.astimezone(zone).date() for (d,) in db.execute(select(AgentTask.detail).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_post", AgentTask.status.in_(("pending", "scheduled")))) if (at := autopilot.parse_when((d or {}).get("publish_at")))}
    days = [x for x in (first + timedelta(days=i) for i in range((until - first).days + 1)) if autopilot.slot_utc(b, x, autopilot.settings(b)["post_time"]) > now]
    return autopilot.slot_utc(b, next((x for x in days if x not in taken), days[0]), autopilot.settings(b)["post_time"]) if days else None


def _write(db: Session, b: Business, offer: dict[str, Any], part: str, first: date, until: date) -> AgentTask | None:
    """One post of an offer, with its picture, approved in the name of whoever saved the offer."""
    from . import photo_requests
    shown = {(t.detail.get("product") or {}).get("page") for t in cards(db, b) if t.detail["offer"]["id"] == offer["id"]}
    photos = {(d or {}).get("photo_from") for (d,) in db.execute(select(AgentTask.detail).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_post", AgentTask.status != "rejected"))}
    slot = _slot(db, b, first, until)
    release_connection(db)
    if slot is None:
        return None
    choice = sorted((x for x in post_products.listed(b) if not offer["pages"] or x["page"] in offer["pages"]), key=lambda x: x["page"] in shown)
    for product in choice:
        try:
            price = post_products.price_for(b, product["page"])
        except Exception:  # noqa: BLE001 - the page does not open now: another product is shown
            continue
        if price and 0 < reduced(price["amount"], offer) < price["amount"]:
            break
    else:
        logger.info("No product with a price for the offer %s of business %s", offer["id"], b.id)
        return None
    title, body, line = _text(b, offer, product, price, part == "end")
    photo = next((u for u in product["photos"] if u not in photos), product["photos"][0])
    p = Post(business_id=b.id, post_type="Offer", title=title, body=body, cta_url=product["page"], redeem_url=product["page"], coupon_code=offer["code"] or None, terms=offer["terms"] or None,
             starts_on=date.fromisoformat(offer["starts_on"]), ends_on=date.fromisoformat(offer["ends_on"]), status="draft", ai_generated=True)
    url = post_pictures.save(b, post_pictures.from_photo(b, p, photo_requests.website_photo(photo)))
    p.image_url = url
    db.add(p)
    db.flush()
    t = AgentTask(business_id=b.id, agent="gbp", kind="gbp_post", title=f"Offer post: {title}", impact="Medium", requires_approval=True,
                  detail={"post_id": p.id, "body": body, "publish_at": slot.isoformat(), "source": "offer", "offer": {"id": offer["id"], "part": part}, "photo_from": photo,
                          "product": {"name": product["name"], "page": product["page"], "written": True}, "price": {**price, "line": line, "page": product["page"]}})
    db.add(t)
    db.commit()
    picture_check.run(db, b, p, t)
    if not picture_check.failed(t, p) and any(x["id"] == offer["id"] for x in saved(db.get(Business, b.id, populate_existing=True))):  # taken away meanwhile: it is not sent
        autopilot.approve(db, b, t, offer["by"])
    return t


def remind(db: Session, b: Business) -> bool:
    """Once a month, when no offer is saved: is there one to post about?"""
    from . import season
    from ..models import Notification
    today = localtime.today(b)
    if any((x["start"].year, x["start"].month) == (today.year, today.month) for x in season.festivals(b)):
        return False  # asked for each festival of this month by name
    if any(x["ends_on"] >= today.isoformat() for x in saved(b)):
        return False
    title = f"Any festival offer in {today:%B %Y}? {b.name}"[:255]
    if db.scalar(select(Notification.id).where(Notification.business_id == b.id, Notification.title == title).limit(1)):
        return False
    db.add(Notification(business_id=b.id, owner_id=b.owner_id, kind="autopilot", title=title, body="Add the discount, the products and the dates once: its posts are then written and sent by themselves. Nothing to do when there is none.", link="/gmb-automation?tab=settings&open=offer"))
    db.commit()
    return True


def write_due(db: Session, b: Business) -> int:
    """The posts of the saved offers that are near. Once each: a rejected one is not written again."""
    if not post_image_host._public_bases() or not autopilot.linked(b):  # another server could not read a picture made on this computer
        return 0
    today, made = localtime.today(b), 0
    for offer in saved(b):
        starts, ends = date.fromisoformat(offer["starts_on"]), date.fromisoformat(offer["ends_on"])
        have = {t.detail["offer"]["part"] for t in cards(db, b) if t.detail["offer"]["id"] == offer["id"]}
        plan = [("start", max(starts, today), ends)] + ([("end", max(ends - timedelta(days=2), today), ends)] if ends - starts >= LONG else [])
        for part, first, until in plan:
            if part in have or today > ends or first - today > AHEAD:
                continue
            try:
                made += _write(db, b, offer, part, first, until) is not None
            except Exception as exc:  # noqa: BLE001 - tried again at the next round
                db.rollback()
                logger.warning("The offer %s of business %s has no post yet: %s", offer["id"], b.id, exc)
    return made
