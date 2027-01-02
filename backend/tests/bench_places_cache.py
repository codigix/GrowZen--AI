"""Benchmark: unbounded dict cache vs bounded OrderedDict LRU cache for Serper Places."""
import sys
import time
import tracemalloc
from collections import OrderedDict
from typing import Any

import pytest

PLACES_TTL_S = 600
PLACES_MAX = 500

FAKE_ENTRY: list[dict[str, Any]] = [{"title": f"Place {i}", "rating": 4.0, "ratingCount": 50} for i in range(20)]


def _old_cache_sim(n_unique: int, n_repeat: int) -> dict:
    """Simulate the old unbounded dict cache."""
    cache: dict[tuple, tuple[float, list]] = {}
    tracemalloc.start()
    t0 = time.perf_counter()
    mono = 0.0
    for i in range(n_unique):
        key = (f"query-{i}", "in", "en", 20)
        cache[key] = (mono, list(FAKE_ENTRY))
        mono += 0.01
    for _ in range(n_repeat):
        key = (f"query-{n_unique - 1}", "in", "en", 20)
        _ = cache.get(key)
    elapsed = time.perf_counter() - t0
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    return {"time_ms": round(elapsed * 1000, 1), "peak_kb": round(peak / 1024), "entries": len(cache)}


def _new_cache_sim(n_unique: int, n_repeat: int) -> dict:
    """Simulate the new bounded OrderedDict LRU cache."""
    cache: OrderedDict[tuple, tuple[float, list]] = OrderedDict()
    tracemalloc.start()
    t0 = time.perf_counter()
    mono = 0.0
    for i in range(n_unique):
        key = (f"query-{i}", "in", "en", 20)
        while len(cache) >= PLACES_MAX:
            cache.popitem(last=False)
        cache[key] = (mono, list(FAKE_ENTRY))
        mono += 0.01
    for _ in range(n_repeat):
        key = (f"query-{n_unique - 1}", "in", "en", 20)
        entry = cache.get(key)
        if entry is not None:
            cache.move_to_end(key)
    elapsed = time.perf_counter() - t0
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    return {"time_ms": round(elapsed * 1000, 1), "peak_kb": round(peak / 1024), "entries": len(cache)}


def test_benchmark_places_cache():
    n_unique = 2000
    n_repeat = 5000

    old = _old_cache_sim(n_unique, n_repeat)
    new = _new_cache_sim(n_unique, n_repeat)

    print(f"\n{'Metric':<30} {'Old':>10} {'New':>10}")
    print("-" * 52)
    print(f"{'Cache entries after workload':<30} {old['entries']:>10} {new['entries']:>10}")
    print(f"{'Peak memory (KB)':<30} {old['peak_kb']:>10} {new['peak_kb']:>10}")
    print(f"{'Total time (ms)':<30} {old['time_ms']:>10} {new['time_ms']:>10}")

    assert new["entries"] <= PLACES_MAX, f"new cache has {new['entries']} entries, max is {PLACES_MAX}"
    assert old["entries"] == n_unique
    assert new["peak_kb"] < old["peak_kb"], "bounded cache should use less memory"
