"""Login.

The platform has its own users (email + password, session cookie `seo_session`). A CRM session
cookie is also accepted when CRM_JWT_SECRET is set, so CRM users can open it without a second
account; their name/role come from the CRM's /auth/me over HTTP (never its database).
"""
import hashlib
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import httpx
import jwt
from fastapi import Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from .config import Settings, get_settings
from .db import get_db
from .services import ratelimit
from .services.passwords import is_known_default_for


@dataclass
class User:
    id: str
    name: str
    email: str = ""
    role: str = ""
    department: str = ""
    source: str = "seo"  # seo | crm
    needs_project_code: bool = False  # two-step verification is on: opening a project needs a fresh authenticator code (deps.owned_business)
    totp_enabled: bool = False
    verified_project: int | None = None  # the one project the last accepted code opened (cookie seo_project)
    must_change_password: bool = False  # the stored hash matches a password published in this project's source (services.passwords.is_known_default)
    self_signup: bool = False  # signed up on the public page: one business, capped use

    @property
    def is_admin(self) -> bool:
        return self.role.lower() in ("admin", "super admin")

    @property
    def sees_all(self) -> bool:
        """Admins (and a CRM session with no role, which keeps the access it always had) can open every project; everyone else only their own."""
        return self.is_admin or (self.source == "crm" and not self.role)


# ── own sessions ───────────────────────────────────────────────────────────────
def pw_fingerprint(password_hash: str | None) -> str:
    """A short fingerprint of the stored password hash. A session and a password-reset token carry it, so both stop working the moment the password changes."""
    return hashlib.sha256(f"pv:{password_hash or ''}".encode()).hexdigest()[:16]


def issue_session(response: Response, user_id: int, settings: Settings, password_hash: str | None = None) -> None:
    now = datetime.now(timezone.utc)
    exp = now + timedelta(hours=settings.session_hours)
    token = jwt.encode({"sub": str(user_id), "kind": "seo", "iat": now, "exp": exp, "pv": pw_fingerprint(password_hash)}, settings.secret_key, algorithm="HS256")
    # SameSite=Lax, not Strict: the session must survive the redirect back from Google sign-in (a cross-site navigation). Cross-site POSTs are refused separately (security_headers.OriginCheckMiddleware).
    response.set_cookie(settings.session_cookie, token, httponly=True, samesite="lax", secure=settings.secure_cookies,
                        max_age=settings.session_hours * 3600, path="/")


def clear_session(response: Response, settings: Settings) -> None:
    response.delete_cookie(settings.session_cookie, path="/", httponly=True, samesite="lax", secure=settings.secure_cookies)
    response.delete_cookie(PROJECT_COOKIE, path="/", httponly=True, samesite="strict", secure=settings.secure_cookies)


PROJECT_COOKIE = "seo_project"
PROJECT_HOURS = 8


def issue_project_claim(response: Response, user_id: int, business_id: int, settings: Settings) -> None:
    """After a correct authenticator code: this session may open this one project. A new claim replaces the old one, so every switch needs a fresh code."""
    exp = datetime.now(timezone.utc) + timedelta(hours=PROJECT_HOURS)
    token = jwt.encode({"sub": str(user_id), "kind": "project", "bid": business_id, "exp": exp}, settings.secret_key, algorithm="HS256")
    response.set_cookie(PROJECT_COOKIE, token, httponly=True, samesite="strict", secure=settings.secure_cookies, max_age=PROJECT_HOURS * 3600, path="/")  # only ever read by the app's own API calls


def _project_claim(request: Request, user_id: int, settings: Settings) -> int | None:
    token = request.cookies.get(PROJECT_COOKIE)
    if not token:
        return None
    try:
        c = jwt.decode(token, settings.secret_key, algorithms=["HS256"])
    except jwt.InvalidTokenError:
        return None
    return int(c["bid"]) if c.get("kind") == "project" and c.get("sub") == str(user_id) and str(c.get("bid", "")).isdigit() else None


_seo_cache: dict[str, tuple[float, User]] = {}


def forget_cached_users() -> None:
    """Drop the short-lived user lookups: two-step verification turned on or off must apply to the very next request, not 20 seconds later."""
    _seo_cache.clear()
SEO_USER_TTL = 20.0  # seconds: the database is reached over the network, and every request used to spend one round trip just to find the user. A deactivated user or changed password takes effect within this time.


