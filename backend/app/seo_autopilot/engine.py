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
import sys
import re
import logging
import time
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Business
from ..services.activity import log

logger = logging.getLogger("seo.autopilot.seo")
MODES = ("auto", "ask", "never")
# key -> (label, journey step, what it does, modes allowed, default)
ACTIONS: dict[str, dict[str, Any]] = {
    "keywords": {"label": "Suggest keywords to track", "step": "keywords", "modes": ("auto", "ask", "never"), "default": "auto", "live": True,
                 "why": "From your site, Search Console and the competitors. Ask: each waits for approval (tracking costs rank checks). Automatic: up to 5 are tracked per run."},
    "mapping": {"label": "Map keywords to pages", "step": "mapping", "modes": ("auto", "never"), "default": "auto", "live": True, "why": "Gives each tracked keyword the page that should rank for it."},
    "page_plans": {"label": "Write page SEO plans", "step": "pages", "modes": ("auto", "never"), "default": "auto", "live": True,
                   "why": "One header-menu page per run: title, description, H1 and keywords, saved as a draft. Nothing is changed on the website."},
    "indexing": {"label": "Get new pages indexed", "step": "indexing", "modes": ("auto", "never"), "default": "auto", "live": True, "why": "Reads the sitemap and sends new and changed pages to the search engines."},
    "ai_visibility": {"label": "AI answers, AI search and search experience (AEO, GEO, SXO)", "step": "indexing", "modes": ("auto", "never"), "default": "auto", "live": True,
                      "why": "Finds what stops the site from being used as an answer by AI assistants (AEO), from being named by AI search (GEO) and from being reached and understood by Google (SXO), lists each problem with who fixes it, runs the checks that are cheap (page checks every day, the AI questions every week) and leaves the fixes to the code and page steps, which write the files and text."},
    "website_changes": {"label": "Apply SEO changes to the website", "step": "pages", "modes": ("auto", "ask", "never"), "default": "auto", "live": True,
                        "why": "Title and description from each page plan, set on the live page, read back, and undoable. Needs the website connection (see Website changes below). Every page that needs it, up to 40 per run, written as one commit. Canonical, share tags and structured data follow their own setting (Ask me / Auto)."},
    "blog_publish": {"label": "Write and publish blog posts", "step": "content", "modes": ("auto", "ask", "never"), "default": "ask", "live": True,
                     "why": "Takes the next topic of the content plan, writes the article with the Blog Studio pipeline, and keeps at most one open at a time. Ask: it waits in Blog Studio for you to publish. Automatic: it is published to the connected website when it has 500+ words and at most 2 warnings."},
    "social": {"label": "Post to social networks", "step": "content", "modes": ("auto", "ask", "never"), "default": "ask", "live": True,
               "why": "Writes up to 2 posts per connected network each run, from your profile and latest blog post. Ask first: they wait as drafts. Automatic: they are scheduled on weekday mornings. Connect the networks below first."},
}
ACTIONS.update({
    "audit": {"label": "Audit the website (on-page, technical, off-page)", "step": "audit", "modes": ("auto", "never"), "default": "auto", "live": True,
              "why": "First step of every run: crawls the site and checks links, citations and backlinks, then lists what is broken, by how serious it is. Repeats when the last audit is over a day old."},
    "site_gaps": {"label": "Find what is missing on every page and on the site", "step": "fix", "modes": ("auto", "never"), "default": "auto", "live": True,
                  "why": "Reads every crawled page and lists, for each, what it lacks and where it belongs (one H1, sub-headings, enough text, structured data, contact details, image descriptions, share image), and which standard pages (About, Contact, Services, Privacy, Terms, FAQ, Blog) the site has none of. Changes nothing: missing pages are proposals for a person."},
    "site_layout": {"label": "Learn the site's look and layout", "step": "fix", "modes": ("auto", "never"), "default": "auto", "live": True,
                    "why": "Reads the live pages and their style sheets: the colours and fonts really used, the order of sections on each page (hero, cards, text, FAQ, call to action), the call-to-action wording, and which section most pages have that one page lacks. Changes nothing; the steps that write content use it so what they add matches the page. Repeats every 14 days."},
    "fix_critical": {"label": "Turn critical problems into fixes", "step": "fix", "modes": ("auto", "never"), "default": "auto", "live": True,
                     "why": "The most serious audit findings become fix tasks with the change already drafted. Nothing is changed on the website without the policy below."},
    "services": {"label": "Find the services to be found for", "step": "keywords", "modes": ("auto", "never"), "default": "auto", "live": True,
                 "why": "Reads the site, lists what you sell, and checks which services have no page of their own. Those gaps feed the keyword and content steps."},
    "competitors": {"label": "Find and study competitors", "step": "competitors", "modes": ("auto", "never"), "default": "auto", "live": True,
                    "why": "Re-reads the site and the market, and folds the findings into the weekly plan. Repeats monthly."},
    "backlinks": {"label": "Find and audit backlinks", "step": "links", "modes": ("auto", "never"), "default": "auto", "live": True,
                  "why": "Re-checks the links pointing at the site, flags weak or lost ones, and lists related places to earn new links. Repeats weekly."},
    "page_push": {"label": "Push page-2 keywords to page 1", "step": "pages", "modes": ("auto", "never"), "default": "auto", "live": True,
                  "why": "Takes the tracked keywords that Google shows on pages 2 and 3 (positions 11 to 30), rewrites the plan of the page that ranks so it targets that keyword, and the page-changes step puts it on the site. The position is measured again by rank tracking; a page is tried at most 3 times, 14 days apart."},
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
ACTIONS.update({
    "post_check": {"label": "Check the live pages after the changes", "step": "report", "modes": ("auto", "never"), "default": "auto", "live": True,
                   "why": "Opens each page that received answers and confirms they show on the live site (with the FAQ markup), says which are missing after 2 days, and compares how often AI answers name the business before and after. Changes nothing."},
    "ai_pages": {"label": "Answers for AI search (AEO, GEO, SXO) on each page", "step": "pages", "modes": ("auto", "ask", "never"), "default": "ask", "live": True,
                 "why": "Adds to each page, from its own live text only, a short direct answer, the questions customers ask with FAQPage markup, and a dated line. Up to 3 pages per run. Next.js sites. Ask: a branch and pull request to review. Automatic: straight to the main branch (undoable)."},
    "page_copy": {"label": "Improve the page text (headings and content) for search", "step": "pages", "modes": ("auto", "ask", "never"), "default": "ask", "live": True,
                  "why": "Edits the words visitors read, in the site's own files: the business name spelled one way, address and contact as on the profile, claims nobody can check taken out, and headings and introductions that say what is offered and where, using the tracked keywords naturally. Ask: the edits go to a branch and pull request for you to review. Automatic: committed straight to the main branch (undoable). Product text kept in an admin database is not touched."},
})
ACTIONS["chatgpt_feed"] = {"label": "Build the ChatGPT feed from the services", "step": "content", "modes": ("auto", "ask", "never"), "default": "ask", "live": True,
                         "why": "Lists the services found on the site in the project's ChatGPT feed (name, description, price, link). A service with no price or no link is never listed and is named instead: nothing is invented. Items already in the feed are never changed. Ask: it only says what it would add."}
ACTIONS["keyword_growth"] = {"label": "Improve keywords close to page one", "step": "pages", "modes": ("auto", "never"), "default": "auto", "live": True,
                           "why": "Takes up to 3 tracked keywords at a time that sit at positions 8-20 (or on page one but rarely clicked) from Search Console, and tries one thing every 14 days only while the keyword has not moved up 2 places: the page-text step works on its page, a list of strong pages that should link to it is made, then a planned blog topic that covers it moves to the front of the calendar. Edits nothing on the website by itself; every action is logged and shown in the keyword scorecard."}
ORDER = ["audit", "fix_critical", "site_gaps", "site_layout", "code_fixes", "indexing", "services", "competitors", "keywords", "mapping", "page_push", "page_plans", "website_changes", "keyword_growth", "page_copy", "ai_pages", "ai_visibility", "backlinks", "link_building", "content_research", "blog_publish", "social", "chatgpt_feed", "post_check", "rank_tracking", "weekly_plan"]
ACTIONS = {k: ACTIONS[k] for k in ORDER}
DEFAULTS = {"enabled": False, "policy": {k: v["default"] for k, v in ACTIONS.items()}, "last_run": None, "runs": []}


def settings(b: Business) -> dict[str, Any]:
    cur = dict(b.seo_autopilot or {})
    pol = {k: (cur.get("policy") or {}).get(k, v["default"]) for k, v in ACTIONS.items()}
    pol = {k: (m if m in ACTIONS[k]["modes"] else ACTIONS[k]["default"]) for k, m in pol.items()}
    return {"enabled": bool(cur.get("enabled")), "policy": pol, "last_run": cur.get("last_run"), "runs": cur.get("runs") or [], "digest_to": cur.get("digest_to") or [],
            "head_changes": cur.get("head_changes") if cur.get("head_changes") in ("auto", "ask") else "auto"}  # canonical, share tags, Twitter card and structured data: set by the agent, behind the same safety checks, unless the person says "ask"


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
    if body.get("head_changes") in ("auto", "ask"):
        cur["head_changes"] = body["head_changes"]
    if body.get("digest_to") is not None:
        cur["digest_to"] = [e.strip().lower() for e in body["digest_to"] if "@" in str(e)][:5]
    keep = {k: v for k, v in (b.seo_autopilot or {}).items() if k not in ("enabled", "policy", "last_run", "runs", "digest_to", "head_changes")}  # snapshots, audit summary, services, content plan are kept
    if body.get("blog_stage") is not None:
        from ..services.blog_agent import STAGES
        if body["blog_stage"] in STAGES:
            keep["blog_stage"] = body["blog_stage"]
        else:
            keep.pop("blog_stage", None)  # "auto": the stage is worked out from the site's own figures
    if cur["enabled"] and not was_on:
        keep["allowed"] = {"by": who or "a person", "at": datetime.now(timezone.utc).isoformat()}
    if not cur["enabled"]:
        keep.pop("allowed", None)
    b.seo_autopilot = {**keep, **cur}
    db.add(b)
    db.commit()
    if cur["enabled"] and not was_on:  # switching it on starts the agent's own turns: its schedule is made sure to be on, and the first turn is due in a couple of minutes
        try:
            from ..models import Schedule
            row = db.scalar(select(Schedule).where(Schedule.business_id == b.id, Schedule.job == "seo_autopilot")) or Schedule(business_id=b.id, job="seo_autopilot", every="daily")
            if row.every == "off":
                row.every = "daily"
            row.next_run_at = datetime.now(timezone.utc) + timedelta(minutes=2)
            db.add(row)
            db.commit()
        except Exception:  # noqa: BLE001 - the daily schedule still applies
            db.rollback()
    invalidate(b.id)
    return settings(b)


def _approve_pending(db: Session, b: Business, kind: str, cap: int) -> tuple[int, str | None]:
    """Policy "auto": approve what this run (or an earlier one) prepared, as the autopilot. A refusal is reported, never forced."""
    from ..models import AgentTask
    from ..services import autopilot
    n, why = 0, None
    for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == kind, AgentTask.status == "pending", AgentTask.requires_approval.is_(True)).order_by(AgentTask.id).limit(cap)):
        if (t.detail or {}).get("source") != "autopilot":
            continue  # only what the autopilot itself prepared; anything a person or another agent wrote still waits for a person
        if kind == "keyword_add":
            from ..services import guards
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


def weak_pages(db: Session, b: Business, days: int = 28) -> set[str]:
    """Pages Google already shows (100+ impressions) but that get fewer clicks than their position should: their title and description are what to rewrite first (Search Insights, from the saved Search Console log)."""
    from ..models import PageRankLog
    from ..services import search_insights as si
    since = datetime.now(timezone.utc).date() - timedelta(days=days)
    rows = db.execute(select(PageRankLog.url, func.sum(PageRankLog.impressions), func.sum(PageRankLog.clicks), func.avg(PageRankLog.position)).where(PageRankLog.business_id == b.id, PageRankLog.day >= since).group_by(PageRankLog.url)).all()
    out = set()
    for u, imp, clk, pos in rows:
        if imp and imp >= 100 and pos is not None and (clk or 0) / imp < 0.6 * si.expected_ctr(float(pos)):
            out.add(u.rstrip("/").lower())
    return out


def _strategy(db: Session, b: Business) -> str:
    """Once a week: the Strategy Builder on the best keywords being worked on (up to 5). Its topics (a pillar page and the narrower pages around it) are saved for the plan; nothing is created from them automatically."""
    from ..services import keyword_intel, keyword_strategy
    seeds = [r["keyword"] for r in keyword_intel.focus_queue(db, b) if not r["done"]][:5]
    if not seeds:
        return ""
    r = keyword_strategy.build(db, b, seeds)
    if r.get("state") != "ok":
        return f" Strategy Builder: {r.get('message', 'no answer')[:120]}"
    topics = [{"topic": t["topic"], "volume": t["volume"], "pillar": t["pillar"]["keyword"], "pages": [{"lead": p_["lead"], "volume": p_["volume"]} for p_ in t["pages"][:8]]} for t in r["topics"][:12]]
    b.seo_autopilot = {**(b.seo_autopilot or {}), "strategy": {"at": datetime.now(timezone.utc).isoformat(), "seeds": r["seeds"], "topics": topics, "source": r["source"]}}
    db.commit()
    return f" Strategy Builder: {len(topics)} topics (pillar page plus narrower pages) saved from {len(r['seeds'])} focus keywords."


