"""GBP competitor analysis: search saves the local competitors, the profile is compared with them, manual add and remove."""
from app.competitors import service
from app.routers import gbp_competitors as g

FOUND = [
    {"name": "Big Rentals", "rating": 4.8, "reviews": 300, "address": "MG Road", "phone": "1", "website": "https://bigrentals.in", "maps_link": "https://maps.google.com/?cid=1"},
    {"name": "Small Shop", "rating": 4.2, "reviews": 20, "address": "FC Road", "phone": "", "website": "", "maps_link": "https://maps.google.com/?cid=2"},
    {"name": "Mid Boutique", "rating": 4.6, "reviews": 90, "address": "JM Road", "phone": "", "website": "https://mid.in", "maps_link": "https://maps.google.com/?cid=3"},
]


def _project(client):
    r = client.post("/api/v1/businesses", json={"name": "Asha Rentals", "primary_category": "Clothing rental service", "city": "Pune", "country": "IN"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_insights_name_the_gap_and_the_next_step():
    comps = [{"rating": 4.8, "reviews": 300, "website": "https://a.in"}, {"rating": 4.6, "reviews": 90, "website": "https://b.in"}, {"rating": 4.2, "reviews": 20, "website": None}]
    out = g.insights({"rating": 4.0, "reviews": 3, "website": None}, comps)
    titles = " | ".join(i["title"] for i in out)
    assert "3 reviews; the typical competitor has 90" in titles and "below the competitors" in titles and "2 of 3 competitors have a website" in titles
    assert out[0]["level"] == "critical" and "review link" in out[0]["fix"]
    assert g.insights({"rating": 5.0, "reviews": 500, "website": "x"}, comps)[0]["level"] == "good"
    assert g.insights({"rating": 5.0, "reviews": 5}, []) == []


def test_search_add_remove_and_privacy(client, monkeypatch):
    bid = _project(client)
    base = f"/api/v1/businesses/{bid}/gbp/competitors"
    seen = {}
    def fake(kind, area, own, top_n):
        seen.update(kind=kind, area=area, own=own)
        return FOUND
    monkeypatch.setattr(service, "find_competitors", fake)
    monkeypatch.setattr(service, "competitors_enabled", lambda: True)
    assert client.get(base).json()["competitors"] == []
    r = client.post(f"{base}/search", json={})
    assert r.status_code == 200, r.text
    assert seen == {"kind": "Clothing rental service", "area": "Pune", "own": "Asha Rentals"}
    d = r.json()
    assert [c["name"] for c in d["competitors"]] == ["Big Rentals", "Small Shop", "Mid Boutique"] and d["found_at"] and d["can_search"]
    assert d["your_rank"] == 4 and d["total"] == 4 and d["insights"]
    # A manual competitor survives a new search; it can be removed
    m = client.post(base, json={"name": "Corner Shop", "rating": 4.1, "reviews": 12, "website": "cornershop.in"})
    assert m.status_code == 201 and any(c["name"] == "Corner Shop" and c["website"] == "https://cornershop.in" for c in m.json()["competitors"])
    assert client.post(base, json={"name": "corner shop"}).status_code == 409
    again = client.post(f"{base}/search", json={"keyword": "lehenga rental"}).json()
    assert seen["kind"] == "lehenga rental" and "Corner Shop" in [c["name"] for c in again["competitors"]]
    cid = next(c["id"] for c in again["competitors"] if c["name"] == "Corner Shop")
    assert "Corner Shop" not in [c["name"] for c in client.delete(f"{base}/{cid}").json()["competitors"]]
    assert client.delete(f"{base}/nope").status_code == 404
    # Needs a category, and the search can be off
    nb = client.post("/api/v1/businesses", json={"name": "No Category Co", "city": "Pune"}).json()["id"]
    assert client.post(f"/api/v1/businesses/{nb}/gbp/competitors/search", json={}).status_code == 422
    def off(*a):
        raise service.CompetitorSearchError("Competitor search is off")
    monkeypatch.setattr(service, "find_competitors", off)
    monkeypatch.setattr(service, "competitors_enabled", lambda: False)
    assert client.post(f"{base}/search", json={}).status_code == 503


def test_competitors_are_private(client):
    from test_security import login, user
    user("gc1@x.in", "editor")
    user("gc2@x.in", "editor")
    a, _ = login("gc1@x.in")
    o, _ = login("gc2@x.in")
    bid = a.post("/api/v1/businesses", json={"name": "Mine Co"}).json()["id"]
    assert a.get(f"/api/v1/businesses/{bid}/gbp/competitors").status_code == 200
    assert o.get(f"/api/v1/businesses/{bid}/gbp/competitors").status_code == 404
    assert o.post(f"/api/v1/businesses/{bid}/gbp/competitors", json={"name": "X"}).status_code == 404


def _place(n, pos, **extra):
    return {"position": pos, "title": n, "rating": 4.5, "ratingCount": 10 * pos, "category": "Shop", "address": "Pune", "website": "", "phoneNumber": "", "placeId": f"p-{n}", "cid": f"p-{n}", "maps_link": f"https://maps.example/{n}",
            "lat": 18.53, "lng": 73.85} | extra


def test_each_keyword_keeps_googles_order_and_our_own_position(client, monkeypatch):
    bid = client.post("/api/v1/businesses", json={"name": "Asha Rentals", "city": "Pune", "country": "IN", "lat": 18.52, "lng": 73.85}).json()["id"]
    base = f"/api/v1/businesses/{bid}/gbp/competitors"
    asked = []
    pages = {"lehenga on rent": [_place("One", 1), _place("Asha Rentals", 2), _place("Two", 3)], "rental clothes near me": [_place("Two", 1), _place("Three", 2)]}

    def places(q, region, lat, lng, radius):
        asked.append((q, lat, lng))
        return pages[q]
    monkeypatch.setattr(service, "places_search", places)
    client.post(f"{base}/search", json={"keyword": "lehenga  on rent"})
    d = client.post(f"{base}/search", json={"keyword": "rental clothes near me"}).json()
    assert asked == [("lehenga on rent", 18.52, 73.85), ("rental clothes near me", 18.52, 73.85)]
    by = {s["keyword"]: s for s in d["searches"]}
    assert by["lehenga on rent"]["you"] == 2 and [(r["name"], r["position"]) for r in by["lehenga on rent"]["results"]] == [("One", 1), ("Two", 3)]
    assert by["rental clothes near me"]["you"] is None and by["rental clothes near me"]["from_pin"] is True
    two = next(c for c in d["competitors"] if c["name"] == "Two")
    assert len(d["competitors"]) == 3 and {f["keyword"]: f["position"] for f in two["found_for"]} == {"lehenga on rent": 3, "rental clothes near me": 1} and two["distance_m"] > 1000
    # Left out by hand: a new search does not bring it back, but Google's own list for the keyword is untouched
    assert "Two" not in [c["name"] for c in client.delete(f"{base}/{two['id']}").json()["competitors"]]
    d = client.post(f"{base}/search", json={"keyword": "lehenga on rent"}).json()
    assert [c["name"] for c in d["competitors"]] == ["One", "Three"] and len(d["searches"]) == 2 and len(d["searches"][0]["results"]) == 2
    # Forgetting a keyword drops the businesses only it had
    d = client.delete(f"{base}/searches", params={"keyword": "rental clothes near me"}).json()
    assert [c["name"] for c in d["competitors"]] == ["One"] and client.delete(f"{base}/searches", params={"keyword": "nope"}).status_code == 404


def test_the_profile_comparison_is_kept_and_reads_our_own_place(client, monkeypatch):
    from app.competitors import listing_audit as la
    bid = client.post("/api/v1/businesses", json={"name": "Asha Rentals", "city": "Pune", "country": "IN", "lat": 18.52, "lng": 73.85}).json()["id"]
    base = f"/api/v1/businesses/{bid}/gbp/competitors"
    monkeypatch.setattr(service, "places_search", lambda *a: [_place("One", 1), _place("Asha Rentals", 2)])
    read = []

    def audit(pid):
        read.append(pid)
        return la.score_listing({"basics": {"name": pid, "category": "Shop"}, "reputation": {"count": 5, "rating": 4.8, "photos": 10}})
    monkeypatch.setattr(la, "audit_one", audit)
    client.post(f"{base}/search", json={"keyword": "lehenga on rent"})
    out = client.post(f"{base}/analysis").json()
    assert sorted(read) == ["p-Asha Rentals", "p-One"] and out["competitors"][0]["status"]["photos"] == "ok" and out["you"]
    assert client.get(base).json()["analysis"]["read_at"] == out["read_at"]