def _seo_user(token: str, db: Session, settings: Settings) -> User | None:
    import time
    from dataclasses import replace
    def with_switch(x: User) -> User:  # the server-wide two-step switch is read on every request, never kept in the cache
        return x if settings.two_factor_enabled else replace(x, needs_project_code=False, totp_enabled=False)

    hit = _seo_cache.get(token)
    if hit and hit[0] > time.monotonic():
        return with_switch(replace(hit[1]))
    u = _seo_user_fresh(token, db, settings)
    if u is not None:
        if len(_seo_cache) > 500:
            _seo_cache.clear()
        _seo_cache[token] = (time.monotonic() + SEO_USER_TTL, u)
        return with_switch(replace(u))
    _seo_cache.pop(token, None)
    return None


def _seo_user_fresh(token: str, db: Session, settings: Settings) -> User | None:
    from .models import AppUser  # local import: models import db, which imports config
    try:
        claims = jwt.decode(token, settings.secret_key, algorithms=["HS256"])
    except jwt.InvalidTokenError:
        return None
    if claims.get("kind") != "seo":
        return None
    u = db.get(AppUser, int(claims.get("sub", 0)))
    if not u or not u.active:
        return None
    if claims.get("pv") != pw_fingerprint(u.password_hash):  # the password was changed or reset since this session was issued (or an old-format token): sign in again
        return None
    on = bool(u.totp_enabled)  # the server-wide switch is applied after the cache (see _seo_user)
    return User(id=str(u.id), name=u.name, email=u.email, role=u.role, department="SEO Platform", source="seo", needs_project_code=on, totp_enabled=on,
                must_change_password=is_known_default_for(u.id, u.password_hash),  # per-user cache (services.passwords): scrypt only re-runs when the stored hash changes, not on every cache refresh
                self_signup=bool(u.self_signup))


# ── CRM sessions (optional) ────────────────────────────────────────────────────
_cache: dict[str, tuple[float, User]] = {}


def _crm_user(token: str, settings: Settings) -> User | None:
    if not settings.crm_jwt_secret:
        return None
    try:
        claims = jwt.decode(token, settings.crm_jwt_secret, algorithms=["HS256"])
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired. Please sign in again.") from exc
    except jwt.InvalidTokenError:
        return None
    hit = _cache.get(token)
    if hit and hit[0] > time.time():
        return hit[1]
    user_id = str(claims.get("sub", ""))
    user = User(id=f"crm:{user_id}", name=f"CRM user {user_id}", source="crm")
    if settings.crm_api_url:
        try:
            r = httpx.get(f"{settings.crm_api_url.rstrip('/')}/auth/me", cookies={settings.crm_session_cookie: token}, timeout=5)
            if r.status_code == 200:
                d = r.json()
                name = d.get("name") or f"{d.get('first_name') or ''} {d.get('last_name') or ''}".strip() or d.get("username") or user.name
                user = User(id=f"crm:{user_id}", name=name, email=d.get("email") or "", role=d.get("role_name") or d.get("role") or "", department=d.get("department") or "", source="crm")
            elif r.status_code in (401, 403):
                return None
            else:
                raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Could not verify your CRM account right now. Try again shortly.")
        except httpx.HTTPError as exc:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Could not verify your CRM account right now. Try again shortly.") from exc
    dept = user.department.lower()
    if (user.role or user.department) and not (user.role.lower() in settings.allowed_role_list or any(x in dept for x in settings.allowed_department_list)):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your CRM account has no access to the SEO platform.")
    now = time.time()
    for k in [k for k, v in _cache.items() if v[0] <= now]:  # drop entries that expired since they were cached
        del _cache[k]
    _cache[token] = (now + 300, user)
    return user


# POSTs that only read or compute (search, ask, look up): a viewer may use them. Everything else that writes is for editors and admins.
READ_ONLY_POSTS = ("/assistant", "/seo/keyword-overview", "/seo/ai-keyword-plan", "/page-seo/suggest", "/discover", "/discover/assist", "/discover/resolve", "/auth/logout", "/auth/change-password", "/ai/preview", "/auth/switch-project", "/auth/2fa/setup", "/auth/2fa/enable", "/auth/2fa/disable")


# What an operator may do besides reading: decide the items that wait for approval, and run the autopilot.
OPERATOR_POSTS = ("/approve", "/reject", "/apply", "/verify", "/revert", "/retry", "/unschedule", "/seo-autopilot/run", "/approve-posts", "/review/email")


