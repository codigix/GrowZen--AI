"""Missing photos: what is missing, the phone link that needs no sign-in, pictures from the business's own website, and the weekly reminder. Nothing reaches Google without approval."""
import base64
import io
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.db import SessionLocal
from app.main import app
from app.models import AgentTask, Business, Notification
from app.routers import photo_requests as routes
from app.services import autopilot as ap, failures, gmb_engine as engine, net, page_xray, photo_requests as pr
from test_autopilot import FakeGoogle, fake_google, link, png, project, readable_pictures  # noqa: F401 - fixtures


@pytest.fixture
def db():
    s = SessionLocal()
    yield s
    s.close()


@pytest.fixture
def biz(project, db):
    b = link(db, project)
    b.website = "https://rental.example"
    db.commit()
    return b


def _now():
    return datetime.now(timezone.utc)


def _bytes(w=600, h=600, colour=(20, 90, 200), kind="PNG", mode="RGB"):
    out = io.BytesIO()
    Image.new(mode, (w, h), colour).save(out, kind)
    return out.getvalue()


def _url(data, kind="image/png"):
    return f"data:{kind};base64," + base64.b64encode(data).decode()


def _statuses(db, b):
    return {t["key"]: t["status"] for t in pr.coverage(db, b)}


def _tasks(db, b):
    db.expire_all()
    return db.query(AgentTask).filter_by(business_id=b.id, kind="gbp_photo").order_by(AgentTask.id).all()


def _cover_all(db, b):
    b.gbp_status = {"live": {"media": [{"category": k} for k, _, _ in pr.TYPES], "synced_at": _now().isoformat()}}
    db.commit()


# ------------------------------------------------------------------------------------------------------------------- what is missing
def test_each_type_is_on_google_waiting_or_missing(db, biz):
    biz.gbp_status = {"live": {"media": [{"category": "EXTERIOR", "type": "PHOTO"}, {"category": "INTERIOR", "type": "VIDEO"}], "synced_at": (_now() - timedelta(days=2)).isoformat()}}
    biz.cover_photo, biz.logo = "https://lh3.example/c", None
    ap.add_photos(db, biz, [{"name": "dress", "data": png(), "category": "PRODUCT"}])
    for category, applied in (("AT_WORK", _now()), ("TEAMS", _now() - timedelta(days=30))):  # sent after the last read of Google, and long before it
        db.add(AgentTask(business_id=biz.id, agent="gbp", kind="gbp_photo", title="x", status="applied", applied_at=applied, detail={"category": category}))
    db.commit()
    assert _statuses(db, biz) == {"PROFILE": "missing", "COVER": "google", "EXTERIOR": "google", "INTERIOR": "missing", "PRODUCT": "waiting", "AT_WORK": "google", "TEAMS": "missing"}
    assert pr.missing(db, biz) == ["Logo", "Inside", "Team"]
    biz.logo = "https://lh3.example/l"
    assert _statuses(db, biz)["PROFILE"] == "google"


# ------------------------------------------------------------------------------------------------------------------- the link
def test_the_link_is_signed_ends_after_thirty_days_and_a_new_one_ends_the_old(db, biz, monkeypatch):
    token = pr.token_for(biz)
    assert pr.business_for(db, token).id == biz.id
    bid, last, mac = token.split("-")
    for bad in ("", "abc", f"{bid}-{last}", f"{token}-1", f"{bid}-{last}-{'0' * len(mac)}", f"{int(bid) + 1}-{last}-{mac}", f"{bid}-{int(last) + 1}-{mac}", f"999999999999-{last}-{mac}", f"{bid}-{last}-é"):
        assert pr.business_for(db, bad) is None, bad
    today = pr._today()
    monkeypatch.setattr(pr, "_today", lambda: today + pr.LINK_DAYS)
    assert pr.business_for(db, token) is not None
    monkeypatch.setattr(pr, "_today", lambda: today + pr.LINK_DAYS + 1)
    assert pr.business_for(db, token) is None
    monkeypatch.setattr(pr, "_today", lambda: today)
    pr.new_link(db, biz)
    db.commit()
    assert pr.business_for(db, token) is None and pr.business_for(db, pr.token_for(biz)).id == biz.id
    ap.save_settings(db, biz, {"enabled": True})  # saving other settings keeps the new link
    db.commit()
    assert pr.business_for(db, token) is None


