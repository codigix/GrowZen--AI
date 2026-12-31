"""Google Business Profile: OAuth connect, list locations, sync reviews / insights, publish.

Flow: the user signs in with the Google account that owns or manages the profile, granting
`business.manage`. We store the refresh token encrypted, list the account's locations, and
import the chosen ones as businesses. Writes (review replies, posts, profile edits) only run
from approved agent tasks.

APIs used (all need the project to be approved for the Business Profile APIs):
  Account Management  mybusinessaccountmanagement.googleapis.com/v1/accounts
  Business Information mybusinessbusinessinformation.googleapis.com/v1/{account}/locations
  Reviews, posts, media (v4) mybusiness.googleapis.com/v4/{account}/{location}/...
  Performance          businessprofileperformance.googleapis.com/v1/{location}:fetchMultiDailyMetricsTimeSeries
  Verifications        mybusinessverifications.googleapis.com/v1/{location}/VoiceOfMerchantState
"""
import logging
import re
import secrets
import time
from app.services.fanout import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlencode, urlsplit

import httpx
import jwt
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import AgentTask, AppUser, Business, GoogleConnection, InsightDay, Review
from . import crypto, site_guard

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
SCOPES = "openid email profile https://www.googleapis.com/auth/business.manage"
ACCOUNTS = "https://mybusinessaccountmanagement.googleapis.com/v1"
INFO = "https://mybusinessbusinessinformation.googleapis.com/v1"
V4 = "https://mybusiness.googleapis.com/v4"
PLACE_ACTIONS = "https://mybusinessplaceactions.googleapis.com/v1"
PERF = "https://businessprofileperformance.googleapis.com/v1"
VERIFY = "https://mybusinessverifications.googleapis.com/v1"
READ_MASK = "name,title,storefrontAddress,phoneNumbers,categories,websiteUri,latlng,metadata,profile,regularHours,specialHours,moreHours,serviceItems,serviceArea,labels,openInfo"
OPEN_STATUS = {"OPEN": "open", "CLOSED_TEMPORARILY": "closed_temporarily", "CLOSED_PERMANENTLY": "closed_permanently"}
STAR = {"ONE": 1, "TWO": 2, "THREE": 3, "FOUR": 4, "FIVE": 5}


class GbpError(RuntimeError):
    status: int | None = None  # Google's answer code, when the error came from Google


class SignInLost(GbpError):
    """Google no longer accepts the stored sign-in: nothing was sent, and nothing can be until the account is connected again."""
    status = 401


def _redirect_uri() -> str:
    s = get_settings()
    return f"{s.public_base_url.rstrip('/')}{s.api_prefix}/connections/google/callback"


def _state_secret() -> str:
    """Signs the Google sign-in `state`. The app's own secret always exists; CRM_JWT_SECRET is optional."""
    return get_settings().secret_key


GSC_SCOPES = "openid email profile https://www.googleapis.com/auth/webmasters.readonly"
ADS_SCOPE = "https://www.googleapis.com/auth/adwords"
# One consent for everything the app uses, so a user connects a Google account once: Business Profile, Search Console, Analytics and Google Ads.
ALL_SCOPES = f"{SCOPES} https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/analytics.readonly {ADS_SCOPE} https://www.googleapis.com/auth/gmail.send"


def auth_url(user_id: str, purpose: str = "gbp", front: str | None = None, login_hint: str | None = None) -> str:
    s = get_settings()
    if not s.google_oauth_enabled:
        raise GbpError("Google sign-in is not set up: add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.")
    if not s.token_encryption_key:
        raise GbpError("Add TOKEN_ENCRYPTION_KEY to the backend settings first: it encrypts the stored Google access.")
    state = jwt.encode({"sub": user_id, "purpose": purpose, "front": front or "", "nonce": secrets.token_urlsafe(8), "exp": int(time.time()) + 600}, _state_secret(), algorithm="HS256")
    scope = ALL_SCOPES  # every sign-in asks for everything (the consent screen is verified for all of it), whatever page started it
    params = {"client_id": s.google_client_id, "redirect_uri": _redirect_uri(), "response_type": "code", "scope": scope, "access_type": "offline", "include_granted_scopes": "true", "state": state}
    if login_hint:  # the person is already signed in with this email: Google goes straight to that account (no account chooser), they only approve access
        params |= {"login_hint": login_hint, "prompt": "consent"}
    else:
        params["prompt"] = "select_account consent"
    return f"{AUTH_URL}?{urlencode(params)}"


def has_access(conn: GoogleConnection | None, purpose: str = "gbp") -> bool:
    """True when the stored Google account is active, can refresh its access and already holds the permission this purpose needs."""
    need = "webmasters.readonly" if purpose == "gsc" else "business.manage"
    return bool(conn and conn.status == "active" and conn.refresh_token_enc and need in (conn.scopes or ""))


def read_purpose(state: str) -> str:
    try:
        return str(jwt.decode(state, _state_secret(), algorithms=["HS256"]).get("purpose") or "gbp")
    except jwt.InvalidTokenError:
        return "gbp"


def read_front(state: str) -> str:
    """The address of the app the person started from (signed into the state), so Google sends them back to the same one."""
    try:
        return str(jwt.decode(state, _state_secret(), algorithms=["HS256"]).get("front") or "")
    except jwt.InvalidTokenError:
        return ""


def read_state(state: str) -> str:
    try:
        return str(jwt.decode(state, _state_secret(), algorithms=["HS256"])["sub"])
    except jwt.InvalidTokenError as exc:
        raise GbpError("Sign-in link expired. Start again.") from exc


def exchange_code(db: Session, code: str, actor: str) -> GoogleConnection:
    s = get_settings()
    r = httpx.post(TOKEN_URL, data={"code": code, "client_id": s.google_client_id, "client_secret": s.google_client_secret, "redirect_uri": _redirect_uri(), "grant_type": "authorization_code"}, timeout=20)
    tok = r.json()
    if r.status_code != 200:
        raise GbpError(tok.get("error_description") or tok.get("error") or "Google sign-in failed")
    info = httpx.get(USERINFO_URL, headers={"Authorization": f"Bearer {tok['access_token']}"}, timeout=20).json()
    email = info.get("email")
    if not email:
        raise GbpError("Google did not return the account email.")
    conn = db.scalar(select(GoogleConnection).where(GoogleConnection.email == email)) or GoogleConnection(email=email)
    conn.display_name = info.get("name")
    if tok.get("refresh_token"):
        conn.refresh_token_enc = crypto.seal(tok["refresh_token"])
    conn.scopes = tok.get("scope")
    conn.status = "active"
    conn.connected_by = actor
    conn.last_error = None
    db.add(conn)
    db.commit()
    _tokens[conn.id] = (time.time() + int(tok.get("expires_in", 3000)) - 60, tok["access_token"])
    return conn


_tokens: dict[int, tuple[float, str]] = {}


def revoke(conn: GoogleConnection) -> bool:
    """Ask Google to cancel the access this account gave. False when Google could not be told (the stored token is deleted all the same)."""
    _tokens.pop(conn.id, None)
    if not conn.refresh_token_enc:
        return False
    try:
        return httpx.post("https://oauth2.googleapis.com/revoke", data={"token": crypto.unseal(conn.refresh_token_enc)}, timeout=15).status_code == 200
    except Exception:  # noqa: BLE001
        return False


def _access_lost(connection_id: int, why: str) -> None:
    """Google no longer accepts the sign-in: the account is marked (so scheduled work for it stops) and the owners are told once."""
    from sqlalchemy import select, update
    from ..db import SessionLocal
    from ..models import Business, Notification
    with SessionLocal() as db:  # its own session: nothing the caller has half done is saved
        from . import failures
        told: dict[str, list[str]] = {}
        first = db.execute(update(GoogleConnection).where(GoogleConnection.id == connection_id, GoogleConnection.status == "active").values(status="error", last_error=why[:500])).rowcount
        if first:
            for b in db.scalars(select(Business).where(Business.connection_id == connection_id)):
                db.add(Notification(business_id=b.id, owner_id=b.owner_id, kind="publish_failed", title=f"Reconnect Google: {b.name}",
                                    body="Google no longer accepts the sign-in, so nothing can be read or published until the account is connected again.", link="/google-integrations"))
                to = failures._owner_email(db, b)
                if to:
                    told.setdefault(to, []).append(b.name)
        db.commit()
    for to, names in told.items():  # one email per person, however many projects use the account
        failures.mail(to, f"Reconnect Google: {names[0]}" + (f" and {len(names) - 1} more" if len(names) > 1 else ""),
                      f"Google no longer accepts the sign-in for {', '.join(names)}. Nothing can be read or published until the account is connected again.", "/google-integrations", "GOOGLE_SIGN_IN")


MAX_REVIEWS = 5000


