"""GMB reports: honest figures (same days compared, removed reviews left out), real searches, one text for the page, the files and the email."""
from datetime import date, datetime, timedelta, timezone

import pytest

from app.config import get_settings
from app.db import SessionLocal
from app.models import Business, InsightDay, Review
from app.routers import gbp_reports as g
from app.services import ai, gbp_report


def _project(client, **extra):
    r = client.post("/api/v1/businesses", json={"name": "Asha Rentals", "city": "Pune", "primary_category": "Clothing rental service", "services": [{"name": "Lehenga rental"}], **extra})
    assert r.status_code == 201, r.text
    bid = r.json()["id"]
    return bid, f"/api/v1/businesses/{bid}/gbp/reports"


def _fill(bid, first, last, calls=1):
    with SessionLocal() as db:
        db.query(InsightDay).filter(InsightDay.business_id == bid).delete()
        db.query(Review).filter(Review.business_id == bid).delete()
        d = first
        while d <= last:
            db.add(InsightDay(business_id=bid, day=d, calls=calls, directions=2, website_clicks=0, views_search=3, views_maps=2))
            d += timedelta(days=1)
        db.commit()


def test_a_finished_month_with_its_reviews_posts_and_searches(client):
    bid, url = _project(client)
    _fill(bid, date(2026, 1, 1), date(2026, 3, 31))
    with SessionLocal() as db:
        db.add_all([Review(business_id=bid, author="Priya", rating=5, body="Lovely lehenga", review_date=date(2026, 3, 5), reply_status="none"),
                    Review(business_id=bid, author="Gone", rating=1, review_date=date(2026, 3, 6), gone_at=datetime.now(timezone.utc))])
        db.get(Business, bid).gbp_status = {"live": {"synced_at": "2026-04-02T00:00:00+00:00", "posts": [{"created": "2026-03-10T10:00:00Z"}, {"created": "2026-02-10T10:00:00Z"}],
                                                     "search_keywords": [{"keyword": "lehenga on rent", "impressions": 40}, {"keyword": "car wash", "impressions": 90}]}}
        db.commit()
    d = client.get(f"{url}/overview", params={"month": "2026-03"}).json()
    r = d["report"]
    assert r["running"] is False and r["metrics"]["calls"] == {"now": 31, "before": 28} and r["dates"]["before_to"] == "28 February"
    assert r["reviews"]["new"] == 1 and r["reviews"]["total"] == 1 and r["posts"] == 1 and "1 post published" in r["done"]
    assert [s["keyword"] for s in r["searches"]] == ["lehenga on rent"]  # a search that is not about what it offers stays out of a client's report
    assert "31 people called" in r["words"] and "9 more than in February 2026" in r["words"] and r["words_by"] == "figures" and d["history"] == []
    assert client.get(f"{url}/overview").json()["report"]["month"] == "2026-03"  # the newest month with figures
    for bad in ("11-2026", "2999-01"):
        assert client.get(f"{url}/overview", params={"month": bad}).status_code == 422
    # the client's link has the same words, work and figures, and no change into the first month on record
    token = client.post(f"{url}/share").json()["path"].rsplit("/", 1)[1]
    p = client.get(f"/api/v1/public/client-report/{token}", params={"month": "2026-03"}).json()
    assert (p["plain_words"], p["done"], p["metrics"]) == (r["words"], r["done"], r["metrics"])
    assert {x["month"]: x["change"] is not None for x in p["months"]}["2026-01"] is False and p["months"][-1]["change"]["calls"] == 11
    # nothing before January is known, so January is not compared with an empty month
    jan = client.get(f"{url}/overview", params={"month": "2026-01"}).json()["report"]
    assert jan["compared"] is False and jan["metrics"]["calls"]["before"] is None


def test_a_running_month_is_compared_with_the_same_days(client):
    bid, url = _project(client)
    today = date.today()
    start = today.replace(day=1)
    before = (start - timedelta(days=1)).replace(day=1)
    _fill(bid, before, today)
    r = client.get(f"{url}/overview", params={"month": today.strftime("%Y-%m")}).json()["report"]
    days = min(today.day, (start - before).days)
    assert r["running"] is True and r["metrics"]["calls"] == {"now": today.day, "before": days}


