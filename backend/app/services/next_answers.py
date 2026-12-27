"""AI answers (AEO), AI search (GEO) and reading (SXO) for a Next.js site: each page gets a short direct answer, the questions people ask about it, FAQPage markup,
a named author and a dated "last updated" line. All of it is written from what the live page really says and the saved business profile, never from invented facts.

How it is stored on the site (nothing in our database):
  src/content/growzen-answers.json        the answers, by page address (the site's own memory of what was written)
  src/components/growzen/PageAnswers.tsx  one small component that shows them and adds the FAQPage markup
  each page.tsx                            one line: <PageAnswers path="/about-us" />, added once
Later runs only change the JSON file."""
from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlparse

import httpx
from bs4 import BeautifulSoup

DATA = "src/content/growzen-answers.json"
COMP = "src/components/growzen/PageAnswers.tsx"
SKIP_ROUTE = re.compile(r"(privacy|terms|cookie|disclaimer|refund|policy|admin|login|thank|404|sitemap|search)", re.I)
DATA_TS = "src/content/growzenAnswers.ts"
COMP_VITE = "src/components/growzen/PageAnswers.tsx"
_ENTRY_T = "type Entry = { contact?: { phone?: string; email?: string }; cta?: { href: string; label: string }; answer?: string; faq?: { q: string; a: string }[]; updated?: string; skipped?: string; at?: string; page_sha?: string; related?: { href: string; label: string }[]; site?: string; pushes?: number; push_at?: string; push_keyword?: string };"

_SYSTEM = (
    "You write the short answer section of one web page so AI assistants and search engines can quote it. You get the page's real text and headings and the business facts. "
    "Reply with JSON only: {\"answer\":\"2 sentences, at most 60 words, saying what this page is about and who it is for\","
    "\"faq\":[{\"q\":\"a question a customer would type\",\"a\":\"answer in 1 to 3 sentences\"}]} with 3 to 5 questions. "
    "Rules: use ONLY facts found in the page text or the business facts. Never add a number, price, year, award, guarantee, ranking or claim that is not there. "
    "If the text does not answer a question, do not ask it. Plain text only: no HTML, markdown, quotes in code, or links. Name the business as in facts.brand. Do not use words like best, leading, #1 or guaranteed."
)


_TEMPLATE = """__IMPORT__

type Entry = { contact?: { phone?: string; email?: string }; cta?: { href: string; label: string }; answer?: string; faq?: { q: string; a: string }[]; updated?: string; related?: { href: string; label: string }[]; site?: string };

/* Written by the SEO autopilot from what the page says. The text lives in __DATAFILE__. */
export default function PageAnswers({ path }: { path: string }) {
  const all = __DATA__ as unknown as Record<string, Entry>;
  const e: Entry | undefined = all[path];
  const faq = (e && e.faq) || [];
  const related = (e && e.related) || [];
  const site = ((all._meta || {}) as Entry).site;
  const segs = path.split("/").filter(Boolean);
  const base = site ? site.replace(/\\/$/, "") : "";
  const crumbs = base && segs.length
    ? [{ name: "Home", url: base + "/" }, ...segs.map((s, i) => ({ name: s.replace(/-/g, " ").replace(/\\b\\w/g, (c) => c.toUpperCase()), url: base + "/" + segs.slice(0, i + 1).join("/") }))]
    : [];
  const hasText = !!(e && (e.answer || faq.length || related.length || e.cta || e.contact));
  if (!hasText && !crumbs.length) return null;
  const esc = (o: unknown) => JSON.stringify(o).replace(/</g, "\\\\u003c");
  const ld = faq.length
    ? esc({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) })
    : null;
  const bc = crumbs.length
    ? esc({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.url })) })
    : null;
  return (
    <>
      {hasText ? (
        <section aria-label="Quick answers" className="mx-auto w-full max-w-4xl px-4 py-10 __TEXT__">
          {e && e.answer ? (
            <p className="text-base leading-relaxed"><strong className="font-semibold __HEAD__">In short: </strong>{e.answer}</p>
          ) : null}
          {faq.length ? (
            <div className="mt-6">
              <h2 className="text-lg font-semibold __HEAD__">Common questions</h2>
              {faq.map((f, i) => (
                <details key={i} className="border-b __LINE__ py-3">
                  <summary className="cursor-pointer"><h3 className="inline text-base font-medium __HEAD__">{f.q}</h3></summary>
                  <p className="mt-2 leading-relaxed">{f.a}</p>
                </details>
              ))}
            </div>
          ) : null}
          {related.length ? (
            <nav aria-label="Related pages" className="mt-6">
              <h2 className="text-lg font-semibold __HEAD__">Related pages</h2>
              <ul className="mt-2 list-disc pl-5">
                {related.map((r, i) => (<li key={i}><a href={r.href} className="underline">{r.label}</a></li>))}
              </ul>
            </nav>
          ) : null}
          {e && e.contact ? <p className="mt-6">Contact us:{e.contact.phone ? <> <a href={"tel:" + e.contact.phone.replace(/[^+\\d]/g, "")} className="underline">{e.contact.phone}</a></> : null}{e.contact.email ? <> <a href={"mailto:" + e.contact.email} className="underline">{e.contact.email}</a></> : null}</p> : null}
          {e && e.cta ? <p className="mt-6"><a href={e.cta.href} className="font-semibold underline __HEAD__">{e.cta.label} &rarr;</a></p> : null}
          {e && e.updated ? <p className="mt-6 text-xs __MUTED__">Last updated <time dateTime={e.updated}>{e.updated}</time></p> : null}
        </section>
      ) : null}
      {ld ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ld }} /> : null}
      {bc ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: bc }} /> : null}
    </>
  );
}
"""


