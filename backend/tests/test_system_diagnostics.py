"""GET /api/v1/system/diagnostics: default-password detection must not re-run scrypt for every user on every
call, and schema drift must not re-inspect every table when the schema fingerprint says nothing changed."""
import re

from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.main import app
from app.models import AppUser
from app.services import passwords as passwords_mod
from app.services.passwords import KNOWN_DEFAULTS, hash_password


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


def _admin_client(email: str, password: str = "admin-pass-1") -> TestClient:
    _make_user(email, password, role="admin")
    c = TestClient(app)
    c.post("/api/v1/auth/login", json={"email": email, "password": password})
    return c


def _db_queries(resp) -> int | None:
    m = re.search(r'db;desc="(\d+) queries"', resp.headers.get("server-timing", ""))
    return int(m.group(1)) if m else None


def test_diagnostics_requires_admin():
    _make_user("manager-diag@example.in", "a-normal-pass-1", role="manager")
    c = TestClient(app)
    c.post("/api/v1/auth/login", json={"email": "manager-diag@example.in", "password": "a-normal-pass-1"})
    assert c.get("/api/v1/system/diagnostics").status_code == 403


def test_diagnostics_flags_default_password_account():
    passwords_mod._default_cache.clear()
    c = _admin_client("admin-diag1@example.in")
    _make_user("diag-default@example.in", KNOWN_DEFAULTS[0])
    r = c.get("/api/v1/system/diagnostics")
    assert r.status_code == 200
    assert "diag-default@example.in" in r.json()["accounts_on_published_password"]


def test_diagnostics_normal_password_no_flag():
    passwords_mod._default_cache.clear()
    c = _admin_client("admin-diag2@example.in")
    _make_user("diag-normal@example.in", "a-totally-normal-pass-2")
    published = c.get("/api/v1/system/diagnostics").json()["accounts_on_published_password"]
    assert "diag-normal@example.in" not in published


def test_diagnostics_response_shape_unchanged():
    passwords_mod._default_cache.clear()
    c = _admin_client("admin-diag3@example.in")
    body = c.get("/api/v1/system/diagnostics").json()
    for key in ("problems", "stuck_runs", "failing_schedules", "tasks", "scheduler", "providers", "data", "accounts_on_published_password", "schema_drift"):
        assert key in body
    assert set(body["schema_drift"]) == {"missing_tables", "missing_columns"}


def _total_users() -> int:
    from sqlalchemy import func, select
    db = SessionLocal()
    n = db.scalar(select(func.count()).select_from(AppUser)) or 0
    db.close()
    return n


def test_diagnostics_scrypt_not_repeated_across_warm_calls(monkeypatch):
    """Cold call: one scrypt verification per account currently in the database. A second call with nothing
    changed must do zero, however many accounts exist (including ones made by other tests)."""
    passwords_mod._default_cache.clear()
    c = _admin_client("admin-diag4@example.in")
    _make_user("diag-scrypt@example.in", "another-pass-3")
    total = _total_users()
    calls = []
    original = passwords_mod.is_known_default
    monkeypatch.setattr(passwords_mod, "is_known_default", lambda h: (calls.append(1), original(h))[1])

    c.get("/api/v1/system/diagnostics")
    assert len(calls) == total  # cold: one scrypt check per existing account

    calls.clear()
    c.get("/api/v1/system/diagnostics")
    assert calls == []  # warm: every account's hash is unchanged, so no account is re-verified


def test_diagnostics_scales_with_user_count_not_request_count(monkeypatch):
    """Adding 51 more accounts costs 51 more scrypt verifications once (cold), then 0 on every later call."""
    passwords_mod._default_cache.clear()
    c = _admin_client("admin-diag5@example.in")
    for i in range(51):
        _make_user(f"diag-bulk-{i}@example.in", f"bulk-pass-{i}-x")
    total = _total_users()
    calls = []
    original = passwords_mod.is_known_default
    monkeypatch.setattr(passwords_mod, "is_known_default", lambda h: (calls.append(1), original(h))[1])

    c.get("/api/v1/system/diagnostics")
    assert len(calls) == total

    calls.clear()
    c.get("/api/v1/system/diagnostics")
    assert calls == []