class GbpClient:
    def __init__(self, conn: GoogleConnection):
        if not conn.refresh_token_enc:
            raise GbpError(f"{conn.email} has no stored refresh token; connect it again.")
        self.conn = conn

    def _token(self) -> str:
        hit = _tokens.get(self.conn.id)
        if hit and hit[0] > time.time():
            return hit[1]
        s = get_settings()
        r = httpx.post(TOKEN_URL, data={"client_id": s.google_client_id, "client_secret": s.google_client_secret, "refresh_token": crypto.unseal(self.conn.refresh_token_enc), "grant_type": "refresh_token"}, timeout=20)
        tok = r.json()
        if r.status_code != 200:
            if tok.get("error") == "invalid_grant" and self.conn.id:
                try:
                    _access_lost(self.conn.id, str(tok.get("error_description") or tok["error"]))
                except Exception:  # noqa: BLE001 - the error below is what the caller needs
                    pass
            error = (SignInLost if tok.get("error") == "invalid_grant" else GbpError)(f"Google access for {self.conn.email} was revoked or expired: {tok.get('error_description') or tok.get('error')}")
            error.status = 401
            raise error
        _tokens[self.conn.id] = (time.time() + int(tok.get("expires_in", 3000)) - 60, tok["access_token"])
        return tok["access_token"]

    def _req(self, method: str, url: str, **kw: Any) -> dict[str, Any]:
        r = httpx.request(method, url, headers={"Authorization": f"Bearer {self._token()}"}, timeout=30, **kw)
        if r.status_code >= 400:
            try:
                msg = r.json().get("error", {}).get("message") or ""
            except ValueError:
                msg = "" if r.text.lstrip().lower().startswith(("<!doctype", "<html")) else r.text[:200]  # Google's own error page is a web page: its markup is not shown
            error = GbpError(explain_google_error(r.status_code, msg, url))
            error.status = r.status_code
            raise error
        return r.json() if r.content else {}

    # Read
    def accounts(self) -> list[dict[str, Any]]:
        return self._req("GET", f"{ACCOUNTS}/accounts").get("accounts", [])

    def locations(self, account: str) -> list[dict[str, Any]]:
        out, token = [], None
        while True:
            params = {"readMask": READ_MASK, "pageSize": 100, **({"pageToken": token} if token else {})}
            d = self._req("GET", f"{INFO}/{account}/locations", params=params)
            out += d.get("locations", [])
            token = d.get("nextPageToken")
            if not token:
                return out

    def location(self, name: str) -> dict[str, Any]:
        return self._req("GET", f"{INFO}/{name}", params={"readMask": READ_MASK})

    def voice_of_merchant(self, name: str) -> dict[str, Any] | None:
        """Google's verification state for a location, or None when the Verifications API can't be read
        (not enabled for the project): callers then fall back to the location's metadata."""
        try:
            return self._req("GET", f"{VERIFY}/{name}/VoiceOfMerchantState")
        except GbpError:
            return None

    def all_locations(self, with_status: bool = True) -> list[dict[str, Any]]:
        """Every location of every account the user can see, with the account's name, type and the
        user's role, and (with_status) each location's verification state."""
        found = []
        for acc in self.accounts():
            for loc in self.locations(acc["name"]):
                found.append({"account": acc["name"], "account_role": acc.get("role"), "account_name": acc.get("accountName"),
                              "account_type": acc.get("type"), **loc})
        if with_status and found:
            with ThreadPoolExecutor(max_workers=6) as pool:
                for loc, vom in zip(found, pool.map(lambda l: self.voice_of_merchant(l["name"]), found)):
                    loc["voice_of_merchant"] = vom
        return found

    def reviews(self, account: str, location: str) -> list[dict[str, Any]]:
        out, token = [], None
        while True:
            d = self._req("GET", f"{V4}/{account}/{location}/reviews", params={"pageSize": 50, **({"pageToken": token} if token else {})})
            out += d.get("reviews", [])
            token = d.get("nextPageToken")
            if not token or len(out) >= MAX_REVIEWS:
                return out

    def media_count(self, account: str, location: str) -> int:
        return int(self._req("GET", f"{V4}/{account}/{location}/media", params={"pageSize": 1}).get("totalMediaItemCount", 0))

    def attributes(self, location: str) -> list[dict[str, Any]]:
        return self._req("GET", f"{INFO}/{location}/attributes").get("attributes", [])

    def media(self, account: str, location: str, limit: int = 500) -> list[dict[str, Any]]:
        out, token = [], None
        while True:
            d = self._req("GET", f"{V4}/{account}/{location}/media", params={"pageSize": 100, **({"pageToken": token} if token else {})})
            out += d.get("mediaItems", [])
            token = d.get("nextPageToken")
            if not token or len(out) >= limit:
                return out[:limit]

    def customer_media(self, account: str, location: str, limit: int = 500) -> list[dict[str, Any]]:
        """Photos and videos customers added to the listing (the ones shown under \"Photos & videos\" on Google); the plain media list holds only what the owner uploaded."""
        out, token = [], None
        while True:
            d = self._req("GET", f"{V4}/{account}/{location}/media/customers", params={"pageSize": 100, **({"pageToken": token} if token else {})})
            out += d.get("mediaItems", [])
            token = d.get("nextPageToken")
            if not token or len(out) >= limit:
                return out[:limit]

    def local_posts(self, account: str, location: str, limit: int = 300) -> list[dict[str, Any]]:
        out, token = [], None
        while True:
            d = self._req("GET", f"{V4}/{account}/{location}/localPosts", params={"pageSize": 100, **({"pageToken": token} if token else {})})
            out += d.get("localPosts", [])
            token = d.get("nextPageToken")
            if not token or len(out) >= limit:
                return out[:limit]

    def search_keywords(self, location: str, months: int = 3) -> list[dict[str, Any]]:
        """The searches people used to find the profile, by month (Performance API); small counts come as a threshold."""
        end = date.today().replace(day=1) - timedelta(days=1)  # the last full month
        start = (end.replace(day=1) - timedelta(days=31 * (months - 1))).replace(day=1)
        params = [("monthlyRange.start_month.year", start.year), ("monthlyRange.start_month.month", start.month),
                  ("monthlyRange.end_month.year", end.year), ("monthlyRange.end_month.month", end.month), ("pageSize", 100)]
        out, token = [], None
        while True:
            d = self._req("GET", f"{PERF}/{location}/searchkeywords/impressions/monthly", params=params + ([("pageToken", token)] if token else []))
            out += d.get("searchKeywordsCounts", [])
            token = d.get("nextPageToken")
            if not token or len(out) >= 300:
                return out

    def daily_metrics(self, location: str, start: date, end: date) -> dict[str, dict[str, int]]:
        metrics = ["CALL_CLICKS", "BUSINESS_DIRECTION_REQUESTS", "WEBSITE_CLICKS", "BUSINESS_IMPRESSIONS_DESKTOP_SEARCH", "BUSINESS_IMPRESSIONS_MOBILE_SEARCH", "BUSINESS_IMPRESSIONS_DESKTOP_MAPS", "BUSINESS_IMPRESSIONS_MOBILE_MAPS", "BUSINESS_BOOKINGS"]
        params: list[tuple[str, Any]] = [("dailyMetrics", m) for m in metrics] + [
            ("dailyRange.start_date.year", start.year), ("dailyRange.start_date.month", start.month), ("dailyRange.start_date.day", start.day),
            ("dailyRange.end_date.year", end.year), ("dailyRange.end_date.month", end.month), ("dailyRange.end_date.day", end.day)]
        d = self._req("GET", f"{PERF}/{location}:fetchMultiDailyMetricsTimeSeries", params=params)
        days: dict[str, dict[str, int]] = {}
        for series in d.get("multiDailyMetricTimeSeries", []):
            for s in series.get("dailyMetricTimeSeries", []):
                for v in (s.get("timeSeries") or {}).get("datedValues", []):
                    dt = v["date"]
                    key = f"{dt['year']:04d}-{dt['month']:02d}-{dt['day']:02d}"
                    days.setdefault(key, {})[s["dailyMetric"]] = int(v.get("value", 0))
        return days

    # Write
    def update_location(self, name: str, body: dict[str, Any]) -> dict[str, Any]:
        """Change the live profile. `body` holds Business Information fields; only those keys are sent (the update mask)."""
        return self._req("PATCH", f"{INFO}/{name}", params={"updateMask": ",".join(sorted(_mask(body)))}, json=body)

    # Place action links: the Book / Order / Reserve buttons on the profile
    def place_action_links(self, location: str) -> list[dict[str, Any]]:
        out, token = [], None
        while True:
            d = self._req("GET", f"{PLACE_ACTIONS}/{location}/placeActionLinks", params={"pageSize": 100, **({"pageToken": token} if token else {})})
            out += d.get("placeActionLinks", [])
            token = d.get("nextPageToken")
            if not token:
                return out

    def place_action_types(self, location: str) -> dict[str, str]:
        """The button types Google offers THIS listing (it depends on the category): {type: display name}. Empty when Google could not say."""
        try:
            d = self._req("GET", f"{PLACE_ACTIONS}/placeActionTypeMetadata", params={"filter": f"location={location}", "pageSize": 100})
        except GbpError:
            return {}
        return {m["placeActionType"]: m.get("displayName") or m["placeActionType"] for m in d.get("placeActionTypeMetadata", []) if m.get("placeActionType")}

    def create_place_action_link(self, location: str, kind: str, url: str) -> dict[str, Any]:
        return self._req("POST", f"{PLACE_ACTIONS}/{location}/placeActionLinks", json={"placeActionType": kind, "uri": url})

    def update_place_action_link(self, name: str, url: str) -> dict[str, Any]:
        return self._req("PATCH", f"{PLACE_ACTIONS}/{name}", params={"updateMask": "uri"}, json={"uri": url})

    def delete_place_action_link(self, name: str) -> None:
        self._req("DELETE", f"{PLACE_ACTIONS}/{name}")

    # Categories
    def search_categories(self, term: str, region: str = "IN", language: str = "en") -> list[dict[str, Any]]:
        """Google's own categories whose name matches the words typed. Google filters with `filter=displayName=<text>`; when the whole phrase matches nothing,
        each word is tried on its own and the categories found are merged (best match first), so "rental cloth market" still reaches "Clothing rental service"."""
        def ask(text: str) -> list[dict[str, Any]]:
            safe = text.replace('"', "").strip()
            d = self._req("GET", f"{INFO}/categories", params={"regionCode": region, "languageCode": language, "filter": f'displayName="{safe}"', "view": "BASIC", "pageSize": 20})
            return [{"name": c["name"], "displayName": c.get("displayName", "")} for c in d.get("categories", [])]
        out = ask(term)
        if out:
            return out
        words = [w for w in re.split(r"\W+", term) if len(w) >= 3]
        seen: dict[str, dict[str, Any]] = {}
        hits: dict[str, int] = {}
        for w in words:
            for c in ask(w):
                seen[c["name"]] = c
                hits[c["name"]] = hits.get(c["name"], 0) + 1
        return [seen[n] for n in sorted(seen, key=lambda n: -hits[n])][:20]

    # Attributes: what Google offers for this location, and setting them
    def available_attributes(self, location: str, region: str = "IN", language: str = "en") -> list[dict[str, Any]]:
        out, token = [], None
        while True:
            # With `parent` Google wants nothing else that picks the list (regionCode, languageCode, categoryName, showAll must not be sent): it answers 400 "invalid argument" if they are
            d = self._req("GET", f"{INFO}/attributes", params={"parent": location, "pageSize": 200, **({"pageToken": token} if token else {})})
            out += d.get("attributeMetadata", [])
            token = d.get("nextPageToken")
            if not token:
                return out

    def set_attributes(self, location: str, values: dict[str, Any]) -> dict[str, Any]:
        """values: {attribute id (e.g. has_wheelchair_accessible_entrance): True | False | 'ENUM_VALUE' | [..]}"""
        attrs = [{"name": f"attributes/{k}" if not str(k).startswith("attributes/") else k, "values": v if isinstance(v, list) else [v]} for k, v in values.items()]
        mask = ",".join(a["name"] for a in attrs)
        return self._req("PATCH", f"{INFO}/{location}/attributes", params={"attributeMask": mask}, json={"name": f"{location}/attributes", "attributes": attrs})

    def set_url_attribute(self, location: str, attr: str, url: str | None) -> None:
        """A URL attribute (url_appointment, url_whatsapp...). Google accepts the appointment link here for listings whose category has no Book button of its own."""
        name = f"attributes/{attr}"
        body = {"name": name, "valueType": "URL", **({"uriValues": [{"uri": url}]} if url else {})}
        self._req("PATCH", f"{INFO}/{location}/attributes", params={"attributeMask": name}, json={"name": f"{location}/attributes", "attributes": [body]})

    # Media (photos): upload bytes or let Google fetch a public URL; delete
    def add_media(self, account: str, location: str, category: str, url: str | None = None, data: bytes | None = None, content_type: str = "image/jpeg") -> dict[str, Any]:
        body: dict[str, Any] = {"mediaFormat": "VIDEO" if content_type.startswith("video") else "PHOTO", "locationAssociation": {"category": category}}
        if url:
            body["sourceUrl"] = url
        elif data is not None:
            ref = self._req("POST", f"{V4}/{account}/{location}/media:startUpload")
            r = httpx.post(f"https://mybusiness.googleapis.com/upload/v1/media/{ref['resourceName']}", params={"upload_type": "media"}, content=data,
                           headers={"Authorization": f"Bearer {self._token()}", "Content-Type": content_type}, timeout=120)
            if r.status_code >= 400:
                try:
                    said = r.json().get("error", {}).get("message") or ""
                except ValueError:
                    said = "" if r.text.lstrip().lower().startswith(("<!doctype", "<html")) else r.text[:200]
                raise GbpError(explain_google_error(r.status_code, said, "media upload"))
            body["dataRef"] = {"resourceName": ref["resourceName"]}
        else:
            raise GbpError("Give a photo file or a public image URL.")
        try:
            return self._req("POST", f"{V4}/{account}/{location}/media", json=body)
        except GbpError as exc:
            if "400" in str(exc) or "invalid" in str(exc).lower():
                raise GbpError(f"{exc}. Google rejects a photo that is under 250 x 250 pixels or 10 KB, over 5 MB, not a JPG or PNG, or the wrong shape for its type (a cover photo should be wide, 16:9; a logo square).") from exc
            raise
    def delete_media(self, name: str) -> None:
        self._req("DELETE", f"{V4}/{name}")

    # Posts: edit and delete a live one
    def update_post(self, name: str, post: dict[str, Any]) -> dict[str, Any]:
        body: dict[str, Any] = {"summary": post_summary(post["body"]), "languageCode": "en"}
        mask = ["summary"]
        cta = post_call_to_action(post)
        if cta:
            body["callToAction"] = cta
            mask.append("callToAction")
        if post.get("image_url"):  # a new picture replaces the old one
            body["media"] = [{"mediaFormat": "PHOTO", "sourceUrl": post["image_url"]}]
            mask.append("media")
        if post.get("starts_on") or post.get("ends_on"):  # an Offer or Event whose dates changed: the whole event block is replaced, so it keeps its title
            body["event"] = post_event(post)
            mask.append("event")
        return self._req("PATCH", f"{V4}/{name}", params={"updateMask": ",".join(mask)}, json=body)

    def delete_post(self, name: str) -> None:
        self._req("DELETE", f"{V4}/{name}")

    def delete_reply(self, account: str, location: str, review_id: str) -> None:
        self._req("DELETE", f"{V4}/{account}/{location}/reviews/{review_id}/reply")

    def reply_review(self, account: str, location: str, review_id: str, text: str) -> None:
        self._req("PUT", f"{V4}/{account}/{location}/reviews/{review_id}/reply", json={"comment": text})

    def create_post(self, account: str, location: str, post: dict[str, Any], require_photo: bool = False) -> dict[str, Any]:
        body: dict[str, Any] = {"languageCode": "en", "summary": post_summary(post["body"]), "topicType": {"Offer": "OFFER", "Event": "EVENT"}.get(post.get("post_type"), "STANDARD")}
        cta = post_call_to_action(post)
        if cta:
            body["callToAction"] = cta
        if post.get("image_url"):
            body["media"] = [{"mediaFormat": "PHOTO", "sourceUrl": post["image_url"]}]
        if body["topicType"] in ("OFFER", "EVENT"):
            body["event"] = post_event(post)
        if body["topicType"] == "OFFER":
            offer = {k: v for k, v in {"couponCode": post.get("coupon_code"), "redeemOnlineUrl": post.get("redeem_url"), "termsConditions": post.get("terms")}.items() if v}
            if offer:
                body["offer"] = offer
        url = f"{V4}/{account}/{location}/localPosts"
        dropped: list[str] = []
        while True:
            try:
                made = self._req("POST", url, json=body)
                return made | ({"dropped": dropped} if dropped else {})
            except GbpError as exc:
                # Reading the profile works but writing this post is refused: Google refuses a photo address it cannot use (for example a Google Maps photo link, not one uploaded to
                # the profile) or a button link that is only the home page. Take those out one at a time and say so, never silently.
                if "permission" not in str(exc).lower() and "invalid argument" not in str(exc).lower():
                    raise
                if "media" in body:
                    if require_photo:  # a post that was made with a picture is not sent without it: the reason is given so it can be fixed
                        raise GbpError(f"Google refused the post's picture, so the post was not published ({str(exc)[:200]}). The picture must be a JPG or PNG of at least 400 x 300 pixels at a public web address. Address sent to Google: {body['media'][0].get('sourceUrl')}") from exc
                    body.pop("media")
                    dropped.append("the photo")
                elif "callToAction" in body:
                    body.pop("callToAction")
                    dropped.append("the button")
                else:
                    raise


