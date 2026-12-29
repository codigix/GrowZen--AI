"""Changing the SEO of existing pages on the project's own website, safely.

A change is PREPARED (what the page has now, what it should have), APPLIED through the site's connection, then READ BACK from the live page. A change that does not show on the
live page is reported as failed, and every applied change keeps what the page had so it can be undone.

How a change reaches a site (the first that works):
  wordpress  the GrowZen SEO Bridge file (assets/growzen-seo-bridge.php) on the site + the WordPress application password saved for blog publishing; sets the Rank Math / Yoast fields
  git        a static-HTML site whose files are reached through a deployment adapter (GitHub, GitLab, Netlify, FTP, SFTP): the <title> and meta description of that page's HTML file are edited
  manual     every other site (Next.js, React, Wix, Shopify, ...): the exact code to paste is shown, and the page is read back once it is pasted
Nothing here posts to Google or a social network.
"""
from __future__ import annotations

import hashlib
import logging
import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import httpx
from bs4 import BeautifulSoup
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Business, ReactSiteConnection, SiteChange, SiteIntegration
from . import crypto
from .net import site_client

logger = logging.getLogger("seo.site_changes")
BRIDGE_DIR = Path(__file__).resolve().parent.parent / "assets" / "growzen-seo-bridge"
BRIDGE_FILE = BRIDGE_DIR / "growzen-seo-bridge.php"  # the plugin's main file: its header holds the version


def bridge_zip() -> bytes:
    """The plugin folder as growzen-seo-bridge.zip (upload it in Plugins > Add New > Upload Plugin)."""
    import io, zipfile
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted(BRIDGE_DIR.rglob("*")):
            if p.is_file() and "__pycache__" not in p.parts:
                z.write(p, "growzen-seo-bridge/" + p.relative_to(BRIDGE_DIR).as_posix())
    return buf.getvalue()
FIELDS = ("title", "description", "focus_keyword")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _norm(s: Any) -> str:
    return " ".join(str(s or "").split()).strip().lower()


def read_live(url: str) -> dict[str, Any]:
    """What the live page says now (title, description, status). A cache-busting query keeps a page cache from answering with the old copy."""
    sep = "&" if "?" in url else "?"
    with site_client(25) as c:
        r = c.get(f"{url}{sep}gz={int(_now().timestamp())}", headers={"User-Agent": "Mozilla/5.0 (compatible; GrowZenCheck)", "Cache-Control": "no-cache"}, follow_redirects=True)
    soup = BeautifulSoup(r.text or "", "html.parser")
    d = soup.find("meta", attrs={"name": re.compile(r"^description$", re.I)})
    k = soup.find("meta", attrs={"name": re.compile(r"^keywords$", re.I)})
    keep = ("age", "cache-control", "cf-cache-status", "x-vercel-cache", "x-cache", "x-nextjs-cache", "x-served-by", "via", "server")
    return {"status": r.status_code, "title": (soup.title.string or "").strip() if soup.title and soup.title.string else "", "description": (d.get("content") or "").strip() if d else "",
            "keywords": (k.get("content") or "").strip() if k else "", "html": r.text or "", "headers": {h: r.headers[h] for h in keep if h in r.headers}, "final_url": str(r.url).split("gz=")[0].rstrip("?&")}


def _integration(db: Session, b: Business) -> SiteIntegration | None:
    return db.scalar(select(SiteIntegration).where(SiteIntegration.business_id == b.id))


def _wp(row: SiteIntegration) -> tuple[str, tuple[str, str]]:
    if not (row.username and row.secret_enc and row.base_url):
        raise RuntimeError("The WordPress login is not saved for this project.")
    return row.base_url.rstrip("/"), (row.username, crypto.unseal(row.secret_enc))


def _deploy_of(row: SiteIntegration | None) -> dict | None:
    from . import html_publisher as hp
    return hp.settings_of(row).get("deploy")


FILE_FIELDS = {
    "github": ("repo", "branch", "token"), "gitlab": ("project", "branch", "base_url", "token"), "netlify": ("site", "token"),
    "ftp": ("host", "port", "user", "root", "tls", "password"), "sftp": ("host", "port", "user", "root", "password"),
}


def connect_files(db: Session, b: Business, adapter: str, f: dict[str, Any]) -> dict[str, Any]:
    """Save how the site's files are reached (GitHub, GitLab, Netlify, FTP, SFTP) after a real test; secrets are stored encrypted."""
    from . import html_deploy as hd
    from . import html_publisher as hp
    if adapter not in FILE_FIELDS:
        raise ValueError("Choose GitHub, GitLab, Netlify, FTP or SFTP.")
    if not b.website:
        raise ValueError("Add the project's website first.")
    row = _integration(db, b)
    old = (_deploy_of(row) or {}) if row else {}
    same = old.get("adapter") == adapter
    cfg: dict[str, Any] = {"adapter": adapter}
    for k in FILE_FIELDS[adapter]:
        v = f.get(k)
        if isinstance(v, str):
            v = v.strip()
        if v in (None, ""):
            continue
        cfg[k] = int(v) if k == "port" else v
    if adapter in ("ftp", "sftp"):
        cfg["host"] = str(cfg.get("host", "")).removeprefix("ftp://").removeprefix("sftp://").strip("/")
        cfg.setdefault("port", 22 if adapter == "sftp" else 21)
    if not cfg.get("token") and not cfg.get("password") and same:
        for k in ("token", "password"):  # keep the saved secret when the form leaves it empty
            if old.get(f"{k}_enc"):
                cfg[k] = crypto.unseal(old[f"{k}_enc"])
    try:
        dep = hd.for_site(b.website, cfg)
        msg = dep.check()
    except hd.DeployError as exc:
        raise ValueError(str(exc).replace(" (in the server's deployment configuration)", '').replace('deployment is missing:', 'connection needs these fields filled in:')) from exc
    stored = {k: v for k, v in cfg.items() if k not in hd.SECRET_KEYS}
    for k in hd.SECRET_KEYS:
        if cfg.get(k):
            stored[f"{k}_enc"] = crypto.seal(cfg[k])
    if adapter == "sftp" and getattr(dep, "host_key", None):
        stored["host_key"] = dep.host_key
    if row is None:
        row = SiteIntegration(business_id=b.id, status="not_connected", platform="static")
        db.add(row)
    elif row.platform in (None, "unknown"):
        row.platform = "static"
    s = dict(hp.settings_of(row))
    s.setdefault("website_url", b.website)
    s["deploy"] = stored
    row.config = {**(row.config or {}), hp.KEY: s}
    db.commit()
    return {"ok": True, "message": msg, "adapter": adapter}


def bridge_state(row: SiteIntegration) -> dict[str, Any]:
    """Is the GrowZen SEO Bridge on the WordPress site? Asked with the saved login."""
    try:
        base, auth = _wp(row)
        with site_client(20) as c:
            r = c.get(f"{base}/wp-json/growzen/v1/ping", auth=auth)
        if r.status_code == 200:
            return {"installed": True, **{k: v for k, v in r.json().items() if k in ("version", "rank_math", "yoast")}}
        return {"installed": False, "note": "The bridge file is not on the site yet." if r.status_code == 404 else f"The site answered {r.status_code} (check the saved login)."}
    except Exception as exc:  # noqa: BLE001
        return {"installed": False, "note": str(exc)[:160]}


_BRIDGE_SEEN: dict[int, tuple[float, str]] = {}


def bridge_has(db: Session, b: Business, minimum: str = "1.2") -> bool:
    """Is a WordPress bridge of at least this version on the site? Asked at most every 10 minutes (the board and the work count ask often)."""
    import time
    row = _integration(db, b)
    if row is None or row.status != "connected" or not (row.platform == "wordpress" or row.method == "wordpress"):
        return False
    hit = _BRIDGE_SEEN.get(b.id)
    if hit is None or time.monotonic() - hit[0] > 600:
        st = bridge_state(row)
        hit = (time.monotonic(), str(st.get("version") or "") if st.get("installed") else "")
        _BRIDGE_SEEN[b.id] = hit
    key = lambda v: tuple(int(x) for x in re.findall(r"\d+", v)[:2]) or (0,)  # noqa: E731
    return bool(hit[1]) and key(hit[1]) >= key(minimum)


