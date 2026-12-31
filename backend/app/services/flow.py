"""The journey: the order in which a business sets up and grows online, with what each step needs first.

Ten steps, each decided from the project's real stored data (no network, instant): is it done, what is left, which earlier step it waits for, and the page where it is done.
The pages show it as a "step bar" so a person always knows where they are, what must come before, and what comes next:
  1 Business details   2 Google profile   3 Website check   4 Keywords   5 Competitors   6 Fix problems   7 Posts and photos   8 Reviews   9 Backlinks   10 Report
A step is "blocked" only when an earlier step it truly depends on is not done yet (a post cannot be published before the Google profile is linked).
"""
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import Integer, func, select
from sqlalchemy.orm import Session

from ..models import AgentTask, Article, Audit, BacklinkCheck, Business, Competitor, GoogleConnection, GrowthAction, GrowthReport, GeoResult, IndexPage, Keyword, PagePlan, Post, Review
from .review_counts import UNANSWERED
from .task_kinds import DECISION

STEPS: list[dict[str, Any]] = [
    # The order of a project's SEO: details, Search Console, website audit and fixes, competitors, keywords, mapping, the main pages one by one, then content, links and the weekly report.
    # A step with "module" only exists for a project that uses that service (a project that does SEO only never sees the Google profile steps).
    {"key": "details", "title": "Business details", "why": "What the business sells, to whom, where and why: every other step starts from it.", "link": "/onboarding", "requires": []},
    {"key": "connect", "title": "Connect Search Console", "why": "Google's own data on what the site ranks for and the clicks it gets. Without it positions and traffic are only estimates.", "link": "/search-insights", "requires": ["details"]},
    {"key": "website", "title": "Check the website", "why": "A site audit finds what search engines cannot read or trust.", "link": "/website-audit", "requires": ["details"]},
    {"key": "fix", "title": "Fix the problems found", "why": "Open issues hold back rankings and trust. Each one has an exact fix.", "link": "/fix-plan", "requires": ["website"]},
    {"key": "indexing", "title": "Get pages indexed", "why": "A page Google has not indexed cannot rank. Read the sitemap, find what blocks a page, and send new pages to the search engines.", "link": "/page-indexing", "requires": ["website"]},
    {"key": "competitors", "title": "Know your competitors", "why": "Competitors show which searches and links you are missing.", "link": "/competitor-finder", "requires": ["details"]},
    {"key": "keywords", "title": "Choose keywords", "why": "Keywords decide what content, pages and rankings aim at.", "link": "/keyword-management/workspace", "requires": ["details"]},
    {"key": "mapping", "title": "Map keywords to pages", "why": "Every keyword needs one page, and every page one main keyword; the rest are missing pages or blog posts.", "link": "/keyword-management/mapping", "requires": ["keywords", "website"]},
    {"key": "pages", "title": "Optimise the main pages", "why": "The pages in your header menu come first: each gets its title, description, H1, keywords and head code, one page at a time, before blogs and links.", "link": "/page-seo", "requires": ["mapping"]},
    {"key": "content", "title": "Write content", "why": "Blog posts and pages from your keywords bring the searches in.", "link": "/ai-content-generation/blog", "requires": ["keywords", "pages"]},
    {"key": "links", "title": "Build and check backlinks", "why": "Links from real websites raise authority; broken or nofollow ones do not.", "link": "/backlink-checker", "requires": ["website"]},
    {"key": "track", "title": "Track rankings", "why": "Positions show whether the work is paying off: check them on a schedule and watch the movers.", "link": "/rank-tracking/landscape", "requires": ["keywords"]},
    {"key": "ai", "title": "Check AI search visibility", "why": "ChatGPT, Gemini and others now answer many searches: see whether they name the business and who they cite.", "link": "/ai/visibility", "requires": ["details"]},
    {"key": "report", "title": "Follow the weekly report", "why": "The report shows what moved and what to do next.", "link": "/growth#reports", "requires": ["details"]},
    {"key": "google", "module": "gmb", "title": "Connect the Google profile", "why": "Needed to read reviews and performance and to publish posts, replies and photos.", "link": "/gmb-profile/profile", "requires": ["details"]},
    {"key": "publish", "module": "gmb", "title": "Post and add photos", "why": "Fresh posts and photos keep the Google profile active.", "link": "/google-posts", "requires": ["google"]},
    {"key": "reviews", "module": "gmb", "title": "Get and answer reviews", "why": "Reviews are the strongest local trust signal.", "link": "/gmb-profile/reviews", "requires": ["google"]},
]


