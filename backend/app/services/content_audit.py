"""Read the text a website already shows, find what is wrong or weak in it, and fix it in the site's own source files.

Works on the React sites the platform onboards (the same file access fix_agent uses). For each page or section file:

  1. every sentence a visitor can read is pulled out of the code (JSX text and prose string literals);
  2. the same business facts the platform holds (name, address, phone, hours, services) and the tracked keywords go to the AI together
     with that text, and it proposes edits: the business name spelled one way, address and contact details as on the profile, claims
     nobody can check taken out, another company's name removed, headings and introductions that say what is offered and where,
     with the tracked keywords used naturally;
  3. every proposed edit is checked here before it is applied (the old text must be in the file exactly once, no markup or code in the
     new text, no number or quoted claim that is not in the old text or the profile, a sane length), so the AI cannot break a page
     or invent a fact;
  4. the files are rewritten once and the result is remembered (src/growzen-copy.json), so an unchanged file is not rewritten again.

Nothing here is specific to one website.
"""
import hashlib
import json
import re
from typing import Any

STATE = "growzen-copy.json"
AGENT_NOTE = "Written by the SEO agent"
_SKIP_PATH = re.compile(r"(admin|checkout|login|cart|node_modules|\.test\.|/ui/|/auth/|SeoContent|CategoryLinks|SEO\.tsx|Skeleton|privacy|terms|disclaimer|legal|cookie|refund|policy)", re.I)
# page titles, descriptions and structured data belong to the page plans, never to this step
_META_LINE = re.compile(r"^\s*(?:export\s+const\s+metadata\b|title|description|metaTitle|metaDescription|ogTitle|ogDescription|keywords|alternates|serviceType|name)\s*[:=]|serviceJsonLd\(|application/ld\+json|\"@type\"", re.I)
_LEGAL = re.compile(r"\b(Act,?\s+(?:19|20)\d\d|Digital Personal Data|DPDP|GDPR|privacy|disclaimer|compliance|cookie|liability|grievance|terms (?:of|and))\b", re.I)
_JOIN = ("in", "at", "for", "and", "near", "of", "from")


def _words(s: str) -> list[str]:
    return [w for w in re.findall(r"[a-z]+(?:-[a-z]+)*", s.lower())]


def places_of(b: Any) -> set[str]:
    """The place names of THIS business (city, area, service areas, target areas), lower case, whole and in parts ("pimpri-chinchwad" and "pimpri")."""
    raw = [getattr(b, "city", None), getattr(b, "area", None), getattr(b, "service_area", None)]
    raw += list(getattr(b, "target_areas", None) or [])
    raw += [p.get("name") for p in (getattr(b, "service_area_places", None) or []) if isinstance(p, dict)]
    out: set[str] = set()
    for r in raw:
        for chunk in re.split(r"[,;/|]", str(r or "")):
            for w in _words(chunk):
                out.add(w)
                out.update(x for x in w.split("-") if len(x) >= 4)
    return out


def _place_count(s: str, places: set[str] | None) -> int:
    return sum(1 for w in _words(s) if places and w in places)


def _only_adds_place(old: str, new: str, places: set[str] | None) -> bool:
    """True when the new text is the old text plus place names and little joining words."""
    ow = _words(old)
    pl = places or set()
    nw = [w for w in _words(new) if w not in pl and w not in _JOIN]
    ow = [w for w in ow if w not in pl and w not in _JOIN]
    return nw == ow and _place_count(new, pl) > _place_count(old, pl)
_PAGE_PATH = re.compile(r"(^|/)src/(pages|components/(home|layout))/.+\.(tsx|jsx)$")
# a Next.js site (App Router): the route pages, and the section components they are built from
_NEXT_PATH = re.compile(r"(^|/)src/(app/.+/page|components/(home|sections|layout|pages)/.+)\.(tsx|jsx)$|(^|/)src/app/page\.(tsx|jsx)$")
_CODEY = re.compile(r"[;{}=]|^(\.{0,2}/|https?:|#|@)|\b(className|useState|import|return|const|function)\b")


def sha(t: str) -> str:
    return hashlib.sha1(t.encode("utf-8")).hexdigest()[:16]


_UTIL_WORDS = {"flex", "grid", "block", "hidden", "relative", "absolute", "fixed", "sticky", "container", "transition", "group", "peer", "uppercase", "italic", "truncate", "shadow", "border", "rounded", "underline"}


