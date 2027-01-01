"""The products a business shows on its own website, for its Google posts: what to write about, and which page the post's button opens.

Everything here comes from the website itself (photo_requests.gallery). Prices are left out of what the writer sees: a post with a price always needs a person, and a price on a picture goes out of date."""
import re
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlsplit

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import AgentTask, Business

HEADING = ('The title is the heading printed on the picture: at most 6 words, with the main search words in it and what the reader gets, easy to read on a phone. '
           'No full stop, no price, no business name.')
MONEY = re.compile(r"(?:₹|\bRs\.?|\bINR)\s*([\d,]+)", re.I)


def plain(name: str) -> str:
    """Several photos of one product are numbered: "Pink Ghagra Set - 2"."""
    return re.sub(r"\s*[-–]\s*\d+$", "", name or "").strip()


def listed(b: Business) -> list[dict[str, Any]]:
    """{name, page, about, photos} for each product with a page of its own. Empty for a health business, and when the website shows none."""
    from . import auto_publish, photo_requests
    if auto_publish.blocked(b):
        return []
    out: dict[str, dict[str, Any]] = {}
    for x in photo_requests.gallery(b):
        if x.get("page"):
            out.setdefault(x["page"], {"name": plain(x["alt"]), "page": x["page"], "about": x.get("about") or "", "photos": []})["photos"].append(x["url"])
    return list(out.values())