SECURITY_HEADERS = {"hsts": "strict-transport-security", "xfo": "x-frame-options", "nosniff": "x-content-type-options", "referrer": "referrer-policy", "permissions": "permissions-policy"}


def missing_security_headers(url: str) -> list[str]:
    """Which of the safe security headers the live site does not send now (CSP is never in this list: a person sets it)."""
    with site_client(25) as c:
        r = c.get(url)
    have = {k.lower() for k in r.headers.keys()}
    return [k for k, h in SECURITY_HEADERS.items() if h not in have and not (k == "hsts" and not str(r.url).startswith("https"))]


def push_security_headers(db: Session, b: Business) -> dict[str, Any]:
    """WordPress with bridge 1.2: turn on the security headers the site lacks, then read the site again to confirm. Returns {sent, confirmed, still_missing, note}."""
    row = _integration(db, b)
    if not b.website or not bridge_has(db, b, "1.2"):
        return {"sent": [], "note": "The WordPress bridge 1.2 is not on the site."}
    miss = missing_security_headers(b.website)
    if not miss:
        return {"sent": [], "still_missing": [], "note": "The site already sends every safe security header."}
    base, auth = _wp(row)
    with site_client(30) as c:
        cur = c.get(f"{base}/wp-json/growzen/v1/settings", auth=auth)
        if cur.status_code != 200:
            return {"sent": [], "note": f"The site refused the settings ({cur.status_code}): the saved WordPress login must be an administrator."}
        on = sorted(set((cur.json() or {}).get("headers") or []) | set(miss))
        r = c.post(f"{base}/wp-json/growzen/v1/settings", json={"headers": on}, auth=auth)
        if r.status_code != 200:
            return {"sent": [], "note": f"WordPress refused the headers ({r.status_code}): {r.text[:120]}"}
    left = missing_security_headers(b.website)
    return {"sent": miss, "still_missing": left, "note": f"Turned on {len(miss) - len(left)} of {len(miss)} security headers." + (f" Still not sent: {', '.join(left)} (a cache or the host may remove them)." if left else " Confirmed on the live site.")}


def bridge_version() -> str:
    """The version of the bridge file this server hands out (its header line)."""
    import re
    m = re.search(r"^\s*\*\s*Version:\s*([\d.]+)", BRIDGE_FILE.read_text(encoding="utf-8", errors="ignore"), re.M)
    return m.group(1) if m else "?"


def bridge_check(db: Session, b: Business) -> dict[str, Any]:
    """Asks the site now whether the bridge file is uploaded and current. Nothing is changed on the site."""
    row = _integration(db, b)
    if row is None or not (row.platform == "wordpress" or row.method == "wordpress"):
        return {"ok": False, "state": "not_wordpress", "message": "This project is not connected to WordPress, so it needs no bridge file."}
    if row.status != "connected":
        return {"ok": False, "state": "not_connected", "message": "Connect WordPress first (site address, user and application password): the check uses that login."}
    st = bridge_state(row)
    want = bridge_version()
    if not st.get("installed"):
        return {"ok": False, "state": "missing", "want": want, "message": (st.get("note") or "The bridge file is not on the site.") + " Install the new plugin (download growzen-seo-bridge.zip in Website changes, then Plugins > Add New > Upload Plugin > Activate). Older single-file copy: remove it from wp-content/mu-plugins/ (directly in that folder), then check again."}
    have = str(st.get("version") or "")
    def key(v: str) -> tuple[int, ...]:
        return tuple(int(x) for x in re.findall(r"\d+", v)) or (0,)
    if key(have) < key(want):
        return {"ok": False, "state": "old", "version": have, "want": want, "message": f"The bridge on the site is version {have}; this server has {want}. Download the new file and upload it again, over the old one."}
    seo = "Rank Math" if st.get("rank_math") else "Yoast" if st.get("yoast") else None
    return {"ok": True, "state": "ok", "version": have, "want": want, "seo_plugin": seo,
            "message": f"Confirmed: the bridge (version {have}) is on the site and answers." + (f" {seo} was found." if seo else " Neither Rank Math nor Yoast was found, so the title, description and focus keyword are saved in the bridge's own fields.")}


def capabilities(db: Session, b: Business) -> dict[str, Any]:
    """How changes can reach this project's website right now, and what is missing."""
    row = _integration(db, b)
    out: dict[str, Any] = {"website": b.website, "platform": (row.platform if row else None) or "unknown", "method": "manual", "can_apply": False, "needs": [], "detected": (row.detected if row else None)}
    if not b.website:
        return {**out, "needs": ["Add the project's website first."]}
    if row is None:
        return {**out, "needs": ["Connect the website below (WordPress login, or GitHub, GitLab, Netlify, FTP or SFTP). The connection is shared with blog publishing."]}
    if row.platform == "wordpress" or row.method == "wordpress":
        out["method"] = "wordpress"
        if row.status != "connected":
            out["needs"].append("Connect WordPress (site address, user and application password) below.")
        else:
            br = bridge_state(row)
            out["bridge"] = br
            if br["installed"]:
                out["can_apply"] = True
            else:
                out["needs"].append("Upload the GrowZen SEO Bridge file to the site (download it below): " + (br.get("note") or ""))
        return out
    if row.method == "shopify" or row.platform == "shopify":
        if row.method == "shopify" and row.secret_enc and row.base_url:
            return {**out, "method": "shopify", "can_apply": True}
        out["needs"].append("Connect the store with an Admin API access token (Project settings, Blogs or Website connection) so page, product and collection titles and descriptions can be written.")
        return out
    if row.method == "webflow" or row.platform == "webflow":
        if row.method == "webflow" and row.secret_enc and (row.config or {}).get("site_id"):
            return {**out, "method": "webflow", "can_apply": True}
        out["needs"].append("Connect the Webflow site with an API token (Project settings, Website connection) so page titles and descriptions can be written.")
        return out
    try:
        from . import html_deploy as hd
        dep = hd.for_site(b.website, _deploy_of(row))
        if dep.name != "manual":
            out.update(method="git", can_apply=True, adapter=dep.name, rebuilds=dep.rebuilds)
            return out
    except Exception as exc:  # noqa: BLE001
        out["needs"].append(f"The deployment is not usable: {str(exc)[:140]}")
    if row.platform == "static":
        out["needs"].append("Connect the site's files (GitHub, GitLab, Netlify, FTP or SFTP) below so its pages can be edited. Until then the code is prepared for you to paste; the page is checked after you do.")
    else:
        out["needs"].append("This site (Next.js, React, Wix, Shopify or similar) has no connection that can edit its pages. The code is prepared for you to paste; the page is checked after you do.")
    return out


# ---------------------------------------------------------------------------------------------------------- appliers
class _Batch:
    """Edits of one run are collected here and written as ONE commit (one deploy). Reads see what is already queued, so two edits of the same file build on each other."""

    def __init__(self, dep):
        self.dep, self.files, self.ids = dep, {}, []

    def read(self, path):
        return self.files[path] if path in self.files else self.dep.read(path)

    def write(self, files, message):
        self.files.update(files)

    def __getattr__(self, name):
        return getattr(self.dep, name)


_BATCH: dict[int, _Batch] = {}


def begin_batch(b: Business) -> None:
    _BATCH[b.id] = _Batch(None)  # the deployer is attached by the first edit


def _deployer(db: Session, b: Business):
    from . import html_deploy as hd
    batch = _BATCH.get(b.id)
    if batch is None:
        return hd.for_site(b.website, _deploy_of(_integration(db, b)))
    if batch.dep is None:
        batch.dep = hd.for_site(b.website, _deploy_of(_integration(db, b)))
    return batch


def end_batch(db: Session, b: Business) -> dict[str, int]:
    """One commit for everything queued, then each change is checked on the live page. A failed commit fails every queued change with the reason."""
    batch = _BATCH.pop(b.id, None)
    if batch is None or not batch.ids:
        return {"applied": 0, "failed": 0}
    rows = [db.get(SiteChange, i) for i in batch.ids]
    try:
        batch.dep.write(batch.files, f"SEO: update the head of {len(rows)} page{'s' if len(rows) != 1 else ''}")
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        for ch in (db.get(SiteChange, i) for i in batch.ids):
            ch.status, ch.note = "failed", f"The one commit for this run failed: {str(exc)[:200]}"
            db.commit()
        return {"applied": 0, "failed": len(rows)}
    n = bad = 0
    for ch in rows:
        ch.applied_at, ch.status = _now(), "applied"
        ch.note = (ch.note or "").replace(" Queued for this run's single commit.", "")
        db.commit()
        verify(db, ch)
        _plan_status(db, b, ch)
        if ch.status == "failed":
            bad += 1
        else:
            n += 1
    return {"applied": n, "failed": bad}


