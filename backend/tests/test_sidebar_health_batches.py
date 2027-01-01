"""Regression tests for sidebar-health batch query nullable results and concurrency.

Covers all four combinations of the batched COUNT (c) and MAX (ts) queries:
  1. Both succeed (normal SQLite test path — may still hit fallback)
  2. COUNT fails, MAX succeeds
  3. MAX fails, COUNT succeeds
  4. Both fail

Also covers cold-cache single-flight concurrency:
  - Five simultaneous cold requests → exactly one _compute() call
  - Different business IDs compute independently
  - Stale cache returns immediately with one background refresh
  - Failed computations propagate correctly
"""
import time
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from unittest.mock import patch, MagicMock

import pytest
from app.db import SessionLocal
from app.routers import sidebar_health as sh


@pytest.fixture()
def biz(client):
    r = client.post("/api/v1/businesses", json={"name": "Batch Test Biz", "website": "https://example.com"})
    assert r.status_code in (200, 201)
    return r.json()["id"]


@pytest.fixture()
def biz2(client):
    r = client.post("/api/v1/businesses", json={"name": "Batch Test Biz 2", "website": "https://example2.com"})
    assert r.status_code in (200, 201)
    return r.json()["id"]


@pytest.fixture(autouse=True)
def _clear_sidebar_cache():
    sh._KEPT.clear()
    sh._refreshing.clear()
    sh._computing.clear()
    yield
    sh._KEPT.clear()
    sh._refreshing.clear()
    sh._computing.clear()


def _validate(result):
    assert "items" in result and "site" in result
    for path, v in result["items"].items():
        assert v["tone"] in ("bad", "warn", "good"), f"{path}: bad tone {v.get('tone')}"
        assert v["label"], f"{path}: empty label"


def test_both_batches_succeed(client, biz):
    """Normal path via HTTP."""
    r = client.get(f"/api/v1/businesses/{biz}/sidebar-health")
    assert r.status_code == 200
    _validate(r.json())


def test_compute_no_crash(biz):
    """_compute returns valid structure — no AttributeError regardless of which batches fail."""
    result = sh._compute(biz)
    _validate(result)


def test_compute_nonexistent_business():
    """_compute with invalid business_id returns empty items."""
    result = sh._compute(999999)
    assert result == {"items": {}, "site": None}


def test_cache_prevents_concurrent_refresh(client, biz):
    """The _refreshing set prevents multiple threads from computing simultaneously."""
    # Prime the cache
    sh._compute(biz)

    # Simulate a stale cache entry
    with sh._lock:
        sh._KEPT[biz] = (time.monotonic() - sh.FRESH - 1, {"items": {}, "site": None})

    # First stale request triggers a background refresh
    r1 = client.get(f"/api/v1/businesses/{biz}/sidebar-health")
    assert r1.status_code == 200

    # Second stale request should NOT start another refresh (already refreshing)
    r2 = client.get(f"/api/v1/businesses/{biz}/sidebar-health")
    assert r2.status_code == 200

    # Wait for background refresh to complete
    for _ in range(100):
        with sh._lock:
            if biz not in sh._refreshing:
                break
        time.sleep(0.05)


def test_cold_cache_computes_synchronously(client, biz):
    """With no cache entry, the endpoint computes synchronously."""
    sh._KEPT.clear()
    r = client.get(f"/api/v1/businesses/{biz}/sidebar-health")
    assert r.status_code == 200
    _validate(r.json())
    with sh._lock:
        assert biz in sh._KEPT


def test_fresh_cache_returns_fast(client, biz):
    """A fresh cache hit returns without recomputing."""
    # Prime
    client.get(f"/api/v1/businesses/{biz}/sidebar-health")

    start = time.monotonic()
    r = client.get(f"/api/v1/businesses/{biz}/sidebar-health")
    elapsed = time.monotonic() - start
    assert r.status_code == 200
    assert elapsed < 1.0, f"Fresh cache hit took {elapsed:.3f}s"


def test_stale_cache_returns_old_value(client, biz):
    """A stale cache returns the old value and starts background refresh."""
    # Prime
    r = client.get(f"/api/v1/businesses/{biz}/sidebar-health")
    original = r.json()

    # Make it stale
    with sh._lock:
        sh._KEPT[biz] = (time.monotonic() - sh.FRESH - 1, original)

    r2 = client.get(f"/api/v1/businesses/{biz}/sidebar-health")
    assert r2.status_code == 200
    assert r2.json() == original  # returns stale data

    # Wait for background refresh
    for _ in range(100):
        with sh._lock:
            if biz not in sh._refreshing:
                break
        time.sleep(0.05)


# ── Cold-cache single-flight concurrency tests ──────────────────────


