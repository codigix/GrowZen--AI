"""Prepare keywords: from a keyword picked in the research to the wording people really search (near me, in each target area), measured with Google Keyword Planner,
with a primary/secondary role and a priority for each, and secondary ideas around the primary. Nothing is saved here; My Keywords is saved by the page in one go."""
from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Business, Keyword
from . import google_ads_client as ads
from . import countries, keyword_metrics, keyword_quality, market

NEAR = "near me"


def _norm(t: str) -> str:
    return " ".join((t or "").lower().split())


_NOT_A_PLACE = {"road", "rd", "street", "st", "lane", "marg", "chowk", "studio", "shop", "plot", "floor", "building", "complex", "society", "apartment", "opp", "opposite", "behind"}


def place_like(area: str) -> bool:
    """A place a customer would type after "in": a locality or a city. A whole street address (the business's own address saved as its area) is not one."""
    words = _norm(area).replace(",", " ").split()
    return 0 < len(words) <= 3 and not any(ch.isdigit() for ch in area) and not (set(words) & _NOT_A_PLACE)


def variants(keyword: str, areas: list[str]) -> list[dict[str, str]]:
    """The keyword itself, with 'near me', and with each target area: the ways a customer words the same search."""
    base = _norm(keyword)
    out = [{"keyword": base, "form": "base"}]
    low = base
    if NEAR not in low:
        out.append({"keyword": f"{base} {NEAR}", "form": "near"})
    for a in areas:
        if not place_like(a):
            continue  # a street address is not something people search with
        an = _norm(a)
        if an and an not in low:
            out.append({"keyword": f"{base} in {an}", "form": "area", "area": a})
    return out


def _saved(db: Session, b: Business) -> set[str]:
    return {_norm(k) for k in db.scalars(select(Keyword.keyword).where(Keyword.business_id == b.id))}


def related(db: Session, b: Business, seed: str, limit: int = 30) -> dict[str, Any]:
    """Searches around a picked keyword, from Keyword Planner, to choose the primary and secondary keywords from: on topic for the business (no other brand, service or place), not already saved,
    sharing a word with the picked keyword, the ones with the most searches first. The picked keyword is only the starting point: any of these can be the primary."""
    p = _norm(seed).replace(NEAR, "").strip()
    try:
        ideas = ads.keyword_ideas([p], limit=300, geo_target=ads.geo_target_for(market.serp_country(b)))
    except ads.GoogleAdsError as exc:
        return {"rows": [], "note": "Google Ads did not answer: " + str(exc)[:160]}
    except Exception as exc:  # noqa: BLE001 -- Planner not set up
        return {"rows": [], "note": f"Keyword Planner is not available: {str(exc)[:160]}"}
    saved = _saved(db, b)
    names = [_norm(i.get("keyword") or "") for i in ideas]
    junk = keyword_quality.check_all(b, [n for n in names if n])
    words = {w for w in p.split() if len(w) >= 3}
    rows = []
    for i, n in zip(ideas, names):
        vol = i.get("avg_monthly_searches") or 0
        if not n or n == p or n in saved or n in junk or not vol or len(set(n.split())) < len(n.split()) or (words and not words & set(n.split())):
            continue
        rows.append({"keyword": n, "form": "idea", "volume": vol, "cpc": i.get("high_top_of_page_bid"), "competition": i.get("competition"), "difficulty": i.get("competition_index"), "saved": False})
    rows.sort(key=lambda r: -(r["volume"] or 0))
    return {"rows": rows[:limit], "note": None}

WAYS = [
    ("near", "Near me", "The ways people ask for it close to where they are"),
    ("location", "In a place", "With your areas and the places around the business"),
    ("service", "With your services", "Joined with what the business offers"),
    ("trend", "Rising searches", "Searches that grew over the last months"),
    ("questions", "What people type", "Google's own suggestions: questions, comparisons, extra words"),
    ("buying", "Buying and comparing", "Price, best, online, cheap: words people use when they are ready to choose"),
    ("related", "Related searches", "From Google Keyword Planner"),
]
PER_WAY = 12
RISING = 0.30  # the last three months have at least this much more searches than the three before


def _growth(series: list[int]) -> float | None:
    """How much the last three months grew against the three before, from the last twelve months of searches; None when the figures are too small to say."""
    if len(series) < 6:
        return None
    before, now = sum(series[-6:-3]), sum(series[-3:])
    return None if before < 30 else (now - before) / before


