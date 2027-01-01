"""Keyword intelligence: the decision logic behind Keyword Management, shared by the manual workspace and the autopilot.

Sequence: evaluate (opportunity score) -> classify intent (wording checked against the real Google results page) -> cluster (SERP overlap + intent) -> pick the primary and
secondary keywords -> decide the URL (map / optimise / create / merge / exclude / hold) -> cannibalization -> feedback from rankings and Search Console.

Rules that hold everywhere in this file:
  * A metric we do not have is UNKNOWN (None), never 0. A score is the weighted mean of the parts that ARE known (their weights are scaled up), and says how much of the
    weight was known. Too little known and the keyword is "unrated", not "low".
  * Nothing is invented: every input is a column we already keep (keyword candidates, tracked keywords, the saved Google results page in `keyword_reports`, the rank log, the crawl).
  * Pure functions on plain dicts first (they are the tested part); `run()` at the bottom reads and writes the existing tables only. Results are kept in `Keyword.source["eval"]`
    with a history of what changed and why, so no earlier decision is overwritten silently. A mapping a person chose is never touched.
"""
from __future__ import annotations

import hashlib
import math
from bisect import bisect_left, bisect_right
import re
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlsplit

from . import topic_validation as tv

# --------------------------------------------------------------------------------------------------------------------------------------------- scoring
# Weights are configurable per project (`seo_autopilot["keyword_weights"]`); these are the defaults. They add up to 100; only the known parts count (see score()).
DEFAULT_WEIGHTS = {"relevance": 25, "intent_value": 15, "demand": 15, "feasibility": 20, "commercial": 10, "trend": 5, "position": 10}
# How much a search of this kind is worth to a business that wants customers (not to a publisher). Configurable together with the weights.
INTENT_VALUE = {"transactional": 100, "commercial": 80, "local": 75, "informational": 35, "navigational": 10}
MIN_COVERAGE = 0.40  # below this share of known weight a keyword is "unrated"
HIGH, MEDIUM = 65, 40
FAMILY = {"informational": "learn", "commercial": "buy", "transactional": "buy", "local": "local", "navigational": "brand"}


def weights_of(b: Any) -> dict[str, float]:
    custom = ((getattr(b, "seo_autopilot", None) or {}).get("keyword_weights")) or {}
    w = {k: float(custom.get(k, v)) for k, v in DEFAULT_WEIGHTS.items()}
    return {k: v for k, v in w.items() if v > 0}


def percentile(value: float | None, pool: list[float]) -> float | None:
    """Where `value` stands among the project's own known figures, 0-100 (None when it or the pool is unknown). The scale comes from the project's data, not from a fixed number.
    `pool` must already be sorted and hold no None: it is searched once per keyword, so it is not sorted again each time."""
    if value is None or len(pool) < 3:
        return None
    below = bisect_left(pool, value)
    equal = bisect_right(pool, value) - below
    return round(100 * (below + 0.5 * equal) / len(pool), 1)


def trend_score(trend: list[dict[str, Any]] | None) -> float | None:
    """Searches in the last 3 months against the 3 before: 50 = flat, 100 = at least doubling, 0 = at least halving. None without 6 months of figures."""
    vals = [t.get("searches") for t in (trend or []) if isinstance(t, dict)]
    if len(vals) < 6 or any(v is None for v in vals[-6:]):
        return None
    last, prev = sum(vals[-3:]), sum(vals[-6:-3])
    if prev <= 0:
        return None
    return round(max(0.0, min(100.0, 50 + 50 * math.log2(last / prev) if last > 0 else 0.0)), 1)


def position_score(rank: float | None, checked: bool) -> float | None:
    """How much a ranking change can still gain. Page 2 (11-20) is the best place to be; the top 3 is already won; not in the top 20 after a real check is far but open; never checked is unknown."""
    if rank is None:
        return 45.0 if checked else None
    if rank <= 3:
        return 25.0
    if rank <= 10:
        return 70.0
    if rank <= 20:
        return 100.0
    return 60.0


def components(k: dict[str, Any], pools: dict[str, list[float]]) -> dict[str, float | None]:
    """Each part 0-100 or None. `k` keys used: fit, intent, volume, kd, cpc, trend, rank, rank_checked."""
    fit = (k.get("fit") or {}).get("fit") if isinstance(k.get("fit"), dict) else k.get("fit")
    return {
        "relevance": {"yes": 100.0, "maybe": 50.0, "no": 0.0}.get(fit),
        "intent_value": float(INTENT_VALUE[k["intent"]]) if k.get("intent") in INTENT_VALUE else None,
        "demand": percentile(k.get("volume"), pools.get("volume", [])),
        "feasibility": float(100 - k["kd"]) if k.get("kd") is not None else None,  # the real top-10 difficulty, not Google Ads' paid-competition index
        "commercial": percentile(k.get("cpc"), pools.get("cpc", [])),
        "trend": trend_score(k.get("trend")),
        "position": position_score(k.get("rank"), bool(k.get("rank_checked"))),
    }


def score(k: dict[str, Any], pools: dict[str, list[float]], weights: dict[str, float] | None = None) -> dict[str, Any]:
    """{score, priority, coverage, components, why}. `score` is None (priority "unrated") when too little is known or the keyword is not about the business (fit "no" -> "excluded")."""
    weights = weights or DEFAULT_WEIGHTS
    parts = components(k, pools)
    total = sum(weights.values()) or 1.0
    known = {p: v for p, v in parts.items() if v is not None and p in weights}
    cov = sum(weights[p] for p in known) / total
    if parts["relevance"] == 0.0:
        return {"score": None, "priority": "excluded", "coverage": round(cov, 2), "components": parts, "why": "Not about what the business sells, so it is excluded however many people search for it."}
    if cov < MIN_COVERAGE or not known:
        miss = [p for p in weights if parts.get(p) is None]
        return {"score": None, "priority": "unrated", "coverage": round(cov, 2), "components": parts, "why": f"Not enough is known to rate it yet (missing: {', '.join(miss)})."}
    s = sum(known[p] * weights[p] for p in known) / sum(weights[p] for p in known)
    pri = "high" if s >= HIGH else "medium" if s >= MEDIUM else "low"
    ordered = sorted(known.items(), key=lambda x: -(x[1] - 50) * weights[x[0]])
    good = [f"{p.replace('_', ' ')} {round(v)}" for p, v in ordered if v >= 65][:3]
    bad = [f"{p.replace('_', ' ')} {round(v)}" for p, v in reversed(ordered) if v < 40][:2]
    unk = [p.replace("_", " ") for p in weights if parts.get(p) is None]
    why = f"{pri.capitalize()} priority ({round(s)}/100)" + (f": strong on {', '.join(good)}" if good else "") + (f"; weak on {', '.join(bad)}" if bad else "") + (f". Unknown: {', '.join(unk)} (left out, not counted as 0)." if unk else ".")
    return {"score": round(s), "priority": pri, "coverage": round(cov, 2), "components": parts, "why": why}


# --------------------------------------------------------------------------------------------------------------------------------------------- intent
INFO_PATH = re.compile(r"/(blog|blogs|guide|guides|learn|article|articles|news|resources?|how-to|wiki|faq|help|tips|glossary|insights?)(/|$)", re.I)
INFO_TITLE = re.compile(r"\b(how to|what is|what are|guide|tips|ideas|ways to|explained|meaning|why|checklist|tutorial|examples?)\b", re.I)
COMPARE_TITLE = re.compile(r"\b(best|top \d*|vs\.?|versus|compare|comparison|review|reviews|alternatives?|ranked)\b", re.I)
BUY_PATH = re.compile(r"/(product|products|shop|store|buy|cart|checkout|collections?|catalog|pricing|price|plans|order|book|booking)(/|$)", re.I)
BUY_TITLE = re.compile(r"\b(buy|price|pricing|cost|order|book now|rent|hire|quote|shop|sale|discount|cheap|for sale)\b", re.I)


