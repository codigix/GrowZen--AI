"""A link for the website's developer: every SEO audit finding for the project's website on a page that needs no sign-in, with a button to check again.

Signed-in side:  GET    /businesses/{id}/audit/dev-link     {enabled, url}
                 POST   /businesses/{id}/audit/dev-link     make the link (or a NEW one: the old link stops working)
                 DELETE /businesses/{id}/audit/dev-link     switch the link off
Public side:     GET    /public/dev-audit/{token}           the latest audit: issues with page, why, where to change, target; fixed / new / still open since the audit before
                 POST   /public/dev-audit/{token}/recheck   runs a fresh audit of the website (limited); the result also becomes the project's audit in the software

The key is stored on the project (like the client report link), so the link can be replaced or switched off at any time. The public page shows the website's audit only:
nothing about the project's other data, and nothing can be changed through it except starting a new audit of the project's own website."""
import hmac
import secrets
from urllib.parse import urlparse

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..config import get_settings
from ..db import get_db
from ..deps import get_business
from ..models import Audit, Business
from ..services import crawler, ratelimit
from ..services.activity import log
from ..services.durable import durable

router = APIRouter(prefix="/businesses/{business_id}/audit/dev-link", tags=["dev-audit"])
public_router = APIRouter(prefix="/public/dev-audit", tags=["public-dev-audit"])
LEVELS = {"critical": 0, "serious": 1, "warning": 2, "info": 3}
_hits = ratelimit.Hits("dev_audit_recheck")
RECHECKS, WINDOW = 12, 3600  # fresh audits per link per hour (each one runs Lighthouse and a crawl)


def _url(b: Business) -> str | None:
    return f"{get_settings().site_url}/dev-audit/{b.id}-{b.dev_key}" if b.dev_key else None


def _status(b: Business) -> dict:
    return {"enabled": bool(b.dev_key), "url": _url(b), "path": f"/dev-audit/{b.id}-{b.dev_key}" if b.dev_key else None,
            "public": not any(h in get_settings().site_url for h in ("localhost", "127.0.0.1", "192.168.", "10.", "172.16."))}


@router.get("")
def status(b: Business = Depends(get_business)):
    return _status(b)


@router.post("")
def make(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    renewed = bool(b.dev_key)
    b.dev_key = secrets.token_urlsafe(14)
    log(db, user.name, "dev_audit_link_renewed" if renewed else "dev_audit_link_created", b.id)
    db.commit()
    return _status(b)


@router.delete("")
def switch_off(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    b.dev_key = None
    log(db, user.name, "dev_audit_link_off", b.id)
    db.commit()
    return _status(b)


def _business(db: Session, token: str) -> Business:
    try:
        raw_id, key = token.split("-", 1)
        b = db.get(Business, int(raw_id))
    except ValueError:
        b, key = None, ""
    if not b or not b.dev_key or not hmac.compare_digest(b.dev_key, key):
        raise HTTPException(404, "This link is not valid, or it has been switched off.")
    return b


def _key(i: dict) -> str:
    return f"{i.get('code') or i.get('title')}|{i.get('url') or i.get('title')}"


def _issues(a: Audit, site: str) -> list[dict]:
    """The audit's issues (the mobile scan's Lighthouse ones plus every crawl issue), each with the page it is on and how to fix it."""
    r = a.result or {}
    by = (r.get("issues_by_device") or {}).get("mobile")
    raw = [*by, *(r.get("crawl_issues") or [])] if by is not None and r.get("crawl_issues") is not None else list(a.issues or [])
    parts = urlparse(site)
    origin = f"{parts.scheme}://{parts.netloc}"
    out = []
    for i in raw:
        i = dict(i)
        for k, v in crawler.GUIDE.get(i.get("code") or "", {}).items():
            i.setdefault(k, v)
        if not i.get("url") and str(i.get("title", "")).startswith("/"):
            i["url"] = origin + i["title"].split(" ", 1)[0].rstrip(":")  # audits made before the address was stored: it starts the title
        i["key"] = _key(i)
        out.append(i)
    return sorted(out, key=lambda i: LEVELS.get(i.get("level"), 9))


def _host(u: str | None) -> str:
    h = (urlparse(u if u and "//" in u else f"//{u or ''}").hostname or "").lower()
    return h[4:] if h.startswith("www.") else h


def _runs(db: Session, b: Business) -> list[Audit]:
    """The project's audits of its OWN website (the project may also have audited other sites, such as a competitor's, from the Site Audit tool)."""
    q = select(Audit).where(Audit.kind == "website", Audit.workspace_id == b.id).order_by(Audit.id.desc()).limit(60)
    me = _host(b.website)
    return [a for a in db.scalars(q) if _host(a.target) == me][:12]


@public_router.get("/{token}")
def public(token: str, db: Session = Depends(get_db)):
    b = _business(db, token)
    runs = _runs(db, b)
    done = [a for a in runs if a.status == "done"]
    running = next((a for a in runs if a.status in ("queued", "running")), None)
    site = crawler.homepage(b.website) if b.website else ""
    out = {"business": b.name, "website": site, "running": bool(running), "progress": (running.result or {}).get("progress") if running else None, "audit": None, "changes": None}
    if not done:
        return out
    a = done[0]
    now = _issues(a, site)
    r = a.result or {}
    ps = (r.get("pagespeed_devices") or {}).get("mobile") or r.get("pagespeed") or {}
    out["audit"] = {"id": a.id, "finished_at": a.finished_at, "score": (r.get("score_by_device") or {}).get("mobile", a.score), "scores": ps.get("scores") or {}, "metrics": ps.get("metrics") or {},
                    "pages": len((r.get("crawl") or {}).get("pages") or []), "onpage_score": (r.get("crawl") or {}).get("score"), "categories": r.get("categories"), "issues": now}
    if len(done) > 1:
        before = {i["key"]: i for i in _issues(done[1], site)}
        keys = {i["key"] for i in now}
        out["changes"] = {"since": done[1].finished_at, "fixed": [i for k, i in before.items() if k not in keys], "new": [i["key"] for i in now if i["key"] not in before],
                          "still_open": sum(1 for i in now if i["key"] in before), "score_before": (done[1].result or {}).get("score_by_device", {}).get("mobile", done[1].score)}
    return out


@public_router.post("/{token}/recheck", status_code=202)
def recheck(token: str, tasks: BackgroundTasks, db: Session = Depends(get_db)):
    from .website import _run  # the same run as the Site Audit: its result also becomes the project's technical and on-page audit
    b = _business(db, token)
    if not b.website:
        raise HTTPException(400, "This project has no website to audit.")
    if any(a.status in ("queued", "running") for a in _runs(db, b)):
        return {"status": "running"}  # one check at a time: the page keeps showing its progress
    if not _hits.hit(f"{b.id}", RECHECKS, WINDOW):
        raise HTTPException(429, f"The website can be checked {RECHECKS} times an hour. Try again a little later.")
    url = crawler.homepage(b.website)
    cfg = b.audit_config or {}
    pages = max(25, min(int(cfg.get("limit") or 150), 300))  # the whole site: every page the sitemap and links lead to, up to this many
    queued = Audit(kind="website", target=url, status="queued", workspace_id=b.id)
    db.add(queued)
    log(db, "Developer link", "audit_started", b.id, kinds=["technical", "onpage"])
    db.commit()
    tasks.add_task(durable(_run, queued.id, url, "mobile", pages, b.id, cfg or None, refs=[f"audit:{queued.id}"]))
    return {"status": "queued"}