def test_which_addresses_a_phone_can_open_from_anywhere():
    for url, yes in (("https://app.example.com/x", True), ("http://8.8.8.8:3100/x", True), ("http://localhost:3100/x", False), ("http://127.0.0.1:3100/x", False),
                     ("http://192.168.1.14:3100/x", False), ("http://10.0.0.5/x", False), ("http://my-pc:3100/x", False), ("http://shop.local/x", False)):
        assert pr.works_anywhere(url) is yes, url


# ------------------------------------------------------------------------------------------------------------------- the phone page: no sign-in
def test_the_phone_page_needs_no_sign_in_and_puts_photos_in_the_queue(db, biz):
    anon = TestClient(app)
    url = f"/api/v1/public/photos/{pr.token_for(biz)}"
    page = anon.get(url)
    assert page.status_code == 200, page.text
    assert set(page.json()) == {"name", "logo", "types", "room"} and page.json()["name"] == "Rental Co" and page.json()["room"] == ap.MAX_PENDING_PHOTOS
    assert anon.get(url + "0").status_code == 404 and anon.post(url + "0", json={"category": "EXTERIOR", "data": png()}).status_code == 404
    out = anon.post(url, json={"category": "exterior", "data": png()})
    assert out.status_code == 201, out.text
    assert {t["key"]: t["status"] for t in out.json()["types"]}["EXTERIOR"] == "waiting" and out.json()["room"] == ap.MAX_PENDING_PHOTOS - 1
    t = _tasks(db, biz)[0]
    assert t.status == "pending" and t.requires_approval and t.detail["via"] == "phone" and t.detail["category"] == "EXTERIOR" and t.detail["name"] == "Outside from phone"
    assert ap.publish_due(db) == 0 and FakeGoogle.calls == []  # nothing goes to Google by itself
    assert "already" in anon.post(url, json={"category": "EXTERIOR", "data": png()}).json()["detail"]
    assert anon.post(url, json={"category": "INTERIOR", "data": png(640, 480)}).status_code == 201
    assert db.query(Notification).filter_by(business_id=biz.id, title=pr.PHONE_TITLE).count() == 1  # one note, however many photos


def test_the_phone_page_takes_photos_only(db, biz):
    anon = TestClient(app)
    url = f"/api/v1/public/photos/{pr.token_for(biz)}"
    svg = _url(b"<svg xmlns='http://www.w3.org/2000/svg' width='900' height='900'><rect width='900' height='900'/></svg>", "image/svg+xml")
    pdf = _url(b"%PDF-1.4\n" + b"x" * 200, "application/pdf")
    for data, said in ((svg, "Only a photo"), (pdf, "Only a photo"), (_url(_bytes(kind="GIF")), "Only a photo"), (_url(b"hello " * 40), "Only a photo"), (png(100, 100), "too small")):
        r = anon.post(url, json={"category": "EXTERIOR", "data": data})
        assert r.status_code == 409 and said in r.json()["detail"], r.text
    assert anon.post(url, json={"category": "NOPE", "data": png()}).status_code == 409
    assert anon.post(url, json={"category": "EXTERIOR"}).status_code == 422
    assert _tasks(db, biz) == []


def test_the_phone_link_cannot_fill_the_queue_without_end(db, biz, monkeypatch):
    anon = TestClient(app)
    url = f"/api/v1/public/photos/{pr.token_for(biz)}"
    for i in range(ap.MAX_PENDING_PHOTOS):
        assert anon.post(url, json={"category": "ADDITIONAL", "data": png(400 + i, 300)}).status_code == 201
    full = anon.post(url, json={"category": "ADDITIONAL", "data": png(500, 301)})
    assert full.status_code == 409 and "can wait at once" in full.json()["detail"]
    monkeypatch.setattr(routes._uploads, "limit", 1)
    assert anon.post(url, json={"category": "ADDITIONAL", "data": png(500, 302)}).status_code == 429


