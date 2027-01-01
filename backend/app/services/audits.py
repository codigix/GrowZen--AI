"""Run audits (kept in memory only, never in the database; the business overview in site_overview.py is what is stored): GBP, rankings, technical (PageSpeed), on-page (crawler),
backlinks, citations. Each audit saves a score, issues and whether the data was live or sample."""
import json
import time
from app.services.fanout import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from statistics import mean
from typing import Any
from urllib.parse import urlparse

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session, defer

from ..config import get_settings
from ..db import SessionLocal
from ..models import Audit, Business, LighthouseAudit, Keyword, Post, RankScan, Review
from . import countries, lighthouse_runner, pagespeed, providers, seo_categories
# `crawler` pulls in BeautifulSoup (a few hundred ms the first time any process imports it): it is only needed by the functions that
# actually run a crawl, so each of those imports it locally instead of paying that cost on every audits.py import (e.g. reading latest audits).
from .profile_score import ProfileStats, issues_from, score_profile

KINDS = ["gbp", "rankings", "technical", "onpage", "backlinks", "citations"]


def _now() -> datetime:
    return datetime.now(timezone.utc)


def profile_stats(db: Session, b: Business) -> ProfileStats:
    n, avg, replied = db.execute(select(func.count(Review.id), func.avg(Review.rating), func.sum(case((Review.reply_status == "posted", 1), else_=0))).where(Review.business_id == b.id, Review.gone_at.is_(None))).one()  # a review Google no longer lists is not counted
    since = _now() - timedelta(days=30)
    posts = db.scalar(select(func.count(Post.id)).where(Post.business_id == b.id, Post.status == "published", Post.published_at >= since)) or 0
    on_google = ((b.gbp_status or {}).get("live") or {}).get("posts") or []  # read from the profile at the last sync: posts made outside this app count too
    posts = max(posts, sum(1 for p in on_google if str(p.get("created") or "")[:10] >= since.date().isoformat()))
    review_count = n or b.review_count or 0
    rating = float(avg) if avg else (b.rating or 0.0)
    return ProfileStats(review_count=review_count, rating=rating, reply_rate=(replied or 0) / n if n else 0.0, photos=b.photo_count or 0, posts_last_30=posts)


def _run_gbp(db: Session, b: Business) -> tuple[int, list[dict[str, Any]], dict[str, Any], str]:
    res = score_profile(b, profile_stats(db, b))
    return res.score, issues_from(res), {"factors": res.factors, "items": res.items, "alerts": res.alerts, "top_fixes": res.top_fixes, "linked_to_google": bool(b.gbp_location)}, "live"


def _run_rankings(db: Session, b: Business) -> tuple[int, list[dict[str, Any]], dict[str, Any], str]:
    keywords = [k.keyword for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True)).order_by(Keyword.volume.desc().nullslast()).limit(3))]
    if not keywords:
        from ..competitors.intel import default_keywords  # noqa: PLC0415 - avoids an import cycle
        keywords = [k.lower() for k in default_keywords(b)] or [f"{b.primary_category or 'business'} in {b.area or b.city or ''}".strip().lower()]
    prov = providers.rank_provider()
    # Each grid point is one Google Places request, so that provider scans a smaller grid for fewer keywords.
    size, radius = getattr(prov, "default_grid", 7), getattr(prov, "default_radius_km", 5.0)
    if getattr(prov, "default_grid", None):
        keywords = keywords[:2]
    scans = []
    for kw in keywords:
        out = prov.scan_grid(b, kw, size, radius)
        pts = out["points"]
        found = [p["rank"] for p in pts if p["rank"]]
        scan = RankScan(business_id=b.id, keyword=kw, grid_size=out.get("grid_size", size), radius_km=radius, points=pts, competitors=out["competitors"],
                        avg_rank=round(mean(found), 1) if found else None, top3=sum(1 for r in found if r <= 3), found=len(found), data_source=prov.source)
        db.add(scan)
        scans.append(scan)
    total = sum(s.grid_size ** 2 for s in scans)
    top3 = sum(s.top3 for s in scans)
    found = sum(s.found for s in scans)
    score = round((top3 / total) * 70 + (found / total) * 30) if total else 0
    issues = [{"area": "Rankings", "level": "serious" if s.top3 < s.grid_size ** 2 * 0.2 else "warning",
               "title": f"“{s.keyword}”: {'not found in Google Maps around the pin' if not s.found else f'top 3 at {s.top3} of {s.grid_size ** 2} points'}",
               "fix": "Improve category, reviews and the matching landing page; add local posts."} for s in scans if s.top3 < s.grid_size ** 2 * 0.5]
    return score, issues, {"keywords": keywords, "scans": [{"keyword": s.keyword, "avg_rank": s.avg_rank, "top3": s.top3, "found": s.found} for s in scans]}, prov.source


