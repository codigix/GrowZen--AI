"""Keyword ideas: the keyword overview (Keyword Planner figures, ideas, questions, countries) and the AI keyword plan. Searches are never saved: results are kept in memory only (services/report_cache)."""
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..competitors import intel
from ..db import get_db, release_connection
from ..deps import get_business
from ..models import Business, Keyword
from ..services import keyword_metrics, market
from ..services.providers.base import intent_of
from .seo import _wanted

router = APIRouter(prefix="/businesses/{business_id}/seo", tags=["seo"])


class OverviewIn(BaseModel):
    keyword: str = Field(min_length=2, max_length=120)
    place: str | None = Field(default=None, max_length=120)  # one place inside the country (older callers)
    places: list[str] = Field(default_factory=list, max_length=5)  # target areas inside the country, any number up to five; empty = the whole country
    lite: bool = False  # only the ideas and the keyword's own figures: the country list and the world volume (the slowest parts) are left out
    country: str | None = Field(default=None, min_length=2, max_length=2)  # a country code; empty = the project's own
    refresh: bool = False  # read it again from the outside services (Update metrics); otherwise the kept report is shown


_COUNTRY_NAMES = {"IN": "India", "US": "United States", "GB": "United Kingdom", "AU": "Australia", "CA": "Canada", "AE": "United Arab Emirates", "SG": "Singapore", "DE": "Germany", "FR": "France",
                  "IT": "Italy", "ES": "Spain", "BR": "Brazil", "NL": "Netherlands", "ID": "Indonesia", "TR": "Turkey", "MX": "Mexico", "JP": "Japan", "NZ": "New Zealand", "ZA": "South Africa", "SA": "Saudi Arabia", "NG": "Nigeria", "KE": "Kenya", "PK": "Pakistan", "BD": "Bangladesh", "LK": "Sri Lanka", "MY": "Malaysia", "PH": "Philippines"}
_QUESTION = re.compile(r"^(what|how|why|when|where|which|who|can|does|do|is|are|should|will)\b")


_NOISE = frozenset({"a", "an", "the", "get", "more", "from", "can", "how", "to", "for", "in", "of", "and", "what", "is", "are", "do", "does", "i", "my", "you", "your", "with", "on", "at", "best", "top",
                    "near", "me", "should", "will", "why", "when", "where", "which", "who", "make", "use", "using"})


def _core_seeds(kw: str) -> list[str]:
    """The main words of a long question, longest first ("how can a clinic get more patients from google" -> "clinic patients google", then "clinic patients"), for when Google has nothing on the exact text."""
    words = [w for w in re.findall(r"[a-z0-9]+", kw.lower()) if w not in _NOISE]
    return [s for s in dict.fromkeys(" ".join(words[:n]) for n in (4, 3, 2)) if len(s.split()) >= 2 and s != kw]


def _idea_groups(kw: str, ideas: list[dict]) -> dict[str, list[dict]]:
    """Google's ideas split three ways: similar (carry every word of the keyword), related (the rest), questions (start with what, how, why...)."""
    words = [w for w in kw.split() if len(w) > 2]
    out: dict[str, list[dict]] = {"similar": [], "related": [], "questions": []}
    for i in ideas:
        k = i["keyword"].lower()
        if k == kw:
            continue
        row = {"keyword": i["keyword"], "volume": i["avg_monthly_searches"], "index": i["competition_index"], "competition": i["competition"], "cpc": i["high_top_of_page_bid"],
               "monthly": [{"year": m["year"], "month": m["month"], "searches": m["monthly_searches"]} for m in (i.get("monthly_search_volumes") or [])][-12:]}
        group = "questions" if _QUESTION.match(k) else "similar" if words and all(w in k for w in words) else "related"
        out[group].append(row)
    for g in out.values():
        g.sort(key=lambda r: -(r["volume"] or 0))
    return {k: {"total": len(v), "volume": sum(r["volume"] or 0 for r in v), "rows": v[:25],
                "all": [{"keyword": r["keyword"], "volume": r["volume"], "index": r["index"], "cpc": r["cpc"], "intent": intent_of(r["keyword"])} for r in v]} for k, v in out.items()}


