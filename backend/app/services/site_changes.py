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

import logging
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import httpx
from bs4 import BeautifulSoup
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Business, SiteChange, SiteIntegration
from . import crypto
from .net import site_client

logger = logging.getLogger("seo.site_changes")
BRIDGE_FILE = Path(__file__).resolve().parent.parent / "assets" / "growzen-seo-bridge.php"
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
    return {"status": r.status_code, "title": (soup.title.string or "").strip() if soup.title and soup.title.string else "", "description": (d.get("content") or "").strip() if d else "",
            "keywords": (k.get("content") or "").strip() if k else ""}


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
def _apply_wordpress(db: Session, b: Business, ch: SiteChange) -> None:
    base, auth = _wp(_integration(db, b))
    with site_client(30) as c:
        got = c.get(f"{base}/wp-json/growzen/v1/seo", params={"url": ch.url}, auth=auth)
        if got.status_code != 200:
            raise RuntimeError(f"The site could not find the page ({got.status_code}): {got.text[:120]}")
        ch.before = {**(ch.before or {}), **{k: got.json().get(k) or "" for k in FIELDS}}
        body = {"url": ch.url, **{k: v for k, v in (ch.fields or {}).items() if k in FIELDS and v}}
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
    return out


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


def _edit_seo_component(src: str, title: str, desc: str) -> str:
    """Set title and description on the page's <SEO ... /> (react-helmet) component; add the component when the page has none."""
    q = lambda v: v.replace("\\", "\\\\").replace('"', "&quot;")  # noqa: E731
    m = re.search(r"<SEO\b[^>]*?/>|<SEO\b[^>]*?>", src, re.S)
    if m:
        tag = m.group(0)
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
    dep.write({f: (json.dumps(new, indent=2, ensure_ascii=False) + "\n").encode("utf-8")}, f"SEO: update title and description of /rent/{slug}/")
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
    new = _edit_seo_component(src, title.strip(), ((ch.fields or {}).get("description") or "").strip())
    if "@@SEO@@" in new:  # a relative import path from the page to the SEO component
        a, c = f.rsplit("/", 1)[0].split("/"), seo.rsplit(".", 1)[0].split("/")
        while a and c and a[0] == c[0] and len(c) > 1:
            a, c = a[1:], c[1:]
        new = new.replace("@@SEO@@", ("../" * len(a) or "./") + "/".join(c))
    if new == src:
        raise RuntimeError("The page already has these values.")
    ch.before = {**(ch.before or {}), "_file": f, "_source": src, "_spa": True}
    dep.write({f: new.encode("utf-8")}, f"SEO: update title and description of {urlsplit(ch.url).path or '/'}")
    ch.note = f"Edited the SEO component in {f}." + (" The host rebuilds the site: the page changes after the deploy (a few minutes)." if dep.rebuilds else "")
    return True


def _apply_git(db: Session, b: Business, ch: SiteChange) -> None:
    from . import html_deploy as hd
    row = _integration(db, b)
    dep = hd.for_site(b.website, _deploy_of(row))
    for path in _html_path_candidates(ch.url):
        raw = dep.read(path)
        if raw is not None:
            html = raw.decode("utf-8", "replace")
            now = read_live(ch.url)
            ch.before = {**(ch.before or {}), "title": now["title"], "description": now["description"], "_file": path, "_source": html}
            new = edit_html(html, ch.fields or {})
            if new == html:
                raise RuntimeError("The page file already has these values.")
            dep.write({path: new.encode("utf-8")}, f"SEO: update title and description of {urlsplit(ch.url).path or '/'}")
            ch.note = f"Edited {path}." + (" The host rebuilds the site, so the page changes in a few minutes." if dep.rebuilds else "")
            return
    if _apply_source(dep, ch, b):
        return
    raise RuntimeError("No HTML file and no editable React page was found for this address in the site's files.")


APPLIERS = {"wordpress": _apply_wordpress, "git": _apply_git}


