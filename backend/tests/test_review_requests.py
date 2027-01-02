"""Asking customers for a Google review: the list of the day, one reminder, who has written, the rules for the words, and the emails (offline)."""
import smtplib
from datetime import datetime, timedelta, timezone
from urllib.parse import unquote

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.models import ActivityLog, Business, Notification, Review, ReviewCustomer as C, ReviewRequest
from app.services import autopilot as ap, gbp_report, gmb_engine as engine, localtime, review_requests as rr
from test_autopilot import link, project  # noqa: F401 - fixtures

LINK = "https://g.page/r/abc/review"


def _now():
    return datetime.now(timezone.utc)


@pytest.fixture
def db():
    s = SessionLocal()
    s.query(C).delete()  # the email sender reads every project: start with nobody waiting
    s.query(ReviewRequest).delete()
    s.commit()
    yield s
    s.rollback()
    s.close()


@pytest.fixture
def b(project, db):  # noqa: F811
    x = link(db, project)
    x.gbp_status, x.review_count = {"review_url": LINK}, 4
    ap.save_settings(db, x, {"enabled": True})
    db.commit()
    return x


@pytest.fixture
def url(b):
    return f"/api/v1/businesses/{b.id}/review-requests"


@pytest.fixture
def mail(monkeypatch):
    out = []
    monkeypatch.setattr(rr, "not_ready", lambda: None)
    monkeypatch.setattr(rr, "DAYTIME", (0, 24))
    monkeypatch.setattr(rr, "send_email", lambda to, subject, body, **kw: out.append((to, subject, body)) or True)
    return out


def day(b, back):
    return localtime.today(b) - timedelta(days=back)


def put(db, b, *people, actor="Asha"):
    """(name, last digits or email, days since the order or None)"""
    db.expire_all()  # what a request changed meanwhile
    return rr.add(db, b, [{"name": n, "phone": None if "@" in str(p) else f"98220{p:05d}", "email": p if "@" in str(p) else None, "served_on": None if back is None else day(b, back)} for n, p, back in people], actor)


def who(db, b, name):
    db.expire_all()
    return db.scalar(select(C).where(C.business_id == b.id, C.name == name))


def send(db):
    db.expire_all()
    return rr.send_due(db)


def review(db, b, author, back=0, rating=5, **kw):
    v = Review(business_id=b.id, external_id=f"{author}{back}{_now().timestamp()}", author=author, rating=rating, review_date=_now().date() - timedelta(days=back), reply_status="none", **kw)
    db.add(v)
    db.commit()
    return v


# ---- putting customers on the list
def test_a_pasted_list_is_shown_first_and_saved_only_with_consent(client, b, db, url):
    text = f"Name\tMobile\tReturn date\nPriya Kulkarni\t98220 11223\t{day(b, 1):%d/%m/%Y}\nRahul Patil\t+971 50 123 4567\t{day(b, 60):%d/%m/%Y}\nLand Line\t020 27123456\t"
    d = client.post(f"{url}/read", json={"text": text}).json()
    assert [(r["name"], r["campaign"], bool(r["why"])) for r in d["rows"]] == [("Priya Kulkarni", "order", False), ("Rahul Patil", "past", False), ("Land Line", "past", True)] and d["ready"] == 2
    people = [{k: r[k] for k in ("name", "phone", "email", "note", "served_on")} for r in d["rows"] if not r["why"]]
    assert client.post(f"{url}/customers", json={"people": people}).status_code == 422 and db.query(C).count() == 0
    r = client.post(f"{url}/customers", json={"people": people, "consent": True}).json()
    assert r["added"] == 2 and r["view"]["counts"]["waiting"] == 2 and who(db, b, "Rahul Patil").phone == "971501234567" and who(db, b, "Priya Kulkarni").consent_by
    again = client.post(f"{url}/read", json={"text": text}).json()
    assert again["ready"] == 0 and again["rows"][0]["why"] == "Already on the list"
    same = client.post(f"{url}/customers", json={"people": people, "consent": True}).json()
    assert same["added"] == 0 and len(same["skipped"]) == 2
    logged = str([a.detail for a in db.query(ActivityLog).filter_by(business_id=b.id)])
    assert "'added': 2" in logged and "'added': 0" not in logged and "Priya" not in logged and "11223" not in logged  # names and numbers stay in the list


