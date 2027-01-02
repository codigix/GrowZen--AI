"""SEO platform API (FastAPI). Separate service from the CRM: own database, own process.

Run:  uvicorn app.main:app --port 8000
Docs: http://localhost:8000/docs
"""
import asyncio
import logging
import sys
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

# Ensure backend root is on sys.path for sibling packages like keyword_explorer
_backend_root = Path(__file__).resolve().parent.parent
if str(_backend_root) not in sys.path:
    sys.path.insert(0, str(_backend_root))

from keyword_explorer.api.routes.keywords import router as keyword_explorer_router
from keyword_explorer.services.keyword_engine import keyword_engine

from .competitors import audit_router as competitor_audits, intel_router as competitor_research, router as competitors
from .auth import current_user
from .backlinks import router as backlinks
from .backlinks.crawler_api import biz_router as crawler_biz_router, router as crawler_router
from .backlinks.hub_router import router as hub_router
from .routers.blog_flow import router as blog_flow_router
from .routers.fix_plan import router as fix_plan_router
from .routers.sidebar_health import router as sidebar_health_router
from .backlinks.router import lookup_router, outcomes_router, watch_router
from .config import get_settings
from .db import SessionLocal, async_engine, engine
from .routers import signup, agent, articles, assistant, auth, businesses, connections, copilot, discover, growth, html_site, intake, keyword_planner, keyword_trends, leads, gbp_manage, lighthouse, profile, react_site, seo, site_integration, system, website, workplan, tools, project_access
from . import startup_state
from .services import jobs, lighthouse_runner, schema, scheduler

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
# httpx logs every request URL at INFO, and PageSpeed Insights takes the API key in the query string.
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)
settings = get_settings()
from . import security_headers  # noqa: E402
security_headers.startup_checks(settings)  # weak SECRET_KEY / wildcard CORS stop the server in every environment


@asynccontextmanager
async def lifespan(_: FastAPI):
    with SessionLocal() as _db:
        security_headers.check_encryption_key(_db, settings)  # outside the try below on purpose: this one must stop the start
    startup_state.clear()
    log = logging.getLogger("seo")

    def step(name: str, fn) -> None:
        """Each start-up step on its own: one failing must not silently skip the ones after it, and it must be visible (log + /status)."""
        db = SessionLocal()
        try:
            fn(db)
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            log.error("Start-up step '%s' FAILED: %s", name, exc)
            startup_state.record(name, exc)
        finally:
            db.close()

    def schema_step(_db):
        if settings.schema_auto_sync and not schema.is_current(engine):
            schema.sync(engine)
            schema.mark_current(engine)

    def owners_step(db):
        from .deps import backfill_owners
        backfill_owners(db)
    step("schema update", schema_step)
    step("admin account", lambda db: auth.seed_admin(db, settings))
    step("project owners", owners_step)
    from .services import autopilot as _autopilot
    step("approval rules", _autopilot.enforce)
    from .services import durable as _durable
    step("restart interrupted background jobs", _durable.resume_all)  # first: the cleanups below leave the rows of these jobs alone
    step("interrupted Lighthouse audits", lighthouse_runner.recover_interrupted)
    step("interrupted jobs", lambda db: jobs.recover_stale(db, startup=True))
    scheduler.start()

    t0 = time.perf_counter()
    try:
        from .routers.sidebar_health import warm_imports as _warm_sidebar_health_imports
        await asyncio.to_thread(_warm_sidebar_health_imports)  # a plain import blocks the thread, not the event loop
        log.info("Sidebar Health import warm-up took %.0f ms", (time.perf_counter() - t0) * 1000)
    except Exception as exc:  # noqa: BLE001 - the first request would pay this cost instead; never let it block startup
        log.error("Sidebar Health import warm-up FAILED after %.0f ms: %s", (time.perf_counter() - t0) * 1000, exc)
        startup_state.record("sidebar-health import warm-up", exc)

    t0 = time.perf_counter()
    try:
        from .services.flow import warm_imports as _warm_flow_imports
        await asyncio.to_thread(_warm_flow_imports)
        log.info("Flow import warm-up took %.0f ms", (time.perf_counter() - t0) * 1000)
    except Exception as exc:  # noqa: BLE001 - the first request would pay this cost instead; never let it block startup
        log.error("Flow import warm-up FAILED after %.0f ms: %s", (time.perf_counter() - t0) * 1000, exc)
        startup_state.record("flow import warm-up", exc)

    def _warm_dashboard() -> None:  # the dashboard's journeys are worked out once, in the background, so the first page load after a start is quick
        from sqlalchemy import select as _select
        from .db import SessionLocal as _S
        from .models import Business as _B
        from .routers import flow as _flow
        from .services import lifecycle as _life
        if _life.STOP.wait(5):  # shutdown before the head start began
            return
        with _S() as _db:  # the connection is returned before the slow work: each journey uses a session of its own
            _ids = list(_db.scalars(_select(_B.id).order_by(_B.id.desc()).limit(_flow.WARM_MAX)))
        for _i in range(0, len(_ids), 12):  # a few at a time, so a shutdown does not wait for hundreds of projects
            if _life.STOP.is_set():
                return
            _flow._work_out(_ids[_i:_i + 12])
    from .services import lifecycle as _lifecycle
    _lifecycle.reset()
    _lifecycle.run_single("dashboard-warmup", _warm_dashboard)  # only a head start: a failure is logged and nothing else
    yield
    _lifecycle.stop_all()
    from .backlinks import stop as backlink_stop
    backlink_stop.STOP.set()  # let a running crawl finish its current page and leave, so shutdown does not hang
    scheduler.stop()
    lighthouse_runner.stop()
    _durable.stop()  # the heartbeat thread: jobs still running go quiet and another process takes them over
    from .services import inflight as _inflight
    _inflight.stop()
    await keyword_engine.aclose()
    if async_engine is not None:
        await async_engine.dispose()


