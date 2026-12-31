"""The free audits on the public site: 3 runs per visitor, a summary for everyone, the full report only after Google sign-in, and a free account that can do nothing else."""
import time
from urllib.parse import parse_qs, urlsplit

import jwt
import pytest
from fastapi.testclient import TestClient

from app.auth import User, pw_fingerprint
from app.config import get_settings
from app.db import SessionLocal
from app.main import app
from app.models import AppUser
from app.routers import free_audit as route
from app.services import free_audit as fa, quick_report, quick_store

API = "/api/v1"
FULL = {
    "id": "x", "target": "https://shop.example/", "host": "shop.example", "finished_at": None, "crawled": 12, "health": 61, "errors": 4, "warnings": 9,
    "categories": [{"key": "technical", "label": "Technical SEO", "score": 70}, {"key": "onpage", "label": "On-Page SEO", "score": 52}],
    "technical": {"issues": [{"title": f"Problem {n}", "pages": n, "priority": "High", "fix": f"SECRET FIX {n}", "kind": "x", "area": "a"} for n in range(1, 6)]},
    "onpage": {"pages_to_fix": [{"url": "https://shop.example/a"}], "content": {}, "linking": {}}, "checklist": {"checks": ["SECRET"]}, "roadmap": ["SECRET ROADMAP"],
}


MADE = ("free@example.in", "new.person@example.in", "boss@example.in")


@pytest.fixture(autouse=True)
def _remove_the_accounts_these_tests_made():
    """seed_admin only seeds an empty users table, so accounts left behind would change the tests that run after these."""
    yield
    with SessionLocal() as db:
        db.query(AppUser).filter(AppUser.email.in_(MADE)).delete(synchronize_session=False)
        db.commit()


@pytest.fixture()
def public(monkeypatch):
    """A visitor with no cookies and no account; the audit itself and the address check are stubbed (no network)."""
    fa._hits.clear()
    monkeypatch.setattr(route, "_run_quick", lambda *a, **k: None)
    monkeypatch.setattr(route, "resolve_and_validate", lambda url: url)
    return TestClient(app)


def _visitor_id(c: TestClient) -> str:
    raw = [k.value for k in c.cookies.jar if k.name == fa.COOKIE][-1]  # the newest one the server set
    return jwt.decode(raw, get_settings().secret_key, algorithms=["HS256"])["v"]


def test_three_free_runs_then_a_google_sign_in_is_asked(public):
    for n in range(3):
        r = public.post(f"{API}/free-audit/seo", json={"url": "https://shop.example"})
        assert r.status_code == 202, r.text
    left = public.get(f"{API}/free-audit/allowance").json()
    assert left["signed_in"] is False and left["tools"]["seo"] == {"used": 3, "limit": 3, "left": 0}
    assert left["tools"]["gmb"]["left"] == 3  # the other tool has its own three
    four = public.post(f"{API}/free-audit/seo", json={"url": "https://shop.example"})
    assert four.status_code == 429 and "Sign in with Google" in four.json()["detail"]


def _as_user(monkeypatch, uid):
    monkeypatch.setattr(route, "_maybe_user", lambda request, db, settings: User(id=str(uid), name="Pat", email="pat@example.in", role="free"))


def test_signing_in_gives_no_extra_runs_the_account_has_the_same_three(public, monkeypatch):
    _as_user(monkeypatch, 4101)
    for _ in range(3):
        assert public.post(f"{API}/free-audit/seo", json={"url": "https://shop.example"}).status_code == 202
    assert public.post(f"{API}/free-audit/seo", json={"url": "https://shop.example"}).status_code == 429
    elsewhere = TestClient(app)  # the same account from a browser with no cookies: the three are the account's, not the browser's
    assert elsewhere.post(f"{API}/free-audit/seo", json={"url": "https://shop.example"}).status_code == 429
    assert elsewhere.get(f"{API}/free-audit/allowance").json()["tools"]["seo"]["left"] == 0
    assert elsewhere.post(f"{API}/free-audit/gmb", json={"place_id": "abcde"}).status_code != 429  # the other tool has its own three (502 here: no network)
    _as_user(monkeypatch, 4102)  # another account has its own
    assert TestClient(app).post(f"{API}/free-audit/seo", json={"url": "https://shop.example"}).status_code == 202


