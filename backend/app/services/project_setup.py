"""Project setup: everything a project needs before the SEO automation can work, as one checklist, and how its website can be connected.

Two parts, both from data the software already holds (nothing is guessed, a thing that was not measured is "not checked"):

* `plan_for(platform)`: for each kind of website, how GrowZen reaches it, what it can then change by itself, and what a person still does. `status` says how
  far the connection is built: "ready" (works today), "partial" (some of it works) or "planned" (no connector yet: the code is prepared for a person to paste).
* `checklist(db, b)`: the requirements in the order a person sets a project up, each ok / todo / warn, with where to do it.
"""
from __future__ import annotations

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Business

CODE_SITES = ("nextjs", "nuxt", "gatsby", "astro", "remix", "sveltekit", "docusaurus", "react", "vue", "svelte", "angular", "static", "html", "php", "node", "python", "django", "flask", "laravel")
BUILDERS = ("wix", "squarespace", "webflow", "framer", "duda", "weebly", "godaddy", "tilda", "hubspot", "bigcommerce", "magento", "drupal", "joomla", "blogger")
FILES = [("github", "GitHub (recommended: Vercel, Netlify and most hosts build from it)"), ("gitlab", "GitLab"), ("netlify", "Netlify"), ("ftp", "FTP / FTPS"), ("sftp", "SFTP")]

_CAN_CODE = ["Titles, descriptions, share tags and structured data on each page", "Fixes to the site's own code (image sizes, labels, headings)", "Page text corrections", "One commit per run, undoable"]


def plan_for(platform: str | None) -> dict[str, Any]:
    p = (platform or "unknown").lower()
    if p == "wordpress":
        return {"group": "wordpress", "status": "ready", "title": "WordPress", "methods": [("wordpress", "WordPress login + GrowZen SEO Bridge plugin")],
                "automates": ["SEO titles and descriptions (Rank Math / Yoast aware)", "Page text, alt text, structured data", "robots.txt, llms.txt and redirects", "Security headers", "Blog posts"],
                "manual": ["Install the Bridge plugin once"]}
    if p in CODE_SITES or p == "unknown":
        return {"group": "code", "status": "ready", "title": "Website built from code (Next.js, React, Node, PHP, Python, plain HTML)", "methods": FILES,
                "automates": _CAN_CODE + ["Blog posts (through the same connection or the React blog API)"],
                "manual": ["Server settings such as the CSP header are prepared as a file for the host", "Redirects are written by hand for now (the redirect step is planned)"]}
    if p == "shopify":
        return {"group": "shopify", "status": "partial", "title": "Shopify", "methods": [("shopify", "Shopify Admin API token (custom app)")],
                "automates": ["Blog posts", "Search engine title and description of pages, products, collections and blog posts"],
                "manual": ["The home page title and description (Online Store > Preferences; the API cannot write them)", "Theme code", "Not tested on a live store yet: each change is read back from the live page and flagged if it did not take"]}
    if p == "webflow":
        return {"group": "webflow", "status": "partial", "title": "Webflow", "methods": [("webflow", "Webflow API token (site token)")],
                "automates": ["SEO title and description of the site's static pages (then the site is published)"],
                "manual": ["Pages made from CMS collections (blog posts, products): edited in their collection item", "Page text, images and structured data", "Not tested on a live Webflow site yet: each change is read back from the live page and flagged if it did not take"]}
    if p == "ghost":
        return {"group": "ghost", "status": "partial", "title": "Ghost", "methods": [("ghost", "Ghost Admin API key")], "automates": ["Blog posts"], "manual": ["Page SEO fields: planned"]}
    if p in BUILDERS:
        return {"group": "builder", "status": "planned", "title": p.capitalize() + " (hosted site builder)", "methods": [],
                "automates": ["Nothing is written to the site yet (the connector is planned)"],
                "manual": ["The agent prepares each change and says which menu to open in the builder; you paste it and the software checks the live page afterwards"]}
    return {"group": "other", "status": "planned", "title": p, "methods": [], "automates": [], "manual": ["Changes are prepared for you to paste; the live page is checked afterwards"]}


def _step(key: str, title: str, ok: bool, detail: str, *, warn: bool = False, to: str | None = None, group: str = "Basics") -> dict[str, Any]:
    return {"key": key, "title": title, "status": "ok" if ok else ("warn" if warn else "todo"), "detail": detail, "to": to, "group": group}


