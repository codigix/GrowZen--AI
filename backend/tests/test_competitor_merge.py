"""Competitors are merged across the business-type search and every service search: the ones Google shows for most searches come first, and the business itself never appears."""
from app.competitors import router as cr, service
from app.schemas import CompetitorRegisterIn


def _it(name, site, rank, place):
    return {"name": name, "website": site, "rating": 4.5, "reviews": 50, "address": "x", "phone": "", "maps_link": "", "place_id": place, "category": "", "rank": rank}


def test_services_are_not_cut_off_and_repeat_businesses_rank_first(monkeypatch):
    answers = {
        "dentist": [_it("Alpha", "https://alpha.example", 1, "a"), _it("Beta", "https://beta.example", 2, "b"), _it("Gamma", "https://gamma.example", 3, "c"), _it("Own Clinic", "https://own.example", 4, "o")],
        "implants": [_it("Delta", "https://delta.example", 1, "d"), _it("Gamma", "https://gamma.example", 2, "c")],
    }
    monkeypatch.setattr(service, "find_competitors", lambda q, place, own, top_n, region="IN", language="en", stats=None: answers[q][:top_n])
    body = CompetitorRegisterIn(business_type="dentist", location="Pune", services=["implants"], top_n=3, own_firm_name="Own Clinic")
    out, n = cr.discover(None, body)
    names = [x["name"] for x in out]
    assert names[0] == "Gamma" and out[0]["appearances"] == 2 and out[0]["best_rank"] == 2   # Google shows it for both searches
    assert "Delta" in names                                                                  # the service search is not pushed out by the first one
    assert "Own Clinic" not in names and len(out) == 3


def test_more_pages_are_read_only_when_needed(monkeypatch):
    """places_search (rank tracking) still paginates through the Google Places API."""
    calls = []

    class R:
        status_code = 200
        content = b"x"
        def __init__(self, places, tok): self._d = {"places": places, "nextPageToken": tok}
        def json(self): return self._d

    def post(url, headers=None, json=None, timeout=0):
        calls.append(json.get("pageToken"))
        n = len(calls)
        return R([{"displayName": {"text": f"B{n}-{i}"}, "id": f"{n}-{i}", "websiteUri": f"https://b{n}{i}.example", "location": {"latitude": 18.5, "longitude": 73.8}} for i in range(20)], "t2" if n == 1 else "t3" if n == 2 else None)

    monkeypatch.setattr(service.httpx, "post", post)
    monkeypatch.setattr(service, "_key", lambda: "k")
    stats = {}
    got1 = service.places_search("dentist in Pune", want=10, stats=stats)
    assert stats["requests"] == 1  # want=10: one page is enough, no second request
    calls.clear(); stats.clear()
    got = service.places_search("dentist in Pune", want=45, stats=stats)
    assert stats["requests"] == 3 and calls == [None, "t2", "t3"]  # 3 pages needed for 45
    assert got[0]["rank"] == 1 and got[20]["rank"] == 21


def test_the_google_rank_is_saved_and_listed(client, monkeypatch):
    answers = {"dentist": [_it("Alpha", "https://alpha.example", 1, "a"), _it("Beta", "https://beta.example", 2, "b")], "implants": [_it("Beta", "https://beta.example", 1, "b")]}
    monkeypatch.setattr(service, "find_competitors", lambda q, place, own, top_n, region="IN", language="en", stats=None: answers[q][:top_n])
    bid = client.post("/api/v1/businesses", json={"name": "Me Dental", "website": "https://me.example/"}).json()["id"]
    r = client.post("/api/v1/competitors", json={"business_type": "dentist", "location": "Pune", "business_id": bid, "services": ["implants"], "top_n": 5})
    assert r.status_code == 200, r.text
    assert client.get(f"/api/v1/competitors?business_id={bid}").json() == []  # nothing is saved by finding
    beta = next(c for c in r.json()["competitors"] if c["name"] == "Beta")
    assert beta["appearances"] == 2 and beta["best_rank"] == 1
    # choosing it keeps the rank Google showed
    client.post("/api/v1/competitors/manual", json={"business_id": bid, "url": "https://beta.example", "name": "Beta", "found": {"maps_rank": beta["best_rank"], "found_for": beta["appearances"]}})
    got = {c["name"]: c for c in client.get(f"/api/v1/competitors?business_id={bid}").json()}
    assert list(got) == ["Beta"] and got["Beta"]["found_for"] == 2 and got["Beta"]["maps_rank"] == 1


