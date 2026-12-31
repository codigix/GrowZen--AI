"""hub.counts(): concurrent callers for the same business share one hub.links() computation (a business-level lock), callers for different
businesses never block each other, a failed computation is not cached and is retried, and the 60s TTL still governs the cache."""
import threading
import time
from types import SimpleNamespace

import pytest

from app.backlinks import hub


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    monkeypatch.setattr(hub, "_counted", {})
    monkeypatch.setattr(hub, "_counted_locks", {})


def biz(bid):
    return SimpleNamespace(id=bid)


def _fake_links(calls, delay=0.05, fail_first=False):
    state = {"n": 0}
    lock = threading.Lock()

    def inner(db, b, **kw):
        with lock:
            state["n"] += 1
            mine = state["n"]
        calls.append(b.id)
        time.sleep(delay)  # long enough that every other thread has had the chance to queue up on the business lock
        if fail_first and mine == 1:
            raise RuntimeError("boom")
        return {"state": "ok", "links": [{"source_domain": "a.com", "is_live": True, "verified": True}], "referral_only": []}
    return inner


@pytest.mark.parametrize("n", [10, 25, 50])
def test_concurrent_cold_cache_callers_compute_once(monkeypatch, n):
    calls: list[int] = []
    monkeypatch.setattr(hub, "links", _fake_links(calls))
    results = [None] * n
    start = threading.Barrier(n)  # release every thread at once, so they all race for the lock together

    def worker(i):
        start.wait(timeout=5)
        results[i] = hub.counts(None, biz(42))
    threads = [threading.Thread(target=worker, args=(i,)) for i in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=10)
    assert len(calls) == 1  # one business, one computation, no matter how many callers arrived together
    assert all(r == results[0] for r in results)  # every caller got the identical result


def test_different_businesses_compute_independently():
    calls: list[int] = []

    def slow(db, b, **kw):
        calls.append(b.id)
        time.sleep(0.2)
        return {"state": "ok", "links": [], "referral_only": []}
    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(hub, "links", slow)
        start = time.time()
        threads = [threading.Thread(target=hub.counts, args=(None, biz(i))) for i in (1, 2)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=5)
        elapsed = time.time() - start
    assert sorted(calls) == [1, 2]
    assert elapsed < 0.35  # the two businesses ran at the same time, not one after the other


def test_cache_hit_then_miss_at_ttl(monkeypatch):
    calls: list[int] = []
    monkeypatch.setattr(hub, "links", _fake_links(calls))
    clock = {"t": 1000.0}
    monkeypatch.setattr(time, "time", lambda: clock["t"])
    b = biz(7)
    hub.counts(None, b)
    clock["t"] += 59
    hub.counts(None, b)
    assert len(calls) == 1  # still within the 60s TTL
    clock["t"] += 2
    hub.counts(None, b)
    assert len(calls) == 2  # past the TTL: recomputed


def test_failed_calculation_propagates_and_is_not_cached_then_retries(monkeypatch):
    calls: list[int] = []
    monkeypatch.setattr(hub, "links", _fake_links(calls, fail_first=True))
    b = biz(9)
    with pytest.raises(RuntimeError, match="boom"):
        hub.counts(None, b)
    assert hub._counted.get(9) is None  # a failed owner computation leaves nothing cached
    out = hub.counts(None, b)  # the next call retries and succeeds
    assert out["backlinks"] == 1
    assert len(calls) == 2


def test_a_failing_owner_does_not_block_other_waiters(monkeypatch):
    """If the owner's computation raises, the lock is still released (no deadlock) and a waiter that arrives right after can proceed."""
    calls: list[int] = []
    release = threading.Event()

    def owner_fails(db, b, **kw):
        calls.append("owner")
        release.wait(timeout=5)
        raise RuntimeError("boom")

    def waiter_succeeds(db, b, **kw):
        calls.append("waiter")
        return {"state": "ok", "links": [], "referral_only": []}
    monkeypatch.setattr(hub, "links", owner_fails)
    b = biz(11)
    owner_done = threading.Event()

    def run_owner():
        try:
            hub.counts(None, b)
        except RuntimeError:
            pass
        owner_done.set()
    t = threading.Thread(target=run_owner)
    t.start()
    time.sleep(0.05)  # let the owner take the lock first
    release.set()
    t.join(timeout=5)
    assert owner_done.is_set()
    monkeypatch.setattr(hub, "links", waiter_succeeds)
    out = hub.counts(None, b)  # the lock was released: this does not hang
    assert out["backlinks"] == 0
