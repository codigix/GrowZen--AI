"""Google Analytics 4: the website's real traffic (users, sessions, channels, countries, pages), read through the
Google account the user connected. Standalone: it only borrows the stored refresh token / access token of a
GoogleConnection (via gbp.GbpClient) and never changes it.

Needs, in the Google Cloud project: the "Google Analytics Data API" and "Google Analytics Admin API" enabled, and
the read-only scope below granted by the account (connect it with GET /analytics/ga4/start).
"""
from app.services.fanout import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx

from ..models import GoogleConnection
from . import gbp
from .gsc import host_of

SCOPE = "https://www.googleapis.com/auth/analytics.readonly"
DATA = "https://analyticsdata.googleapis.com/v1beta"
ADMIN = "https://analyticsadmin.googleapis.com/v1beta"

TOTAL_METRICS = ["activeUsers", "newUsers", "sessions", "engagedSessions", "engagementRate", "averageSessionDuration", "eventCount", "screenPageViews"]
# GA4's screens show "average engagement time per session" = total engagement time / sessions; the API's own averageSessionDuration is a different
# number (session length). So ask for the total engagement time and derive the average, kept under the averageSessionDuration key.
ASK_TOTALS = [("userEngagementDuration" if m == "averageSessionDuration" else m) for m in TOTAL_METRICS]
PERCENT = {"engagementRate", "bounceRate"}
MIN_DATE = date(2015, 8, 14)  # the earliest date the GA4 Data API accepts


class Ga4Error(RuntimeError):
    pass


def has_scope(conn: GoogleConnection) -> bool:
    return SCOPE in (conn.scopes or "")


def _num(v: Any) -> int | float:
    f = float(v)
    return int(f) if f.is_integer() else round(f, 4)


def _explain(status: int, msg: str, url: str) -> str:
    low = (msg or "").lower()
    api = "Google Analytics Admin API" if "analyticsadmin" in url else "Google Analytics Data API"
    if "has not been used" in low or "is disabled" in low or "service_disabled" in low:
        return f"The {api} is not enabled in the Google Cloud project. Enable it (APIs & Services > Library), wait a few minutes, then try again."
    if status == 401:
        return "Google sign-in expired or was revoked. Connect the account again."
    if status == 403:
        return f"Google refused access to Analytics ({msg}). Connect the account again so it grants the Analytics permission, and make sure it has access to the GA4 property."
    return f"Google Analytics {status}: {msg}"