# Verification, profile managers and deleting the profile (settings section)
class GbpAdminMixin:
    def verification_options(self, location: str) -> list[dict[str, Any]]:
        return self._req("POST", f"{VERIFY}/{location}:fetchVerificationOptions", json={"languageCode": "en"}).get("options", [])

    def verifications(self, location: str) -> list[dict[str, Any]]:
        return self._req("GET", f"{VERIFY}/{location}/verifications").get("verifications", [])

    def start_verification(self, location: str, method: str, email: str | None = None, phone: str | None = None) -> dict[str, Any]:
        body: dict[str, Any] = {"method": method, "languageCode": "en"}
        if email:
            body["emailAddress"] = email
        if phone:
            body["phoneNumber"] = phone
        return self._req("POST", f"{VERIFY}/{location}:verify", json=body).get("verification", {})

    def complete_verification(self, name: str, pin: str) -> dict[str, Any]:
        return self._req("POST", f"{VERIFY}/{name}:complete", json={"pin": pin}).get("verification", {})

    def admins(self, location: str) -> list[dict[str, Any]]:
        return self._req("GET", f"{ACCOUNTS}/{location}/admins").get("admins", [])

    def add_admin(self, location: str, email: str, role: str) -> dict[str, Any]:
        return self._req("POST", f"{ACCOUNTS}/{location}/admins", json={"admin": email, "role": role})

    def remove_admin(self, name: str) -> None:
        self._req("DELETE", f"{ACCOUNTS}/{name}")

    def delete_location(self, location: str) -> None:
        self._req("DELETE", f"{INFO}/{location}")


