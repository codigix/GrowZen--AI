"""Client profiles, their audits, schedules and reports."""
from datetime import date, timedelta

from typing import Any, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response
import httpx
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from ..auth import User, current_user, require_admin
from ..db import get_async_db, get_db
from .. import access
from ..deps import get_business, my_business_ids, only_mine, owned_business
from ..services.durable import durable
from ..models import AgentTask, Audit, Business, BusinessManager, InsightDay, Lead, Review, Schedule
from ..schemas import AuditRunIn, BusinessIn, BusinessPatch, ScheduleIn
from ..serialize import row, rows
from ..services import project_rules, project_services, agent, audits, discovery, gbp, reports, schedules, site_guard, site_onboarding, workplan
from ..services import analytics as analytics_service, portfolio as portfolio_service, site_health, track_table
from ..services.activity import log
from ..services.profile_score import score_profile

router = APIRouter(prefix="/businesses", tags=["businesses"])


@router.get("")
async def list_businesses(db: AsyncSession = Depends(get_async_db), user: User = Depends(current_user)) -> list[dict[str, Any]]:
    # One query instead of three: each round trip to this hosted database costs far more than running it (profiled: ~2.5ms
    # of actual SQL execution vs ~100ms+ of network latency per round trip), so the two aggregates are joined onto the
    # same statement as the business list instead of being fetched as separate round trips.
    # The -> list[dict[str, Any]] return type lets FastAPI dump straight to JSON bytes via Pydantic's Rust core
    # instead of walking the result with jsonable_encoder (row() already produced JSON-safe values, so nothing is lost).
    pending_sq = select(AgentTask.business_id.label("business_id"), func.count(AgentTask.id).label("cnt")).where(AgentTask.status == "pending").group_by(AgentTask.business_id).subquery()
    next_sq = select(Schedule.business_id.label("business_id"), func.min(Schedule.next_run_at).label("next_run")).where(Schedule.every != "off").group_by(Schedule.business_id).subquery()
    stmt = (only_mine(select(Business, pending_sq.c.cnt, next_sq.c.next_run), user)
            .outerjoin(pending_sq, pending_sq.c.business_id == Business.id)
            .outerjoin(next_sq, next_sq.c.business_id == Business.id)
            .order_by(Business.name))
    # business_brief, seo_autopilot, autopilot, gmb_fix_state and google_watch are large JSON blobs the
    # list view never reads (each business's own page fetches them from its own endpoint); dropping them
    # here is most of this endpoint's response size.
    LIST_EXCLUDE = {"business_brief", "seo_autopilot", "autopilot", "gmb_fix_state", "google_watch"}
    out = []
    for b, cnt, next_run in (await db.execute(stmt)).all():
        r = row(b, exclude=LIST_EXCLUDE)
        live = (r.get("gbp_status") or {}).get("live") or {}
        r["gbp_status"] = {k: v for k, v in (r.get("gbp_status") or {}).items() if k != "live"} | ({"synced_at": live.get("synced_at"), "sync_errors": list(live.get("errors") or {})} if live.get("synced_at") else {})
        out.append(r | {"pending_tasks": cnt or 0, "next_run_at": next_run.isoformat() if next_run else None, "services_on": project_services.enabled(b)})
    return out