def serp_shares(organic: list[dict[str, Any]], features: list[str] | None = None, ads: bool = False) -> dict[str, float] | None:
    """What kind of pages Google shows for the keyword: the share of the results that are guides, comparisons, buy/service pages, and whether a local pack or ads appear.
    None when too few results were saved (under 5): then the wording decides."""
    rows = [o for o in organic or [] if isinstance(o, dict) and o.get("url")]
    if len(rows) < 5:
        return None
    n = len(rows)
    c = Counter()
    for o in rows:
        path, text = urlsplit(o["url"]).path or "/", f"{o.get('title') or ''} {o.get('description') or ''}"
        if INFO_PATH.search(path) or (INFO_TITLE.search(o.get("title") or "") and not BUY_PATH.search(path)):
            c["informational"] += 1
        elif COMPARE_TITLE.search(o.get("title") or ""):
            c["commercial"] += 1
        elif BUY_PATH.search(path) or BUY_TITLE.search(text):
            c["transactional"] += 1
        else:
            c["commercial"] += 1  # a service or company page: someone is choosing a provider
    sh = {k: c[k] / n for k in ("informational", "commercial", "transactional")}
    feats = " ".join(features or []).lower()
    sh["local"] = 1.0 if re.search(r"local|map|pack", feats) else 0.0
    if ads:
        sh["transactional"] = min(1.0, sh["transactional"] + 0.2)
        sh["commercial"] = min(1.0, sh["commercial"] + 0.1)
    return sh


def classify_intent(keyword: str, places: list[str] | None = None, serp: dict[str, Any] | None = None) -> dict[str, Any]:
    """Intent from the wording, checked against the real results page when it was saved. When they disagree the results page wins (that is what Google thinks searchers want) and the note says so."""
    word = tv.classify_intent(keyword, places)
    sh = serp_shares((serp or {}).get("organic") or [], (serp or {}).get("features") or [], bool((serp or {}).get("ads")))
    if not sh:
        return {**word, "source": "wording", "serp": None}
    if word["intent"] in ("navigational",) and word["confidence"] == "high":
        return {**word, "source": "wording", "serp": sh}
    blended = {i: 0.6 * sh.get(i, 0.0) + 0.4 * (1.0 if word["intent"] == i else 0.0) for i in ("informational", "commercial", "transactional", "local")}
    if sh["local"] >= 1.0:
        blended["local"] += 0.25
    best = max(blended, key=blended.get)
    top_sh = max(("informational", "commercial", "transactional"), key=lambda i: sh[i])
    agree = best == word["intent"] or (FAMILY[best] == FAMILY[word["intent"]])
    conf = "high" if agree and sh.get(top_sh, 0) >= 0.5 else "medium" if agree or sh.get(top_sh, 0) >= 0.6 else "low"
    note = f"results page: {round(100 * sh['informational'])}% guides, {round(100 * sh['commercial'])}% comparisons/providers, {round(100 * sh['transactional'])}% buy pages" + (", local pack" if sh["local"] else "")
    basis = f"{word['basis']}; {note}" + ("" if agree else f". Google's results disagree with the wording ({word['intent']}), so the results decide")
    return {"intent": best, "confidence": conf, "basis": basis, "source": "serp+wording" if agree else "serp", "serp": sh}


# --------------------------------------------------------------------------------------------------------------------------------------------- clustering
_FILLER = {"a", "an", "the", "of", "for", "to", "in", "on", "my", "your", "our", "and", "is", "with", "at", "by", "near", "me", "best", "top", "online"}
QUESTION_START = {"how", "what", "why", "when", "where", "which", "who", "can", "does", "do", "is", "are", "should", "will"}


def _stem(w: str) -> str:
    """tv.stem turns "earring" into "earr" but "earrings" into "earring": for words ending in -ing only a plural s is removed, so both forms meet."""
    if w.endswith(("ings", "ing")):
        return w[:-1] if w.endswith("ings") else w
    return tv.stem(w)


def words_of(keyword: str) -> frozenset[str]:
    ws = [_stem(w) for w in tv.normalize(keyword).split() if w not in _FILLER]
    return frozenset(ws or [_stem(w) for w in tv.normalize(keyword).split()])


def url_key(u: str) -> str:
    p = urlsplit(u)
    return (p.netloc.lower().removeprefix("www.") + (p.path or "/").rstrip("/")).lower()


def serp_overlap(a: set[str], b: set[str]) -> float:
    return len(a & b) / min(len(a), len(b)) if a and b else 0.0


MIN_GROUP = 2  # keywords a post needs around its main one: a group of at least this many, never one keyword alone
SAME_SERP = 0.30 # three of ten results in common: the same page can answer both
SAME_WORDS = 0.60


def similarity(a: dict[str, Any], b: dict[str, Any]) -> tuple[float, str] | None:
    """(strength 0-1, evidence) when two keywords belong on one page, else None. Different intent families never merge. When both have a saved results page it decides (similar words with
    different results stay apart); otherwise the shared meaning words do."""
    if FAMILY.get(a.get("intent"), "x") != FAMILY.get(b.get("intent"), "y"):
        return None
    if len(a.get("urls") or ()) >= 5 and len(b.get("urls") or ()) >= 5:
        o = serp_overlap(a["urls"], b["urls"])
        return (o, f"{round(o * 10)} of 10 Google results shared") if o >= SAME_SERP else None
    wa, wb = a["words"], b["words"]
    j = len(wa & wb) / len(wa | wb) if wa and wb else 0.0
    return (j * 0.8, "same meaning words (no saved results page to compare)") if j >= SAME_WORDS else None


