"""SEO autopilot: walks one project's SEO journey on a schedule and does what is due, as far as the project's policy allows.

Policy per action: "auto" (do it), "ask" (prepare it and wait for a person's approval) or "never". What this module does itself, and only from real data:
  keywords    suggest searches to track (always waits for approval: it is spending rank checks)
  mapping     give each tracked keyword its page
  page_plans  write the SEO plan (title, description, H1, keywords) for the next header-menu page that has none, saved as a draft; ONE page per run
  indexing    read the sitemap and send new pages to the search engines (automatic indexing)
The audits, rank checks, competitor research, reports and the Google profile (not this agent's job) are already run by the schedules (services/schedules.py): the runner reports their state, it does not repeat them.
Actions that change the live website or post to a social network are not run here yet: they show as "coming" and always wait for approval.
Every run is kept (what was done, skipped and why) for the operator's weekly review.
"""
from __future__ import annotations

import json
import re
import logging
import time
from contextvars import ContextVar
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Business
from .activity import log

logger = logging.getLogger("seo.autopilot.seo")
MODES = ("auto", "ask", "never")
# key -> (label, journey step, what it does, modes allowed, default)
ACTIONS: dict[str, dict[str, Any]] = {
    "keywords": {"label": "Suggest keywords to track", "step": "keywords", "modes": ("auto", "ask", "never"), "default": "ask", "live": True,
                 "why": "From your site, Search Console and the competitors. Ask: each waits for approval (tracking costs rank checks). Automatic: up to 5 are tracked per run."},
    "mapping": {"label": "Map keywords to pages", "step": "mapping", "modes": ("auto", "never"), "default": "auto", "live": True, "why": "Gives each tracked keyword the page that should rank for it."},
    "page_plans": {"label": "Write page SEO plans", "step": "pages", "modes": ("auto", "never"), "default": "auto", "live": True,
                   "why": "One header-menu page per run: title, description, H1 and keywords, saved as a draft. Nothing is changed on the website."},
    "indexing": {"label": "Get new pages indexed", "step": "indexing", "modes": ("auto", "never"), "default": "auto", "live": True, "why": "Reads the sitemap and sends new and changed pages to the search engines."},
    "website_changes": {"label": "Apply SEO changes to the website", "step": "pages", "modes": ("auto", "ask", "never"), "default": "ask", "live": True,
                        "why": "Title and description from each page plan, set on the live page, read back, and undoable. Needs the website connection (see Website changes below). Up to 3 pages per run."},
    "blog_publish": {"label": "Write and publish blog posts", "step": "content", "modes": ("auto", "ask", "never"), "default": "ask", "live": True,
                     "why": "Takes the next topic of the content plan, writes the article with the Blog Studio pipeline, and keeps at most one open at a time. Ask: it waits in Blog Studio for you to publish. Automatic: it is published to the connected website when it has 500+ words and at most 2 warnings."},
    "social": {"label": "Post to social networks", "step": "content", "modes": ("auto", "ask", "never"), "default": "ask", "live": True,
               "why": "Writes up to 2 posts per connected network each run, from your profile and latest blog post. Ask first: they wait as drafts. Automatic: they are scheduled on weekday mornings. Connect the networks below first."},
}
ACTIONS.update({
    "audit": {"label": "Audit the website (on-page, technical, off-page)", "step": "audit", "modes": ("auto", "never"), "default": "auto", "live": True,
              "why": "First step of every run: crawls the site and checks links, citations and backlinks, then lists what is broken, by how serious it is. Repeats when the last audit is over a day old."},
    "fix_critical": {"label": "Turn critical problems into fixes", "step": "fix", "modes": ("auto", "never"), "default": "auto", "live": True,
                     "why": "The most serious audit findings become fix tasks with the change already drafted. Nothing is changed on the website without the policy below."},
    "services": {"label": "Find the services to be found for", "step": "keywords", "modes": ("auto", "never"), "default": "auto", "live": True,
                 "why": "Reads the site, lists what you sell, and checks which services have no page of their own. Those gaps feed the keyword and content steps."},
    "competitors": {"label": "Find and study competitors", "step": "competitors", "modes": ("auto", "never"), "default": "auto", "live": True,
                    "why": "Re-reads the site and the market, and folds the findings into the weekly plan. Repeats monthly."},
    "backlinks": {"label": "Find and audit backlinks", "step": "links", "modes": ("auto", "never"), "default": "auto", "live": True,
                  "why": "Re-checks the links pointing at the site, flags weak or lost ones, and lists related places to earn new links. Repeats weekly."},
    "rank_tracking": {"label": "Track positions of every keyword and page", "step": "report", "modes": ("auto", "never"), "default": "auto", "live": True,
                      "why": "Reads Google Search Console day by day and saves each tracked keyword's and each page's position, so the trend is real. Runs every day on its own as well."},
    "weekly_plan": {"label": "Make this week's plan", "step": "report", "modes": ("auto", "never"), "default": "auto", "live": True,
                    "why": "Builds the week's work list from the audit, research and checklist, and closes the week before."},
})
ACTIONS.update({
    "content_research": {"label": "Research what to publish (AI)", "step": "content", "modes": ("auto", "never"), "default": "auto", "live": True,
                         "why": "The AI reads the services found, the keywords, the search terms and the competitor gaps, and writes a content plan: topics with the keyword, the reader's intent and why it should work. Stored as the plan the posts below draw from."},
})
ACTIONS.update({
    "code_fixes": {"label": "Fix problems in the site's code", "step": "fix", "modes": ("auto", "ask", "never"), "default": "ask", "live": True,
                   "why": "Edits the site's own files through GitHub for audit problems that are code (business structured data, loading each page's code only when opened). Ask: each fix goes to its own branch for you to merge. Automatic: committed to the main branch, the host rebuilds, and it can be undone. Problems it cannot fix safely are listed with the reason."},
})
ACTIONS.update({
    "link_building": {"label": "Earn new backlinks (outreach)", "step": "links", "modes": ("auto", "ask", "never"), "default": "ask", "live": True,
                      "why": "Finds sites that link to your competitors but not to you, reads their public contact address, and writes a short email (guest post, listing or link request). Ask: drafts wait here to send or skip. Automatic: sent from the connected Google account, at most 5 a week, nobody twice. Never paid or swapped links."},
})
ORDER = ["audit", "fix_critical", "code_fixes", "services", "competitors", "keywords", "mapping", "page_plans", "website_changes", "indexing", "backlinks", "link_building", "content_research", "blog_publish", "social", "rank_tracking", "weekly_plan"]
ACTIONS = {k: ACTIONS[k] for k in ORDER}
DEFAULTS = {"enabled": False, "policy": {k: v["default"] for k, v in ACTIONS.items()}, "last_run": None, "runs": []}


