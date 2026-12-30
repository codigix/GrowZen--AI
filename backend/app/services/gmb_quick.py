"""A quick audit of any Google Business Profile from what Google shows the public (the Places API), with no owner sign-in and nothing saved.

Only public facts are used: name, category, address, phone, website, hours, rating, review count, photos, a sample of recent reviews and the amenities Google lists.
What only the owner can see (owner replies, posts, services, products, Q&A, the written description, insights) is not read, and the report says so instead of guessing."""
from __future__ import annotations

import math
import re
from datetime import datetime, timezone
from statistics import median
from typing import Any

import httpx

from . import discovery, maps_public


class QuickError(RuntimeError):
    pass


def search(q: str, limit: int = 6) -> list[dict[str, Any]]:
    if not discovery.places_enabled():
        raise QuickError("Google Places is not set up on this server (GOOGLE_PLACES_API_KEY).")
    try:
        found = discovery._places_post(q, limit)
    except discovery.DiscoveryError as exc:
        raise QuickError(str(exc)) from exc
    return [{"place_id": p.get("id"), "name": (p.get("displayName") or {}).get("text"), "address": discovery.clean_address(p.get("formattedAddress")), "rating": p.get("rating"),
             "reviews": p.get("userRatingCount"), "category": (p.get("primaryTypeDisplayName") or {}).get("text")} for p in found if p.get("id")]


def _nearby(place: dict[str, Any], me: str) -> list[dict[str, Any]]:
    """Up to 10 other businesses of the same kind within 5 km, as Google lists them for that search."""
    b = place["basics"]
    if b.get("lat") is None or not b.get("category"):
        return []
    body = {"textQuery": b["category"], "maxResultCount": 10, "locationBias": {"circle": {"center": {"latitude": b["lat"], "longitude": b["lng"]}, "radius": 5000.0}}}
    try:
        r = httpx.post(f"{discovery.PLACES}/places:searchText", json=body, timeout=25, headers={"X-Goog-Api-Key": discovery.places_key(),
                       "X-Goog-FieldMask": "places.id,places.displayName,places.rating,places.userRatingCount,places.websiteUri,places.formattedAddress,places.googleMapsUri,places.nationalPhoneNumber,places.internationalPhoneNumber,places.regularOpeningHours,places.photos,places.types,places.editorialSummary"})
    except httpx.HTTPError:
        return []
    if r.status_code != 200:
        return []
    return [{"name": (p.get("displayName") or {}).get("text"), "rating": p.get("rating"), "reviews": p.get("userRatingCount") or 0, "website": bool(p.get("websiteUri")), "phone": bool(p.get("nationalPhoneNumber") or p.get("internationalPhoneNumber")), "hours": bool((p.get("regularOpeningHours") or {}).get("weekdayDescriptions")),
             "photos": len(p.get("photos") or []), "types": len([t for t in (p.get("types") or []) if t not in ("point_of_interest", "establishment")]), "summary": bool((p.get("editorialSummary") or {}).get("text")),
             "address": discovery.clean_address(p.get("formattedAddress")), "maps_url": p.get("googleMapsUri")} for p in r.json().get("places", []) if p.get("id") != me]


def _age_days(text: str | None) -> int | None:
    """Google's 'a month ago', '3 weeks ago', '2 years ago' as days; None when it cannot be read."""
    t = (text or "").lower()
    if not t:
        return None
    if "just now" in t or "minute" in t or "hour" in t:
        return 0
    m = re.search(r"(\d+|a|an)\s+(day|week|month|year)", t)
    if not m:
        return None
    n = 1 if m.group(1) in ("a", "an") else int(m.group(1))
    return n * {"day": 1, "week": 7, "month": 30, "year": 365}[m.group(2)]


def _check(key: str, label: str, status: str, detail: str, fix: str = "", weight: int = 0) -> dict[str, Any]:
    return {"key": key, "label": label, "status": status, "detail": detail, "fix": fix, "weight": weight}  # status: good | warn | bad | info