# What a self-signed-up account cannot open at all: the shared mailbox and the platform's own key usage.
SIGNUP_CLOSED = ("/intake", "/apify")
# Calls that spend money with an outside service (matched anywhere in the path).
COSTLY = ("audit", "research", "generate", "discover", "gmb-quick", "copilot", "assistant", "keyword", "competitor", "backlink", "from-idea", "topics", "website/quick", "/ai/", "preview", "/run", "start")
_signup_writes = ratelimit.Hits("signup_writes")
_signup_costly = ratelimit.Hits("signup_costly")


def _enforce_signup_limits(request: Request, user: User) -> None:
    settings = get_settings()
    path = request.url.path
    rel = path[len(settings.api_prefix):] if path.startswith(settings.api_prefix) else path
    if rel.startswith(SIGNUP_CLOSED):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This is not available on your account.")
    writes = request.method not in ("GET", "HEAD", "OPTIONS")
    if rel.startswith("/auth/") or not (writes or rel.startswith("/gmb-quick")):
        return
    if writes and not _signup_writes.hit(user.id, settings.signup_daily_writes, 86400):
        raise HTTPException(429, "You have reached today's limit for changes. It resets tomorrow.")
    if any(w in rel for w in COSTLY) and not _signup_costly.hit(user.id, settings.signup_daily_costly, 86400):
        raise HTTPException(429, "You have reached today's limit for audits, research and writing. It resets tomorrow.")


def _enforce_role(request: Request, user: User) -> User:
    """A viewer can read everything and change nothing. An operator can also decide what waits for approval (approve, reject, apply, check, undo) and run the autopilot, but cannot change settings,
    connect or disconnect anything, or delete."""
    if user.source == "seo" and (user.role or "").lower() == "free":
        # A free account (made by "Sign in with Google" on the public audit pages) reaches the free audits and its own session, nothing else.
        rel = request.url.path[len(get_settings().api_prefix):].rstrip("/") if request.url.path.startswith(get_settings().api_prefix) else request.url.path
        if not (rel == "/me" or rel.startswith(("/free-audit", "/auth/"))):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "This account can run the free audits only.")
    if user.source == "seo" and (user.role or "").lower() == "operator" and request.method not in ("GET", "HEAD", "OPTIONS"):
        path = request.url.path.rstrip("/")
        if not (any(path.endswith(p) for p in READ_ONLY_POSTS + OPERATOR_POSTS) or (request.method == "PATCH" and ("/social/posts/" in path or "/autopilot/items/" in path))):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "An operator can review and approve, but not change settings. Ask an admin.")
    if user.source == "seo" and (user.role or "").lower() == "viewer" and request.method not in ("GET", "HEAD", "OPTIONS"):
        path = request.url.path.rstrip("/")
        if not any(path.endswith(p) for p in READ_ONLY_POSTS):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Your account is read-only (viewer). Ask an admin for editor access to change things.")
    if user.source == "seo" and user.self_signup and not user.is_admin:
        _enforce_signup_limits(request, user)
    return user


def current_user(request: Request, db: Session = Depends(get_db), settings: Settings = Depends(get_settings)) -> User:
    auth = request.headers.get("authorization", "")
    bearer = auth[7:] if auth.lower().startswith("bearer ") else None
    for token in (request.cookies.get(settings.session_cookie), bearer):
        if token and (u := _seo_user(token, db, settings)):
            if u.needs_project_code:
                u.verified_project = _project_claim(request, int(u.id), settings)
            return _enforce_role(request, u)
    for token in (request.cookies.get(settings.crm_session_cookie), bearer):
        if token and (u := _crm_user(token, settings)):
            return u  # a CRM session is trusted as before: the CRM decides who may open the platform
    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Please sign in.")


def require_admin(user: User = Depends(current_user)) -> User:
    if not (user.is_admin or (user.source == "crm" and not user.role)):  # a CRM session with no role keeps the access it always had
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admins only.")
    return user


_cache_hooks_installed = False


def install_user_cache_invalidation() -> None:
    """Any committed change to an account (password, two-step verification, role, active flag, delete) drops the cached user lookups, so it applies to the next request."""
    global _cache_hooks_installed
    if _cache_hooks_installed:
        return
    from sqlalchemy import event
    from sqlalchemy.orm import object_session

    from .models import AppUser

    def mark(_mapper, _conn, target):
        s = object_session(target)
        if s is not None:
            s.info["users_changed"] = True

    for name in ("after_insert", "after_update", "after_delete"):
        event.listen(AppUser, name, mark)

    @event.listens_for(Session, "after_commit")
    def _after_commit(s):
        if s.info.pop("users_changed", False):
            forget_cached_users()

    _cache_hooks_installed = True


install_user_cache_invalidation()