def test_nobody_is_on_the_list_twice_and_a_later_order_counts(b, db):
    put(db, b, ("Priya", 11223, 40))
    out = put(db, b, ("Priya K", 11223, 1), ("Priya", 11223, 5), ("Asha", 11224, 2))
    assert out["added"] == 1 and [s["why"] for s in out["skipped"]] == ["Already on the list"] * 2
    p = who(db, b, "Priya")
    assert p.served_on == day(b, 1) and p.campaign == "order"


def test_someone_asked_long_ago_can_be_asked_again_after_a_new_order(b, db):
    put(db, b, ("Priya", 11223, 1))
    p = who(db, b, "Priya")
    rr.act(db, b, p, "asked", "Asha")
    assert put(db, b, ("Priya", 11223, 0))["skipped"][0]["why"].startswith("Asked on ")
    p.asked_at = _now() - timedelta(days=91)
    db.commit()
    assert put(db, b, ("Priya", 11223, 0))["added"] == 1 and db.query(C).count() == 1 and who(db, b, "Priya").status == "waiting"


# ---- whom to ask today
def test_a_few_a_day_fresh_orders_first(client, b, db, url):
    put(db, b, *[(f"Past {i}", i, 100 + i) for i in range(6)], ("Undated", 50, None), ("Tomorrow", 51, -1), ("Today", 52, 0), ("Yesterday", 53, 1), ("Last week", 54, 7))
    d = client.get(url).json()
    assert [(r["name"], r["campaign"]) for r in d["today"]] == [("Yesterday", "order"), ("Last week", "order"), ("Past 0", "past"), ("Past 1", "past"), ("Past 2", "past")] and d["pace"] == 5 and d["later"] == 6
    first = d["today"][0]
    assert first["wa"].startswith("https://wa.me/919822000053?text=Hi%20Yesterday%2C%20thank%20you%20for%20choosing%20Rental%20Co") and unquote(first["wa"]).endswith(LINK) and first["phone"] == "+91 98220 00053"
    b.review_count = 60
    db.commit()
    assert len(client.get(url).json()["today"]) == 9  # ten a day, and two have a turn that has not come
    client.put(f"{url}/settings", json={"days": 0})
    assert "Today" in [r["name"] for r in client.get(url).json()["today"]]


def test_asked_put_back_and_reminded_once(client, b, db, url):
    put(db, b, *[(f"Past {i}", i, 100 + i) for i in range(8)])
    cid = who(db, b, "Past 0").id
    d = client.post(f"{url}/customers/{cid}/asked").json()
    assert d["row"]["status"] == "asked" and len(d["view"]["today"]) == 4 and [x["name"] for x in d["view"]["done"]] == ["Past 0"]
    r = client.post(f"{url}/customers/{cid}/asked")
    assert r.status_code == 409 and r.json()["detail"].startswith("Past 0 was already asked by ")
    assert len(client.post(f"{url}/customers/{cid}/undo").json()["view"]["today"]) == 5
    client.post(f"{url}/customers/{cid}/asked")
    x = who(db, b, "Past 0")
    for back, due in ((2, False), (3, True), (13, True), (15, False)):
        x.asked_at = _now() - timedelta(days=back)
        db.commit()
        assert (("Past 0", "remind") in [(t["name"], t["kind"]) for t in client.get(url).json()["today"]]) is due, back
    x.asked_at = _now() - timedelta(days=4)
    db.commit()
    today = client.get(url).json()["today"]
    assert len(today) == 6 and "If you have already written" in next(t["text"] for t in today if t["kind"] == "remind")  # a reminder does not take the place of a new customer
    d = client.post(f"{url}/customers/{cid}/reminded").json()
    assert d["row"]["status"] == "reminded" and "Past 0" not in [t["name"] for t in d["view"]["today"]]
    x.reminded_at = _now() - timedelta(days=5)
    db.commit()
    assert "Past 0" not in [t["name"] for t in client.get(url).json()["today"]] and client.post(f"{url}/customers/{cid}/reminded").status_code == 409  # never a third message