def _step_keywords(db: Session, b: Business) -> dict[str, Any]:
    from ..services import autopilot
    if settings(b)["policy"]["keywords"] == "auto":
        # autonomous keyword research, the same engine as the manual workspace: collect from every connected source, enrich, evaluate, start tracking the relevant high and medium ones,
        # then cluster and map. Once a week: the evaluation itself skips work when nothing changed.
        from ..services import keyword_intel
        st = (b.seo_autopilot or {}).get("keyword_intel") or {}
        last = _dt(st.get("discovered_at")) if st.get("discovered_at") else None
        fresh = bool(((b.seo_autopilot or {}).get("live") or {}).get("fresh_audit"))
        due = fresh or last is None or (_age_days(last) or 99) >= 6.5 or not st.get("plan")  # a project with no keyword lists yet is prepared at once, not in a week
        r = keyword_intel.run(db, b, discover=due, trigger="autopilot")
        strat = ""
        if due:
            try:
                strat = _strategy(db, b)
            except Exception:  # noqa: BLE001 - the Planner not answering never stops the keyword step
                db.rollback()
        plans = 0  # a page that does not exist yet is only a proposal (keyword evaluation, "new_pages"); it becomes a plan when a person asks for it
        note = (" ".join((r.get("log") or [])[-4:]) if due else "Keyword discovery runs once a week; the keywords already tracked were re-evaluated.")
        try:
            from ..services import keyword_plan
            kp = ((b.seo_autopilot or {}).get("keyword_intel") or {}).get("plan")
            note += (" " + keyword_plan.note(kp)) if kp else ""
        except Exception:  # noqa: BLE001 - the note is only a summary
            pass
        return {"done": int(r.get("keywords") or 0) if due else 0, "note": f"{r.get('keywords', 0)} keywords in {r.get('clusters', 0)} groups. {note}{strat}" + (f" {plans} new page plan{'s' if plans != 1 else ''} saved as a draft." if plans else "")[:600]}
    r = autopilot.plan_keywords(db, b)
    if settings(b)["policy"]["keywords"] == "auto":
        n, why = _approve_pending(db, b, "keyword_add", 10 if errors_fixed(db, b) else 5)
        return {"done": n, "note": f"{n} keywords are now tracked." + (f" ({why})" if why else "")}
    return {"done": r.get("made", 0), "note": r.get("note") or f"{r.get('made')} keyword suggestions wait for your approval."}


def _merge_topics(old: list, new: list, b: Business, db: Session) -> list:
    """Topics still to write are kept and the new ones are added after them (nothing the calendar already promised is dropped); at most 24, no duplicates."""
    from ..services import blog_agent
    keep = {blog_agent._norm(t.get("title")) for t in blog_agent._topics_left(db, b)}
    out, seen = [], set()
    for t in [*(t for t in old if blog_agent._norm(t.get("title")) in keep and "links_to" in t), *new]:  # a topic made before the keyword evaluation (no `links_to` entry) is replaced
        k = blog_agent._norm(t.get("title"))
        if k and k not in seen:
            seen.add(k)
            out.append(t)
    return out[:24]


def _step_content_research(db: Session, b: Business) -> dict[str, Any]:
    from ..services import ai, blog_flow
    if not ai.is_configured():
        return {"skipped": "AI is not set up."}
    cur = (b.seo_autopilot or {}).get("content_plan") or {}
    try:  # the posting calendar needs a topic for every post of the next 4 weeks: when topics run short the plan is researched again, however recent it is
        from ..services import blog_agent
        short = len(blog_agent._topics_left(db, b)) < blog_agent.stage(db, b)["per_week"] * 4
    except Exception:  # noqa: BLE001
        short = False
    legacy = any("links_to" not in t for t in blog_agent._topics_left(db, b))  # unwritten topics chosen before the keyword evaluation existed
    if cur.get("at") and not short and not legacy and (_age_days(_dt(cur["at"])) or 99) < (2 if errors_fixed(db, b) else 6):
        return {"skipped": f"The content plan is recent ({len(cur.get('topics') or [])} topics)."}
    if (short or legacy) and cur.get("at") and (_age_days(_dt(cur["at"])) or 99) < 1 and not legacy:
        return {"skipped": "The posting calendar needs more topics; the plan was researched less than a day ago, so it is tried again tomorrow."}
    from ..services import keyword_intel
    if not ((b.seo_autopilot or {}).get("keyword_intel") or {}).get("clusters"):
        try:
            keyword_intel.run(db, b, trigger="autopilot")  # topics come from the keyword evaluation: make sure there is one
        except Exception:  # noqa: BLE001
            logger.exception("Keyword evaluation failed")
            db.rollback()
    plan = keyword_intel.blog_plan(db, b)
    if not plan:  # the money groups have no questions of their own: the question and guide searches found for the project (the "learning questions" list) are gathered around them
        from ..services import keyword_plan
        try:
            plan = keyword_plan.learn_groups(db, b)
        except Exception:  # noqa: BLE001
            logger.exception("Learning-question groups failed")
            db.rollback()
            plan = []
    kws = [p["keyword"] for p in plan][:6]
    if not kws:  # a post needs a group of keywords: single keywords are never turned into posts or pages of their own
        return {"skipped": "No keyword group is ready yet for a blog post (a post needs a main keyword with related ones around it)."}
    r = blog_flow.topics(db, b, kws, plan)
    b.seo_autopilot = {**(b.seo_autopilot or {}), "content_plan": {"at": datetime.now(timezone.utc).isoformat(), "method": r["method"], "keywords": r["keywords"], "topics": _merge_topics(cur.get("topics") or [], r["topics"], b, db)}}
    db.commit()
    return {"done": len(r["topics"]), "note": f"{len(r['topics'])} topics planned ({'AI' if r['method'] == 'ai' else 'rule-based, AI unavailable'}): " + "; ".join(t["title"] for t in r["topics"][:2])}


def _step_mapping(db: Session, b: Business) -> dict[str, Any]:
    from ..services import keyword_intel, keyword_mapping
    try:  # evaluate, group, choose the main keywords and decide each group's page before the page list is built (unchanged data is not processed again)
        ki_out = keyword_intel.run(db, b, trigger="autopilot")
    except Exception:  # noqa: BLE001 - the plain mapping below still works
        logger.exception("Keyword evaluation failed")
        db.rollback()
        ki_out = {}
    p = keyword_mapping.plan(db, b)
    if not p.get("keywords"):
        return {"skipped": "No tracked keywords yet."}
    if not p.get("crawled"):
        return {"skipped": "The website has not been audited yet, so keywords cannot be matched to pages."}
    dec = ki_out.get("decisions") or {}
    extra = (" Decisions: " + ", ".join(f"{n} {k.replace('_', ' ')}" for k, n in dec.items()) + ".") if dec else ""
    if not p.get("unmapped"):
        return {"skipped": "Every keyword already has a page." + extra} if not ki_out.get("mapping_changes") else {"done": ki_out["mapping_changes"], "note": f"{ki_out['mapping_changes']} keyword mappings were updated." + extra}
    out = keyword_mapping.apply(db, b)
    db.commit()
    return {"done": out.get("mapped", 0), "note": f"{out.get('mapped', 0)} keywords were given a page." + extra}


def _catalogue_plan(db: Session, b: Business) -> str:
    """A shop that rents many kinds of things: whole-shop keywords for the home and list pages, one keyword per category that has items. Redone at most every 28 days."""
    from ..services import catalog_plan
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


def _not_ready_for_pages(db: Session, b: Business) -> str | None:
    """Pages are only planned after the groundwork, in this order: the site audited, indexing checked, competitors researched, keywords chosen and evaluated. And only while no earlier
    Pages are planned for every page of the site in one run (a change waiting for a decision no longer holds the other pages back). Returns what is still missing, or None."""
    from ..models import Competitor
    sa = b.seo_autopilot or {}
    if not _latest_audits(db, b).get("onpage"):
        return "Waiting for the website audit: pages are planned after the site has been audited and its errors fixed."
    if not (sa.get("keyword_intel") or {}).get("clusters"):
        return "Waiting for the keywords: they are researched and evaluated before any page is planned."
    ran = {s.get("action") for r in (sa.get("runs") or []) for s in (r.get("steps") or []) if s.get("status") in ("done", "skipped")}
    if "competitors" not in ran and not db.scalar(select(func.count(Competitor.id)).where(Competitor.business_id == b.id)):
        return "Waiting for the competitor research: it comes before the keywords and pages."
    return None


MAX_APPLIED_PER_DAY = 60  # edits the software may put on one site in 24 hours (each one is a deploy)
MAX_FAILED_IN_RUN = 3  # after this many failed edits in one run it stops: a failing site or deploy is not pushed at again
PAGES_PER_RUN = 40  # pages planned / changed in one run (a larger site continues on the next run)


def page_impressions(db: Session, b: Business, days: int = 28) -> dict[str, int]:
    """Search impressions of each page over the last weeks (Search Console log): how much visibility a page already has. Pages with no reading are absent (not measured)."""
    from ..models import PageRankLog
    since = datetime.now(timezone.utc).date() - timedelta(days=days)
    rows = db.execute(select(PageRankLog.url, func.sum(PageRankLog.impressions)).where(PageRankLog.business_id == b.id, PageRankLog.day >= since).group_by(PageRankLog.url)).all()
    return {u.rstrip("/").lower(): int(n or 0) for u, n in rows}


def page_order(url: str, impressions: dict[str, int], menu_order: int = 999, seq: int = 0, focus: dict[str, int] | None = None, weak: set[str] | None = None) -> tuple:
    """Home first, then the page of the best keyword to work on (one keyword at a time, best score first), then the header menu in its order, then the pages that already get the most impressions, then the rest."""
    from urllib.parse import urlsplit
    home = not (urlsplit(url).path or "/").strip("/")
    return (0 if home else 1, (focus or {}).get(url.rstrip("/").lower(), 999), 0 if url.rstrip("/").lower() in (weak or ()) else 1, menu_order, -impressions.get(url.rstrip("/").lower(), 0), seq)


def focus_ranks(db: Session, b: Business) -> dict[str, int]:
    from ..services import keyword_intel
    try:
        q = keyword_intel.focus_queue(db, b)
    except Exception:  # noqa: BLE001 - no keyword evaluation yet: the menu order decides
        db.rollback()
        return {}
    out: dict[str, int] = {}
    for i, r in enumerate(x for x in q if not x["done"]):
        out.setdefault(r["url"].rstrip("/").lower(), i)
    return out


HEALTH_GAP_DAYS, HEALTH_TRIES = 14, 2


def meta_problems(p: dict[str, Any], dup_titles: set[str], dup_desc: set[str]) -> list[str]:
    """What is wrong with a page's own head, read from the crawl of the live page (nothing guessed). A page with no problem is left alone."""
    out = []
    t, d = (p.get("title") or "").strip(), (p.get("description") or "").strip()
    if not t:
        out.append("no title")
    elif not 30 <= len(t) <= 62:
        out.append(f"title is {len(t)} characters (30 to 62 reads well in Google)")
    elif t.lower() in dup_titles:
        out.append("title is the same as another page's")
    if not d:
        out.append("no meta description")
    elif not 70 <= len(d) <= 160:
        out.append(f"description is {len(d)} characters (70 to 160)")
    elif d.lower() in dup_desc:
        out.append("description is the same as another page's")
    if not p.get("canonical"):
        out.append("no canonical address")
    if not p.get("og_title"):
        out.append("no share (Open Graph) tags")
    elif not p.get("og_image"):
        out.append("no share image")
    if not p.get("schema"):
        out.append("no structured data")
    return out


def _step_page_plans(db: Session, b: Business) -> dict[str, Any]:
    from ..models import PagePlan
    from ..routers import page_seo as ps
    from ..services import ai
    if not ai.is_configured():
        return {"skipped": "AI is not set up."}
    wait = _not_ready_for_pages(db, b)
    if wait:
        return {"skipped": wait}
    shop = _catalogue_plan(db, b)
    listing = ps.pages(b=b, db=db)
    from collections import Counter
    pg = [p for p in listing["pages"] if p.get("status") == 200 and p.get("checked", True) is not False and not p.get("noindex")]
    ct, cd = Counter((p.get("title") or "").strip().lower() for p in pg if p.get("title")), Counter((p.get("description") or "").strip().lower() for p in pg if p.get("description"))
    dup_t, dup_d = {k for k, n in ct.items() if n > 1}, {k for k, n in cd.items() if n > 1}
    sick = {p["url"]: meta_problems(p, dup_t, dup_d) for p in pg}
    def due(p: dict[str, Any]) -> bool:  # a plan that was written but whose live head is still poor is written again: at most twice, two weeks apart
        h = (p.get("plan") or {}).get("health") or {}
        last = _dt(h.get("at"))
        return int(h.get("tries") or 0) < HEALTH_TRIES and (last is None or (_age_days(last) or 0) >= HEALTH_GAP_DAYS) and (p.get("plan_status") != "applied")
    todo = [p for p in listing["pages"] if p.get("status") == 200 and p.get("checked", True) is not False and not p.get("noindex") and (
        (p.get("primary") and not p.get("plan")) or (not p.get("plan") and sick.get(p["url"])) or (p.get("plan") and sick.get(p["url"]) and due(p)))]  # every page: the menu pages always, any other page when its head is poor
    if not todo:
        if shop:
            return {"done": 1, "note": shop + "Every header-menu page has a plan."}
        return {"skipped": "Every header-menu page already has a plan." if listing["pages"] else "No pages crawled yet: run a site audit first."}
    imp = page_impressions(db, b)
    foc, weak = focus_ranks(db, b), weak_pages(db, b)
    todo.sort(key=lambda p: page_order(p["url"], imp, p.get("menu_order") if p.get("menu_order") is not None else 999, 0, foc, weak))
    wrote, failed = [], 0
    for page in todo[:PAGES_PER_RUN]:  # every page that has no plan yet, the most important first (home, then the menu in order)
        try:
            plan = ps.suggest(ps.SuggestIn(url=page["url"]), b=b, db=db, user=None)
        except Exception:  # noqa: BLE001 -- one page failing never stops the others
            db.rollback()
            failed += 1
            continue
        from ..services import meta_engine
        row_ = db.scalar(select(PagePlan).where(PagePlan.business_id == b.id, PagePlan.url == page["url"]))
        why_ = sick.get(page["url"]) or []
        if row_ is None:
            plan["health"] = {"at": datetime.now(timezone.utc).isoformat(), "tries": 1, "found": why_}
            db.add(PagePlan(business_id=b.id, url=page["url"], plan=meta_engine.remember(None, plan, plan.get("previous"), "autopilot"), status="draft"))
        else:  # the page had a plan and its live head is still poor: a new plan, kept with what was wrong
            tries = int(((row_.plan or {}).get("health") or {}).get("tries") or 0) + 1
            plan["health"] = {"at": datetime.now(timezone.utc).isoformat(), "tries": tries, "found": why_}
            row_.plan = meta_engine.remember(row_.plan, plan, plan.get("previous"), "head check")
        db.commit()
        wrote.append(page.get("path") or page["url"])
    if not wrote:
        raise RuntimeError(f"No page plan could be written ({failed} failed, usually the AI was busy).")
    left = len(todo) - len(wrote) - failed
    return {"done": len(wrote), "note": shop + f"Wrote draft plans for {', '.join(wrote)}" + (f"; {left} more to go." if left > 0 else ".") + (f" {failed} could not be written and are retried next run." if failed else "")}


