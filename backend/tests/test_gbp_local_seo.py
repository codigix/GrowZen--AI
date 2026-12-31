"""GBP Local SEO: one score and a to-do list from the profile, reviews, listings, website and tracked searches."""
from app.routers import gbp_local_seo as g


def _project(client, **extra):
    r = client.post("/api/v1/businesses", json={"name": "Asha Rentals", "primary_category": "Clothing rental service", "city": "Pune", "phone": "+91 98765 43210", **extra})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_review_score_rewards_count_and_rating():
    assert g._reviews_score(None, 0) == 0
    assert g._reviews_score(5.0, 1) == 33
    assert g._reviews_score(4.6, 25) == 100
    assert g._reviews_score(4.1, 25) == 90 and g._reviews_score(3.5, 25) == 80


def test_local_seo_overview_and_the_next_steps(client):
    bid = _project(client)
    d = client.get(f"/api/v1/businesses/{bid}/gbp/local-seo").json()
    assert set(d["parts"]) == {"profile", "reviews", "citations", "website", "rankings"}
    assert d["parts"]["website"]["score"] == 0  # no website on the profile
    assert d["parts"]["rankings"]["score"] is None and d["parts"]["citations"]["score"] is not None
    assert d["score"] is not None and 0 <= d["score"] <= 100
    keys = [a["key"] for a in d["actions"]]
    assert "no-website" in keys and "reviews" in keys and "seed" in keys  # nothing tracked yet: start tracking
    assert next(a for a in d["actions"] if a["key"] == "seed")["action"] == "seed"
    assert d["suggestions"] and all("pune" in k.lower() for k in d["suggestions"])
    # Once searches are tracked the 'start tracking' step goes and 'check now' takes its place
    assert client.post(f"/api/v1/businesses/{bid}/seo/seed-keywords").json()["added"] >= 1
    d2 = client.get(f"/api/v1/businesses/{bid}/gbp/local-seo").json()
    keys2 = [a["key"] for a in d2["actions"]]
    assert "seed" not in keys2 and "check" in keys2 and d2["positions"]["summary"]["keywords"] >= 1


def test_local_seo_is_private(client):
    from test_security import login, user
    user("ls1@x.in", "editor")
    user("ls2@x.in", "editor")
    a, _ = login("ls1@x.in")
    o, _ = login("ls2@x.in")
    bid = a.post("/api/v1/businesses", json={"name": "Mine Co"}).json()["id"]
    assert a.get(f"/api/v1/businesses/{bid}/gbp/local-seo").status_code == 200
    assert o.get(f"/api/v1/businesses/{bid}/gbp/local-seo").status_code == 404


def test_the_keyword_plan_reads_the_real_searches_posts_and_positions(client):
    from datetime import datetime, timedelta, timezone

    from app.db import SessionLocal
    from app.models import Business
    from app.services import audits
    bid = _project(client, description="Designer clothing for rent in Pune, with lehengas for weddings.", services=[{"name": "Lehenga Rental"}, {"name": "Party wear"}])
    now = datetime.now(timezone.utc)
    with SessionLocal() as db:
        b = db.get(Business, bid)
        b.gbp_status = {"live": {"search_keywords": [{"keyword": "Clothes on rent near me", "impressions": None, "below": 15}, {"keyword": "sherwani on rent in pune", "impressions": 40}, {"keyword": "brokerage office tower", "below": 15}, {"keyword": "asha rentals", "impressions": 90}],
                                 "posts": [{"summary": "Sherwani on rent in Pune this week", "created": now.isoformat()}, {"summary": "Old news", "created": (now - timedelta(days=90)).isoformat()}]}}
        b.local_competitors = {"searches": [{"keyword": "sherwani on rent in pune", "at": now.isoformat(), "from_pin": True, "you": None, "results": [{"name": "Rent House"}]}]}
        db.commit()
        assert audits.profile_stats(db, b).posts_last_30 == 1  # posts made on Google itself count
    d = client.get(f"/api/v1/businesses/{bid}/gbp/local-seo/keyword-plan").json()
    by = {r["keyword"]: r for r in d["rows"]}
    cloth, sher = by["clothes on rent near me"], by["sherwani on rent in pune"]
    assert cloth["group"] == "google" and cloth["category"] and cloth["description"] and cloth["maps"] is None and cloth["below"] == 15
    assert sher["posts"] == 1 and not sher["services"] and sher["missing"] == ["sherwani"] and sher["maps"]["position"] is None and sher["maps"]["first"] == "Rent House"
    assert d["other"] == ["brokerage office tower"] and "asha rentals" not in by and any(r["group"] == "idea" for r in d["rows"])
    assert next(r for r in d["rows"] if r["service_words"] == ["lehenga", "rent"])["services"] == "Lehenga Rental"
    client.post(f"/api/v1/businesses/{bid}/keywords", json=[{"keyword": "sherwani on rent in pune"}])
    d = client.get(f"/api/v1/businesses/{bid}/gbp/local-seo/keyword-plan").json()
    assert d["rows"][0]["keyword"] == "sherwani on rent in pune" and d["rows"][0]["group"] == "tracked" and d["rows"][0]["id"]


def test_a_ranking_counts_by_its_place():
    def row(maps, organic):
        return {"maps": {"found": maps is not None, "position": maps}, "organic": {"found": organic is not None, "position": organic}}
    assert [g._rank_points(row(*x)) for x in ((2, None), (10, 30), (None, 15), (None, None))] == [100, 60, 25, 0]