def _apply_wordpress(db: Session, b: Business, ch: SiteChange) -> None:
    base, auth = _wp(_integration(db, b))
    with site_client(30) as c:
        got = c.get(f"{base}/wp-json/growzen/v1/seo", params={"url": ch.url}, auth=auth)
        if got.status_code != 200:
            raise RuntimeError(f"The site could not find the page ({got.status_code}): {got.text[:120]}")
        ch.before = {**(ch.before or {}), **{k: got.json().get(k) or "" for k in FIELDS}}
        body = {"url": ch.url, **{k: v for k, v in (ch.fields or {}).items() if k in FIELDS and v}}
        from . import head_spec
        want = {k: v for k, v in (ch.fields or {}).items() if k in head_spec.HEAD_FIELDS and v}
        if want:
            ping = c.get(f"{base}/wp-json/growzen/v1/ping", auth=auth)
            ver = (ping.json().get("version") if ping.status_code == 200 else "") or "0"
            if tuple(int(x) for x in re.findall(r"\d+", ver)[:2] or [0]) >= (1, 1):
                body["head"] = want
            else:  # an older bridge ignores these values: they are not sent, and the change says so
                ch.before = {**(ch.before or {}), "_skipped": list(want)}
                ch.note = f"Not set, because the GrowZen SEO Bridge on the site is version {ver} (1.1 is needed): {', '.join(head_spec.LABELS[k] for k in want)}. Download the new bridge file from Website changes and upload it again."
        r = c.post(f"{base}/wp-json/growzen/v1/seo", json=body, auth=auth)
        if r.status_code != 200:
            raise RuntimeError(f"WordPress refused the change ({r.status_code}): {r.text[:140]}")


def _html_path_candidates(url: str) -> list[str]:
    p = urlsplit(url).path.strip("/")
    return ["index.html"] if not p else [f"{p}/index.html", f"{p}.html", p]


def edit_html(html: str, fields: dict[str, Any]) -> str:
    """The page's HTML with the title and meta description set; the rest of the file is left byte for byte."""
    out = html
    title, desc = (fields.get("title") or "").strip(), (fields.get("description") or "").strip()
    esc = lambda v: v.replace("&", "&amp;").replace('"', "&quot;").replace("<", "&lt;")  # noqa: E731
    if title:
        if re.search(r"<title[^>]*>[\s\S]*?</title>", out, re.I):
            out = re.sub(r"<title[^>]*>[\s\S]*?</title>", lambda _m: f"<title>{esc(title)}</title>", out, count=1, flags=re.I)
        else:
            out = re.sub(r"</head>", lambda _m: f"<title>{esc(title)}</title>\n</head>", out, count=1, flags=re.I)
    if desc:
        tag = f'<meta name="description" content="{esc(desc)}">'
        pat = re.compile(r"<meta\s+[^>]*name=[\"']description[\"'][^>]*>", re.I)
        out = pat.sub(lambda _m: tag, out, count=1) if pat.search(out) else re.sub(r"</head>", lambda _m: f"{tag}\n</head>", out, count=1, flags=re.I)
    from . import head_spec
    return head_spec.edit_head_html(out, fields)  # canonical, share tags, Twitter card, structured data


def strip_brand(title: str, name: str | None) -> str:
    """The page component appends " | <site name>" itself, so a brand already at the end of the title ("... | vastrbhushan Rental") is taken off."""
    first = re.escape((name or "").split()[0]) if name else ""
    if not first:
        return title
    return re.sub(r"(\s*[|\-\u2013\u2014]\s*" + first + r"\b[^|\-\u2013\u2014]*)+\s*$", "", title, flags=re.I).strip()


def _route_file(dep, app_src: str, app_path: str, path: str, paths: list[str]) -> str | None:
    """The component file that renders a route of a React app: <Route path="/x" element={<Comp />} /> plus the import of Comp."""
    base = app_path.rsplit("/", 1)[0] if "/" in app_path else ""
    want = "/" + path.strip("/")
    m = re.search(r"<Route\s+[^>]*?path=[\"']" + re.escape(want) + r"/?[\"'][^>]*?element=\{\s*<\s*([A-Za-z0-9_]+)", app_src) or \
        re.search(r"<Route\s+[^>]*?element=\{\s*<\s*([A-Za-z0-9_]+)[^>]*>\s*\}[^>]*?path=[\"']" + re.escape(want) + r"/?[\"']", app_src)
    if want == "/" and not m:
        m = re.search(r"<Route\s+[^>]*?(?:index|path=[\"']/[\"'])[^>]*?element=\{\s*<\s*([A-Za-z0-9_]+)", app_src)
    if not m:
        return None
    comp = m.group(1)
    imp = re.search(r"import\s+" + comp + r"\s+from\s+[\"']([^\"']+)[\"']", app_src)
    if not imp:  # routes loaded lazily: const Comp = lazy(() => import("./pages/Comp"))
        imp = re.search(r"\b" + comp + r"\s*=\s*(?:React\.)?lazy\(\s*\(\)\s*=>\s*import\(\s*[\"']([^\"']+)[\"']", app_src)
    if not imp:
        return None
    rel = imp.group(1)
    parts = [x for x in (base + "/" + rel).replace("./", "").split("/") if x]
    out: list[str] = []
    for x in parts:
        if x == "..":
            if out:
                out.pop()
        else:
            out.append(x)
    stem = "/".join(out)
    return next((stem + e for e in (".tsx", ".jsx", ".ts", ".js", "/index.tsx", "/index.jsx") if stem + e in paths), None)


def _edit_seo_component(src: str, title: str, desc: str, extra: dict[str, Any] | None = None) -> str:
    """Set title and description on the page's <SEO ... /> (react-helmet) component; add the component when the page has none. `extra`: the other head values the component takes,
    by its own property names ({"ogImage": "https://..."}); a property the page already sets is replaced (text values) or left alone (structured data)."""
    q = lambda v: v.replace("\\", "\\\\").replace('"', "&quot;")  # noqa: E731
    m = re.search(r"<SEO\b[^>]*?/>|<SEO\b[^>]*?>", src, re.S)
    if m:
        tag = m.group(0)
        for prop, val in (extra or {}).items():
            if isinstance(val, (list, dict)):
                if not re.search(r"\s" + prop + r"=", tag):
                    tag = re.sub(r"<SEO\b", lambda _m: "<SEO " + prop + "={" + json.dumps(val, ensure_ascii=False) + "}", tag, count=1)  # added only when the page sets none
                continue
            pat = re.compile(r"(\s)" + prop + r"=(?:\"[^\"]*\"|\{[^}]*\})")
            tag = pat.sub(lambda mm: f'{mm.group(1)}{prop}="{q(str(val))}"', tag, count=1) if pat.search(tag) else re.sub(r"<SEO\b", lambda _m: f'<SEO {prop}="{q(str(val))}"', tag, count=1)
        for prop, val in (("title", title), ("description", desc)):
            if not val:
                continue
            pat = re.compile(r"(\s)" + prop + r"=(?:\"[^\"]*\"|\{[^}]*\})")
            tag = pat.sub(lambda mm: f'{mm.group(1)}{prop}="{q(val)}"', tag, count=1) if pat.search(tag) else re.sub(r"<SEO\b", lambda _m: f'<SEO {prop}="{q(val)}"', tag, count=1)
        return src[:m.start()] + tag + src[m.end():]
    ret = re.search(r"return\s*\(\s*\n(\s*)(<[A-Za-z][^>\n]*>)\s*\n", src)
    imports = list(re.finditer(r"^import\b.*?['\"];?[ \t]*$", src, re.M | re.S))
    if not (ret and imports):
        raise RuntimeError("This page has no SEO component and its layout is not one that can be edited safely.")
    el = f'{ret.group(1)}  <SEO title="{q(title)}" description="{q(desc)}" />\n'
    out = src[:ret.end()] + el + src[ret.end():]
    last = list(re.finditer(r"^import\b.*?['\"];?[ \t]*$", out, re.M | re.S))[-1]
    if not re.search(r"import\s+SEO\b", out):
        out = out[:last.end()] + "\nimport SEO from '" + _seo_import(out) + "';" + out[last.end():]
    return out


