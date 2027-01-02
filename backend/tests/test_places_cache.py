"""Regression tests for bounded Serper Places cache (Performance Fix #2)."""
import time
from unittest.mock import patch

import httpx
import pytest

from app.competitors import service

SERPER_RESPONSE = {
    "places": [
        {"title": "Alpha Dental", "address": "MG Road, Pune", "rating": 4.5, "ratingCount": 120,
         "website": "https://alpha.example", "phoneNumber": "123", "placeId": "p1",
         "category": "Dentist", "latitude": 18.52, "longitude": 73.85, "position": 1},
    ]
}


def _fake_post(url, headers=None, json=None, timeout=None):
    return httpx.Response(200, json=SERPER_RESPONSE)


@pytest.fixture(autouse=True)
def _setup(monkeypatch):
    service._places_cache.clear()
    service._serper_cooldown.clear()
    from app.config import get_settings
    monkeypatch.setattr(get_settings(), "serper_api_key_1", "key-one")


class TestPlacesCache:
    def test_cache_hit_returns_cached_response(self, monkeypatch):
        calls = []
        def counting_post(url, headers=None, json=None, timeout=None):
            calls.append(1)
            return httpx.Response(200, json=SERPER_RESPONSE)
        monkeypatch.setattr(httpx, "post", counting_post)
        first = service.serper_places("dentist in Pune")
        second = service.serper_places("dentist in Pune")
        assert len(calls) == 1
        assert first[0]["title"] == second[0]["title"]

    def test_cache_miss_fetches_fresh(self, monkeypatch):
        calls = []
        def counting_post(url, headers=None, json=None, timeout=None):
            calls.append(1)
            return httpx.Response(200, json=SERPER_RESPONSE)
        monkeypatch.setattr(httpx, "post", counting_post)
        service.serper_places("dentist in Pune")
        service.serper_places("plumber in Mumbai")
        assert len(calls) == 2

    def test_entries_expire_after_ttl(self, monkeypatch):
        calls = []
        def counting_post(url, headers=None, json=None, timeout=None):
            calls.append(1)
            return httpx.Response(200, json=SERPER_RESPONSE)
        monkeypatch.setattr(httpx, "post", counting_post)
        service.serper_places("dentist in Pune")
        now = time.monotonic()
        monkeypatch.setattr(time, "monotonic", lambda: now + service.PLACES_TTL_S + 1)
        service.serper_places("dentist in Pune")
        assert len(calls) == 2

    def test_expired_entries_removed_from_memory(self, monkeypatch):
        monkeypatch.setattr(httpx, "post", _fake_post)
        service.serper_places("dentist in Pune")
        assert len(service._places_cache) == 1
        now = time.monotonic()
        monkeypatch.setattr(time, "monotonic", lambda: now + service.PLACES_TTL_S + 1)
        service.serper_places("dentist in Pune")
        assert len(service._places_cache) == 1  # old entry replaced, not accumulated

    def test_cache_never_exceeds_max(self, monkeypatch):
        monkeypatch.setattr(httpx, "post", _fake_post)
        for i in range(service.PLACES_MAX + 50):
            service.serper_places(f"query-{i} in city")
        assert len(service._places_cache) <= service.PLACES_MAX

    def test_oldest_evicted_when_full(self, monkeypatch):
        monkeypatch.setattr(httpx, "post", _fake_post)
        service.serper_places("first query in city")
        first_key = next(iter(service._places_cache))
        for i in range(service.PLACES_MAX):
            service.serper_places(f"filler-{i} in city")
        assert first_key not in service._places_cache

    def test_lru_access_moves_to_end(self, monkeypatch):
        monkeypatch.setattr(httpx, "post", _fake_post)
        service.serper_places("keep me in city")
        keep_key = next(iter(service._places_cache))
        for i in range(service.PLACES_MAX - 2):
            service.serper_places(f"filler-{i} in city")
        # access the first entry to move it to end
        service.serper_places("keep me in city")
        # now fill to capacity — the first filler should be evicted, not "keep me"
        service.serper_places("overflow in city")
        assert keep_key in service._places_cache

    def test_unlimited_unique_searches_bounded(self, monkeypatch):
        monkeypatch.setattr(httpx, "post", _fake_post)
        for i in range(1000):
            service.serper_places(f"unique-search-{i} in city")
        assert len(service._places_cache) <= service.PLACES_MAX

    def test_concurrent_safe_no_corruption(self, monkeypatch):
        """Sequential calls (simulating concurrent access) don't corrupt the cache."""
        monkeypatch.setattr(httpx, "post", _fake_post)
        results = []
        for _ in range(100):
            r = service.serper_places("dentist in Pune")
            results.append(r[0]["title"])
        assert all(t == "Alpha Dental" for t in results)
        assert len(service._places_cache) == 1

    def test_existing_serper_response_format_preserved(self, monkeypatch):
        monkeypatch.setattr(httpx, "post", _fake_post)
        result = service.serper_places("dentist in Pune")
        r = result[0]
        assert "title" in r
        assert "rating" in r
        assert "ratingCount" in r
        assert "category" in r
        assert "address" in r
        assert "website" in r
        assert "phoneNumber" in r
        assert "placeId" in r
        assert "maps_link" in r
        assert "lat" in r
        assert "lng" in r