def test_runs_made_before_signing_in_count_once_towards_the_account():
    state = {"v": "x", "seo": 2, "gmb": 0}
    fa.carry_over("4200", state)
    fa.carry_over("4200", state)  # signing in again adds nothing
    assert fa.account_used("4200", "seo") == 2 and fa.account_used("4200", "gmb") == 0


def test_a_forged_count_is_a_new_visitor(public):
    forged = jwt.encode({"v": "me", "seo": 0, "exp": int(time.time()) + 999}, "not-the-secret", algorithm="HS256")
    assert public.get(f"{API}/free-audit/allowance", headers={"cookie": f"{fa.COOKIE}={forged}"}).json()["tools"]["seo"]["used"] == 0
    assert _visitor_id(public) != "me"  # the forged record was ignored and replaced


def test_an_address_that_cannot_be_audited_costs_no_run(public, monkeypatch):
    from app.services.url_safety import SSRFValidationError

    def refuse(url):
        raise SSRFValidationError("internal addresses are not permitted")
    monkeypatch.setattr(route, "resolve_and_validate", refuse)
    assert public.post(f"{API}/free-audit/seo", json={"url": "http://10.0.0.1"}).status_code == 400
    assert public.get(f"{API}/free-audit/allowance").json()["tools"]["seo"]["used"] == 0


def test_the_report_of_a_visitor_is_a_summary_only(public, monkeypatch):
    public.get(f"{API}/free-audit/allowance")
    audit = type("A", (), {"status": "done", "target": FULL["target"], "score": 61, "error": None})()
    token = quick_store.put(f"v{_visitor_id(public)}", audit)
    monkeypatch.setattr(quick_report, "build", lambda db, a, authority=False: dict(FULL))
    r = public.get(f"{API}/free-audit/seo/{token}/report")
    assert r.status_code == 200
    body = r.json()
    assert body["locked"] is True and body["health"] == 61 and len(body["top_findings"]) == 3 and body["hidden"]["findings"] == 2
    assert "SECRET" not in r.text  # no fix, checklist or roadmap reaches an anonymous visitor
    assert not {"checklist", "roadmap", "technical", "onpage"} & set(body) and all(set(f) == {"title", "priority"} for f in body["top_findings"])
    assert public.get(f"{API}/free-audit/seo/{token}/report").status_code == 200
    stranger = TestClient(app)
    assert stranger.get(f"{API}/free-audit/seo/{token}/report").status_code == 404  # another visitor cannot open it


def test_signing_in_alone_does_not_open_the_report_but_paying_does(public, monkeypatch):
    public.get(f"{API}/free-audit/allowance")
    audit = type("A", (), {"status": "done", "target": FULL["target"], "score": 61, "error": None})()
    token = quick_store.put(f"v{_visitor_id(public)}", audit)  # run before signing in...
    monkeypatch.setattr(quick_report, "build", lambda db, a, authority=False: dict(FULL))
    monkeypatch.setattr(route, "_maybe_user", lambda request, db, settings: User(id="7", name="Pat", email="pat@example.in", role="free"))
    body = public.get(f"{API}/free-audit/seo/{token}/report").json()  # ...signed in, not paid
    assert body["locked"] and "SECRET" not in str(body)
    monkeypatch.setattr(route.report_pay, "is_paid", lambda owner, tool, tok: True)  # a verified payment (no provider is connected yet)
    body = public.get(f"{API}/free-audit/seo/{token}/report").json()
    assert "locked" not in body and body["technical"]["issues"][0]["fix"] == "SECRET FIX 1" and body["checklist"]


def test_trim_gmb_keeps_only_the_summary():
    full = {"place_id": "p", "name": "Clinic", "category": "Dentist", "address": "1 Road", "score": 58, "verdict": "Needs improvement", "rating": 4.1, "reviews": 30, "photos": 5,
            "report_card": [{"area": "Reviews", "score": 40, "problems": 3}], "wins": [{"label": "a"}],
            "problems": [{"label": f"P{n}", "priority": "High", "detail": "DETAIL", "fix": "FIX"} for n in range(5)], "benchmark": ["x"], "checks": ["y"], "competitors": {"list": ["z"]}}
    t = fa.trim_gmb(full)
    assert t["locked"] and len(t["top_findings"]) == 3 and t["hidden"] == {"findings": 2, "strengths": 1}
    assert "DETAIL" not in str(t) and "FIX" not in str(t) and "benchmark" not in t and "competitors" not in t