class Ga4:
    def __init__(self, conn: GoogleConnection):
        try:
            self.client = gbp.GbpClient(conn)
        except gbp.GbpError as exc:
            raise Ga4Error(str(exc)) from exc

    def _req(self, method: str, url: str, **kw: Any) -> dict[str, Any]:
        try:
            token = self.client._token()
        except gbp.GbpError as exc:
            raise Ga4Error(str(exc)) from exc
        # A heavy report (a wide date range, or a dimension like audienceName that Google evaluates per session) can be
        # genuinely slow, and up to 16 of these run at once per request (see report()), competing for the property's
        # concurrent-query quota. One retry with a longer timeout clears most of these without the caller re-asking.
        for timeout in (40, 90):
            try:
                r = httpx.request(method, url, headers={"Authorization": f"Bearer {token}"}, timeout=timeout, **kw)
                break
            except httpx.TimeoutException as exc:
                if timeout == 90:
                    raise Ga4Error("Google Analytics did not respond in time. Try again.") from exc
            except httpx.HTTPError as exc:
                raise Ga4Error(f"Could not reach Google Analytics: {exc}") from exc
        if r.status_code >= 400:
            try:
                msg = r.json().get("error", {}).get("message") or ""
            except ValueError:
                msg = r.text[:200]
            raise Ga4Error(_explain(r.status_code, msg, url))
        return r.json() if r.content else {}

    # Admin: which properties the account can see, and the websites they measure
    def properties(self) -> list[dict[str, Any]]:
        out, token = [], None
        while True:
            d = self._req("GET", f"{ADMIN}/accountSummaries", params={"pageSize": 200, **({"pageToken": token} if token else {})})
            for acc in d.get("accountSummaries", []):
                for p in acc.get("propertySummaries", []):
                    out.append({"property": p["property"], "name": p.get("displayName"), "account": acc.get("displayName")})
            token = d.get("nextPageToken")
            if not token:
                return out

    def hosts(self, prop: str) -> list[str]:
        """The website hosts of the property's web data streams."""
        d = self._req("GET", f"{ADMIN}/{prop}/dataStreams", params={"pageSize": 50})
        return sorted({host_of((s.get("webStreamData") or {}).get("defaultUri")) for s in d.get("dataStreams", []) if (s.get("webStreamData") or {}).get("defaultUri")})

    def measurement_id(self, prop: str, host: str) -> str | None:
        """The measurement ID (G-XXXX) of the property's web data stream for this site: the value a page's Google tag needs."""
        d = self._req("GET", f"{ADMIN}/{prop}/dataStreams", params={"pageSize": 50})
        for s in d.get("dataStreams", []):
            w = s.get("webStreamData") or {}
            if w.get("measurementId") and host_of(w.get("defaultUri")) == host:
                return w["measurementId"]
        return None

    def timezone(self, prop: str) -> ZoneInfo:
        """The property's reporting time zone (Admin > Property Settings). GA4's own UI buckets "today"/"last N days" by
        this zone, not the caller's; using the wrong one shifts day boundaries and can change totals near midnight."""
        try:
            tz_name = self._req("GET", ADMIN + "/" + prop).get("timeZone") or "UTC"
            return ZoneInfo(tz_name)
        except (Ga4Error, ZoneInfoNotFoundError):
            return ZoneInfo("UTC")

    # Data
    def run(self, prop: str, body: dict[str, Any]) -> list[dict[str, Any]]:
        d = self._req("POST", f"{DATA}/{prop}:runReport", json=body)
        dims, mets = [h["name"] for h in d.get("dimensionHeaders", [])], [h["name"] for h in d.get("metricHeaders", [])]
        out = []
        for r in d.get("rows", []):
            item: dict[str, Any] = {n: v["value"] for n, v in zip(dims, r.get("dimensionValues", []))}
            for n, v in zip(mets, r.get("metricValues", [])):
                item[n] = _num(v["value"])
            out.append(item)
        return out

    def realtime(self, prop: str) -> dict[str, Any]:
        d = self._req("POST", f"{DATA}/{prop}:runRealtimeReport", json={"metrics": [{"name": "activeUsers"}], "dimensions": [{"name": "country"}], "limit": 25})
        by = [{"country": r["dimensionValues"][0]["value"], "active_users": int(r["metricValues"][0]["value"])} for r in d.get("rows", [])]
        return {"active_users_30_min": sum(x["active_users"] for x in by), "by_country": by}


