"""Get more reviews: bevisibe's own review page (/r/{token}), its link and QR code. Whom to ask is in routers/review_requests.py.

Signed-in side:  GET        /businesses/{id}/review-link
Public side:     GET        /public/review/{token}           what the customer page needs (no private data)
                 POST       /public/review/{token}/suggest   words to start from, made from what the customer picked
                 GET, POST  /public/review/stop/{token}      the stop link in every email

The customer picks the stars and what they used, gets words they can change, copies them and posts on Google themselves. Nothing is posted for them, and every rating goes to Google
the same way: nobody is filtered out by their stars. The owner asked for this page; Google may take down reviews that read as written for the customer.
"""
import hashlib
import hmac
import threading
import time
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..deps import get_business
from ..models import Business
from ..services import ai, ratelimit, review_requests
from .auth import client_ip

router = APIRouter(prefix="/businesses/{business_id}", tags=["reviews"])
public_router = APIRouter(prefix="/public/review", tags=["public-review"])

LANGUAGES = ["English", "Hindi", "Marathi"]
_hits = ratelimit.Hits("review_link")  # visitor's address -> suggestions, shared by every server process
LIMIT, WINDOW = 15, 600  # 15 suggestions per 10 minutes per address: the page is public and every call costs an AI request


def token_for(business_id: int) -> str:
    key = get_settings().secret_key.encode()
    mac = hmac.new(key, f"review:{business_id}".encode(), hashlib.sha256).hexdigest()[:12]
    return f"{business_id}-{mac}"


def _business_for(db: Session, token: str) -> Business:
    try:
        raw_id, mac = token.split("-", 1)
        bid = int(raw_id)
    except ValueError:
        raise HTTPException(404, "This review link is not valid.") from None
    if not hmac.compare_digest(token_for(bid), f"{bid}-{mac}"):
        raise HTTPException(404, "This review link is not valid.")
    b = db.get(Business, bid)
    if not b:
        raise HTTPException(404, "This review link is not valid.")
    return b


def google_review_url(b: Business) -> str | None:
    """Google's own 'write a review' address: the one Google gave for the listing, else built from the place id."""
    url = ((b.gbp_status or {}).get("review_url") or "").strip()
    if url.startswith("https://"):
        return url
    return f"https://search.google.com/local/writereview?placeid={b.place_id}" if b.place_id else None


def page_url(b: Business) -> str:
    """bevisibe's own review page for this business."""
    return f"{get_settings().site_url}/r/{token_for(b.id)}"


def share_url(b: Business) -> str:
    """The link a message to a customer carries: our review page. While this server has only a local address, no customer can open that page, so Google's own form is sent."""
    url = page_url(b)
    return (google_review_url(b) or url) if any(h in url for h in review_requests.PRIVATE) else url


def _service_names(b: Business) -> list[str]:
    seen: list[str] = []
    for s in b.services or []:
        n = str((s or {}).get("name") or "").strip()
        if n and n not in seen:
            seen.append(n)
    return seen[:20]


def profile_url(b: Business) -> str:
    """A link that opens the business on Google Maps and Search: the one Google gave for the listing, else a Maps search for its name and address."""
    maps = ((b.gbp_status or {}).get("maps_url") or "").strip()
    if maps.startswith("https://"):
        return maps
    query = " ".join(x for x in [b.name, b.address or ", ".join(y for y in [b.area, b.city] if y)] if x).strip()
    params = {"api": "1", "query": query or b.name}
    if b.place_id:
        params["query_place_id"] = b.place_id
    return f"https://www.google.com/maps/search/?{urlencode(params)}"


_icons: dict[tuple, tuple[str | None, float]] = {}  # (logo, website) -> (the picture or None, until when that answer is kept)
_looking: dict[tuple, threading.Thread] = {}
ICON_WAIT, ICON_RETRY = 3.0, 3600  # seconds the review link waits for the picture; seconds before a website without a usable one is read again


def _fetch_image(client, url: str) -> bytes | None:
    try:
        r = client.get(url)
    except Exception:
        return None
    ct = (r.headers.get("content-type") or "").split(";")[0].strip().lower()
    return r.content if r.status_code == 200 and ct.startswith("image/") and "svg" not in ct and 80 < len(r.content) < 600_000 else None


def project_icon(b: Business) -> str | None:
    """The project's small picture as a data: address (so the browser can draw it into the QR code): the favicon of its website, else its logo.
    It is looked for on the side, because a slow website must never hold the review link back: after ICON_WAIT seconds the link goes out without it, and the picture is there the next time."""
    key = (b.logo, b.website)
    kept = _icons.get(key)
    if kept and time.time() < kept[1]:
        return kept[0]
    looking = _looking.get(key)
    if not (looking and looking.is_alive()):
        def look(logo=b.logo, website=b.website):  # plain values: the thread never touches the database row
            found = _find_icon(logo, website)
            _icons[key] = (found, float("inf") if found else time.time() + ICON_RETRY)
        looking = _looking[key] = threading.Thread(target=look, daemon=True)
        looking.start()
    looking.join(ICON_WAIT)
    kept = _icons.get(key)
    return kept[0] if kept else None


