"""Business listings (citations): the sites that matter, where to add a business on each, and how a listing page is checked.

A citation is the business's name, address and phone (NAP) on another site. They must match the Google Business Profile exactly.
Listings are added by a person (the link of the listing) and the page is checked here: Google has no API that finds listings.
"""
import re
from typing import Any

from . import countries, site_guard
from .net import site_client

# key, label, domain, where to add the business, kind, countries it applies to (None = everywhere)
CATALOG: list[tuple[str, str, str, str, str, list[str] | None]] = [
    ("google", "Google Business Profile", "google.com", "https://business.google.com/create", "core", None),
    ("bing", "Bing Places", "bing.com", "https://www.bingplaces.com/", "core", None),
    ("apple", "Apple Business Connect", "apple.com", "https://businessconnect.apple.com/", "core", None),
    ("facebook", "Facebook", "facebook.com", "https://www.facebook.com/pages/create", "social", None),
    ("instagram", "Instagram", "instagram.com", "https://business.instagram.com/getting-started", "social", None),
    ("linkedin", "LinkedIn", "linkedin.com", "https://www.linkedin.com/company/setup/new/", "social", None),
    ("justdial", "Justdial", "justdial.com", "https://www.justdial.com/Free-Listing", "directory", ["IN"]),
    ("sulekha", "Sulekha", "sulekha.com", "https://www.sulekha.com/post-free-business-listing", "directory", ["IN"]),
    ("indiamart", "IndiaMART", "indiamart.com", "https://seller.indiamart.com/", "directory", ["IN"]),
    ("tradeindia", "TradeIndia", "tradeindia.com", "https://www.tradeindia.com/seller-registration/", "directory", ["IN"]),
    ("magicpin", "magicpin", "magicpin.in", "https://magicpin.in/merchant/", "directory", ["IN"]),
    ("yellowpages", "Yellow Pages", "yellowpages.com", "https://www.yellowpages.com/claim", "directory", ["US", "CA"]),
    ("yelp", "Yelp", "yelp.com", "https://biz.yelp.com/signup", "directory", ["US", "CA", "GB", "AU"]),
    ("foursquare", "Foursquare", "foursquare.com", "https://foursquare.com/add-place", "directory", None),
]
BY_KEY = {c[0]: c for c in CATALOG}
KINDS = {"core": "Core listing", "social": "Social profile", "directory": "Directory"}
STATUSES = ("listed", "inconsistent", "missing", "pending", "unchecked")  # unchecked: the page could not be read, so nothing is known either way
OWNER_HOSTS = ("bingplaces.com", "business.google.com", "businessconnect.apple.com", "biz.yelp.com", "buyer.indiamart.com", "seller.indiamart.com",
               "business.apple.com", "business.facebook.com", "business.instagram.com")
OWNER_PATHS = (("bing.com", "/forbusiness"), ("justdial.com", "/jd-business"))  # account pages that live on the public site's own address
ALIASES = {"facebook": ("fb.com", "fb.me"), "instagram": ("instagr.am",), "linkedin": ("lnkd.in",), "justdial": ("jsdl.in",), "foursquare": ("4sq.com",), "yelp": ("yelp.co.uk", "yelp.ca", "yelp.com.au")}  # other addresses of the same site
GONE = (404, 410)  # the only error codes that say the page is not there; others (429, 999, 403, 5xx) mean the site would not show it to us


def key_of(label: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (label or "").lower())


