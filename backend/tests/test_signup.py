"""Public sign-up, its limits, and finishing a Google connection while signed in."""
import re
import secrets
from urllib.parse import parse_qs, urlparse

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.config import get_settings
from app.db import SessionLocal
from app.main import app
from app.models import AppUser, Business, BusinessManager, GoogleConnection
from app.services import gbp

API = "/api/v1"


@pytest.fixture(autouse=True)
def _remove_accounts():
    """Other tests expect to make the first account themselves, so none made here is left behind."""
    with SessionLocal() as db:
        before = {i for (i,) in db.query(AppUser.id)}
    yield
    with SessionLocal() as db:
        made = [str(i) for (i,) in db.query(AppUser.id).filter(AppUser.id.notin_(before))]
        for b in db.query(Business).filter(Business.owner_id.in_(made)):
            db.delete(b)  # the database hands a removed account's number out again: its business must not go to the next one
        db.query(AppUser).filter(AppUser.id.notin_(before)).delete(synchronize_session=False)
        db.commit()


@pytest.fixture
def mail(monkeypatch):
    s = get_settings()
    for k, v in {"smtp_host": "smtp.example", "smtp_from": "app@example.in", "token_encryption_key": Fernet.generate_key().decode(), "google_client_id": "cid", "google_client_secret": "sec"}.items():
        monkeypatch.setattr(s, k, v)
    sent = []
    monkeypatch.setattr("app.services.notify.send_email", lambda **kw: sent.append(kw) or True)
    return sent


def unique():
    return f"u{secrets.token_hex(5)}@example.in"


def signup(c, mail, email, password="a-long-passphrase-9"):
    r = c.post(f"{API}/auth/signup", json={"name": "New Owner", "email": email, "password": password})
    assert r.status_code == 200, r.text
    return r


def token_of(message):
    return parse_qs(urlparse(re.search(r"https?://\S+verify=\S+", message["body"]).group(0)).query)["verify"][0]


def account(c, mail, email=None):
    email = email or unique()
    signup(c, mail, email)
    r = c.post(f"{API}/auth/signup/verify", json={"token": token_of(mail[-1])})
    assert r.status_code == 200, r.text
    return r.json()


def users(email):
    with SessionLocal() as db:
        return db.query(AppUser).filter(AppUser.email == email).all()


def test_no_account_exists_until_the_emailed_link_is_opened(client, mail):
    c = TestClient(app)
    email = unique()
    signup(c, mail, email)
    assert users(email) == [] and c.get(f"{API}/me").status_code == 401
    token = token_of(mail[-1])
    assert c.post(f"{API}/auth/signup/verify", json={"token": token}).status_code == 200
    me = c.get(f"{API}/me").json()
    assert me["role"] == "manager" and me["self_signup"] is True and me["is_admin"] is False
    assert TestClient(app).post(f"{API}/auth/signup/verify", json={"token": token}).status_code == 409  # the link never opens the account again


def team_account():
    email = unique()
    with SessionLocal() as db:
        db.add(AppUser(email=email, name="Team Member", password_hash="!x", role="manager", active=True))
        db.commit()
    return email


def test_the_answer_does_not_tell_whether_an_account_exists(client, mail):
    c = TestClient(app)
    fresh = signup(c, mail, unique()).json()
    taken = signup(c, mail, team_account()).json()
    assert fresh == taken and "already have" in mail[-1]["subject"] and "verify=" not in mail[-1]["body"]


def test_weak_password_forged_link_and_missing_email_setup_are_refused(client, mail, monkeypatch):
    c = TestClient(app)
    assert c.post(f"{API}/auth/signup", json={"name": "A B", "email": "x@example.in", "password": "password123"}).status_code == 400
    assert c.post(f"{API}/auth/signup/verify", json={"token": "not-a-real-token"}).status_code == 400
    monkeypatch.setattr(get_settings(), "smtp_host", "")
    assert c.post(f"{API}/auth/signup", json={"name": "A B", "email": "x@example.in", "password": "a-long-passphrase-9"}).status_code == 503


