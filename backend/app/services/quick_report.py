"""The full report of one website audit, every figure read from what the audit stored (the crawl and the two Lighthouse runs) or from saved domain authority.
Nothing here is estimated: a figure the audit did not measure is None and the report says "not measured"."""
from collections import Counter
from typing import Any
from urllib.parse import urlsplit

from . import audit_overview as ao

PRIORITY = {"error": "High", "warning": "Medium", "notice": "Low"}
# Addresses that are the site's own plumbing, not pages a visitor or Google would open: they never belong in a report.
SYSTEM = ("/_", "/cdn-cgi/", "/wp-json", "/wp-admin", "/xmlrpc", "/.well-known/")


def _system(url: str) -> bool:
    return urlsplit(url or "").path.startswith(SYSTEM)


def _clean(s: Any, limit: int | None = None) -> Any:
    """Text as the report prints it: no non-breaking spaces, and a long explanation cut at a word."""
    if not isinstance(s, str):
        return s
    s = " ".join(s.replace(" ", " ").split())
    return s if limit is None or len(s) <= limit else s[:limit].rsplit(" ", 1)[0].rstrip(".,;:") + "…"


def _pct(k: int, n: int) -> int | None:
    return round(k / n * 100) if n else None


def _mean(xs: list[Any]) -> int | None:
    v = [x for x in xs if x is not None]
    return round(sum(v) / len(v)) if v else None


def _status(value: float | None, good: float, poor: float) -> str | None:
    """Google's Core Web Vitals bands: good up to `good`, poor beyond `poor`, in between needs improvement."""
    if value is None:
        return None
    return "good" if value <= good else "poor" if value > poor else "needs_improvement"


def _seconds(display: Any) -> float | None:
    n = ao._num(display)
    if n is None:
        return None
    return n / 1000 if "ms" in str(display) else n


def _milliseconds(display: Any) -> float | None:
    n = ao._num(display)
    if n is None:
        return None
    return n if "ms" in str(display) else n * 1000


def _device(p: dict[str, Any] | None) -> dict[str, Any] | None:
    if not p:
        return None
    m = p.get("metrics") or {}
    lcp, fcp, si, tbt, cls = _seconds(m.get("lcp")), _seconds(m.get("fcp")), _seconds(m.get("si")), _milliseconds(m.get("tbt")), ao._num(m.get("cls"))
    return {"scores": p.get("scores") or {}, "metrics": m, "field": p.get("field") or {},
            "vitals": [
                {"key": "lcp", "name": "LCP", "label": "Largest Contentful Paint", "value": m.get("lcp"), "target": "2.5 s or less", "status": _status(lcp, 2.5, 4.0)},
                {"key": "tbt", "name": "TBT", "label": "Total Blocking Time (responsiveness)", "value": m.get("tbt"), "target": "200 ms or less", "status": _status(tbt, 200, 600)},
                {"key": "cls", "name": "CLS", "label": "Cumulative Layout Shift", "value": m.get("cls"), "target": "0.1 or less", "status": _status(cls, 0.1, 0.25)},
                {"key": "fcp", "name": "FCP", "label": "First Contentful Paint", "value": m.get("fcp"), "target": "1.8 s or less", "status": _status(fcp, 1.8, 3.0)},
                {"key": "si", "name": "SI", "label": "Speed Index", "value": m.get("si"), "target": "3.4 s or less", "status": _status(si, 3.4, 5.8)},
            ],
            "opportunities": (p.get("opportunities") or [])[:6]}


