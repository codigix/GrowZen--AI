"""Fix agent: turns audit problems that live in the site's CODE into real commits in the site's repository.

Only fixes that can be made safely and from real data are built in (each is a small, checked edit, not a free-form rewrite):
  no_localbusiness_schema          adds LocalBusiness structured data (name, address, phone from the project profile) to the page shell
  lighthouse:unused-javascript     loads each page's code only when the page is opened (route-level lazy loading in App.tsx)
  javascript_only                  answered by the pre-render step of the build (reported, not edited)
Everything else is listed with the reason it needs a developer or the server, never guessed at.

Delivery: "ask"  -> the fix goes to its own branch (growzen/seo-fixes); nothing reaches the live site until it is merged
          "auto" -> committed to the main branch (the host rebuilds); the earlier file is kept so it can be undone
Needs the site's files connected through GitHub (Website changes panel).
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from ..models import Business


class Skip(Exception):
    """This fix does not apply (the reason is shown)."""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _shell(paths: list[str], read) -> str:
    """The page shell of a single-page app: the index.html that holds <div id="root">."""
    cands = sorted((p for p in paths if p.endswith("index.html") and "node_modules" not in p), key=lambda p: (p.count("/"), p))
    for p in cands:
        raw = read(p)
        if raw and b'id="root"' in raw:
            return p
    raise Skip("No page shell (index.html with an app root) was found in the site's files.")


def _schema(ctx: dict[str, Any]) -> dict[str, str]:
    b: Business = ctx["b"]
    p = _shell(ctx["paths"], ctx["read"])
    html = ctx["read"](p).decode("utf-8", "replace")
    if re.search(r'"@type"\s*:\s*"(LocalBusiness|Store|ClothingStore|[A-Za-z]*Business)"', html):
        raise Skip("The page shell already has business structured data.")
    if not (b.name and b.website):
        raise Skip("The project needs a name and a website address first.")
    data: dict[str, Any] = {"@context": "https://schema.org", "@type": "LocalBusiness", "name": b.name, "url": b.website}
    if b.phone:
        data["telephone"] = b.phone
    if b.address:
        addr: dict[str, Any] = {"@type": "PostalAddress", "streetAddress": b.address}
        if getattr(b, "city", None):
            addr["addressLocality"] = b.city
        data["address"] = addr
    if b.description:
        data["description"] = " ".join(b.description.split())[:300]
    tag = '    <script type="application/ld+json">' + json.dumps(data, ensure_ascii=False).replace("</", "<\\/") + "</script>\n"
    if "</head>" not in html:
        raise Skip("The page shell has no </head>.")
    return {p: html.replace("</head>", tag + "  </head>", 1)}


def _lazy(ctx: dict[str, Any]) -> dict[str, str]:
    paths = ctx["paths"]
    app = next((p for p in paths if re.search(r"(^|/)src/App\.(tsx|jsx)$", p)), None)
    if not app:
        raise Skip("No App.tsx was found.")
    src = ctx["read"](app).decode("utf-8", "replace")
    if "lazy(" in src:
        raise Skip("The routes already load lazily.")
    keep = {"Home"}  # the home page stays in the first download: it is what most visitors and the speed test open
    pat = re.compile(r'^import\s+([A-Z][A-Za-z0-9_]*)\s+from\s+(["\'])(\./pages/[^"\']+)\2;?[ \t]*$', re.M)
    found = [m for m in pat.finditer(src) if m.group(1) not in keep]
    if len(found) < 3:
        raise Skip("The page imports are not in the usual form.")
    if src.count("<Routes") != 1 or src.count("</Routes>") != 1:
        raise Skip("The routes are not in one <Routes> block.")
    consts = "\n".join(f'const {m.group(1)} = lazy(() => import("{m.group(3)}"));' for m in found)
    out = pat.sub(lambda m: "" if m.group(1) not in keep else m.group(0), src)
    imps = list(re.finditer(r"^import\b.*?['\"];?[ \t]*$", out, re.M | re.S))
    if not imps:
        raise Skip("No imports found.")
    out = out[:imps[-1].end()] + "\n\n" + consts + "\n" + out[imps[-1].end():]
    out = 'import { lazy, Suspense } from "react";\n' + out
    out = out.replace("<Routes", '<Suspense fallback={<div style={{ minHeight: "60vh" }} />}>\n<Routes', 1).replace("</Routes>", "</Routes>\n</Suspense>", 1)
    out = re.sub(r"\n{3,}", "\n\n", out)
    return {app: out}


def _prerender(ctx: dict[str, Any]) -> dict[str, str]:
    if any(p.endswith("scripts/prerender.mjs") for p in ctx["paths"]):
        raise Skip("The pre-render step is in the build already; a new audit after the next deploy confirms it.")
    raise Skip("Needs the pre-render step in the build (see the SEO autopilot notes).")


FIXERS = {"no_localbusiness_schema": ("Add LocalBusiness structured data", _schema), "lighthouse:unused-javascript": ("Load each page's code only when it is opened", _lazy),
          "javascript_only": ("Pre-render the pages", _prerender)}
WHY_NOT = {"lighthouse:cache-insight": "Cache lifetimes are set by the web server (nginx), not in the site's code.",
           "lighthouse:image-delivery-insight": "Images need to be compressed or resized, which needs the image files and a build step.",
           "lighthouse:render-blocking-insight": "Needs a developer to decide which styles and scripts can load later.",
           "lighthouse:cls-culprits-insight": "Needs the images and boxes to get fixed sizes: a design decision per page.",
           "lighthouse:layout-shifts": "Needs the images and boxes to get fixed sizes: a design decision per page.",
           "lighthouse:valid-source-maps": "A build setting, and only matters for debugging.", "lighthouse:errors-in-console": "Needs the browser console errors read by a developer."}


def _site(db: Session, b: Business):
    from . import html_deploy as hd, site_changes as sc
    row = sc._integration(db, b)
    dep = hd.for_site(b.website, sc._deploy_of(row)) if row else None
    if dep is None or dep.name != "github":
        raise Skip("The fix agent needs the site's files connected through GitHub (Website changes panel).")
    return dep


def plan(db: Session, b: Business) -> list[dict[str, Any]]:
    """Every audit problem, what the agent can do about it, and what it already did."""
    from . import seo_autopilot as sa
    done = (b.seo_autopilot or {}).get("fixes") or {}
    out, seen = [], set()
    for i in sa._issues(db, b):
        code = i.get("code") or ""
        if code in seen or i.get("level") not in ("critical", "serious"):
            continue
        seen.add(code)
        out.append({"code": code, "title": i.get("title"), "level": i.get("level"), "can_fix": code in FIXERS, "what": FIXERS[code][0] if code in FIXERS else None,
                    "why_not": None if code in FIXERS else WHY_NOT.get(code, "Needs a developer."), "done": done.get(code)})
    return out


def run(db: Session, b: Business, mode: str) -> dict[str, Any]:
    from . import seo_autopilot as sa
    dep = _site(db, b)
    dep.check()
    paths = dep.list_paths()
    ctx = {"b": b, "paths": paths, "read": dep.read}
    todo = [p for p in plan(db, b) if p["can_fix"] and not p["done"]]
    files: dict[str, str] = {}
    notes, applied = [], []
    before: dict[str, str] = {}
    for p in todo:
        try:
            edit = FIXERS[p["code"]][1](ctx)
        except Skip as exc:
            notes.append(f"{p['title']}: {exc}")
            continue
        for path, new in edit.items():
            if path not in before:
                before[path] = (dep.read(path) or b"").decode("utf-8", "replace")
            ctx["read"] = (lambda orig, cur: (lambda q: cur[q].encode("utf-8") if q in cur else orig(q)))(dep.read, {**files, path: new})
            files[path] = new
        applied.append(p)
    if not files:
        return {"done": 0, "note": "; ".join(notes)[:300] or "No code fix is due."}
    day = datetime.now(timezone.utc).strftime("%Y%m%d")
    branch = None if mode == "auto" else f"growzen/seo-fixes-{day}"
    msg = "SEO: " + "; ".join(FIXERS[p["code"]][0] for p in applied)
    result = dep.write({k: v.encode("utf-8") for k, v in files.items()}, msg, branch=branch)
    fixes = dict((b.seo_autopilot or {}).get("fixes") or {})
    link = f"https://github.com/{dep.repo}/compare/{dep.branch}...{branch}?expand=1" if branch else None
    pr = None
    if branch:  # the pull request is opened for you; when the token cannot, the compare link below does the same in one click
        try:
            body = "Prepared by the SEO autopilot from the site audit.\n\n" + "\n".join(f"- {FIXERS[p['code']][0]} ({p['title']})" for p in applied) + "\n\nNothing is live until this is merged."
            pr = dep.open_pr(branch, msg[:120], body)
        except Exception:  # noqa: BLE001
            pr = None
    for p in applied:
        fixes[p["code"]] = {"at": _now(), "where": branch or dep.branch, "mode": mode, "compare": pr or link, "pr": pr, "files": sorted(files), "merged": not branch}
    if not branch:
        fixes["_undo"] = {"at": _now(), "message": msg, "before": before}
    b.seo_autopilot = {**(b.seo_autopilot or {}), "fixes": fixes}
    db.add(b)
    db.commit()
    where = (f"on branch {branch} and opened a pull request: {pr} . Review and merge it" if pr else f"on branch {branch}: open {link} and press Create pull request, then merge it") if branch else "on the main branch: the host is rebuilding the site"
    return {"done": len(applied), "note": f"{len(applied)} code fix{'es' if len(applied) != 1 else ''} ({', '.join(FIXERS[p['code']][0] for p in applied)}) committed {where}." + (f" Skipped: {'; '.join(notes)}" if notes else "")}


def undo(db: Session, b: Business) -> str:
    """Put back the files as they were before the last fix committed straight to main."""
    dep = _site(db, b)
    u = ((b.seo_autopilot or {}).get("fixes") or {}).get("_undo")
    if not u:
        raise Skip("There is no fix committed to the main branch to undo.")
    dep.check()
    dep.write({k: v.encode("utf-8") for k, v in u["before"].items()}, "SEO: undo " + u["message"][:80])
    fixes = {k: v for k, v in b.seo_autopilot["fixes"].items() if k != "_undo" and v.get("at") != None and not v.get("merged")}
    b.seo_autopilot = {**b.seo_autopilot, "fixes": fixes}
    db.add(b)
    db.commit()
    return "The files were put back as they were."