def _utility(s: str) -> bool:
    """A string of CSS utility classes ("relative flex items-center"), not words for a visitor."""
    w = s.split()
    if not w or re.search(r"[A-Z.,!?;]", s):
        return False
    hits = sum(1 for x in w if "-" in x or ":" in x or "[" in x or x in _UTIL_WORDS)
    return hits >= max(1, len(w) // 2)


def prose(text: str) -> list[str]:
    """The sentences and headings in a component that a visitor reads: JSX text nodes and string literals that look like prose."""
    out: list[str] = []
    seen: set[str] = set()

    def add(s: str) -> None:
        s = re.sub(r"\s+", " ", s).strip()
        if len(s) < 6 or s in seen or not re.search(r"[A-Za-z]{3}", s):
            return
        if _utility(s) or _CODEY.search(s) or re.search(r"\b(px|py|mt|mb|flex|grid|text|bg|border|rounded|hover|group|container)-", s):
            return
        seen.add(s)
        out.append(s)

    text = "\n".join("" if _META_LINE.search(ln) else ln for ln in text.split("\n"))
    for m in re.finditer(r">([^<>{}\n][^<>{}]*?)<", text):
        if not _LEGAL.search(m.group(1)):
            add(m.group(1))
    for m in re.finditer(r"""(["'`])((?:(?!\1)[^\n\\]){12,})\1""", text):
        if " " in m.group(2) and not _LEGAL.search(m.group(2)):
            add(m.group(2))
    return out


def _facts(b: Any) -> dict[str, Any]:
    from .articles import brand_of
    hours = b.hours or {}
    return {
        "brand": brand_of(b), "full_name": b.name, "category": b.primary_category,
        "address": ", ".join(x for x in (b.address, b.area, b.city) if x), "phone": b.phone, "email": getattr(b, "email", None),
        "services": [s.get("name") for s in (b.services or []) if isinstance(s, dict) and s.get("name")][:25],
        "description": (b.description or "")[:600], "hours": hours if len(json.dumps(hours)) < 700 else "set on Google",
    }


def _numbers(s: str) -> set[str]:
    return set(re.findall(r"\d[\d,\.]*\s?(?:k\+?|\+|%)?", s.lower()))


def valid_edit(file_text: str, old: str, new: str, facts_text: str, places: set[str] | None = None) -> str | None:
    """None when the edit is safe to apply, else the reason it is refused."""
    if not old or not new or old == new:
        return "no change"
    if file_text.count(old) != 1:
        return "the old text is not in the file exactly once"
    if re.search(r"[<>{}`\\]|\$\{", new) and not re.search(r"[<>{}`\\]|\$\{", old):
        return "markup or code in the new text"
    if len(new) > len(old) * 1.7 + 40:
        return "too much longer"
    pos = file_text.index(old)
    line = file_text[file_text.rfind("\n", 0, pos) + 1:(file_text.find("\n", pos) if file_text.find("\n", pos) >= 0 else len(file_text))]
    if _META_LINE.search(line):
        return "page titles and descriptions belong to the page plans"
    if _LEGAL.search(old):
        return "legal text is never edited"
    if _only_adds_place(old, new, places):
        return "it only adds a place name"
    extra = {n.strip() for n in _numbers(new) - _numbers(old) if re.search(r"\d", n)}
    ft = facts_text.lower()
    extra = {n for n in extra if n.rstrip("+k%, .") not in ft}
    if extra:
        return f"a figure that is not in the old text or the profile ({', '.join(sorted(extra))[:40]})"
    # a quote that would end the string literal the text sits in
    i = file_text.index(old)
    before = file_text[max(0, i - 1):i]
    if before in ("'", '"', "`") and before in new:
        return "a quote mark that would end the text early"
    return None


_SYSTEM = (
    "You edit the visible text of a business website so it is accurate, consistent and relevant to what people search for on Google. "
    "You receive the business facts, the tracked search keywords and the sentences of one page or section. "
    "Reply with JSON only: {\"edits\":[{\"old\":\"exact existing text\",\"new\":\"replacement\",\"why\":\"short reason\"}]}. "
    "Rules: (1) 'old' must be copied exactly from the sentences given. (2) Spell the business name one way, as in facts.brand. "
    "(3) Where text gives the address, phone or email, make it match the facts; fix spelling mistakes. "
    "(4) If text names a different company, replace that name with the business name. "
    "(5) Never keep a figure, award, guarantee, policy, follower count or customer count that is not in the facts: reword the sentence without it. "
    "Do not add any new number, price, policy or promise. (6) Headings and introductions should say what is offered and use a tracked keyword naturally, never twice in a sentence, never stuffed. "
    "Do NOT add a city or area name to a sentence that has none. Never edit page titles, meta descriptions, structured data, legal or compliance statements, buttons or small labels. Keep the tone and rough length. Follow the 'focus' given for the file. "
    "(7) Plain text only: no HTML, no markdown, no braces. Leave a sentence alone when it is already fine: 0 to 8 edits per file."
)


def route_of(path: str) -> str | None:
    """The address a Next.js route file serves (src/app/(site)/about-us/page.tsx -> /about-us); None for a section component."""
    m = re.search(r"(?:^|/)src/app/(.*?)/?page\.(?:tsx|jsx)$", path)
    if not m:
        v = re.search(r"(?:^|/)src/pages/(.+)\.(?:tsx|jsx)$", path)  # a Vite/React site: one file per page, named after its address
        if not v:
            return None
        segs = [re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "-", s).lower() for s in v.group(1).split("/")]
        if segs[-1] in ("home", "index", "landing", "homepage"):
            segs = segs[:-1]
        return "/" + "/".join(segs) if all(re.fullmatch(r"[a-z0-9-]+", s) for s in segs) else None
    parts = [s for s in m.group(1).split("/") if s and not (s.startswith("(") and s.endswith(")"))]
    return "/" + "/".join(parts)