def settings(b: Business) -> dict[str, Any]:
    cur = dict(b.seo_autopilot or {})
    pol = {k: (cur.get("policy") or {}).get(k, v["default"]) for k, v in ACTIONS.items()}
    pol = {k: (m if m in ACTIONS[k]["modes"] else ACTIONS[k]["default"]) for k, m in pol.items()}
    return {"enabled": bool(cur.get("enabled")), "policy": pol, "last_run": cur.get("last_run"), "runs": cur.get("runs") or [], "digest_to": cur.get("digest_to") or []}


def save_settings(db: Session, b: Business, body: dict[str, Any], who: str | None = None) -> dict[str, Any]:
    """`who` is the person who pressed the button: switching a project on is recorded with their name and the time, because automation only starts when a person allows it for that project."""
    cur = settings(b)
    was_on = cur["enabled"]
    if body.get("preset") == "full":  # everything that can run by itself does; blog publishing is not built yet and stays off
        cur["enabled"] = True
        cur["policy"] = {k: ("auto" if "auto" in v["modes"] else v["default"]) for k, v in ACTIONS.items()}
    if body.get("enabled") is not None:
        cur["enabled"] = bool(body["enabled"])
    for k, m in (body.get("policy") or {}).items():
        if k in ACTIONS and m in ACTIONS[k]["modes"]:
            cur["policy"][k] = m
    if body.get("digest_to") is not None:
        cur["digest_to"] = [e.strip().lower() for e in body["digest_to"] if "@" in str(e)][:5]
    keep = {k: v for k, v in (b.seo_autopilot or {}).items() if k not in ("enabled", "policy", "last_run", "runs", "digest_to")}  # snapshots, audit summary, services, content plan are kept
    if cur["enabled"] and not was_on:
        keep["allowed"] = {"by": who or "a person", "at": datetime.now(timezone.utc).isoformat()}
    if not cur["enabled"]:
        keep.pop("allowed", None)
    b.seo_autopilot = {**keep, **cur}
    db.add(b)
    db.commit()
    invalidate(b.id)
    return settings(b)


def _approve_pending(db: Session, b: Business, kind: str, cap: int) -> tuple[int, str | None]:
    """Policy "auto": approve what this run (or an earlier one) prepared, as the autopilot. A refusal is reported, never forced."""
    from ..models import AgentTask
    from . import autopilot
    n, why = 0, None
    for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == kind, AgentTask.status == "pending", AgentTask.requires_approval.is_(True)).order_by(AgentTask.id).limit(cap)):
        if (t.detail or {}).get("source") != "autopilot":
            continue  # only what the autopilot itself prepared; anything a person or another agent wrote still waits for a person
        if kind == "keyword_add":
            from . import guards
            ok, why_not = guards.keyword_ok(b, str((t.detail or {}).get("keyword") or ""))
            if not ok:
                t.detail = {**(t.detail or {}), "held": f"Not tracked automatically: {why_not}."}
                db.commit()
                why = f"“{(t.detail or {}).get('keyword')}” was held for you: {why_not}"
                continue
        try:
            autopilot.approve(db, b, t, "autopilot")
            n += 1
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            why = str(exc)[:120]
    return n, why


def _step_keywords(db: Session, b: Business) -> dict[str, Any]:
    from . import autopilot
    r = autopilot.plan_keywords(db, b)
    if settings(b)["policy"]["keywords"] == "auto":
        n, why = _approve_pending(db, b, "keyword_add", 5)
        return {"done": n, "note": f"{n} keywords are now tracked." + (f" ({why})" if why else "")}
    return {"done": r.get("made", 0), "note": r.get("note") or f"{r.get('made')} keyword suggestions wait for your approval."}


def _step_content_research(db: Session, b: Business) -> dict[str, Any]:
    from . import ai, blog_flow
    if not ai.is_configured():
        return {"skipped": "AI is not set up."}
    cur = (b.seo_autopilot or {}).get("content_plan") or {}
    if cur.get("at") and (_age_days(_dt(cur["at"])) or 99) < 6:
        return {"skipped": f"The content plan is recent ({len(cur.get('topics') or [])} topics)."}
    kws = [k["keyword"] for k in blog_flow.keyword_pool(db, b)[:6] if k.get("keyword")] if hasattr(blog_flow, "keyword_pool") else []
    extra = [str(t) for t in ((b.seo_autopilot or {}).get("services") or {}).get("search_terms", [])[:3]]
    kws = list(dict.fromkeys(kws + extra))[:6]
    if not kws:
        return {"skipped": "No keywords or search terms yet to research from."}
    r = blog_flow.topics(db, b, kws)
    b.seo_autopilot = {**(b.seo_autopilot or {}), "content_plan": {"at": datetime.now(timezone.utc).isoformat(), "method": r["method"], "keywords": r["keywords"], "topics": r["topics"][:8]}}
    db.commit()
    return {"done": len(r["topics"]), "note": f"{len(r['topics'])} topics planned ({'AI' if r['method'] == 'ai' else 'rule-based, AI unavailable'}): " + "; ".join(t["title"] for t in r["topics"][:2])}


def _step_mapping(db: Session, b: Business) -> dict[str, Any]:
    from . import keyword_mapping
    p = keyword_mapping.plan(db, b)
    if not p.get("keywords"):
        return {"skipped": "No tracked keywords yet."}
    if not p.get("crawled"):
        return {"skipped": "The website has not been audited yet, so keywords cannot be matched to pages."}
    if not p.get("unmapped"):
        return {"skipped": "Every keyword already has a page."}
    out = keyword_mapping.apply(db, b)
    db.commit()
    return {"done": out.get("mapped", 0), "note": f"{out.get('mapped', 0)} keywords were given a page."}


def _catalogue_plan(db: Session, b: Business) -> str:
    """A shop that rents many kinds of things: whole-shop keywords for the home and list pages, one keyword per category that has items. Redone at most every 28 days."""
    from . import catalog_plan
    at = _dt((b.seo_autopilot or {}).get("catalog_plan_at"))
    if at is not None and (_age_days(at) or 99) < 28 or not b.website:
        return ""
    try:
        plan = catalog_plan.build(db, b)
    except Exception:  # noqa: BLE001 -- not a catalogue site, or the shop's lists could not be read: the normal page plans carry on
        db.rollback()
        return ""
    if not plan["pages"]:
        return ""
    r = catalog_plan.apply(db, b, plan)
    b.seo_autopilot = {**(b.seo_autopilot or {}), "catalog_plan_at": datetime.now(timezone.utc).isoformat()}
    db.add(b)
    db.commit()
    return f"Shop plan: {r['pages']} page plans and {r['keywords']} keywords from the shop's own categories. "