def test_one_business_and_no_platform_pages(client, mail, monkeypatch):
    monkeypatch.setattr("app.services.site_onboarding.autodetect_enabled", lambda: False)
    c = TestClient(app)
    account(c, mail)
    body = {"name": "Sharma Dental", "primary_category": "Dentist", "city": "Pune", "country": "IN"}
    assert c.post(f"{API}/businesses", json=body).status_code == 201
    r = c.post(f"{API}/businesses", json=body | {"name": "Second Shop"})
    assert r.status_code == 403 and "one business" in r.json()["detail"]
    assert c.get(f"{API}/apify/usage").status_code == 403
    assert c.post(f"{API}/intake/emails", json={"from_addr": "a@b.in", "subject": "s", "body": "b"}).status_code == 403
    assert c.put(f"{API}/playbook", json={"tone": "Mine"}).status_code == 403
    assert client.post(f"{API}/businesses", json=body | {"name": "Admin Shop"}).status_code == 201  # team accounts are not limited


def test_daily_use_is_capped(client, mail, monkeypatch):
    monkeypatch.setattr(get_settings(), "signup_daily_writes", 2)
    c = TestClient(app)
    account(c, mail)
    codes = [c.put(f"{API}/playbook", json={}).status_code for _ in range(3)]
    assert codes == [403, 403, 429]  # the count is taken before the page's own checks


def test_the_profile_picked_on_google_joins_the_one_business(client, mail):
    c = TestClient(app)
    uid = str(account(c, mail)["id"])
    with SessionLocal() as db:
        db.add(Business(name="Sharma Dental", source="manual", owner_id=uid))
        db.commit()
        found = gbp.matching_project(db, {"name": "Dr Sharma's Smile Studio", "gbp_location": "locations/9"}, uid)
        assert found is not None and found.name == "Sharma Dental"


def _google(monkeypatch, email):
    class R:
        status_code = 200

        def __init__(self, data):
            self.data = data

        def json(self):
            return self.data

    monkeypatch.setattr("app.routers.signup.httpx.post", lambda *a, **k: R({"access_token": "t"}))
    monkeypatch.setattr("app.routers.signup.httpx.get", lambda *a, **k: R({"email": email, "email_verified": True, "name": "G Person"}))


def _google_pending(c):
    url = c.get(f"{API}/auth/signup/google/start").json()["url"]
    state = parse_qs(urlparse(url).query)["state"][0]
    back = c.get(f"{API}/connections/google/callback", params={"code": "abc", "state": state}, follow_redirects=False).headers["location"]
    return parse_qs(urlparse(back).query)["google"][0]


def test_google_signup_works_only_in_the_browser_that_started_it(client, mail, monkeypatch):
    _google(monkeypatch, unique())
    c = TestClient(app)
    pending = _google_pending(c)
    assert TestClient(app).post(f"{API}/auth/signup/google/complete", json={"pending": pending}).status_code == 400
    r = c.post(f"{API}/auth/signup/google/complete", json={"pending": pending})
    assert r.status_code == 200 and r.json()["self_signup"] is True
    assert c.get(f"{API}/me").status_code == 200


def test_google_signup_never_opens_a_team_account(client, mail, monkeypatch):
    _google(monkeypatch, team_account())
    c = TestClient(app)
    r = c.post(f"{API}/auth/signup/google/complete", json={"pending": _google_pending(c)})
    assert r.status_code == 409 and c.get(f"{API}/me").status_code == 401


