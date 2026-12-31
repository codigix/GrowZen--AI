"""The strategy to be found in the target areas: positions area by area, how each is won, the website check, and the posts, profile text and review requests that follow it (offline)."""
import re
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.competitors import gbp_analysis, service
from app.db import SessionLocal
from app.models import ActivityLog, AgentTask, AreaRank, Business, Competitor, Keyword, Notification, RankArea, Review, ReviewRequest
from app.services import ai, autopilot as ap, gbp_audit, gmb_engine as engine, gmb_strategy as st, page_xray, post_plan, review_requests as rr
from test_autopilot import FakeGoogle, fake_ai, fake_google, link, project, readable_pictures  # noqa: F401 - fixtures

PIN = (18.58, 73.98)
DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]


def _now():
    return datetime.now(timezone.utc)


@pytest.fixture
def db():
    s = SessionLocal()
    yield s
    s.rollback()
    s.close()


@pytest.fixture
def b(project, db):  # noqa: F811
    """A linked profile in Wagholi with a pin, and areas 1.6, 5.6 and 16.7 km away (the far one saved twice)."""
    x = link(db, project)
    x.lat, x.lng, x.primary_category, x.address, x.place_id = *PIN, "Clothing rental service", "Kesnand Road, Wagholi, Pune", "own"
    x.review_count, x.rating = 1, 5.0
    x.track_config = {"areas_seeded": True, "area_searches": ["lehenga rental", "sherwani rental", "cloth on rent"], "areas_offered": [st.key("Pune")]}
    for name, lat in (("Wagholi", 0.0144), ("Theur", 0.05), ("pune", 0.15), ("Pune, Maharashtra", 0.151)):
        db.add(RankArea(business_id=x.id, name=name, lat=PIN[0] + lat, lng=PIN[1], source="project"))
    ap.save_settings(db, x, {"enabled": True})
    db.commit()
    return x


@pytest.fixture
def maps(monkeypatch):
    """Google Maps: `ranks` gives the business's own place by (words, how far north of the pin); the others have 40, 60 and 90 reviews."""
    asked: list[tuple[str, float]] = []
    ranks: dict = {}

    def places(q, region, lat, lng, radius):
        north = round(lat - PIN[0], 3)
        asked.append((q, north))
        own = ranks.get((q, north), ranks.get(north))
        if own == "down":
            raise RuntimeError("quota")
        out = [{"title": f"Rival {i}", "placeId": f"r{i}", "ratingCount": n, "rating": 4.6, "distance_m": 400 * (i + 1)} for i, n in enumerate((40, 60, 90, 10, 5))]
        if own:
            out.insert(own - 1, {"title": "Rental Co", "placeId": "own", "ratingCount": 1})
        return [{**x, "position": i + 1} for i, x in enumerate(out)]
    monkeypatch.setattr(service, "competitors_enabled", lambda: True)
    monkeypatch.setattr(service, "places_search", places)
    return asked, ranks


def _age(db, bid, **delta):
    for r in [*db.query(ActivityLog).filter_by(business_id=bid, action="gmb_step"), *db.query(AreaRank).filter_by(business_id=bid)]:
        r.created_at = ap._aware(r.created_at) - timedelta(**delta)
    db.commit()


# ---- the areas
def test_every_area_is_looked_at_from_its_own_centre_and_the_nearest_open_one_is_worked_on(b, db, maps):
    asked, ranks = maps
    ranks[0.014] = 1  # first in Wagholi for everything
    ranks[0.05] = 5
    r = engine.run(db, b, "areas")[0]
    assert r["status"] == "ok" and len(asked) == 9 == len(r["cells"]) and {n for _, n in asked} == {0.014, 0.05, 0.15}  # the area saved twice is read once
    d = st.board(db, b)
    assert [(a["name"], a["ring"], a["state"]) for a in d["areas"]] == [("Wagholi", "near", "won"), ("Theur", "next", "close"), ("Pune", "far", "unseen")]
    assert d["focus"]["name"] == "Theur" and d["won"] == 1 and d["first3"] == 3 and d["cells"] == 9 and "Working on Theur" in r["note"]
    theur, pune = d["areas"][1], d["areas"][2]
    assert theur["cells"][0]["ahead"][0] == {"name": "Rival 0", "reviews": 40, "rating": 4.6, "km": 0.4} and theur["reviews_ahead"] == 60
    assert "about 60, you have 1" in theur["how"] and "website should name Theur" in theur["how"] and theur["blog"] is None
    assert pune["way"] == "Blog or Google Ads" and pune["blog"] == "lehenga rental in Pune" and "Google Ads" in pune["how"]