def page_score(rows: list[Any]) -> tuple[float, str, str]:
    """How much a page's text is worth working on, from its Search Console days (position, clicks, impressions): (score, reason, focus for the writer).
    Score 0 = leave it (already top 3, or no data to judge by)."""
    imp = sum(r.impressions or 0 for r in rows)
    if not rows or imp < 20:
        return 0.0, "no search data yet", ""
    clicks = sum(r.clicks or 0 for r in rows)
    pos = sum((r.position or 0) * (r.impressions or 0) for r in rows) / imp
    ctr = clicks / imp
    if pos and pos <= 3:
        return 0.0, f"already in the top 3 (position {pos:.1f})", ""
    if 8 <= pos <= 20:
        return imp * 1.5, f"position {pos:.1f} with {imp} impressions: close to page one", "This page ranks just off page one: make the heading and introduction answer what the searcher wants, clearly and early."
    if ctr < 0.02:
        return float(imp), f"{imp} impressions but {ctr * 100:.1f}% clicked", "This page is seen but rarely clicked: make the main heading and first lines clearer and more specific about what the visitor gets."
    return imp * 0.3, f"position {pos:.1f}, {ctr * 100:.1f}% clicked", "Only fix real mistakes on this page; it already does reasonably."


def rank_by_search_data(db: Any, b: Any, todo: list[tuple[str, str]], notes: list[str], days: int = 28, focus: dict[str, str] | None = None) -> list[tuple[str, str]]:
    from .keyword_growth import focus_routes
    kwf = focus_routes(b)  # pages of keywords the keyword-improvement step is working on: they go first, with the keyword to use
    """Order the files by what Search Console says about their page, and drop pages that are already in the top 3.
    A page file with no data keeps its turn after the pages that have data; section files (no address of their own) go last."""
    from datetime import date, timedelta
    from sqlalchemy import select
    from ..models import PageRankLog
    since = date.today() - timedelta(days=days)
    rows = db.scalars(select(PageRankLog).where(PageRankLog.business_id == b.id, PageRankLog.day >= since)).all()
    by: dict[str, list[Any]] = {}
    for r in rows:
        by.setdefault(("/" + r.url.split("://", 1)[-1].split("/", 1)[-1]).rstrip("/") or "/", []).append(r)
    if not by and not kwf:
        return todo
    scored = []
    for p, t in todo:
        route = route_of(p)
        if route is None:
            scored.append((-1.0, p, t))
            continue
        s, why, hint = page_score(by.get(route.rstrip("/") or "/", []))
        if why.startswith("already in the top 3") and (route.rstrip("/") or "/") not in kwf:
            continue
        kh = kwf.get(route.rstrip("/") or "/")
        if kh:
            s, hint = s + 1e6, (hint + " " + kh).strip()
        if focus is not None and hint:
            focus[p] = hint
        scored.append((s, p, t))
        notes.append(f"{p.rsplit('/', 1)[-1]} {route}: {why}")
    scored.sort(key=lambda x: -x[0])
    return [(p, t) for _, p, t in scored]