PUSH_PER_RUN, PUSH_GAP_DAYS, PUSH_TRIES = 3, 14, 3


def _step_page_push(db: Session, b: Business) -> dict[str, Any]:
    """Keywords on pages 2-3 of Google (measured by rank tracking): the page that ranks gets a plan aimed at that keyword; website_changes then applies it (a rewritten plan is put on the page again)."""
    from ..models import PagePlan
    from ..routers import page_seo as ps
    from ..services import ai, site_guard
    if not ai.is_configured():
        return {"skipped": "AI is not set up."}
    plan = ((b.seo_autopilot or {}).get("keyword_intel") or {}).get("plan") or {}
    push = plan.get("push") or []
    if not push:
        return {"skipped": "No tracked keyword is on pages 2-3 of Google right now (measured positions 11 to 30)."}
    wrote, waits, same = [], 0, 0
    seen_urls: set[str] = set()
    for item in push:
        if len(wrote) >= PUSH_PER_RUN:
            break
        url, kw = item.get("url"), (item.get("keyword") or "").strip()
        if not url or not kw or url in seen_urls or not site_guard.same_host(url, b.website):
            continue
        seen_urls.add(url)
        row = db.scalar(select(PagePlan).where(PagePlan.business_id == b.id, PagePlan.url == url))
        hist = list(((row.plan or {}).get("pushes") if row else None) or [])
        if len(hist) >= PUSH_TRIES:
            continue  # on-page work has been tried; the rest is content and links (weekly plan)
        last = _dt(hist[-1].get("at")) if hist else None
        if last is not None and (_age_days(last) or 0) < PUSH_GAP_DAYS:
            waits += 1
            continue
        words = [w for w in re.findall(r"\w+", kw.lower()) if len(w) > 2]
        cur = ((row.plan or {}).get("title") or "").lower() if row else ""
        if not hist and words and all(w in cur for w in words) and row and (row.plan or {}).get("primary"):
            same += 1  # the page title already says it: a new title will not help. The answers step rewrites that page's answers around the keyword and adds related links (ai_pages)
            continue
        try:
            new = ps.suggest(ps.SuggestIn(url=url, focus=kw), b=b, db=db, user=None)
        except Exception:  # noqa: BLE001 -- one page failing never stops the others
            db.rollback()
            continue
        new["pushes"] = [*hist, {"keyword": kw, "rank": item.get("rank"), "at": datetime.now(timezone.utc).isoformat()}]
        from ..services import meta_engine
        if row is None:
            row = PagePlan(business_id=b.id, url=url, status="draft")
            db.add(row)
        row.plan = meta_engine.remember(row.plan, new, new.get("previous"), "page-2 push")
        db.commit()
        wrote.append(f"{kw} (position {item.get('rank')})")
    if not wrote:
        why = f"{len(push)} keyword{'s' if len(push) != 1 else ''} on pages 2-3, none due: " + ", ".join(x for x in (f"{waits} tried in the last {PUSH_GAP_DAYS} days" if waits else "", f"{same} already in the page title (the answers step works on their content and links)" if same else "") if x)
        return {"skipped": why.rstrip(": ") + "."}
    return {"done": len(wrote), "note": "Re-aimed page plans at: " + "; ".join(wrote) + ". The next step puts them on the site; rank tracking measures the result."}


def _step_rank_tracking(db: Session, b: Business) -> dict[str, Any]:
    from ..services import organic, rank_tracker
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
    from ..services import indexing
    r = indexing.run_auto(db, b, force=True)
    return {"done": int(r.get("new") or 0) + int(r.get("submitted") or 0), "note": r.get("note") or f"{r.get('new', 0)} new pages found, {r.get('submitted', 0)} sent."}


def _step_social(db: Session, b: Business) -> dict[str, Any]:
    from ..models import SocialAccount
    from ..services import social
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
    from ..services import ai, guards, site_changes as sc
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
    from ..services import site_changes as sc
    mode = settings(b)["policy"]["website_changes"]
    head_policy = settings(b)["head_changes"]
    caps = sc.capabilities(db, b)
    made = applied = held = failed = queued = 0
    today = db.scalar(select(func.count()).select_from(SiteChange).where(SiteChange.business_id == b.id, SiteChange.applied_at >= datetime.now(timezone.utc) - timedelta(days=1))) or 0
    progress(db, b, "Re-checking recent changes on the live pages")
    try:
        if sc.verify_waiting(db, b):  # applied by hand or by an earlier run, deploy not finished then: confirm them now
            progress(db, b, "Some applied changes are not on the live pages yet: checking the site's deploy")
            dp = sc.deploy_state(db, b)
            if dp and dp["state"] == "failure":
                progress(db, b, f"The deploy '{dp['name']}' failed ({dp['url']}); re-run: {dp['rerun']}")
    except Exception:  # noqa: BLE001
        db.rollback()
    undone = sc.watchdog(db, b)
    redo = _unique_titles(db, b)
    from . import site_ledger
    from ..services import site_guard
    ledger = site_ledger.snapshot(db, b)  # the site's own record of what was done on it (None: no Git connection, so the database's record is used)
    mine = lambda u: site_guard.same_host(u, b.website)  # noqa: E731 - a plan or change collected from another address (the site moved) is never used on this one
    for pl_ in db.scalars(select(PagePlan).where(PagePlan.business_id == b.id)):  # a plan that was rewritten after its change went live is put on the page again
        if not mine(pl_.url):
            continue
        if ledger is not None:
            e = ledger.get(pl_.url)
            last = e if e and e.get("status") in ("applied", "verified") else None
        else:
            last = db.scalar(select(SiteChange).where(SiteChange.business_id == b.id, SiteChange.url == pl_.url, SiteChange.status.in_(("applied", "verified"))).order_by(SiteChange.id.desc()))
        want = " ".join(sc.strip_brand((pl_.plan or {}).get("title") or "", b.name).lower().split())
        last_fields = ((last or {}).get("fields") if isinstance(last, dict) else getattr(last, "fields", None)) or {}
        if last is not None and want and " ".join(sc.strip_brand(last_fields.get("title") or "", b.name).lower().split()) != want:
            redo.add(pl_.url)
    progress(db, b, "Looking for page plans that are not on the site yet")
    sc.begin_batch(b)  # every edit of this run goes out as one commit
    try:
        if mode == "auto" and caps["can_apply"]:
            # a change that only waited (daily limit, an earlier failed run) is put on the site now: it is never proposed again, so without this it would wait for ever
            for ch in db.scalars(select(SiteChange).where(SiteChange.business_id == b.id, SiteChange.status.in_(("pending", "manual")), SiteChange.note.like("Waiting:%")).order_by(SiteChange.id)):
                if today + applied + queued >= MAX_APPLIED_PER_DAY or failed >= MAX_FAILED_IN_RUN:
                    break
                if not mine(ch.url):
                    continue
                res = sc.apply(db, b, ch)
                queued += int(res.status == "pending" and "Queued for this run" in (res.note or ""))
                applied += int(res.status in ("verified", "applied"))
                failed += int(res.status == "failed")
                progress(db, b, f"Retried a change that was waiting: {ch.url}")
        imp, foc, weak = page_impressions(db, b), focus_ranks(db, b), weak_pages(db, b)
        for plan in sorted(db.scalars(select(PagePlan).where(PagePlan.business_id == b.id).order_by(PagePlan.id)), key=lambda p_: page_order(p_.url, imp, 999, p_.id, foc, weak)):
            if made >= PAGES_PER_RUN:
                break
            if (plan.plan or {}).get("new_page"):
                continue  # not a page of the website yet
            if not mine(plan.url):
                continue  # collected from another address of this project
            if ledger is not None:
                e = ledger.get(plan.url)
                done = e if e and e.get("status") in ("pending", "verified", "applied", "manual", "rejected", "failed") else None
            else:
                done = db.scalar(select(SiteChange).where(SiteChange.business_id == b.id, SiteChange.url == plan.url, SiteChange.status.in_(("pending", "verified", "applied", "manual", "rejected", "failed"))))
            if done is not None and plan.url not in redo:
                continue
            ch = sc.propose(db, b, plan.url, plan.plan or {})
            if ch is None:
                continue
            made += 1
            if mode == "auto" and caps["can_apply"]:
                if today + applied + queued >= MAX_APPLIED_PER_DAY or failed >= MAX_FAILED_IN_RUN:
                    held += 1
                    ch.note = ("Waiting: the daily limit of edits for this site is reached." if failed < MAX_FAILED_IN_RUN else f"Waiting: {failed} edits failed in this run, so it stopped; check the site connection and deploy.")
                    db.commit()
                    continue
                from ..services import guards
                ok, why_not = guards.meta_ok(ch.fields or {})
                from ..services import head_spec
                if ok and head_policy == "ask" and any(k in head_spec.HEAD_FIELDS for k in (ch.fields or {})):
                    ok, why_not = False, "this change also adds canonical, share tags or structured data, which is set to ask first"
                if ok:
                    ok, why_not = guards.head_ok(ch.url, ch.fields or {}, image_ok=guards.image_loads, page_html=sc.read_live(ch.url).get("html") or "")
                if not ok:
                    ch.note = f"Held for you by the safety check: {why_not}."
                    db.commit()
                    held += 1
                    continue
                res = sc.apply(db, b, ch)
                queued += int(res.status == "pending" and "Queued for this run" in (res.note or ""))
                applied += int(res.status in ("verified", "applied"))
                failed += int(res.status == "failed")
    finally:
        done_ = sc.end_batch(db, b)
        applied += done_["applied"]
        failed += done_["failed"]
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
    from ..services import audits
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


SERVER_ERROR = "http_error:server"


