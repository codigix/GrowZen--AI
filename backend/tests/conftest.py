"""Tests run on a throwaway SQLite database with no network: providers fall back to sample
data, PageSpeed and the crawler are stubbed, AI is off."""
import os
import tempfile
import time

_db = os.path.join(tempfile.mkdtemp(), "test.db")
# To run the suite on PostgreSQL:  TEST_DATABASE_URL=postgresql+psycopg://user:pass@localhost/seo_test  python -m pytest
# The tables are created and DROPPED by the tests, so the database name must contain "test" or the run is refused.
_test_url = os.environ.get("TEST_DATABASE_URL", "")
if _test_url and "test" not in _test_url.rsplit("/", 1)[-1].lower():
    raise RuntimeError("TEST_DATABASE_URL must point at a database whose name contains 'test': the suite drops every table when it finishes.")
os.environ.update({
    "DATABASE_URL": _test_url or f"sqlite:///{_db}",
    "CRM_JWT_SECRET": "test-secret-0123456789-abcdefghijklmnop",
    "CRM_API_URL": "",
    "SCHEDULER_ENABLED": "false", "BACKLINK_AUTOSTART": "false",
    **{k: "" for k in ["APIFY_KEY"] + [f"APIFY_KEY_{n}" for n in range(1, 16)]},  # the real Apify tokens in .env must never make a test spend credit
    "OPENAI_API_KEY": "", "GEMINI_API_KEY": "", **{f"GEMINI_API_KEY_{n}": "" for n in range(1, 11)}, "PERPLEXITY_API_KEY": "", "ANTHROPIC_API_KEY": "", "NVIDIA_API_KEY": "", "OPENAI_IMAGE_API_KEY": "", "CLOUDFLARE_API_TOKEN": "",
    "SERPER_API_KEY": "", **{f"SERPER_API_KEY_{n}": "" for n in range(1, 8)},
    "CRAWLER_URL": "", "CRAWLER_API_KEY": "",  # the real backlink crawler in .env must never be called by a test (the crawler tests switch a fake one on themselves)
    "PUBLIC_BASE_URL": "", "FRONTEND_URL": "http://localhost:3100", "COOKIE_SECURE": "false",  # the test client speaks plain http: a Secure cookie from the developer's .env would never be sent back
    "INTAKE_ALLOWED_SENDERS": "codigixinfotech.com", "INTAKE_WEBHOOK_TOKEN": "hook-token",
    "SITE_AUTODETECT": "false", "SMTP_HOST": "", "SECRET_KEY": "test-session-secret-0123456789-abcdef", "ADMIN_EMAIL": "", "ADMIN_PASSWORD": "",
    "PAGESPEED_API_KEY": "", "GOOGLE_PLACES_API_KEY": "", "GOOGLE_API_KEY": "", "TOKEN_ENCRYPTION_KEY": "aGol6LzAESrBGxyWgYQb0ObDl04ajkjTg_snnQRslJ4=",  # test-only key
    "LIGHTHOUSE_REPORTS_DIR": os.path.join(os.path.dirname(_db), "reports"), "LIGHTHOUSE_RATE_LIMIT_PER_MINUTE": "1000",
})

import jwt  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import models  # noqa: E402,F401
from app.db import Base, engine  # noqa: E402

# The suite DROPS every table when it finishes. If anything imported the app before this file, the engine still points at the database in .env: refuse before a single test runs.
if engine.url.render_as_string(hide_password=False) != os.environ["DATABASE_URL"]:
    raise RuntimeError(f"Refusing to run: the app is connected to {engine.url.render_as_string(hide_password=True)}, not to the test database.")

from app.main import app  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def schema():
    Base.metadata.create_all(engine)
    yield
    Base.metadata.drop_all(engine)


@pytest.fixture(autouse=True)
def _fresh_places_cache():
    from app.competitors import service
    service._places_cache.clear()  # one test's Serper answer must not answer the next