app = FastAPI(title=settings.app_name, version="1.0.0", lifespan=lifespan, **security_headers.docs_kwargs(settings))


from fastapi.responses import JSONResponse  # noqa: E402
from .errors import DataUnavailable  # noqa: E402


from .services.preflight import PreflightError  # noqa: E402


@app.exception_handler(PreflightError)
async def _preflight(_request, exc: PreflightError):
    """The text, link or number belongs to another project (or may not be public): refused before it is queued or sent."""
    return JSONResponse(status_code=422, content={"detail": str(exc), "code": "preflight"})


@app.exception_handler(DataUnavailable)
async def _data_unavailable(_request, exc: DataUnavailable):
    """A real data source is not set up: say what to set up (503), never answer with invented numbers."""
    return JSONResponse(status_code=503, content={"detail": exc.message, "code": "data_unavailable"})

# max_age is short on purpose: browsers cache a preflight answer, and a stale one (from another process that held this port) would keep failing PATCH for 10 minutes.
from starlette.middleware.gzip import GZipMiddleware  # noqa: E402
app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=6)  # JSON compresses ~10x: far less to send on every page. Level 6 (Starlette's default is 9): profiled at roughly half the CPU time of level 9 for similar-sized payloads, with a small increase in bytes sent.
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_list, allow_credentials=True, allow_methods=["*"], allow_headers=["*"], max_age=30)
security_headers.install(app, settings)  # security headers + cross-site request check (outside CORS)


class _ReportFilterMiddleware:
    """Keeps the period, country and location chosen in the page header (rf_* query parameters) for the whole request, including its worker thread."""

    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and b"rf_" in scope.get("query_string", b""):
            from urllib.parse import parse_qsl  # noqa: PLC0415

            from .services import report_filter  # noqa: PLC0415
            token = report_filter.set_current(report_filter.parse(dict(parse_qsl(scope["query_string"].decode("latin-1")))))
            try:
                await self.inner(scope, receive, send)
            finally:
                report_filter.reset(token)
            return
        await self.inner(scope, receive, send)


app.add_middleware(_ReportFilterMiddleware)
from .request_timing import TimingMiddleware  # noqa: E402
app.add_middleware(TimingMiddleware)

for r in (system, auth, signup, businesses, profile, gbp_manage, growth, seo, assistant, leads, intake, connections, discover, agent, copilot, website, lighthouse, keyword_trends, keyword_planner, articles, site_integration, react_site, html_site, competitors, competitor_audits, competitor_research, backlinks, workplan, tools, project_access):
    app.include_router(r.router, prefix=settings.api_prefix)