def split_server_errors(issues: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Broken pages are two different problems: a page that is gone (404, the agent redirects it) and a server error (the hosting, a person). The audit gives both the same code."""
    return [{**i, "code": SERVER_ERROR} if i.get("code") == "http_error" and re.search(r"returns (429|5\d\d)\b", str(i.get("title") or "")) else i for i in issues]


def who_fixes(code: str, connected: bool, github: bool, wp: bool) -> tuple[str, str]:
    """Who solves an audit problem: ("agent", what it does) when it has a fix and a way to reach the site, else ("you", why a person is needed)."""
    from . import fix_agent
    if code == SERVER_ERROR:
        return "you", "The pages answered with a server error (500, 503, 508) or 'too many requests' (429). That is the hosting being overloaded or broken, not the pages: the redirect fixer only handles pages that are gone (404). Check the hosting, then run the audit again."
    in_code, covered = code in fix_agent.FIXERS, code in fix_agent.COVERS
    if in_code and not github:
        return "you", "The agent fixes this in the site's code, but only when the site's files are connected through GitHub (Website changes panel). It is not connected that way yet."
    if in_code:
        return "agent", fix_agent.FIXERS[code][0]
    if covered and (connected or wp):
        return "agent", fix_agent.COVERS[code]
    if covered:
        return "you", "The agent handles this once the website is connected (Website changes panel)."
    return "you", fix_agent.WHY_NOT.get(code, "It needs a developer, the hosting company or a decision from you. The agent cannot change it by itself.")


def reach(db: Session, b: Business) -> tuple[bool, bool, bool]:
    """(site connected for changes, files connected through GitHub, WordPress)."""
    from ..services import site_changes as sc
    row = sc._integration(db, b)
    connected = bool(row and row.status == "connected")
    github = False
    try:
        from ..services import html_deploy as hd
        dep = hd.for_site(b.website, sc._deploy_of(row)) if row else None
        github = bool(dep is not None and dep.name in ("github", "gitlab", "netlify", "ftp", "sftp"))  # a host the code fixes can write to (only GitHub also offers a pull request to review)
        if dep is not None and dep.name != "manual":
            connected = True  # files connected through GitHub, GitLab, Netlify, FTP or SFTP: the row's own "status" is only set by the WordPress and webhook connections
    except Exception:  # noqa: BLE001
        github = False
    wp = bool(row and (row.platform == "wordpress" or row.method == "wordpress"))
    return connected, github, wp


def needs_connection(code: str, connected: bool, github: bool, wp: bool) -> bool:
    """True when a person has to connect the website before the agent can fix this problem: the agent has a fix for it, but no way to reach the site (or, for a code-level fix, the site's files)."""
    from . import fix_agent
    if code in fix_agent.FIXERS:
        return not github
    if code in fix_agent.COVERS:
        if not (connected or wp):
            return True
        return not github and not wp and code not in SITE_TEXT_CODES
    return False


SITE_TEXT_CODES = {"duplicate_titles", "title_length", "cat:content:dup_meta"}  # written as website changes: any connection that can apply a change is enough


def critical_report(db: Session, b: Business, level: str = "critical") -> dict[str, Any]:
    """The critical problems of the latest audits, grouped by kind, each saying who solves it: the agent (it has a fix for it and a way to reach the site) or a person (a developer,
    the hosting, a decision). Straight from the audit and the fix agent's own list: nothing is guessed."""
    import re
    from . import fix_agent
    connected, github, wp = reach(db, b)
    done = (b.seo_autopilot or {}).get("fixes") or {}
    groups: dict[str, dict[str, Any]] = {}
    for i in _issues(db, b):
        if i.get("level") != level:
            continue
        code = i.get("code") or re.sub(r"\d+", "#", str(i.get("title") or ""))
        g = groups.setdefault(code, {"code": code, "title": i.get("title"), "area": i.get("area") or i.get("audit"), "fix": (i.get("fix") or "")[:300], "count": 0, "examples": []})
        g["count"] += 1
        if len(g["examples"]) < 6:
            g["examples"].append(str(i.get("title") or ""))
    items = []
    for g in groups.values():
        code = g["code"]
        who, why = who_fixes(code, connected, github, wp)
        if code == "http_error" and any(re.search(r"returns (429|50\d)", e) for e in g["examples"]):
            who, why = "you", "The pages answered with a server error (508 means the hosting hit its resource limit; 429 and 503 mean it was too busy). That is the hosting, not the pages: wait a few minutes with nothing crawling the site and run the audit again. If it keeps happening, ask the hosting company to raise the limits."
        items.append({**g, "who": who, "how": why, "done": bool(done.get(code)), "title": re.sub(r"^/\S*\s+", "", g["title"] or "") if g["count"] > 1 else g["title"]})
    items.sort(key=lambda x: (x["who"] != "agent", -x["count"]))
    total = sum(x["count"] for x in items)
    return {"level": level, "total": total, "kinds": len(items), "agent": sum(x["count"] for x in items if x["who"] == "agent"), "you": sum(x["count"] for x in items if x["who"] == "you"),
            "connected": connected, "items": items}


AUDIT_PAGES = 1000  # pages the daily on-page audit and the whole-site X-Ray read: every page of the site (up to this many), not the first few


def _site_xray(db: Session, b: Business, max_pages: int = AUDIT_PAGES) -> str:
    """A Page X-Ray of every page of the website (the crawler finds them; admin, filter and removed pages are left out), kept in each page's history. The weakest
    pages and the averages are saved on the project so the dashboard shows the whole site, not one page."""
    from ..services import page_xray_history as hist
    job = hist.start_site_scan(db, b, max_pages, "SEO Autopilot")
    urls = None
    try:  # the audit that just ran already crawled the site: its pages are X-Rayed, the site is not crawled again
        from ..services import audits
        au = audits.latest(db, b).get("onpage")
        if au is not None and au.status == "done" and (_age_days(au.finished_at) or 99) < 0.05:
            urls = hist.pick_urls(b, (au.result or {}).get("pages") or [], max_pages) or None
    except Exception:  # noqa: BLE001 - without them the scan crawls by itself, as before
        db.rollback()
        urls = None
    hist.run_site_scan(db, job.id, urls)
    db.expire_all()
    j = db.get(hist.PageXRayJob, job.id)
    pages = [p for p in (j.pages or []) if p.get("seo") is not None]
    if not pages:
        return f" Whole-site X-Ray: no page could be read{(' (' + j.error + ')') if j and j.error else ''}."
    def avg(p): return round(sum(p[k] for k in ("seo", "aeo", "geo") if p.get(k) is not None) / max(1, sum(1 for k in ("seo", "aeo", "geo") if p.get(k) is not None)))
    mean = {k: round(sum(p[k] for p in pages if p.get(k) is not None) / max(1, sum(1 for p in pages if p.get(k) is not None))) for k in ("seo", "aeo", "geo")}
    weak = sorted(pages, key=avg)[:8]
    b.seo_autopilot = {**(b.seo_autopilot or {}), "xray_site": {"at": datetime.now(timezone.utc).isoformat(), "pages": len(pages), "failed": len(j.pages or []) - len(pages), **mean,
                       "weakest": [{"url": p["url"], "seo": p["seo"], "aeo": p["aeo"], "geo": p["geo"], "top_fix": p.get("top_fix")} for p in weak]}}
    db.commit()
    return f" X-Rayed {len(pages)} pages of the website (average SEO {mean['seo']}, AEO {mean['aeo']}, GEO {mean['geo']}); weakest: {weak[0]['url'].replace(b.website.rstrip('/'), '') or '/'}."


def _step_audit(db: Session, b: Business) -> dict[str, Any]:
    from ..services import audits
    if not b.website:
        return {"skipped": "The project has no website address."}
    kinds = list(WEBSITE_AUDITS)
    old = _latest_audits(db, b)
    fresh = bool(((b.seo_autopilot or {}).get("live") or {}).get("fresh_audit"))  # a run started by a person audits the site again, so it works on the current site
    due = kinds if fresh else [k for k in kinds if not (old.get(k) and old[k].status == "done" and (_age_days(old[k].finished_at) or 99) < 1)]
    if due:
        cap = min(AUDIT_PAGES, int((b.audit_config or {}).get("limit") or AUDIT_PAGES))
        audits.run_all(db, b, due, onpage_pages=cap)  # the daily run reads the first pages only; the Site Audit page crawls the whole site when a person asks
    if fresh or due:
        try:  # a new Page X-Ray of the home page is saved with every audit, so the Checks tab and the Growth Plan list read today's site and not an older scan
            from ..services import growth_metrics
            growth_metrics._fresh_xray(db, b)
        except Exception:  # noqa: BLE001
            logger.exception("Page X-Ray refresh failed")
    xray_note = ""
    if fresh or due:  # every page of the website gets a Page X-Ray (SEO, AEO, GEO), not only the home page
        try:
            xray_note = _site_xray(db, b)
        except Exception:  # noqa: BLE001
            logger.exception("Whole-site X-Ray failed")
    removed_note = ""
    try:  # pages taken off the website: dropped from the automation, IndexNow told, the Google removal request prepared
        from ..services import removed_pages
        rp = removed_pages.sweep(db, b)
        if rp.get("found"):
            removed_note = f" {rp['found']} page{'s were' if rp['found'] != 1 else ' was'} removed from the website and taken off the plan: {', '.join(u.replace(b.website.rstrip('/'), '') or '/' for u in rp['urls'][:4])}."
    except Exception:  # noqa: BLE001
        logger.exception("Removed-page check failed")
    try:  # the Growth Plan's issue list is refreshed with every audit, so the fixers below work on today's problems
        from ..services import growth_issues
        growth_issues.sweep(db, b, live=False)
    except Exception:  # noqa: BLE001 - the audit itself must not fail because the sweep did
        logger.exception("Issue sweep failed")
    try:  # the exact steps and copy-ready text for every open fix (a few AI-written ones per audit), so the developer link always has them
        from ..services import growth_solutions
        growth_solutions.prefill(db, b, ai_limit=4)
        db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()
        logger.exception("Preparing the fix steps failed")
    try:  # the Work Plan's research (site-wide checks, security headers, llms.txt) is re-read after each audit, so it shows the live site and not an old scan
        from ..services import site_research
        prof = site_research.get(db, b)
        if fresh or due or not prof or not prof.scanned_at or (_age_days(prof.scanned_at) or 99) >= 1:
            site_research.run(db, b)
    except Exception:  # noqa: BLE001
        logger.exception("Site research refresh failed")
    iss = _issues(db, b)
    lv = {x: sum(1 for i in iss if i.get("level") == x) for x in ("critical", "serious", "warning")}
    score = audits.overall(db, b)
    note = (f"Audited {', '.join(due)}. " if due else "Audit is recent (under a day old). ") + f"Score {score if score is not None else 'not measured'}; {lv['critical']} critical, {lv['serious']} serious, {lv['warning']} warnings."
    b.seo_autopilot = {**(b.seo_autopilot or {}), "audit_summary": {"at": datetime.now(timezone.utc).isoformat(), "score": score, **lv, "areas": sorted({i.get("area") or i["audit"] for i in iss if i.get("level") == "critical"})}}
    try:  # one small line per day (the score, the twenty category scores, the check counts) so the Growth Plan report can show how the site moved; the audit itself stays in memory
        b.seo_autopilot = {**b.seo_autopilot, "audit_trend": _trend(db, b, score)}
    except Exception:  # noqa: BLE001
        logger.exception("Audit trend not saved")
    db.commit()
    return {"done": len(due), "note": note + xray_note + removed_note}


def _trend(db: Session, b: Business, score: int | None) -> list[dict[str, Any]]:
    """The audit trend with today's line added or replaced (90 days kept). Only numbers: no pages, no search data."""
    from ..services import audits
    cats = totals = None
    for a in audits.latest(db, b, with_result=True).values():
        res = getattr(a, "result", None) or {}
        if res.get("categories"):
            cats = {c["key"]: c["score"] for c in res["categories"]}
            totals = {k: sum(c["counts"][k] for c in res["categories"] if c.get("counts")) for k in ("fail", "warn", "ok", "na")}
            break
    day = datetime.now(timezone.utc).date().isoformat()
    line = {"day": day, "score": score, "cats": cats, "totals": totals}
    old = [x for x in ((b.seo_autopilot or {}).get("audit_trend") or []) if x.get("day") != day]
    return [*old, line][-90:]


def _step_fix_critical(db: Session, b: Business) -> dict[str, Any]:
    from ..services import agent
    iss = [i for i in _issues(db, b) if i.get("level") in ("critical", "serious")]
    if not iss:
        return {"skipped": "The audit found no critical or serious problem."}
    tasks = agent.plan_from_audits(db, b, iss)
    crit = sum(1 for i in iss if i.get("level") == "critical")
    return {"done": len(tasks), "note": f"{len(tasks)} fix tasks are ready for approval, starting with {crit} critical problem{'s' if crit != 1 else ''}: " + "; ".join(t.title for t in tasks[:3])}


def _step_site_gaps(db: Session, b: Business) -> dict[str, Any]:
    from ..services import audits, site_gaps
    au = _latest_audits(db, b, with_result=True).get("onpage")
    pages = ((au.result or {}).get("pages") if au is not None and au.status == "done" else None) or []
    if not pages:
        return {"skipped": "No crawled pages yet: the audit runs first."}
    rep = site_gaps.record(db, b, pages)
    note = f"{rep['pages_with_gaps']} of {rep['pages']} pages lack something" + (f"; the site has no {', '.join(x['label'] for x in rep['site_gaps'])} page (proposals)" if rep["site_gaps"] else "") + "."
    return {"done": rep["pages_with_gaps"] + len(rep["site_gaps"]), "note": note}


def _step_site_layout(db: Session, b: Business) -> dict[str, Any]:
    from ..services import site_layout
    if not b.website:
        return {"skipped": "The project has no website address."}
    at = _dt(((b.seo_autopilot or {}).get("site_layout") or {}).get("at"))
    if at is not None and (_age_days(at) or 0) < 14:
        return {"skipped": f"Read {int(_age_days(at) or 0)} days ago; it is read again every 14 days."}
    au = _latest_audits(db, b, with_result=True).get("onpage")
    urls = [p["url"] for p in (((au.result or {}).get("pages") if au is not None and au.status == "done" else None) or []) if p.get("status") == 200 and not p.get("noindex")]
    rep = site_layout.record(db, b, urls)
    if not rep:
        return {"skipped": "The site's pages could not be read."}
    t = rep["theme"]
    return {"done": rep["pages_read"], "note": f"Read {rep['pages_read']} pages: {len(t.get('colours') or [])} brand colours, fonts {', '.join(t.get('fonts') or []) or 'not found'}, {len(rep['section_gaps'])} pages lack a section most pages have."}


def _step_code_fixes(db: Session, b: Business) -> dict[str, Any]:
    from . import fix_agent
    mode = settings(b)["policy"]["code_fixes"]
    try:
        return fix_agent.run(db, b, mode)
    except fix_agent.Skip as exc:
        wp = _wordpress_fixes(db, b, mode)
        return wp or {"skipped": str(exc)}


def _wordpress_fixes(db: Session, b: Business, mode: str) -> dict[str, Any] | None:
    """A WordPress site has no code repository to edit; what the agent can still do through the GrowZen bridge (1.2) on its own: turn on the safe security headers. None when it does not apply."""
    from ..services import site_changes as sc
    try:
        if not sc.bridge_has(db, b, "1.2"):
            return None
        if mode == "never":
            return None
        if mode != "auto":
            miss = sc.missing_security_headers(b.website)
            return {"done": 0, "note": f"{len(miss)} security headers can be turned on through the WordPress bridge; they wait because this action is set to ask."} if miss else None
        progress(db, b, "Turning on the missing security headers through the WordPress bridge")
        r = sc.push_security_headers(db, b)
        out = {"done": len(r.get("sent") or []) - len(r.get("still_missing") or []), "note": r["note"]}
        try:  # bridge 2.0: llms.txt, robots.txt lines, LocalBusiness data and image descriptions
            from ..services import wp_bridge, wp_pages
            br = wp_bridge.WpBridge.for_business(db, b)
            if br is not None and br.has("files"):
                done, notes = wp_pages.site_wide(db, b, br, lambda t: progress(db, b, t))
                if done:
                    out["done"] = max(out["done"], 0) + len(done)
                    out["note"] += " " + "; ".join(d["label"] for d in done) + "."
                if notes:
                    out["note"] += " " + "; ".join(notes)[:200]
        except wp_bridge.BridgeError as exc:
            out["note"] += f" Bridge 2.0 items did not finish: {str(exc)[:120]}"
        try:  # addresses that no longer load get a 301 to their live page (the bridge keeps them as redirects from removed pages)
            from . import fix_agent
            from ..services import wp_bridge as wb
            br2 = wb.WpBridge.for_business(db, b)
            if br2 is not None and br2.has("settings"):
                pairs, left = fix_agent.redirect_pairs(db, b, sys.modules[__name__])
                if pairs:
                    br2.set_settings(redirects=pairs)
                    out["done"] = max(out["done"], 0) + 1
                    out["note"] += f" {len(pairs)} redirect{'s' if len(pairs) != 1 else ''} added for addresses that no longer load."
                if left:
                    out["note"] += f" {len(left)} address{'es' if len(left) != 1 else ''} have no single live page to go to: choose them by hand."
        except Exception as exc:  # noqa: BLE001
            out["note"] += f" Redirects did not finish: {str(exc)[:100]}"
        return out
    except StopRun:
        raise
    except Exception as exc:  # noqa: BLE001
        logger.exception("WordPress fixes failed")
        return {"skipped": f"WordPress fixes did not finish: {str(exc)[:140]}"}


def _keyword_scorecard(db: Session, b: Business) -> list[dict[str, Any]]:
    from ..services import keyword_growth
    try:
        return keyword_growth.scorecard(db, b)
    except Exception:  # noqa: BLE001  (the overview must open even when the rank data cannot be read)
        logger.exception("Keyword scorecard failed")
        return []


def _step_keyword_growth(db: Session, b: Business) -> dict[str, Any]:
    from ..services import keyword_growth
    return keyword_growth.run(db, b)


def _step_page_copy(db: Session, b: Business) -> dict[str, Any]:
    from . import fix_agent
    from ..services import copy_outcomes
    mode = settings(b)["policy"]["page_copy"]
    log = (b.seo_autopilot or {}).get(copy_outcomes.LOG) or []
    if log:
        from datetime import datetime, timedelta, timezone
        try:
            last = datetime.fromisoformat(log[-1]["at"])
            if datetime.now(timezone.utc) - last < timedelta(days=3):
                return {"skipped": "The page text was changed less than 3 days ago: one change at a time, so each can be measured."}
        except (KeyError, ValueError):
            pass
    note = ""
    copy_outcomes.sync_prs(db, b)
    if mode == "auto":
        ok, why = copy_outcomes.earned_auto(db, b)
        if not ok:
            mode, note = "ask", f" Prepared for review, not published: automatic text changes are earned after 5 measured runs with none that hurt ({why})."
    try:
        out = fix_agent.run_copy(db, b, mode)
        if note and isinstance(out, dict) and out.get("note"):
            out["note"] += note
        return out
    except fix_agent.Skip as exc:
        return {"skipped": str(exc)}


def _step_ai_pages(db: Session, b: Business) -> dict[str, Any]:
    from . import fix_agent
    try:
        return fix_agent.run_ai_pages(db, b, settings(b)["policy"]["ai_pages"])
    except fix_agent.Skip as exc:
        return {"skipped": str(exc)}


def _step_post_check(db: Session, b: Business) -> dict[str, Any]:
    from ..services import post_check
    try:
        return post_check.run(db, b)
    except Exception as exc:  # noqa: BLE001 - a check never stops the run
        return {"skipped": f"The check could not run: {str(exc)[:140]}"}


def _step_blog(db: Session, b: Business) -> dict[str, Any]:
    from ..services import blog_agent
    return blog_agent.run(db, b, settings(b)["policy"]["blog_publish"])


def _step_links(db: Session, b: Business) -> dict[str, Any]:
    from ..services import link_agent
    return link_agent.run(db, b, settings(b)["policy"]["link_building"])


def _step_services(db: Session, b: Business) -> dict[str, Any]:
    import re
    from ..services import audits, business_understanding as bu
    from ..services import ai
    if not b.website:
        return {"skipped": "The project has no website address."}
    brief = getattr(b, "business_brief", None) or {}
    if not brief.get("offerings") or (_age_days(_dt(brief.get("built_at"))) or 99) > 30:
        if not ai.is_configured():
            return {"skipped": "AI is not set up, so the site cannot be read for its services."}
        brief = bu.build(db, b)
    on = _latest_audits(db, b, with_result=True).get("onpage")
    from ..services import site_guard
    pages = [p for p in (((on.result or {}).get("pages") or []) if on and on.status == "done" else []) if site_guard.same_host(p.get("url"), b.website)]  # pages of an earlier address are not used
    if not pages:
        return {"skipped": "No pages of this address are crawled yet, so services cannot be matched to pages."}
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


def errors_fixed(db: Session, b: Business) -> bool:
    """Growth mode: true when the audit has no critical problem. Leftover serious items (server settings, build changes, shop-admin data) need a person and must not hold the growth work back."""
    crit = ((b.seo_autopilot or {}).get("audit_summary") or {}).get("critical")
    return crit == 0 and not blocking_issues(db, b)


def blocking_issues(db: Session, b: Business) -> list[Any]:
    """Serious or critical website problems from the Growth Plan's issue list that the agent can work on itself (it has a fixer for them). They keep the agent on fixing, not on growth.
    Items only a person can do (Google profile, reviews, reviewing rivals) are not counted: another agent or a person owns those."""
    from sqlalchemy import select
    from ..models import GrowthAction
    from ..services import growth_issues
    rows = db.scalars(select(GrowthAction).where(GrowthAction.business_id == b.id, GrowthAction.period == "fix", GrowthAction.area.in_(("seo", "aeo", "geo")), GrowthAction.status.in_(("todo", "failed")))).all()
    return [a for a in rows if (a.evidence or {}).get("severity") in ("critical", "serious") and growth_issues.fix_mode(a.key or "") != "manual"]


def _step_ai_visibility(db: Session, b: Business) -> dict[str, Any]:
    """AEO, GEO and SXO inside the daily flow: identify (the Growth Plan's own issue list, split by who fixes each one), measure what is cheap to measure, and report. The files and text are written by the code-fix and page steps."""
    from sqlalchemy import select
    from ..models import GeoResult, GrowthAction, IndexPage
    from ..services import growth_issues, indexing
    if not b.website:
        return {"skipped": "The project has no website address."}
    notes: list[str] = []
    done = 0
    rows = db.scalars(select(GrowthAction).where(GrowthAction.business_id == b.id, GrowthAction.period == "fix", GrowthAction.area.in_(("aeo", "geo")), GrowthAction.status.in_(("todo", "failed")))).all()
    by = {"software": 0, "person": 0}
    for a in rows:
        by["software" if growth_issues.fix_mode(a.key or "") != "manual" else "person"] += 1
    notes.append(f"AEO and GEO: {len(rows)} open problem{'s' if len(rows) != 1 else ''} ({by['software']} the software fixes in the code and page steps, {by['person']} need a person)" if rows else "AEO and GEO: no open problem in the issue list")
    try:  # SXO: can every page be reached, read and indexed
        pages = db.scalars(select(IndexPage).where(IndexPage.business_id == b.id)).all()
        if pages:
            t = indexing.check_pages(db, b)
            done += t.get("checked", 0)
            risky = sum(1 for p in db.scalars(select(IndexPage).where(IndexPage.business_id == b.id)) if (p.tech or {}).get("verdict") in ("risky", "blocked") and indexing.needs_index(p.url))
            notes.append(f"SXO: {t.get('checked', 0)} pages checked; {risky} page{'s' if risky != 1 else ''} could be kept out of Google")
        else:
            notes.append("SXO: no pages are tracked yet (Page Indexing reads the sitemap first)")
    except Exception as exc:  # noqa: BLE001
        notes.append(f"SXO check did not finish: {str(exc)[:100]}")
    try:  # GEO: ask the AI engines the customer questions once a week
        from ..services import geo
        last = db.scalar(select(GeoResult.created_at).where(GeoResult.business_id == b.id).order_by(GeoResult.created_at.desc()).limit(1))
        if last is not None and (_age_days(last) or 99) < 7:
            notes.append("GEO: the AI questions were asked this week (weekly)")
        else:
            sov = geo.run_prompts(db, b)
            done += 1
            notes.append(f"GEO: asked the AI engines the customer questions; the business is named in {sov.get('overall', 0)}% of the answers")
    except Exception as exc:  # noqa: BLE001 - no engine key is "not measured", never a made-up number
        notes.append(f"GEO: not measured ({str(exc)[:110]})")
    return {"done": done, "note": ". ".join(notes) + "."}


def _step_competitors(db: Session, b: Business) -> dict[str, Any]:
    from ..services import site_research, workplan
    if not b.website:
        return {"skipped": "The project has no website address."}
    prof = site_research.get(db, b)
    recent = prof is not None and prof.status == "done" and (_age_days(getattr(prof, "updated_at", None) or getattr(prof, "created_at", None)) or 99) < (7 if errors_fixed(db, b) else 28)
    if not recent:
        workplan.research_cycle(db, b)
    from ..services import competitor_flow
    try:  # then the competitors themselves: find them, keep the most relevant few, study each (services, keywords, visibility)
        r = competitor_flow.run(db, b)
    except Exception:  # noqa: BLE001 - the site research above already happened
        logger.exception("Competitor flow failed")
        db.rollback()
        r = {}
    if recent and not r.get("done"):
        return {"skipped": "Site research is recent (growth mode: weekly; while errors remain: monthly). " + (r.get("skipped") or "")}
    return {"done": 1, "note": ("Site research is recent. " if recent else "Site research refreshed and added to the plan. ") + (r.get("note") or r.get("skipped") or "")}


def _backlink_health(db: Session, b: Business) -> str:
    """The toxicity reading of the Backlink Audit (risk, share of links from toxic sites, sites waiting for a decision), kept for the Attention list. Nothing is disavowed or removed by the agent: that is a person's decision."""
    from ..backlinks import audit as ba
    h = ba.health(db, b)
    if h.get("risk") is None:
        return " Toxicity: not measured (no backlink data for this site yet)."
    keep = {"at": datetime.now(timezone.utc).isoformat(), "risk": h["risk"], "toxic_share": h.get("toxic_share"), "review_toxic": h.get("review_toxic", 0), "domains_toxic": h.get("domains_toxic", 0), "worst": h.get("worst", [])[:3], "trend": h.get("trend") or {}}
    b.seo_autopilot = {**(b.seo_autopilot or {}), "backlink_health": keep}
    db.commit()
    worst = ", ".join(w["domain"] for w in keep["worst"])
    tr = keep["trend"]
    rise = f" ALERT: {tr['change']} more toxic linking sites than {tr['weeks']} weeks ago." if tr.get("rising") else ""
    return rise + f" Toxicity: {h['risk']} ({keep['toxic_share']}% of links from toxic sites); {keep['review_toxic']} toxic site(s) wait for your decision" + (f", worst: {worst}." if worst else ".")


def _step_backlinks(db: Session, b: Business) -> dict[str, Any]:
    from ..services import audits
    if not b.website:
        return {"skipped": "The project has no website address."}
    try:
        tox = _backlink_health(db, b)
    except Exception:  # noqa: BLE001 - the toxicity reading failing never stops the audit
        db.rollback()
        tox = ""
    try:  # the account's own and client sites are whitelisted; the disavow file lists real spam only
        from ..backlinks import curate
        cu = curate.run(db, b)
        if cu:
            tox += f" {cu['whitelisted']} own or client site{'s' if cu['whitelisted'] != 1 else ''} whitelisted; {cu['spam']} spam site{'s' if cu['spam'] != 1 else ''} in the disavow file." if (cu["whitelisted"] or cu["spam"]) else ""
    except Exception:  # noqa: BLE001
        db.rollback()
        logger.exception("backlink curation failed for %s", b.id)
    a = _latest_audits(db, b).get("backlinks")
    if a and a.status == "done" and (_age_days(a.finished_at) or 99) < 6:
        return {"done": 1, "note": "Backlinks were audited in the last 6 days." + tox} if tox else {"skipped": "Backlinks were audited in the last 6 days."}
    a = audits.run(db, b, "backlinks")
    if a.status != "done":
        return {"skipped": f"The backlink check failed: {(a.error or '')[:120]}"}
    return {"done": 1, "note": f"Backlinks audited: score {a.score if a.score is not None else 'not measured'}, {len(a.issues or [])} issues.{tox}"}


def _step_weekly_plan(db: Session, b: Business) -> dict[str, Any]:
    from ..services import workplan
    st = workplan.weekly_cycle(db, b)
    return {"done": 1, "note": "This week's plan is ready: " + ", ".join(f"{k} {v}" for k, v in (st or {}).items() if isinstance(v, int))[:160]}


def _step_chatgpt_feed(db: Session, b: Business) -> dict[str, Any]:
    from ..models import CatalogItem
    from ..services import chatgpt_business as cb
    mode = settings(b)["policy"]["chatgpt_feed"]
    rows, cannot = cb.items_from_services(b)
    have = set(db.scalars(select(CatalogItem.sku).where(CatalogItem.business_id == b.id)))
    new = [r for r in rows if r["sku"] not in have]
    left = f" {len(cannot)} service{'s' if len(cannot) != 1 else ''} cannot be listed: " + "; ".join(f"{e['sku']} ({e['error'].rstrip('.')})" for e in cannot[:4]) + "." if cannot else ""
    if not new:
        return {"skipped": "Every service that has a price and a link is already in the feed." + left}
    if mode != "auto":
        return {"done": 0, "note": f"{len(new)} service{'s' if len(new) != 1 else ''} can go into the ChatGPT feed ({', '.join(r['title'] for r in new[:4])}). It waits because this action is set to ask: open the ChatGPT feed page and press Build from my services." + left}
    added = 0
    for raw in new[: max(0, cb.CATALOG_MAX - len(have))]:
        try:
            clean = cb.clean_item(raw)
        except ValueError:
            continue
        row = CatalogItem(business_id=b.id, sku=clean["sku"])
        for k, v in clean.items():
            setattr(row, k, v)
        db.add(row)
        added += 1
    db.commit()
    return {"done": added, "note": f"{added} service{'s' if added != 1 else ''} added to the ChatGPT feed." + left}


_R = {"audit": _step_audit, "fix_critical": _step_fix_critical, "site_gaps": _step_site_gaps, "site_layout": _step_site_layout, "code_fixes": _step_code_fixes, "services": _step_services, "competitors": _step_competitors, "keywords": _step_keywords, "mapping": _step_mapping, "page_push": _step_page_push,
      "page_plans": _step_page_plans, "website_changes": _step_website, "page_copy": _step_page_copy, "keyword_growth": _step_keyword_growth, "ai_pages": _step_ai_pages, "post_check": _step_post_check, "indexing": _step_indexing, "ai_visibility": _step_ai_visibility, "backlinks": _step_backlinks, "link_building": _step_links, "content_research": _step_content_research, "social": _step_social, "rank_tracking": _step_rank_tracking, "blog_publish": _step_blog, "chatgpt_feed": _step_chatgpt_feed, "weekly_plan": _step_weekly_plan}
RUNNERS = {k: _R[k] for k in ORDER if k in _R}


class StopRun(BaseException):
    """A person pressed Stop. A BaseException on purpose: the `except Exception` blocks inside the steps must not swallow it, so the step ends at its next progress line."""


class StepSkip(BaseException):
    """A person skipped the step that is running: it ends at its next check and the run goes on with the next step. A BaseException for the same reason as StopRun."""


_SKIPS: dict[str, set[str]] = {}  # run (start time) -> the steps a person asked to skip
_RUNNING: set[int] = set()  # projects whose run is going in THIS server process
_DEAD: set[str] = set()  # runs (by start time) a person stopped: the page shows them stopped at once, and their thread ends at its next check without writing anything again
_STOPS: dict[int, str] = {}  # business id -> the run (its start time) a person asked to stop; the same process sees it at once


def _stop_for(business_id: int) -> str | None:
    """The run a person asked to stop, from memory or (another server process) from the project's saved settings, read in a short session of its own."""
    if business_id in _STOPS:
        return _STOPS[business_id]
    try:
        from ..db import SessionLocal
        with SessionLocal() as s:
            row = s.get(Business, business_id)
            return (((row.seo_autopilot or {}).get("stop") or {}).get("run")) if row else None
    except Exception:  # noqa: BLE001 - not being able to read it never stops a run
        return None


def _check_stop(b: Business, live: dict[str, Any]) -> None:
    if live.get("started") and (live["started"] in _DEAD or (live.get("running") and _stop_for(b.id) == live["started"])):
        raise StopRun()
    if live.get("current") and live.get("current") in _SKIPS.get(live.get("started") or "", ()):
        raise StepSkip()


def request_skip(db: Session, b: Business, key: str, who: str | None = None) -> dict[str, Any]:
    """Skips one step of the run that is going. A step that has not started is not started; the one running ends at its next check. What it already did stays."""
    lv = live_state(b)
    if not lv or not lv.get("running"):
        return {"ok": False, "message": "No run is going."}
    slot = next((x for x in lv.get("steps", []) if x["action"] == key), None)
    if slot is None or slot["status"] not in ("waiting", "running"):
        return {"ok": False, "message": "That step is not waiting or running."}
    _SKIPS.setdefault(lv["started"], set()).add(key)
    asked = sorted(_SKIPS[lv["started"]])
    b.seo_autopilot = {**(b.seo_autopilot or {}), "live": {**lv, "skip_asked": asked, "skip_by": who}}  # shown at once; the run's own writes keep it (see _live)
    db.add(b)
    log(db, "seo_autopilot", "skip_step", b.id, step=key, by=who)
    db.commit()
    return {"ok": True, "skipping": key}


def request_stop(db: Session, b: Business, who: str | None = None) -> dict[str, Any]:
    """Asks the run that is going to stop at once: the step ends at its next progress line and the rest of the run is not started. Nothing already done is undone."""
    lv = live_state(b)
    if not lv or not lv.get("running"):
        return {"stopping": False, "message": "No run is going."}
    _DEAD.add(lv["started"])  # the run's own thread ends at its next check; it writes nothing more
    steps = [dict(x) for x in lv.get("steps", [])]
    key = lv.get("current") or next((x["action"] for x in steps if x["status"] in ("running", "waiting")), None)
    for x in steps:
        if x["action"] == key and x["status"] == "running":
            x.update(status="stopped", note="Stopped by a person.")
    now = datetime.now(timezone.utc).isoformat()
    cur = {k: v for k, v in (b.seo_autopilot or {}).items() if k != "stop"}
    b.seo_autopilot = {**cur, "stop": {"run": lv["started"], "at": now, "by": who},  # kept for another server process that may be running it
                       "live": {**{k: v for k, v in lv.items() if k not in ("stopping", "stale")}, "steps": steps, "running": False, "current": None, "finished": now, "stopped": True, "updated": now},
                       "paused": _pause_of(steps, key, who, now, "Stopped by a person.") if key else None}
    db.add(b)
    log(db, "seo_autopilot", "stopped", b.id, step=key, by=who)
    db.commit()
    invalidate(b.id)
    return {"stopping": False, "stopped": True}


def paused_info(b: Business) -> dict[str, Any] | None:
    """Where the agent stopped, when a person stopped it (or the server did): the step, what was done before and what is left, so it can go on from there."""
    cur = b.seo_autopilot or {}
    if cur.get("paused"):
        return cur["paused"]
    lv = live_state(b) or {}
    if lv.get("steps") and not lv.get("running") and not lv.get("finished") and not lv.get("only"):  # the server stopped in the middle of a run
        steps = lv["steps"]
        at = next((x for x in steps if x["status"] == "running"), None) or next((x for x in steps if x["status"] == "waiting"), None)
        if at:
            return _pause_of(steps, at["action"], None, lv.get("updated"), "The server stopped or restarted while the agent was working.")
    return None


def _pause_of(steps: list[dict[str, Any]], key: str, who: str | None, at: str | None, why: str) -> dict[str, Any]:
    active = [x for x in steps if x["status"] != "off"]
    return {"at": at or datetime.now(timezone.utc).isoformat(), "by": who, "why": why, "step": key, "label": next((x["label"] for x in steps if x["action"] == key), key),
            "number": 1 + sum(1 for x in active if x["status"] in ("done", "skipped", "failed")), "total": len(active),
            "done": [x["action"] for x in steps if x["status"] in ("done", "skipped")], "left": [x["action"] for x in steps if x["status"] in ("waiting", "running", "stopped")],
            "steps": [{"action": x["action"], "status": x["status"], "note": x.get("note")} for x in steps if x["status"] in ("done", "skipped")]}


def _live(db: Session, b: Business, live: dict[str, Any]) -> None:
    """What the agent is doing right now, kept in the project so every page and every server process sees it."""
    if live.get("started") in _DEAD:
        raise StopRun()  # a person stopped this run: it must not write over what the page shows
    live["updated"] = datetime.now(timezone.utc).isoformat()
    if live.get("started") in _SKIPS:
        live["skip_asked"] = sorted(_SKIPS[live["started"]])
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
        _check_stop(b, lv)
        steps = [dict(x) for x in lv.get("steps", [])]
        for x in steps:
            if x["action"] == lv["current"]:
                x["log"] = ((x.get("log") or []) + [{"at": datetime.now(timezone.utc).isoformat(), "text": text[:160]}])[-12:]
        _live(db, b, {**lv, "steps": steps})
    except StopRun:
        db.rollback()
        raise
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
        if _STOPS.get(b.id) == lv.get("started") or ((b.seo_autopilot or {}).get("stop") or {}).get("run") == lv.get("started"):
            return {**lv, "stopping": True}
    return lv


def on_audit_done(db: Session, b: Business, audit: Any) -> bool:
    """A website audit just finished: when it found a critical problem the agent has not seen before, start the autopilot run now instead of waiting for the daily one.
    Only for a project that switched the autopilot on, at most one such run every 6 hours, and never while a run is already going (the run's own audit does not start another)."""
    try:
        if audit is None or audit.status != "done" or audit.kind not in WEBSITE_AUDITS or not settings(b)["enabled"] or (b.seo_autopilot or {}).get("paused"):
            return False  # a person stopped the agent: nothing restarts it but a person
        crit = {f"{audit.kind}:{i.get('code') or i.get('id') or i.get('title')}" for i in (audit.issues or []) if isinstance(i, dict) and i.get("level") == "critical"}
        cur = dict(b.seo_autopilot or {})
        seen = set(cur.get("critical_seen") or [])
        cur["critical_seen"] = sorted((seen & {k for k in seen if not k.startswith(audit.kind + ":")}) | crit)  # this audit's critical list replaces the older one of its kind
        b.seo_autopilot = cur
        db.commit()
        new = crit - seen
        if not new:
            return False
        last = _dt(cur.get("critical_run_at")) if cur.get("critical_run_at") else None
        if last is not None and (_age_days(last) or 99) < 0.25:
            return False
        if start_in_background(b.id):
            b.seo_autopilot = {**(b.seo_autopilot or {}), "critical_run_at": datetime.now(timezone.utc).isoformat(), "critical_run_why": sorted(new)[:5]}
            db.commit()
            logger.info("seo autopilot started for project %s: new critical problem(s) %s", b.id, sorted(new)[:3])
            return True
    except Exception:  # noqa: BLE001 - an audit must never fail because of this
        logger.exception("critical-problem trigger failed")
        db.rollback()
    return False


WAKE_BUSY_MINUTES = 30  # work is left that the agent can do: it comes back soon
MAX_ROUNDS = 25  # runs back to back in one go while each one solves something (then it takes the wake_after break)
WAKE_QUIET_MINUTES = 180  # nothing is left: it only looks again now and then (new problems, new audits, a changed site)


def work_left(db: Session, b: Business) -> int:
    """How much the agent can still do by itself: audit problems it has a fix for and has not fixed yet, and pages of the site that have no plan yet."""
    from . import fix_agent
    n = 0
    try:
        n += sum(1 for p in fix_agent.plan(db, b) if p.get("can_fix") and not p.get("done") and p.get("level") in ("critical", "serious"))
    except Exception:  # noqa: BLE001
        db.rollback()
    try:
        from ..routers import page_seo as ps
        n += sum(1 for p in ps.pages(b=b, db=db)["pages"] if p.get("primary") and not p.get("plan") and p.get("status") == 200)
    except Exception:  # noqa: BLE001
        db.rollback()
    try:  # the Growth Plan's open website tasks (any severity) that the agent does itself: it keeps going until they are done too
        n += sum(1 for x in _growth_web(db, b) if x["who"] == "agent")
    except Exception:  # noqa: BLE001
        db.rollback()
    return n


def work_board(db: Session, b: Business) -> dict[str, Any]:
    """The monitor: every critical and serious audit problem with its state: fixed, being worked on in this run, next in line for the agent, or waiting for a person. Straight from the audit and the fix agent."""
    from . import fix_agent
    lv = live_state(b) or {}
    cur = lv.get("current") if lv.get("running") else None
    working = cur in ("code_fixes", "fix_critical", "website_changes", "page_plans")
    from ..services import site_changes as sc
    row = sc._integration(db, b)
    connected = bool(row and row.status == "connected")
    github = False
    try:
        from ..services import html_deploy as hd
        dep = hd.for_site(b.website, sc._deploy_of(row)) if row else None
        github = bool(dep is not None and dep.name in ("github", "gitlab", "netlify", "ftp", "sftp"))  # a host the code fixes can write to (only GitHub also offers a pull request to review)
        if dep is not None and dep.name != "manual":
            connected = True  # files connected through GitHub, GitLab, Netlify, FTP or SFTP: the row's own "status" is only set by the WordPress and webhook connections
    except Exception:  # noqa: BLE001
        github = False
    wp = bool(row and (row.platform == "wordpress" or row.method == "wordpress"))
    items = []
    for p in fix_agent.plan(db, b):
        if p.get("level") not in ("critical", "serious"):
            continue
        reach = (p["code"] in fix_agent.FIXERS and github) or (p["code"] in fix_agent.COVERS and (connected or wp))  # the agent only fixes what it can reach on this site
        if reach is False and p.get("can_fix") and not p.get("done"):
            p = {**p, "can_fix": False, "why_not": "The agent can fix this, but not through this site's connection (code fixes need the site's files on GitHub)."}
        if p.get("done"):
            state = "fixed"
        elif not p.get("can_fix"):
            state = "you"
        elif working and cur == "code_fixes":
            state = "solving"
        else:
            state = "queued"
        items.append({"code": p["code"], "title": p["title"], "level": p["level"], "state": state, "what": p.get("what"), "why_not": p.get("why_not"), "pages": len(p.get("detail") or []) or None})
    try:  # the Growth Plan's own open website tasks (the Fixes tab of /plan/seo): same board, so one list shows everything the agent is working through
        seen_titles = {x["title"].lower() for x in items}
        for g in _growth_web(db, b):
            if g["title"].lower() in seen_titles:
                continue
            seen_titles.add(g["title"].lower())
            agent_does = g["who"] == "agent"
            items.append({"code": f"growth:{g['id']}", "title": g["title"], "level": "growth", "state": ("solving" if working and agent_does else "queued") if agent_does else "you", "what": g["how"] if agent_does else None,
                          "why_not": None if agent_does else g["how"], "pages": None})
    except Exception:  # noqa: BLE001
        db.rollback()
    order = {"solving": 0, "queued": 1, "you": 2, "fixed": 3}
    items.sort(key=lambda x: (order[x["state"]], x["level"] != "critical"))
    counts = {k: sum(1 for x in items if x["state"] == k) for k in order}
    from ..models import Schedule
    sched = db.scalar(select(Schedule).where(Schedule.business_id == b.id, Schedule.job == "seo_autopilot"))
    return {"running": bool(lv.get("running")), "current": cur, "counts": counts, "items": items, "work_left": work_left(db, b),
            "next_turn": sched.next_run_at.isoformat() if sched and sched.next_run_at and settings(b)["enabled"] and not (b.seo_autopilot or {}).get("paused") else None}


def wake_after(db: Session, b: Business) -> int:
    """Minutes until the agent looks at the project again: soon while it has work, later when it has none. It never stops: this is what keeps it working all day and night."""
    return WAKE_BUSY_MINUTES if work_left(db, b) else WAKE_QUIET_MINUTES


def _reschedule(db: Session, b: Business) -> None:
    from ..models import Schedule
    row = db.scalar(select(Schedule).where(Schedule.business_id == b.id, Schedule.job == "seo_autopilot"))
    if row is not None and row.every != "off":
        row.next_run_at = datetime.now(timezone.utc) + timedelta(minutes=wake_after(db, b))
        db.add(row)
        db.commit()


def start_in_background(business_id: int, only: str | None = None, resume: bool = False, scheduled: bool = False) -> bool:
    """Starts a run in its own thread and returns at once; progress is in live_state(). False when one is already running.
    `scheduled`: the agent's own next turn (not a person's press): it does not audit the site again unless the last audit is a day old, and it does nothing for a project that is off or stopped."""
    import threading

    from ..db import SessionLocal
    with SessionLocal() as db:
        b = db.get(Business, business_id)
        lv = live_state(b) if b else None
        if b is None or (lv and lv.get("running")):
            return False

    def work() -> None:
        with SessionLocal() as db2:
            stopped = False
            try:
                force_now, resume_now = not scheduled, resume
                for _round in range(MAX_ROUNDS):
                    left_before = work_left(db2, db2.get(Business, business_id)) if not only else 0
                    run(db2, db2.get(Business, business_id), force=force_now, only=only, resume=resume_now)
                    force_now, resume_now = False, False
                    if only:
                        break
                    db2.rollback()
                    b2 = db2.get(Business, business_id)
                    db2.refresh(b2)
                    left_after = work_left(db2, b2)
                    # Back to back while it is getting somewhere: another run starts at once while problems remain and each run solves some. No progress -> it waits (wake_after), so it never loops on what it cannot fix.
                    if not (settings(b2)["enabled"] and not (b2.seo_autopilot or {}).get("paused") and 0 < left_after < left_before):
                        break
            except StopRun:
                stopped = True  # a person stopped it
            except Exception:  # noqa: BLE001
                logger.exception("seo autopilot background run failed for %s", business_id)
            finally:
                if not only and not stopped:
                    try:  # the next turn: soon while there is work, later when there is none (also after a failed run, so it never waits a week)
                        db2.rollback()
                        _reschedule(db2, db2.get(Business, business_id))
                    except Exception:  # noqa: BLE001
                        logger.exception("could not set the next turn for %s", business_id)
                from ..services import cancel
                cancel.set_check(None)
                _RUNNING.discard(business_id)
    threading.Thread(target=work, daemon=True).start()
    return True


def run(db: Session, b: Business, force: bool = False, only: str | None = None, resume: bool = False) -> dict[str, Any]:
    """One run, one push: every change the steps write to a Git site is collected and committed once when the run ends (see run_commit.py), so the host builds once."""
    from . import run_commit
    host = run_commit.begin(b.website)
    try:
        return _run_steps(db, b, force, only, resume)
    finally:
        run_commit.finish(db, b, host)


def _run_steps(db: Session, b: Business, force: bool = False, only: str | None = None, resume: bool = False) -> dict[str, Any]:
    """Do what is due for this project, in journey order. A step that fails or cannot run is reported and the next still runs. `only` runs one step.
    `resume` goes on from where a person stopped the agent (or the server stopped): the steps already done are not run again."""
    st = settings(b)
    if not st["enabled"] and not force:
        return {"skipped": "off"}
    if (b.seo_autopilot or {}).get("paused") and not force:
        return {"skipped": "paused"}  # the daily run waits until a person restarts the agent
    prior = paused_info(b) if resume and not only else None
    skip_done = {x["action"]: x for x in (prior or {}).get("steps", [])}
    _STOPS.pop(b.id, None)
    _RUNNING.add(b.id)
    b.seo_autopilot = {k: v for k, v in (b.seo_autopilot or {}).items() if k not in ("paused", "stop")}
    from ..services import flow
    journey = flow.evaluate(db, b)
    try:  # the agent learns its project again every week (and the first time), before the work starts
        from ..services import agent_profile
        at = _dt((((b.seo_autopilot or {}).get("agent")) or {}).get("trained_at"))
        if at is None or (_age_days(at) or 99) > 7:
            agent_profile.build(db, b)
    except Exception:  # noqa: BLE001 -- the run goes on with what it knew
        db.rollback()
    from ..services import triage
    try:  # list the problems first, rank them, then work in that order (nothing is measured again: it reads what the project already holds)
        priorities = triage.build(db, b)
        run_order = triage.order(list(RUNNERS), priorities)
    except Exception:  # noqa: BLE001 - without a list the normal journey order is used
        db.rollback()
        priorities, run_order = [], list(RUNNERS)
    todo = [k for k in run_order if only in (None, k)]
    started = datetime.now(timezone.utc).isoformat()
    live = {"running": True, "priorities": priorities[:12], "started": started, "current": None, "only": only, "resumed": bool(prior), "fresh_audit": bool(force and only in (None, "audit") and not prior),
            "steps": [{"action": k, "label": ACTIONS[k]["label"], "mode": st["policy"][k], "status": "off" if st["policy"][k] == "never" else "waiting"} for k in todo]}
    _live(db, b, live)
    _heartbeat(b.id, started)
    from ..services import cancel
    cancel.set_check(lambda: _check_stop(b, live))  # a crawl or page scan inside a step stops at its next unit of work
    results = []
    queue, seen = list(todo), []
    while queue:
        key = queue.pop(0)
        seen.append(key)
        fn = RUNNERS[key]
        spec, mode = ACTIONS[key], st["policy"][key]
        row = {"action": key, "label": spec["label"], "mode": mode}
        slot = next(x for x in live["steps"] if x["action"] == key)
        if mode == "never":
            results.append({**row, "status": "off", "note": "Switched off in the policy."})
            continue
        if key in _SKIPS.get(started, ()):  # a person skipped it before it started
            slot.update(status="skipped", note="Skipped by a person.", finished=datetime.now(timezone.utc).isoformat())
            results.append({**row, "status": "skipped", "note": "Skipped by a person."})
            _live(db, b, live)
            continue
        if key in skip_done:  # finished before the stop: not run again
            slot.update(status=skip_done[key]["status"], note=skip_done[key].get("note"), finished=datetime.now(timezone.utc).isoformat())
            results.append({**row, "status": skip_done[key]["status"], "note": skip_done[key].get("note")})
            continue
        slot["status"], live["current"], slot["started"] = "running", key, datetime.now(timezone.utc).isoformat()
        _live(db, b, live)
        try:
            _check_stop(b, live)
            from ..services import agent_profile
            with agent_profile.active(b):  # every AI request in this step knows which business it writes for
                out, tries = _self_heal(db, b, key, fn)
            row.update(status="skipped" if out.get("skipped") else "done", note=out.get("skipped") or out.get("note"), count=out.get("done", 0))
            if tries > 1:
                row["note"] = f"{row.get('note') or ''} (worked on attempt {tries}: the agent recovered from an error by itself)".strip()
        except StepSkip:
            db.rollback()
            row.update(status="skipped", note="Skipped by a person while it was running; what it had already done stays.")
        except StopRun:
            db.rollback()
            who = (((b.seo_autopilot or {}).get("stop")) or {}).get("by")
            try:
                db.refresh(b)
                who = (((b.seo_autopilot or {}).get("stop")) or {}).get("by") or who
            except Exception:  # noqa: BLE001
                pass
            cancel.set_check(None)
            _RUNNING.discard(b.id)
            try:
                db.refresh(b)
                seen = (b.seo_autopilot or {}).get("live") or {}
                if seen.get("started") != live["started"] or seen.get("stopped"):  # the stop already closed this run (see request_stop)
                    return {"stopped": True, "step": key}
            except Exception:  # noqa: BLE001
                pass
            slot.update(status="stopped", note="Stopped by a person.", finished=datetime.now(timezone.utc).isoformat())
            live.update(running=False, current=None, finished=datetime.now(timezone.utc).isoformat(), stopped=True)
            pause = _pause_of(live["steps"], key, who, live["finished"], "Stopped by a person.")
            _STOPS.pop(b.id, None)
            cur = {k: v for k, v in (b.seo_autopilot or {}).items() if k != "stop"}
            b.seo_autopilot = {**cur, "live": {**live, "updated": live["finished"]}, "paused": pause}
            db.add(b)
            log(db, "seo_autopilot", "stopped", b.id, step=key, by=who)
            db.commit()
            invalidate(b.id)
            return {"stopped": True, "step": key}
        except Exception as exc:  # noqa: BLE001 -- one failing step never stops the others
            db.rollback()
            logger.exception("seo autopilot %s failed for %s", key, b.id)
            row.update(status="failed", note=f"{_explain(exc)} The agent already retried; it tries again on the next run.")
        results.append(row)
        slot["log"] = next((x.get("log") for x in ((b.seo_autopilot or {}).get("live") or {}).get("steps", []) if x["action"] == key), None)
        slot.update(status=row["status"], note=row.get("note"), finished=datetime.now(timezone.utc).isoformat())
        if key == "audit" and only is None and row["status"] == "done":  # the audit just read the whole site: list its problems now, rank them, and put the rest of the run in that order
            try:
                from . import problem_ledger
                led = problem_ledger.reconcile(db, b)  # the audit's verdict: solved ones close, fixes it did not confirm go back on the agent's list
                from ..services import connect_alert
                connect_alert.ask(db, b, (led.get("counts") or {}).get("needs_connection", 0))  # the owner is asked in the bell and by email, not only on this page
            except Exception:  # noqa: BLE001 - the run goes on without it
                db.rollback()
                logger.exception("problem ledger failed for %s", b.id)
            try:
                priorities = triage.build(db, b)
                nxt = triage.order([k for k in run_order if k not in seen], priorities)
                queue = [k for k in nxt if k in queue]
                rank = {k: i for i, k in enumerate([*seen, *queue])}
                live["steps"].sort(key=lambda s_: rank.get(s_["action"], 99))
                live["priorities"] = priorities[:12]
            except Exception:  # noqa: BLE001 - the run goes on in the order it had
                db.rollback()
        _live(db, b, live)
    cancel.set_check(None)
    _RUNNING.discard(b.id)
    _SKIPS.pop(started, None)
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
    if only is None:  # the Growth Plan's report of this week and month is rebuilt now, so it shows what this run changed and fixed
        try:
            from ..services import growth_report, localtime
            for period in ("week", "month"):
                growth_report.generate(db, b, period, growth_report.current_window(period, localtime.today(b))[0])
            db.commit()
        except Exception:  # noqa: BLE001 - the run is done; a report that could not be refreshed is rebuilt when it is opened
            db.rollback()
            logger.exception("Growth report refresh after the run failed")
    invalidate(b.id)
    return run_row


# ------------------------------------------------------------------------------------------------------------ the overview page
PHASES = [
    ("foundation", "1. Foundation", "Audit the site and fix what is critical", ["audit", "fix_critical", "site_gaps", "site_layout", "code_fixes", "indexing", "services"]),
    ("research", "2. Research", "Competitors and the keywords to win", ["competitors", "keywords"]),
    ("optimise", "3. Optimise the website", "Put each keyword on its best page and update the page", ["mapping", "page_push", "page_plans", "website_changes", "keyword_growth", "page_copy", "ai_pages", "ai_visibility"]),
    ("authority", "4. Authority", "Backlinks: find, check and audit", ["backlinks", "link_building"]),
    ("content", "5. Content and reach", "Research what to publish, then post it", ["content_research", "social", "blog_publish", "chatgpt_feed"]),
    ("review", "6. Rankings and weekly plan", "Track every keyword and page day by day, then the week's work list", ["post_check", "rank_tracking", "weekly_plan"]),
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
        return f"Will prepare the changes for up to 40 pages from the plans and apply them in one commit; {n} are not live yet."
    if key == "page_push":
        n = len((((b.seo_autopilot or {}).get("keyword_intel") or {}).get("plan") or {}).get("push") or [])
        return f"Will aim the page plans at up to 3 of the {n} keywords on pages 2-3 of Google." if n else "No keyword is on pages 2-3 of Google yet (measured by rank tracking)."
    if key == "post_check":
        return "Will open the pages that received answers, confirm they are live with their FAQ markup, and compare AI answers that name the business before and after."
    if key == "ai_pages":
        return "Will add a direct answer, customer questions (FAQPage markup) and a dated line to up to 3 pages that do not have them yet, written from each page's live text."
    if key == "page_copy":
        return "Will read the text of up to 5 changed page files and correct the name, address and unverifiable claims, and put the tracked keywords into headings and introductions where they fit."
    if key == "rank_tracking":
        return "Will read Search Console and save the newest daily positions of every tracked keyword and every page (it also runs by itself every day)."
    if key == "indexing":
        return "Will read the sitemap and send new and changed pages to the search engines."
    if key == "backlinks":
        a = age("backlinks")
        return "Will audit the backlinks now." if a is None else (f"Will re-check the backlinks: the last audit is {int(a)} days old." if a >= 6 else f"Backlinks were audited {int(a)} days ago: nothing due.")
    if key == "link_building":
        from ..services import link_agent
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
        n = sum(1 for (st_,) in db.execute(select(Article.stats).where(Article.business_id == b.id)) if (st_ or {}).get("autopilot"))
        return f"Will write the next article from the content plan (one at a time); {n} written by the agent so far."
    if key == "weekly_plan":
        return "Will close last week and build this week's work list."
    return ""


# How often each step really does work when the daily run reaches it (the same limits as the step code above).
CADENCE = {"audit": 1, "fix_critical": 1, "site_gaps": 1, "site_layout": 14, "code_fixes": 1, "services": 30, "competitors": 7, "keywords": 2, "mapping": 1, "page_plans": 1, "website_changes": 1, "page_copy": 1, "keyword_growth": 1, "ai_pages": 1, "post_check": 1, "page_push": 1, "indexing": 1, "ai_visibility": 1,
           "backlinks": 6, "link_building": 7, "content_research": 28, "blog_publish": 1, "social": 1, "chatgpt_feed": 7, "rank_tracking": 1, "weekly_plan": 7}


def _week_plan(db: Session, b: Business, next_run: str | None) -> list[dict[str, Any]]:
    """The next 7 days of the routine: on which date each step does work, and what it will work on (real keywords, competitors, blog topics).
    A step is due again when its own limit has passed since it last did work (from the run history); the daily run only passes through it otherwise."""
    from datetime import timedelta
    from ..models import Article, Competitor, Keyword
    st = settings(b)
    last_done: dict[str, datetime] = {}
    for r in st["runs"]:  # newest first
        at = _dt(r.get("at"))
        for x in r.get("steps") or []:
            if at and x.get("status") == "done" and x.get("action") not in last_done:
                last_done[x["action"]] = at
    start = _dt(next_run) or datetime.now(timezone.utc)
    growth = errors_fixed(db, b)
    cad = {**CADENCE, "competitors": 7 if growth else 28, "keywords": 7}
    comps = [c.name for c in db.scalars(select(Competitor).where(Competitor.business_id == b.id).order_by(Competitor.id).limit(6)) if c.name]
    kws = [k.keyword for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True), Keyword.target_url.is_(None)).order_by(Keyword.volume.desc().nullslast()).limit(12))]
    plan = ((b.seo_autopilot or {}).get("content_plan") or {}).get("topics") or []
    used = {" ".join((t_ or "").lower().split()) for (t_,) in db.execute(select(Article.topic).where(Article.business_id == b.id))}
    topics = [t for t in plan if " ".join(str(t.get("title", "")).lower().split()) not in used]
    n_kw = db.scalar(select(func.count(Keyword.id)).where(Keyword.business_id == b.id, Keyword.tracked.is_(True))) or 0
    days = [{"date": (start + timedelta(days=i)).date().isoformat(), "steps": []} for i in range(7)]
    seen: dict[str, int] = {}
    pace = _blog_pace(db, b) if st["policy"].get("blog_publish") != "never" else None
    if pace:  # the blog follows the posting calendar: a post is written the day before its date and goes live on it
        mode = st["policy"].get("blog_publish")
        for sl in pace.get("schedule") or []:
            when = datetime.fromisoformat(sl["date"]).replace(tzinfo=timezone.utc)
            topic = sl.get("topic")
            for off, what in ((1, "write"), (0, "publish")):
                day = when - timedelta(days=off)
                i = int((day - start).total_seconds() // 86400)
                if not 0 <= i < 7 or (what == "write" and sl["state"] not in ("planned", "no_topic", "writing", "failed")) or (what == "publish" and sl["state"] == "published"):
                    continue
                tgt = (f"Write “{topic}”" if what == "write" else f"Publish “{topic}”" + (" (waits for your approval)" if mode == "ask" else "")) if topic else "Needs a topic: the next content research adds one"
                days[i]["steps"].append({"key": "blog_publish", "mode": mode, "target": tgt, "every": 7})
    for key in ORDER:
        if key == "blog_publish" and pace:
            continue
        if st["policy"].get(key) == "never":
            continue
        last = last_done.get(key)
        t = start if last is None else max(start, last + timedelta(days=cad[key]))
        while t < start + timedelta(days=7):
            i = min(6, max(0, int((t - start).total_seconds() // 86400)))
            n = seen.get(key, 0)
            target = None
            if key == "competitors" and comps:
                target = "Study " + ", ".join(comps[(n * 3) % len(comps):][:3] or comps[:3])
            elif key in ("keywords", "mapping") and kws:
                target = "Needs a page: " + ", ".join(kws[(n * 3) % len(kws):][:3] or kws[:3])
            elif key == "blog_publish":
                if n < len(topics):
                    target = f"Write “{topics[n]['title']}” for “{topics[n].get('keyword', '')}”" + (" (and publish the finished one)" if n else "")
                else:
                    target = "No unused topic in the content plan: it waits for the next plan"
            elif key == "rank_tracking" and n_kw:
                target = f"Record Google positions for {n_kw} keyword{'s' if n_kw != 1 else ''}"
            elif key == "audit":
                target = "On-page, technical and backlink audit, then a new Page X-Ray"
            days[i]["steps"].append({"key": key, "mode": st["policy"].get(key), "target": target, "every": cad[key]})
            seen[key] = n + 1
            t += timedelta(days=cad[key])
    return days


_PACE_KEPT: dict[int, tuple[float, dict[str, Any]]] = {}


def _blog_pace(db: Session, b: Business) -> dict[str, Any] | None:
    """Pace and posting calendar. Worked out once and kept for 20 seconds: one overview asks for it from several places, and each reading is a few database round trips."""
    import time as _time
    hit = _PACE_KEPT.get(b.id)
    if hit and _time.monotonic() - hit[0] < 20:
        return hit[1]
    try:
        from ..services import blog_agent
        mine = blog_agent._mine(db, b, light=True)
        out = {**blog_agent.pace(db, b, mine), "schedule": blog_agent.schedule(db, b, mine=mine)}
        _PACE_KEPT[b.id] = (_time.monotonic(), out)
        return out
    except Exception:  # noqa: BLE001
        logger.exception("Blog pace failed")
        return None


def _page_seo(db: Session, b: Business) -> list[dict[str, Any]]:
    """Each page's plan (the Page SEO list) and whether its title and description are on the live page."""
    from urllib.parse import urlsplit

    from ..models import PagePlan, SiteChange
    out = []
    latest: dict[str, str] = {}  # one query for every page's newest change (not one query per page)
    for url, status in db.execute(select(SiteChange.url, SiteChange.status).where(SiteChange.business_id == b.id).order_by(SiteChange.id)):
        latest[url] = status
    for p in db.scalars(select(PagePlan).where(PagePlan.business_id == b.id).order_by(PagePlan.id)):
        ch = latest.get(p.url)
        pl = p.plan or {}
        kw = pl.get("primary")
        out.append({"path": urlsplit(p.url).path or "/", "keyword": kw.get("keyword") if isinstance(kw, dict) else kw, "title": pl.get("title"), "status": p.status,
                    "on_site": ch})
    return out


def _growth_fixed(db: Session, b: Business) -> dict[str, Any]:
    """The Growth Plan's website problems that were closed in the last 14 days (the live check passed), newest first, and which of them closed since the last autopilot run began: the "fixed now" list.
    Only website areas count; Google profile and local items belong to the other agent."""
    from datetime import timedelta
    from sqlalchemy import select
    from ..models import GrowthAction
    now = datetime.now(timezone.utc)
    since = now - timedelta(days=14)
    last = _dt((b.seo_autopilot or {}).get("last_run", {}).get("at")) if (b.seo_autopilot or {}).get("last_run") else None
    live_start = _dt(((b.seo_autopilot or {}).get("live") or {}).get("started"))
    mark = live_start or last
    try:
        rows = db.scalars(select(GrowthAction).where(GrowthAction.business_id == b.id, GrowthAction.period == "fix", GrowthAction.status == "verified", GrowthAction.area.in_(("seo", "aeo", "geo", "site")), GrowthAction.verified_at >= since).order_by(GrowthAction.verified_at.desc()).limit(40)).all()
    except Exception:  # noqa: BLE001
        db.rollback()
        return {"fixed": [], "now": 0}
    out = []
    for a in rows:
        at = a.verified_at if a.verified_at.tzinfo else a.verified_at.replace(tzinfo=timezone.utc)
        out.append({"id": a.id, "title": a.title, "area": a.area, "severity": (a.evidence or {}).get("severity", "warning"), "at": at.isoformat(), "now": bool(mark and at >= mark)})
    return {"fixed": out, "now": sum(1 for x in out if x["now"])}


def _growth_web(db: Session, b: Business) -> list[dict[str, Any]]:
    """The Growth Plan's open website tasks, and who does each: the agent (a file in the repo, or page titles and descriptions through the page plans) or a person."""
    from . import fix_agent
    from ..services import growth_solutions as gs
    meta = ("fix.site.meta", "fix.xray.description", "fix.xray.title", "fix.onpage.title_length", "fix.onpage.duplicate_titles", "fix.onpage.duplicate_desc", "fix.onpage.missing_desc")
    out = []
    try:
        from ..services import site_changes as _sc
        wp_bridge = _sc.bridge_has(db, b, "1.2")
    except Exception:  # noqa: BLE001
        wp_bridge = False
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
        elif a.key.startswith("fix.security.") and "csp" not in a.key.lower() and "content-security" not in a.title.lower() and wp_bridge:
            who, how = "agent", "The agent turns this header on through the WordPress bridge and checks the live site."
        elif a.key.startswith("fix.security.") or re.search(r"content-security|hsts|referrer-policy|x-content-type|x-frame|permissions-policy|inside another site|frame\b", a.title, re.I):
            if (b.seo_autopilot or {}).get("server_pipeline"):
                who, how = "agent", "The agent writes the settings into the repo and the deploy workflow installs them in nginx (tested first, undone if the test fails)."
            else:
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
        return {**hit[1], "live": live_state(b), "paused": paused_info(b)}  # the running state is always current
    tok = _audit_memo.set({})
    try:
        out = _overview(db, b)
    finally:
        _audit_memo.reset(tok)
    _OV[b.id] = (time.monotonic(), out)
    return out


def _overview(db: Session, b: Business) -> dict[str, Any]:
    from ..models import Schedule, SiteChange
    from ..services import flow, site_changes, weekly_review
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
            steps.append({"key": k, "label": spec["label"], "why": spec["why"], "modes": list(spec["modes"]), "mode": st["policy"][k], "live": spec["live"], "will": will, "head_changes": st.get("head_changes") if k == "website_changes" else None,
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
    try:
        from ..services import keyword_intel
        focus = keyword_intel.focus_queue(db, b)
        kplan = keyword_intel.wave_plan(db, b)
        kprog = keyword_intel.wave_progress(db, b, kplan)
    except Exception:  # noqa: BLE001
        db.rollback()
        focus, kprog = [], None
    return {"growth_mode": errors_fixed(db, b), "focus": focus, "keyword_plan": kprog, "strategy": ((b.seo_autopilot or {}).get("strategy") or {}).get("topics", [])[:6], "live": live_state(b), "paused": paused_info(b), "activity": events[:40], "phases": phases, "next_run_at": sched.next_run_at.isoformat() if sched and sched.next_run_at and st["enabled"] else None,
            "blog_pace": _blog_pace(db, b),
            "keyword_scorecard": _keyword_scorecard(db, b),
            "priorities": __import__("app.services.triage", fromlist=["x"]).build(db, b)[:12],
            "problems": {**__import__("app.seo_autopilot.problem_ledger", fromlist=["x"]).summary((b.seo_autopilot or {}).get("problems") or {}), "deploy": (b.seo_autopilot or {}).get("deploy")},
            "copy_results": [r for r in __import__("app.services.copy_outcomes", fromlist=["x"]).measure(db, b)][-5:],
            "blockers": __import__("app.seo_autopilot.blockers", fromlist=["x"]).collect(db, b),
            "xray_site": (b.seo_autopilot or {}).get("xray_site"),
            "site_gaps": (b.seo_autopilot or {}).get("site_gaps"),
            "site_layout": (b.seo_autopilot or {}).get("site_layout"),
            "removed_pages": __import__("app.services.removed_pages", fromlist=["x"]).summary(b),
            "week": _week_plan(db, b, sched.next_run_at.isoformat() if sched and sched.next_run_at else None),
            "growth": {"now": proj["now"], "moved": proj["moved"], "compared_with": proj["compared_with"], "snapshots": [{"at": s["at"], "v": s["v"]} for s in reversed((b.seo_autopilot or {}).get("snapshots") or [])],
                       "week": proj["week"], "audit": (b.seo_autopilot or {}).get("audit_summary")},
            "waiting": {**proj["waiting"], "backlink_toxic": int(((b.seo_autopilot or {}).get("backlink_health") or {}).get("review_toxic") or 0),
                                                       "backlink_rising": int(bool((((b.seo_autopilot or {}).get("backlink_health") or {}).get("trend") or {}).get("rising")))}, "backlink_health": (b.seo_autopilot or {}).get("backlink_health"), "problems": proj["problems"], "critical": critical,
            "changes": [site_changes.public(c) for c in ch], "code_issues": _code_issues(db, b), "growth_web": _growth_web(db, b), "growth_fixed": _growth_fixed(db, b), "page_seo": _page_seo(db, b), "link_drafts": [d for d in ((b.seo_autopilot or {}).get("link_drafts") or []) if d.get("status") == "draft"], "services": (b.seo_autopilot or {}).get("services"), "content_plan": (b.seo_autopilot or {}).get("content_plan")}
