from types import SimpleNamespace as NS

import httpx
import pytest

from app.services import site_adapters as sa

PAGES = [{"id": "p1", "slug": "", "publishedPath": "/", "seo": {"title": "Old", "description": ""}},
         {"id": "p2", "slug": "about", "publishedPath": "/about", "seo": {}},
         {"id": "p3", "slug": "post", "publishedPath": "/blog/post", "collectionId": "c1"},
         {"id": "p4", "slug": "old", "publishedPath": "/old", "draft": True}]


def test_page_lookup_skips_cms_and_drafts():
    assert sa.webflow_page_for(PAGES, "/")["id"] == "p1"
    assert sa.webflow_page_for(PAGES, "/about/")["id"] == "p2"
    assert sa.webflow_page_for(PAGES, "/blog/post") is None
    assert sa.webflow_page_for(PAGES, "/old") is None


class _Client:
    def __init__(self, routes): self.routes, self.calls = routes, []
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def get(self, url, **k): return self._r("GET", url)
    def post(self, url, **k): self.calls.append(("POST", url, k.get("json"))); return self._r("POST", url)
    def patch(self, url, **k): self.calls.append(("PATCH", url, k.get("json"))); return self._r("PATCH", url)
    def _r(self, m, url):
        status, body = self.routes[(m, url.replace(sa.WEBFLOW_API, ""))]
        return httpx.Response(status, json=body, request=httpx.Request(m, url))


def test_verify_finds_the_site_by_domain(monkeypatch):
    sites = {"sites": [{"id": "s1", "displayName": "A", "shortName": "a", "customDomains": [{"id": "d1", "url": "a.example"}]}, {"id": "s2", "shortName": "b", "customDomains": []}]}
    cl = _Client({("GET", "/sites"): (200, sites), ("GET", "/sites/s1/pages"): (200, {"pages": PAGES})})
    monkeypatch.setattr(sa, "site_client", lambda t=20: cl)
    steps, info = sa.verify_webflow("https://www.a.example", "tok")
    assert info and info["site_id"] == "s1" and all(s["ok"] for s in steps)
    cl2 = _Client({("GET", "/sites"): (401, {})})
    monkeypatch.setattr(sa, "site_client", lambda t=20: cl2)
    steps, info = sa.verify_webflow("https://a.example", "bad")
    assert info is None and "rejected" in steps[-1]["detail"]
    cl3 = _Client({("GET", "/sites"): (200, sites)})
    monkeypatch.setattr(sa, "site_client", lambda t=20: cl3)
    assert sa.verify_webflow("https://other.example", "tok")[1] is None


def test_apply_writes_seo_then_publishes(monkeypatch):
    from app.services import site_changes as sc
    row = NS(method="webflow", secret_enc="x", config={"site_id": "s1"})
    cl = _Client({("GET", "/sites/s1/pages"): (200, {"pages": PAGES}), ("PATCH", "/pages/p2"): (200, {}), ("GET", "/sites/s1"): (200, {"customDomains": [{"id": "d1"}]}), ("POST", "/sites/s1/publish"): (202, {})})
    monkeypatch.setattr(sc, "site_client", lambda t=30: cl)
    monkeypatch.setattr(sc, "_integration", lambda db, b: row)
    monkeypatch.setattr(sc.crypto, "unseal", lambda v: "tok")
    ch = NS(url="https://a.example/about", fields={"title": "About us", "description": "Who we are"}, before={}, note="")
    sc._apply_webflow(NS(commit=lambda: None), NS(), ch)
    assert ("PATCH", sa.WEBFLOW_API + "/pages/p2", {"seo": {"title": "About us", "description": "Who we are"}}) in cl.calls
    assert ch.before["_webflow"] == {"id": "p2"} and "published" in ch.note and "unpublished" not in row.config
    ch2 = NS(url="https://a.example/blog/post", fields={"title": "x"}, before={}, note="")
    with pytest.raises(sc.NotEditable):
        sc._apply_webflow(NS(commit=lambda: None), NS(), ch2)


def test_publish_waits_when_rate_limited(monkeypatch):
    from app.services import site_changes as sc
    row = NS(method="webflow", secret_enc="x", config={"site_id": "s1", "unpublished": True})
    cl = _Client({("GET", "/sites/s1"): (200, {"customDomains": []}), ("POST", "/sites/s1/publish"): (429, {})})
    monkeypatch.setattr(sc, "site_client", lambda t=30: cl)
    monkeypatch.setattr(sc, "_integration", lambda db, b: row)
    monkeypatch.setattr(sc.crypto, "unseal", lambda v: "tok")
    assert "one publish a minute" in sc.webflow_publish(NS(commit=lambda: None), NS())
    assert row.config.get("unpublished") is True
