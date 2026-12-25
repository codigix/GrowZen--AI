"""Keyword preparation: the keyword list is organised into the lists a person would build by hand, and what gets tracked is chosen to fill each list,
not just the highest scores overall.

Lists (a keyword can be in several; its *main* list is the first that applies, in this order):
  brand     the business's own name ("codigix infotech", "codigix reviews")
  area      a locality inside the city ("pimpri", "hinjewadi", "baner")
  location  the city, region or "near me" ("digital marketing agency in pune")
  audience  who it is for ("for small business", "for clinics")
  enquiry   someone ready to hire or ask ("agency", "company", "cost", "services", "hire")
  service   one of the services the business offers
  trend     searches are rising now
  learn     a question or guide search (feeds blog posts, not service pages)

Each keyword also gets a *reach* (winnable / stretch / far, from the real difficulty reading when there is one) and a *stage*
(not ranking / page 2-3 "striking distance" / page 1 / top 3) so the work is aimed at moving positions. Nothing here is guessed from outside data:
a figure that is not known stays unknown.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

SEGMENTS = [
    ("brand", "Brand"), ("area", "Local areas"), ("location", "City and near me"), ("audience", "Target audience"),
    ("enquiry", "Ready to enquire"), ("service", "Services"), ("trend", "Rising now"), ("learn", "Learning questions"),
]
LABEL = dict(SEGMENTS)
ORDER = [k for k, _ in SEGMENTS]
# share of one tracking round given to each list (relative weights)
QUOTA = {"brand": 1, "area": 2, "location": 3, "audience": 2, "enquiry": 3, "service": 2, "trend": 2}
_LEGAL = {"pvt", "ltd", "private", "limited", "llp", "inc", "llc", "the", "and", "&", "co", "corp", "corporation", "opc"}
_GENERIC = {"infotech", "technologies", "technology", "solutions", "services", "digital", "marketing", "studio", "agency", "group", "global", "systems", "India", "india", "clinic", "hospital", "centre", "center"}
_ENQUIRY = re.compile(r"\b(hire|hiring|cost|costs|price|prices|pricing|quote|quotation|rates?|packages?|plans?|agency|agencies|company|companies|firm|firms|consultants?|consultancy|experts?|freelancers?|specialists?|providers?|near me|best|top|affordable|cheap|buy|book|booking|contact)\b", re.I)
_LEARN = re.compile(r"^(how|what|why|when|where|which|who|can|does|do|is|are|should|will)\b|\b(guide|tips|ideas|tutorial|examples?|meaning|checklist|vs\.?|versus|difference)\b", re.I)
_NEAR = re.compile(r"\bnear\s*me\b|\bnearby\b|\bnear by\b", re.I)
_FOR = re.compile(r"\bfor\s+(?:a\s+|an\s+|the\s+)?([a-z][a-z &-]{2,40})$", re.I)
_PLACE_TAIL = re.compile(r"\b(?:in|at|near)\s+([a-z][a-z-]{2,}(?:\s[a-z][a-z-]{2,})?)$", re.I)
_NOT_PLACE = {"small business", "business", "startups", "india", "2024", "2025", "2026", "the world", "usa", "uk", "online", "bulk", "bulk"}


def _words(s: Any) -> list[str]:
    return re.findall(r"[a-z0-9]+", str(s or "").lower())


def context(b: Any) -> dict[str, Any]:
    """What this business is: its brand words, its city and local areas, its services and who it serves."""
    name = [w for w in _words(getattr(b, "name", "")) if w not in _LEGAL]
    brand = {w for w in name if w not in {g.lower() for g in _GENERIC} and len(w) >= 4}
    host = re.sub(r"^https?://(www\.)?", "", str(getattr(b, "website", "") or "")).split("/")[0]
    brand |= {p for p in re.split(r"[.-]", host) if len(p) >= 5 and p not in {"codigixinfotech"} and p not in {"https", "http"}}
    if not brand and name:
        brand = {" ".join(name)}
    flat = lambda x: " ".join(_words(x))  # noqa: E731 - "Pimpri-Chinchwad" and "pimpri chinchwad" are the same place
    city_words = set(_words(getattr(b, "city", "")))
    areas = {flat(a) for a in re.split(r"[,;/]", f"{getattr(b, 'area', '') or ''},{','.join(getattr(b, 'target_areas', None) or [])}") if flat(a)}
    city_names = {flat(c) for c in re.split(r"[,;/]", f"{getattr(b, 'city', '') or ''}") if flat(c)}
    places = city_names | areas
    # a city-level word (the city, its state) is "location"; a locality inside it is "area". The first place named on the profile is the city.
    cityish = {p for p in places if p in city_names} | city_words | ({"pcmc"} if "chinchwad" in city_words else set()) | {"pune", "mumbai", "delhi", "bengaluru", "bangalore", "hyderabad", "chennai", "kolkata", "ahmedabad", "nashik", "nagpur"}
    local = {p for p in places if p not in cityish}
    svc: set[str] = set()
    for s in getattr(b, "services", None) or []:
        n = s.get("name") if isinstance(s, dict) else s
        svc.add(" ".join(_words(n)))
    for r in (((getattr(b, "seo_autopilot", None) or {}).get("services") or {}).get("rows") or []):
        svc.add(" ".join(_words(r.get("service"))))
    svc = {s for s in svc if s}
    aud = {w for w in _words(getattr(b, "target_audience", "")) if len(w) >= 4}
    return {"brand": brand, "cityish": cityish, "local": local, "city_words": city_words, "services": svc, "audience": aud}


def _service_hit(k: str, services: set[str]) -> bool:
    kw = set(_words(k))
    stop = {"and", "for", "the", "management", "services", "service", "agency", "company"}
    for s in services:
        sw = set(_words(s)) - stop
        if sw and len(sw & kw) >= min(2, len(sw)) and len(sw & kw) / len(sw) >= 0.6:
            return True
    return False


def tags_of(keyword: str, ctx: dict[str, Any], intent: str | None = None, trend: float | None = None) -> list[str]:
    k = str(keyword or "").lower()
    kw = set(_words(k))
    out: list[str] = []
    if any((b in kw) if " " not in b else (b in k) for b in ctx["brand"]):
        out.append("brand")
    if any(a and a in k for a in ctx["local"]):
        out.append("area")
    tail = _PLACE_TAIL.search(k)
    if _NEAR.search(k) or any(c and re.search(r"\b" + re.escape(c) + r"\b", k) for c in ctx["cityish"]) or (tail and tail.group(1).strip() not in _NOT_PLACE and "area" not in out and not _FOR.search(k) and tail.group(1).split()[0] not in {"the", "a", "an", "your", "my"}):
        out.append("location")
    f = _FOR.search(k)
    if (f and not any(c in f.group(1) for c in ctx["cityish"] | ctx["local"])) or (ctx["audience"] and ctx["audience"] & kw):
        out.append("audience")
    if intent in ("transactional", "commercial", "local") and _ENQUIRY.search(k) or (intent in ("transactional",) and "learn" not in out):
        out.append("enquiry")
    if _service_hit(k, ctx["services"]):
        out.append("service")
    if trend is not None and trend >= 60:
        out.append("trend")
    if intent == "informational" or _LEARN.search(k):
        out.append("learn")
    return out


def main_of(tags: list[str]) -> str:
    return next((t for t in ORDER if t in tags), "general")


def reach_of(kd: float | None, volume: float | None, brand: bool = False) -> str:
    """winnable: a real difficulty of 40 or less (or no reading and a modest search count); stretch: 41-65; far: harder than that, or a huge phrase with no reading."""
    if brand:
        return "winnable"
    if kd is not None:
        return "winnable" if kd <= 40 else "stretch" if kd <= 65 else "far"
    v = volume or 0
    return "far" if v > 40000 else "stretch" if v > 6000 else "winnable"


def stage_of(rank: float | None, checked: bool) -> str:
    if rank is None:
        return "not_ranking" if checked else "not_checked"
    return "top3" if rank <= 3 else "page1" if rank <= 10 else "striking" if rank <= 30 else "far_back"


def choose(cands: list[dict[str, Any]], ctx: dict[str, Any], cap: int, tracked: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Which new keywords to start tracking. `cands`: {id, keyword, volume, kd, trend, intent, score, priority, fit, rank}. `tracked`: the tracked ones, with the same keys.
    Each list is filled up to its share first (a list that is already full of tracked keywords gets nothing), then the rest goes to the best remaining. Far-out phrases are skipped."""
    held = {s: 0 for s in ORDER}
    for t in tracked:
        held[main_of(tags_of(t["keyword"], ctx, t.get("intent"), t.get("trend")))] = held.get(main_of(tags_of(t["keyword"], ctx, t.get("intent"), t.get("trend"))), 0) + 1
    total_w = sum(QUOTA.values())
    target = {s: max(1, round(w * max(cap, 15) * 2 / total_w)) for s, w in QUOTA.items()}  # what each list should hold in total, about two rounds' worth
    pool: dict[str, list[dict[str, Any]]] = {s: [] for s in ORDER}
    for c in cands:
        tg = tags_of(c["keyword"], ctx, c.get("intent"), c.get("trend"))
        main = main_of(tg)
        c = {**c, "tags": tg, "main": main}
        brand = "brand" in tg
        if (c.get("fit") or {}).get("fit") == "no" if isinstance(c.get("fit"), dict) else c.get("fit") == "no":
            continue
        if main == "learn":
            continue  # questions feed the blog plan, not the tracked service list
        c["reach"] = reach_of(c.get("kd"), c.get("volume"), brand)
        if c["reach"] == "far":
            continue
        ok = brand or (c.get("priority") in ("high", "medium") and (c.get("fit") or {}).get("fit") == "yes")
        if ok and main in pool:
            pool[main].append(c)
    rank = lambda c: (0 if c["reach"] == "winnable" else 1, -(c.get("score") or 0), -(c.get("volume") or 0))  # noqa: E731
    picked: list[dict[str, Any]] = []
    for s in ORDER:
        if s not in QUOTA:
            continue
        room = max(0, target[s] - held.get(s, 0))
        take = min(room, max(1, round(QUOTA[s] * cap / total_w)))
        for c in sorted(pool[s], key=rank)[:take]:
            picked.append(c)
    left = sorted((c for s in ORDER for c in pool[s] if c not in picked), key=rank)
    for c in left:
        if len(picked) >= cap:
            break
        picked.append(c)
    return picked[:cap]