for _name in ("verification_options", "verifications", "start_verification", "complete_verification", "admins", "add_admin", "remove_admin", "delete_location"):
    setattr(GbpClient, _name, getattr(GbpAdminMixin, _name))


def _as_date(v: Any) -> date | None:
    if not v:
        return None
    return v if isinstance(v, date) and not isinstance(v, datetime) else date.fromisoformat(str(v)[:10])


def post_summary(text: str, limit: int = 1500) -> str:
    """The post text as it is sent to Google: tidy spacing, hashtags together on their own last line, and never over Google's limit.
    When it is too long the wording is shortened at a sentence end; the hashtags are kept whole."""
    import re
    t = re.sub(r"[ \t]+\n", "\n", str(text or "").replace("\r\n", "\n")).strip()
    tags: list[str] = []
    body_lines: list[str] = []
    for line in t.split("\n"):
        words = line.split()
        if words and all(w.startswith("#") and len(w) > 1 for w in words):  # a line made only of hashtags
            tags += [w for w in words if w not in tags]
        else:
            body_lines.append(line)
    body = re.sub(r"\n{3,}", "\n\n", "\n".join(body_lines)).strip()
    tail = ("\n\n" + " ".join(tags)) if tags else ""
    room = limit - len(tail)
    if len(body) > room:
        cut = body[:max(room, 0)]
        end = max(cut.rfind(". "), cut.rfind("! "), cut.rfind("? "), cut.rfind("\n"))
        body = (cut[:end + 1] if end > room * 0.5 else cut.rstrip()).rstrip()
    return (body + tail).strip()


def post_call_to_action(post: dict[str, Any]) -> dict[str, Any] | None:
    """The button on a post. "Call now" has no link: Google dials the profile's phone."""
    kind = post.get("cta_type")
    if kind == "CALL":
        return {"actionType": "CALL"}
    return {"actionType": kind, "url": post["cta_url"]} if kind and post.get("cta_url") else None


def post_event(post: dict[str, Any]) -> dict[str, Any]:
    """The `event` block of an Offer or Event post: its title and dates (and, for events, start and end times). With no dates given it runs for a week from today (the server's calendar day: a UTC date would be yesterday in India before 05:30, a start date Google can refuse)."""
    start, end = _as_date(post.get("starts_on")), _as_date(post.get("ends_on"))
    if not start and not end:
        start = datetime.now().date()
    if start and not end:
        end = start + timedelta(days=7)
    if end and not start:
        start = min(datetime.now().date(), end)
    gd = lambda d: {"year": d.year, "month": d.month, "day": d.day}  # noqa: E731
    schedule: dict[str, Any] = {"startDate": gd(start), "endDate": gd(end)}
    if post.get("start_time"):
        schedule["startTime"] = _time(post["start_time"])
    if post.get("end_time"):
        schedule["endTime"] = _time(post["end_time"])
    return {"title": post.get("title") or "Offer", "schedule": schedule}


API_NAMES = {
    "mybusinessaccountmanagement": "My Business Account Management API",
    "mybusinessbusinessinformation": "My Business Business Information API",
    "businessprofileperformance": "Business Profile Performance API",
    "mybusiness.googleapis.com": "Google My Business API (v4: reviews, posts, media)",
    "mybusinessverifications": "My Business Verifications API",
    "mybusinessplaceactions": "My Business Place Actions API (booking and order links)",
}
ACCESS_FORM = "https://developers.google.com/my-business/content/prereqs#request-access"


ONLY_PUBLIC_REVIEW = ("This review is only on the public Google Maps listing so far: your Business Profile does not list it, so a reply cannot be posted from here. "
                      "Reply to it on Google Maps, or press Fetch new reviews again after a while: once the Business Profile lists it, replying works here.")


def reply_confirmed(client: "GbpClient", account: str, location: str, review_id: str) -> bool | None:
    """Read the review back from the Business Profile after a reply was sent: True when Google holds the reply on it, False when it does not, None when Google could not be read just now.
    (Google's public pages, Maps and Search, show an owner's reply a while later: minutes, sometimes hours. The Business Profile holding it is the proof it was accepted.)"""
    try:
        for r in client.reviews(account, location):
            if (r.get("reviewId") or (r.get("name") or "").rsplit("/", 1)[-1]) == review_id:
                return bool((r.get("reviewReply") or {}).get("comment"))
    except Exception:  # noqa: BLE001 - only a read-back for the message: whatever goes wrong here, the reply that was sent stays sent
        return None
    return False


def business_review_id(client: "GbpClient", account: str, location: str, review: Any) -> str | None:
    """A review we only know from the public Maps listing has no Business Profile id, and Google needs that id to take a reply. Find the Business Profile's own entry for it
    (same reviewer and the same words) and give its id, or None when the Business Profile does not list it."""
    who = (review.author or "").strip().lower()
    words = (review.body or "").strip().lower()
    for r in client.reviews(account, location):
        name = ((r.get("reviewer") or {}).get("displayName") or "").strip().lower()
        text = (r.get("comment") or "").strip().lower()
        if who and name == who and (not words or text.startswith(words[:40]) or words.startswith(text[:40])):
            return r.get("reviewId") or (r.get("name") or "").rsplit("/", 1)[-1] or None
    return None


def explain_google_error(status: int, msg: str, url: str = "") -> str:
    """Google's API errors in plain words, with what to do."""
    api = next((v for k, v in API_NAMES.items() if k in url), "the Business Profile API")
    low = (msg or "").lower()
    if "has not been used" in low or "is disabled" in low or "service_disabled" in low:
        return f"{api} is not enabled in the Google Cloud project. Enable it (APIs & Services > Library), wait a few minutes, then try again."
    if status == 429 or "quota" in low:
        return ("Google is not taking more requests right now (its request limit was reached). Try again in a few minutes. "
                f"If this happens every time, the Google Cloud project has no Business Profile API access yet: request it at {ACCESS_FORM}.")
    if status == 403:
        return (f"Google refused access ({msg}). The signed-in account must own or manage the profile, "
                f"and the project needs approved Business Profile API access ({ACCESS_FORM}).")
    if status == 401:
        return "Google sign-in expired or was revoked. Connect the account again."
    if status == 404 and "/reviews/" in url:
        return "Google does not have this review in the Business Profile (it was removed, or it is not listed there yet)."
    if status == 404:
        return f"Google could not find it ({api} answered 404: not found)."
    return f"Google API {status}: {msg}"


def setup_info() -> dict[str, Any]:
    """What must be set up in Google Cloud for Connect Google to work."""
    s = get_settings()
    return {
        "configured": s.google_oauth_enabled and bool(s.token_encryption_key),
        "oauth_client": s.google_oauth_enabled,
        "token_key": bool(s.token_encryption_key),  # needed to store the Google refresh token encrypted
        "client_id": (s.google_client_id[:16] + "...") if s.google_client_id else None,
        "redirect_uri": _redirect_uri(),
        "scopes": ALL_SCOPES.split(),
        "apis": list(API_NAMES.values()),
        "access_form": ACCESS_FORM,
    }


VERIFICATION_TEXT = {
    "verified": "Verified: the listing shows on Google Search and Maps.",
    "pending": "Verification in progress: Google is reviewing it or a code is on its way.",
    "unverified": "Not verified: verify it so it can appear in the Map Pack.",
    "suspended": "Suspended by Google: fix the guideline issue and request reinstatement.",
    "disabled": "Disabled by Google: the listing is hidden. Contact Google Business Profile support.",
    "conflict": "Someone else has verified this listing: request ownership from Google.",
    "unknown": "Google didn't report a verification state.",
}


def verification_state(vom: dict[str, Any] | None, meta: dict[str, Any]) -> str:
    """Google's VoiceOfMerchantState -> verified | pending | unverified | suspended | disabled | conflict.
    Without it (Verifications API not enabled), only verified / unverified from the location metadata."""
    if vom is None:
        return "verified" if meta.get("hasVoiceOfMerchant") else "unverified"
    if "complyWithGuidelines" in vom:
        reason = (vom.get("complyWithGuidelines") or {}).get("recommendationReason")
        return "disabled" if reason == "BUSINESS_LOCATION_DISABLED" else "suspended"
    if "resolveOwnershipConflict" in vom:
        return "conflict"
    if vom.get("hasVoiceOfMerchant"):
        return "verified"
    if "waitForVoiceOfMerchant" in vom or (vom.get("verify") or {}).get("hasPendingVerification"):
        return "pending"
    return "unverified"


