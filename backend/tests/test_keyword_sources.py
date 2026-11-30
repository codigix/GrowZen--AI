"""A keyword added again from another place is not duplicated: it keeps every place it came from, and the answer says it already existed."""
from app.services import keyword_metrics


def _project(client):
    r = client.post("/api/v1/businesses", json={"name": "Asha Rentals", "primary_category": "Clothing rental service", "city": "Pune", "country": "IN"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_same_keyword_from_two_places_is_one_keyword_with_two_sources(client, monkeypatch):
    monkeypatch.setattr(keyword_metrics, "fill", lambda rows, cc=None: None)
    bid = _project(client)
    url = f"/api/v1/businesses/{bid}/keywords"
    first = client.post(url, json=[{"keyword": "Saree Rental Pune", "source": {"kind": "competitors", "label": "Competitor keywords: rival.example"}}])
    assert first.status_code == 201 and first.json()["added"] == 1 and first.json()["existing"] == []
    again = client.post(url, json=[{"keyword": "saree  rental pune", "source": {"kind": "google_ideas", "label": "Keyword gap", "competitor": "rival.example"}}])
    assert again.json()["added"] == 0 and again.json()["existing"] == ["saree rental pune"] and again.json()["updated"] == 1
    rows = [k for k in client.get(url).json()["keywords"] if k["keyword"] == "saree rental pune"]
    assert len(rows) == 1  # no duplicate record
    src = rows[0]["source"]
    assert {s["label"] for s in src["sources"]} == {"Competitor keywords: rival.example", "Keyword gap"}
    assert set(src["groups"]) == {"competitor_keywords", "competitor_gap"} and src["competitors"] == ["rival.example"]
    same = client.post(url, json=[{"keyword": "saree rental pune", "source": {"kind": "google_ideas", "label": "Keyword gap"}}])
    assert same.json()["updated"] == 0  # the same place again changes nothing


def test_group_of_names_the_four_places():
    from app.services.keyword_workspace import group_of
    assert group_of("google_ideas", "Keyword gap") == "competitor_gap"
    assert group_of("competitors", "Rival") == "competitor_keywords"
    assert group_of("google_ideas", "Saved by hand") == "manual"
    assert group_of("planner", "Google Keyword Planner") == "keyword_research"


def test_the_same_keyword_twice_in_one_request_is_saved_once(client, monkeypatch):
    """Two competitors rank for the same keyword, so a bulk save sends it twice. It must be one record that keeps both sources, not a server error."""
    monkeypatch.setattr(keyword_metrics, "fill", lambda rows, cc=None: None)
    bid = _project(client)
    url = f"/api/v1/businesses/{bid}/keywords"
    r = client.post(url, json=[{"keyword": "saree rental pune", "source": {"kind": "competitors", "label": "Competitor keywords: a.example", "competitor": "a.example"}},
                               {"keyword": "Saree  rental pune", "source": {"kind": "competitors", "label": "Competitor keywords: b.example", "competitor": "b.example"}},
                               {"keyword": "lehenga on rent", "source": {"kind": "competitors", "label": "Competitor keywords: a.example"}}])
    assert r.status_code == 201, r.text
    assert r.json()["added"] == 2 and r.json()["existing"] == []  # a repeat inside the request was not saved before it
    rows = client.get(url).json()["keywords"]
    assert sorted(k["keyword"] for k in rows) == ["lehenga on rent", "saree rental pune"]
    src = next(k for k in rows if k["keyword"] == "saree rental pune")["source"]
    assert {s["label"] for s in src["sources"]} == {"Competitor keywords: a.example", "Competitor keywords: b.example"}


def test_keywords_not_checked_yet_are_checked_against_the_project_and_unrelated_ones_set_aside(client, monkeypatch):
    from app.db import SessionLocal
    from app.models import KeywordCandidate
    from app.services import ai
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    monkeypatch.setattr(ai, "complete_json", lambda system, user, **k: {"results": [{"i": 0, "fit": "yes", "why": "a listed service", "for": "clinics"}, {"i": 1, "fit": "no", "why": "another company's brand", "for": ""}]})
    bid = client.post("/api/v1/businesses", json={"name": "Fit Co", "website": "https://fit.example", "city": "Pune"}).json()["id"]
    db = SessionLocal()
    db.add_all([KeywordCandidate(business_id=bid, norm="seo for clinics", keyword="seo for clinics", sources=[{"kind": "planner", "label": "x"}]),
                KeywordCandidate(business_id=bid, norm="semrush seo tool", keyword="semrush seo tool", sources=[{"kind": "competitors", "label": "x"}])])
    db.commit()
    db.close()
    base = f"/api/v1/businesses/{bid}/keyword-workspace"
    before = client.get(base).json()
    assert before["unchecked"] == 2 and before["fit_check"] is True
    out = client.post(base + "/relevance").json()
    assert out["checked"] == 2 and out["hidden"] == 1 and out["remaining"] == 0
    after = client.get(base).json()
    assert [i["keyword"] for i in after["items"]] == ["seo for clinics"] and after["unchecked"] == 0


def test_nearby_areas_lists_the_areas_google_maps_names_without_districts_or_the_city(monkeypatch):
    from app.services import keywords
    from types import SimpleNamespace
    b = SimpleNamespace(lat=18.6, lng=73.8, area="Pimpri-Chinchwad, Pune", city="Pune")
    monkeypatch.setattr(keywords, "_google_ring", lambda bb: ["Wakad", "Mulshi Subdistrict", "Pune", "Nigdi", "wakad"])
    monkeypatch.setattr(keywords, "_cached", lambda key, ttl, fetch: ["Hinjewadi", "Nigdi"])
    assert keywords.nearby_areas(b) == ["Wakad", "Nigdi", "Hinjewadi"]


def test_prepare_variants_skip_a_street_address_used_as_an_area():
    from app.services import keyword_prepare as kp
    rows = kp.variants("fashion cloth", ["RK'z Makeup studio kesnand road kaleodha wagholi pune", "Pune", "Wakad", "Plot 12 Baner"])
    assert [r["keyword"] for r in rows] == ["fashion cloth", "fashion cloth near me", "fashion cloth in pune", "fashion cloth in wakad"]


def test_prepare_offers_related_searches_to_choose_the_primary_from(client, monkeypatch):
    from app.services import keyword_metrics, keyword_prepare as kp
    bid = client.post("/api/v1/businesses", json={"name": "Prep Co", "website": "https://prep.example", "city": "Pune"}).json()["id"]
    monkeypatch.setattr(kp.ads, "geo_target_for", lambda c: None)
    monkeypatch.setattr(kp.ads, "keyword_ideas", lambda seeds, limit=300, geo_target=None: [
        {"keyword": "fashion clothes for women", "avg_monthly_searches": 9000, "high_top_of_page_bid": 12, "competition": "LOW", "competition_index": 20},
        {"keyword": "fashion cloth shop", "avg_monthly_searches": 1200, "high_top_of_page_bid": 8, "competition": "LOW", "competition_index": 15},
        {"keyword": "weather today", "avg_monthly_searches": 500000, "high_top_of_page_bid": 0, "competition": "LOW", "competition_index": 1},  # shares no word with the picked keyword
        {"keyword": "fashion cloth", "avg_monthly_searches": 800, "high_top_of_page_bid": 5, "competition": "LOW", "competition_index": 10},  # the picked keyword itself
    ])
    monkeypatch.setattr(keyword_metrics, "lookup", lambda words, country=None: ({w: {"volume": 800 if w == "fashion cloth" else 100, "cpc": 3, "competition": "LOW", "difficulty": 9} for w in words}, None))
    out = client.post(f"/api/v1/businesses/{bid}/keyword-workspace/prepare", json={"keywords": ["fashion cloth"]}).json()
    g = out["groups"][0]
    assert [r["keyword"] for r in g["ideas"]] == ["fashion clothes for women", "fashion cloth shop"]  # related, on topic, most searched first
    roles = {r["keyword"]: r["role"] for r in [*g["rows"], *g["ideas"]]}
    assert roles["fashion clothes for women"] == "primary" and sum(1 for v in roles.values() if v == "primary") == 1  # the picked keyword is a suggestion: the best of all is the primary


def test_ways_of_a_picked_keyword_are_listed_by_kind_with_real_figures(client, monkeypatch):
    from app.services import keyword_metrics, keyword_prepare as kp, keywords as kwsvc
    bid = client.post("/api/v1/businesses", json={"name": "Ways Co", "website": "https://ways.example", "city": "Pune", "services": [{"name": "fashion cloth rental"}, {"name": "tailoring"}]}).json()["id"]
    monkeypatch.setattr(kp.ads, "geo_target_for", lambda c: None)
    monkeypatch.setattr(kp.ads, "keyword_ideas", lambda seeds, limit=300, geo_target=None: [{"keyword": "fashion cloth shop", "avg_monthly_searches": 1200, "high_top_of_page_bid": 8, "competition": "LOW", "competition_index": 15}])
    monkeypatch.setattr(kwsvc, "autocomplete", lambda q, gl="in": [("fashion cloth for women", 600), ("how to choose fashion cloth", 500)] if q == "fashion cloth" else [])
    monkeypatch.setattr(kwsvc, "nearby_areas", lambda b, limit=16: ["Wakad", "Baner"])
    vols = {"fashion cloth near me": 90, "fashion cloth in wakad": 40, "fashion cloth rental": 20, "fashion cloth tailoring": 15, "fashion cloth price": 300, "fashion cloth for women": 2000, "how to choose fashion cloth": 70}
    monkeypatch.setattr(keyword_metrics, "lookup", lambda words, country=None: ({w: {"volume": vols.get(w, 0), "cpc": 2, "competition": "LOW", "difficulty": 9} for w in words}, None))
    rising = [100, 100, 100, 100, 100, 100, 100, 100, 100, 200, 220, 240]
    monkeypatch.setattr(kp, "_trend_of", lambda words, country: {w: (rising if w == "fashion cloth for women" else [100] * 12) for w in words})
    out = client.post(f"/api/v1/businesses/{bid}/keyword-workspace/ways", json={"keyword": "fashion cloth"}).json()
    by = {w["id"]: [r["keyword"] for r in w["rows"]] for w in out["ways"]}
    assert "fashion cloth near me" in by["near"] and "fashion cloth in wakad" in by["location"] and "fashion cloth in pune" in by["location"]
    assert "fashion cloth rental" in by["service"] and "fashion cloth tailoring" in by["service"] and "fashion cloth price" in by["buying"] and "fashion cloth for women" in by["questions"]
    assert by["trend"] == ["fashion cloth for women"]  # the one whose searches grew
    assert by["related"] == ["fashion cloth shop"] and "fashion cloth" not in sum(by.values(), [])


def test_suggestions_about_another_product_that_shares_a_word_are_not_offered(client, monkeypatch):
    from app.db import SessionLocal
    from app.models import Business
    from app.services import ai, keyword_prepare as kp
    monkeypatch.setattr(ai, "is_configured", lambda: False)  # the business's own words decide
    bid = client.post("/api/v1/businesses", json={"name": "Wear Rent Co", "website": "https://wearrent.example", "city": "Pune", "services": [{"name": "designer lehenga rental"}, {"name": "bridal saree rental"}], "primary_category": "Clothes rental"}).json()["id"]
    db = SessionLocal()
    b = db.get(Business, bid)
    phrases = ["bike rent", "car rent near me", "designer lehenga on rent", "wedding saree rental", "rent zone near me", "rent zone saree", "tempo traveller rent"]
    off = kp.off_topic(db, b, "rent zone", phrases)
    db.close()
    assert off == {"bike rent", "car rent near me", "tempo traveller rent"}  # variants of the picked keyword and the ones about its own services stay


def test_the_ai_can_also_rule_out_what_the_words_let_through(client, monkeypatch):
    from app.db import SessionLocal
    from app.models import Business
    from app.services import ai, keyword_fit, keyword_prepare as kp
    kp._screened.clear()
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    monkeypatch.setattr(keyword_fit, "_context", lambda db, b: "A clothing rental")
    monkeypatch.setattr(ai, "complete_json", lambda system, user, **k: {"results": [{"i": 0, "belongs": True}, {"i": 1, "belongs": False}]})
    bid = client.post("/api/v1/businesses", json={"name": "Wear Rent Co2", "website": "https://wearrent2.example", "city": "Pune", "services": [{"name": "designer lehenga rental"}, {"name": "bridal saree rental"}], "primary_category": "Clothes rental"}).json()["id"]
    db = SessionLocal()
    b = db.get(Business, bid)
    off = kp.off_topic(db, b, "rent zone", ["bridal lehenga hire", "saree stitching course jobs"])
    db.close()
    assert off == {"saree stitching course jobs"}


def test_suggestions_carry_the_real_rankings_of_the_chosen_competitors_and_the_projects_own_position(client):
    from app.db import SessionLocal
    from app.models import Business, Competitor, CompetitorKeyword, Keyword
    from app.services import keyword_prepare as kp
    bid = client.post("/api/v1/businesses", json={"name": "Known Co", "website": "https://known.example", "city": "Pune"}).json()["id"]
    db = SessionLocal()
    db.add_all([Competitor(business_id=bid, website="https://chosen-rival.com", name="Chosen", source="manual", selected=True, domain="chosen-rival.com"),
                Competitor(business_id=bid, website="https://left-out-rival.com", name="Left out", source="research", selected=False, domain="left-out-rival.com"),
                CompetitorKeyword(business_id=bid, domain="chosen-rival.com", keyword="saree rental near me", position=4, url="https://chosen-rival.com/saree"),
                CompetitorKeyword(business_id=bid, domain="left-out-rival.com", keyword="saree rental near me", position=2),
                Keyword(business_id=bid, keyword="saree rental near me", tracked=True, rank=18)])
    db.commit()
    got = kp.known(db, db.get(Business, bid), ["saree rental near me", "something else"])
    db.close()
    assert got["saree rental near me"]["rivals"] == [{"domain": "chosen-rival.com", "position": 4, "url": "https://chosen-rival.com/saree"}]  # only a chosen competitor, with its real position
    assert got["saree rental near me"]["yours"] == 18 and got["something else"] == {"rivals": [], "yours": None}


def test_prepare_lists_only_real_places_as_the_target_areas(client, monkeypatch):
    from app.services import keyword_metrics, keyword_prepare as kp
    bid = client.post("/api/v1/businesses", json={"name": "Addr Co", "website": "https://addr.example", "city": "Pune", "area": "RK'z Makeup studio kesnand road kaleodha wagholi pune"}).json()["id"]
    monkeypatch.setattr(kp.ads, "geo_target_for", lambda c: None)
    monkeypatch.setattr(kp.ads, "keyword_ideas", lambda seeds, limit=300, geo_target=None: [])
    monkeypatch.setattr(keyword_metrics, "lookup", lambda words, country=None: ({}, None))
    monkeypatch.setattr(kp, "_trend_of", lambda words, country: {})
    out = client.post(f"/api/v1/businesses/{bid}/keyword-workspace/prepare", json={"keywords": ["bridal dress rental"]}).json()
    assert all("road" not in a.lower() and "studio" not in a.lower() for a in out["areas"])