def test_the_change_is_against_the_week_before_and_not_against_an_hour_ago(b, db, maps):
    _, ranks = maps
    ranks[0.05] = 6
    engine.run(db, b, "areas")
    _age(db, b.id, days=7)
    ranks[0.05] = 2
    engine.run(db, b, "areas")
    _age(db, b.id, hours=13)
    ranks[0.05] = 3
    engine.run(db, b, "areas", actor="owner")  # by hand: read again the same week
    cell = st.board(db, b)["areas"][1]["cells"][0]
    assert cell["rank"] == 3 and cell["before"]["rank"] == 6 and cell["move"] == 3 and st.board(db, b)["areas"][1]["state"] == "won"


def test_nothing_is_paid_for_twice(b, db, maps):
    asked, ranks = maps
    engine.run(db, b, "areas", actor="owner")
    first = len(asked)
    assert "already today" in engine.run(db, b, "areas", actor="owner")[0]["note"] and len(asked) == first
    _age(db, b.id, days=1)
    assert "areas" not in engine.due(db, b)
    _age(db, b.id, days=6)
    assert "areas" in engine.due(db, b)


def test_when_google_stops_half_way_only_the_rest_is_read_the_next_day(b, db, maps):
    asked, ranks = maps
    ranks[("sherwani rental", 0.05)] = "down"
    r = engine.run(db, b, "areas")[0]
    assert r["status"] == "ok" and r["left"] == 5 and len(r["cells"]) == 4 and "tomorrow" in r["note"]
    ranks.clear()
    asked.clear()
    _age(db, b.id, days=1)
    assert "areas" in engine.due(db, b)
    engine.run(db, b, "areas")
    assert len(asked) == 5 and st.board(db, b)["read"] == 9
    ranks[0.014] = ranks[0.05] = ranks[0.15] = "down"
    _age(db, b.id, days=8)
    assert engine.run(db, b, "areas")[0]["status"] == "failed"


def test_a_profile_without_areas_or_services_waits_for_a_person(project, db, maps, monkeypatch):  # noqa: F811
    from app.services import suggest
    monkeypatch.setattr(suggest, "areas", lambda *a, **k: [])
    x = link(db, project)
    r = engine.run(db, x, "areas")[0]
    assert r["status"] == "waiting" and "areas you want customers from" in r["note"]
    monkeypatch.setattr(service, "competitors_enabled", lambda: False)
    assert "not set up" in engine.run(db, x, "areas")[0]["note"]


def test_service_areas_from_google_are_added_once_and_a_namesake_far_away_is_not_meant(b, db, maps, monkeypatch):
    from app.services import suggest
    spots = {"Lonikand": [(28.6, 77.2), (PIN[0] + 0.04, PIN[1])], "Uruli Kanchan": [(12.9, 77.6)], "Rental Co": [], "412105": [(PIN[0], PIN[1] + 0.05)]}
    monkeypatch.setattr(suggest, "areas", lambda q, country="IN", near="": [{"label": q, "area": q, "city": None, "state": None, "lat": la, "lng": ln, "near": False} for la, ln in spots.get(q, [])])
    b.service_area_places = [{"name": "Lonikand, Maharashtra, India"}, {"name": "Uruli Kanchan, Maharashtra, India"}, {"name": "Wagholi, Pune"}]
    db.commit()
    assert st.add_missing(db, b) == ["Lonikand"]
    row = next(a for a in st.saved(db, b) if a["name"] == "Lonikand")
    assert row["km"] < 5 and row["ring"] == "next"
    # a village the map spells differently is found by the postal code; one it does not know at all is said, not dropped in silence
    b.service_area_places = [*b.service_area_places, {"name": "Alandi, Maharashtra 412105, India"}, {"name": "Loni Kand"}, {"name": "A Shop With A Long Name In The Lane Behind The Old Market, Pune"}]
    db.commit()
    assert st.add_missing(db, b) == ["Alandi"] and st.board(db, b)["lost"] == ["Uruli Kanchan"]  # "Loni Kand" is Lonikand
    db.add(RankArea(business_id=b.id, name="Uruli-Kanchan", lat=PIN[0], lng=PIN[1] + 0.15, source="manual"))
    db.commit()
    assert st.board(db, b)["lost"] == []  # added by hand
    db.delete(db.scalar(select(RankArea).where(RankArea.business_id == b.id, RankArea.name == "Uruli-Kanchan")))
    db.commit()
    assert st.board(db, b)["lost"] == ["Uruli Kanchan"]
    st.save(db, b, confirm="areas")
    assert st.board(db, b)["lost"] == [] and st.config(b)["confirmed"] == []
    db.delete(db.get(RankArea, row["id"]))
    db.commit()
    assert st.add_missing(db, b) == []  # a person removed it: it stays away
    monkeypatch.setattr(suggest, "areas", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("map service down")))
    b.service_area_places = [*b.service_area_places, {"name": "Kesnand"}]
    db.commit()
    assert st.add_missing(db, b) == [] and st.key("Kesnand") not in st.config(b)["offered"]  # looked up again next week


