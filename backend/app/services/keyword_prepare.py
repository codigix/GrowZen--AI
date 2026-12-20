"""Prepare keywords: from a keyword picked in the research to the wording people really search (near me, in each target area), measured with Google Keyword Planner,
with a primary/secondary role and a priority for each, and secondary ideas around the primary. Nothing is saved here; My Keywords is saved by the page in one go."""
from __future__ import annotations

import re
import threading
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


# Words that say what the customer does with the thing (rent, buy, hire...), not what the thing is. They belong to many businesses, so alone they do not make a phrase about THIS one.
_ACTION = {"rent", "rental", "rentals", "renting", "hire", "hiring", "buy", "buying", "sale", "shop", "shops", "store", "stores", "online", "near", "nearby", "price", "prices", "pricing", "cost", "rates",
           "service", "services", "best", "top", "cheap", "affordable", "company", "agency", "zone", "available", "open", "now", "today", "india", "me", "for", "in", "on", "at", "of", "the", "a"}
_ai_down: dict[int, float] = {}  # project -> until when the AI screening is skipped after it failed (a page must not wait on it each time)
_screened: dict[tuple[int, str], bool] = {}  # (project, phrase) -> kept; the AI verdicts are kept for the run of the server so a phrase is judged once


def off_topic(db: Session, b: Business, seed: str, phrases: list[str], trusted: set[str] | None = None) -> set[str]:
    """The phrases that are not about what THIS business sells or where it works, so they are not offered: another product or service that shares a word (bike rent for a clothing rental), another
    brand, a place outside its areas. `trusted` are the wordings built here from the picked keyword and the business's own places and services: they stay. Of the rest, the ones without the picked
    keyword must name something the business sells (its services, categories, offerings), and when an AI is set up it judges all of them against the whole profile (a place it does not serve, another
    product). Nothing is hidden when too little is known about the business to say what is off topic."""
    base = _norm(seed).replace(NEAR, "").strip()
    own = set(trusted or ())
    rest = [p for p in dict.fromkeys(phrases) if p not in own]
    if not rest:
        return set()
    drop: set[str] = set()
    vocab = keyword_quality.vocabulary(b)
    topic = {w for w in vocab if w not in {keyword_quality._stem(a) for a in _ACTION}}
    if len(topic) >= 2:
        stem = keyword_quality._stem
        drop |= {p for p in rest if base not in p and not ({stem(w) for w in p.split()} & topic)}  # no word of what the business sells, and not a variant of the picked keyword
    left = [p for p in rest if p not in drop]
    from . import ai  # noqa: PLC0415
    import time as _t  # noqa: PLC0415
    if left and ai.is_configured() and _ai_down.get(b.id, 0) < _t.time():
        todo = [p for p in left if (b.id, p) not in _screened][:60]
        if todo:
            try:
                from . import keyword_fit  # noqa: PLC0415
                ctx = keyword_fit._context(db, b)
            except Exception:  # noqa: BLE001
                ctx = None
            if ctx is not None:
                system = ("You decide which search phrases belong to ONE business. Use ONLY the facts given. A phrase belongs when a customer of THIS business could type it to find what it sells, in the area it serves. "
                              "It does not belong when it is about another product or service that only shares a word (bike rent or car rent for a clothing rental), another company's brand, a place outside the area it "
                              "serves, a job, a complaint, or nothing the business offers. Reply with JSON only.")
                user = (f"The business:\n{ctx}\n\nThe keyword they picked to work on: {seed}\n\nPhrases:\n" + "\n".join(f"{i}. {p}" for i, p in enumerate(todo)) +
                        '\n\nAnswer exactly: {"results": [{"i": 0, "belongs": true}]}')

                def work() -> None:
                    try:
                        data = ai.complete_json(system, user, temperature=0.1, max_tokens=min(3000, 40 * len(todo) + 200))
                        for r in data.get("results") or []:
                            try:
                                _screened[(b.id, todo[int(r["i"])])] = bool(r.get("belongs"))
                            except (KeyError, ValueError, TypeError, IndexError):
                                continue
                    except Exception:  # noqa: BLE001 -- without the AI the words of the business decide alone
                        _ai_down[b.id] = _t.time() + 120
                th = threading.Thread(target=work, daemon=True)
                th.start()
                th.join(4)  # the page never waits longer than this for the AI; a slow answer still lands in the cache for next time
                if th.is_alive():
                    _ai_down[b.id] = _t.time() + 60  # the other keywords of this page do not wait for it again
        drop |= {p for p in left if _screened.get((b.id, p)) is False}
    return drop