def match_properties(ga: Ga4, hosts: set[str]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """(matching properties, every property seen), each with the hosts it measures."""
    props = ga.properties()[:40]

    def look(p: dict[str, Any]) -> dict[str, Any]:
        try:
            return p | {"hosts": ga.hosts(p["property"])}
        except Ga4Error:
            return p | {"hosts": []}

    with ThreadPoolExecutor(max_workers=8) as pool:
        seen = list(pool.map(look, props))
    return [p for p in seen if hosts & set(p["hosts"])], seen


def _body(start: date, end: date, metrics: list[str], dims: list[str] | None = None, limit: int = 100, order: str | None = None) -> dict[str, Any]:
    body: dict[str, Any] = {"dateRanges": [{"startDate": start.isoformat(), "endDate": end.isoformat()}], "metrics": [{"name": m} for m in metrics], "limit": limit}
    if dims:
        body["dimensions"] = [{"name": d} for d in dims]
    if order:
        body["orderBys"] = [{"metric": {"metricName": order}, "desc": True}]
    return body


def _clean(row: dict[str, Any]) -> dict[str, Any]:
    out = {k: (round(v * 100, 2) if k in PERCENT else (round(v, 2) if isinstance(v, float) else v)) for k, v in row.items()}
    if "userEngagementDuration" in row:  # seconds of engagement per session, as GA4 reports it
        out["averageSessionDuration"] = round(row["userEngagementDuration"] / row["sessions"], 1) if row.get("sessions") else 0
        if "activeUsers" in row:  # the Reports snapshot's "Average engagement time" is per active user
            out["engagementTimePerUser"] = round(row["userEngagementDuration"] / row["activeUsers"], 1) if row.get("activeUsers") else 0
        out.pop("userEngagementDuration", None)
    return out


def _change(now: dict[str, Any], prev: dict[str, Any]) -> dict[str, float | None]:
    return {m: (round((now.get(m, 0) - prev.get(m, 0)) * 100 / prev[m], 1) if prev.get(m) else None) for m in [*TOTAL_METRICS, "engagementTimePerUser"]}


SEARCH_ENGINES = ("google", "bing", "duckduckgo", "yahoo", "baidu", "yandex", "ecosia", "brave", "ask", "startpage", "qwant", "naver", "seznam")
SOCIAL = ("facebook", "instagram", "linkedin", "lnkd", "twitter", "t.co", "x.com", "tumblr", "reddit", "pinterest", "youtube", "whatsapp", "wl.co", "telegram", "quora", "medium.com", "snapchat", "tiktok", "threads", "mastodon")
AI_ASSIST = ("chatgpt", "openai", "perplexity", "gemini", "copilot", "claude", "bard", "you.com", "phind")
ORIGINS = ["Google search", "Other search engines", "Backlinks (other websites)", "Social media", "AI assistants", "Paid ads", "Email", "Direct", "Untagged / other"]


def origin_of(source_medium: str) -> str:
    """Where a visit came from, in plain groups, from Analytics' "source / medium": search engines are told apart from links on other websites (backlinks), which Analytics itself mixes."""
    src, _, med = (source_medium or "").partition(" / ")
    src, med = src.strip().lower(), med.strip().lower()
    host_is = lambda names: any(src == n or src.startswith(n + ".") or src.endswith("." + n) or n in src for n in names)  # noqa: E731
    if med in ("cpc", "ppc", "paidsearch", "paid", "cpm", "display", "paid_social", "paidsocial", "paid-social"):
        return "Paid ads"
    if med == "email" or src in ("email", "newsletter"):
        return "Email"
    if med == "ai-assistant" or host_is(AI_ASSIST):
        return "AI assistants"
    if src == "(direct)" or med == "(none)":
        return "Direct"
    if med == "organic" or host_is(SEARCH_ENGINES):
        return "Google search" if src.startswith("google") or src == "search.google.com" else "Other search engines"
    if med in ("referral", "link", "app", "affiliate") and src not in ("", "(not set)"):
        return "Backlinks (other websites)"  # a link on another website, social sites included (a LinkedIn or Facebook post that links to you is a backlink)
    if host_is(SOCIAL) or med in ("social", "social-network", "social-media", "sm", "social network", "paid-social"):
        return "Social media"  # social visits that carry no link: tagged campaigns and apps
    return "Untagged / other"


def origins(sources: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The visits of the period grouped by where they came from, each group with its biggest sources. Groups with no visits are left out."""
    groups: dict[str, dict[str, Any]] = {k: {"origin": k, "sessions": 0, "users": 0, "sources": []} for k in ORIGINS}
    for x in sources:
        g = groups[origin_of(x["source_medium"])]
        g["sessions"] += int(x["sessions"])
        g["users"] += int(x["active_users"])
        g["sources"].append({"source_medium": x["source_medium"], "sessions": int(x["sessions"])})
    total = sum(g["sessions"] for g in groups.values())
    out = []
    for g in groups.values():
        if g["sessions"]:
            g["sources"] = sorted(g["sources"], key=lambda z: -z["sessions"])[:6]
            g["share"] = round(100 * g["sessions"] / total, 1) if total else 0
            out.append(g)
    return sorted(out, key=lambda g: -g["sessions"])


def report(ga: Ga4, prop: str, days: int = 28) -> dict[str, Any]:
    """The GA4 overview for one property: totals with the previous period, timeline, channels, countries, pages, devices, sources, realtime.
    A part Google refuses is recorded under `errors` and the rest still loads."""
    from . import report_filter  # noqa: PLC0415
    today = datetime.now(ga.timezone(prop)).date()
    end = today - timedelta(days=1)  # GA4's "last N days" stop at yesterday, in the property's own time zone
    f = report_filter.current()
    if f.has_period:  # the period chosen in the page header
        end = min(f.end, today)  # a period the person chose may include today
        days = (end - min(f.start, end)).days + 1
    start = max(end - timedelta(days=days - 1), MIN_DATE)  # the Data API refuses dates before 14 Aug 2015, which "All time" would otherwise ask for
    days = (end - start).days + 1
    p_end, p_start = start - timedelta(days=1), start - timedelta(days=days)
    no_prev = p_start < MIN_DATE  # no earlier period of the same length exists to compare with
    parts = {
        "now": lambda: ga.run(prop, _body(start, end, ASK_TOTALS)),
        "prev": (lambda: []) if no_prev else (lambda: ga.run(prop, _body(p_start, p_end, ASK_TOTALS))),
        "key_events": lambda: ga.run(prop, _body(start, end, ["keyEvents"])),
        "timeline": lambda: ga.run(prop, _body(start, end, ["activeUsers", "newUsers", "sessions", "eventCount", "screenPageViews", "engagedSessions", "userEngagementDuration"], ["date"], 5000)),
        "prev_timeline": (lambda: []) if no_prev else (lambda: ga.run(prop, _body(p_start, p_end, ["activeUsers", "sessions"], ["date"], 5000))),
        "events_by_name": lambda: ga.run(prop, _body(start, end, ["eventCount", "totalUsers"], ["eventName"], 50, "eventCount")),
        "key_events_by_name": lambda: ga.run(prop, _body(start, end, ["keyEvents"], ["eventName"], 25, "keyEvents")),
        "locations": lambda: ga.run(prop, _body(start, end, ["activeUsers", "sessions"], ["country", "city"], 100, "activeUsers")),
        "channels": lambda: ga.run(prop, _body(start, end, ["sessions", "engagedSessions", "engagementRate", "userEngagementDuration", "eventsPerSession", "eventCount"], ["sessionPrimaryChannelGroup"], 25, "sessions")),
        "channel_timeline": lambda: ga.run(prop, _body(start, end, ["sessions"], ["date", "sessionPrimaryChannelGroup"], 25000)),
        "countries": lambda: ga.run(prop, _body(start, end, ["activeUsers", "newUsers", "sessions", "engagedSessions"], ["country"], 250, "activeUsers")),
        "pages": lambda: ga.run(prop, _body(start, end, ["screenPageViews", "activeUsers", "eventCount", "bounceRate"], ["pageTitle"], 25, "screenPageViews")),
        "paths": lambda: ga.run(prop, _body(start, end, ["screenPageViews", "activeUsers", "userEngagementDuration", "eventCount", "keyEvents"], ["unifiedPagePathScreen"], 50, "screenPageViews")),
        "first_sources": lambda: ga.run(prop, _body(start, end, ["activeUsers"], ["firstUserSourceMedium"], 25, "activeUsers")),
        "new_vs_returning": lambda: ga.run(prop, _body(start, end, ["activeUsers"], ["date", "newVsReturning"], 10000)),
        "cities": lambda: ga.run(prop, _body(start, end, ["activeUsers"], ["city"], 25, "activeUsers")),
        "audiences": lambda: ga.run(prop, _body(start, end, ["activeUsers"], ["audienceName"], 25, "activeUsers")),
        "key_events_platform": lambda: ga.run(prop, _body(start, end, ["keyEvents"], ["platform"], 10, "keyEvents")),
        "devices": lambda: ga.run(prop, _body(start, end, ["activeUsers", "sessions"], ["deviceCategory"], 10, "sessions")),
        "sources": lambda: ga.run(prop, _body(start, end, ["sessions", "activeUsers"], ["sessionSourceMedium"], 250, "sessions")),
        "age": lambda: ga.run(prop, _body(start, end, ["activeUsers"], ["userAgeBracket"], 10, "activeUsers")),
        "gender": lambda: ga.run(prop, _body(start, end, ["activeUsers"], ["userGender"], 5, "activeUsers")),
        "interests": lambda: ga.run(prop, _body(start, end, ["activeUsers"], ["brandingInterest"], 25, "activeUsers")),
        "languages": lambda: ga.run(prop, _body(start, end, ["activeUsers"], ["language"], 15, "activeUsers")),
        "realtime": lambda: ga.realtime(prop),
    }
    got: dict[str, Any] = {}
    errors: dict[str, str] = {}
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = {k: pool.submit(fn) for k, fn in parts.items()}
        for k, fut in futures.items():
            try:
                got[k] = fut.result()
            except Ga4Error as exc:
                got[k], errors[k] = ([] if k != "realtime" else None), str(exc)[:240]

    first = lambda rows: _clean(rows[0]) if rows else {m: 0 for m in TOTAL_METRICS}  # noqa: E731
    now, prev = first(got["now"]), first(got["prev"])
    if got["key_events"]:
        now["keyEvents"] = got["key_events"][0].get("keyEvents", 0)
    elif "key_events" not in errors:  # Google returns no row when the property has no key events set up
        now["keyEvents"] = 0
    day = lambda s: datetime.strptime(s, "%Y%m%d").date().isoformat()  # noqa: E731
    return {
        "property": prop,
        "period": {"days": days, "start": start.isoformat(), "end": end.isoformat(), "previous_start": p_start.isoformat(), "previous_end": p_end.isoformat()},
        "realtime": got["realtime"],
        "totals": now, "previous": prev, "change_percent": _change(now, prev),
        "timeline": sorted(({"date": day(r["date"]), "active_users": r["activeUsers"], "new_users": r["newUsers"], "sessions": r["sessions"], "events": r["eventCount"], "views": r["screenPageViews"], "engaged": r["engagedSessions"], "engagement_s": r["userEngagementDuration"]} for r in got["timeline"]), key=lambda x: x["date"]),
        "prev_timeline": sorted(({"date": day(r["date"]), "active_users": r["activeUsers"], "sessions": r["sessions"]} for r in got["prev_timeline"]), key=lambda x: x["date"]),
        "events_by_name": [{"event": x["eventName"], "count": x["eventCount"], "users": x["totalUsers"]} for x in got["events_by_name"]],
        "key_events_by_name": [{"event": x["eventName"], "count": x["keyEvents"]} for x in got["key_events_by_name"] if x["keyEvents"]],
        "locations": [{"country": x["country"], "city": x["city"], "active_users": x["activeUsers"], "sessions": x["sessions"]} for x in got["locations"]],
        "channels": [_clean(r) | {"channel": r["sessionPrimaryChannelGroup"]} for r in got["channels"]],
        "channel_timeline": sorted(({"date": day(r["date"]), "channel": r["sessionPrimaryChannelGroup"], "sessions": r["sessions"]} for r in got["channel_timeline"]), key=lambda x: (x["date"], x["channel"])),
        "countries": [{"country": r["country"], "active_users": r["activeUsers"], "new_users": r["newUsers"], "sessions": r["sessions"], "engaged": r["engagedSessions"]} for r in got["countries"]],
        "pages": [{"title": r["pageTitle"], "views": r["screenPageViews"], "active_users": r["activeUsers"], "event_count": r["eventCount"], "bounce_rate": round(r["bounceRate"] * 100, 1)} for r in got["pages"]],
        "paths": [{"path": r["unifiedPagePathScreen"], "views": r["screenPageViews"], "active_users": r["activeUsers"],
                   "views_per_user": round(r["screenPageViews"] / r["activeUsers"], 2) if r["activeUsers"] else 0,
                   "engagement_per_user": round(r["userEngagementDuration"] / r["activeUsers"], 1) if r["activeUsers"] else 0,
                   "event_count": r["eventCount"], "key_events": r["keyEvents"]} for r in got["paths"]],
        "first_sources": [{"source_medium": r["firstUserSourceMedium"], "active_users": r["activeUsers"]} for r in got["first_sources"]],
        "new_vs_returning": sorted(({"date": day(r["date"]), "kind": r["newVsReturning"], "active_users": r["activeUsers"]} for r in got["new_vs_returning"] if r["newVsReturning"] in ("new", "returning")), key=lambda x: (x["date"], x["kind"])),
        "cities": [{"city": r["city"], "active_users": r["activeUsers"]} for r in got["cities"]],
        "audiences": [{"audience": r["audienceName"], "active_users": r["activeUsers"]} for r in got["audiences"]],
        "key_events_platform": [{"platform": r["platform"], "key_events": r["keyEvents"]} for r in got["key_events_platform"] if r["keyEvents"]],
        "devices": [{"device": r["deviceCategory"], "active_users": r["activeUsers"], "sessions": r["sessions"]} for r in got["devices"]],
        "sources": [{"source_medium": r["sessionSourceMedium"], "origin": origin_of(r["sessionSourceMedium"]), "sessions": r["sessions"], "active_users": r["activeUsers"]} for r in got["sources"]],
        "origins": origins([{"source_medium": r["sessionSourceMedium"], "sessions": r["sessions"], "active_users": r["activeUsers"]} for r in got["sources"]]),
        "age": [{"name": r["userAgeBracket"], "active_users": r["activeUsers"]} for r in got["age"] if r.get("userAgeBracket") not in (None, "", "unknown")],
        "gender": [{"name": r["userGender"], "active_users": r["activeUsers"]} for r in got["gender"] if r.get("userGender") not in (None, "", "unknown")],
        "interests": [{"name": r["brandingInterest"], "active_users": r["activeUsers"]} for r in got["interests"] if r.get("brandingInterest") not in (None, "", "(not set)", "unknown")],
        "languages": [{"name": r["language"], "active_users": r["activeUsers"]} for r in got["languages"] if r.get("language") not in (None, "", "(not set)")],
        "errors": errors,
    }


def realtime_report(ga: Ga4, prop: str) -> dict[str, Any]:
    """GA4's Realtime overview and Realtime pages: the last 30 minutes (and 5), per minute, by location, audience, page and event.
    The realtime API has no first-user-source or page-path dimension, so those two GA4 cards are not part of it."""
    def rt(metrics: list[str], dims: list[str] | None = None, limit: int = 25, **extra: Any) -> list[dict[str, Any]]:
        body: dict[str, Any] = {"metrics": [{"name": m} for m in metrics], "limit": limit, **extra}
        if dims:
            body["dimensions"] = [{"name": d} for d in dims]
        d = ga._req("POST", f"{DATA}/{prop}:runRealtimeReport", json=body)
        dn, mn = [h["name"] for h in d.get("dimensionHeaders", [])], [h["name"] for h in d.get("metricHeaders", [])]
        return [{**{n: v["value"] for n, v in zip(dn, r.get("dimensionValues", []))}, **{n: _num(v["value"]) for n, v in zip(mn, r.get("metricValues", []))}} for r in d.get("rows", [])]

    parts = {
        "total30": lambda: rt(["activeUsers", "screenPageViews", "eventCount"]),
        "total5": lambda: rt(["activeUsers"], minuteRanges=[{"startMinutesAgo": 4, "endMinutesAgo": 0}]),
        "minutes": lambda: rt(["activeUsers"], ["minutesAgo"], 60),
        "locations": lambda: rt(["activeUsers"], ["country", "city"], 50),
        "audiences": lambda: rt(["activeUsers"], ["audienceName"]),
        "screens": lambda: rt(["screenPageViews", "activeUsers"], ["unifiedScreenName"], 50),
        "events": lambda: rt(["eventCount"], ["eventName"], 50),
        "key_events": lambda: rt(["keyEvents"], ["eventName"], 50),
    }
    got: dict[str, Any] = {}
    errors: dict[str, str] = {}
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = {k: pool.submit(fn) for k, fn in parts.items()}
        for k, fut in futures.items():
            try:
                got[k] = fut.result()
            except Ga4Error as exc:
                got[k], errors[k] = [], str(exc)[:240]
    t30 = got["total30"][0] if got["total30"] else {}
    by_min = {int(r["minutesAgo"]): r["activeUsers"] for r in got["minutes"]}
    return {
        "property": prop,
        "active_users_30": t30.get("activeUsers", 0), "active_users_5": got["total5"][0]["activeUsers"] if got["total5"] else 0,
        "views_30": t30.get("screenPageViews", 0), "events_30": t30.get("eventCount", 0),
        "per_minute": [{"minutes_ago": m, "active_users": by_min.get(m, 0)} for m in range(29, -1, -1)],
        "locations": [{"country": r["country"], "city": r["city"], "active_users": r["activeUsers"]} for r in sorted(got["locations"], key=lambda r: -r["activeUsers"])],
        "audiences": [{"audience": r["audienceName"], "active_users": r["activeUsers"]} for r in got["audiences"]],
        "screens": [{"title": r["unifiedScreenName"], "views": r["screenPageViews"], "active_users": r["activeUsers"]} for r in sorted(got["screens"], key=lambda r: -r["screenPageViews"])],
        "events": [{"event": r["eventName"], "count": r["eventCount"]} for r in sorted(got["events"], key=lambda r: -r["eventCount"])],
        "key_events": [{"event": r["eventName"], "count": r["keyEvents"]} for r in got["key_events"] if r["keyEvents"]],
        "errors": errors,
    }

