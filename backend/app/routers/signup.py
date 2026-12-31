"""Public sign-up: by email (the account is made only after the emailed link is opened) or with Google.
An account made here is a "manager" with `self_signup` set: one business and capped daily use until an admin lifts it."""
import json
import logging
import secrets
import time
from datetime import datetime, timezone
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import issue_session
from ..config import Settings, get_settings
from ..db import get_db
from ..models import AppUser
from ..services import crypto, gbp, ratelimit
from ..services.activity import log as audit_log
from ..services.passwords import hash_password
from .auth import client_ip, public, validate_password
from .connections import _own_front

router = APIRouter(prefix="/auth/signup", tags=["signup"])
log = logging.getLogger("seo.signup")

BRAND = "bevisibe"
LINK_HOURS = 24
NONCE_COOKIE = "seo_signup"
EMAIL_PATTERN = r"^\s*[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+\s*$"
SENT = "Check your inbox: we sent a link to finish creating your account. It works for 24 hours."
_per_ip = ratelimit.Hits("signup_ip")
_per_email = ratelimit.Hits("signup_email")


class SignupIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: str = Field(max_length=254, pattern=EMAIL_PATTERN)
    password: str = Field(min_length=10, max_length=200)


class VerifyIn(BaseModel):
    token: str = Field(min_length=10, max_length=4000)


class PendingIn(BaseModel):
    pending: str = Field(min_length=10, max_length=8000)


def _email_ready(s: Settings) -> bool:
    return bool(s.signup_enabled and s.smtp_host and s.smtp_from and s.token_encryption_key)


def _google_ready(s: Settings) -> bool:
    return bool(s.signup_enabled and s.google_oauth_enabled and s.token_encryption_key)


@router.get("/options")
def options(settings: Settings = Depends(get_settings)):
    """Which of the two ways to sign up this server can offer."""
    return {"email": _email_ready(settings), "google": _google_ready(settings)}


def _mail(to: str, subject: str, body: str) -> None:
    from ..services.notify import send_email
    try:
        if not send_email(to=to, subject=subject, body=body):
            log.warning("A sign-up email could not be sent: email is not set up.")
    except Exception:  # noqa: BLE001 - never tell the requester whether the email worked
        log.exception("Could not send a sign-up email")


