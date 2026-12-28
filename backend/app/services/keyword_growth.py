"""Keyword improvement: a rule per keyword, from the project's own measured positions (Search Console), never guessed.

Which keywords: a tracked keyword in positions 8-20 (close to page one), or on page one (4-7) but clicked on under 2% of its impressions.
At most MAX_OPEN are worked on at a time. Each one walks a ladder, one rung per 14 days, and only when the last rung did not move it:

  1. text   the page the keyword is mapped to gets the page-text step's attention first, told to use the keyword naturally in its heading and introduction;
  2. links  strong pages of the site that do not yet link to that page: "add a link from A to B with this wording" (a proposal for a person: the site is not edited);
  3. blog   a planned blog topic that covers the keyword moves to the front of the posting calendar.

14 days after a rung: moved up 2 places or more = improving (leave it alone); not = the next rung. Ladder used up without a move = stalled (set aside for 60 days);
a keyword Google does not show at all for 90 days = dropped (out of reach for now). Every action is logged with the position at that moment, so the scorecard can
say what was done and what happened after it. Nothing here is specific to one website.
"""
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

STATE = "keyword_growth"
MAX_OPEN = 3
LADDER = ("text", "links", "blog")
EVAL_DAYS = 14
COOLDOWN_DAYS = 60
UNSEEN_DAYS = 90
OPEN = ("open", "improving")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _dt(s: str) -> datetime:
    return datetime.fromisoformat(s)


def candidates(kws: list[dict[str, Any]]) -> list[tuple[float, dict[str, Any], str]]:
    """Keywords worth working on, best first: (score, keyword row, why). Rows are rank_tracker.overview()["keywords"]."""
    out = []
    for k in kws:
        p = k.get("position")
        if p is None:
            continue
        imp, clicks = k.get("impressions") or 0, k.get("clicks") or 0
        if 8 <= p <= 20 and imp >= 10:
            out.append((imp * 1.5, k, f"position {p:.0f}, {imp} impressions: close to page one"))
        elif 3 < p < 8 and imp >= 50 and clicks / imp < 0.02:
            out.append((float(imp), k, f"position {p:.0f}, {imp} impressions but {clicks / imp * 100:.1f}% clicked"))
    out.sort(key=lambda x: -x[0])
    return out


def _next_rung(it: dict[str, Any]) -> str | None:
    done = {a["kind"] for a in it["actions"]}
    return next((r for r in LADDER if r not in done), None)


def _act(it: dict[str, Any], k: dict[str, Any] | None, now: datetime, do: Callable, events: list[str]) -> bool:
    """Do the next rung that applies; a rung that cannot apply is logged and skipped. False when the ladder is used up."""
    kw = it["keyword"]
    while True:
        rung = _next_rung(it)
        if rung is None:
            return False
        ok, detail = do(rung, k or {"keyword": kw}, it)
        it["actions"].append({"at": now.isoformat(), "kind": rung, "ok": ok, "detail": detail, "pos_at": (k or {}).get("position")})
        if ok:
            events.append(f"{kw}: {detail}")
            return True


def advance(items: dict[str, dict[str, Any]], kws: list[dict[str, Any]], now: datetime, do: Callable) -> list[str]:
    """One run over the stored items (changed in place): evaluate the open ones, open new ones up to MAX_OPEN, act. Returns what happened, in words."""
    by = {k["keyword"]: k for k in kws}
    events: list[str] = []
    for kw, it in items.items():
        if it["status"] not in OPEN:
            continue
        k = by.get(kw)
        p = k.get("position") if k else None
        it["last_position"] = p
        start = it.get("start_position")
        if p is not None and (p <= 3 or (start is not None and start >= 8 and p < 8)):
            it["status"] = "reached"
            events.append(f"{kw}: reached position {p:.0f}")
            continue
        if p is None and now - _dt(it["opened"]) > timedelta(days=UNSEEN_DAYS):
            it.update(status="dropped", until=(now + timedelta(days=COOLDOWN_DAYS)).isoformat())
            events.append(f"{kw}: not shown by Google for {UNSEEN_DAYS} days, set aside")
            continue
        last = it["actions"][-1] if it["actions"] else None
        if last and now - _dt(last["at"]) < timedelta(days=EVAL_DAYS):
            continue  # the last rung is still being measured
        if last and p is not None and last.get("pos_at") is not None and last["pos_at"] - p >= 2:
            it["status"] = "improving"
            continue
        it["status"] = "open"
        if not _act(it, k, now, do, events):
            it.update(status="stalled", until=(now + timedelta(days=COOLDOWN_DAYS)).isoformat())
            events.append(f"{kw}: every step tried and it did not move, set aside for {COOLDOWN_DAYS} days")
    open_n = sum(1 for it in items.values() if it["status"] in OPEN)
    for _score, k, why in candidates(kws):
        if open_n >= MAX_OPEN:
            break
        kw = k["keyword"]
        old = items.get(kw)
        if old and (old["status"] in OPEN or old["status"] == "reached" or (old.get("until") and _dt(old["until"]) > now)):
            continue
        it = {"keyword": kw, "opened": now.isoformat(), "start_position": k["position"], "last_position": k["position"], "status": "open", "why": why, "actions": []}
        items[kw] = it
        open_n += 1
        _act(it, k, now, do, events)
    return events