def warm_imports() -> None:
    """Pay, once at start-up, the lazy import `evaluate()` cannot avoid: `keywords` pulls in `suggest`, whose module-level Google-autocomplete
    client builds an SSL context (~400ms on Windows), and `discovery` (BeautifulSoup). Without this, whichever request first reaches `evaluate()`
    after a process start pays that cost instead of the user."""
    from . import keywords as _kwsvc  # noqa: F401,PLC0415


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _n(db: Session, q) -> int:
    return int(db.scalar(q) or 0)


def evaluate(db: Session, b: Business) -> dict[str, Any]:
    since = _now() - timedelta(days=30)
    state: dict[str, dict[str, Any]] = {}

    from . import project_services
    mods = project_services.enabled(b)
    seo_family = any(m in mods for m in ("seo", "geo", "aeo"))
    checks = [("name", b.name), ("services", b.services), ("goals", b.goals)]
    if seo_family:
        checks.append(("website", b.website))
    if "gmb" in mods:
        checks += [("category", b.primary_category), ("city", b.city), ("phone", b.phone)]
    elif (b.target_scope or "local") == "local":
        checks.append(("city or target areas", b.city or b.target_areas))
    missing = [lab for lab, v in checks if not (v if isinstance(v, (list, dict)) else (v or "").strip())]
    state["details"] = {"done": not missing, "detail": "All details are filled in." if not missing else f"Missing: {', '.join(missing)}.", "metric": f"{len(checks) - len(missing)} of {len(checks)} filled"}

    linked = bool(b.connection_id and b.gbp_account and b.gbp_location)
    state["google"] = {"done": linked, "detail": "The Google profile is connected." if linked else "Not connected yet.", "metric": "connected" if linked else "not connected"}

    conn = db.get(GoogleConnection, b.connection_id) if b.connection_id else None
    from . import gsc as _gsc
    sc_ok = bool(conn and conn.status == "active" and _gsc.has_scope(conn))
    state["connect"] = {"done": sc_ok, "detail": "Search Console is connected." if sc_ok else "Not connected: positions and clicks cannot be read from Google.", "metric": "connected" if sc_ok else "not connected"}

    # Only the score of the last site audit is needed here: not its crawl `result` (large). The crawl is read below, once, and only when there are keywords to map.
    audits_done = list(db.execute(select(Audit.id, Audit.score, Audit.data_source, Audit.finished_at).where(Audit.business_id == b.id, Audit.kind == "onpage", Audit.status == "done").order_by(Audit.id.desc())))  # small columns only
    onpage = next((r for r in audits_done if r.data_source != "sample"), None)
    state["website"] = {"done": onpage is not None, "detail": f"Last site audit scored {onpage.score}/100." if onpage is not None and onpage.score is not None else ("A site audit was run." if onpage is not None else "No site audit yet."), "metric": f"{onpage.score}/100" if onpage is not None and onpage.score is not None else "not run"}

    from . import keywords as kwsvc
    # The tracked keywords are read once, with only the columns the journey and the mapping use, and shared by both. The journey does not use the competitor-research
    # part of the keyword progress, so that (large) read is skipped.
    kw_rows = list(db.execute(select(Keyword.id, Keyword.keyword, Keyword.volume, Keyword.intent, Keyword.cluster, Keyword.target_url, Keyword.rank_checked_at, Keyword.uses, Keyword.rank, Keyword.role, Keyword.mapping_status,
                                     Keyword.source["page"].as_string().label("planned_page"))
                              .where(Keyword.business_id == b.id, Keyword.tracked.is_(True)).order_by(Keyword.id)))
    kp = kwsvc.progress(db, b, rows=kw_rows, check_research=False)
    ungrouped = kp["saved"] - kp["grouped"]
    kw_done = kp["saved"] >= kp["min"] and ungrouped == 0
    state["keywords"] = {"done": kw_done, "detail": f"{kp['saved']} keywords tracked" + (f", {ungrouped} not grouped yet." if ungrouped else ".") + ("" if kp["saved"] >= kp["min"] else f" Aim for at least {kp['min']}."), "metric": f"{kp['saved']} tracked"}

    try:
        from ..competitors import hygiene
        from ..models import Competitor
        from . import site_guard
        # Only the two columns that are used (not the large `listing`). The owner's other websites are read once for the whole project, not once for every competitor.
        found = [c for c in db.execute(select(Competitor.selected, Competitor.website).where(Competitor.business_id == b.id)) if c.selected is not False]
        siblings = site_guard.sibling_hosts(db, b) if found else []
        comps = [c for c in found if not hygiene.skip_reason(b, c.website, siblings=siblings)]
    except Exception:  # noqa: BLE001
        comps = []
    state["competitors"] = {"done": len(comps) >= 3, "detail": f"{len(comps)} real competitors saved." + ("" if len(comps) >= 3 else " Find at least 3."), "metric": f"{len(comps)} saved"}

    # Only the severity inside `evidence` is used (not the why / how / verify / note text of each action).
    open_fix = list(db.scalars(select(GrowthAction.evidence).where(GrowthAction.business_id == b.id, GrowthAction.period == "fix", GrowthAction.status.in_(("todo", "done", "unverified", "failed", "blocked")))))
    sev = lambda ev: (ev or {}).get("severity", "warning")  # noqa: E731
    hard = [ev for ev in open_fix if sev(ev) in ("critical", "serious")]

    # Every count of this project in one round trip (each keeps its own filter): fixes verified, posts, reviews, backlink checks, primary keywords, articles, approvals waiting.
    counts = db.execute(select(
        select(func.count(GrowthAction.id)).where(GrowthAction.business_id == b.id, GrowthAction.period == "fix", GrowthAction.status == "verified").scalar_subquery(),
        select(func.count(Post.id)).where(Post.business_id == b.id, Post.status == "published", Post.published_at >= since).scalar_subquery(),
        select(func.count(Review.id)).where(Review.business_id == b.id, *UNANSWERED).scalar_subquery(),
        select(func.count(Review.id)).where(Review.business_id == b.id).scalar_subquery(),
        select(func.count(BacklinkCheck.id)).where(BacklinkCheck.business_id == b.id).scalar_subquery(),
        select(func.count(BacklinkCheck.id)).where(BacklinkCheck.business_id == b.id, BacklinkCheck.state == "working").scalar_subquery(),
        select(func.count(Keyword.id)).where(Keyword.business_id == b.id, Keyword.role == "primary").scalar_subquery(),
        select(func.count(Article.id)).where(Article.business_id == b.id).scalar_subquery(),
        select(func.count(AgentTask.id)).where(AgentTask.business_id == b.id, AgentTask.status == "pending", AgentTask.requires_approval.is_(True), AgentTask.kind.in_(("gbp_post", "review_reply", "profile_edit", "gbp_photo", "keyword_add")), DECISION).scalar_subquery(),
        # the same round trip also carries what the later steps need: finished page plans, the indexing totals, fresh position checks, AI answers, whether a report exists and was emailed,
        # and the newest change of each thing the rhythm list looks at
        select(func.count(PagePlan.id)).where(PagePlan.business_id == b.id, PagePlan.status == "done").scalar_subquery(),
        select(func.count(IndexPage.id)).where(IndexPage.business_id == b.id).scalar_subquery(),
        select(func.count(IndexPage.submitted_at)).where(IndexPage.business_id == b.id).scalar_subquery(),
        select(func.sum(func.cast(IndexPage.g_state == "indexed", Integer))).where(IndexPage.business_id == b.id).scalar_subquery(),
        select(func.count(Keyword.id)).where(Keyword.business_id == b.id, Keyword.rank_checked_at >= _now() - timedelta(days=14)).scalar_subquery(),
        select(func.count(GeoResult.id)).where(GeoResult.business_id == b.id).scalar_subquery(),
        select(func.count(GrowthReport.id)).where(GrowthReport.business_id == b.id).scalar_subquery(),
        select(GrowthReport.emailed_at).where(GrowthReport.business_id == b.id).order_by(GrowthReport.period_start.desc()).limit(1).scalar_subquery(),
        select(func.max(Keyword.rank_checked_at)).where(Keyword.business_id == b.id).scalar_subquery(),
        select(func.max(Competitor.updated_at)).where(Competitor.business_id == b.id).scalar_subquery(),
        select(func.max(PagePlan.updated_at)).where(PagePlan.business_id == b.id).scalar_subquery(),
        select(func.max(Article.updated_at)).where(Article.business_id == b.id).scalar_subquery(),
        select(func.max(BacklinkCheck.updated_at)).where(BacklinkCheck.business_id == b.id).scalar_subquery(),
    )).one()
    verified, posts, unanswered, all_reviews, checked, working, primaries, arts, pending, plans_done, n_idx, n_sent, n_ok, fresh, geo, n_reports = (int(v or 0) for v in counts[:16])
    emailed_at = counts[16]
    newest = dict(zip(("ranks", "competitors", "pages", "content", "links"), counts[17:22]))
    newest["audit"] = max((r.finished_at for r in audits_done if r.finished_at), default=None)  # audits are kept on their own engine: read with the score above, not in the combined statement

    scanned = bool(open_fix) or verified > 0
    state["fix"] = {"done": scanned and not hard, "detail": (f"{len(hard)} critical or serious problems open ({len(open_fix)} in all)." if hard else ("No critical or serious problems open." if scanned else "The problem scan has not run yet: press Start plan.")),
                    "metric": f"{len(open_fix)} open"}

    photos = int(b.photo_count or 0)
    state["publish"] = {"done": posts >= 4 and photos >= 10, "detail": f"{posts} posts in the last 30 days (aim for 4+), {photos} photos (aim for 10+).", "metric": f"{posts} posts · {photos} photos"}

    total = int(b.review_count or 0) or all_reviews
    state["reviews"] = {"done": total >= 10 and unanswered == 0, "detail": f"{total} reviews, {unanswered} without a reply." + ("" if total >= 10 else " Ask customers: aim for 10+."), "metric": f"{total} reviews"}

    state["links"] = {"done": working >= 5, "detail": f"{working} working backlinks confirmed out of {checked} checked." + ("" if working >= 5 else " Aim for 5+ confirmed."), "metric": f"{working} working"}

    rep = True if n_reports else None  # whether a report exists, and whether the latest was emailed (read with the counts above, not the report data)
    emailed = emailed_at
    state["report"] = {"done": bool(emailed), "detail": ("The latest report was emailed " + emailed.date().isoformat() + ".") if emailed else ("A report exists but was not emailed." if rep is not None else "No report yet: it is made every Monday."), "metric": "emailed" if emailed else "none"}

    from . import keyword_mapping
    crawl: dict = {}
    if kw_rows:
        # The crawl is only needed to match keywords to pages. It is the newest finished site audit of the project (the same one `audits.latest` picks), read alone:
        # `audits.latest` would read the large result of every kind of audit. A sample crawl counts as no crawl, as before.
        last = db.execute(select(Audit.result, Audit.data_source, Audit.finished_at).where(Audit.business_id == b.id, Audit.kind == "onpage", Audit.status == "done")
                          .order_by(Audit.finished_at.desc(), Audit.id.desc()).limit(1)).first()
        crawl = {} if last is None or last.data_source == "sample" else {**(last.result or {}), "_found": last.finished_at.date().isoformat() if last.finished_at else None}
        mp = keyword_mapping.plan(db, b, kws=kw_rows, crawl=crawl)
    else:
        mp = {"keywords": 0}  # no tracked keywords: nothing to map, and the journey only says "Save keywords first"
    if not mp["keywords"]:
        state["mapping"] = {"done": False, "detail": "Save keywords first.", "metric": "no keywords"}
    elif not mp["crawled"]:
        state["mapping"] = {"done": False, "detail": "Scan the website first, so keywords can be matched to its pages.", "metric": "website not scanned"}
    else:
        state["mapping"] = {"done": mp["unmapped"] == 0 and primaries > 0, "detail": f"{mp['mapped']} of {mp['keywords']} keywords have a page; {len(mp['missing_pages'])} pages and {len(mp['blog_opportunities'])} posts are missing." + ("" if primaries else " Save the mapping to set each page's primary keyword."), "metric": f"{mp['mapped']}/{mp['keywords']} mapped"}
    import re as _re
    legal = _re.compile(r"privacy|terms|refund|return|cookie|disclaimer|policy|legal|sitemap", _re.I)
    top = [p.get("url", "") for p in (crawl.get("pages") or []) if p.get("url", "").rstrip("/").count("/") <= 3 and not legal.search(p.get("url", ""))]
    need = len(top)
    state["pages"] = {"done": need > 0 and plans_done >= need, "detail": (f"{plans_done} of {need} main pages have a finished SEO plan." if need else "Scan the website first, so the main pages are known."), "metric": f"{plans_done}/{need} pages" if need else "not scanned"}
    state["content"] = {"done": arts >= 1, "detail": f"{arts} article{'s' if arts != 1 else ''} written." if arts else "No article yet: write one from your keywords.", "metric": f"{arts} articles"}

    state["indexing"] = {"done": n_idx > 0 and (n_ok > 0 or n_sent > 0), "detail": (f"{n_idx} pages known, {n_ok} indexed in Google, {n_sent} sent to other engines." if n_idx else "Read the sitemap on the Page Indexing page."), "metric": f"{n_ok} indexed" if n_idx else "not read"}
    state["track"] = {"done": fresh > 0, "detail": f"{fresh} keywords checked in the last 14 days." if fresh else "No position check in the last 14 days.", "metric": f"{fresh} checked"}
    state["ai"] = {"done": geo > 0, "detail": f"{geo} AI answers checked." if geo else "No AI search check run yet.", "metric": f"{geo} answers" if geo else "not run"}

    active = [x for x in STEPS if x.get("module") is None or x["module"] in mods]
    steps, done_keys = [], {x["key"] for x in active if state[x["key"]]["done"]}
    by_key = {x["key"]: x for x in STEPS}
    for i, spec in enumerate(active, 1):
        st = state[spec["key"]]
        waiting = [r for r in spec["requires"] if r not in done_keys and any(a["key"] == r for a in active)]
        status = "done" if st["done"] else ("blocked" if waiting else "todo")
        steps.append({"key": spec["key"], "order": i, "title": spec["title"], "why": spec["why"], "link": spec["link"], "status": status, "detail": st["detail"], "metric": st["metric"],
                      "requires": [{"key": r, "title": by_key[r]["title"], "done": r in done_keys} for r in spec["requires"] if r in by_key and any(a["key"] == r for a in active)], "waiting_for": [{"key": r, "title": by_key[r]["title"], "link": by_key[r]["link"]} for r in waiting]})
    RHYTHM = [("audit", "Run the website audit again", 30, newest["audit"], "/website-audit", "website"),
              ("ranks", "Check keyword positions", 7, newest["ranks"], "/rank-tracking/landscape", "keywords"),
              ("competitors", "Refresh competitors", 30, newest["competitors"], "/competitor-finder", "competitors"),
              ("pages", "Review the page SEO plans", 60, newest["pages"], "/page-seo", "pages"),
              ("content", "Publish a new blog post", 14, newest["content"], "/ai-content-generation/blog", "content"),
              ("links", "Check backlinks", 30, newest["links"], "/backlink-checker", "links")]
    now_ = _now()
    rhythm = []
    for key, title, days, q, link, after in RHYTHM:
        if not any(a_["key"] == after for a_ in active):
            continue
        at = q
        if at is not None and not isinstance(at, datetime):  # a plain date
            at = datetime(at.year, at.month, at.day, tzinfo=timezone.utc)
        age = (now_ - (at if at.tzinfo else at.replace(tzinfo=timezone.utc))).days if at else None
        rhythm.append({"key": key, "title": title, "every_days": days, "last_days_ago": age, "due": age is None or age >= days, "link": link, "unlocked": after in done_keys or age is not None})
    STAGES = [("details", "Setting up"), ("website", "Auditing the site"), ("fix", "Fixing problems"), ("competitors", "Researching competitors"), ("indexing", "Getting pages indexed"), ("keywords", "Choosing keywords"), ("mapping", "Mapping keywords to pages"), ("pages", "Optimising the main pages"), ("content", "Growing content"), ("links", "Building authority")]
    first_open = next((s_ for s_ in steps if s_["status"] != "done"), None)
    stage = next((lab for k, lab in STAGES if first_open and first_open["key"] == k), "Keeping up the rhythm" if not first_open else "Growing")
    nxt = next((s for s in steps if s["status"] == "todo"), None) or next((s for s in steps if s["status"] == "blocked"), None)
    return {"steps": steps, "done": len(done_keys), "total": len(steps), "percent": round(len(done_keys) / len(steps) * 100), "next": {"key": nxt["key"], "title": nxt["title"], "link": nxt["link"], "detail": nxt["detail"],
            "blocked_by": nxt["waiting_for"]} if nxt else None, "approvals_waiting": pending, "stage": stage, "rhythm": rhythm}
