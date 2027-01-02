"""Prices from the product's page, and festival offers from what the owner saved: never an invented or an outdated number."""
from datetime import timedelta

import pytest

from app.db import SessionLocal
from app.models import AgentTask, Business, Post
from app.services import agent, autopilot as ap, localtime, photo_requests, post_offers, post_products as pp

from test_post_care import auto  # noqa: F401 - fixture
from test_post_products import HOME, project, site  # noqa: F401 - fixtures

LEHENGA = f"{HOME}/product/purple-lehenga-set"


def _page(ld="1699", shown="₹1,699", word="Rental Price", stock="InStock", extra=""):
    return (f'<script type="application/ld+json">{{"@type":"Product","offers":{{"@type":"Offer","priceCurrency":"INR","price":{ld},"availability":"https://schema.org/{stock}"}}}}</script>'
            f"<h1>Lehenga</h1><p>{word}</p><b>{shown}</b><p>Security Deposit ₹2,000 (Refundable)</p>{extra}")


@pytest.fixture()
def page(monkeypatch):
    """The product page as it is now: text, or an error."""
    now = {"html": _page(), "status": 200}

    class Client:
        def __init__(self, *a): pass
        def __enter__(self): return self
        def __exit__(self, *a): return False

        def get(self, url):
            import httpx
            if isinstance(now["html"], Exception):
                raise now["html"]
            return httpx.Response(now["status"], text=now["html"], request=httpx.Request("GET", url))
    from app.services import net
    monkeypatch.setattr(net, "site_client", Client)
    return now


def test_a_price_counts_only_when_the_page_says_it_twice(page):
    assert pp.price(LEHENGA) == {"amount": 1699, "label": "Rent", "deposit": True}
    for html in (_page(shown="₹1,799"), _page(stock="OutOfStock"), _page(extra=_page(ld="999")), "<p>Rental Price ₹1,699</p>"):
        page["html"] = html
        assert pp.price(LEHENGA) is None
    page["html"] = _page(word="Price")
    assert pp.price(LEHENGA)["label"] == "Price"
    page["status"] = 404
    assert pp.price(LEHENGA) is None


def test_the_price_line():
    assert [pp.rupees(n) for n in (999, 1699, 125000, 10000000)] == ["₹999", "₹1,699", "₹1,25,000", "₹1,00,00,000"]
    x = {"amount": 1699, "label": "Rent", "deposit": True}
    body = pp.with_price("Try it on.\n\n#Lehenga #Pune", pp.price_line(x))
    assert body == "Try it on.\n\nRent: ₹1,699 (plus refundable deposit)\n\n#Lehenga #Pune" and pp.on_picture(body) == "Rent ₹1,699"
    assert pp.with_price(body, None) == "Try it on.\n\n#Lehenga #Pune" and pp.on_picture(pp.price_line(x, 1359)) == "Rent ₹1,359 (was ₹1,699)"


def _scheduled():
    with SessionLocal() as db:
        return [(t.id, t.status, t.detail, db.get(Post, t.detail["post_id"])) for t in db.query(AgentTask).filter_by(kind="gbp_post", business_id=max(i for (i,) in db.query(Business.id))).order_by(AgentTask.id)]


def test_a_post_with_the_websites_price_goes_out_by_itself_and_a_written_one_does_not(auto, page, client, project):
    tid, status, d, p = (auto["round"](), _scheduled())[1][0]
    assert status == "scheduled" and d["auto"] and "Rent: ₹1,699 (plus refundable deposit)" in p.body and d["price"]["amount"] == 1699
    url = f"/api/v1/businesses/{project}/autopilot/items/{tid}"
    client.post(f"{url}/unschedule")
    assert client.patch(url, json={"text": p.body.replace("1,699", "1,499")}).json()["risk"] == "high"


def test_switched_off_no_post_has_a_price(auto, page, client, project):
    assert client.put(f"/api/v1/businesses/{project}/autopilot/settings", json={"post_prices": False}).json()["post_prices"] is False
    assert all("₹" not in x[2].body and "price" not in x[1] for x in auto["round"]())


def _send(tid, monkeypatch):
    sent = []
    monkeypatch.setattr(ap, "_refuse", lambda db, t, b, why: (_ for _ in ()).throw(AssertionError(why)))
    monkeypatch.setattr(agent, "apply", lambda db, t, who="": sent.append(t.id) or t)
    with SessionLocal() as db:
        t = db.get(AgentTask, tid)
        ap._publish_one(db, t, t.detail, ap.datetime.now(ap.timezone.utc))
        db.commit()
    return sent


def test_a_price_that_changed_is_never_sent_and_is_corrected_by_itself(auto, page, monkeypatch):
    auto["round"]()
    tid = _scheduled()[0][0]
    page["html"] = OSError("down")
    with monkeypatch.context() as m:
        assert _send(tid, m) == [] and _scheduled()[0][1] == "scheduled" and _scheduled()[0][2]["retry_at"], _scheduled()[0]  # a little later again
    page["html"] = _page(ld="1899", shown="₹1,899")
    with monkeypatch.context() as m:
        assert _send(tid, m) == [] and _scheduled()[0][1] == "pending"
    before = _scheduled()[0][3].image_url
    auto["round"]()
    _, status, d, p = _scheduled()[0]
    assert status == "scheduled" and "Rent: ₹1,899" in p.body and "1,699" not in p.body and p.image_url != before and "price updated" in d["fixed"]
    with monkeypatch.context() as m:
        assert _send(tid, m) == [tid]


