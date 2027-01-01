"""Photos the profile is missing: which types Google has none of, a private link that takes them with a phone, and the pictures on the business's own website.

Nothing here sends anything to Google. Every photo goes into the approval queue (services/autopilot.add_photos) and waits for a person, like one uploaded on the Photos page.
A photo is a file on the server that received it, and that server is the one that sends it: so the phone link is this server's own address (FRONTEND_URL)."""
import base64
import hashlib
import hmac
import io
import ipaddress
import logging
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import unquote, urljoin, urlsplit

from bs4 import BeautifulSoup
from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import release_connection
from ..models import AgentTask, Business, Notification
from . import autopilot, failures, site_guard
from . import featured_images as fi
from .activity import log

logger = logging.getLogger("seo.photo_requests")

# Google's photo types, in the order a profile needs them: the same as the Photos page (frontend GbpPhotos.jsx).
TYPES = (("PROFILE", "Logo", "Your logo on a plain background"), ("COVER", "Cover photo", "The one picture that shows the business best"), ("EXTERIOR", "Outside", "The entrance and sign, as seen from the road"),
         ("INTERIOR", "Inside", "The room or shop customers walk into"), ("PRODUCT", "Products", "What you sell or rent, one at a time"), ("AT_WORK", "At work", "Your team serving a customer"), ("TEAMS", "Team", "The people customers will meet"))
NAMES = {key: name for key, name, _ in TYPES} | {"ADDITIONAL": "Other"}
LINK_DAYS = 30
PHOTO_FILES = {"jpg", "png", "webp", "heif"}  # whoever holds the link sends photos only: never a document or a drawing
PHONE_TITLE = "Photos from your phone are waiting for approval"
REMIND_QUIET = timedelta(hours=24)  # pressing "Run this step" again does not send the same reminder again
MAX_PICTURES = 48  # read from one page of the website
STOCK = ("unsplash.com", "pexels.com", "pixabay.com", "istockphoto.com", "shutterstock.com", "gettyimages.", "freepik.com", "adobestock.com", "stock.adobe.com", "placeholder.com", "placehold.co", "placehold.it",
         "picsum.photos", "dummyimage.com", "loremflickr.com", "placekitten.com", "gravatar.com", "ytimg.com", "maps.googleapis.com", "maps.gstatic.com")
OWN_FIRST = re.compile(r"product|gallery|portfolio|catalog|/work", re.I)  # in the picture's address: most likely a photo of what they really do
DRAWN = re.compile(r"logo|illustration|(?<![a-z])icons?(?![a-z])|og[-_]?image|pinterest|dribbble|linkedin|instagram|youtube|facebook|twitter", re.I)  # a logo, a drawing or a screenshot of a social page: kept aside until asked for
DECOR = re.compile(r"banner|background", re.I)  # often designed, often a real photo: listed after the others
PAGES = re.compile(r"product|collection|shop|catalog|gallery|portfolio|project|work|room|menu|service|rental|jewel", re.I)  # other pages worth reading
NOT_PAGES = re.compile(r"blog|news|admin|login|cart|checkout|account|terms|privacy|policy|refund|contact|about|how-it-works", re.I)


# ------------------------------------------------------------------------------------------------------------------- what is missing
def _at(value: Any) -> datetime | None:
    try:
        return autopilot.parse_when(value) if value else None
    except autopilot.AutopilotError:
        return None