def _run_technical(db: Session, b: Business) -> tuple[int, list[dict[str, Any]], dict[str, Any], str]:
    from . import crawler  # noqa: PLC0415
    if not b.website:
        return 0, [{"area": "Website", "level": "critical", "title": "No website", "fix": "Build one from the profile (Website Builder)."}], {}, "live"
    # PageSpeed, falling back to Lighthouse in local Chrome when PageSpeed fails or its quota is used up.
    result = run_lighthouse(crawler.homepage(b.website), "mobile")
    scores = [v for v in result["scores"].values() if v is not None]
    return round(mean(scores)) if scores else 0, pagespeed.issues_from(result), result, "live"


def _run_onpage(db: Session, b: Business, max_pages: int | None = None) -> tuple[int, list[dict[str, Any]], dict[str, Any], str]:
    from . import crawler  # noqa: PLC0415
    if not b.website:
        return 0, [], {}, "live"
    cfg = b.audit_config or {}  # the project's Site Audit settings (limit, pages to crawl, rules)
    site = crawler.crawl(b.website, max_pages=max_pages or int(cfg.get("limit") or 300), options=cfg)  # all the pages of this website, and only this website (no subdomains) unless the audit settings say otherwise
    score, issues = crawler.summarise(site)
    return score, issues, {k: v for k, v in site.items() if k != "pages"} | {"pages": site.get("pages", [])}, "live"


def _run_backlinks(db: Session, b: Business) -> tuple[int, list[dict[str, Any]], dict[str, Any], str]:
    """The backlink audit reads Backlink Intelligence (our own crawler and the link index the project tracks): Google has no API for who links to a site."""
    from ..backlinks.summary import own_site_links  # noqa: PLC0415
    domain = urlparse(b.website).netloc if b.website else None
    if not domain:
        return 0, [{"area": "Backlinks", "level": "warning", "title": "No website, so no backlink profile", "fix": "Build a website first."}], {}, "live"
    s = own_site_links(db, b.id)
    if s is None:
        raise RuntimeError("Backlinks are read from Backlink Intelligence. Track this website there and run it, then run this audit again.")
    rd = s.get("referring_domains") or 0
    score = min(100, round(rd * 1.6))
    issues = []
    if rd < 20:
        issues.append({"area": "Backlinks", "level": "warning", "title": f"Only {rd} other site{'s' if rd != 1 else ''} found linking to it (referring domains)",
                       "fix": "Earn links from local news, associations and directories; see the link gap."})
    return score, issues, {"referring_domains": rd, "backlinks": s.get("backlinks"), "source": "backlink_intelligence"}, "live"


def _run_citations(db: Session, b: Business) -> tuple[int, list[dict[str, Any]], dict[str, Any], str]:
    prov = providers.citation_provider()
    rows = prov.check(b)
    ok = sum(1 for r in rows if r["status"] == "listed")
    issues = [{"area": "Citations", "level": "warning" if r["status"] == "inconsistent" else "info", "title": f"{r['directory']}: {'NAP mismatch' if r['status'] == 'inconsistent' else 'not listed'}", "fix": "Correct the listing to match the Business Profile exactly." if r["status"] == "inconsistent" else "Submit the business."} for r in rows if r["status"] != "listed"]
    return round(ok / len(rows) * 100) if rows else 0, issues, {"directories": rows}, prov.source


