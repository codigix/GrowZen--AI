"""GBP posts and reviews for a business. Publishing and replying go through approved tasks."""
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import access
from ..auth import User, current_user
from ..db import get_db, release_connection
from ..deps import get_business
from ..models import AgentTask, Business, Post, Review
from ..schemas import PostIn, ReplyIn
from ..serialize import row, rows
from ..services import agent, ai, gbp, preflight
from ..services.activity import log

router = APIRouter(prefix="/businesses/{business_id}", tags=["profile"])


# Posts
@router.get("/posts")
def list_posts(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    found = list(db.scalars(select(Post).where(Post.business_id == b.id).order_by(Post.created_at.desc())))
    waiting = {str((t.detail or {}).get("post_id")) for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_post", AgentTask.status.in_(("scheduled", "unknown"))))}
    stale = [p for p in found if p.status == "scheduled" and str(p.id) not in waiting]
    for p in stale:  # "scheduled" with nothing waiting to send it (saved before posts were sent at their time): honestly a draft, so it is never shown as going out when it will not
        p.status, p.scheduled_for = "draft", None
    if stale:
        db.commit()
    return rows(found)


@router.post("/posts", status_code=201)
def create_post(body: PostIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    from ..services import autopilot
    data = body.model_dump()
    raw_when = data.pop("scheduled_for")
    try:
        when = autopilot.parse_when(raw_when)
    except autopilot.AutopilotError as exc:
        raise HTTPException(422, str(exc)) from exc
    if when is not None:  # the time is checked before anything is saved: a past time is refused, never published at once
        if not autopilot.linked(b):
            raise HTTPException(409, "Link the Google Business Profile first: a post cannot be scheduled without it.")
        if when <= datetime.now(timezone.utc) + timedelta(minutes=2):
            raise HTTPException(422, "Choose a time in the future. To post at once, use Post now.")
        from ..services import post_image_host
        if (why := post_image_host.hosting_problem(db, b, data.get("image_url"))):
            raise HTTPException(409, why)
    p = Post(business_id=b.id, **data, status="draft")
    preflight.require(preflight.Guard(db, b).post(p))  # before it is saved or queued
    db.add(p)
    db.flush()
    task = agent._task(db, b, "gbp", "gbp_post", f"Post: {p.body[:60]}…", "Medium", post_id=p.id, body=p.body)
    log(db, user.name, "post_created", b.id, post_id=p.id)
    db.commit()
    if when is not None:  # the person who set the time approves it for that time; the scheduler sends it then and not before
        try:
            autopilot.approve(db, b, task, user.name, publish_at=when)
        except autopilot.AutopilotError as exc:
            raise HTTPException(422, str(exc)) from exc
        db.refresh(p)
    return row(p) | {"task_id": task.id}


@router.get("/posts/clicks")
def post_clicks_report(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Visits that came from each post's button, counted by Google Analytics from the campaign tag on the link. {available, reason, by_post: {id: {visits, users}}}."""
    from ..services import ga4, post_clicks
    try:
        props = access.ga4_properties(db, user, b)
    except HTTPException:
        return {"available": False, "reason": "Connect Google Analytics for this website to count clicks on the post buttons.", "by_post": {}}
    if not props:
        return {"available": False, "reason": "No Google Analytics property was found for this website.", "by_post": {}}
    try:
        ga = ga4.Ga4(b.connection)
        merged: dict[int, dict[str, int]] = {}
        for pr in props:
            for pid, v in post_clicks.counts(ga, pr["property"]).items():
                m = merged.setdefault(pid, {"visits": 0, "users": 0})
                m["visits"] += v["visits"]
                m["users"] += v["users"]
    except Exception as exc:  # noqa: BLE001 - Analytics may be slow or refuse: the table still shows
        return {"available": False, "reason": f"Google Analytics did not answer ({str(exc)[:120]}).", "by_post": {}}
    return {"available": True, "reason": None, "by_post": {str(k): v for k, v in merged.items()}}


def _post_task(db: Session, b: Business, post_id: int, statuses: tuple[str, ...]) -> AgentTask | None:
    return next((t for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_post", AgentTask.status.in_(statuses)).order_by(AgentTask.id.desc()))
                 if str((t.detail or {}).get("post_id")) == str(post_id)), None)


class ScheduleIn(BaseModel):
    scheduled_for: str


@router.put("/posts/{post_id}")
def edit_draft_post(post_id: int, body: PostIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Change a post that is not on Google yet (a draft, or one that failed). A scheduled post is taken back to a draft first; a live one is edited on Google."""
    p = db.get(Post, post_id)
    if not p or p.business_id != b.id:
        raise HTTPException(404, "Post not found")
    if p.status in ("published", "scheduled") or p.external_id:
        raise HTTPException(409, "This post is already scheduled or on Google. Take it back to a draft first, or edit the live post.")
    data = body.model_dump()
    data.pop("scheduled_for", None)
    preflight.require(preflight.Guard(db, b).post(data))
    for k, v in data.items():
        setattr(p, k, v)
    for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_post", AgentTask.status == "pending")):
        if (t.detail or {}).get("post_id") == p.id:
            t.detail = {**(t.detail or {}), "body": p.body}
    log(db, user.name, "post_edited", b.id, post_id=p.id)
    db.commit()
    return row(p)


@router.post("/posts/{post_id}/schedule")
def schedule_post(post_id: int, body: ScheduleIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Set (or change) the time a saved post goes live. It is sent at that time and not before."""
    from ..services import autopilot
    p = db.get(Post, post_id)
    if not p or p.business_id != b.id:
        raise HTTPException(404, "Post not found")
    if p.status == "published":
        raise HTTPException(409, "This post is already live.")
    try:
        when = autopilot.parse_when(body.scheduled_for)
    except autopilot.AutopilotError as exc:
        raise HTTPException(422, str(exc)) from exc
    if when is None or when <= datetime.now(timezone.utc) + timedelta(minutes=2):
        raise HTTPException(422, "Choose a time in the future. To post at once, use Post now.")
    from ..services import post_image_host
    if (why := post_image_host.hosting_problem(db, b, p.image_url)):
        raise HTTPException(409, why)
    task = _post_task(db, b, p.id, ("scheduled",))
    if task:  # a new time replaces the old one: back to waiting, then approved for the new time
        d = {k: v for k, v in (task.detail or {}).items() if k not in ("approved_by", "approved_at")}
        task.detail, task.status, task.decided_by, task.decided_at = d, "pending", None, None
    else:
        task = _post_task(db, b, p.id, ("pending",)) or agent._task(db, b, "gbp", "gbp_post", f"Post: {p.body[:60]}…", "Medium", post_id=p.id, body=p.body)
    db.commit()
    try:
        autopilot.approve(db, b, task, user.name, publish_at=when)
    except autopilot.AutopilotError as exc:
        raise HTTPException(422, str(exc)) from exc
    db.refresh(p)
    return row(p)


@router.post("/posts/{post_id}/unschedule")
def unschedule_post(post_id: int, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Take a scheduled post back to a draft: nothing is sent."""
    p = db.get(Post, post_id)
    if not p or p.business_id != b.id:
        raise HTTPException(404, "Post not found")
    task = _post_task(db, b, p.id, ("scheduled",))
    if not task:
        raise HTTPException(409, "This post is not scheduled.")
    d = {k: v for k, v in (task.detail or {}).items() if k not in ("approved_by", "approved_at", "publish_at")}
    task.detail, task.status, task.decided_by, task.decided_at = d, "pending", None, None
    p.status, p.approved_at, p.approved_by, p.scheduled_for = "draft", None, None, None
    log(db, user.name, "post_unscheduled", b.id, post_id=p.id)
    db.commit()
    return row(p)


@router.post("/posts/draft")
def draft_post(topic: str = "", b: Business = Depends(get_business), db: Session = Depends(get_db)):
    if not ai.is_configured():
        raise HTTPException(503, "AI is not set up on the SEO platform.")
    t = agent.draft_weekly_post(db, b, topic)
    return row(t)


class ComposeIn(BaseModel):
    topic: str = ""
    post_type: str = "Update"
    what: str = "all"  # all | text | hashtags
    title: str = ""        # a heading the person already wrote: the text is written to match it
    image_url: str = ""    # a picture the person already chose: the heading and text are written from what it shows
    products: bool = False  # with a topic: also read the products on the business's website, so the text can be about one of them


def _clean_tags(tags, limit: int = 8) -> list[str]:
    out: list[str] = []
    for t in tags or []:
        t = "".join(ch for ch in str(t).replace("#", "").strip().replace(" ", "") if ch.isalnum() or ch == "_")
        if t and f"#{t}" not in out:
            out.append(f"#{t}")
    return out[:limit]


def _post_picture(url: str, business_id: int) -> tuple[bytes, str] | None:
    """The bytes of the picture chosen for a post: read from this server when it is an upload, otherwise fetched from the public address. None when it cannot be read."""
    import re
    from pathlib import Path
    import httpx
    from ..services import featured_images as fi
    from ..services.url_safety import SSRFSafeTransport
    url = (url or "").strip()
    if not url:
        return None
    data = b""
    m = re.search(r"/public/gbp-post-image/upload/(\d+)/([0-9a-f]{24})\.jpg", url)
    if m:
        if int(m.group(1)) != int(business_id):
            return None
        path = Path(fi.UPLOAD_ROOT) / "post-pictures" / m.group(1) / f"{m.group(2)}.jpg"
        data = path.read_bytes() if path.is_file() else b""
    elif url.lower().startswith(("http://", "https://")):
        try:
            with httpx.Client(transport=SSRFSafeTransport(retries=0), timeout=10, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0 (compatible; GrowZenBot/1.0)"}) as c:
                r = c.get(url)
            if r.status_code == 200:
                data = r.content
        except Exception:  # noqa: BLE001 - an unreadable picture only means the text is written without it
            return None
    if not data or len(data) > 5 * 1024 * 1024:
        return None
    kind = "image/png" if data[:4] == b"\x89PNG" else "image/jpeg" if data[:3] == b"\xff\xd8\xff" else "image/webp" if data[:4] == b"RIFF" and data[8:12] == b"WEBP" else "image/gif" if data[:3] == b"GIF" else ""
    return (data, kind) if kind else None


@router.post("/posts/compose")
def compose_post(body: ComposeIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """AI heading, text and hashtags for one post, grounded in the profile and in what the person already gave: a heading, a picture or a topic. Nothing is saved: the editor shows it for a person to check."""
    if not ai.is_configured():
        raise HTTPException(503, "AI is not set up on the SEO platform.")
    from ..services import lessons, post_products
    products = post_products.offered(db, b) if body.products and body.topic.strip() else []
    profile, learnt = ai.profile_text(b), lessons.for_prompt(db, b.id, "gbp_post")
    bid = b.id
    b_address = (b.address or "").strip()
    release_connection(db)  # nothing more is read from the database: no connection is held while the AI writes
    kind = body.post_type if body.post_type in ("Update", "Offer", "Event") else "Update"
    topic, heading = body.topic.strip(), body.title.strip()
    pic = _post_picture(body.image_url, bid) if body.image_url else None
    given = []
    if heading:
        given.append(f'The post heading is: "{heading}". Keep this heading exactly and write the text so it fits it.')
    if topic:
        given.append(f"The post is about: {topic}.")
    if pic:
        given.append("A picture is attached to the post. Look at it: write a heading and text about what it really shows (the product, service, place, people or occasion). Do not describe things that are not in it, and do not invent prices, dates or offers.")
    if b_address:
        given.append(f"If the post says where the business is, use exactly this current address and no other spelling: {b_address}.")
    if not given:
        given.append("The post is about one main service.")
    system = f"You write Google Business Profile posts.\n{ai.RULES}\n- Do not put hashtags inside the text; return them separately."
    user = (f"Business profile:\n{profile}{learnt}\n\nWrite one {kind} post. " + " ".join(given) + " "
            "Friendly, specific, 400 to 900 characters, short paragraphs, end with a clear next step. " + post_products.HEADING + " "
            "Also give 5 to 8 relevant hashtags (local area, service, category), no spaces inside a hashtag. "
            + post_products.lines(products) + ' Return JSON {"title": string, "body": string, "hashtags": [string]' + (', "product": number' if products else "") + "}.")
    try:
        out = ai.complete_json_with_image(system, user, pic[0], pic[1]) if pic else ai.complete_json(system, user)
    except ai.AiUnavailable:
        if not pic:
            raise
        out = ai.complete_json(system, user)  # the picture could not be read: write from the heading and topic alone
        pic = None
    return {"title": (heading or out.get("title") or "")[:58], "body": str(out.get("body", ""))[:1200], "hashtags": _clean_tags(out.get("hashtags")), "used_picture": bool(pic), "product": post_products.take(products, out.get("product"))}


class PostImageIn(BaseModel):
    title: str | None = None
    body: str | None = None
    post_type: str = "Update"
    style: str | None = None
    coupon_code: str | None = None
    starts_on: str | None = None
    ends_on: str | None = None
    start_time: str | None = None
    layout: str | None = None        # left | right | bottom | split | center (photo) ; left | center (card): empty = a different one each time
    avoid_layout: str | None = None  # the one just shown
    avoid_style: str | None = None
    ai_photo: bool = False  # draw the background scene with NVIDIA's image model (needs NVIDIA_API_KEY)


@router.post("/posts/image")
def post_image(body: PostImageIn, b: Business = Depends(get_business)):
    """A 1200 x 900 picture made from the post's own words (Google's recommended size). Nothing is saved or sent: the editor shows it, and attaches it only when the person accepts it."""
    import base64
    from ..services import post_image as pi
    if not (body.title or body.body or "").strip():
        raise HTTPException(422, "Write the post first: the picture is made from its words.")
    kind = body.post_type if body.post_type in ("Update", "Offer", "Event") else "Update"
    bg = None
    if body.ai_photo:
        from ..services import nvidia_image
        topic = pi.clean_text(body.title or body.body)
        try:
            plan = nvidia_image.plan_for(b, body.title, body.body, kind)
            bg = nvidia_image.draw(plan["scene"])
        except nvidia_image.NvidiaImageError as exc:
            raise HTTPException(502, str(exc)) from exc
    layout = pi.pick_layout(body.layout, bg is not None, body.avoid_layout)
    style = body.style if body.style in pi.STYLES else pi.random_style(body.avoid_style)  # a new colour scheme every time unless one was chosen
    extra = {"points": plan["points"], "logo": pi.logo_bytes(b), "layout": layout} if bg else {"layout": layout}
    data = pi.for_business(b, title=body.title, body=body.body, post_type=kind, style=style, coupon=body.coupon_code, starts_on=body.starts_on, ends_on=body.ends_on, start_time=body.start_time, background=bg, **extra)
    return {"ai_photo": bg is not None, "width": pi.W, "height": pi.H, "size": len(data), "style": style, "layout": layout, "styles": list(pi.STYLES), "content_type": "image/jpeg",
            "image_base64": base64.b64encode(data).decode()}


class DraftImagesIn(BaseModel):
    redo: bool = False  # also replace pictures the drafts already have


@router.post("/posts/draft-images")
def make_draft_images(body: DraftImagesIn, request: Request, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """A picture for the drafts that have none, each drawn for what THAT post says (NVIDIA draws the photo, the post's own words are printed on it).
    A few per call so the request stays short: the answer says how many are still left. The pictures are kept on this server and attached to the posts; nothing goes to Google or to the profile's Photos."""
    import base64
    import hashlib
    from ..config import get_settings
    from ..services import featured_images as fi, nvidia_image, post_image as pi, post_image_host as ph
    drafts = [p for p in db.scalars(select(Post).where(Post.business_id == b.id, Post.status == "draft", Post.external_id.is_(None)).order_by(Post.id)) if body.redo or not p.image_url]
    todo, done, failed = drafts[:3], [], []
    bases = ph._public_bases()
    base = bases[0] if bases else str(request.base_url).rstrip("/")
    last_layout = None  # a different layout for each picture
    for p in todo:
        try:
            plan = nvidia_image.plan_for(b, p.title, p.body, p.post_type or "Update")
            scene = plan["scene"]
            photo = nvidia_image.draw(scene)
            data = pi.for_business(b, title=p.title, body=p.body, post_type=p.post_type or "Update", coupon=p.coupon_code, starts_on=p.starts_on, ends_on=p.ends_on, start_time=p.start_time, background=photo, points=plan["points"], logo=pi.logo_bytes(b), layout=(layout := pi.pick_layout(None, True, last_layout)))
            last_layout = layout
            digest = hashlib.sha256(data).hexdigest()[:24]
            folder = fi.UPLOAD_ROOT / "post-pictures" / str(int(b.id))
            folder.mkdir(parents=True, exist_ok=True)
            (folder / f"{digest}.jpg").write_bytes(data)
            p.image_url = f"{base}{get_settings().api_prefix}/public/gbp-post-image/upload/{int(b.id)}/{digest}.jpg"
            db.commit()
            done.append({"id": p.id, "scene": scene[:200]})
        except nvidia_image.NvidiaImageError as exc:
            db.rollback()
            failed.append({"id": p.id, "error": str(exc)})
            break  # the same reason would stop the next ones too (key, quota, model gone)
    log(db, user.name, "post_pictures_made", b.id, count=len(done))
    db.commit()
    return {"made": done, "failed": failed, "left": max(0, len(drafts) - len(done)) if not failed else len(drafts) - len(done)}


def _own_upload(url: str, business_id: int) -> str:
    """Only a picture uploaded to this project is accepted: nothing else is fetched or attached from here."""
    import re
    if not re.search(rf"/public/gbp-post-image/upload/{int(business_id)}/[0-9a-f]{{24}}\.jpg$", url):
        raise HTTPException(422, "Upload the photo first.")
    return url


@router.get("/posts/topics")
def post_topics(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """What the next post could be about: tracked searches and services, the ones recent posts have not covered first. No AI is used."""
    from ..services import autopilot
    recent = [f"{p.title or ''} {p.body[:80]}" for p in db.scalars(select(Post).where(Post.business_id == b.id).order_by(Post.created_at.desc()).limit(12))]
    return {"topics": autopilot._topics(db, b, recent)}


class IdeaIn(BaseModel):
    topic: str = ""
    image_url: str = ""  # the person's own photo: the post is written about what it shows


@router.post("/posts/from-idea", status_code=201)
def post_from_idea(body: IdeaIn, request: Request, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """One post from a topic or from the person's photo, with its picture, waiting for approval."""
    from ..services import picture_check, post_pictures, post_products
    photo = _own_upload(body.image_url, b.id) if body.image_url else ""
    if not photo and not body.topic.strip():
        raise HTTPException(422, "Choose a topic or add a photo.")
    text = compose_post(ComposeIn(topic=body.topic, image_url=photo, products=True), b, db)
    if photo and not text["used_picture"]:
        raise HTTPException(502, "The photo could not be read just now, so no post was written. Try again.")
    if len(text["body"]) < 40:
        raise HTTPException(502, "The AI did not write a usable post. Try again.")
    p = Post(business_id=b.id, post_type="Update", title=text["title"] or None, body=text["body"], cta_type="LEARN_MORE", cta_url=post_products.button(b, b.booking_url or b.website, text.get("product")),
             image_url=photo or None, status="draft", ai_generated=True)
    db.add(p)
    db.flush()
    task = agent._task(db, b, "gbp", "gbp_post", f"Post: {p.body[:60]}…", "Medium", post_id=p.id, body=p.body, **({"product": text["product"]} if text.get("product") else {}), **({"picture_own": True} if photo else {}))
    if not photo:
        post_pictures.hold(task)
    log(db, user.name, "post_created", b.id, post_id=p.id)
    db.commit()
    note = None
    if not photo:
        release_connection(db)
        try:
            data, source = post_pictures.make(db, b, p)
            product = post_products.of_photo(b, source)
            url = post_pictures.save(b, data, str(request.base_url))
            if post_pictures.still_draft(db, p):
                p.image_url = url
                post_pictures.note_source(db, task, source, b, p, product)
                db.commit()
                picture_check.run(db, b, p, task)
        except Exception as exc:  # noqa: BLE001 - the post is kept; the picture can be drawn again from the list
            note = f"The post was written, but no picture could be drawn: {str(exc)[:150]}"
        post_pictures.release(db, task)
    else:
        picture_check.run(db, b, p, task)
    return {"task_id": task.id, "post_id": p.id, "note": note}


class PictureIn(BaseModel):
    image_url: str = ""       # an uploaded photo; empty = one is made from the post's words: with a photo of the business's website that fits, else a drawn one
    website_url: str = Field(default="", max_length=2000)  # this photo of the business's website, with the post's words beside it
    draw: bool = False        # drawn by AI, without looking on the website
    write_text: bool = False  # rewrite heading and text from the uploaded photo


@router.post("/posts/{post_id}/picture")
def change_picture(post_id: int, body: PictureIn, request: Request, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Change the picture of a post that still waits for approval."""
    from ..services import picture_check, post_pictures, post_products
    p = db.get(Post, post_id)
    if not p or p.business_id != b.id:
        raise HTTPException(404, "Post not found")
    if p.status in ("published", "scheduled") or p.external_id or _post_task(db, b, p.id, ("scheduled",)):
        raise HTTPException(409, "This post is already approved or on Google. Unschedule it first.")
    photo = _own_upload(body.image_url, b.id) if body.image_url else None
    if photo is None and not body.website_url and not post_pictures.available():
        raise HTTPException(503, "Picture drawing is not set up on this server (OpenAI, NVIDIA or Cloudflare key).")
    task = _post_task(db, b, p.id, ("pending",))
    if task and (photo is None or body.write_text):  # this takes a while: it cannot be approved meanwhile, here or in another window
        post_pictures.hold(task)
        db.commit()
    text = source = product = None
    try:
        if photo is None:
            release_connection(db)
            try:
                if body.website_url:
                    from ..services import photo_requests
                    source = body.website_url
                    data = post_pictures.from_photo(b, p, photo_requests.website_photo(source))
                elif body.draw:
                    data = post_pictures.draw(b, p)
                else:
                    data, source = post_pictures.make(db, b, p)
                product = post_products.of_photo(b, source)
                photo = post_pictures.save(b, data, str(request.base_url))
            except Exception as exc:  # noqa: BLE001
                raise HTTPException(502, f"No picture could be made: {str(exc)[:150]}") from exc
        elif body.write_text:
            text = compose_post(ComposeIn(image_url=photo, post_type=p.post_type or "Update"), b, db)
            if not text["used_picture"] or len(text["body"]) < 40:
                raise HTTPException(502, "The photo could not be read just now. The post was left as it was.")
        if not post_pictures.still_draft(db, p):
            raise HTTPException(409, "This post was approved or deleted meanwhile, so it was left as it was.")
        p.image_url = photo
        post_pictures.note_source(db, task, source, b, p, product, own=bool(body.image_url))
        if text:
            p.title, p.body = text["title"] or p.title, text["body"]
            card = db.get(AgentTask, task.id, populate_existing=True) if task else None
            if card:  # the old draft shown in the list belongs to the old text
                if p.cta_url and p.cta_url == ((card.detail or {}).get("product") or {}).get("page"):  # the button led to the product of the old text
                    p.cta_url = b.booking_url or b.website
                card.detail = {**{k: v for k, v in (card.detail or {}).items() if k not in ("draft", "product")}, "body": p.body}
                card.title = f"Post: {p.body[:60]}…"
        log(db, user.name, "post_picture_changed", b.id, post_id=p.id, how="choice" if body.image_url or body.website_url or body.draw else "make")
        db.commit()
        picture_check.run(db, b, p, task)
    finally:
        post_pictures.release(db, task)
    return row(p)


@router.delete("/posts/{post_id}", status_code=204)
def delete_post(post_id: int, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    p = db.get(Post, post_id)
    if not p or p.business_id != b.id:
        raise HTTPException(404, "Post not found")
    from ..services import autopilot
    autopilot.cancel_for_post(db, p.id)  # its approval card goes with it
    db.delete(p)
    db.commit()


# AI description
@router.post("/ai/description")
def ai_description(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Draft a 600-750 character GBP description from the profile (nothing invented). Not saved."""
    if not ai.is_configured():
        raise HTTPException(503, "AI is not set up on the SEO platform.")
    release_connection(db)  # nothing more is read from the database: no connection is held while the AI writes
    text = ai.complete(f"You write Google Business Profile descriptions for local businesses.\n{ai.RULES}",
                       f"Business profile:\n{ai.profile_text(b)}\n\nWrite a 600-750 character description: what the business does and where, "
                       "main services and who they serve, what makes them different (only if given). "
                       "No URLs, phone numbers, prices or promotions. Return only the text.",
                       max_tokens=500)
    return {"text": gbp.plain_description(text)[:750]}


DAY_NAMES = {"MONDAY": "Monday", "TUESDAY": "Tuesday", "WEDNESDAY": "Wednesday", "THURSDAY": "Thursday", "FRIDAY": "Friday", "SATURDAY": "Saturday", "SUNDAY": "Sunday"}


def _hours_text(hours: dict | None) -> str:
    """Opening hours in words, from the stored periods ("Monday 09:00-19:00, …")."""
    t = lambda o: f"{(o or {}).get('hours', 0):02d}:{(o or {}).get('minutes', 0):02d}"  # noqa: E731
    return ", ".join(f"{DAY_NAMES.get(p.get('openDay'), p.get('openDay'))} {t(p.get('openTime'))}-{t(p.get('closeTime'))}" for p in (hours or {}).get("periods") or [])


def rule_faqs(b: Business) -> list[dict[str, str]]:
    """FAQs answered only from what the profile holds; a question is left out when its answer isn't known."""
    place = ", ".join(x for x in [b.address or b.area, b.city] if x)
    services = [s.get("name") for s in (b.services or []) if s.get("name")]
    hours = _hours_text(b.hours)
    out = []
    if place:
        out.append({"q": f"Where is {b.name} located?", "a": f"{b.name} is at {place}."})
    if hours:
        out.append({"q": f"What are {b.name}'s opening hours?", "a": f"We're open {hours}."})
    if services:
        out.append({"q": "What services do you offer?", "a": f"We offer {', '.join(services[:8])}."})
    if b.booking_url or b.phone:
        out.append({"q": "How can I book an appointment?", "a": f"{'Book online on our website' if b.booking_url else 'Call us'}{f' or call {b.phone}' if b.booking_url and b.phone else f' on {b.phone}' if b.phone else ''}."})
    if b.area or b.service_area:
        out.append({"q": f"Do you serve customers near {b.area or b.city}?", "a": f"Yes. We serve {b.service_area or f'{b.area} and nearby areas' + (f' in {b.city}' if b.city else '')}."})
    return out


@router.post("/ai/faqs")
def ai_faqs(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Draft FAQs for the website and Google Q&A from the profile (nothing invented). Not saved.
    AI-written with a key; otherwise template answers built only from the profile's facts."""
    base = rule_faqs(b)
    if not ai.is_configured():
        return {"source": "rules", "faqs": base}
    release_connection(db)  # nothing more is read from the database: no connection is held while the AI writes
    try:
        out = ai.complete_json(f"You write FAQs for a local business website and its Google Q&A.\n{ai.RULES}\n- Answer only from the facts given; skip a question rather than guess.",
                               f"Business profile:\n{ai.profile_text(b)}\nOpening hours: {_hours_text(b.hours) or 'not given'}\nBooking: {b.booking_url or b.phone or 'not given'}\n\n"
                               'Return JSON {"faqs": [{"q": "a question customers really ask", "a": "a 1-3 sentence answer"}]} with 5-7 items.', temperature=0.4, max_tokens=1200)
        faqs = [{"q": str(f.get("q", "")).strip()[:200], "a": str(f.get("a", "")).strip()[:600]} for f in out.get("faqs") or [] if isinstance(f, dict) and f.get("q") and f.get("a")]
        return {"source": "ai", "faqs": faqs[:8]} if faqs else {"source": "rules", "faqs": base}
    except Exception:
        return {"source": "rules", "faqs": base}


# Reviews
@router.get("/reviews")
def list_reviews(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    access.require(db, user, b, "gmb")  # Google reviews: only once the project's Google access is complete
    every = list(db.scalars(select(Review).where(Review.business_id == b.id).order_by(Review.review_date.desc().nullslast(), Review.id)))
    seen_ext: dict[str, Review] = {}
    for r in every:  # the same Google review saved twice is shown and counted once (the one with the reply wins)
        if r.external_id and (r.external_id not in seen_ext or (r.reply_status == "posted" and seen_ext[r.external_id].reply_status != "posted")):
            seen_ext[r.external_id] = r
    every = [r for r in every if not r.external_id or seen_ext.get(r.external_id) is r]
    found = [r for r in every if not r.gone_at]  # a review Google no longer lists is shown, but is not counted
    n = len(found)
    topics: dict[str, int] = {}
    for r in found:
        for t in r.topics or []:
            topics[t] = topics.get(t, 0) + 1
    return {
        "reviews": rows(found) + rows([r for r in every if r.gone_at]),
        "summary": {
            "not_on_google": len(every) - n,
            "count": n, "avg_rating": round(sum(r.rating for r in found) / n, 1) if n else None,
            "reply_rate": round(sum(1 for r in found if r.reply_status == "posted") / n * 100) if n else 0,
            "awaiting_reply": sum(1 for r in found if r.reply_status != "posted"),
            "distribution": {s: sum(1 for r in found if r.rating == s) for s in range(5, 0, -1)},
            "topics": sorted(({"name": k, "count": v} for k, v in topics.items()), key=lambda x: -x["count"])[:12],
        },
    }


@router.post("/reviews/{review_id}/draft")
def draft_reply(review_id: int, body: ReplyIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    r = db.get(Review, review_id)
    if not r or r.business_id != b.id:
        raise HTTPException(404, "Review not found")
    if not ai.is_configured():
        raise HTTPException(503, "AI is not set up on the SEO platform.")
    from ..services import lessons
    learnt = lessons.for_prompt(db, b.id, "review_reply")
    release_connection(db)  # the review is read: no connection is held while the AI writes the reply (it is saved below)
    text = ai.complete(f"You reply to Google reviews for the owner.\n{ai.RULES}\n- Never offer anything for reviews.",
                       f"Business profile:\n{ai.profile_text(b)}\n\nReview ({r.rating} stars) by {r.author or 'a customer'}:\n\"{r.body or '(rating only)'}\"\n\nReply in {body.language}, 40-90 words. Only the reply.{learnt}",
                       max_tokens=400)
    r.reply_text, r.reply_status, r.reply_language = text, "draft", body.language
    for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "review_reply", AgentTask.status == "pending")):
        if (t.detail or {}).get("review_id") == r.id:  # its approval card shows and sends the same text
            t.detail = {**{k: v for k, v in t.detail.items() if k != "draft"}, "text": text}
    db.commit()
    return row(r)


@router.post("/reviews/{review_id}/approve")
def approve_reply(review_id: int, body: ReplyIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Approve (optionally edited) reply text: posts it to Google when the business is linked."""
    r = db.get(Review, review_id)
    if not r or r.business_id != b.id:
        raise HTTPException(404, "Review not found")
    text = body.text or r.reply_text
    if not text:
        raise HTTPException(400, "No reply text to approve")
    guard = preflight.Guard(db, b)
    preflight.require(guard.foreign(text) or guard.private(text))
    r.reply_text = text
    task = agent._task(db, b, "review", "review_reply", f"Reply to {r.rating}★ review by {r.author or 'a customer'}", "Medium", review_id=r.id, rating=r.rating, text=text)
    db.commit()
    agent.decide(db, task, True, user.name)
    if task.status == "failed":  # Google refused it: say so instead of reporting a posted reply
        err = (task.result or {}).get("error") or "unknown error"
        raise HTTPException(502, err if err.startswith("This review") else f"Google did not accept the reply, so it was not posted: {err}")
    if task.status in ("pending", "unknown"):  # held back, or Google gave no answer
        raise HTTPException(409, (task.result or {}).get("note") or "The reply was not posted.")
    return row(r) | {"task": row(task)}
