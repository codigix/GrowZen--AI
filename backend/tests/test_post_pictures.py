"""Google post pictures: a post from the person's photo or a topic waits for approval, and the picture can be changed only until it is approved."""
import io

import pytest
from PIL import Image

from app.db import SessionLocal
from app.models import AgentTask, Business, Post
from app.services import ai, photo_requests, post_image as pi, post_pictures

from test_autopilot import project  # noqa: F401 - fixture

PHOTO = "https://x.example/api/v1/public/gbp-post-image/upload/{}/" + "a" * 24 + ".jpg"


@pytest.fixture()
def written(monkeypatch):
    from app.routers import profile
    monkeypatch.setattr(profile, "compose_post", lambda body, b, db: {"title": "Heading", "body": "A post written about exactly this, long enough to use.", "used_picture": bool(body.image_url)})


def test_a_post_from_a_photo_waits_for_approval(client, project, written):
    bid = project
    r = client.post(f"/api/v1/businesses/{bid}/posts/from-idea", json={"image_url": PHOTO.format(bid)})
    assert r.status_code == 201, r.text
    with SessionLocal() as db:
        assert db.get(Post, r.json()["post_id"]).image_url == PHOTO.format(bid)
        assert db.get(AgentTask, r.json()["task_id"]).status == "pending"


def test_only_this_projects_uploads_are_accepted(client, project, written):
    bid = project
    for url in (PHOTO.format(bid + 1), "https://elsewhere.example/a.jpg"):
        assert client.post(f"/api/v1/businesses/{bid}/posts/from-idea", json={"image_url": url}).status_code == 422


def test_a_new_picture_is_drawn_and_refused_once_approved(client, project, written, monkeypatch):
    monkeypatch.setattr(post_pictures, "available", lambda: True)
    monkeypatch.setattr(post_pictures, "draw", lambda b, p, card=True: b"picture")
    bid = project
    made = client.post(f"/api/v1/businesses/{bid}/posts/from-idea", json={"topic": "Party wear"}).json()
    r = client.post(f"/api/v1/businesses/{bid}/posts/{made['post_id']}/picture", json={})
    assert r.status_code == 200 and "/public/gbp-post-image/upload/" in r.json()["image_url"]
    with SessionLocal() as db:
        db.get(Post, made["post_id"]).status = "scheduled"
        db.commit()
    assert client.post(f"/api/v1/businesses/{bid}/posts/{made['post_id']}/picture", json={}).status_code == 409


def _jpg(w, h, colour=(120, 40, 90)):
    out = io.BytesIO()
    Image.new("RGB", (w, h), colour).save(out, "JPEG")
    return out.getvalue()


SITE = [{"url": f"https://rental.example/uploads/products/{n}.jpg", "alt": alt} for n, alt in (("suit-1", "Maroon Suit Set - 1"), ("lehenga-1", "Purple Lehenga Set - 1"), ("lehenga-2", "Purple Lehenga Set - 2"), ("ghagra-1", "Pink Ghagra Set - 1"))]


@pytest.fixture()
def shop(monkeypatch):
    """A website with four named photos, an AI that answers with the number in `answer`, and an AI painter that is counted."""
    seen = {"answer": 0, "asked": [], "drawn": 0}

    def complete(system, user, **_):
        seen["asked"].append(user)
        return {"photo": seen["answer"]}

    def draw(b, p):
        seen["drawn"] += 1
        return b"drawn picture"
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    monkeypatch.setattr(ai, "complete_json", complete)
    monkeypatch.setattr(photo_requests, "gallery", lambda b: SITE)
    monkeypatch.setattr(photo_requests, "_read", lambda url: (_jpg(700, 1050), 700, 1050) if "gone" not in url else None)
    monkeypatch.setattr(pi, "logo_bytes", lambda b: None)
    monkeypatch.setattr(post_pictures, "available", lambda: True)
    monkeypatch.setattr(post_pictures, "draw", draw)
    return seen


