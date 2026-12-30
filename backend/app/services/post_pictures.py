"""A picture for a Google post that shows what THAT post says: an AI model draws the photo, the post's own words are printed on it. Kept on this server and attached to the post only."""
from __future__ import annotations

import hashlib
import logging

from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import release_connection
from ..models import Business, Post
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
    plan = nvidia_image.plan_for(b, p.title, p.body, p.post_type or "Update")
    try:
        photo = _photo(plan["scene"], still_life(b, p))
    except (nvidia_image.NvidiaImageError, cloudflare_image.CloudflareImageError) as exc:
        if not card:
            raise
        log.warning("No photo drawn, a card with the post's words is used: %s", exc)
        photo = None
    return pi.for_business(b, title=p.title, body=p.body, post_type=p.post_type or "Update", coupon=p.coupon_code, starts_on=p.starts_on, ends_on=p.ends_on,
                           start_time=p.start_time, logo=pi.logo_bytes(b), **({"background": photo, "points": plan["points"], "layout": pi.pick_layout(None, True, None)} if photo else {}))


def attach(db: Session, b: Business, posts: list[Post]) -> int:
    """Give new drafts their own picture. A draft keeps the picture it has when none can be drawn: a missing picture never stops the drafting."""
    made = 0
    if not available():
        return made
    for p in posts:
        release_connection(db)  # drawing takes a while: no database connection is held meanwhile
        try:
            url = save(b, draw(b, p))
        except Exception as exc:  # noqa: BLE001
            log.warning("No picture drawn for post %s: %s", p.id, exc)
            break  # the next ones would fail for the same reason (key, quota, model gone)
        if url:
            p.image_url = url
            db.commit()
            made += 1
    return made