def test_a_number_that_is_not_on_whatsapp(client, b, db, url):
    rr.add(db, b, [{"name": "Priya", "phone": "9822011223", "email": "priya@example.com"}, {"name": "Rahul", "phone": "9822011224"}], "Asha")
    p, r = who(db, b, "Priya"), who(db, b, "Rahul")
    assert client.post(f"{url}/customers/{p.id}/unreachable").json()["row"]["channel"] == "email"
    d = client.post(f"{url}/customers/{r.id}/unreachable").json()
    assert (d["row"]["status"], d["row"]["error"]) == ("failed", "Not on WhatsApp") and d["view"]["today"] == [] and d["view"]["counts"]["out"] == 1
    assert client.patch(f"{url}/customers/{r.id}", json={"phone": "020 27123456"}).json()["detail"] == "This is a landline: WhatsApp needs a mobile number."
    assert client.patch(f"{url}/customers/{r.id}", json={"phone": "9822011223"}).status_code == 422  # that is Priya's
    d = client.patch(f"{url}/customers/{r.id}", json={"phone": "98220 11225"}).json()
    assert d["row"]["status"] == "waiting" and [t["name"] for t in d["view"]["today"]] == ["Rahul"]


def test_who_does_not_want_messages_is_never_asked_again(client, b, db, url):
    put(db, b, ("Priya", 11223, 1), ("Rahul", 11224, 1))
    p = who(db, b, "Priya")
    assert "Priya" not in [t["name"] for t in client.post(f"{url}/customers/{p.id}/stop").json()["view"]["today"]]
    assert put(db, b, ("Priya", 11223, 0))["skipped"][0]["why"] == "Does not want messages"
    assert client.delete(f"{url}/customers/{p.id}").status_code == 409  # deleted, the next pasted list would bring them back
    assert client.post(f"{url}/customers/{p.id}/not_stop").json()["row"]["status"] == "waiting"
    rr.stop(db, who(db, b, "Priya"))  # the customer's own choice
    assert client.post(f"{url}/customers/{p.id}/not_stop").status_code == 409
    assert client.delete(f"{url}/customers/{who(db, b, 'Rahul').id}").json()["view"]["counts"]["all"] == 1


def test_only_the_projects_own_customers_can_be_reached(client, b, db, url):
    put(db, b, ("Priya", 11223, 1))
    other = client.post("/api/v1/businesses", json={"name": "Other Co", "city": "Pune"}).json()["id"]
    cid = who(db, b, "Priya").id
    assert client.post(f"/api/v1/businesses/{other}/review-requests/customers/{cid}/asked").status_code == 404 and client.get(f"/api/v1/businesses/{other}/review-requests/customers").json() == []
    assert client.post(f"{url}/customers/{cid}/anything").status_code == 422


# ---- the list
def test_the_list_is_filtered_searched_and_in_the_order_people_are_asked(client, b, db, url):
    put(db, b, ("Priya Kulkarni", 11223, 1), ("Rahul Patil", 11224, 90), ("Asha 100%", 11225, 30), ("Later", 11226, -2), ("Mail Only", "mail@example.com", 3))
    rr.act(db, b, who(db, b, "Rahul Patil"), "asked", "Asha")
    get = lambda q: [r["name"] for r in client.get(f"{url}/customers{q}").json()]  # noqa: E731
    assert get("?show=waiting") == ["Later", "Priya Kulkarni", "Mail Only", "Asha 100%"] and get("?show=asked") == ["Rahul Patil"] and len(get("")) == 5
    assert get("?q=kulk") == ["Priya Kulkarni"] and get("?q=98220 11225") == ["Asha 100%"] and get("?q=100%25") == ["Asha 100%"] and get("?q=MAIL@") == ["Mail Only"] and get("?limit=2&offset=4") != []
    by = {r["name"]: r for r in client.get(f"{url}/customers").json()}
    assert "wa" in by["Priya Kulkarni"] and not any("wa" in by[n] for n in ("Later", "Rahul Patil", "Mail Only"))  # nobody is asked before the order is finished, or twice