RUNNERS = {"gbp": _run_gbp, "rankings": _run_rankings, "technical": _run_technical, "onpage": _run_onpage, "backlinks": _run_backlinks, "citations": _run_citations}


def run(db: Session, b: Business, kind: str, **options: Any) -> Audit:
    audit = Audit(business_id=b.id, kind=kind, target=b.website, status="running", started_at=_now())
    db.add(audit)
    db.commit()
    try:
        score, issues, result, source = RUNNERS[kind](db, b, **options)
        audit.score, audit.issues, audit.result, audit.data_source, audit.status = score, issues, result, source, "done"
    except Exception as exc:  # one failed area must not stop the others
        audit.status, audit.error = "failed", str(exc)[:1000]
    except BaseException:  # a person pressed Stop in the SEO autopilot: the audit is closed as stopped, then the stop goes on
        audit.status, audit.error, audit.finished_at = "failed", "Stopped by a person.", _now()
        db.commit()
        raise
    audit.finished_at = _now()
    db.commit()
    try:  # a new critical problem starts the SEO autopilot at once (it does nothing for a project that has not switched it on)
        from . import seo_autopilot
        seo_autopilot.on_audit_done(db, b, audit)
    except Exception:  # noqa: BLE001
        pass
    return audit


def run_all(db: Session, b: Business, kinds: list[str] | None = None, onpage_pages: int | None = None) -> list[Audit]:
    """`onpage_pages` caps how many pages the on-page audit reads (the SEO autopilot's daily run); without it the project's own Site Audit limit applies."""
    from . import cancel
    done = []
    for k in (kinds or KINDS):
        cancel.check()
        done.append(run(db, b, k, **({"max_pages": onpage_pages} if k == "onpage" and onpage_pages else {})))
    b.last_audit_score = overall(db, b)
    db.commit()
    from . import site_overview
    site_overview.record(db, b)  # the audits themselves stay in memory; this is what is kept
    return done


def page(db: Session, query: Any, limit: int, offset: int = 0, slim: bool = False) -> list[dict[str, Any]]:
    """One slab of an audit list, newest first. `slim` leaves out the crawl/Lighthouse `result` and the `issues` list (both large) and sends `issue_count` instead,
    which is all a history list shows; opening one audit loads it whole."""
    from ..serialize import row  # local import: serialize is tiny, but audits is imported very early
    q = query.order_by(Audit.created_at.desc(), Audit.id.desc()).offset(max(0, offset)).limit(min(max(1, limit), 200))
    if not slim:
        return [row(a, exclude={"result"}) for a in db.scalars(q)]
    count = func.coalesce(func.json_array_length(Audit.issues), 0).label("issue_count")
    out = []
    for a, n in db.execute(q.with_only_columns(Audit, count).options(defer(Audit.result), defer(Audit.issues))):
        out.append(row(a, exclude={"result", "issues"}) | {"issue_count": int(n)})
    return out


def latest(db: Session, b: Business, with_result: bool = True) -> dict[str, Audit]:
    """The newest finished audit of each kind. `with_result=False` leaves out the large `result` JSON (crawl pages, Lighthouse) for callers that only read the score and issues."""
    # Only the newest finished audit of each kind is read (a window function), not every audit ever run with its large result: this is called by
    # most screens, and a client with a long history made each of them load hundreds of kilobytes of JSON.
    rank = func.row_number().over(partition_by=Audit.kind, order_by=(Audit.finished_at.desc(), Audit.id.desc())).label("rn")
    newest = select(Audit.id, rank).where(Audit.business_id == b.id, Audit.status == "done").subquery()
    out: dict[str, Audit] = {}
    q = select(Audit).join(newest, newest.c.id == Audit.id).where(newest.c.rn == 1).order_by(Audit.finished_at.desc())
    if not with_result:
        q = q.options(defer(Audit.result))
    for a in db.scalars(q):
        out.setdefault(a.kind, a)
    return out


