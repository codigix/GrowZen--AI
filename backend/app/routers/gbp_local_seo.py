"""Local SEO for the Google Business Profile: one score and one to-do list built from what the system already knows about this business.

GET /businesses/{id}/gbp/local-seo
  profile   how complete the Google profile is (the profile score)
  reviews   rating and review count against a healthy local target
  citations name, address and phone matching on the listing sites
  website   the site's own audit scores (speed and on-page)
  rankings  where the tracked local searches stand in Google Maps and Google Search
Each part has its own 0-100 score (or null when there is nothing to measure yet); the overall score uses the parts that have data.
The page's buttons use the existing endpoints: seed-keywords and check-ranks (routers/seo.py), citations (routers/citations_manage.py).
"""
import re
import statistics
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session, object_session

from ..competitors.intel import default_keywords
from ..db import get_db
from ..deps import get_business
from ..models import Business, Keyword, KeywordRankLog, Post, RankScan, Review
from ..services import audits
from ..services.profile_score import score_profile
from . import citations_manage, seo

router = APIRouter(prefix="/businesses/{business_id}/gbp/local-seo", tags=["gbp-local-seo"])

WEIGHTS = {"profile": 30, "reviews": 20, "citations": 15, "website": 15, "rankings": 20}
METHOD = [
    {"part": "profile", "weight": 30, "based_on": "How complete the Google profile is: category, hours, photos, description, services, reviews and replies (our profile checklist)."},
    {"part": "reviews", "weight": 20, "based_on": "Review count against the typical competitor on Google Maps, at least 25 (up to 70 points), plus the star rating (up to 30). The numbers are read from Google."},
    {"part": "citations", "weight": 15, "based_on": "Share of the listing sites where the name and phone match. A listing you marked as correct yourself counts. A site without a listing link counts as not listed."},
    {"part": "website", "weight": 15, "based_on": "The average of the latest PageSpeed score and the on-page crawl score of the website."},
    {"part": "rankings", "weight": 20, "based_on": "The average of your tracked searches, by your best place in Google Maps or Google Search: top 3 is 100, top 10 is 60, top 20 is 25, lower is 0."},
]
REVIEW_TARGET, REVIEW_MOST = 25, 200  # the least a local business needs, and the most ever asked for as a next goal


_EDIT = "/gmb-profile/profile?sub=edit"
# What each unfinished part of the profile checklist asks for, and the page where it is done
_PROFILE_STEPS = {
    "primary_category": ("Choose the primary category", _EDIT), "secondary_categories": ("Add more categories that fit", _EDIT), "description": ("Write a fuller description", _EDIT),
    "services": ("List more services ({services} so far)", _EDIT), "prices": ("Show prices on your services", _EDIT), "attributes": ("Add attributes to the profile", _EDIT),
    "real_name": ("Use only your real business name", _EDIT), "address": ("Add the address or service area", _EDIT), "map_pin": ("Place the map pin", _EDIT), "phone": ("Add a local phone number", _EDIT),
    "website": ("Add your website", _EDIT), "reviews": ("Get more reviews ({s.review_count} so far, aim for {aim})", "/reviews"), "rating": ("Raise your rating ({s.rating:.1f} now, aim for 4.5)", "/reviews"),
    "reply_rate": ("Reply to your reviews", "/reviews"), "photos": ("Add photos ({s.photos} so far, aim for 10)", "/media-management"),
    "posts": ("Post more often ({s.posts_last_30} in the last 30 days, aim for 4)", "/google-posts"),
}


