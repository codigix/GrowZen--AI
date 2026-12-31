"""Get more reviews: the link that opens Google's own review form, and where older links and printed QR codes lead."""
from app.db import SessionLocal
from app.models import Business
from app.routers import review_link


def _project(client, **extra):
    r = client.post("/api/v1/businesses", json={"name": "Review Co", "primary_category": "Clothes rental", "city": "Pune", "services": [{"name": "Lehenga rental"}, {"name": "Sherwani rental"}], **extra})
    assert r.status_code in (200, 201), r.text
    return r.json()["id"]


def test_link_is_signed_and_public_page_shows_only_safe_fields(client):
    bid = _project(client, phone="9999999999")
    with SessionLocal() as db:  # the place id arrives from the Google sync, not from the create form
        db.get(Business, bid).place_id = "ChIJabc"
        db.commit()
    link = client.get(f"/api/v1/businesses/{bid}/review-link").json()
    assert link["token"].startswith(f"{bid}-") and link["public_site"] is True
    assert link["share_url"] == link["google_url"] == "https://search.google.com/local/writereview?placeid=ChIJabc"  # the customer writes on Google at once
    pub = client.get(f"/api/v1/public/review/{link['token']}")
    assert pub.status_code == 200
    data = pub.json()
    assert data == {"name": "Review Co", "logo": None, "google_url": link["google_url"]}  # an older link or printed QR code: the page sends the customer on
    assert "phone" not in data and "9999999999" not in pub.text  # nothing private leaves
    # A guessed or altered token is refused
    assert client.get(f"/api/v1/public/review/{bid}-000000000000").status_code == 404
    assert client.get("/api/v1/public/review/nonsense").status_code == 404


def test_nothing_words_a_review_for_a_customer(client):
    token = review_link.token_for(_project(client))
    assert client.post(f"/api/v1/public/review/{token}/suggest", json={"rating": 5}).status_code in (404, 405)


def test_profile_share_link_prefers_googles_own_and_falls_back_to_a_maps_search(client):
    bid = _project(client, address="12 MG Road, Pune")
    link = client.get(f"/api/v1/businesses/{bid}/review-link").json()
    assert link["profile_url"].startswith("https://www.google.com/maps/search/?api=1&query=Review+Co") and "query_place_id" not in link["profile_url"]
    with SessionLocal() as db:
        b = db.get(Business, bid)
        b.place_id = "ChIJabc"
        db.commit()
    assert "query_place_id=ChIJabc" in client.get(f"/api/v1/businesses/{bid}/review-link").json()["profile_url"]
    with SessionLocal() as db:
        b = db.get(Business, bid)
        b.gbp_status = {"maps_url": "https://maps.google.com/maps?cid=123"}
        db.commit()
    assert client.get(f"/api/v1/businesses/{bid}/review-link").json()["profile_url"] == "https://maps.google.com/maps?cid=123"


def test_while_google_has_no_link_ours_uses_the_live_site_address(client, monkeypatch):
    from app.config import get_settings
    bid = _project(client)
    s = get_settings()
    monkeypatch.setattr(s, "frontend_url", "http://192.168.1.22:3100")
    monkeypatch.setattr(s, "public_site_url", "")
    own = client.get(f"/api/v1/businesses/{bid}/review-link").json()
    assert own["share_url"].startswith("http://192.168.1.22:3100/r/") and own["public_site"] is False  # no live address set: the app's own, and it says it is private
    monkeypatch.setattr(s, "public_site_url", "https://live.example/")
    live = client.get(f"/api/v1/businesses/{bid}/review-link").json()
    assert live["share_url"] == f"https://live.example/r/{live['token']}" and live["public_site"] is True