def test_an_area_removed_by_hand_is_not_added_again(b, db, client):
    row = next(a for a in st.saved(db, b) if a["name"] == "Theur")
    st.save(db, b, area_ids=[row["id"]])
    db.commit()
    assert client.delete(f"/api/v1/businesses/{b.id}/area-ranks/areas/{row['id']}").status_code == 204
    db.expire_all()
    c = st.config(db.get(Business, b.id))
    assert st.key("Theur") in c["offered"] and c["area_ids"] == []


# ---- the searches
def test_the_searches_have_no_place_in_them_and_each_says_something_else(b, db):
    b.track_config = {}
    for w in ("best lehenga rental near me", "lehenga on rent in pune", "sherwani rental in wagholi", "rental shop in pune"):
        db.add(Keyword(business_id=b.id, keyword=w, tracked=True))
    db.commit()
    words, auto = st.searches(db, b)
    assert auto and words[:2] == ["lehenga on rent", "sherwani rental"] and len(words) <= 3 and not any(w in " ".join(words) for w in ("pune", "wagholi", "near", "best"))
    assert st.place_free(b, "Digital marketing agency in Pune") == "Digital marketing agency"


def test_the_searches_cover_different_services_and_not_one_niche_twice(b, db, monkeypatch):
    from app.routers import gbp_local_seo as local
    from app.services import post_plan
    rows = [("tracked", "best digital marketing company in pune"), ("google", "marketing agency"), ("google", "dental clinic marketing company in pune"), ("google", "healthcare marketing agency"),
            ("google", "healthcare digital marketing agency"), ("google", "seo agency in pune"), ("idea", "social media marketing in pune")]
    monkeypatch.setattr(local, "keyword_plan", lambda b, db: {"rows": [{"group": g, "keyword": k, "impressions": None, "below": 15, "maps": None, "place_words": ["pune"] if "pune" in k else [],
                                                                       "service_words": [w for w in k.split() if w not in ("best", "company", "agency", "in", "pune")]} for g, k in rows]})
    monkeypatch.setattr(post_plan, "own", lambda b, rows: rows)
    assert st.ideas(db, b, 5) == ["digital marketing company", "healthcare marketing agency", "seo agency", "dental clinic marketing company", "social media marketing"]


def test_the_searches_picked_by_itself_stay_the_same_so_the_weeks_can_be_compared(b, db, maps):
    b.track_config = {"areas_seeded": True, "areas_offered": [st.key("Pune")]}
    db.commit()
    engine.run(db, b, "areas")
    first = st.searches(db, b)
    db.add(Keyword(business_id=b.id, keyword="gown rental", tracked=True))
    db.commit()
    assert st.searches(db, b) == first and st.config(b)["auto"] == first[0]
    st.save(db, b, words=["Bridal lehenga rental in Pune", "bridal lehenga rental"])
    assert st.searches(db, b) == (["bridal lehenga rental"], False)
    st.save(db, b, words=[])
    assert st.searches(db, b)[1] and st.config(b)["auto"] == []


# ---- the website
HTML = """<html><head><title>{title}</title>{data}</head><body><h1>{h1}</h1><p>{text}</p><a href="tel:+91 98765 43210">Call</a></body></html>"""


def _site(monkeypatch, status=200, **k):
    page = HTML.format(**{"title": "Home", "h1": "Welcome", "data": "", "text": "We rent clothes. " * 60, **k})
    monkeypatch.setattr(page_xray, "fetch_page", lambda url: page_xray.Fetched(url=url, final_url=url, status=status, headers={}, html=page, size_bytes=len(page)))
    monkeypatch.setattr(page_xray, "render_page", lambda f, site: (f, {}))