def checklist(db: Session, b: Business) -> dict[str, Any]:
    from ..models import Competitor, Keyword
    from . import site_changes as sc
    ap = b.seo_autopilot or {}
    caps = sc.capabilities(db, b) if b.website else {"platform": "unknown", "can_apply": False, "needs": ["Add the website first."], "method": "manual"}
    platform = caps.get("platform") or "unknown"
    plan = plan_for(platform)
    steps: list[dict[str, Any]] = []
    steps.append(_step("website", "Website address", bool(b.website), b.website or "Not set: add it in the project's business settings.", group="Basics"))
    local = bool((b.primary_category or "").strip() and (b.city or b.address or "").strip())
    steps.append(_step("business", "Business type and place", local, f"{b.primary_category or 'type missing'}, {b.city or b.address or 'place missing'}." + ("" if local else " Needed to find competitors and local keywords."), group="Basics"))
    steps.append(_step("services", "Services found", bool(b.services), f"{len(b.services or [])} found." if b.services else "None yet: the autopilot reads them from the site, or add them in the business settings.", group="Basics"))
    det = platform not in (None, "unknown")
    steps.append(_step("platform", "Website type detected", det, f"{plan['title']}." if det else "Not detected yet. Press Detect on the connection step.", group="Website connection"))
    can = bool(caps.get("can_apply"))
    if can:
        detail = f"Changes are applied through {caps.get('method')}" + (f" ({caps.get('adapter')})" if caps.get("adapter") else "") + "."
    else:
        detail = (" ".join(caps.get("needs") or [])[:300]) or "Not connected."
    steps.append(_step("connection", "Website connection (apply changes)", can, detail, warn=plan["status"] == "planned" and not can, group="Website connection"))
    try:
        from ..routers.businesses import project_connections
        conn = {c["key"]: c for c in project_connections(b, db)["connections"]}
    except Exception:  # noqa: BLE001 - connections not readable: those steps say so
        db.rollback()
        conn = {}
    for key, title in (("search_console", "Google Search Console"), ("analytics", "Google Analytics"), ("website", "Blog publishing")):
        c = conn.get(key)
        steps.append(_step(key, title, bool(c and c["connected"]), (c or {}).get("detail") or "Not checked.", warn=bool(c and c.get("level") == "warn"), to=(c or {}).get("to"), group="Data and publishing"))
    ncomp = db.scalar(select(func.count(Competitor.id)).where(Competitor.business_id == b.id, Competitor.selected.is_(True))) or 0
    nkw = db.scalar(select(func.count(Keyword.id)).where(Keyword.business_id == b.id)) or 0
    steps.append(_step("competitors", "Competitors chosen", ncomp >= 3, f"{ncomp} chosen." + ("" if ncomp >= 3 else " The autopilot finds them when the type and place are set."), group="Research"))
    steps.append(_step("keywords", "Keywords", nkw > 0, f"{nkw} saved." if nkw else "None yet: the autopilot chooses them after the competitors.", group="Research"))
    au = ap.get("audit_summary") or {}
    steps.append(_step("audit", "First website audit", bool(au.get("at")), f"Last audit {str(au['at'])[:10]}, score {au.get('score') if au.get('score') is not None else 'not measured'}." if au.get("at") else "Not run yet.", group="Automation"))
    on = bool(ap.get("enabled"))
    steps.append(_step("autopilot", "SEO Autopilot switched on", on, "On." if on else "Off: turn it on in SEO Autopilot after the steps above.", to="/seo-autopilot", group="Automation"))
    ok = sum(1 for s in steps if s["status"] == "ok")
    nxt = next((s["key"] for s in steps if s["status"] != "ok"), None)
    d = caps.get("detected") or {}
    stack = {"label": d.get("label") or plan["title"], "version": d.get("version"), "confidence": d.get("confidence") or "none", "technologies": d.get("stack") or [],
             "server": d.get("server"), "evidence": (d.get("evidence") or [])[:4], "detected": bool(d)}
    return {"platform": platform, "stack": stack, "plan": {**plan, "methods": [{"key": k, "label": v} for k, v in plan["methods"]]}, "capabilities": caps, "steps": steps, "done": ok, "total": len(steps), "next": nxt}
