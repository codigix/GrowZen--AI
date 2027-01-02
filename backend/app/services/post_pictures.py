"""A picture for a Google post that shows what THAT post says: a photo from the business's own website when one fits, else one an AI model draws, with the post's own words printed on it.
Kept on this server and attached to the post only."""
from __future__ import annotations

import hashlib
import io
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import release_connection
from ..models import AgentTask, Business, Post
from . import cloudflare_image, featured_images as fi, nvidia_image, picture_check, post_image as pi, post_image_host as ph, post_products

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


def draw(b: Business, p: Post) -> bytes:
    """Raises the model's error when no photo can be drawn: the post then waits for its picture instead of going out with a plain card of words."""
    from .post_plan import without_hashtags
    plan = nvidia_image.plan_for(b, p.title, without_hashtags(p.body), p.post_type or "Update")
    return _design(b, p, _photo(plan["scene"], still_life(b, p)), plan["points"], pi.pick_layout(None, True, None))


def _design(b: Business, p: Post, photo: bytes, points: list[str] | None, layout: str) -> bytes:
    return pi.for_business(b, title=p.title, body=p.body, post_type=p.post_type or "Update", coupon=p.coupon_code, starts_on=p.starts_on, ends_on=p.ends_on,
                           start_time=p.start_time, logo=pi.logo_bytes(b), price=post_products.on_picture(p.body), background=photo, points=points, layout=layout)


def from_photo(b: Business, p: Post, raw: bytes) -> bytes:
    """The post's words set beside a photo of the business. The photo is never covered by them: an upright one stands in the arch, a wide one goes above the words."""
    from PIL import Image, ImageOps
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
    img.thumbnail((1800, 1800))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=94)
    return _design(b, p, out.getvalue(), None, "bottom" if img.width > img.height * 1.2 else "split")


REST = timedelta(days=42)  # a photo of the website is not shown twice within six weeks; after that a real photo is better than a drawn one