def _clusters(kw: str, ideas: list[dict]) -> list[dict]:
    """Topics inside Google's ideas: the word (not in the keyword itself) that the most searched ideas share, with the biggest idea as the topic's name.
    {topic, label, volume, count, keywords: [{keyword, volume}]}: a keyword strategy built from what people really search."""
    seed = set(re.findall(r"[a-z0-9]+", kw.lower()))
    groups: dict[str, list[tuple[int, str]]] = {}
    for i in ideas:
        k, v = i["keyword"].lower(), i["avg_monthly_searches"] or 0
        if k == kw:
            continue
        for w in {w for w in re.findall(r"[a-z0-9]+", k) if len(w) > 2 and w not in seed and w not in _NOISE}:
            groups.setdefault(w, []).append((v, k))
    out, used = [], set()
    for w, members in sorted(groups.items(), key=lambda kv: -sum(v for v, _ in kv[1])):
        if len(members) < 3:
            continue
        members.sort(reverse=True)
        label = members[0][1]
        if label in used:
            continue
        used.add(label)
        out.append({"topic": w, "label": label, "volume": sum(v for v, _ in members), "count": len(members), "keywords": [{"keyword": k, "volume": v} for v, k in members[:10]]})
        if len(out) >= 12:
            break
    return out


def _variant(k: str, kw: str) -> bool:
    """True when `k` is the keyword itself written another way: the same words in another order, or a near spelling (Google counts those together and gives them the keyword's own volume)."""
    import difflib  # noqa: PLC0415
    a, b = k.lower().strip(), kw.lower().strip()
    if a == b:
        return True
    little = {"and", "the", "a", "an", "of", "in", "for", "to", "on"}
    ta, tb = sorted(set(re.findall(r"[a-z0-9]+", a)) - little), sorted(set(re.findall(r"[a-z0-9]+", b)) - little)
    return ta == tb or difflib.SequenceMatcher(None, a, b).ratio() >= 0.86


_Q_STARTS = ("what is", "what are", "what does", "how to", "how do", "how does", "how can", "how much", "why", "can", "does", "is", "are", "which", "when", "where", "who", "should")


def _questions(kw: str, geo: str | None, country: str) -> list[dict]:
    """Questions people type about the keyword: Google's own suggestions for "what is ...", "how to ..." and the rest, then each one's searches a month from the Keyword Planner."""
    from app.services.fanout import ThreadPoolExecutor  # noqa: PLC0415

    from ..services import countries, keywords  # noqa: PLC0415
    from ..services import google_ads_client as ads  # noqa: PLC0415
    gl = countries.gl(country)

    def ask(prefix: str) -> list[str]:
        try:
            return [s for s, _r in keywords.autocomplete(f"{prefix} {kw}", gl)]
        except Exception:  # noqa: BLE001 -- one prefix failing must not lose the others
            return []
    with ThreadPoolExecutor(max_workers=8) as pool:
        found = [s for part in pool.map(ask, _Q_STARTS) for s in part]
    words = set(re.findall(r"[a-z0-9]+", kw.lower()))
    qs = list(dict.fromkeys(s.lower().strip() for s in found if s.lower().startswith(_Q_STARTS) and words <= set(re.findall(r"[a-z0-9]+", s.lower())) and len(s) < 90))[:200]
    if not qs:
        return []
    try:
        got = ads.historical_metrics(qs, geo_target=geo or ads.geo_target_for(country))
    except Exception:  # noqa: BLE001 -- without volumes the questions are not listed
        return []
    return [{"keyword": q, "avg_monthly_searches": (got.get(q) or {}).get("volume"), "competition": (got.get(q) or {}).get("competition"), "competition_index": (got.get(q) or {}).get("competition_index"),
             "high_top_of_page_bid": (got.get(q) or {}).get("cpc"), "monthly_search_volumes": [{"year": m["year"], "month": m["month"], "monthly_searches": m["searches"]} for m in (got.get(q) or {}).get("monthly") or []]}
            for q in qs if (got.get(q) or {}).get("volume")]


def _world_volume(kw: str) -> int | None:
    """Searches a month for the keyword in every location at once (Google Keyword Planner with no location chosen)."""
    from ..services import google_ads_client as ads  # noqa: PLC0415
    try:
        return (ads.historical_metrics([kw], geo_target=None).get(kw) or {}).get("volume")
    except Exception:  # noqa: BLE001 -- no world figure only leaves the total out
        return None


