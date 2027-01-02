"""Regression tests for keyword engine concurrency after removing global semaphore."""
import asyncio
from unittest.mock import AsyncMock

import pytest

from keyword_explorer.schemas.keyword import KeywordSearchRequest
from keyword_explorer.services.keyword_engine import KeywordEngine
from keyword_explorer.services.platforms import PLATFORM_REGISTRY


FAKE_RESULTS = [f"seo suggestion {i}" for i in range(8)]


@pytest.fixture(autouse=True)
def _mock_platforms(monkeypatch):
    async def _fake(client, query, language, country):
        await asyncio.sleep(0.001)
        return [f"{query} {s}" for s in FAKE_RESULTS]
    for pid, fetcher in PLATFORM_REGISTRY.items():
        monkeypatch.setattr(fetcher, "fetch_suggestions", _fake)


@pytest.fixture
def engine():
    return KeywordEngine()


@pytest.fixture
def request_obj():
    return KeywordSearchRequest(
        keyword="seo marketing",
        country="IN",
        language="en",
        platforms=["google", "youtube", "bing", "amazon", "duckduckgo"],
        limit=50,
        include_expansions=True,
    )


@pytest.mark.asyncio
async def test_all_platforms_return_results(engine, request_obj):
    results = await engine.execute_search(request_obj)
    assert len(results) > 0
    assert len(results) <= request_obj.limit


@pytest.mark.asyncio
async def test_results_have_all_seven_fields(engine, request_obj):
    results = await engine.execute_search(request_obj)
    for item in results:
        assert item.keyword
        assert isinstance(item.trend, list) and len(item.trend) == 12
        assert isinstance(item.search_volume, int)
        assert item.intent in ("INFORMATIONAL", "COMMERCIAL", "TRANSACTIONAL", "NAVIGATIONAL")
        assert item.competition in ("HIGH", "MEDIUM", "LOW")
        assert isinstance(item.cpc, float)
        assert 0 <= item.difficulty <= 100


@pytest.mark.asyncio
async def test_deduplication_works(engine, request_obj):
    results = await engine.execute_search(request_obj)
    keywords = [r.keyword for r in results]
    assert len(keywords) == len(set(k.lower() for k in keywords))


@pytest.mark.asyncio
async def test_cache_returns_same_results(engine, request_obj):
    first = await engine.execute_search(request_obj)
    second = await engine.execute_search(request_obj)
    assert [r.keyword for r in first] == [r.keyword for r in second]


@pytest.mark.asyncio
async def test_no_expansions_single_query(engine):
    req = KeywordSearchRequest(
        keyword="seo marketing",
        country="IN",
        language="en",
        platforms=["google"],
        limit=10,
        include_expansions=False,
    )
    results = await engine.execute_search(req)
    assert len(results) > 0
    assert len(results) <= 10


@pytest.mark.asyncio
async def test_platform_concurrency_respected(engine, monkeypatch):
    """Verify no more than KEYWORD_PLATFORM_CONCURRENCY tasks run simultaneously per platform."""
    from keyword_explorer.config import settings
    max_concurrent = getattr(settings, "KEYWORD_PLATFORM_CONCURRENCY", 4)
    concurrent = {"google": 0}
    peak = {"google": 0}

    async def _tracking_fetch(client, query, language, country):
        concurrent["google"] += 1
        peak["google"] = max(peak["google"], concurrent["google"])
        await asyncio.sleep(0.005)
        concurrent["google"] -= 1
        return [f"{query} result"]

    monkeypatch.setattr(PLATFORM_REGISTRY["google"], "fetch_suggestions", _tracking_fetch)

    req = KeywordSearchRequest(
        keyword="test concurrency",
        country="IN",
        language="en",
        platforms=["google"],
        limit=50,
        include_expansions=True,
    )
    await engine.execute_search(req)
    assert peak["google"] <= max_concurrent, f"peak {peak['google']} > limit {max_concurrent}"


@pytest.mark.asyncio
async def test_platform_failure_does_not_crash(engine, monkeypatch):
    async def _failing(client, query, language, country):
        raise RuntimeError("platform down")
    monkeypatch.setattr(PLATFORM_REGISTRY["bing"], "fetch_suggestions", _failing)

    req = KeywordSearchRequest(
        keyword="seo marketing",
        country="IN",
        language="en",
        platforms=["google", "bing"],
        limit=10,
        include_expansions=False,
    )
    results = await engine.execute_search(req)
    assert len(results) > 0  # google still works


@pytest.mark.asyncio
async def test_persistent_client_reused_across_calls(engine, request_obj):
    """The same httpx.AsyncClient instance is reused across execute_search calls."""
    await engine.execute_search(request_obj)
    client_after_first = engine._client
    assert client_after_first is not None
    assert not client_after_first.is_closed

    engine._cache.clear()
    await engine.execute_search(request_obj)
    assert engine._client is client_after_first

    await engine.aclose()
    assert engine._client is None


@pytest.mark.asyncio
async def test_client_recreated_after_close(engine, request_obj):
    """After aclose(), the next execute_search creates a fresh client."""
    await engine.execute_search(request_obj)
    await engine.aclose()

    engine._cache.clear()
    await engine.execute_search(request_obj)
    assert engine._client is not None
    assert not engine._client.is_closed
    await engine.aclose()
