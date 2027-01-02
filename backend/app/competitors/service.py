"""Find top competitors near a location using the Google Places API (New).

Ported from find_comp.py: same lookup, as an API call instead of a CLI script. The result is
returned to the caller only -- nothing here is written to disk or to the database.
"""
import re
import time
from collections import OrderedDict
from typing import Any

import httpx

from ..config import get_settings


def _key() -> str:
    s = get_settings()
    return s.google_places_api_key or s.google_api_key  # same rule as the rest of the app (services/discovery.places_key)

URL = "https://places.googleapis.com/v1/places:searchText"

# Fields we want back (the field mask controls what you are billed for).
PAGE = 20          # results Google returns per request
MAX_PAGES = 3      # Google's own limit for a text search: 60 results over 3 requests
FIELDS = ",".join([
    "nextPageToken",
    "places.displayName",
    "places.formattedAddress",
    "places.rating",
    "places.userRatingCount",
    "places.websiteUri",
    "places.nationalPhoneNumber",
    "places.googleMapsUri",
    "places.businessStatus",
    "places.id",
    "places.primaryTypeDisplayName",
    "places.googleMapsTypeLabel",
    "places.types",
    "places.location",
])


class CompetitorSearchError(RuntimeError):
    pass


# Search-term derivation (ported from google_place.py reference)
FILLER = set("""a about all also am an and are around as at based be been best business by can city company create
deal deals do does firm for from get good has have help helps i in into is it its like located make makes making
manufacture manufactures me mostly my near of offer offers offering on or our own people product products provide
provides providing quality run running sell sells selling service services shop small specialise specialises
specialising specialize specializes specializing startup that the their them they this to top we well who with work
you your""".split())

MAX_TERMS = 5


def derive_terms(description: str, location: str = "") -> list[str]:
    """Turn a business description into at most MAX_TERMS search phrases, filtering filler and location words."""
    skip = FILLER | set(re.findall(r"\w+", location.lower()))
    terms: list[str] = []
    for clause in re.split(r"[,.;:!?\n/|()]+", description.lower()):
        phrase: list[str] = []
        for word in re.findall(r"\w+(?:['&-]\w+)*", clause) + [""]:
            if word and word not in skip:
                phrase.append(word)
                continue
            term = " ".join(phrase[:4])
            if len(term) > 2 and term not in terms:
                terms.append(term)
            phrase = []
    return terms[:MAX_TERMS]


WORD_VARIANTS = {
    "agro": ["agri"],
    "agri": ["agro"],
}


def _expand_terms(terms: list[str]) -> list[str]:
    """Add search terms with common word variants (e.g., agro↔agri)."""
    expanded = list(terms)
    for term in terms:
        words = term.split()
        for i, word in enumerate(words):
            for variant in WORD_VARIANTS.get(word, []):
                new_term = " ".join(words[:i] + [variant] + words[i+1:])
                if new_term not in expanded:
                    expanded.append(new_term)
    return expanded[:MAX_TERMS]


def competitors_enabled() -> bool:
    return bool(_key())


def _pages(body: dict[str, Any], headers: dict[str, str], want: int, stats: dict[str, int] | None) -> list[dict[str, Any]]:
    """The places Google lists for one search, following its next-page token until `want` results are in hand or the pages run out (at most 3 requests, 60 results).
    Every request is billed, so the next page is asked for only when more is needed; `stats["requests"]` counts them."""
    places: list[dict[str, Any]] = []
    token = None
    for _ in range(MAX_PAGES):
        page = {**body, **({"pageToken": token} if token else {})}
        try:
            resp = httpx.post(URL, headers=headers, json=page, timeout=30)
        except httpx.HTTPError as exc:
            if places:
                break  # a later page failing keeps the results already read
            raise CompetitorSearchError(f"Google Places did not answer: {exc}") from exc
        if stats is not None:
            stats["requests"] = stats.get("requests", 0) + 1
        if resp.status_code != 200:
            if places:
                break
            msg = (resp.json().get("error") or {}).get("message", resp.text[:200]) if resp.content else f"HTTP {resp.status_code}"
            raise CompetitorSearchError(f"Google Places: {msg}")
        data = resp.json()
        places += data.get("places", [])
        token = data.get("nextPageToken")
        if not token or len(places) >= want:
            break
    return places


