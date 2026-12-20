"""Safety checks for what the SEO autopilot may do without a person: each answers (ok, reason). A change that fails stays waiting for a person, with the reason."""
from __future__ import annotations

import re
from typing import Any

from ..models import Business

STOP = {"the", "and", "for", "with", "near", "best", "in", "on", "of", "a", "an", "to", "me", "my", "your", "our", "you", "is", "are"}


def _words(t: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]{3,}", (t or "").lower()) if w not in STOP}


def business_words(b: Business) -> set[str]:
    out = _words(" ".join([b.name or "", b.primary_category or "", " ".join(s.get("name", "") for s in (b.services or []) if isinstance(s, dict))]))
    brief = getattr(b, "business_brief", None) or {}
    for k in ("offerings", "customer_search_terms"):
        out |= _words(" ".join(str(x) for x in brief.get(k) or []))
    sv = ((b.seo_autopilot or {}).get("services") or {})
    out |= _words(" ".join(r.get("service", "") for r in sv.get("rows") or []))
    return out


def keyword_ok(b: Business, kw: str) -> tuple[bool, str]:
    """A keyword may be tracked automatically only when it is about what the business sells and reads like a search."""
    n = len(kw.split())
    if n < 2 or n > 7:
        return False, "a search of 2 to 7 words is expected"
    if not (_words(kw) & business_words(b)):
        return False, "it shares no word with the business's services, category or customers' searches"
    if re.search(r"\b(unforgettable|amazing|ultimate|perfect|dream|magical)\b", kw, re.I) and n <= 4 and not re.search(r"\b(rent|rental|hire|buy|price|near|in)\b", kw, re.I):
        return False, "it reads like a slogan, not a search"
    return True, ""


def meta_ok(fields: dict[str, Any]) -> tuple[bool, str]:
    """A page title and description may go live automatically only when they are the right length and say what the page is about."""
    t, d = (fields.get("title") or "").strip(), (fields.get("description") or "").strip()
    if t and not 20 <= len(t) <= 65:
        return False, f"the title is {len(t)} characters (20 to 65 is expected)"
    if d and not 70 <= len(d) <= 170:
        return False, f"the description is {len(d)} characters (70 to 170 is expected)"
    kw = fields.get("focus_keyword") or ""
    if kw and t and not (_words(kw) & _words(t)):
        return False, "the title does not contain the page's main keyword"
    if re.search(r"\[[^\]]+\]|lorem ipsum|undefined|null", t + " " + d, re.I):
        return False, "it contains a template placeholder"
    return True, ""