def _free_user(email="free@example.in") -> AppUser:
    with SessionLocal() as db:
        u = db.query(AppUser).filter(AppUser.email == email).one_or_none() or AppUser(email=email, name="Free", password_hash="!google", role="free", active=True)
        db.add(u)
        db.commit()
        db.refresh(u)
        return u


def _session(u: AppUser) -> str:
    s = get_settings()
    now = int(time.time())
    return jwt.encode({"sub": str(u.id), "kind": "seo", "iat": now, "exp": now + 3600, "pv": pw_fingerprint(u.password_hash)}, s.secret_key, algorithm="HS256")


def test_a_free_account_can_run_the_free_audits_and_nothing_else():
    u = _free_user()
    c = TestClient(app)
    c.cookies.set(get_settings().session_cookie, _session(u))
    assert c.get(f"{API}/me").status_code == 200 and c.get(f"{API}/me").json()["role"] == "free"
    assert c.get(f"{API}/free-audit/allowance").json()["signed_in"] is True
    for path in ("/businesses", "/businesses/portfolio", "/gmb-quick/search?q=abc", "/connections", "/users", "/website-audits/overview"):
        assert c.get(API + path).status_code == 403, path
    assert c.post(f"{API}/businesses", json={"name": "Mine"}).status_code == 403
    assert c.post(f"{API}/website-audits/quick", json={"url": "https://shop.example"}).status_code == 403  # the free audits go through /free-audit, with their own limits


def test_the_account_made_through_google_has_no_password():
    from app.services.passwords import verify_password
    assert not verify_password("!google", "!google") and not verify_password("", "!google") and not verify_password("anything", "!google")


@pytest.fixture()
def google(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "google_client_id", "client-id")
    monkeypatch.setattr(s, "google_client_secret", "client-secret")
    reply = {"email": "new.person@example.in", "email_verified": True, "name": "New Person"}

    class R:
        def __init__(self, status, data):
            self.status_code, self._d = status, data

        def json(self):
            return self._d
    monkeypatch.setattr(route.httpx, "post", lambda *a, **k: R(200, {"access_token": "t"}))
    monkeypatch.setattr(route.httpx, "get", lambda *a, **k: R(200, reply))
    return reply


def _state(c: TestClient, tool="seo") -> str:
    url = c.get(f"{API}/auth/google/start?tool={tool}").json()["url"]
    q = parse_qs(urlsplit(url).query)
    assert q["scope"] == ["openid email profile"] and q["redirect_uri"][0].endswith("/api/v1/connections/google/callback")  # only the name and email are asked for, and Google returns to the address that is already registered
    return q["state"][0]


def test_google_sign_in_makes_a_free_account_and_returns_to_the_audit(google):
    c = TestClient(app)
    r = c.get(f"{API}/connections/google/callback?code=abc&state={_state(c, 'gmb')}", follow_redirects=False)
    assert r.status_code in (302, 307) and "/free-audit/gmb?signed_in=1" in r.headers["location"]
    assert get_settings().session_cookie in r.headers.get("set-cookie", "")
    with SessionLocal() as db:
        u = db.query(AppUser).filter(AppUser.email == "new.person@example.in").one()
        assert u.role == "free" and u.password_hash == "!google"
    assert c.get(f"{API}/me").json()["role"] == "free"
    assert c.get(f"{API}/businesses").status_code == 403


def test_google_never_opens_a_team_account(google):
    with SessionLocal() as db:
        db.add(AppUser(email="boss@example.in", name="Boss", password_hash="scrypt$a$b", role="admin", active=True))
        db.commit()
    google["email"] = "boss@example.in"
    c = TestClient(app)
    r = c.get(f"{API}/connections/google/callback?code=abc&state={_state(c)}", follow_redirects=False)
    assert "auth_error=team" in r.headers["location"] and get_settings().session_cookie not in r.headers.get("set-cookie", "")
    assert c.get(f"{API}/me").status_code == 401


def test_google_refuses_an_unverified_email(google):
    google["email_verified"] = False
    c = TestClient(app)
    r = c.get(f"{API}/connections/google/callback?code=abc&state={_state(c)}", follow_redirects=False)
    assert "auth_error=unverified" in r.headers["location"]


def test_a_bad_state_is_refused(google):
    r = TestClient(app).get(f"{API}/connections/google/callback?code=abc&state=forged", follow_redirects=False)
    assert "expired" in r.headers["location"] and get_settings().session_cookie not in r.headers.get("set-cookie", "")  # refused, nobody is signed in
