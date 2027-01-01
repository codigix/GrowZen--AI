"""Is the picture of a post good enough to approve? Looked at once after it is made, and again when a person asks.

What can be measured is measured here: the length of the heading, the size of the photo, whether another post shows it too, the price against the product's page.
What needs eyes is asked once from the AI that can look at a picture: does the photo show what the post is about, is a face or the product cut off, is it sharp and readable.
The answer is advice. A person can approve anyway, but a post with a reason to fix is never approved in bulk or by itself (preflight.risk)."""
import io
import logging
import zlib
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import release_connection
from ..models import AgentTask, Business, Post

log = logging.getLogger(__name__)

LONG_HEADING = 8  # words: six are asked for, one or two more still read well
SAME_PHOTO = timedelta(days=60)
STRETCHED = 1.25  # drawn this much larger than the photo is, it looks soft
ASK = ('You check the picture of a Google Business Profile post before its owner approves it. Look at the picture itself. Reply with JSON {"shows": string, "fits": boolean, "cut_off": boolean, "cut": string, "sharp": boolean, "readable": boolean, "contradicts": boolean, "wrong": string}.\n'
       '"shows": what the photo shows, in at most 10 plain words, without saying who a person is.\n'
       '"fits": false only when the photo clearly shows something else than the post is about (a man\'s suit for a post about lehengas).\n'
       '"cut_off": true only when the face or head of a person, or the main part of the product, is cut off so that it looks like a mistake. The frame is a design: an arch, a band, or feet, legs and hem outside it are fine, so false.\n'
       '"cut": when "cut_off" is true, what is cut off, in a few words.\n'
       '"sharp": false when the photo is blurred or blocky.\n'
       '"readable": false when words printed on the picture are cut off, overlap or cannot be read on a phone.\n'
       '"contradicts": true only when the post TEXT states a colour, fabric or piece of the product that the given facts say is different. Judge the words alone, not the photo. False when the facts only do not mention it, or when there are none.\n'
       '"wrong": when "contradicts" is true, one short sentence saying what. '
       'Empty otherwise, and empty when the facts only do not mention it. Never about the business name, the address, the studio or the place: those are checked elsewhere.')


def _sum(p: Post) -> str:
    return f"{zlib.crc32(f'{p.title}|{p.body}'.encode()):08x}"


def current(task: AgentTask, p: Post | None) -> dict[str, Any] | None:
    """The last answer, when it still counts: for this picture, and for these words. A reason to fix stays until the picture is changed or looked at again."""
    c = (task.detail or {}).get("picture_check")
    if not c or p is None or not p.image_url or c.get("image") != p.image_url or (c.get("ok") and c.get("words") != _sum(p)):
        return None
    return {"ok": bool(c.get("ok")), "reasons": c.get("reasons") or [], "kinds": c.get("kinds") or [], "seen": bool(c.get("seen")), "at": c.get("at")}


def failed(task: AgentTask, p: Post | None) -> bool:
    return (current(task, p) or {"ok": True})["ok"] is False


def passed(task: AgentTask, p: Post | None) -> bool:
    """Good enough to go out without a person: looked at and nothing found. Without the AI that can look, what was measured has to do."""
    from . import ai
    c = current(task, p)
    return bool(c and c["ok"] and (c["seen"] or not ai._key_for("claude")))


def _sentence(text: Any, limit: int = 160) -> str:
    out = " ".join(str(text or "").split())[:limit].rstrip(" .")
    return out[:1].upper() + out[1:] + "." if out else ""


def _measured(b: Business, p: Post, detail: dict[str, Any], raw: bytes, again: bool) -> list[tuple[str, str]]:
    """(what to change: "heading", "text" or "photo", the reason)."""
    from PIL import Image
    from . import photo_requests, post_products
    from .post_template import H, W
    out = []
    words = len((p.title or "").split())
    if not detail.get("picture_own") and words > LONG_HEADING:
        out.append(("heading", f"The heading has {words} words. Six or fewer are easy to read on a phone."))
    if again:
        out.append(("photo", "Another post of the last two months shows the same photo."))
    source = detail.get("photo_from")
    if source:
        size = next(((x.get("width"), x.get("height")) for x in photo_requests.gallery(b) if x["url"] == source), None)
        if size and all(size):
            w, h = size
            if (W / w if w > h * 1.2 else max(500 / w, 830 / h)) > STRETCHED:
                out.append(("photo", f"The website photo is small ({w} × {h}), so it looks soft."))
    else:
        with Image.open(io.BytesIO(raw)) as img:
            if max(W / img.width, H / img.height) > 2:
                out.append(("photo", f"The picture is small ({img.width} × {img.height}), so it looks soft."))
    shown = post_products.of_photo(b, source)
    about = detail.get("product") or {}
    if shown and about.get("written") and about.get("page") != shown["page"]:
        out.append(("photo", f"The text is about \"{about.get('name')}\", but the photo shows \"{shown['name']}\"."))
    prices = {x.replace(",", "") for x in post_products.MONEY.findall(f"{p.title or ''} {p.body or ''}")} - {x.replace(",", "") for x in post_products.MONEY.findall((detail.get("price") or {}).get("line") or "")} - {""}  # the app's own line was read from that page
    if prices and about.get("page"):
        try:
            html, _ = photo_requests._page(about["page"], photo_requests._website(b))
        except Exception:  # noqa: BLE001 - the page cannot be read now: nothing is said about the price
            html = ""
        from bs4 import BeautifulSoup
        real = {x.replace(",", "") for x in post_products.MONEY.findall(BeautifulSoup(html, "html.parser").get_text(" "))}
        if real and (odd := sorted(prices - real)):
            out.append(("text", f"The price Rs. {odd[0]} is not on the product's page."))
    return out


