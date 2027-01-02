"""Serper /places competitor discovery: key rotation, no Google fallback, monthly research limit."""
import time
from datetime import datetime, timezone
from unittest.mock import patch

import httpx
import pytest

from app.competitors import service


def _project(client):
    r = client.post("/api/v1/businesses", json={"name": "Test Biz", "primary_category": "Dentist", "city": "Pune", "country": "IN"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


SERPER_RESPONSE = {
    "places": [
        {"title": "Alpha Dental", "address": "MG Road, Pune", "rating": 4.5, "ratingCount": 120, "website": "https://alpha.example",
         "phoneNumber": "1234567890", "placeId": "p1", "category": "Dentist", "latitude": 18.52, "longitude": 73.85, "position": 1},
        {"title": "Beta Dental", "address": "FC Road, Pune", "rating": 4.2, "ratingCount": 80, "website": "https://beta.example",
         "phoneNumber": "0987654321", "placeId": "p2", "category": "Dentist", "latitude": 18.53, "longitude": 73.86, "position": 2},
    ]
}


class TestSerperPlaces:
    def test_serper_places_url_and_headers(self, monkeypatch):
        from app.config import get_settings
        monkeypatch.setattr(get_settings(), "serper_api_key_1", "key-one")
        service._serper_cooldown.clear()
        captured = {}
        def fake_post(url, headers=None, json=None, timeout=None):
            captured.update(url=url, headers=headers, json=json)
            r = httpx.Response(200, json=SERPER_RESPONSE)
            return r
        monkeypatch.setattr(httpx, "post", fake_post)
        result = service.serper_places("dentist in Pune", "IN", "en", 10)
        assert captured["url"] == "https://google.serper.dev/places"
        assert captured["headers"]["X-API-KEY"] == "key-one"
        assert captured["json"]["q"] == "dentist in Pune"
        assert len(result) == 2
        assert result[0]["title"] == "Alpha Dental"

    def test_the_same_search_is_billed_once(self, monkeypatch):
        from app.config import get_settings
        monkeypatch.setattr(get_settings(), "serper_api_key_1", "key-one")
        service._serper_cooldown.clear()
        calls = []
        monkeypatch.setattr(httpx, "post", lambda url, headers=None, json=None, timeout=None: calls.append(json["q"]) or httpx.Response(200, json=SERPER_RESPONSE))
        service.find_competitors("dentist", "Pune", top_n=10)
        first = service.serper_places("Dentist in Pune", "in")  # what the research asks for right after
        first[0]["title"] = "changed by a caller"
        assert service.serper_places("dentist in Pune")[0]["title"] == "Alpha Dental" and len(calls) == 1
        now = time.monotonic()
        monkeypatch.setattr(time, "monotonic", lambda: now + service.PLACES_TTL_S + 1)
        service.serper_places("dentist in Pune")
        assert len(calls) == 2

    def test_key_rotation_on_429(self, monkeypatch):
        from app.config import get_settings
        s = get_settings()
        monkeypatch.setattr(s, "serper_api_key_1", "key-one")
        monkeypatch.setattr(s, "serper_api_key_2", "key-two")
        service._serper_cooldown.clear()
        calls = []
        def fake_post(url, headers=None, json=None, timeout=None):
            calls.append(headers["X-API-KEY"])
            if headers["X-API-KEY"] == "key-one":
                return httpx.Response(429, json={"message": "rate limited"})
            return httpx.Response(200, json=SERPER_RESPONSE)
        monkeypatch.setattr(httpx, "post", fake_post)
        result = service.serper_places("dentist in Pune")
        assert calls == ["key-one", "key-two"]
        assert len(result) == 2

    def test_key_rotation_on_403(self, monkeypatch):
        from app.config import get_settings
        s = get_settings()
        monkeypatch.setattr(s, "serper_api_key_1", "key-one")
        monkeypatch.setattr(s, "serper_api_key_2", "key-two")
        service._serper_cooldown.clear()
        def fake_post(url, headers=None, json=None, timeout=None):
            if headers["X-API-KEY"] == "key-one":
                return httpx.Response(403, json={"message": "forbidden"})
            return httpx.Response(200, json=SERPER_RESPONSE)
        monkeypatch.setattr(httpx, "post", fake_post)
        result = service.serper_places("dentist in Pune")
        assert len(result) == 2

    def test_all_keys_exhausted_raises(self, monkeypatch):
        from app.config import get_settings
        monkeypatch.setattr(get_settings(), "serper_api_key_1", "key-one")
        service._serper_cooldown.clear()
        def fake_post(url, headers=None, json=None, timeout=None):
            return httpx.Response(429, json={"message": "rate limited"})
        monkeypatch.setattr(httpx, "post", fake_post)
        with pytest.raises(service.CompetitorSearchError, match="key quota"):
            service.serper_places("dentist in Pune")

    def test_no_google_fallback_on_serper_failure(self, monkeypatch):
        from app.config import get_settings
        monkeypatch.setattr(get_settings(), "serper_api_key_1", "key-one")
        service._serper_cooldown.clear()
        def fake_post(url, headers=None, json=None, timeout=None):
            return httpx.Response(500, text="server error")
        monkeypatch.setattr(httpx, "post", fake_post)
        with pytest.raises(service.CompetitorSearchError, match="Serper Places"):
            service.serper_places("dentist in Pune")

    def test_find_competitors_uses_serper_places(self, monkeypatch):
        from app.config import get_settings
        monkeypatch.setattr(get_settings(), "serper_api_key_1", "key-one")
        service._serper_cooldown.clear()
        calls = []
        def fake_post(url, headers=None, json=None, timeout=None):
            calls.append(url)
            return httpx.Response(200, json=SERPER_RESPONSE)
        monkeypatch.setattr(httpx, "post", fake_post)
        result = service.find_competitors("dentist", "Pune", top_n=10)
        assert calls[0] == "https://google.serper.dev/places"
        assert len(result) == 2

    def test_derive_terms(self):
        assert service.derive_terms("agro tourism", "pune") == ["agro tourism"]
        assert service.derive_terms("dentist", "Pune") == ["dentist"]
        assert service.derive_terms("bakery, custom cakes, fresh bread", "Baner") == ["bakery", "custom cakes", "fresh bread"]
        assert service.derive_terms("we are the best company") == []

    def test_find_competitors_single_query(self, monkeypatch):
        from app.config import get_settings
        monkeypatch.setattr(get_settings(), "serper_api_key_1", "key-one")
        service._serper_cooldown.clear()
        queries = []
        resp = {"places": [
            {"title": "A", "address": "x", "placeId": "p1", "rating": 4.0, "ratingCount": 50, "latitude": 18.5, "longitude": 73.8, "position": 1},
            {"title": "B", "address": "y", "placeId": "p2", "rating": 4.5, "ratingCount": 100, "latitude": 18.6, "longitude": 73.9, "position": 2},
        ]}
        def fake_post(url, headers=None, json=None, timeout=None):
            queries.append(json["q"])
            return httpx.Response(200, json=resp)
        monkeypatch.setattr(httpx, "post", fake_post)
        result = service.find_competitors("bakery, custom cakes", "Pune", top_n=10)
        assert len(queries) == 1  # single Serper call
        assert len(result) == 2

    def test_empty_response(self, monkeypatch):
        from app.config import get_settings
        monkeypatch.setattr(get_settings(), "serper_api_key_1", "key-one")
        service._serper_cooldown.clear()
        monkeypatch.setattr(httpx, "post", lambda **kw: httpx.Response(200, json={"places": []}))
        monkeypatch.setattr(httpx, "post", lambda url, headers=None, json=None, timeout=None: httpx.Response(200, json={"places": []}))
        result = service.serper_places("dentist in Pune")
        assert result == []

    def test_seven_keys_configured(self, monkeypatch):
        from app.config import get_settings
        s = get_settings()
        for i in range(1, 8):
            monkeypatch.setattr(s, f"serper_api_key_{i}", f"key-{i}")
        service._serper_cooldown.clear()
        assert len(s.serper_keys) == 7


class TestMonthlyLimit:
    def test_monthly_limit_warns_but_allows_rerun(self, client, monkeypatch):
        bid = _project(client)
        from app.config import get_settings
        monkeypatch.setattr(get_settings(), "serper_api_key_1", "key-one")
        service._serper_cooldown.clear()
        monkeypatch.setattr(httpx, "post", lambda url, headers=None, json=None, timeout=None: httpx.Response(200, json=SERPER_RESPONSE))
        # Set competitor_research_at to now (same month)
        from app.db import SessionLocal
        from app.models import Business
        db = SessionLocal()
        b = db.get(Business, bid)
        b.competitor_research_at = datetime.now(timezone.utc)
        db.commit()
        db.close()
        # GET still shows the warning
        r = client.get(f"/api/v1/businesses/{bid}/competitor-research")
        assert r.status_code == 200
        assert r.json()["monthly_limit"]["used"] is True
        # POST still succeeds (warning only, not blocked)
        r = client.post(f"/api/v1/businesses/{bid}/competitor-research", json={"keywords": ["dentist in Pune"]})
        assert r.status_code == 202

    def test_new_month_allows_research(self, client, monkeypatch):
        bid = _project(client)
        from app.config import get_settings
        monkeypatch.setattr(get_settings(), "serper_api_key_1", "key-one")
        service._serper_cooldown.clear()
        monkeypatch.setattr(httpx, "post", lambda url, headers=None, json=None, timeout=None: httpx.Response(200, json=SERPER_RESPONSE))
        # Set competitor_research_at to last month
        from app.db import SessionLocal
        from app.models import Business
        db = SessionLocal()
        b = db.get(Business, bid)
        b.competitor_research_at = datetime(2026, 11, 15, tzinfo=timezone.utc)
        db.commit()
        db.close()
        r = client.post(f"/api/v1/businesses/{bid}/competitor-research", json={"keywords": ["dentist in Pune"]})
        assert r.status_code == 202  # accepted

    def test_monthly_limit_info_in_get(self, client, monkeypatch):
        bid = _project(client)
        from app.db import SessionLocal
        from app.models import Business
        db = SessionLocal()
        b = db.get(Business, bid)
        b.competitor_research_at = datetime.now(timezone.utc)
        db.commit()
        db.close()
        r = client.get(f"/api/v1/businesses/{bid}/competitor-research")
        assert r.status_code == 200
        ml = r.json()["monthly_limit"]
        assert ml["used"] is True
        assert ml["next_eligible"] is not None

    def test_interactive_finder_not_blocked_by_monthly_limit(self, client, monkeypatch):
        bid = _project(client)
        from app.config import get_settings
        monkeypatch.setattr(get_settings(), "serper_api_key_1", "key-one")
        service._serper_cooldown.clear()
        def fake_find(q, place, own, top_n, region="IN", language="en", stats=None):
            return [{"name": "A", "rating": 4.5, "reviews": 50, "address": "x", "phone": "", "website": "https://a.example", "maps_link": "", "place_id": "p1", "category": "D", "rank": 1, "lat": 18.52, "lng": 73.85}]
        monkeypatch.setattr(service, "find_competitors", fake_find)
        # Set monthly limit as used
        from app.db import SessionLocal
        from app.models import Business
        db = SessionLocal()
        b = db.get(Business, bid)
        b.competitor_research_at = datetime.now(timezone.utc)
        db.commit()
        db.close()
        # POST /competitors (the interactive finder) should still work
        r = client.post("/api/v1/competitors", json={"business_type": "dentist", "location": "Pune", "business_id": bid, "top_n": 10})
        assert r.status_code == 200
        assert r.json()["count"] >= 1


class TestRegressions:
    def test_places_search_still_uses_google(self, monkeypatch):
        """places_search (used by rank tracking) must still use Google Places, not Serper."""
        from app.config import get_settings
        monkeypatch.setattr(get_settings(), "google_api_key", "fake-google-key")
        service._serper_cooldown.clear()
        called = {}
        def fake_post(url, headers=None, json=None, timeout=None):
            called["url"] = url
            if "places.googleapis.com" in url:
                return httpx.Response(200, json={"places": []})
            return httpx.Response(200, json={"places": []})
        monkeypatch.setattr(httpx, "post", fake_post)
        service.places_search("dentist in Pune")
        assert "places.googleapis.com" in called["url"]

    def test_no_discovery_workflow_uses_maps(self, monkeypatch):
        """No competitor discovery workflow should call serper_maps or maps_search."""
        from app.config import get_settings
        monkeypatch.setattr(get_settings(), "serper_api_key_1", "key-one")
        service._serper_cooldown.clear()
        maps_called = []
        original_maps = service.serper_maps
        def spy_maps(*a, **kw):
            maps_called.append(True)
            return original_maps(*a, **kw)
        monkeypatch.setattr(service, "serper_maps", spy_maps)
        monkeypatch.setattr(httpx, "post", lambda url, headers=None, json=None, timeout=None: httpx.Response(200, json=SERPER_RESPONSE))
        service.find_competitors("dentist", "Pune")
        assert maps_called == [], "find_competitors must not call serper_maps"

    def test_no_google_fallback_on_all_serper_keys_exhausted(self, monkeypatch):
        """When all Serper keys fail, find_competitors raises — never falls back to Google Places."""
        from app.config import get_settings
        monkeypatch.setattr(get_settings(), "serper_api_key_1", "key-one")
        service._serper_cooldown.clear()
        monkeypatch.setattr(httpx, "post", lambda url, headers=None, json=None, timeout=None: httpx.Response(429, json={}))
        google_called = []
        monkeypatch.setattr(service, "_pages", lambda *a, **kw: google_called.append(True) or [])
        with pytest.raises(service.CompetitorSearchError):
            service.find_competitors("dentist", "Pune")
        assert google_called == [], "find_competitors must never fall back to Google Places"

    def test_no_google_fallback_on_empty_serper_results(self, monkeypatch):
        """Empty Serper results do not trigger a Google Places search."""
        from app.config import get_settings
        monkeypatch.setattr(get_settings(), "serper_api_key_1", "key-one")
        service._serper_cooldown.clear()
        monkeypatch.setattr(httpx, "post", lambda url, headers=None, json=None, timeout=None: httpx.Response(200, json={"places": []}))
        google_called = []
        monkeypatch.setattr(service, "_pages", lambda *a, **kw: google_called.append(True) or [])
        result = service.find_competitors("dentist", "Pune")
        assert result == []
        assert google_called == [], "empty Serper results must not trigger Google Places"

    def test_find_competitors_requires_serper(self):
        """find_competitors raises when no Serper keys are configured."""
        service._serper_cooldown.clear()
        with pytest.raises(service.CompetitorSearchError, match="requires Serper"):
            service.find_competitors("dentist", "Pune")

    def test_expand_terms(self):
        assert service._expand_terms(["agro tourism"]) == ["agro tourism", "agri tourism"]
        assert service._expand_terms(["agri tourism"]) == ["agri tourism", "agro tourism"]
        assert service._expand_terms(["dentist"]) == ["dentist"]  # no variant
        assert service._expand_terms(["bakery", "custom cakes"]) == ["bakery", "custom cakes"]

    def test_http_400_key_rotation_only_on_credit_issues(self, monkeypatch):
        """HTTP 400 rotates the key only when the body indicates credit/quota problems."""
        from app.config import get_settings
        s = get_settings()
        monkeypatch.setattr(s, "serper_api_key_1", "key-one")
        monkeypatch.setattr(s, "serper_api_key_2", "key-two")
        service._serper_cooldown.clear()
        calls = []
        def fake_post(url, headers=None, json=None, timeout=None):
            calls.append(headers["X-API-KEY"])
            if headers["X-API-KEY"] == "key-one":
                return httpx.Response(400, text='{"message": "Not enough credits"}')
            return httpx.Response(200, json=SERPER_RESPONSE)
        monkeypatch.setattr(httpx, "post", fake_post)
        result = service.serper_places("dentist in Pune")
        assert calls == ["key-one", "key-two"], "should rotate on credit-related 400"
        assert len(result) == 2

    def test_http_400_no_rotation_on_bad_query(self, monkeypatch):
        """HTTP 400 for a bad query does NOT rotate the key."""
        from app.config import get_settings
        monkeypatch.setattr(get_settings(), "serper_api_key_1", "key-one")
        service._serper_cooldown.clear()
        def fake_post(url, headers=None, json=None, timeout=None):
            return httpx.Response(400, text='{"message": "Invalid search query"}')
        monkeypatch.setattr(httpx, "post", fake_post)
        with pytest.raises(service.CompetitorSearchError):
            service.serper_places("dentist in Pune")
        assert "key-one" not in service._serper_cooldown, "should not rotate on non-credit 400"

    def test_intel_google_places_uses_serper(self, monkeypatch):
        """intel.google_places (competitor research) uses serper_places, not maps_search."""
        from app.competitors import intel
        from app.config import get_settings
        monkeypatch.setattr(get_settings(), "serper_api_key_1", "key-one")
        service._serper_cooldown.clear()
        urls_called = []
        def fake_post(url, headers=None, json=None, timeout=None):
            urls_called.append(url)
            return httpx.Response(200, json=SERPER_RESPONSE)
        monkeypatch.setattr(httpx, "post", fake_post)
        result = intel.google_places("dentist", "Pune", "IN")
        assert any("/places" in u for u in urls_called)
        assert not any("/maps" in u for u in urls_called)
        assert len(result["places"]) == 2
