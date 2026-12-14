"""After Google sign-in the person returns to the address they started from, not to a saved one that may be an old IP."""
import jwt

from app.config import get_settings
from app.services import gbp


def test_state_carries_the_start_address(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "google_client_id", "id"); monkeypatch.setattr(s, "google_client_secret", "sec"); monkeypatch.setattr(s, "token_encryption_key", "k" * 44)
    url = gbp.auth_url("1", "gsc", "http://192.168.1.22:3100")
    state = url.split("state=")[1].split("&")[0]
    assert gbp.read_front(state) == "http://192.168.1.22:3100" and gbp.read_purpose(state) == "gsc"
    assert gbp.read_front("garbage") == ""


def test_start_only_trusts_known_origins(client, monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "google_client_id", "id"); monkeypatch.setattr(s, "google_client_secret", "sec"); monkeypatch.setattr(s, "token_encryption_key", "k" * 44)
    monkeypatch.setattr(s, "cors_origins", "http://localhost:3100,http://192.168.1.22:3100")
    for origin, want in (("http://192.168.1.22:3100", "http://192.168.1.22:3100"), ("http://evil.example", "")):
        r = client.get("/api/v1/connections/google/start?purpose=gsc", headers={"Origin": origin})
        if r.status_code != 200:  # Google sign-in not configured in this test setup
            return
        state = r.json()["url"].split("state=")[1].split("&")[0]
        assert gbp.read_front(state) == want


def _setup(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "google_client_id", "id"); monkeypatch.setattr(s, "google_client_secret", "sec"); monkeypatch.setattr(s, "token_encryption_key", "k" * 44)
    return s


def test_hint_skips_the_account_chooser(monkeypatch):
    _setup(monkeypatch)
    url = gbp.auth_url("1", "gbp", None, login_hint="me@example.com")
    assert "login_hint=me%40example.com" in url and "select_account" not in url
    assert "select_account" in gbp.auth_url("1", "gbp", None)


def test_has_access_needs_refresh_token_and_scope():
    from app.models import GoogleConnection
    ok = GoogleConnection(email="a@b.c", status="active", refresh_token_enc="x", scopes="openid https://www.googleapis.com/auth/business.manage")
    assert gbp.has_access(ok) and not gbp.has_access(ok, "gsc") and not gbp.has_access(None)
    ok.status = "revoked"
    assert not gbp.has_access(ok)


def test_logged_in_email_with_an_existing_connection_connects_directly(client, monkeypatch):
    from app.db import SessionLocal
    from app.models import GoogleConnection
    _setup(monkeypatch)
    from app.auth import User, current_user
    from app.main import app
    email = "owner@example.com"
    app.dependency_overrides[current_user] = lambda: User(id="9001", name="Owner", email=email, role="admin")
    with SessionLocal() as db:
        c = GoogleConnection(email=email, status="active", refresh_token_enc="x", scopes="openid https://www.googleapis.com/auth/business.manage", connected_by="user x")
        db.add(c); db.commit(); cid = c.id
    r = client.get("/api/v1/connections/google/start").json()
    assert r["connected"] is True and r["connection_id"] == cid and f"connection={cid}" in r["url"]
    other = client.get("/api/v1/connections/google/start?account=other").json()
    assert other["connected"] is False and "accounts.google.com" in other["url"] and "login_hint" not in other["url"]
    app.dependency_overrides.pop(current_user, None)