def _by_country(kw: str, home: str | None) -> list[dict]:
    """The same keyword's searches per month and top-of-page bid in each country Google Ads is asked about (the home country first). A country Google gives nothing for is left out."""
    from ..services import google_ads_client as ads  # noqa: PLC0415
    codes = list(dict.fromkeys([c for c in [(home or "").upper()] if c in _COUNTRY_NAMES] + list(_COUNTRY_NAMES)))[:20]
    def ask(code: str) -> dict | None:
        try:
            got = ads.historical_metrics([kw], geo_target=ads.geo_target_for(code)).get(kw)
        except Exception:  # noqa: BLE001 -- one country failing must not hide the others
            return None
        return {"code": code, "name": _COUNTRY_NAMES[code], "volume": got["volume"], "cpc": got["cpc"], "index": got["competition_index"], "monthly": [{"year": m["year"], "month": m["month"], "searches": m["searches"]} for m in got.get("monthly") or []]} if got and got.get("volume") else None
    from app.services.fanout import ThreadPoolExecutor  # noqa: PLC0415
    with ThreadPoolExecutor(max_workers=8) as pool:  # the countries are asked together, not one after the other
        out = [r for r in pool.map(ask, codes) if r]
    total = sum(r["volume"] for r in out) or 1
    for r in out:
        r["share"] = round(r["volume"] * 100 / total, 1)
    return sorted(out, key=lambda r: -r["volume"])


