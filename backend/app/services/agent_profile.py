"""One trained agent per project.

"Training" here means the agent knows its own project: who the business is, where it works, what kind of website it has and how changes reach it, what the shop sells, which keywords it
chases, what the owner accepted or undid before, and the rules that follow from all that. Everything is read from the project's own data (profile, site connection, the shop's own
category list, change history). The profile is saved on the project, shown on the SEO Autopilot page, and added to every AI request the agent makes for that project, so
its titles, labels, plans and articles fit THIS business and not a generic one. It is rebuilt every week and whenever a person presses Train."""
from __future__ import annotations

import json

import re
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Business, Keyword, SiteChange, SocialAccount

_brief: ContextVar[str] = ContextVar("agent_brief", default="")


def current_brief() -> str:
    return _brief.get()


@contextmanager
def active(b: Business):
    """While a run works on a project, every AI request it makes carries that project's brief (see ai.complete)."""
    tok = _brief.set(brief_text(b))
    try:
        yield
    finally:
        _brief.reset(tok)


def brief_text(b: Business) -> str:
    p = ((b.seo_autopilot or {}).get("agent") or {}).get("profile")
    if not p:
        return ""
    lines = [f"Business: {p['name']}" + (f", {p['place']}" if p.get("place") else ""), f"What it is: {p.get('about') or 'not described'}"]
    if p.get("voice"):
        lines.append(f"Voice: {p['voice']}")
    if p.get("catalogue"):
        lines.append("It rents/sells: " + ", ".join(p["catalogue"][:20]))
    if p.get("services"):
        lines.append("Services: " + ", ".join(p["services"][:12]))
    rules = ((b.seo_autopilot or {}).get("agent") or {}).get("rules") or []
    if rules:
        lines.append("Rules for this project:\n- " + "\n- ".join(rules[:14]))
    return "\n".join(lines)[:2200]


def _site_kind(db: Session, b: Business) -> dict[str, Any]:
    from . import site_changes as sc
    try:
        c = sc.capabilities(db, b)
    except Exception:  # noqa: BLE001
        db.rollback()
        return {"kind": "unknown", "can_apply": False, "needs": []}
    kind = {"wordpress": "WordPress", "git": "a code repository (changes are commits that rebuild the site)"}.get(c.get("method"), "not connected")
    return {"kind": kind, "platform": c.get("platform"), "can_apply": bool(c.get("can_apply")), "needs": c.get("needs") or []}


def _place(b: Business) -> str:
    m = re.search(r"\b(wagholi|kharadi|hinjewadi|baner|mundhwa|viman nagar|hadapsar)\b", (b.address or "") + " " + (b.description or ""), re.I)
    return ", ".join(x for x in ((m.group(1).title() if m else None), (b.city or "").title()) if x)


def _learned(db: Session, b: Business) -> list[str]:
    """Rules from what the owner did: a change they rejected or undid says what not to repeat."""
    out = []
    for c in db.scalars(select(SiteChange).where(SiteChange.business_id == b.id, SiteChange.status.in_(("rejected", "reverted"))).order_by(SiteChange.id.desc()).limit(6)):
        t = (c.fields or {}).get("title")
        if t:
            out.append(f"The owner {'rejected' if c.status == 'rejected' else 'undid'} the title \"{t[:70]}\" for {c.url}: do not write it again.")
    return out


GOALS = ["Phone calls", "Bookings and appointments", "Leads and enquiries", "Online sales", "Local visibility", "Brand awareness"]


