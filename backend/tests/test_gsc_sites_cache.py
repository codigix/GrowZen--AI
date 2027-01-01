"""SearchConsole.sites() property discovery: cached per Google connection for SITES_CACHE_SECONDS, so every
business on the same connection shares one Google call instead of asking again for each."""
import pytest

from app.services import gsc
from app.services.gbp import GbpError


class FakeConn:
    def __init__(self, id, refresh_token_enc="enc-token"):
        self.id = id
        self.refresh_token_enc = refresh_token_enc
        self.email = f"user{id}@example.com"


@pytest.fixture(autouse=True)
def clear_cache():
    gsc._cache.clear()
    yield
    gsc._cache.clear()


def _stub(monkeypatch, payload=None, error=None):
    calls = []

    def fake_req(self, method, url, **kw):
        calls.append((self.client.conn.id, url))
        if error is not None:
            raise error
        return {"siteEntry": payload or []}

    monkeypatch.setattr(gsc.SearchConsole, "_req", fake_req)
    return calls


def test_first_call_fetches_from_google(monkeypatch):
    calls = _stub(monkeypatch, payload=[{"siteUrl": "sc-domain:a.com", "permissionLevel": "siteOwner"}])
    sites = gsc.SearchConsole(FakeConn(1)).sites()
    assert len(calls) == 1
    assert sites == [{"siteUrl": "sc-domain:a.com", "permissionLevel": "siteOwner"}]


def test_second_call_on_the_same_connection_uses_the_cache(monkeypatch):
    calls = _stub(monkeypatch, payload=[{"siteUrl": "sc-domain:a.com"}])
    conn = FakeConn(1)
    gsc.SearchConsole(conn).sites()
    gsc.SearchConsole(conn).sites()
    assert len(calls) == 1  # the second call never reaches Google


def test_multiple_businesses_sharing_one_connection_reuse_the_cache(monkeypatch):
    """Two different SearchConsole instances (as two different businesses would build) on the SAME connection id
    must still share one cached discovery call."""
    calls = _stub(monkeypatch, payload=[{"siteUrl": "sc-domain:a.com"}])
    gsc.SearchConsole(FakeConn(7), host="a.com").sites()
    gsc.SearchConsole(FakeConn(7), host="b.a.com").sites()  # a different business, same Google connection
    assert len(calls) == 1


def test_different_connections_never_share_a_cache_entry(monkeypatch):
    calls = _stub(monkeypatch, payload=[{"siteUrl": "sc-domain:a.com"}])
    gsc.SearchConsole(FakeConn(1)).sites()
    gsc.SearchConsole(FakeConn(2)).sites()
    assert len(calls) == 2
    assert {c[0] for c in calls} == {1, 2}


def test_cache_expires_after_its_ttl(monkeypatch):
    calls = _stub(monkeypatch, payload=[{"siteUrl": "sc-domain:a.com"}])
    conn = FakeConn(1)
    t = [1_000_000.0]
    monkeypatch.setattr(gsc.time, "time", lambda: t[0])
    gsc.SearchConsole(conn).sites()
    t[0] += gsc.SITES_CACHE_SECONDS + 1
    gsc.SearchConsole(conn).sites()
    assert len(calls) == 2  # the stale entry was not reused


def test_a_failed_google_call_is_never_cached(monkeypatch):
    calls = _stub(monkeypatch, error=GbpError("Google sign-in expired or was revoked. Connect the account again."))
    conn = FakeConn(1)
    with pytest.raises(GbpError):
        gsc.SearchConsole(conn).sites()
    assert len(calls) == 1
    assert ("sites", 1) not in gsc._cache  # the failure left no cache entry for a later, working call to hit
    with pytest.raises(GbpError):
        gsc.SearchConsole(conn).sites()
    assert len(calls) == 2  # asked Google again instead of replaying the failure


def test_match_property_still_works_on_cached_sites(monkeypatch):
    """Property matching (domain property, https/http, www) is unchanged: caching only skips the network call."""
    _stub(monkeypatch, payload=[{"siteUrl": "https://www.a.com/", "permissionLevel": "siteOwner"}])
    sites = gsc.SearchConsole(FakeConn(1)).sites()
    assert gsc.match_property(sites, "a.com") == "https://www.a.com/"
    assert gsc.match_property(sites, "b.com") is None