@router.post("")
def start(body: SignupIn, request: Request, tasks: BackgroundTasks, db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    """Nothing is saved: the details travel, encrypted, in the emailed link. The answer is the same whether or not the address already has an account."""
    if not _email_ready(settings):
        raise HTTPException(503, "Sign-up by email is not set up on this server yet.")
    email = body.email.strip().lower()
    name = " ".join(body.name.split())
    validate_password(body.password, email)
    if not _per_ip.hit(client_ip(request, settings), 10, 3600):
        raise HTTPException(429, "Too many sign-ups from this network. Try again in an hour.")
    hashed = hash_password(body.password)  # done in every case, so the time taken does not tell whether the account exists
    if not _per_email.hit(email, 3, 3600):
        return {"ok": True, "message": SENT}
    site = settings.frontend_url.rstrip("/")  # the saved address, never one taken from the request: a link in an email must not be steerable
    existing = db.scalar(select(AppUser).where(func.lower(AppUser.email) == email))
    if existing is not None and (existing.role or "").lower() != "free":
        tasks.add_task(_mail, email, f"You already have a {BRAND} account",
                       f"Someone tried to sign up with this address. You already have an account: sign in at {site}/dashboard, or use \"Forgot password\" there.\n\nIf this was not you, ignore this email.\n")
    else:
        token = crypto.seal(json.dumps({"k": "signup", "n": name, "e": email, "h": hashed, "exp": int(time.time()) + LINK_HOURS * 3600}))
        tasks.add_task(_mail, email, f"Confirm your email - {BRAND}",
                       f"Hello {name},\n\nOpen this link to finish creating your {BRAND} account:\n{site}/get-started?{urlencode({'verify': token})}\n\n"
                       "It works for 24 hours. If you did not ask for this, ignore this email: no account is made.\n")
    return {"ok": True, "message": SENT}


def _signed_in(db: Session, u: AppUser, request: Request, response: Response, settings: Settings, via: str) -> dict:
    u.last_login_at = datetime.now(timezone.utc)
    audit_log(db, u.name, "login_ok", None, ip=client_ip(request, settings), via=via)
    db.commit()
    issue_session(response, u.id, settings, u.password_hash)
    return public(u)


def _account(db: Session, u: AppUser | None, email: str, name: str, password_hash: str, via: str) -> AppUser:
    """A new self-signed-up account, or the free-audit account of the same address raised to a full one (the address has just been proven)."""
    if u is None:
        u = AppUser(email=email, name=name[:160], password_hash=password_hash, role="manager", active=True, self_signup=True)
        db.add(u)
    else:
        u.role, u.self_signup, u.password_hash, u.name = "manager", True, password_hash, name[:160]
    db.flush()
    audit_log(db, u.name, "account_signed_up", None, via=via)
    return u


@router.post("/verify")
def verify(body: VerifyIn, request: Request, response: Response, db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    """The emailed link was opened: the account is made now and signed in."""
    try:
        data = json.loads(crypto.unseal(body.token))
        if data["k"] != "signup" or data["exp"] < time.time() or not settings.signup_enabled:
            raise ValueError("expired")
        email, name, hashed = data["e"], data["n"], data["h"]
    except (RuntimeError, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(400, "This link is invalid or has expired. Sign up again.") from exc
    u = db.scalar(select(AppUser).where(func.lower(AppUser.email) == email))
    if u is not None and (u.role or "").lower() != "free":  # a used link never opens an existing account
        raise HTTPException(409, "This account is already confirmed. Sign in with your password.")
    if u is not None and not u.active:
        raise HTTPException(403, "This account is disabled.")
    return _signed_in(db, _account(db, u, email, name, hashed, "email"), request, response, settings, "email")


@router.get("/google/start")
def google_start(request: Request, response: Response, settings: Settings = Depends(get_settings)):
    """Only the name and email are asked for. A cookie ties the answer from Google to this browser."""
    if not _google_ready(settings):
        raise HTTPException(503, "Google sign-up is not set up on this server yet.")
    front = (_own_front(request) or settings.frontend_url).rstrip("/")
    nonce = secrets.token_urlsafe(24)
    state = jwt.encode({"purpose": "signup", "front": front, "nonce": nonce, "exp": int(time.time()) + 600}, settings.secret_key, algorithm="HS256")
    response.set_cookie(NONCE_COOKIE, nonce, httponly=True, samesite="lax", secure=settings.secure_cookies, max_age=600, path="/")
    params = {"client_id": settings.google_client_id, "redirect_uri": gbp._redirect_uri(), "response_type": "code", "scope": "openid email profile", "state": state, "prompt": "select_account"}
    return {"url": f"{gbp.AUTH_URL}?{urlencode(params)}"}


def google_return(code: str, state: str, error: str, settings: Settings) -> str:
    """Where the browser goes after Google (called by the shared callback): back to the app, which finishes while holding the cookie."""
    try:
        st = jwt.decode(state, settings.secret_key, algorithms=["HS256"])
        front = str(st.get("front") or settings.frontend_url).rstrip("/")
    except jwt.InvalidTokenError:
        return f"{settings.frontend_url.rstrip('/')}/get-started?auth_error=expired"
    if error or not code or not settings.token_encryption_key:
        return f"{front}/get-started?auth_error=cancelled"
    return f"{front}/get-started?{urlencode({'google': crypto.seal(json.dumps({'code': code, 'state': state}))})}"


@router.post("/google/complete")
def google_complete(body: PendingIn, request: Request, response: Response, db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    again = HTTPException(400, "This Google sign-in has expired. Start again.")
    try:
        data = json.loads(crypto.unseal(body.pending))
        code = data["code"]
        st = jwt.decode(data["state"], settings.secret_key, algorithms=["HS256"])
        nonce = request.cookies.get(NONCE_COOKIE) or ""
        if st.get("purpose") != "signup" or not secrets.compare_digest(nonce, str(st["nonce"])) or not _google_ready(settings):
            raise ValueError("not this browser")
    except (RuntimeError, ValueError, KeyError, TypeError, jwt.InvalidTokenError) as exc:
        raise again from exc
    try:
        r = httpx.post(gbp.TOKEN_URL, data={"code": code, "client_id": settings.google_client_id, "client_secret": settings.google_client_secret,
                                            "redirect_uri": gbp._redirect_uri(), "grant_type": "authorization_code"}, timeout=20)
        tok = r.json()
        if r.status_code != 200:
            raise ValueError(tok.get("error_description") or tok.get("error") or "Google sign-in failed")
        info = httpx.get(gbp.USERINFO_URL, headers={"Authorization": f"Bearer {tok['access_token']}"}, timeout=20).json()
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        log.warning("Google sign-up failed: %s", exc)
        raise again from exc
    email = str(info.get("email") or "").strip().lower()[:254]
    if not email or not info.get("email_verified"):
        raise HTTPException(400, "Google has not verified this email address.")
    u = db.scalar(select(AppUser).where(func.lower(AppUser.email) == email))
    if u is not None and not u.active:
        raise HTTPException(403, "This account is disabled.")
    if u is not None and (u.role or "").lower() != "free" and not u.self_signup:
        raise HTTPException(409, "This email belongs to a team account. Sign in with your password.")  # team accounts are never opened through Google
    if u is None or (u.role or "").lower() == "free":
        u = _account(db, u, email, str(info.get("name") or email.split("@")[0]), "!google", "google")  # "!google" matches no password
    response.delete_cookie(NONCE_COOKIE, path="/")
    return _signed_in(db, u, request, response, settings, "google")