def find_competitors(business_type: str, location: str, own_firm_name: str = "", top_n: int = 10, region: str = "IN", language: str = "en", stats: dict[str, int] | None = None) -> list[dict[str, Any]]:
    """Search for `business_type` in `location` and return up to `top_n` results,
    excluding `own_firm_name`. Uses Serper /places with multi-query aggregation; no Google Places fallback."""
    terms = [business_type.strip()]
    if not serper_enabled():
        raise CompetitorSearchError("Competitor search requires Serper: set SERPER_API_KEY on the SEO backend.")
    found: dict[str, dict[str, Any]] = {}
    errors: list[str] = []
    for term in terms:
        query = f"{term} in {location}" if location.strip() and location.strip().lower() not in term.lower() else term
        try:
            raw = serper_places(query, region, language, want=20, stats=stats)
        except CompetitorSearchError as exc:
            errors.append(str(exc))
            continue
        for p in raw:
            title = p.get("title") or ""
            if own_firm_name and own_firm_name.lower() in title.lower():
                continue
            key = p.get("placeId") or p.get("cid") or f"{title.lower()}|{p.get('address', '').lower()}"
            row = found.get(key)
            if row is None:
                row = found[key] = {"name": title, "rating": p.get("rating") or "", "reviews": p.get("ratingCount") or 0, "address": p.get("address", ""),
                                    "phone": p.get("phoneNumber", ""), "website": p.get("website", ""), "maps_link": p.get("maps_link", ""),
                                    "place_id": p.get("placeId") or p.get("cid") or "", "category": p.get("category", ""),
                                    "lat": p.get("lat"), "lng": p.get("lng"), "_terms": []}
            if term not in row["_terms"]:
                row["_terms"].append(term)
    if not found and errors:
        raise CompetitorSearchError(errors[0])
    ranked = sorted(found.values(), key=lambda r: (len(r["_terms"]), r["reviews"]), reverse=True)
    out = []
    for rank, r in enumerate(ranked[:top_n], start=1):
        out.append({"name": r["name"], "rating": r["rating"], "reviews": r["reviews"], "address": r["address"], "phone": r["phone"],
                    "website": r["website"], "maps_link": r["maps_link"], "place_id": r["place_id"], "category": r["category"],
                    "rank": rank, "lat": r["lat"], "lng": r["lng"]})
    return out


SERPER_MAPS = "https://google.serper.dev/maps"
SERPER_PLACES = "https://google.serper.dev/places"

# Serper key rotation: keys that return 429 or 403 are set aside for a cooldown.
_serper_cooldown: dict[str, float] = {}  # key -> monotonic time when it can be tried again
_SERPER_COOLDOWN_S = 1800  # 30 minutes


def _serper_usable_keys() -> list[str]:
    """Serper API keys that are not on cooldown, in config order."""
    import time
    now = time.monotonic()
    return [k for k in get_settings().serper_keys if _serper_cooldown.get(k, 0) <= now]


def _serper_note_refused(key: str) -> None:
    import time
    _serper_cooldown[key] = time.monotonic() + _SERPER_COOLDOWN_S


PLACES_TTL_S = 600
PLACES_MAX = 500
_places_cache: OrderedDict[tuple, tuple[float, list[dict[str, Any]]]] = OrderedDict()


def serper_enabled() -> bool:
    return bool(get_settings().serper_keys)


