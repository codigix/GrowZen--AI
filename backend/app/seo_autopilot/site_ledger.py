"""The record of what the SEO automation changed on a website, kept IN the website (its own repository), not in our database.

File: `.growzen/seo-changes.json` in the site's repository, written in the same commit as the change it describes:
  {"version": 1, "host": "example.com", "changes": [{"url", "status", "method", "fields", "before": {"title", "description", "_file"}, "note", "applied_at", "verified_at"}]}
The file travels with the site: a site that moves to a new address brings its own history, and a site that was never changed has none.
`record` is best-effort: the change itself never fails because the record could not be written. Sites without a Git connection (WordPress, manual) have no ledger yet.
"""
from __future__ import annotations

import json
from typing import Any
from urllib.parse import urlsplit

PATH = ".growzen/seo-changes.json"
_KEEP = ("title", "description", "_file")  # what an undo needs; the whole old file is NOT copied into the record


def _host(url: str) -> str:
    return (urlsplit(url if "//" in url else f"//{url}").hostname or "").lower().removeprefix("www.")


def _entry(ch) -> dict[str, Any]:
    return {
        "url": ch.url, "status": ch.status, "method": ch.method, "fields": ch.fields or {},
        "before": {k: v for k, v in (ch.before or {}).items() if k in _KEEP},
        "note": (ch.note or "")[:300],
        "applied_at": ch.applied_at.isoformat() if ch.applied_at else None,
        "verified_at": ch.verified_at.isoformat() if ch.verified_at else None,
    }


def load(dep) -> dict[str, Any]:
    """The ledger as the site has it now (a deployer, or a batch that sees what is already queued). Empty when the site has none."""
    raw = dep.read(PATH)
    if raw is None:
        return {"version": 1, "host": "", "changes": []}
    try:
        data = json.loads(raw.decode("utf-8", "replace"))
        return data if isinstance(data.get("changes"), list) else {"version": 1, "host": "", "changes": []}
    except ValueError:
        return {"version": 1, "host": "", "changes": []}


def merged(data: dict[str, Any], ch, site: str) -> dict[str, Any]:
    """The ledger with this change put in (one entry per page address; the newest state wins)."""
    new = _entry(ch)
    rows = [r for r in data.get("changes", []) if r.get("url") != ch.url] + [new]
    return {"version": 1, "host": _host(site) or data.get("host", ""), "changes": rows}


def record(dep, ch, site: str) -> bool:
    """Write this change's state into the site's ledger (queued into the run's single commit when `dep` is a batch). True when it was written."""
    try:
        cur = load(dep)
        out = merged(cur, ch, site)
        if out == cur:
            return False
        dep.write({PATH: (json.dumps(out, indent=2, ensure_ascii=False) + "\n").encode("utf-8")}, "SEO: record the change on the site")
        return True
    except Exception:  # noqa: BLE001 - the record must never break the change it describes
        return False


class WpLedger:
    """The ledger of a WordPress site, kept on the site itself by the GrowZen bridge (1.3+), shaped like a deployer so load/record work unchanged."""
    name = "wordpress"

    def __init__(self, row):
        self.row = row

    def _call(self, method: str, body: dict | None = None):
        from ..services import site_changes as sc
        from ..services.net import site_client  # noqa: PLC0415
        base, auth = sc._wp(self.row)
        with site_client(30) as c:
            if method == "GET":
                return c.get(f"{base}/wp-json/growzen/v1/ledger", auth=auth)
            return c.post(f"{base}/wp-json/growzen/v1/ledger", json=body, auth=auth)

    def read(self, path: str):
        r = self._call("GET")
        if r.status_code != 200:
            raise RuntimeError(f"ledger {r.status_code}")
        return json.dumps(r.json()).encode("utf-8")

    def write(self, files: dict[str, bytes], message: str, branch=None):
        r = self._call("POST", json.loads(files[PATH].decode("utf-8")))
        if r.status_code != 200:
            raise RuntimeError(f"ledger {r.status_code}")


def wp_ledger(db, b):
    """The WordPress ledger when the site has the bridge 1.3, else None."""
    from ..services import site_changes as sc
    if not sc.bridge_has(db, b, "1.3"):
        return None
    row = sc._integration(db, b)
    return WpLedger(row) if row is not None else None


def snapshot(db, b) -> dict[str, dict[str, Any]] | None:
    """What the site's own ledger says, as {page address: entry}: the automation's memory of what it already did on THIS website.
    None when the site has no Git connection (nothing is remembered then) or the files cannot be read right now."""
    try:
        from ..services import site_changes as sc
        caps = sc.capabilities(db, b)
        if not caps.get("can_apply"):
            return None
        if caps.get("method") == "wordpress":
            wp = wp_ledger(db, b)
            if wp is None:
                return None
            data = load(wp)
            return {r["url"]: r for r in data.get("changes", []) if r.get("url")}
        if caps.get("method") != "git":
            return None
        data = load(sc._deployer(db, b))
        return {r["url"]: r for r in data.get("changes", []) if r.get("url")}
    except Exception:  # noqa: BLE001
        return None