def test_a_see_through_logo_is_saved_on_white(db, biz):
    img = Image.new("RGBA", (400, 400), (0, 0, 0, 0))
    img.paste((200, 0, 0, 255), (100, 100, 300, 300))
    out = io.BytesIO()
    img.save(out, "PNG")
    assert ap.add_photos(db, biz, [{"name": "logo.png", "data": _url(out.getvalue()), "category": "PROFILE"}])["added"]
    saved = Image.open(ap.photo_path(_tasks(db, biz)[0].detail["file"])).convert("RGB")
    assert min(saved.getpixel((5, 5))) > 240 and saved.getpixel((200, 200))[0] > 170 and saved.getpixel((200, 200))[1] < 40


# ------------------------------------------------------------------------------------------------------------------- pictures from the website
PAGE = """<html><head><meta property="og:image" content="/og.png"></head><body>
<img src="/a.png" alt="Red lehenga"><img src="/a.png"><img src="/copy-of-a.png"><img src="/small.png"><img src="/gone.png">
<img src="https://images.unsplash.com/photo-1.jpg"><img src="/_next/image?url=https%3A%2F%2Fimages.unsplash.com%2Fx&w=640">
<img src="/logo.svg"><img src="data:image/png;base64,AAAA"><img src="/spinner.gif">
<img src="/tiny-placeholder.png" data-src="/lazy.png">
<img srcset="/w_400,h_400/b.png 400w, /w_900,h_900/b.png 900w" src="/w_400,h_400/b.png">
<picture><source srcset="/p1.png 1x,/p2.png 2x"><img src="/p1.png"></picture></body></html>"""
FILES = {"/og.png": _bytes(colour=(1, 1, 1)), "/a.png": _bytes(colour=(2, 2, 2)), "/copy-of-a.png": _bytes(colour=(2, 2, 2)), "/small.png": _bytes(120, 120), "/lazy.png": _bytes(colour=(3, 3, 3)),
         "/w_900,h_900/b.png": _bytes(900, 900), "/p2.png": _bytes(colour=(4, 4, 4)), "/p1.png": _bytes(colour=(5, 5, 5))}


SHOP = """<img src="/vb-logo.png" alt="Shop"><img src="/step.png" alt="Illustration for one step"><img src="/b2.png" alt="Rental on Instagram"><img src="/og.png" alt="Banner"><img src="/a.png"><img src="/iconic.png" alt="Iconic lehenga"><img src="/products/dress.png" alt="Dress">
<a href="/">Home</a><a href="/products">Outfits</a><a href="/products?category=Gowns">Gowns</a><a href="/products/red-dress">One dress</a><a href="/gallery">Gallery</a>
<a href="/blog">Blog about products</a><a href="/about">About our work</a><a href="https://other.example/products">Elsewhere</a><a href="/shop">This page</a>"""
FILES["/products/dress.png"] = _bytes(colour=(6, 6, 6))
FILES |= {path: _bytes(colour=(n, n, n)) for n, path in enumerate(("/vb-logo.png", "/step.png", "/b2.png", "/iconic.png"), 7)}


@pytest.fixture
def website(monkeypatch):
    """rental.example, answered from memory: a catalogue page, a second page and a page that leads to another website."""
    asked: list[str] = []

    def handler(request):
        asked.append(str(request.url))
        path = request.url.path
        if request.url.host == "other.example":
            return httpx.Response(200, html="<img src='/a.png'>")
        if path == "/moved":
            return httpx.Response(302, headers={"location": "https://other.example/"})
        if path in ("/", ""):
            return httpx.Response(200, html=PAGE)
        if path == "/collections":
            return httpx.Response(200, html="<img src='/lazy.png'>")
        if path == "/shop":
            return httpx.Response(200, html=SHOP)
        return httpx.Response(200, content=FILES[path], headers={"content-type": "image/png"}) if path in FILES else httpx.Response(404)
    monkeypatch.setattr(net, "site_client", lambda timeout=15, user_agent=None: httpx.Client(transport=httpx.MockTransport(handler), follow_redirects=True))
    monkeypatch.setattr(page_xray, "find_chrome", lambda: None)
    return asked