@pytest.fixture()
def client(monkeypatch):
    # No network in tests: PageSpeed and the crawler return canned results.
    from app.services import crawler, pagespeed
    monkeypatch.setattr(pagespeed, "run", lambda url, strategy="mobile": {
        "url": url, "strategy": strategy, "scores": {"seo": 83, "performance": 54, "accessibility": 88, "best_practices": 92},
        "seo_checks": [{"id": "meta-description", "title": "Document does not have a meta description", "description": "Write one.", "status": "fail", "display_value": ""}],
        "metrics": {"lcp": "4.1 s"}, "field": {}, "opportunities": [{"title": "Properly size images", "savings_ms": 1200, "description": ""}]})
    # Website scans run Lighthouse through the Lighthouse engine; here it is the canned PageSpeed result.
    from app.services import audits
    monkeypatch.setattr(audits, "run_lighthouse", lambda url, strategy="mobile": pagespeed.run(url, strategy))
    monkeypatch.setattr(crawler, "crawl", lambda url, max_pages=25, timeout=15, on_progress=None, options=None: {
        "start_url": url, "host": "example.in", "https": True, "robots_txt": True, "robots_blocks_all": False, "sitemap": False, "crawled": 1, "broken": [],
        "pages": [crawler.analyse_html(url, 200, "<html><head><title>Home</title></head><body><h1>Hi</h1><p>short</p></body></html>")]})
    token = jwt.encode({"sub": "48", "exp": int(time.time()) + 3600}, "test-secret-0123456789-abcdefghijklmnop", algorithm="HS256")
    c = TestClient(app)
    c.cookies.set("crm_session", token)
    return c


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    """The rate limiters count in the database for an hour, and every test is the same user: without this, the checks made by the tests before would use up the allowance of the ones after,
    and which tests failed would depend on where the hour's window happened to fall."""
    from sqlalchemy import delete

    from app.db import SessionLocal
    from app.models import RateHit
    with SessionLocal() as s:
        s.execute(delete(RateHit))
        s.commit()
    yield


@pytest.fixture(autouse=True)
def _quiet_pool_before_each_test():
    """A background job left by the test before may still hold a database connection for a moment; the tests that check "no connection is held" would then count it. Wait (at most 3 s) until the pool is idle."""
    import time

    from app.db import engine
    for _ in range(60):
        try:
            if engine.pool.checkedout() == 0:
                break
        except AttributeError:  # a pool that does not count its connections
            break
        time.sleep(0.05)
    yield


@pytest.fixture(autouse=True)
def _no_real_ai_calls(request, monkeypatch):
    """No test calls a real AI provider (the developer's keys in .env would spend credit, hit rate limits and hang the suite): the code takes its own fallback, as it does when no engine answers.
    A test that needs an answer sets its own fake after this runs. Whether an AI is "configured" still follows the keys, so the tests that fake the answers keep working."""
    if request.module.__name__.rsplit(".", 1)[-1] == "test_ai_layer":  # that file tests the provider layer itself
        return
    from app.services import ai

    def unavailable(*a, **k):
        raise ai.AiUnavailable("no real AI calls in tests")
    for name in ("complete", "complete_json", "complete_json_with_image"):
        monkeypatch.setattr(ai, name, unavailable)


@pytest.fixture(autouse=True)
def _no_overview_cache(monkeypatch):
    """The backlink overview keeps its answer for a minute in the running app; a test changes data and asks again, so it must always be rebuilt."""
    from app.backlinks import hub_router
    monkeypatch.setattr(hub_router, "OVERVIEW_TTL", 0.0)
    monkeypatch.setattr(hub_router, "OVERVIEW_STALE", 0.0)
    hub_router._OVERVIEW_MEMO.clear()


@pytest.fixture(autouse=True)
def _no_flow_cache():
    """The single-business and dashboard journey both come from one in-memory cache keyed by business id: clear it so a test's second call
    always reflects the data it just changed, and so no test inherits a journey worked out by the one before it."""
    from app.routers import flow as flow_router
    flow_router._journeys.clear()
    flow_router._refreshing.clear()
    flow_router._evaluating.clear()
    yield
    flow_router._journeys.clear()
    flow_router._refreshing.clear()
    flow_router._evaluating.clear()


@pytest.fixture(autouse=True)
def _offline_keyword_metrics(monkeypatch):
    """Tests never call the Google Ads Keyword Planner, even when the developer's .env has its credentials."""
    from app.services import keyword_metrics
    monkeypatch.setattr(keyword_metrics, "lookup", lambda keywords, country=None: ({}, "offline in tests"))


@pytest.fixture(autouse=True)
def _no_paid_data_services(monkeypatch):
    """The real Moz, DataForSEO, Open PageRank and search keys in the developer's .env must never be used (or spent) by a test: a test that needs one sets it up itself."""
    from app.config import get_settings
    s = get_settings()
    for name in ("moz_access_id", "moz_secret_key", "dataforseo_auth", "openpagerank_api_key", "serper_api_key", *(f"serper_api_key_{n}" for n in range(1, 8))):
        monkeypatch.setattr(s, name, "", raising=False)
    from app.services import backlink_checker as bc
    monkeypatch.setattr(bc, "_moz_pause_until", 0.0)  # a test that made Moz look out of quota must not leak that into the next one


@pytest.fixture(autouse=True)
def _offline_crawler(monkeypatch):
    """Tests never call our deployed backlink crawler, even when the developer's .env has its key (the bot then crawls locally, as before)."""
    from app.config import get_settings
    monkeypatch.setattr(get_settings(), "crawler_api_key", "")
    monkeypatch.setattr(get_settings(), "two_factor_enabled", True)  # the developer's .env may pause it
    from app.services import crawler_client
    monkeypatch.setattr(crawler_client, "seed", lambda urls: {"queued": list(urls)})