def serper_places(query: str, region: str = "IN", language: str = "en", want: int = 20, stats: dict[str, int] | None = None) -> list[dict[str, Any]]:
    """Competitor discovery through Serper /places (Google's own Places results). Rotates keys; no fallback to Google Places.
    The same search within PLACES_TTL_S is answered from memory: each request is billed."""
    asked = (" ".join(query.lower().split()), (region or "IN").lower()[:2], (language or "en").lower()[:5], min(want, 20))
    entry = _places_cache.get(asked)
    if entry is not None:
        at, kept = entry
        if time.monotonic() - at < PLACES_TTL_S:
            _places_cache.move_to_end(asked)
            return [dict(p) for p in kept]
        del _places_cache[asked]
    keys = _serper_usable_keys()
    if not keys:
        raise CompetitorSearchError("All Serper API keys are on cooldown or none are configured.")
    last_err = None
    for key in keys:
        body: dict[str, Any] = {"q": query, "gl": (region or "IN").lower()[:2], "hl": (language or "en").lower()[:5], "num": min(want, 20)}
        try:
            resp = httpx.post(SERPER_PLACES, headers={"X-API-KEY": key, "Content-Type": "application/json"}, json=body, timeout=30)
        except httpx.HTTPError as exc:
            last_err = CompetitorSearchError(f"Serper Places did not answer: {exc}")
            continue
        if stats is not None:
            stats["requests"] = stats.get("requests", 0) + 1
        if resp.status_code in (429, 403):
            _serper_note_refused(key)
            last_err = CompetitorSearchError(f"Serper Places: key quota/rate limit ({resp.status_code})")
            continue
        if resp.status_code == 400:
            # only rotate on credit/key problems, not malformed queries
            if any(w in resp.text.lower() for w in ("credit", "quota", "limit", "invalid api key", "unauthorized")):
                _serper_note_refused(key)
                last_err = CompetitorSearchError(f"Serper Places: key issue ({resp.status_code})")
                continue
        if resp.status_code != 200:
            last_err = CompetitorSearchError(f"Serper Places: {resp.text[:160] or resp.status_code}")
            continue
        raw = resp.json().get("places") or []
        from ..services import categories
        out = []
        for i, p in enumerate(raw):
            title = p.get("title") or ""
            out.append({
                "position": i + 1, "rank": int(p.get("position") or i + 1), "title": title,
                "rating": p.get("rating"), "ratingCount": p.get("ratingCount") or 0,
                "category": p.get("type") or p.get("category") or categories.refine(p.get("category") or "", p.get("types"), title)[0] or "",
                "address": p.get("address", ""), "website": p.get("website", ""),
                "phoneNumber": p.get("phoneNumber", ""),
                "cid": p.get("placeId") or p.get("cid") or "", "placeId": p.get("placeId") or p.get("cid") or "",
                "lat": p.get("latitude"), "lng": p.get("longitude"),
                "maps_link": f"https://www.google.com/maps/place/?q=place_id:{p['placeId']}" if p.get("placeId") else "",
            })
        while len(_places_cache) >= PLACES_MAX:
            _places_cache.popitem(last=False)
        _places_cache[asked] = (time.monotonic(), out)
        return [dict(p) for p in out]
    raise last_err or CompetitorSearchError("No Serper API keys available.")


def _zoom(radius_m: float | None) -> int:
    """The map zoom Google Maps shows for "within N km": the view the person sees from that spot."""
    km = (radius_m or 5000.0) / 1000.0
    return 15 if km <= 2 else 14 if km <= 5 else 13 if km <= 10 else 12 if km <= 20 else 11