def _find_icon(logo: str | None, website: str | None) -> str | None:
    import base64
    import re
    from urllib.parse import urljoin

    import httpx
    out = None
    try:
        with httpx.Client(timeout=8, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0"}) as c:
            data = None
            if website:
                site = website if website.startswith("http") else f"https://{website}"
                found: list[tuple[int, str]] = []  # (declared size, address): the biggest icon the site offers comes first
                base = site
                try:
                    page = c.get(site)
                    base = str(page.url)
                    for tag in re.findall(r"<link[^>]+rel=[\"'][^\"']*icon[^\"']*[\"'][^>]*>", page.text[:200_000], re.I):
                        m = re.search(r"href=[\"']([^\"']+)[\"']", tag, re.I)
                        if not m or m.group(1).startswith("data:"):
                            continue
                        sz = re.search(r"sizes=[\"'](\d+)x\d+", tag, re.I)
                        size = int(sz.group(1)) if sz else (180 if "apple-touch" in tag.lower() else 16)
                        found.append((size, urljoin(base, m.group(1))))
                except Exception:
                    pass
                cands = [u for _, u in sorted(found, key=lambda x: -x[0])] + [urljoin(base, "/favicon.ico")]
                for u in dict.fromkeys(cands):  # a site often names one file twice: it is read once
                    data = _fetch_image(c, u)
                    if data:
                        break
            if not data and logo:
                data = _fetch_image(c, logo)
            if data:
                from PIL import Image
                import io
                im = Image.open(io.BytesIO(data)).convert("RGBA")
                buf = io.BytesIO()
                im.save(buf, "PNG")
                out = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
    except Exception:
        out = None
    return out


@router.get("/review-link")
def review_link(b: Business = Depends(get_business)):
    url = page_url(b)
    return {
        "token": token_for(b.id),
        "share_url": url,
        "message_url": share_url(b),
        "google_url": google_review_url(b),
        "profile_url": profile_url(b),
        "icon": project_icon(b),
        "public_site": not any(h in url for h in review_requests.PRIVATE),
    }


def _page(text: str, button: bool = False) -> HTMLResponse:
    form = '<form method="post"><button style="font:inherit;padding:10px 18px;cursor:pointer">Stop these emails</button></form>' if button else ""
    return HTMLResponse(f'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Email preferences</title>'
                        f'<body style="font-family:system-ui;max-width:420px;margin:15vh auto;padding:0 20px;text-align:center"><p>{text}</p>{form}')


# Opening the link only shows a button: mail scanners open links by themselves, and must not opt anyone out.
@public_router.get("/stop/{token}")
def stop_page(token: str, db: Session = Depends(get_db)):
    if review_requests.from_stop_token(db, token) is None:
        raise HTTPException(404, "This link is not valid.")
    return _page("Do you want to stop review emails from this business?", button=True)


@public_router.post("/stop/{token}")
def stop(token: str, db: Session = Depends(get_db)):
    who = review_requests.from_stop_token(db, token)
    if who is None:
        raise HTTPException(404, "This link is not valid.")
    review_requests.stop(db, who)
    return _page("Done. You will not get these emails again.")


@public_router.get("/{token}")
def public_info(token: str, db: Session = Depends(get_db)):
    b = _business_for(db, token)
    return {"name": b.name, "logo": b.logo, "category": b.primary_category, "city": b.city,
            "services": _service_names(b), "google_url": google_review_url(b), "languages": LANGUAGES}


class SuggestIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    services: list[str] = Field(default_factory=list, max_length=8)
    notes: str = Field(default="", max_length=300)
    language: str = "English"


@public_router.post("/{token}/suggest")
def suggest(token: str, body: SuggestIn, request: Request, db: Session = Depends(get_db)):
    b = _business_for(db, token)
    if not ai.is_configured():
        raise HTTPException(503, "Review suggestions are not available right now. You can still write your own review.")
    if not _hits.hit(client_ip(request, get_settings()), LIMIT, WINDOW):
        raise HTTPException(429, "Please wait a few minutes before asking for more suggestions.")
    known = _service_names(b)
    picked = [s for s in body.services if s in known][:5]
    language = body.language if body.language in LANGUAGES else "English"
    mood = {5: "very happy", 4: "happy", 3: "mixed, fair and honest", 2: "disappointed but polite", 1: "unhappy but polite and specific"}[body.rating]
    out = ai.complete_json(
        "You help a real customer put their own experience into words for a Google review.\n"
        "Rules: use ONLY what the customer told you below. Never invent staff names, prices, dates, discounts or results. "
        "Match the star rating honestly. Natural, first person, 2 to 4 short sentences, no hashtags, no links, no phone numbers, no emojis, "
        "not salesy. Do not copy the business description.",
        f"Business: {b.name}{' (' + b.primary_category + ')' if b.primary_category else ''}{', ' + b.city if b.city else ''}\n"
        f"Stars given: {body.rating} of 5 ({mood})\n"
        f"Services the customer used: {', '.join(picked) if picked else 'not specified'}\n"
        f"Customer's own note: {body.notes.strip() or 'none'}\n"
        f"Write the review in {language}. Return JSON {{\"text\": string}}.")
    text = str(out.get("text", "")).strip()[:900]
    if not text:
        raise HTTPException(502, "Could not write a suggestion. Please try again.")
    return {"text": text}
