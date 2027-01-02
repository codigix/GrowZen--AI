"""Backlink Checker API.

GET    /businesses/{id}/backlink-check              saved checks, summary, and whether Moz is configured
GET    /businesses/{id}/backlink-check/candidates   pages our own crawler found linking to the project (to check them live)
POST   /businesses/{id}/backlink-check              {target?, sources:[page urls]}  check up to 25 pages now (live) and save the result
DELETE /businesses/{id}/backlink-check/{check_id}
"""
import threading
from datetime import datetime, timedelta, timezone
import re
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..config import get_settings
from ..db import get_db
from ..deps import get_business
from ..models import BacklinkCheck, Business
from ..services import apify_metrics as am
from ..services import backlink_checker as bc
from ..services import growth_plan as plan
from ..services.activity import log

router = APIRouter(prefix="/businesses/{business_id}/backlink-check", tags=["backlink-check"])
_limit = plan.RateLimit(12, name="backlink_check")


def _own_target(b: Business) -> str:
    return (b.website or "").strip()


def _spam_report(d: dict[str, Any], site: dict[str, Any] | None) -> dict[str, Any]:
    """Our own spam report from facts we read, not a score: each flag is something real about this page or site."""
    flags = []
    if site and site.get("sitewide"):
        flags.append(f"Sitewide link: {site['links']} links from {site['pages']} pages of this site")
    if d.get("page_noindex"):
        flags.append("Page is noindex")
    if d.get("follow") in ("nofollow", "sponsored", "ugc"):
        flags.append(f"Link is {d['follow']}")
    if d.get("state") == "page_error":
        flags.append("Page does not open")
    for l in (d.get("links") or [])[:1]:
        if l.get("placement") in ("footer", "sidebar"):
            flags.append(f"Link sits in the {l['placement']}")
    serious = any(f.startswith(("Sitewide", "Page is noindex", "Page does not")) for f in flags)
    return {"level": "risky" if serious else ("check" if flags else "clean"), "flags": flags, "count": len(flags)}


def _score_rows(rows: list[dict[str, Any]]) -> str | None:
    """DataForSEO's DA-like, PA-like and spam numbers, asked for only when a check runs (it bills per request) and stored with the check. Returns a note when it could not be read."""
    from urllib.parse import urlsplit

    from ..backlinks import pitch
    if not bc.dfs_configured():
        return None
    live = [r for r in rows if r.get("source_url") and (r.get("moz") or {}).get("da") is None]  # a page that would not open still has a site rating; Moz's own figures are not paid for twice
    doms = list(dict.fromkeys(pitch._registrable(urlsplit(r["source_url"]).hostname or "") for r in live))
    try:
        got = bc.dfs_scores([d for d in doms if d], [r["source_url"] for r in live][:60])
    except Exception as exc:  # noqa: BLE001
        return str(exc) if isinstance(exc, bc.CheckError) else "DataForSEO could not be reached."
    for r in live:
        d_, p_ = got.get(pitch._registrable(urlsplit(r["source_url"]).hostname or "")) or {}, got.get(r["source_url"]) or {}
        r["scores"] = {"da": d_.get("rank"), "pa": p_.get("rank"), "spam": d_.get("spam"), "source": "DataForSEO"}
    return None


def _no_figures(d: dict[str, Any]) -> bool:
    """True when a saved check has neither Moz's nor DataForSEO's figures."""
    sc = d.get("scores") or {}
    return (d.get("moz") or {}).get("da") is None and sc.get("da") is None and sc.get("spam") is None


def _site_of(url: str) -> str:
    from urllib.parse import urlsplit

    from ..backlinks import pitch
    return pitch._registrable(urlsplit(url or "").hostname or "")


def _reuse_site_figures(db: Session, b: Business, rows: list[dict[str, Any]]) -> int:
    """For a page no service could answer, take the site-level DA and spam already known for the same site (from this project's other saved checks, or the sites list).
    All pages of one site share them; the page's own PA is not known this way, so it stays empty. Nothing is asked of any service."""
    from ..backlinks.models import BiDomainMetric
    need = [r for r in rows if _no_figures(r)]
    if not need:
        return 0
    known: dict[str, dict[str, Any]] = {}
    for x in db.scalars(select(BacklinkCheck).where(BacklinkCheck.business_id == b.id).limit(2000)):
        d = x.data or {}
        sc, mz = d.get("scores") or {}, d.get("moz") or {}
        da, spam, src = (mz.get("da"), mz.get("spam"), "Moz") if mz.get("da") is not None else (sc.get("da"), sc.get("spam"), sc.get("source") or "DataForSEO")
        if da is not None or spam is not None:
            known.setdefault(_site_of(x.source_url), {"da": da, "spam": spam, "source": src})
    sites = {_site_of(r["source_url"]) for r in need}
    for m in db.scalars(select(BiDomainMetric).where(BiDomainMetric.domain.in_([s for s in sites if s]))):
        if (m.da is not None or m.spam_score is not None) and m.domain not in known:
            known[m.domain] = {"da": m.da, "spam": m.spam_score, "source": "Moz" if m.source == "moz" else "DataForSEO"}
    n = 0
    for r in need:
        k = known.get(_site_of(r["source_url"]))
        if k:
            r["scores"] = {"da": k["da"], "pa": None, "spam": k["spam"], "source": k["source"], "site_level": True}
            n += 1
    return n