def overall(db: Session, b: Business, found: dict[str, Audit] | None = None) -> int | None:
    """Average of the latest score per area (areas that don't apply, e.g. no website, left out). `found` lets a caller that already has `latest(db, b)` pass it in instead of it being recomputed."""
    found = found if found is not None else latest(db, b, with_result=False)
    scores = [a.score for k, a in found.items() if a.score is not None and a.data_source != "sample" and not (k in ("technical", "onpage") and not b.website)]  # sample data is never part of the health
    return round(mean(scores)) if scores else None


WEBSITE_SCORE_KINDS = (("technical", "Technical SEO"), ("onpage", "On-page SEO"), ("backlinks", "Backlinks"))


def seo_score(db: Session, b: Business, found: dict[str, Audit] | None = None) -> dict[str, Any]:
    """The SEO score of the WEBSITE only: the newest technical, on-page and backlink audits, averaged. Google Business Profile, citations and AI areas are not in it (they have their own scores),
    and sample data never counts. Each part is listed with the date of its audit, so an old score shows as old. Rankings have no audit score and are not part of the average."""
    found = found if found is not None else latest(db, b, with_result=False)
    parts, missing = [], []
    for kind, label in WEBSITE_SCORE_KINDS:
        a = found.get(kind)
        if a is None or a.score is None or a.data_source == "sample":
            missing.append(label)
            continue
        parts.append({"kind": kind, "label": label, "score": a.score, "at": a.finished_at.isoformat() if a.finished_at else None})
    return {"score": round(mean(p["score"] for p in parts)) if parts else None, "parts": parts, "not_audited": missing,
            "oldest": min((p["at"] for p in parts if p["at"]), default=None)}


LIGHTHOUSE_DB_CHECK_SECONDS = 10  # how often the database is looked at while waiting, when the runner has not said the audit is finished


def _lighthouse_state(audit_id: int) -> dict[str, Any]:
    """The audit's status and result fields as plain values, read in a short session that is closed before this returns."""
    with SessionLocal() as s:
        lh = s.get(LighthouseAudit, audit_id)
        if lh is None:
            return {"status": "failed", "error_message": "The Lighthouse audit was removed.", "raw_json_path": None, "engine_used": None, "fallback_reason": None}
        return {"status": lh.status, "error_message": lh.error_message, "raw_json_path": lh.raw_json_path, "engine_used": lh.engine_used, "fallback_reason": lh.fallback_reason}


def run_lighthouse(url: str, strategy: str = "mobile") -> dict[str, Any]:
    """Google Lighthouse for a website scan, through the Lighthouse engine: PageSpeed Insights, falling back
    to local Chrome when PageSpeed fails or its quota is used up. Returns the scan's summary (pagespeed.normalise
    shape) plus the id of the full Lighthouse audit, whose report has every category's audits and the
    original HTML/JSON downloads. Runs in its own short DB sessions (called from a worker thread): none is held while it waits
    for the audit, which can take minutes. The runner tells it when the audit is finished; the database is only looked at when
    that happens, and every LIGHTHOUSE_DB_CHECK_SECONDS otherwise (an audit run by another process or cut off by a restart never signals)."""
    with SessionLocal() as db:
        audit_id = lighthouse_runner.create_and_queue(db, url, strategy, "pagespeed").id
    finished = lighthouse_runner.watch(audit_id)
    try:
        deadline = time.monotonic() + get_settings().lighthouse_timeout_seconds * 2 + 60  # PageSpeed, then the local fallback
        while True:
            lh = _lighthouse_state(audit_id)
            if lh["status"] not in ("queued", "running"):
                break
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise pagespeed.PageSpeedTimeoutError("Google Lighthouse took too long")
            finished.wait(timeout=min(LIGHTHOUSE_DB_CHECK_SECONDS, remaining))
            finished.clear()
    finally:
        lighthouse_runner.unwatch(audit_id)
    if lh["status"] != "completed":
        raise pagespeed.PageSpeedError(lh["error_message"] or "Google Lighthouse failed")
    raw = json.loads(Path(lh["raw_json_path"]).read_text(encoding="utf-8")) if lh["raw_json_path"] and Path(lh["raw_json_path"]).is_file() else None
    if not raw:
        raise pagespeed.PageSpeedError("Google Lighthouse finished without a report")
    summary = pagespeed.normalise(raw if "lighthouseResult" in raw else {"lighthouseResult": raw}, strategy)  # local runs store the bare Lighthouse JSON
    return summary | {"lighthouse_audit_id": audit_id, "engine_used": lh["engine_used"], "fallback_reason": lh["fallback_reason"]}


