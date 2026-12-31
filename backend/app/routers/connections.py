"""Connect Google accounts and import the Business Profiles they manage."""
import json
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..backlinks import autostart as backlink_autostart
from ..services import approvals, audits, project_services, schedules
from ..auth import User, current_user, require_admin
from ..config import get_settings
from ..conn_access import my_connection, only_my_connections
from ..db import get_db
from ..deps import only_mine, owned_business
from ..models import AgentTask, Business, BusinessManager, GoogleConnection
from ..schemas import ImportLocationsIn
from ..serialize import row
from ..services import crypto, gbp
from ..services.activity import log

router = APIRouter(prefix="/connections", tags=["connections"])


def _conn(db: Session, connection_id: int, user: User) -> GoogleConnection:
    return my_connection(db, user, connection_id)  # 404 for another account's connection


@router.get("")
def list_connections(db: Session = Depends(get_db), user: User = Depends(current_user)):
    out = []
    for c in db.scalars(only_my_connections(select(GoogleConnection), user).order_by(GoogleConnection.email)):
        n = len(list(db.scalars(only_mine(select(Business.id), user).where(Business.connection_id == c.id))))
        sc = c.scopes or ""
        out.append(row(c) | {"businesses": n, "permissions": {"business_profile": "business.manage" in sc, "send_email": "gmail.send" in sc, "search_console": "webmasters.readonly" in sc, "analytics": "analytics.readonly" in sc, "google_ads": gbp.ADS_SCOPE in sc}})
    return out


@router.get("/google/setup")
def google_setup(_: User = Depends(current_user)):
    """The Google Cloud settings Connect Google needs (redirect URI, APIs, access form)."""
    return gbp.setup_info()


def _own_front(request: Request) -> str | None:
    """The app address this request came from, when it is one the backend trusts (the saved front-end address or an allowed origin): the computer's address can change, the browser knows where it is."""
    from urllib.parse import urlsplit
    s = get_settings()
    raw = request.headers.get("origin") or request.headers.get("referer") or ""
    p = urlsplit(raw)
    origin = f"{p.scheme}://{p.netloc}" if p.scheme and p.netloc else ""
    allowed = {x.strip().rstrip("/") for x in (s.cors_origins if isinstance(s.cors_origins, (list, tuple)) else str(s.cors_origins).split(",")) if x.strip()} | {s.frontend_url.rstrip("/")}
    return origin if origin in allowed else None