# ---- who has written
@pytest.mark.parametrize("a,b_,same", [("Priya Kulkarni", "priya kulkarni", True), ("Priya Kulkarni", "Priya K", True), ("Priya S Kulkarni", "Priya Kulkarni", True), ("Mrs. Priya Kulkarni", "Kulkarni Priya", True), ("Priya", "Priya", True),
                                       ("प्रिया कुलकर्णी", "प्रिया कुलकर्णी", True), ("Priya Kulkarni", "Priya Patil", False), ("Priya Kulkarni", "Priya", False), ("Priya", "Priya Patil", False), (None, "Priya", False), ("Dr.", "Dr.", False)])
def test_names_are_compared_carefully(a, b_, same):
    assert rr.same_name(a, b_) is same and rr.same_name(b_, a) is same


def test_a_review_with_the_customers_name_ends_the_asking(client, b, db, url):
    put(db, b, ("Priya Kulkarni", 11223, 5), ("Rahul Patil", 11224, 5), ("Sneha Rao", 11225, 5), ("Amit Shah", 11226, 5), ("Amit Shah", 11227, 5))
    for n in ("Priya Kulkarni", "Rahul Patil"):
        rr.act(db, b, who(db, b, n), "asked", "Asha")
    for x in db.query(C).filter(C.asked_at.is_not(None)):
        x.asked_at = _now() - timedelta(days=4)
    db.commit()
    review(db, b, "Rahul Patil", back=30)  # before he was asked: an older review, from somebody else or for another order
    review(db, b, "Sneha Rao", back=200)  # she wrote one before she could be asked
    review(db, b, "Amit Shah")  # two customers have this name
    v = review(db, b, "Priya K", rating=2)  # what they wrote does not matter
    d = client.get(url).json()
    assert who(db, b, "Priya Kulkarni").review_id == v.id and [t["name"] for t in d["today"] if t["kind"] == "remind"] == ["Rahul Patil"]
    assert who(db, b, "Sneha Rao").status == "reviewed" and [t["name"] for t in d["today"] if t["kind"] == "ask"] == ["Amit Shah", "Amit Shah"]
    p = who(db, b, "Priya Kulkarni")
    back = client.post(f"{url}/customers/{p.id}/not_wrote").json()  # it was another Priya K
    assert back["row"]["status"] == "asked" and client.get(url).json() and who(db, b, "Priya Kulkarni").status == "asked"
    assert client.post(f"{url}/customers/{p.id}/wrote").json()["row"]["status"] == "reviewed"


def test_the_results_count_only_those_who_were_asked(client, b, db, url):
    put(db, b, ("Priya Kulkarni", 11223, 2), ("Rahul Patil", 11224, 2), ("Sneha Rao", 11225, 90), ("Asha Rao", 11226, 90))
    for n in ("Priya Kulkarni", "Rahul Patil", "Sneha Rao"):
        rr.act(db, b, who(db, b, n), "asked", "Asha")
    review(db, b, "Priya Kulkarni")
    review(db, b, "Someone Else")
    review(db, b, "Asha Rao", back=60)
    review(db, b, "Removed One", gone_at=_now())
    d = client.get(url).json()
    r = d["results"]
    assert r["campaigns"] == [{"key": "order", "asked": 2, "wrote": 1}, {"key": "past", "asked": 1, "wrote": 0}] and (r["asked"], r["wrote"], r["others"]) == (3, 1, 1)
    assert (r["weeks"][-1]["asked"], r["weeks"][-1]["reviews"]) == (3, 2) and len(r["weeks"]) == 8 and sum(w["reviews"] for w in r["weeks"]) in (2, 3)
    assert d["counts"] == {"all": 4, "waiting": 0, "asked": 2, "reviewed": 2, "out": 0} and d["goal"]["now"] == 4 and d["goal"]["first"] == 20
    assert rr.asked_between(db, b, _now() - timedelta(days=5), _now()) == 3 and rr.asked_between(db, b, _now() - timedelta(days=5), _now() - timedelta(days=4)) == 0
    assert "3 customers asked for a review" in gbp_report.build(db, b, f"{_now():%Y-%m}")["done"]


