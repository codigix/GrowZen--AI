"""A picture for a Google post that shows what THAT post says: an AI model draws the photo, the post's own words are printed on it. Kept on this server and attached to the post only."""
from __future__ import annotations

import hashlib
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import release_connection
from ..models import AgentTask, Business, Post
from . import cloudflare_image, featured_images as fi, nvidia_image, post_image as pi, post_image_host as ph

log = logging.getLogger(__name__)


def available() -> bool:
    """Whether an AI photo model is set up (without one, drafting leaves the picture as it was)."""
    return nvidia_image.available() or cloudflare_image.available()


def save(b: Business, data: bytes, base: str = "") -> str | None:
    """Keep the picture and give its address: on the public address of this server, else on `base`. None with neither."""
    base = (ph._public_bases() or [base.rstrip("/")])[0]
    if not base:
        return None
    digest = hashlib.sha256(data).hexdigest()[:24]
    folder = fi.UPLOAD_ROOT / "post-pictures" / str(int(b.id))
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{digest}.jpg").write_bytes(data)
    return f"{base}{get_settings().api_prefix}/public/gbp-post-image/upload/{int(b.id)}/{digest}.jpg"


def still_life(b: Business, p: Post) -> str:
    return (f"Photographed in India. Still life showing the products of a {b.primary_category or 'local business'}, for a post titled '{(p.title or p.body or '')[:80]}'. "
            "Neatly arranged, natural light, the subject on the right side of the frame. No people, no faces, no text, no letters, no logos, no watermarks.")


def _photo(scene: str, plain: str) -> bytes:
    """NVIDIA first. It sometimes refuses a harmless scene or is down: Cloudflare then draws the same scene, and last the one without people."""
    tries = [(nvidia_image.draw, scene)] if nvidia_image.available() else []
    if cloudflare_image.available():
        tries.append((lambda x: cloudflare_image.draw(x, (4, 3)), scene))
    tries += [(fn, plain) for fn, _ in tries]
    last: Exception = nvidia_image.NvidiaImageError("Picture drawing is not set up on this server.")
    for fn, prompt in tries:
        try:
            return fn(prompt)
        except (nvidia_image.NvidiaImageError, cloudflare_image.CloudflareImageError) as exc:
            last = exc
    raise last


def draw(b: Business, p: Post, card: bool = True) -> bytes:
    """When no model draws a photo: a designed card with the post's own words, or (card=False) the model's error."""
    from .post_plan import without_hashtags
    plan = nvidia_image.plan_for(b, p.title, without_hashtags(p.body), p.post_type or "Update")
    try:
        photo = _photo(plan["scene"], still_life(b, p))
    except (nvidia_image.NvidiaImageError, cloudflare_image.CloudflareImageError) as exc:
        if not card:
            raise
        log.warning("No photo drawn, a card with the post's words is used: %s", exc)
        photo = None
    return pi.for_business(b, title=p.title, body=p.body, post_type=p.post_type or "Update", coupon=p.coupon_code, starts_on=p.starts_on, ends_on=p.ends_on,
                           start_time=p.start_time, logo=pi.logo_bytes(b), **({"background": photo, "points": plan["points"], "layout": pi.pick_layout(None, True, None)} if photo else {}))


WAIT = "Its picture is being drawn right now. You can approve it in a minute."


def hold(task: AgentTask, minutes: int = 4) -> None:
    """Its picture is being made, so it cannot be approved yet: what a person approves must be what is sent. The mark runs out by itself when the work was cut off. The caller commits."""
    task.detail = {**(task.detail or {}), "drawing_until": (datetime.now(timezone.utc) + timedelta(minutes=minutes)).isoformat()}


def being_drawn(task: AgentTask) -> bool:
    try:
        return datetime.fromisoformat(str((task.detail or {}).get("drawing_until") or "")) > datetime.now(timezone.utc)
    except ValueError:
        return False


def release(db: Session, task: AgentTask | None) -> None:
    """The picture is there, or will not come: the post can be approved."""
    fresh = db.get(AgentTask, task.id, populate_existing=True) if task is not None else None  # read again: its text may have been edited meanwhile
    if fresh is not None and "drawing_until" in (fresh.detail or {}):
        fresh.detail = {k: v for k, v in fresh.detail.items() if k != "drawing_until"}
        db.commit()


def still_draft(db: Session, p: Post) -> bool:
    """Read again after the drawing: a post that was approved, sent or deleted meanwhile keeps the picture it was approved with."""
    fresh = db.get(Post, p.id, populate_existing=True)
    return fresh is not None and fresh.status not in ("scheduled", "published") and fresh.approved_at is None and not fresh.external_id


def attach(db: Session, b: Business, posts: list[Post], cards: dict[int, AgentTask] | None = None) -> int:
    """Give new drafts their own picture. A draft keeps the picture it has when none can be drawn: a missing picture never stops the drafting.
    `cards`: the approval card of each post, by post id: each one can be approved as soon as its own picture is done."""
    made, cards = 0, cards or {}
    kept = bool(ph._public_bases())  # without a public address there is nowhere to read the picture from later: none is drawn (and paid for) to be thrown away
    for p in posts if kept and available() else []:
        release_connection(db)  # drawing takes a while: no database connection is held meanwhile
        try:
            url = save(b, draw(b, p))
        except Exception as exc:  # noqa: BLE001
            log.warning("No picture drawn for post %s: %s", p.id, exc)
            break  # the next ones would fail for the same reason (key, quota, model gone)
        if url and still_draft(db, p):
            p.image_url = url
            db.commit()
            made += 1
        release(db, cards.get(p.id))
    for t in cards.values():
        release(db, t)
    return made