def known(db: Session, b: Business, keywords: list[str]) -> dict[str, dict[str, Any]]:
    """What the database already holds about each keyword, for the table: which of the CHOSEN competitors rank for it and where (their kept ranked-keywords read), and where the project stands
    (the tracked keyword's last position). Nothing is asked from an outside service."""
    from ..competitors import hygiene  # noqa: PLC0415
    from ..models import CompetitorKeyword  # noqa: PLC0415
    names = {_norm(k): k for k in keywords if k}
    out: dict[str, dict[str, Any]] = {k: {"rivals": [], "yours": None} for k in keywords if k}
    if not names:
        return out
    try:
        domains = [d.replace("www.", "") for d in hygiene.saved_competitor_domains(db, b, limit=12)]
    except Exception:  # noqa: BLE001 -- the competitors are a bonus
        domains = []
    if domains:
        for r in db.scalars(select(CompetitorKeyword).where(CompetitorKeyword.business_id == b.id, CompetitorKeyword.domain.in_(domains), CompetitorKeyword.keyword.in_(list(names)))):
            out[names[r.keyword]]["rivals"].append({"domain": r.domain, "position": r.position, "url": r.url})
        for v in out.values():
            v["rivals"].sort(key=lambda x: (x["position"] is None, x["position"] or 0))
    for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword.in_(list(names)))):
        if k.rank:
            out[names[_norm(k.keyword)]]["yours"] = k.rank
    return out


def related(db: Session, b: Business, seed: str, limit: int = 30) -> dict[str, Any]:
    """Searches around a picked keyword, from Keyword Planner, to choose the primary and secondary keywords from: on topic for the business (no other brand, service or place), not already saved,
    sharing a word with the picked keyword, the ones with the most searches first. The picked keyword is only the starting point: any of these can be the primary."""
    p = _norm(seed).replace(NEAR, "").strip()
    stem = keyword_quality._stem
    topic = {w for w in keyword_quality.vocabulary(b) if w not in {stem(a) for a in _ACTION}}
    seeds = [p]
    if topic and not ({stem(w) for w in p.split()} & topic):  # "rent zone" does not say what the business rents: its own services are searched too, so the ideas are about them
        own = []
        for sv in [x.get("name") if isinstance(x, dict) else x for x in (b.services or [])]:
            sv = re.sub(r"\s+(in|near|at)\s+.*$", "", _norm(str(sv or ""))).strip()  # "cloths on rent in wagholi" -> "cloths on rent"
            if sv and sv not in own and sv != p:
                own.append(sv)
        seeds += own[:3]
    try:
        ideas = ads.keyword_ideas(seeds, limit=300, geo_target=ads.geo_target_for(market.serp_country(b)))
    except ads.GoogleAdsError as exc:
        return {"rows": [], "note": "Google Ads did not answer: " + str(exc)[:160]}
    except Exception as exc:  # noqa: BLE001 -- Planner not set up
        return {"rows": [], "note": f"Keyword Planner is not available: {str(exc)[:160]}"}
    saved = _saved(db, b)
    names = [_norm(i.get("keyword") or "") for i in ideas]
    junk = keyword_quality.check_all(b, [n for n in names if n])
    words = {w for w in p.split() if len(w) >= 3}
    rows = []
    off = off_topic(db, b, p, [n for n in names if n])
    for i, n in zip(ideas, names):
        vol = i.get("avg_monthly_searches") or 0
        if not n or n == p or n in saved or n in junk or n in off or not vol or len(set(n.split())) < len(n.split()) or (words and not words & set(n.split()) and not ({stem(w) for w in n.split()} & topic)):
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
    junk = {**junk, **{p: "off topic" for p in off_topic(db, b, base, list(cand), trusted={p for p in cand if cand[p] in ("near", "location", "service", "buying")})}}  # only what is about the business's own services and scope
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
    real = known(db, b, ranked)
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
                "growth": round(g * 100) if g is not None else None, "series": series.get(p) or None, **{k: v for k, v in real.get(p, {}).items()}}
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
    areas = list({_norm(a): a for a in (areas if areas is not None else market.places(b)) if a and place_like(a)}.values())[:5]  # a street address saved as the project's area is not a place people search with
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
    real = known(db, b, [r["keyword"] for g in groups for r in [*g["rows"], *g["ideas"]]])
    series = _trend_of(sorted({r["keyword"] for g in groups for r in [*g["rows"], *g["ideas"]]}, key=lambda k: -((found.get(k) or {}).get("volume") or 0))[:80], market.serp_country(b))
    for g in groups:
        for r in [*g["rows"], *g["ideas"]]:
            ser = series.get(r["keyword"]) or None
            gr = _growth(ser or [])
            r.update({**real.get(r["keyword"], {}), "series": ser, "growth": round(gr * 100) if gr is not None else None,
                      "trend": ("rising" if gr >= RISING else "falling" if gr <= -RISING else "steady") if gr is not None else None})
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