def offered(db: Session, b: Business, limit: int = 15) -> list[dict[str, Any]]:
    """The products for the next posts, the ones shown least in the last weeks first (`shown`: how often). One that had its turn more often than that waits until the others had theirs.
    The website is read without a database connection."""
    from ..db import release_connection
    since = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()
    posts = [{str((d or {}).get("photo_from") or ""), str(((d or {}).get("product") or {}).get("page") or "")} - {""}
             for (d,) in db.execute(select(AgentTask.detail).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_post", AgentTask.status != "rejected"))
             if str((d or {}).get("publish_at") or "9") > since]
    release_connection(db)
    rows = [{**x, "shown": sum(1 for p in posts if x["page"] in p or p.intersection(x["photos"]))} for x in listed(b)]
    least = min((x["shown"] for x in rows), default=0)
    return sorted((x for x in rows if x["shown"] <= least + 1), key=lambda x: x["shown"])[:limit]


def lines(products: list[dict[str, Any]]) -> str:
    """What to add to a writing prompt; empty without products."""
    if not products:
        return ""
    least = min(x.get("shown", 0) for x in products)
    rows = "\n".join(f"{i}. {x['name'][:90]}{' (shown lately)' if x.get('shown', 0) > least else ''}: {' '.join(MONEY.sub(' ', x['about']).split())[:350]}" for i, x in enumerate(products, 1))
    return ("\n\nProducts on the business's own website:\n" + rows + "\nWhen the topic clearly fits one of them, write about that product, with only the facts given here, and give its number in \"product\". "
            "Never use one product for two posts. Take one marked (shown lately) only when no other fits the topic. Give 0 when none fits: a man's suit does not fit a post about lehengas.")


def take(products: list[dict[str, Any]], number: Any) -> dict[str, Any] | None:
    """The product the writer named, as it is kept with the post. `written`: the text is about it, so another photo does not change the button."""
    try:
        n = int(number or 0)
    except (TypeError, ValueError):
        return None
    return {"name": products[n - 1]["name"], "page": products[n - 1]["page"], "written": True} if 1 <= n <= len(products) else None


def _home(url: str | None, b: Business) -> bool:
    """The front page of the business's website, or nothing: no page was chosen for this post."""
    from . import site_guard
    if not url:
        return True
    parts = urlsplit(url if "://" in url else f"https://{url}")
    return not parts.path.strip("/") and not parts.query and site_guard.belongs_to(parts.hostname or "", b.website)


def button(b: Business, url: str | None, product: dict[str, Any] | None, before: dict[str, Any] | None = None) -> str | None:
    """Where the post's button leads: the product's page in place of the website's front page, or of the page of the product shown before. Any other address was chosen on purpose and stays."""
    return product["page"] if product and (_home(url, b) or (before or {}).get("page") == url) else url


def of_photo(b: Business, photo: str | None) -> dict[str, Any] | None:
    """The product this website photo shows."""
    try:
        return next((x for x in listed(b) if photo in x["photos"]), None) if photo else None
    except Exception:  # noqa: BLE001 - the picture is made all the same
        return None


# ------------------------------------------------------------------------------------------------------------------- the price
LINE = re.compile(r"^(?:Rent|Price): ₹[\d,]+(?: \(was ₹[\d,]+\))?(?: \(plus refundable deposit\))?$", re.M)


def rupees(n: int) -> str:
    """1699 -> ₹1,699 and 125000 -> ₹1,25,000, as it is written in India."""
    s = str(int(n))
    head, tail = s[:-3], s[-3:]
    while len(head) > 2:
        head, tail = head[:-2], f"{head[-2:]},{tail}"
    return f"₹{head},{tail}" if head else f"₹{tail}"


def price(page: str) -> dict[str, Any] | None:
    """{amount, label, deposit}: the price on the product's own page, read now. None when the page gives no clear one.
    It counts only when the page's product data for Google and the words a visitor reads say the same. Raises when the page cannot be opened."""
    import json
    from bs4 import BeautifulSoup
    from .net import site_client
    with site_client(20) as c:
        r = c.get(page)
    if r.status_code in (404, 410):
        return None
    r.raise_for_status()
    soup = BeautifulSoup(r.text, "html.parser")
    found: set[int] = set()
    for tag in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(tag.string or "")
        except ValueError:
            continue
        for x in (data.get("@graph") or [data]) if isinstance(data, dict) else data if isinstance(data, list) else []:
            if not isinstance(x, dict) or x.get("@type") != "Product":
                continue
            for o in x["offers"] if isinstance(x.get("offers"), list) else [x.get("offers")]:
                if isinstance(o, dict) and o.get("priceCurrency") == "INR" and "OutOfStock" not in str(o.get("availability")):
                    try:
                        found.add(round(float(str(o.get("price")).replace(",", ""))))
                    except ValueError:
                        continue
    for tag in soup(["script", "style"]):
        tag.decompose()
    text = " ".join(soup.get_text(" ").split())
    if len(found) != 1 or (amount := found.pop()) <= 0:
        return None
    seen = next((m for m in MONEY.finditer(text) if m.group(1).replace(",", "") == str(amount)), None)
    if seen is None:
        return None
    return {"amount": amount, "label": "Rent" if re.search(r"\brent", text[max(0, seen.start() - 40):seen.start()], re.I) else "Price", "deposit": bool(re.search(r"deposit.{0,40}refundable|refundable.{0,20}deposit", text, re.I))}


def price_for(b: Business, page: str) -> dict[str, Any] | None:
    """The price of a product: the website's own, else the one the owner typed in for it (`typed`). A page that is gone has none. Raises when the page cannot be opened."""
    if real := price(page):
        return real
    from .autopilot import settings
    return typed(settings(b)["prices"].get(page))


def typed(x: dict[str, Any] | None) -> dict[str, Any] | None:
    return {"amount": int(x["amount"]), "label": x["label"], "deposit": False, "typed": True} if x else None


def missing(b: Business) -> list[str]:
    """The products that have no price anywhere: posts about them say none until the owner adds it."""
    rows = listed(b)[:40]
    found = prices(b, [x["page"] for x in rows], failed := [])
    return [x["name"] for x in rows if x["page"] not in found and x["page"] not in failed]


def remind(db: Session, b: Business) -> bool:
    """Ask for the prices the website does not show: in the bell, and by email when those are on. Once a month for the same products."""
    from datetime import datetime, timedelta, timezone
    from ..db import release_connection
    from ..models import Notification
    from . import autopilot, failures
    release_connection(db)
    names = missing(b)
    if not names:
        return False
    title = f"Add the price of {names[0] if len(names) == 1 else f'{len(names)} products'}: {b.name}"[:255]
    since = datetime.now(timezone.utc) - timedelta(days=30)
    if db.scalar(select(Notification.id).where(Notification.business_id == b.id, Notification.title == title, Notification.created_at >= since).limit(1)):
        return False
    body = f"Your website shows no clear price for: {', '.join(names[:8])}{' and more' if len(names) > 8 else ''}. Type it in once, and the posts about it show it. Until then they go out without a price."
    n = Notification(business_id=b.id, owner_id=b.owner_id, kind="autopilot", title=title, body=body, link=PRICES)
    db.add(n)
    db.commit()
    if autopilot.settings(b)["approval_email"]:
        n.emailed = failures.mail(failures.alerts_to(db, b), title, body, PRICES)
        db.commit()
    return True


PRICES = "/gmb-automation?tab=settings&open=prices"


def prices(b: Business, pages: list[str], failed: list[str] | None = None) -> dict[str, dict[str, Any]]:
    """The prices of these products, read together. A page that does not open is left out (and named in `failed`)."""
    from concurrent.futures import ThreadPoolExecutor

    def one(page: str) -> dict[str, Any] | None:
        try:
            return price_for(b, page)
        except Exception:  # noqa: BLE001
            if failed is not None:
                failed.append(page)
            return None
    pages = list(dict.fromkeys(pages))
    with ThreadPoolExecutor(4) as pool:
        return {u: x for u, x in zip(pages, pool.map(one, pages)) if x}


def price_line(x: dict[str, Any], now: int | None = None) -> str:
    """The price on a line of its own. `now`: the lower price of an offer."""
    return f"{x['label']}: {rupees(now if now is not None else x['amount'])}" + (f" (was {rupees(x['amount'])})" if now is not None else "") + (" (plus refundable deposit)" if x["deposit"] else "")


def with_price(body: str, line: str | None) -> str:
    """The text with this price line above its hashtags, in place of any older one."""
    text = without_price(body)
    if not line:
        return text
    m = re.search(r"\n\n(?=#\w)", text)
    return f"{text[:m.start()]}\n\n{line}{text[m.start():]}" if m else f"{text}\n\n{line}"


def without_price(body: str | None) -> str:
    return re.sub(r"\n{3,}", "\n\n", LINE.sub("", body or "")).strip()


def on_picture(body: str | None) -> str | None:
    """What the picture says about the price: always what the text says."""
    m = LINE.search(body or "")
    return m.group(0).replace(" (plus refundable deposit)", "").replace(":", "", 1) if m else None


def unproved(text: str | None, detail: dict[str, Any] | None) -> str:
    """The text without the price line the app itself read from the website: whatever price is left was written by someone."""
    line = ((detail or {}).get("price") or {}).get("line")
    return (text or "").replace(line, "") if line else text or ""
