"""Per-business schedules and the job runner the scheduler calls."""
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import SessionLocal, release_connection
from ..errors import DataUnavailable
from ..models import Business, Schedule
from . import agent, notify, project_services, audits, gbp, geo, reports, organic, workplan
from .activity import log
from .playbook import get_playbook

INTERVALS = {"daily": 1, "weekly": 7, "fortnightly": 14, "monthly": 30}
JOBS = ["full_audit", "rank_scan", "reviews", "posts", "technical", "report", "geo", "weekly_plan", "site_research", "site_crawl", "growth_daily", "growth_weekly", "growth_monthly", "autopilot", "seo_autopilot", "weekly_review", "indexing", "rank_tracking"]
# Jobs every plan gets even when the playbook saved before they existed has no entry for them.
JOB_DEFAULTS = {"weekly_plan": "weekly", "site_research": "monthly", "growth_daily": "daily", "growth_weekly": "weekly", "growth_monthly": "monthly", "autopilot": "daily", "seo_autopilot": "daily", "weekly_review": "weekly", "indexing": "daily", "rank_tracking": "daily"}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def next_run(every: str, after: datetime | None = None) -> datetime | None:
    days = INTERVALS.get(every)
    return (after or _now()) + timedelta(days=days) if days else None


def create_for_plan(db: Session, b: Business) -> list[Schedule]:
    plan = get_playbook(db).plan_schedules.get(b.plan or "Starter") or get_playbook(db).plan_schedules["Starter"]
    rows = []
    for job in JOBS:
        if not project_services.job_enabled(b, job):
            continue  # a service removed from the project
        every = plan.get(job, JOB_DEFAULTS.get(job, "off"))
        row = db.scalar(select(Schedule).where(Schedule.business_id == b.id, Schedule.job == job)) or Schedule(business_id=b.id, job=job)
        row.every = every
        row.next_run_at = next_run(every)
        db.add(row)
        rows.append(row)
    db.commit()
    return rows


def ensure_jobs(db: Session, b: Business) -> int:
    """Add the schedule rows a project lacks (new job types, older projects) without touching the ones a person already changed."""
    plan = get_playbook(db).plan_schedules.get(b.plan or "Starter") or get_playbook(db).plan_schedules["Starter"]
    have = {j for (j,) in db.execute(select(Schedule.job).where(Schedule.business_id == b.id))}
    n = 0
    for job in JOBS:
        if job not in have and project_services.job_enabled(b, job):
            every = plan.get(job, JOB_DEFAULTS.get(job, "off"))
            db.add(Schedule(business_id=b.id, job=job, every=every, next_run_at=_now() if job in JOB_DEFAULTS and every != "off" else next_run(every)))
            n += 1
    if n:
        db.commit()
    return n