@router.get("/google/start")
def google_start(request: Request, purpose: str = "gbp", account: str = "", db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Returns the address the frontend sends the browser to. Every sign-in asks for all the permissions the app uses, so an account is connected once.
    When the signed-in user's own email already has a Google connection with the needed permission, nothing is asked of Google: the address returned is the app's own result page
    ("connected": true). Otherwise Google is opened with that email as the hint, so it signs straight in to that account. `account=other` opens the account chooser instead."""
    purpose = "gsc" if purpose == "gsc" else "gbp"
    email = (user.email or "").strip().lower() if account != "other" else ""
    front = (_own_front(request) or get_settings().frontend_url).rstrip("/")
    if email:
        mine = db.scalar(only_my_connections(select(GoogleConnection), user).where(func.lower(GoogleConnection.email) == email))
        if gbp.has_access(mine, purpose):
            dest = f"{front}/domain-overview?gsc=connected&connection={mine.id}" if purpose == "gsc" else f"{front}/connect-result?connection={mine.id}"
            return {"url": dest, "connected": True, "connection_id": mine.id, "email": mine.email}
    try:
        return {"url": gbp.auth_url(user.id, purpose, _own_front(request), login_hint=email or None), "connected": False, "email": email or None}
    except gbp.GbpError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.get("/google/callback")
def google_callback(request: Request, code: str = "", state: str = "", error: str = "", db: Session = Depends(get_db), settings=Depends(get_settings)):
    """Google redirects here after sign-in. Nothing is stored at this step: the browser is sent back to the app, which asks to finish while signed in
    (POST /google/complete). Otherwise a sign-in link made by one person and opened by another would put the second person's Google account on the first one's."""
    purpose = gbp.read_purpose(state)
    if purpose == "login":  # the free audit's "Continue with Google": a name-and-email sign-in, not a connection of a Google account
        from .free_audit import login_callback
        return login_callback(request, code, state, error, db, settings)
    if purpose == "signup":
        from .signup import google_return
        return RedirectResponse(google_return(code, state, error, settings))
    front = (gbp.read_front(state) or get_settings().frontend_url).rstrip("/")
    if error or not code:
        return RedirectResponse(f"{front}/connect-result?{urlencode({'error': (error or 'cancelled')[:200]})}")
    try:
        gbp.read_state(state)
        pending = crypto.seal(json.dumps({"code": code, "state": state}))
    except (gbp.GbpError, RuntimeError) as exc:
        return RedirectResponse(f"{front}/connect-result?{urlencode({'error': str(exc)[:200]})}")
    return RedirectResponse(f"{front}/connect-result?{urlencode({'pending': pending})}")


class CompleteIn(BaseModel):
    pending: str = Field(min_length=10, max_length=8000)


@router.post("/google/complete")
def google_complete(body: CompleteIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Stores the Google account, only for the signed-in person who started this sign-in."""
    again = "This Google sign-in has expired. Start again."
    try:
        data = json.loads(crypto.unseal(body.pending))
        code, state = data["code"], data["state"]
        actor = gbp.read_state(state)
    except (RuntimeError, ValueError, KeyError, TypeError, gbp.GbpError) as exc:
        raise HTTPException(400, again) from exc
    if str(actor) != str(user.id):
        raise HTTPException(403, "This Google sign-in was started by a different account. Start it again from your own.")
    try:
        conn = gbp.exchange_code(db, code, f"user {actor}")
    except gbp.GbpError as exc:
        raise HTTPException(400, str(exc)[:200]) from exc
    log(db, f"user {actor}", "google_connected", None, email=conn.email)
    db.commit()
    return {"connection_id": conn.id, "purpose": gbp.read_purpose(state)}


@router.get("/{connection_id}/locations")
def locations(connection_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Every business location the account owns or manages, with its live status (verification, open,
    pending edits) and, when already imported, the business it became."""
    c = _conn(db, connection_id, user)
    try:
        found = gbp.GbpClient(c).all_locations()
    except gbp.GbpError as exc:
        c.last_error = str(exc)[:500]
        db.commit()
        raise HTTPException(502, str(exc)) from exc
    c.last_error = None
    db.commit()
    linked = dict(db.execute(select(Business.gbp_location, Business.id).where(Business.gbp_location.is_not(None))).all())
    mine = set(db.scalars(only_mine(select(Business.id), user)))
    me = (user.email or "").strip().lower()
    if me and not user.sees_all:
        # Google lists the profile for an account this person signed in to, so they manage it: the project opens for them without an admin
        for l in found:
            held = linked.get(l.get("name"))
            if held and held not in mine:
                db.add(BusinessManager(business_id=held, email=me))
                log(db, user.name, "access_from_google", held, email=me, google_account=c.email, role=l.get("account_role"))
                mine.add(held)
        db.commit()
    out = []
    for l in found:
        f = gbp.location_to_fields(l)
        held = linked.get(l.get("name"))  # already added: opened by its id when this account may see it, otherwise only said to be taken (import would skip it)
        join = None if held else gbp.matching_project(db, f, user.id)
        out.append(f | {"imported": held is not None, "business_id": held if held in mine else None, "account_role": l.get("account_role"),
                        "joins": {"id": join.id, "name": join.name} if join else None})  # joins: the project it will be added to, instead of making a second one
    return out


@router.post("/{connection_id}/import")
def import_locations(connection_id: int, body: ImportLocationsIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Import the chosen locations as businesses, sync them and run the GBP audit."""
    c = _conn(db, connection_id, user)
    target = None
    if body.business_id is not None:
        target = owned_business(db, user, body.business_id)
        if len(body.locations) != 1:
            raise HTTPException(400, "Choose one Google profile for this business.")
    try:
        wanted = {l["name"]: l for l in gbp.GbpClient(c).all_locations() if l.get("name") in set(body.locations)}
    except gbp.GbpError as exc:
        raise HTTPException(502, str(exc)) from exc
    out = []
    for name in body.locations:
        loc = wanted.get(name)
        if not loc:
            continue
        taken = db.scalar(select(Business).where(Business.gbp_location == name))
        if taken and not (user.sees_all or taken.owner_id == user.id):
            continue  # already another account's project: never taken over or shown
        existed = bool(taken) or gbp.matching_project(db, gbp.location_to_fields(loc), user.id) is not None
        try:
            b = gbp.import_location(db, c, loc, user.name, owner_id=user.id, target=target)
        except gbp.GbpError as exc:
            raise HTTPException(409, str(exc)) from exc
        if "gmb" not in project_services.enabled(b):
            project_services.add(db, b, "gmb")  # onboarding a Business Profile makes it a GMB project
        db.commit()
        try:
            gbp.sync_business(db, b, gbp.FULL_HISTORY_DAYS)  # a newly linked profile starts with everything Google still holds
        except gbp.GbpError:
            pass
        audits.run(db, b, "gbp")
        schedules.create_for_plan(db, b)  # the plan's recurring jobs (reviews, posts, audits, reports) start for an imported client too
        backlink_autostart.enable(db, b)  # and so does backlink discovery (the scheduler's bot job runs it)
        log(db, user.name, "business_linked" if existed else "business_imported", b.id, location=name, email=c.email)
        db.commit()
        out.append(row(b) | {"linked_existing": existed})
    return out


@router.post("/{connection_id}/sync")
def sync_connection(connection_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    c = _conn(db, connection_id, user)
    done, failed = 0, []
    for b in db.scalars(only_mine(select(Business), user).where(Business.connection_id == c.id)):
        try:
            out = gbp.sync_business(db, b)
            log(db, user.name, "gbp_synced", b.id, **out)
            done += 1
        except gbp.GbpError as exc:
            failed.append({"business": b.name, "error": str(exc)[:200]})
    log(db, user.name, "connection_synced", None, email=c.email, done=done, failed=len(failed))
    db.commit()
    return {"synced": done, "failed": failed}


@router.delete("/{connection_id}", status_code=204)
def disconnect(connection_id: int, db: Session = Depends(get_db), user: User = Depends(require_admin)):
    c = _conn(db, connection_id, user)
    revoked = gbp.revoke(c)  # Google forgets the access too, not only this app
    c.status, c.refresh_token_enc = "revoked", None
    held = 0
    for b in db.scalars(select(Business).where(Business.connection_id == c.id)):
        for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.status == "scheduled", AgentTask.kind.in_(approvals.KINDS))):
            approvals.send_back(db, t, "The Google account was disconnected before it was sent.")
            held += 1
    log(db, user.name, "google_disconnected", None, email=c.email, revoked_at_google=revoked, held=held)
    db.commit()