def focus_routes(b: Any) -> dict[str, str]:
    """For the page-text step: the pages (by address) of keywords being worked on whose text rung was done, with what to tell the writer."""
    from urllib.parse import urlsplit
    out: dict[str, str] = {}
    for it in ((getattr(b, "seo_autopilot", None) or {}).get(STATE) or {}).get("items", {}).values():
        if it["status"] in OPEN and any(a["kind"] == "text" and a.get("ok") for a in it["actions"]) and it.get("url"):
            path = (urlsplit(it["url"]).path or "/").rstrip("/") or "/"
            p = it.get("last_position")
            out[path] = f"The keyword \u201c{it['keyword']}\u201d ranks at position {p:.0f} for this page: use it naturally in the main heading and the first paragraph, once, without stuffing." if p else \
                f"Use the keyword \u201c{it['keyword']}\u201d naturally in the main heading and the first paragraph, once."
    return out


# ---------------------------------------------------------------------------------------------------------------- the rungs, on real data
_GENERIC = {"services", "service", "agency", "company", "best", "near", "online", "digital", "marketing"}


def on_site(b: Any, url: str | None) -> str | None:
    """The address on the project's own website: a keyword may be mapped to a preview or old host, but links and page work belong to the live site."""
    from urllib.parse import urlsplit, urlunsplit
    if not url or not getattr(b, "website", None):
        return url
    site, u = urlsplit(b.website if "://" in b.website else "https://" + b.website), urlsplit(url)
    return urlunsplit((site.scheme or "https", site.netloc, u.path, u.query, ""))


def _link_proposals(db: Any, b: Any, target: str, keyword: str, pages: list[dict[str, Any]]) -> list[dict[str, str]]:
    """Strong pages that do not link to `target` yet (their live HTML is read to check): up to 3, best clicks first."""
    from urllib.parse import urlsplit
    from . import site_changes
    tpath = (urlsplit(target).path or "/").rstrip("/") or "/"
    import re as _re
    words = {w for w in _re.findall(r"[a-z]{4,}", keyword.lower()) if w not in _GENERIC}

    def related(p: dict[str, Any]) -> bool:  # a link must make sense to the reader: the page's address or its best search shares a word with the keyword
        hay = (p.get("path") or "") + " " + (p.get("top_query") or "")
        return bool(words & set(_re.findall(r"[a-z]{4,}", hay.lower())))

    strong = sorted((p for p in pages if p.get("url") and p["url"] != target and (p.get("clicks") or 0) > 0 and (p.get("position") or 99) <= 10 and related(p)), key=lambda p: -(p.get("clicks") or 0))
    out = []
    for p in strong[:6]:
        try:
            live = site_changes.read_live(p["url"])
        except Exception:  # noqa: BLE001
            continue
        html = (live.get("html") or "")
        if live.get("status") != 200 or not html:
            continue
        import re
        if re.search(r"href=[\"'](?:https?://[^\"'/]+)?" + re.escape(tpath) + r"/?[\"'#?]", html):
            continue  # it already links there
        out.append({"from": p["url"], "to": target, "anchor": keyword})
        if len(out) >= 3:
            break
    return out