def run_job(db: Session, s: Schedule) -> None:
    b = db.get(Business, s.business_id)
    if not b or b.status == "paused" or not project_services.job_enabled(b, s.job):
        return
    if b.connection_id:
        b.connection  # the Google account is read now (the reviews job needs it), so a later look at it does not take a connection again
    release_connection(db)  # the job's slow work (Google, the AI, the website) starts with no connection in use; each step takes one again when it reads or saves
    if s.job in ("growth_daily", "growth_weekly", "growth_monthly"):
        from . import growth_plan
        growth_plan.run_job(db, b, s.job)  # the job decides what to roll: it never creates duplicates
    elif s.job == "indexing":
        from . import indexing
        indexing.run_auto(db, b)  # does nothing unless automatic indexing is switched on for the project
        if b.website:  # the Search Insights page opens from stored results: keep the cheap ones fresh (only when old, only what is useful, never PageSpeed)
            from . import search_insights
            try:
                search_insights.refresh_if_stale(b.id, ("insights",) * bool(b.connection_id) + ("files",))
            except Exception as exc:  # noqa: BLE001
                log(db, "scheduler", "search_insights_skipped", b.id, error=str(exc)[:200])
    elif s.job == "seo_autopilot":
        from . import seo_autopilot
        if seo_autopilot.settings(b)["enabled"] and not (b.seo_autopilot or {}).get("paused"):  # the agent's own turn: it starts by itself, works through what is left, and comes back (see wake_after)
            seo_autopilot.start_in_background(b.id, scheduled=True)
    elif s.job == "weekly_review":
        from . import weekly_review
        weekly_review.send_digest(db, b)  # only to the addresses chosen on the SEO Autopilot page
    elif s.job == "autopilot":
        from . import gmb_engine, gmb_month
        gmb_engine.run(db, b)  # reads Google, checks and drafts, each step at its own pace (only when automation is on); never publishes
        try:
            gmb_month.remember(db, b)  # the month's plan is saved, with how far it is
        except Exception as exc:  # noqa: BLE001 - the day's work is done; the plan is read again tomorrow or when the page is opened
            db.rollback()
            log(db, "scheduler", "gmb_plan_skipped", b.id, error=str(exc)[:200])
    elif s.job == "full_audit":
        found = audits.run_all(db, b)
        agent.plan_from_audits(db, b, [i for a in found if a.status == "done" for i in a.issues], audited=[a.kind for a in found if a.status == "done"])
    elif s.job == "rank_tracking":
        from . import rank_tracker, seo_autopilot
        if not seo_autopilot.settings(b)["enabled"]:
            return  # automation runs only for a project a person switched on
        try:
            rank_tracker.sync(db, b)  # day-by-day positions per keyword and per page, read from Search Console
        except organic.RankCheckError as exc:
            log(db, "scheduler", "rank_tracking_skipped", b.id, error=str(exc)[:200])
    elif s.job == "rank_scan":
        audits.run(db, b, "rankings")
        if b.website:  # the organic positions too (Search Console), so the history grows without anyone pressing a button
            try:
                organic.check(db, b)
            except organic.RankCheckError as exc:
                log(db, "scheduler", "rank_check_skipped", b.id, error=str(exc)[:200])
    elif s.job == "technical":
        audits.run(db, b, "technical")
    elif s.job == "reviews":
        if b.connection and b.gbp_location:
            try:
                out = gbp.sync_business(db, b, days=7)
            except Exception as exc:
                db.rollback()
                from . import failures
                failures.sync_failed(db, b, "automatic", exc)
                raise
            log(db, "automatic", "gbp_synced", b.id, **out)
        from . import autopilot
        st = autopilot.settings(b)
        if st["replies"]:  # "Review replies" switched off stops this job too
            from . import auto_publish
            before = auto_publish.mark(db)
            agent.draft_review_replies(db, b, st["language"])
            auto_publish.run(db, b, before)
    elif s.job == "posts":
        from . import autopilot
        if not autopilot.settings(b)["enabled"]:  # Autopilot plans the week itself when it is on
            agent.draft_weekly_post(db, b)
    elif s.job == "report":
        reports.send_monthly(db, b)
    elif s.job == "geo":
        geo.run_prompts(db, b)
    elif s.job == "weekly_plan":
        workplan.weekly_cycle(db, b)
    elif s.job == "site_research":
        workplan.research_cycle(db, b)
    elif s.job == "site_crawl":  # the Site Audit settings' own schedule
        a = audits.run(db, b, "onpage")
        if (b.audit_config or {}).get("email") and a.status == "done" and b.contact_email:
            n = len(a.issues or [])
            notify.send_email(b.contact_email, f"Site audit finished: {b.name}", f"The scheduled site audit of {b.website} is complete.\nScore: {a.score}/100. Issues found: {n}.\nOpen Site Audit to see them.")


TICK_BUDGET_SECONDS = 240


def run_due(db: Session, limit: int = 20, budget_seconds: float = TICK_BUDGET_SECONDS) -> int:
    """Run every schedule whose time has come (oldest first). No new job is started once the budget is spent: one project's slow audit must not hold every other project's jobs
    for the rest of the tick. What was not started stays due and goes first on the next tick."""
    import time
    began = time.monotonic()
    due = [s.id for s in db.scalars(select(Schedule).where(Schedule.every != "off", Schedule.next_run_at.is_not(None), Schedule.next_run_at <= _now()).order_by(Schedule.next_run_at).limit(limit))]
    release_connection(db)
    ran = 0
    for schedule_id in due:
        if ran and time.monotonic() - began > budget_seconds:
            break
        # every job has a session of its own: a failing job rolls back only itself, and one job's slow call never keeps the tick's session (and its connection) busy
        with SessionLocal() as job_db:
            s = job_db.get(Schedule, schedule_id)
            if s is None or s.every == "off":
                continue
            ran += 1
            try:
                run_job(job_db, s)
                s.last_status, s.last_error = "ok", None
            except DataUnavailable as exc:  # a key is not set up: the job is skipped (and says why), never run on invented data
                job_db.rollback()
                s.last_status, s.last_error = "skipped", exc.message[:500]
                log(job_db, "scheduler", "job_skipped", s.business_id, job=s.job, reason=exc.message[:200])
            except Exception as exc:
                job_db.rollback()
                s.last_status, s.last_error = "failed", str(exc)[:500]
                log(job_db, "scheduler", "job_failed", s.business_id, job=s.job, error=str(exc)[:200])
            s.last_run_at = _now()
            s.next_run_at = next_run(s.every)
            if s.job == "seo_autopilot" and s.last_status == "ok":  # 24/7: the agent comes back in minutes while it has work, not only once a day
                try:
                    from . import seo_autopilot
                    bb = job_db.get(Business, s.business_id)
                    if bb is not None and seo_autopilot.settings(bb)["enabled"]:
                        s.next_run_at = _now() + timedelta(minutes=seo_autopilot.wake_after(job_db, bb))
                except Exception:  # noqa: BLE001 - the daily time stays
                    job_db.rollback()
            job_db.add(s)
            job_db.commit()
    db.expire_all()  # the jobs saved their results in their own sessions: whatever this session had loaded is read again when it is next needed
    agent.auto_apply_pending(db)
    return ran