def test_a_google_connection_is_stored_only_for_the_person_who_started_it(client, mail, monkeypatch):
    calls = []

    def exchange(db, code, actor):
        calls.append(actor)
        raise gbp.GbpError("stop here")

    monkeypatch.setattr(gbp, "exchange_code", exchange)
    victim = TestClient(app)
    account(victim, mail)
    attacker_url = client.get(f"{API}/connections/google/start?account=other").json()["url"]
    state = parse_qs(urlparse(attacker_url).query)["state"][0]
    back = victim.get(f"{API}/connections/google/callback", params={"code": "abc", "state": state}, follow_redirects=False).headers["location"]
    pending = parse_qs(urlparse(back).query)["pending"][0]
    assert calls == []  # the redirect alone stores nothing
    assert victim.post(f"{API}/connections/google/complete", json={"pending": pending}).status_code == 403 and calls == []
    assert TestClient(app).post(f"{API}/connections/google/complete", json={"pending": pending}).status_code == 401
    assert client.post(f"{API}/connections/google/complete", json={"pending": pending}).status_code == 400 and len(calls) == 1  # the starter gets as far as Google


def test_a_password_reset_link_opens_the_reset_screen(client, mail):
    TestClient(app).post(f"{API}/auth/forgot-password", json={"email": team_account()})
    assert "/reset-password?reset_token=" in mail[-1]["body"]


def test_a_picked_google_profile_attaches_to_the_business_it_was_picked_for(client, mail):
    with SessionLocal() as db:
        mine = Business(name="Sharma Dental", source="manual", owner_id="crm:48")
        db.add(mine)
        db.commit()
        conn = GoogleConnection(email=unique())
        db.add(conn)
        db.commit()
        place = {"name": f"locations/{secrets.token_hex(4)}", "title": "Dr Sharma's Smile Studio"}
        out = gbp.import_location(db, conn, place, "tester", owner_id="crm:48", target=mine)
        assert out.id == mine.id and out.name == "Sharma Dental" and out.gbp_location == place["name"]  # no second business, and the owner's name is kept
        with pytest.raises(gbp.GbpError):
            gbp.import_location(db, conn, place | {"name": "locations/other"}, "tester", owner_id="crm:48", target=mine)
        db.delete(out)
        db.delete(conn)
        db.commit()


def test_managing_the_profile_on_google_opens_the_project_without_an_admin(client, mail, monkeypatch):
    place = {"name": f"locations/{secrets.token_hex(4)}", "title": "Taken Rental Studio", "account_role": "MANAGER"}
    monkeypatch.setattr(gbp, "GbpClient", lambda conn: type("Google", (), {"all_locations": lambda self: [place]})())
    c = TestClient(app)
    account(c, mail)
    who = c.get(f"{API}/me").json()
    with SessionLocal() as db:
        theirs = Business(name="Taken Rental Studio", source="manual", owner_id="crm:49", gbp_location=place["name"])
        conn = GoogleConnection(email=unique(), connected_by=f"user {who['id']}")
        other = GoogleConnection(email=unique(), connected_by="user 999999")
        db.add_all([theirs, conn, other])
        db.commit()
        bid, mine, not_mine = theirs.id, conn.id, other.id
    try:
        assert c.get(f"{API}/businesses/{bid}").status_code == 404  # nothing before Google has shown it
        assert c.get(f"{API}/connections/{not_mine}/locations").status_code == 404  # someone else's Google account proves nothing
        r = c.get(f"{API}/connections/{mine}/locations")
        assert r.status_code == 200, r.text
        listed = r.json()[0]
        assert listed["imported"] is True and listed["business_id"] == bid and listed["joins"] is None
        assert c.get(f"{API}/businesses/{bid}").status_code == 200
        assert c.delete(f"{API}/businesses/{bid}").status_code in (403, 404)  # a manager, not the owner
        c.get(f"{API}/connections/{mine}/locations")  # listing again adds nothing twice
        with SessionLocal() as db:
            assert len(list(db.scalars(select(BusinessManager).where(BusinessManager.business_id == bid)))) == 1
            assert db.get(Business, bid).owner_id == "crm:49"
    finally:
        with SessionLocal() as db:
            for row in db.scalars(select(BusinessManager).where(BusinessManager.business_id == bid)):
                db.delete(row)
            db.delete(db.get(Business, bid))
            db.delete(db.get(GoogleConnection, mine))
            db.delete(db.get(GoogleConnection, not_mine))
            db.commit()
