"""One view of how every project's blog posts reach its website: where they go (by website type), whether the agent writes and publishes them by itself,
the weekly pace and the default post status. Read only: each setting is changed through the endpoint that already owns it (SEO Autopilot settings for
the policy and the pace, the React site connection for its default status), so a project's automation is only ever switched on by a person, per project.
"""
from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Business, ReactSiteConnection, SiteIntegration

DESTINATIONS = {"wordpress": "WordPress", "github": "GitHub files", "webhook": "Webhook", "ghost": "Ghost", "shopify": "Shopify blog"}


def destination(site: SiteIntegration | None, react: ReactSiteConnection | None) -> dict[str, Any]:
    """Where this project's posts are published now, from its saved connections only."""
    r_ok = react is not None and react.status == "connected"
    s_ok = site is not None and site.status == "connected" and bool(site.method)
    if r_ok or s_ok:  # both can exist: both are shown, none is guessed to win
        labels = (["React.js website blog API"] if r_ok else []) + ([DESTINATIONS.get(site.method, str(site.method))] if s_ok else [])
        return {"kind": "react" if r_ok else site.method, "also": site.method if (r_ok and s_ok) else None, "label": " and ".join(labels), "connected": True,
                "default_status": react.default_status if r_ok else None, "url": react.blog_url if r_ok else site.base_url}
    err = (react.last_error if react is not None and react.status == "failed" else None) or (site.last_error if site is not None and site.status == "error" else None)
    return {"kind": None, "label": "Not connected", "connected": False, "default_status": None, "url": None, "error": (err or "")[:160] or None}


def rows(db: Session, businesses: list[Business]) -> list[dict[str, Any]]:
    from . import blog_agent, seo_autopilot as sa
    ids = [b.id for b in businesses]
    sites = {s.business_id: s for s in db.scalars(select(SiteIntegration).where(SiteIntegration.business_id.in_(ids)))} if ids else {}
    reacts = {r.business_id: r for r in db.scalars(select(ReactSiteConnection).where(ReactSiteConnection.business_id.in_(ids)))} if ids else {}
    out = []
    for b in businesses:
        site, react = sites.get(b.id), reacts.get(b.id)
        st = sa.settings(b)
        try:
            stage = blog_agent.stage(db, b)
        except Exception:  # noqa: BLE001 - a stage that cannot be worked out is "not measured"
            db.rollback()
            stage = None
        out.append({"id": b.id, "name": b.name, "website": b.website, "platform": (site.platform if site else None) or "unknown",
                    "destination": destination(site, react), "autopilot_on": st["enabled"], "policy": st["policy"].get("blog_publish"),
                    "stage": ({"key": stage["key"], "label": stage["label"], "per_week": stage["per_week"], "auto": stage["auto"]} if stage else None)})
    return out
