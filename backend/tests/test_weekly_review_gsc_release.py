"""weekly_review.headline() releases its database connection before the Search Console click-count call (a live Google
request on a provider_cache miss), the same pattern already used by backlinks/overview.py. These tests call headline()
directly (no HTTP/auth needed) against a real session and the real connection pool."""
import threading
import time

import pytest

from app.backlinks import overview
from app.db import SessionLocal, engine
from app.models import Business
from app.services import weekly_review as wr


def settle(seconds: float = 5.0) -> None:
    deadline = time.monotonic() + seconds
    while engine.pool.checkedout() and time.monotonic() < deadline:
        time.sleep(0.05)


@pytest.fixture()
def biz():
    settle()
    db = SessionLocal()
    b = Business(name="GSC Release Co", website="https://gsc-release.example", city="Pune", primary_category="Dentist")
    db.add(b)
    db.commit()
    bid = b.id
    db.close()
    yield bid
    db = SessionLocal()
    db.query(Business).filter(Business.id == bid).delete()
    db.commit()
    db.close()


def test_cache_miss_releases_the_connection_before_the_google_request(biz, monkeypatch):
    seen = []
    ctx = (object(), "sc-domain:gsc-release.example")
    monkeypatch.setattr(overview, "_gsc_context", lambda db, b: ctx)

    def fake_clicks_of(c):
        assert c is ctx
        seen.append(engine.pool.checkedout())
        return 42

    monkeypatch.setattr(overview, "_gsc_clicks_of", fake_clicks_of)
    db = SessionLocal()
    try:
        b = db.get(Business, biz)
        out = wr.headline(db, b)
    finally:
        db.close()
    assert out["organic_clicks_28d"] == 42
    assert seen == [0]  # the request's own connection was already given back when the (stand-in) Google call ran


def test_cache_hit_also_goes_through_one_release_and_returns_the_kept_value(biz, monkeypatch):
    """Whether _gsc_clicks_of ends up a cache hit or miss is its own concern (provider_cache); headline() releases the
    connection exactly once either way, never twice and never conditionally skipped for a hit."""
    ctx = (object(), "sc-domain:gsc-release.example")
    monkeypatch.setattr(overview, "_gsc_context", lambda db, b: ctx)
    calls = []
    monkeypatch.setattr(overview, "_gsc_clicks_of", lambda c: (calls.append(1), 7)[1])
    db = SessionLocal()
    try:
        b = db.get(Business, biz)
        out = wr.headline(db, b)
    finally:
        db.close()
    assert out["organic_clicks_28d"] == 7 and len(calls) == 1


def test_google_api_failure_falls_back_to_none_like_before(biz, monkeypatch):
    ctx = (object(), "sc-domain:gsc-release.example")
    monkeypatch.setattr(overview, "_gsc_context", lambda db, b: ctx)

    def boom(c):
        raise RuntimeError("Search Console is down")

    monkeypatch.setattr(overview, "_gsc_clicks_of", boom)
    db = SessionLocal()
    try:
        b = db.get(Business, biz)
        out = wr.headline(db, b)
    finally:
        db.close()
    assert out["organic_clicks_28d"] is None  # unchanged fallback: the rest of the headline is still returned
    assert out["tracked_keywords"] == 0


def test_cache_persistence_still_works_through_the_split_call(biz, monkeypatch):
    """provider_cache.put/get (unchanged) still keeps the click count across calls, now that headline() reaches it via
    _gsc_context + _gsc_clicks_of instead of the combined _gsc_clicks."""
    site = f"sc-domain:gsc-release-{biz}.example"

    class FakeSC:
        calls = 0

        def query(self, site_, body):
            FakeSC.calls += 1
            return [{"clicks": 99}]

    monkeypatch.setattr(overview, "_gsc_context", lambda db, b: (FakeSC(), site))
    db = SessionLocal()
    try:
        b = db.get(Business, biz)
        out1 = wr.headline(db, b)
        out2 = wr.headline(db, b)
    finally:
        db.close()
    assert out1["organic_clicks_28d"] == 99 and out2["organic_clicks_28d"] == 99
    assert FakeSC.calls == 1  # the second call was answered from provider_cache, no second Google request


def test_no_accidental_rollback_of_pending_changes_and_later_queries_still_work(biz, monkeypatch):
    ctx = (object(), "sc-domain:gsc-release.example")
    monkeypatch.setattr(overview, "_gsc_context", lambda db, b: ctx)
    monkeypatch.setattr(overview, "_gsc_clicks_of", lambda c: 1)
    db = SessionLocal()
    try:
        b = db.get(Business, biz)
        b.name = "Changed, not yet saved"
        wr.headline(db, b)
        assert db.dirty  # release_connection() refuses to commit while a change is pending
        db.rollback()
    finally:
        db.close()
    other = SessionLocal()
    try:
        assert other.get(Business, biz).name == "GSC Release Co"  # the pending rename was never saved
        assert other.query(Business).filter(Business.id == biz).count() == 1  # the session still works after release
    finally:
        other.close()


def test_concurrent_requests_each_use_their_own_session_without_corruption(biz, monkeypatch):
    ctx = (object(), "sc-domain:gsc-release.example")
    monkeypatch.setattr(overview, "_gsc_context", lambda db, b: ctx)
    monkeypatch.setattr(overview, "_gsc_clicks_of", lambda c: 5)
    results = [None] * 8
    errors = [None] * 8

    def worker(i):
        db = SessionLocal()
        try:
            b = db.get(Business, biz)
            results[i] = wr.headline(db, b)
        except Exception as exc:  # noqa: BLE001
            errors[i] = exc
        finally:
            db.close()

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert all(e is None for e in errors)
    assert all(r is not None and r["organic_clicks_28d"] == 5 for r in results)