def serper_maps(query: str, region: str = "IN", lat: float | None = None, lng: float | None = None, radius_m: float | None = None, language: str = "en",
                want: int = 20, stats: dict[str, int] | None = None) -> list[dict[str, Any]]:
    """What Google Maps itself lists for a search, in its own order, read through Serper (the Places API orders results by its own relevance and differs from the Maps page).
    The search is made from the point at the zoom that shows the chosen distance, like opening Maps there. Each item has the same fields as places_search; `rank` is Google's position.
    Every page is a billed request (`stats["requests"]`); a page is read only when more results are wanted."""
    keys = _serper_usable_keys()
    if not keys:
        raise CompetitorSearchError("Google Maps results through Serper are off: no SERPER_API_KEY.")
    body: dict[str, Any] = {"q": query, "gl": (region or "IN").lower()[:2], "hl": (language or "en").lower()[:5]}
    if lat is not None and lng is not None:
        body["ll"] = f"@{float(lat):.6f},{float(lng):.6f},{_zoom(radius_m)}z"
    raw: list[dict[str, Any]] = []
    last_err = None
    for key in keys:
        raw.clear()
        last_err = None
        for page in range(1, MAX_PAGES + 1):
            try:
                resp = httpx.post(SERPER_MAPS, headers={"X-API-KEY": key, "Content-Type": "application/json"}, json={**body, "page": page}, timeout=30)
            except httpx.HTTPError as exc:
                if raw:
                    break
                last_err = CompetitorSearchError(f"Google Maps results did not arrive: {exc}")
                break
            if stats is not None:
                stats["requests"] = stats.get("requests", 0) + 1
            if resp.status_code in (429, 403):
                _serper_note_refused(key)
                last_err = CompetitorSearchError(f"Google Maps results (Serper): key quota/rate limit ({resp.status_code})")
                break
            if resp.status_code == 400 and any(w in resp.text.lower() for w in ("credit", "quota", "limit", "invalid api key", "unauthorized")):
                _serper_note_refused(key)
                last_err = CompetitorSearchError(f"Google Maps results (Serper): key issue ({resp.status_code})")
                break
            if resp.status_code != 200:
                if raw:
                    break
                last_err = CompetitorSearchError(f"Google Maps results (Serper): {resp.text[:160] or resp.status_code}")
                break
            got = resp.json().get("places") or []
            raw += got
            if not got or len(raw) >= want:
                break
        if raw:
            break
    if not raw and last_err:
        raise last_err
    from ..services import categories
    out = []
    for i, p in enumerate(raw):
        la, ln = p.get("latitude"), p.get("longitude")
        dist = round(distance_m(float(lat), float(lng), float(la), float(ln))) if lat is not None and lng is not None and la is not None and ln is not None else None
        rank = int(p.get("position") or i + 1)
        title = p.get("title") or ""
        out.append({"position": rank, "rank": rank, "title": title, "rating": p.get("rating"), "ratingCount": p.get("ratingCount") or 0, "distance_m": dist,
                    "category": p.get("type") or p.get("category") or categories.refine(p.get("category") or "", p.get("types"), title)[0] or "", "address": p.get("address", ""),
                    "website": p.get("website", ""), "phoneNumber": p.get("phoneNumber", ""), "cid": p.get("placeId") or p.get("cid") or "", "placeId": p.get("placeId") or p.get("cid") or "",
                    "lat": la, "lng": ln, "maps_link": f"https://www.google.com/maps/place/?q=place_id:{p['placeId']}" if p.get("placeId") else (f"https://www.google.com/maps?cid={p['cid']}" if p.get("cid") else "")})
    return out


def maps_search(query: str, region: str = "IN", lat: float | None = None, lng: float | None = None, radius_m: float = 5000.0, language: str = "en", restrict: bool = False,
                want: int = 20, stats: dict[str, int] | None = None) -> list[dict[str, Any]]:
    """Google Maps results for a search: Google's own Maps order through Serper when it is set up (this is what the Maps page shows), otherwise the Places API.
    `restrict` keeps only places inside the circle. A Serper failure falls back to the Places API, so a search still answers."""
    if serper_enabled():
        try:
            found = serper_maps(query, region, lat, lng, radius_m, language, want, stats)
            if restrict and lat is not None and lng is not None:
                found = [x for x in found if x["distance_m"] is None or x["distance_m"] <= radius_m * 1.02]
            return found
        except CompetitorSearchError:
            pass
    extra = {"want": want, "stats": stats} if stats is not None or want != 20 else {}  # only what was asked for beyond one page is passed on
    return places_search(query, region=region, lat=lat, lng=lng, radius_m=radius_m, language=language, restrict=restrict, **extra)