def review(db: Any, b: Any, ctx: dict[str, Any], say, limit_files: int = 3) -> tuple[dict[str, str], list[dict[str, str]], list[str]]:
    """The edits for up to `limit_files` files that changed (or were never read) since the last pass."""
    from . import ai, agent_profile
    from ..models import Keyword
    from sqlalchemy import select
    paths = ctx["paths"]
    rd = lambda p: (lambda r: r.decode("utf-8", "replace") if isinstance(r, bytes) else (r or ""))(ctx["read"](p))  # noqa: E731
    app = next((p for p in paths if re.search(r"(^|/)src/App\.(tsx|jsx)$", p)), None)
    nxt = next((p for p in paths if re.search(r"(^|/)src/app/(\(\w+\)/)?(layout|page)\.(tsx|jsx)$", p)), None) if not app else None
    if not app and not nxt:
        return {}, [], ["Site text: no App file (Vite/React) or src/app folder (Next.js) found"]
    anchor = app or nxt
    root = anchor.rsplit("/src/", 1)[0] + "/src/" if "/src/" in anchor else "src/"
    state_path = root + STATE
    try:
        state = json.loads(rd(state_path) or "{}")
    except ValueError:
        state = {}
    cand = [p for p in paths if (_NEXT_PATH if nxt else _PAGE_PATH).search(p) and not _SKIP_PATH.search(p)]
    todo = []
    for p in cand:
        t = rd(p)
        if state.get(p) == sha(t) or len(prose(t)) < 2:
            continue
        todo.append((p, t))
    focus: dict[str, str] = {}
    todo = rank_by_search_data(db, b, todo, [], focus=focus)
    faq_files = sorted({f for fs_ in own_faq_files(ctx).values() for f in fs_ if faq_array(rd(f)) and state.get("faq::" + f) != sha(rd(f))})
    if not todo and not faq_files:
        return {}, [], ["Site text: every page file is already reviewed"]
    kws = db.scalars(select(Keyword).where(Keyword.business_id == b.id)).all()
    seen, top = set(), []
    for k in sorted(kws, key=lambda k: -(k.volume or 0)):
        if k.keyword not in seen and (k.volume or 0) > 0:
            seen.add(k.keyword)
            top.append({"keyword": k.keyword, "volume": k.volume, "intent": k.intent})
        if len(top) >= 25:
            break
    facts = _facts(b)
    places = places_of(b)
    facts_text = json.dumps(facts, ensure_ascii=False) + " " + " ".join(x["keyword"] for x in top)
    files: dict[str, str] = {}
    notes: list[str] = []
    applied = 0
    faq_added = 0
    say(f"Reading the text of {min(len(todo), limit_files)} page file{'s' if min(len(todo), limit_files) != 1 else ''}")
    with agent_profile.active(b):
        for path, text in todo[:limit_files]:
            sentences = prose(text)[:70]
            try:
                r = ai.complete_json(_SYSTEM, json.dumps({"facts": facts, "keywords": top, "file": path.rsplit("/", 1)[-1], "focus": focus.get(path, "Fix real mistakes only."), "sentences": sentences}, ensure_ascii=False), max_tokens=2200)
            except Exception as exc:  # noqa: BLE001
                notes.append(f"Site text {path.rsplit('/', 1)[-1]}: {str(exc)[:80]}")
                continue
            new_text, n = text, 0
            for e in (r.get("edits") or [])[:8]:
                old, new = str(e.get("old", "")).strip(), str(e.get("new", "")).strip()
                if old not in sentences:
                    continue
                why = valid_edit(new_text, old, new, facts_text, places)
                if why:
                    notes.append(f"{path.rsplit('/', 1)[-1]}: skipped one edit ({why})")
                    continue
                if _place_count(new, places) > _place_count(old, places) and _place_count(new_text, places) > _place_count(text, places):
                    notes.append(f"{path.rsplit('/', 1)[-1]}: skipped one edit (one new place mention per file is the limit)")
                    continue
                new_text = new_text.replace(old, new, 1)
                n += 1
            if n:
                files[path] = new_text
                applied += n
            state[path] = sha(new_text)
    # the questions section a page already has gets the new questions; no second section is made
    if faq_files:
        say("Adding questions to the FAQ section the site already has")
        with agent_profile.active(b):
            for path in faq_files:
                cur_text = files.get(path) or rd(path)
                try:
                    new_text, k = add_to_faq(db, b, ctx, path, cur_text, top, facts, facts_text)
                except Exception as exc:  # noqa: BLE001
                    notes.append(f"FAQ {path.rsplit('/', 1)[-1]}: {str(exc)[:80]}")
                    continue
                if k:
                    files[path] = new_text
                    applied += k
                    faq_added += k
                state["faq::" + path] = sha(files.get(path) or cur_text)
    if not files and not todo and not faq_files:
        return {}, [], notes
    files[state_path] = json.dumps(state, indent=2, sort_keys=True) + "\n"
    label = f"Correct and sharpen {applied - faq_added} line{'s' if applied - faq_added != 1 else ''} of the site text in {len(files) - 1} file{'s' if len(files) - 1 != 1 else ''}"
    if faq_added:
        label += f", and add {faq_added} question{'s' if faq_added != 1 else ''} to the FAQ section the site already has"
    done = [{"code": "content:copy", "label": label}] if applied else []
    return (files if applied or len(files) else {}), done, notes