def record_for_business(db: Session, b: Business, web: Audit) -> list[Audit]:
    """Save a finished website scan of the business's own site as its `technical` and `onpage` audits,
    scored exactly like _run_technical / _run_onpage, so the dashboard and agents see the same result."""
    saved = []
    ps, crawl = (web.result or {}).get("pagespeed"), (web.result or {}).get("crawl")
    if ps:
        scores = [v for v in ps["scores"].values() if v is not None]
        saved.append(Audit(business_id=b.id, kind="technical", target=web.target, status="done", data_source="live", score=round(mean(scores)) if scores else 0,
                           issues=pagespeed.issues_from(ps), result=ps, started_at=web.started_at, finished_at=web.finished_at))
    if crawl:
        saved.append(Audit(business_id=b.id, kind="onpage", target=web.target, status="done", data_source="live", score=crawl.get("score", 0),
                           issues=[i for i in web.issues or [] if i.get("area") not in ("Technical", "Speed")],
                           result={k: v for k, v in crawl.items() if k != "score"}, started_at=web.started_at, finished_at=web.finished_at))
    db.add_all(saved)
    db.flush()
    b.last_audit_score = overall(db, b)
    db.commit()
    from . import site_overview
    site_overview.record(db, b)
    return saved


DEVICES = ("mobile", "desktop")  # every website audit scans both; `strategy` only picks which one scores the audit and is shown by default