def test_the_website_is_read_for_real_pictures_that_are_big_enough(db, biz, website):
    out = pr.website_pictures(db, biz)
    paths = [p["url"].replace("https://rental.example", "") for p in out["pictures"]]
    assert paths == ["/og.png", "/a.png", "/lazy.png", "/w_900,h_900/b.png", "/p2.png", "/p1.png"]  # once each, the biggest of a set, no drawings, no stock
    assert out["left_out"] == {"stock": 2, "small": 1, "unread": 1} and out["pictures"][1]["alt"] == "Red lehenga" and not any(p["added"] for p in out["pictures"])


def test_products_come_first_and_the_other_pages_worth_reading_are_offered(db, biz, website):
    out = pr.website_pictures(db, biz, "/shop")
    assert [p["url"].replace("https://rental.example", "") for p in out["pictures"]] == ["/products/dress.png", "/a.png", "/iconic.png", "/og.png", "/vb-logo.png", "/step.png", "/b2.png"]  # the product, then as the page shows them, the banner, then what is no photo
    assert [p["drawn"] for p in out["pictures"]] == [False, False, False, False, True, True, True]  # a logo, a drawing and a social page are kept aside
    assert out["pages"] == [{"path": "/products", "label": "Outfits"}, {"path": "/gallery", "label": "Gallery"}]


def test_only_pages_of_the_business_own_website_are_read(db, biz, website):
    assert [p["url"] for p in pr.website_pictures(db, biz, "/collections")["pictures"]] == ["https://rental.example/lazy.png"]
    assert pr.website_pictures(db, biz, "rental.example/collections")["page"] == "https://rental.example/collections"
    for page, said in (("https://other.example/", "not on this business"), ("//other.example/x", "not on this business"), ("/moved", "another website"), ("/nothing", "did not show a page")):
        with pytest.raises(ap.AutopilotError, match=said):
            pr.website_pictures(db, biz, page)
    biz.website = None
    with pytest.raises(ap.AutopilotError, match="no website"):
        pr.website_pictures(db, biz)


def test_chosen_website_pictures_wait_for_approval(db, biz, website):
    out = pr.add_from_website(db, biz, "product", [{"url": "https://rental.example/a.png", "name": "Red lehenga v2.0/new"}, {"url": "https://images.unsplash.com/z.jpg", "name": ""},
                                                   {"url": "https://rental.example/copy-of-a.png", "name": ""}, {"url": "https://rental.example/lazy.png", "name": ""}, {"url": "https://rental.example/gone.png", "name": ""}])
    assert len(out["added"]) == 2 and len(out["errors"]) == 3 and any("stock" in e for e in out["errors"]) and any("already" in e for e in out["errors"])
    first, second = _tasks(db, biz)
    assert first.status == "pending" and first.detail["category"] == "PRODUCT" and first.detail["via"] == "website" and first.detail["from_url"] == "https://rental.example/a.png"
    assert first.detail["name"] == "Red lehenga v2 0 new" and second.detail["name"] == "Products from website"
    assert {p["url"].rsplit("/", 1)[-1]: p["added"] for p in pr.website_pictures(db, biz)["pictures"]}["a.png"] is True
    assert ap.publish_due(db) == 0 and FakeGoogle.calls == []


# ------------------------------------------------------------------------------------------------------------------- the signed-in side
def test_the_owner_sees_the_link_and_can_end_it(client, db, biz):
    url = f"/api/v1/businesses/{biz.id}/photo-requests"
    d = client.get(url).json()
    assert d["link"].startswith("http://localhost:3100/add-photos/") and d["anywhere"] is False and d["days"] == 30 and d["website"] == "https://rental.example"
    assert d["link"] in d["message"] and "Missing now: Logo" in d["message"] and len(d["missing"]) == 7
    new = client.post(f"{url}/link").json()["link"]
    db.expire_all()  # the request saved it in a session of its own
    assert new != d["link"] and pr.business_for(db, d["link"].rsplit("/", 1)[-1]) is None
    assert client.post(f"{url}/website", json={"category": "PRODUCT", "pictures": [{"url": "https://rental.example/a.png"}] * 7}).status_code == 422
    assert TestClient(app).get(url).status_code == 401


# ------------------------------------------------------------------------------------------------------------------- the weekly reminder
@pytest.fixture
def mails(monkeypatch):
    out: list[tuple] = []
    monkeypatch.setattr(failures, "alerts_to", lambda db, b: "owner@example.in")
    monkeypatch.setattr(failures, "mail", lambda to, title, body, link, err="": out.append((to, title, body, link)) or True)
    return out