app.include_router(lookup_router, prefix=settings.api_prefix)
app.include_router(crawler_router, prefix=settings.api_prefix)
app.include_router(crawler_biz_router, prefix=settings.api_prefix)
app.include_router(hub_router, prefix=settings.api_prefix)
app.include_router(blog_flow_router, prefix=settings.api_prefix)
app.include_router(sidebar_health_router, prefix=settings.api_prefix)
app.include_router(fix_plan_router, prefix=settings.api_prefix)
from .routers.keyword_workspace import router as keyword_workspace_router  # noqa: E402
app.include_router(keyword_workspace_router, prefix=settings.api_prefix)
from .routers.keyword_mapping import router as keyword_mapping_router  # noqa: E402
app.include_router(keyword_mapping_router, prefix=settings.api_prefix)
app.include_router(outcomes_router, prefix=settings.api_prefix)
app.include_router(watch_router, prefix=settings.api_prefix)

from .routers import review_link  # noqa: E402
from .routers import review_requests as review_requests_router  # noqa: E402
from .routers import photo_requests as photo_requests_router  # noqa: E402
from .routers import client_report  # noqa: E402
from .routers import gbp_post_image  # noqa: E402
from .routers import area_ranks  # noqa: E402
from .routers import gbp_portfolio  # noqa: E402
from .routers import maps_public  # noqa: E402
from .routers import gbp_audit as gbp_audit_router  # noqa: E402
from .routers import indexing as indexing_router  # noqa: E402
from .routers import search_insights as search_insights_router  # noqa: E402
from .routers import growth_plan as growth_plan_router  # noqa: E402
from .routers import autopilot as autopilot_router  # noqa: E402
from .seo_autopilot import router as seo_autopilot_router  # noqa: E402
from .routers import site_changes as site_changes_router  # noqa: E402
from .routers import project_setup as project_setup_router  # noqa: E402
from .routers import blog_publishing_settings as blog_publishing_router  # noqa: E402
from .routers import social as social_router  # noqa: E402
from .routers import review as review_router  # noqa: E402
from .routers import backlink_check as backlink_check_router  # noqa: E402
from .routers import flow as flow_router  # noqa: E402
app.include_router(flow_router.router, prefix=settings.api_prefix)
app.include_router(flow_router.projects_router, prefix=settings.api_prefix)
app.include_router(backlink_check_router.router, prefix=settings.api_prefix)
app.include_router(autopilot_router.router, prefix=settings.api_prefix)
app.include_router(seo_autopilot_router.router, prefix=settings.api_prefix)
app.include_router(site_changes_router.router, prefix=settings.api_prefix)
app.include_router(project_setup_router.router, prefix=settings.api_prefix)
app.include_router(blog_publishing_router.router, prefix=settings.api_prefix)
app.include_router(social_router.router, prefix=settings.api_prefix)
app.include_router(review_router.router, prefix=settings.api_prefix)
app.include_router(growth_plan_router.router, prefix=settings.api_prefix)
app.include_router(growth_plan_router.overview_router, prefix=settings.api_prefix)
from .routers import sector_plan as sector_plan_router  # noqa: E402
app.include_router(sector_plan_router.router, prefix=settings.api_prefix)
from .routers import page_xray_lighthouse  # noqa: E402
app.include_router(page_xray_lighthouse.router, prefix=settings.api_prefix)
from .routers import dev_audit  # noqa: E402
from .routers import gmb_dev_audit  # noqa: E402
app.include_router(dev_audit.router, prefix=settings.api_prefix)
app.include_router(dev_audit.public_router, prefix=settings.api_prefix)
app.include_router(gmb_dev_audit.router, prefix=settings.api_prefix)
app.include_router(gmb_dev_audit.public_router, prefix=settings.api_prefix)
from .routers import audit_shot  # noqa: E402
app.include_router(audit_shot.router, prefix=settings.api_prefix)
from .routers import page_xray  # noqa: E402
app.include_router(page_xray.router, prefix=settings.api_prefix)
from .routers import page_xray_history  # noqa: E402
app.include_router(page_xray_history.router, prefix=settings.api_prefix)
from .routers import gbp_reports  # noqa: E402
app.include_router(gbp_reports.router, prefix=settings.api_prefix)
from .routers import gbp_local_seo  # noqa: E402
app.include_router(gbp_local_seo.router, prefix=settings.api_prefix)
from .routers import gbp_ai  # noqa: E402
app.include_router(gbp_ai.router, prefix=settings.api_prefix)
from .routers import gbp_tasks  # noqa: E402
app.include_router(gbp_tasks.router, prefix=settings.api_prefix)
from .routers import gbp_sync  # noqa: E402
app.include_router(gbp_sync.router, prefix=settings.api_prefix)
from .routers import gmb_engine  # noqa: E402
app.include_router(gmb_engine.router, prefix=settings.api_prefix)
from .routers import gmb_quick  # noqa: E402
app.include_router(gmb_quick.router, prefix=settings.api_prefix)
from .routers import free_audit as free_audit_router  # noqa: E402
app.include_router(free_audit_router.router, prefix=settings.api_prefix)
from .routers import public_growth as public_growth_router  # noqa: E402
app.include_router(public_growth_router.router, prefix=settings.api_prefix)
from .routers import gbp_competitors  # noqa: E402
app.include_router(gbp_competitors.router, prefix=settings.api_prefix)
from .routers import citations_manage  # noqa: E402
app.include_router(citations_manage.router, prefix=settings.api_prefix)
from .routers import notifications  # noqa: E402
app.include_router(notifications.router, prefix=settings.api_prefix)
from .routers import gbp_create  # noqa: E402
app.include_router(gbp_create.router, prefix=settings.api_prefix)
from .routers import gbp_location  # noqa: E402
app.include_router(gbp_location.router, prefix=settings.api_prefix)
app.include_router(review_link.router, prefix=settings.api_prefix)
app.include_router(review_requests_router.router, prefix=settings.api_prefix)
app.include_router(photo_requests_router.router, prefix=settings.api_prefix)
app.include_router(photo_requests_router.public_router, prefix=settings.api_prefix)
app.include_router(maps_public.router, prefix=settings.api_prefix)
app.include_router(gbp_audit_router.router, prefix=settings.api_prefix)
app.include_router(indexing_router.router, prefix=settings.api_prefix)
app.include_router(search_insights_router.router, prefix=settings.api_prefix)
app.include_router(review_link.public_router, prefix=settings.api_prefix)
app.include_router(client_report.router, prefix=settings.api_prefix)
app.include_router(gbp_portfolio.router, prefix=settings.api_prefix)
app.include_router(client_report.growth_router, prefix=settings.api_prefix)
app.include_router(client_report.public_router, prefix=settings.api_prefix)
app.include_router(gbp_post_image.public_router, prefix=settings.api_prefix)
app.include_router(area_ranks.router, prefix=settings.api_prefix)
from .routers import chatgpt_business  # noqa: E402
for _r in (chatgpt_business.router, chatgpt_business.overview_router, chatgpt_business.public_router, chatgpt_business.alias_router): app.include_router(_r, prefix=settings.api_prefix)
from .routers import gbp_admin  # noqa: E402
app.include_router(gbp_admin.router, prefix=settings.api_prefix)