def _crawler_life(db: Session, rows: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """What our own crawler knows about each linking page: when it first and last saw a link to a tracked site there, and how many are live now."""
    from sqlalchemy import case, func

    from ..backlinks.lifecycle import LIVE_STATES
    from ..backlinks.models import Backlink, BiPage
    urls = {r.get("source_url") for r in rows if r.get("source_url")}
    variants = urls | {u.rstrip("/") for u in urls} | {u.rstrip("/") + "/" for u in urls}
    if not variants:
        return {}
    try:
        got = db.execute(select(BiPage.normalized_url, func.min(Backlink.first_seen_at), func.max(Backlink.last_seen_at), func.count(Backlink.id),
                                func.sum(case((Backlink.current_status.in_(LIVE_STATES), 1), else_=0)))
                         .join(Backlink, Backlink.source_page_id == BiPage.id).where(BiPage.normalized_url.in_(variants)).group_by(BiPage.normalized_url)).all()
    except Exception:  # noqa: BLE001
        db.rollback()
        return {}
    return {u: {"first_seen": a.isoformat() if a else None, "last_seen": b.isoformat() if b else None, "links": n, "live": int(live or 0)} for u, a, b, n, live in got}


def _with_site(db: Session, rows: list[dict[str, Any]], b: Business | None = None, own: dict[str, int] | None = None) -> list[dict[str, Any]]:
    from urllib.parse import urlsplit

    from ..backlinks import hub, pitch
    from ..services import parallel_db  # noqa: PLC0415
    dom_map = {id(r): pitch._registrable(urlsplit(r.get("source_url") or "").hostname or "") for r in rows}
    doms = [d for d in dict.fromkeys(dom_map.values()) if d]
    def _safe_signals(s2):
        try:
            return hub.crawler_signals(s2, doms)
        except Exception:  # noqa: BLE001
            s2.rollback()
            return {}
    sig, life = parallel_db.read([parallel_db.call(_safe_signals), parallel_db.call(lambda s2: _crawler_life(s2, rows))])
    ranks = bc.opr_ranks(doms)
    own = own if own is not None else (_own_counts(db, b) if b is not None else {})
    for r in rows:
        dom = dom_map[id(r)]
        site = sig.get(dom)
        r["site"] = site
        u = r.get("source_url") or ""
        r["crawler"] = life.get(u) or life.get(u.rstrip("/")) or life.get(u.rstrip("/") + "/")
        r["domain_rank"] = (ranks.get(dom) or {}).get("rank")
        r["spam_report"] = _spam_report(r, site)
        r["own_links"] = own.get(u) or own.get(u.rstrip("/")) or own.get(u.rstrip("/") + "/") or 0
    return rows


def _when(v: str | None) -> datetime | None:
    try:
        x = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        return x if x.tzinfo else x.replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        return None


EXPIRY_DEFAULT = 30  # listing sites (classifieds, directories, paste sites) delete a post after about a month


def _life(d: dict[str, Any], lost: bool) -> dict[str, Any]:
    """How long the link lived, from the checks on file: first seen working, then first seen gone. A link that vanishes after about a month on a site that deletes old posts has EXPIRED:
    it was not removed against you, it ran out, and the fix is to post it again. The person can also say a site expires its links (data.expires_days)."""
    hist = d.get("history") or []
    start = _when(d.get("reposted_at")) or next((_when(h.get("at")) for h in hist if h.get("state") == "working"), None)
    gone = None
    seen = False
    for h in hist:
        if h.get("state") == "working":
            seen, gone = True, None
        elif seen and gone is None:
            gone = _when(h.get("at"))
    days = (gone - start).days if (start and gone and gone >= start) else None
    limit = d.get("expires_days")
    expired = bool(lost and (limit or (days is not None and 20 <= days <= 45)))
    out: dict[str, Any] = {"lifespan_days": days, "expired": expired}
    if limit and start and not lost and d.get("state") == "working":
        out["expires_on"] = (start + timedelta(days=int(limit))).date().isoformat()
        out["days_left"] = (start + timedelta(days=int(limit)) - datetime.now(timezone.utc)).days
    return out


def _out(r: BacklinkCheck) -> dict[str, Any]:
    d = dict(r.data or {})
    lost = bool(r.was_working and r.state != "working")
    d.update(id=r.id, target=r.target, state=r.state, checks=r.checks, was_working=r.was_working, lost=lost,
             checked_at=d.get("checked_at") or (r.updated_at.isoformat() if r.updated_at else None))
    d.update(_life({**d, "state": r.state}, lost))
    return d


@router.get("")
def list_checks(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    from ..backlinks.urls import is_noise_page, is_referral_only  # noqa: PLC0415
    from ..services import parallel_db  # noqa: PLC0415
    biz_id = b.id
    checks_q = select(BacklinkCheck).where(BacklinkCheck.business_id == biz_id).order_by(BacklinkCheck.updated_at.desc(), BacklinkCheck.id.desc()).limit(3000)
    own_all, checks_raw = parallel_db.read([parallel_db.call(lambda s2: _own_counts(s2, business_id=biz_id)), (checks_q, "scalars")])
    saved = [_out(r) for r in checks_raw]
    rows = [r for r in saved if not is_noise_page(r.get("source_url")) and not is_referral_only(r.get("source_url"))]
    rows = _with_site(db, b=b, own=own_all, rows=rows)
    missing = sum(1 for r in rows if _needs_figures(r))
    checked_pages = {r.get("source_url") for r in rows}
    covered = sum(n for u, n in own_all.items() if u in checked_pages or u.rstrip("/") in checked_pages or u.rstrip("/") + "/" in checked_pages)
    coverage = {"backlinks_total": sum(own_all.values()), "backlinks_checked": covered, "pages_total": len(own_all), "pages_checked": sum(1 for u in own_all if u in checked_pages or u.rstrip("/") in checked_pages or u.rstrip("/") + "/" in checked_pages)}
    return {"rows": rows, "missing_scores": missing if (bc.dfs_configured() or bc.moz_configured() or am.configured()) else 0, "apify": am.configured(), "summary": bc.summarise(rows), "moz": bc.moz_configured(), "opr": bc.opr_configured(), "dfs": bc.dfs_configured(), "google": bc.google_configured(), "default_target": _own_target(b), "limit": bc.MAX_SOURCES, "coverage": coverage}


def _needs_figures(d: dict[str, Any]) -> bool:
    """Whether a saved check still needs its figures: Moz's own when Moz can answer (so DataForSEO's stand-ins are replaced), any figures otherwise."""
    return (d.get("moz") or {}).get("da") is None if bc.moz_available() and not am.configured() else _no_figures(d)


def _moz_pick(got: dict[str, dict[str, Any]], home: str) -> dict[str, Any] | None:
    bare = home.removeprefix("https://").removeprefix("http://").removeprefix("www.").rstrip("/")
    return got.get(home) or got.get(bare) or got.get(bare + "/") or next((v for k, v in got.items() if k.lower().removeprefix("https://").removeprefix("www.").rstrip("/") == bare), None)


APIFY_SITES_PER_PRESS = 20  # Apify bills per run: a press looks up at most this many linking sites, each once
_JOBS: dict[int, dict[str, Any]] = {}  # per project: the figures lookup running in the background (or the last one that ran)


def _job_view(j: dict[str, Any] | None) -> dict[str, Any]:
    j = j or {}
    return {"running": bool(j.get("running")), "sites": j.get("sites", 0), "done": j.get("done", 0), "filled": j.get("filled", 0), "left": j.get("left", 0), "failed": list(j.get("failed", [])), "error": j.get("error")}


def _fill_from_apify(b: Business, db: Session, user: User) -> dict[str, Any]:
    """DA, home-page PA and spam from Apify, one lookup per linking SITE (every page of a site shares the figures). Returns at once; each site's figures are saved the
    moment its run ends, and the page polls GET /scores/status and reloads."""
    cur = _JOBS.get(b.id)
    if cur and cur.get("running"):
        return {"started": False, **_job_view(cur)}
    if not _limit.hit(user.id):
        raise HTTPException(429, "Too many requests: try again in a while.")
    found = [r for r in db.scalars(select(BacklinkCheck).where(BacklinkCheck.business_id == b.id).order_by(BacklinkCheck.updated_at.desc(), BacklinkCheck.id.desc())) if _no_figures(r.data or {})]
    sites = list(dict.fromkeys(s for s in (_site_of(r.source_url) for r in found) if s))
    todo = sites[:APIFY_SITES_PER_PRESS]
    job = {"running": bool(todo), "sites": len(todo), "done": 0, "filled": 0, "left": sum(1 for r in found if _site_of(r.source_url) not in todo), "failed": [], "error": None}
    _JOBS[b.id] = job
    if not todo:
        return {"started": False, **_job_view(job)}
    biz_id = b.id

    def save(r: dict[str, Any]) -> None:
        from ..db import SessionLocal
        job["done"] += 1
        sc = r.get("scores")
        if not sc:
            job["failed"].append(f"{r.get('domain')}: {r.get('error') or 'no figures'}")
            return
        s2 = SessionLocal()
        try:
            for row in s2.scalars(select(BacklinkCheck).where(BacklinkCheck.business_id == biz_id)):
                if _site_of(row.source_url) == r["domain"] and _no_figures(row.data or {}):
                    row.data = {**(row.data or {}), "scores": sc}
                    job["filled"] += 1
            from ..backlinks.models import BiDomainMetric  # the Referring domains page reads the same figures: one paid lookup serves both
            m = s2.scalar(select(BiDomainMetric).where(BiDomainMetric.domain == r["domain"])) or BiDomainMetric(domain=r["domain"])
            m.da, m.pa, m.spam_score, m.fetched_at, m.source = sc["da"], sc.get("pa"), sc.get("spam"), datetime.now(timezone.utc), "apify"
            s2.add(m)
            s2.commit()
        except Exception:  # noqa: BLE001
            s2.rollback()
            job["failed"].append(f"{r.get('domain')}: could not be saved")
        finally:
            s2.close()

    def run() -> None:
        try:
            am.check(todo, on_result=save)
        except Exception as exc:  # noqa: BLE001 - shown on the page
            job["error"] = str(exc)[:300]
        finally:
            job["running"] = False
    from ..services.durable import spawn  # noqa: PLC0415
    spawn(run, name=f"apify-scores-{biz_id}")
    return {"started": True, **_job_view(job)}


@router.get("/scores/status")
def scores_status(b: Business = Depends(get_business)):
    return _job_view(_JOBS.get(b.id))


@router.post("/scores")
def fill_scores(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Get DA, PA and spam for saved checks that lack them (up to 100 at a time, newest first). Moz first, one lookup per linking SITE (all its pages share the site's DA and spam),
    which also replaces figures DataForSEO supplied while Moz had no quota. DataForSEO fills in only what Moz cannot answer. Nothing is spent unless this is pressed."""
    if am.configured():
        return _fill_from_apify(b, db, user)
    if not bc.dfs_configured() and not bc.moz_configured():
        raise HTTPException(422, "No data service is set up: add MOZ_ACCESS_ID and MOZ_SECRET_KEY, or DATAFORSEO_AUTH, to the backend settings.")
    if not _limit.hit(user.id):
        raise HTTPException(429, "Too many requests: try again in a while.")
    found = [r for r in db.scalars(select(BacklinkCheck).where(BacklinkCheck.business_id == b.id).order_by(BacklinkCheck.updated_at.desc(), BacklinkCheck.id.desc())) if _needs_figures(r.data or {})]
    batch, left = found[:100], max(0, len(found) - 100)
    dicts = [dict(r.data or {}, source_url=r.source_url) for r in batch]
    note = None
    if bc.moz_configured() and dicts:
        homes = list(dict.fromkeys(f"https://{_site_of(d['source_url'])}/" for d in dicts if _site_of(d["source_url"])))
        site_moz: dict[str, dict[str, Any]] = {}
        try:
            for i in range(0, len(homes), 50):
                got = bc.moz_metrics(homes[i:i + 50])
                for h in homes[i:i + 50]:
                    m = _moz_pick(got, h)
                    if m and (m.get("da") is not None or m.get("spam") is not None):
                        site_moz[h] = m
        except bc.CheckError as exc:
            note = str(exc)  # Moz cannot answer now: DataForSEO fills in below
        for d in dicts:
            m = site_moz.get(f"https://{_site_of(d['source_url'])}/")
            if m:
                d["moz"] = {"da": m.get("da"), "pa": None, "spam": m.get("spam"), "ref_domains": m.get("ref_domains"), "site_level": True}  # the page's own PA is not known from a site lookup
    rest = [d for d in dicts if (d.get("moz") or {}).get("da") is None and _no_figures(d)]
    if rest and bc.dfs_configured():
        n = _score_rows(rest)
        if n:
            note = " ".join(x for x in (note, n) if x)
    _reuse_site_figures(db, b, [d for d in dicts if (d.get("moz") or {}).get("da") is None])
    filled = 0
    for r, d in zip(batch, dicts):
        if not _needs_figures(d) or not _no_figures(d):
            r.data = {**(r.data or {}), **({"moz": d["moz"]} if (d.get("moz") or {}).get("da") is not None else {}), **({"scores": d["scores"]} if d.get("scores") else {})}
            if not _no_figures(d):
                filled += 1
    db.commit()
    return {"filled": filled, "tried": len(batch), "left": left, "note": note}


@router.get("/candidates")
def candidates(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Linking pages found by the software's own crawler for the project's website (the ones not checked yet first)."""
    from ..backlinks.lifecycle import LIVE_STATES
    from ..backlinks.models import Backlink, BiDomain, BiPage, BiTrackedTarget
    from ..services import growth_content
    mine = db.scalar(select(BiTrackedTarget.domain).where(BiTrackedTarget.business_id == b.id, BiTrackedTarget.is_competitor.is_(False)).order_by(BiTrackedTarget.id))
    if not mine:
        return {"urls": [], "note": "The website is not tracked in Backlink Intelligence yet."}
    try:
        growth_content.bounded(db, 15)  # the link graph is large: a slow read must not hang the page
        rows = db.execute(select(BiPage.normalized_url).join(Backlink, Backlink.source_page_id == BiPage.id).join(BiDomain, BiDomain.id == Backlink.target_domain_id)
                          .where(BiDomain.registrable_domain == mine, Backlink.current_status.in_(LIVE_STATES)).group_by(BiPage.normalized_url).limit(ALL_CAP)).all()
    except Exception:  # noqa: BLE001
        db.rollback()
        return {"urls": [], "note": "The link data could not be read right now."}
    done = {r.source_url for r in db.scalars(select(BacklinkCheck).where(BacklinkCheck.business_id == b.id))}
    urls = sorted((u for (u,) in rows), key=lambda u: u in done)[: bc.MAX_SOURCES * 2]
    return {"urls": urls, "total_found": len(rows), "note": None if urls else "Our crawler has not found links to your website yet."}


# ---------------------------------------------------------------------------------------------------------------------- the check feeds the Backlink Audit
_TARGET_STATUS: dict[str, tuple[float, int | None]] = {}  # a page of yours -> (when it was asked, its HTTP status): each page is opened once an hour


def _norm_link(u: str) -> str:
    return re.sub(r"#.*$", "", (u or "").strip()).rstrip("/").lower().replace("://www.", "://")


def _target_status(url: str) -> int | None:
    import time
    hit = _TARGET_STATUS.get(url)
    if hit and time.monotonic() - hit[0] < 3600:
        return hit[1]
    try:
        status = bc._fetch(url)[0]
    except Exception:  # noqa: BLE001 - an unreachable check says nothing about the page
        status = None
    _TARGET_STATUS[url] = (time.monotonic(), status)
    return status


def _own_counts(db: Session, b: Business | None = None, *, business_id: int | None = None) -> dict[str, int]:
    """The live backlinks to this project's website that each linking page carries, by page address: the 414 links of the audit, spread over their pages."""
    from ..backlinks import hub
    from ..backlinks.lifecycle import LIVE_STATES
    from ..backlinks.models import Backlink, BiDomain, BiPage
    biz_id = business_id if business_id is not None else b.id
    mine = hub.own_domain(db, biz_id)
    if not mine:
        return {}
    try:
        rows = db.execute(select(BiPage.normalized_url, func.count(Backlink.id)).join(Backlink, Backlink.source_page_id == BiPage.id).join(BiDomain, BiDomain.id == Backlink.target_domain_id)
                          .where(BiDomain.registrable_domain == mine, Backlink.current_status.in_(LIVE_STATES)).group_by(BiPage.normalized_url)).all()
    except Exception:  # noqa: BLE001
        db.rollback()
        return {}
    from ..backlinks.urls import is_noise_page, is_referral_only  # noqa: PLC0415
    return {u: int(n) for u, n in rows if not is_noise_page(u) and not is_referral_only(u)}


def _apply_to_audit(db: Session, b: Business, rows: list[dict[str, Any]]) -> dict[str, int]:
    """Give each backlink of the audit what the live check just saw on its page, through the same lifecycle the crawler uses: a link found is verified (anchor, follow type and
    whether the page it points to still loads are refreshed); a page that opens without the link moves it to "lost, pending" and to "lost" when the next check agrees; a page that
    is gone (404 or 410) counts as the link gone; any other failure changes nothing. A page that could not be confirmed is left alone."""
    from ..backlinks import audit, hub
    from ..backlinks.lifecycle import FetchEvidence, LinkEvidence, apply_crawl_observation
    from ..backlinks.models import Backlink, BiDomain, BiPage
    from ..db import utcnow
    out = {"backlinks": 0, "verified": 0, "lost_pending": 0, "lost": 0, "broken_target": 0, "unchanged": 0, "unmatched": 0}
    mine = hub.own_domain(db, b.id)
    by_url = {r["source_url"]: r for r in rows if r.get("source_url")}
    if not mine or not by_url:
        return out
    variants: set[str] = set()
    for u in by_url:
        variants |= {u, u.rstrip("/"), u.rstrip("/") + "/"}
    pages = {p.id: p.normalized_url for p in db.scalars(select(BiPage).where(BiPage.normalized_url.in_(variants)))}
    if not pages:
        return out
    links = list(db.scalars(select(Backlink).join(BiDomain, BiDomain.id == Backlink.target_domain_id).where(Backlink.source_page_id.in_(list(pages)), BiDomain.registrable_domain == mine)))
    now = utcnow()
    for bl in links:
        url = pages[bl.source_page_id]
        r = by_url.get(url) or by_url.get(url.rstrip("/")) or by_url.get(url.rstrip("/") + "/")
        if r is None:
            continue
        st = r.get("state")
        if st == "working":
            hit = next((x for x in (r.get("links") or []) if _norm_link(x.get("href")) == _norm_link(bl.target_url)), None)
            if hit is None:
                out["unmatched"] += 1
                continue
            ev = FetchEvidence(source_http_status=r.get("http_status") or 200, target_http_status=_target_status(hit["href"]),
                               link=LinkEvidence(anchor_text=hit.get("anchor"), rel_attributes=list(hit.get("rel") or []), placement=hit.get("placement"), link_type=(str(hit.get("type") or "").lower() or None)))
        elif st == "link_missing":
            ev = FetchEvidence(source_http_status=r.get("http_status") or 200, link=None)
        elif st == "page_error":
            ev = FetchEvidence(source_http_status=r.get("http_status"), link=None, error_code=(r.get("error") or "")[:60] or None)
        else:
            out["unchanged"] += 1
            continue
        before = bl.current_status
        apply_crawl_observation(db, bl, ev, now)
        out["backlinks"] += 1
        if bl.current_status == "LOST_PENDING":
            out["lost_pending"] += 1
        elif bl.current_status == "LOST_CONFIRMED":
            out["lost"] += 1
        elif bl.current_status == "BROKEN_TARGET":
            out["broken_target"] += 1
        elif ev.link is not None:
            out["verified"] += 1
        else:
            out["unchanged"] += 1
    db.flush()
    audit.drop_health(b.id)
    return out


def _safe_apply(db: Session, b: Business, rows: list[dict[str, Any]]) -> dict[str, int] | None:
    """The audit update must never make a check fail: a problem is left for the next check."""
    try:
        return _apply_to_audit(db, b, rows)
    except Exception:  # noqa: BLE001
        db.rollback()
        return None


def _persist(db: Session, b: Business, rows: list[dict[str, Any]], tgt: dict[str, Any]) -> list[dict[str, Any]]:
    """Save a batch of checked pages (one row per page and target) with the history of each link, and give back what was saved."""
    for r in rows:  # does the page of yours that the link points to load? (each page is opened once an hour)
        if r.get("state") == "working" and (r.get("link") or {}).get("href"):
            r["target_status"] = _target_status(r["link"]["href"])
    for r in rows:  # a re-check that could not get new figures keeps the ones saved before
        old = db.scalar(select(BacklinkCheck).where(BacklinkCheck.business_id == b.id, BacklinkCheck.source_url == r["source_url"], BacklinkCheck.target == tgt["label"]))
        if old is not None and _no_figures(r):
            for k in ("moz", "scores"):
                if (old.data or {}).get(k):
                    r[k] = old.data[k]
    _reuse_site_figures(db, b, rows)
    saved = []
    for r in rows:
        row = db.scalar(select(BacklinkCheck).where(BacklinkCheck.business_id == b.id, BacklinkCheck.source_url == r["source_url"], BacklinkCheck.target == tgt["label"]))
        old = list(((row.data or {}).get("history") if row is not None else None) or [])
        if row is not None:
            for k in ("expires_days", "reposted_at", "repost_count", "reposted_from"):
                if (row.data or {}).get(k) is not None and r.get(k) is None:
                    r[k] = row.data[k]
        sc = r.get("scores") or {}
        r["history"] = (old + [{"at": r.get("checked_at") or datetime.now(timezone.utc).isoformat(), "state": r["state"], "follow": r.get("follow"), "links": len(r.get("links") or []), "http": r.get("http_status"),
                                "da": sc.get("da"), "pa": sc.get("pa"), "spam": sc.get("spam")}])[-30:]  # the link's life, one point per check
        if row is None:
            row = BacklinkCheck(business_id=b.id, source_url=r["source_url"], target=tgt["label"], state=r["state"], data=r, checks=1)
            db.add(row)
        else:
            row.was_working, row.state, row.data, row.checks = (row.state == "working"), r["state"], r, (row.checks or 0) + 1
        db.flush()
        saved.append(_out(row))
    return saved


class CheckIn(BaseModel):
    target: str | None = Field(default=None, max_length=500)
    sources: list[str] = Field(min_length=1, max_length=60)


@router.post("")
def run_check(body: CheckIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    if not _limit.hit(user.id):
        raise HTTPException(429, "Too many checks: each one opens live pages. Try again in a while.")
    target = (body.target or _own_target(b)).strip()
    if not target:
        raise HTTPException(422, "Enter the website the links should point to (the project has no website saved).")
    try:
        tgt = bc.target_of(target)
        rows, note = bc.check_many(body.sources[: bc.MAX_SOURCES], target)
    except bc.CheckError as exc:
        raise HTTPException(422, str(exc)) from exc
    note = " ".join(x for x in (note, _score_rows(rows)) if x) or None
    saved = _persist(db, b, rows, tgt)
    audit_update = _safe_apply(db, b, rows)
    log(db, user.name, "backlinks_checked", b.id, count=len(saved))
    db.commit()
    return {"audit": audit_update, "rows": _with_site(db, saved, b), "summary": bc.summarise(saved), "note": note, "moz": bc.moz_configured(), "opr": bc.opr_configured(), "dfs": bc.dfs_configured(), "google": bc.google_configured(), "target": tgt["label"]}


class SourceIn(BaseModel):
    url: str = Field(min_length=8, max_length=1000)
    html: str = Field(min_length=50, max_length=2_000_000)
    target: str | None = Field(default=None, max_length=500)


@router.post("/from-html")
def check_from_source(body: SourceIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Check a page from its source, copied from a browser: for a site that blocks automated reads. The link is looked for exactly as in a live check, the result is saved on that page's row
    and the Backlink Audit is updated from it."""
    target = (body.target or _own_target(b)).strip()
    if not target:
        raise HTTPException(422, "The project has no website saved: add it first.")
    try:
        tgt = bc.target_of(target)
    except bc.CheckError as exc:
        raise HTTPException(422, str(exc)) from exc
    r = bc.check_html(body.url, body.html, tgt)
    if r["state"] == "page_error":
        raise HTTPException(422, r.get("error") or "That page could not be read.")
    saved = _persist(db, b, [r], tgt)
    audit_update = _safe_apply(db, b, [r])
    log(db, user.name, "backlinks_checked_from_source", b.id, count=1)
    db.commit()
    return {"audit": audit_update, "rows": _with_site(db, saved, b), "result": r["state"]}


class ManualIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=1000)
    state: str = Field(pattern="^(working|link_missing|page_error)$")
    follow: str | None = Field(default=None, pattern="^(dofollow|nofollow|sponsored|ugc)$")
    note: str | None = Field(default=None, max_length=300)


def _apply_manual(db: Session, b: Business, rows: list[BacklinkCheck], state: str) -> dict[str, int]:
    """A check done by hand (a site that refuses our checker, a link only a browser shows) is evidence as well: the backlinks on those pages are verified, or, when the person says the link
    or the page is gone, moved to lost. A person's word is taken as a confirmed result, so a lost link is recorded twice (the lifecycle needs two absences)."""
    from ..backlinks import audit, hub
    from ..backlinks.lifecycle import FetchEvidence, LinkEvidence, apply_crawl_observation
    from ..backlinks.models import Backlink, BiDomain, BiPage
    from ..db import utcnow
    out = {"backlinks": 0, "verified": 0, "lost": 0}
    mine = hub.own_domain(db, b.id)
    if not mine or not rows:
        return out
    by_url = {r.source_url: r for r in rows}
    variants: set[str] = set()
    for u in by_url:
        variants |= {u, u.rstrip("/"), u.rstrip("/") + "/"}
    pages = {p.id: p.normalized_url for p in db.scalars(select(BiPage).where(BiPage.normalized_url.in_(variants)))}
    if not pages:
        return out
    now = utcnow()
    for bl in db.scalars(select(Backlink).join(BiDomain, BiDomain.id == Backlink.target_domain_id).where(Backlink.source_page_id.in_(list(pages)), BiDomain.registrable_domain == mine)):
        if state == "working":
            ev = FetchEvidence(source_http_status=200, target_http_status=_target_status(bl.target_url),
                               link=LinkEvidence(anchor_text=bl.anchor_text, rel_attributes=list(bl.rel_attributes or []), placement=bl.placement, link_type=bl.link_type))
            apply_crawl_observation(db, bl, ev, now)
            out["verified"] += 1
        else:
            ev = FetchEvidence(source_http_status=404 if state == "page_error" else 200, link=None)
            apply_crawl_observation(db, bl, ev, now)
            apply_crawl_observation(db, bl, ev, now)
            out["lost"] += 1
        out["backlinks"] += 1
    db.flush()
    audit.drop_health(b.id)
    return out


@router.put("/manual")
def manual_check(body: ManualIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Record a check made by hand for one page or many: Working (the link is there), Link missing, or Page broken. It replaces what the automatic check saw and updates the Backlink Audit."""
    rows = list(db.scalars(select(BacklinkCheck).where(BacklinkCheck.business_id == b.id, BacklinkCheck.id.in_(body.ids))))
    if not rows:
        raise HTTPException(404, "None of those pages is in the list.")
    now = datetime.now(timezone.utc).isoformat()
    for row in rows:
        d = dict(row.data or {})
        hist = list(d.get("history") or [])
        hist.append({"at": now, "state": body.state, "follow": body.follow or d.get("follow"), "links": len(d.get("links") or []), "http": d.get("http_status"), "manual": True})
        d.update(state=body.state, manual=True, manual_note=(body.note or "").strip() or None, checked_at=now, history=hist[-30:])
        if body.state == "working":
            d["error"] = None
            if body.follow:
                d["follow"] = body.follow
        else:
            d["error"] = "Marked by hand: " + ("the link is not on the page." if body.state == "link_missing" else "the page is broken.")
        row.was_working, row.state, row.data, row.checks = (row.state == "working"), body.state, d, (row.checks or 0) + 1
    audit_update = None
    try:
        audit_update = _apply_manual(db, b, rows, body.state)
    except Exception:  # noqa: BLE001 - the saved result must not be lost over the audit update
        db.rollback()
        return manual_check_retry(body, b, db, user)
    log(db, user.name, "backlinks_checked_by_hand", b.id, count=len(rows), state=body.state)
    db.commit()
    return {"updated": len(rows), "state": body.state, "audit": audit_update, "rows": _with_site(db, [_out(r) for r in rows], b)}


def manual_check_retry(body: ManualIn, b: Business, db: Session, user: User):
    """The audit update failed: keep the hand check itself."""
    rows = list(db.scalars(select(BacklinkCheck).where(BacklinkCheck.business_id == b.id, BacklinkCheck.id.in_(body.ids))))
    now = datetime.now(timezone.utc).isoformat()
    for row in rows:
        d = dict(row.data or {})
        d.update(state=body.state, manual=True, manual_note=(body.note or "").strip() or None, checked_at=now)
        row.was_working, row.state, row.data = (row.state == "working"), body.state, d
    db.commit()
    return {"updated": len(rows), "state": body.state, "audit": None, "rows": _with_site(db, [_out(r) for r in rows], b)}


class ExpiryIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=1000)
    days: int | None = Field(default=EXPIRY_DEFAULT, ge=1, le=365)  # None = this site does not expire its links


@router.put("/expiry")
def set_expiry(body: ExpiryIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Say that a site deletes its posts after N days (or that it does not): such a link is then shown as Expired, not Lost, when it goes, and a countdown is shown while it lives."""
    rows = list(db.scalars(select(BacklinkCheck).where(BacklinkCheck.business_id == b.id, BacklinkCheck.id.in_(body.ids))))
    if not rows:
        raise HTTPException(404, "None of those pages is in the list.")
    for row in rows:
        d = dict(row.data or {})
        if body.days:
            d["expires_days"] = body.days
        else:
            d.pop("expires_days", None)
        row.data = d
    db.commit()
    return {"updated": len(rows), "days": body.days, "rows": [_out(r) for r in rows]}


class RepostIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=60)
    new_url: str | None = Field(default=None, max_length=1000)  # the address of the new post, when the site gave it a new one


@router.post("/repost")
def repost(body: RepostIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """The link expired and the person posted it again: the new post is opened and checked now, its 30-day clock restarts, and the old row is kept as the history of the earlier post."""
    if not _limit.hit(user.id):
        raise HTTPException(429, "Too many checks: each one opens live pages. Try again in a while.")
    old_rows = list(db.scalars(select(BacklinkCheck).where(BacklinkCheck.business_id == b.id, BacklinkCheck.id.in_(body.ids))))
    if not old_rows:
        raise HTTPException(404, "None of those pages is in the list.")
    new = (body.new_url or "").strip()
    if new and len(old_rows) != 1:
        raise HTTPException(422, "A new address can only be given for one link at a time.")
    target = _own_target(b).strip()
    if not target:
        raise HTTPException(422, "The project has no website saved.")
    urls = [new] if new else [r.source_url for r in old_rows]
    try:
        tgt = bc.target_of(target)
        rows, note = bc.check_many(urls, target)
    except bc.CheckError as exc:
        raise HTTPException(422, str(exc)) from exc
    saved = _persist(db, b, rows, tgt)
    now = datetime.now(timezone.utc).isoformat()
    by_old = {r.source_url: r for r in old_rows}
    out = []
    for s_ in saved:
        row = db.get(BacklinkCheck, s_["id"])
        prev = by_old.get(row.source_url) or (old_rows[0] if new else None)
        d = dict(row.data or {})
        d.update(reposted_at=now, repost_count=int((prev.data or {}).get("repost_count") or 0) + 1 if prev else 1,
                 expires_days=(prev.data or {}).get("expires_days") if prev and (prev.data or {}).get("expires_days") else EXPIRY_DEFAULT)
        if new and prev is not None:
            d["reposted_from"] = prev.source_url
            pd = dict(prev.data or {})
            pd["superseded_by"] = row.source_url
            prev.data = pd
        row.data = d
        out.append(_out(row))
    _safe_apply(db, b, rows)
    log(db, user.name, "backlinks_reposted", b.id, count=len(out))
    db.commit()
    return {"rows": out, "note": note}


class SeedIn(BaseModel):
    seeds: list[str] = Field(min_length=1, max_length=100)  # pages or whole domains to start exploring from


def _seed_url(v: str) -> str | None:
    v = v.strip()
    if not v or " " in v:
        return None
    return v if re.match(r"^https?://\S+\.\S+", v, re.I) else (f"https://{v}" if re.match(r"^[a-z0-9.-]+\.[a-z]{2,}(/\S*)?$", v, re.I) else None)


_SEEDS = "crawler_seeds"


def _sent_seeds(business_id: int) -> dict[str, Any]:
    from ..services import provider_cache  # noqa: PLC0415
    return (provider_cache.get(_SEEDS, str(business_id), 3650) or {}).get("seeds", {})


@router.get("/seed")
def seeds_sent(b: Business = Depends(get_business)):
    """What was already given to the crawler as seeds for this project: address, when, and what the crawler answered."""
    got = _sent_seeds(b.id)
    return {"seeds": sorted(({"seed": k, **v} for k, v in got.items()), key=lambda x: x.get("at") or "", reverse=True)}


@router.post("/seed")
def seed_crawler(body: SeedIn, b: Business = Depends(get_business), user: User = Depends(current_user)):
    """Pages or domains the person gives are handed to our crawler as seeds: it explores them (top priority) and finds the links they hold to this business. Links it finds
    appear in Backlinks and can be checked here. A bare domain becomes its home page. Each one is answered on its own: queued now, already added before (by this project or
    already waiting at the crawler), duplicate, or rejected."""
    if not get_settings().crawler_enabled:
        raise HTTPException(409, "Our backlink crawler is not connected: set CRAWLER_URL and CRAWLER_API_KEY in the backend settings.")
    target = _own_target(b).strip()
    if not target:
        raise HTTPException(422, "The project has no website saved.")
    urls = list(dict.fromkeys(u for u in (_seed_url(x) for x in body.seeds) if u))
    skipped = [x for x in body.seeds if not _seed_url(x)]
    if not urls:
        raise HTTPException(422, "None of these is a page or domain. Use addresses like https://blog.example.com/post or example.com.")
    from ..services import crawler_client as cc  # noqa: PLC0415
    from ..services import provider_cache  # noqa: PLC0415
    kept = _sent_seeds(b.id)
    now = datetime.now(timezone.utc).isoformat()
    results: list[dict[str, Any]] = []
    fresh = []
    for u in urls:
        if u in kept:
            results.append({"seed": u, "status": "already_added", "at": kept[u].get("at"), "reason": "Already given to the crawler"})
        else:
            fresh.append(u)
    raw: dict[str, Any] = {}
    try:
        if fresh and len(fresh) <= 20:  # one call each: the crawler then says exactly which of them it already had
            for u in fresh:
                r = cc.seed_urls(target, [u])
                raw = r
                st = ("rejected" if r.get("seeds_rejected") else "already_queued" if r.get("seeds_already_queued") else "duplicate" if r.get("seeds_duplicate") else "queued")
                results.append({"seed": u, "status": st, "reason": (r.get("seeds_rejected") or [{}])[0].get("reason") if st == "rejected" else None})
        elif fresh:
            r = cc.seed_urls(target, fresh)
            raw = r
            rej = {x.get("seed"): x.get("reason") for x in r.get("seeds_rejected") or []}
            for u in fresh:
                results.append({"seed": u, "status": "rejected" if u in rej else "queued", "reason": rej.get(u)})
    except cc.CrawlerError as exc:
        raise HTTPException(502, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(422, "The project's website is not a valid domain.") from exc
    for x in results:
        if x["status"] in ("queued", "already_queued", "duplicate") and x["seed"] not in kept:
            kept[x["seed"]] = {"at": now, "status": x["status"]}
    provider_cache.put(_SEEDS, str(b.id), {"seeds": kept})
    count = lambda k: sum(1 for x in results if x["status"] == k)  # noqa: E731
    return {"target_domain": raw.get("target_domain") or target, "results": results, "skipped": skipped, "pipeline_status": raw.get("pipeline_status"),
            "queued": count("queued"), "already_queued": count("already_queued"), "already_added": count("already_added"), "duplicate": count("duplicate"), "rejected": count("rejected")}


@router.delete("/{check_id}", status_code=204)
def delete_check(check_id: int, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    r = db.get(BacklinkCheck, check_id)
    if not r or r.business_id != b.id:
        raise HTTPException(404, "Check not found")
    db.delete(r)
    db.commit()


# ---------------------------------------------------------------------------------------------------------------------- check every backlink
_ALL: dict[int, dict[str, Any]] = {}  # per project: the whole check running in the background (or the last one)
ALL_CAP = 3000  # pages one whole check will open
BATCH = 10  # small batches: the progress moves often and each row updates soon


def _all_view(j: dict[str, Any] | None) -> dict[str, Any]:
    j = j or {}
    return {"running": bool(j.get("running")), "total": j.get("total", 0), "done": j.get("done", 0), "working": j.get("working", 0), "missing": j.get("missing", 0), "errors": j.get("errors", 0),
            "unconfirmed": j.get("unconfirmed", 0), "started_at": j.get("started_at"), "finished_at": j.get("finished_at"), "note": j.get("note"), "error": j.get("error"), "cancelled": bool(j.get("cancelled")), "audit": j.get("audit"), "current": j.get("current", [])}


def _every_page(db: Session, b: Business) -> list[str]:
    """Every page our crawler found linking to the project (live links), then the pages saved from earlier checks."""
    from ..backlinks.lifecycle import LIVE_STATES
    from ..backlinks.models import Backlink, BiDomain, BiPage
    from ..backlinks import hub
    mine = hub.own_domain(db, b.id)
    urls: list[str] = []
    if mine:
        try:
            urls = [u for (u,) in db.execute(select(BiPage.normalized_url).join(Backlink, Backlink.source_page_id == BiPage.id).join(BiDomain, BiDomain.id == Backlink.target_domain_id)
                                              .where(BiDomain.registrable_domain == mine, Backlink.current_status.in_(LIVE_STATES)).group_by(BiPage.normalized_url).limit(ALL_CAP)).all()]
        except Exception:  # noqa: BLE001
            db.rollback()
    urls += [r.source_url for r in db.scalars(select(BacklinkCheck).where(BacklinkCheck.business_id == b.id).limit(ALL_CAP))]
    from ..backlinks.urls import is_noise_page, is_referral_only  # noqa: PLC0415 - Google share / post links and directory or submission pages are not backlinks, so they are not opened
    return list(dict.fromkeys(u for u in urls if u and not is_noise_page(u) and not is_referral_only(u)))[:ALL_CAP]


@router.get("/scope")
def scope(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Everything that can be checked, in one read: every page that links to the site (with its referring domain, how many backlinks it carries, when the first one was found) and when and
    how it was last checked. The page picks from it by single link, by referring domain, by period or by last result, so nothing is asked of the server again for each choice."""
    from sqlalchemy.orm import aliased
    from ..backlinks import hub
    from ..backlinks.lifecycle import LIVE_STATES
    from ..backlinks.models import Backlink, BiDomain, BiPage
    from ..backlinks.urls import is_noise_page, is_referral_only
    mine = hub.own_domain(db, b.id)
    pages: dict[str, dict[str, Any]] = {}
    if mine:
        SD, TD = aliased(BiDomain), aliased(BiDomain)
        try:
            found = db.execute(select(BiPage.normalized_url, SD.registrable_domain, func.count(Backlink.id), func.min(Backlink.first_seen_at), func.max(Backlink.last_seen_at))
                               .join(Backlink, Backlink.source_page_id == BiPage.id).join(SD, SD.id == Backlink.source_domain_id).join(TD, TD.id == Backlink.target_domain_id)
                               .where(TD.registrable_domain == mine, Backlink.current_status.in_(LIVE_STATES)).group_by(BiPage.normalized_url, SD.registrable_domain)).all()
        except Exception:  # noqa: BLE001
            db.rollback()
            found = []
        for url, dom, n, first, last in found:
            if is_noise_page(url) or is_referral_only(url):
                continue
            pages[url] = {"url": url, "domain": dom, "links": int(n), "first_seen": first.isoformat() if first else None, "last_seen": last.isoformat() if last else None, "checked_at": None, "state": None, "lost": False}
    for url, state, at, was in db.execute(select(BacklinkCheck.source_url, BacklinkCheck.state, BacklinkCheck.updated_at, BacklinkCheck.was_working).where(BacklinkCheck.business_id == b.id).limit(5000)):
        if is_noise_page(url) or is_referral_only(url):
            continue
        key = url if url in pages else (url.rstrip("/") if url.rstrip("/") in pages else (url.rstrip("/") + "/" if url.rstrip("/") + "/" in pages else url))
        row = pages.setdefault(key, {"url": url, "domain": _site_of(url), "links": 0, "first_seen": None, "last_seen": None, "checked_at": None, "state": None, "lost": False})
        row["checked_at"], row["state"], row["lost"] = (at.isoformat() if at else None), state, bool(was and state != "working")
    items = sorted(pages.values(), key=lambda x: (-x["links"], x["url"]))[:5000]
    doms: dict[str, dict[str, Any]] = {}
    for x in items:
        d = doms.setdefault(x["domain"], {"domain": x["domain"], "pages": 0, "links": 0, "checked": 0, "working": 0, "broken": 0, "first_seen": None, "checked_at": None})
        d["pages"] += 1
        d["links"] += x["links"]
        d["checked"] += 1 if x["state"] else 0
        d["working"] += 1 if x["state"] == "working" else 0
        d["broken"] += 1 if (x["state"] in ("link_missing", "page_error") or x["lost"]) else 0
        if x["first_seen"] and (d["first_seen"] is None or x["first_seen"] < d["first_seen"]):
            d["first_seen"] = x["first_seen"]
        if x["checked_at"] and (d["checked_at"] is None or x["checked_at"] > d["checked_at"]):
            d["checked_at"] = x["checked_at"]
    return {"pages": items, "domains": sorted(doms.values(), key=lambda d: (-d["links"], d["domain"])), "total_pages": len(items), "total_links": sum(x["links"] for x in items), "limit": bc.MAX_SOURCES}


# ---------------------------------------------------------------------------------------------------------------------- the toxicity of the linking sites
_TOX: dict[int, dict[str, Any]] = {}  # per project: the judging running in the background (or the last one)


def _tox_view(j: dict[str, Any] | None) -> dict[str, Any]:
    j = j or {}
    return {"running": bool(j.get("running")), "total": j.get("total", 0), "done": j.get("done", 0), "error": j.get("error")}


def _start_toxicity(business_id: int) -> dict[str, Any]:
    """Judge every linking site that has no toxicity reading yet (the Backlink Audit's reading: relevance to the business, spam signals, Moz's spam score), fifteen at a time, in the background."""
    from ..backlinks import audit, hub, quality
    from ..db import SessionLocal
    cur = _TOX.get(business_id)
    if cur and cur.get("running"):
        return _tox_view(cur)
    with SessionLocal() as db:
        b = db.get(Business, business_id)
        mine = hub.own_domain(db, business_id) if b else None
        todo = quality.unscored_domains(db, business_id, mine, 2000) if mine else []
    if not todo:
        return _tox_view({"running": False, "total": 0, "done": 0})
    job = {"running": True, "total": len(todo), "done": 0, "error": None}
    _TOX[business_id] = job

    def work() -> None:
        try:
            for k in range(0, len(todo), quality.BATCH):
                with SessionLocal() as s2:
                    biz = s2.get(Business, business_id)
                    try:
                        quality.score_domains(s2, biz, mine, todo[k:k + quality.BATCH])
                    except Exception as exc:  # noqa: BLE001 - one batch must not stop the rest
                        s2.rollback()
                        job["error"] = f"Some sites could not be judged ({str(exc)[:100]})."
                job["done"] = min(len(todo), k + quality.BATCH)
            with SessionLocal() as s3:
                audit.drop_health(business_id)
        finally:
            job["running"] = False
    from ..services.durable import spawn  # noqa: PLC0415
    spawn(work, name=f"link-toxicity-{business_id}")
    return _tox_view(job)


@router.post("/toxicity")
def judge_toxicity(b: Business = Depends(get_business), user: User = Depends(current_user)):
    """Find the toxicity of the linking sites that have none yet."""
    return _start_toxicity(b.id)


@router.get("/toxicity/status")
def toxicity_status(b: Business = Depends(get_business)):
    return _tox_view(_TOX.get(b.id))


class RunAllIn(BaseModel):
    sources: list[str] | None = Field(default=None, max_length=3000)  # only these pages (a bulk check of the ones ticked); omitted = every page we know of


@router.post("/run-all")
def run_all(body: RunAllIn | None = None, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Check every backlink page we know of, in batches, in the background: each batch is saved as it finishes, so the list fills up while it runs."""
    cur = _ALL.get(b.id)
    if cur and cur.get("running"):
        return {"started": False, **_all_view(cur)}
    if not _limit.hit(user.id):
        raise HTTPException(429, "Too many checks: each one opens live pages. Try again in a while.")
    target = _own_target(b).strip()
    if not target:
        raise HTTPException(422, "The project has no website saved: add it first.")
    try:
        tgt = bc.target_of(target)
    except bc.CheckError as exc:
        raise HTTPException(422, str(exc)) from exc
    if body and body.sources:
        from ..backlinks.urls import is_noise_page, is_referral_only  # noqa: PLC0415
        urls = list(dict.fromkeys(u.strip() for u in body.sources if u and u.strip() and not is_noise_page(u) and not is_referral_only(u)))[:ALL_CAP]
    else:
        urls = _every_page(db, b)
    if not urls:
        raise HTTPException(422, "No page is known yet: our crawler has not found links to your website, and nothing is saved. Paste pages above, or wait for the crawler.")
    job = {"running": True, "total": len(urls), "done": 0, "working": 0, "missing": 0, "errors": 0, "unconfirmed": 0, "started_at": datetime.now(timezone.utc).isoformat(), "finished_at": None, "note": None, "error": None, "cancelled": False,
           "audit": {"backlinks": 0, "verified": 0, "lost_pending": 0, "lost": 0, "broken_target": 0, "unchanged": 0, "unmatched": 0}}
    _ALL[b.id] = job
    biz_id, user_name = b.id, user.name

    def work() -> None:
        from ..db import SessionLocal
        try:
            for i in range(0, len(urls), BATCH):
                if job.get("cancelled"):
                    break
                chunk = urls[i:i + BATCH]
                job["current"] = chunk  # the pages being opened right now
                s2 = SessionLocal()
                try:
                    biz = s2.get(Business, biz_id)
                    try:
                        rows, note = bc.check_many(chunk, target)
                    except bc.CheckError as exc:
                        job["note"] = str(exc)
                        continue
                    job["note"] = note or job["note"]
                    saved = _persist(s2, biz, rows, tgt)
                    upd = _safe_apply(s2, biz, rows)
                    s2.commit()
                    for k, v in (upd or {}).items():
                        job["audit"][k] = job["audit"].get(k, 0) + v
                    sm = bc.summarise(saved)
                    job["working"] += sm["working"]; job["missing"] += sm["missing"]; job["errors"] += sm["errors"]; job["unconfirmed"] += sm["unconfirmed"]
                except Exception as exc:  # noqa: BLE001 - one bad batch must not stop the rest
                    s2.rollback()
                    job["errors"] += len(chunk)
                    job["note"] = f"A batch could not be checked ({str(exc)[:120]})."
                finally:
                    s2.close()
                    job["done"] = min(job["total"], i + len(chunk))
            s3 = SessionLocal()
            try:
                biz = s3.get(Business, biz_id)
                log(s3, user_name, "backlinks_checked", biz_id, count=job["done"])
                s3.commit()
            finally:
                s3.close()
        except Exception as exc:  # noqa: BLE001
            job["error"] = str(exc)[:300]
        finally:
            job["running"] = False
            job["current"] = []
            job["finished_at"] = datetime.now(timezone.utc).isoformat()
            if not job.get("cancelled"):
                try:
                    _start_toxicity(biz_id)  # the sites that were just checked get their toxicity reading
                except Exception:  # noqa: BLE001
                    pass
    from ..services.durable import spawn  # noqa: PLC0415
    spawn(work, name=f"backlink-check-all-{biz_id}")
    return {"started": True, **_all_view(job)}


@router.get("/run-all/status")
def run_all_status(b: Business = Depends(get_business)):
    return _all_view(_ALL.get(b.id))


@router.post("/run-all/cancel")
def run_all_cancel(b: Business = Depends(get_business)):
    j = _ALL.get(b.id)
    if j and j.get("running"):
        j["cancelled"] = True
    return _all_view(j)
