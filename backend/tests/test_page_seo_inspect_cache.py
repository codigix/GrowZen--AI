"""Tests for the inspect() caching in /tags and /head endpoints."""
import importlib
import time
from unittest.mock import MagicMock, patch

import pytest


@pytest.fixture(autouse=True)
def _clear_cache():
    from app.routers import page_seo
    page_seo._inspect_cache.clear()
    yield
    page_seo._inspect_cache.clear()


FAKE_INSPECT = {
    "url": "https://example.com/",
    "context": {"images": [], "social": {}},
    "status": 200,
    "final_url": "https://example.com/",
    "empty_shell": False,
    "schema_types": [],
    "groups": [{"id": "basic", "title": "Basic", "items": []}],
    "present": 0,
    "total": 0,
}


def test_inspect_cached_stores_result():
    from app.routers.page_seo import _inspect_cached, _inspect_cache
    with patch("app.services.page_tags.inspect", return_value=FAKE_INSPECT) as mock:
        r1 = _inspect_cached("https://example.com/")
        assert r1 == FAKE_INSPECT
        assert mock.call_count == 1
        r2 = _inspect_cached("https://example.com/")
        assert r2 == FAKE_INSPECT
        assert mock.call_count == 1  # not called again


def test_inspect_cached_expires_after_ttl():
    from app.routers.page_seo import _inspect_cached, _inspect_cache, _INSPECT_TTL
    with patch("app.services.page_tags.inspect", return_value=FAKE_INSPECT) as mock:
        _inspect_cached("https://example.com/")
        assert mock.call_count == 1
        # Manually expire the entry
        url = "https://example.com/"
        _inspect_cache[url] = (time.time() - _INSPECT_TTL - 1, FAKE_INSPECT)
        _inspect_cached(url)
        assert mock.call_count == 2


def test_inspect_cached_different_urls_separate():
    from app.routers.page_seo import _inspect_cached, _inspect_cache
    with patch("app.services.page_tags.inspect", return_value=FAKE_INSPECT) as mock:
        _inspect_cached("https://a.com/")
        _inspect_cached("https://b.com/")
        assert mock.call_count == 2


def test_inspect_cache_bounded():
    from app.routers.page_seo import _inspect_cached, _inspect_cache
    with patch("app.services.page_tags.inspect", return_value=FAKE_INSPECT):
        for i in range(210):
            _inspect_cached(f"https://example.com/{i}")
        assert len(_inspect_cache) <= 201


def test_tags_uses_cache(monkeypatch):
    """The /tags endpoint should hit inspect() only once for repeated calls."""
    from app.routers import page_seo

    call_count = 0
    def fake_inspect(url):
        nonlocal call_count
        call_count += 1
        return FAKE_INSPECT

    monkeypatch.setattr("app.services.page_tags.inspect", fake_inspect)
    monkeypatch.setattr("app.services.page_tags.annotate", lambda now, html, is_post, lang: {"annotated": True})
    monkeypatch.setattr("app.services.page_tags.build_head", lambda b, row, plan, now, ctx: {"html": "", "type": "page", "lang": "en"})
    monkeypatch.setattr("app.services.page_tags.measure", lambda u: None)

    db = MagicMock()
    db.scalar.return_value = None
    db.scalars.return_value = []
    biz = MagicMock()
    biz.id = 999
    biz.website = "https://example.com"
    biz.social_accounts = {}
    biz.country = "IN"
    biz.name = "Test"
    biz.contact_name = None
    biz.cover_photo = None
    biz.address = None
    biz.city = None
    biz.phone = None
    biz.lat = None
    biz.lng = None

    page_seo.tags(url="https://example.com/", b=biz, db=db)
    page_seo.tags(url="https://example.com/", b=biz, db=db)

    assert call_count == 1  # cached on second call