def _boost_blog(db: Any, b: Any, keyword: str) -> str | None:
    """Move the planned blog topic that covers the keyword to the front of the posting calendar. The topic's title, or None when no unwritten topic covers it."""
    from . import blog_agent
    cp = dict((b.seo_autopilot or {}).get("content_plan") or {})
    topics = list(cp.get("topics") or [])
    left = {blog_agent._norm(t.get("title")) for t in blog_agent._topics_left(db, b)}
    kw = blog_agent._norm(keyword)
    for i, t in enumerate(topics):
        if blog_agent._norm(t.get("title")) not in left:
            continue
        cover = {blog_agent._norm(t.get("keyword"))} | {blog_agent._norm(x) for x in (t.get("secondary") or [])}
        if kw in cover:
            topics.insert(0, topics.pop(i))
            b.seo_autopilot = {**(b.seo_autopilot or {}), "content_plan": {**cp, "topics": topics}}
            return t.get("title")
    return None


def run(db: Any, b: Any, now: datetime | None = None) -> dict[str, Any]:
    """The autopilot step: measure, move each open keyword along its ladder, open new ones. Returns the step result."""
    from . import rank_tracker
    now = now or _now()
    o = rank_tracker.overview(db, b)
    kws, pages = o["keywords"], o["pages"]
    state = dict((b.seo_autopilot or {}).get(STATE) or {})
    items = dict(state.get("items") or {})
    for kw, it in items.items():
        it.setdefault("keyword", kw)

    def do(rung: str, k: dict[str, Any], it: dict[str, Any]) -> tuple[bool, str]:
        url = on_site(b, k.get("url"))
        it["url"] = url or it.get("url")
        if rung == "text":
            if not url:
                return False, "no page is mapped to this keyword yet"
            return True, f"the page text step works on {url} next, using the keyword in its heading and introduction"
        if rung == "links":
            if not url:
                return False, "no page is mapped to this keyword yet"
            props = _link_proposals(db, b, url, k["keyword"], pages)
            if not props:
                return False, "no strong page is left without a link to it"
            it["link_proposals"] = props
            return True, "add a link to it from " + ", ".join(p["from"] for p in props) + f" (wording: \u201c{k['keyword']}\u201d)"
        title = _boost_blog(db, b, k["keyword"])
        return (True, f"the blog topic \u201c{title}\u201d moved to the front of the posting calendar") if title else (False, "no planned blog topic covers this keyword")

    events = advance(items, kws, now, do)
    b.seo_autopilot = {**(b.seo_autopilot or {}), STATE: {"at": now.isoformat(), "items": items}}
    db.add(b)
    db.commit()
    n_open = sum(1 for it in items.values() if it["status"] in OPEN)
    if not kws or not any(k.get("position") is not None for k in kws):
        return {"skipped": "No tracked keyword has a measured position yet (Search Console)."}
    return {"done": len(events), "note": (" ".join(events)[:600] if events else f"{n_open} keyword{'s' if n_open != 1 else ''} being worked on; nothing is due today.")}


def scorecard(db: Any, b: Any) -> list[dict[str, Any]]:
    """One row per tracked keyword: where it is, how far it moved since the last thing done for it, and what was done."""
    from . import rank_tracker
    items = ((b.seo_autopilot or {}).get(STATE) or {}).get("items") or {}
    rows = []
    for k in rank_tracker.overview(db, b)["keywords"]:
        it = items.get(k["keyword"])
        p = k.get("position")
        last = (it["actions"][-1] if it and it["actions"] else None)
        since = round(last["pos_at"] - p, 1) if last and last.get("pos_at") is not None and p is not None else None
        status = it["status"] if it else ("not measured" if p is None else "top 3: leave it" if p <= 3 else "not a target now")
        rows.append({"keyword": k["keyword"], "position": p, "url": k.get("url"), "status": status, "since_last_action": since,
                     "actions": [{"at": a["at"], "kind": a["kind"], "ok": a["ok"], "detail": a["detail"]} for a in (it["actions"] if it else [])][-4:],
                     "links": (it or {}).get("link_proposals") or []})
    order = {"open": 0, "improving": 1, "stalled": 2, "reached": 3}
    rows.sort(key=lambda r: (order.get(r["status"], 9), r["position"] is None, r["position"] or 0))
    return rows[:40]