def _notes(db, b):
    return db.query(Notification).filter(Notification.business_id == b.id, Notification.title.like("%of photo missing%")).all()


def test_the_weekly_reminder_names_what_is_missing_once(db, biz, mails, monkeypatch):
    assert pr.remind(db, biz)["note"].endswith("You were told in the app.") and not mails  # this computer's address: a phone elsewhere could not open the link
    n = _notes(db, biz)[0]
    assert n.link == "/media-management?ask=1" and "Outside" in n.body
    assert pr.remind(db, biz)["note"].startswith("Missing:") and len(_notes(db, biz)) == 1  # "Run this step" again the same day
    n.created_at = _now() - timedelta(days=7)
    db.commit()
    monkeypatch.setattr(pr, "works_anywhere", lambda url: True)
    assert pr.remind(db, biz)["note"].endswith("by email.") and len(mails) == 1 and len(_notes(db, biz)) == 2
    assert mails[0][3].startswith("/add-photos/") and pr.business_for(db, mails[0][3].rsplit("/", 1)[-1]).id == biz.id


def test_no_reminder_when_nothing_is_missing_or_photos_are_off(db, biz, mails, monkeypatch):
    monkeypatch.setattr(pr, "works_anywhere", lambda url: True)
    _cover_all(db, biz)
    assert "Every type" in pr.remind(db, biz)["note"]
    biz.gbp_status, biz.cover_photo, biz.logo = {}, None, None
    ap.save_settings(db, biz, {"photos_per_week": 0})
    db.commit()
    assert "switched off" in pr.remind(db, biz)["note"] and not mails and not _notes(db, biz)
    ap.save_settings(db, biz, {"photos_per_week": 2, "approval_email": False})
    db.commit()
    assert pr.remind(db, biz)["note"].endswith("in the app.") and not mails and len(_notes(db, biz)) == 1


def test_the_automation_has_the_step_and_says_what_is_missing(client, db, biz, mails):
    ap.save_settings(db, biz, {"enabled": True})
    db.commit()
    assert engine.KEYS.index("drafts") < engine.KEYS.index("photos") < engine.KEYS.index("ask")
    assert engine.run(db, biz, only="photos", actor="owner")[0]["status"] == "ok"
    plan = client.get(f"/api/v1/businesses/{biz.id}/gmb-engine").json()
    step = next(s for s in plan["steps"] if s["key"] == "photos")
    assert step["status"] == "waiting" and step["note"].startswith("Missing: Logo") and step["every"] == "Every week"
    need = next(n for n in plan["needs"] if "missing photo" in n["title"])
    assert need["title"] == "Add 7 missing photos" and need["to"] == "/media-management?ask=1" and "Outside" in need["why"]
    _cover_all(db, biz)
    plan = client.get(f"/api/v1/businesses/{biz.id}/gmb-engine").json()
    assert next(s for s in plan["steps"] if s["key"] == "photos")["status"] == "ok" and not [n for n in plan["needs"] if "missing photo" in n["title"]]
    assert [n for n in plan["needs"] if n["title"] == "Upload real photos of the business"]  # every type is there, but nothing is queued


# ------------------------------------------------------------------------------------------------------------------- two servers, one database
def test_a_due_photo_whose_file_is_elsewhere_is_left_for_the_server_that_has_it(db, biz):
    ap.add_photos(db, biz, [{"name": "front", "data": png(), "category": "EXTERIOR"}])
    t = _tasks(db, biz)[0]
    ap.approve(db, biz, t, "owner")
    ap.photo_path(t.detail["file"]).unlink()
    t.detail = {**t.detail, "publish_at": (_now() - timedelta(minutes=1)).isoformat()}
    db.commit()
    assert ap.publish_due(db) == 0 and _tasks(db, biz)[0].status == "scheduled"
    t = _tasks(db, biz)[0]
    t.detail = {**t.detail, "publish_at": (_now() - ap.OTHER_SERVER - timedelta(minutes=1)).isoformat()}
    db.commit()
    ap.publish_due(db)
    t = _tasks(db, biz)[0]
    assert t.status == "failed" and "not on this server" in t.result["error"] and FakeGoogle.calls == []