def _site_facts(crawl: dict[str, Any], all_pages: list[dict[str, Any]]) -> dict[str, Any]:
    """`crawl` holds the pages that exist (they answered); `all_pages` also holds the addresses that answered with an error, for the status counts only."""
    pages = all_pages
    ok = crawl.get("pages") or []
    n = len(ok)
    times = [p["elapsed_ms"] for p in pages if p.get("elapsed_ms")]
    schema = Counter(t for p in pages for t in (p.get("schema_types") or []))
    return {
        "pages": n, "missing": len(pages) - n, "https": bool(crawl.get("https")), "sitemap": bool(crawl.get("sitemap")), "sitemap_pages": crawl.get("sitemap_pages") or 0,
        "robots": bool(crawl.get("robots_txt")), "robots_blocks_all": bool(crawl.get("robots_blocks_all")),
        "status": {"ok": sum(1 for p in pages if 200 <= (p.get("status") or 0) < 300), "redirect": sum(1 for p in pages if 300 <= (p.get("status") or 0) < 400),
                   "client_error": sum(1 for p in pages if 400 <= (p.get("status") or 0) < 500), "server_error": sum(1 for p in pages if (p.get("status") or 0) >= 500)},
        "noindex": sum(1 for p in pages if p.get("noindex")),
        "no_viewport": sum(1 for p in ok if not p.get("has_viewport")),
        "response_ms": round(sum(times) / len(times)) if times else None,
        "slowest_ms": max(times) if times else None,
        "schema_types": [{"type": t, "pages": c} for t, c in schema.most_common(12)],
        "with_schema": sum(1 for p in ok if p.get("schema_types")), "with_canonical": sum(1 for p in ok if p.get("canonical")),
        "with_open_graph": sum(1 for p in ok if p.get("og_title")),
        "images": sum(p.get("images") or 0 for p in ok), "images_missing_alt": sum(p.get("images_missing_alt") or 0 for p in ok),
    }


def _content(crawl: dict[str, Any]) -> dict[str, Any]:
    pages = [p for p in (crawl.get("pages") or []) if (p.get("status") or 0) < 400]
    n = len(pages)
    titles = Counter((p.get("title") or "").strip().lower() for p in pages if p.get("title"))
    metas = Counter((p.get("meta_description") or "").strip().lower() for p in pages if p.get("meta_description"))
    return {
        "pages": n,
        "with_title": _pct(sum(1 for p in pages if p.get("title_length")), n), "with_meta": _pct(sum(1 for p in pages if p.get("meta_description_length")), n),
        "meta_ok": _pct(sum(1 for p in pages if 70 <= (p.get("meta_description_length") or 0) <= 160), n),
        "faq_pages": sum(1 for p in pages if p.get("question_headings")),
        "one_h1": _pct(sum(1 for p in pages if p.get("h1_count") == 1), n), "title_ok": _pct(sum(1 for p in pages if 25 <= (p.get("title_length") or 0) <= 60), n),
        "alt_ok": None if not sum(p.get("images") or 0 for p in pages) else _pct(sum(1 for p in pages if not p.get("images_missing_alt")), n),
        "avg_words": round(sum(p.get("word_count") or 0 for p in pages) / n) if n else None,
        "thin": sum(1 for p in pages if 0 < (p.get("word_count") or 0) < 300),
        "duplicate_titles": sum(c for c in titles.values() if c > 1), "duplicate_meta": sum(c for c in metas.values() if c > 1),
    }


def _linking(crawl: dict[str, Any]) -> dict[str, Any]:
    pages = crawl.get("pages") or []
    start = crawl.get("start_url")
    inbound = [p.get("inbound") or 0 for p in pages if p.get("url") != start]
    depth = [p["depth"] for p in pages if p.get("depth") is not None]
    return {"orphans": sum(1 for i in inbound if i == 0), "avg_inbound": round(sum(inbound) / len(inbound), 1) if inbound else None, "max_depth": max(depth) if depth else None,
            "deep": sum(1 for d in depth if d > 3), "avg_internal_links": round(sum(p.get("internal_out") or 0 for p in pages) / len(pages)) if pages else None}


def _pages_to_fix(crawl: dict[str, Any], issues: list[dict[str, Any]]) -> list[dict[str, Any]]:
    _, improve = ao._views(crawl, issues)
    by = {p.get("url"): p for p in crawl.get("pages") or []}
    return [{"url": r["url"], "title": (by.get(r["url"]) or {}).get("title"), "words": (by.get(r["url"]) or {}).get("word_count"), "issues": r["issues"],
             "items": [x["title"] for x in r["items"][:4]]} for r in improve[:10]]