def test_diagnostics_password_change_updates_flag_immediately():
    passwords_mod._default_cache.clear()
    c = _admin_client("admin-diag6@example.in")
    uid = _make_user("diag-change@example.in", KNOWN_DEFAULTS[0])
    assert "diag-change@example.in" in c.get("/api/v1/system/diagnostics").json()["accounts_on_published_password"]

    r = c.patch(f"/api/v1/users/{uid}", json={"password": "a-fresh-admin-set-pass-1"})
    assert r.status_code == 200
    # the cache is keyed by the stored hash itself, so a changed hash is a cache miss, never a stale "default" verdict
    assert "diag-change@example.in" not in c.get("/api/v1/system/diagnostics").json()["accounts_on_published_password"]


def test_diagnostics_password_reset_updates_flag_immediately():
    import jwt
    from datetime import datetime, timedelta, timezone
    from app.auth import pw_fingerprint
    from app.config import get_settings

    passwords_mod._default_cache.clear()
    c = _admin_client("admin-diag7@example.in")
    uid = _make_user("diag-reset@example.in", KNOWN_DEFAULTS[0])
    assert "diag-reset@example.in" in c.get("/api/v1/system/diagnostics").json()["accounts_on_published_password"]

    db = SessionLocal()
    u = db.get(AppUser, uid)
    s = get_settings()
    token = jwt.encode({"sub": str(u.id), "kind": "password_reset", "exp": datetime.now(timezone.utc) + timedelta(hours=1), "pv": pw_fingerprint(u.password_hash)}, s.secret_key, algorithm="HS256")
    db.close()

    assert TestClient(app).post("/api/v1/auth/reset-password", json={"token": token, "password": "a-fresh-reset-pass-2"}).status_code == 200
    assert "diag-reset@example.in" not in c.get("/api/v1/system/diagnostics").json()["accounts_on_published_password"]


def test_diagnostics_multiple_users_do_not_share_cached_status():
    passwords_mod._default_cache.clear()
    c = _admin_client("admin-diag8@example.in")
    _make_user("diag-multi-default@example.in", KNOWN_DEFAULTS[0])
    _make_user("diag-multi-normal@example.in", "yet-another-pass-4")

    published = c.get("/api/v1/system/diagnostics").json()["accounts_on_published_password"]
    assert "diag-multi-default@example.in" in published
    assert "diag-multi-normal@example.in" not in published
    # repeat on the warm cache: still correct and independent
    published = c.get("/api/v1/system/diagnostics").json()["accounts_on_published_password"]
    assert "diag-multi-default@example.in" in published
    assert "diag-multi-normal@example.in" not in published


def test_diagnostics_schema_unchanged_skips_full_introspection(monkeypatch):
    """When is_current() says the schema matches the models, drift() (the ~62-table scan) must not run at all."""
    from app.services import schema as schema_mod

    passwords_mod._default_cache.clear()
    c = _admin_client("admin-diag9@example.in")

    calls = []
    monkeypatch.setattr(schema_mod, "is_current", lambda engine: True)
    monkeypatch.setattr(schema_mod, "drift", lambda engine: calls.append(1) or {"missing_tables": [], "missing_columns": {}})
    r = c.get("/api/v1/system/diagnostics")
    assert r.status_code == 200 and calls == []
    assert r.json()["schema_drift"] == {"missing_tables": [], "missing_columns": {}}


def test_diagnostics_schema_changed_reports_real_drift(monkeypatch):
    """When is_current() says the schema may have drifted, the real drift() result is still returned, unskipped."""
    from app.services import schema as schema_mod

    passwords_mod._default_cache.clear()
    c = _admin_client("admin-diag10@example.in")

    monkeypatch.setattr(schema_mod, "is_current", lambda engine: False)
    monkeypatch.setattr(schema_mod, "drift", lambda engine: {"missing_tables": ["some_table"], "missing_columns": {}})
    r = c.get("/api/v1/system/diagnostics")
    assert r.json()["schema_drift"] == {"missing_tables": ["some_table"], "missing_columns": {}}
    assert any("missing tables or columns" in p for p in r.json()["problems"])