def coverage(db: Session, b: Business) -> list[dict[str, Any]]:
    """Each type of photo: "google" (the profile has one), "waiting" (one waits for approval or for its day) or "missing"."""
    live = (b.gbp_status or {}).get("live") or {}
    have = {m.get("category") for m in live.get("media") or [] if m.get("type") != "VIDEO"}
    if b.logo or "LOGO" in have:
        have.add("PROFILE")
    if b.cover_photo:
        have.add("COVER")
    read = _at(live.get("synced_at"))
    waiting: Counter[str] = Counter()
    rows = db.execute(select(AgentTask.status, AgentTask.detail, AgentTask.applied_at).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_photo", AgentTask.status.in_(("pending", "scheduled", "unknown", "applied"))))
    for status, detail, applied_at in rows:
        category = (detail or {}).get("category") or "ADDITIONAL"
        if status != "applied":
            waiting[category] += 1
        elif applied_at and (read is None or autopilot._aware(applied_at) > read - timedelta(days=1)):  # sent after Google was last read, so it is not in that list yet
            have.add(category)
    return [{"key": key, "name": name, "hint": hint, "status": "google" if key in have else "waiting" if waiting[key] else "missing", "waiting": waiting[key]} for key, name, hint in TYPES]


def missing(db: Session, b: Business) -> list[str]:
    return [t["name"] for t in coverage(db, b) if t["status"] == "missing"]


def state(db: Session, b: Business) -> dict[str, str]:
    """The step's card on the automation page, as things are now."""
    if not autopilot.settings(b)["photos_per_week"]:
        return {"status": "ok", "note": "Photos are switched off in Settings."}
    miss = missing(db, b)
    if miss:
        return {"status": "waiting", "note": f"Missing: {', '.join(miss)}."}
    return {"status": "ok", "note": "Every type of photo is on Google or waiting to go."}


# ------------------------------------------------------------------------------------------------------------------- the phone link
def _today() -> int:
    return int(datetime.now(timezone.utc).timestamp() // 86400)


def _mac(business_id: int, last_day: int, version: int) -> str:
    return hmac.new(get_settings().secret_key.encode(), f"photos:{business_id}:{last_day}:{version}".encode(), hashlib.sha256).hexdigest()[:20]


def token_for(b: Business) -> str:
    """{project}-{the last day it works}-{signature}. A new link (`new_link`) ends every older one."""
    last = _today() + LINK_DAYS
    return f"{b.id}-{last}-{_mac(b.id, last, autopilot.settings(b)['photo_link'])}"


def business_for(db: Session, token: str) -> Business | None:
    parts = str(token or "").split("-")
    if len(parts) != 3 or not all(p.isascii() and p.isalnum() for p in parts) or not all(p.isdigit() and len(p) <= 9 for p in parts[:2]):
        return None
    business_id, last = int(parts[0]), int(parts[1])
    b = db.get(Business, business_id)
    if b is None or last < _today() or not hmac.compare_digest(parts[2], _mac(business_id, last, autopilot.settings(b)["photo_link"])):
        return None
    return b


def _base() -> str:
    return get_settings().frontend_url.strip().rstrip("/")


def link(b: Business) -> str:
    return f"{_base()}/add-photos/{token_for(b)}"


def works_anywhere(url: str) -> bool:
    """Whether a phone on mobile data can open it: not an address of this computer or of this Wi-Fi only."""
    host = (urlsplit(url).hostname or "").lower()
    try:
        return ipaddress.ip_address(host).is_global
    except ValueError:
        return "." in host and not host.endswith((".local", ".lan", ".localhost", ".internal"))


def new_link(db: Session, b: Business) -> None:
    st = autopilot.settings(b)
    b.autopilot = {**st, "photo_link": int(st["photo_link"]) + 1}
    db.add(b)


def message(b: Business, miss: list[str], url: str) -> str:
    what = f"Missing now: {', '.join(miss)}." if miss else "Add any new ones."
    return f"Photos of {b.name} for Google. {what}\nOpen this on your phone and take them:\n{url}"


# ------------------------------------------------------------------------------------------------------------------- a photo from the phone
def _data(raw: bytes) -> str:
    return "data:image/jpeg;base64," + base64.b64encode(raw).decode()  # the real kind is read from the bytes themselves


def _said(errors: list[str]) -> str:
    """The reason a photo was not added, without the file name in front of it."""
    text = " ".join(e.split(": ", 1)[-1] for e in errors) or "The photo was not added."
    return text[:1].upper() + text[1:]


def add_from_phone(db: Session, b: Business, category: str, data: str) -> None:
    category = (category or "").upper()
    if category not in NAMES:
        raise autopilot.AutopilotError("Choose what the photo shows.")
    try:
        raw = fi.decode_upload(data)
    except fi.ImageError as exc:
        raise autopilot.AutopilotError(str(exc)) from exc
    if fi.sniff(raw) not in PHOTO_FILES:
        raise autopilot.AutopilotError("Only a photo can be added here (JPG or PNG).")
    out = autopilot.add_photos(db, b, [{"name": f"{NAMES[category]} from phone", "data": _data(raw), "category": category}], extra={"via": "phone"})
    if not out["added"]:
        raise autopilot.AutopilotError(_said(out["errors"]))
    log(db, "phone link", "photo_from_phone", b.id, category=category)
    if not db.scalar(select(Notification.id).where(Notification.business_id == b.id, Notification.title == PHONE_TITLE, Notification.read.is_(False)).limit(1)):
        db.add(Notification(business_id=b.id, owner_id=b.owner_id, kind="autopilot", title=PHONE_TITLE, body="Look at them and approve the good ones. Nothing is on Google yet.", link=autopilot.QUEUE))
    db.commit()


# ------------------------------------------------------------------------------------------------------------------- pictures on the website
def _stock(url: str) -> bool:
    text = unquote(url or "").lower()  # also an address passed on by the site's own image service (/_next/image?url=…)
    return any(s in text for s in STOCK)


def _largest(srcset: str) -> str | None:
    """The biggest of the addresses in a srcset. An address may hold commas of its own (Cloudinary), so only a comma that ends an entry splits it."""
    best, size = None, -1.0
    for part in re.split(r",\s+|(?<=\d[wx]),", srcset.strip()):
        bits = part.split()
        if not bits:
            continue
        try:
            n = float(bits[1][:-1]) if len(bits) > 1 else 1.0
        except ValueError:
            n = 1.0
        if n > size:
            best, size = bits[0], n
    return best


def _src(tag: Any) -> str | None:
    return _largest(tag.get("srcset") or tag.get("data-srcset") or "") or tag.get("data-src") or tag.get("src")


def _found(html: str, base: str) -> list[tuple[str, str]]:
    """Every picture the page shows, as (address, description), in the page's order and each once. Drawings (SVG), animations and icons are not photos."""
    out: dict[str, str] = {}
    for tag in BeautifulSoup(html or "", "html.parser").find_all(["img", "source", "meta"]):
        if tag.name == "meta":
            if tag.get("property") != "og:image":
                continue
            src, alt = tag.get("content"), ""
        else:
            if tag.name == "source" and tag.parent.name != "picture":
                continue
            src = _src(tag)
            alt = tag.get("alt") or ""
        if not src:
            continue
        url = urljoin(base, src.strip())
        parts = urlsplit(url)
        if parts.scheme in ("http", "https") and not parts.path.lower().endswith((".svg", ".gif", ".ico")):
            out.setdefault(url, " ".join(alt.split())[:120])
    return list(out.items())


def _words(text: str) -> set[str]:
    return set(re.findall(r"[^\W\d_]{3,}", text.lower()))


def _cards(html: str, base: str, website: str) -> dict[str, dict[str, str]]:
    """For each product picture of the page: the product's own page on this website, and what its card says about it.
    A card is the smallest part of the page around the picture with a link named like the product. A part that holds pictures of other products is not one card."""
    out: dict[str, dict[str, str]] = {}
    for img in BeautifulSoup(html or "", "html.parser").find_all("img", alt=True):
        src, name = _src(img), re.sub(r"\s*[-–]\s*\d+$", "", " ".join(img["alt"].split()))
        mine = _words(name)
        if not src or not mine or urljoin(base, src.strip()) in out:
            continue
        for card in list(img.parents)[:8]:
            if any(re.sub(r"\s*[-–]\s*\d+$", "", " ".join((x.get("alt") or "").split())) not in ("", name) for x in card.find_all("img")):
                break
            best, page = 0.0, None
            for a in ([card] if card.name == "a" else []) + card.find_all("a", href=True):
                url = urljoin(base, (a.get("href") or "").strip()).split("#")[0]
                slug = _words(unquote(urlsplit(url).path.rstrip("/").rsplit("/", 1)[-1]))
                share = len(slug & mine) / len(slug) if slug else 0
                if len(slug & mine) >= min(2, len(mine)) and share >= 0.6 and share > best and site_guard.belongs_to(url, website):
                    best, page = share, url
            if page:
                text = " ".join(card.get_text(" ", strip=True).split())
                if len(text) < 200:  # the description is often beside the picture's own box, one or two steps out
                    for wider in list(card.parents)[:3]:
                        if any(re.sub(r"\s*[-–]\s*\d+$", "", " ".join((x.get("alt") or "").split())) not in ("", name) for x in wider.find_all("img")):
                            break
                        more = " ".join(wider.get_text(" ", strip=True).split())
                        if len(more) > 1500:  # the whole page, not a card
                            break
                        text = more
                out[urljoin(base, src.strip())] = {"page": page, "about": text[:600]}
                break
    return out


def _rank(url: str, alt: str) -> int:
    """0 a photo from their products or gallery, 1 any other, 2 a banner or background, 3 a logo, drawing or screenshot."""
    path = urlsplit(url).path
    if OWN_FIRST.search(path):
        return 0
    return 3 if DRAWN.search(f"{path} {alt}") else 2 if DECOR.search(f"{path} {alt}") else 1


def _pages(html: str, here: str, website: str) -> list[dict[str, str]]:
    """Other pages of the website that are likely to show what the business offers, as the site links to them."""
    out: dict[str, str] = {}
    for a in BeautifulSoup(html or "", "html.parser").find_all("a", href=True):
        url = urljoin(here, a["href"].strip())
        path = urlsplit(url).path.rstrip("/")
        label = " ".join(a.get_text(" ", strip=True).split())[:30]
        if (site_guard.belongs_to(url, website) and path and path != urlsplit(here).path.rstrip("/") and path.count("/") == 1 and path not in out
                and PAGES.search(f"{path} {label}") and not NOT_PAGES.search(path)):
            out[path] = label or path.strip("/").replace("-", " ").title()
    return [{"path": path, "label": label} for path, label in list(out.items())[:5]]


def _read(url: str) -> tuple[bytes, int, int] | None:
    """The picture at this address with its size, or None. Only addresses on the public internet are opened (services/url_safety.py)."""
    from .net import site_client
    try:
        with site_client(15) as c:
            r = c.get(url)
        if r.status_code != 200 or len(r.content) > fi.MAX_INPUT_BYTES or fi.sniff(r.content) not in PHOTO_FILES:
            return None
        with Image.open(io.BytesIO(r.content)) as img:
            width, height = img.size
        return r.content, width, height
    except Exception:  # noqa: BLE001 - a picture that cannot be read is left out, and counted
        return None


def _address(website: str, page: str | None) -> str:
    """The page to read: the home page, or another page of the same website, given in full or as a path."""
    p = (page or "").strip()
    if not p:
        return website
    if "://" not in p and not p.startswith("/"):
        p = f"https://{p}" if site_guard.belongs_to(p.split("/")[0], website) else f"/{p}"
    url = urljoin(website, p)
    if not site_guard.belongs_to(url, website):
        raise autopilot.AutopilotError("That page is not on this business's website.")
    return url


def _page(url: str, website: str) -> tuple[str, str]:
    """(the page as a visitor sees it, its final address): after its scripts ran when Chrome is here, else as the server sent it."""
    from . import page_xray
    from .net import site_client
    try:
        with site_client(20) as c:
            r = c.get(url)
    except Exception as exc:  # noqa: BLE001 - said to the person who asked
        raise autopilot.AutopilotError(f"The website could not be opened: {str(exc)[:120]}") from exc
    if r.status_code >= 400 or "html" not in r.headers.get("content-type", ""):
        raise autopilot.AutopilotError("The website did not show a page at this address.")
    final = str(r.url)
    if not site_guard.belongs_to(final, website):
        raise autopilot.AutopilotError("This address opens another website.")
    chrome = page_xray.find_chrome()
    rendered = page_xray.chrome_dump(chrome, final)[0] if chrome else None
    return rendered or r.text, final


def _website(b: Business) -> str:
    website = (b.website or "").strip()
    if not website:
        raise autopilot.AutopilotError("This business has no website saved. Add it on the profile first.")
    return website if "://" in website else f"https://{website}"


def website_pictures(db: Session, b: Business, page: str | None = None) -> dict[str, Any]:
    """The pictures on the business's website that could go to Google: big enough, and not stock pictures. Which ones are really theirs, a person says."""
    website = _website(b)
    _address(website, page)
    sent = select(AgentTask.detail).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_photo", AgentTask.status.in_(("pending", "scheduled", "unknown", "applied")))
    used = {(d or {}).get("from_url") for (d,) in db.execute(sent)}
    release_connection(db)  # reading a website takes a while
    out = _look(website, page)
    for p in out["pictures"]:
        p["added"] = p["url"] in used
    return out


def _look(website: str, page: str | None) -> dict[str, Any]:
    """One page of the website: its pictures, measured, and the other pages worth reading."""
    html, final = _page(_address(website, page), website)
    found = _found(html, final)
    real = [(u, alt) for u, alt in found if not _stock(u)]
    with ThreadPoolExecutor(6) as pool:
        got = list(pool.map(_read, [u for u, _ in real[:MAX_PICTURES]]))
    pictures, small, unread, seen = [], 0, 0, set()
    for (u, alt), g in zip(real, got):
        if g is None:
            unread += 1
            continue
        data, width, height = g
        if min(width, height) < autopilot.MIN_PHOTO:
            small += 1
            continue
        digest = hashlib.sha256(data).digest()
        if digest not in seen:
            seen.add(digest)
            pictures.append({"url": u, "alt": alt, "width": width, "height": height, "drawn": _rank(u, alt) == 3})
    cards = _cards(html, final, website)
    for p in pictures:
        p |= cards.get(p["url"], {})
    pictures.sort(key=lambda p: _rank(p["url"], p["alt"]))  # their products first, banners then drawings last; otherwise as the page shows them
    return {"page": final, "pictures": pictures, "pages": _pages(html, final, website), "left_out": {"stock": len(found) - len(real), "small": small, "unread": unread}}


_GALLERY: dict[str, tuple[datetime, list[dict[str, Any]]]] = {}
GALLERY_KEPT = timedelta(hours=6)
EMPTY_KEPT = timedelta(minutes=15)  # nothing found may only mean the website was down for a moment


def gallery(b: Business) -> list[dict[str, Any]]:
    """The named product and gallery photos of the home page and up to three other pages: the ones the website itself says what they show. Read once in six hours; empty when the website cannot be read."""
    try:
        website = _website(b)
    except autopilot.AutopilotError:
        return []
    kept = _GALLERY.get(website)
    if kept and datetime.now(timezone.utc) - kept[0] < (GALLERY_KEPT if kept[1] else EMPTY_KEPT):
        return kept[1]

    def look(page: str | None) -> dict[str, Any]:
        try:
            return _look(website, page)
        except autopilot.AutopilotError:
            return {"pictures": [], "pages": []}
    home = look(None)
    with ThreadPoolExecutor(3) as pool:
        rest = list(pool.map(look, [p["path"] for p in home["pages"][:3]]))
    found = {p["url"]: p for one in (home, *rest) for p in one["pictures"] if p["alt"] and _rank(p["url"], p["alt"]) == 0}
    _GALLERY[website] = (datetime.now(timezone.utc), list(found.values()))
    return _GALLERY[website][1]


def website_photo(url: str) -> bytes:
    """One picture of the website a person or the app chose for a post."""
    if urlsplit(url).scheme not in ("http", "https") or _stock(url):
        raise autopilot.AutopilotError("A stock picture is not used: choose a photo of your own work.")
    got = _read(url)
    if got is None:
        raise autopilot.AutopilotError("This picture could not be read from the website. Choose another one.")
    return got[0]


def add_from_website(db: Session, b: Business, category: str, pictures: list[dict[str, str]]) -> dict[str, list[str]]:
    """Put the chosen pictures in the approval queue, one by one, so one that cannot be used does not stop the others."""
    category = (category or "").upper()
    if category not in NAMES:
        raise autopilot.AutopilotError("Choose what the pictures show.")
    release_connection(db)
    added: list[str] = []
    errors: list[str] = []
    for p in {p["url"]: p for p in pictures}.values():
        url = p["url"]
        if urlsplit(url).scheme not in ("http", "https") or _stock(url):
            errors.append("A stock picture is not used: Google wants photos of your own place and work.")
            continue
        got = _read(url)
        if got is None:
            errors.append("A picture could not be read from the website.")
            continue
        name = " ".join(re.sub(r"[.\\/:]+", " ", p.get("name") or "").split())[:60] or f"{NAMES[category]} from website"  # no dot: it would be read as a file type
        try:
            out = autopilot.add_photos(db, b, [{"name": name, "data": _data(got[0]), "category": category}], extra={"via": "website", "from_url": url})
        except autopilot.AutopilotError as exc:  # the queue is full
            errors.append(str(exc))
            break
        added += out["added"]
        errors += [_said([e]) for e in out["errors"]]
    return {"added": added, "errors": errors}


# ------------------------------------------------------------------------------------------------------------------- the weekly reminder
def remind(db: Session, b: Business) -> dict[str, str]:
    """The weekly step: when a type of photo is missing, tell the owner in the bell, and by email with the phone link when that link opens from anywhere."""
    now = state(db, b)
    if now["status"] != "waiting":
        return {"note": now["note"]}
    miss = missing(db, b)
    title = f"{len(miss)} type{'s' if len(miss) != 1 else ''} of photo missing on Google: {b.name}"[:255]
    since = datetime.now(timezone.utc) - REMIND_QUIET
    if db.scalar(select(Notification.id).where(Notification.business_id == b.id, Notification.title == title, Notification.created_at >= since).limit(1)):
        return {"note": now["note"]}
    body = f"Google has no photo of: {', '.join(miss)}. Take them with a phone, or pick pictures from your website, on the Photos page. Each one waits for your approval."
    n = Notification(business_id=b.id, owner_id=b.owner_id, kind="autopilot", title=title, body=body, link="/media-management?ask=1")
    db.add(n)
    db.commit()
    url = link(b)
    if autopilot.settings(b)["approval_email"] and works_anywhere(url):
        n.emailed = failures.mail(failures.alerts_to(db, b), title, f"{body}\n\nThe link below opens on a phone and takes the photos. It works for {LINK_DAYS} days.", url[len(_base()):])
        db.commit()
    return {"note": f"{now['note']} You were told {'by email' if n.emailed else 'in the app'}."}
