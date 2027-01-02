"""Get more reviews: bevisibe's own review page, its link, and the words it offers a customer to start from (AI stubbed)."""
import io

from PIL import Image

from app.db import SessionLocal
from app.models import Business
from app.routers import review_link
from app.services import ai


def _project(client, **extra):
    r = client.post("/api/v1/businesses", json={"name": "Review Co", "primary_category": "Clothes rental", "city": "Pune", "services": [{"name": "Lehenga rental"}, {"name": "Sherwani rental"}], **extra})
    assert r.status_code in (200, 201), r.text
    return r.json()["id"]


def _listed(bid):
    with SessionLocal() as db:  # the place id arrives from the Google sync, not from the create form
        db.get(Business, bid).place_id = "ChIJabc"
        db.commit()


def test_link_is_signed_and_public_page_shows_only_safe_fields(client):
    bid = _project(client, phone="9999999999")
    _listed(bid)
    link = client.get(f"/api/v1/businesses/{bid}/review-link").json()
    assert link["share_url"].endswith("/r/" + link["token"]) and link["token"].startswith(f"{bid}-")
    assert link["google_url"] == "https://search.google.com/local/writereview?placeid=ChIJabc"
    pub = client.get(f"/api/v1/public/review/{link['token']}")
    assert pub.status_code == 200
    data = pub.json()
    assert data["name"] == "Review Co" and data["services"] == ["Lehenga Rental", "Sherwani Rental"] and data["google_url"] == link["google_url"]
    assert "phone" not in data and "9999999999" not in pub.text  # nothing private leaves
    # A guessed or altered token is refused
    assert client.get(f"/api/v1/public/review/{bid}-000000000000").status_code == 404
    assert client.get("/api/v1/public/review/nonsense").status_code == 404


def test_suggestion_uses_only_what_the_customer_picked(client, monkeypatch):
    token = review_link.token_for(_project(client))
    seen = {}
    monkeypatch.setattr(ai, "is_configured", lambda: True)

    def fake(system, user, **kw):
        seen["system"], seen["user"] = system, user
        return {"text": "Lovely lehenga, easy and quick."}
    monkeypatch.setattr(ai, "complete_json", fake)
    review_link._hits.clear()
    r = client.post(f"/api/v1/public/review/{token}/suggest", json={"rating": 5, "services": ["Lehenga Rental", "Not a service"], "notes": "friendly staff", "language": "English"})
    assert r.status_code == 200 and r.json()["text"].startswith("Lovely")
    assert "Lehenga Rental" in seen["user"] and "Not a service" not in seen["user"] and "friendly staff" in seen["user"]
    assert "they did not mention" in seen["system"]  # the words are the customer's: no praise of the writer's own
    assert "full paragraph" in seen["system"] and "never a single line" in seen["system"]
    assert "Review Co" in seen["user"] and "Clothes rental" in seen["user"] and "Pune" in seen["user"]  # the name, the kind of business and the place go into the words
    assert client.post(f"/api/v1/public/review/{token}/suggest", json={"rating": 9}).status_code == 422  # stars must be 1 to 5


def test_the_page_names_each_service_once_and_without_the_place(client):
    names = ["rental cloths", "cloths on rent in wagholi", "Lehenga rental", "Rental Clothes in Wagholi"]
    bid = _project(client, area="Wagholi", services=[{"name": n} for n in names])
    assert client.get(f"/api/v1/public/review/{review_link.token_for(bid)}").json()["services"] == ["Rental Clothes", "Lehenga Rental"]