_NEG = {"wait": "long waiting", "rude": "rude staff", "dirty": "cleanliness", "unclean": "cleanliness", "expensive": "high prices", "overcharg": "high prices", "late": "delays", "delay": "delays",
        "no response": "no response", "not helpful": "unhelpful staff", "worst": "a bad experience", "poor": "poor service", "bad experience": "a bad experience", "ignored": "being ignored"}


def _site(url: str | None, phone: str | None) -> list[dict[str, Any]]:
    """A light read of the linked website: secure, answers, has a title, description and mobile layout, shows the same phone number."""
    if not url:
        return []
    from .url_safety import SSRFValidationError, validate_url_shape
    out: list[dict[str, Any]] = []
    add = lambda *a, **k: out.append(_check(*a, **k))  # noqa: E731
    if url.lower().startswith("http://"):
        add("site_https", "Website uses https", "bad", "The linked address starts with http:// (not secure)", "Link the https:// address: browsers warn visitors about plain http and it is a trust signal.", 8)
    try:
        validate_url_shape(url)
        r = httpx.get(url, timeout=12, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0 (compatible; GrowZenQuickAudit)"})
    except (SSRFValidationError, httpx.HTTPError):
        add("site_up", "Website opens", "bad", "The linked website did not answer", "Check the link in the profile: a dead website link loses customers and trust.", 8)
        return out
    if r.status_code >= 400:
        add("site_up", "Website opens", "bad", f"The linked website returns an error (HTTP {r.status_code})", "Fix the page or change the link.", 8)
        return out
    html = r.text[:400000]
    low = html.lower()
    if str(r.url).startswith("https://") and url.lower().startswith("http://"):
        pass
    add("site_title", "Website has a page title", "good" if re.search(r"<title[^>]*>\s*\S", low) else "warn", "A title is set" if re.search(r"<title[^>]*>\s*\S", low) else "No page title found", "" if re.search(r"<title[^>]*>\s*\S", low) else "Add a clear title with the service and the city.", 3)
    has_md = bool(re.search(r"<meta[^>]+name=[\"']description[\"'][^>]+content=[\"'][^\"']{30,}", low))
    add("site_meta", "Website has a search description", "good" if has_md else "warn", "A description is set" if has_md else "No search description found", "" if has_md else "Write a 150 character description for the home page.", 3)
    mob = "name=\"viewport\"" in low or "name='viewport'" in low
    add("site_mobile", "Website is built for phones", "good" if mob else "bad", "A mobile layout is declared" if mob else "No mobile layout found", "" if mob else "Most local searches are on phones: the site must fit a phone screen.", 5)
    digits = re.sub(r"\D", "", phone or "")[-10:]
    if len(digits) >= 8:
        page = re.sub(r"\D", "", re.sub(r"<[^>]+>", " ", html))
        ok = digits in page
        add("site_nap", "Website shows the same phone number", "good" if ok else "warn", "The profile phone number appears on the home page" if ok else "The profile phone number was not found on the home page", "" if ok else "Show the same phone number on the site and the profile: matching details help local ranking.", 4)
    return out


AREAS = {"Profile basics": ("category", "more_categories", "address", "phone", "hours", "hours_days", "hours_full", "status", "features", "summary", "no_summary"),
         "Photos and reviews": ("photos", "rating", "review_count", "recency", "low_reviews", "themes"),
         "Website": ("website", "site_https", "site_up", "site_title", "site_meta", "site_mobile", "site_nap"),
         "Against nearby competitors": ("vs_rating", "vs_reviews", "vs_best", "cmp_rating", "cmp_reviews", "cmp_photos", "cmp_types", "cmp_website", "cmp_phone", "cmp_hours", "cmp_summary"),
         "Replies and activity": ("reply_rate", "neg_unanswered", "reply_speed", "old_unanswered", "post_recent", "post_rate", "post_gap", "post_queue"),
         "Services and description": ("services", "service_desc", "service_price", "description")}
AREA_OF = {k: a for a, ks in AREAS.items() for k in ks}


def _area(key: str) -> str:
    return AREA_OF.get(key, "Profile basics")


def _benchmark(b: dict[str, Any], p: dict[str, Any], rating: Any, count: int, photos: int, comps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The profile against each nearby competitor, metric by metric: where it ranks among all of them and the marks (the share of competitors it equals or beats)."""
    me = {"rating": rating, "reviews": count, "photos": min(photos, 10), "types": len(b.get("categories") or []), "website": bool(b.get("website")), "phone": bool(b.get("phone")), "hours": bool(p.get("hours")), "summary": bool(b.get("summary"))}
    spec = [("rating", "Rating", "stars", 20), ("reviews", "Number of reviews", "reviews", 25), ("photos", "Photos shown", "photos", 15), ("types", "Business categories", "categories", 8),
            ("website", "Has a website", None, 12), ("phone", "Has a phone number", None, 6), ("hours", "Has opening hours", None, 8), ("summary", "Has a Google summary", None, 6)]
    out = []
    for key, label, unit, w in spec:
        mine = me[key]
        vals = [c.get(key) for c in comps if c.get(key) is not None]
        if mine is None or not vals:
            continue
        if unit is None:
            vals_n, mine_n = [1 if v else 0 for v in vals], 1 if mine else 0
        else:
            vals_n, mine_n = vals, mine
        beat = sum(1 for v in vals_n if mine_n > v)
        tie = sum(1 for v in vals_n if mine_n == v)
        marks = round(100 * (beat + tie * (0.5 if unit else 1.0)) / len(vals_n))
        rank = 1 + sum(1 for v in vals_n if v > mine_n)
        have = sum(vals_n) if unit is None else None
        avg = round(sum(vals_n) / len(vals_n), 2 if key == "rating" else 0)
        top = max(vals_n)
        row = {"key": key, "label": label, "unit": unit, "weight": w, "you": mine if unit else bool(mine), "avg": avg if unit else None, "best": top if unit else None, "rank": rank, "of": len(vals_n) + 1,
               "beat": beat, "competitors": len(vals_n), "marks": marks, "have": have}
        out.append(row)
    return out


def _owner(db: Any, user: Any, place_id: str) -> tuple[Any, list[dict[str, Any]], dict[str, Any]] | None:
    """When this listing is a profile already connected in this app (and the signed-in user may open it), read what only the owner can see: replies, services, posts."""
    from datetime import datetime, timezone
    from sqlalchemy import select
    from ..deps import can_access
    from ..models import Business, Post, Review
    b = db.scalar(select(Business).where(Business.place_id == place_id, Business.gbp_location.is_not(None)).limit(1))
    if b is None or not can_access(user, b, db):
        return None
    now = datetime.now(timezone.utc)
    utc = lambda d: None if d is None else (d if d.tzinfo else d.replace(tzinfo=timezone.utc))  # noqa: E731
    out: list[dict[str, Any]] = []
    add = lambda *a, **k: out.append(_check(*a, **k))  # noqa: E731
    facts: dict[str, Any] = {}

    rows = [r for r in db.scalars(select(Review).where(Review.business_id == b.id, Review.gone_at.is_(None))) ]
    n = len(rows)
    if n:
        replied = [r for r in rows if (r.reply_text or "").strip() and r.reply_status in ("posted", "approved") or r.replied_at]
        rate = round(100 * len(replied) / n)
        facts["reply_rate"] = rate
        add("reply_rate", "Replies to reviews", "good" if rate >= 90 else "warn" if rate >= 50 else "bad", f"{len(replied)} of {n} reviews have an owner reply ({rate}%)", "" if rate >= 90 else "Reply to every review, good or bad: it is a trust and ranking signal. Use Reviews > Reply with AI.", 12)
        neg = [r for r in rows if r.rating <= 3 and r not in replied]
        add("neg_unanswered", "Unhappy reviews left without a reply", "good" if not neg else "bad", "Every review of 3 stars or less has a reply" if not neg else f"{len(neg)} review{'s' if len(neg) != 1 else ''} of 3 stars or less with no reply", "" if not neg else "Answer unhappy customers first, politely and with an offer to fix it.", 8)
        gaps = [(utc(r.replied_at) - utc(r.review_at)).total_seconds() / 86400 for r in replied if r.replied_at and r.review_at and utc(r.replied_at) >= utc(r.review_at)]
        if gaps:
            med = round(median(gaps), 1)
            facts["reply_days"] = med
            add("reply_speed", "How fast you reply", "good" if med <= 2 else "warn" if med <= 7 else "bad", f"The middle reply takes {med} day{'s' if med != 1 else ''}", "" if med <= 2 else "Reply within 48 hours: turn on review notifications or Autopilot review replies.", 5)
        old = [r for r in rows if r not in replied and utc(r.review_at) and (now - utc(r.review_at)).days > 30]
        if old:
            add("old_unanswered", "Reviews older than 30 days with no reply", "warn", f"{len(old)} old review{'s' if len(old) != 1 else ''} still unanswered", "Late replies still count: answer the backlog.", 4)
    else:
        add("reply_rate", "Replies to reviews", "info", "No reviews are stored for this profile yet: sync reviews to measure replies", "", 0)

    svc = [x for x in (b.services or []) if isinstance(x, dict) and x.get("name")]
    k = len(svc)
    add("services", "Services listed", "good" if k >= 5 else "warn" if k else "bad", f"{k} service{'s' if k != 1 else ''}" if k else "No services are listed", "" if k >= 5 else "List every service you really offer: each one is a search you can appear for.", 10)
    if k:
        nd = sum(1 for x in svc if len((x.get("description") or "").strip()) >= 40)
        add("service_desc", "Service descriptions", "good" if nd == k else "warn" if nd else "bad", f"{nd} of {k} services have a description", "" if nd == k else "Write one or two sentences for each service.", 5)
        npz = sum(1 for x in svc if x.get("price") not in (None, ""))
        add("service_price", "Service prices", "good" if npz >= k / 2 else "warn", f"{npz} of {k} services show a price", "" if npz >= k / 2 else "Add a price or a from-price where you can.", 3)
    d = (b.description or "").strip()
    add("description", "Business description", "good" if len(d) >= 400 else "warn" if len(d) >= 150 else "bad", f"{len(d)} characters" if d else "No description is written", "" if len(d) >= 400 else "Write a 500 to 750 character description with your services, area and what makes you different.", 8)

    pub = [utc(x.published_at) for x in db.scalars(select(Post).where(Post.business_id == b.id, Post.status == "published").order_by(Post.published_at.desc()).limit(60)) if x.published_at]
    sched = db.scalar(select(Post.id).where(Post.business_id == b.id, Post.status == "scheduled").limit(1))
    if pub:
        age = (now - pub[0]).days
        n30 = sum(1 for w in pub if (now - w).days <= 30)
        gaps = [(pub[i] - pub[i + 1]).days for i in range(min(len(pub) - 1, 11))]
        facts.update(last_post_days=age, posts_30=n30)
        add("post_recent", "Last post", "good" if age <= 7 else "warn" if age <= 30 else "bad", f"{age} day{'s' if age != 1 else ''} ago", "" if age <= 7 else "Post at least once a week: an offer, an update or an event.", 8)
        add("post_rate", "Posts in the last 30 days", "good" if n30 >= 4 else "warn" if n30 else "bad", f"{n30} post{'s' if n30 != 1 else ''}", "" if n30 >= 4 else "Aim for 4 or more a month.", 6)
        if gaps:
            avg, longest = round(sum(gaps) / len(gaps)), max(gaps)
            facts.update(post_gap_avg=avg, post_gap_max=longest)
            add("post_gap", "Time between posts", "good" if avg <= 9 and longest <= 14 else "warn" if avg <= 21 else "bad", f"On average {avg} days apart, the longest gap {longest} days", "" if avg <= 9 and longest <= 14 else "Keep an even rhythm: schedule posts ahead so there are no long silences.", 6)
    else:
        add("post_recent", "Posts", "bad", "No post has been published from this app yet", "Publish a first post, then keep a weekly rhythm.", 8)
    add("post_queue", "Posts scheduled ahead", "good" if sched else "warn", "Posts are queued" if sched else "Nothing is scheduled", "" if sched else "Schedule the next few posts in one sitting, or switch on Autopilot posts.", 3)
    return b, out, facts


def audit(place_id: str, db: Any = None, user: Any = None) -> dict[str, Any]:
    try:
        p = maps_public.read(place_id, fresh=True)
    except discovery.DiscoveryError as exc:
        raise QuickError(str(exc)) from exc
    b, rep = p["basics"], p["reputation"]
    comps = _nearby(p, place_id)
    rated = [c for c in comps if c["rating"]]
    c_rating = round(sum(c["rating"] for c in rated) / len(rated), 2) if rated else None
    c_reviews = int(median([c["reviews"] for c in comps])) if comps else None
    rating, count, photos = rep.get("rating"), rep.get("count") or 0, rep.get("photos") or 0
    checks: list[dict[str, Any]] = []
    add = checks.append

    add(_check("category", "Business category", "good" if b.get("category") else "bad", b.get("category") or "No category is shown", "Choose the most specific main category in the profile: it is the strongest local ranking signal.", 14))
    extra = len(b.get("categories") or [])
    add(_check("more_categories", "Extra categories", "good" if extra >= 2 else "warn", f"{extra} type{'s' if extra != 1 else ''} listed", "Add 2 to 4 additional categories that describe other services you really offer.", 6))
    add(_check("address", "Address", "good" if b.get("address") else "bad", b.get("address") or "No address is shown", "Add the full address, or the service area for a business that visits customers.", 8))
    add(_check("phone", "Phone number", "good" if b.get("phone") else "bad", b.get("phone") or "No phone number is shown", "Add a phone number customers can call.", 8))
    add(_check("website", "Website link", "good" if b.get("website") else "bad", b.get("website") or "No website is linked", "Link the website, or a booking page: it is a basic local ranking signal and the main click-through.", 10))
    add(_check("hours", "Opening hours", "good" if p.get("hours") else "bad", "Hours are listed" if p.get("hours") else "No opening hours are shown", "Add opening hours for every day; customers and Google both prefer open listings.", 8))
    if photos >= 10:
        add(_check("photos", "Photos", "good", f"{photos} or more photos", "", 10))
    else:
        add(_check("photos", "Photos", "bad" if photos < 4 else "warn", f"Only {photos} photo{'s' if photos != 1 else ''} shown", "Add at least 10 real photos: the front, inside, the team, your work and your products.", 10))
    if rating is None:
        add(_check("rating", "Rating", "bad", "No rating yet", "Ask happy customers for reviews with your review link.", 12))
    else:
        st = "good" if rating >= 4.5 else "warn" if rating >= 4.0 else "bad"
        add(_check("rating", "Rating", st, f"{rating} stars" + (f" (competitors near you average {c_rating})" if c_rating else ""), "" if st == "good" else "Reply to every review and fix the problems unhappy customers mention.", 12))
    need = max(25, int(c_reviews * 1.0)) if c_reviews else 25
    st = "good" if count >= need else "warn" if count >= max(10, need // 3) else "bad"
    add(_check("review_count", "Number of reviews", st, f"{count} review{'s' if count != 1 else ''}" + (f" (the middle competitor near you has {c_reviews})" if c_reviews is not None else ""), "" if st == "good" else "Ask every happy customer for a review: share the review link by WhatsApp or print a QR code.", 14))
    ages = [a for a in (_age_days(r.get("when")) for r in rep.get("reviews") or []) if a is not None]
    if ages:
        newest = min(ages)  # Google lists the five "most relevant" reviews, not the newest, so this can only be a hint and never counts as a failure
        st = "good" if newest <= 45 else "warn"
        add(_check("recency", "Recent reviews", st, "A review from the last 45 days is among those Google shows" if st == "good" else f"The newest of the reviews Google shows is about {newest // 30 or 1} month(s) old", "" if st == "good" else "Keep asking for reviews every month: fresh ones build trust.", 4))
    add(_check("status", "Listing status", "good" if b.get("status") == "open" else "bad", {"open": "Open for business", "closed_temporarily": "Marked temporarily closed", "closed_permanently": "Marked permanently closed"}.get(b.get("status"), "Unknown"), "Mark the business open so customers find it.", 4))
    add(_check("features", "Business attributes", "good" if p.get("features") else "warn", ", ".join((p.get("features") or [])[:6]) or "No attributes (payments, accessibility, amenities) are shown", "Fill in the attributes Google offers for your category: they appear on the listing and in filters.", 0))
    add(_check("summary", "Google's summary of the business", "info", b.get("summary") or "Google shows no short summary for this listing", "", 0))

    # More public checks: opening hours detail, what unhappy customers mention, the website, the gap to the best nearby.
    hrs = p.get("hours") or []
    if hrs:
        closed = [h.split(":")[0] for h in hrs if "closed" in h.lower()]
        add(_check("hours_days", "Opening days", "good" if not closed else "info", "Open every day" if not closed else f"Closed on {', '.join(closed)}", "", 0))
        if len(hrs) < 7:
            add(_check("hours_full", "Hours for all 7 days", "warn", f"Only {len(hrs)} days have hours", "Set hours for every day, or mark the day closed.", 4))
    samples = rep.get("reviews") or []
    lowr = [r for r in samples if (r.get("rating") or 5) <= 3]
    if lowr:
        add(_check("low_reviews", "Unhappy reviews in the sample", "warn", f"{len(lowr)} of the {len(samples)} reviews Google shows are 3 stars or less", "Reply to each one politely and fix the cause: the unhappy ones are what visitors read first.", 5))
    themes = sorted({t for r in samples for k, t in _NEG.items() if k in (r.get("text") or "").lower() and (r.get("rating") or 5) <= 4})
    if themes:
        add(_check("themes", "Complaints customers mention", "warn", "Reviews mention " + ", ".join(themes), "Fix these on the ground and answer them in review replies.", 4))
    if rating is not None and comps:
        best = max(rated, key=lambda c: (c["rating"], c["reviews"]), default=None)
        if best and best["rating"] > rating + 0.05:
            add(_check("vs_best", "Best rated business nearby", "warn", f"{best['name']} is rated {best['rating']} against your {rating}", "Study its reviews and photos to see what customers like more.", 3))
    if not b.get("summary"):
        add(_check("no_summary", "Google summary", "warn", "Google shows no short summary: the written description and posts are usually what it is built from", "Fill in the description and publish posts so Google has more to say about the business.", 2))
    checks.extend(_site(b.get("website"), b.get("phone")))

    bench = _benchmark(b, p, rating, count, photos, comps)
    owner = None
    if db is not None and user is not None:
        try:
            owner = _owner(db, user, place_id)
        except Exception:  # noqa: BLE001 - the public audit must still work if the owner read fails
            owner = None
    if owner:
        checks.extend(owner[1])

    scored = [c for c in checks if c["weight"]]
    pts = {"good": 1.0, "warn": 0.5, "bad": 0.0}
    total = sum(c["weight"] for c in scored)
    score = round(100 * sum(pts[c["status"]] * c["weight"] for c in scored) / total) if total else None
    todo = sorted([c for c in scored if c["status"] != "good"], key=lambda c: (c["status"] != "bad", -c["weight"]))
    prio = lambda w: "High" if w >= 12 else "Medium" if w >= 8 else "Low"  # noqa: E731
    problems = [{"key": c["key"], "label": c["label"], "priority": prio(c["weight"]), "detail": c["detail"], "fix": c["fix"], "severity": c["status"]} for c in todo]
    wins = [{"key": c["key"], "label": c["label"], "detail": c["detail"]} for c in scored if c["status"] == "good"]
    # Against the businesses around it: where this one is ahead and where it is behind.
    if c_rating is not None and rating is not None:
        (wins if rating >= c_rating else problems).append({"key": "vs_rating", "label": "Rating against nearby businesses", "detail": f"{rating} stars against {c_rating} on average nearby", "priority": "Medium", "fix": "Reply to reviews and fix what unhappy customers mention.", "severity": "warn"} if rating < c_rating else {"key": "vs_rating", "label": "Rating above nearby businesses", "detail": f"{rating} stars against {c_rating} on average nearby"})
    if c_reviews is not None:
        (wins if count >= c_reviews else problems).append({"key": "vs_reviews", "label": "Reviews against nearby businesses", "detail": f"{count} reviews against a middle of {c_reviews} nearby", "priority": "High", "fix": "Collect reviews steadily: share the review link after every job.", "severity": "bad" if count < c_reviews / 3 else "warn"} if count < c_reviews else {"key": "vs_reviews", "label": "More reviews than most nearby businesses", "detail": f"{count} reviews against a middle of {c_reviews} nearby"})
    problems = [x for x in problems if not (x["key"] == "vs_reviews" and any(y["key"] == "review_count" for y in problems)) and not (x["key"] == "vs_rating" and any(y["key"] == "rating" for y in problems))]  # the same gap is not listed twice
    for m in bench:  # the same comparison as a finding: behind the nearby businesses is a problem, ahead of them a strength
        if m["unit"] is None:
            if not m["you"] and m["have"]:
                problems.append({"key": "cmp_" + m["key"], "label": f"{m['label'].replace('Has a ', 'No ')}: {m['have']} of {m['competitors']} nearby businesses have one", "priority": "High" if m["key"] == "website" else "Medium",
                                 "detail": f"{m['have']} of {m['competitors']} competitors have it and this profile does not", "fix": "Add it: customers compare profiles side by side.", "severity": "bad"})
            elif m["you"] and not m["have"]:
                wins.append({"key": "cmp_" + m["key"], "label": m["label"] + " (ahead)", "detail": f"None of the {m['competitors']} nearby businesses have one"})
            continue
        if m["marks"] < 50:
            gap = f"{m['rank']} of {m['of']}: {m['you']} {m['unit']} against {m['avg']} on average nearby (best {m['best']})"
            problems.append({"key": "cmp_" + m["key"], "label": f"{m['label']}: behind {m['competitors'] - m['beat']} of {m['competitors']} nearby businesses", "priority": "High" if m["weight"] >= 20 else "Medium", "detail": gap,
                             "fix": {"rating": "Reply to reviews and fix what unhappy customers mention.", "reviews": "Ask every customer for a review with the review link.", "photos": "Add real photos until you pass the nearby average.", "types": "Add extra categories you really serve."}.get(m["key"], "Close the gap."), "severity": "bad" if m["marks"] < 25 else "warn"})
        elif m["rank"] > 1 and m["best"] is not None and m["best"] > m["you"]:
            problems.append({"key": "cmp_" + m["key"], "label": f"{m['label']}: {m['rank'] - 1} nearby business{'es' if m['rank'] > 2 else ''} ahead of you", "priority": "Low", "detail": f"{m['you']} {m['unit']}; the best nearby has {m['best']}", "fix": "Close the gap to the leader to move up the local results.", "severity": "warn"})
        if m["marks"] >= 75:
            wins.append({"key": "cmp_" + m["key"], "label": f"{m['label']}: ahead of {m['beat']} of {m['competitors']} nearby businesses", "detail": f"{m['you']} {m['unit']} against {m['avg']} on average nearby"})
    cmp_keys = {x["key"] for x in problems}
    problems = [x for x in problems if not (x["key"] in ("review_count", "photos", "rating", "more_categories") and {"review_count": "cmp_reviews", "photos": "cmp_photos", "rating": "cmp_rating", "more_categories": "cmp_types"}[x["key"]] in cmp_keys)]
    problems = [x for x in problems if not x["key"].startswith("vs_") or not any(y["key"] == "cmp_" + ("rating" if x["key"] == "vs_rating" else "reviews") for y in problems + wins)]
    cmp_score = round(sum(m["marks"] * m["weight"] for m in bench) / sum(m["weight"] for m in bench)) if bench else None
    profile_score = score
    if cmp_score is not None:
        score = round(0.7 * cmp_score + 0.3 * score) if score is not None else cmp_score
    rank = {"High": 0, "Medium": 1, "Low": 2}
    problems.sort(key=lambda x: (rank.get(x["priority"], 3), x["severity"] != "bad"))
    for x in problems + wins:
        x["area"] = _area(x["key"])
    report_card = []
    for a, ks in AREAS.items():
        cs = [c for c in scored if c["key"] in ks]
        if not cs:
            continue
        w = sum(c["weight"] for c in cs)
        report_card.append({"area": a, "score": round(100 * sum(pts[c["status"]] * c["weight"] for c in cs) / w), "good": sum(1 for c in cs if c["status"] == "good"), "total": len(cs),
                            "problems": sum(1 for x in problems if x["area"] == a), "wins": sum(1 for x in wins if x["area"] == a)})
    if cmp_score is not None:
        report_card.append({"area": "Against nearby competitors", "score": cmp_score, "good": sum(1 for m in bench if m["marks"] >= 50), "total": len(bench), "problems": sum(1 for x in problems if x["area"] == "Against nearby competitors"), "wins": sum(1 for x in wins if x["area"] == "Against nearby competitors")})
    verdict = None if score is None else "Excellent" if score >= 90 else "Good" if score >= 75 else "Needs improvement" if score >= 55 else "Poor"
    if verdict in ("Excellent", "Good") and not owner:
        verdict = "Strong on public data"  # replies, posts and services are unread, so it cannot be called excellent
    return {
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "benchmark": bench, "competitive_score": cmp_score, "profile_score": profile_score, "report_card": report_card, "improve_count": len(problems),
        "place_id": place_id, "name": b.get("name"), "category": b.get("category"), "address": b.get("address"), "maps_url": p.get("maps_url"), "review_url": p.get("review_url"),
        "problems": problems, "wins": wins, "score": score, "verdict": verdict,
        "rating": rating, "reviews": count, "photos": photos, "checks": checks, "todo": [{"key": c["key"], "label": c["label"], "status": c["status"], "fix": c["fix"]} for c in todo],
        "competitors": {"list": sorted(comps, key=lambda c: -(c["reviews"] or 0))[:8], "avg_rating": c_rating, "median_reviews": c_reviews, "count": len(comps)},
        "recent_reviews": rep.get("reviews") or [],
        "to_verify": [] if owner else [
            {"label": "Replies to reviews", "why": "Unanswered reviews, and slow replies, lower trust and local ranking. Google does not publish them."},
            {"label": "Google Posts and how often they go out", "why": "A profile with no posts, or long silences between them, looks inactive."},
            {"label": "Services and products", "why": "Missing or undescribed services mean missed searches."},
            {"label": "Owner's written description", "why": "A short or empty description wastes the main place to use keywords."},
            {"label": "Questions and answers", "why": "Unanswered questions, or spam, sit on the profile for everyone."}],
        "owner_checked": bool(owner), "owner_facts": owner[2] if owner else None,
        "not_measured": ["Questions and answers", "Profile insights (views, calls, directions)"] + ([] if owner else ["Owner replies to reviews", "Reply speed", "Google Posts and how often they go out", "Services and products", "The owner's written description"]),
        "note": ("Public Google data plus this profile's connected data (replies, services, posts). Nothing was saved." if owner else "Read from what Google shows the public. Google does not publish owner replies, posts or services, so they cannot be checked without the owner's connection: connect this profile to add them."),
    }
