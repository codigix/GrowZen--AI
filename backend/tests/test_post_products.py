"""Google posts about a real product of the website: its facts, its page behind the button, and the look at the finished picture before it is approved."""
import io

import pytest
from PIL import Image

from app.db import SessionLocal
from app.models import AgentTask, Business, Post
from app.services import ai, autopilot as ap, photo_requests, picture_check, post_image as pi, post_pictures, post_products as pp, preflight

from test_autopilot import project  # noqa: F401 - fixture

HOME = "https://rental.example"
GRID = """<main><div class="grid">
 <div class="card"><div><img src="/uploads/products/l1.jpg" alt="Purple Lehenga Set - 1"><img src="/uploads/products/l2.jpg" alt="Purple Lehenga Set - 2"></div>
   <div><span>Lehengas</span><a href="/product/purple-lehenga-set">Purple Lehenga Set</a><p>A satin lehenga with an embroidered blouse. Rental price ₹1,699 for three days.</p><a href="/cart">Add</a></div></div>
 <div class="card"><div><img src="/uploads/products/s1.jpg" alt="Maroon Suit Set - 1"></div><div><span>Men</span><a href="/product/maroon-suit-set">View</a><p>A maroon blazer.</p></div></div>
 <div class="card"><div><img src="/uploads/products/x.jpg" alt="Green Saree"></div><div><a href="https://other.example/product/green-saree">Green Saree</a></div></div>
</div></main>"""


def _jpg(w=700, h=1050):
    out = io.BytesIO()
    Image.new("RGB", (w, h), (120, 40, 90)).save(out, "JPEG")
    return out.getvalue()


def test_each_product_photo_gets_its_page_and_facts():
    got = photo_requests._cards(GRID, HOME + "/products", HOME)
    assert {k.rsplit("/", 1)[1]: v["page"] for k, v in got.items()} == {"l1.jpg": f"{HOME}/product/purple-lehenga-set", "l2.jpg": f"{HOME}/product/purple-lehenga-set", "s1.jpg": f"{HOME}/product/maroon-suit-set"}  # never another website's page
    assert "satin" in got[f"{HOME}/uploads/products/l1.jpg"]["about"] and "blazer" not in got[f"{HOME}/uploads/products/l1.jpg"]["about"]


@pytest.fixture()
def site(monkeypatch):
    seen = {"asked": [], "looked": 0, "look": {"shows": "a purple lehenga", "fits": True, "cut": "", "sharp": True, "readable": True, "wrong": ""}, "product": 1, "title": "Rent a Purple Lehenga Set"}
    cards = photo_requests._cards(GRID, HOME + "/products", HOME)
    photos = [{"url": u, "alt": alt, "width": 700, "height": 1050, **cards.get(u, {})} for u, alt in photo_requests._found(GRID, HOME + "/products")]

    def write(system, user, **_):
        seen["asked"].append((system, user))
        if "choose the photo" in system:
            return {"photo": 1}
        return {"posts": [{"title": seen["title"], "body": f"{n} words: rent a satin lehenga with an embroidered blouse in Pune and book a trial visit today.", "cta_type": "LEARN_MORE", "product": seen["product"]} for n in ("First", "Second")]}

    def look(system, user, image, kind, **_):
        seen["looked"] += 1
        if isinstance(seen["look"], Exception):
            raise seen["look"]
        return seen["look"]
    monkeypatch.setattr(ai, "is_configured", lambda: True)
    monkeypatch.setattr(ai, "complete_json", write)
    monkeypatch.setattr(ai, "complete_json_with_image", look)
    monkeypatch.setattr(photo_requests, "gallery", lambda b: photos)
    monkeypatch.setattr(photo_requests, "_read", lambda url: (_jpg(), 700, 1050))
    monkeypatch.setattr(pi, "logo_bytes", lambda b: None)
    monkeypatch.setattr(post_pictures, "available", lambda: True)
    monkeypatch.setattr(post_pictures, "draw", lambda b, p: _jpg(1200, 900))
    monkeypatch.setattr(post_pictures.ph, "_public_bases", lambda: ["https://app.example"])
    return seen


def _plan(bid):
    with SessionLocal() as db:
        b = db.get(Business, bid)
        b.website = HOME
        b.booking_url = None
        db.commit()
        assert ap.plan_posts(db, b)["made"] >= 2
        return [(t.id, t.detail, db.get(Post, t.detail["post_id"])) for t in db.query(AgentTask).filter_by(business_id=bid, kind="gbp_post").order_by(AgentTask.id)]