def _roadmap(top: list[dict[str, Any]], perf: dict[str, Any] | None) -> list[dict[str, Any]]:
    """The fixes in the order to do them: serious problems first, then on-page, then speed, then the rest. Built from the problems found, never from a template."""
    def area(g: dict[str, Any]) -> str:
        return str(g.get("area") or "")
    errors = [g for g in top if g["kind"] == "error"]
    onpage = [g for g in top if g["kind"] != "error" and area(g) in ("On-page", "Images", "Content")]
    rest = [g for g in top if g not in errors and g not in onpage]
    speed = [g for g in rest if area(g) == "Speed"]
    other = [g for g in rest if g not in speed]
    names = [o["title"] for o in ((perf or {}).get("opportunities") or [])]
    plan = [("Week 1", "Fix the serious problems", errors), ("Week 2", "Improve titles, descriptions and content", onpage),
            ("Week 3", "Make pages faster", speed), ("Week 4", "Polish and re-audit", other)]
    out = []
    for week, title, items in plan:
        tasks = [{"title": _clean(g["title"]), "fix": _clean(g.get("fix"), 240), "pages": g["count"], "priority": PRIORITY[g["kind"]]} for g in items[:6]]
        if week == "Week 3" and names:
            tasks += [{"title": n, "fix": None, "pages": None, "priority": "Medium"} for n in names[:3]]
        if week == "Week 4":
            tasks.append({"title": "Run this audit again and compare the scores", "fix": None, "pages": None, "priority": "Low"})
        out.append({"week": week, "title": title, "tasks": tasks})
    return out