def test_the_website_is_checked_for_the_service_the_town_and_the_areas(b, db, monkeypatch):
    b.phone = "098765 43210"
    db.commit()
    _site(monkeypatch)
    r = engine.run(db, b, "website")[0]
    ok = {c["key"]: c["ok"] for c in r["checks"]}
    assert r["status"] == "ok" and ok == {"opens": True, "title": False, "h1": False, "areas": False, "phone": True, "data": False}
    assert r["title_idea"] == "Lehenga Rental in Wagholi | Rental Co" and r["missing"] == ["Wagholi", "Theur"]  # Pune is far: the page does not have to name it
    assert st.website(db, b)["title_idea"] == r["title_idea"]
    _site(monkeypatch, title="Lehenga on Rent, Wagholi", h1="Sherwani and lehenga rental", text="We rent lehenga in Wagholi, and bring them to Theur. " * 20,
          data='<script type="application/ld+json">{"@type": "ClothingStore", "name": "Rental Co"}</script>')
    r = engine.run(db, b, "website")[0]
    assert all(c["ok"] for c in r["checks"]) and r["title_idea"] is None and r["note"].startswith("6 of 6")


def test_a_page_that_cannot_be_read_is_not_blamed(b, db, monkeypatch):
    _site(monkeypatch, text="")
    assert {c["key"] for c in engine.run(db, b, "website")[0]["checks"]} == {"opens", "title", "h1", "data"}  # its text is built by scripts: nothing is said about what it names
    _site(monkeypatch, status=403)
    r = engine.run(db, b, "website")[0]
    assert r["status"] == "waiting" and "403" in r["note"]
    _site(monkeypatch, status=404)
    r = engine.run(db, b, "website")[0]
    assert r["checks"] == [{"key": "opens", "text": "The page opens", "ok": False, "value": "answer 404"}] and r["title_idea"] is None
    b.website = ""
    db.commit()
    assert engine.run(db, b, "website")[0]["status"] == "waiting"


# ---- what is written
def test_posts_name_the_area_worked_on_and_never_claim_a_shop_there(b, db, maps, monkeypatch):
    _, ranks = maps
    ranks[0.014] = 1
    engine.run(db, b, "areas")
    assert [a["name"] for a in st.post_areas(db, b, 4)] == ["Theur", "Wagholi", "Theur", "Wagholi"]  # never Pune: it is too far to win on Maps
    fake_ai(monkeypatch)
    seen, answer = [], ai.complete_json
    monkeypatch.setattr(ai, "complete_json", lambda s, u, **k: (seen.append(u), answer(s, u, **k))[1])
    assert ap.plan_posts(db, b)["made"] == 2
    asked = next(u for u in seen if '"posts"' in u)
    assert "Name Theur once, only as a place customers come from" in asked and "Name Wagholi once, as the place the business is in" in asked
    tasks = db.query(AgentTask).filter_by(business_id=b.id, kind="gbp_post").order_by(AgentTask.id).all()
    assert [t.detail["area"] for t in tasks] == ["Theur", "Wagholi"] and "pune" not in tasks[0].detail["keyword"].lower()


def test_a_text_that_claims_a_place_in_a_served_area_is_not_used(b, db, maps, monkeypatch):
    area = {"name": "Theur", "home": False}
    for bad in ("Visit our Theur store today.", "Our shop in Theur is open.", "We are located in Theur.", "Now with a showroom at Theur"):
        assert post_plan.claims_place(bad, area), bad
    for fine in ("Customers from Theur visit our shop in Wagholi.", "We rent lehengas to families in Theur.", "Theur weddings are close."):
        assert not post_plan.claims_place(fine, area), fine
    assert not post_plan.claims_place("Our shop in Wagholi is open.", {"name": "Wagholi", "home": True})
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    monkeypatch.setattr(ai, "complete_json", lambda s, u, **k: {"posts": [{"title": f"Rent {i}", "body": f"Visit our Theur store for post {i}: rent a designer lehenga and try it on before the day."} for i in range(2)]})
    engine.run(db, b, "areas")
    out = ap.plan_posts(db, b)
    names = [a["name"] for a in st.post_areas(db, b, 2)]
    assert out["made"] == sum(n != "Theur" for n in names) < 2