# ---- the words
@pytest.mark.parametrize("text,why", [("Hi {name}, please review us", "Keep {link}"), ("Get 10% off your next rental for a review: {link}", "reward for a review. Take out “10% off”"), ("Win a gift! {link}", "reward"), ("₹100 cashback for a review {link}", "reward"),
                                      ("Please give us 5 stars {link}", "good reviews only"), ("Please leave us a five-star review {link}", "good reviews only"), ("If you were happy, review us: {link}", "good reviews only"),
                                      ("Please leave a positive review {link}", "good reviews only"), ("Please mention Rahul in your review {link}", "what to write"), ("रिव्यू पर छूट पाएं {link}", "reward")])
def test_a_message_google_does_not_allow_is_refused(client, b, url, text, why):
    r = client.put(f"{url}/settings", json={"text": text})
    assert r.status_code == 422 and why in r.json()["detail"]


def test_the_ready_messages_keep_the_rules_and_follow_the_language(client, b, db, url):
    assert all(rr.wrong(t) is None for pair in rr.TEXTS.values() for t in pair) and rr.wrong("Feel free to tell us what you think: {link}") is None
    ap.save_settings(db, b, {"language": "Marathi"})
    db.commit()
    assert client.get(url).json()["text"] == rr.TEXTS["Marathi"][0]
    d = client.put(f"{url}/settings", json={"text": "Hello {name}, how was it? {link}", "days": 3}).json()
    assert d["text"].startswith("Hello") and d["own_text"] and d["days"] == 3 and d["again"] == rr.TEXTS["Marathi"][1]
    assert not client.put(f"{url}/settings", json={"text": ""}).json()["own_text"]  # an empty one goes back to the ready message
    assert not client.put(f"{url}/settings", json={"text": rr.TEXTS["Marathi"][0], "again": rr.TEXTS["Marathi"][1]}).json()["own_text"]  # and so does the ready one saved again
    assert client.put(f"{url}/settings", json={"text": rr.TEXTS["Hindi"][0]}).json()["text"] == rr.TEXTS["Hindi"][0]  # one in another language is kept
    client.put(f"{url}/settings", json={"text": ""})
    b.name = "Codigix Infotech Pvt. Ltd."
    assert rr.fill(b, "Thank you for choosing {business}. More: {link}", None) == f"Thank you for choosing Codigix Infotech Pvt. Ltd. More: {LINK}"
    assert rr.fill(b, rr.TEXTS["English"][0], None).startswith("Hi, thank you for choosing")


def test_switched_off_nobody_is_asked_and_the_settings_of_the_automation_stay(client, b, db, url, mail):
    put(db, b, ("Priya", 11223, 1), ("Mail", "mail@example.com", 1))
    before = ap.settings(db.get(Business, b.id))
    d = client.put(f"{url}/settings", json={"on": False}).json()
    assert d["today"] == [] and not d["on"] and send(db) == 0 and mail == []
    db.expire_all()
    assert ap.settings(db.get(Business, b.id)) == before and db.get(Business, b.id).track_config["review_ask"] == {"on": False}
    assert len(client.put(f"{url}/settings", json={"on": True}).json()["today"]) == 1


