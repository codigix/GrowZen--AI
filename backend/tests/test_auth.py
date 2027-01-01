"""The platform's own login: seeded admin, sign in/out, user management, password hashing."""
import re
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import auth as auth_mod
from app.auth import _crm_user, forget_cached_users, pw_fingerprint
from app.config import Settings, get_settings
from app.db import SessionLocal
from app.main import app
from app.models import AppUser
from app.routers.auth import seed_admin
from app.services import passwords as passwords_mod
from app.services.passwords import KNOWN_DEFAULTS, hash_password, verify_password


def test_password_hashing():
    h = hash_password("s3cret-pass")
    assert h.startswith("scrypt$") and verify_password("s3cret-pass", h) and not verify_password("wrong", h)
    assert hash_password("s3cret-pass") != h  # salted


def test_login_flow(monkeypatch):
    s = get_settings()
    for k, v in (("admin_email", "admin@example.in"), ("admin_password", "admin-pass-123"), ("admin_name", "Owner")):
        monkeypatch.setattr(s, k, v)  # restored after the test: the settings object is shared with every other test
    db = SessionLocal()
    seed_admin(db, s)
    seed_admin(db, s)  # second start: no duplicate
    db.close()

    c = TestClient(app)
    assert c.get("/api/v1/me").status_code == 401
    assert c.post("/api/v1/auth/login", json={"email": "admin@example.in", "password": "nope"}).status_code == 401
    r = c.post("/api/v1/auth/login", json={"email": "ADMIN@example.in", "password": "admin-pass-123"})
    assert r.status_code == 200 and "password_hash" not in r.json()
    me = c.get("/api/v1/me").json()
    assert me["name"] == "Owner" and me["is_admin"] and me["source"] == "seo"
    assert c.get("/api/v1/businesses").status_code == 200

    made = c.post("/api/v1/users", json={"email": "editor@example.in", "name": "Ed", "password": "editor-pass-1"})
    assert made.status_code == 201 and made.json()["role"] == "manager"  # the default role
    assert len(c.get("/api/v1/users").json()) == 2

    editor = TestClient(app)
    editor.post("/api/v1/auth/login", json={"email": "editor@example.in", "password": "editor-pass-1"})
    assert editor.get("/api/v1/users").status_code == 403  # admins only

    c.post("/api/v1/auth/logout")
    assert c.get("/api/v1/me").status_code == 401


def test_crm_user_fails_closed_when_crm_is_unreachable():
    """A CRM outage must not fall back to a trusted, role-less (effectively admin) user."""
    settings = Settings(crm_jwt_secret="crm-secret", crm_api_url="http://127.0.0.1:1")  # nothing listens there
    token = jwt.encode({"sub": "42"}, settings.crm_jwt_secret, algorithm="HS256")
    with pytest.raises(HTTPException) as exc:
        _crm_user(token, settings)
    assert exc.value.status_code == 503


# ── GET /me: must_change_password comes from the auth cache, not a scrypt check on every request ──


def _make_user(email: str, password: str, role: str = "manager") -> int:
    db = SessionLocal()
    db.query(AppUser).filter(AppUser.email == email).delete()
    u = AppUser(email=email, name="Test", password_hash=hash_password(password), role=role, active=True)
    db.add(u)
    db.commit()
    db.refresh(u)
    uid = u.id
    db.close()
    return uid


def _db_queries(resp) -> int | None:
    m = re.search(r'db;desc="(\d+) queries"', resp.headers.get("server-timing", ""))
    return int(m.group(1)) if m else None


def test_me_known_default_password_flag():
    forget_cached_users()
    _make_user("default-pw@example.in", KNOWN_DEFAULTS[0])
    c = TestClient(app)
    c.post("/api/v1/auth/login", json={"email": "default-pw@example.in", "password": KNOWN_DEFAULTS[0]})
    assert c.get("/api/v1/me").json()["must_change_password"] is True


def test_me_normal_password_no_flag():
    forget_cached_users()
    _make_user("normal-pw@example.in", "a-normal-pass-1")
    c = TestClient(app)
    c.post("/api/v1/auth/login", json={"email": "normal-pw@example.in", "password": "a-normal-pass-1"})
    assert c.get("/api/v1/me").json()["must_change_password"] is False


