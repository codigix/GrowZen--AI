"""The AI looks at competitors when somebody searches for them, and at no other time: opening or refreshing the page only reads what it said (offline)."""
import re

import pytest

from app.competitors import intel, relevance
from app.competitors import router as comp_router
from app.db import SessionLocal
from app.models import Business, Competitor
from app.services import ai, competitor_analysis as ca

FOUND = [{"name": "Glam Rental", "website": "https://glam.example", "place_id": "p1", "address": "Baner, Pune", "phone": "", "rating": 4.5, "reviews": 10, "maps_link": "", "category": "Clothing rental"},
         {"name": "Saree Shop", "website": "", "place_id": "p2", "address": "Aundh, Pune", "phone": "", "rating": 4.1, "reviews": 5, "maps_link": "", "category": "Saree shop"}]


@pytest.fixture
def calls(monkeypatch):
    """Every question put to the AI, with how many businesses it was about."""
    seen = []

    def answer(system, user, **kw):
        n = len(re.findall(r'"i": \d+, "name"', user))
        seen.append(n)
        return {"results": [{"i": i, "same_services": 90, "same_intent": 91, "kind": "clothing rental", "reason": f"Answer {len(seen)}"} for i in range(n)]}
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    monkeypatch.setattr(ai, "complete_json", answer)
    monkeypatch.setattr(intel, "scan_site", lambda *a, **k: {})
    monkeypatch.setattr(comp_router, "discover", lambda b, body: ([dict(x) for x in FOUND], 1))
    from app.services import keyword_locations
    monkeypatch.setattr(keyword_locations, "place_pin", lambda *a, **k: {"lat": 18.5, "lng": 73.8})
    ca._rated.clear()
    return seen


@pytest.fixture
def bid(client):
    r = client.post("/api/v1/businesses", json={"name": "Rental Co", "city": "Pune", "website": "https://rental.example", "services": [{"name": "Lehenga rental", "description": "x"}]})
    return r.json()["id"]


def _find(client, bid):
    r = client.post("/api/v1/competitors", json={"business_type": "clothing rental", "location": "Pune", "business_id": bid})
    assert r.status_code == 200, r.text


def _open_page(client, bid, place=""):
    """What the competitor page asks for each time it opens."""
    ws = f"/api/v1/businesses/{bid}/keyword-workspace"
    for path in (f"/api/v1/businesses/{bid}/competitor-research", f"/api/v1/competitors?business_id={bid}", f"/api/v1/audit/competitors?business_id={bid}&limit=200&slim=true",
                 f"/api/v1/businesses/{bid}/competitor-table?rate=false&place={place}", f"{ws}/competitor-analysis/config", f"{ws}/competitor-analysis/progress", f"{ws}/competitor-gap"):
        assert client.get(path).status_code == 200, path
    for path in ("", "/top-keywords", "/trend", "/pages"):
        assert client.post(f"{ws}/competitor-analysis{path}", json={"domains": ["glam.example"]}).status_code == 200, path
    assert client.post(f"{ws}/competitor-analysis/ratings", json={"location": place or None}).status_code == 200
    return client.get(f"/api/v1/businesses/{bid}/competitor-table?place={place}").json()["rating"]["by_id"]


def _save(client, bid):
    assert client.post("/api/v1/competitors/manual", json={"business_id": bid, "url": "https://glam.example", "name": "Glam Rental", "found": FOUND[0]}).status_code == 201
    assert client.post("/api/v1/competitors/maps", json={"business_id": bid, "name": "Saree Shop", "cid": "p2", "address": "Aundh, Pune"}).status_code == 201


def test_only_the_search_asks_the_ai(client, bid, calls):
    _find(client, bid)
    assert calls == [2]  # one question about both
    _save(client, bid)
    for place in ("", "", "Aundh", "Baner"):
        rated = _open_page(client, bid, place)
        ca._rated.clear()  # the server restarted: nothing is left in memory
    assert calls == [2]
    assert len(rated) == 2 and all(r["relevance"]["judged_by"] == "ai" and r["relevance"]["reason"] == "Answer 1" for r in rated.values())


def test_a_competitor_added_by_hand_is_judged_at_the_next_search(client, bid, calls):
    client.post("/api/v1/competitors/manual", json={"business_id": bid, "url": "https://byhand.example", "name": "By Hand"})
    rated = _open_page(client, bid)
    assert calls == [] and next(iter(rated.values()))["relevance"]["judged_by"] == "words"
    _find(client, bid)
    assert calls == [3]
    rated = _open_page(client, bid)  # shown at once, although the scores of the last visit were still in memory
    assert calls == [3] and next(iter(rated.values()))["relevance"]["judged_by"] == "ai"


def test_searching_again_asks_only_about_new_businesses(client, bid, calls, monkeypatch):
    _find(client, bid)
    _find(client, bid)
    assert calls == [2]
    new = {**FOUND[0], "name": "New Rental", "website": "https://new.example", "place_id": "p3"}
    monkeypatch.setattr(comp_router, "discover", lambda b, body: ([*FOUND, new], 1))
    _find(client, bid)
    assert calls == [2, 1]


def test_a_search_asks_again_when_the_business_sells_something_else(client, bid, calls):
    _find(client, bid)
    client.patch(f"/api/v1/businesses/{bid}", json={"services": [{"name": "Dental implants", "description": "x"}]})
    _open_page(client, bid)
    assert calls == [2]
    _find(client, bid)
    assert calls == [2, 2]


def test_an_ai_that_does_not_answer_is_not_asked_again_by_the_page(client, bid, calls, monkeypatch):
    def down(*a, **k):
        calls.append("failed")
        raise ai.AiUnavailable("quota")
    monkeypatch.setattr(ai, "complete_json", down)
    _find(client, bid)
    _save(client, bid)
    rated = _open_page(client, bid)
    _open_page(client, bid)
    assert calls == ["failed"] and all(r["relevance"]["judged_by"] == "words" for r in rated.values())


def test_the_research_reuses_what_the_maps_search_already_asked(client, bid, calls):
    _find(client, bid)
    with SessionLocal() as db:
        found = [{**x, "cid": x["place_id"]} for x in FOUND]
        for x in found:
            x.pop("place_id")
        relevance.rate(db.get(Business, bid), found, ["clothing rental"])
        assert calls == [2] and all(x["relevance"]["judged_by"] == "ai" for x in found)


def test_another_project_gets_its_own_answer(client, bid, calls):
    _find(client, bid)
    other = client.post("/api/v1/businesses", json={"name": "Dental Co", "city": "Pune", "website": "https://dental.example"}).json()["id"]
    with SessionLocal() as db:
        assert relevance.kept_fit(db.get(Business, other), [FOUND[0]]) == {}
        assert db.query(Competitor).filter_by(business_id=bid).count() == 0  # a search still saves no competitor