@router.post("/keyword-overview")
def keyword_overview(body: OverviewIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The keyword overview. Read once from Keyword Planner and kept: shown from the database until Update metrics asks for a fresh read. Where the business stands is always current."""
    from ..services import report_cache  # noqa: PLC0415
    country = (body.country or "").upper() or market.serp_country(b)
    places = _wanted(body)
    kw = " ".join(body.keyword.lower().split())
    if not body.refresh:
        kept = report_cache.get(db, b.id, "overview", f"{kw}|{int(body.lite)}", country, places)
        if kept is not None:
            saved = db.scalar(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword == kw))
            if saved is not None and isinstance(kept.get("you"), dict):  # the rank of the project is not part of what is kept: it is read fresh from the database
                kept["you"] = {**kept["you"], "tracked": bool(saved.tracked), "rank": saved.rank, "prev_rank": saved.prev_rank, "checked_at": saved.rank_checked_at, "target_url": saved.target_url}
            return kept
    out = _overview_live(body, b, db)
    if isinstance(out, dict):
        report_cache.put(b.id, "overview", f"{kw}|{int(body.lite)}", country, places, out)
    return out


_MALE = {"men", "mens", "men's", "man", "male", "groom", "grooms", "gent", "gents", "boy", "boys", "sherwani", "kurta", "dhoti"}
_FEMALE = {"bride", "brides", "bridal", "bridesmaid", "bridesmaids", "woman", "women", "womens", "women's", "lady", "ladies", "girl", "girls", "female", "saree", "sarees", "sari", "lehenga", "gown", "gowns"}
_GENERIC = {"wear", "wears", "dress", "dresses", "cloth", "clothes", "clothing", "outfit", "outfits", "online", "buy", "best", "for", "in", "on", "near", "me", "the", "a", "and", "of", "to", "shop", "store", "price", "cheap", "new"}
_SAME = [{"bridal", "bride", "brides", "bridesmaid", "bridesmaids", "wedding", "weddings", "marriage"}, {"rent", "rental", "rentals", "hire", "renting"}, {"saree", "sarees", "sari", "saris"},
         {"lehenga", "lehengas", "lehnga"}, {"gown", "gowns"}, {"suit", "suits"}]


def _words(text: str) -> set[str]:
    import re as _re  # noqa: PLC0415
    return set(_re.findall(r"[a-z0-9']+", (text or "").lower()))


def _fits(idea: str, seed: str) -> bool:
    """Is a Keyword Planner idea about what was asked? Google's ideas drift (a bridal wear search brings men's wedding wear and groom dresses). An idea is kept when it
    - is not for the other audience (a seed that says bridal, women or ladies drops men's and groom's; a seed that says men drops the women's), and
    - shares the seed's own distinctive words, or a close word for them (bridal = bride = wedding), when the seed has such words."""
    s, w = _words(seed), _words(idea)
    seed_female, seed_male = bool(s & _FEMALE), bool(s & _MALE)
    if seed_female and not seed_male and (w & _MALE):
        return False
    if seed_male and not seed_female and (w & _FEMALE):
        return False
    if (w & {"guest", "guests", "attend", "attending"}) and not (s & {"guest", "guests", "attend", "attending"}):  # what a wedding guest wears is not what the bride wears
        return False
    anchors = {x for x in s if x not in _GENERIC and len(x) > 2}
    if not anchors:
        return True
    for x in anchors:
        group = next((g for g in _SAME if x in g), {x})
        if w & group:
            return True
    return False


def _overview_live(body: OverviewIn, b: Business, db: Session):
    """One keyword from the Google Ads Keyword Planner: monthly searches and the 12-month trend, competition, the bid range and related ideas, for the business's country.
    Where the business stands comes from its saved keyword (its last rank check). The Planner has no results page, so no top 10 / Maps pack is shown here."""
    from ..services import google_ads_client as ads  # noqa: PLC0415
    if not keyword_metrics.enabled():
        raise HTTPException(400, "Keyword Overview uses the Google Ads Keyword Planner: set the GOOGLE_ADS_* values on the SEO backend.")
    kw = " ".join(body.keyword.lower().split())
    saved = db.scalar(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword == kw))  # the only database read of this endpoint: done first
    you = {"tracked": bool(saved and saved.tracked), "rank": saved.rank if saved else None, "prev_rank": saved.prev_rank if saved else None,
           "checked_at": saved.rank_checked_at if saved else None, "target_url": saved.target_url if saved else None}
    release_connection(db)  # so the connection is not held through the many Google Ads calls below
    country = (body.country or "").upper() or market.serp_country(b)
    geo, found_as = ads.geo_target_for(country), None
    wanted = _wanted(body)
    if wanted:
        from ..services import keyword_locations  # noqa: PLC0415
        geos, names = [], []
        for n in wanted:
            try:
                res, canonical = keyword_locations.resource(b, n, country)
            except ads.GoogleAdsError as exc:
                raise HTTPException(502, "Google Ads did not answer: " + ("; ".join(getattr(exc, "details", []) or []) or str(exc))[:200]) from exc
            if not res:
                raise HTTPException(404, f"Google has no location called \"{n}\".")
            geos.append(res)
            names.append(canonical or n)
        geo, found_as = (geos if len(geos) > 1 else geos[0]), ", ".join(names)
    try:
        seeds = [kw]
        if wanted:  # a target place was set: the keyword is also asked with the place and with "near me", so the ideas are local ones and not only the general ones
            for n in names[:3]:
                short = n.split(",")[0].strip().lower()
                if short and short not in kw:
                    seeds.append(f"{kw} {short}")
            if "near me" not in kw:
                seeds.append(f"{kw} near me")
        ideas = ads.keyword_ideas(seeds, limit=1500, include_monthly=True, geo_target=geo)
    except ads.GoogleAdsNotConfigured as exc:
        raise HTTPException(400, str(exc)) from exc
    except ads.GoogleAdsError as exc:
        raise HTTPException(502, "Google Ads did not answer: " + ("; ".join(getattr(exc, "details", []) or []) or str(exc))[:200]) from exc
    ideas_from = None
    if len(ideas) <= 1:  # a very specific keyword has no ideas of its own: the ideas of its main words are offered instead (and said so)
        for seed in _core_seeds(kw):
            try:
                more = [i for i in ads.keyword_ideas([seed], limit=1500, include_monthly=True, geo_target=geo) if i["keyword"].lower() != kw]
            except ads.GoogleAdsError:
                more = []
            if len(more) > 1:
                ideas, ideas_from = ideas + more, seed
                break
    exact = next((i for i in ideas if i["keyword"].lower() == kw), None)
    try:
        got = ads.historical_metrics([kw], geo_target=geo).get(kw)
    except ads.GoogleAdsError:
        got = None
    if got:  # the exact keyword's own figures; the same ones the country list and every other card use
        exact = {**(exact or {}), "avg_monthly_searches": got["volume"], "competition": got["competition"], "competition_index": got["competition_index"], "low_top_of_page_bid": got.get("cpc_low"),
                 "high_top_of_page_bid": got["cpc"], "cpc_avg": got.get("cpc_avg"), "monthly_search_volumes": [{"year": m["year"], "month": m["month"], "monthly_searches": m["searches"]} for m in got.get("monthly") or []]}
        ms = [m["searches"] for m in got.get("monthly") or []]
        if len(ms) >= 6 and sum(ms[-6:-3]):
            exact["three_month_change"] = round((sum(ms[-3:]) - sum(ms[-6:-3])) * 100 / sum(ms[-6:-3]), 1)
        if len(ms) >= 12 and ms[0]:
            exact["yoy_change"] = round((ms[-1] - ms[0]) * 100 / ms[0], 1)
    listing = [i for i in ideas if not _variant(i["keyword"], kw)]  # the keyword's own spellings and word orders are not ideas
    listing = [i for i in listing if _fits(i["keyword"], kw)]  # ideas about another audience or another thing than what was asked (men's wear for a bridal search) are left out
    groups = _idea_groups(kw, listing)
    asked = _questions(kw, geo, country)  # Google rarely lists questions as ideas: the ones people type into Google are asked of its suggestions, then measured
    if asked:
        groups["questions"] = _idea_groups(kw, asked)["questions"]
    world = [] if body.lite else _by_country(kw, country)
    monthly = [{"year": m["year"], "month": m["month"], "searches": m["monthly_searches"]} for m in (exact or {}).get("monthly_search_volumes", [])][-12:]
    ci = (exact or {}).get("competition_index")
    return {
        "keyword": kw, "location": intel.default_location(b), "country": country, "place": found_as, "intent": intent_of(kw), "source": "Google Ads Keyword Planner",
        "found": exact is not None,
        "metrics": {"volume": (exact or {}).get("avg_monthly_searches"), "competition": (exact or {}).get("competition"), "competition_index": ci,
                    "difficulty": ci if (exact or {}).get("competition") not in (None, "UNSPECIFIED") else None,
                    "cpc_low": (exact or {}).get("low_top_of_page_bid"), "cpc_high": (exact or {}).get("high_top_of_page_bid"), "cpc_avg": (exact or {}).get("cpc_avg"),
                    "density": round(ci / 100, 2) if ci is not None else None,
                    "three_month_change": (exact or {}).get("three_month_change"), "yoy_change": (exact or {}).get("yoy_change"), "monthly": monthly},
        "ideas": [{"keyword": i["keyword"], "volume": i["avg_monthly_searches"], "competition": i["competition"], "index": i["competition_index"], "cpc": i["high_top_of_page_bid"]} for i in ideas if i["keyword"].lower() != kw][:40],
        "groups": groups, "clusters": _clusters(kw, listing), "countries": world, "world_volume": None if body.lite else _world_volume(kw), "ideas_from": ideas_from,
        "you": you,
    }