def _seo_import(_src: str) -> str:
    return "@@SEO@@"


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _apply_category(dep, ch: SiteChange, b: Business, slug: str, paths: list[str]) -> bool:
    """A /rent/<category>/ page has no file of its own: one component renders every category from src/seo-category.json, so its title and description are edited there."""
    import json
    f = next(p for p in paths if p.endswith("src/seo-category.json"))
    data = json.loads(dep.read(f).decode("utf-8", "replace") or "{}")
    if slug not in data:
        raise RuntimeError(f"The category “{slug}” is not in {f}.")
    title = strip_brand((ch.fields or {}).get("title") or "", b.name).strip()
    desc = ((ch.fields or {}).get("description") or "").strip()
    new = {**data, slug: {**data[slug], **({"title": title} if title else {}), **({"description": desc} if desc else {})}}
    if new == data:
        raise RuntimeError("The page already has these values.")
    ch.before = {**(ch.before or {}), "_file": f, "_source": json.dumps(data, indent=2, ensure_ascii=False), "_spa": True}
    out = json.dumps(new, indent=2, ensure_ascii=False) + "\n"
    ch.before["_after_sha"] = _sha(out)
    dep.write({f: out.encode("utf-8")}, f"SEO: update title and description of /rent/{slug}/")
    ch.note = f"Edited the category entry in {f}." + (" The host rebuilds the site: the page changes after the deploy (a few minutes)." if dep.rebuilds else "")
    return True


def _apply_source(dep, ch: SiteChange, b: Business) -> bool:
    """A React app with no HTML file per page: edit the SEO component in the page's source file, commit it, the host rebuilds."""
    paths = dep.list_paths()
    app = next((p for p in paths if re.search(r"(^|/)src/App\.(tsx|jsx)$", p)), None)
    seo = next((p for p in paths if re.search(r"(^|/)src/components/(common/)?SEO\.(tsx|jsx)$", p)), None)
    if not app or not seo:
        return False
    cat = re.fullmatch(r"/rent/([a-z0-9-]+)/?", urlsplit(ch.url).path or "")
    if cat and any(p.endswith("src/seo-category.json") for p in paths):
        return _apply_category(dep, ch, b, cat.group(1), paths)
    app_src = dep.read(app).decode("utf-8", "replace")
    f = _route_file(dep, app_src, app, urlsplit(ch.url).path or "/", paths)
    if not f:
        return False
    src = dep.read(f).decode("utf-8", "replace")
    brand = re.escape((b.name or "").split()[0]) if b.name else ""
    title = strip_brand((ch.fields or {}).get("title") or "", b.name)
    from . import head_spec
    props = head_spec.supported_props((dep.read(seo) or b"").decode("utf-8", "replace"))
    want = {k: v for k, v in (ch.fields or {}).items() if k in head_spec.HEAD_FIELDS and v}
    extra = {props[k]: v for k, v in want.items() if k in props}
    left = [head_spec.LABELS[k] for k in want if k not in props]
    new = _edit_seo_component(src, title.strip(), ((ch.fields or {}).get("description") or "").strip(), extra)
    if "@@SEO@@" in new:  # a relative import path from the page to the SEO component
        a, c = f.rsplit("/", 1)[0].split("/"), seo.rsplit(".", 1)[0].split("/")
        while a and c and a[0] == c[0] and len(c) > 1:
            a, c = a[1:], c[1:]
        new = new.replace("@@SEO@@", ("../" * len(a) or "./") + "/".join(c))
    if new == src:
        raise RuntimeError("The page already has these values.")
    ch.before = {**(ch.before or {}), "_file": f, "_source": src, "_spa": True}
    ch.before["_after_sha"] = _sha(new)
    dep.write({f: new.encode("utf-8")}, f"SEO: update title and description of {urlsplit(ch.url).path or '/'}")
    ch.note = f"Edited the SEO component in {f}." + (f" Also set: {', '.join(head_spec.LABELS[k] for k in want if k in props)}." if extra else "") + \
              (f" Not set (this site's SEO component has no place for it): {', '.join(left)}." if left else "") + (" The host rebuilds the site: the page changes after the deploy (a few minutes)." if dep.rebuilds else "")
    return True


class NotEditable(RuntimeError):
    """The page's head is set somewhere the software does not edit (the site's own admin, or code that builds it): not a failure, a person changes it there."""


def _apply_next(dep, ch: SiteChange, b: Business) -> bool:
    """A Next.js (App Router) site: the title and description are set in the route's own metadata (its page.tsx, or the layout.tsx beside a client page), then committed; the host rebuilds."""
    paths = dep.list_paths()
    if not any(re.fullmatch(r"next\.config\.(m?js|ts|cjs)", p) for p in paths):
        return False
    from . import head_spec, next_meta
    files, why = next_meta.candidates(paths, urlsplit(ch.url).path or "/")
    if not files:
        raise NotEditable(why + " The text of such pages (for example blog articles) is set in the site's own admin, not in its code.")
    f = ch.fields or {}
    title, desc = (f.get("title") or "").strip(), (f.get("description") or "").strip()
    last = ""
    for path in files:
        src = dep.read(path).decode("utf-8", "replace")
        try:
            new, done = next_meta.edit(src, title, desc)
        except ValueError as exc:
            last = str(exc)
            continue
        if new == src:
            raise RuntimeError("The page already has these values.")
        ch.before = {**(ch.before or {}), "_file": path, "_source": src, "_after_sha": _sha(new)}
        dep.write({path: new.encode("utf-8")}, f"SEO: update title and description of {urlsplit(ch.url).path or '/'}")
        left = [head_spec.LABELS[k] for k in head_spec.HEAD_FIELDS if f.get(k)]
        ch.note = f"Edited the metadata in {path} ({' and '.join(done)})." + (" The site's own page settings already add the canonical address and share tags from the title and description." if left else "") + \
                  (" The host rebuilds the site: the page changes after the deploy (a few minutes)." if dep.rebuilds else "")
        return True
    if "no metadata of its own" in last or not last:
        raise NotEditable("This page's title and description are built by the site's code from its own settings (for example the Blog title in the site admin), so they are not edited from here. Change them in the site's admin settings.")
    raise RuntimeError(f"{last} (looked in: {', '.join(files)}).")


def _apply_git(db: Session, b: Business, ch: SiteChange) -> None:
    dep = _deployer(db, b)
    for path in _html_path_candidates(ch.url):
        raw = dep.read(path)
        if raw is not None:
            html = raw.decode("utf-8", "replace")
            now = read_live(ch.url)
            ch.before = {**(ch.before or {}), "title": now["title"], "description": now["description"], "_file": path, "_source": html}
            from . import head_spec
            fields, skipped = dict(ch.fields or {}), []
            if path == "index.html" and head_spec.is_shell(html):  # the shell is served for every route: an address-specific tag here would be wrong on all the other pages
                skipped = [k for k in head_spec.PAGE_ONLY if k in fields]
                fields = {k: v for k, v in fields.items() if k not in skipped}
            ch.before["_skipped"] = skipped
            new = edit_html(html, fields)
            if new == html:
                raise RuntimeError("The page file already has these values.")
            ch.before["_after_sha"] = _sha(new)
            dep.write({path: new.encode("utf-8")}, f"SEO: update title and description of {urlsplit(ch.url).path or '/'}")
            ch.note = f"Edited {path}." + (f" Not written, because this file is served for every page of the site: {', '.join(head_spec.LABELS[k] for k in skipped)}." if skipped else "") + (" The host rebuilds the site, so the page changes in a few minutes." if dep.rebuilds else "")
            return
    if _apply_source(dep, ch, b) or _apply_next(dep, ch, b):
        return
    raise RuntimeError("No HTML file and no editable React or Next.js page was found for this address in the site's files.")


