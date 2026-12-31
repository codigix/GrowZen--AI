"""Background scheduler: every tick it reads the onboarding mailbox, runs the pipeline for new
emails, runs due per-business jobs, and applies autopilot tasks. Run one instance only."""
import logging
from datetime import datetime, timezone

from apscheduler.schedulers.background import BackgroundScheduler
from sqlalchemy import select, text

from ..config import get_settings
from ..db import SessionLocal, release_connection
from . import intake, jobs, locks, pipeline, schedules, site_publish

log = logging.getLogger("seo.scheduler")
_scheduler: BackgroundScheduler | None = None
TICK_LOCK_KEY = 7310042


LAST_TICK: dict[str, object] = {"at": None, "result": None}


def tick() -> dict[str, int]:
    db = SessionLocal()
    out = {"emails": 0, "onboarded": 0, "jobs": 0, "recovered": 0, "posts": 0}
    lock = locks.AdvisoryLock(db.get_bind(), TICK_LOCK_KEY)  # two processes must never run the same jobs twice; the lock has its own connection and cannot leak
    try:
        if not lock.acquired:
            return out
        out["recovered"] = jobs.recover_stale(db)
        try:
            from . import lighthouse_runner
            out["recovered"] += lighthouse_runner.recover_interrupted(db)  # audits whose process died (the start-up pass only sees the ones that are already quiet)
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            log.warning("Lighthouse recovery failed: %s", exc)
        jobs.prune(db)
        release_connection(db)  # housekeeping is saved: the tick's session holds no connection between its stages
        try:
            out["emails"] = len(intake.poll_imap(db))
        except Exception as exc:
            log.warning("IMAP poll failed: %s", exc)
        release_connection(db)
        out["onboarded"] = pipeline.process_waiting(db)
        release_connection(db)
        try:  # projects created before a job type existed get its schedule row (weekly plan, monthly site research)
            from ..models import Business
            for b in db.scalars(select(Business).where(Business.status != "paused")):
                schedules.ensure_jobs(db, b)
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            log.warning("Schedule backfill failed: %s", exc)
        out["jobs"] = schedules.run_due(db)
        release_connection(db)
        out["posts"] = site_publish.run_due_scheduled(db)  # blog posts held for a chosen time
        release_connection(db)
        try:
            from . import google_changes
            google_changes.run_due(db)  # tell the owner when Google shows an edit that was waiting for its review
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            log.warning("Google changes check failed: %s", exc)
        try:
            from . import competitor_analysis
            competitor_analysis.run_scheduled(db)  # retries and refreshes of competitors, by each project's settings
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            log.warning("Competitor refresh failed: %s", exc)
        try:
            from . import review_requests
            review_requests.send_due(db)  # review emails that wait, and the one reminder
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            log.warning("Review request emails failed: %s", exc)
        try:
            from . import client_notice
            client_notice.send_due(db)  # clients are told what changed on their profile
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            log.warning("Client change notices failed: %s", exc)
        try:
            from . import autopilot
            out["posts"] += autopilot.publish_due(db)  # Google posts and photos a person approved for a time
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            log.warning("Autopilot publisher failed: %s", exc)
    finally:
        lock.release()
        db.close()
        LAST_TICK.update(at=datetime.now(timezone.utc).isoformat(), result=out)
    return out


def bot_tick() -> None:
    """Sync backlinks from our own crawler server (separate job). Nothing is crawled in this process: each business whose interval has elapsed reads its links from the crawler."""
    from ..backlinks import bot, router as bl_router
    db = SessionLocal()
    try:
        bot.run_due(db)
        from ..backlinks import outcomes, watch
        outcomes.measure_due(db)
        watch.run_due(db, bl_router.get_fetcher())  # weekly competitor visits (each business only when a week has passed)
    except Exception as exc:
        log.warning("Backlink bot tick failed: %s", exc)
    finally:
        db.close()


def posts_tick() -> int:
    """Articles scheduled in GrowZen, checked every minute (the main tick is slower). Rows are claimed one by one, so
    this and the main tick can never publish the same post twice."""
    db = SessionLocal()
    try:
        n = site_publish.run_due_scheduled(db)
        from . import autopilot
        from . import social
        return n + autopilot.publish_due(db) + social.publish_due(db)  # approved Google and social posts go out within a minute of their time
    except Exception as exc:
        log.warning("Scheduled posts tick failed: %s", exc)
        return 0
    finally:
        db.close()


def start() -> None:
    global _scheduler
    s = get_settings()
    if not s.scheduler_enabled or _scheduler:
        return
    _scheduler = BackgroundScheduler(timezone="UTC")
    _scheduler.add_job(tick, "interval", seconds=s.scheduler_tick_seconds, id="seo-tick", max_instances=1, coalesce=True)
    _scheduler.add_job(posts_tick, "interval", seconds=s.scheduled_posts_tick_seconds, id="scheduled-posts", max_instances=1, coalesce=True)
    if s.backlink_bot_auto_enabled:
        _scheduler.add_job(bot_tick, "interval", seconds=60, id="backlink-bot", max_instances=1, coalesce=True)
    _scheduler.start()
    log.info("Scheduler started (every %ss)", s.scheduler_tick_seconds)


def stop() -> None:
    global _scheduler
    if _scheduler:
        _scheduler.shutdown(wait=False)
        _scheduler = None
