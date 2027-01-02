"""The daily round finishes its own posts: another photo, a shorter heading, a corrected text, then out by itself. What a person touched stays theirs."""
from datetime import datetime, timedelta, timezone

import pytest

from app.db import SessionLocal
from app.models import AgentTask, Business, Post
from app.services import ai, autopilot as ap, post_care, post_image_host

from test_autopilot import link, project  # noqa: F401
from test_post_products import HOME, site  # noqa: F401 - fixture

GOOD = {"shows": "a lehenga", "fits": True, "cut": "", "sharp": True, "readable": True, "wrong": ""}
BAD = GOOD | {"shows": "a man in a suit", "fits": False}


@pytest.fixture()
def auto(project, site, monkeypatch):
    """Automatic posts are on. `site["looks"]`: the answers about the pictures, in order; the last one is repeated."""
    monkeypatch.setattr(ai, "_key_for", lambda provider: "k")
    with SessionLocal() as db:
        b = link(db, project)
        b.website, b.booking_url = HOME, None
        ap.save_settings(db, b, {"enabled": True, "posts_per_week": 1, "replies": False, "profile": False, "keywords": False, "auto_posts": True})
        db.commit()
    site["looks"] = [GOOD]

    def look(*a, **k):
        x = site["looks"].pop(0) if len(site["looks"]) > 1 else site["looks"][0]
        if isinstance(x, Exception):
            raise x
        return x
    monkeypatch.setattr(ai, "complete_json_with_image", look)
    write = ai.complete_json
    monkeypatch.setattr(ai, "complete_json", lambda s, u, **k: site.get("correct", {}) if "You correct" in s else write(s, u, **k))

    def round_():
        with SessionLocal() as db:
            ap.run_job(db, db.get(Business, project))
            return [(t.status, t.detail, db.get(Post, t.detail["post_id"]), t.id) for t in db.query(AgentTask).filter_by(business_id=project, kind="gbp_post").order_by(AgentTask.id)]
    site["round"] = round_
    return site


def test_a_good_post_goes_out_by_itself(auto):
    for status, d, p, _ in auto["round"]():
        assert status == "scheduled" and d["auto"] and d["picture_check"]["seen"] and "fixed" not in d and p.image_url


def test_a_wrong_photo_is_replaced_and_the_post_then_goes_out(auto):
    auto["looks"] = [BAD, GOOD]
    first = auto["round"]()[0]
    assert first[0] == "scheduled" and first[1]["fixed"] == ["another photo"] and first[1]["photos_bad"][0].endswith("l1.jpg") and first[1]["photo_from"].endswith("l2.jpg")  # the same product's other photo


def test_a_long_heading_is_shortened_on_the_same_photo(auto):
    auto["title"], auto["correct"] = "Rent this very long heading about our lovely purple lehenga set", {"title": "Purple Lehenga on Rent"}
    status, d, p, _ = auto["round"]()[0]
    assert status == "scheduled" and p.title == "Purple Lehenga on Rent" and d["fixed"] == ["heading shortened"] and d["photo_from"].endswith("l1.jpg")


def test_a_correction_that_breaks_a_rule_is_not_used(auto):
    auto["title"], auto["correct"] = "Rent this very long heading about our lovely purple lehenga set", {"title": "Best Lehenga, 20% Discount"}
    status, d, p, _ = auto["round"]()[0]
    assert status == "pending" and p.title.startswith("Rent this very long") and "fixed" not in d and d["fix_tries"] == 2


def test_after_two_tries_it_waits_for_a_person(auto):
    auto["looks"] = [BAD]
    status, d, _, _ = auto["round"]()[0]
    assert status == "pending" and d["fix_tries"] == 2 and not d["picture_check"]["ok"] and "drawing_until" not in d
    assert auto["round"]()[0][1]["fix_tries"] == 2


def test_a_post_nobody_could_look_at_goes_out_the_next_day(auto):
    auto["looks"] = [ai.AiUnavailable("down")]
    assert {x[0] for x in auto["round"]()} == {"pending"}
    auto["looks"] = [GOOD]
    assert auto["round"]()[0][0] == "scheduled"


def test_what_a_person_touched_or_wrote_before_is_left_alone(auto, client, project):
    auto["looks"] = [ai.AiUnavailable("down")]
    tid = auto["round"]()[0][3]
    assert client.patch(f"/api/v1/businesses/{project}/autopilot/items/{tid}", json={"text": "My own words about the purple lehenga, kept exactly as I typed them here."}).status_code == 200
    auto["looks"] = [GOOD]
    rows = {x[3]: x for x in auto["round"]()}
    assert rows[tid][0] == "pending" and rows[tid][2].body.startswith("My own words")
    others = [x for i, x in rows.items() if i != tid]
    with SessionLocal() as db:
        b = db.get(Business, project)
        for t in db.query(AgentTask).filter_by(business_id=project, kind="gbp_post"):  # drafted before automatic posts were switched on
            assert not post_care.drafted_since(t, datetime.now(timezone.utc) + timedelta(days=1))
        assert all(x[0] == "scheduled" for x in others)


def test_taken_back_is_not_approved_again(auto, client, project):
    tid = auto["round"]()[0][3]
    assert client.post(f"/api/v1/businesses/{project}/autopilot/items/{tid}/unschedule").status_code == 200
    assert {x[3]: x[0] for x in auto["round"]()}[tid] == "pending"


def test_nothing_is_corrected_on_a_computer_without_a_public_address(auto, project, monkeypatch):
    monkeypatch.setattr(post_image_host, "_public_bases", lambda: [])
    with SessionLocal() as db:
        assert post_care.finish(db, db.get(Business, project)) == []


def test_a_text_is_written_again_only_when_it_really_contradicts_the_website(auto):
    auto["looks"] = [GOOD | {"contradicts": False, "wrong": "Nothing is wrong here."}]
    assert "fixed" not in auto["round"]()[0][1]
    better = "Rent a purple satin lehenga with an embroidered blouse in Pune, and book a trial visit at our studio."
    auto["looks"], auto["correct"] = [GOOD | {"contradicts": True, "wrong": "The text says silk, the website says satin."}, GOOD], {"title": "Purple Satin Lehenga on Rent", "body": better}
    with SessionLocal() as db:
        db.query(AgentTask).delete()
        db.query(Post).delete()
        db.commit()
    status, d, p, _ = auto["round"]()[0]
    assert status == "scheduled" and d["fixed"] == ["text corrected"] and p.body.startswith(better) and d["body"] == p.body