def test_the_profile_text_is_only_written_again_when_it_is_weak(b, db, monkeypatch):
    fake_ai(monkeypatch)
    seen, answer = [], ai.complete_json
    monkeypatch.setattr(ai, "complete_json", lambda s, u, **k: (seen.append(u), answer(s, u, **k))[1])
    b.description = "Rental Co in Wagholi rents out lehengas, sherwanis and party wear for weddings. " * 5
    b.services = [{"name": f"Lehenga rental {i}"} for i in range(6)]
    db.commit()
    assert st.profile_gaps(db, b) == (False, False)
    assert ap.propose_profile(db, b)["made"] == 0 and seen == []
    b.description = "We rent clothes. " * 20  # long enough, but it does not say where
    db.commit()
    assert ap.propose_profile(db, b)["made"] == 1
    assert "The business is in Wagholi" in seen[0] and "Customers also come from Theur" in seen[0] and "lehenga rental" in seen[0]
    t = db.query(AgentTask).filter_by(business_id=b.id, kind="profile_edit").one()
    assert list(t.detail["changes"]) == ["description"]  # six services are enough: none is added


# ---- reviews
def test_the_owner_is_reminded_to_ask_a_few_customers_once_a_week(b, db):
    mine = lambda: db.query(Notification).filter_by(business_id=b.id, kind="review_ask").all()  # noqa: E731
    assert st.ask_for_reviews(db, b) and mine()[0].title.startswith("Ask 5 customers") and mine()[0].link == "/reviews?tab=requests"
    assert not st.ask_for_reviews(db, b)
    mine()[0].created_at = _now() - timedelta(days=8)
    db.add(ReviewRequest(business_id=b.id, email="a@example.com", status="queued"))
    db.commit()
    assert not st.ask_for_reviews(db, b)  # requests are waiting to go out already
    db.query(ReviewRequest).filter_by(business_id=b.id).delete()
    for i in range(4):
        db.add(Review(business_id=b.id, external_id=f"s{i}", author=f"A{i}", rating=5, review_date=_now().date(), reply_status="none"))
    db.commit()
    assert not st.ask_for_reviews(db, b) and len(mine()) == 1  # reviews come in steadily


def test_requests_go_out_a_few_a_day_and_one_business_does_not_hold_up_another(b, db, client, monkeypatch):
    sent = []
    monkeypatch.setattr(rr, "not_ready", lambda: None)
    monkeypatch.setattr(rr, "send_email", lambda to, subject, body, **k: sent.append((to, body)) or True)
    db.query(ReviewRequest).delete()
    db.commit()
    other = client.post("/api/v1/businesses", json={"name": "Other Co", "city": "Pune"}).json()["id"]
    for i in range(30):
        db.add(ReviewRequest(business_id=b.id, email=f"a{i}@example.com", status="queued"))
    db.commit()
    db.add(ReviewRequest(business_id=other, email="other@example.com", status="queued"))
    db.commit()
    assert rr.send_due(db) == rr.PACE + 1 and any(to == "other@example.com" for to, _ in sent)
    assert rr.send_due(db) == 0  # the rest waits for tomorrow
    assert "search.google.com/local/writereview?placeid=own" in sent[0][1]  # straight to Google's own form
    for r in db.query(ReviewRequest).filter(ReviewRequest.sent_at.is_not(None)):
        r.sent_at = _now() - timedelta(hours=25)
    b.review_count = 60
    db.commit()
    assert rr.send_due(db) == rr.PACE_KNOWN


def test_the_aim_is_the_typical_competitor(b, db):
    from app.routers import gbp_local_seo as local
    assert local.review_target(b, db) == 25
    b.local_competitors = {"items": [{"name": f"R{i}", "reviews": n} for i, n in enumerate((12, 54, 300))], "searches": []}
    db.commit()
    assert local.typical_reviews(b, db) == 54 == local.review_target(b, db)
    d = local.build(b, db)
    assert any(a["title"].startswith("Get 53 more Google reviews, to be level") for a in d["actions"])
    db.add(Competitor(business_id=b.id, name="Picked By Hand", reviews=200, selected=True))
    db.commit()
    assert local.review_target(b, db) == 127 == local.review_target(b)  # a competitor the user picked counts, and every page has the same aim
    b.local_competitors = {"items": [{"name": f"R{i}", "reviews": n} for i, n in enumerate((900, 1200, 3000))], "searches": []}
    assert local.review_target(b, db) == local.REVIEW_MOST