def listing_status(loc: dict[str, Any]) -> dict[str, Any]:
    """The listing's live state, kept on the business as gbp_status."""
    meta = loc.get("metadata") or {}
    state = verification_state(loc.get("voice_of_merchant"), meta)
    return {
        "verification": state, "verification_text": VERIFICATION_TEXT[state],
        "verification_source": "google" if loc.get("voice_of_merchant") is not None else "metadata",
        "open_status": OPEN_STATUS.get((loc.get("openInfo") or {}).get("status"), "unknown"),
        "pending_edits": bool(meta.get("hasPendingEdits")), "google_updated": bool(meta.get("hasGoogleUpdated")),
        "duplicate": bool(meta.get("duplicateLocation")), "can_post": meta.get("canOperateLocalPost"),
        "maps_url": meta.get("mapsUri"), "review_url": meta.get("newReviewUri"),
        "account_name": loc.get("account_name"), "account_role": loc.get("account_role"), "account_type": loc.get("account_type"),
        "checked_at": datetime.now(timezone.utc).isoformat(),
    }


def plain_description(text: str | None) -> str:
    """Google shows a profile description as plain text: markdown marks (**bold**, # headings, - bullets) would appear as stray symbols."""
    t = re.sub(r"(\*\*|__)(.+?)\1", r"\2", text or "", flags=re.S)
    t = re.sub(r"^\s{0,3}#{1,6}\s*", "", t, flags=re.M)
    t = re.sub(r"^\s*[*\-\u2022]\s+", "", t, flags=re.M).replace("**", "").replace("`", "")
    return t.strip()


def unconfirmed(sent: dict[str, Any], live: dict[str, Any]) -> list[str]:
    """The fields just sent that Google's own copy does not hold (yet): what to tell the person instead of a blind "saved"."""
    out = []
    if "title" in sent and (live.get("title") or "") != sent["title"]:
        out.append("name")
    if "websiteUri" in sent and (live.get("websiteUri") or "").rstrip("/") != (sent["websiteUri"] or "").rstrip("/"):
        out.append("website")
    if "profile" in sent and ((live.get("profile") or {}).get("description") or "").strip() != (sent["profile"].get("description") or "").strip():
        out.append("description")
    if "phoneNumbers" in sent and (live.get("phoneNumbers") or {}).get("primaryPhone") != sent["phoneNumbers"].get("primaryPhone"):
        out.append("phone")
    if "regularHours" in sent and len((live.get("regularHours") or {}).get("periods") or []) != len(sent["regularHours"].get("periods") or []):
        out.append("hours")
    return out


def _mask(body: dict[str, Any]) -> set[str]:
    out = set()
    for k, v in body.items():
        # Google accepts the field paths "profile.description" but rejects "phoneNumbers.primaryPhone" / "phoneNumbers.additionalPhones" with
        # "Request contains an invalid argument": phone numbers are replaced as a whole ("phoneNumbers").
        out |= {f"{k}.{c}" for c in v} if k == "profile" else {k}
    return out


def _time(hhmm: str | None) -> dict[str, int]:
    h, m = (hhmm or "00:00").split(":")[:2]
    return {"hours": int(h), "minutes": int(m)}


PLACE_ACTION_TYPE_IDS = {"APPOINTMENT", "ONLINE_APPOINTMENT", "DINING_RESERVATION", "FOOD_ORDERING", "FOOD_DELIVERY", "FOOD_TAKEOUT", "SHOP_ONLINE"}


def phone_numbers_body(primary: str | None, additional: list[str] | None) -> dict[str, Any]:
    """Google's phoneNumbers: one main number and up to two more. An empty main number is not sent: Google keeps the old one rather than erase the listing's phone."""
    body: dict[str, Any] = {}
    if primary:
        body["primaryPhone"] = primary
    body["additionalPhones"] = [p for p in (additional or []) if p and p != primary][:2]
    return body


def desired_action_links(links: list[dict[str, Any]] | None, booking_url: str | None) -> list[dict[str, Any]]:
    """The place-action links to have on Google: the saved list, with the booking link standing for the APPOINTMENT one."""
    out = [dict(x) for x in links or [] if x.get("url") and x.get("type") != "APPOINTMENT"]
    if booking_url:
        out.insert(0, {"type": "APPOINTMENT", "url": booking_url})
    return out


BUTTON_NAME = {"APPOINTMENT": "Book", "ONLINE_APPOINTMENT": "Online appointment", "DINING_RESERVATION": "Reserve a table", "FOOD_ORDERING": "Order food", "FOOD_DELIVERY": "Order delivery", "FOOD_TAKEOUT": "Order takeout", "SHOP_ONLINE": "Shop online"}


def check_action_link(kind: str, url: str, offered: dict[str, str]) -> None:
    """Say plainly, before Google answers with 'invalid argument', why a button cannot be added: the category has no such button, or the link is not a page of its own."""
    name = BUTTON_NAME.get(kind, kind)
    if offered and kind not in offered:
        have = ", ".join(sorted(offered.values())) or "none"
        raise GbpError(f"Google offers no '{name}' button for this business's category. Buttons Google offers it: {have}. Choose a category that has one, or take the link out")
    parts = urlsplit(url or "")
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise GbpError(f"'{url}' is not a web address (it must start with https://)")
    if parts.path.strip("/") == "" and not parts.query:
        raise GbpError(f"'{url}' is the home page. The '{name}' link must open the page where people actually book or order")


def sync_action_links(client: "GbpClient", location: str, wanted: list[dict[str, Any]]) -> None:
    """Make Google's Book / Order buttons match `wanted` (one link per type): create the new, change the different, remove the dropped."""
    offered = client.place_action_types(location) if wanted else {}
    for w in wanted:
        check_action_link(w["type"], w["url"], offered)  # before anything is changed: a refused link must not leave the others half done
    have: dict[str, dict[str, Any]] = {}
    for link in client.place_action_links(location):
        have.setdefault(link.get("placeActionType"), link)
    want = {w["type"]: w["url"] for w in wanted}
    for kind, url in want.items():
        cur = have.get(kind)
        if not cur:
            client.create_place_action_link(location, kind, url)
        elif cur.get("uri") != url:
            client.update_place_action_link(cur["name"], url)
    for kind, cur in have.items():
        if kind not in want and cur.get("name"):
            client.delete_place_action_link(cur["name"])


def fields_to_location(changes: dict[str, Any], current: Any = None) -> dict[str, Any]:
    """The Business columns that changed -> the Google location fields to patch (the inverse of location_to_fields).
    Only fields Google accepts as plain values: categories and the address need Google's own ids, so they stay read-only.
    `current` is the saved Business: when only one of the phone numbers changed, the other is taken from it."""
    body: dict[str, Any] = {}
    if changes.get("name"):
        body["title"] = changes["name"]
    if "phone" in changes or "additional_phones" in changes:
        primary = changes["phone"] if "phone" in changes else getattr(current, "phone", None)
        extra = changes["additional_phones"] if "additional_phones" in changes else getattr(current, "additional_phones", None)
        if not primary:  # the whole block is replaced, so a blank main number would erase the listing's phone: keep the one saved
            primary = getattr(current, "phone", None)
        body["phoneNumbers"] = phone_numbers_body(primary, extra)
    if "website" in changes:
        body["websiteUri"] = changes["website"] or ""
    if "description" in changes:
        body["profile"] = {"description": changes["description"] or ""}
    if changes.get("hours") and changes["hours"].get("periods") is not None:
        body["regularHours"] = {"periods": changes["hours"]["periods"]}
    if "special_hours" in changes:
        periods = []
        for s in changes["special_hours"] or []:
            y, mo, d = (int(x) for x in str(s["date"]).split("-"))
            date_ = {"year": y, "month": mo, "day": d}
            periods.append({"startDate": date_, "endDate": date_, "closed": True} if s.get("closed") else {"startDate": date_, "endDate": date_, "openTime": _time(s.get("open")), "closeTime": _time(s.get("close"))})
        body["specialHours"] = {"specialHourPeriods": periods}
    if "open_status" in changes or "opening_date" in changes:
        body["openInfo"] = open_info_body(changes["open_status"] if "open_status" in changes else getattr(current, "open_status", None),
                                          changes["opening_date"] if "opening_date" in changes else getattr(current, "opening_date", None))
    if "more_hours" in changes:
        body["moreHours"] = [{"hoursTypeId": k, "periods": v} for k, v in (changes["more_hours"] or {}).items() if v]
    if "labels" in changes:
        body["labels"] = list(changes["labels"] or [])
    return body


def open_info_body(status: str | None, opening_date: str | None) -> dict[str, Any]:
    """Google's openInfo: whether the business is open, temporarily or permanently closed, and its opening date."""
    body: dict[str, Any] = {"status": status or "OPEN"}
    if opening_date:
        y, m, d = (int(x) for x in opening_date.split("-"))
        body["openingDate"] = {"year": y, "month": m, "day": d}
    return body


def service_area_body(kind: str, places: list[dict[str, str]]) -> dict[str, Any]:
    """Google's serviceArea: the areas served, and whether the street address is shown beside them."""
    return {"serviceArea": {"businessType": kind, "places": {"placeInfos": [{"placeName": p["name"], "placeId": p["place_id"]} for p in places if p.get("place_id")]}}}