def _react_article(db: Session, b: Business, url: str):
    """(connection, slug) when the address is a blog article of the project's connected React.js website: its title and description live in the site's blog data, reached through the blog API."""
    conn = db.scalar(select(ReactSiteConnection).where(ReactSiteConnection.business_id == b.id))
    if conn is None or conn.status != "connected" or not conn.publish_endpoint or not conn.api_base_url:
        return None
    parts = [p for p in (urlsplit(url).path or "").split("/") if p]
    prefix = (urlsplit(conn.blog_url or "").path or "").strip("/") or "blog"
    return (conn, parts[-1]) if len(parts) == 2 and parts[0] == prefix else None


def _apply_react(db: Session, b: Business, ch: SiteChange) -> None:
    from . import react_site
    hit = _react_article(db, b, ch.url)
    if hit is None:
        raise NotEditable("This article is not on the connected website's blog.")
    f = ch.fields or {}
    try:
        r = react_site.set_seo(hit[0], hit[1], (f.get("title") or "").strip() or None, (f.get("description") or "").strip() or None)
    except react_site.ReactSiteError as exc:
        raise RuntimeError(str(exc)) from exc
    ch.before = {**(ch.before or {}), "title": r["old"]["title"] or "", "description": r["old"]["description"] or "", "_react": {"id": r["id"], "keys": r["keys"], "slug": hit[1]}}
    ch.note = f"Changed the SEO title and description of article {r['id']} through the website's blog API and read them back from it."


SHOPIFY_KINDS = {"pages": "page", "products": "product", "collections": "collection"}


def paste_where(platform: str | None, url: str) -> str:
    """Where to paste a prepared change on a hosted platform (the menu path in its own admin), so a site without a connection still gets a clear next step. Empty for other platforms."""
    from . import fix_examples as fe
    key = fe._platform_key(platform)
    path = (fe.WHERE.get("meta") or {}).get(key)
    if not path or key in ("generic", "spa", "nextjs", "wordpress"):
        return ""
    page = (urlsplit(url).path.strip("/").rsplit("/", 1)[-1].replace("-", " ") or "Home").title()
    return " Where to paste it: " + path.replace("{page}", page) + ". The page is checked afterwards."


def shopify_target(url: str) -> tuple[str, str, str | None]:
    """(kind, handle, blog handle) of a store address: /pages/<h>, /products/<h>, /collections/<h> or /blogs/<blog>/<h>. NotEditable for the home page and anything else."""
    parts = [x for x in (urlsplit(url).path or "/").split("/") if x]
    if len(parts) == 2 and parts[0] in SHOPIFY_KINDS:
        return SHOPIFY_KINDS[parts[0]], parts[1], None
    if len(parts) == 3 and parts[0] == "blogs":
        return "article", parts[2], parts[1]
    raise NotEditable("Shopify keeps the home page title and description in Online Store > Preferences, which the API cannot write. Change it there.")


def _apply_shopify(db: Session, b: Business, ch: SiteChange) -> None:
    """Search-engine title and description of a Shopify page, product, collection or blog article, written through the Admin API (the same `global` SEO fields the admin's Search engine listing box edits)."""
    import httpx
    from . import site_adapters as sa
    row = _integration(db, b)
    kind, handle, blog = shopify_target(ch.url)
    f = ch.fields or {}
    seo = {k: v for k, v in (("metafields_global_title_tag", (f.get("title") or "").strip()), ("metafields_global_description_tag", (f.get("description") or "").strip())) if v}
    if not seo:
        raise NotEditable("This change has no title or description for Shopify to store.")
    base, hdr, ver = row.base_url.rstrip("/"), sa._shop_headers(crypto.unseal(row.secret_enc)), sa.SHOPIFY_API_VERSION
    api = f"{base}/admin/api/{ver}"
    try:
        with site_client(30) as c:
            def one(path: str, key: str, **q) -> dict | None:
                r = c.get(f"{api}/{path}", headers=hdr, params={**q, "limit": 1})
                if r.status_code in (401, 403):
                    raise RuntimeError("Shopify refused the token: it needs write_content (pages, articles) and write_products (products, collections). Reconnect the store.")
                r.raise_for_status()
                rows = r.json().get(key) or []
                return rows[0] if rows else None
            if kind == "article":
                bl = next((x for x in (c.get(f"{api}/blogs.json", headers=hdr).json().get("blogs") or []) if x.get("handle") == blog), None)
                hit, put_path, wrap = (one(f"blogs/{bl['id']}/articles.json", "articles", handle=handle), "blogs/%s/articles/{id}.json" % bl["id"], "article") if bl else (None, "", "")
            elif kind == "page":
                hit, put_path, wrap = one("pages.json", "pages", handle=handle), "pages/{id}.json", "page"
            elif kind == "product":
                hit, put_path, wrap = one("products.json", "products", handle=handle), "products/{id}.json", "product"
            else:
                hit = one("custom_collections.json", "custom_collections", handle=handle)
                put_path, wrap = "custom_collections/{id}.json", "custom_collection"
                if hit is None:
                    hit, put_path, wrap = one("smart_collections.json", "smart_collections", handle=handle), "smart_collections/{id}.json", "smart_collection"
            if hit is None:
                raise NotEditable(f"Shopify has no {kind} with the address name '{handle}'.")
            ch.before = {**(ch.before or {}), "title": hit.get("metafields_global_title_tag") or "", "description": hit.get("metafields_global_description_tag") or "", "_shopify": {"id": hit["id"], "kind": kind}}
            r = c.put(f"{api}/{put_path.format(id=hit['id'])}", headers=hdr, json={wrap: {"id": hit["id"], **seo}})
            if r.status_code >= 400:
                raise RuntimeError(f"Shopify refused the change ({r.status_code}): {r.text[:160]}")
    except httpx.HTTPError as exc:
        raise RuntimeError(f"Could not reach Shopify: {str(exc)[:120]}") from exc
    ch.note = f"Changed the search engine title and description of the Shopify {kind} '{handle}' and will read the live page to confirm."


def _apply_webflow(db: Session, b: Business, ch: SiteChange) -> None:
    """The SEO title and description of a static Webflow page (Page settings > SEO settings), written through the Data API; the site is published afterwards so the page shows them."""
    import httpx
    from . import site_adapters as sa
    row = _integration(db, b)
    f = ch.fields or {}
    new = {k: v for k, v in (("title", (f.get("title") or "").strip()), ("description", (f.get("description") or "").strip())) if v}
    if not new:
        raise NotEditable("This change has no title or description for Webflow to store.")
    token, site_id = crypto.unseal(row.secret_enc), (row.config or {}).get("site_id")
    try:
        with site_client(30) as c:
            page = sa.webflow_page_for(sa.webflow_pages(c, token, site_id), urlsplit(ch.url).path)
            if page is None:
                raise NotEditable("Webflow has no static page at this address. Pages made from a CMS collection (blog posts, products) are edited in their collection item, not here.")
            old = page.get("seo") or {}
            ch.before = {**(ch.before or {}), "title": old.get("title") or "", "description": old.get("description") or "", "_webflow": {"id": page["id"]}}
            r = c.patch(f"{sa.WEBFLOW_API}/pages/{page['id']}", headers=sa._wf_headers(token), json={"seo": {"title": new.get("title", old.get("title") or ""), "description": new.get("description", old.get("description") or "")}})
            if r.status_code in (401, 403):
                raise RuntimeError("Webflow refused the change: the token needs the pages:write permission. Make a new token and reconnect.")
            if r.status_code >= 400:
                raise RuntimeError(f"Webflow refused the change ({r.status_code}): {r.text[:160]}")
    except httpx.HTTPError as exc:
        raise RuntimeError(f"Could not reach Webflow: {str(exc)[:120]}") from exc
    except sa.AdapterError as exc:
        raise RuntimeError(str(exc)) from exc
    row.config = {**(row.config or {}), "unpublished": True}
    note = webflow_publish(db, b)
    ch.note = f"Changed the SEO title and description of the Webflow page. {note}"