def _trend_of(keywords: list[str], country: str, *, fetch: bool = True) -> dict[str, list[int]]:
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
    if not fetch:  # a page load never waits for Keyword Planner: what is kept is shown, the rest is filled in the background
        if todo:
            import threading  # noqa: PLC0415
            threading.Thread(target=_trend_of, args=(todo, country), daemon=True).start()
        return out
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
    trends = _trend_of([k.keyword for k in rows][:300], cc, fetch=False) if rows else {}
    from ..models import KeywordCandidate  # noqa: PLC0415
    from .keyword_workspace import merge_key  # noqa: PLC0415
    kds = {c.norm: c.kd for c in db.scalars(select(KeywordCandidate).where(KeywordCandidate.business_id == b.id)) if c.kd is not None}  # real difficulty read in the workspace
    try:  # a difficulty read in the Keyword Magic Tool is kept as a report: it counts here too, and is kept on the saved keyword so every page shows it
        from .competitor_keyword_report import kd_known  # noqa: PLC0415
        real = kd_known(db, b, [k.keyword for k in rows])
        fixed = False
        for k in rows:
            if k.difficulty is None and isinstance(real.get(k.keyword), (int, float)):
                k.difficulty, fixed = int(real[k.keyword]), True
        if fixed:
            db.commit()
    except Exception:  # noqa: BLE001 - the list must open even if this lookup fails
        db.rollback()
        real = {}
    out = []
    for k in rows:
        src = k.source if isinstance(k.source, dict) else {}
        text = " ".join(str(src.get(x) or "") for x in ("kind", "label", "from")).lower()
        listing = "Competitors" if ("competitor" in text or src.get("competitors")) else "Blog Ideas" if is_blog(k.keyword, k.intent) else "My List"
        out.append({"id": k.id, "keyword": k.keyword, "list": listing, "volume": k.volume, "kd": kds.get(merge_key(k.keyword), real.get(k.keyword, k.difficulty)), "intent": k.intent, "cpc": k.cpc, "trend": trends.get(k.keyword), "added": (k.created_at.date().isoformat() if k.created_at else None), "mapping": k.mapping_status if k.mapping_status in ("optimization", "new_page", "completed") else ("mapped" if k.target_url else "not_mapped"), "page": k.target_url, "role": k.role,
                    "role": k.role, "priority": k.priority, "topic": k.cluster, "rank": k.rank, "prev_rank": k.prev_rank, "checked": k.rank_checked_at.isoformat() if k.rank_checked_at else None, "page": k.target_url, "since": src.get("since"), "existing": src.get("kind") == "existing"})
    return {"rows": out, "country": cc, "lists": {n: sum(1 for r in out if r["list"] == n) for n in ("My List", "Blog Ideas", "Competitors")}}