def ways(db: Session, b: Business, seed: str) -> dict[str, Any]:
    """All the ways a picked keyword can be used, by kind, to choose the primary and secondary keywords from: near me, in a place (your areas and the localities around), with your services,
    rising searches, what people really type (Google suggestions), buying words and related searches. Each is a real wording with its Planner figures; the picked keyword is only the start."""
    from . import keywords as kwsvc  # noqa: PLC0415
    from .keyword_workspace import merge_key  # noqa: PLC0415
    from .providers.base import intent_of  # noqa: PLC0415
    base = _norm(seed).replace(NEAR, "").strip() or _norm(seed)
    country = market.serp_country(b)
    cand: dict[str, str] = {}  # phrase -> the way it was found

    def add(way: str, phrase: str) -> None:
        p = _norm(phrase)
        if p and p != base and p not in cand and len(p) <= 90 and len(set(p.split())) == len(p.split()):
            cand[p] = way
    for p in (f"{base} {NEAR}", f"{base} nearby", f"best {base} {NEAR}", f"cheap {base} {NEAR}", f"{base} open now", f"{base} shop {NEAR}"):
        add("near", p)
    places = [a for a in dict.fromkeys([*market.places(b), *(b.target_areas or [])]) if a and place_like(a)]
    try:
        places += [a for a in kwsvc.nearby_areas(b) if place_like(a)]
    except Exception:  # noqa: BLE001 -- the places around are a bonus
        pass
    for a in list(dict.fromkeys(_norm(str(x).split(",")[0]) for x in places))[:14]:  # "Wagholi, Pune" is the place Wagholi
        if a and a not in base:
            add("location", f"{base} in {a}")
    own = [x.get("name") if isinstance(x, dict) else x for x in (b.services or [])] + [b.primary_category]
    for sv in [_norm(str(x)) for x in own if x][:6]:
        if not sv or set(sv.split()) <= set(base.split()):
            continue
        if set(base.split()) <= set(sv.split()):  # the service already says the picked keyword: it is the wording
            add("service", sv)
            continue
        add("service", f"{base} {sv}")
        add("service", f"{sv} {base}")
    for p in (f"{base} price", f"{base} online", f"buy {base}", f"best {base}", f"cheap {base}", f"{base} for sale", f"{base} cost", f"top {base}"):
        add("buying", p)
    gl = (countries.gl(country) or "in").lower()
    for q in (base, f"how to {base}", f"best {base}", f"{base} for", f"{base} vs"):
        try:
            for text, _rel in kwsvc.autocomplete(q, gl)[:8]:
                add("questions", text)
        except Exception:  # noqa: BLE001 -- Google suggestions not reachable
            break
    rel = related(db, b, base, limit=40)
    related_rows = {r["keyword"]: r for r in rel["rows"]}
    for k in related_rows:
        add("related", k)
    saved = _saved(db, b)
    junk = keyword_quality.check_all(b, [p for p in cand if cand[p] != "related"])
    for p in [p for p in cand if p in junk or p in saved]:
        cand.pop(p, None)
    found, why = keyword_metrics.lookup([p for p in cand if p not in related_rows], country)
    metric = {p: {"volume": (found.get(p) or {}).get("volume"), "cpc": (found.get(p) or {}).get("cpc"), "difficulty": (found.get(p) or {}).get("difficulty"), "competition": (found.get(p) or {}).get("competition")} for p in cand if p not in related_rows}
    for p, r in related_rows.items():
        if p in cand:
            metric[p] = {"volume": r["volume"], "cpc": r["cpc"], "difficulty": r.get("difficulty"), "competition": r.get("competition")}
    ranked = sorted(cand, key=lambda p: -(metric.get(p, {}).get("volume") or 0))
    series = _trend_of(ranked[:60], country)
    grow = {p: _growth(series.get(p) or []) for p in ranked[:60]}
    rivals: dict[str, list[str]] = {}
    from ..models import KeywordCandidate  # noqa: PLC0415
    for c in db.scalars(select(KeywordCandidate).where(KeywordCandidate.business_id == b.id)):
        names = [str(x.get("domain") if isinstance(x, dict) else x) for x in (c.competitors or []) if x]
        if names:
            rivals[c.norm] = names[:3]

    def row(p: str, way: str) -> dict[str, Any]:
        m = metric.get(p, {})
        g = grow.get(p)
        return {"keyword": p, "form": way, "volume": m.get("volume"), "cpc": m.get("cpc"), "difficulty": m.get("difficulty"), "competition": m.get("competition"), "intent": intent_of(p), "saved": False,
                "competitors": rivals.get(merge_key(p), []), "trend": "rising" if g is not None and g >= RISING else "falling" if g is not None and g <= -RISING else ("steady" if g is not None else None),
                "growth": round(g * 100) if g is not None else None}
    out = []
    for way, title, hint in WAYS:
        if way == "trend":
            members = [p for p in ranked if grow.get(p) is not None and grow[p] >= RISING and (metric.get(p, {}).get("volume") or 0) >= 50]
            members.sort(key=lambda p: -grow[p])
        else:
            members = [p for p in ranked if cand[p] == way]
            if way in ("service", "buying"):
                members = [p for p in members if (metric.get(p, {}).get("volume") or 0) > 0]  # a made-up wording nobody searches is no help
        rows = [row(p, way) for p in members[:PER_WAY]]
        if rows:
            out.append({"id": way, "title": title, "hint": hint, "rows": rows})
    return {"keyword": seed, "ways": out, "note": rel["note"] or (why if not found else None)}