def test_a_maps_title_full_of_keywords_becomes_the_business_name():
    from app.competitors.hygiene import clean_name
    assert clean_name("Digimarketerz | Best Digital Marketing") == "Digimarketerz"
    assert clean_name("Matrix Bricks India - Digital Marketing Agency") == "Matrix Bricks India"
    assert clean_name("UnoSearch \ufffd SEO, GEO & PPC Company") == "UnoSearch"
    assert clean_name("Coca-Cola India") == "Coca-Cola India" and clean_name("Reliance Digital") == "Reliance Digital"


def test_rank_is_googles_own_position_before_anything_is_left_out(monkeypatch):
    places = [{"displayName": {"text": n}, "id": n, "location": {"latitude": 18.6, "longitude": 73.8}, "businessStatus": s}
              for n, s in (("Closed Co", "CLOSED_PERMANENTLY"), ("Alpha", "OPERATIONAL"), ("Beta", "OPERATIONAL"))]

    class R:
        status_code, content = 200, b"x"
        def json(self): return {"places": places}

    monkeypatch.setattr(service.httpx, "post", lambda *a, **k: R())
    monkeypatch.setattr(service, "_key", lambda: "k")
    got = service.places_search("dentist in Pune", lat=18.6, lng=73.8, radius_m=5000, restrict=True)
    assert [(g["title"], g["rank"], g["position"]) for g in got] == [("Alpha", 2, 1), ("Beta", 3, 2)]  # rank counts the closed business Google listed first


def test_google_maps_order_comes_from_serper_with_the_point_and_zoom(monkeypatch):
    from app.config import get_settings
    sent = []

    class R:
        status_code, content = 200, b"x"
        def __init__(self, places): self._p = places
        def json(self): return {"places": self._p}

    def post(url, headers=None, json=None, timeout=0):
        sent.append((url, json))
        return R([{"position": 1, "title": "Saturn", "latitude": 18.63, "longitude": 73.80, "placeId": "p1", "website": "https://s.example", "rating": 4.9, "ratingCount": 67},
                  {"position": 2, "title": "GrowthPixel", "latitude": 18.64, "longitude": 73.81, "placeId": "p2"}] if json["page"] == 1 else [])

    monkeypatch.setattr(get_settings(), "serper_api_key", "k", raising=False)
    monkeypatch.setattr(service.httpx, "post", post)
    got = service.maps_search("Healthcare Digital Marketing in Pimpri-Chinchwad", "IN", 18.6298, 73.7997, 5000, restrict=True)
    assert [(g["title"], g["rank"]) for g in got] == [("Saturn", 1), ("GrowthPixel", 2)]
    url, body = sent[0]
    assert url.endswith("/maps") and body["ll"] == "@18.629800,73.799700,14z" and body["gl"] == "in" and got[0]["distance_m"] is not None


def test_a_serper_failure_falls_back_to_the_places_api(monkeypatch):
    from app.config import get_settings
    monkeypatch.setattr(get_settings(), "serper_api_key", "k", raising=False)
    monkeypatch.setattr(service, "serper_maps", lambda *a, **k: (_ for _ in ()).throw(service.CompetitorSearchError("down")))
    monkeypatch.setattr(service, "places_search", lambda *a, **k: [{"position": 1, "title": "From Places"}])
    assert service.maps_search("x in y", "IN", 1.0, 2.0, 5000)[0]["title"] == "From Places"


def test_a_place_inside_the_business_city_is_not_taken_for_the_business_pin():
    from types import SimpleNamespace
    from app.competitors.intel_router import _is_own_place
    b = SimpleNamespace(city="Pimpri-Chinchwad", area="Pimpri-Chinchwad, Pune")
    assert _is_own_place(b, "pimpri-chinchwad, india", "IN") and _is_own_place(b, "pimpri-chinchwad", "IN")
    assert not _is_own_place(b, "wakad, pimpri-chinchwad", "IN") and not _is_own_place(b, "baner, pune", "IN")