def checklist(b: Business, stats: Any, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """What is left on the profile checklist, biggest gain first: {key, title, fix, to, points}. Rating and replies are left out while there is no review to rate or reply to."""
    left = sorted((i for i in items if not i["ok"] and (stats.review_count or i["key"] not in ("rating", "reply_rate"))), key=lambda i: i["weight"] * (1 - i["score"]), reverse=True)
    services, target = len([x for x in b.services or [] if x.get("name")]), review_target(b)
    aim = target if stats.review_count < target else 50  # the checklist itself counts up to 50
    return [{"key": i["key"], "title": _PROFILE_STEPS[i["key"]][0].format(s=stats, services=services, aim=aim), "fix": i["fix"], "to": _PROFILE_STEPS[i["key"]][1], "points": round(i["weight"] * (1 - i["score"]), 1)} for i in left]


def typical_reviews(b: Business, db: Session | None = None) -> int | None:
    """The middle review count of the competitors found on Google Maps (the number the Competitors page shows); None while there are fewer than three."""
    from .gbp_competitors import compared
    counts = [int(c.get("reviews") or 0) for c in compared(b, db or object_session(b))]  # with the competitors the user picked, whoever asks: one aim on every page
    return int(statistics.median(counts)) if len(counts) >= 3 else None


def review_target(b: Business, db: Session | None = None) -> int:
    """How many reviews make this profile level with the businesses it competes with."""
    return max(REVIEW_TARGET, min(REVIEW_MOST, typical_reviews(b, db) or 0))


def _reviews_score(rating: float | None, count: int, target: int = REVIEW_TARGET) -> int:
    base = min(70, round(count / target * 70))
    quality = 30 if (rating or 0) >= 4.5 else 20 if (rating or 0) >= 4.0 else 10 if rating else 0
    return min(100, base + quality)


def _rank_points(r: dict[str, Any]) -> int:
    best = min([x for x in (r["maps"]["position"] if r["maps"]["found"] else None, r["organic"]["position"] if r["organic"]["found"] else None) if x], default=99)
    return 100 if best <= 3 else 60 if best <= 10 else 25 if best <= 20 else 0


def _level(score: int | None) -> str:
    return "none" if score is None else "good" if score >= 75 else "warning" if score >= 45 else "critical"


def build(b: Business, db: Session) -> dict[str, Any]:
    parts: dict[str, dict[str, Any]] = {}
    actions: list[dict[str, Any]] = []

    # 1. The Google profile
    stats = audits.profile_stats(db, b)
    prof = score_profile(b, stats)
    parts["profile"] = {"score": prof.score, "detail": f"{len(prof.top_fixes)} thing{'s' if len(prof.top_fixes) != 1 else ''} to improve" if prof.top_fixes else "Nothing important missing", "to": "/gmb-profile/overview"}
    for fx in [c for c in checklist(b, stats, prof.items) if c["key"] not in ("reviews", "rating", "website")][:3]:  # reviews and the website have their own steps below
        actions.append({"key": f"profile-{fx['key']}", "area": "profile", "level": "warning", "title": fx["title"], "fix": fx["fix"], "to": fx["to"]})

    # 2. Reviews
    count, target = int(b.review_count or 0), review_target(b, db)
    rs = _reviews_score(b.rating, count, target)
    parts["reviews"] = {"score": rs, "detail": f"{count} review{'s' if count != 1 else ''}" + (f", {b.rating}★" if b.rating else ""), "to": "/reviews"}
    if count < target:
        actions.append({"key": "reviews", "area": "reviews", "level": "critical" if count < 5 else "warning", "title": f"Get {target - count} more Google reviews" + (", to be level with the typical competitor" if target > REVIEW_TARGET else ""),
                        "fix": "Google says more reviews and good ratings can improve local ranking. Ask a few customers every week with your review link.", "to": "/reviews?tab=requests"})

    # 3. Citations and NAP
    cit = citations_manage.overview(b, db)
    cs = cit["summary"]
    parts["citations"] = {"score": cs["score"], "detail": f"{cs['verified']} of {cs['total']} listings confirmed" + "".join(f", {cs[k]} {w}" for k, w in (("told", "marked correct by you"), ("unchecked", "to check"), ("inconsistent", "to fix")) if cs[k]), "to": "/off-page-seo/citations"}
    todo = [d["label"] for d in cit["directories"] if d["status"] in ("missing", "inconsistent")][:3]
    if cs["inconsistent"]:
        actions.append({"key": "nap-fix", "area": "citations", "level": "warning", "title": f"Fix {cs['inconsistent']} listing{'s' if cs['inconsistent'] != 1 else ''} with a different name or phone", "fix": "A different name, address or phone on any site confuses Google. Make them identical.", "to": "/off-page-seo/citations"})
    if cs["missing"]:
        actions.append({"key": "citations", "area": "citations", "level": "warning", "title": f"Add the business to {', '.join(todo)}" if todo else "Add the business to listing sites", "fix": "Each listing with the same name, address and phone is another proof for Google.", "to": "/off-page-seo/citations"})

    # 4. The website
    latest = audits.latest(db, b, with_result=False)
    tech, onpage = latest.get("technical"), latest.get("onpage")
    site_scores = [a.score for a in (tech, onpage) if a is not None and a.score is not None]
    if not b.website:
        parts["website"] = {"score": 0, "detail": "No website on the profile", "to": "/gmb-profile/profile"}
        actions.append({"key": "no-website", "area": "website", "level": "critical", "title": "Add the website to the profile", "fix": "A website linked from the profile is a basic local ranking signal.", "to": "/gmb-profile/profile"})
    else:
        score = round(sum(site_scores) / len(site_scores)) if site_scores else None
        parts["website"] = {"score": score, "detail": (f"Speed {tech.score}" if tech and tech.score is not None else "Speed not checked") + (f" · On-page {onpage.score}" if onpage and onpage.score is not None else " · On-page not checked"), "to": "/website-audit"}
        if score is None:
            actions.append({"key": "audit", "area": "website", "level": "warning", "title": "Audit the website", "fix": "Find the technical and on-page problems that hold the local pages back.", "to": "/website-audit"})
        elif score < 70:
            actions.append({"key": "site-fix", "area": "website", "level": "warning", "title": f"Improve the website (score {score})", "fix": "Fix the audit's top issues: titles, descriptions, speed and LocalBusiness schema.", "to": "/website-audit"})

    # 5. Rankings
    pos = seo.current_positions(b, db)
    sm = pos["summary"]
    rows_ = pos["rows"]
    rank_score = None
    if sm["checked"]:
        rank_score = round(sum(_rank_points(r) for r in rows_ if r["checked"]) / sm["checked"])
    parts["rankings"] = {"score": rank_score, "detail": (f"{sm['in_pack']} in the Maps top 3 · {sm['page1']} on Google page 1 of {sm['keywords']} searches" if sm["checked"] else (f"{sm['keywords']} searches tracked, not checked yet" if sm["keywords"] else "No searches tracked yet")), "to": "/rank-tracking"}
    tracked = {k.keyword for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True)))}
    suggestions = [k for k in default_keywords(b) if " ".join(k.lower().split()) not in tracked]
    if not sm["keywords"]:
        actions.append({"key": "seed", "area": "rankings", "level": "critical", "title": "Start tracking the searches your customers use", "fix": "We add searches like “clothing rental in Pune” and check where you stand in Maps and Google.", "to": None, "action": "seed"})
    elif not sm["checked"]:
        actions.append({"key": "check", "area": "rankings", "level": "warning", "title": "Check where you rank now", "fix": "One check reads Google Maps and Google Search for each tracked search.", "to": None, "action": "check"})
    else:
        missing_maps = [r["keyword"] for r in rows_ if r["checked"] and r["maps"]["checked"] and not r["maps"]["found"]]
        if missing_maps:
            actions.append({"key": "maps-gap", "area": "rankings", "level": "warning", "title": f"You are not in Google Maps for “{missing_maps[0]}”" + (f" and {len(missing_maps) - 1} more" if len(missing_maps) > 1 else ""), "fix": "Add the search words to your services and description, keep the category exact, and collect more reviews.", "to": "/gmb-profile/profile"})

    have = [(k, p["score"]) for k, p in parts.items() if p["score"] is not None]
    total_w = sum(WEIGHTS[k] for k, _ in have)
    overall = round(sum(WEIGHTS[k] * s for k, s in have) / total_w) if total_w else None
    for k, p in parts.items():
        p["level"] = _level(p["score"])
        p["weight"] = WEIGHTS[k]
    order = {"critical": 0, "warning": 1, "info": 2}
    actions.sort(key=lambda a: order.get(a["level"], 3))
    return {"score": overall, "level": _level(overall), "parts": parts, "actions": actions[:8], "positions": {"summary": sm, "rows": rows_, "area": pos["area"], "state": pos["state"], "last_checked_at": pos["last_checked_at"]},
            "suggestions": suggestions[:6], "method": METHOD, "note": "This is our own score. Google does not publish one. Each part uses only real data; a part with no data yet is left out, not guessed."}