# ---- telling the owner, and the step of the daily run
def test_the_owner_is_told_once_a_day_whom_to_ask(b, db):
    mine = lambda: db.query(Notification).filter_by(business_id=b.id, kind="review_ask").order_by(Notification.id).all()  # noqa: E731
    with pytest.raises(rr.NotReady, match="Add your customers"):
        rr.daily(db, b)
    assert len(mine()) == 1 and mine()[0].title.startswith("Add your customers") and mine()[0].link == rr.LINK
    put(db, b, ("Priya", 11223, 1), ("Rahul", 11224, 1))
    mine()[0].created_at = _now() - timedelta(days=1, hours=1)
    db.commit()
    for _ in range(2):
        with pytest.raises(rr.NotReady, match="2 customers to ask today"):
            rr.daily(db, b)
    assert len(mine()) == 1 and mine()[0].title.startswith("2 customers to ask for a review today")  # the unread one was brought up to date
    mine()[0].read, mine()[0].created_at = True, _now() - timedelta(days=1, hours=1)
    db.commit()
    with pytest.raises(rr.NotReady):
        rr.daily(db, b)
    assert len(mine()) == 2
    for n in ("Priya", "Rahul"):
        rr.act(db, b, who(db, b, n), "asked", "Asha")
    assert rr.daily(db, b)["note"] == "Nobody to ask today. 2 asked so far."
    for x in db.query(C):
        x.consent_at = _now() - timedelta(days=8)  # a week without a new customer
    db.commit()
    with pytest.raises(rr.NotReady, match="Add your latest customers"):
        rr.daily(db, b)


def test_an_empty_list_is_mentioned_once_a_week(b, db):
    mine = lambda: db.query(Notification).filter_by(business_id=b.id, kind="review_ask").count()  # noqa: E731
    for back in (0, 2, 6, 8):
        for n in db.query(Notification).filter_by(business_id=b.id, kind="review_ask"):
            n.read, n.created_at = True, _now() - timedelta(days=back)
        db.commit()
        with pytest.raises(rr.NotReady):
            rr.daily(db, b)
    assert mine() == 2


def test_the_step_the_needs_and_the_strategy_say_the_same(client, b, db):
    base = f"/api/v1/businesses/{b.id}/gmb-engine"
    step = lambda: next(s for s in client.get(base).json()["steps"] if s["key"] == "ask")  # noqa: E731
    need = lambda: [n["title"] for n in client.get(base).json()["needs"] if n["to"] == "?tab=reviews"]  # noqa: E731
    lever = lambda: next(m for m in client.get(f"{base}/strategy").json()["moves"] if m["key"] == "reviews")["you"]  # noqa: E731
    assert step()["status"] == "waiting" and need() == ["Add your customers, so every one of them is asked for a review"] == [lever()["text"]]
    put(db, b, ("Priya", 11223, 1))
    assert step()["note"] == "1 customer to ask today." and need() == ["1 customer to ask for a review today"] == [lever()["text"]] and lever()["do"] == "Ask"
    assert engine.run(db, b, "ask")[0]["status"] == "waiting"
    assert client.get(f"/api/v1/businesses/{b.id}/autopilot").json()["counts"]["ask"] == 1
    client.put(f"/api/v1/businesses/{b.id}/review-requests/settings", json={"on": False})
    assert step()["note"] == "Review requests are switched off." and need() == ["Switch the review requests on"]


def test_nobody_is_asked_while_there_is_no_link_to_send(client, b, db, url):
    b.gbp_status, b.place_id = {}, None
    db.commit()
    put(db, b, ("Priya", 11223, 1))
    assert client.get(url).json()["problem"].startswith("Google has given no review link") and rr.todo(db, b) is None and rr.state(db, b)["status"] == "waiting"
    b.place_id = "ChIJ123"
    db.commit()
    assert client.get(url).json()["problem"] is None and rr.todo(db, b)["n"] == 1


# ---- the emails
def _age(db, days):
    for r in db.query(C).filter(C.asked_at.is_not(None)):
        r.asked_at = _now() - timedelta(days=days)
    db.commit()


def test_only_someone_without_whatsapp_is_emailed_once_and_reminded_once(client, b, db, mail):
    rr.add(db, b, [{"name": "Priya", "phone": "9822011223", "email": "priya@example.com"}, {"name": "Rahul", "email": "RAHUL@example.com"}, {"name": "X", "email": "not-an-email"}], "Asha")
    assert send(db) == 1 and mail[0][0] == "rahul@example.com" and LINK in mail[0][2] and "/public/review/stop/c" in mail[0][2]
    assert send(db) == 0
    assert client.post(f"/api/v1/businesses/{b.id}/review-requests/customers/{who(db, b, 'Rahul').id}/undo").json()["detail"] == "An email cannot be taken back."
    _age(db, 4)
    assert send(db) == 1 and mail[1][1].startswith("Reminder")
    _age(db, 5)
    assert send(db) == 0 and len(mail) == 2