def webflow_publish(db: Session, b: Business) -> str:
    """Publish the Webflow site when edits are waiting. Webflow allows one publish a minute: when it says wait, the edits stay marked and the next run publishes them."""
    import httpx
    from . import site_adapters as sa
    row = _integration(db, b)
    if row is None or row.method != "webflow" or not (row.config or {}).get("unpublished"):
        return ""
    token, site_id = crypto.unseal(row.secret_enc), (row.config or {}).get("site_id")
    try:
        with site_client(30) as c:
            s = c.get(f"{sa.WEBFLOW_API}/sites/{site_id}", headers=sa._wf_headers(token))
            s.raise_for_status()
            ids = [d["id"] for d in (s.json().get("customDomains") or []) if d.get("id")]
            r = c.post(f"{sa.WEBFLOW_API}/sites/{site_id}/publish", headers=sa._wf_headers(token), json={"customDomains": ids, "publishToWebflowSubdomain": not ids})
            if r.status_code == 429:
                return "Webflow allows one publish a minute: the next run publishes it."
            if r.status_code in (401, 403):
                return "The token cannot publish (it needs sites:write): publish the site in Webflow."
            if r.status_code >= 400:
                return f"Publishing answered {r.status_code}: publish the site in Webflow."
    except httpx.HTTPError as exc:
        return f"Could not publish now ({str(exc)[:80]}): the next run tries again."
    row.config = {k: v for k, v in (row.config or {}).items() if k != "unpublished"}
    db.commit()
    return "The site was published."


APPLIERS = {"wordpress": _apply_wordpress, "git": _apply_git, "react": _apply_react, "shopify": _apply_shopify, "webflow": _apply_webflow}


# ---------------------------------------------------------------------------------------------------------- the queue
def _ga_id(db: Session, b: Business) -> str | None:
    """The Google Analytics measurement ID (G-XXXX) of the project's connected GA4 property for its website. Asked once a week and remembered, also when there is none."""
    from . import ga4
    mem = (b.seo_autopilot or {}).get("analytics") or {}
    at = mem.get("at")
    if at and (_now() - datetime.fromisoformat(at)).days < 7:
        return mem.get("id")
    gid = None
    try:
        if b.connection is not None and b.website:
            host = ga4.host_of(b.website)
            chosen, _seen = ga4.match_properties(ga4.Ga4(b.connection), {host})
            if chosen:
                gid = ga4.Ga4(b.connection).measurement_id(chosen[0]["property"], host)
    except Exception:  # noqa: BLE001 - Analytics not connected or not answering: no tag is installed
        gid = None
    b.seo_autopilot = {**(b.seo_autopilot or {}), "analytics": {"id": gid, "at": _now().isoformat()}}
    db.commit()
    return gid


def _checks_of(url: str, live: dict[str, Any]) -> dict | None:
    from . import page_checks
    try:
        return page_checks.of_html(url, live["status"], live.get("html") or "")
    except Exception:  # noqa: BLE001 - a page that cannot be analysed is simply not measured
        return None


def propose(db: Session, b: Business, url: str, plan: dict[str, Any]) -> SiteChange | None:
    """A change for one page from its SEO plan, with what the live page has now. None when the page already says this."""
    if urlsplit(url).query:
        return None  # ?page=2, ?tag=… are views of one page, not pages of their own
    if plan.get("new_page"):
        return None  # a plan for a page that is not on the website: there is nothing to change (new pages are never made by the automation)
    from . import site_guard
    if not site_guard.same_host(url, b.website):
        return None  # a plan collected from an earlier address of the site
    live = read_live(url)
    if live["status"] != 200:
        return None  # the page does not answer: there is nothing on it to change
    fields = {"title": (plan.get("title") or "").strip(), "description": (plan.get("description") or "").strip(),
              "focus_keyword": (plan.get("primary") if isinstance(plan.get("primary"), str) else (plan.get("primary") or {}).get("keyword", "")) or ""}
    if fields["title"] and not 30 <= len(fields["title"]) <= 62 and len(live.get("title") or "") >= 30:
        fields["title"] = ""  # a plan's title that is too short or too long is never put on a page that has a proper one
    fields = {k: v for k, v in fields.items() if v}
    from . import head_spec
    try:  # the rest of what the page's head needs (canonical, share tags, Twitter card, structured data): only what is missing or wrong
        head = head_spec.build(url, live.get("html") or "", b, fields.get("title") or live["title"], fields.get("description") or live["description"], analytics_id=_ga_id(db, b))
    except Exception:  # noqa: BLE001 - a page that cannot be read for its head still gets its title and description
        head = {}
    fields.update(head)
    if not fields or (_norm(live["title"]) == _norm(fields.get("title", live["title"])) and _norm(live["description"]) == _norm(fields.get("description", live["description"])) and not head):
        return None
    open_ = db.scalar(select(SiteChange).where(SiteChange.business_id == b.id, SiteChange.url == url, SiteChange.status.in_(("pending", "applied", "manual"))))
    if open_ is not None:
        open_.fields, open_.before = fields, {"title": live["title"], "description": live["description"], "_checks": _checks_of(url, live)}
        db.commit()
        return open_
    ch = SiteChange(business_id=b.id, url=url, fields=fields, before={"title": live["title"], "description": live["description"], "_checks": _checks_of(url, live)}, status="pending")
    db.add(ch)
    db.commit()
    return ch


def stale_reason(ch: SiteChange, live: dict[str, Any], hours_since_applied: float) -> str | None:
    """Why the live page still shows the old text although the change is in the site's files: the most likely cause from what the page and its headers say. None while the deploy has had
    less than an hour (it may simply still be building)."""
    if hours_since_applied < 1:
        return None
    f, h = ch.fields or {}, {k.lower(): str(v) for k, v in (live.get("headers") or {}).items()}
    want = f.get("title") or ""
    sent, got = urlsplit(ch.url), urlsplit(live.get("final_url") or ch.url)
    if got.netloc.lower().removeprefix("www.") != sent.netloc.lower().removeprefix("www.") or got.path.rstrip("/") != sent.path.rstrip("/"):
        return f"The address redirects to {live.get('final_url')}, so the page that was checked is not the page that was edited."
    html = live.get("html") or ""
    text = re.sub(r"<(script|style)\b[\s\S]*?</\1>|<[^>]+>", " ", html)
    if len(" ".join(text.split())) < 200 and "<script" in html:
        return "The page is drawn in the browser: the HTML the server sends has almost no text, so its title and description never reach search engines or this check. It needs pre-rendering (server-side rendering)."
    cache = [f"{k}: {v}" for k, v in h.items() if (k in ("cf-cache-status", "x-vercel-cache", "x-cache", "x-nextjs-cache") and re.search(r"hit|stale", v, re.I)) or (k == "age" and v.isdigit() and int(v) > 600)]
    if cache:
        return "The page is answered from a cache (" + "; ".join(cache[:2]) + "), so it still shows the old copy. Clear the host or CDN cache, or wait for it to expire."
    if want and _norm(want)[:25] and _norm(want)[:25] in _norm(live.get("title") or "") and _norm(live.get("title") or "") != _norm(want):
        return f"The live title contains the new one but adds text: the site's template appends '{(live.get('title') or '')[len(want):].strip(' |-–')[:40]}'. Shorten the new title or change the template."
    return "The new text is in the site's files but not on the live page. Check that the latest deploy includes this commit (the deploy status is on the Problem tracker)."


def verify(db: Session, ch: SiteChange) -> bool:
    live = read_live(ch.url)
    if (ch.before or {}).get("_spa") and not live["title"].strip().lower().startswith(_norm((ch.fields or {}).get("title") or "")[:12]):
        ch.note = (ch.note or "").split(" The live page")[0] + " This page is built in the browser, so the checker cannot read the new title from the server; open the page after the deploy to confirm."
        db.commit()
        return False
    f = ch.fields or {}
    ok = live["status"] == 200 and (not f.get("title") or _norm(live["title"]) == _norm(f["title"])) and (not f.get("description") or _norm(live["description"]) == _norm(f["description"]))
    from . import head_spec
    if ok:  # the rest of the head: each value that was set must be on the live page (a page the browser draws cannot be read from its HTML: those values are noted, not failed)
        seen = head_spec.read_head(live.get("html") or "", ch.url)
        miss = [head_spec.LABELS[k] for k in head_spec.HEAD_FIELDS if f.get(k) and k not in (ch.before or {}).get("_skipped", []) and (
            (k == "jsonld" and not {n.get("@type") for n in f[k]} <= set(seen["schema_types"])) or (k == "analytics_id" and f[k] not in (live.get("html") or ""))
            or (k not in ("jsonld", "analytics_id") and _norm(seen.get(k)) != _norm(f[k])))]
        if miss and (ch.before or {}).get("_spa"):
            ch.note = (ch.note or "").split(" The live page")[0] + f" Could not confirm from the page's HTML (the browser draws this page): {', '.join(miss)}."
        elif miss:
            ok = False
            ch.note = (ch.note or "").split(" The live page")[0] + f" The live page does not show yet: {', '.join(miss)}."
            db.commit()
            return False
    ch.verified_at = _now() if ok else None
    if ok:
        from . import page_checks
        before = (ch.before or {}).get("_checks")
        after = _checks_of(ch.url, live)
        if before and after:  # which Page SEO checks this change turned green
            ch.before = {**ch.before, "_result": page_checks.compare(before, after)}
        ch.status = "verified"
        ch.note = (ch.note or "").split(" The live page")[0] + " The live page now shows it."
    else:
        age = ((_now() - ch.applied_at).total_seconds() / 3600) if ch.applied_at else 0
        why = stale_reason(ch, live, age)
        ch.note = (ch.note or "").split(" The live page")[0] + f" The live page still shows: “{live['title'][:70]}”. " + (f"Likely cause: {why}" if why else "A page cache or a rebuild may need a few minutes: check again.")
    db.commit()
    return ok