def test_me_cold_cache_runs_scrypt_once_warm_cache_runs_it_zero_times(monkeypatch):
    """Cold cache (first /me after login) verifies the password once, through the per-user cache (is_known_default_for);
    every /me within the 20s window, and every later cold-cache refresh with the same password hash, must not touch scrypt again."""
    forget_cached_users()
    passwords_mod._default_cache.clear()  # the per-user cache is process-global: start this test's user ids with no stale entries
    _make_user("scrypt-count@example.in", "another-pass-1")
    calls = []
    original = passwords_mod.is_known_default
    monkeypatch.setattr(passwords_mod, "is_known_default", lambda h: (calls.append(1), original(h))[1])

    c = TestClient(app)
    c.post("/api/v1/auth/login", json={"email": "scrypt-count@example.in", "password": "another-pass-1"})
    assert calls == []  # login itself never calls is_known_default (that reference is only used by _seo_user_fresh)

    r1 = c.get("/api/v1/me")  # cold cache: one scrypt verification
    assert len(calls) == 1 and r1.json()["must_change_password"] is False
    assert _db_queries(r1) == 1  # one PK lookup, inside _seo_user_fresh

    r2 = c.get("/api/v1/me")  # warm cache: no scrypt, no query
    assert len(calls) == 1
    assert _db_queries(r2) == 0
    assert r2.json()["must_change_password"] is False

    forget_cached_users()  # expire the seo-session cache (simulates the 20s TTL elapsing): the user row is re-fetched...
    r3 = c.get("/api/v1/me")  # ...but the password hash is unchanged, so is_known_default_for must still skip scrypt
    assert len(calls) == 1
    assert _db_queries(r3) == 1  # the PK lookup still happens; only the scrypt check is skipped
    assert r3.json()["must_change_password"] is False


def test_me_password_change_clears_must_change_password_flag():
    forget_cached_users()
    _make_user("change-flow@example.in", KNOWN_DEFAULTS[0])
    c = TestClient(app)
    c.post("/api/v1/auth/login", json={"email": "change-flow@example.in", "password": KNOWN_DEFAULTS[0]})
    assert c.get("/api/v1/me").json()["must_change_password"] is True

    r = c.post("/api/v1/auth/change-password", json={"current": KNOWN_DEFAULTS[0], "new": "a-fresh-secure-pass-1"})
    assert r.status_code == 200
    # the commit that changed password_hash must invalidate the cache right away, not after the 20s TTL
    assert c.get("/api/v1/me").json()["must_change_password"] is False


def test_me_password_reset_clears_must_change_password_flag():
    forget_cached_users()
    s = get_settings()
    uid = _make_user("reset-flow@example.in", KNOWN_DEFAULTS[0])
    db = SessionLocal()
    u = db.get(AppUser, uid)
    token = jwt.encode({"sub": str(u.id), "kind": "password_reset", "exp": datetime.now(timezone.utc) + timedelta(hours=1), "pv": pw_fingerprint(u.password_hash)}, s.secret_key, algorithm="HS256")
    db.close()

    c = TestClient(app)
    c.post("/api/v1/auth/login", json={"email": "reset-flow@example.in", "password": KNOWN_DEFAULTS[0]})
    assert c.get("/api/v1/me").json()["must_change_password"] is True

    assert c.post("/api/v1/auth/reset-password", json={"token": token, "password": "a-fresh-secure-pass-2"}).status_code == 200
    c.post("/api/v1/auth/login", json={"email": "reset-flow@example.in", "password": "a-fresh-secure-pass-2"})
    assert c.get("/api/v1/me").json()["must_change_password"] is False


def test_me_multiple_users_do_not_share_cached_password_status():
    forget_cached_users()
    _make_user("multi-default@example.in", KNOWN_DEFAULTS[0])
    _make_user("multi-normal@example.in", "another-secure-pass-3")
    a, b = TestClient(app), TestClient(app)
    a.post("/api/v1/auth/login", json={"email": "multi-default@example.in", "password": KNOWN_DEFAULTS[0]})
    b.post("/api/v1/auth/login", json={"email": "multi-normal@example.in", "password": "another-secure-pass-3"})
    assert a.get("/api/v1/me").json()["must_change_password"] is True
    assert b.get("/api/v1/me").json()["must_change_password"] is False
    # repeat, now both on the warm cache: still correct and independent (not mixed up or overwritten by one another)
    assert a.get("/api/v1/me").json()["must_change_password"] is True
    assert b.get("/api/v1/me").json()["must_change_password"] is False


def test_me_can_enrol_2fa_follows_the_live_setting(monkeypatch):
    forget_cached_users()
    _make_user("mfa-check@example.in", "another-secure-pass-4")
    c = TestClient(app)
    c.post("/api/v1/auth/login", json={"email": "mfa-check@example.in", "password": "another-secure-pass-4"})
    s = get_settings()
    monkeypatch.setattr(s, "two_factor_enabled", True)
    assert c.get("/api/v1/me").json()["can_enrol_2fa"] is True
    monkeypatch.setattr(s, "two_factor_enabled", False)
    assert c.get("/api/v1/me").json()["can_enrol_2fa"] is False