def distance_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Metres between two points (haversine)."""
    from math import asin, cos, radians, sin, sqrt
    dlat, dlng = radians(lat2 - lat1), radians(lng2 - lng1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlng / 2) ** 2
    return 2 * 6371000 * asin(sqrt(a))


def places_search(query: str, region: str = "IN", lat: float | None = None, lng: float | None = None, radius_m: float = 5000.0, page_size: int = 20, language: str = "en", restrict: bool = False, want: int | None = None, stats: dict[str, int] | None = None) -> list[dict[str, Any]]:
    """Google Maps results for a search, in Google's own order, from the Places API (New). With a point, results are biased to a circle around it (the Maps view from that spot).
    Each item: {position, title, rating, ratingCount, category, address, website, phoneNumber, cid (the Google place id), maps_link}."""
    api_key = _key()
    if not api_key:
        raise CompetitorSearchError("Google Maps results are off: set GOOGLE_PLACES_API_KEY on the SEO backend.")
    body: dict[str, Any] = {"textQuery": query, "regionCode": (region or "IN").upper()[:2], "languageCode": language, "pageSize": max(1, min(int(page_size), 20))}
    if lat is not None and lng is not None and restrict:
        # Only places inside the area: a box around the point (the Places API takes a rectangle here), cut to a circle below.
        from math import cos, radians
        r = float(max(500.0, min(radius_m, 50000.0)))
        dlat, dlng = r / 111320.0, r / (111320.0 * max(0.1, cos(radians(float(lat)))))
        body["locationRestriction"] = {"rectangle": {"low": {"latitude": float(lat) - dlat, "longitude": float(lng) - dlng}, "high": {"latitude": float(lat) + dlat, "longitude": float(lng) + dlng}}}
    elif lat is not None and lng is not None:
        body["locationBias"] = {"circle": {"center": {"latitude": float(lat), "longitude": float(lng)}, "radius": float(max(1.0, min(radius_m, 50000.0)))}}
    raw = _pages(body, {"Content-Type": "application/json", "X-Goog-Api-Key": api_key, "X-Goog-FieldMask": FIELDS}, want or body["pageSize"], stats)
    from ..services import categories
    out = []
    for i, p in enumerate(raw):
        if p.get("businessStatus") == "CLOSED_PERMANENTLY":
            continue
        loc = p.get("location") or {}
        dist = round(distance_m(float(lat), float(lng), loc["latitude"], loc["longitude"])) if lat is not None and lng is not None and loc.get("latitude") is not None else None
        if restrict and dist is not None and dist > radius_m * 1.02:
            continue  # the box's corners are further out than the circle: they are not this area
        title = p.get("displayName", {}).get("text", "")
        maps_cat = (p.get("primaryTypeDisplayName") or {}).get("text", "")
        out.append({"position": len(out) + 1, "rank": i + 1, "title": title, "rating": p.get("rating"), "ratingCount": p.get("userRatingCount", 0), "distance_m": dist,
                    "category": (p.get("googleMapsTypeLabel") or {}).get("text") or categories.refine(maps_cat, p.get("types"), title)[0] or "", "address": p.get("formattedAddress", ""), "website": p.get("websiteUri", ""),
                    "phoneNumber": p.get("nationalPhoneNumber", ""), "cid": p.get("id", ""), "placeId": p.get("id", ""), "maps_link": p.get("googleMapsUri", ""),
                    "lat": loc.get("latitude"), "lng": loc.get("longitude")})
    return out