def cluster(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Group keyword dicts ({keyword, intent, volume, urls: set, score, ...}) into clusters. Each member joins the cluster it is most similar to; a keyword that would bridge two
    clusters only joins the stronger one (clusters do not chain into one big topic)."""
    for it in items:
        it.setdefault("words", words_of(it["keyword"]))
    order = sorted(items, key=lambda x: -(x.get("score") or 0) if x.get("score") is not None else 1)
    groups: list[dict[str, Any]] = []
    for it in order:
        best, best_s, best_why = None, 0.0, ""
        for g in groups:
            sims = [s for m in g["members"] if (s := similarity(it, m))]
            if sims and len(sims) >= max(1, math.ceil(len(g["members"]) / 2)):  # similar to at least half of the group, not just one end of it
                st = sum(s[0] for s in sims) / len(sims)
                if st > best_s:
                    best, best_s, best_why = g, st, sims[0][1]
        if best is None:
            groups.append({"members": [it], "links": []})
        else:
            best["members"].append(it)
            best["links"].append((best_s, best_why))
    return [finish(g) for g in groups]


def centrality(m: dict[str, Any], members: list[dict[str, Any]]) -> float:
    others = [x for x in members if x is not m]
    if not others:
        return 1.0
    return sum((similarity(m, o) or (0.0, ""))[0] for o in others) / len(others)


def pick_primary(members: list[dict[str, Any]], dominant: str | None = None) -> dict[str, Any] | None:
    """The keyword that best stands for the page: it must carry the cluster's intent, be central to its members, and be worth ranking for. Volume alone never decides."""
    pool = [m for m in members if m.get("priority") != "excluded"]
    if dominant:
        same = [m for m in pool if FAMILY.get(m.get("intent")) == FAMILY.get(dominant)]
        pool = same or pool
    if not pool:
        return None
    vols = sorted(m["volume"] for m in pool if m.get("volume") is not None)

    def key(m: dict[str, Any]):
        demand = percentile(m.get("volume"), vols)
        c = centrality(m, members)
        s = m.get("score")
        parts = [(0.40, c * 100), (0.40, s if s is not None else None), (0.20, demand)]
        known = [(w, v) for w, v in parts if v is not None]
        return (sum(w * v for w, v in known) / sum(w for w, _ in known), -len(m["keyword"]))
    return max(pool, key=key)


def finish(g: dict[str, Any]) -> dict[str, Any]:
    ms = g["members"]
    by_intent: dict[str, float] = defaultdict(float)
    for m in ms:
        by_intent[m.get("intent") or "informational"] += (m.get("volume") or 1)
    dominant = max(by_intent, key=by_intent.get)
    prim = pick_primary(ms, dominant)
    rest = [m for m in ms if m is not prim and m.get("priority") != "excluded"]
    q = [m for m in rest if tv.normalize(m["keyword"]).split()[:1] and tv.normalize(m["keyword"]).split()[0] in QUESTION_START]
    lt = [m for m in rest if m not in q and len(tv.normalize(m["keyword"]).split()) >= 4]
    sec = [m for m in rest if m not in q and m not in lt]
    links = g["links"]
    serp_based = sum(1 for _, why in links if "Google results" in why)
    conf = round(sum(s for s, _ in links) / len(links), 2) if links else (0.7 if prim and (prim.get("urls") and len(prim["urls"]) >= 5) else 0.5)
    label = " ".join(sorted(prim["words"], key=lambda w: tv.normalize(prim["keyword"]).find(w))) if prim else ""
    cid = hashlib.sha1((prim["keyword"] if prim else ms[0]["keyword"]).lower().encode()).hexdigest()[:8]
    return {"id": cid, "label": prim["keyword"] if prim else label, "dominant_intent": dominant, "primary": prim["keyword"] if prim else None, "secondary": [m["keyword"] for m in sec],
            "long_tail": [m["keyword"] for m in lt], "questions": [m["keyword"] for m in q], "members": [m["keyword"] for m in ms], "confidence": conf,
            "evidence": "results pages compared" if serp_based else ("meaning words only (no saved results pages)" if links else "single keyword"), "_items": ms}


# --------------------------------------------------------------------------------------------------------------------------------------------- URL mapping
def page_type(p: dict[str, Any]) -> str:
    """blog | product | service | home | info (about/contact/other) from the page's own address and structured data."""
    path = (urlsplit(p.get("url") or "").path or "/")
    types = " ".join(p.get("schema_types") or []).lower()
    if path.rstrip("/") == "":
        return "home"
    if INFO_PATH.search(path) or re.search(r"article|blogposting|howto", types):
        return "blog"
    if re.fullmatch(r"/(products?|shop|store|collections?|catalog)/?", path, re.I):
        return "service"  # the listing of everything on offer, not a single product
    if BUY_PATH.search(path) or "product" in types:
        return "product"
    if re.search(r"/(about|contact|privacy|terms|policy|login|admin)", path, re.I):
        return "info"
    return "service"


PAGE_FITS = {"informational": {"blog"}, "commercial": {"service", "product", "home"}, "transactional": {"product", "service"}, "local": {"service", "home"}, "navigational": {"home", "info"}}

PAGE_NAME_WORDS = {"about", "contact", "privacy", "terms", "policy", "login", "signin", "careers", "guides", "sitemap"}


def not_a_search(keyword: str) -> str | None:
    """Why a phrase is not something people type into Google (a page name or a repeated word made by joining site text), else None."""
    toks = tv.normalize(keyword).split()
    if len(toks) != len(set(toks)):
        return "It repeats a word, so it is not a phrase people search for."
    hit = PAGE_NAME_WORDS & set(toks)
    if hit:
        return f"“{sorted(hit)[0]}” is the name of a page on the site, not a search people make."
    return None


def generic_words(pages: list[dict[str, Any]]) -> frozenset[str]:
    """Words that most pages of the site carry (the brand, the town, the word 'rent'): they say nothing about which page a keyword belongs on."""
    pages = [p for p in pages if page_type(p) != "product"]  # single product pages repeat the same words ("lehenga" in fifty product names) and would make a real category word look generic
    docs = [words_of(" ".join([p.get("title") or "", re.sub(r"[-_/]+", " ", urlsplit(p["url"]).path)])) for p in pages]
    if len(docs) < 5:
        return frozenset()
    c = Counter(w for d in docs for w in d)
    return frozenset(w for w, v in c.items() if v / len(docs) >= 0.35)


def site_offer(words: frozenset[str], pages: list[dict[str, Any]], generic: frozenset[str]) -> str | None:
    """The address of a page of the site that is about what the keyword asks for (so the business does offer it), else None."""
    need = words - generic
    if not need:
        return None
    for p in sorted(pages, key=lambda x: page_type(x) != "service"):  # a category page before a single product
        if page_type(p) in ("home", "info", "blog"):
            continue
        h1 = p.get("h1") if isinstance(p.get("h1"), str) else " ".join(p.get("h1") or [])
        have = words_of(" ".join([p.get("title") or "", h1 or "", re.sub(r"[-_/]+", " ", urlsplit(p["url"]).path)]))
        if need <= have:
            return p["url"]
    return None


def page_serves(ptype: str, intent: str) -> bool:
    return ptype in PAGE_FITS.get(intent, set())


def cover(words: frozenset[str], text: str) -> float:
    have = words_of(text)
    return len(words & have) / len(words) if words else 0.0


_CATALOG_SEGMENTS = {"product", "products", "item", "items", "shop", "store", "collection", "collections", "category", "categories", "catalog", "catalogue", "rent", "hire", "buy", "listing", "listings"}


def catch_all(pages: list[dict[str, Any]]) -> dict[str, Any] | None:
    """For a site whose pages come from a catalogue (product or category pages under one folder, four or more): the page that lists everything on offer, else the home page.
    On such a site a new page is a new product or category added in the shop, not a page written for a keyword, so a broad phrase goes to the listing or the home page."""
    by_seg: dict[str, int] = Counter()
    for p in pages:
        parts = [x for x in urlsplit(p["url"]).path.strip("/").split("/") if x]
        if len(parts) == 2 and parts[0].lower() in _CATALOG_SEGMENTS:
            by_seg[parts[0].lower()] += 1
    if not by_seg or max(by_seg.values()) < 4:
        return None
    listing = next((p for p in pages if re.fullmatch(r"/(products?|shop|store|collections?|catalog|catalogue)/?", urlsplit(p["url"]).path, re.I)), None)
    return listing or next((p for p in pages if not urlsplit(p["url"]).path.strip("/")), None)


def decide(cl: dict[str, Any], pages: list[dict[str, Any]], rank_urls: dict[str, str], taken: dict[str, dict[str, Any]], crawled: bool) -> dict[str, Any]:
    """One decision per cluster, with the evidence behind it:
       map_existing (a page already carries the topic for this intent) | optimize_existing (a page of the right type covers part of it) | create_new (nothing on the site can serve this
       intent and the keyword is worth a page) | merge (another cluster already owns the best page for this same intent) | exclude (not about the business) | hold (not enough evidence)."""
    prim = next((m for m in cl["_items"] if m["keyword"] == cl["primary"]), None)
    if prim is None or all(m.get("priority") == "excluded" for m in cl["_items"]):
        return {"decision": "exclude", "url": None, "confidence": 0.9, "evidence": ["Every keyword in the group is off-topic for the business."]}
    if not crawled or not pages:
        return {"decision": "hold", "url": None, "confidence": 0.0, "evidence": ["The website has not been crawled, so no page can be compared yet."]}
    ev: list[str] = []
    intent = cl["dominant_intent"]
    gen = generic_words(pages)
    words = (prim["words"] - gen) or prim["words"]  # compare only the words that tell pages apart
    prim_all = words_of(prim["keyword"])
    cands = []
    for p in pages:
        t = page_type(p)
        txt = [p.get("title"), p.get("h1") if isinstance(p.get("h1"), str) else " ".join(p.get("h1") or []), re.sub(r"[-_/]+", " ", urlsplit(p["url"]).path)]
        cv = max(cover(words, x or "") for x in txt)
        heading = cover(words, txt[0] or "") * 0.5 + cover(words, txt[1] or "") * 0.5
        topic = words_of(txt[1] or "") or words_of(txt[0] or "")  # what the page itself is about (its main heading)
        contain = len(topic & words) / len(topic) if topic and t != "home" else 0.0  # 1.0: the keyword is a more specific version of the page's own topic
        listing = bool(re.fullmatch(r"/(products?|shop|store|collections?|catalog|services?)/?", urlsplit(p["url"]).path, re.I))  # the page that lists everything on offer
        extra = 0.0 if listing else len((topic - gen) - prim_all) / len(topic - gen) if (topic - gen) and t != "home" else 0.0  # the page is narrower than the keyword (other topic words it adds)
        bonus = 0.2 if listing and cv > 0 else 0.0  # a broad phrase belongs on the page that lists everything, not on one narrow category
        cands.append({"p": p, "type": t, "cover": cv, "contain": contain, "blend": 0.6 * cv + 0.4 * heading - 0.5 * extra + bonus - (0.3 if t == "product" else 0.0), "serves": page_serves(t, intent)})
    ranking = rank_urls.get(prim["keyword"])
    rk = next((c for c in cands if ranking and url_key(c["p"]["url"]) == url_key(ranking)), None)
    pool = [c for c in cands if c["serves"] and c["cover"] > 0]
    if prim.get("head"):  # a general phrase (only words every page carries): it belongs on the home page
        pool = [c for c in pool if c["type"] == "home"]
    best = max(pool, key=lambda c: (c["blend"], c["contain"]), default=None)
    if rk and rk["serves"] and rk["blend"] >= 0.5:
        best = rk
        ev.append(f"Google already ranks this page for “{prim['keyword']}” and it fits the {intent} intent.")
    if best and best["cover"] >= 0.99 and best["blend"] >= 0.5:
        owner = taken.get(url_key(best["p"]["url"]))
        if owner and owner["cluster"] != cl["id"] and owner["intent"] == intent and owner.get("overlap", 0) >= SAME_SERP:
            return {"decision": "merge", "url": best["p"]["url"], "confidence": 0.7, "merge_with": owner["cluster"], "evidence": [f"The page already answers the group “{owner['label']}”, whose Google results overlap this one's."]}
        ev.append(f"The page’s title/heading/address holds the whole topic and it is a {best['type']} page, which fits a {intent} search.")
        return {"decision": "map_existing", "url": best["p"]["url"], "confidence": round(min(0.95, 0.55 + 0.4 * best["blend"]), 2), "evidence": ev}
    if best and (best["cover"] >= 0.5 or best["contain"] >= 0.99):
        why = (f"covers part of the topic (≈{round(best['cover'] * 100)}% of the words)" if best["cover"] >= 0.5 else "is about the broader topic this keyword is a specific version of")
        ev.append(f"A {best['type']} page {why} and suits a {intent} search: improve it instead of making a new page.")
        return {"decision": "optimize_existing", "url": best["p"]["url"], "confidence": round(0.4 + 0.4 * max(best["cover"], 0.5 if best["contain"] >= 0.99 else 0), 2), "evidence": ev}
    wrong = [c for c in cands if c["cover"] >= 0.99 and not c["serves"]]
    if wrong:
        ev.append(f"{wrong[0]['p']['url']} carries the words but is a {wrong[0]['type']} page, which does not match a {intent} search.")
    relevant = prim.get("fit_value") == "yes"
    if not relevant or prim.get("score") is None or cl["confidence"] < 0.3 or prim.get("priority") == "low":
        ev.append("Not enough evidence for a new page: " + ("relevance to the business is not confirmed" if not relevant else "the opportunity is low or not rated yet") + ".")
        return {"decision": "hold", "url": None, "confidence": 0.3, "evidence": ev}
    catch = catch_all(pages) if intent != "informational" else None
    if catch is not None:  # a catalogue site: its pages are its products and categories, never a page per keyword
        if best and best["cover"] > 0 and best["type"] != "product":  # a category page that shares a word of the phrase (lehengas for "bridal lehenga rental") takes it before the general listing does
            ev.append(f"The site's pages come from its catalogue, so no page is made for a keyword: the {urlsplit(best['p']['url']).path} page shares the phrase's key word and takes it.")
            return {"decision": "optimize_existing", "url": best["p"]["url"], "confidence": round(0.4 + 0.3 * best["cover"], 2), "evidence": ev}
        ev.append(f"The site's pages come from its catalogue (products and categories), so a new page is not made for a keyword: “{prim['keyword']}” is added to {urlsplit(catch['url']).path or '/'}, which lists everything on offer.")
        return {"decision": "optimize_existing", "url": catch["url"], "confidence": 0.5, "evidence": ev}
    ev.append(f"No page on the site can serve this {intent} search, and the keyword is relevant with {prim['priority']} priority.")
    return {"decision": "create_new", "url": None, "confidence": round(min(0.9, 0.4 + 0.5 * cl["confidence"]), 2), "evidence": ev}


# --------------------------------------------------------------------------------------------------------------------------------------------- cannibalization
def new_page_proposals(clusters: list[dict[str, Any]], decisions: dict[str, dict[str, Any]], generic: frozenset[str] = frozenset()) -> list[dict[str, Any]]:
    """Groups that need a page of their own, joined when they would share one page: Google shows the same results for them, or they share the same topic word.
    One proposal per page to make (never created automatically)."""
    todo = [c for c in clusters if decisions[c["id"]]["decision"] == "create_new" and c.get("primary")]
    parent = list(range(len(todo)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    items = [next((m for m in c["_items"] if m["keyword"] == c["primary"]), c["_items"][0]) for c in todo]
    for i in range(len(todo)):
        for j in range(i + 1, len(todo)):
            a, b = items[i], items[j]
            if todo[i]["dominant_intent"] != todo[j]["dominant_intent"] and {todo[i]["dominant_intent"], todo[j]["dominant_intent"]} != {"transactional", "local"}:
                continue  # a guide and a rental page are never one page
            shared = (a["words"] & b["words"]) - generic
            if serp_overlap(a["urls"], b["urls"]) >= SAME_SERP or shared:
                parent[find(i)] = find(j)
    groups: dict[int, list[int]] = {}
    for i in range(len(todo)):
        groups.setdefault(find(i), []).append(i)
    out = []
    for idx in groups.values():
        best = max(idx, key=lambda i: items[i].get("score") or 0)
        kws = [k for i in idx for k in [todo[i]["primary"], *todo[i]["secondary"]]]
        out.append({"title_idea": items[best]["keyword"], "keywords": kws[:12], "groups": len(idx), "intent": todo[best]["dominant_intent"],
                    "best_score": items[best].get("score"), "why": decisions[todo[best]["id"]]["evidence"][-1] if decisions[todo[best]["id"]]["evidence"] else ""})
    return sorted(out, key=lambda x: -(x["best_score"] or 0))


def cannibalization(logs: dict[str, list[dict[str, Any]]], mapped: dict[str, str], page_types: dict[str, str], intents: dict[str, str]) -> list[dict[str, Any]]:
    """`logs`: keyword -> recent rank-log rows (newest first) with `url` and `own_urls`. A keyword is a real problem when two pages of the site both show for it over several checks and
    both would serve its intent; it is normal when the pages are of different kinds, or the second page showed only once; URL switching is flagged on its own."""
    out = []
    for kw, rows in logs.items():
        if len(rows) < 2:
            continue
        seen = Counter(u for r in rows for u in set(r.get("own_urls") or ([r["url"]] if r.get("url") else [])))
        multi = [u for u, n in seen.items() if n >= 2]
        winners = [url_key(r["url"]) for r in rows if r.get("url")]
        switches = sum(1 for a, b in zip(winners, winners[1:]) if a != b)
        intent = intents.get(kw, "informational")
        if len(multi) >= 2:
            kinds = {page_types.get(url_key(u), "service") for u in multi}
            serve = [u for u in multi if page_serves(page_types.get(url_key(u), "service"), intent)]
            target = mapped.get(kw)
            if len(serve) >= 2:
                out.append({"keyword": kw, "kind": "genuine", "urls": multi, "target": target, "evidence": f"{len(multi)} pages of the same kind both showed for it in {len(rows)} checks.",
                            "recommendation": "Keep one page for this search: " + (f"point the others to {target} with internal links and make their topics different." if target else "choose the page to own it and map the keyword to it, then link the others to it.") + " Consolidation can be considered afterwards; nothing is merged or redirected automatically."})
            else:
                out.append({"keyword": kw, "kind": "normal", "urls": multi, "target": target, "evidence": f"Pages of different kinds ({', '.join(sorted(kinds))}) show for related searches; only one serves a {intent} search.",
                            "recommendation": "No action: this is normal. Make sure the page that fits the intent is the one mapped."})
        if switches >= 2:
            out.append({"keyword": kw, "kind": "switching", "urls": list(dict.fromkeys(r["url"] for r in rows if r.get("url"))), "target": mapped.get(kw), "evidence": f"The ranking page changed {switches} times in {len(rows)} checks.",
                        "recommendation": "Google is unsure which page answers this search: strengthen the mapped page (title, heading, internal links to it) and make the other page's topic different."})
    return out


def mapping_conflicts(clusters: list[dict[str, Any]], decisions: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    """Two clusters mapped to one page with the same intent whose results overlap would split one page's focus; two clusters with the same primary intent mapped to different pages are fine."""
    by_url: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for c in clusters:
        d = decisions.get(c["id"]) or {}
        if d.get("decision") in ("map_existing", "optimize_existing") and d.get("url"):
            by_url[url_key(d["url"])].append(c)
    out = []
    for u, cs in by_url.items():
        fam = defaultdict(list)
        for c in cs:
            fam[FAMILY.get(c["dominant_intent"], "x")].append(c)
        for f, same in fam.items():
            if len(same) >= 2:
                out.append({"kind": "conflict", "url": decisions[same[0]["id"]]["url"], "keywords": [c["primary"] for c in same],
                            "evidence": f"{len(same)} groups with the same ({f}) intent are mapped to one page.",
                            "recommendation": "Keep one primary topic per page: move the weaker group to its own page (or a better matching page), or merge the groups if their results pages overlap."})
    return out


# --------------------------------------------------------------------------------------------------------------------------------------------- feedback
def feedback(rows: list[dict[str, Any]], mapped_url: dict[str, str]) -> list[dict[str, Any]]:
    """Signals from real rankings and Search Console. `rows`: keyword, rank, prev_rank, impressions, clicks, url (ranking page), score. Nothing here changes a mapping: it says what to look at."""
    sig = []
    imps = [r["impressions"] for r in rows if r.get("impressions")]
    for r in rows:
        kw, rk, pv = r["keyword"], r.get("rank"), r.get("prev_rank")
        if rk is not None and pv is not None and abs(rk - pv) >= 3:
            sig.append({"keyword": kw, "signal": "improving" if rk < pv else "declining", "detail": f"position {pv} → {rk}"})
        if rk is not None and 11 <= rk <= 20:
            sig.append({"keyword": kw, "signal": "striking_distance", "detail": f"on page 2 (position {rk}): the cheapest ranking gain"})
        if r.get("impressions") and r.get("clicks") is not None and r["impressions"] >= max(30, percentile_cut(imps, 0.5)):
            ctr = r["clicks"] / r["impressions"]
            peers = [x["clicks"] / x["impressions"] for x in rows if x.get("impressions") and x["impressions"] >= 30 and x.get("clicks") is not None and x.get("rank") is not None and r.get("rank") is not None and abs(x["rank"] - r["rank"]) <= 3]
            if len(peers) >= 4 and ctr < 0.5 * sorted(peers)[len(peers) // 2]:
                sig.append({"keyword": kw, "signal": "low_ctr", "detail": f"{round(100 * ctr, 1)}% CTR at position {r['rank']}, under half of what its peers get: rewrite the title and description"})
        if r.get("url") and mapped_url.get(kw) and url_key(r["url"]) != url_key(mapped_url[kw]):
            sig.append({"keyword": kw, "signal": "wrong_page", "detail": f"Google shows {r['url']} but it is mapped to {mapped_url[kw]}: the mapped page is not what Google thinks answers the search"})
    return sig


def percentile_cut(vals: list[float], q: float) -> float:
    v = sorted(vals)
    return v[int(q * (len(v) - 1))] if v else 0.0


def signature(parts: list[Any]) -> str:
    return hashlib.sha1("|".join(str(p) for p in parts).encode()).hexdigest()[:12]


# --------------------------------------------------------------------------------------------------------------------------------------------- reading the project (shared by the manual workspace and the autopilot)
KD_PER_RUN = 10  # real top-10 difficulty readings per automatic run (each one reads Google's results page): the rest wait for the next run
PICK_CAP = 15  # most keywords the autopilot starts tracking in one weekly run


def serp_pages(db: Any, b: Any) -> dict[str, dict[str, Any]]:
    """The newest saved Google results page of each keyword, by its normalised keyword: {organic, features, ads}. Read from the reports we already keep."""
    from sqlalchemy import select
    from ..models import KeywordReport
    out: dict[str, tuple[Any, dict[str, Any]]] = {}
    for r in db.scalars(select(KeywordReport).where(KeywordReport.business_id == b.id, KeywordReport.kind == "difficulty")):
        p = r.payload or {}
        key = tv.normalize(r.keyword)
        if key not in out or (r.fetched_at and out[key][0] and r.fetched_at > out[key][0]):
            comp = p.get("components") or {}
            out[key] = (r.fetched_at, {"organic": p.get("organic") or [], "features": comp.get("features") or [], "ads": bool(p.get("ads"))})
    return {k: v[1] for k, v in out.items()}


def pools_of(rows: list[Any]) -> dict[str, list[float]]:
    return {"volume": sorted(r.volume for r in rows if r.volume is not None), "cpc": sorted(r.cpc for r in rows if r.cpc is not None)}


def places_of(b: Any) -> list[str]:
    return [x for x in [getattr(b, "city", None), getattr(b, "area", None)] if x]


def evaluate_candidate(r: Any, pools: dict[str, list[float]], weights: dict[str, float], serps: dict[str, dict[str, Any]], places: list[str]) -> dict[str, Any]:
    """Score + validated intent for a KeywordCandidate row (the manual workspace list)."""
    serp = serps.get(tv.normalize(r.keyword))
    it = classify_intent(r.keyword, places, serp)
    rec = {"keyword": r.keyword, "intent": it["intent"], "volume": r.volume, "kd": r.kd, "cpc": r.cpc, "fit": r.fit, "trend": r.trend, "rank": r.own_rank, "rank_checked": r.own_rank is not None}
    sc = score(rec, pools, weights)
    return {**sc, "intent": it["intent"], "intent_info": {k: it[k] for k in ("confidence", "basis", "source")}}


def _title(p: str | None) -> str:
    return {"high": "High", "medium": "Medium", "low": "Low"}.get(p or "", "Medium")


def _remember(ev: dict[str, Any], what: str, old: Any, new: Any, why: str, at: str) -> None:
    if old != new and old is not None:
        ev.setdefault("history", []).append({"at": at, "what": what, "from": old, "to": new, "why": why})
        ev["history"] = ev["history"][-20:]


def run(db: Any, b: Any, discover: bool = False, force: bool = False, trigger: str = "manual") -> dict[str, Any]:
    """The whole sequence for one project. `discover` also collects, enriches and picks keywords (the weekly autopilot run and the "Find keywords" button); without it only the
    keywords already tracked are evaluated, clustered and mapped. Unchanged inputs are not processed again (a signature of them is kept) unless `force`."""
    from sqlalchemy import select
    from ..models import Keyword, KeywordCandidate, KeywordRankLog
    from . import growth_content as gc
    from . import keyword_workspace as ws
    log: list[str] = []
    now = datetime.now(timezone.utc).isoformat()
    state = ((b.seo_autopilot or {}).get("keyword_intel")) or {}
    if discover:
        log += _discover(db, b)
    weights = weights_of(b)
    places = places_of(b)
    serps = serp_pages(db, b)
    cands = list(db.scalars(select(KeywordCandidate).where(KeywordCandidate.business_id == b.id)))
    tracked = list(db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True))))
    dropped = [k for k in tracked if not_a_search(k.keyword)]
    for k in dropped:  # not real searches: tracking them only wastes rank checks; the reason is kept on the keyword
        k.tracked = False
        k.source = {**(k.source or {}), "untracked": {"why": not_a_search(k.keyword), "at": now}}
    if dropped:
        log.append(f"Stopped tracking {len(dropped)} phrases that people do not search for: " + ", ".join(k.keyword for k in dropped[:6]) + ".")
    tracked = [k for k in tracked if k not in dropped]
    by_norm = {c.norm: c for c in cands}
    crawl = gc._crawl(db, b)
    pages = [p for p in (crawl.get("pages") or []) if p.get("status") == 200 and p.get("url") and "/admin" not in p["url"] and "?" not in p["url"] and "/gallery/" not in p["url"]]
    since = date.today() - timedelta(days=60)
    logs: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in db.scalars(select(KeywordRankLog).where(KeywordRankLog.business_id == b.id, KeywordRankLog.day >= since).order_by(KeywordRankLog.day.desc())):
        logs[r.keyword].append({"url": r.url, "own_urls": r.own_urls or ([r.url] if r.url else []), "day": r.day.isoformat()})
    sig = signature(["kp1", weights, crawl.get("_found"), len(pages), *(sorted((k.keyword, k.volume, k.cpc, k.rank, str(k.rank_checked_at), k.tracked, k.mapping_status, k.target_url) for k in tracked)),
                     *(sorted((c.norm, c.kd, c.volume, str((c.fit or {}).get("fit")), c.own_rank, c.impressions, c.clicks) for c in cands)), *(sorted((k, len(v), v[0]["url"]) for k, v in logs.items())), sorted(serps)])
    if not force and not discover and state.get("sig") == sig:
        return {**{**state.get("summary", {}), "mapping_changes": 0}, "skipped": "Nothing changed since the last run: no data was processed again.", "at": state.get("at")}
    pools = pools_of([*tracked, *cands])
    gen = generic_words(pages)
    recs: list[dict[str, Any]] = []
    for k in tracked:
        c = by_norm.get(ws.merge_key(k.keyword))
        serp = serps.get(tv.normalize(k.keyword))
        it = classify_intent(k.keyword, places, serp)
        fit = c.fit if c else None
        junk = not_a_search(k.keyword)
        offer = None if junk else site_offer(words_of(k.keyword), pages, gen)
        if junk:
            fit = {"fit": "no", "why": junk, "rule": "not_a_search"}
        elif offer and (fit or {}).get("fit") != "yes":
            fit = {"fit": "yes", "why": f"The website already has a page for it: {offer}", "rule": "site_page"}  # what the site really sells beats a guess from the service list
        rec = {"keyword": k.keyword, "row": k, "intent": it["intent"], "intent_info": it, "volume": k.volume if k.volume is not None else (c.volume if c else None),
               "kd": c.kd if c else None, "cpc": k.cpc if k.cpc is not None else (c.cpc if c else None), "fit": fit, "trend": c.trend if c else None,
               "rank": k.rank, "rank_checked": k.rank_checked_at is not None, "urls": {url_key(o["url"]) for o in (serp or {}).get("organic", []) if o.get("url")}}
        rec.update({kk: v for kk, v in score(rec, pools, weights).items() if kk in ("score", "priority", "coverage", "components", "why")})
        rec["fit_value"] = fit.get("fit") if isinstance(fit, dict) else None
        rec["junk"] = junk
        recs.append(rec)
    for r in recs:  # compare keywords by the words that set topics apart; a phrase made only of site-wide words is a general (head) phrase
        full = words_of(r["keyword"])
        r["words"] = (full - gen) or full
        r["head"] = not (full - gen)
    from . import keyword_plan
    plan = keyword_plan.build(b, [{**r, "url": r["row"].target_url} for r in recs])  # the keyword lists, reach and positions, for the plan and the autopilot's note
    clusters = cluster(recs)
    page_types = {url_key(p["url"]): page_type(p) for p in pages}
    rank_url = {kw_: rows[0]["url"] for kw_, rows in logs.items() if rows and rows[0].get("url")}
    decisions: dict[str, dict[str, Any]] = {}
    owners: dict[str, dict[str, Any]] = {}
    for cl in sorted(clusters, key=lambda c: -max((m.get("score") or 0) for m in c["_items"])):
        prim = next((m for m in cl["_items"] if m["keyword"] == cl["primary"]), None)
        taken = {u: {**o, "overlap": serp_overlap(prim["urls"], o["urls"]) if prim else 0.0} for u, o in owners.items()}
        d = decide(cl, pages, rank_url, taken, bool(pages))
        decisions[cl["id"]] = d
        if d["decision"] in ("map_existing", "optimize_existing") and d["url"] and prim:
            owners[url_key(d["url"])] = {"cluster": cl["id"], "label": cl["label"], "intent": cl["dominant_intent"], "urls": prim["urls"]}
    # write the evaluation on each tracked keyword; a mapping a person chose is never changed
    changed = 0
    by_cluster = {m["keyword"]: cl for cl in clusters for m in cl["_items"]}
    for r in recs:
        k = r["row"]
        cl = by_cluster[r["keyword"]]
        d = decisions[cl["id"]]
        if r.get("priority") == "excluded":  # an off-topic keyword never rides on its group's page
            d = {"decision": "exclude", "url": None, "confidence": 0.9, "evidence": [r.get("why") or "Not about what the business sells."]}
        src = dict(k.source or {})
        ev = dict(src.get("eval") or {})
        role = "primary" if r["keyword"] == cl["primary"] else "secondary" if r["keyword"] in cl["secondary"] else "long_tail" if r["keyword"] in cl["long_tail"] else "question" if r["keyword"] in cl["questions"] else "excluded"
        _remember(ev, "cluster", (ev.get("cluster") or {}).get("id"), cl["id"], f"the group changed ({cl['evidence']})", now)
        _remember(ev, "intent", ev.get("intent"), r["intent"], r["intent_info"]["basis"], now)
        _remember(ev, "decision", (ev.get("mapping") or {}).get("decision"), d["decision"], "; ".join(d["evidence"])[:240], now)
        _remember(ev, "url", (ev.get("mapping") or {}).get("url"), d["url"], "; ".join(d["evidence"])[:240], now)
        ev["segments"] = plan["tags"].get(r["keyword"], [])
        ev.update({"score": r.get("score"), "priority": r.get("priority"), "coverage": r.get("coverage"), "components": r.get("components"), "why": r.get("why"), "weights": weights,
                   "intent": r["intent"], "intent_basis": r["intent_info"]["basis"], "intent_source": r["intent_info"]["source"], "intent_confidence": r["intent_info"]["confidence"], "at": now,
                   "cluster": {"id": cl["id"], "label": cl["label"], "role": role, "primary": cl["primary"], "confidence": cl["confidence"], "evidence": cl["evidence"], "dominant_intent": cl["dominant_intent"]},
                   "mapping": {"decision": d["decision"], "url": d["url"], "confidence": d["confidence"], "evidence": d["evidence"], "by": "auto", "at": now}})
        auto_url = (ev.get("mapping_applied") or {}).get("url")
        by_hand = bool(k.mapping_status in ("optimization", "new_page", "completed") or (k.target_url and k.target_url != auto_url))
        if not by_hand and d["decision"] in ("map_existing", "optimize_existing") and d["url"]:
            if k.target_url != d["url"]:
                k.target_url = d["url"]
                changed += 1
            ev["mapping_applied"] = {"url": d["url"], "at": now}
            if role in ("primary", "secondary"):
                k.role = role
        elif not by_hand and k.target_url == auto_url and auto_url:
            k.target_url = None  # the evidence no longer supports the page we chose earlier; recorded in the history above
            ev.pop("mapping_applied", None)
        if r["intent_info"]["confidence"] != "low" and k.intent != r["intent"]:
            k.intent = r["intent"]
        k.cluster = (cl["label"] or "")[:160] or None
        if r.get("priority") in ("high", "medium", "low") and (ev.get("priority_set") == k.priority or (k.priority == "Medium" and not ev.get("priority_set"))):
            k.priority = _title(r["priority"])
            ev["priority_set"] = k.priority
        src["eval"] = ev
        k.source = src
    mapped_url = {k.keyword: k.target_url for k in tracked if k.target_url}
    types_by_kw = {r["keyword"]: r["intent"] for r in recs}
    cann = cannibalization(logs, mapped_url, page_types, types_by_kw) + mapping_conflicts(clusters, decisions)
    fb_rows = []
    for k in tracked:
        c = by_norm.get(ws.merge_key(k.keyword))
        fb_rows.append({"keyword": k.keyword, "rank": k.rank, "prev_rank": k.prev_rank, "impressions": c.impressions if c else None, "clicks": c.clicks if c else None, "url": rank_url.get(k.keyword)})
    signals = feedback(fb_rows, mapped_url)
    counts = Counter(d["decision"] for d in decisions.values())
    summary = {"keywords": len(recs), "clusters": len(clusters), "decisions": dict(counts), "cannibalization": sum(1 for c in cann if c.get("kind") in ("genuine", "switching", "conflict")), "signals": len(signals), "mapping_changes": changed}
    out = {"at": now, "sig": sig, "trigger": trigger, "discovered_at": now if discover else state.get("discovered_at"), "summary": summary, "log": log[-12:],
           "clusters": [{"id": c["id"], "label": c["label"], "primary": c["primary"], "secondary": c["secondary"][:8], "long_tail": c["long_tail"][:8], "questions": c["questions"][:6], "intent": c["dominant_intent"],
                         "confidence": c["confidence"], "evidence": c["evidence"], "decision": decisions[c["id"]]["decision"], "url": decisions[c["id"]]["url"], "why": decisions[c["id"]]["evidence"],
                         "merge_with": decisions[c["id"]].get("merge_with"), "size": len(c["members"])} for c in clusters][:80],
           "cannibalization": cann[:40], "signals": signals[:80], "new_pages": new_page_proposals(clusters, decisions, gen), "plan": {k: v for k, v in plan.items() if k != "tags"}}
    b.seo_autopilot = {**(b.seo_autopilot or {}), "keyword_intel": out}
    db.commit()
    return {**summary, "at": now, "log": log[-12:]}


def _discover(db: Any, b: Any) -> list[str]:
    """Collect from every connected source, then fill in what is missing (volumes, trends, Search Console figures, the relevance check, a few real difficulty readings), then
    start tracking the best new ones. Each part is independent: a provider that is down is reported, the rest go on. Only providers already connected are used."""
    from sqlalchemy import select
    from ..models import KeywordCandidate
    from . import ai, keyword_fit
    from . import keyword_workspace as ws
    log: list[str] = []

    def step(name: str, fn: Any) -> Any:
        try:
            return fn()
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            log.append(f"{name}: could not run ({str(exc)[:100]})")
            return None
    r = step("Collect", lambda: ws.collect(db, b))
    if r:
        parts = [f"{v.get('label', k)} {v.get('new', 0)} new" for k, v in r.items() if isinstance(v, dict) and (v.get("new") or v.get("found"))]
        log.append("Collected from the connected sources: " + (", ".join(parts)[:220] if parts else "nothing new"))
    why = step("Volumes", lambda: ws.fill_metrics(db, b))
    if why:
        log.append(f"Volumes: {why}")
    step("Search Console", lambda: ws.refresh_performance(db, b))
    rows = list(db.scalars(select(KeywordCandidate).where(KeywordCandidate.business_id == b.id, KeywordCandidate.dismissed.is_(False))))
    if ai.is_configured():
        todo = keyword_fit.unchecked(rows)
        if todo:
            j = step("Relevance check", lambda: keyword_fit.judge(db, b, todo))
            if j:
                log.append(f"Relevance check: {j}")
    weights, places, serps = weights_of(b), places_of(b), serp_pages(db, b)
    rows = list(db.scalars(select(KeywordCandidate).where(KeywordCandidate.business_id == b.id)))
    pools = pools_of(rows)
    ev = {r.id: evaluate_candidate(r, pools, weights, serps, places) for r in rows}
    # a real difficulty reading is the most expensive part: only for the best-looking candidates that have none yet
    ask = [r.id for r in sorted((r for r in rows if not r.picked and not r.dismissed and r.kd is None and ev[r.id]["priority"] != "excluded"), key=lambda r: -(ev[r.id]["score"] or ev[r.id]["coverage"] * 30))][:KD_PER_RUN]
    if ask:
        for i in range(0, len(ask), 6):  # the reader takes a few at a time
            step("Difficulty", lambda part=ask[i:i + 6]: ws.measure_difficulty(db, b, part))
        rows = list(db.scalars(select(KeywordCandidate).where(KeywordCandidate.business_id == b.id)))
        pools = pools_of(rows)
        serps = serp_pages(db, b)
        ev = {r.id: evaluate_candidate(r, pools, weights, serps, places) for r in rows}
    cap = int(((b.seo_autopilot or {}).get("keyword_pick_cap")) or PICK_CAP)
    # not simply the highest scores: each list (brand, city, local areas, audience, enquiry, services, rising) is filled to its share, far-out phrases are skipped (keyword_plan)
    from ..models import Keyword as _Kw
    from . import keyword_plan
    kctx = keyword_plan.context(b)
    cands = [{"id": r.id, "keyword": r.keyword, "volume": r.volume, "kd": r.kd, "trend": keyword_plan.trend_value(r.trend), "intent": ev[r.id]["intent"], "score": ev[r.id]["score"],
              "priority": ev[r.id]["priority"], "fit": r.fit, "rank": r.own_rank} for r in rows if not r.picked and not r.dismissed and ev[r.id]["priority"] != "excluded"]
    held = [{"keyword": k.keyword, "intent": k.intent, "trend": None} for k in db.scalars(select(_Kw).where(_Kw.business_id == b.id, _Kw.tracked.is_(True)))]
    chosen = keyword_plan.choose(cands, kctx, cap, held)
    ids = [c["id"] for c in chosen]
    if ids:
        res = step("Track", lambda: ws.pick(db, b, ids))
        by = {}
        for c in chosen:
            by[c["main"]] = by.get(c["main"], 0) + 1
        log.append(f"Started tracking {len(ids)} keywords, chosen per list: " + ", ".join(f"{keyword_plan.LABEL.get(k, k).lower()} {n}" for k, n in by.items()) + (f" ({res})" if res else ""))
    else:
        log.append("No new keyword is both relevant and rated high or medium yet.")
    return log


def blog_plan(db: Any, b: Any, limit: int = 8) -> list[dict[str, Any]]:
    """What the blog should be written about, straight from the keyword evaluation: the groups a blog post can win (informational ones first, then the questions and long searches of
    the money groups, which a post answers and links to the page that sells). Each entry has the group's main keyword, its supporting keywords and questions, and the page to link to.
    Off-topic groups, and groups whose main keyword already has an article, are left out. Best score first."""
    from sqlalchemy import select
    from ..models import Article, Keyword
    st = (b.seo_autopilot or {}).get("keyword_intel") or {}
    clusters = st.get("clusters") or []
    if not clusters:
        return []
    evals = {k.keyword: ((k.source or {}).get("eval") or {}) for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True)))}
    used = set()
    for a in db.scalars(select(Article.keyword, Article.secondary_keywords).where(Article.business_id == b.id, Article.status.in_(("completed", "generating", "pending")))):
        used.update(" ".join(str(x).lower().split()) for x in [a[0], *(a[1] or [])] if x)
    out = []
    for c in clusters:
        prim = c.get("primary")
        ev = evals.get(prim) or {}
        if not prim or c.get("decision") == "exclude" or ev.get("priority") in ("excluded", None) or " ".join(prim.lower().split()) in used:
            continue
        informational = c.get("intent") == "informational"
        qs = [q for q in c.get("questions") or [] if " ".join(q.lower().split()) not in used]
        if not informational and not qs:
            continue  # a pure buying group is served by its page, not by a post
        support = [*(c.get("secondary") or []), *(c.get("long_tail") or [])]
        if len([k for k in dict.fromkeys([*qs, *support]) if k != (prim if informational else qs[0])]) < MIN_GROUP - 1:
            continue  # one keyword alone never gets a post (or a page) of its own: it is added to an existing page or to a post that covers its group
        out.append({"keyword": prim if informational else qs[0], "intent": "informational", "group": c.get("label"), "score": ev.get("score") or 0, "priority": ev.get("priority"),
                    "supporting": [k for k in dict.fromkeys([*qs, *support]) if k != (prim if informational else qs[0])][:9], "links_to": None if informational else c.get("url"),
                    "from_group_intent": c.get("intent")})
    out.sort(key=lambda x: (x["from_group_intent"] != "informational", -x["score"]))
    return out[:limit]  # (the Strategy Builder's lone-keyword topics are no longer added: a keyword with nothing around it does not get a post of its own)