def _step_page_plans(db: Session, b: Business) -> dict[str, Any]:
    from ..models import PagePlan
    from ..routers import page_seo as ps
    from . import ai
    if not ai.is_configured():
        return {"skipped": "AI is not set up."}
    shop = _catalogue_plan(db, b)
    listing = ps.pages(b=b, db=db)
    todo = [p for p in listing["pages"] if p.get("primary") and not p.get("plan") and p.get("checked", True) is not False]
    if not todo:
        if shop:
            return {"done": 1, "note": shop + "Every header-menu page has a plan."}
        return {"skipped": "Every header-menu page already has a plan." if listing["pages"] else "No pages crawled yet: run a site audit first."}
    wrote, failed = [], 0
    for page in todo[:6]:  # up to six pages per run (each is one AI call); the rest follow on the next run
        try:
            plan = ps.suggest(ps.SuggestIn(url=page["url"]), b=b, db=db, user=None)
        except Exception:  # noqa: BLE001 -- one page failing never stops the others
            db.rollback()
            failed += 1
            continue
        if db.scalar(select(PagePlan).where(PagePlan.business_id == b.id, PagePlan.url == page["url"])) is None:
            db.add(PagePlan(business_id=b.id, url=page["url"], plan=plan, status="draft"))
        db.commit()
        wrote.append(page.get("path") or page["url"])
    if not wrote:
        raise RuntimeError(f"No page plan could be written ({failed} failed, usually the AI was busy).")
    left = len(todo) - len(wrote) - failed
    return {"done": len(wrote), "note": shop + f"Wrote draft plans for {', '.join(wrote)}" + (f"; {left} more to go." if left > 0 else ".") + (f" {failed} could not be written and are retried next run." if failed else "")}


def _step_rank_tracking(db: Session, b: Business) -> dict[str, Any]:
    from . import organic, rank_tracker
    if not b.website:
        return {"skipped": "The project has no website address."}
    try:
        r = rank_tracker.sync(db, b)
    except organic.RankCheckError as exc:
        return {"skipped": f"Search Console cannot be read: {str(exc)[:160]}"}
    o = rank_tracker.overview(db, b)
    seen = sum(1 for k in o["keywords"] if k["position"] is not None)
    miss = len(o["keywords"]) - seen
    return {"done": r["keyword_days"] + r["page_days"], "note": f"{seen} of {len(o['keywords'])} tracked keywords have a measured position" + (f"; {miss} are not shown in Google yet (not measured)" if miss else "") + f". {len(o['pages'])} pages tracked, newest day {r['newest'] or 'none'}."}


def _step_indexing(db: Session, b: Business) -> dict[str, Any]:
    from . import indexing
    r = indexing.run_auto(db, b, force=True)
    return {"done": int(r.get("new") or 0) + int(r.get("submitted") or 0), "note": r.get("note") or f"{r.get('new', 0)} new pages found, {r.get('submitted', 0)} sent."}


def _step_social(db: Session, b: Business) -> dict[str, Any]:
    from ..models import SocialAccount
    from . import social
    mode = settings(b)["policy"]["social"]
    nets = [a.network for a in db.scalars(select(SocialAccount).where(SocialAccount.business_id == b.id, SocialAccount.status == "connected"))]
    if not nets:
        return {"skipped": "No social network is connected yet."}
    made = 0
    link, title = social.latest_article_link(db, b)
    for net in nets:
        room = social.MAX_OPEN - social.open_count(db, b, net)
        if room <= 0:
            continue
        for p in social.draft(db, b, [net], topic=(f"our new article: {title}" if title and made % 2 == 0 else None), link=(link if title and made % 2 == 0 else None), source="autopilot")[:min(2, room)]:
            made += 1
            if mode == "auto" and not (p.network == "instagram" and not p.image_url):  # an Instagram post needs an image: it waits for one
                p.status, p.due_at, p.decided_by = "scheduled", social.next_slot(db, b, p.network), "autopilot"
                db.commit()
    if not made:
        return {"skipped": "Each connected network already has enough posts waiting."}
    return {"done": made, "note": f"{made} post{'s' if made != 1 else ''} written for {', '.join(nets)}" + (": scheduled." if mode == "auto" else ": they wait for your approval.")}


def _unique_titles(db: Session, b: Business) -> set[str]:
    """Two pages must not say the same thing to Google. When pages share a title (the AI gave several pages the same main keyword),
    the later ones get a different title and description about what that page is, and are put on the site again. Returns their addresses."""
    from ..models import PagePlan
    from . import ai, guards, site_changes as sc
    plans = list(db.scalars(select(PagePlan).where(PagePlan.business_id == b.id).order_by(PagePlan.id)))
    key = lambda p: " ".join(sc.strip_brand((p.plan or {}).get("title") or "", b.name).lower().split())  # noqa: E731
    seen: dict[str, str] = {}
    redo: set[str] = set()
    for p in plans:  # the page adds the site name itself: a plan title that already ends with it would show the name twice
        t0 = (p.plan or {}).get("title") or ""
        t1 = sc.strip_brand(t0, b.name)
        if t0 and t1 and t1 != t0:
            p.plan = {**(p.plan or {}), "title": t1}
            db.add(p)
            db.commit()
            redo.add(p.url)
    used = [(p.plan or {}).get("title") for p in plans if (p.plan or {}).get("title")]
    for p in plans:
        k = key(p)
        if not k:
            continue
        if k not in seen:
            seen[k] = p.url
            continue
        progress(db, b, f"{p.url} has the same title as {seen[k]}: writing a different one")
        path = p.url.split("//", 1)[-1].split("/", 1)[-1].strip("/") or "home"
        try:
            out = ai.complete_json("You write the title and meta description of one web page so that it differs from the other pages of the same site. "
                                   "Title 30 to 60 characters, description 100 to 160 characters. Say what THIS page offers, using its address as the clue. Keep the business's real place and the main keyword's words, never invent prices, discounts or facts. Do not add the site name to the title. "
                                   'Reply with JSON only: {"title":"...","description":"..."}',
                                   json.dumps({"business": b.name, "about": (b.description or "")[:300], "page_address": path, "main_keyword": (p.plan or {}).get("primary"), "titles_already_used": used}, ensure_ascii=False), max_tokens=400)
            t, d = " ".join(str(out.get("title", "")).split()), " ".join(str(out.get("description", "")).split())
            ok, why = guards.meta_ok({"title": t, "description": d})
            if not ok or key(type("X", (), {"plan": {"title": t}})) in seen:
                progress(db, b, f"The new title for {p.url} was not good enough ({why or 'still the same'}); it keeps the old one for now")
                continue
        except Exception as exc:  # noqa: BLE001
            progress(db, b, f"Could not write a different title for {p.url}: {str(exc)[:80]}")
            continue
        p.plan = {**(p.plan or {}), "title": t, "description": d}
        db.add(p)
        db.commit()
        seen[" ".join(sc.strip_brand(t, b.name).lower().split())] = p.url
        used.append(t)
        redo.add(p.url)
    return redo