# ── pages that already have a questions section: its content is updated, no second one is added ──────────────

def _strip_comments(t: str) -> str:
    t = re.sub(r"/\*[\s\S]*?\*/", "", t)
    return re.sub(r"(^|[^:\"'`])//[^\n]*", r"\1", t)


def has_faq(text: str) -> bool:
    """The component shows a questions-and-answers section of its own (a heading, an accordion or a list of questions with answers)."""
    t = _strip_comments(text)
    if AGENT_NOTE in text:
        return False  # the block the agent wrote itself is not "the page's own"
    if re.search(r"frequently\s+asked", t, re.I):
        return True
    return bool(re.search(r"\b(question|q)\s*:\s*[\"'`]", t) and re.search(r"\b(answer|a)\s*:\s*[\"'`]", t))


def _resolve(paths: list[str], base: str, rel: str) -> str | None:
    import posixpath
    stem = posixpath.normpath(posixpath.join(posixpath.dirname(base), rel))
    for ext in (".tsx", ".jsx", "/index.tsx", "/index.jsx"):
        if stem + ext in paths:
            return stem + ext
    return None


def own_faq_files(ctx: dict[str, Any]) -> dict[str, list[str]]:
    """Route path -> the files of that page (the page and the components it imports) that already show a questions section.
    Only static routes ("/" or "/about"), because the agent's page text is keyed by address."""
    paths = ctx.get("paths") or []
    rd = lambda p: (lambda r: r.decode("utf-8", "replace") if isinstance(r, bytes) else (r or ""))(ctx["read"](p))  # noqa: E731
    app = next((p for p in paths if re.search(r"(^|/)src/App\.(tsx|jsx)$", p)), None)
    if not app:
        return {}
    t = rd(app)
    imports = {}
    for m in re.finditer(r"import\s+(\w+)\s+from\s+[\"'](\.[^\"']+)[\"']", t):
        imports[m.group(1)] = m.group(2)
    for m in re.finditer(r"const\s+(\w+)\s*=\s*lazy\(\s*\(\)\s*=>\s*import\(\s*[\"'](\.[^\"']+)[\"']", t):
        imports[m.group(1)] = m.group(2)
    out: dict[str, list[str]] = {}
    for m in re.finditer(r"<Route\s+path=[\"']([^\"']+)[\"']\s+element=\{\s*(?:<[A-Za-z]+[^>]*>\s*)*<(\w+)", t):
        route, comp = m.group(1), m.group(2)
        if ":" in route or "*" in route or re.search(r"admin|checkout|login|cart", route):
            continue
        f = _resolve(paths, app, imports.get(comp, "")) if comp in imports else None
        if not f:
            continue
        body = rd(f)
        group = [f] + [x for x in (_resolve(paths, f, r) for r in re.findall(r"import\s+\w+\s+from\s+[\"'](\.[^\"']+)[\"']", body)) if x]
        hit = [g for g in dict.fromkeys(group) if has_faq(rd(g)) and not re.search(r"SeoContent|Footer|Header|SEO\.tsx", g)]
        if hit:
            out["/" + route.strip("/") if route.strip("/") else "/"] = hit
    return out


