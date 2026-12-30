"""GET /businesses/{id}/seo-autopilot: flow.evaluate() matches every tracked keyword against every crawled page
(O(keywords x pages)), which is seconds of CPU on a project with a few hundred of each. The root settings view,
opened on every dashboard load, now keeps that result for 60s per project instead of recomputing it on each request.
A PUT must still see fresh data at once."""
from app.routers import seo_autopilot as router


def test_journey_is_cached_and_put_invalidates_it(client, monkeypatch):
    bid = client.post("/api/v1/businesses", json={"name": "Cache Co", "website": "https://cache.example/"}).json()["id"]
    router._JOURNEY.clear()
    calls = []
    real_evaluate = router.flow.evaluate

    def counted(db, b):
        calls.append(1)
        return real_evaluate(db, b)
    monkeypatch.setattr(router.flow, "evaluate", counted)

    first = client.get(f"/api/v1/businesses/{bid}/seo-autopilot").json()
    assert len(calls) == 1

    again = client.get(f"/api/v1/businesses/{bid}/seo-autopilot").json()
    assert again["journey"] == first["journey"]
    assert len(calls) == 1  # served from the cache, not worked out again

    r = client.put(f"/api/v1/businesses/{bid}/seo-autopilot", json={"enabled": True, "policy": {}})
    assert r.status_code == 200
    assert len(calls) == 2  # a settings save must not show a stale journey

    client.get(f"/api/v1/businesses/{bid}/seo-autopilot")
    assert len(calls) == 2  # back to being served from the cache after the save refreshed it
