import pytest

from app.models import ReactSiteConnection
from app.services import react_site as rs


class Resp:
    def __init__(self, code, data=None):
        self.status_code, self._d, self.text, self.content = code, data, "", b"x"

    def json(self):
        return self._d


class Client:
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def _conn():
    return ReactSiteConnection(business_id=1, api_base_url="https://api.example.com", publish_endpoint="/api/blogs", status="connected")


def _wire(monkeypatch, store):
    monkeypatch.setattr(rs, "site_client", lambda t=30: Client())
    monkeypatch.setattr(rs, "find_post", lambda c, conn, base, path, slug: "7" if slug == "my-post" else None)

    def send(c, conn, method, url, **kw):
        if method == "GET":
            return Resp(200, {"data": store["rec"]})
        if method == "PUT":
            store["put"] = kw["json"]
            if not store.get("ignore"):
                store["rec"] = {**store["rec"], **kw["json"]}
            return Resp(200, {})
    monkeypatch.setattr(rs, "_send", send)


def test_cms_record_gets_new_seo_text_and_keeps_the_rest(monkeypatch):
    store = {"rec": {"id": 7, "title": "T", "content": "body", "createdAt": "x", "seoData": {"seoTitle": "old t", "metaDescription": "old d", "index": True}}}
    _wire(monkeypatch, store)
    r = rs.set_seo(_conn(), "my-post", "new t", "new d")
    assert r["old"] == {"title": "old t", "description": "old d"} and r["keys"] == ["seoData.seoTitle", "seoData.metaDescription"]
    assert store["put"]["seoData"] == {"seoTitle": "new t", "metaDescription": "new d", "index": True}
    assert "id" not in store["put"] and "createdAt" not in store["put"] and store["put"]["content"] == "body"


def test_flat_record_unknown_slug_and_site_that_does_not_keep_the_text(monkeypatch):
    store = {"rec": {"id": 7, "seo_title": "a", "seo_description": "b"}}
    _wire(monkeypatch, store)
    assert rs.set_seo(_conn(), "my-post", "x", "y")["keys"] == ["seo_title", "seo_description"]
    with pytest.raises(rs.ReactSiteError, match="No article"):
        rs.set_seo(_conn(), "other", "x", "y")
    store["ignore"] = True
    with pytest.raises(rs.ReactSiteError, match="still has the old"):
        rs.set_seo(_conn(), "my-post", "zzz", "yyy")