def _array_span(text: str, start: int) -> int:
    """Index of the ']' that closes the array whose '[' is at `start`, skipping strings and nested brackets."""
    depth, i, n = 0, start, len(text)
    while i < n:
        ch = text[i]
        if ch in "\"'`":
            q = ch
            i += 1
            while i < n and text[i] != q:
                i += 2 if text[i] == "\\" else 1
        elif ch in "[{(":
            depth += 1
        elif ch in "]})":
            depth -= 1
            if depth == 0:
                return i
        i += 1
    return -1


_FAQ_ARRAY = re.compile(r"(?:const|let|var)\s+\w*(?:faq|question)\w*\s*(?::[^=\n]+)?=\s*\[", re.I)


def faq_array(text: str) -> tuple[int, int, str, str] | None:
    """(position of the closing ']', position of the opening '[', question key, answer key) of the questions list in a component."""
    for m in _FAQ_ARRAY.finditer(text):
        a = m.end() - 1
        e = _array_span(text, a)
        if e < 0:
            continue
        body = text[a:e]
        keys = re.search(r"\b(question|q)\s*:\s*[\"'`][\s\S]*?\b(answer|a)\s*:", body)
        if keys:
            return e, a, keys.group(1), keys.group(2)
    return None


def _similar(a: str, b: str) -> bool:
    wa, wb = set(re.findall(r"[a-z]{3,}", a.lower())), set(re.findall(r"[a-z]{3,}", b.lower()))
    return bool(wa and wb) and len(wa & wb) / min(len(wa), len(wb)) >= 0.7


_FAQ_SYSTEM = (
    "You add questions and answers to the FAQ section a business website already has. You receive the business facts, the tracked search "
    "keywords for the site and the questions already in the section. Reply with JSON only: {\"faqs\":[{\"q\":\"...\",\"a\":\"...\"}]} with 0 to 3 items. "
    "Each question is something a real customer in that city would ask, and uses one tracked keyword naturally (with the city or area when it fits). "
    "Each answer is 30 to 60 words, plain and specific, using ONLY the facts given: never a price, deposit, delivery, timing, policy, guarantee, "
    "discount or number that is not in the facts; if the facts do not answer it, invite the customer to contact the business instead. "
    "Do not repeat a question already in the section. No HTML, no markdown."
)


def add_to_faq(db: Any, b: Any, ctx: dict[str, Any], path: str, text: str, top: list[dict], facts: dict, facts_text: str) -> tuple[str, int]:
    """New questions appended to the questions list already in `path`, in the same shape. Returns the new text and how many were added."""
    from . import ai
    pos = faq_array(text)
    if not pos:
        return text, 0
    end, start, qk, ak = pos
    body = text[start:end]
    existing = [m.group(1) for m in re.finditer(r"\b" + qk + r"\s*:\s*[\"'`]([^\"'`]+)[\"'`]", body)]
    r = ai.complete_json(_FAQ_SYSTEM, json.dumps({"facts": facts, "keywords": top, "existing_questions": existing}, ensure_ascii=False), max_tokens=900)
    add = []
    for f in (r.get("faqs") or [])[:3]:
        q, a = str(f.get("q", "")).strip(), str(f.get("a", "")).strip()
        if not q.endswith("?") or len(a) < 40 or re.search(r"[<>{}`]", q + a) or any(_similar(q, e) for e in existing):
            continue
        if valid_edit("x" * 5 + "OLD" + "x" * 5, "OLD", a, facts_text) is not None and re.search(r"\d", a):
            continue  # a figure that is not in the profile
        add.append((q, a))
    if not add:
        return text, 0
    indent = re.search(r"\n([ \t]*)\{", body)
    ind = indent.group(1) if indent else "  "
    items = ",\n".join(f"{ind}{{ {qk}: {json.dumps(q, ensure_ascii=False)}, {ak}: {json.dumps(a, ensure_ascii=False)} }}" for q, a in add)
    tail = body.rstrip()
    sep = "" if tail.endswith(",") or tail.endswith("[") else ","
    new_body = tail + sep + "\n" + items + ("\n" if text[end - 1:end] == "\n" or body.endswith("\n") else "")
    return text[:start] + new_body + text[end:], len(add)