def save_new_page_plans(db: Any, b: Any) -> int:
    """Each page the evaluation says to make is kept as a draft page plan at the address it would have, marked `new_page`. The plan has no `primary` entry on purpose: the fix agent
    writes only plans that have one, so nothing reaches the website; a person (or a later approved step) turns it into a real page. Existing plans are never replaced."""
    from sqlalchemy import select
    from ..models import PagePlan
    from .keyword_mapping import _slug
    base = (b.website or "").rstrip("/")
    if not base:
        return 0
    made = 0
    for pr in ((b.seo_autopilot or {}).get("keyword_intel") or {}).get("new_pages") or []:
        if pr.get("intent") == "informational" or not pr.get("keywords"):
            continue
        url = f"{base}/{_slug(pr['title_idea'])}/"
        if db.scalar(select(PagePlan).where(PagePlan.business_id == b.id, PagePlan.url.in_([url, url.rstrip("/")]))) is not None:
            continue
        db.add(PagePlan(business_id=b.id, url=url, status="draft", plan={"new_page": True, "source": "keyword_intel", "target_keyword": pr["keywords"][0], "supporting_keywords": pr["keywords"][1:],
                                                                         "title": pr["title_idea"].title(), "intent": pr["intent"], "notes": pr.get("why") or "No page on the site serves these searches."}))
        made += 1
    if made:
        db.commit()
    return made


