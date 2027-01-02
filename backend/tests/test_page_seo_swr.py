"""Tests for stale-while-revalidate in page_seo._primary."""
import threading
import time
from unittest.mock import MagicMock, patch

import pytest


@pytest.fixture(autouse=True)
def _clear_cache():
    from app.routers.page_seo import _nav_cache
    from app.services import lifecycle
    _nav_cache.clear()
    yield
    _nav_cache.clear()
    # wait for any background threads from this test to finish
    import time as _t
    deadline = _t.monotonic() + 2
    while any(n.startswith("nav-refresh-") for n in lifecycle.running()) and _t.monotonic() < deadline:
        _t.sleep(0.05)


def _make_business(bid=1, website="https://example.com"):
    b = MagicMock()
    b.id = bid
    b.website = website
    return b


NAV = [{"url": "https://example.com/", "label": "Home"}, {"url": "https://example.com/about", "label": "About"}]


class TestStaleWhileRevalidate:

    @patch("app.routers.page_seo._fetch_nav", return_value=NAV)
    def test_cold_cache_blocks_and_fetches(self, mock_fetch):
        from app.routers.page_seo import _primary
        result = _primary(_make_business())
        assert result == NAV
        mock_fetch.assert_called_once()

    @patch("app.routers.page_seo._fetch_nav")
    def test_fresh_cache_returns_immediately(self, mock_fetch):
        from app.routers.page_seo import _nav_cache, _primary
        _nav_cache[1] = (time.time(), NAV)
        result = _primary(_make_business())
        assert result == NAV
        mock_fetch.assert_not_called()

    @patch("app.routers.page_seo._fetch_nav")
    def test_expired_cache_returns_stale_without_waiting(self, mock_fetch):
        from app.routers.page_seo import _nav_cache, _primary
        _nav_cache[1] = (time.time() - 3600, NAV)  # expired 30 min ago
        gate = threading.Event()
        mock_fetch.side_effect = lambda b: (gate.wait(5), NAV)[1]
        t0 = time.perf_counter()
        result = _primary(_make_business())
        elapsed = time.perf_counter() - t0
        assert result == NAV, "should return stale data"
        assert elapsed < 0.5, f"should not block on HTTP ({elapsed:.1f}s)"
        gate.set()  # let background finish

    @patch("app.routers.page_seo._fetch_nav")
    def test_expired_cache_triggers_background_refresh(self, mock_fetch):
        from app.routers.page_seo import _nav_cache, _primary
        _nav_cache[1] = (time.time() - 3600, NAV)
        done = threading.Event()
        new_nav = [{"url": "https://example.com/", "label": "Home"}, {"url": "https://example.com/new", "label": "New"}]

        def bg_fetch(b):
            result = list(new_nav)
            _nav_cache[b.id] = (time.time(), result)
            done.set()
            return result

        mock_fetch.side_effect = bg_fetch
        _primary(_make_business())
        done.wait(5)
        assert _nav_cache[1][1] == new_nav, "background should update cache"

    @patch("app.routers.page_seo._fetch_nav")
    def test_failed_refresh_preserves_stale_data(self, mock_fetch):
        from app.routers.page_seo import _nav_cache, _primary
        _nav_cache[1] = (time.time() - 3600, NAV)
        done = threading.Event()

        def bg_fail(b):
            done.set()
            raise ConnectionError("website down")

        mock_fetch.side_effect = bg_fail
        result = _primary(_make_business())
        assert result == NAV
        done.wait(5)
        # lifecycle.run_single catches the exception; stale data stays
        assert _nav_cache[1][1] == NAV

    @patch("app.routers.page_seo._fetch_nav")
    def test_concurrent_requests_single_refresh(self, mock_fetch):
        from app.routers.page_seo import _nav_cache, _primary
        from app.services import lifecycle
        _nav_cache[1] = (time.time() - 3600, NAV)
        call_count = 0
        started = threading.Event()
        gate = threading.Event()

        def slow_fetch(b):
            nonlocal call_count
            call_count += 1
            started.set()
            gate.wait(5)
            _nav_cache[b.id] = (time.time(), NAV)
            return NAV

        mock_fetch.side_effect = slow_fetch
        _primary(_make_business())
        started.wait(2)  # wait for background thread to actually start
        _primary(_make_business())  # second call while first refresh is running
        gate.set()
        time.sleep(0.2)
        assert call_count == 1, f"expected 1 refresh, got {call_count}"

    @patch("app.routers.page_seo._fetch_nav")
    def test_different_businesses_isolated(self, mock_fetch):
        from app.routers.page_seo import _nav_cache, _primary
        nav_a = [{"url": "https://a.com/", "label": "Home A"}]
        nav_b = [{"url": "https://b.com/", "label": "Home B"}]
        _nav_cache[1] = (time.time(), nav_a)
        _nav_cache[2] = (time.time(), nav_b)
        assert _primary(_make_business(1, "https://a.com")) == nav_a
        assert _primary(_make_business(2, "https://b.com")) == nav_b

    @patch("app.routers.page_seo._fetch_nav", return_value=[])
    def test_cold_cache_empty_fallback(self, mock_fetch):
        from app.routers.page_seo import _primary
        result = _primary(_make_business())
        assert result == []
        mock_fetch.assert_called_once()

    @patch("app.routers.page_seo._fetch_nav")
    def test_background_does_not_block_event_loop(self, mock_fetch):
        from app.routers.page_seo import _nav_cache, _primary
        _nav_cache[1] = (time.time() - 3600, NAV)
        gate = threading.Event()
        mock_fetch.side_effect = lambda b: (gate.wait(5), NAV)[1]
        t0 = time.perf_counter()
        for _ in range(10):
            _primary(_make_business())
        elapsed = time.perf_counter() - t0
        assert elapsed < 0.5, f"10 calls should not block ({elapsed:.1f}s)"
        gate.set()

    def test_response_fields_unchanged(self):
        """The pages() handler returns all expected fields."""
        from app.routers.page_seo import _row
        p = {"url": "https://example.com/test", "status": 200, "title": "Test", "title_length": 4,
             "meta_description": "desc", "meta_description_length": 4, "h1": "H1", "h1_count": 1,
             "h2_count": 2, "canonical": None, "og_title": None, "og_image": None, "schema_types": [],
             "word_count": 100, "images_missing_alt": 0, "lang": "en", "issues": [], "has_viewport": True,
             "robots_meta": "", "html_bytes": 1024, "inbound": 5, "javascript_only": False, "top_keywords": []}
        row = _row(p, None, [])
        expected = {"url", "path", "status", "noindex", "title", "title_length", "description",
                    "description_length", "h1", "h1_count", "h2_count", "canonical", "og_title",
                    "og_image", "schema", "words", "images_missing_alt", "lang", "issues", "issue_list",
                    "viewport", "robots", "html_kb", "internal_in", "js_only", "found_keywords",
                    "tracked", "plan", "plan_status", "checked"}
        assert set(row.keys()) == expected
