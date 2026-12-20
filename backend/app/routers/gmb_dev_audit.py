"""A link for whoever fixes the Google Business Profile: every change the GMB audit lists, with a check box to tick when it is done, and a button that checks the profile again.

Signed-in side:  GET    /businesses/{id}/gbp-audit/dev-link     {enabled, path, url, progress}
                 POST   /businesses/{id}/gbp-audit/dev-link     make the link (or a NEW one: the old link stops working)
                 DELETE /businesses/{id}/gbp-audit/dev-link     switch the link off
Public side:     GET    /public/gmb-dev-audit/{token}           the audit's changes (problem, fix, text to use) with their ticks and, after a check, whether each is really fixed
                 POST   /public/gmb-dev-audit/{token}/fix       {key, done}: tick or untick one change
                 POST   /public/gmb-dev-audit/{token}/recheck   reads the profile again and cross-checks every ticked change against it

A ticked change is only "done" by the developer's word; the re-check is what proves it: a ticked change that no longer appears in the audit is Verified,
one that still appears is marked Still open. The public page shows the audit and the ticks only, nothing else of the project."""
import hmac
import re
import secrets
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..config import get_settings
from ..db import get_db
from ..deps import get_business
from ..models import Business
from ..services import gbp_audit, ratelimit
from ..services.activity import log

router = APIRouter(prefix="/businesses/{business_id}/gbp-audit/dev-link", tags=["gmb-dev-audit"])
public_router = APIRouter(prefix="/public/gmb-dev-audit", tags=["public-gmb-dev-audit"])
_hits = ratelimit.Hits("gmb_dev_recheck")
RECHECKS, WINDOW = 20, 3600


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _slug(t: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (t or "").lower()).strip("-")[:70]


def _changes(d: dict[str, Any]) -> list[dict[str, Any]]:
    """Every change the audit lists, with a stable key (the check and the change's title) so a tick survives a new audit."""
    out = []
    for p in d.get("parameters") or []:
        for q in p.get("issues") or []:
            out.append({"key": f"{p['key']}|{_slug(q.get('title'))}", "check": p.get("label"), "title": q.get("title"), "severity": q.get("severity"), "problem": q.get("detail"),
                        "gain": p.get("gain"), "fixes": [{"what": f.get("what"), "why": f.get("why"), "example": f.get("example")} for f in (q.get("fixes") or [])]})
    out.sort(key=lambda c: 0 if c["severity"] == "bad" else 1)
    return out


def _progress(b: Business, changes: list[dict[str, Any]] | None = None) -> dict[str, int]:
    st = b.gmb_fix_state or {}
    keys = {c["key"] for c in changes} if changes is not None else set(st)
    done = [k for k in keys if (st.get(k) or {}).get("done")]
    return {"total": len(keys) if changes is not None else len(done), "done": len(done), "verified": sum(1 for k in done if (st.get(k) or {}).get("verified") is True),
            "still_open": sum(1 for k in done if (st.get(k) or {}).get("verified") is False)}


def _status(b: Business) -> dict:
    s = get_settings()
    path = f"/gmb-dev-audit/{b.id}-{b.gmb_dev_key}" if b.gmb_dev_key else None
    return {"enabled": bool(b.gmb_dev_key), "path": path, "url": f"{s.site_url}{path}" if path else None,
            "public": not any(h in s.site_url for h in ("localhost", "127.0.0.1", "192.168.", "10.", "172.16.")), "progress": _progress(b)}


@router.get("")
def status(b: Business = Depends(get_business)):
    return _status(b)


@router.post("")
def make(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    b.gmb_dev_key = secrets.token_urlsafe(14)
    log(db, user.name, "gmb_dev_link_made", b.id)
    db.commit()
    return _status(b)


@router.delete("")
def switch_off(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    b.gmb_dev_key = None
    log(db, user.name, "gmb_dev_link_off", b.id)
    db.commit()
    return _status(b)


def _business(db: Session, token: str) -> Business:
    try:
        raw_id, key = token.split("-", 1)
        b = db.get(Business, int(raw_id))
    except ValueError:
        b, key = None, ""
    if not b or not b.gmb_dev_key or not hmac.compare_digest(b.gmb_dev_key, key):
        raise HTTPException(404, "This link is not valid, or it has been switched off.")
    return b


def _view(b: Business, d: dict[str, Any]) -> dict[str, Any]:
    changes = _changes(d)
    st = b.gmb_fix_state or {}
    for c in changes:
        s = st.get(c["key"]) or {}
        c.update(done=bool(s.get("done")), done_at=s.get("done_at"), verified=s.get("verified"), checked_at=s.get("checked_at"))
    resolved = [{"key": k, "verified_at": v.get("checked_at")} for k, v in st.items() if v.get("done") and v.get("verified") is True and k not in {c["key"] for c in changes}]
    return {"business": b.name, "score": d.get("score"), "word": d.get("word"), "read_at": d.get("read_at"), "counts": d.get("counts"), "changes": changes, "resolved": resolved, "progress": _progress(b, changes)}


@public_router.get("/{token}")
def public(token: str, db: Session = Depends(get_db)):
    b = _business(db, token)
    return _view(b, gbp_audit.audit(db, b))


class FixIn(BaseModel):
    key: str = Field(min_length=3, max_length=120)
    done: bool


@public_router.post("/{token}/fix")
def tick(token: str, body: FixIn, db: Session = Depends(get_db)):
    b = _business(db, token)
    st = dict(b.gmb_fix_state or {})
    cur = dict(st.get(body.key) or {})
    cur.update(done=body.done, done_at=_now() if body.done else None, verified=None, checked_at=None)  # a new tick has not been cross-checked yet
    st[body.key] = cur
    b.gmb_fix_state = st
    log(db, "GMB developer link", "gmb_fix_done" if body.done else "gmb_fix_undone", b.id)
    db.commit()
    return {"ok": True, "progress": _progress(b)}


@public_router.post("/{token}/recheck")
def recheck(token: str, db: Session = Depends(get_db)):
    b = _business(db, token)
    if not _hits.hit(f"{b.id}", RECHECKS, WINDOW):
        raise HTTPException(429, f"The profile can be checked {RECHECKS} times an hour. Try again a little later.")
    synced = True
    try:  # bring the project's stored profile (description, services, hours, photos) up to date with Google before checking it
        from ..services import gbp
        gbp.sync_business(db, b)
    except Exception:  # noqa: BLE001 - the audit still runs on what is stored and on the public Maps read
        db.rollback()
        synced = False
    d = gbp_audit.audit(db, b, True)
    open_keys = {c["key"] for c in _changes(d)}
    st = dict(b.gmb_fix_state or {})
    for k, v in st.items():  # a ticked change that is gone from the audit is verified; one that is still there is not fixed yet
        if v.get("done"):
            st[k] = {**v, "verified": k not in open_keys, "checked_at": _now()}
    b.gmb_fix_state = st
    log(db, "GMB developer link", "gmb_dev_recheck", b.id)
    db.commit()
    return {**_view(b, d), "synced": synced}