def _step_website(db: Session, b: Business) -> dict[str, Any]:
    from ..models import PagePlan, SiteChange
    from . import site_changes as sc
    mode = settings(b)["policy"]["website_changes"]
    caps = sc.capabilities(db, b)
    made = applied = held = 0
    progress(db, b, "Re-checking recent changes on the live pages")
    undone = sc.watchdog(db, b)
    redo = _unique_titles(db, b)
    for pl_ in db.scalars(select(PagePlan).where(PagePlan.business_id == b.id)):  # a plan that was rewritten after its change went live is put on the page again
        last = db.scalar(select(SiteChange).where(SiteChange.business_id == b.id, SiteChange.url == pl_.url, SiteChange.status.in_(("applied", "verified"))).order_by(SiteChange.id.desc()))
        want = " ".join(sc.strip_brand((pl_.plan or {}).get("title") or "", b.name).lower().split())
        if last is not None and want and " ".join(sc.strip_brand((last.fields or {}).get("title") or "", b.name).lower().split()) != want:
            redo.add(pl_.url)
    progress(db, b, "Looking for page plans that are not on the site yet")
    for plan in db.scalars(select(PagePlan).where(PagePlan.business_id == b.id).order_by(PagePlan.id)):
        if made >= 3:
            break
        done = db.scalar(select(SiteChange).where(SiteChange.business_id == b.id, SiteChange.url == plan.url, SiteChange.status.in_(("pending", "verified", "applied", "manual", "rejected", "failed"))))
        if done is not None and plan.url not in redo:
            continue
        ch = sc.propose(db, b, plan.url, plan.plan or {})
        if ch is None:
            continue
        made += 1
        if mode == "auto" and caps["can_apply"]:
            from . import guards
            ok, why_not = guards.meta_ok(ch.fields or {})
            if not ok:
                ch.note = f"Held for you by the safety check: {why_not}."
                db.commit()
                held += 1
                continue
            applied += int(sc.apply(db, b, ch).status in ("verified", "applied"))
    if not made:
        return {"skipped": "No page plan has a change waiting."}
    return {"done": made, "note": f"{made} change{'s' if made != 1 else ''} prepared" + (f", {applied} applied and confirmed on the live page." if mode == "auto" and caps["can_apply"] else ": they wait for your approval in Website changes." if caps["can_apply"] else f": {caps['needs'][0] if caps['needs'] else 'the site has no connection that can apply them'}")}


def _age_days(dt) -> float | None:
    if dt is None:
        return None
    return (datetime.now(timezone.utc) - (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc))).total_seconds() / 86400


WEBSITE_AUDITS = ("onpage", "technical", "backlinks")


_audit_memo: ContextVar[dict | None] = ContextVar("audit_memo", default=None)


def _latest_audits(db: Session, b: Business, with_result: bool = False) -> dict[str, Any]:
    """The newest finished audit of each kind. The large `result` JSON is read only by the callers that need it (with_result=True); within one overview the answer is read once."""
    from . import audits
    memo = _audit_memo.get()
    key = (b.id, with_result)
    if memo is not None and key in memo:
        return memo[key]
    out = audits.latest(db, b, with_result=with_result)
    if memo is not None:
        memo[key] = out
    return out


def _issues(db: Session, b: Business) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for kind, a in _latest_audits(db, b).items():
        if a.status == "done" and kind in WEBSITE_AUDITS:  # the Google profile is another agent's job
            out += [{**i, "audit": kind} for i in (a.issues or []) if isinstance(i, dict) and i.get("area") != "GBP"]
    return out


def _step_audit(db: Session, b: Business) -> dict[str, Any]:
    from . import audits
    if not b.website:
        return {"skipped": "The project has no website address."}
    kinds = list(WEBSITE_AUDITS)
    old = _latest_audits(db, b)
    fresh = bool(((b.seo_autopilot or {}).get("live") or {}).get("fresh_audit"))  # a run started by a person audits the site again, so it works on the current site
    due = kinds if fresh else [k for k in kinds if not (old.get(k) and old[k].status == "done" and (_age_days(old[k].finished_at) or 99) < 1)]
    if due:
        audits.run_all(db, b, due)
    iss = _issues(db, b)
    lv = {x: sum(1 for i in iss if i.get("level") == x) for x in ("critical", "serious", "warning")}
    score = audits.overall(db, b)
    note = (f"Audited {', '.join(due)}. " if due else "Audit is recent (under a day old). ") + f"Score {score if score is not None else 'not measured'}; {lv['critical']} critical, {lv['serious']} serious, {lv['warning']} warnings."
    b.seo_autopilot = {**(b.seo_autopilot or {}), "audit_summary": {"at": datetime.now(timezone.utc).isoformat(), "score": score, **lv, "areas": sorted({i.get("area") or i["audit"] for i in iss if i.get("level") == "critical"})}}
    db.commit()
    return {"done": len(due), "note": note}


def _step_fix_critical(db: Session, b: Business) -> dict[str, Any]:
    from . import agent
    iss = [i for i in _issues(db, b) if i.get("level") in ("critical", "serious")]
    if not iss:
        return {"skipped": "The audit found no critical or serious problem."}
    tasks = agent.plan_from_audits(db, b, iss)
    crit = sum(1 for i in iss if i.get("level") == "critical")
    return {"done": len(tasks), "note": f"{len(tasks)} fix tasks are ready for approval, starting with {crit} critical problem{'s' if crit != 1 else ''}: " + "; ".join(t.title for t in tasks[:3])}


def _step_code_fixes(db: Session, b: Business) -> dict[str, Any]:
    from . import fix_agent
    try:
        return fix_agent.run(db, b, settings(b)["policy"]["code_fixes"])
    except fix_agent.Skip as exc:
        return {"skipped": str(exc)}


def _step_blog(db: Session, b: Business) -> dict[str, Any]:
    from . import blog_agent
    return blog_agent.run(db, b, settings(b)["policy"]["blog_publish"])


def _step_links(db: Session, b: Business) -> dict[str, Any]:
    from . import link_agent
    return link_agent.run(db, b, settings(b)["policy"]["link_building"])