@router.get("/analytics")
def analytics(weeks: int = 12, granularity: str = "week", date_from: date | None = Query(None, alias="from"), date_to: date | None = Query(None, alias="to"), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Weekly growth across every client (health, rankings, customer actions, leads, reviews, AI work, projects)."""
    return analytics_service.summary(db, weeks, my_business_ids(db, user), granularity if granularity in ("day", "week", "month", "year", "custom") else "week", date_from, date_to)


@router.get("/site-audit")
def site_audit_table(db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Every project's site health broken into crawlability, HTTPS, performance, markups, Core Web Vitals and more."""
    rows_ = site_health.table(db, my_business_ids(db, user))
    # Domain Rating of every project's own site, as last read (Moz): nothing is bought here, a project with no reading yet shows a dash.
    from ..backlinks.models import BiDomainMetric
    doms = {(r.get("domain") or "").lower(): r for r in rows_ if r.get("domain")}
    found: dict[str, BiDomainMetric] = {}
    for m in db.scalars(select(BiDomainMetric).where(BiDomainMetric.domain.in_(list(doms) or [""]), BiDomainMetric.da.is_not(None)).order_by(BiDomainMetric.fetched_at.asc().nulls_first())):
        found[m.domain] = m
    for d, r in doms.items():
        m = found.get(d) or found.get(d.removeprefix("www."))
        r["domain_rating"] = {"da": m.da, "rd": m.linking_domains, "spam": m.spam_score, "at": m.fetched_at.isoformat() if m.fetched_at else None} if m else None
    return rows_


@router.get("/rank-tracking")
def rank_tracking_table(db: Session = Depends(get_db), user: User = Depends(current_user)):
    """The Position Tracking home: every project with its visibility, change, improved and declined keywords, for Google and for AI answers."""
    return track_table.table(db, ids=my_business_ids(db, user))


@router.get("/services")
def project_services_table(db: Session = Depends(get_db), user: User = Depends(current_user)):
    """The Projects page: every project the user may open, the services (SEO, GEO, AEO, GMB) it is onboarded for, and what is stored for each."""
    out = []
    from sqlalchemy.orm import joinedload
    items = list(db.scalars(only_mine(select(Business), user).options(joinedload(Business.connection)).order_by(Business.name)))
    st = project_services.stats_many(db, items)
    for b in items:
        r = project_services.row_for(db, b, st[b.id])
        r["can_manage"] = user.sees_all or b.owner_id == user.id
        out.append(r)
    return out


class ServiceIn(BaseModel):
    enabled: bool


def _manage(b: Business, user: User, module: str) -> None:
    if module not in project_services.MODULES:
        raise HTTPException(404, "Unknown service")
    if not (user.sees_all or b.owner_id == user.id):
        raise HTTPException(403, "Only the project's owner or an admin can change its services.")


@router.put("/{business_id}/services/{module}")
def set_service(module: str, body: ServiceIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Turn a service on for the project again (or off without deleting anything stored: use DELETE to remove its data)."""
    _manage(b, user, module)
    if body.enabled:
        project_services.add(db, b, module)
        schedules.ensure_jobs(db, b)
    else:
        b.modules = [m for m in project_services.enabled(b) if m != module]
    log(db, user.name, "service_enabled" if body.enabled else "service_disabled", b.id, service=module)
    db.commit()
    return project_services.row_for(db, b)


@router.delete("/{business_id}/services/{module}")
def remove_service(module: str, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Remove one service from the project and delete only its stored data. The project, its other services and Google itself are untouched."""
    _manage(b, user, module)
    gone = project_services.remove(db, b, module)
    log(db, user.name, "service_removed", b.id, service=module, deleted=gone)
    db.commit()
    return {"deleted": gone, "project": project_services.row_for(db, b)}


AUDIT_DEFAULTS = {"limit": 300, "pages_to_crawl": "website", "subdomains": False, "user_agent": "desktop", "allow": [], "disallow": [], "ignore_params": [], "schedule": "off", "email": False}


class AuditConfigIn(BaseModel):
    """The Site Audit settings: how many pages, which pages, the rules, and whether it repeats."""
    limit: int = Field(default=300, ge=10, le=300)
    pages_to_crawl: Literal["website", "sitemap", "subfolder"] = "website"
    subdomains: bool = False
    user_agent: Literal["desktop", "mobile"] = "desktop"
    allow: list[str] = Field(default_factory=list, max_length=50)
    disallow: list[str] = Field(default_factory=list, max_length=50)
    ignore_params: list[str] = Field(default_factory=list, max_length=50)
    schedule: Literal["off", "daily", "weekly", "monthly"] = "off"
    email: bool = False


@router.get("/{business_id}/audit-config")
def get_audit_config(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The project's Site Audit settings (the defaults until it has saved some), with its schedule as it stands."""
    sched = db.scalar(select(Schedule).where(Schedule.business_id == b.id, Schedule.job == "site_crawl"))
    return {**AUDIT_DEFAULTS, **(b.audit_config or {}), "schedule": sched.every if sched else (b.audit_config or {}).get("schedule", "off"), "website": b.website}


@router.put("/{business_id}/audit-config")
def put_audit_config(body: AuditConfigIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    clean = {k: [x.strip()[:200] for x in v if x.strip()] if isinstance(v, list) else v for k, v in body.model_dump().items()}
    b.audit_config = clean
    schedules.ensure_jobs(db, b)
    s = db.scalar(select(Schedule).where(Schedule.business_id == b.id, Schedule.job == "site_crawl"))
    if s:
        s.every = clean["schedule"]
        s.next_run_at = schedules.next_run(clean["schedule"])
    log(db, user.name, "audit_settings_saved", b.id, schedule=clean["schedule"], limit=clean["limit"])
    db.commit()
    return {**AUDIT_DEFAULTS, **clean}


@router.get("/{business_id}/audit-overview")
def audit_overview(business_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """The Overview page of the project's Site Audit: health, issues by type, pages to improve, trend and thematic scores."""
    from ..services import audit_overview as ov
    b = owned_business(db, user, business_id)
    out = ov.for_project(db, b)
    if not out:
        raise HTTPException(404, "This project has no finished audit yet")
    return out


@router.get("/{business_id}/audit-report")
def audit_report(business_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """The Site Audit tabs (Issues, Crawled Pages, Statistics, Compare Crawls, Progress, JS Impact) for the project's latest crawl and its history."""
    from ..services import audit_overview as ov
    b = owned_business(db, user, business_id)
    out = ov.report_for_project(db, b)
    if not out:
        raise HTTPException(404, "This project has no finished crawl yet")
    return out


@router.get("/portfolio")
def portfolio(db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Every client with its status, plan, health, running services and what needs attention (dashboard)."""
    return portfolio_service.summary(db, my_business_ids(db, user))


@router.post("", status_code=201)
def create_business(body: BusinessIn, background: BackgroundTasks, db: Session = Depends(get_db), user: User = Depends(current_user)):
    if body.modules is not None:
        wrong = project_rules.problems(body.model_dump(), body.modules)
        if wrong:
            raise HTTPException(422, " ".join(wrong))
    b = Business(**body.model_dump(), source="manual", created_by=user.name, owner_id=user.id)
    db.add(b)
    db.commit()
    log(db, user.name, "business_created", b.id)
    db.commit()
    if site_onboarding.autodetect_enabled():
        # Onboarding without making the user wait: full audit, website research (tech stack, metadata, improvements), schedules and the first week's plan.
        background.add_task(durable(workplan.start_in_background, b.id))
    return row(b)


@router.get("/{business_id}")
def get_one(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    out = row(b) | {"services_on": project_services.enabled(b)}
    if not out.get("contact_email") and b.connection_id:
        from ..models import GoogleConnection
        conn = db.get(GoogleConnection, b.connection_id)
        if conn and conn.email:
            out["contact_email"] = conn.email
            out["connection_email"] = conn.email
    return out


@router.patch("/{business_id}")
def update(body: BusinessPatch, background: BackgroundTasks, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    changes = body.model_dump(exclude_unset=True)
    if changes.get("website") and not site_guard.same_host(changes["website"], b.website):
        other = site_guard.website_taken(db, b.owner_id, changes["website"], except_id=b.id)
        if other:
            raise HTTPException(409, f"{changes['website']} is already the website of your project \"{other}\". Each website is its own project, so nothing is mixed.")
    if changes.get("modules") is not None:
        wrong = project_rules.problems({**row(b), **changes}, changes["modules"])
        if wrong:
            raise HTTPException(422, " ".join(wrong))
    if changes.get("description"):
        changes["description"] = gbp.plain_description(changes["description"])  # no markdown marks on Google
    from ..services import profile_rules
    asked = profile_rules.check({**{k: v for k, v in changes.items()}})  # only what is being changed is checked against Google's rules
    hard = [i for i in profile_rules.errors(asked) if i["field"] in changes]
    if hard:
        raise HTTPException(422, "Google's rules: " + " ".join(i["message"] for i in hard))
    old_site = b.website
    pushed: list[str] = []
    not_on_google: list[str] = []
    links_error = ""
    under_review = False
    changed = {k: v for k, v in changes.items() if getattr(b, k, None) != v}
    # The booking link and the list of Book / Order links describe the same buttons: keep them in step before saving.
    links_touched = False
    if "action_links" in changes or "booking_url" in changes:
        base = changes["action_links"] if "action_links" in changes else (b.action_links or [])
        booking = changes["booking_url"] if "booking_url" in changes else next((x["url"] for x in base if x.get("type") == "APPOINTMENT"), b.booking_url)
        if "action_links" in changes and "booking_url" not in changes:
            booking = next((x["url"] for x in base if x.get("type") == "APPOINTMENT"), "")
        wanted = gbp.desired_action_links(base, booking)
        links_touched = {x["type"]: x["url"] for x in wanted} != {x["type"]: x["url"] for x in gbp.desired_action_links(b.action_links, b.booking_url)}  # only a real change goes to Google
        changes["action_links"], changes["booking_url"] = wanted, next((x["url"] for x in wanted if x["type"] == "APPOINTMENT"), None)
        changed = {k: v for k, v in changes.items() if getattr(b, k, None) != v}
    if "phone" in changes or "additional_phones" in changes:
        main = changes["phone"] if "phone" in changes else b.phone
        if main and main in (changes.get("additional_phones") or []):
            raise HTTPException(422, "An extra number is the same as the main number.")
    from ..services import change_log, preflight
    preflight.require(preflight.Guard(db, b).fields(changed))  # another project's website or number is refused before Google is asked
    replaced = change_log.diff(b, changed)
    patch = gbp.fields_to_location(changed, b)
    if "services" in changed and b.connection and b.gbp_location:
        try:  # services are filed under the profile's primary category, which Google reports
            now = gbp.GbpClient(b.connection).location(b.gbp_location)
        except gbp.GbpError as exc:
            raise HTTPException(502, f"Google did not accept the change, so nothing was saved: {exc}") from exc
        if primary := ((now.get("categories") or {}).get("primaryCategory") or {}).get("name"):
            patch |= gbp.service_items_body(changed["services"] or [], primary, now.get("serviceItems"))
    if patch and b.connection and b.gbp_location:
        # A profile linked to Google is edited on Google first; if Google refuses, nothing is saved here either,
        # so the app never shows something the live profile does not have (and a sync cannot silently undo it).
        try:
            gbp.GbpClient(b.connection).update_location(b.gbp_location, patch)
        except gbp.GbpError as exc:
            raise HTTPException(502, f"Google did not accept the change, so nothing was saved: {exc}") from exc
        pushed = sorted(patch)
        try:  # read it back: say plainly whether Google holds the change
            live_loc = gbp.GbpClient(b.connection).location(b.gbp_location)
            not_on_google = gbp.unconfirmed(patch, live_loc)
            under_review = bool((live_loc.get("metadata") or {}).get("hasPendingEdits"))  # Google checks edits before showing them on Search and Maps
        except gbp.GbpError:
            not_on_google = []
    if links_touched and b.connection and b.gbp_location:
        try:
            gbp.sync_action_links(gbp.GbpClient(b.connection), b.gbp_location, changes["action_links"])
            pushed = sorted({*pushed, "placeActionLinks"})
            if (b.gbp_status or {}).get("booking_not_on_google"):
                b.gbp_status = {k: v for k, v in b.gbp_status.items() if k != "booking_not_on_google"}
        except gbp.GbpError as exc:  # the rest of the profile is on Google, and the link is still the owner's: it is SAVED here, and the page says plainly that Google does not have it, and why
            specific = str(exc).startswith(("Google offers no", "'"))  # we found the reason ourselves, before asking Google
            try:
                offers = gbp.GbpClient(b.connection).place_action_types(b.gbp_location)
            except Exception:
                offers = {"?": ""}
            no_button = not specific and not offers  # Google lists no button type for this listing: its category does not get a Book / Order button
            links_error = (str(exc) if specific else
                           f"Google offers no Book / Order button for this profile's current categories ({b.primary_category or 'its primary category'}), so the link is saved here only. A different primary category that supports appointments or orders would allow it." if no_button else
                           f"Google did not accept it ({exc}). Google allows a button only for some categories, and the link must open a real booking or order page of your own site (not just the home page).")
            try:  # the category has no Book button, but Google takes the same link as the profile's "Appointment links" attribute
                appt = next((x["url"] for x in changes["action_links"] if x["type"] == "APPOINTMENT"), None)
                gbp.GbpClient(b.connection).set_url_attribute(b.gbp_location, "url_appointment", appt)
                pushed = sorted({*pushed, "attributes"})
                links_error = ""
                if (b.gbp_status or {}).get("booking_not_on_google"):
                    b.gbp_status = {k: v for k, v in b.gbp_status.items() if k != "booking_not_on_google"}
            except gbp.GbpError:
                b.gbp_status = {**(b.gbp_status or {}), "booking_not_on_google": links_error}
    for k, v in changes.items():
        setattr(b, k, v)
    if pushed:
        from ..services import google_changes
        google_changes.record(b, pushed, sent=patch)  # we will say when Google shows it, and whether it kept what was sent
    if changes.get("modules") is not None:
        schedules.ensure_jobs(db, b)  # a service switched on gets its recurring jobs, one switched off stops getting them
    log(db, user.name, "business_updated", b.id, fields=list(changes), pushed_to_google=pushed, **change_log.detail(replaced))
    db.commit()
    if b.website and b.website != old_site and site_onboarding.autodetect_enabled():
        background.add_task(durable(workplan.refresh_research_in_background, b.id))  # a new address means a possibly different technology, metadata and plan
    return row(b) | {"pushed_to_google": pushed, "not_confirmed_on_google": not_on_google, "google_reviewing": under_review, "action_links_error": links_error}


@router.delete("/{business_id}", status_code=204)
def delete(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Delete the project and everything stored for it. Its owner or an admin may (viewers are read-only; a manager added by email may not)."""
    if not (user.sees_all or b.owner_id == user.id):
        raise HTTPException(403, "Only the project's owner or an admin can delete it.")
    log(db, user.name, "business_deleted", None, name=b.name, id=b.id)
    # Rows that point at the project without a foreign key (the database cascades the rest): website scans run from it.
    db.query(Audit).filter(Audit.workspace_id == b.id).delete(synchronize_session=False)
    db.delete(b)
    db.commit()
    return Response(status_code=204)


def _latest_failures(db: Session, b: Business) -> dict:
    """Kinds whose most recent run failed, with the reason."""
    seen, out = set(), {}
    # Only the three columns that are read: loading 60 whole audits (each with its crawl/Lighthouse JSON) took seconds.
    for kind, status, error in db.execute(select(Audit.kind, Audit.status, Audit.error).where(Audit.business_id == b.id, Audit.status.in_(["done", "failed"])).order_by(Audit.created_at.desc()).limit(60)):
        if kind in seen:
            continue
        seen.add(kind)
        if status == "failed":
            out[kind] = error
    return out


@router.get("/{business_id}/overview")
def overview(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Everything the Overview screen needs in one call."""
    latest = audits.latest(db, b, with_result=False)
    gbp_score = score_profile(b, audits.profile_stats(db, b))
    since = date.today() - timedelta(days=30)
    prev = since - timedelta(days=30)

    def sums(a, z):
        r = db.execute(select(func.coalesce(func.sum(InsightDay.calls), 0), func.coalesce(func.sum(InsightDay.directions), 0), func.coalesce(func.sum(InsightDay.website_clicks), 0))
                       .where(InsightDay.business_id == b.id, InsightDay.day > a, InsightDay.day <= z)).one()
        return {"calls": int(r[0]), "directions": int(r[1]), "website_clicks": int(r[2])}

    return {
        "profile": {"score": gbp_score.score, "factors": gbp_score.factors, "top_fixes": gbp_score.top_fixes, "alerts": gbp_score.alerts},
        "areas": {k: {"score": a.score, "data_source": a.data_source, "finished_at": a.finished_at.isoformat() if a.finished_at else None} for k, a in latest.items()},
        "overall": audits.overall(db, b, latest),
        "seo_score": audits.seo_score(db, b, latest),
        "failed": _latest_failures(db, b),
        "last_audit": __import__("app.seo_autopilot.site_overview", fromlist=["x"]).last_audit(b),
        "insights": {"last_30": sums(since, date.today()), "previous_30": sums(prev, since)},
        "daily": rows(db.scalars(select(InsightDay).where(InsightDay.business_id == b.id, InsightDay.day > since).order_by(InsightDay.day))),
        "leads_30": db.scalar(select(func.count(Lead.id)).where(Lead.business_id == b.id, Lead.lead_date > since)) or 0,
        "pending_tasks": rows(db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.status == "pending").order_by(AgentTask.created_at.desc()).limit(6))),
    }


@router.get("/{business_id}/business-brief")
def get_business_brief(b: Business = Depends(get_business)):
    """The saved business understanding (None until it was built)."""
    return {"brief": b.business_brief}


@router.post("/{business_id}/business-brief")
def build_business_brief(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Read the website, the audit results and the profile and write the business understanding that competitor and keyword research start from."""
    from ..services import business_understanding
    brief = business_understanding.build(db, b)
    log(db, user.name, "business_understanding_built", b.id, by_ai=brief["by_ai"], pages=len(brief["pages"]))
    db.commit()
    return {"brief": brief}


class BriefEdit(BaseModel):
    business_type: str | None = Field(default=None, max_length=200)
    business_model: str | None = Field(default=None, max_length=80)
    industry_focus: str | None = Field(default=None, max_length=200)
    market: str | None = Field(default=None, max_length=400)
    competitors_are: str | None = Field(default=None, max_length=900)
    competitors_are_not: str | None = Field(default=None, max_length=900)
    offerings: list[str] | None = Field(default=None, max_length=20)
    audience: list[str] | None = Field(default=None, max_length=20)
    customer_search_terms: list[str] | None = Field(default=None, max_length=20)
    competitor_queries: list[str] | None = Field(default=None, max_length=20)
    reset: list[str] | None = Field(default=None, max_length=20)


@router.patch("/{business_id}/business-brief")
def edit_business_brief(body: BriefEdit, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Correct the business understanding by hand. What is written here is kept when the understanding is refreshed, and the competitor and keyword research start from it."""
    from ..services import business_understanding
    data = body.model_dump(exclude_unset=True)
    reset = data.pop("reset", None)
    try:
        brief = business_understanding.save_edits(db, b, {k: v for k, v in data.items() if v is not None}, reset, user.name)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    log(db, user.name, "business_understanding_edited", b.id, fields=sorted(data) + [f"reset:{k}" for k in reset or []])
    db.commit()
    return {"brief": brief}


@router.get("/{business_id}/dashboard")
def project_dashboard(range: str = "all", start: date | None = None, end: date | None = None, group: str | None = None, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Counts, movement over time and the actions taken, for the project dashboard. Everything so far by default; `range` (30d, 90d, 180d, 365d, this_month, custom with start and end) narrows it."""
    from ..services import project_dashboard as pd
    return pd.build(db, b, range, start, end, group)


@router.post("/{business_id}/clear-cache")
def clear_cache(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Drop what the software only remembers for this project (saved Google readings, audits kept in memory and their summary) so every screen reads the project as it is now. Saved work is never touched."""
    from ..services import cache_clear
    try:
        out = cache_clear.clear(db, b)
    except cache_clear.Busy as exc:
        raise HTTPException(409, str(exc)) from exc
    log(db, user.name, "cache_cleared", b.id, **out)
    db.commit()
    return {"cleared": out}


@router.get("/{business_id}/connections")
def project_connections(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """What this project is connected to, each as connected / not connected with the reason (shown on the project dashboard)."""
    from ..models import ReactSiteConnection, SiteIntegration
    c = b.connection
    scopes = (c.scopes or "") if c else ""
    acct_ok = bool(c and c.status == "active")
    status = b.gbp_status or {}
    site = db.scalar(select(SiteIntegration).where(SiteIntegration.business_id == b.id))
    react = db.scalar(select(ReactSiteConnection).where(ReactSiteConnection.business_id == b.id))  # the React.js destination is its own record, next to WordPress / Next.js / HTML
    out = []

    def add(key, label, ok, detail, to=None, level=None):
        out.append({"key": key, "label": label, "connected": bool(ok), "level": level or ("ok" if ok else "off"), "detail": detail, "to": to})

    if not c:
        add("google", "Google account", False, "No Google account is connected to this project.", "/gmb-profile")
    elif not acct_ok:
        add("google", "Google account", False, f"{c.email} needs to be connected again" + (f": {c.last_error[:120]}" if c.last_error else "."), "/gmb-profile", "warn")
    else:
        add("google", "Google account", True, f"Connected as {c.email}.")
    if b.gbp_location and acct_ok:
        v = status.get("verification")
        add("gbp", "Google Business Profile", True, "Linked" + (f" and {v}" if v and v != "unknown" else "") + (f". Last read {status['checked_at'][:10]}." if status.get("checked_at") else "."))
    elif b.place_id:
        add("gbp", "Google Business Profile", False, "Only the public Google Maps listing is read. Connect the owner's Google account to edit the profile from here.", "/gmb-profile", "warn")
    else:
        add("gbp", "Google Business Profile", False, "No Google profile is linked to this project.", "/gmb-profile")
    add("search_console", "Google Search Console", acct_ok and "webmasters" in scopes, "Permission granted: search data is read from your account." if acct_ok and "webmasters" in scopes else "Not connected: connect the Google account and allow Search Console.", "/gmb-profile")
    add("analytics", "Google Analytics", acct_ok and "analytics" in scopes, "Permission granted: website traffic is read from your account." if acct_ok and "analytics" in scopes else "Not connected: connect the Google account and allow Analytics.", "/traffic")
    ways = ([str(site.method or site.platform)] if site and site.status == "connected" else []) + ([f"the React.js website{f' ({react.blog_url})' if react.blog_url else ''}"] if react and react.status == "connected" else [])
    if ways:
        add("website", "Website publishing", True, f"Blog posts are published through {' and '.join(ways)}.")
    elif (site and site.status == "error") or (react and react.status == "failed"):
        why = (site.last_error if site and site.status == "error" else react.last_error) or "unknown"
        add("website", "Website publishing", False, f"Connection error: {why[:120]}", "/ai-content-generation/blog", "warn")
    else:
        add("website", "Website publishing", False, "Not connected: blog posts cannot be published to the website yet.", "/ai-content-generation/blog")
    return {"connections": out, "connected": sum(1 for x in out if x["connected"]), "total": len(out)}


@router.get("/{business_id}/gbp/score")
def gbp_score(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    r = score_profile(b, audits.profile_stats(db, b))
    return {"score": r.score, "factors": r.factors, "items": r.items, "alerts": r.alerts, "top_fixes": r.top_fixes}


@router.get("/{business_id}/access-status")
def access_status(refresh: bool = False, kind: Literal["website", "gmb"] | None = None, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """The project's access checklist: which of the steps that must be done before its website traffic and Google Business Profile data
    show are done, with what to do about each one that is not (see app/access.py)."""
    if refresh:
        access.forget()
    return access.evaluate(db, user, b, refresh=refresh, only=kind)


@router.get("/{business_id}/gbp/live")
def gbp_live(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Everything read live from this project's Google Business Profile, in one call: the connection, the
    profile as Google holds it, the last 30 days of customer actions, reviews, photos, posts and search keywords."""
    access.require(db, user, b, "gmb")
    since = date.today() - timedelta(days=30)
    totals = db.execute(select(func.coalesce(func.sum(InsightDay.calls), 0), func.coalesce(func.sum(InsightDay.directions), 0), func.coalesce(func.sum(InsightDay.website_clicks), 0),
                                func.coalesce(func.sum(InsightDay.views_search), 0), func.coalesce(func.sum(InsightDay.views_maps), 0), func.coalesce(func.sum(InsightDay.bookings), 0))
                        .where(InsightDay.business_id == b.id, InsightDay.day > since)).one()
    reviews = list(db.scalars(select(Review).where(Review.business_id == b.id, Review.gone_at.is_(None)).order_by(Review.review_date.desc().nullslast(), Review.id.desc())))
    c = b.connection
    status = dict(b.gbp_status or {})
    live = status.pop("live", None)
    return {
        "linked": bool(b.gbp_location),
        "connection": c and {"id": c.id, "email": c.email, "name": c.display_name, "status": c.status, "last_sync_at": c.last_sync_at.isoformat() if c.last_sync_at else None, "last_error": c.last_error},
        "status": status, "verification": b.verification,
        "profile": {"name": b.name, "primary_category": b.primary_category, "secondary_categories": b.secondary_categories or [], "description": b.description, "phone": b.phone,
                    "website": b.website, "address": b.address, "area": b.area, "city": b.city, "lat": b.lat, "lng": b.lng, "hours": b.hours or {}, "special_hours": b.special_hours or [],
                    "service_area": b.service_area, "place_id": b.place_id, "location": b.gbp_location, "account": b.gbp_account,
                    "logo": b.logo, "cover_photo": b.cover_photo},
        "metrics": {"rating": b.rating, "review_count": b.review_count, "photo_count": b.photo_count, "unreplied_reviews": sum(1 for r in reviews if r.reply_status in ("none", "draft")),
                    "calls_30": int(totals[0]), "directions_30": int(totals[1]), "website_clicks_30": int(totals[2]), "views_search_30": int(totals[3]), "views_maps_30": int(totals[4]), "bookings_30": int(totals[5])},
        "rating_split": {str(n): sum(1 for r in reviews if r.rating == n) for n in (5, 4, 3, 2, 1)},
        "recent_reviews": [{"id": r.id, "author": r.author, "rating": r.rating, "body": r.body, "date": r.review_date.isoformat() if r.review_date else None, "replied": r.reply_status == "posted", "reply": r.reply_text} for r in reviews[:6]],
        "live": live,
    }


@router.post("/{business_id}/maps-refresh")
def maps_refresh(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Re-read the listing's public state on Google Maps (open or closed, rating, reviews, photos):
    no Google sign-in needed, only the business's Maps listing (place_id)."""
    if not b.place_id:
        raise HTTPException(400, "This business isn't matched to a Google Maps listing yet. Find it by email first.")
    if not discovery.places_enabled():
        raise HTTPException(400, "Google Maps lookup is off: set GOOGLE_PLACES_API_KEY on the backend.")
    discovery._details_cache.pop(b.place_id, None)  # always fresh
    try:
        d = discovery.place_details(b.place_id)
    except discovery.DiscoveryError as exc:
        raise HTTPException(502, str(exc)) from exc
    status = discovery.public_status(d)
    b.rating, b.review_count = status["rating"] or b.rating, status["review_count"] or b.review_count
    b.photo_count = status["photos"] or b.photo_count
    if not b.gbp_location:
        b.gbp_status = status
    log(db, user.name, "maps_refreshed", b.id, open_status=status["open_status"])
    db.commit()
    return status


@router.post("/{business_id}/sync")
def sync(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    access.require(db, user, b, "gmb")
    try:
        out = gbp.sync_business(db, b)
    except Exception as exc:  # Google refused, did not answer, or the reading broke: never silent
        db.rollback()
        from ..services import failures
        failures.sync_failed(db, b, user.name, exc)  # the Sync History page says so, and the owner is told
        if isinstance(exc, gbp.GbpError):
            raise HTTPException(400, str(exc)) from exc
        if isinstance(exc, httpx.HTTPError):
            raise HTTPException(502, "Google did not answer. Try again in a few minutes.") from exc
        raise
    log(db, user.name, "gbp_synced", b.id, **out)
    db.commit()
    return out


# Audits
def _run_audits(db: Session, business_id: int, kinds: list[str] | None, plan: bool) -> None:
    b = db.get(Business, business_id)
    if not b:
        return
    found = audits.run_all(db, b, kinds)
    if plan:
        agent.plan_from_audits(db, b, [i for a in found if a.status == "done" for i in a.issues], audited=[a.kind for a in found if a.status == "done"])


@router.post("/{business_id}/audits", status_code=202)
def run_audits(body: AuditRunIn, tasks: BackgroundTasks, b: Business = Depends(get_business), user: User = Depends(current_user), db: Session = Depends(get_db)):
    log(db, user.name, "audit_started", b.id, kinds=body.kinds or audits.KINDS)
    db.commit()
    tasks.add_task(durable(_run_audits, b.id, body.kinds, True))
    return {"queued": body.kinds or audits.KINDS}


@router.get("/{business_id}/audits")
def list_audits(kind: str | None = None, limit: int = 30, offset: int = 0, slim: bool = False, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    q = select(Audit).where(Audit.business_id == b.id)
    if kind:
        q = q.where(Audit.kind == kind)
    return audits.page(db, q, limit, offset, slim)


@router.get("/{business_id}/audits/{audit_id}")
def get_audit(audit_id: int, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    a = db.get(Audit, audit_id)
    if not a or a.business_id != b.id:
        raise HTTPException(404, "Audit not found")
    return row(a)


# Schedules
@router.get("/{business_id}/schedules")
def get_schedules(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    found = list(db.scalars(select(Schedule).where(Schedule.business_id == b.id)))
    if not found:
        return rows(schedules.create_for_plan(db, b))
    if schedules.ensure_jobs(db, b):
        found = list(db.scalars(select(Schedule).where(Schedule.business_id == b.id)))
    return rows(found)


@router.put("/{business_id}/schedules")
def set_schedule(body: ScheduleIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    s = db.scalar(select(Schedule).where(Schedule.business_id == b.id, Schedule.job == body.job)) or Schedule(business_id=b.id, job=body.job)
    s.every, s.next_run_at = body.every, schedules.next_run(body.every)
    db.add(s)
    log(db, user.name, "schedule_changed", b.id, job=body.job, every=body.every)
    db.commit()
    return row(s)


# Reports
@router.get("/{business_id}/report")
def report(month: str | None = None, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    return reports.monthly_summary(db, b, month)


@router.get("/{business_id}/report.csv")
def report_csv(month: str | None = None, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    s = reports.monthly_summary(db, b, month)
    return Response(reports.csv_bytes(s), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{b.name}-{s["month"]}.csv"'})


@router.get("/{business_id}/report.pdf")
def report_pdf(month: str | None = None, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    s = reports.monthly_summary(db, b, month)
    return Response(reports.pdf(s), media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="{b.name}-{s["month"]}.pdf"'})


class OwnerIn(BaseModel):
    user_id: str  # the User.id (platform account id, or "crm:<id>") who will own and see this project


@router.put("/{business_id}/owner")
def set_owner(body: OwnerIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(require_admin)):
    """Admins hand a project to a team member: only the owner (and admins) can open it."""
    b.owner_id = body.user_id.strip()
    log(db, user.name, "business_owner_changed", b.id, owner=b.owner_id)
    db.commit()
    return {"id": b.id, "owner_id": b.owner_id}


class ManagersIn(BaseModel):
    emails: list[str] = Field(default_factory=list, max_length=50)


def _managers(db: Session, b: Business) -> dict:
    return {"managers": sorted(db.scalars(select(BusinessManager.email).where(BusinessManager.business_id == b.id))),
            "also_has_access": sorted({e.lower() for e in (b.contact_email, b.connection.email if b.connection else None) if e})}


@router.get("/{business_id}/managers")
def get_managers(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Emails with manager access: whoever signs in with one can open and fetch all of this project's data. The project's contact email and the email of its linked Google account always have it."""
    return _managers(db, b)


@router.put("/{business_id}/managers")
def set_managers(body: ManagersIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    if not (user.sees_all or b.owner_id == user.id):
        raise HTTPException(403, "Only the project's owner or an admin can change who manages it.")
    want = {e.strip().lower() for e in body.emails if "@" in e}
    have = {m.email: m for m in db.scalars(select(BusinessManager).where(BusinessManager.business_id == b.id))}
    for e, m in have.items():
        if e not in want:
            db.delete(m)
    for e in want - set(have):
        db.add(BusinessManager(business_id=b.id, email=e))
    log(db, user.name, "business_managers_changed", b.id, count=len(want))
    db.commit()
    return _managers(db, b)