def test_the_emails_go_out_a_few_a_day_and_one_business_does_not_hold_up_another(client, b, db, mail):
    other = db.get(Business, client.post("/api/v1/businesses", json={"name": "Other Co", "city": "Pune"}).json()["id"])
    other.gbp_status = {"review_url": LINK}
    db.commit()
    put(db, b, *[(f"A{i}", f"a{i}@example.com", None) for i in range(12)])
    put(db, other, ("Other", "other@example.com", None))
    assert send(db) == rr.PACE + 1 and any(to == "other@example.com" for to, _, _ in mail)
    assert send(db) == 0  # the rest waits for tomorrow
    _age(db, 1)
    b.review_count = 60
    db.commit()
    assert send(db) == 12 - rr.PACE  # ten a day once the profile is known
    assert len({to for to, _, _ in mail}) == len(mail) == 13


def test_a_mail_server_that_is_down_loses_nobody_and_a_wrong_address_is_put_aside(b, db, mail, monkeypatch):
    put(db, b, ("A", "a@example.com", 1), ("B", "b@example.com", 2))
    monkeypatch.setattr(rr, "send_email", lambda *a, **k: (_ for _ in ()).throw(OSError("connection refused")))
    assert send(db) == 0 and {x.status for x in db.query(C)} == {"waiting"}
    monkeypatch.setattr(rr, "send_email", lambda to, *a, **k: (_ for _ in ()).throw(smtplib.SMTPRecipientsRefused({to: (550, b"no")})) if to.startswith("a") else True)
    assert send(db) == 1 and (who(db, b, "A").status, who(db, b, "B").status) == ("failed", "asked")


def test_no_email_goes_out_at_night_or_from_a_private_server(b, db, mail, monkeypatch):
    put(db, b, ("A", "a@example.com", 1))
    monkeypatch.setattr(rr, "DAYTIME", (0, 0))
    assert send(db) == 0
    monkeypatch.undo()
    assert rr.not_ready() and send(db) == 0 and rr.view(db, b)["email"]["problem"]


def test_opening_the_stop_link_changes_nothing_but_pressing_it_stops_for_good(client, b, db, mail):
    put(db, b, ("Meera", "meera@example.com", 1))
    send(db)
    path = mail[0][2].split("To stop these emails: ")[1].strip()
    path = path[path.index("/api/"):]
    assert client.get(path).status_code == 200 and who(db, b, "Meera").status == "asked"
    assert client.post(path).status_code == 200 and who(db, b, "Meera").stopped_by == "customer"
    _age(db, 4)
    assert send(db) == 0 and len(mail) == 1 and put(db, b, ("Meera", "meera@example.com", 0))["skipped"][0]["why"] == "Does not want messages"
    assert client.post(path[:-2] + "zz").status_code == 404


def test_requests_from_before_the_list_move_over_with_what_was_done(client, b, db, mail):
    db.add_all([ReviewRequest(business_id=b.id, email="new@example.com", name="New", status="queued"), ReviewRequest(business_id=b.id, email="sent@example.com", name="Sent", status="sent", sent_at=_now() - timedelta(days=1)),
                ReviewRequest(business_id=b.id, email="no@example.com", status="opted_out")])
    db.commit()
    assert send(db) == 1 and mail[0][0] == "new@example.com"
    assert {(x.email, x.status) for x in db.query(C)} == {("new@example.com", "asked"), ("sent@example.com", "asked"), ("no@example.com", "stopped")}
    assert send(db) == 0 and db.query(C).count() == 3 and {r.status for r in db.query(ReviewRequest)} == {"moved"}
    old = db.query(ReviewRequest).filter_by(email="sent@example.com").one()
    token = f"{old.id}-{rr._mac(f'review-stop:{old.id}')}"  # the link in an email that went out before
    assert client.post(f"/api/v1/public/review/stop/{token}").status_code == 200 and who(db, b, "Sent").status == "stopped"