# ---------------------------------------------------------------------------------------------------------- the queue
def propose(db: Session, b: Business, url: str, plan: dict[str, Any]) -> SiteChange | None:
    """A change for one page from its SEO plan, with what the live page has now. None when the page already says this."""
    live = read_live(url)
    fields = {"title": (plan.get("title") or "").strip(), "description": (plan.get("description") or "").strip(),
              "focus_keyword": (plan.get("primary") if isinstance(plan.get("primary"), str) else (plan.get("primary") or {}).get("keyword", "")) or ""}
    if fields["title"] and not 30 <= len(fields["title"]) <= 62 and len(live.get("title") or "") >= 30:
        fields["title"] = ""  # a plan's title that is too short or too long is never put on a page that has a proper one
    fields = {k: v for k, v in fields.items() if v}
    if not fields or (_norm(live["title"]) == _norm(fields.get("title", live["title"])) and _norm(live["description"]) == _norm(fields.get("description", live["description"]))):
        return None
    open_ = db.scalar(select(SiteChange).where(SiteChange.business_id == b.id, SiteChange.url == url, SiteChange.status.in_(("pending", "applied", "manual"))))
    if open_ is not None:
        open_.fields, open_.before = fields, {"title": live["title"], "description": live["description"]}
        db.commit()
        return open_
    ch = SiteChange(business_id=b.id, url=url, fields=fields, before={"title": live["title"], "description": live["description"]}, status="pending")
    db.add(ch)
    db.commit()
    return ch


def verify(db: Session, ch: SiteChange) -> bool:
    live = read_live(ch.url)
    if (ch.before or {}).get("_spa") and not live["title"].strip().lower().startswith(_norm((ch.fields or {}).get("title") or "")[:12]):
        ch.note = (ch.note or "").split(" The live page")[0] + " This page is built in the browser, so the checker cannot read the new title from the server; open the page after the deploy to confirm."
        db.commit()
        return False
    f = ch.fields or {}
    ok = live["status"] == 200 and (not f.get("title") or _norm(live["title"]) == _norm(f["title"])) and (not f.get("description") or _norm(live["description"]) == _norm(f["description"]))
    ch.verified_at = _now() if ok else None
    if ok:
        ch.status = "verified"
        ch.note = (ch.note or "").split(" The live page")[0] + " The live page now shows it."
    else:
        ch.note = (ch.note or "").split(" The live page")[0] + f" The live page still shows: “{live['title'][:70]}”. A page cache or a rebuild may need a few minutes: check again."
    db.commit()
    return ok


def apply(db: Session, b: Business, ch: SiteChange) -> SiteChange:
    caps = capabilities(db, b)
    ch.method = caps["method"] if caps["can_apply"] else "manual"
    if not caps["can_apply"]:
        ch.status, ch.note = "manual", "Not applied: " + " ".join(caps["needs"])[:300]
        db.commit()
        return ch
    try:
        APPLIERS[ch.method](db, b, ch)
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
        if "already has these values" in str(exc):  # nothing to write: the site files already say it, so this is done, not failed
            ch.status, ch.note, ch.applied_at = "applied", "The site files already have these values: nothing to change.", ch.applied_at or _now()
            db.commit()
            verify(db, ch)
        else:
            ch.status, ch.note = "failed", str(exc)[:300]
            db.commit()
    _plan_status(db, b, ch)
    return ch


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
    if ch.status not in ("applied", "verified", "failed") or not ch.before:
        ch.note = "Nothing to undo."
        return ch
    back = {k: v for k, v in ch.before.items() if k in FIELDS}
    try:
        if ch.method == "wordpress":
            base, auth = _wp(_integration(db, b))
            with site_client(30) as c:
                c.post(f"{base}/wp-json/growzen/v1/seo", json={"url": ch.url, **{k: back.get(k, "") for k in ("title", "description")}}, auth=auth).raise_for_status()
        elif ch.method == "git" and ch.before.get("_file") and ch.before.get("_source"):
            from . import html_deploy as hd
            hd.for_site(b.website, _deploy_of(_integration(db, b))).write({ch.before["_file"]: ch.before["_source"].encode("utf-8")}, "SEO: undo the change")
        else:
            raise RuntimeError("This change was not applied by the software, so there is nothing to undo here.")
        ch.status, ch.note = "reverted", "Put back what the page had before."
    except Exception as exc:  # noqa: BLE001
        ch.note = f"Could not undo: {str(exc)[:200]}"
    db.commit()
    _plan_status(db, b, ch)
    return ch


def watchdog(db: Session, b: Business) -> int:
    """Look again at what the software changed in the last 3 days. A page that now answers with an error (or, on a normal page, has no title at all) is put back at once. Returns how many were undone."""
    n = 0
    since = _now() - timedelta(days=3)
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


def public(ch: SiteChange) -> dict[str, Any]:
    return {"id": ch.id, "url": ch.url, "fields": ch.fields, "before": {k: v for k, v in (ch.before or {}).items() if not k.startswith("_")}, "method": ch.method, "status": ch.status, "note": ch.note,
            "applied_at": ch.applied_at.isoformat() if ch.applied_at else None, "verified_at": ch.verified_at.isoformat() if ch.verified_at else None}
