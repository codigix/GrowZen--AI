"""Nothing invented is ever shown as real: there is no sample-data mode, a missing key means "not available"."""
from datetime import datetime, timedelta, timezone

import pytest

from app.config import get_settings
from app.db import SessionLocal
from app.errors import DataUnavailable
from app.models import Business, GeoResult, Schedule
from app.services import audits, geo, landscape, providers, schedules

AI_KEYS = ("openai_api_key", "groq_api_key", "nvidia_api_key", "gemini_api_key", "perplexity_api_key", "anthropic_api_key")
ADS_KEYS = ("google_ads_developer_token", "google_ads_client_id", "google_ads_client_secret", "google_ads_refresh_token", "google_ads_customer_id")


@pytest.fixture()
def real_only(monkeypatch):
    """No keys: what a fresh install looks like."""
    s = get_settings()
    monkeypatch.setattr(s, "google_places_api_key", "")
    monkeypatch.setattr(s, "google_api_key", "")
    for k in (*AI_KEYS, *ADS_KEYS):
        monkeypatch.setattr(s, k, "")
    return s


def _project(client, name="Real Only Co"):
    r = client.post("/api/v1/businesses", json={"name": name, "primary_category": "Clothing rental service", "city": "Pune", "country": "IN"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_every_provider_refuses_and_names_the_missing_key(real_only):
    for factory, key in [(providers.rank_provider, "GOOGLE_PLACES_API_KEY"), (providers.keyword_provider, "GOOGLE_ADS_REFRESH_TOKEN")]:
        with pytest.raises(DataUnavailable) as e:
            factory()
        assert key in e.value.message and e.value.code == "data_unavailable"


def test_a_real_key_gives_a_live_provider_and_there_is_no_sample_provider(real_only, monkeypatch):
    monkeypatch.setattr(real_only, "google_places_api_key", "k")
    assert providers.rank_provider().source == "live"
    import importlib.util
    assert importlib.util.find_spec("app.services.providers.sample") is None


def test_routes_answer_503_data_unavailable_instead_of_invented_numbers(client, real_only):
    bid = _project(client)
    r = client.post(f"/api/v1/businesses/{bid}/rank-scans", json={"keyword": "clothing rental in pune"})
    assert r.status_code == 503 and r.json()["code"] == "data_unavailable" and "GOOGLE_PLACES_API_KEY" in r.json()["detail"]
    r = client.post(f"/api/v1/businesses/{bid}/keywords/ideas", json={"seed": "lehenga rental"})
    assert r.status_code == 503 and r.json()["code"] == "data_unavailable" and "Keyword Planner" in r.json()["detail"]
    r = client.post(f"/api/v1/businesses/{bid}/geo/run")
    assert r.status_code == 503 and r.json()["code"] == "data_unavailable" and "ANTHROPIC_API_KEY" in r.json()["detail"]
    assert client.get("/api/v1/status").json()["rank_source"] == "unavailable"


def test_an_audit_without_a_data_source_fails_with_the_reason_and_never_counts(client, real_only):
    bid = _project(client)
    db = SessionLocal()
    try:
        b = db.get(Business, bid)
        a = audits.run(db, b, "rankings")
        assert a.status == "failed" and "GOOGLE_PLACES_API_KEY" in a.error and a.score is None
        b.website = "https://realonly.example"
        a = audits.run(db, b, "backlinks")
        assert a.status == "failed" and "Backlink Intelligence" in a.error and a.score is None  # nothing tracked there yet: the reason is stored
        assert {k: v for k, v in audits.latest(db, b).items() if k in ("rankings", "backlinks")} == {}  # a failed run is never the latest result
    finally:
        db.close()


def test_geo_never_stores_random_mentions_and_lists_engines_as_not_connected(client, real_only, monkeypatch):
    bid = _project(client)
    db = SessionLocal()
    try:
        b = db.get(Business, bid)
        with pytest.raises(DataUnavailable):
            geo.run_prompts(db, b)
        assert db.query(GeoResult).filter(GeoResult.business_id == bid).count() == 0
    finally:
        db.close()
    d = client.get(f"/api/v1/businesses/{bid}/geo").json()
    assert [e["engine"] for e in d["engines"]] == list(geo.ENGINE_NAMES) and not any(e["connected"] for e in d["engines"])
    assert d["results"] == [] and "AI Overviews" not in str(d)
    monkeypatch.setattr(real_only, "anthropic_api_key", "sk-test")
    assert [e["engine"] for e in geo.engine_status() if e["connected"]] == ["Claude"]  # only the engine with a key is connected


def test_with_one_engine_only_that_engine_is_asked_and_stored_as_live(client, real_only, monkeypatch):
    monkeypatch.setattr(real_only, "anthropic_api_key", "sk-test")
    monkeypatch.setattr(geo, "_ask", lambda engine, prompt: "Real Only Co is a good choice, see https://realonly.example/")
    bid = _project(client)
    db = SessionLocal()
    try:
        geo.run_prompts(db, db.get(Business, bid))
        rows = db.query(GeoResult).filter(GeoResult.business_id == bid).all()
        assert rows and {g.engine for g in rows} == {"Claude"} and all(g.data_source == "live" for g in rows)
    finally:
        db.close()


def test_the_rank_landscape_has_no_generated_sample_mode():
    assert not hasattr(landscape, "mock_obs") and not hasattr(get_settings(), "rank_landscape_mock")


def test_a_scheduled_job_without_its_data_source_is_skipped_with_the_reason(client, real_only):
    bid = _project(client)
    db = SessionLocal()
    try:
        db.add(Schedule(business_id=bid, job="geo", every="daily", next_run_at=datetime.now(timezone.utc) - timedelta(minutes=5)))
        db.commit()
        schedules.run_due(db)  # must not raise
        s = db.query(Schedule).filter(Schedule.business_id == bid, Schedule.job == "geo").one()
        assert s.last_status == "skipped" and "AI engine key" in s.last_error
        assert s.next_run_at.replace(tzinfo=None) > datetime.now(timezone.utc).replace(tzinfo=None)  # it tries again at its next turn (SQLite returns naive times)
    finally:
        db.close()