def apply(db: Session, b: Business, ch: SiteChange) -> SiteChange:
    caps = capabilities(db, b)
    react = _react_article(db, b, ch.url) is not None
    ch.method = "react" if react else (caps["method"] if caps["can_apply"] else "manual")
    if not caps["can_apply"] and not react:
        ch.status, ch.note = "manual", ("Not applied: " + " ".join(caps["needs"])[:300] + paste_where(caps.get("platform"), ch.url))[:600]
        db.commit()
        return ch
    try:
        APPLIERS[ch.method](db, b, ch)
        if ch.method == "git":  # the record of this change goes into the site's own repository, in the same commit as the change when the run is batched
            from . import site_ledger
            was = (ch.status, ch.applied_at)
            ch.status, ch.applied_at = "applied", ch.applied_at or _now()  # the record says what the commit does; the row's own state is set below, as before
            try:
                site_ledger.record(_deployer(db, b), ch, b.website)
            finally:
                ch.status, ch.applied_at = was
        if ch.method == "wordpress":  # the record goes onto the WordPress site itself (bridge 1.3+); older bridges keep the database's record
            from . import site_ledger
            wp = site_ledger.wp_ledger(db, b)
            if wp is not None:
                was = (ch.status, ch.applied_at)
                ch.status, ch.applied_at = "applied", ch.applied_at or _now()
                try:
                    site_ledger.record(wp, ch, b.website)
                finally:
                    ch.status, ch.applied_at = was
        if ch.method == "git" and b.id in _BATCH:  # written later, with the rest of the run, in one commit
            _BATCH[b.id].ids.append(ch.id)
            ch.note = (ch.note or "") + " Queued for this run's single commit."
            db.commit()
            return ch
        ch.applied_at, ch.status = _now(), "applied"
        db.commit()
        verify(db, ch)
        if ch.status == "applied" and ch.method == "wordpress":
            ch.status = "failed"
            ch.note += " WordPress saved the values but the page does not show them yet: the theme or SEO plugin may not use these fields."
            db.commit()
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        ch = db.get(SiteChange, ch.id)
        if isinstance(exc, NotEditable):
            ch.status, ch.note = "manual", str(exc)[:300]
            db.commit()
        elif "already has these values" in str(exc):  # nothing to write: the site files already say it, so this is done, not failed
            ch.status, ch.note, ch.applied_at = "applied", "The site files already have these values: nothing to change.", ch.applied_at or _now()
            db.commit()
            verify(db, ch)
        else:
            ch.status, ch.note = "failed", str(exc)[:300]
            db.commit()
    _plan_status(db, b, ch)
    return ch


FOLLOW_UP_WAITS = (45, 90, 180, 300, 480)  # seconds between looks at the live page after an Apply (a deploy takes a few minutes)
_following: set[int] = set()


VERIFY_WINDOW_DAYS = 21  # a change that is still not on the live page after days is still worth looking at; it was 2 days, so older ones were never confirmed


def deploy_state(db: Session, b: Business, rerun: bool = True) -> dict[str, Any] | None:
    """Why applied changes might not be live: the state of the site's GitHub deploy. Looks at the newest Actions runs; when the latest one failed it is re-run once (failed jobs only,
    only when the token may) and the finding is kept on the project: {state, name, url, at, rerun, checked}. None when the site is not deployed from GitHub or has no workflow."""
    from . import html_deploy as hd
    row = _integration(db, b)
    if row is not None and getattr(row, "method", None) == "webflow":
        webflow_publish(db, b)  # edits that could not be published at once (Webflow allows one publish a minute) go out now
        return None
    dep = hd.for_site(b.website, _deploy_of(row)) if row else None
    if dep is None or getattr(dep, "name", "") != "github":
        return None
    try:
        runs = dep.deploy_runs()
    except Exception:  # noqa: BLE001 - GitHub not reachable now
        return None
    if not runs:
        return None
    top = runs[0]
    prev = (b.seo_autopilot or {}).get("deploy") or {}
    info: dict[str, Any] = {"state": top["state"], "name": top["name"], "url": top["url"], "at": top["at"], "checked": _now().isoformat(), "rerun": prev.get("rerun") if prev.get("run") == top["id"] else None, "run": top["id"]}
    if top["state"] == "failure" and rerun and info["rerun"] is None:
        try:
            info["rerun"] = "started" if dep.rerun_failed(top["id"]) else "not allowed: give the token Actions: Read and write, or re-run it on GitHub"
        except Exception:  # noqa: BLE001
            info["rerun"] = "not started"
    b.seo_autopilot = {**(b.seo_autopilot or {}), "deploy": info}
    db.add(b)
    db.commit()
    return info


def verify_waiting(db: Session, b: Business, only: list[int] | None = None) -> int:
    """Reads the live page of every applied change that is not confirmed yet. Returns how many are still waiting."""
    q = select(SiteChange).where(SiteChange.business_id == b.id, SiteChange.status == "applied", SiteChange.applied_at >= _now() - timedelta(days=VERIFY_WINDOW_DAYS)).order_by(SiteChange.id.desc())
    if only:
        q = q.where(SiteChange.id.in_(only))
    left = 0
    for ch in list(db.scalars(q.limit(80))):
        try:
            if not verify(db, ch):
                left += 1
        except Exception:  # noqa: BLE001 - a network blip leaves it waiting for the next look
            db.rollback()
            left += 1
    return left


def follow_up(business_id: int, ids: list[int]) -> None:
    """After Apply the software keeps looking at the live pages itself (deploy time), so nobody has to press Verify.
    One watcher per business; it stops when every change is confirmed or after the last wait."""
    import threading
    import time
    if not ids or business_id in _following:
        return
    _following.add(business_id)

    def run() -> None:
        from ..db import SessionLocal
        try:
            for wait in FOLLOW_UP_WAITS:
                time.sleep(wait)
                with SessionLocal() as s:
                    b = s.get(Business, business_id)
                    if b is None or verify_waiting(s, b, ids) == 0:
                        return
        except Exception:  # noqa: BLE001
            logger.exception("follow-up of applied changes failed")
        finally:
            _following.discard(business_id)

    threading.Thread(target=run, name=f"verify-changes-{business_id}", daemon=True).start()


def _plan_status(db: Session, b: Business, ch: SiteChange) -> None:
    """The Page SEO list shows a plan as "done" once its title and description are on the page, and back to "draft" when the change is undone or failed."""
    from ..models import PagePlan
    try:
        row = db.scalar(select(PagePlan).where(PagePlan.business_id == b.id, PagePlan.url == ch.url))
        if row is not None:
            row.status = "done" if ch.status in ("applied", "verified") else "draft"
            db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()