def pick_from_website(db: Session, b: Business, p: Post) -> tuple[bytes, str] | None:
    """(the photo, its address) of the business's own website that shows what the post is about, one no other post of the same weeks uses. None when none fits.
    Not for health businesses: a photo of a patient is never chosen without a person."""
    from . import ai, auto_publish, lessons, photo_requests
    from .post_plan import without_hashtags
    if not (b.website or "").strip() or not ai.is_configured() or auto_publish.blocked(b):
        return None
    from .autopilot import parse_when
    details = [d or {} for (d,) in db.execute(select(AgentTask.detail).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_post", AgentTask.status != "rejected"))]
    days = [parse_when(d.get("publish_at")) for d in details]
    mine = next((day for d, day in zip(details, days) if d.get("post_id") == p.id), None) or datetime.now(timezone.utc)
    used = {d.get("photo_from") for d, day in zip(details, days) if day is None or abs(day - mine) < REST} | {x for d in details if d.get("post_id") == p.id for x in d.get("photos_bad") or []}  # and the ones that did not fit this post
    about = next((d["product"] for d in details if d.get("post_id") == p.id and (d.get("product") or {}).get("written")), None)
    learnt = lessons.for_prompt(db, b.id, "gbp_post")
    release_connection(db)  # reading a website takes a while
    try:
        photos = photo_requests.gallery(b)
        if about:  # the text is about this product: only a photo of it will do
            url = next((x["url"] for x in photos if x.get("page") == about["page"] and x["url"] not in used), None)
            return (photo_requests.website_photo(url), url) if url else None
        shown = {post_products.plain(x["alt"]) for x in photos if x["url"] in used}
        fresh = sorted((x for x in photos if x["url"] not in used), key=lambda x: post_products.plain(x["alt"]) in shown)  # a product no post showed yet comes first
        choice = list({post_products.plain(x["alt"]): x for x in reversed(fresh)}.items())[::-1][:40]  # one photo of each product
        if not choice:
            return None
        out = ai.complete_json('You choose the photo for a Google Business Profile post from the photos on the business\'s own website. Reply with JSON {"photo": number}. '
                               "Choose the one whose name and description fit what the post is about. 0 when none clearly fits: a man's suit does not fit a post about lehengas.",
                               f"Post title: {p.title or '-'}\nPost text: {without_hashtags(p.body)[:700]}\n\nPhotos:\n"
                               + "\n".join(f"{i}. {name[:100]}" + (f" ({x['about'][:160]})" if x.get("about") else "") for i, (name, x) in enumerate(choice, 1)) + learnt, max_tokens=60)
        n = int(out.get("photo") or 0)
        if not 1 <= n <= len(choice):
            return None
        url = choice[n - 1][1]["url"]
        return photo_requests.website_photo(url), url
    except Exception as exc:  # noqa: BLE001 - one is drawn instead
        log.info("No photo from the website for a post of business %s: %s", b.id, exc)
        return None


def make(db: Session, b: Business, p: Post) -> tuple[bytes, str | None]:
    """The picture of a post and the website photo it was made from: a real photo first, a drawn one when none fits."""
    found = pick_from_website(db, b, p)
    if found:
        return from_photo(b, p, found[0]), found[1]
    release_connection(db)
    return draw(b, p), None


def note_source(db: Session, task: AgentTask | None, url: str | None, b: Business | None = None, p: Post | None = None, product: dict | None = None, own: bool = False) -> None:
    """Remember which website photo a post shows, so the next post gets another one, and let its button open the page of the product in that photo (`product`).
    `own`: the person's own photo, without the designed words. The caller commits."""
    fresh = db.get(AgentTask, task.id, populate_existing=True) if task is not None else None
    if fresh is None:
        return
    d = {k: v for k, v in (fresh.detail or {}).items() if k not in ("photo_from", "picture_own")} | ({"photo_from": url} if url else {}) | ({"picture_own": True} if own else {})
    before = d.get("product") or {}
    if product and b is not None and p is not None and not before.get("written"):  # a text about one product keeps the button of that product
        p.cta_url = post_products.button(b, p.cta_url, product, before)
        d["product"] = {"name": product["name"], "page": product["page"]}
    if d != (fresh.detail or {}):
        fresh.detail = d


WAIT = "Its picture is being drawn right now. You can approve it in a minute."
NEEDED = "This post has no picture of its own yet. Create its picture or use your photo first, then approve it."
MAX_FILLED = 14  # pictures drawn in one round for posts that still have none


def hold(task: AgentTask, minutes: int = 4) -> None:
    """Its picture is being made, so it cannot be approved yet: what a person approves must be what is sent. The mark runs out by itself when the work was cut off. The caller commits."""
    task.detail = {**(task.detail or {}), "drawing_until": (datetime.now(timezone.utc) + timedelta(minutes=minutes)).isoformat()}


def being_drawn(task: AgentTask) -> bool:
    try:
        return datetime.fromisoformat(str((task.detail or {}).get("drawing_until") or "")) > datetime.now(timezone.utc)
    except ValueError:
        return False


def needs_picture(task: AgentTask, p: Post | None) -> bool:
    """A post the app wrote that has no picture, or only a photo of the Google profile (often the logo), which does not show what the post says.
    Not asked for when no model is set up here, nor for a picture of its own that Google already holds from an earlier try."""
    if p is None or task.kind != "gbp_post" or not p.ai_generated or p.approved_at is not None or p.external_id or not available():
        return False
    return not p.image_url or (ph._is_profile_photo(p.image_url) and ((task.detail or {}).get("hosted") or {}).get("to") != p.image_url)


def not_ready(db: Session, task: AgentTask) -> str | None:
    """Why a post cannot be approved because of its picture, or None: the picture comes first, then the day it goes out."""
    if being_drawn(task):
        return WAIT
    if task.kind != "gbp_post" or not str((task.detail or {}).get("post_id") or "").isdigit():
        return None
    return NEEDED if needs_picture(task, db.get(Post, int(task.detail["post_id"]))) else None


def fill(db: Session, b: Business) -> int:
    """Draw the pictures that waiting posts still miss, the soonest day first."""
    if not (ph._public_bases() and available()):
        return 0
    rows = [(t, db.get(Post, int(t.detail["post_id"]))) for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_post", AgentTask.status == "pending"))
            if str((t.detail or {}).get("post_id") or "").isdigit() and not being_drawn(t)]
    rows = sorted(((t, p) for t, p in rows if needs_picture(t, p)), key=lambda x: str(x[0].detail.get("publish_at") or "9"))[:MAX_FILLED]
    for i, (t, _) in enumerate(rows):
        hold(t, minutes=4 + 2 * i)
    db.commit()
    return attach(db, b, [p for _, p in rows], {p.id: t for t, p in rows})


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
    """Give new drafts their own picture. When none can be drawn the draft stays without one (`needs_picture`): it is tried again at the next round, or a person adds one.
    `cards`: the approval card of each post, by post id: each one can be approved as soon as its own picture is done."""
    made, cards = 0, cards or {}
    kept = bool(ph._public_bases())  # without a public address there is nowhere to read the picture from later: none is drawn (and paid for) to be thrown away
    for p in posts if kept and available() else []:
        release_connection(db)  # drawing takes a while: no database connection is held meanwhile
        try:
            data, source = make(db, b, p)
            product = post_products.of_photo(b, source)
            url = save(b, data)
        except Exception as exc:  # noqa: BLE001
            log.warning("No picture drawn for post %s: %s", p.id, exc)
            break  # the next ones would fail for the same reason (key, quota, model gone)
        if url and still_draft(db, p):
            p.image_url = url
            note_source(db, cards.get(p.id), source, b, p, product)
            db.commit()
            made += 1
            picture_check.run(db, b, p, cards.get(p.id))
        release(db, cards.get(p.id))
    for t in cards.values():
        release(db, t)
    return made
