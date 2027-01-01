from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..auth import User, current_user, require_admin
from .. import startup_state
from ..config import get_settings
from ..db import get_db
from ..models import AppUser
from ..services.passwords import is_known_default_for
from ..services import ai, lighthouse

router = APIRouter(tags=["system"])


@router.get("/health")
def health():
    return {"ok": True}


@router.get("/me")
def me(user: User = Depends(current_user)):
    """The signed-in user, and whether their password is one that was published in the source (the page then forces a change).
    must_change_password comes from the auth cache (auth._seo_user*): it is scrypt-verified once per cache refresh there, not on every call here."""
    return user.__dict__ | {"is_admin": user.is_admin, "can_enrol_2fa": user.source == "seo" and get_settings().two_factor_enabled}


@router.get("/status")
def status(_: User = Depends(current_user)):
    """What is connected, so the UI can say which data is live and which is sample."""
    s = get_settings()
    return {
        "startup_problems": list(startup_state.PROBLEMS),  # steps that failed when the server started (empty = all fine)
        "ai": {"configured": ai.is_configured(), "provider": s.ai_provider},
        "google_oauth": s.google_oauth_enabled,
        "pagespeed_key": bool(s.pagespeed_api_key),
        "lighthouse_local": s.lighthouse_local_enabled and lighthouse.is_available(),
        "places_key": bool(s.google_places_api_key or s.google_api_key),
        "search_console": True,  # read per project through its linked Google account (see Integrations)
        "google_ads": s.google_ads_enabled,
        # Where rank grids come from: the Google Places API.
        "rank_source": "google_places" if (s.google_places_api_key or s.google_api_key) else "unavailable",
        "intake_imap": s.imap_enabled,
        "intake_webhook": bool(s.intake_webhook_token),
        "smtp": bool(s.smtp_host and s.smtp_from),
        "geo_engines": [n for n, k in [("Gemini", s.gemini_api_key), ("Groq", s.groq_api_key), ("NVIDIA", s.nvidia_api_key), ("Claude", s.anthropic_api_key)] if k],
        "scheduler": s.scheduler_enabled,
        "google_trends": s.google_trends_enabled,
    }


@router.get("/system/data-sources")
def data_sources(db: Session = Depends(get_db), _: User = Depends(current_user)):
    """Every source the software takes values from, what it provides, the pages that show it and whether it is switched on (never a key)."""
    from ..services import data_sources as ds  # noqa: PLC0415
    s = get_settings()
    return {"sources": ds.registry(s, db)}


@router.get("/system/diagnostics")
def diagnostics(db: Session = Depends(get_db), user: User = Depends(require_admin)):
    """What is wrong or stuck, in plain facts: unfinished runs, failing schedules, the task backlog, missing keys,
    accounts on the published password, how much of the data is sample, and database drift."""
    from sqlalchemy import func, select  # noqa: PLC0415

    from ..db import engine  # noqa: PLC0415
    from ..models import AgentTask, Audit, Schedule  # noqa: PLC0415
    from ..services import jobs, schema  # noqa: PLC0415
    from ..services.scheduler import LAST_TICK  # noqa: PLC0415

    s = get_settings()
    stuck = [{"id": a.id, "kind": a.kind, "status": a.status, "since": (a.updated_at or a.created_at).isoformat()} for a in db.scalars(select(Audit).where(Audit.status.in_(("queued", "running"))).order_by(Audit.id.desc()).limit(50))]
    failing = [{"business_id": x.business_id, "job": x.job, "error": (x.last_error or "")[:160]} for x in db.scalars(select(Schedule).where(Schedule.last_status == "failed"))]
    tasks = dict(db.execute(select(AgentTask.status, func.count()).group_by(AgentTask.status)).all())
    audits_total = db.scalar(select(func.count()).select_from(Audit)) or 0
    sample = db.scalar(select(func.count()).select_from(Audit).where(Audit.data_source == "sample")) or 0
    published = [u.email for u in db.scalars(select(AppUser)) if is_known_default_for(u.id, u.password_hash)]
    problems = []
    if stuck:
        problems.append(f"{len(stuck)} run(s) still marked running or queued: if the server restarted, they are dead and will be marked failed.")
    if failing:
        problems.append(f"{len(failing)} scheduled job(s) failed on their last run.")
    if tasks.get("pending", 0) > 50:
        problems.append(f"{tasks['pending']} AI changes are waiting: run Triage on the Autonomous AI Agents page.")
    if published:
        problems.append("These accounts use the password that was published in the source: " + ", ".join(published))
    if not ai.is_configured():
        problems.append("No AI model is configured: drafts, replies and the assistant use rules only.")
    if not (s.google_places_api_key or s.google_api_key):
        problems.append("GOOGLE_PLACES_API_KEY is not set: competitor research and Maps rank checks are off.")
    if not s.google_ads_enabled:
        problems.append("Google Ads (GOOGLE_ADS_*) is not set: keyword volumes, Keyword Overview and questions are off.")
    # is_current() is the same model-fingerprint check used at start-up: when it is true, the last sync() left the
    # database matching the models, so there can be no drift, and the ~62-table introspection in drift() is skipped.
    drift = {"missing_tables": [], "missing_columns": {}} if schema.is_current(engine) else schema.drift(engine)
    if drift["missing_tables"] or drift["missing_columns"]:
        problems.append("The database is missing tables or columns the app expects.")
    return {"problems": problems, "stuck_runs": stuck, "failing_schedules": failing, "tasks": tasks, "scheduler": {"enabled": s.scheduler_enabled, "last_tick": LAST_TICK},
            "providers": {"ai": ai.is_configured(), "google_ads": s.google_ads_enabled, "pagespeed": bool(s.pagespeed_api_key), "places": bool(s.google_places_api_key or s.google_api_key),
                          "google_oauth": s.google_oauth_enabled, "smtp": bool(s.smtp_host and s.smtp_from)},
            "data": {"audits": audits_total, "sample_share": round(sample / audits_total * 100) if audits_total else 0}, "accounts_on_published_password": published, "schema_drift": drift}
