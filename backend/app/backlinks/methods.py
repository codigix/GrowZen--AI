"""How a link opportunity is actually earned, and the page where that is done.

post   - you publish it yourself from your own account (blog and article platforms, profiles, community answers): nothing is sent to anyone.
submit - a listing or directory form you fill in (or a claim page): the site's own submit / add-listing page.
email  - a person decides (a blog, a news site, a business site): you write to them, so the contact or "write for us" page is the place to start.

The first page is known for the well-known platforms (the platform catalogs); for any other site it is looked for on its home page and kept for a week."""
from __future__ import annotations

import re
from urllib.parse import urljoin, urlsplit

from ..services import provider_cache

# Not in the blog catalog but open to anyone to post on.
POST_EXTRA = {"telegra.ph": "https://telegra.ph/", "sites.google.com": "https://sites.google.com/new", "linkedin.com": "https://www.linkedin.com/pulse/",
              "pinterest.com": "https://www.pinterest.com/pin-builder/", "pin.it": "https://www.pinterest.com/pin-builder/", "facebook.com": "https://www.facebook.com/pages/create",
              "instagram.com": "https://business.instagram.com/getting-started", "youtube.com": "https://studio.youtube.com/", "x.com": "https://x.com/compose/post",
              "twitter.com": "https://x.com/compose/post", "quora.com": "https://www.quora.com/", "reddit.com": "https://www.reddit.com/submit", "diigo.com": "https://www.diigo.com/",
              "snapfish.com": None}
LABEL = {"post": "Post it yourself", "submit": "Submit a listing", "email": "Email them"}
_CACHE = "action_page2"
_WORDS = {"submit": ("submit", "add-listing", "add listing", "add your", "list your", "free listing", "add business", "add-business", "get listed", "register", "sign up", "signup", "claim"),
          "contact": ("write for us", "guest post", "contribute", "contact", "get in touch", "reach us", "enquir", "inquir", "advertise", "about")}
_PROBE = {"submit": ("/submit", "/add-listing", "/add-your-business", "/list-your-business", "/free-listing", "/register", "/signup", "/sign-up"),
          "contact": ("/contact", "/contact-us", "/contact-us/", "/get-in-touch", "/contactus", "/write-for-us", "/contribute", "/about", "/about-us")}


def _root(domain: str) -> str:
    return domain.lower().removeprefix("www.")


def _catalogs() -> tuple[dict[str, str], dict[str, str]]:
    from ..services import blog_platforms, citation_sites  # noqa: PLC0415
    post = {_root(c[1]): c[2] for c in blog_platforms.CATALOG}
    post.update({k: v for k, v in POST_EXTRA.items() if v})
    form = {_root(c[2]): c[3] for c in citation_sites.CATALOG if c[4] == "directory"}
    return post, form


def method_of(domain: str, category: str | None) -> dict[str, str | None]:
    """{method, label, url}: how to earn a link from this site and, when known, the exact page to start on (url is None when it has to be looked up)."""
    from ..competitors import intel  # noqa: PLC0415
    from .urls import SUBMISSION_HOST_WORDS  # noqa: PLC0415
    d = _root(domain)
    post, form = _catalogs()
    root = next((k for k in (*post, *POST_EXTRA) if d == k or d.endswith("." + k)), None)
    if root:
        return {"method": "post", "label": LABEL["post"], "url": post.get(root)}
    froot = next((k for k in form if d == k or d.endswith("." + k)), None)
    if froot:
        return {"method": "submit", "label": LABEL["submit"], "url": form[froot]}
    if category == "directory" or intel.is_directory(d) or any(w in d for w in SUBMISSION_HOST_WORDS):
        return {"method": "submit", "label": LABEL["submit"], "url": None}
    if category in ("forum", "social"):
        return {"method": "post", "label": LABEL["post"], "url": None}
    return {"method": "email", "label": LABEL["email"], "url": None}


def find_page(domain: str, kind: str) -> dict[str, str | bool | None]:
    """Look for the page on the site where this is done: the submit / add-listing page (kind submit, post) or the contact / write-for-us page (kind contact). Falls back to the home page."""
    from bs4 import BeautifulSoup  # noqa: PLC0415
    from ..services.net import site_client  # noqa: PLC0415
    kind = "contact" if kind in ("contact", "email") else "submit"
    d = _root(domain)
    if not re.fullmatch(r"([a-z0-9-]+\.)+[a-z]{2,}", d):
        return {"domain": d, "url": None, "found": False}
    hit = provider_cache.get(_CACHE, f"{d}|{kind}", 7)
    if hit:
        return hit
    home = f"https://{d}/"
    best, score = None, 0
    try:
        with site_client(timeout=10) as c:
            r = c.get(home)
        base = str(r.url)
        host0 = _root(urlsplit(base).hostname or d)
        for a in BeautifulSoup(r.text[:3_000_000], "html.parser").find_all("a", href=True):
            href = a["href"].strip()
            if href.startswith(("#", "mailto:", "javascript:", "tel:")):
                continue
            url = urljoin(base, href)
            h = _root(urlsplit(url).hostname or "")
            if not h or not (h == host0 or h == d or h.endswith("." + d) or h.endswith("." + host0) or host0.endswith("." + h)):
                continue
            label = a.get_text(" ", strip=True)
            text = f"{label if len(label) <= 40 else ''} {urlsplit(url).path}".lower()  # a long label is a description of something else
            s = 0
            for i, w in enumerate(_WORDS[kind]):
                if re.search(r"(?<![a-z])" + re.escape(w), text):  # the word starts a word: "contact" is not "account"
                    s = max(s, len(_WORDS[kind]) - i)
            if s > score:
                best, score = url, s
        if not best:  # no link on the home page (a menu built by script): try the usual addresses
            with site_client(timeout=8) as c:
                for pth in _PROBE[kind]:
                    try:
                        x = c.get(f"https://{d}{pth}")
                    except Exception:  # noqa: BLE001
                        continue
                    final = str(x.url)
                    if x.status_code == 200 and urlsplit(final).path.strip("/") and len(x.text) > 800:
                        best = final
                        break
    except Exception:  # noqa: BLE001 - an unreachable site just falls back to its home page
        best = None
    out = {"domain": d, "url": best or home, "found": bool(best), "kind": kind}
    if best:
        provider_cache.put(_CACHE, f"{d}|{kind}", out)  # only a page that was found is kept: a miss is looked for again
    return out