@pytest.fixture()
def offer(auto, page, client, project, monkeypatch):
    with SessionLocal() as db:
        today = localtime.today(db.get(Business, project))
    monkeypatch.setattr(photo_requests, "website_photo", photo_requests.website_photo)
    base = f"/api/v1/businesses/{project}/autopilot/offers"
    return lambda **x: client.post(base, json={"name": "Diwali", "percent": 20, "starts_on": str(today + timedelta(days=2)), "ends_on": str(today + timedelta(days=9)), "code": "DIWALI20", **x})


def test_a_saved_offer_writes_its_two_posts_with_the_right_numbers(offer):
    r = offer(pages=[LEHENGA])
    assert r.status_code == 201, r.text
    rows = _scheduled()
    assert [(x[1], x[2]["offer"]["part"]) for x in rows] == [("scheduled", "start"), ("scheduled", "end")]
    p = rows[0][3]
    assert p.post_type == "Offer" and p.title == "Diwali: 20% off on rent" and "Rent: ₹1,359 (was ₹1,699) (plus refundable deposit)" in p.body and "Use code DIWALI20" in p.body and p.cta_url == LEHENGA
    assert rows[0][2]["publish_at"][:10] != rows[1][2]["publish_at"][:10] and p.ends_on and p.coupon_code == "DIWALI20" and rows[0][2]["picture_check"]["ok"], rows[0][2]
    assert offer(pages=[LEHENGA]).status_code == 201 and len(_scheduled()) == 4  # another offer has its own; the first is not written again


def test_an_offer_that_is_taken_away_takes_its_posts_with_it(offer, client, project):
    oid = offer(pages=[LEHENGA]).json()["offers"][0]["id"]
    r = client.delete(f"/api/v1/businesses/{project}/autopilot/offers/{oid}")
    assert r.json() == {"offers": [], "sent": 0} and {x[1] for x in _scheduled()} == {"rejected"} and all(x[3].status == "draft" for x in _scheduled())
    assert client.delete(f"/api/v1/businesses/{project}/autopilot/offers/{oid}").status_code == 404


def test_what_cannot_be_an_offer(offer):
    assert [offer(**x).status_code for x in ({"percent": 0}, {"percent": None}, {"amount": 100}, {"ends_on": "2020-01-01"}, {"pages": [f"{HOME}/product/none"]}, {"name": " "})] == [422] * 6
    assert offer(percent=None, amount=5000, pages=[LEHENGA]).status_code == 201 and _scheduled() == []  # more than the price: no post is made of it


def test_a_far_offer_is_written_when_it_is_near(offer, project):
    far = lambda n: str(ap.datetime.now(ap.timezone.utc).date() + timedelta(days=n))  # noqa: E731
    assert offer(starts_on=far(40), ends_on=far(50)).json()["offers"][0]["posts"] == [] and _scheduled() == []
    with SessionLocal() as db:
        assert post_offers.write_due(db, db.get(Business, project)) == 0


def test_a_missing_price_is_asked_for_once_and_then_used(auto, page, client, project, monkeypatch):
    from app.models import Notification
    page["html"] = "<p>Ask us for the price</p>"
    auto["round"]()
    auto["round"]()

    def told(word):
        with SessionLocal() as db:
            return [n for n in db.query(Notification).filter_by(business_id=project) if word in n.title]
    assert len(told("Add the price of 2 products")) == 1 and told("Add the price")[0].link.endswith("open=prices") and len(told("Any festival offer")) == 1
    base = f"/api/v1/businesses/{project}/autopilot"
    assert client.put(f"{base}/product-price", json={"page": f"{HOME}/product/none", "amount": 5}).status_code == 422
    assert client.put(f"{base}/product-price", json={"page": LEHENGA, "amount": 1500, "label": "Rent"}).status_code == 200
    mine = next(x for x in client.get(f"{base}/products").json()["products"] if x["page"] == LEHENGA)
    assert (mine["price"], mine["typed"]) == (1500, True)
    with SessionLocal() as db:
        b = db.get(Business, project)
        assert pp.price_for(b, LEHENGA)["amount"] == 1500
        page["html"] = _page()
        assert pp.price_for(b, LEHENGA)["amount"] == 1699  # the website's own price comes first


def test_a_person_types_a_price_on_one_post(auto, page, client, project):
    page["html"] = "<p>No price</p>"
    auto["round"]()
    tid, _, _, p = _scheduled()[0]
    url = f"/api/v1/businesses/{project}/autopilot/items/{tid}"
    client.post(f"{url}/unschedule")
    r = client.patch(url, json={"price": 2500, "price_label": "Rent"}).json()
    assert "price" in r, r
    assert r["price"] == {"amount": 2500, "label": "Rent", "own": True} and "\n\nRent: ₹2,500" in r["text"] and r["risk"] == "low"
    assert client.post(f"/api/v1/businesses/{project}/posts/{p.id}/picture", json={"website_url": r["photo_from"]}).status_code == 200
    assert client.patch(url, json={"price": 0}).json()["price"] is None and "₹" not in client.patch(url, json={"price": 0}).json()["text"]


def test_an_offer_gets_another_photo_by_itself_but_never_other_words(offer, auto):
    from test_post_care import BAD, GOOD
    auto["looks"] = [BAD]
    offer(pages=[LEHENGA], ends_on=str(ap.datetime.now(ap.timezone.utc).date() + timedelta(days=4)))
    _, status, d, p = _scheduled()[0]
    assert status == "pending"
    auto["looks"] = [GOOD]
    auto["round"]()
    _, status, after, q = next(x for x in _scheduled() if x[2].get("offer"))
    assert status == "scheduled" and after["photo_from"] != d["photo_from"] and q.body == p.body and q.approved_by and not q.approved_by.startswith("auto"), after