def test_the_page_takes_the_logo_from_the_website(client, monkeypatch):
    from app.services import post_template
    token = review_link.token_for(_project(client, website="https://shop.example"))
    big = io.BytesIO()
    Image.new("RGBA", (900, 600), (200, 80, 0, 255)).save(big, "PNG")
    monkeypatch.setattr(post_template, "site_logo", lambda website: big.getvalue() if website else None)
    assert client.get(f"/api/v1/public/review/{token}").json()["site"] is True
    r = client.get(f"/api/v1/public/review/{token}/logo")
    assert r.status_code == 200 and r.headers["content-type"] == "image/png" and Image.open(io.BytesIO(r.content)).size == (360, 240)
    monkeypatch.setattr(post_template, "site_logo", lambda website: None)
    assert client.get(f"/api/v1/public/review/{token}/logo").status_code == 404
    assert client.get("/api/v1/public/review/nonsense/logo").status_code == 404


def test_suggestions_are_rate_limited_and_need_ai(client, monkeypatch):
    token = review_link.token_for(_project(client))
    monkeypatch.setattr(ai, "is_configured", lambda: False)
    assert client.post(f"/api/v1/public/review/{token}/suggest", json={"rating": 5}).status_code == 503
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    monkeypatch.setattr(ai, "complete_json", lambda *a, **k: {"text": "Good."})
    review_link._hits.clear()
    codes = [client.post(f"/api/v1/public/review/{token}/suggest", json={"rating": 4}).status_code for _ in range(review_link.LIMIT + 2)]
    assert codes[: review_link.LIMIT] == [200] * review_link.LIMIT and codes[-1] == 429


def test_profile_share_link_prefers_googles_own_and_falls_back_to_a_maps_search(client):
    bid = _project(client, address="12 MG Road, Pune")
    link = client.get(f"/api/v1/businesses/{bid}/review-link").json()
    assert link["profile_url"].startswith("https://www.google.com/maps/search/?api=1&query=Review+Co") and "query_place_id" not in link["profile_url"]
    _listed(bid)
    assert "query_place_id=ChIJabc" in client.get(f"/api/v1/businesses/{bid}/review-link").json()["profile_url"]
    with SessionLocal() as db:
        b = db.get(Business, bid)
        b.gbp_status = {"maps_url": "https://maps.google.com/maps?cid=123"}
        db.commit()
    assert client.get(f"/api/v1/businesses/{bid}/review-link").json()["profile_url"] == "https://maps.google.com/maps?cid=123"


def test_the_link_is_our_page_and_a_message_never_carries_a_local_address(client, monkeypatch):
    from app.config import get_settings
    bid = _project(client)
    _listed(bid)
    s = get_settings()
    monkeypatch.setattr(s, "frontend_url", "http://192.168.1.22:3100")
    monkeypatch.setattr(s, "public_site_url", "")
    own = client.get(f"/api/v1/businesses/{bid}/review-link").json()
    assert own["share_url"].startswith("http://192.168.1.22:3100/r/") and own["public_site"] is False  # no live address set: the page is shown, and said to be local
    assert own["message_url"] == own["google_url"]  # a customer could not open the local page: Google's form is sent instead
    monkeypatch.setattr(s, "public_site_url", "https://live.example/")
    live = client.get(f"/api/v1/businesses/{bid}/review-link").json()
    assert live["share_url"] == live["message_url"] == f"https://live.example/r/{live['token']}" and live["public_site"] is True


def test_a_slow_website_does_not_hold_the_link_back(client, monkeypatch):
    import time
    bid = _project(client, website="https://slow.example")
    asked = []

    def slow(logo, website):
        asked.append(website)
        time.sleep(1.5)
        return "data:image/png;base64,AAAA"
    monkeypatch.setattr(review_link, "_find_icon", slow)
    monkeypatch.setattr(review_link, "ICON_WAIT", 0.2)
    started = time.time()
    first = client.get(f"/api/v1/businesses/{bid}/review-link").json()
    assert time.time() - started < 1.4 and first["icon"] is None and first["share_url"].endswith(first["token"])
    time.sleep(1.6)
    assert client.get(f"/api/v1/businesses/{bid}/review-link").json()["icon"] == "data:image/png;base64,AAAA" and asked == ["https://slow.example"]  # read once, there the next time