WAVE_SIZE = 12  # primary keywords worked on together when the site's stage is not known
WAVE_BY_STAGE = {"new": 10, "growing": 15, "established": 20, "competitive": 25}  # a young site wins few searches at a time; a stronger domain can carry more, and the plan grows with it


def maturity(db: Any, b: Any) -> dict[str, Any]:
    """The site's stage (set by a person, or worked out from its referring domains, pages in Google and keywords in the top 10) and how many primary keywords a wave holds at that stage."""
    from .blog_agent import stage
    s = stage(db, b)
    return {"key": s["key"], "label": s["label"], "why": s["why"], "auto": s["auto"], "wave": WAVE_BY_STAGE.get(s["key"], WAVE_SIZE)}


def _scored(db: Any, b: Any) -> list[dict[str, Any]]:
    """Each group's main keyword that has a page to go on (map / optimise), with its opportunity score, best first. Only readings that exist: no score, not queued."""
    from ..models import Keyword
    from sqlalchemy import select
    st = (b.seo_autopilot or {}).get("keyword_intel") or {}
    want = {c["primary"]: c for c in st.get("clusters") or [] if c.get("decision") in ("map_existing", "optimize_existing") and c.get("url") and isinstance(c.get("primary"), str)}
    if not want:
        return []
    kws = {k.keyword: k for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword.in_(list(want))))}
    rows = []
    one_item = re.compile(r"/(product|item)/[^/]+/?$", re.I)  # a single product's page: its own name is what it ranks for, a general phrase belongs on the page that lists the products
    listing = next((c["url"] for c in want.values() if re.fullmatch(r"/(products?|shop|store|collections?|catalog|catalogue)/?", urlsplit(c["url"]).path, re.I)), None)
    for kw, c in want.items():
        k = kws.get(kw)
        sc = ((k.source or {}).get("eval") or {}).get("score") if k else None
        if sc is None:
            continue
        url = c["url"]
        if one_item.search(urlsplit(url).path):
            if not listing:
                continue
            url = listing
        rows.append({"keyword": kw, "url": url, "score": sc, "decision": c["decision"], "intent": c.get("intent"), "cluster": c})
    rows.sort(key=lambda r: -r["score"])
    return rows