# ---- the advice about category and hours
def test_a_category_that_says_what_the_business_does_is_kept(b, db):
    cats = [("Clothing Store", 9), ("Store", 1)]
    b.primary_category = "Full dress rental service"
    kept = gbp_analysis.category_insight(b, cats, 12)
    assert kept["level"] == "info" and kept["fix"].startswith('Keep "Full dress rental service"')
    b.primary_category = "Services"
    assert gbp_analysis.category_insight(b, cats, 12)["level"] == "warning"
    b.primary_category = "Full dress rental service"
    old = {"insights": [{"level": "critical", "title": "a"}, {"level": "warning", "title": '9 of 12 competitors use "Clothing Store" as the main category; yours is "Services"', "fix": "x"}],
           "categories": [{"category": "Clothing Store", "count": 9}], "read": 12}
    now = gbp_analysis.with_category(b, old)["insights"]
    assert [i["level"] for i in now] == ["critical", "info"] and "Services" not in now[1]["title"]  # a saved analysis is put right too
    comps = [type("C", (), {"listing": {"category": "Clothing Store"}})() for _ in range(3)]
    sec = gbp_audit.categories(b, None, comps)
    assert next(c for c in sec["checks"] if c["label"].startswith("Same main category"))["status"] == "ok"


def test_open_day_and_night_is_asked_about_until_it_is_confirmed(b, db, client):
    b.hours = {"periods": [{"openDay": d, "closeDay": d, "openTime": {}, "closeTime": {"hours": 24}} for d in DAYS]}
    db.commit()
    real = lambda: next(c for c in gbp_audit.hours(db.get(Business, b.id))["checks"] if c["label"] == "Real opening hours")  # noqa: E731
    mine = lambda d: next(c for m in d["moves"] if m["key"] == "profile" for c in m["checks"] if c["text"] == "Real opening hours")  # noqa: E731
    asked = mine(client.get(f"/api/v1/businesses/{b.id}/gmb-engine/strategy").json())
    assert not asked["ok"] and asked["confirm"] == "open24" and asked["you"]["do"] == "Hours"
    assert gbp_audit.open_all_day(b) and real()["status"] == "warn"
    d = client.put(f"/api/v1/businesses/{b.id}/gmb-engine/strategy", json={"confirm": "open24"}).json()
    db.expire_all()
    assert real()["status"] == "ok" and mine(d)["ok"] and mine(d)["confirm"] is None
    b = db.get(Business, b.id)
    b.hours = {"periods": [{"openDay": d, "closeDay": d, "openTime": {"hours": 10}, "closeTime": {"hours": 21}} for d in DAYS]}
    assert not gbp_audit.open_all_day(b)


# ---- the page
def test_the_strategy_page_shows_areas_moves_and_takes_choices(b, db, client, maps):
    url = f"/api/v1/businesses/{b.id}/gmb-engine/strategy"
    d = client.get(url).json()
    assert [m["key"] for m in d["moves"]] == ["connect", "profile", "reviews", "website", "listings", "posts", "results"] and [a["state"] for a in d["areas"]] == ["new"] * 3
    by = {m["key"]: m for m in d["moves"]}
    assert by["reviews"]["you"] == {"text": "Ask 5 customers for a review this week", "to": "/reviews?tab=requests", "do": "Ask"} and by["results"]["you"] is None
    assert sum(m["state"] == "now" for m in d["moves"]) == 1 and d["last"]["status"] == "never"
    engine.run(db, b, "areas")
    ids = [a["id"] for a in d["saved"]]
    assert client.put(url, json={"area_ids": ids[:1], "searches": ["Bridal lehenga rental in Pune", ""]}).status_code == 200
    d = client.get(url).json()
    assert [a["id"] for a in d["areas"]] == ids[:1] and d["searches"] == ["bridal lehenga rental"] and not d["auto"] and d["read"] == 0
    assert datetime.fromisoformat(d["last"]["next"]) <= _now() + timedelta(days=1, hours=1)  # the new choice is read at the next daily run
    assert "lehenga rental" in client.get(f"{url}/ideas").json()["ideas"]
    assert client.put(url, json={"searches": ["near me"]}).status_code == 422 and client.put(url, json={"area_ids": [999999]}).json()["areas"]  # an unknown area is ignored
    plan = client.get(f"/api/v1/businesses/{b.id}/gmb-engine").json()
    assert plan["strategy"]["of"] == 3 and len(plan["strategy"]["moves"]) == 7 and any(n["title"].startswith("Ask 5 customers") for n in plan["needs"])