def build(db: Any, a: Any, authority: bool = False) -> dict[str, Any]:
    from types import SimpleNamespace
    res = a.result or {}
    full = res.get("crawl") or {}
    everything = [p for p in (full.get("pages") or []) if not _system(p.get("url"))]
    live = [p for p in everything if (p.get("status") or 0) < 400]
    crawl = {**full, "pages": live}  # what the report describes: the pages that exist
    missing = [{"url": p["url"], "found": "linked from the website" if (p.get("inbound") or 0) > 0 else "listed in the sitemap only", "status": p.get("status")} for p in everything if (p.get("status") or 0) >= 400]
    issues_kept = [i for i in (a.issues or []) if not _system(str(i.get("title") or "").split(" ")[0])]
    shown = SimpleNamespace(id=a.id, target=a.target, finished_at=a.finished_at, score=a.score, issues=issues_kept, result={**res, "crawl": {**full, "pages": everything}}, status=a.status, workspace_id=a.workspace_id, kind=a.kind)
    base = ao.detail(db, shown)
    devices = res.get("pagespeed_devices") or ({"mobile": res["pagespeed"]} if res.get("pagespeed") else {})
    mobile, desktop = _device(devices.get("mobile")), _device(devices.get("desktop"))
    primary = mobile or desktop
    facts, content, linking = _site_facts(crawl, everything), _content(crawl), _linking(crawl)
    ps = (primary or {}).get("scores") or {}
    host = (urlsplit(a.target).hostname or "").removeprefix("www.")
    da = None
    if host:
        from . import apify_metrics as am
        try:
            if authority and am.configured():
                got = am.check([host])
                da = (got[0] or {}).get("scores") if got else None
            else:
                da = am.cached([host]).get(host)
        except Exception:  # a data service that is down never stops the report
            da = None
    # Each category is the average of the measures that belong to it, so a site with many open problems cannot score 100 on them.
    notthin = _pct(content["pages"] - content["thin"], content["pages"]) if content["pages"] else None
    onpage = _mean([content["with_title"], content["title_ok"], content["with_meta"], content["meta_ok"], content["one_h1"], content["alt_ok"], notthin])
    technical = _mean([base["crawlability"], base["https"], ps.get("seo"), _pct(facts["with_canonical"], facts["pages"]), _pct(facts["pages"] - facts["no_viewport"], facts["pages"]) if facts["pages"] else None])
    ux = _mean([ps.get("accessibility"), ps.get("best_practices")])
    llms = crawl.get("llms_txt")
    ai_score = _mean([base["ai"], None if llms is None else (100 if llms else 0), _pct(content["faq_pages"], content["pages"]) if content["pages"] else None])
    categories = [
        {"key": "technical", "label": "Technical SEO", "score": technical},
        {"key": "onpage", "label": "On-Page SEO", "score": onpage},
        {"key": "offpage", "label": "Off-Page (authority)", "score": da.get("da") if da else None},
        {"key": "performance", "label": "Performance", "score": ps.get("performance")},
        {"key": "ux", "label": "User Experience", "score": ux},
        {"key": "ai", "label": "AI Search Readiness", "score": ai_score},
        {"key": "markup", "label": "Structured Data", "score": base["markups"] if base["markups"] is not None else (0 if facts["pages"] else None)},
    ]
    checklist, home = None, None
    try:  # every check of the twenty categories, with what failed, what passed and what could not be measured (the SEOmator-style checklist)
        from . import seo_categories
        cat = seo_categories.categorise(crawl, {k: v for k, v in ps.items() if k in ("performance", "accessibility")} or None)
        slim = lambda c: {k: c.get(k) for k in ("id", "name", "status", "label", "failing", "total", "gain", "fix", "why", "target")} | {"pages": (c.get("pages") or [])[:4]}  # noqa: E731
        checklist = {"checks": cat["checks"], "totals": cat["totals"], "pages": cat["pages"],
                     "categories": [{"key": c["key"], "label": c["label"], "score": c["score"], "counts": c["counts"], "not_measured": c["not_measured"],
                                     "problems": [slim(k) for k in sorted((k for k in c["checks"] if k["status"] in ("fail", "warn")), key=lambda k: (k["status"] != "fail", -(k.get("gain") or 0)))],
                                     "passed": [k["name"] for k in c["checks"] if k["status"] == "ok"]} for c in cat["categories"]]}
        first = live[0] if live else None
        if first and first.get("headings"):
            home = {"url": first["url"], "headings": first["headings"], "social_tags": first.get("social_tags") or {}}
    except Exception:  # noqa: BLE001 - the report is still true without the checklist
        checklist = home = None
    return {
        "checklist": checklist, "home": home,
        "id": a.id, "target": a.target, "host": host, "finished_at": base["finished_at"], "crawled": facts["pages"], "missing_pages": missing, "health": base["health"],
        "errors": base["errors"], "warnings": base["warnings"], "previous": base.get("previous"), "trend": base.get("trend") or [],
        "categories": categories,
        "performance": {"primary": "mobile" if mobile else "desktop" if desktop else None, "mobile": mobile, "desktop": desktop, "response_ms": facts["response_ms"], "slowest_ms": facts["slowest_ms"]},
        "technical": {"issues": [{"title": _clean(g["title"]), "pages": g["count"], "priority": PRIORITY[g["kind"]], "kind": g["kind"], "fix": _clean(g.get("fix"), 240), "area": g.get("area")} for g in base["top_issues"]], "facts": facts},
        "onpage": {"content": content, "pages_to_fix": _pages_to_fix(crawl, issues_kept), "linking": linking},
        "offpage": {"authority": da, "domain": host, "linking": linking},
        "ai": {"score": ai_score, "llms_txt": llms, "ai_bots_blocked": crawl.get("ai_bots_blocked") or [], "faq_pages": content["faq_pages"], "schema_types": facts["schema_types"], "with_schema": facts["with_schema"], "pages": facts["pages"],
               "robots": facts["robots"], "robots_blocks_all": facts["robots_blocks_all"], "sitemap": facts["sitemap"], "https": facts["https"], "with_canonical": facts["with_canonical"],
               "content": content},
        "roadmap": _roadmap(base["top_issues"], primary),
        "not_measured": ["Keyword positions and search volume", "Individual backlinks", "Google Business Profile and local rankings"] + ([] if da else ["Domain authority and referring domains"]),
    }
