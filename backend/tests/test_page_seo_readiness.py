"""Tests for the readiness endpoint optimisation: xray.run() HTML capture eliminates duplicate fetch."""
import time as _time
from unittest.mock import MagicMock, patch

import pytest


FAKE_HTML = """<html><head><meta name="viewport" content="width=device-width"></head>
<body><a href="tel:+1234567890">Call us</a><form action="/contact"><input></form>
<h1>Test</h1><p>Some words here for the page.</p></body></html>"""

FAKE_XRAY = {
    "url": "https://example.com/",
    "final_url": "https://example.com/",
    "status": 200,
    "response_ms": 200,
    "size_kb": 1.5,
    "https": True,
    "meta": {"viewport": "width=device-width"},
    "content": {"word_count": 350, "reading_ease": 65, "links": {"internal": 5}},
    "scores": {
        "seo": {"score": 80, "checks": [{"key": "alt", "passed": True}, {"key": "a11y_link_text", "passed": True}]},
        "aeo": {"score": 70, "checks": []},
        "geo": {"score": 60, "checks": []},
    },
    "rendering": {"mode": "html", "note": None},
    "robots": {"ai_crawlers": []},
    "llms_txt": {"found": False, "url": None},
}

_XRAY_RUN = "app.services.page_xray.run"


def _fake_run(url, render=False, own_site=None, _capture=None):
    if _capture is not None:
        _capture["html"] = FAKE_HTML
    return dict(FAKE_XRAY)


@pytest.fixture(autouse=True)
def _clear_cache():
    from app.services import page_insight
    page_insight._cache.clear()
    yield
    page_insight._cache.clear()


def test_readiness_no_duplicate_fetch():
    """page_tags.fetch should NOT be called — the HTML comes from xray's _capture."""
    from app.services import page_insight
    b = MagicMock(id=99, website="https://example.com")
    with patch(_XRAY_RUN, side_effect=_fake_run):
        with patch("app.services.page_tags.fetch") as mock_fetch:
            result = page_insight.readiness(b, "https://example.com/", js_only=False)
            mock_fetch.assert_not_called()
    assert "sxo" in result
    assert "aeo" in result


def test_readiness_response_structure():
    """The response must have the expected keys and types."""
    from app.services import page_insight
    b = MagicMock(id=99, website="https://example.com")
    with patch(_XRAY_RUN, side_effect=_fake_run):
        result = page_insight.readiness(b, "https://example.com/", js_only=False)
    assert set(result.keys()) >= {"note", "rendered", "aeo", "geo", "sxo", "seo", "robots_ai", "llms"}
    assert isinstance(result["sxo"]["score"], int)
    assert isinstance(result["sxo"]["checks"], list)
    assert len(result["sxo"]["checks"]) == 9


def test_readiness_sxo_viewport_from_soup():
    """SXO mobile check should detect viewport from the captured HTML."""
    from app.services import page_insight
    b = MagicMock(id=99, website="https://example.com")
    with patch(_XRAY_RUN, side_effect=_fake_run):
        result = page_insight.readiness(b, "https://example.com/", js_only=False)
    mobile = next(c for c in result["sxo"]["checks"] if c["key"] == "mobile")
    assert mobile["passed"] is True


def test_readiness_sxo_cta_from_soup():
    """SXO CTA check should detect tel: links and forms from the captured HTML."""
    from app.services import page_insight
    b = MagicMock(id=99, website="https://example.com")
    with patch(_XRAY_RUN, side_effect=_fake_run):
        result = page_insight.readiness(b, "https://example.com/", js_only=False)
    cta = next(c for c in result["sxo"]["checks"] if c["key"] == "cta")
    assert cta["passed"] is True
    assert "call link" in cta["detail"]


def test_readiness_cache_warm():
    """Second call should hit _kept() cache and not call xray.run again."""
    from app.services import page_insight
    b = MagicMock(id=99, website="https://example.com")
    call_count = 0

    def counting_run(url, render=False, own_site=None, _capture=None):
        nonlocal call_count
        call_count += 1
        return _fake_run(url, render, own_site, _capture)

    with patch(_XRAY_RUN, side_effect=counting_run):
        page_insight.readiness(b, "https://example.com/", js_only=False)
        page_insight.readiness(b, "https://example.com/", js_only=False)
    assert call_count == 1


def test_readiness_different_businesses_isolated():
    """Different business IDs should have separate cache entries."""
    from app.services import page_insight
    call_count = 0

    def counting_run(url, render=False, own_site=None, _capture=None):
        nonlocal call_count
        call_count += 1
        return _fake_run(url, render, own_site, _capture)

    with patch(_XRAY_RUN, side_effect=counting_run):
        b1 = MagicMock(id=1, website="https://example.com")
        b2 = MagicMock(id=2, website="https://example.com")
        page_insight.readiness(b1, "https://example.com/", js_only=False)
        page_insight.readiness(b2, "https://example.com/", js_only=False)
    assert call_count == 2


def test_readiness_cache_expires():
    """After TTL, xray.run should be called again."""
    from app.services import page_insight
    call_count = 0

    def counting_run(url, render=False, own_site=None, _capture=None):
        nonlocal call_count
        call_count += 1
        return _fake_run(url, render, own_site, _capture)

    with patch(_XRAY_RUN, side_effect=counting_run):
        b = MagicMock(id=99, website="https://example.com")
        page_insight.readiness(b, "https://example.com/", js_only=False)
        key = ("ready", 99, "https://example.com/", False)
        page_insight._cache[key] = (
            _time.time() - page_insight.TTL - 1,
            page_insight._cache[key][1],
        )
        page_insight.readiness(b, "https://example.com/", js_only=False)
    assert call_count == 2


def test_readiness_js_only_rendered():
    """When js_only=True and render succeeds, rendered should be True and CTA/a11y skipped."""
    from app.services import page_insight
    b = MagicMock(id=99, website="https://example.com")

    def rendered_run(url, render=False, own_site=None, _capture=None):
        res = dict(FAKE_XRAY)
        if render:
            res["rendering"] = {"mode": "render", "note": "Rendered."}
        if _capture is not None:
            _capture["html"] = FAKE_HTML
        return res

    with patch(_XRAY_RUN, side_effect=rendered_run):
        result = page_insight.readiness(b, "https://example.com/", js_only=True)
    assert result["rendered"] is True
    cta = next(c for c in result["sxo"]["checks"] if c["key"] == "cta")
    assert cta["passed"] is None