def test_a_road_named_after_another_place_is_not_where_the_business_is(b, db):
    b.address, b.area, b.city = "Shop 4, Kesnand Rd, near Lonikand Phata, Wagholi, Maharashtra 412207", None, "Pune"
    assert [n for n in ("Wagholi", "Pune", "Kesnand", "Lonikand", "Kharadi") if st.is_home(b, n)] == ["Wagholi", "Pune"]
    b.address = "Office 2, Pune-Nagar Road Wagholi"
    assert st.is_home(b, "Wagholi") and not st.is_home(b, "Nagar")
    b.address = "12, Sinhagad Road, Pune"
    assert st.is_home(b, "Sinhagad Road") and not st.is_home(b, "Sinhagad")  # an area that is called after its road


def test_the_monthly_report_shows_the_areas(b, db, maps):
    from app.services import gbp_report
    month = _now().strftime("%Y-%m")
    assert gbp_report.build(db, b, month)["areas"]["rows"] == []  # nothing is said about an area that was not looked at
    maps[1][0.014] = 1
    engine.run(db, b, "areas")
    r = gbp_report.build(db, b, month)
    assert r["areas"]["rows"][0] == {"name": "Wagholi", "km": 1.6, "won": True, "first3": 3, "of": 3, "best": 1} and "people in Wagholi see you in the first 3" in r["figures_text"]
    assert "Get more reviews (1 so far, aim for 25)" in [n["title"] for n in r["next"]]  # the same aim as the strategy
    assert b"Area on Google Maps" in gbp_report.csv_bytes(r) and gbp_report.pdf(r)[:4] == b"%PDF"
    full = {**r, "areas": {**r["areas"], "rows": r["areas"]["rows"][:1] * 5}, "searches": [{"keyword": f"dress on rent {i}", "impressions": 40, "below": None, "maps": None, "used": False} for i in range(8)], "words": "A sentence about the month. " * 20,
            "done": ["12 posts published", "4 review replies", "2 profile updates", "3 photos added", "1 round of review requests"], "next": [{"title": f"A next step that says what to do ({i} so far, aim for 25)"} for i in range(4)]}
    assert len(re.findall(rb"/Type /Page\b", gbp_report.pdf(full))) == 1  # a busy month still fits on one page


def test_too_many_areas_are_refused(b, db, client):
    for i in range(6):
        db.add(RankArea(business_id=b.id, name=f"Place {chr(65 + i)}x", lat=PIN[0] + i / 100, lng=PIN[1], source="manual"))
    db.commit()
    ids = [a["id"] for a in st.saved(db, b)]
    r = client.put(f"/api/v1/businesses/{b.id}/gmb-engine/strategy", json={"area_ids": ids[:6]})
    assert r.status_code == 422 and "up to 5" in r.json()["detail"]


def test_saving_the_tracking_settings_keeps_the_chosen_areas(b, db, client):
    st.save(db, b, words=["lehenga rental"])
    db.commit()
    assert client.put(f"/api/v1/businesses/{b.id}/seo/track-campaign", json={"engines": ["google"], "keywords": []}).status_code in (200, 404)
    db.expire_all()
    assert st.config(db.get(Business, b.id))["searches"] == ["lehenga rental"]


# ---- Google's own services
def test_a_service_google_defines_stays_one_when_the_list_is_saved():
    from app.services import gbp
    now = [{"structuredServiceItem": {"serviceTypeId": "job_type_id:dress_rental"}}, {"freeFormServiceItem": {"label": {"displayName": "Trial at home"}}}]
    items = gbp.service_items_body([{"name": "Dress rental", "description": "Gowns and lehengas", "price": "500"}, {"name": "Trial at home"}, {"name": "Alterations"}], "categories/gcid:x", now)["serviceItems"]
    assert items[0]["structuredServiceItem"] == {"serviceTypeId": "job_type_id:dress_rental", "description": "Gowns and lehengas"} and items[0]["price"]["units"] == "500"
    assert [("freeFormServiceItem" in i) for i in items] == [False, True, True]
    assert gbp.services_from_items(items)[0]["description"] == "Gowns and lehengas"