def catalog_for(country: str | None, audit_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The listing sites to track for a business in this country, plus any site the automatic check reported that is not in the catalog."""
    c = countries.code(country)
    out = [{"key": k, "label": label, "domain": dom, "submit_url": url, "kind": kind} for k, label, dom, url, kind, only in CATALOG if only is None or c in only]
    known = {x["key"] for x in out}
    for r in audit_rows:
        k = key_of(r.get("directory"))
        if k and k not in known:
            known.add(k)
            out.append({"key": k, "label": r.get("directory"), "domain": "", "submit_url": None, "kind": "directory"})
    return out


OWN_AGENT = re.compile(r"CodigixSEOAuditBot[^)\"'<]*\)?", re.I)


def fetch_page(url: str) -> tuple[int, str]:
    """(status code, page text) of a listing page, fetched through the SSRF-safe client."""
    with site_client(timeout=12) as c:
        r = c.get(url)
        return r.status_code, r.text[:400_000]


def _brand_forms(name: str) -> list[str]:
    """The ways a business is really written on other sites: its full name, the part before a dash or colon ("Codigix Infotech – Healthcare Marketing Agency"
    is "Codigix Infotech"), and its first word ("Codigix"), each reduced to letters and digits."""
    flat = lambda t: re.sub(r"[^a-z0-9]", "", t.lower())
    head = re.split(r"\s[-–—|:]\s|[:|]", name or "")[0]
    words = re.findall(r"[A-Za-z0-9]+", head)
    forms = [flat(name), flat(head)]
    if len(words) >= 2:
        forms.append(flat(" ".join(words[:2])))
    if words and len(words[0]) >= 5:
        forms.append(flat(words[0]))
    return [f for f in dict.fromkeys(forms) if f]


def _address_ok(address: str | None, text: str, flat: str) -> bool | None:
    """Does the page carry the profile's address? The postal code is the proof when there is one, else the first words of the address. None when there is no address to compare."""
    if not (address or "").strip():
        return None
    pin = re.search(r"(?<!\d)\d{5,6}(?!\d)", address)
    if pin:
        return pin.group(0) in re.sub(r"[^0-9a-z]", "", text.lower())
    words = [re.sub(r"[^a-z0-9]", "", w) for w in re.findall(r"[A-Za-z0-9]{3,}", address.lower())][:3]
    return bool(words) and all(w in flat for w in words)


def _unchecked(note: str) -> dict[str, Any]:
    return {"status": "unchecked", "found": None, "note": note}


REFUSED = (401, 403, 405, 429, 999)  # the site turns automatic readers away (LinkedIn answers 999); the page itself is usually fine
NO_AUTO_CHECKS = "This site doesn't allow automatic checks. Open the link, and if the details are right, press It is correct."
_NOT_READ = (NO_AUTO_CHECKS, "The site did not let us read this page", "The site could not open this page just now")  # the second is the wording used before


def only_says_not_read(note: str | None) -> bool:
    """The note says nothing about the listing, only that we could not read its page."""
    return (note or "").startswith(_NOT_READ)


def _owner_dashboard(url: str) -> bool:
    """An account or management page: it needs the owner's sign-in and is not the public listing."""
    from urllib.parse import urlsplit
    u = urlsplit(url)
    host = (u.hostname or "").removeprefix("www.")
    path = u.path.lower().rstrip("/")
    if host in OWNER_HOSTS or any(host == h and path.startswith(p) for h, p in OWNER_PATHS):
        return True
    for c in CATALOG:  # the page where a business is added is not a listing either
        s = urlsplit(c[3])
        if host == (s.hostname or "").removeprefix("www.") and path and path == s.path.lower().rstrip("/"):
            return True
    return False


ACCOUNT_NOTE = "This is your account page on this site, which only you can open. Paste the link of the public listing that customers see."


def link_problem(key: str, url: str) -> str | None:
    """Why this address cannot be the public listing on this site, or None when it can be."""
    from urllib.parse import urlsplit
    if _owner_dashboard(url):
        return ACCOUNT_NOTE
    site = BY_KEY.get(key)
    host = (urlsplit(url).hostname or "").lower()
    if site and not any(host == d or host.endswith("." + d) for d in (site[2], *ALIASES.get(key, ()))):
        return f"This link is not on {site[2]}. Paste the link of your listing on {site[1]}."
    return None


def check_listing(business: Any, url: str, page: tuple[int, str] | None = None, others: tuple[str, ...] | list[str] = ()) -> dict[str, Any]:
    """Open the listing page and compare it with the business.
    Evidence: the business's name (as written in full, or as its short brand name), its website address, and its phone number. Page text and the page's own
    title and description are read, with entities decoded. A directory must also show the phone; a social profile needs only the name or the website
    (a profile's bio does not have to carry a number).
    Returns {status, found: {name, phone}, note}. status: unchecked (the page could not be read), listed, inconsistent (page found but the phone is not what the profile says), missing (the page does not mention the business)."""
    from html import unescape
    from urllib.parse import urlsplit
    if _owner_dashboard(url):
        return _unchecked(ACCOUNT_NOTE)
    code, html = page if page is not None else fetch_page(url)
    html = OWN_AGENT.sub(" ", html)  # Facebook and Instagram write the visitor's browser name into the page: ours carries a website and a brand that are not the page's
    if code in GONE:
        return {"status": "missing", "found": None, "note": f"The page answered with an error ({code}). Check the link."}
    if code >= 400:
        return _unchecked(NO_AUTO_CHECKS if code in REFUSED else f"The site could not open this page just now (error {code}). Check again later, or open the link, and if the details are right, press It is correct.")
    meta = " ".join(re.findall(r"""<meta[^>]+(?:name|property)=["'](?:description|og:description|og:title|twitter:description)["'][^>]+content=["']([^"']*)["']""", html, re.I))
    text = unescape(re.sub(r"<[^>]+>", " ", html) + " " + meta)
    flat = re.sub(r"[^a-z0-9]", "", text.lower())
    forms = _brand_forms(getattr(business, "name", "") or "")
    full, short = (forms[0] if forms else ""), forms[1:]
    host = (urlsplit(getattr(business, "website", None) or "").hostname or "").lower().removeprefix("www.")
    site_hit = site_guard.mentions_host(text, host)
    other = next((h for h in others if site_guard.mentions_host(text, h)), None)
    if other and not site_hit:  # the page is the listing of the owner's other website: the shared brand word or phone must not make it this project's
        return {"status": "missing", "found": {"name": None, "phone": None, "address": None}, "note": f"This page shows {other}, another of your websites, not {host or 'this project'}. Add this project's own listing."}
    country = getattr(business, "country", None)
    mine = countries.national(getattr(business, "phone", None), country)
    runs = re.findall(r"(?<!\d)\+?\d[\d\s().-]{6,17}\d(?!\d)", text)
    phones = [m.strip() for m in runs if 7 <= len(re.sub(r"\D", "", m)) <= 15 and not re.match(r"(19|20)\d\d[-.]\d\d?[-.]\d\d?(?!\d)", m)]  # an 18-digit number is an id, not a phone
    phone_hit = bool(mine) and any(countries.same_phone(mine, p, country) for p in phones)
    name_hit = bool(full) and full in flat
    brand_hit = any(f in flat for f in short)  # the short brand name counts when the website or the phone confirms it is the same business
    title = re.search(r"<title[^>]*>(.*?)</title>", html, re.I | re.S)
    found = {"name": re.sub(r"\s+", " ", unescape(title.group(1))).strip()[:140] if title else None, "phone": next(iter(phones), None), "address": None}
    is_social = any(c[4] == "social" and c[2] in (urlsplit(url).hostname or "") for c in CATALOG)
    found["address_ok"] = None if is_social else _address_ok(getattr(business, "address", None), text, flat)
    if is_social:
        found["phone"] = next((p for p in phones if countries.same_phone(mine, p, country)), None) if mine else None  # a social page's stray numbers are ids, not its phone
    if not (name_hit or (brand_hit and (site_hit or phone_hit or is_social)) or (site_hit and is_social)):
        if re.search(r"\b(log ?in|sign ?(in|up))\b", found["name"] or "", re.I):
            return _unchecked("This link opened a sign-in page, not the listing. Paste the link of the public listing that customers see.")
        return {"status": "missing", "found": found, "note": "The business name is not on this page. Check it is the right listing."}
    how = "name" if name_hit else "brand name" + (" and website" if site_hit else " and phone" if phone_hit else "")
    if is_social:
        proof = name_hit or site_hit or phone_hit
        return {"status": "listed", "found": found, "note": f"The {how} {'match' if ' and ' in how else 'matches'} the profile."
                + ("" if proof else " Instagram, Facebook and LinkedIn do not show a website or phone to automatic checks, so make sure this profile is yours.")}
    if mine and not phone_hit:
        return {"status": "inconsistent", "found": found, "note": "The page does not show the profile's phone number. Correct the listing."}
    return {"status": "listed", "found": found, "note": "The " + how + (" and phone match" if mine else " matches") + " the profile."}