def _component(vite: bool) -> str:
    t = _TEMPLATE
    if vite:
        return (t.replace("__IMPORT__", 'import { answers } from "../../content/growzenAnswers";').replace("__DATAFILE__", "src/content/growzenAnswers.ts").replace("__DATA__", "answers")
                .replace("__TEXT__", "text-gray-700").replace("__HEAD__", "text-gray-900").replace("__LINE__", "border-gray-200").replace("__MUTED__", "text-gray-500"))
    return (t.replace("__IMPORT__", 'import data from "@/content/growzen-answers.json";').replace("__DATAFILE__", "src/content/growzen-answers.json").replace("__DATA__", "data")
            .replace("__TEXT__", "text-slate-700").replace("__HEAD__", "text-slate-900").replace("__LINE__", "border-slate-200").replace("__MUTED__", "text-slate-500"))


COMPONENT = _component(False)
COMPONENT_VITE = _component(True)


def ts_data(data: dict[str, Any]) -> str:
    return (_ENTRY_T + "\n\n/* Written by the SEO autopilot: the answers shown on each page. */\nexport const answers: Record<string, Entry> = "
            + json.dumps(data, indent=2, ensure_ascii=False, sort_keys=True) + ";\n")


def parse_ts(text: str) -> dict[str, Any]:
    m = re.search(r"answers: Record<string, Entry> = (\{[\s\S]*\});\s*$", text or "")
    try:
        return json.loads(m.group(1)) if m else {}
    except ValueError:
        return {}


def vite_routes(paths: list[str], read, root: str) -> list[tuple[str, str]]:
    """(page file, route) for the static routes of a Vite/React app: <Route path="/about" element={<AboutPage />} /> with the component imported from src/pages."""
    import posixpath
    app = next((p for p in paths if p == root + "src/App.tsx" or p == root + "src/App.jsx"), None)
    if not app:
        return []
    t = (read(app) or b"").decode("utf-8", "replace")
    imp = {}
    for m in re.finditer(r"import\s+(\w+)\s+from\s+[\"'](\.[^\"']+)[\"']", t):
        imp[m.group(1)] = m.group(2)
    for m in re.finditer(r"const\s+(\w+)\s*=\s*lazy\(\s*\(\)\s*=>\s*import\(\s*[\"'](\.[^\"']+)[\"']", t):
        imp[m.group(1)] = m.group(2)
    out, seen = [], set()
    for m in re.finditer(r"<Route\s+path=[\"']([^\"']+)[\"']\s+element=\{\s*(?:<[A-Za-z]+[^>]*>\s*)*<(\w+)", t):
        route, comp = m.group(1), m.group(2)
        if ":" in route or "*" in route or comp not in imp or route in seen:
            continue
        stem = posixpath.normpath(posixpath.join(posixpath.dirname(app), imp[comp]))
        f = next((stem + e for e in (".tsx", ".jsx", "/index.tsx", "/index.jsx") if stem + e in paths), None)
        if f:
            seen.add(route)
            out.append((f, "/" + route.strip("/") if route.strip("/") else "/"))
    return out


