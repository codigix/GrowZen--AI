"""AI Recommendations: text is written for the project's real searches, checked in code, kept, and nothing reaches Google by itself."""
from app.routers import gbp_ai
from app.services import ai

ANSWER = {
    "description": "Asha Rentals rents lehengas and sherwanis in Pune. Call 9876543210 or see https://asha.example. " + "Every outfit is cleaned before it is rented and can be tried on at the shop. " * 14,
    "new_services": [{"name": "Sherwani on rent", "description": "Sherwanis for grooms and guests, rented for the days you need them.", "keyword": "sherwani on rent in pune"},
                     {"name": "Lehenga Rental", "description": "Already there, so it must not be added twice.", "keyword": "sherwani on rent in pune"}, {"name": "Tailoring", "description": "Nobody searched for this one at all.", "keyword": "made up"}],
    "service_descriptions": [{"name": "lehenga rental", "description": "Lehengas for weddings and functions, rented by the day."}, {"name": "Unknown", "description": "Not one of the services."}],
    "posts": [{"topic": "How a sherwani fitting works", "why": "What to bring", "keyword": "sherwani on rent in pune"}, {"topic": "[add offer] this week", "why": "", "keyword": ""}],
    "photos": ["The rail of lehengas by the window", 5], "review_request": "Thank you for renting with us. Would you tell others how it went? <review link>"}


def _project(client):
    bid = client.post("/api/v1/businesses", json={"name": "Asha Rentals", "primary_category": "Clothing rental service", "city": "Pune", "services": [{"name": "Lehenga Rental"}]}).json()["id"]
    client.post(f"/api/v1/businesses/{bid}/keywords", json=[{"keyword": "sherwani on rent in pune"}])
    return bid, f"/api/v1/businesses/{bid}/gbp/ai/plan"


def test_recommendations_are_checked_kept_and_follow_the_profile(client, monkeypatch):
    bid, url = _project(client)
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    first = client.get(url).json()
    assert first["plan"] is None and first["chosen"][0] == "sherwani on rent in pune" and first["checks"] and all(c["title"] and c["to"] for c in first["checks"])
    asked = []

    def answer(system, user, **kw):
        asked.append(user)
        return ANSWER
    monkeypatch.setattr(ai, "complete_json", answer)
    r = client.post(url, json={"keywords": ["sherwani on rent in pune", "not one of ours"]})
    assert r.status_code == 200, r.text
    p = r.json()["plan"]
    assert p["keywords"] == ["sherwani on rent in pune"] and '"keywords_without_a_service": ["sherwani on rent in pune"]' in asked[0]
    d = p["description"]
    assert len(d["text"]) <= 750 and d["text"].endswith(".") and "http" not in d["text"] and "asha.example" not in d["text"] and "98765" not in d["text"] and d["uses"] == ["sherwani on rent in pune"] and d["done"] is False
    assert [(s["name"], s["new"], s["done"]) for s in p["services"]] == [("Sherwani on rent", True, False), ("Lehenga Rental", False, False)]
    assert [x["topic"] for x in p["posts"]] == ["How a sherwani fitting works"] and p["photos"] == ["The rail of lehengas by the window"] and "link" not in p["review_request"]
    # Nothing was changed on the profile; once the person uses the text, it is marked as done
    b = client.get(f"/api/v1/businesses/{bid}").json()
    assert not b["description"] and len(b["services"]) == 1
    r = client.patch(f"/api/v1/businesses/{bid}", json={"description": d["text"], "services": [{"name": "Lehenga Rental"}, {"name": "Sherwani on rent", "description": "x"}]})
    assert r.status_code == 200, r.text
    p = client.get(url).json()["plan"]
    assert p["description"]["done"] is True and [s["done"] for s in p["services"]] == [True, False]


def test_whole_addresses_are_taken_out_of_the_text():
    from app.services.gbp_audit import _clean
    said = "See https://www.asha.shop/rent?x=1, www.asha.store. Write to hello@asha.shop or open asha.co.in/rent today! Call 98765 43210."
    assert _clean(said, 300) == "See , . Write to or open today! Call ."
    assert _clean("Lehengas and sherwanis, from size S to XXL (altered in 2 days).", 300) == "Lehengas and sherwanis, from size S to XXL (altered in 2 days)."


def test_a_failed_answer_keeps_the_saved_text_and_projects_are_private(client, monkeypatch):
    from test_security import login, user
    user("ga1@x.in", "editor")
    user("ga2@x.in", "editor")
    a, _ = login("ga1@x.in")
    o, _ = login("ga2@x.in")
    _, url = _project(a)
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    monkeypatch.setattr(ai, "complete_json", lambda *x, **k: ANSWER)
    assert a.post(url, json={}).status_code == 200

    def fails(*x, **k):
        raise ai.AiUnavailable("busy")
    monkeypatch.setattr(ai, "complete_json", fails)
    assert a.post(url, json={}).status_code == 503 and a.get(url).json()["plan"]["description"]
    monkeypatch.setattr(ai, "complete_json", lambda *x, **k: {})
    assert a.post(url, json={}).status_code == 503
    assert o.get(url).status_code == 404 and o.post(url, json={}).status_code == 404


def test_the_default_keywords_are_the_real_ones_once_each():
    def row(k, group, used, words):
        return {"keyword": k, "group": group, "used": used, "service_words": words}
    rows = [row("idea", "idea", 0, ["x"]), row("cloth on rent", "google", 4, ["cloth", "rent"]), row("rental clothes", "google", 4, ["rent", "cloth"]), row("dresses", "google", 1, ["dress"]), row("mine", "tracked", 5, ["y"])]
    assert gbp_ai._choose(rows) == ["mine", "dresses", "cloth on rent", "idea"]