def resolve_places(names: list[str], api_key: str, region: str = "in") -> tuple[list[dict[str, str]], list[str]]:
    """Turn area names ("Wagholi, Pune") into Google place ids with the Places API (New) text search. Returns (resolved, unresolved names)."""
    found: list[dict[str, str]] = []
    missing: list[str] = []
    for name in names:
        r = httpx.post("https://places.googleapis.com/v1/places:searchText", timeout=20,
                       headers={"X-Goog-Api-Key": api_key, "X-Goog-FieldMask": "places.id,places.displayName"},
                       json={"textQuery": name, "regionCode": region.upper(), "pageSize": 1})
        if r.status_code >= 400:
            try:
                msg = r.json().get("error", {}).get("message") or r.text[:200]
            except ValueError:
                msg = r.text[:200]
            raise GbpError(f"Google Places could not look up the area: {msg}")
        hit = (r.json().get("places") or [None])[0]
        if hit and hit.get("id"):
            found.append({"name": ((hit.get("displayName") or {}).get("text") or name)[:200], "place_id": hit["id"]})
        else:
            missing.append(name)
    return found, missing


def address_body(current: dict[str, Any] | None, a: dict[str, Any]) -> dict[str, Any]:
    """Merge the edited address onto the one Google holds (keeps its region and language)."""
    cur = dict(current or {})
    cur["addressLines"] = [x for x in a.get("address_lines", []) if x and x.strip()]
    for k, f in (("locality", "locality"), ("postalCode", "postal_code"), ("administrativeArea", "administrative_area"), ("regionCode", "region_code")):
        if a.get(f):
            cur[k] = a[f]
    cur.setdefault("languageCode", "en")
    if not cur.get("regionCode") or not cur["addressLines"]:
        raise GbpError("An address needs at least a country and one address line.")
    return cur