def wave_plan(db: Any, b: Any, size: int | None = None) -> dict[str, Any]:
    """The keyword plan, in waves. Wave 1 = the best `size` primary keywords, ONE PER PAGE (two primaries on one page would split it), each with its own secondary keywords:
    the other groups that belong to the same page, the long searches and the questions, shared out so no secondary is given to two primaries. Later waves hold the next best, in order."""
    mat = maturity(db, b)
    manual = ((b.seo_autopilot or {}).get("keyword_plan") or {}).get("size")
    size = max(3, min(30, int(size or manual or mat["wave"])))
    rows = _scored(db, b)
    by_url: dict[str, list[dict[str, Any]]] = {}
    for r in rows:
        by_url.setdefault(url_key(r["url"]), []).append(r)
    heads = sorted((v[0] for v in by_url.values()), key=lambda r: -r["score"])  # the best keyword of each page leads it
    taken = {h["keyword"] for h in heads}
    items = []
    for h in heads:
        c = h["cluster"]
        same_page = [r["keyword"] for r in by_url[url_key(h["url"])][1:]]  # other groups that belong to this page
        pool = [*same_page, *(c.get("secondary") or []), *(c.get("long_tail") or []), *(c.get("questions") or [])]
        sec = []
        for k in pool:
            if k not in taken and k not in sec:
                sec.append(k)
            if len(sec) >= 8:
                break
        taken.update(sec)
        items.append({"keyword": h["keyword"], "url": h["url"], "score": h["score"], "decision": h["decision"], "intent": h["intent"], "secondary": sec})
    waves = [items[i:i + size] for i in range(0, len(items), size)]
    return {"size": size, "waves": waves, "maturity": mat, "size_is_manual": bool(manual)}


