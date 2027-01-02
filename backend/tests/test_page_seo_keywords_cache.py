"""Tests for _read_text() caching used by /keywords endpoint."""
import time
from unittest.mock import MagicMock, patch

import pytest


@pytest.fixture(autouse=True)
def _clear_cache():
    from app.routers import page_seo
    page_seo._text_cache.clear()
    yield
    page_seo._text_cache.clear()


FAKE_HTML = "<html><body><h1>Hello</h1><p>Some text here about testing.</p></body></html>"


def test_read_text_cached_on_repeat():
    from app.routers.page_seo import _read_text, _text_cache

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.text = FAKE_HTML

    with patch("app.routers.page_seo._http") as mock_http:
        mock_http.get.return_value = mock_resp
        r1 = _read_text("https://example.com/")
        r2 = _read_text("https://example.com/")
        assert r1 == r2
        assert mock_http.get.call_count == 1  # HTTP called once, second from cache


def test_read_text_cache_expires():
    from app.routers.page_seo import _read_text, _text_cache, _TEXT_TTL

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.text = FAKE_HTML

    with patch("app.routers.page_seo._http") as mock_http:
        mock_http.get.return_value = mock_resp
        _read_text("https://example.com/")
        # Expire entry
        _text_cache["https://example.com/"] = (time.time() - _TEXT_TTL - 1, _text_cache["https://example.com/"][1])
        _read_text("https://example.com/")
        assert mock_http.get.call_count == 2  # re-fetched after expiry


def test_read_text_different_urls():
    from app.routers.page_seo import _read_text

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.text = FAKE_HTML

    with patch("app.routers.page_seo._http") as mock_http:
        mock_http.get.return_value = mock_resp
        _read_text("https://a.com/")
        _read_text("https://b.com/")
        assert mock_http.get.call_count == 2


def test_read_text_returns_headings_and_text():
    from app.routers.page_seo import _read_text

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.text = "<html><body><h1>Title</h1><h2>Sub</h2><p>Body text.</p></body></html>"

    with patch("app.routers.page_seo._http") as mock_http:
        mock_http.get.return_value = mock_resp
        result = _read_text("https://example.com/")
        assert "headings" in result
        assert "text" in result
        assert "Title" in result["headings"]
        assert "Body text" in result["text"]


def test_read_text_cache_bounded():
    from app.routers.page_seo import _read_text, _text_cache

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.text = FAKE_HTML

    with patch("app.routers.page_seo._http") as mock_http:
        mock_http.get.return_value = mock_resp
        for i in range(210):
            _read_text(f"https://example.com/{i}")
        assert len(_text_cache) <= 201