class AiPlanIn(BaseModel):
    hint: str = Field(default="", max_length=200)  # what to focus on, e.g. "bridal wear"; empty = the whole business
    places: list[str] = Field(default_factory=list, max_length=5)  # the target places; empty = the project's own target areas, area and city
    country: str | None = Field(default=None, min_length=2, max_length=2)


def _clean_kw(v) -> str:
    return " ".join(str(v or "").lower().replace("\n", " ").split())[:90]


@router.post("/ai-keyword-plan")
def ai_keyword_plan(body: AiPlanIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """A keyword plan written by AI for THIS business: primary keywords with their search intent, keywords by category, and local ones for the target places, built from the business's own profile
    (category, services, areas), the hint and the places. The searches a month come from Google Keyword Planner for the target place; a keyword it cannot measure says so. Nothing is saved: the person
    sends the ones they want to the Prepare page, and only what they finish there is kept."""
    from ..services import ai, google_ads_client as ads  # noqa: PLC0415
    if not ai.is_configured():
        raise HTTPException(400, "AI is not set up: add an AI key (Gemini, Claude, Groq or NVIDIA) to the backend settings.")
    country = (body.country or "").upper() or market.serp_country(b)
    places = [p.strip() for p in body.places if p and p.strip()] or [x for x in [*(b.target_areas or []), b.area, b.city] if x][:4]
    hint = " ".join(body.hint.split())
    have = [k for (k,) in db.execute(select(Keyword.keyword).where(Keyword.business_id == b.id).limit(80))]
    profile = ai.profile_text(b)
    release_connection(db)
    system = ("You are a senior local SEO strategist. Build a keyword plan for ONE business, only for what it really sells, from its profile. Use how people really search (Indian English where the "
              "market is India: \"on rent\", \"rental\", \"near me\"). Never invent services the profile does not offer. Do not give search volumes or numbers. Reply with JSON only.")
    user = (f"BUSINESS PROFILE\n{profile}\n\nTARGET PLACES: {', '.join(places) or 'not set'}\nCOUNTRY: {country}\n"
            f"FOCUS (the person's hint): {hint or 'none: cover the whole business'}\n"
            f"ALREADY SAVED KEYWORDS (do not repeat): {', '.join(have[:60]) or 'none'}\n\n"
            "Return JSON with exactly these keys:\n"
            '{"primary":[{"keyword":"...","intent":"Transactional|Commercial|Informational|Local","why":"one short reason"}],  // 10 items, best first, the ones for the home page and main pages\n'
            ' "categories":[{"name":"a product or service group of this business","keywords":["...", "..."]}],  // 3 to 6 groups, 5 to 8 keywords each, each keyword a real search\n'
            ' "local":[{"keyword":"...","priority":"High|Medium"}],  // 12 to 20: with the target places, \"near me\" and nearby areas; every one must name a place or say near me\n'
            ' "pages":[{"page":"a page of the website","keywords":["...","..."]}]}  // 4 to 7: which keywords belong on which page\n'
            "If a FOCUS is given, the whole plan is about it (its audience and its type of product), not about the rest of the business. Lowercase keywords, no hashtags, no duplicates.")
    try:
        out = ai.complete_json(system, user, temperature=0.4, max_tokens=3500)
    except ai.AiUnavailable as exc:
        raise HTTPException(502, f"The AI did not answer: {exc}") from exc
    primary = [{"keyword": _clean_kw(x.get("keyword")), "intent": str(x.get("intent") or "")[:20], "why": str(x.get("why") or "")[:160]} for x in (out.get("primary") or []) if isinstance(x, dict)][:12]
    cats = [{"name": str(c.get("name") or "")[:60], "keywords": [k for k in (_clean_kw(v) for v in (c.get("keywords") or [])) if k][:10]} for c in (out.get("categories") or []) if isinstance(c, dict)][:8]
    local = [{"keyword": _clean_kw(x.get("keyword")), "priority": "High" if str(x.get("priority")).lower().startswith("h") else "Medium"} for x in (out.get("local") or []) if isinstance(x, dict)][:24]
    pages = [{"page": str(x.get("page") or "")[:80], "keywords": [k for k in (_clean_kw(v) for v in (x.get("keywords") or [])) if k][:8]} for x in (out.get("pages") or []) if isinstance(x, dict)][:8]
    primary = [x for x in primary if x["keyword"]]
    local = [x for x in local if x["keyword"]]
    every = list(dict.fromkeys([x["keyword"] for x in primary] + [k for c in cats for k in c["keywords"]] + [x["keyword"] for x in local] + [k for p in pages for k in p["keywords"]]))[:150]
    figures: dict[str, dict] = {}
    measured, note = False, None
    if every and keyword_metrics.enabled():
        try:
            geo = ads.geo_target_for(country)
            if places:
                from ..services import keyword_locations  # noqa: PLC0415
                try:
                    res, _canon = keyword_locations.resource(b, places[0], country)
                    geo = res or geo
                except Exception:  # noqa: BLE001 -- a place Google does not know: the whole country is measured
                    pass
            figures = ads.historical_metrics(every, geo_target=geo) or {}
            measured = True
        except Exception as exc:  # noqa: BLE001 -- the plan is still shown, as not measured
            note = f"Searches a month could not be read from Google Keyword Planner: {str(exc)[:120]}"
    else:
        note = "Searches a month are not measured: Google Keyword Planner is not set up."

    def fig(k: str) -> dict:
        m = figures.get(k)
        return {"volume": m.get("volume") if m else None, "competition": m.get("competition") if m else None, "cpc": m.get("cpc") if m else None}

    return {"hint": hint, "places": places, "country": country, "measured": measured, "note": note, "source": "AI plan from the business profile; searches a month from Google Keyword Planner",
            "primary": [{**x, **fig(x["keyword"])} for x in primary],
            "categories": [{"name": c["name"], "keywords": [{"keyword": k, **fig(k)} for k in c["keywords"]]} for c in cats if c["keywords"]],
            "local": [{**x, **fig(x["keyword"])} for x in local],
            "pages": [{"page": p["page"], "keywords": [{"keyword": k, **fig(k)} for k in p["keywords"]]} for p in pages if p["keywords"]]}