def _seen(b: Business, p: Post, detail: dict[str, Any], raw: bytes) -> list[tuple[str, str]]:
    """What the AI sees. Raises when it cannot look."""
    from PIL import Image
    from . import ai, post_products
    from .post_plan import without_hashtags
    img = Image.open(io.BytesIO(raw)).convert("RGB")
    img.thumbnail((1000, 1000))
    small = io.BytesIO()
    img.save(small, "JPEG", quality=85)
    page = (detail.get("product") or {}).get("page")
    facts = next((f"{x['name']}: {x['about']}" for x in post_products.listed(b) if x["page"] == page), "") if page else ""
    out = ai.complete_json_with_image(ASK, f"Post heading: {p.title or '-'}\nPost text: {without_hashtags(p.body)[:900]}\nFacts from the website about the product: {facts[:700] or 'none'}", small.getvalue(), "image/jpeg", max_tokens=300)
    if not isinstance(out, dict) or not isinstance(out.get("fits"), bool):
        raise ai.AiUnavailable("The answer about the picture could not be read.")
    shows = " ".join(str(out.get("shows") or "").split())[:100].rstrip(" .")
    cut = " ".join(str(out.get("cut") or "").split())[:80].rstrip(" .")
    said = []
    if not out["fits"]:
        said.append(("photo", f"The photo does not fit the post. It shows: {shows or 'something else'}."))
    if out.get("cut_off") is True:
        said.append(("photo", f"Cut off in the picture: {cut or 'a part that matters'}."))
    if out.get("sharp") is False:
        said.append(("photo", "The photo is not sharp."))
    if out.get("readable") is False and not detail.get("picture_own"):
        said.append(("heading", "The words on the picture are hard to read."))
    if out.get("contradicts") is True and facts and (wrong := _sentence(out.get("wrong"))):
        said.append(("text", f"Check the text: {wrong}"))
    return said


def run(db: Session, b: Business, p: Post, task: AgentTask | None) -> dict[str, Any] | None:
    """Look at the post's picture and keep the answer on its approval card. Never stops the work it is called from: None when the picture could not be read."""
    if task is None or not p.image_url:
        return None
    from . import post_image_host
    image, words = p.image_url, _sum(p)
    fresh = db.get(AgentTask, task.id, populate_existing=True)
    if fresh is None:
        return None
    detail = dict(fresh.detail or {})
    since = datetime.now(timezone.utc) - SAME_PHOTO
    others = list(db.scalars(select(AgentTask.detail).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_post", AgentTask.status != "rejected", AgentTask.id != task.id, AgentTask.created_at >= since)))
    again = bool(detail.get("photo_from")) and any((d or {}).get("photo_from") == detail["photo_from"] for d in others)
    release_connection(db)  # reading and looking take a while
    try:
        raw = post_image_host.picture_bytes(b, p)
        reasons = _measured(b, p, detail, raw, again)
    except Exception as exc:  # noqa: BLE001
        log.warning("The picture of post %s could not be checked: %s", p.id, exc)
        return None
    seen = True
    try:
        reasons += _seen(b, p, detail, raw)
    except Exception as exc:  # noqa: BLE001 - what was measured still counts, and the page says that nobody looked
        log.info("The picture of post %s was measured only: %s", p.id, exc)
        seen = False
    fresh = db.get(AgentTask, task.id, populate_existing=True)
    now = db.get(Post, p.id, populate_existing=True)
    if fresh is None or now is None or now.image_url != image:  # another picture meanwhile
        return None
    fresh.detail = {**(fresh.detail or {}), "picture_check": {"image": image, "words": words, "ok": not reasons, "reasons": [r for _, r in reasons], "kinds": sorted({k for k, _ in reasons}), "seen": seen, "at": datetime.now(timezone.utc).isoformat()}}
    db.commit()
    return current(fresh, now)