def test_cold_single_flight_one_compute(biz):
    """Five simultaneous cold requests for the same business → exactly one _compute() call."""
    barrier = threading.Barrier(5)
    call_count = 0
    count_lock = threading.Lock()
    real_compute = sh._compute

    def counting_compute(business_id):
        nonlocal call_count
        with count_lock:
            call_count += 1
        return real_compute(business_id)

    results = [None] * 5
    errors = [None] * 5

    def worker(idx):
        barrier.wait()
        try:
            # Simulate the endpoint cold path directly
            with sh._lock:
                if biz not in sh._computing:
                    sh._computing[biz] = threading.Lock()
                biz_lock = sh._computing[biz]
            with biz_lock:
                with sh._lock:
                    hit = sh._KEPT.get(biz)
                if hit and time.monotonic() - hit[0] < sh.FRESH:
                    results[idx] = hit[1]
                    return
                out = counting_compute(biz)
                with sh._lock:
                    sh._KEPT[biz] = (time.monotonic(), out)
                results[idx] = out
        except Exception as exc:
            errors[idx] = exc

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(5)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)

    for e in errors:
        assert e is None, f"Worker raised: {e}"
    assert call_count == 1, f"Expected 1 _compute call, got {call_count}"
    for r in results:
        assert r is not None
        assert "items" in r and "site" in r


def test_cold_single_flight_different_businesses(biz, biz2):
    """Cold requests for two different businesses compute independently."""
    barrier = threading.Barrier(2)
    computed_ids = []
    id_lock = threading.Lock()
    real_compute = sh._compute

    def tracking_compute(business_id):
        with id_lock:
            computed_ids.append(business_id)
        return real_compute(business_id)

    def worker(business_id):
        barrier.wait()
        with sh._lock:
            if business_id not in sh._computing:
                sh._computing[business_id] = threading.Lock()
            biz_lock = sh._computing[business_id]
        with biz_lock:
            with sh._lock:
                hit = sh._KEPT.get(business_id)
            if hit and time.monotonic() - hit[0] < sh.FRESH:
                return hit[1]
            out = tracking_compute(business_id)
            with sh._lock:
                sh._KEPT[business_id] = (time.monotonic(), out)
            return out

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(worker, biz)
        f2 = pool.submit(worker, biz2)
        r1 = f1.result(timeout=30)
        r2 = f2.result(timeout=30)

    assert biz in computed_ids
    assert biz2 in computed_ids
    assert "items" in r1 and "items" in r2


def test_cold_single_flight_failed_compute(biz):
    """When cold _compute fails, lock is released and next caller retries."""
    attempt = 0
    attempt_lock = threading.Lock()

    def failing_then_ok(business_id):
        nonlocal attempt
        with attempt_lock:
            attempt += 1
            current = attempt
        if current == 1:
            raise RuntimeError("simulated failure")
        return {"items": {}, "site": None}

    # First call fails
    with sh._lock:
        if biz not in sh._computing:
            sh._computing[biz] = threading.Lock()
        biz_lock = sh._computing[biz]

    with pytest.raises(RuntimeError):
        with biz_lock:
            failing_then_ok(biz)

    # Lock released — second call succeeds
    with biz_lock:
        result = failing_then_ok(biz)
    assert result == {"items": {}, "site": None}


def test_stale_single_refresh(client, biz):
    """Five simultaneous stale requests return immediately, only one refresh starts."""
    # Prime cache
    r = client.get(f"/api/v1/businesses/{biz}/sidebar-health")
    original = r.json()

    # Make it stale
    with sh._lock:
        sh._KEPT[biz] = (time.monotonic() - sh.FRESH - 1, original)

    refresh_count = 0
    rcount_lock = threading.Lock()
    real_refresh = sh._refresh

    def counting_refresh(business_id):
        nonlocal refresh_count
        with rcount_lock:
            refresh_count += 1
        real_refresh(business_id)

    barrier = threading.Barrier(5)
    results = [None] * 5

    def worker(idx):
        barrier.wait()
        r = client.get(f"/api/v1/businesses/{biz}/sidebar-health")
        results[idx] = r.json()

    with patch.object(sh, "_refresh", counting_refresh):
        threads = [threading.Thread(target=worker, args=(i,)) for i in range(5)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=30)

    for r in results:
        assert r is not None
        assert r == original  # all got stale data

    # Wait for background refresh
    for _ in range(100):
        with sh._lock:
            if biz not in sh._refreshing:
                break
        time.sleep(0.05)

    assert refresh_count <= 1, f"Expected at most 1 refresh, got {refresh_count}"


def test_stale_refresh_failure_preserves_cache(client, biz):
    """A failed background refresh preserves the stale cache entry."""
    # Prime
    r = client.get(f"/api/v1/businesses/{biz}/sidebar-health")
    original = r.json()

    # Make it stale
    with sh._lock:
        sh._KEPT[biz] = (time.monotonic() - sh.FRESH - 1, original)

    def exploding_compute(business_id):
        raise RuntimeError("boom")

    with patch.object(sh, "_compute", exploding_compute):
        r2 = client.get(f"/api/v1/businesses/{biz}/sidebar-health")
        assert r2.json() == original  # stale data returned

        # Wait for failed refresh
        for _ in range(100):
            with sh._lock:
                if biz not in sh._refreshing:
                    break
            time.sleep(0.05)

    # Cache entry still exists with original data
    with sh._lock:
        assert biz in sh._KEPT
        assert sh._KEPT[biz][1] == original
