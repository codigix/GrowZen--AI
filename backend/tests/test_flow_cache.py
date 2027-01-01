"""GET /businesses/{id}/flow's own cache: fresh, stale-while-refreshing, expired, concurrent misses, a failed refresh, and no cross-business leaks."""
import threading
import time

from app.routers import flow as flow_router
from app.services import flow


def project(client, **extra):
    r = client.post("/api/v1/businesses", json={"name": "Flow Cache Co", **extra})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_a_cold_miss_returns_the_same_journey_as_evaluate_and_fills_the_cache(client):
    bid = project(client)
    got = client.get(f"/api/v1/businesses/{bid}/flow").json()
    from app.db import SessionLocal
    from app.models import Business
    with SessionLocal() as db:
        want = flow.evaluate(db, db.get(Business, bid))
    assert got == want
    assert bid in flow_router._journeys and flow_router._journeys[bid][1] == want


def test_a_warm_hit_does_not_call_evaluate_again(client, monkeypatch):
    bid = project(client)
    first = client.get(f"/api/v1/businesses/{bid}/flow").json()
    calls = []
    real = flow.evaluate
    monkeypatch.setattr(flow, "evaluate", lambda *a, **k: (calls.append(1), real(*a, **k))[1])
    again = client.get(f"/api/v1/businesses/{bid}/flow").json()
    assert again == first and not calls  # served from the cache: evaluate() was not called a second time


def test_the_cache_is_recomputed_once_it_fully_expires(client, monkeypatch):
    bid = project(client)
    client.get(f"/api/v1/businesses/{bid}/flow")
    when, j = flow_router._journeys[bid]
    flow_router._journeys[bid] = (when - flow_router._KEEP - 1, j)  # older than _KEEP: a hard miss
    calls = []
    real = flow.evaluate
    monkeypatch.setattr(flow, "evaluate", lambda *a, **k: (calls.append(1), real(*a, **k))[1])
    client.get(f"/api/v1/businesses/{bid}/flow")
    assert calls  # evaluate() ran again


def test_a_stale_hit_is_served_at_once_while_a_refresh_runs_in_the_background(client, monkeypatch):
    bid = project(client)
    first = client.get(f"/api/v1/businesses/{bid}/flow").json()
    when, j = flow_router._journeys[bid]
    flow_router._journeys[bid] = (when - flow_router._FRESH - 1, j)  # older than _FRESH, still within _KEEP: stale
    calls = threading.Event()
    real = flow.evaluate
    def counted(*a, **k):
        calls.set()
        return real(*a, **k)
    monkeypatch.setattr(flow, "evaluate", counted)
    again = client.get(f"/api/v1/businesses/{bid}/flow").json()
    assert again == first  # the stale journey is returned immediately, unchanged
    assert calls.wait(2), "a background refresh should have called evaluate()"
    for _ in range(40):
        if flow_router._journeys[bid][0] > when:
            break
        time.sleep(0.05)
    assert flow_router._journeys[bid][0] > when  # the cache was refreshed behind the response


def test_concurrent_requests_for_the_same_business_share_one_evaluate(client, monkeypatch):
    bid = project(client)
    flow_router._journeys.clear()
    calls = []
    real = flow.evaluate
    def slow(*a, **k):
        calls.append(1)
        time.sleep(0.2)  # wide enough that the other requests arrive while this one still holds the per-business lock
        return real(*a, **k)
    monkeypatch.setattr(flow, "evaluate", slow)
    out = []
    def hit():
        out.append(client.get(f"/api/v1/businesses/{bid}/flow").json())
    threads = [threading.Thread(target=hit) for _ in range(5)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(5)
    assert len(calls) == 1, "five concurrent misses must share a single evaluate() call"
    assert all(o == out[0] for o in out)


def test_a_failed_refresh_keeps_showing_the_last_good_journey(client, monkeypatch):
    bid = project(client)
    good = client.get(f"/api/v1/businesses/{bid}/flow").json()
    when, j = flow_router._journeys[bid]
    flow_router._journeys[bid] = (when - flow_router._KEEP - 1, j)  # a hard miss
    def boom(*a, **k):
        raise RuntimeError("boom")
    monkeypatch.setattr(flow, "evaluate", boom)
    again = client.get(f"/api/v1/businesses/{bid}/flow").json()
    assert again == good  # the failed recompute did not erase the last good journey


def test_two_businesses_never_share_a_cached_journey(client):
    a = project(client, website="https://flow-cache-a.example")
    b = project(client, website="https://flow-cache-b.example")
    client.post(f"/api/v1/businesses/{b}/keywords", json=[{"keyword": f"kw {i}", "tracked": True} for i in range(8)])
    fa = client.get(f"/api/v1/businesses/{a}/flow").json()
    fb = client.get(f"/api/v1/businesses/{b}/flow").json()
    assert fa != fb  # b has tracked keywords, a does not
    assert a in flow_router._journeys and b in flow_router._journeys and flow_router._journeys[a][1] != flow_router._journeys[b][1]


def test_the_dashboard_summary_still_matches_the_single_business_reading(client):
    bid = project(client, website="https://flow-cache-c.example")
    one = client.get(f"/api/v1/businesses/{bid}/flow").json()
    projects = client.get("/api/v1/flow/projects").json()["projects"]
    p = projects[str(bid)]
    assert p["done"] == one["done"] and p["total"] == one["total"] and p["percent"] == one["percent"]
    assert "steps" not in p  # the dashboard keeps its smaller shape