from .routers import analytics_by_email  # noqa: E402
app.include_router(analytics_by_email.router, prefix=settings.api_prefix)

from .routers import ga4_by_email  # noqa: E402
app.include_router(ga4_by_email.router, prefix=settings.api_prefix)

from .routers.site_authority import router as site_authority_router  # noqa: E402
app.include_router(site_authority_router, prefix=settings.api_prefix)
from .routers.rnd_report import router as rnd_report_router  # noqa: E402
app.include_router(rnd_report_router, prefix=settings.api_prefix)
from .routers.apify_usage import router as apify_usage_router  # noqa: E402
app.include_router(apify_usage_router, prefix=settings.api_prefix)
from .routers.keyword_ideas import router as keyword_ideas_router  # noqa: E402
app.include_router(keyword_ideas_router, prefix=settings.api_prefix)
from .routers.page_seo import router as page_seo_router  # noqa: E402
app.include_router(page_seo_router, prefix=settings.api_prefix)

# Keyword Explorer endpoints (/api/keywords)
# Signed-in users only: it calls external suggestion engines on our server's behalf, so it must not be open to the internet.
app.include_router(keyword_explorer_router, dependencies=[Depends(current_user)])

# Production: serve the built frontend (frontend/dist) from the same address as the API.
_dist = (Path(__file__).resolve().parent.parent / settings.frontend_dist).resolve()
if (_dist / "index.html").is_file():
    @app.get("/{path:path}", include_in_schema=False)
    def frontend(path: str):
        if path.startswith(settings.api_prefix.strip("/")) or path.startswith("api/"):
            raise HTTPException(404, "Not found")
        f = (_dist / path).resolve()
        return FileResponse(f if f.is_file() and _dist in f.parents else _dist / "index.html")