def build(b: Any, recs: list[dict[str, Any]]) -> dict[str, Any]:
    """The plan of the tracked keywords: per list how many are tracked, how many rank, the ones to push (page 2-3), and which lists are still thin."""
    ctx = context(b)
    segs: dict[str, dict[str, Any]] = {s: {"label": LABEL[s], "tracked": 0, "ranking": 0, "page1": 0, "striking": 0, "winnable": 0, "examples": []} for s in ORDER}
    segs["general"] = {"label": "General", "tracked": 0, "ranking": 0, "page1": 0, "striking": 0, "winnable": 0, "examples": []}
    tags: dict[str, list[str]] = {}
    push: list[dict[str, Any]] = []
    stages = {"top3": 0, "page1": 0, "striking": 0, "far_back": 0, "not_ranking": 0, "not_checked": 0}
    reach = {"winnable": 0, "stretch": 0, "far": 0}
    for r in recs:
        tg = tags_of(r["keyword"], ctx, r.get("intent"), trend_value(r.get("trend")))
        main = main_of(tg)
        tags[r["keyword"]] = tg
        st = stage_of(r.get("rank"), bool(r.get("rank_checked")))
        rc = reach_of(r.get("kd"), r.get("volume"), "brand" in tg)
        stages[st] += 1
        reach[rc] += 1
        s = segs[main]
        s["tracked"] += 1
        s["ranking"] += int(r.get("rank") is not None)
        s["page1"] += int(st in ("top3", "page1"))
        s["striking"] += int(st == "striking")
        s["winnable"] += int(rc == "winnable")
        if len(s["examples"]) < 4:
            s["examples"].append(r["keyword"])
        if st == "striking":
            push.append({"keyword": r["keyword"], "rank": r.get("rank"), "volume": r.get("volume"), "url": r.get("url"), "segment": main})
    total_w = sum(QUOTA.values())
    want = {s: max(1, round(w * 30 / total_w)) for s, w in QUOTA.items()}
    gaps = [{"segment": s, "label": LABEL[s], "have": segs[s]["tracked"], "want": want[s]} for s in QUOTA if segs[s]["tracked"] < want[s]]
    push.sort(key=lambda x: (x["rank"] or 99, -(x["volume"] or 0)))
    return {"at": datetime.now(timezone.utc).isoformat(), "segments": segs, "stages": stages, "reach": reach, "gaps": gaps, "push": push[:15], "tags": tags,
            "brand_words": sorted(ctx["brand"])[:6], "local_areas": sorted(ctx["local"])[:10], "city_words": sorted(ctx["cityish"])[:10]}