def _step_services(db: Session, b: Business) -> dict[str, Any]:
    import re
    from . import audits, business_understanding as bu
    from . import ai
    if not b.website:
        return {"skipped": "The project has no website address."}
    brief = getattr(b, "business_brief", None) or {}
    if not brief.get("offerings") or (_age_days(_dt(brief.get("built_at"))) or 99) > 30:
        if not ai.is_configured():
            return {"skipped": "AI is not set up, so the site cannot be read for its services."}
        brief = bu.build(db, b)
    on = _latest_audits(db, b, with_result=True).get("onpage")
    pages = ((on.result or {}).get("pages") or []) if on and on.status == "done" else []
    if not pages:
        return {"skipped": "No pages are crawled yet, so services cannot be matched to pages."}
    def words(t: str) -> set[str]:
        return {w for w in re.findall(r"[a-z0-9]{3,}", t.lower()) if w not in ("and", "the", "for", "with", "our")}
    rows = []
    for name in brief.get("offerings") or []:
        w = words(name)
        hit = next((p for p in pages if w and w <= words(f"{p.get('url', '')} {p.get('title', '')} {p.get('h1', '')}".replace("-", " "))), None)
        rows.append({"service": name, "page": hit.get("url") if hit else None})
    missing = [r["service"] for r in rows if not r["page"]]
    b.seo_autopilot = {**(b.seo_autopilot or {}), "services": {"at": datetime.now(timezone.utc).isoformat(), "rows": rows, "search_terms": brief.get("customer_search_terms") or []}}
    db.commit()
    return {"done": len(rows), "note": f"{len(rows)} services found on the site; {len(missing)} have no page of their own" + (f": {', '.join(missing[:4])}." if missing else ".")}


def _dt(v):
    try:
        return datetime.fromisoformat(v) if v else None
    except ValueError:
        return None


def _step_competitors(db: Session, b: Business) -> dict[str, Any]:
    from . import site_research, workplan
    if not b.website:
        return {"skipped": "The project has no website address."}
    prof = site_research.get(db, b)
    if prof is not None and prof.status == "done" and (_age_days(getattr(prof, "updated_at", None) or getattr(prof, "created_at", None)) or 99) < 28:
        return {"skipped": "Competitor and site research is recent (under 28 days)."}
    workplan.research_cycle(db, b)
    return {"done": 1, "note": "Site and competitor research refreshed and added to the plan."}


def _step_backlinks(db: Session, b: Business) -> dict[str, Any]:
    from . import audits
    if not b.website:
        return {"skipped": "The project has no website address."}
    a = _latest_audits(db, b).get("backlinks")
    if a and a.status == "done" and (_age_days(a.finished_at) or 99) < 6:
        return {"skipped": "Backlinks were audited in the last 6 days."}
    a = audits.run(db, b, "backlinks")
    if a.status != "done":
        return {"skipped": f"The backlink check failed: {(a.error or '')[:120]}"}
    return {"done": 1, "note": f"Backlinks audited: score {a.score if a.score is not None else 'not measured'}, {len(a.issues or [])} issues."}


def _step_weekly_plan(db: Session, b: Business) -> dict[str, Any]:
    from . import workplan
    st = workplan.weekly_cycle(db, b)
    return {"done": 1, "note": "This week's plan is ready: " + ", ".join(f"{k} {v}" for k, v in (st or {}).items() if isinstance(v, int))[:160]}


_R = {"audit": _step_audit, "fix_critical": _step_fix_critical, "code_fixes": _step_code_fixes, "services": _step_services, "competitors": _step_competitors, "keywords": _step_keywords, "mapping": _step_mapping,
      "page_plans": _step_page_plans, "website_changes": _step_website, "indexing": _step_indexing, "backlinks": _step_backlinks, "link_building": _step_links, "content_research": _step_content_research, "social": _step_social, "rank_tracking": _step_rank_tracking, "blog_publish": _step_blog, "weekly_plan": _step_weekly_plan}
RUNNERS = {k: _R[k] for k in ORDER if k in _R}


def _live(db: Session, b: Business, live: dict[str, Any]) -> None:
    """What the agent is doing right now, kept in the project so every page and every server process sees it."""
    live["updated"] = datetime.now(timezone.utc).isoformat()
    b.seo_autopilot = {**(b.seo_autopilot or {}), "live": live}
    db.add(b)
    db.commit()


_TRANSIENT = ("rate limit", "429", "timeout", "timed out", "temporar", "502", "503", "504", "connection", "ssl", "server closed", "operationalerror", "too many", "unavailable", "reset by peer", "try again")


def _explain(exc: Exception) -> str:
    """The error in plain words, with what the agent concluded."""
    t = str(exc).strip() or exc.__class__.__name__
    low = t.lower()
    if "interpreter shutdown" in low:
        why = "The server was stopped or restarted while this step was running."
    elif "rate limit" in low or "429" in low:
        why = "The AI service was busy (rate limit)."
    elif "timeout" in low or "timed out" in low or "connection" in low:
        why = "A network call to another service did not answer in time."
    elif "403" in low or "401" in low:
        why = "A connected account refused the action (permission or token)."
    elif "404" in low:
        why = "Something the step needed was not found (wrong address or removed)."
    else:
        why = "The step stopped with an error."
    return f"{why} ({t[:140]})"


def _self_heal(db: Session, b: Business, key: str, fn) -> tuple[dict[str, Any], int]:
    """Runs a step; on an error the agent diagnoses it, cleans up the database session and tries again by itself (up to 3 attempts,
    waiting longer each time when the cause looks temporary). Nothing here asks a person."""
    import time
    last: Exception | None = None
    for attempt in (1, 2, 3):
        try:
            return fn(db, b), attempt
        except Exception as exc:  # noqa: BLE001
            last = exc
            db.rollback()
            try:
                db.refresh(b)
            except Exception:  # noqa: BLE001
                pass
            if attempt == 3 or "interpreter shutdown" in str(exc).lower():
                break  # the server itself is going down: retrying cannot work
            transient = any(w in str(exc).lower() for w in _TRANSIENT)
            wait = (20 if attempt == 1 else 60) if transient else 3
            progress(db, b, f"Error: {_explain(exc)[:110]}. {'Waiting' if transient else 'Resetting'} {wait}s, then attempt {attempt + 1} of 3")
            time.sleep(wait)
    raise last  # type: ignore[misc]


def progress(db: Session, b: Business, text: str) -> None:
    """A line of detail under the step that is running now (what it is looking at, fixing or committing), shown live on the page."""
    try:
        lv = dict((b.seo_autopilot or {}).get("live") or {})
        if not lv.get("running") or not lv.get("current"):
            return
        steps = [dict(x) for x in lv.get("steps", [])]
        for x in steps:
            if x["action"] == lv["current"]:
                x["log"] = ((x.get("log") or []) + [{"at": datetime.now(timezone.utc).isoformat(), "text": text[:160]}])[-12:]
        _live(db, b, {**lv, "steps": steps})
    except Exception:  # noqa: BLE001 -- progress lines must never break a fix
        db.rollback()