def website_audit(db: Session | None, url: str, strategy: str = "mobile", crawl_pages: int = 10, audit: Audit | None = None, options: dict[str, Any] | None = None, persist: bool = True) -> Audit:
    """One-off audit of any URL (no business needed): PageSpeed (both mobile and desktop) + a short crawl. Always starts from the site's homepage.
    `strategy` chooses which device's Lighthouse run is the audit's primary one (used for `audit.score` and wherever a single `pagespeed`
    result is expected); both devices' results are kept under `result["pagespeed_devices"]` so the report can switch between them without
    re-auditing."""
    from . import crawler  # noqa: PLC0415
    url = crawler.homepage(url)
    audit = audit or Audit(kind="website", target=url)
    audit.target = url
    audit.status, audit.started_at = "running", _now()
    if persist:  # persist=False: the audit is only held in memory by the caller (a quick audit), nothing is written to the database
        db.add(audit)
        db.commit()
    result: dict[str, Any] = {}
    issues: list[dict[str, Any]] = []
    errors = []
    # Lighthouse (HTTP calls, no DB) runs beside the crawl, one device per worker; the crawl saves live progress after each step.
    pool = ThreadPoolExecutor(max_workers=len(DEVICES))
    lh_futures = {d: pool.submit(run_lighthouse, url, d) for d in DEVICES}
    progress: dict[str, Any] = {"lighthouse": "running", "current": url, "pages": [], "queued": 0, "max_pages": crawl_pages}

    def save(event: dict[str, Any] | None = None) -> None:
        step = (event or {}).get("step")
        if step in ("robots", "sitemap"):
            progress[step] = event["found"]
        elif step == "files":
            progress["files"] = {"found": event["found"], "of": event["of"]}
        elif step == "fetching":
            progress.update(current=event["url"], queued=event["queued"])
        elif step == "page":
            p = event["page"]
            found = crawler.page_issues(p)
            progress["pages"].append({k: p.get(k) for k in ("url", "status", "title", "meta_description", "h1", "word_count", "images", "images_missing_alt", "has_viewport", "noindex", "frameable", "schema_types")}
                                     | {"issues": [{"level": i["level"], "title": i["title"]} for i in found]})
            progress["queued"] = event["queued"]
        if progress["lighthouse"] == "running" and all(f.done() for f in lh_futures.values()):
            progress["lighthouse"] = "done" if any(not f.exception() for f in lh_futures.values()) else "failed"
        audit.result = {"progress": dict(progress)}  # a new dict, so SQLAlchemy sees the JSON change
        if persist:
            db.commit()

    crawl_issues: list[dict[str, Any]] = []
    try:
        try:
            site = crawler.crawl(url, max_pages=crawl_pages, on_progress=save, options=options)
            crawl_score, crawl_issues = crawler.summarise(site)
            result["crawl"] = site | {"score": crawl_score}
            issues += crawl_issues
        except Exception as exc:
            errors.append(f"Crawl: {exc}")
        progress.update(current=None, crawl="done")
        save()
        pagespeed_devices: dict[str, Any] = {}
        for device, fut in lh_futures.items():
            try:
                pagespeed_devices[device] = fut.result()
            except Exception as exc:
                errors.append(f"Lighthouse ({device}): {exc}")
        if pagespeed_devices:
            result["pagespeed_devices"] = pagespeed_devices
            # So the report can switch device without re-auditing: each device's own issue list and overall score
            # (its Lighthouse scores + the one shared crawl score), not just the primary device's.
            crawl_score_val = (result.get("crawl") or {}).get("score")
            issues_by_device = {d: pagespeed.issues_from(p) for d, p in pagespeed_devices.items()}
            result["issues_by_device"] = issues_by_device
            result["crawl_issues"] = crawl_issues
            result["score_by_device"] = {}
            for d, p in pagespeed_devices.items():
                parts_d = [v for v in p["scores"].values() if v is not None]
                if crawl_score_val is not None:
                    parts_d.append(crawl_score_val)
                result["score_by_device"][d] = round(mean(parts_d)) if parts_d else None
            primary_device = strategy if strategy in pagespeed_devices else next(iter(pagespeed_devices))
            primary = pagespeed_devices[primary_device]
            result["pagespeed"] = primary
            issues = issues_by_device[primary_device] + issues
        if result.get("crawl"):  # the twelve category scores, from every page the crawl read (plus Lighthouse for Performance and Accessibility)
            try:
                cats = seo_categories.categorise(result["crawl"], ((result.get("pagespeed") or {}).get("scores")) or None)
                result["categories"] = cats["categories"]
                crawl_issues.extend(cats["issues"])  # the same list object that result["crawl_issues"] holds
                issues = issues + cats["issues"]
            except Exception as exc:  # noqa: BLE001 - the audit is still useful without the category scores
                errors.append(f"Categories: {exc}")
    finally:
        pool.shutdown(wait=False)
    lighthouse_scores = list(((result.get("pagespeed") or {}).get("scores") or {}).values())
    parts = [x for x in [*lighthouse_scores, (result.get("crawl") or {}).get("score")] if x is not None]
    audit.score = round(mean(parts)) if parts else None
    audit.result, audit.issues = result, issues
    audit.status = "done" if parts else "failed"
    audit.error = "; ".join(errors) or None
    audit.finished_at = _now()
    if persist:
        db.commit()
    return audit
