"""The meta title and description engine, the same for every project.

For one page it (1) reads the situation: page type, search intent, the main keyword, whether a place matters, whether the site adds its brand name itself; (2) gets several
candidate titles and descriptions, written with different structures; (3) scores each one and the page's current one with the same internal quality score; (4) picks the strongest
and only proposes a change when it is clearly better than what the page has now. Nothing is forced into a title: the brand, the place and the keyword each go in only when the
analysis says they help. Length is judged by how wide the text is drawn in the results page (pixels), not by a fixed character count.

The scoring and the decisions are plain functions (tested without AI). The AI only writes candidates; if it is not available the engine builds a few from the page's own words.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

from . import keyword_intel as ki
from . import topic_validation as tv

TITLE_PX = 600          # Google cuts a title drawn wider than about this (desktop)
DESC_PX = 960           # a meta description is cut at about this width (desktop, two lines of the smaller font)
MARGIN = 6              # a proposal must beat the current text by this many points to replace it
STOP = {"a", "an", "the", "in", "on", "at", "for", "of", "to", "and", "or", "with", "your", "our", "is", "are", "me", "near", "best", "from", "by"}
CTA = re.compile(r"\b(book|call|visit|browse|get|shop|compare|learn|find|choose|discover|see|explore|order|rent|buy|contact|start|read|check|ask|request|try)\b", re.I)
HOW = re.compile(r"\b(how|what|why|when|which|guide|tips|ideas|checklist|vs|versus|ways|explained)\b", re.I)
BUY = re.compile(r"\b(buy|rent|hire|book|price|cost|order|shop|sale|near|quote|service|services|online|delivery)\b", re.I)


# --------------------------------------------------------------------------------------------------------------------------------------------- measuring
def width(text: str, scale: float = 1.0) -> float:
    """Approximate width in pixels of the text in the results page (Arial-like, 20 px for a title; `scale` 0.7 for the description's smaller font)."""
    w = 0.0
    for ch in text or "":
        if ch in "iIl.,:;|'!`":
            w += 5.5
        elif ch == " ":
            w += 5.6
        elif ch in "mwMW":
            w += 15.5
        elif ch.isupper():
            w += 13.4
        elif ch.isdigit():
            w += 11.1
        elif ch in "-–—/()[]":
            w += 7.5
        elif ch in "&@%#":
            w += 16.0
        else:
            w += 10.3
    return w * scale


def title_width(t: str) -> float:
    return width(t)


def desc_width(t: str) -> float:
    return width(t, 0.7)


def _words(text: str) -> list[str]:
    return [w for w in tv.normalize(text).split() if w]


def _content_stems(text: str) -> list[str]:
    return [ki._stem(w) for w in _words(text) if w not in STOP]


def similarity(a: str, b: str) -> float:
    """0-1 overlap of the content words of two texts."""
    x, y = set(_content_stems(a)), set(_content_stems(b))
    return len(x & y) / len(x | y) if x and y else 0.0


def strip_brand(text: str, brand: str | None) -> str:
    """Take the brand name off the end or start of a title ("… | Brand", "Brand - …")."""
    first = re.escape((brand or "").split()[0]) if brand else ""
    if not first or not text:
        return text or ""
    t = re.sub(r"(\s*[|\-–—:]\s*" + first + r"\b[^|\-–—]*)+\s*$", "", text, flags=re.I).strip()
    return re.sub(r"^\s*" + first + r"\b[^|\-–—:]*[|\-–—:]\s*", "", t, flags=re.I).strip() or t


def site_adds_brand(titles: list[str], brand: str | None) -> bool:
    """True when most pages of the site end their title with the brand: the website puts it there itself, so a generated title must not."""
    first = (brand or "").split()[0].lower() if brand else ""
    ts = [t for t in titles if t]
    if not first or len(ts) < 4:
        return False
    return sum(1 for t in ts if re.search(r"[|\-–—]\s*" + re.escape(first) + r"\b[^|\-–—]*$", t, re.I)) / len(ts) >= 0.6


# --------------------------------------------------------------------------------------------------------------------------------------------- the situation
def situation(page: dict[str, Any], b: Any, primary: str, intent: str | None, all_titles: list[str], mapped_intent: str | None = None) -> dict[str, Any]:
    """What this page needs from its title, decided from the page, the business and the search."""
    ptype = ki.page_type({"url": page.get("url") or "/", "schema_types": page.get("schema_types") or []})
    city = (getattr(b, "city", None) or "").strip()
    kw_words = set(_content_stems(primary))
    place_in_kw = bool(city) and ki._stem(city.lower().split()[0]) in kw_words
    inten = (mapped_intent or intent or "").lower() or ("local" if re.search(r"\bnear\b|\bin [a-z]+", primary or "") and city else "commercial")
    local_business = bool(city) and bool(getattr(b, "address", None) or getattr(b, "place_id", None) or inten == "local")
    # a place helps a local-intent or shop/service page; a guide or a general article does not need one
    want_place = bool(city) and not place_in_kw and (inten in ("local", "transactional", "commercial") and ptype in ("service", "product", "home") and local_business)
    adds = site_adds_brand(all_titles, getattr(b, "name", None))
    brand_helps = ptype in ("home", "info") or inten == "navigational"
    return {"page_type": ptype, "intent": inten, "city": city, "want_place": want_place, "place_in_keyword": place_in_kw, "site_adds_brand": adds,
            "brand": (None if adds else (getattr(b, "name", None) or None)), "brand_name": getattr(b, "name", None) or None, "brand_helps": brand_helps and not adds}


def explain(sit: dict[str, Any]) -> list[str]:
    out = [f"A {sit['page_type']} page with {sit['intent']} intent."]
    out.append("The website adds its brand name to every title itself, so it is not written into the title." if sit["site_adds_brand"] else
               ("The brand name may go in: it helps on this kind of page." if sit["brand_helps"] else "The brand name only goes in when there is room: it does not help this kind of page."))
    out.append(f"The place ({sit['city']}) goes in: it is a local search for a shop or service." if sit["want_place"] else
               ("The keyword already names the place." if sit["place_in_keyword"] else "No place is added: it is not a local-intent page."))
    return out


# --------------------------------------------------------------------------------------------------------------------------------------------- scoring
def _stuffing(text: str) -> int:
    """How many content words appear more than once."""
    seen: dict[str, int] = {}
    for w in _content_stems(text):
        seen[w] = seen.get(w, 0) + 1
    return sum(1 for n in seen.values() if n > 1)


def score_title(title: str, primary: str, sit: dict[str, Any], page_words: set[str], others: list[str], brand: str | None = None) -> dict[str, Any]:
    """0-100 with the parts, so every score can be explained. `others` are the titles of the site's other pages (brand removed)."""
    t = (title or "").strip()
    if not t:
        return {"score": 0, "parts": {}, "notes": ["No title."]}
    notes: list[str] = []
    stems, kstems = _content_stems(t), _content_stems(primary)
    cover = len(set(kstems) & set(stems)) / len(set(kstems)) if kstems else 0.5
    pos = 1.0
    if kstems:
        idx = [i for i, w in enumerate(stems) if w in kstems]
        pos = 1.0 if idx and idx[0] <= max(2, len(stems) // 3) else 0.4 if idx else 0.0
    core = " ".join(w for w in _words(primary) if ki._stem(w) != ki._stem((sit.get("city") or "~").lower().split()[0]) and w not in ("near", "me"))
    exact = 1.0 if core and core in " ".join(_words(t)) else 0.0  # the phrase people type, as they type it
    kw = 17 * cover + 4 * pos + 4 * exact
    if cover >= 1 and not exact and len(core.split()) > 1:
        notes.append("The words are there but not as the phrase people search for.")
    if cover < 1:
        notes.append("The main keyword is not fully in the title.")
    inten = sit["intent"]
    if sit["page_type"] == "blog" or inten == "informational":
        fit = 15 if HOW.search(t) else 9
        if fit < 15:
            notes.append("A guide title reads better as a question or promise (how, what, why, guide).")
    elif inten in ("transactional", "commercial", "local"):
        fit = 15 if BUY.search(t) or sit["page_type"] in ("home", "info") else 10
    else:
        fit = 12
    px = title_width(t)
    wid = 15 if 330 <= px <= TITLE_PX else 11 if 220 <= px < 330 else 7 if TITLE_PX < px <= TITLE_PX + 40 else 2
    if px > TITLE_PX:
        notes.append(f"It is about {round(px)} px wide: Google would cut it (limit ≈{TITLE_PX}).")
    elif px < 220:
        notes.append("It is very short: the space in the results is not used.")
    read = 15
    st = _stuffing(t)
    read -= 5 * min(st, 3)
    if st:
        notes.append("A word is repeated: it reads as keyword stuffing.")
    if len(re.findall(r"[|\-–—:]", t)) > 2:
        read -= 4
        notes.append("Too many separators.")
    if re.search(r"\b[A-Z]{4,}\b", t):
        read -= 3
    if sorted(set(_content_stems(t))) == sorted(set(kstems)) or (kstems and set(stems) <= set(kstems)):
        read -= 12
        notes.append("It is only the keyword, with nothing about what the page offers.")
    others_clean = [strip_brand(o, brand) for o in others if o]
    sim = max((similarity(t, o) for o in others_clean), default=0.0)
    uniq = 15 * (1 - sim)
    if sim >= 0.7:
        notes.append("Almost the same as another page's title.")
    shape = " ".join(_words(t)[:2]), " ".join(_words(t)[-2:])
    same_shape = sum(1 for o in others_clean if " ".join(_words(o)[-2:]) == shape[1] and shape[1]) + sum(1 for o in others_clean if " ".join(_words(o)[:2]) == shape[0] and shape[0])
    if same_shape >= 3:
        uniq -= 4
        notes.append("It follows the same pattern as several other titles.")
    extra = [w for w in stems if w not in kstems and w in page_words]
    spec = 10 if len(set(extra)) >= 2 else 6 if extra else 0
    if not spec and kstems:
        notes.append("It says nothing from the page beyond the keyword.")
    pb = 5.0
    low = t.lower()
    city = (sit.get("city") or "").lower()
    has_place = bool(city) and city.split()[0] in low
    if sit["want_place"] and not has_place:
        pb -= 2
    if not sit["want_place"] and not sit["place_in_keyword"] and has_place:
        pb -= 1
    has_brand = bool(brand) and brand.split()[0].lower() in low
    if has_brand and not sit["brand_helps"]:
        pb -= 2 if px > TITLE_PX - 80 else 1
    if sit["site_adds_brand"] and has_brand:
        pb -= 3
        notes.append("The website adds the brand itself: it would show twice.")
    total = max(0.0, min(100.0, kw + fit + wid + max(read, 0) + max(uniq, 0) + spec + max(pb, 0)))
    return {"score": round(total), "parts": {"keyword": round(kw), "intent_fit": fit, "width": wid, "readability": max(read, 0), "unique": round(max(uniq, 0)), "specific": spec, "place_brand": max(pb, 0)},
            "notes": notes, "pixels": round(px)}


def score_description(desc: str, primary: str, sit: dict[str, Any], page_words: set[str], others: list[str]) -> dict[str, Any]:
    d = (desc or "").strip()
    if not d:
        return {"score": 0, "parts": {}, "notes": ["No description."]}
    notes: list[str] = []
    stems, kstems = _content_stems(d), _content_stems(primary)
    cover = len(set(kstems) & set(stems)) / len(set(kstems)) if kstems else 0.5
    kw = 20 * cover
    cta = 15 if CTA.search(d) else 5
    if cta < 15:
        notes.append("No call to action (a reason to click).")
    px = desc_width(d)
    wid = 20 if 560 <= px <= DESC_PX else 12 if 400 <= px < 560 else 8 if DESC_PX < px <= DESC_PX + 60 else 2
    if px > DESC_PX:
        notes.append("Too long: it would be cut in the results.")
    elif px < 400:
        notes.append("Short: there is room to say more.")
    read = 15 - 5 * min(_stuffing(d) - 2 if _stuffing(d) > 2 else 0, 3)
    if len(re.findall(r"[!]", d)) > 1:
        read -= 3
    sim = max((similarity(d, o) for o in others if o), default=0.0)
    uniq = 15 * (1 - sim)
    if sim >= 0.6:
        notes.append("Close to another page's description.")
    extra = [w for w in stems if w not in kstems and w in page_words]
    spec = 15 if len(set(extra)) >= 4 else 9 if len(set(extra)) >= 2 else 3
    if spec < 9:
        notes.append("It uses few facts from the page.")
    total = max(0.0, min(100.0, kw + cta + wid + max(read, 0) + max(uniq, 0) + spec + 15 * (1 if re.search(r"[.!?]$", d) else 0.5)))
    return {"score": round(total), "parts": {"keyword": round(kw), "call_to_action": cta, "width": wid, "readability": max(read, 0), "unique": round(max(uniq, 0)), "specific": spec}, "notes": notes, "pixels": round(px)}


# --------------------------------------------------------------------------------------------------------------------------------------------- candidates
def fallback_titles(primary: str, headings: list[str], sit: dict[str, Any]) -> list[str]:
    """Titles built from the page's own words when AI is not available: the keyword plus a differentiator taken from its headings, with the place only when it helps."""
    k = " ".join(w.capitalize() if w not in STOP else w for w in primary.split())
    kst = set(_content_stems(primary))
    diffs = []
    for h in headings:
        extra = [w for w in h.split() if ki._stem(w.lower().strip(",.:;")) not in kst and w.lower() not in STOP and len(w) > 3]
        if len(extra) >= 2:
            diffs.append(" ".join(extra[:4]).strip(",.:;"))
    city = sit.get("city") if sit.get("want_place") else ""
    out = []
    for d in diffs[:3]:
        out += [f"{k}: {d}", f"{d} for {k}"]
        if city:
            out.append(f"{k} in {city}: {d}")
    if city:
        out.append(f"{k} in {city}")
    return list(dict.fromkeys(out))[:6]


def fallback_descriptions(primary: str, headings: list[str], sit: dict[str, Any]) -> list[str]:
    city = f" in {sit['city']}" if sit.get("want_place") else ""
    h = next((x for x in headings if len(x) > 20), "")
    return [f"{primary.capitalize()}{city}. {h[:90].rstrip('.')}. Browse the page and get in touch to book."] if h else []


# --------------------------------------------------------------------------------------------------------------------------------------------- choosing
def choose(primary: str, sit: dict[str, Any], page: dict[str, Any], others_titles: list[str], others_desc: list[str], titles: list[str], descs: list[str],
           page_words: set[str], current_title: str, current_desc: str) -> dict[str, Any]:
    brand = sit.get("brand_name")
    cur_t = score_title(strip_brand(current_title, brand) if sit["site_adds_brand"] else current_title, primary, sit, page_words, others_titles, brand)
    cur_d = score_description(current_desc, primary, sit, page_words, others_desc)
    cand_t = []
    for t in dict.fromkeys(x.strip() for x in titles if x and x.strip()):
        if sit["site_adds_brand"]:
            t = strip_brand(t, brand)
        s = score_title(t, primary, sit, page_words, others_titles, brand)
        cand_t.append({"text": t, **s})
    cand_d = [{"text": d, **score_description(d, primary, sit, page_words, others_desc)} for d in dict.fromkeys(x.strip() for x in descs if x and x.strip())]
    cand_t.sort(key=lambda x: -x["score"])
    cand_d.sort(key=lambda x: -x["score"])
    bt, bd = (cand_t[0] if cand_t else None), (cand_d[0] if cand_d else None)
    need = lambda now: MARGIN if now < 70 else 2 * MARGIN  # noqa: E731  (a text that is already good is not replaced for a small gain)
    take_t = bool(bt) and bt["score"] >= cur_t["score"] + need(cur_t["score"])
    take_d = bool(bd) and bd["score"] >= cur_d["score"] + need(cur_d["score"])
    return {"title": bt["text"] if take_t else current_title, "title_changed": take_t, "description": bd["text"] if take_d else current_desc, "description_changed": take_d,
            "quality": {"title": {"now": cur_t["score"], "proposed": bt["score"] if bt else None, "kept_current": not take_t}, "description": {"now": cur_d["score"], "proposed": bd["score"] if bd else None, "kept_current": not take_d}},
            "current": {"title": cur_t, "description": cur_d}, "title_options": cand_t[:6], "description_options": cand_d[:5], "decisions": explain(sit)}


def remember(old_plan: dict[str, Any] | None, new_plan: dict[str, Any], previous: dict[str, str] | None = None, source: str = "engine") -> dict[str, Any]:
    """Keep every version of a page's title and description: the plan stores its history, newest last, so nothing that was proposed or replaced is lost."""
    hist = list((old_plan or {}).get("history") or new_plan.get("history") or [])
    now = datetime.now(timezone.utc).isoformat()
    if previous and previous.get("title") and not hist:
        hist.append({"title": previous.get("title"), "description": previous.get("description"), "at": now, "source": "live before the plan"})
    last = hist[-1] if hist else {}
    if (new_plan.get("title") or new_plan.get("description")) and (last.get("title") != new_plan.get("title") or last.get("description") != new_plan.get("description")):
        hist.append({"title": new_plan.get("title"), "description": new_plan.get("description"), "at": now, "source": source,
                     "score": ((new_plan.get("quality") or {}).get("title") or {}).get("proposed")})
    return {**new_plan, "history": hist[-20:]}
