"""The automation's way into a WordPress site: a typed client for the GrowZen SEO Bridge plugin (backend/app/assets/growzen-seo-bridge, namespace growzen/v1).

Use `WpBridge.for_business(db, b)` (None when the project is not a connected WordPress site), then call one method per kind of change. Every write returns what the page had before,
so the caller can record it in the site ledger (services/site_ledger.py) and undo it. Nothing here is saved in our database."""
from __future__ import annotations

from typing import Any

from .net import site_client

FEATURES = {"seo", "head", "ledger", "settings", "content", "answers", "media", "files", "schema"}


class BridgeError(RuntimeError):
    pass


class WpBridge:
    def __init__(self, base: str, auth: tuple[str, str]):
        self.base, self.auth = base.rstrip("/"), auth
        self._ping: dict[str, Any] | None = None

    @classmethod
    def for_business(cls, db, b) -> "WpBridge | None":
        from . import site_changes as sc
        row = sc._integration(db, b)
        if row is None or row.status != "connected" or not (row.platform == "wordpress" or row.method == "wordpress"):
            return None
        base, auth = sc._wp(row)
        return cls(base, auth)

    # ---- plumbing ----
    def _call(self, method: str, route: str, params: dict | None = None, body: dict | None = None) -> Any:
        with site_client(40) as c:
            r = c.request(method, f"{self.base}/wp-json/growzen/v1/{route}", params=params, json=body, auth=self.auth)
        if r.status_code >= 400:
            try:
                msg = r.json().get("message") or r.text
            except ValueError:
                msg = r.text
            raise BridgeError(f"{route}: {r.status_code} {str(msg)[:160]}")
        return r.json()

    def ping(self) -> dict[str, Any]:
        if self._ping is None:
            self._ping = self._call("GET", "ping")
        return self._ping

    def has(self, feature: str) -> bool:
        """True when the plugin on the site is 2.0+ and offers this feature (an older bridge answers /ping without a feature list)."""
        try:
            return feature in (self.ping().get("features") or [])
        except BridgeError:
            return False

    def need(self, feature: str) -> None:
        if not self.has(feature):
            raise BridgeError(f"The GrowZen SEO Bridge on the site does not offer '{feature}'. Install bridge 2.0 (download it in Website changes).")

    # ---- page SEO ----
    def seo(self, url: str) -> dict[str, Any]:
        return self._call("GET", "seo", {"url": url})

    def set_seo(self, url: str, title: str | None = None, description: str | None = None, focus_keyword: str | None = None, head: dict | None = None) -> dict[str, Any]:
        body = {"url": url, **{k: v for k, v in (("title", title), ("description", description), ("focus_keyword", focus_keyword), ("head", head)) if v is not None}}
        return self._call("POST", "seo", body=body)

    # ---- page text ----
    def pages(self, post_type: str = "page", page: int = 1, per_page: int = 50) -> dict[str, Any]:
        self.need("content")
        return self._call("GET", "pages", {"post_type": post_type, "page": page, "per_page": per_page})

    def content(self, url: str) -> dict[str, Any]:
        self.need("content")
        return self._call("GET", "content", {"url": url})

    def edit_content(self, url: str, ops: list[dict[str, Any]]) -> dict[str, Any]:
        """ops: {"op":"replace","old","new"} | {"op":"append_block","id","html"} | {"op":"remove_block","id"}. All or nothing."""
        self.need("content")
        return self._call("POST", "content", body={"url": url, "ops": ops})

    def undo_content(self, url: str) -> dict[str, Any]:
        self.need("content")
        return self._call("POST", "content/undo", body={"url": url})

    # ---- answers for AI search ----
    def set_answers(self, url: str, answer: str, faq: list[dict[str, str]]) -> dict[str, Any]:
        self.need("answers")
        return self._call("POST", "answers", body={"url": url, "answer": answer, "faq": faq})

    def answers(self, url: str) -> dict[str, Any]:
        self.need("answers")
        return self._call("GET", "answers", {"url": url})

    # ---- images ----
    def images_missing_alt(self, page: int = 1, per_page: int = 50) -> dict[str, Any]:
        self.need("media")
        return self._call("GET", "media", {"missing_alt": 1, "page": page, "per_page": per_page})

    def set_alt(self, image_id: int, alt: str) -> dict[str, Any]:
        self.need("media")
        return self._call("POST", "media", body={"id": image_id, "alt": alt})

    # ---- site-wide (administrator login) ----
    def set_files(self, robots_append: str | None = None, llms_txt: str | None = None) -> dict[str, Any]:
        self.need("files")
        return self._call("POST", "files", body={k: v for k, v in (("robots_append", robots_append), ("llms_txt", llms_txt)) if v is not None})

    def set_site_schema(self, nodes: list[dict[str, Any]]) -> dict[str, Any]:
        self.need("schema")
        return self._call("POST", "schema", body={"nodes": nodes})

    def set_settings(self, headers: list[str] | None = None, redirects: dict[str, str] | None = None) -> dict[str, Any]:
        self.need("settings")
        return self._call("POST", "settings", body={k: v for k, v in (("headers", headers), ("redirects", redirects)) if v is not None})
