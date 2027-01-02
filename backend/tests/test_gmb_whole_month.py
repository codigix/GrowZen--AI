"""The posts of the whole coming month are written ahead, each about something else, and the calendar shows them."""
from datetime import datetime, timedelta, timezone

from app.models import AgentTask, Keyword, Post
from app.services import ai, autopilot as ap, gmb_month, localtime, photo_requests, post_pictures, post_plan, post_products
from tests.test_autopilot import link, project  # noqa: F401
from tests.test_gmb_engine import db  # noqa: F401


def _writer(monkeypatch, stop_after=99):
    asked = []

    def write(system, user, **k):
        if '"posts"' not in user:
            return {}
        asked.append(user)
        n = len(asked)
        return {"posts": [] if n > stop_after else [{"topic": "t", "title": f"Heading {n}-{i}", "body": f"{n}-{i} different words about our lehenga rental in Pune: book a trial today and see what we have.", "cta_type": "BOOK"} for i in range(3)]}
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    monkeypatch.setattr(ai, "profile_text", lambda b: "Rental Co rents designer lehengas in Pune")
    monkeypatch.setattr(ai, "complete_json", write)
    return asked


def _on(db, b, **more):
    for k in ("sherwani rental", "lehenga rental", "saree rental", "gown rental", "blouse rental"):
        db.add(Keyword(business_id=b.id, keyword=k, tracked=True))
    db.commit()
    ap.save_settings(db, b, {"enabled": True, "posts_per_week": 3, "post_days": ["mon", "wed", "fri"], "post_time": "10:00", "photos_per_week": 0, **more})


def _cards(db, b):
    return db.query(AgentTask).filter_by(business_id=b.id, kind="gbp_post").order_by(AgentTask.id).all()


def test_every_posting_day_of_the_month_gets_its_post(project, db, monkeypatch):
    b = link(db, project)
    asked = _writer(monkeypatch)
    _on(db, b)
    out = ap.plan_month(db, b)
    today, cards = localtime.today(b), _cards(db, b)
    days = {ap.parse_when(t.detail["publish_at"]).astimezone(localtime.tz_of(b)).date() for t in cards}
    due = {today + timedelta(days=i) for i in range(1, ap.AHEAD) if (today + timedelta(days=i)).weekday() in (0, 2, 4)}
    assert due <= days and len(days) == len(cards) == out["made"] and len(cards) <= ap.MAX_PENDING_POSTS
    assert all(t.status == "pending" for t in cards)  # written, never approved by the planning itself
    assert "Heading 1-0" not in asked[0] and "- Heading 1-0" in asked[1]  # each part knows the ones before
    topics = [t.detail["topic"] for t in cards]
    assert len(set(topics[:5])) == 5 and all(topics[i] != topics[i + 1] for i in range(len(topics) - 1))
    assert ap.plan_month(db, b)["made"] == 0  # the month is full: nothing more is written or paid for

    shown = gmb_month.build(db, b)
    ahead = [i for d in shown["days"] for i in d["items"] if i["type"] == "post"]
    assert not [i for i in ahead if i["state"] == "planned"] and all(i["name"].startswith("Heading") for i in ahead)


def test_a_part_that_brings_nothing_ends_the_round(project, db, monkeypatch):
    b = link(db, project)
    asked = _writer(monkeypatch, stop_after=1)
    _on(db, b)
    assert ap.plan_month(db, b)["made"] == 3 and len(asked) == 2


def test_the_topic_written_longest_ago_comes_back_first(project, db):
    b = link(db, project)
    _on(db, b)
    first = [x["topic"] for x in post_plan.briefs(db, b, 5, [], [])]
    again = [x["topic"] for x in post_plan.briefs(db, b, 5, [f"{t} heading and words" for t in reversed(first)], [])]  # the newest first
    assert len(set(first)) == 5 and again == first
    angles = {post_plan.briefs(db, b, 1, [], [], turn=n)[0]["angle"] for n in range(0, 25, 5)}
    assert len(angles) == 5  # five topics do not meet the same five angles for ever


def test_a_post_written_a_month_ahead_is_not_closed_on_its_first_late_day(project, db):
    b = link(db, project)
    _on(db, b)
    now = datetime.now(timezone.utc)
    for age, want in ((32, "pending"), (61, "rejected")):
        p = Post(business_id=b.id, title=f"Old {age}", body="words", status="draft", ai_generated=True)
        db.add(p)
        db.flush()
        t = AgentTask(business_id=b.id, agent="gbp", kind="gbp_post", title="x", status="pending", requires_approval=True, created_at=now - timedelta(days=age),
                      detail={"post_id": p.id, "source": "autopilot", "publish_at": (now - timedelta(hours=5)).isoformat()})
        db.add(t)
        db.commit()
        ap.tidy_waiting(db, b)
        assert t.status == want


def test_a_heading_is_not_printed_twice(project, db, monkeypatch):
    b = link(db, project)
    _on(db, b)
    n = iter(range(99))
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    monkeypatch.setattr(ai, "complete_json", lambda s, u, **k: {"posts": [{"title": "Lehenga on Rent", "other_title": f"Another Look {next(n)}", "body": f"{next(n)} different words about our lehenga rental in Pune: book a trial today."} for _ in range(3)]})
    ap.plan_posts(db, b)
    titles = [db.get(Post, t.detail["post_id"]).title for t in _cards(db, b)]
    assert len(titles) == 3 == len(set(titles)) and titles[0] == "Lehenga on Rent"


def test_every_product_has_its_turn_and_a_photo_rests_six_weeks(project, db, monkeypatch):
    b = link(db, project)
    b.website = "https://rental.example"
    db.commit()
    home = "https://rental.example/product/"
    photos = [{"url": f"{home}{x}-{i}.jpg", "alt": x, "page": home + x, "about": x} for x in ("red", "blue", "green") for i in range(2)]
    monkeypatch.setattr(photo_requests, "gallery", lambda b: photos)
    monkeypatch.setattr(photo_requests, "website_photo", lambda url: url.encode())
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    now = datetime.now(timezone.utc)

    def post(days, name=None, photo=None):
        p = Post(business_id=b.id, title="x", body="words", status="draft", ai_generated=True)
        db.add(p)
        db.flush()
        db.add(AgentTask(business_id=b.id, agent="gbp", kind="gbp_post", title="x", status="scheduled", detail={"post_id": p.id, "publish_at": (now + timedelta(days=days)).isoformat(), "photo_from": photo,
                         **({"product": {"name": name, "page": home + name, "written": True}} if name else {})}))
        db.commit()
        return p
    post(1, "red", f"{home}red-0.jpg")
    assert [(x["name"], x["shown"]) for x in post_products.offered(db, b)] == [("blue", 0), ("green", 0), ("red", 1)]
    assert "red (shown lately)" in post_products.lines(post_products.offered(db, b)) and "blue (shown lately)" not in post_products.lines(post_products.offered(db, b))
    post(3, "red", f"{home}red-1.jpg")
    assert [x["name"] for x in post_products.offered(db, b)] == ["blue", "green"]  # twice already: the others first
    assert post_pictures.pick_from_website(db, b, post(20, "red")) is None  # both its photos are in posts of these weeks
    assert post_pictures.pick_from_website(db, b, post(50, "red"))[1] == f"{home}red-0.jpg"
