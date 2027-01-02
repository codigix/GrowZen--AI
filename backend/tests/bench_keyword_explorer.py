"""Benchmark POST /api/keywords — measures async coordination overhead.

Mocks external HTTP calls (2ms simulated latency) to isolate Python/asyncio cost.
Tests both cold (new client) and warm (reused client) scenarios.
"""
import asyncio
import sys
import time
import tracemalloc

sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parent.parent))

from keyword_explorer.services.keyword_engine import KeywordEngine
from keyword_explorer.schemas.keyword import KeywordSearchRequest
from keyword_explorer.services.platforms import PLATFORM_REGISTRY

FAKE_SUGGESTIONS = [f"suggestion {i}" for i in range(10)]


async def _fake_fetch(client, query, language, country):
    await asyncio.sleep(0.002)
    return [f"{query} {s}" for s in FAKE_SUGGESTIONS]


def _print_stats(label, timings, mem_peaks):
    timings = sorted(timings)
    n = len(timings)
    trimmed = timings[n // 10 : -max(1, n // 10)]
    avg = sum(trimmed) / len(trimmed)
    p50 = timings[n // 2]
    p95 = timings[int(n * 0.95)]
    avg_mem = sum(mem_peaks) / n
    print(f"\n{label} (runs: {n})")
    print(f"{'Metric':<25} {'Value':>10}")
    print("-" * 37)
    print(f"{'Trimmed avg (ms)':<25} {avg*1000:>10.1f}")
    print(f"{'P50 (ms)':<25} {p50*1000:>10.1f}")
    print(f"{'P95 (ms)':<25} {p95*1000:>10.1f}")
    print(f"{'Min (ms)':<25} {min(timings)*1000:>10.1f}")
    print(f"{'Max (ms)':<25} {max(timings)*1000:>10.1f}")
    print(f"{'Avg peak mem (KB)':<25} {avg_mem/1024:>10.1f}")


async def benchmark(n_runs=30):
    request = KeywordSearchRequest(
        keyword="seo marketing",
        country="IN",
        language="en",
        platforms=["google", "youtube", "bing", "amazon", "duckduckgo", "ebay", "app_stores"],
        limit=100,
        include_expansions=True,
    )

    originals = {}
    for pid, fetcher in PLATFORM_REGISTRY.items():
        originals[pid] = fetcher.fetch_suggestions
        fetcher.fetch_suggestions = _fake_fetch

    try:
        # Cold: new client each run (close between runs)
        cold_timings = []
        cold_mem = []
        for _ in range(n_runs):
            engine = KeywordEngine()
            engine._cache.clear()
            tracemalloc.start()
            t0 = time.perf_counter()
            result = await engine.execute_search(request)
            elapsed = time.perf_counter() - t0
            _, peak = tracemalloc.get_traced_memory()
            tracemalloc.stop()
            cold_timings.append(elapsed)
            cold_mem.append(peak)
            await engine.aclose()

        _print_stats("COLD (new client each request)", cold_timings, cold_mem)
        print(f"Keywords returned: {len(result)}")

        # Warm: reuse client across runs
        engine = KeywordEngine()
        warm_timings = []
        warm_mem = []
        for _ in range(n_runs):
            engine._cache.clear()
            tracemalloc.start()
            t0 = time.perf_counter()
            result = await engine.execute_search(request)
            elapsed = time.perf_counter() - t0
            _, peak = tracemalloc.get_traced_memory()
            tracemalloc.stop()
            warm_timings.append(elapsed)
            warm_mem.append(peak)

        await engine.aclose()
        _print_stats("WARM (persistent client)", warm_timings, warm_mem)
        print(f"Keywords returned: {len(result)}")

    finally:
        for pid, orig in originals.items():
            PLATFORM_REGISTRY[pid].fetch_suggestions = orig


if __name__ == "__main__":
    asyncio.run(benchmark(30))