def service_items_body(services: list[dict[str, Any]], category: str | None, current: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    """The whole list, as Google takes it. `current` is what the profile has now: a service Google defines itself ("job_type_id:...") stays one, because Google matches those to searches; as plain text that is lost."""
    defined = {found[0]["name"].lower(): i["structuredServiceItem"]["serviceTypeId"] for i in current or [] if (i.get("structuredServiceItem") or {}).get("serviceTypeId") and (found := services_from_items([i]))}
    items = []
    for s in services:
        if not (s.get("name") or "").strip():
            continue
        known = defined.get(s["name"].strip().lower())
        item: dict[str, Any] = {"structuredServiceItem": {"serviceTypeId": known, **({"description": s["description"][:300]} if s.get("description") else {})}} if known else {"freeFormServiceItem": {"category": category, "label": {"displayName": s["name"].strip()[:140], "languageCode": "en", **({"description": s["description"][:300]} if s.get("description") else {})}}}
        digits = "".join(ch for ch in str(s.get("price") or "") if ch.isdigit() or ch == ".")
        if digits and digits != ".":
            units, _, frac = digits.partition(".")
            item["price"] = {"currencyCode": s.get("currency") or "INR", "units": units or "0", "nanos": int((frac + "000000000")[:9] or 0)}
        items.append(item)
    return {"serviceItems": items}


def _open_date(d: dict[str, Any] | None) -> str | None:
    return f"{int(d['year']):04d}-{int(d.get('month', 1)):02d}-{int(d.get('day', 1)):02d}" if d and d.get("year") else None


def services_from_items(items: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    """Google's serviceItems as the app's services [{name, description, price}]. A free-form service has its own name; a structured one only has
    Google's type id ("job_type_id:hair_cut"), shown as plain words."""
    out = []
    for i in items or []:
        free = i.get("freeFormServiceItem") or {}
        label = free.get("label") or {}
        name = label.get("displayName") or ""
        if not name:
            tid = (i.get("structuredServiceItem") or {}).get("serviceTypeId") or ""
            name = tid.split(":", 1)[-1].replace("_", " ").strip().capitalize()
        if not name:
            continue
        price = i.get("price") or {}
        amount = None
        if price.get("units") is not None or price.get("nanos"):
            frac = str(int(price.get("nanos") or 0)).zfill(9).rstrip("0")
            amount = f"{int(price.get('units') or 0)}" + (f".{frac}" if frac else "")
        out.append({"name": name[:140], "description": (label.get("description") or (i.get("structuredServiceItem") or {}).get("description") or "")[:300], **({"price": amount, "currency": price.get("currencyCode")} if amount else {})})
    return out


def _intl_phone(num: str | None, region: str | None) -> str | None:
    """Google returns numbers in local form ("091127 06604"); keep them in international form ("+91 9112706604"), as typed here."""
    if not num or num.strip().startswith("+"):
        return num
    from .countries import COUNTRIES
    dial = (COUNTRIES.get((region or "").upper()) or {}).get("dial")
    d = re.sub(r"\D", "", num)
    if dial and d.startswith("0") and len(d) > 8:
        return f"+{dial} {d[1:]}"
    return num


def location_to_fields(loc: dict[str, Any]) -> dict[str, Any]:
    """A Business Information location -> Business columns."""
    addr = loc.get("storefrontAddress") or {}
    lines = addr.get("addressLines") or []
    cats = loc.get("categories") or {}
    meta = loc.get("metadata") or {}
    latlng = loc.get("latlng") or {}
    return {
        "name": loc.get("title"),
        "primary_category": (cats.get("primaryCategory") or {}).get("displayName"),
        "secondary_categories": [c.get("displayName") for c in cats.get("additionalCategories") or [] if c.get("displayName")],
        "description": (loc.get("profile") or {}).get("description"),
        "phone": _intl_phone((loc.get("phoneNumbers") or {}).get("primaryPhone"), addr.get("regionCode")),
        "additional_phones": [_intl_phone(x, addr.get("regionCode")) for x in (loc.get("phoneNumbers") or {}).get("additionalPhones") or []],
        "website": loc.get("websiteUri"),
        "address": ", ".join([*lines, addr.get("locality", ""), addr.get("postalCode", "")]).strip(", ") or None,
        "area": lines[-1] if lines else None,
        "city": addr.get("locality"),
        "lat": latlng.get("latitude"), "lng": latlng.get("longitude"),
        "place_id": meta.get("placeId"),
        "verification": verification_state(loc.get("voice_of_merchant"), meta),
        "duplicate_listing": bool(meta.get("duplicateLocation")),
        "hours": loc.get("regularHours") or {},
        "open_status": (loc.get("openInfo") or {}).get("status"),
        "opening_date": _open_date((loc.get("openInfo") or {}).get("openingDate")),
        "more_hours": {m["hoursTypeId"]: m.get("periods") or [] for m in loc.get("moreHours") or [] if m.get("hoursTypeId")},
        "labels": list(loc.get("labels") or []),
        "services": services_from_items(loc.get("serviceItems")),
        "service_area_type": (loc.get("serviceArea") or {}).get("businessType"),
        "service_area_places": [{"name": x.get("placeName"), "place_id": x.get("placeId")} for x in ((loc.get("serviceArea") or {}).get("places") or {}).get("placeInfos") or []],
        "gbp_location": loc.get("name"),
        "gbp_account": loc.get("account"),
        "gbp_status": listing_status(loc),
    }


# What Google owns on a linked project: always taken from the listing. Everything else (name, description, services...) stays as the owner wrote it and is only filled when empty.
GOOGLE_OWNED = {"gbp_location", "gbp_account", "gbp_status", "verification", "duplicate_listing", "place_id", "open_status", "opening_date"}


def matching_project(db: Session, fields: dict[str, Any], owner_id: str | None) -> Business | None:
    """The project this owner already has for the same business (same Google place, or the same phone or website with the same name), if it is not linked to another location.
    Connecting Google adds the Business Profile to that project: it never makes a second one."""
    from .match import is_same_business  # noqa: PLC0415
    mine = [Business.owner_id == owner_id] if owner_id else []
    for cand in db.scalars(select(Business).where(*mine).order_by(Business.id)):
        if cand.gbp_location and cand.gbp_location != fields.get("gbp_location"):
            continue  # a project with its own, different location: that is another branch, not this one
        if is_same_business(cand, fields.get("place_id"), fields.get("name"), fields.get("phone"), fields.get("website")):
            return cand
    return _only_project_of_signup(db, owner_id)


def _only_project_of_signup(db: Session, owner_id: str | None) -> Business | None:
    """A self-signed-up account has one business: the profile it picks on Google is added to that one, whatever name Google holds."""
    u = db.get(AppUser, int(owner_id)) if owner_id and str(owner_id).isdigit() else None
    if not (u and u.self_signup):
        return None
    return db.scalar(select(Business).where(Business.owner_id == str(owner_id), Business.gbp_location.is_(None)).order_by(Business.id))


def import_location(db: Session, conn: GoogleConnection, loc: dict[str, Any], actor: str, owner_id: str | None = None, target: Business | None = None) -> Business:
    fields = location_to_fields(loc)
    b = db.scalar(select(Business).where(Business.gbp_location == fields["gbp_location"]))
    adopted = False  # a project the owner already had, now getting its Business Profile
    if target is not None:
        if (b is not None and b.id != target.id) or (target.gbp_location and target.gbp_location != fields["gbp_location"]):
            raise GbpError("This Google profile or this business is already linked to another one.")
        b, adopted = target, True
    elif b is None:
        b = matching_project(db, fields, owner_id)
        adopted = b is not None
        b = b or Business(source="google", created_by=actor, owner_id=owner_id)
    for k, v in fields.items():
        if v in (None, "", [], {}):
            continue
        if adopted and k not in GOOGLE_OWNED and getattr(b, k, None):
            continue  # an adopted project keeps what its owner wrote: only the gaps are filled from Google
        setattr(b, k, v)
    b.connection_id = conn.id
    db.add(b)
    db.flush()
    return b


def _hhmm(t: dict[str, Any] | None) -> str | None:
    return f"{int((t or {}).get('hours', 0)):02d}:{int((t or {}).get('minutes', 0)):02d}" if t is not None else None


def special_hours_from(loc: dict[str, Any]) -> list[dict[str, Any]]:
    """Google specialHours -> the app's [{date, name, closed, open, close}]."""
    out = []
    for p in (loc.get("specialHours") or {}).get("specialHourPeriods", []):
        d = p.get("startDate") or {}
        if not d:
            continue
        out.append({"date": f"{d['year']:04d}-{d['month']:02d}-{d['day']:02d}", "name": "Special hours", "closed": bool(p.get("closed")),
                    "open": _hhmm(p.get("openTime")), "close": _hhmm(p.get("closeTime"))})
    return sorted(out, key=lambda x: x["date"])


def _media_item(m: dict[str, Any]) -> dict[str, Any]:
    return {"id": m.get("name"), "type": m.get("mediaFormat"), "url": m.get("googleUrl"), "thumb": m.get("thumbnailUrl"), "created": m.get("createTime"),
            "category": (m.get("locationAssociation") or {}).get("category") or (m.get("locationAssociation") or {}).get("priceListItemId"),
            "views": int((m.get("insights") or {}).get("viewCount") or 0), "description": m.get("description")}


def _post_item(p: dict[str, Any]) -> dict[str, Any]:
    cta = p.get("callToAction") or {}
    return {"id": p.get("name"), "type": p.get("topicType"), "state": p.get("state"), "summary": p.get("summary"), "created": p.get("createTime"), "updated": p.get("updateTime"),
            "url": p.get("searchUrl"), "cta": cta.get("actionType"), "cta_url": cta.get("url"), "image": next((m.get("googleUrl") for m in p.get("media") or [] if m.get("googleUrl")), None),
            "title": (p.get("event") or {}).get("title"), **_event_fields(p)}


def _event_fields(p: dict[str, Any]) -> dict[str, Any]:
    """Dates, times and offer details of a Google post, as plain values for the edit form."""
    sch = (p.get("event") or {}).get("schedule") or {}
    day = lambda d: f"{d['year']:04d}-{d['month']:02d}-{d['day']:02d}" if d and d.get("year") else None  # noqa: E731
    clock = lambda t: f"{int(t.get('hours', 0)):02d}:{int(t.get('minutes', 0)):02d}" if t else None  # noqa: E731
    offer = p.get("offer") or {}
    return {"starts_on": day(sch.get("startDate")), "ends_on": day(sch.get("endDate")), "start_time": clock(sch.get("startTime")), "end_time": clock(sch.get("endTime")),
            "coupon": offer.get("couponCode"), "redeem_url": offer.get("redeemOnlineUrl"), "terms": offer.get("termsConditions")}


def _keyword_item(k: dict[str, Any]) -> dict[str, Any]:
    v = k.get("insightsValue") or {}
    return {"keyword": k.get("searchKeyword"), "impressions": int(v["value"]) if v.get("value") is not None else None, "below": int(v["threshold"]) if v.get("threshold") is not None else None}


def _customer_item(m: dict[str, Any]) -> dict[str, Any]:
    a = m.get("attribution") or {}
    return {"id": m.get("name"), "type": m.get("mediaFormat"), "url": m.get("googleUrl"), "thumb": m.get("thumbnailUrl"), "created": m.get("createTime"), "by": a.get("profileName"), "by_url": a.get("profileUrl"),
            "views": int((m.get("insights") or {}).get("viewCount") or 0)}


def _attribute_item(a: dict[str, Any]) -> dict[str, Any]:
    return {"id": a.get("name", "").split("/")[-1], "values": a.get("values") or [u.get("uri") for u in a.get("uriValues") or [] if u.get("uri")], "type": a.get("valueType")}


def fetch_live(client: "GbpClient", b: Business, loc: dict[str, Any]) -> dict[str, Any]:
    """Everything else Google holds about the listing, read live: photos, posts, attributes, services, special
    hours and the searches that found it. A part Google refuses (API not approved or enabled) is recorded
    under `errors` and the rest still loads."""
    parts: dict[str, Any] = {
        "media": lambda: [_media_item(m) for m in client.media(b.gbp_account, b.gbp_location)],
        "customer_media": lambda: [_customer_item(m) for m in client.customer_media(b.gbp_account, b.gbp_location)],
        "posts": lambda: [_post_item(p) for p in client.local_posts(b.gbp_account, b.gbp_location)],
        "attributes": lambda: [_attribute_item(a) for a in client.attributes(b.gbp_location)],
        "search_keywords": lambda: sorted((_keyword_item(k) for k in client.search_keywords(b.gbp_location)), key=lambda k: -(k["impressions"] or 0)),
    }
    live: dict[str, Any] = {"errors": {}}
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = {name: pool.submit(fn) for name, fn in parts.items()}
        for name, fut in futures.items():
            try:
                live[name] = fut.result()
            except GbpError as exc:
                live[name], live["errors"][name] = [], str(exc)[:240]
    live["special_hours"] = special_hours_from(loc)
    live["more_hours"] = (loc.get("moreHours") or [])
    live["service_items"] = [{"name": ((i.get("structuredServiceItem") or {}).get("serviceTypeId") or (i.get("freeFormServiceItem") or {}).get("label", {}).get("displayName") or ""),
                              "description": ((i.get("freeFormServiceItem") or {}).get("label") or {}).get("description"),
                              "price": i.get("price")} for i in loc.get("serviceItems") or []]
    live["labels"] = loc.get("labels") or []
    live["synced_at"] = datetime.now(timezone.utc).isoformat()
    return live


def _google_time(value: str | None) -> datetime | None:
    """A Google timestamp ("2026-11-12T07:31:05.123456Z") as an aware datetime, or None when missing or unreadable."""
    if not value:
        return None
    try:
        t = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def logo_and_cover(media: list[dict[str, Any]]) -> tuple[str | None, str | None]:
    """The business logo and cover photo among the profile's photos: Google files them under the PROFILE and COVER categories."""
    def url_of(*cats: str) -> str | None:
        for m in media:
            if m.get("type") != "VIDEO" and m.get("category") in cats and m.get("url") and len(m["url"]) <= 500:
                return m["url"]
        return None
    return url_of("PROFILE", "LOGO"), url_of("COVER")


def fill_pin_from_maps(b: Business) -> bool:
    """Business Information returns `latlng` only when the profile has a precise pin of its own. Without it, take the point of the same Google Maps listing
    (its place id) so the map and the local rank grids have a position. It is the listing's position, not a hand-placed pin. Never fails a sync."""
    if b.lat is not None and b.lng is not None or not b.place_id:
        return False
    try:
        from . import discovery
        loc = discovery.place_details(b.place_id).get("location") or {}
        if loc.get("latitude") is not None and loc.get("longitude") is not None:
            b.lat, b.lng = float(loc["latitude"]), float(loc["longitude"])
            return True
    except Exception:  # noqa: BLE001 - Places not set up or unreachable: the pin simply stays empty
        logging.getLogger("seo.gbp").info("No map position from the Maps listing for business %s", getattr(b, "id", None), exc_info=True)
    return False


_SYNC_LOCKS: dict[int, Any] = {}


REPLY_SHOWS_WITHIN = timedelta(hours=1)  # a reply sent just now may not be in Google's list yet


def _older_than(moment: datetime | None, age: timedelta) -> bool:
    if moment is None:
        return True
    return datetime.now(timezone.utc) - (moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)) > age


def _drop_reply_drafts(db: Session, b: Business, review: Review, why: str, statuses: tuple[str, ...] = ("pending", "failed")) -> None:
    """Close the reply drafts waiting (or failed) for one review, so an outdated text cannot be sent."""
    for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "review_reply", AgentTask.status.in_(statuses))):
        if (t.detail or {}).get("review_id") == review.id:
            t.status, t.result = "rejected", {"note": why}


def _posts_refused(db: Session, b: Business, listed: list[dict[str, Any]]) -> None:
    """Google can reject a post after it took it: the post is then not shown, so it is not counted as published and the owner is told."""
    from ..models import Post
    from . import failures
    refused = [p["id"] for p in listed if p.get("state") == "REJECTED" and p.get("id")]
    if not refused:
        return
    for p in db.scalars(select(Post).where(Post.business_id == b.id, Post.status == "published", Post.external_id.in_(refused))):
        p.status, p.external_id, p.published_at = "failed", None, None  # it can be changed and sent again
        failures.tell(db, b, f"Google rejected your post: {(p.title or p.body or 'Post')[:70]}", "Customers cannot see it. Change the text, the button link or the photo, then publish it again.", "/google-posts", "GOOGLE_REJECTED")


FULL_HISTORY_DAYS = 540  # Google keeps about 18 months of performance figures


def sync_business(db: Session, b: Business, days: int = 60) -> dict[str, Any]:
    """One sync per project at a time: two at once (the page loading and the button) both saw a review as new and saved it twice."""
    import threading
    lock = _SYNC_LOCKS.setdefault(b.id, threading.Lock())
    with lock:
        db.expire_all()
        return _sync_business(db, b, days)


