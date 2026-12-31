"""The free SEO and Google Business Profile audits on the public site, and the Google sign-in that unlocks their full report.

GET  /free-audit/allowance             what this visitor has left, and whether they are signed in
POST /free-audit/seo                   {url}      start a website audit (counts as one of the 3 free runs)
GET  /free-audit/seo/{token}           status
GET  /free-audit/seo/{token}/report    the summary; the full report once signed in with Google
GET  /free-audit/gmb/search?q=         find a business on Google Maps
POST /free-audit/gmb                   {place_id} audit a Google Business Profile (counts as one run); the summary, or the full report once signed in
GET  /free-audit/gmb/{token}           the same result again (so it can be unlocked after signing in)
GET  /auth/google/start?tool=seo|gmb   the Google address to send the browser to
Google returns to the SAME address as "Connect Google" (/connections/google/callback, already registered on the OAuth client); that route hands a sign-in over to `login_callback` below
(the signed `state` says which it is), so nothing new has to be registered in Google Cloud.

A "free" account can use nothing but these audits (auth._enforce_role). Existing team accounts keep their password sign-in: they are never opened through Google.
"""
import logging
import secrets
import time
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import User, current_user, issue_session
from ..config import Settings, get_settings
from ..db import get_db
from ..models import AppUser
from ..schemas import WebsiteAuditIn
from ..services import crawler, free_audit as fa, gbp, gmb_quick, quick_report, quick_store, report_pack as report_pack_svc, report_pay
from ..services.activity import log as audit_log
from ..services.url_safety import SSRFValidationError, resolve_and_validate
from .auth import client_ip
from .connections import _own_front
from .website import _run_quick

router = APIRouter(tags=["free-audit"])
log = logging.getLogger("seo.free_audit")
CRAWL_PAGES = 15  # a free audit reads the first 15 pages (the signed-in tool reads 25)


def _visitor(request: Request, settings: Settings) -> dict:
    return fa.read_cookie(request.cookies.get(fa.COOKIE), settings.secret_key)


def _maybe_user(request: Request, db: Session, settings: Settings) -> User | None:
    try:
        return current_user(request, db, settings)
    except HTTPException:
        return None


def _save(response: Response, state: dict, settings: Settings) -> None:
    fa.write_cookie(response, state, settings.secret_key, settings.secure_cookies)


def _tool(tool: str) -> str:
    if tool not in fa.TOOLS:
        raise HTTPException(404, "Unknown audit.")
    return tool


def _paid(request: Request, settings: Settings, user: User | None, tool: str, token: str) -> bool:
    """The full report (every finding and fix) leaves the server only for a report that was paid for, signed in or not (services/report_pay.py)."""
    return report_pay.is_paid(fa.owner_key(_visitor(request, settings), user), tool, token)


def _find(token: str, state: dict, user: User | None):
    """The audit with this token, for the signed-in account or the anonymous visitor who ran it (so a visitor who signs in keeps the audit they just ran)."""
    keys = ([f"u{user.id}"] if user is not None else []) + [f"v{state['v']}"]
    for k in keys:
        a = quick_store.get(k, token)
        if a is not None:
            return a
    return None