def prepare(db: Session, b: Business, keywords: list[str], areas: list[str] | None = None) -> dict[str, Any]:
    """Every picked keyword with its variants and the real Planner figures. The variant with the most searches among the local ones is suggested as primary."""
    areas = list({_norm(a): a for a in (areas if areas is not None else market.places(b)) if a}.values())[:5]
    picked = list(dict.fromkeys(_norm(k) for k in keywords if _norm(k)))[:12]
    groups = [{"keyword": k, "rows": variants(k, areas)} for k in picked]
    for g in groups[:6]:  # the related searches of the first few picked keywords (one Planner read each)
        rel = related(db, b, g["keyword"])
        g["ideas"], g["ideas_note"] = rel["rows"], rel["note"]
    for g in groups[6:]:
        g["ideas"], g["ideas_note"] = [], None
    phrases = [r["keyword"] for g in groups for r in g["rows"]]
    found, reason = keyword_metrics.lookup(phrases, market.serp_country(b))
    saved = _saved(db, b)
    from .keyword_workspace import merge_key  # noqa: PLC0415
    from ..models import KeywordCandidate  # noqa: PLC0415
    rivals: dict[str, list[str]] = {}
    for c in db.scalars(select(KeywordCandidate).where(KeywordCandidate.business_id == b.id)):
        names = [str(x.get("domain") if isinstance(x, dict) else x) for x in (c.competitors or []) if x]
        if names:
            rivals[c.norm] = names[:3]  # what the workspace already knows of who has the keyword: no new paid read
    from .providers.base import intent_of  # noqa: PLC0415
    for g in groups:
        for r in g["rows"]:
            m = found.get(r["keyword"]) or {}
            r.update({"volume": m.get("volume"), "cpc": m.get("cpc"), "competition": m.get("competition"), "difficulty": m.get("difficulty"),
                      "intent": intent_of(r["keyword"]), "saved": r["keyword"] in saved, "competitors": rivals.get(merge_key(r["keyword"]), [])})
        from .providers.base import intent_of as _intent  # noqa: PLC0415
        for r in g["ideas"]:
            r.update({"intent": _intent(r["keyword"]), "competitors": rivals.get(merge_key(r["keyword"]), [])})
        local = [r for r in g["rows"] if r["form"] != "base"]
        pool = local or g["rows"]
        everything = [*pool, *g["ideas"]]  # the picked keyword is only a suggestion: the primary is the best of its wordings and of the related searches
        best = max(everything, key=lambda r: (r.get("volume") or 0, r["form"] == "area"))
        for r in [*g["rows"], *g["ideas"]]:
            r["role"] = "primary" if r is best else "secondary"
            r["priority"] = "High" if r is best else "Medium"
    return {"groups": groups, "areas": areas, "metrics_note": reason if not found else None, "country": market.serp_country(b)}