def revert(db: Session, b: Business, ch: SiteChange) -> SiteChange:
    """Put back what the page had before the change."""
    if ch.method == "git" and ch.status in ("applied", "verified", "failed") and not (ch.before or {}).get("_source"):  # (WordPress undo keeps using the old values saved on the row)
        res = revert_from_site(db, b, ch.url)  # the old file copy is no longer kept in our database: the site's own record is used
        if res.startswith("Put back"):
            ch.status, ch.note = "reverted", res
        else:
            ch.note = res
        db.commit()
        _plan_status(db, b, ch)
        return ch
    if ch.status not in ("applied", "verified", "failed") or not ch.before:
        ch.note = "Nothing to undo."
        return ch
    back = {k: v for k, v in ch.before.items() if k in FIELDS}
    try:
        if ch.method == "wordpress":
            base, auth = _wp(_integration(db, b))
            with site_client(30) as c:
                c.post(f"{base}/wp-json/growzen/v1/seo", json={"url": ch.url, **{k: back.get(k, "") for k in ("title", "description")}}, auth=auth).raise_for_status()
        elif ch.method == "react" and ch.before.get("_react"):
            from . import react_site
            hit = _react_article(db, b, ch.url)
            if hit is None:
                raise RuntimeError("The website's blog is no longer connected.")
            react_site.set_seo(hit[0], ch.before["_react"]["slug"], ch.before.get("title") or None, ch.before.get("description") or None)
        elif ch.method == "shopify" and ch.before.get("_shopify"):
            from . import site_adapters as sa
            row, tgt = _integration(db, b), ch.before["_shopify"]
            kind = tgt["kind"]
            put = {"page": "pages/{id}.json", "product": "products/{id}.json", "custom_collection": "custom_collections/{id}.json"}.get(kind)
            if kind in ("article", "collection") or put is None:
                raise RuntimeError("Put this one back in the Shopify admin (Search engine listing); the stored copy is in the change's history.")
            with site_client(30) as c:
                c.put(f"{row.base_url.rstrip('/')}/admin/api/{sa.SHOPIFY_API_VERSION}/{put.format(id=tgt['id'])}", headers=sa._shop_headers(crypto.unseal(row.secret_enc)),
                      json={kind: {"id": tgt["id"], "metafields_global_title_tag": back.get("title", ""), "metafields_global_description_tag": back.get("description", "")}}).raise_for_status()
        elif ch.method == "webflow" and ch.before.get("_webflow"):
            from . import site_adapters as sa
            row = _integration(db, b)
            token = crypto.unseal(row.secret_enc)
            with site_client(30) as c:
                c.patch(f"{sa.WEBFLOW_API}/pages/{ch.before['_webflow']['id']}", headers=sa._wf_headers(token), json={"seo": {"title": back.get("title", ""), "description": back.get("description", "")}}).raise_for_status()
            row.config = {**(row.config or {}), "unpublished": True}
            webflow_publish(db, b)
        elif ch.method == "git" and ch.before.get("_file") and ch.before.get("_source"):
            from . import html_deploy as hd
            dep = hd.for_site(b.website, _deploy_of(_integration(db, b)))
            f = ch.before["_file"]
            now = (dep.read(f) or b"").decode("utf-8", "replace")
            if ch.before.get("_after_sha") and _sha(now) != ch.before["_after_sha"]:  # the file was edited again after this change: putting the old copy back would erase those edits
                if f.endswith("seo-category.json"):
                    slug = (urlsplit(ch.url).path or "").strip("/").rsplit("/", 1)[-1]
                    old, cur = json.loads(ch.before["_source"] or "{}"), json.loads(now or "{}")
                    if slug in old:
                        cur[slug] = old[slug]
                    dep.write({f: (json.dumps(cur, indent=2, ensure_ascii=False) + "\n").encode("utf-8")}, "SEO: undo the change")
                else:
                    raise RuntimeError("The file was changed again after this edit, so putting the old copy back would erase those later changes. Undo it by hand.")
            else:
                dep.write({f: ch.before["_source"].encode("utf-8")}, "SEO: undo the change")
        else:
            raise RuntimeError("This change was not applied by the software, so there is nothing to undo here.")
        ch.status, ch.note = "reverted", "Put back what the page had before."
        if ch.method == "git":
            from . import site_ledger
            site_ledger.record(_deployer(db, b), ch, b.website)
    except Exception as exc:  # noqa: BLE001
        ch.note = f"Could not undo: {str(exc)[:200]}"
    db.commit()
    _plan_status(db, b, ch)
    return ch


def revert_from_site(db: Session, b: Business, url: str) -> str:
    """Undo a change using only the site's own record (.growzen/seo-changes.json): the title and description the page had before are written back by the same editors that wrote the change.
    Returns a short result line; raises nothing. The record gets the status "reverted"."""
    from . import site_ledger
    try:
        wp = site_ledger.wp_ledger(db, b) if (capabilities(db, b).get("method") == "wordpress") else None
        dep = wp if wp is not None else _deployer(db, b)
        data = site_ledger.load(dep)
        e = next((r for r in data.get("changes", []) if r.get("url") == url), None)
        if not e or e.get("status") not in ("applied", "verified", "failed"):
            return "The site's record has nothing to undo for this page."
        old = {k: v for k, v in (e.get("before") or {}).items() if k in ("title", "description") and v}
        if not old:
            return "The site's record has no earlier title or description for this page, so it cannot be put back."
        ghost = SiteChange(business_id=b.id, url=url, fields=old, before={}, method="wordpress" if wp is not None else "git", status="pending")
        if wp is not None:
            base, auth = _wp(_integration(db, b))
            with site_client(30) as c:
                c.post(f"{base}/wp-json/growzen/v1/seo", json={"url": url, **{k: (e.get("before") or {}).get(k, "") for k in ("title", "description")}}, auth=auth).raise_for_status()
        else:
            try:
                _apply_git(db, b, ghost)
            except RuntimeError as exc:
                if "already has these values" not in str(exc) and "already have these values" not in str(exc):
                    return f"Could not undo: {str(exc)[:200]}"
        ghost.status = "reverted"
        ghost.before = {k: v for k, v in (e.get("before") or {}).items()}
        ghost.fields, ghost.note, ghost.applied_at, ghost.verified_at = e.get("fields") or {}, "Put back what the page had before.", None, None
        site_ledger.record(dep, ghost, b.website)
        return "Put back what the page had before (read from the site's own record)."
    except Exception as exc:  # noqa: BLE001
        return f"Could not undo: {str(exc)[:200]}"


def watchdog(db: Session, b: Business) -> int:
    """Look again at what the software changed in the last 3 days. A page that now answers with an error (or, on a normal page, has no title at all) is put back at once. Returns how many were undone."""
    n = 0
    since = _now() - timedelta(days=3)
    from . import site_ledger
    led = site_ledger.snapshot(db, b)
    if led is not None:  # a Git site: its own record says what changed lately, and undo reads the same record
        for url, e in led.items():
            at = e.get("applied_at")
            if e.get("status") not in ("applied", "verified") or not at or datetime.fromisoformat(at) < since:
                continue
            try:
                live = read_live(url)
            except Exception:  # noqa: BLE001
                continue
            if live["status"] >= 400 or (live["status"] == 200 and not live["title"] and (e.get("before") or {}).get("title")):
                res = revert_from_site(db, b, url)
                logger.info("watchdog %s: %s", url, res)
                n += 1
        return n
    for ch in db.scalars(select(SiteChange).where(SiteChange.business_id == b.id, SiteChange.status.in_(("applied", "verified")), SiteChange.applied_at >= since)):
        try:
            live = read_live(ch.url)
        except Exception:  # noqa: BLE001  (a network blip is not proof the page broke)
            continue
        broke = live["status"] >= 400 or (live["status"] == 200 and not live["title"] and not (ch.before or {}).get("_spa") and (ch.before or {}).get("title"))
        if broke and ch.method:
            revert(db, b, ch)
            ch.note = f"Undone automatically: the live page answered {live['status']}" + (" with no title" if live["status"] == 200 else "") + ". " + (ch.note or "")
            db.commit()
            n += 1
    return n


def _snippet(ch: SiteChange) -> str:
    from . import head_spec
    f = ch.fields or {}
    return head_spec.snippet(f, f.get("title", ""), f.get("description", ""))


def public(ch: SiteChange) -> dict[str, Any]:
    return {"id": ch.id, "url": ch.url, "fields": ch.fields, "result": (ch.before or {}).get("_result"), "snippet": _snippet(ch), "before": {k: v for k, v in (ch.before or {}).items() if not k.startswith("_")}, "method": ch.method, "status": ch.status, "note": ch.note,
            "applied_at": ch.applied_at.isoformat() if ch.applied_at else None, "verified_at": ch.verified_at.isoformat() if ch.verified_at else None}