def _brief(b) -> str:
    """The site's own pattern (call-to-action wording, paragraph length), so the added text sounds like the page."""
    try:
        from . import site_layout
        t = site_layout.style_brief(b)
        return (" Match the site's own style: " + t) if t else ""
    except Exception:  # noqa: BLE001
        return ""


def route_of(path: str) -> str | None:
    """'/about-us' for src/app/(site)/about-us/page.tsx; None for the home page's group handling, dynamic routes and api."""
    m = re.match(r"^(?:.*/)?src/app/(.*)page\.(tsx|jsx)$", path)
    if not m:
        return None
    segs = [s for s in m.group(1).split("/") if s and not (s.startswith("(") and s.endswith(")"))]
    if any(s.startswith("[") or s.startswith("@") or s == "api" for s in segs):
        return None
    return "/" + "/".join(segs) if segs else "/"


def _rel(frm: str, to: str) -> str:
    import posixpath
    r = posixpath.relpath(to.rsplit(".", 1)[0], posixpath.dirname(frm))
    return r if r.startswith(".") else "./" + r


def _sha(s: str) -> str:
    return hashlib.sha1(s.encode("utf-8", "replace")).hexdigest()[:12]


def read_live(url: str) -> dict[str, Any]:
    try:
        r = httpx.get(url, timeout=15, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0 (compatible; PageSEO)"})
    except Exception as exc:  # noqa: BLE001
        return {"error": f"could not be read ({str(exc)[:60]})"}
    if r.status_code != 200:
        return {"error": f"answers {r.status_code}"}
    soup = BeautifulSoup(r.text, "html.parser")
    for t in soup(["script", "style", "noscript", "nav", "footer", "header", "section[aria-label=Quick answers]"]):
        t.decompose()
    for t in soup.select("section[aria-label='Quick answers']"):
        t.decompose()  # what this agent wrote earlier is not part of what the page says
    heads = [h.get_text(" ", strip=True) for h in soup.find_all(["h1", "h2", "h3"])][:25]
    text = " ".join(soup.get_text(" ", strip=True).split())
    return {"headings": heads, "text": text[:4500], "has_faq_markup": "FAQPage" in r.text, "words": len(text.split())}


def _nums(s: str) -> set[str]:
    return {n.rstrip(".,") for n in re.findall(r"\d[\d,\.]*", s)}


def _grounded(out: dict[str, Any], source: str) -> tuple[str, list[dict[str, str]]]:
    """The answer and questions that only use what the page and the profile say (a figure that is not in them removes the line)."""
    src_n = _nums(source)
    low = source.lower()

    def ok(t: str) -> bool:
        if not t or re.search(r"[<>{}`\\]|https?://|\bbest\b|\bleading\b|#1|guarantee", t, re.I):
            return False
        return _nums(t) <= src_n

    ans = " ".join(str(out.get("answer") or "").split())
    ans = ans if ok(ans) and 20 <= len(ans) <= 420 else ""
    faq, seen = [], set()
    for f in out.get("faq") or []:
        q, a = " ".join(str(f.get("q") or "").split()), " ".join(str(f.get("a") or "").split())
        if q.endswith("?") and 8 <= len(q) <= 140 and 15 <= len(a) <= 500 and ok(q) and ok(a) and q.lower() not in seen:
            seen.add(q.lower())
            faq.append({"q": q, "a": a})
    _ = low
    return ans, faq[:5]


def _wire(src: str, route: str, imp: str = 'import PageAnswers from "@/components/growzen/PageAnswers";\n') -> str | None:
    """The page file with <PageAnswers path="…" /> added at the end of its main return, or None when its shape is not recognised."""
    if "PageAnswers" in src:
        return None
    ms = list(re.finditer(r"\n([ \t]*)\);\s*\n\}", src))
    if not ms:
        return None
    m = ms[-1]
    before = src[:m.start()]
    close = re.search(r"\n([ \t]*)(</[A-Za-z.]*>|</>)\s*$", before)
    if not close:
        return None
    ind = close.group(1) + "  "
    el = f'\n{ind}<PageAnswers path="{route}" />'
    out = before[:close.start()] + el + before[close.start():] + src[m.start():]
    m2 = re.match(r'((?:\s*["\']use client["\'];?\s*\n)?)', out)
    head = m2.group(1) if m2 else ""
    return head + imp + out[len(head):]


def push_targets(b: Any, site: str) -> dict[str, str]:
    """{route: keyword}: tracked keywords on pages 2-3 of Google (measured) and the page that ranks for each."""
    from . import site_guard
    out: dict[str, str] = {}
    for it in (((b.seo_autopilot or {}).get("keyword_intel") or {}).get("plan") or {}).get("push") or []:
        url, kw = it.get("url"), (it.get("keyword") or "").strip()
        if url and kw and site_guard.same_host(url, b.website):
            route = "/" + urlparse(url).path.strip("/")
            out.setdefault(route if route != "/" else "/", kw)
    return out


def _words(t: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]{3,}", t.lower()) if w not in ("and", "the", "for", "with", "near", "best", "services", "service", "company")}


def learn_for(db: Any, b: Any, kw: str, limit: int = 6) -> list[str]:
    """Question and guide searches found for the project that are about this keyword (real searches, never made up)."""
    from sqlalchemy import select
    from ..models import KeywordCandidate
    from . import keyword_plan
    ctx = keyword_plan.context(b)
    w = _words(kw)
    rows = []
    for r in db.scalars(select(KeywordCandidate).where(KeywordCandidate.business_id == b.id, KeywordCandidate.dismissed.is_(False))):
        k = " ".join(r.keyword.lower().split())
        if w & _words(k) and "learn" in keyword_plan.tags_of(k, ctx, r.intent, None):
            rows.append((r.volume or 0, k))
    return [k for _, k in sorted(rows, reverse=True)[:limit]]


def related_for(db: Any, b: Any, route: str, kw: str, limit: int = 4) -> list[dict[str, str]]:
    """Other pages of the site about the same subject: pages whose own plan title or keyword shares a word with this keyword. Links use the page's real title."""
    from sqlalchemy import select
    from ..models import PagePlan
    from . import site_guard
    w, out = _words(kw), []
    for p in db.scalars(select(PagePlan).where(PagePlan.business_id == b.id)):
        if not site_guard.same_host(p.url, b.website) or (p.plan or {}).get("new_page"):
            continue
        r = "/" + urlparse(p.url).path.strip("/")
        title = ((p.plan or {}).get("h1") or (p.plan or {}).get("title") or "").strip()
        prim = (p.plan or {}).get("primary")
        prim = prim if isinstance(prim, str) else (prim or {}).get("keyword", "")
        if r == route or r == "/" or not title or not (w & _words(f"{prim} {title}")):
            continue
        out.append({"href": r, "label": title.split("|")[0].strip()[:70]})
    return out[:limit]


def review(db: Any, b: Any, ctx: dict[str, Any], say, nroot: str, limit_pages: int = 3, vite: bool = False) -> tuple[dict[str, str], list[dict[str, str]], list[str]]:
    from sqlalchemy import select
    from . import agent_profile, ai, content_audit, site_guard
    from ..models import Keyword
    rd = lambda p: (lambda r: r.decode("utf-8", "replace") if isinstance(r, bytes) else (r or ""))(ctx["read"](p))  # noqa: E731
    paths = ctx["paths"]
    notes: list[str] = []
    if not ai.is_configured():
        return {}, [], ["AI is not set up."]
    if vite:
        data = parse_ts(rd(nroot + DATA_TS))
    else:
        try:
            data = json.loads(rd(nroot + DATA) or "{}")
        except ValueError:
            data = {}
    site = (b.website or "").rstrip("/")
    todo: list[tuple[str, str]] = []
    cands = [(p, route_of(p)) for p in sorted(paths, key=lambda x: (x.count("/"), x)) if p.startswith(nroot)] if not vite else vite_routes(paths, ctx["read"], nroot)
    for p, r in cands:
        if r is None or SKIP_ROUTE.search(r) or r in data or (vite and r == "/"):  # (the home page has its own block from the code step)
            continue
        todo.append((p, r))
    try:  # the pages the gap report found thin or without sub-headings come first
        from . import site_gaps
        pri = site_gaps.priority(b)
        from . import site_layout
        lay_miss = site_layout.missing(b)
        todo.sort(key=lambda t: -(pri.get(t[1].rstrip("/") or "/", 0) + (1 if "faq" in lay_miss.get(t[1].rstrip("/") or "/", []) else 0)))
    except Exception:  # noqa: BLE001 -- the order only; the step still runs
        pass
    if not todo:
        try:  # nothing left to answer: the run goes on only when a page still lacks the site's call to action
            from . import site_layout
            more = bool(site_layout.cta_target(b)) and any("cta" in v for v in site_layout.missing(b).values())
        except Exception:  # noqa: BLE001
            more = False
        if not more:
            return {}, [], ["every page already has its answers"]
    kws = [k.keyword for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id).order_by(Keyword.volume.desc().nullslast()).limit(15))]
    facts = content_audit._facts(b)
    files: dict[str, str] = {}
    added: list[str] = []
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    done_pages = 0
    with agent_profile.active(b):
        for path, route in todo:
            if done_pages >= limit_pages:
                break
            src = rd(path)
            wired = _wire(src, route, f'import PageAnswers from "{_rel(path, nroot + COMP_VITE)}";\n') if vite else _wire(src, route)
            if wired is None:
                notes.append(f"{route}: " + ("the page template already has its own questions" if re.search(r"faq", src, re.I) else "page file not recognised") + ", left alone")
                continue
            live = read_live(site + route if route != "/" else site + "/")
            if live.get("error"):
                notes.append(f"{route}: {live['error']}; the site could not be reached, so the rest waits for the next run")
                break  # a site that cannot be read now is retried later, never remembered as "skipped"
            if live.get("words", 0) < 120:
                data[route] = {"skipped": "very little text on the page", "at": now}
                notes.append(f"{route}: very little text")
                continue
            payload = {"facts": facts, "page": route, "headings": live["headings"], "text": live["text"], "keywords": kws}
            try:
                out = ai.complete_json(_SYSTEM + _brief(b), json.dumps(payload, ensure_ascii=False), max_tokens=1500)
            except Exception as exc:  # noqa: BLE001
                notes.append(f"{route}: {str(exc)[:80]}")
                continue
            source = live["text"] + " " + json.dumps(facts, ensure_ascii=False) + " " + " ".join(live["headings"])
            ans, faq = _grounded(out, source)
            if live.get("has_faq_markup"):
                faq = []  # the page already marks up its questions: nothing is added twice
            if not ans and not faq:
                data[route] = {"skipped": "nothing safe to add (every line used a fact the page does not state)", "at": now}
                continue
            data[route] = {"answer": ans, "faq": faq, "updated": now, "page_sha": _sha(live["text"])}
            files[path] = wired
            added.append(route)
            done_pages += 1
    # pages already carrying answers whose keyword sits on pages 2-3 of Google: the answers are rewritten to cover the questions people ask about that keyword, and link to related pages
    refreshed: list[str] = []
    gap = timedelta(days=14)
    for route, kw in push_targets(b, site).items():
        e = data.get(route)
        if len(refreshed) >= 2 or not e or not (e.get("answer") or e.get("faq")) or e.get("pushes", 0) >= 3:
            continue
        try:
            if e.get("push_at") and datetime.now(timezone.utc) - datetime.fromisoformat(e["push_at"]) < gap:
                continue
        except ValueError:
            pass
        live = read_live(site + route if route != "/" else site + "/")
        if live.get("error") or live.get("words", 0) < 120:
            continue
        qs = learn_for(db, b, kw)
        rel = related_for(db, b, route, kw)
        with agent_profile.active(b):
            try:
                out = ai.complete_json(_SYSTEM + " This page ranks on page 2 of Google for the focus keyword: write the answer so it speaks to that search, and cover as many of must_cover as the page text supports (skip the rest).",
                                       json.dumps({"facts": facts, "page": route, "focus": kw, "must_cover": qs, "headings": live["headings"], "text": live["text"], "keywords": kws}, ensure_ascii=False), max_tokens=1500)
            except Exception as exc:  # noqa: BLE001
                notes.append(f"{route}: {str(exc)[:80]}")
                continue
        ans, faq = _grounded(out, live["text"] + " " + json.dumps(facts, ensure_ascii=False) + " " + " ".join(live["headings"]))
        if live.get("has_faq_markup"):
            faq = []
        if not ans and not faq and not rel:
            continue
        data[route] = {**e, "answer": ans or e.get("answer", ""), "faq": faq or e.get("faq", []), "related": rel, "updated": now, "pushes": e.get("pushes", 0) + 1,
                       "push_at": datetime.now(timezone.utc).isoformat(), "push_keyword": kw}
        refreshed.append(route)
    ctas: list[str] = []  # a call to action on the pages that lack one although most pages have one: the site's own wording, linking to its own contact page
    try:
        from . import site_layout
        tgt, miss = site_layout.cta_target(b), site_layout.missing(b)
        if tgt:
            for route, e in sorted(data.items()):
                if len(ctas) >= 10:
                    break
                if route.startswith("_") or not isinstance(e, dict) or e.get("cta") or not (e.get("answer") or e.get("faq")):
                    continue  # only pages that carry the component
                if "cta" in miss.get(route.rstrip("/") or "/", []) and route.rstrip("/") != tgt["path"].rstrip("/"):
                    e["cta"] = {"href": tgt["path"], "label": tgt["label"]}
                    ctas.append(route)
    except Exception:  # noqa: BLE001 -- the extra block never stops the answers
        ctas = []
    links: list[str] = []  # pages with hardly any links to other pages get related pages; pages with no phone or e-mail get the profile's (only what the profile has)
    contacts: list[str] = []
    try:
        from . import site_gaps
        codes = site_gaps.codes_for(b)
        for route, e in sorted(data.items()):
            if route.startswith("_") or not isinstance(e, dict) or not (e.get("answer") or e.get("faq")):
                continue
            c = codes.get(route.rstrip("/") or "/", set())
            if "no_internal_links" in c and not e.get("related") and len(links) < 10:
                rel = related_for(db, b, route, route.strip("/").replace("-", " ").replace("/", " "))
                if rel:
                    e["related"] = rel
                    links.append(route)
            if "no_contact" in c and not e.get("contact") and len(contacts) < 10 and (facts.get("phone") or facts.get("email")):
                e["contact"] = {k: facts[k] for k in ("phone", "email") if facts.get(k)}
                contacts.append(route)
    except Exception:  # noqa: BLE001 -- the extra blocks never stop the answers
        links, contacts = [], []
    ctas_all = ctas + links + contacts
    if site and "_meta" not in data:
        data["_meta"] = {"site": site}
    if not added and not refreshed and not ctas_all and not any(v.get("skipped") for v in data.values()):
        return {}, [], notes
    if vite:
        if (added or refreshed or ctas_all) and rd(nroot + COMP_VITE) != COMPONENT_VITE:
            files[nroot + COMP_VITE] = COMPONENT_VITE
        files[nroot + DATA_TS] = ts_data(data)
    else:
        if (added or refreshed or ctas_all) and rd(nroot + COMP) != COMPONENT:
            files[nroot + COMP] = COMPONENT
        files[nroot + DATA] = json.dumps(data, indent=2, ensure_ascii=False, sort_keys=True) + "\n"
    if not added and not refreshed and not ctas_all:
        return files, [], notes  # only the memory of skipped pages changed
    done = []
    if added:
        done.append({"code": "ai:answers", "label": f"Add a direct answer and questions (with FAQPage markup) to {len(added)} page{'s' if len(added) != 1 else ''}: " + ", ".join(added)})
    if refreshed:
        done.append({"code": "ai:push", "label": f"Rewrite the answers and add related links on {len(refreshed)} page-2 page{'s' if len(refreshed) != 1 else ''}: " + ", ".join(refreshed)})
    if ctas:
        done.append({"code": "ai:cta", "label": f"Add the site's own call to action (\"{tgt['label']}\" to {tgt['path']}) to {len(ctas)} page{'s' if len(ctas) != 1 else ''} that lack the block most pages have: " + ", ".join(ctas)})
    if links:
        done.append({"code": "ai:related", "label": f"Add links to related pages (from the page plans) to {len(links)} page{'s' if len(links) != 1 else ''} with hardly any: " + ", ".join(links)})
    if contacts:
        done.append({"code": "ai:contact", "label": f"Add the phone and e-mail from the profile to {len(contacts)} page{'s' if len(contacts) != 1 else ''} that show none: " + ", ".join(contacts)})
    _ = (urlparse, site_guard)
    return files, done, notes