def _plan_state(b: Any) -> dict[str, Any]:
    cur = (b.seo_autopilot or {}).get("keyword_plan") or {}
    return {"size": cur.get("size"), "active": max(1, int(cur.get("active") or 1)), "started": cur.get("started") or {}}


def wave_progress(db: Any, b: Any, plan: dict[str, Any] | None = None) -> dict[str, Any]:
    """How the active wave is doing, and whether the next one may start: every primary's page has a change confirmed live, the newest was confirmed at least 14 days ago (search figures
    lag), and at least half of the primaries have a Google position reading. Only readings that exist; the rest say so."""
    from ..models import Keyword, SiteChange
    from sqlalchemy import select
    plan = plan or wave_plan(db, b)
    state = _plan_state(b)
    wave = (plan["waves"][state["active"] - 1] if state["active"] <= len(plan["waves"]) else [])
    if not wave:
        return {"active": state["active"], "total": len(plan["waves"]), "size": plan["size"], "maturity": plan["maturity"], "size_is_manual": plan["size_is_manual"], "ready": False, "why": "There is no wave to measure yet.", "rows": [], "live": 0}
    ver = {}
    for u, at in db.execute(select(SiteChange.url, SiteChange.verified_at).where(SiteChange.business_id == b.id, SiteChange.status == "verified")):
        k = url_key(u)
        if at and (k not in ver or at > ver[k]):
            ver[k] = at
    ranks = {k.keyword: k.rank for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword.in_([w["keyword"] for w in wave])))}
    now = datetime.now(timezone.utc)
    rows = []
    for w in wave:
        at = ver.get(url_key(w["url"]))
        rows.append({**w, "live": at is not None, "live_days": (now - (at if at.tzinfo else at.replace(tzinfo=timezone.utc))).days if at else None, "rank": ranks.get(w["keyword"])})
    live = sum(1 for r in rows if r["live"])
    read = sum(1 for r in rows if r["rank"] is not None)
    old = all(r["live_days"] is not None and r["live_days"] >= 14 for r in rows)
    top20 = sum(1 for r in rows if r["rank"] is not None and r["rank"] <= 20)
    ready = live == len(rows) and old and read * 2 >= len(rows)
    why = ("Ready: every page of this wave is live for 14+ days and " f"{read} of {len(rows)} keywords have a Google position ({top20} in the top 20)." if ready else
           f"Not yet: {live} of {len(rows)} pages are live" + ("" if live < len(rows) or old else ", and the newest is under 14 days old") + f"; {read} of {len(rows)} keywords have a Google position (half are needed).")
    return {"active": state["active"], "total": len(plan["waves"]), "size": plan["size"], "maturity": plan["maturity"], "size_is_manual": plan["size_is_manual"], "ready": ready, "why": why, "rows": rows, "live": live, "with_rank": read, "top20": top20}