def trend_value(trend: Any) -> float | None:
    from . import keyword_intel as ki
    try:
        return ki.trend_score(trend)
    except Exception:  # noqa: BLE001
        return None


def note(plan: dict[str, Any]) -> str:
    seg = plan["segments"]
    parts = [f"{seg[s]['label'].lower()} {seg[s]['tracked']}" for s in ORDER if s in QUOTA and seg[s]["tracked"]]
    st = plan["stages"]
    out = "Keyword lists: " + (", ".join(parts) or "none yet") + f". Positions: {st['page1'] + st['top3']} on page 1, {st['striking']} on pages 2-3 (to push), {st['not_ranking']} not ranking, {st['not_checked']} not checked yet."
    if plan["gaps"]:
        out += " Thin lists: " + ", ".join(f"{g['label'].lower()} ({g['have']}/{g['want']})" for g in plan["gaps"][:4]) + "."
    return out


_STOP = {"and", "the", "for", "with", "near", "best", "how", "what", "why", "does", "are", "you", "your", "our", "can", "services", "service", "company", "small", "business"}


def learn_groups(db: Any, b: Any, limit: int = 8) -> list[dict[str, Any]]:
    """Blog groups from the 'learning questions' list: question and guide searches found for the project (not tracked, so not in the money groups) that are about one of the money groups,
    gathered around that group's main keyword. A group needs at least 2 questions. The post links to the money group's page. Nothing is invented: every phrase is a found search."""
    from sqlalchemy import select
    from ..models import Article, KeywordCandidate
    from . import site_guard
    st = (b.seo_autopilot or {}).get("keyword_intel") or {}
    clusters = [c for c in st.get("clusters") or [] if c.get("primary") and c.get("decision") != "exclude"]
    if not clusters:
        return []
    ctx = context(b)
    used: set[str] = set()
    for a in db.scalars(select(Article.keyword, Article.secondary_keywords).where(Article.business_id == b.id, Article.status.in_(("completed", "generating", "pending")))):
        used.update(" ".join(str(x).lower().split()) for x in [a[0], *(a[1] or [])] if x)
    toks = lambda s: {w for w in re.findall(r"[a-z0-9]{3,}", s.lower()) if w not in _STOP}  # noqa: E731
    groups = [(c, toks(c["primary"] + " " + " ".join(c.get("secondary") or []))) for c in clusters]
    found: dict[int, list[dict[str, Any]]] = {}
    for r in db.scalars(select(KeywordCandidate).where(KeywordCandidate.business_id == b.id, KeywordCandidate.dismissed.is_(False))):
        k = " ".join(r.keyword.lower().split())
        if k in used or "learn" not in tags_of(k, ctx, r.intent, None):
            continue
        t = toks(k)
        best = max(range(len(groups)), key=lambda i: len(t & groups[i][1]), default=None)
        if best is None or len(t & groups[best][1]) < 1:
            continue
        found.setdefault(best, []).append({"keyword": k, "volume": r.volume or 0})
    out = []
    for i, qs in found.items():
        qs = sorted({q["keyword"]: q for q in qs}.values(), key=lambda q: -q["volume"])
        if len(qs) < 2:
            continue
        c = groups[i][0]
        out.append({"keyword": qs[0]["keyword"], "intent": "informational", "group": c.get("label"), "score": sum(q["volume"] for q in qs[:4]), "priority": "learn",
                    "supporting": [q["keyword"] for q in qs[1:10]], "links_to": c.get("url") if site_guard.same_host(c.get("url"), b.website) else None, "from_group_intent": "informational"})
    out.sort(key=lambda x: -x["score"])
    return out[:limit]