@router.get("")
def local_seo(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    return build(b, db)


_STOP = {"best", "top", "good", "cheap", "cheapest", "affordable", "near", "me", "in", "at", "on", "the", "a", "an", "for", "of", "and", "my", "nearby", "around", "open", "now", "all", "one"}
# Words customers use for the same thing: one form of each is compared
_SAME = {"rental": "rent", "rentals": "rent", "renting": "rent", "rented": "rent", "rents": "rent", "clothes": "cloth", "cloths": "cloth", "clothing": "cloth", "dresses": "dress", "agencies": "agency",
         "companies": "company", "services": "service"}

# Say what kind of place it is, not what it offers: "company" alone does not make a search fit
_GENERIC = {"company", "agency", "service", "shop", "store", "office", "center", "centre", "business", "firm"}


def _stem(w: str) -> str:
    return _SAME.get(w) or (w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w)


def _words(text: str | None) -> list[str]:
    out = [_stem(w) for w in re.findall(r"[^\W_]+", (text or "").lower())]
    if "pimpri" in out and "chinchwad" in out:
        out.append("pcmc")  # the same city: customers type the short name
    elif "pcmc" in out:
        out += ["pimpri", "chinchwad"]
    return out


def _toks(text: str) -> list[str]:
    """The words of a search that carry its meaning, without repeats."""
    return list(dict.fromkeys(w for w in (_stem(x) for x in re.findall(r"[^\W_]+", (text or "").lower())) if w not in _STOP and len(w) > 1))


def _has(haystack: str, toks: list[str]) -> bool:
    words = set(_words(haystack))
    return bool(toks) and all(t in words for t in toks)


def _maps_positions(db: Session, b: Business) -> dict[str, dict[str, Any]]:
    """The newest real Google Maps position of every keyword that was ever looked up from the business's own pin: rank checks, competitor searches and the middle point of map checks."""
    found: list[tuple[str, str, int | None, str | None]] = []
    for r in db.scalars(select(KeywordRankLog).where(KeywordRankLog.business_id == b.id, KeywordRankLog.maps_total.is_not(None)).order_by(KeywordRankLog.id.desc()).limit(500)):
        found.append((r.keyword, r.checked_at.isoformat() if r.checked_at else r.day.isoformat(), r.maps_rank, r.maps_first))
    for s in (b.local_competitors or {}).get("searches") or []:
        if s.get("from_pin"):
            found.append((s["keyword"], s["at"], s.get("you"), "" if s.get("you") == 1 else next((x["name"] for x in s.get("results") or []), None)))
    for s in db.scalars(select(RankScan).where(RankScan.business_id == b.id, RankScan.data_source != "sample").order_by(RankScan.id.desc()).limit(200)):
        if s.grid_size % 2 and len(s.points or []) == s.grid_size ** 2:
            found.append((s.keyword, s.created_at.isoformat(), s.points[len(s.points) // 2].get("rank"), None))
    out: dict[str, dict[str, Any]] = {}
    for kw, at, rank, first in sorted(found, key=lambda x: x[1], reverse=True):
        out.setdefault(" ".join(kw.lower().split()), {"position": rank, "at": at, "first": first})
    return out


@router.get("/keyword-plan")
def keyword_plan(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Every keyword worth ranking for (tracked, reported by Google for this profile, already looked up on the map, ideas from the services): its Google Maps position when it was read, and where on the
    profile its words already appear, so the owner sees what to add. Google has no keyword field: a profile shows for a search through these places. Only saved data is read."""
    from .area_ranks import google_searches, profile_searches
    live = (b.gbp_status or {}).get("live") or {}
    cats = " ".join([b.primary_category or "", *[str(c.get("name") if isinstance(c, dict) else c) for c in (b.secondary_categories or [])]])
    services = [(str(x.get("name") or ""), f"{x.get('name') or ''} {x.get('description') or ''}") for x in (b.services or []) if isinstance(x, dict)]
    on_google = [str(p.get("summary") or "") for p in live.get("posts") or []]
    written = [f"{p.title or ''} {p.body or ''}" for p in db.scalars(select(Post).where(Post.business_id == b.id, Post.status.in_(("published", "scheduled"))).order_by(Post.id.desc()).limit(100))]
    posts = on_google + [t for t in written if not any(g and " ".join(g.split())[:60] in " ".join(t.split()) for g in on_google)]  # one published from here is on Google already
    reviews = [r.body or "" for r in db.scalars(select(Review).where(Review.business_id == b.id, Review.gone_at.is_(None)).order_by(Review.id.desc()).limit(300))]
    cat_words = set(_words(cats))
    near = [b.city or "", b.area if len(b.area or "") <= 40 else "", *[x for x in (b.address or "").split(",") if len(x.split()) <= 2 and not re.search(r"\d", x)]]
    places = set(_words(" ".join(x or "" for x in near)))  # the business's own city and area, also when typed without "in"
    offered = set(_words(" ".join([cats, *[n for n, _ in services]])))
    post_words, review_words = [set(_words(t)) for t in posts], [set(_words(t)) for t in reviews]
    maps = _maps_positions(db, b)
    description = b.description or ""

    def line(keyword: str, group: str, **extra: Any) -> dict[str, Any]:
        m = re.match(r"(.*)\b(?:in|near|at)\b(.*)", keyword.lower())  # the last one: "all in one marketing in pune"
        said_first, place = _toks(m.group(1) if m else keyword), _toks(m.group(2) if m else "")
        place += [w for w in said_first if w in places and w not in place]
        service = [w for w in said_first if w not in places]
        service = [w for w in service if w not in _GENERIC] or service  # "company", "agency" and "shop" mean the same to a customer: the other words decide
        both = list(dict.fromkeys(service + place))
        said = set(_words(description))
        hit = next((n for n, full in services if service and _has(n, service)), None) or next((n for n, full in services if service and _has(full, service)), None)
        r = {"keyword": keyword, "group": group, "service_words": service, "place_words": place, "maps": maps.get(keyword), "category": any(w in cat_words for w in service),
             "services": hit, "description": _has(description, both), "missing": [w for w in both if w not in said], "posts": sum(1 for w in post_words if both and set(both) <= w),
             "reviews": sum(1 for w in review_words if service and set(service) <= w), **extra}
        r["used"] = sum(bool(r[k]) for k in ("category", "services", "description", "posts", "reviews"))
        return r

    done: set[str] = set()
    rows: list[dict[str, Any]] = []

    def add(keyword: str, group: str, **extra: Any) -> None:
        text = " ".join((keyword or "").lower().split())
        if text and text not in done:
            done.add(text)
            rows.append(line(text, group, **extra))

    for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True)).order_by(Keyword.id)):
        add(k.keyword, "tracked", id=k.id)
    for k in google_searches(b):
        if not k["brand"]:
            add(k["keyword"], "google", impressions=k["impressions"], below=k["below"])
    for text in maps:
        add(text, "looked_up")
    for text in profile_searches(b):
        add(text, "idea")

    def fits(r: dict[str, Any]) -> bool:
        if r["group"] != "google":
            return True
        own = r["service_words"]
        return bool(own) and sum(w in offered for w in own) * 2 >= len(own)

    return {"rows": [r for r in rows if fits(r)], "other": [r["keyword"] for r in rows if not fits(r)],  # Google also shows a profile for searches that have nothing to do with it
            "profile": {"has_description": bool(description.strip()), "services": len(services), "posts": len(posts), "reviews": len(reviews)}}
