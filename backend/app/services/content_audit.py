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
_SKIP_PATH = re.compile(r"(admin|checkout|login|cart|node_modules|\.test\.|/ui/|/auth/|SeoContent|CategoryLinks|SEO\.tsx|Skeleton)", re.I)
_PAGE_PATH = re.compile(r"(^|/)src/(pages|components/(home|layout))/.+\.(tsx|jsx)$")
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

    for m in re.finditer(r">([^<>{}\n][^<>{}]*?)<", text):
        add(m.group(1))
    for m in re.finditer(r"""(["'`])((?:(?!\1)[^\n\\]){12,})\1""", text):
        if " " in m.group(2):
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


def valid_edit(file_text: str, old: str, new: str, facts_text: str) -> str | None:
    """None when the edit is safe to apply, else the reason it is refused."""
    if not old or not new or old == new:
        return "no change"
    if file_text.count(old) != 1:
        return "the old text is not in the file exactly once"
    if re.search(r"[<>{}`\\]|\$\{", new) and not re.search(r"[<>{}`\\]|\$\{", old):
        return "markup or code in the new text"
    if len(new) > len(old) * 1.7 + 40:
        return "too much longer"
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
    "Do not add any new number, price, policy or promise. (6) Headings and introductions should say what is offered and where "
    "(use the city/area) and use a tracked keyword naturally, never twice in a sentence, never stuffed. Keep the tone and rough length. "
    "(7) Plain text only: no HTML, no markdown, no braces. Leave a sentence alone when it is already fine: 0 to 8 edits per file."
)


def review(db: Any, b: Any, ctx: dict[str, Any], say, limit_files: int = 5) -> tuple[dict[str, str], list[dict[str, str]], list[str]]:
    """The edits for up to `limit_files` files that changed (or were never read) since the last pass."""
    from . import ai, agent_profile
    from ..models import Keyword
    from sqlalchemy import select
    paths = ctx["paths"]
    rd = lambda p: (lambda r: r.decode("utf-8", "replace") if isinstance(r, bytes) else (r or ""))(ctx["read"](p))  # noqa: E731
    app = next((p for p in paths if re.search(r"(^|/)src/App\.(tsx|jsx)$", p)), None)
    if not app:
        return {}, [], ["Site text: no App file found"]
    root = app.rsplit("/src/", 1)[0] + "/src/" if "/src/" in app else "src/"
    state_path = root + STATE
    try:
        state = json.loads(rd(state_path) or "{}")
    except ValueError:
        state = {}
    cand = [p for p in paths if _PAGE_PATH.search(p) and not _SKIP_PATH.search(p)]
    todo = []
    for p in cand:
        t = rd(p)
        if state.get(p) == sha(t) or len(prose(t)) < 2:
            continue
        todo.append((p, t))
    if not todo:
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
    facts_text = json.dumps(facts, ensure_ascii=False) + " " + " ".join(x["keyword"] for x in top)
    files: dict[str, str] = {}
    notes: list[str] = []
    applied = 0
    say(f"Reading the text of {min(len(todo), limit_files)} page file{'s' if min(len(todo), limit_files) != 1 else ''}")
    with agent_profile.active(b):
        for path, text in todo[:limit_files]:
            sentences = prose(text)[:70]
            try:
                r = ai.complete_json(_SYSTEM, json.dumps({"facts": facts, "keywords": top, "file": path.rsplit("/", 1)[-1], "sentences": sentences}, ensure_ascii=False), max_tokens=2200)
            except Exception as exc:  # noqa: BLE001
                notes.append(f"Site text {path.rsplit('/', 1)[-1]}: {str(exc)[:80]}")
                continue
            new_text, n = text, 0
            for e in (r.get("edits") or [])[:8]:
                old, new = str(e.get("old", "")).strip(), str(e.get("new", "")).strip()
                if old not in sentences:
                    continue
                why = valid_edit(new_text, old, new, facts_text)
                if why:
                    notes.append(f"{path.rsplit('/', 1)[-1]}: skipped one edit ({why})")
                    continue
                new_text = new_text.replace(old, new, 1)
                n += 1
            if n:
                files[path] = new_text
                applied += n
            state[path] = sha(new_text)
    if not files and not todo:
        return {}, [], notes
    files[state_path] = json.dumps(state, indent=2, sort_keys=True) + "\n"
    done = [{"code": "content:copy", "label": f"Correct and sharpen {applied} line{'s' if applied != 1 else ''} of the site text in {len(files) - 1} file{'s' if len(files) - 1 != 1 else ''}"}] if applied else []
    return (files if applied or len(files) else {}), done, notes