def _heartbeat(business_id: int, started: str) -> None:
    """While a run is going, mark the project as alive every minute. When the server stops (a restart or a deploy), the beats stop with it, and the page shows the run as interrupted within minutes."""
    import threading
    import time

    from ..db import SessionLocal

    def beat() -> None:
        while True:
            time.sleep(60)
            try:
                with SessionLocal() as d:
                    b = d.get(Business, business_id)
                    lv = (b.seo_autopilot or {}).get("live") if b else None
                    if not lv or not lv.get("running") or lv.get("started") != started:
                        return
                    b.seo_autopilot = {**b.seo_autopilot, "live": {**lv, "updated": datetime.now(timezone.utc).isoformat()}}
                    d.add(b)
                    d.commit()
            except Exception:  # noqa: BLE001
                continue
    threading.Thread(target=beat, daemon=True).start()


def live_state(b: Business) -> dict[str, Any] | None:
    lv = (b.seo_autopilot or {}).get("live")
    if not lv:
        return None
    if lv.get("running"):  # a run that stopped updating (the server restarted) is not "working"
        age = _age_days(_dt(lv.get("updated")))
        if age is None or age * 1440 > 4:  # a live run beats every minute (see _heartbeat); silence for 4 minutes means its server stopped
            return {**lv, "running": False, "stale": True}
    return lv


def start_in_background(business_id: int, only: str | None = None) -> bool:
    """Starts a run in its own thread and returns at once; progress is in live_state(). False when one is already running."""
    import threading

    from ..db import SessionLocal
    with SessionLocal() as db:
        b = db.get(Business, business_id)
        lv = live_state(b) if b else None
        if b is None or (lv and lv.get("running")):
            return False

    def work() -> None:
        with SessionLocal() as db2:
            try:
                run(db2, db2.get(Business, business_id), force=True, only=only)
            except Exception:  # noqa: BLE001
                logger.exception("seo autopilot background run failed for %s", business_id)
    threading.Thread(target=work, daemon=True).start()
    return True


def run(db: Session, b: Business, force: bool = False, only: str | None = None) -> dict[str, Any]:
    """Do what is due for this project, in journey order. A step that fails or cannot run is reported and the next still runs. `only` runs one step."""
    st = settings(b)
    if not st["enabled"] and not force:
        return {"skipped": "off"}
    from . import flow
    journey = flow.evaluate(db, b)
    try:  # the agent learns its project again every week (and the first time), before the work starts
        from . import agent_profile
        at = _dt((((b.seo_autopilot or {}).get("agent")) or {}).get("trained_at"))
        if at is None or (_age_days(at) or 99) > 7:
            agent_profile.build(db, b)
    except Exception:  # noqa: BLE001 -- the run goes on with what it knew
        db.rollback()
    todo = [k for k in RUNNERS if only in (None, k)]
    started = datetime.now(timezone.utc).isoformat()
    live = {"running": True, "started": started, "current": None, "only": only, "fresh_audit": bool(force and only in (None, "audit")),
            "steps": [{"action": k, "label": ACTIONS[k]["label"], "mode": st["policy"][k], "status": "off" if st["policy"][k] == "never" else "waiting"} for k in todo]}
    _live(db, b, live)
    _heartbeat(b.id, started)
    results = []
    for key, fn in RUNNERS.items():
        if key not in todo:
            continue
        spec, mode = ACTIONS[key], st["policy"][key]
        row = {"action": key, "label": spec["label"], "mode": mode}
        slot = next(x for x in live["steps"] if x["action"] == key)
        if mode == "never":
            results.append({**row, "status": "off", "note": "Switched off in the policy."})
            continue
        slot["status"], live["current"], slot["started"] = "running", key, datetime.now(timezone.utc).isoformat()
        _live(db, b, live)
        try:
            from . import agent_profile
            with agent_profile.active(b):  # every AI request in this step knows which business it writes for
                out, tries = _self_heal(db, b, key, fn)
            row.update(status="skipped" if out.get("skipped") else "done", note=out.get("skipped") or out.get("note"), count=out.get("done", 0))
            if tries > 1:
                row["note"] = f"{row.get('note') or ''} (worked on attempt {tries}: the agent recovered from an error by itself)".strip()
        except Exception as exc:  # noqa: BLE001 -- one failing step never stops the others
            db.rollback()
            logger.exception("seo autopilot %s failed for %s", key, b.id)
            row.update(status="failed", note=f"{_explain(exc)} The agent already retried; it tries again on the next run.")
        results.append(row)
        slot["log"] = next((x.get("log") for x in ((b.seo_autopilot or {}).get("live") or {}).get("steps", []) if x["action"] == key), None)
        slot.update(status=row["status"], note=row.get("note"), finished=datetime.now(timezone.utc).isoformat())
        _live(db, b, live)
    for key, spec in ACTIONS.items():
        if not spec["live"] and only in (None, key):
            results.append({"action": key, "label": spec["label"], "mode": st["policy"][key], "status": "coming", "note": spec["why"]})
    results = [{**r_, "note": (str(r_["note"])[:600] if r_.get("note") else r_.get("note"))} for r_ in results]
    run_row = {"at": datetime.now(timezone.utc).isoformat(), "steps": results, "journey_done": journey["done"], "journey_total": journey["total"], "stage": journey.get("stage"), "only": only}
    cur = settings(b)
    live.update(running=False, current=None, finished=run_row["at"])
    prev_runs = [r for r in cur["runs"]]
    b.seo_autopilot = {**(b.seo_autopilot or {}), "enabled": cur["enabled"], "policy": cur["policy"], "live": {**live, "updated": run_row["at"]}, "digest_to": cur["digest_to"]}
    if only is None:  # a single-step test run is shown live but is not a weekly run
        b.seo_autopilot = {**b.seo_autopilot, "last_run": run_row, "runs": [run_row, *prev_runs][:6]}
    elif cur.get("last_run") and results:  # ...but its result replaces that step's old result, so a fixed failure stops being reported
        lr = dict(cur["last_run"])
        lr["steps"] = [results[0] if x["action"] == only else x for x in lr["steps"]]
        b.seo_autopilot = {**b.seo_autopilot, "last_run": lr, "runs": [lr, *prev_runs[1:]]}
    db.add(b)
    log(db, "seo_autopilot", "run", b.id, done=[r["action"] for r in results if r["status"] == "done"], failed=[r["action"] for r in results if r["status"] == "failed"])
    db.commit()
    invalidate(b.id)
    return run_row