def test_a_post_takes_the_website_photo_that_fits_and_never_the_same_one_twice(client, project, written, shop):
    bid = project
    shop["answer"] = 2
    made = client.post(f"/api/v1/businesses/{bid}/posts/from-idea", json={"topic": "Lehengas"}).json()
    assert "2. Purple Lehenga Set\n" in shop["asked"][-1] and shop["asked"][-1].count("Lehenga Set") == 1 and shop["drawn"] == 0  # one photo of each product is offered
    with SessionLocal() as db:
        assert db.get(AgentTask, made["task_id"]).detail["photo_from"] == SITE[1]["url"] and "/public/gbp-post-image/upload/" in db.get(Post, made["post_id"]).image_url
    shop["answer"] = 3
    again = client.post(f"/api/v1/businesses/{bid}/posts/from-idea", json={"topic": "Lehengas"}).json()
    with SessionLocal() as db:
        assert db.get(AgentTask, again["task_id"]).detail["photo_from"] == SITE[2]["url"]  # the product already shown is offered last, with its other photo


def test_one_is_drawn_when_no_website_photo_fits(client, project, written, shop):
    made = client.post(f"/api/v1/businesses/{project}/posts/from-idea", json={"topic": "Opening hours"}).json()
    assert shop["drawn"] == 1 and made["note"] is None
    with SessionLocal() as db:
        assert "photo_from" not in db.get(AgentTask, made["task_id"]).detail


def test_a_health_business_never_gets_a_photo_from_its_website_by_itself(client, project, written, shop):
    shop["answer"] = 1
    with SessionLocal() as db:
        db.get(Business, project).primary_category = "Dental clinic"
        db.commit()
    client.post(f"/api/v1/businesses/{project}/posts/from-idea", json={"topic": "Teeth"})
    assert shop["asked"] == [] and shop["drawn"] == 1


def test_a_person_chooses_a_website_photo_or_a_drawn_one(client, project, written, shop):
    made = client.post(f"/api/v1/businesses/{project}/posts/from-idea", json={"topic": "Party wear"}).json()
    url, item = f"/api/v1/businesses/{project}/posts/{made['post_id']}/picture", lambda: client.get(f"/api/v1/businesses/{project}/autopilot").json()["inbox"][0]
    assert client.post(url, json={"website_url": SITE[3]["url"]}).status_code == 200 and item()["photo_from"] == SITE[3]["url"]
    kept = item()["image_url"]
    for bad in ("https://images.unsplash.com/photo-1.jpg", "https://rental.example/gone.jpg", "file:///c/x.jpg"):
        assert client.post(url, json={"website_url": bad}).status_code == 502
    assert item()["image_url"] == kept and not item()["drawing"]
    shop["answer"], drawn = 1, shop["drawn"]
    assert client.post(url, json={"draw": True}).status_code == 200 and shop["drawn"] == drawn + 1 and item()["photo_from"] is None


def test_the_gallery_is_read_once_and_keeps_named_product_photos(monkeypatch):
    read = []

    def look(website, page):
        read.append(page)
        if page == "/broken":
            raise photo_requests.autopilot.AutopilotError("down")
        return {"pictures": [{"url": f"https://g.example/products{page or '/home'}.jpg", "alt": "Dress"}, {"url": "https://g.example/products/noname.jpg", "alt": ""}, {"url": "https://g.example/banner.jpg", "alt": "Banner"}],
                "pages": [{"path": "/products"}, {"path": "/broken"}]}
    monkeypatch.setattr(photo_requests, "_look", look)
    monkeypatch.setattr(photo_requests, "_GALLERY", {})
    b = Business(name="G", website="g.example")
    assert [p["url"] for p in photo_requests.gallery(b)] == ["https://g.example/products/home.jpg", "https://g.example/products/products.jpg"]
    photo_requests.gallery(b)
    assert sorted(x or "" for x in read) == ["", "/broken", "/products"] and photo_requests.gallery(Business(name="N")) == []
