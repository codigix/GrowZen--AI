"""Regression tests for Fix #3: shared HTTP client with connection pooling."""
import time
from unittest.mock import MagicMock, patch

import httpx
import pytest


@pytest.fixture(autouse=True)
def _clear_nav_cache():
    from app.routers.page_seo import _nav_cache
    _nav_cache.clear()
    yield
    _nav_cache.clear()


def _fake_response(url="https://example.com/", html="<html><head><title>Test</title></head><body><h1>Hello</h1><p>word " * 60 + "</p></body></html>"):
    r = MagicMock(spec=httpx.Response)
    r.url = httpx.URL(url)
    r.status_code = 200
    r.text = html
    return r


def test_live_page_uses_shared_client():
    """_live_page uses the module-level _http client, not httpx.get."""
    from app.routers.page_seo import _http, _live_page
    with patch.object(_http, "get", return_value=_fake_response()) as mock_get:
        result = _live_page("https://example.com/")
        mock_get.assert_called_once()
        assert result is not None
        assert result["url"] == "https://example.com/"
        assert result["title"] == "Test"


def test_live_page_returns_none_on_error():
    """_live_page returns None when the HTTP client raises."""
    from app.routers.page_seo import _http, _live_page
    with patch.object(_http, "get", side_effect=httpx.ConnectError("fail")):
        assert _live_page("https://example.com/") is None


def test_fetch_nav_uses_shared_client():
    """_fetch_nav uses the module-level _http client."""
    from app.routers.page_seo import _http, _fetch_nav
    html = '<html><head></head><body><header><nav><a href="/">Home</a><a href="/about">About</a></nav></header></body></html>'
    b = MagicMock()
    b.id = 9999
    b.website = "https://example.com"
    with patch.object(_http, "get", return_value=_fake_response("https://example.com/", html)):
        result = _fetch_nav(b)
        assert len(result) >= 1
        assert result[0]["url"].startswith("https://example.com")


def test_read_text_uses_shared_client():
    """_read_text uses the module-level _http client."""
    from app.routers.page_seo import _http, _read_text
    html = "<html><head></head><body><h1>Title</h1><h2>Sub</h2><p>Some text here.</p></body></html>"
    with patch.object(_http, "get", return_value=_fake_response("https://example.com/page", html)):
        result = _read_text("https://example.com/page")
        assert "headings" in result
        assert "text" in result


def test_shared_client_is_httpx_client():
    """The module-level _http is an httpx.Client instance with connection pooling."""
    from app.routers.page_seo import _http
    assert isinstance(_http, httpx.Client)


def test_check_page_response_fields():
    """check_page returns all expected fields."""
    from app.routers.page_seo import _http, _nav_cache, check_page
    html = "<html><head><title>Test</title><meta name='description' content='A test page'></head><body><h1>Hello</h1><p>" + "word " * 60 + "</p></body></html>"
    b = MagicMock()
    b.id = 9999
    b.website = "https://example.com"
    db = MagicMock()
    db.scalar.return_value = None
    _nav_cache[9999] = (time.time(), [{"url": "https://example.com/", "label": "Home"}])

    with patch("app.routers.page_seo.release_connection"), \
         patch.object(_http, "get", return_value=_fake_response("https://example.com/", html)):
        row = check_page("https://example.com/", b, db)
        expected = {"url", "path", "status", "noindex", "title", "title_length", "description",
                    "description_length", "h1", "h1_count", "h2_count", "canonical", "og_title",
                    "og_image", "schema", "words", "images_missing_alt", "lang", "issues",
                    "issue_list", "viewport", "robots", "html_kb", "internal_in", "js_only",
                    "found_keywords", "tracked", "plan", "plan_status", "checked"}
        assert expected.issubset(set(row.keys()))


def test_live_page_timeout_passed():
    """_live_page passes timeout=15 to the shared client."""
    from app.routers.page_seo import _http, _live_page
    with patch.object(_http, "get", return_value=_fake_response()) as mock_get:
        _live_page("https://example.com/")
        _, kwargs = mock_get.call_args
        assert kwargs.get("timeout") == 15


def test_fetch_nav_timeout_passed():
    """_fetch_nav passes timeout with connect=4."""
    from app.routers.page_seo import _http, _fetch_nav
    b = MagicMock()
    b.id = 9998
    b.website = "https://example.com"
    html = "<html><body><header><a href='/'>Home</a></header></body></html>"
    with patch.object(_http, "get", return_value=_fake_response("https://example.com/", html)) as mock_get:
        _fetch_nav(b)
        _, kwargs = mock_get.call_args
        timeout = kwargs.get("timeout")
        assert isinstance(timeout, httpx.Timeout)
        assert timeout.connect == 4