# ------------------------------------------------------------------------------------------------------------ the overview page
PHASES = [
    ("foundation", "1. Foundation", "Audit the site and fix what is critical", ["audit", "fix_critical", "code_fixes", "services"]),
    ("research", "2. Research", "Competitors and the keywords to win", ["competitors", "keywords"]),
    ("optimise", "3. Optimise the website", "Put each keyword on its best page and update the page", ["mapping", "page_plans", "website_changes", "indexing"]),
    ("authority", "4. Authority", "Backlinks: find, check and audit", ["backlinks", "link_building"]),
    ("content", "5. Content and reach", "Research what to publish, then post it", ["content_research", "social", "blog_publish"]),
    ("review", "6. Rankings and weekly plan", "Track every keyword and page day by day, then the week's work list", ["rank_tracking", "weekly_plan"]),
]


def _week_text(db: Session, b: Business, key: str) -> str:
    """What the agent will do on its next run, from the project's real state (never a guess about results)."""
    from ..models import AgentTask, PagePlan, SiteChange, SocialAccount
    from sqlalchemy import func
    au = _latest_audits(db, b)
    age = lambda k: (_age_days(au[k].finished_at) if au.get(k) and au[k].status == "done" else None)  # noqa: E731
    if key == "audit":
        a = age("onpage")
        return "Will crawl and audit the site now: it has never been audited." if a is None else (f"Will re-audit the site: the last audit is {int(a)} days old." if a >= 6 else f"No new audit needed: the last one is {int(a)} days old.")
    if key == "fix_critical":
        n = len([i for i in _issues(db, b) if i.get("level") in ("critical", "serious")])
        return f"Will turn the {n} critical and serious audit problems into fix tasks (up to 10 per run)." if n else "Nothing critical or serious to fix."
    if key == "code_fixes":
        from . import fix_agent
        try:
            pl = _plan_once(db, b)
        except Exception:  # noqa: BLE001
            db.rollback()
            pl = []
        can = [p for p in pl if p["can_fix"] and not p["done"]]
        return f"{len(can)} problem{'s' if len(can) != 1 else ''} can be fixed in the code now; {sum(1 for p in pl if not p['can_fix'])} need a developer or the server." if pl else "No critical or serious problems to fix."
    if key == "services":
        rows = ((b.seo_autopilot or {}).get("services") or {}).get("rows")
        return "Will read the site and list the services." if rows is None else f"Services known: {len(rows)}. It re-reads the site monthly."
    if key == "competitors":
        return "Will refresh the competitor and site research (monthly)."
    if key == "keywords":
        n = db.scalar(select(func.count(AgentTask.id)).where(AgentTask.business_id == b.id, AgentTask.kind == "keyword_add", AgentTask.status == "pending")) or 0
        return f"Will suggest up to 5 new keywords; {n} already wait." if n else "Will suggest up to 5 new keywords to track."
    if key == "mapping":
        return "Will give every tracked keyword that has no page the best page for it."
    if key == "page_plans":
        n = db.scalar(select(func.count(PagePlan.id)).where(PagePlan.business_id == b.id)) or 0
        return f"Will write the SEO plan (title, description, H1, keywords) for the next page; {n} plans saved so far."
    if key == "website_changes":
        n = db.scalar(select(func.count(SiteChange.id)).where(SiteChange.business_id == b.id, SiteChange.status.in_(("pending", "manual", "failed")))) or 0
        return f"Will prepare up to 3 page changes from the plans and apply them; {n} are not live yet."
    if key == "rank_tracking":
        return "Will read Search Console and save the newest daily positions of every tracked keyword and every page (it also runs by itself every day)."
    if key == "indexing":
        return "Will read the sitemap and send new and changed pages to the search engines."
    if key == "backlinks":
        a = age("backlinks")
        return "Will audit the backlinks now." if a is None else (f"Will re-check the backlinks: the last audit is {int(a)} days old." if a >= 6 else f"Backlinks were audited {int(a)} days ago: nothing due.")
    if key == "link_building":
        from . import link_agent
        d = link_agent.drafts(b)
        return f"Will write up to {link_agent.MAX_PER_RUN} outreach emails to sites that link to competitors; {sum(1 for x in d if x.get('status') == 'draft')} drafts wait, {sum(1 for x in d if x.get('status') == 'sent')} sent so far."
    if key == "content_research":
        cp = (b.seo_autopilot or {}).get("content_plan") or {}
        return "Will research topics with the AI." if not cp else f"Content plan has {len(cp.get('topics') or [])} topics; it is rebuilt weekly."
    if key == "social":
        n = db.scalar(select(func.count(SocialAccount.id)).where(SocialAccount.business_id == b.id, SocialAccount.status == "connected")) or 0
        return f"Will write up to 2 posts for each of the {n} connected networks." if n else "No social network is connected: nothing to post yet."
    if key == "blog_publish":
        from ..models import Article
        n = sum(1 for a in db.scalars(select(Article).where(Article.business_id == b.id)) if (a.stats or {}).get("autopilot"))
        return f"Will write the next article from the content plan (one at a time); {n} written by the agent so far."
    if key == "weekly_plan":
        return "Will close last week and build this week's work list."
    return ""


def _page_seo(db: Session, b: Business) -> list[dict[str, Any]]:
    """Each page's plan (the Page SEO list) and whether its title and description are on the live page."""
    from urllib.parse import urlsplit

    from ..models import PagePlan, SiteChange
    out = []
    for p in db.scalars(select(PagePlan).where(PagePlan.business_id == b.id).order_by(PagePlan.id)):
        ch = db.scalar(select(SiteChange).where(SiteChange.business_id == b.id, SiteChange.url == p.url).order_by(SiteChange.id.desc()))
        pl = p.plan or {}
        kw = pl.get("primary")
        out.append({"path": urlsplit(p.url).path or "/", "keyword": kw.get("keyword") if isinstance(kw, dict) else kw, "title": pl.get("title"), "status": p.status,
                    "on_site": ch.status if ch else None})
    return out


def _growth_web(db: Session, b: Business) -> list[dict[str, Any]]:
    """The Growth Plan's open website tasks, and who does each: the agent (a file in the repo, or page titles and descriptions through the page plans) or a person."""
    from . import fix_agent, growth_solutions as gs
    meta = ("fix.site.meta", "fix.xray.description", "fix.xray.title", "fix.onpage.title_length", "fix.onpage.duplicate_titles", "fix.onpage.duplicate_desc", "fix.onpage.missing_desc")
    out = []
    try:
        rows = fix_agent.growth_open(db, b)
    except Exception:  # noqa: BLE001
        db.rollback()
        return []
    for a in rows:
        if a.period != "fix" or not gs.is_website_side(a):
            continue
        if a.key.startswith(fix_agent.GROWTH_FILES):
            who, how = "agent", "The agent commits this file to the site."
        elif a.key.startswith(meta):
            who, how = "agent", "Done through the page SEO plans and website changes."
        elif a.key.startswith("fix.security.") or re.search(r"content-security|hsts|referrer-policy|x-content-type|x-frame|permissions-policy|inside another site|frame\b", a.title, re.I):
            who, how = "both", "The agent wrote the server settings file into the site's repo (deploy/nginx-seo.conf). A person pastes it into nginx once and reloads."
        elif re.search(r"alt text|skip(s)? heading|heading levels|headings (do not|in order)|form fields? (without|have)|labels?\b|buttons? with no text|links? with no text|lazy-load|0 h1|no h1|h1 heading", a.title, re.I):
            who, how = "agent", "The agent edits the page files in the site's code and commits them."
        else:
            who, how = "person", "A change inside a page's content or layout: the exact code is in the Growth Plan task."
        out.append({"id": a.id, "title": a.title, "area": a.area, "who": who, "how": how})
    out.sort(key=lambda x: (x["who"] != "agent", x["title"]))
    return out


