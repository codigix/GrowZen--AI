"""Google post pictures: a post from the person's photo or a topic waits for approval, and the picture can be changed only until it is approved."""
import pytest

from app.db import SessionLocal
from app.models import AgentTask, Post
from app.services import post_pictures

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