def _sync_business(db: Session, b: Business, days: int = 60) -> dict[str, Any]:
    """Refresh the listing's status, then pull reviews, photo count and daily insights for one connected business."""
    if not (b.connection and b.gbp_account and b.gbp_location):
        raise GbpError("This business is not linked to a connected Google account.")
    client = GbpClient(b.connection)
    loc = client.location(b.gbp_location) | {"voice_of_merchant": client.voice_of_merchant(b.gbp_location)}
    wrong = site_guard.profile_conflict(b, loc.get("websiteUri"))
    if wrong:  # a profile that belongs to another website is never read into this project
        b.gbp_status = {**(b.gbp_status or {}), "site_mismatch": wrong}
        db.commit()
        raise GbpError(wrong)
    if (b.gbp_status or {}).get("site_mismatch"):
        b.gbp_status = {k: v for k, v in b.gbp_status.items() if k != "site_mismatch"}
    # Google is the source of truth for a linked profile: bring its name, categories, contact, address and hours in.
    from . import google_changes
    held = google_changes.held_fields(b)  # an edit still under Google's review: its copy may be the old value, which must not undo what the owner just saved
    before = google_changes.snapshot(b) if (b.gbp_status or {}).get("live") else None  # None on the first read, which only brings Google's copy in
    for k, v in location_to_fields(loc).items():
        if k in held:
            continue
        if k not in ("gbp_status", "gbp_account", "gbp_location") and v not in (None, "", [], {}):
            if k == "website" and ".grexa.site" in str(v) and b.website and ".grexa.site" not in b.website:
                continue  # Grexa's auto-generated placeholder site on the profile must not replace the business's real website
            setattr(b, k, v)
    if before is not None:
        google_changes.report_overwritten(db, b, before)
    fill_pin_from_maps(b)
    status = listing_status(loc) | {k: (b.gbp_status or {}).get(k) for k in ("account_name", "account_role", "account_type")}
    google_changes.report_state(db, b, b.gbp_status or {}, status)
    known = (b.gbp_status or {}).get("live") or {}
    live = fetch_live(client, b, loc)
    had = {k.get("keyword") for k in known.get("search_keywords") or []}
    new_searches = [k["keyword"] for k in live["search_keywords"] if k["keyword"] and k["keyword"] not in had][:50] if had else []  # nothing to compare with on the first read, or after one that failed
    if live["special_hours"]:
        b.special_hours = live["special_hours"]
    b.verification, b.duplicate_listing, b.gbp_status = status["verification"], status["duplicate"], status | {"live": live}
    _posts_refused(db, b, live.get("posts") or [])
    db.commit()
    reviews = client.reviews(b.gbp_account, b.gbp_location)
    added = 0
    fresh: list[Review] = []
    had_none = db.scalar(select(Review.id).where(Review.business_id == b.id).limit(1)) is None
    for rv in reviews:
        ext = rv.get("reviewId") or rv.get("name")
        row = db.scalar(select(Review).where(Review.business_id == b.id, Review.external_id == ext))
        if not row:  # a review saved earlier from the public Maps listing is this very review: it takes the Business Profile's id (replies need it) and is not a new one
            who, said = ((rv.get("reviewer") or {}).get("displayName") or "").strip(), (rv.get("comment") or "").strip()
            row = db.scalar(select(Review).where(Review.business_id == b.id, Review.external_id.like("places/%"), Review.author == who, Review.body == (said or None))) if who else None
            if row:
                row.external_id = ext
        if not row:
            row = Review(business_id=b.id, external_id=ext)
            added += 1
            fresh.append(row)
        elif row.reply_status == "draft" and not rv.get("reviewReply") and (row.rating, (row.body or "").strip()) != (STAR.get(rv.get("starRating"), 0), (rv.get("comment") or "").strip()):
            _drop_reply_drafts(db, b, row, "The customer changed the review after this reply was written.")
            row.reply_text, row.reply_status = None, "none"  # the next drafting run writes a reply to what the review says now
        if row.id and rv.get("reviewReply"):
            _drop_reply_drafts(db, b, row, "The review has a reply on Google now.", ("failed",))
        row.author = (rv.get("reviewer") or {}).get("displayName")
        row.rating = STAR.get(rv.get("starRating"), 0)
        row.body = rv.get("comment")
        row.review_at = _google_time(rv.get("createTime"))
        row.review_date = row.review_at.date() if row.review_at else None
        if rv.get("reviewReply"):
            row.reply_text = rv["reviewReply"].get("comment")
            row.reply_status = "posted"
            row.replied_at = _google_time(rv["reviewReply"].get("updateTime")) or row.replied_at
        elif row.reply_status == "posted" and _older_than(row.replied_at, REPLY_SHOWS_WITHIN):  # the reply was deleted on Google
            row.reply_text, row.reply_status, row.replied_at = None, "none", None
        row.sentiment = row.sentiment or ("positive" if row.rating >= 4 else "negative" if row.rating <= 2 else "neutral")
        row.gone_at = None
        db.add(row)
    db.flush()
    listed = {rv.get("reviewId") or rv.get("name") for rv in reviews}
    for old in db.scalars(select(Review).where(Review.business_id == b.id, Review.external_id.is_not(None))):  # Google answered: a saved review it does not list is not on the profile now
        if len(reviews) < MAX_REVIEWS and old.external_id not in listed and old.gone_at is None:  # not when only the first part of a very long list was read
            old.gone_at = datetime.now(timezone.utc)
    if fresh:
        db.flush()  # the new rows get their ids, so each notification can point at its review
        from . import notify
        notify.new_reviews(db, b, fresh, had_none)
    try:  # the Book / Order buttons live in a separate Google API: a failure there must not fail the whole sync
        links = [{"type": x.get("placeActionType"), "url": x.get("uri")} for x in client.place_action_links(b.gbp_location) if x.get("uri") and x.get("placeActionType") in PLACE_ACTION_TYPE_IDS]
        held_back = (b.gbp_status or {}).get("booking_not_on_google")  # a link Google refused is still the owner's: keep it until it is on Google
        live_booking = next((x["url"] for x in links if x["type"] == "APPOINTMENT"), None)
        if not live_booking:  # categories without a Book button keep the link as the "Appointment links" attribute
            try:
                live_booking = next((u["uri"] for a in client.attributes(b.gbp_location) if a.get("name") == "attributes/url_appointment" for u in a.get("uriValues") or [] if u.get("uri")), None)
            except GbpError:
                pass
            if live_booking:
                links = [*links, {"type": "APPOINTMENT", "url": live_booking}]
        if held_back and not live_booking:
            pass
        else:
            b.action_links = links
            b.booking_url = live_booking or b.booking_url
            if held_back and live_booking and live_booking == b.booking_url:  # added on Google by hand: it is live now
                b.gbp_status = {k: v for k, v in b.gbp_status.items() if k != "booking_not_on_google"}
    except GbpError as exc:
        b.gbp_status = {**(b.gbp_status or {}), "action_links_error": str(exc)}
    b.review_count = len(reviews)
    b.rating = round(sum(STAR.get(r.get("starRating"), 0) for r in reviews) / len(reviews), 1) if reviews else None
    try:  # Google's own totals can be ahead of the review list (a new review is counted before its text is released)
        first = client._req("GET", f"{V4}/{b.gbp_account}/{b.gbp_location}/reviews", params={"pageSize": 1})
        total = int(first.get("totalReviewCount") or 0)
        if total > len(reviews):
            b.review_count = total
            b.rating = first.get("averageRating") or b.rating
    except (GbpError, ValueError, TypeError):
        pass
    if "media" not in live["errors"]:
        b.photo_count = len(live["media"])
        logo, cover = logo_and_cover(live["media"])
        if logo:
            b.logo = logo
        if cover:
            b.cover_photo = cover
    end = date.today() - timedelta(days=2)  # performance data lags a few days
    saved = {r.day: r for r in db.scalars(select(InsightDay).where(InsightDay.business_id == b.id, InsightDay.day >= end - timedelta(days=days)))}
    for day, m in client.daily_metrics(b.gbp_location, end - timedelta(days=days), end).items():
        d = date.fromisoformat(day)
        row = saved.get(d) or InsightDay(business_id=b.id, day=d)
        row.calls = m.get("CALL_CLICKS", 0)
        row.directions = m.get("BUSINESS_DIRECTION_REQUESTS", 0)
        row.website_clicks = m.get("WEBSITE_CLICKS", 0)
        row.views_search = m.get("BUSINESS_IMPRESSIONS_DESKTOP_SEARCH", 0) + m.get("BUSINESS_IMPRESSIONS_MOBILE_SEARCH", 0)
        row.views_maps = m.get("BUSINESS_IMPRESSIONS_DESKTOP_MAPS", 0) + m.get("BUSINESS_IMPRESSIONS_MOBILE_MAPS", 0)
        row.bookings = m.get("BUSINESS_BOOKINGS", 0)
        db.add(row)
    b.connection.last_sync_at = datetime.now(timezone.utc)
    db.commit()
    return {"reviews": len(reviews), "new_reviews": added, "photos": b.photo_count, "posts": len(live["posts"]), "keywords": len(live["search_keywords"]),
            "verification": status["verification"], "open_status": status["open_status"], "errors": live["errors"], "new_searches": new_searches}