def _code_issues(db: Session, b: Business) -> list[dict[str, Any]]:
    from . import fix_agent
    try:
        return _plan_once(db, b)
    except Exception:  # noqa: BLE001
        db.rollback()
        return []


def _plan_once(db: Session, b: Business) -> list[dict[str, Any]]:
    """fix_agent.plan reads the audit details; within one overview it is worked out once."""
    from . import fix_agent
    memo = _audit_memo.get()
    if memo is not None and ("plan", b.id) in memo:
        return memo[("plan", b.id)]
    out = fix_agent.plan(db, b)
    if memo is not None:
        memo[("plan", b.id)] = out
    return out


_OV: dict[int, tuple[float, dict]] = {}
_PROJ: dict[int, tuple[float, Any]] = {}


def invalidate(business_id: int) -> None:
    """Forget the saved overview of a project (after a setting or a run changed something)."""
    _OV.pop(business_id, None)


def overview(db: Session, b: Business) -> dict[str, Any]:
    """The whole page's data. Built from about 80 small reads, so it is kept for a minute per project; anything that changes the project calls invalidate()."""
    hit = _OV.get(b.id)
    if hit and time.monotonic() - hit[0] < 60:
        return {**hit[1], "live": live_state(b)}  # the running state is always current
    tok = _audit_memo.set({})
    try:
        out = _overview(db, b)
    finally:
        _audit_memo.reset(tok)
    _OV[b.id] = (time.monotonic(), out)
    return out


def _overview(db: Session, b: Business) -> dict[str, Any]:
    from ..models import Schedule, SiteChange
    from . import flow, site_changes, weekly_review
    st = settings(b)
    last = {s["action"]: s for s in ((st.get("last_run") or {}).get("steps") or [])}
    phases = []
    for pid, title, sub, keys in PHASES:
        steps = []
        for k in keys:
            spec = ACTIONS[k]
            try:
                will = _week_text(db, b, k)
            except Exception:  # noqa: BLE001
                db.rollback()
                will = ""
            ls = last.get(k) or {}
            steps.append({"key": k, "label": spec["label"], "why": spec["why"], "modes": list(spec["modes"]), "mode": st["policy"][k], "live": spec["live"], "will": will,
                          "last_status": ls.get("status"), "last_note": ls.get("note")})
        phases.append({"id": pid, "title": title, "subtitle": sub, "steps": steps})
    pc = _PROJ.get(b.id)
    if pc and time.monotonic() - pc[0] < 120:  # the weekly review summary reads a lot of tables and changes slowly
        proj = pc[1]
    else:
        proj = weekly_review.project(db, b)
        _PROJ[b.id] = (time.monotonic(), proj)
    sched = db.scalar(select(Schedule).where(Schedule.business_id == b.id, Schedule.job == "seo_autopilot"))
    critical = [{"title": i.get("title"), "area": i.get("area") or i.get("audit"), "level": i.get("level"), "fix": (i.get("fix") or "")[:200]} for i in _issues(db, b) if i.get("level") == "critical"][:8]
    ch = db.scalars(select(SiteChange).where(SiteChange.business_id == b.id).order_by(SiteChange.id.desc()).limit(8)).all()
    events = []
    fixed_since: dict[str, str] = {}  # a step that later succeeded: its older failures are history, not a current problem
    for r in (st.get("runs") or [])[:6]:
        for x in r["steps"]:
            if x["status"] == "done":
                fixed_since[x["action"]] = max(fixed_since.get(x["action"], ""), r["at"])
    for r in (st.get("runs") or [])[:6]:
        for x in r["steps"]:
            if x["status"] == "failed" and fixed_since.get(x["action"], "") > r["at"]:
                continue
            if x["status"] in ("done", "failed") and x.get("note") and x.get("action") in ACTIONS:  # steps of removed actions (the Google profile) are not shown
                events.append({"at": r["at"], "what": x["label"], "status": x["status"], "note": x["note"], "kind": "step"})
    for c in db.scalars(select(SiteChange).where(SiteChange.business_id == b.id, SiteChange.applied_at.is_not(None)).order_by(SiteChange.applied_at.desc()).limit(10)):
        events.append({"at": c.applied_at.isoformat(), "what": "Website change", "status": "done" if c.status in ("applied", "verified") else c.status, "kind": "site",
                       "note": f"{c.status.title()}: {c.url}" + (f" - {(c.fields or {}).get('title')}" if (c.fields or {}).get("title") else "")})
    for d in ((b.seo_autopilot or {}).get("link_drafts") or [])[:10]:
        if d.get("status") == "sent":
            events.append({"at": d.get("at") or d.get("created"), "what": "Backlink outreach", "status": "done", "note": f"Email sent to {d['domain']}", "kind": "link"})
    events.sort(key=lambda e: e["at"] or "", reverse=True)
    return {"live": live_state(b), "activity": events[:40], "phases": phases, "next_run_at": sched.next_run_at.isoformat() if sched and sched.next_run_at and st["enabled"] else None,
            "growth": {"now": proj["now"], "moved": proj["moved"], "compared_with": proj["compared_with"], "snapshots": [{"at": s["at"], "v": s["v"]} for s in reversed((b.seo_autopilot or {}).get("snapshots") or [])],
                       "week": proj["week"], "audit": (b.seo_autopilot or {}).get("audit_summary")},
            "waiting": proj["waiting"], "problems": proj["problems"], "critical": critical,
            "changes": [site_changes.public(c) for c in ch], "code_issues": _code_issues(db, b), "growth_web": _growth_web(db, b), "page_seo": _page_seo(db, b), "link_drafts": [d for d in ((b.seo_autopilot or {}).get("link_drafts") or []) if d.get("status") == "draft"], "services": (b.seo_autopilot or {}).get("services"), "content_plan": (b.seo_autopilot or {}).get("content_plan")}