def build(db: Session, b: Business, with_ai: bool = True) -> dict[str, Any]:
    from . import gsc_access, google_rank
    cur = dict((b.seo_autopilot or {}).get("agent") or {})
    site = _site_kind(db, b)
    cat: list[str] = []
    shop = False
    try:
        from . import catalog_plan
        c = catalog_plan.catalog(b)
        cat = [x["name"] for x in c["categories"] if x["items"]] or [x["name"] for x in c["categories"]][:12]
        shop = len(c["categories"]) >= 4
    except Exception:  # noqa: BLE001 -- not a catalogue site
        pass
    svc = [s.get("name") if isinstance(s, dict) else str(s) for s in ((b.seo_autopilot or {}).get("services") or {}).get("items", [])] if isinstance((b.seo_autopilot or {}).get("services"), dict) else []
    kws = db.scalar(select(func.count()).select_from(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True))) or 0
    gsc_state = "not measured"
    try:
        if b.website:
            gsc_state = gsc_access.search_console(db, b, google_rank.host_of(b.website))[0]
    except Exception:  # noqa: BLE001
        db.rollback()
    nets = [a.network for a in db.scalars(select(SocialAccount).where(SocialAccount.business_id == b.id, SocialAccount.status == "connected"))]
    place = _place(b)
    profile = {"name": b.name, "place": place, "website": b.website, "about": " ".join((b.description or "").split())[:400], "catalogue": cat, "services": [x for x in svc if x],
               "site": site, "keywords_tracked": kws, "social": nets, "search_console": gsc_state, "voice": cur.get("profile", {}).get("voice")}
    rules = ["Use only facts found in this brief and on the website. Never invent prices, discounts, awards, years in business or reviews.",
             "Write for people in " + (place or "the business's area") + ": name the place naturally, never stuff it."]
    if shop:
        rules += ["This business offers MANY kinds of things (" + ", ".join(cat[:6]) + (", ..." if len(cat) > 6 else "") + "). The home page and the product list are about the whole shop: their title and main keyword must never name one product type. Each category has its own keyword and page.",
                  "Two pages never get the same title or description."]
    if site["kind"].startswith("a code repository"):
        rules.append("Page titles are 30 to 60 characters and do not include the site name (the page adds it); descriptions are 110 to 160 characters.")
    rules += _learned(db, b)
    if with_ai and not profile["voice"] and profile["about"]:
        try:
            from . import ai
            v = ai.complete("You describe a small business's writing voice in one sentence (tone, who it speaks to) from its own description. Never add facts. Reply with the sentence only.", profile["about"], max_tokens=120)
            profile["voice"] = " ".join(v.split())[:220]
        except Exception:  # noqa: BLE001
            pass
    draft = cur.get("goals_draft") if not (b.goals or []) else None
    if not (b.goals or []) and not draft and profile["about"]:
        try:  # suggested only: the owner decides (Agent tab: "Use these goals")
            from . import ai
            r = ai.complete_json("Pick 1 to 3 business goals that fit this business, only from this exact list: " + json.dumps(GOALS) + '. Reply with JSON only: {"goals":["..."]}.', json.dumps({"name": b.name, "about": profile["about"], "offers": cat[:8]}), max_tokens=120)
            draft = [g for g in (r.get("goals") or []) if g in GOALS][:3] or None
        except Exception:  # noqa: BLE001
            draft = None
    ready = readiness(db, b, profile)
    agent = {"profile": profile, "rules": rules, "readiness": ready, "goals_draft": draft, "trained_at": datetime.now(timezone.utc).isoformat(), "version": int(cur.get("version") or 0) + 1}
    b.seo_autopilot = {**(b.seo_autopilot or {}), "agent": agent}
    db.add(b)
    db.commit()
    return agent


def readiness(db: Session, b: Business, profile: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    from . import ai
    p = profile or ((b.seo_autopilot or {}).get("agent") or {}).get("profile") or {}
    site = p.get("site") or {}
    return [
        {"item": "Website address", "ok": bool(b.website), "why": "" if b.website else "Add the project's website."},
        {"item": "Website connection (so the agent can change the site)", "ok": bool(site.get("can_apply")), "why": "" if site.get("can_apply") else (" ".join(site.get("needs") or []) or "Connect the website in Website changes.")[:200]},
        {"item": "Search Console (positions day by day)", "ok": p.get("search_console") == "ok", "why": "" if p.get("search_console") == "ok" else "Connect the Google account with Search Console access."},
        {"item": "AI available (writing and planning)", "ok": ai.is_configured(), "why": "" if ai.is_configured() else "Add an AI key to .env."},
        {"item": "Keywords tracked", "ok": (p.get("keywords_tracked") or 0) > 0, "why": "" if p.get("keywords_tracked") else "The agent adds keywords on its next run."},
        {"item": "Social accounts (for posts)", "ok": bool(p.get("social")), "why": "" if p.get("social") else "Optional: connect a network to let the agent post."},
        {"item": "Weekly review email", "ok": bool(((b.seo_autopilot or {}).get("digest_to"))), "why": "" if (b.seo_autopilot or {}).get("digest_to") else "Optional: add an address to get the weekly review."},
    ]


def setup(db: Session, b: Business, who: str | None = None) -> dict[str, Any]:
    """Train the agent and switch the project to full automation as far as its connections allow: what needs a connection that is missing stays on Ask (it prepares the work and waits)."""
    from . import schedules, seo_autopilot as sa
    agent = build(db, b)
    schedules.ensure_jobs(db, b)
    st = sa.save_settings(db, b, {"preset": "full"}, who=who)
    can = bool((agent["profile"]["site"] or {}).get("can_apply"))
    if not can:  # nothing can reach the website yet: changes to it are prepared, not applied
        pol = {k: ("ask" if "ask" in sa.ACTIONS[k]["modes"] else v) for k, v in st["policy"].items() if k in ("code_fixes", "website_changes", "blog_publish")}
        st = sa.save_settings(db, b, {"policy": pol})
    return {"agent": agent, "enabled": st["enabled"], "policy": st["policy"], "website_connected": can}