def test_the_files_have_the_same_report(client):
    bid, url = _project(client)
    _fill(bid, date(2026, 2, 1), date(2026, 3, 31))
    client.put(f"{url}/words", json={"month": "2026-03", "text": "=A good month \U0001F600 लेहंगा"})
    pdf = client.get(f"{url}/file.pdf", params={"month": "2026-03"})
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF" and "Asha Rentals-2026-03.pdf" in pdf.headers["content-disposition"]
    text = client.get(f"{url}/file.csv", params={"month": "2026-03"}).content.decode("utf-8-sig")
    assert "Calls,31,28,+3" in text and "'=A good month" in text


def test_own_words_are_kept_flagged_when_the_figures_move_and_can_be_undone(client):
    bid, url = _project(client)
    _fill(bid, date(2026, 2, 1), date(2026, 3, 31))
    r = client.put(f"{url}/words", json={"month": "2026-03", "text": "My own note."}).json()
    assert (r["words"], r["words_by"], r["words_old"]) == ("My own note.", "person", False)
    _fill(bid, date(2026, 2, 1), date(2026, 3, 31), calls=2)
    assert client.get(f"{url}/overview", params={"month": "2026-03"}).json()["report"]["words_old"] is True
    assert client.get(f"{url}/overview", params={"month": "2026-02"}).json()["report"]["words_by"] == "figures"
    assert client.put(f"{url}/words", json={"month": "2026-03", "text": " "}).json()["words_by"] == "figures"


def test_the_ai_may_not_bring_its_own_numbers(client, monkeypatch):
    bid, url = _project(client)
    _fill(bid, date(2026, 2, 1), date(2026, 3, 31))
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    good = "Your Google profile did well in March 2026. 31 people called you and 62 asked for directions, which is a good sign for the shop."
    monkeypatch.setattr(ai, "complete", lambda *a, **k: good + " That is 500 customers.")
    assert client.post(f"{url}/words/ai", json={"month": "2026-03"}).status_code == 502
    monkeypatch.setattr(ai, "complete", lambda *a, **k: good)
    r = client.post(f"{url}/words/ai", json={"month": "2026-03"}).json()
    assert r["words"] == good and r["words_by"] == "ai"


def test_send_the_report_by_email(client, monkeypatch):
    bid, url = _project(client, contact_email="owner@asha.in")
    s = get_settings()
    monkeypatch.setattr(s, "smtp_host", "")
    assert client.post(f"{url}/send", json={}).status_code == 503  # email not set up
    monkeypatch.setattr(s, "smtp_host", "smtp.test")
    monkeypatch.setattr(s, "smtp_from", "reports@test.in")
    client.put(f"{url}/words", json={"month": "2026-10", "text": "October was calm."})
    sent = []
    monkeypatch.setattr(g, "send_email", lambda to, subject, body, attachments=None: sent.append((to, subject, body, [a[0] for a in attachments])) or True)
    assert client.post(f"{url}/send", json={"to": "not an email"}).status_code == 422
    r = client.post(f"{url}/send", json={"month": "2026-10"})  # no address given: the project's contact email
    assert r.status_code == 200 and r.json() == {"sent": True, "to": "owner@asha.in"}
    assert sent[-1] == ("owner@asha.in", "Asha Rentals: your Google profile report for October 2026", "October was calm.", ["Asha Rentals-2026-10.pdf"])
    h = client.get(f"{url}/overview").json()["history"]
    assert h and h[0]["to"] == "owner@asha.in" and h[0]["month"] == "2026-10" and h[0]["emailed"]
    monkeypatch.setattr(g, "send_email", lambda *a, **k: (_ for _ in ()).throw(OSError("connection refused")))
    assert client.post(f"{url}/send", json={}).status_code == 502


@pytest.mark.parametrize("n,text", [(1, "1 review"), (2, "2 reviews"), (0, "0 reviews")])
def test_counting_words(n, text):
    assert gbp_report._many(n, "review") == text


def test_reports_are_private(client):
    from test_security import login, user
    user("gr1@x.in", "editor")
    user("gr2@x.in", "editor")
    a, _ = login("gr1@x.in")
    o, _ = login("gr2@x.in")
    _, url = _project(a)
    assert a.get(f"{url}/overview").status_code == 200
    assert {o.get(f"{url}/{p}").status_code for p in ("overview", "file.pdf", "file.csv")} == {404}
    assert o.post(f"{url}/send", json={}).status_code == 404 and o.put(f"{url}/words", json={"month": "2026-03", "text": "x"}).status_code == 404