def advance_wave(db: Any, b: Any, force: bool = False) -> dict[str, Any]:
    """Starts the next wave when the active one is ready (or when a person insists)."""
    plan = wave_plan(db, b)
    prog = wave_progress(db, b, plan)
    if prog["active"] >= len(plan["waves"]):
        return {"ok": False, "message": "This is the last wave: every keyword with a page is already in a wave."}
    if not prog["ready"] and not force:
        return {"ok": False, "message": prog["why"]}
    cur = _plan_state(b)
    cur["active"] += 1
    cur["started"] = {**cur["started"], str(cur["active"]): datetime.now(timezone.utc).isoformat()}
    b.seo_autopilot = {**(b.seo_autopilot or {}), "keyword_plan": cur}
    db.commit()
    return {"ok": True, "message": f"Wave {cur['active']} started.", "active": cur["active"]}


def set_wave_size(db: Any, b: Any, size: int) -> dict[str, Any]:
    cur = _plan_state(b)
    cur["size"], cur["active"] = (max(3, min(30, int(size))) if size else None), 1  # 0 = follow the site's stage again
    b.seo_autopilot = {**(b.seo_autopilot or {}), "keyword_plan": cur}
    db.commit()
    return cur


def focus_queue(db: Any, b: Any) -> list[dict[str, Any]]:
    """The keywords being worked on, ONE AT A TIME inside the active wave, best first. `current` is the first whose page has no change confirmed yet. Keywords of later waves are not queued."""
    from ..models import SiteChange
    from sqlalchemy import select
    plan = wave_plan(db, b)
    state = _plan_state(b)
    wave = [w for i, ws in enumerate(plan["waves"], 1) if i <= state["active"] for w in ws]
    if not wave:
        return []
    done = {url_key(r[0]) for r in db.execute(select(SiteChange.url).where(SiteChange.business_id == b.id, SiteChange.status == "verified"))}
    rows = [{"keyword": w["keyword"], "url": w["url"], "score": w["score"], "decision": w["decision"], "secondary": w["secondary"], "done": url_key(w["url"]) in done} for w in wave]
    cur = next((r for r in rows if not r["done"]), None)
    for r in rows:
        r["current"] = r is cur
    return rows