def secondary(db: Session, b: Business, primary: str, limit: int = 40) -> dict[str, Any]:
    """Related searches around a primary keyword from Keyword Planner, without the ones that are off-topic for the business or already saved."""
    p = _norm(primary)
    try:
        ideas = ads.keyword_ideas([p], limit=300, geo_target=ads.geo_target_for(market.serp_country(b)))
    except ads.GoogleAdsError as exc:
        return {"rows": [], "note": "Google Ads did not answer: " + str(exc)[:160]}
    except Exception as exc:  # noqa: BLE001 -- Planner not set up
        return {"rows": [], "note": f"Keyword Planner is not available: {str(exc)[:160]}"}
    saved = _saved(db, b)
    names = [_norm(i.get("keyword") or "") for i in ideas]
    junk = keyword_quality.check_all(b, [n for n in names if n])
    p_words = set(p.replace(NEAR, "").split())  # a secondary keyword keeps every word of the primary (without 'near me')
    rows = []
    for i, n in zip(ideas, names):
        if not n or n == p or n in saved or n in junk or not p_words <= set(n.split()) or len(set(n.split())) < len(n.split()):
            continue
        rows.append({"keyword": n, "volume": i.get("avg_monthly_searches") or 0, "cpc": i.get("high_top_of_page_bid"), "competition": i.get("competition"), "saved": False})
    rows.sort(key=lambda r: -(r["volume"] or 0))
    return {"rows": rows[:limit], "note": None}


# ---------------------------------------------------------------------------------------------------------------------------------- saved keywords
_trends: dict[tuple[str, str], tuple[float, list[int]]] = {}


def _trend_of(keywords: list[str], country: str) -> dict[str, list[int]]:
    """The last twelve months of searches of each keyword from Keyword Planner, kept for a day."""
    import time  # noqa: PLC0415
    now = time.time()
    out: dict[str, list[int]] = {}
    todo = []
    for k in keywords:
        hit = _trends.get((country, k))
        if hit and now - hit[0] < 86400:
            out[k] = hit[1]
        else:
            todo.append(k)
    for i in range(0, len(todo), 100):
        chunk = todo[i:i + 100]
        try:
            got = ads.historical_metrics(chunk, geo_target=ads.geo_target_for(country))
        except Exception:  # noqa: BLE001 -- no trend rather than a failed page
            break
        for k in chunk:
            series = [int(m.get("searches") or 0) for m in ((got.get(k) or {}).get("monthly") or [])][-12:]
            _trends[(country, k)] = (now, series)
            out[k] = series
    return out


def saved(db: Session, b: Business) -> dict[str, Any]:
    """The Saved Keywords list: every kept keyword with its list (My List, Blog Ideas, Competitors), searches, difficulty, intent, cost, 12-month trend and the day it was added."""
    from .keyword_mapping import is_blog  # noqa: PLC0415
    rows = list(db.scalars(select(Keyword).where(Keyword.business_id == b.id).order_by(Keyword.id.desc())))
    cc = market.serp_country(b)
    trends = _trend_of([k.keyword for k in rows][:300], cc) if rows else {}
    from ..models import KeywordCandidate  # noqa: PLC0415
    from .keyword_workspace import merge_key  # noqa: PLC0415
    kds = {c.norm: c.kd for c in db.scalars(select(KeywordCandidate).where(KeywordCandidate.business_id == b.id)) if c.kd is not None}  # real difficulty read in the workspace
    out = []
    for k in rows:
        src = k.source if isinstance(k.source, dict) else {}
        text = " ".join(str(src.get(x) or "") for x in ("kind", "label", "from")).lower()
        listing = "Competitors" if ("competitor" in text or src.get("competitors")) else "Blog Ideas" if is_blog(k.keyword, k.intent) else "My List"
        out.append({"id": k.id, "keyword": k.keyword, "list": listing, "volume": k.volume, "kd": kds.get(merge_key(k.keyword), k.difficulty), "intent": k.intent, "cpc": k.cpc, "trend": trends.get(k.keyword), "added": (k.created_at.date().isoformat() if k.created_at else None), "mapping": k.mapping_status if k.mapping_status in ("optimization", "new_page", "completed") else ("mapped" if k.target_url else "not_mapped"), "page": k.target_url, "role": k.role,
                    "role": k.role, "priority": k.priority, "topic": k.cluster, "rank": k.rank, "prev_rank": k.prev_rank, "checked": k.rank_checked_at.isoformat() if k.rank_checked_at else None, "page": k.target_url})
    return {"rows": out, "country": cc, "lists": {n: sum(1 for r in out if r["list"] == n) for n in ("My List", "Blog Ideas", "Competitors")}}
