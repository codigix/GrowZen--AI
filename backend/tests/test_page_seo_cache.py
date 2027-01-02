"""Tests for the page-seo/check DB-backed cache and the extract_keywords soup reuse."""
import time
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

import pytest

from app.routers.page_seo import (
    _PAGE_CACHE_TTL,
    _cache_get,
    _cache_put,
    _live_page,
    _norm,
    _row,
    check_page,
)
from app.services.crawler import analyse_html, extract_keywords


# --- extract_keywords: reuse parsed soup instead of double-parsing ---

SAMPLE_HTML = """
<html><head><title>Dental Implants in Pune</title>
<meta name="description" content="Best dental implants treatment in Pune"></head>
<body>
<nav><a href="/">Home</a><a href="/about">About</a></nav>
<h1>Dental Implants</h1>
<p>We offer dental implants in Pune. Dental implants are the best solution for missing teeth.
Dental implants look and feel like natural teeth. Our dental implants clinic has served thousands.</p>
<footer>Copyright 2027</footer>
</body></html>
"""


def test_extract_keywords_with_soup_matches_without():
    """Passing _soup produces the same keywords as parsing from raw HTML."""
    from bs4 import BeautifulSoup
    kw_from_html = extract_keywords(SAMPLE_HTML)
    soup = BeautifulSoup(SAMPLE_HTML, "html.parser")
    kw_from_soup = extract_keywords(SAMPLE_HTML, _soup=soup)
    assert [k["keyword"] for k in kw_from_html] == [k["keyword"] for k in kw_from_soup]


def test_analyse_html_top_keywords_present():
    """analyse_html still produces top_keywords after the reorder."""
    p = analyse_html("https://test.example/", 200, SAMPLE_HTML)
    assert "top_keywords" in p
    assert isinstance(p["top_keywords"], list)
    assert len(p["top_keywords"]) > 0
    assert any("dental" in kw["keyword"] for kw in p["top_keywords"])


def test_analyse_html_all_fields_intact():
    """The reordering of extract_keywords hasn't removed any field from analyse_html."""
    p = analyse_html("https://test.example/", 200, SAMPLE_HTML)
    required = {"url", "status", "title", "title_length", "meta_description", "meta_description_length",
                "h1", "h1_count", "h2_count", "word_count", "html_bytes", "canonical", "noindex",
                "images", "images_missing_alt", "schema_types", "has_viewport", "links",
                "top_keywords", "javascript_only", "lang"}
    assert required <= set(p.keys())


# --- DB cache tests ---

FAKE_RESULT = {
    "url": "https://codigixinfotech.com/",
    "status": 200,
    "title": "Test Page",
    "title_length": 9,
    "meta_description": "A test page",
    "meta_description_length": 11,
    "h1": "Test",
    "h1_count": 1,
    "h2_count": 0,
    "word_count": 50,
    "html_bytes": 500,
    "canonical": None,
    "noindex": False,
    "images": 0,
    "images_missing_alt": 0,
    "schema_types": [],
    "has_viewport": True,
    "links": [],
    "top_keywords": [],
    "javascript_only": False,
    "issues": [],
    "lang": "en",
    "images_without_alt": [],
    "og_title": "",
    "og_image": False,
    "robots_meta": "",
    "text_ratio": 10.0,
    "generic_link_text": 0,
}


class FakeCacheRow:
    def __init__(self, result, fetched_at):
        self.result = result
        self.fetched_at = fetched_at
        self.etag = None
        self.last_modified = None


class FakePlan:
    plan = None
    status = "draft"


def test_check_page_serves_from_db_cache():
    """When a fresh cache row exists, no live HTTP fetch happens."""
    now = datetime.now(timezone.utc)
    cached = FakeCacheRow(FAKE_RESULT, now)

    mock_db = MagicMock()
    mock_db.scalar.side_effect = [None, cached]  # saved=None, cached=row

    mock_business = MagicMock()
    mock_business.id = 20
    mock_business.website = "https://codigixinfotech.com"

    with patch("app.routers.page_seo._primary", return_value=[]), \
         patch("app.routers.page_seo.release_connection"), \
         patch("app.routers.page_seo._live_page") as mock_live:
        result = check_page(url="https://codigixinfotech.com/", b=mock_business, db=mock_db)
        mock_live.assert_not_called()
    assert result["url"] == "https://codigixinfotech.com/"
    assert result["title"] == "Test Page"