# ── every kind of section: what a page already has is updated, nothing is added twice ────────────────────────

_NOT_INTRO = re.compile(r"faq|testimonial|stories|review|blog|footer|header|contact|gallery|hero|seocontent|categorylinks|breadcrumb|modal|drawer", re.I)
_INTRO_NAME = re.compile(r"about|intro|story|welcome|overview|legacy|philosophy|whoweare", re.I)
_CATS_NAME = re.compile(r"categor|collections?\b|shopby|browse", re.I)


def _long_sentences(text: str) -> int:
    t = _strip_comments(text)
    n = 0
    for s in prose(t):
        if len(s.split()) >= 18 and re.search(r"[.!?]$|[a-z]\s[a-z]", s):
            n += 1
    return n


def has_intro(path: str, text: str) -> bool:
    """The component is a section of ordinary text about the business or the page (an about section, a story, a long description)."""
    name = path.rsplit("/", 1)[-1]
    if AGENT_NOTE in text or _NOT_INTRO.search(name):
        return False
    return bool(_INTRO_NAME.search(name)) or _long_sentences(text) >= 2


def has_categories(path: str, text: str) -> bool:
    """The component lists the site's categories with links to them."""
    name = path.rsplit("/", 1)[-1]
    if AGENT_NOTE in text or re.search(r"footer|header|menu|nav", name, re.I):
        return False
    t = _strip_comments(text)
    return bool(_CATS_NAME.search(name)) and bool(re.search(r"(?:to|href)=[\"'{`][^\"'`}]*(?:/rent/|/category|/categories|/collection|/products)", t))


def own_sections(ctx: dict[str, Any]) -> dict[str, dict[str, list[str]]]:
    """Route -> {"faq": [files], "intro": [files], "categories": [files]}: the sections each page already shows, in its own files.
    The agent updates those and adds a section of its own only for a kind the page does not have."""
    paths = ctx.get("paths") or []
    rd = lambda p: (lambda r: r.decode("utf-8", "replace") if isinstance(r, bytes) else (r or ""))(ctx["read"](p))  # noqa: E731
    app = next((p for p in paths if re.search(r"(^|/)src/App\.(tsx|jsx)$", p)), None)
    if not app:
        return {}
    t = rd(app)
    imports = {}
    for m in re.finditer(r"import\s+(\w+)\s+from\s+[\"'](\.[^\"']+)[\"']", t):
        imports[m.group(1)] = m.group(2)
    for m in re.finditer(r"const\s+(\w+)\s*=\s*lazy\(\s*\(\)\s*=>\s*import\(\s*[\"'](\.[^\"']+)[\"']", t):
        imports[m.group(1)] = m.group(2)
    out: dict[str, dict[str, list[str]]] = {}
    for m in re.finditer(r"<Route\s+path=[\"']([^\"']+)[\"']\s+element=\{\s*(?:<[A-Za-z]+[^>]*>\s*)*<(\w+)", t):
        route, comp = m.group(1), m.group(2)
        if ":" in route or "*" in route or re.search(r"admin|checkout|login|cart", route):
            continue
        f = _resolve(paths, app, imports.get(comp, "")) if comp in imports else None
        if not f:
            continue
        body = rd(f)
        group = [f] + [x for x in (_resolve(paths, f, r) for r in re.findall(r"import\s+\w+\s+from\s+[\"'](\.[^\"']+)[\"']", body)) if x]
        kinds: dict[str, list[str]] = {}
        for g in dict.fromkeys(group):
            if re.search(r"SeoContent|CategoryLinks|Footer|Header|SEO\.tsx", g):
                continue
            tx = rd(g)
            if has_faq(tx):
                kinds.setdefault("faq", []).append(g)
            if has_intro(g, tx):
                kinds.setdefault("intro", []).append(g)
            if has_categories(g, tx):
                kinds.setdefault("categories", []).append(g)
        if kinds:
            key = "/" + route.strip("/") if route.strip("/") else "/"
            out[key] = kinds
    return out