@router.get("/free-audit/allowance")
def allowance(request: Request, response: Response, db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    state, user = _visitor(request, settings), _maybe_user(request, db, settings)
    _save(response, state, settings)
    return fa.allowance(state, user, client_ip(request, settings)) | {"name": user.name if user else None}


@router.post("/free-audit/seo", status_code=202)
def start_seo(body: WebsiteAuditIn, request: Request, response: Response, tasks: BackgroundTasks, db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    state, user = _visitor(request, settings), _maybe_user(request, db, settings)
    url = crawler.homepage(str(body.url))
    try:
        resolve_and_validate(url)  # a private or internal address is refused here, before it costs a free run
    except SSRFValidationError as exc:
        raise HTTPException(400, str(exc)) from exc
    why = fa.spend(state, user, client_ip(request, settings), "seo")
    if why:
        raise HTTPException(429, why)
    from ..models import Audit
    audit = Audit(kind="website", target=url, status="queued")  # never added to the database
    owner = fa.owner_key(state, user)
    token = quick_store.put(owner, audit)
    tasks.add_task(_run_quick, token, owner, url, CRAWL_PAGES)
    _save(response, state, settings)
    return {"id": token, "status": "queued", "url": url}


@router.get("/free-audit/seo/{token}")
def seo_status(token: str, request: Request, db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    a = _find(token, _visitor(request, settings), _maybe_user(request, db, settings))
    if a is None:
        raise HTTPException(404, "This audit has expired. Run it again.")
    return {"id": token, "status": a.status, "target": a.target, "score": a.score, "error": a.error}


@router.get("/free-audit/seo/{token}/report")
def seo_report(token: str, request: Request, db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    user = _maybe_user(request, db, settings)
    a = _find(token, _visitor(request, settings), user)
    if a is None:
        raise HTTPException(404, "This audit has expired. Run it again.")
    if a.status != "done":
        raise HTTPException(404, "Audit not finished")
    full = {**quick_report.build(db, a, False), "id": token}
    return full if _paid(request, settings, user, "seo", token) else fa.trim_seo(full)


@router.get("/free-audit/gmb/search")
def gmb_search(request: Request, q: str = Query(min_length=3, max_length=160), settings: Settings = Depends(get_settings)):
    if not fa.search_allowed(client_ip(request, settings)):
        raise HTTPException(429, "Too many searches. Wait a little and try again.")
    try:
        return {"results": gmb_quick.search(q)}
    except gmb_quick.QuickError as exc:
        raise HTTPException(502, str(exc)) from exc


class GmbIn(BaseModel):
    place_id: str = Field(min_length=5, max_length=200)


@router.post("/free-audit/gmb")
def gmb_audit(body: GmbIn, request: Request, response: Response, db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    state, user = _visitor(request, settings), _maybe_user(request, db, settings)
    why = fa.spend(state, user, client_ip(request, settings), "gmb")
    if why:
        raise HTTPException(429, why)
    try:
        full = gmb_quick.audit(body.place_id)  # public data only: a free visitor owns no connected profile
    except gmb_quick.QuickError as exc:
        raise HTTPException(502, str(exc)) from exc
    token = quick_store.put(fa.owner_key(state, user), full)
    _save(response, state, settings)
    return {"id": token, **(full if _paid(request, settings, user, "gmb", token) else fa.trim_gmb(full))}


@router.get("/free-audit/gmb/{token}")
def gmb_again(token: str, request: Request, db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    user = _maybe_user(request, db, settings)
    full = _find(token, _visitor(request, settings), user)
    if not isinstance(full, dict):
        raise HTTPException(404, "This audit has expired. Run it again.")
    return {"id": token, **(full if _paid(request, settings, user, "gmb", token) else fa.trim_gmb(full))}


# ── Google sign-in for the free account ─────────────────────────────────────

def _login_redirect_uri(settings: Settings) -> str:
    return gbp._redirect_uri()  # the address already registered for Connect Google


@router.get("/auth/google/start")
def google_start(request: Request, tool: str = "seo", settings: Settings = Depends(get_settings)):
    """The Google address to send the browser to. Only the name and email are asked for: nothing of the person's Google data is read."""
    if not settings.google_oauth_enabled:
        raise HTTPException(503, "Google sign-in is not set up on this server yet.")
    front = (_own_front(request) or settings.frontend_url).rstrip("/")
    state = jwt.encode({"purpose": "login", "tool": _tool(tool), "front": front, "nonce": secrets.token_urlsafe(8), "exp": int(time.time()) + 600}, settings.secret_key, algorithm="HS256")
    params = {"client_id": settings.google_client_id, "redirect_uri": _login_redirect_uri(settings), "response_type": "code", "scope": "openid email profile", "state": state, "prompt": "select_account"}
    return {"url": f"{gbp.AUTH_URL}?{urlencode(params)}"}


def login_callback(request: Request, code: str, state: str, error: str, db: Session, settings: Settings):
    """Google returned from the free-audit sign-in: make or open the free account and send the browser back to the audit."""
    try:
        st = jwt.decode(state, settings.secret_key, algorithms=["HS256"])
        if st.get("purpose") != "login":
            raise jwt.InvalidTokenError("wrong purpose")
    except jwt.InvalidTokenError:
        return RedirectResponse(f"{settings.frontend_url.rstrip('/')}/free-audit/seo?auth_error=expired")
    front, tool = str(st.get("front") or settings.frontend_url).rstrip("/"), _tool(str(st.get("tool") or "seo"))
    back = f"{front}/free-audit/{tool}"
    if error or not code:
        return RedirectResponse(f"{back}?auth_error=cancelled")
    try:
        r = httpx.post(gbp.TOKEN_URL, data={"code": code, "client_id": settings.google_client_id, "client_secret": settings.google_client_secret,
                                            "redirect_uri": _login_redirect_uri(settings), "grant_type": "authorization_code"}, timeout=20)
        tok = r.json()
        if r.status_code != 200:
            raise ValueError(tok.get("error_description") or tok.get("error") or "Google sign-in failed")
        info = httpx.get(gbp.USERINFO_URL, headers={"Authorization": f"Bearer {tok['access_token']}"}, timeout=20).json()
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        log.warning("Google sign-in failed: %s", exc)
        return RedirectResponse(f"{back}?auth_error=failed")
    email = str(info.get("email") or "").strip().lower()[:254]
    if not email or not info.get("email_verified"):
        return RedirectResponse(f"{back}?auth_error=unverified")
    u = db.scalar(select(AppUser).where(func.lower(AppUser.email) == email))
    if u is not None and (u.role or "").lower() != "free":
        return RedirectResponse(f"{back}?auth_error=team")  # a team account signs in with its password, never through Google
    if u is not None and not u.active:
        return RedirectResponse(f"{back}?auth_error=disabled")
    if u is None:
        u = AppUser(email=email, name=str(info.get("name") or email.split("@")[0])[:160], password_hash="!google", role="free", active=True)  # "!google" matches no password
        db.add(u)
        db.flush()
        audit_log(db, u.name, "free_account_created", None, via="google")
    from datetime import datetime, timezone
    u.last_login_at = datetime.now(timezone.utc)
    audit_log(db, u.name, "login_ok", None, ip=client_ip(request, settings), via="google")
    db.commit()
    fa.carry_over(u.id, _visitor(request, settings))  # the audits made before signing in count towards the account's 3
    resp = RedirectResponse(f"{back}?signed_in=1")
    issue_session(resp, u.id, settings, u.password_hash)
    return resp


# ── The complete report (Rs 99): the sections and the 3 month plan, shown as counts only until paid (services/report_pack.py, services/report_pay.py) ──
@router.get("/free-audit/{tool}/{token}/pack")
def report_pack(tool: str, token: str, request: Request, db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    if tool not in fa.TOOLS:
        raise HTTPException(404, "Unknown tool")
    state, user = _visitor(request, settings), _maybe_user(request, db, settings)
    found = _find(token, state, user)
    if found is None:
        raise HTTPException(404, "This audit has expired. Run it again.")
    if tool == "seo":
        if getattr(found, "status", None) != "done":
            raise HTTPException(404, "Audit not finished")
        full = quick_report.build(db, found, False)
    else:
        if not isinstance(found, dict):
            raise HTTPException(404, "This audit has expired. Run it again.")
        full = found
    pack = report_pack_svc.build(tool, full)
    paid = report_pay.is_paid(fa.owner_key(state, user), tool, token)
    return {"price": report_pay.price(), "currency": "INR", "payments_on": report_pay.enabled(), "paid": paid, "teaser": report_pack_svc.teaser(pack), **({"pack": pack} if paid else {})}


@router.post("/free-audit/{tool}/{token}/pay")
def report_pay_start(tool: str, token: str):
    raise HTTPException(503, "Payments are not switched on yet. Please check back soon.")