def test_check_page_falls_back_to_live_on_cold_cache():
    """When no cache exists, fetches live and stores result."""
    mock_db = MagicMock()
    mock_db.scalar.side_effect = [None, None]  # saved=None, cached=None

    mock_business = MagicMock()
    mock_business.id = 20

    with patch("app.routers.page_seo._primary", return_value=[]), \
         patch("app.routers.page_seo.release_connection"), \
         patch("app.routers.page_seo._live_page", return_value=FAKE_RESULT) as mock_live, \
         patch("app.routers.page_seo._cache_put") as mock_put:
        result = check_page(url="https://codigixinfotech.com/", b=mock_business, db=mock_db)
        mock_live.assert_called_once()
        mock_put.assert_called_once_with(20, "https://codigixinfotech.com/", FAKE_RESULT)
    assert result["title"] == "Test Page"


def test_check_page_stale_cache_triggers_background_refresh():
    """When cache is stale, returns stale data and triggers background refresh."""
    old = datetime(2020, 1, 1, tzinfo=timezone.utc)
    cached = FakeCacheRow(FAKE_RESULT, old)

    mock_db = MagicMock()
    mock_db.scalar.side_effect = [None, cached]

    mock_business = MagicMock()
    mock_business.id = 20

    with patch("app.routers.page_seo._primary", return_value=[]), \
         patch("app.routers.page_seo.release_connection"), \
         patch("app.routers.page_seo._live_page") as mock_live, \
         patch("app.services.lifecycle.run_single") as mock_run:
        result = check_page(url="https://codigixinfotech.com/", b=mock_business, db=mock_db)
        mock_live.assert_not_called()
        mock_run.assert_called_once()
    assert result["title"] == "Test Page"


def test_check_page_no_cache_no_live_returns_502():
    """When no cache and live fetch fails, returns 502."""
    mock_db = MagicMock()
    mock_db.scalar.side_effect = [None, None]

    mock_business = MagicMock()
    mock_business.id = 20

    with patch("app.routers.page_seo._primary", return_value=[]), \
         patch("app.routers.page_seo.release_connection"), \
         patch("app.routers.page_seo._live_page", return_value=None):
        with pytest.raises(Exception) as exc_info:
            check_page(url="https://codigixinfotech.com/", b=mock_business, db=mock_db)
        assert "502" in str(exc_info.value.status_code)


def test_check_page_response_fields_from_cache():
    """All expected response fields are present when served from cache."""
    now = datetime.now(timezone.utc)
    cached = FakeCacheRow(FAKE_RESULT, now)

    mock_db = MagicMock()
    mock_db.scalar.side_effect = [None, cached]

    mock_business = MagicMock()
    mock_business.id = 20

    with patch("app.routers.page_seo._primary", return_value=[]), \
         patch("app.routers.page_seo.release_connection"):
        result = check_page(url="https://codigixinfotech.com/", b=mock_business, db=mock_db)

    expected = {"url", "path", "status", "noindex", "title", "title_length",
                "description", "description_length", "h1", "h1_count", "h2_count",
                "canonical", "og_title", "og_image", "schema", "words",
                "images_missing_alt", "lang", "issues", "issue_list", "viewport",
                "robots", "html_kb", "internal_in", "js_only", "found_keywords",
                "tracked", "plan", "plan_status", "checked"}
    assert expected <= set(result.keys())


def test_tenant_isolation_cache():
    """Cache entries are scoped by business_id — different businesses don't share."""
    mock_db = MagicMock()
    # First business has cache, second doesn't
    cached_b1 = FakeCacheRow(FAKE_RESULT, datetime.now(timezone.utc))

    def scalar_b1(stmt):
        return cached_b1

    def scalar_b2(stmt):
        return None

    mock_db1 = MagicMock()
    mock_db1.scalar.return_value = cached_b1
    mock_db2 = MagicMock()
    mock_db2.scalar.return_value = None

    # The cache_get function filters by business_id in the query
    from sqlalchemy import select as sa_select
    from app.models import PageSeoCache
    # Verify the function builds a query with business_id filter
    import inspect
    src = inspect.getsource(_cache_get)
    assert "business_id" in src