def test_a_post_is_about_one_product_and_its_button_opens_that_page(client, project, site):
    first, second = _plan(project)[:2]
    system, user = site["asked"][0]
    assert "at most 6 words" in system and "satin lehenga" in user and "1,699" not in user  # facts, but no price to copy
    assert first[1]["product"] == {"name": "Purple Lehenga Set", "page": f"{HOME}/product/purple-lehenga-set", "written": True}
    assert first[2].cta_url == f"{HOME}/product/purple-lehenga-set" and first[1]["photo_from"].endswith("/l1.jpg")
    assert not (second[1].get("product") or {}).get("written")  # one post for each product
    assert first[1]["picture_check"]["ok"] and site["looked"] >= 2
    item = next(x for x in client.get(f"/api/v1/businesses/{project}/autopilot").json()["inbox"] if x["id"] == first[0])
    assert item["product"] == "Purple Lehenga Set" and item["picture_check"]["ok"] and item["picture_check"]["seen"] and item["risk"] == "low"


def test_a_link_chosen_on_purpose_stays():
    b, product = Business(name="R", website=HOME), {"name": "L", "page": f"{HOME}/product/l"}
    assert pp.button(b, HOME + "/", product) == product["page"] == pp.button(b, None, product)
    for url in (f"{HOME}/book", "https://booking.example/", f"{HOME}/?ref=1"):
        assert pp.button(b, url, product) == url
    assert pp.button(b, f"{HOME}/product/old", product, {"page": f"{HOME}/product/old"}) == product["page"]
    assert pp.take([], 1) is None and pp.take([{"name": "x", "page": "y"}], "two") is None


def test_a_picture_with_a_reason_to_fix_is_never_approved_together(client, project, site):
    site["look"] = {"shows": "a man in a suit", "fits": False, "cut_off": True, "cut": "the head", "sharp": False, "readable": True, "wrong": ""}
    site["title"] = "Rent this very long heading about our lovely purple lehenga set"
    tid, detail, post = _plan(project)[0]
    reasons = " ".join(detail["picture_check"]["reasons"])
    assert all(x in reasons for x in ("11 words", "a man in a suit", "the head", "not sharp"))
    base = f"/api/v1/businesses/{project}/autopilot"
    assert client.post(f"{base}/approve-low-risk", json={"ids": [tid]}).json()["approved"] == []
    # A shorter heading on the same photo, looked at again.
    site["look"] = {"shows": "a lehenga", "fits": True, "cut": "", "sharp": True, "readable": True, "wrong": ""}
    assert client.patch(f"{base}/items/{tid}", json={"headline": "Rent a Purple Lehenga"}).json()["picture_check"]["ok"] is False  # the picture still shows the old one
    assert client.post(f"/api/v1/businesses/{project}/posts/{post.id}/picture", json={"website_url": detail["photo_from"]}).status_code == 200
    item = next(x for x in client.get(base).json()["inbox"] if x["id"] == tid)
    assert item["picture_check"]["ok"] and item["headline"] == "Rent a Purple Lehenga" and item["risk"] == "low"


def test_without_ai_eyes_the_page_says_so_and_a_changed_text_ends_a_pass(client, project, site):
    site["look"] = ai.AiUnavailable("no key")
    tid, detail, post = _plan(project)[0]
    assert detail["picture_check"]["ok"] and detail["picture_check"]["seen"] is False
    base = f"/api/v1/businesses/{project}/autopilot/items/{tid}"
    assert client.patch(base, json={"text": "A different text about the same lehenga, long enough to be used here."}).json()["picture_check"] is None
    site["look"] = {"shows": "a lehenga", "fits": True, "cut": "none", "sharp": True, "readable": True, "wrong": ""}
    assert client.post(f"{base}/check-picture").json()["picture_check"]["seen"] is True
    assert client.patch(base, json={"headline": " "}).status_code == 422


def test_a_price_is_compared_with_the_products_page(project, site, monkeypatch):
    monkeypatch.setattr(photo_requests, "_page", lambda url, website: ("<p>Rental price ₹1,699, deposit ₹2,000</p>", url))
    b, d = Business(name="R", website=HOME), {"product": {"name": "L", "page": f"{HOME}/product/purple-lehenga-set"}}
    say = lambda body: picture_check._measured(b, Post(title="Lehenga", body=body), d, _jpg(1200, 900), False)  # noqa: E731
    assert say("Rent it for Rs. 1699 only.") == [] and "Rs. 1499" in say("Rent it for ₹1,499.")[0][1]


def test_a_persons_choice_of_another_product_is_pointed_out(client, project, site):
    tid, detail, post = _plan(project)[0]
    suit = next(x["url"] for x in photo_requests.gallery(None) if x["url"].endswith("s1.jpg"))
    assert client.post(f"/api/v1/businesses/{project}/posts/{post.id}/picture", json={"website_url": suit}).status_code == 200
    with SessionLocal() as db:
        t = db.get(AgentTask, tid)
        assert "Maroon Suit Set" in " ".join(t.detail["picture_check"]["reasons"]) and db.get(Post, post.id).cta_url.endswith("purple-lehenga-set")
        assert preflight.Guard(db, db.get(Business, project)).risk(t) == ("high", "Its picture has something to fix first.")
