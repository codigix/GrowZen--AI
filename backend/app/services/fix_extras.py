"""More code-level fixes for the audit problems that had no fixer: the agent card (AI readiness), source maps, layout shift, the author in the page head, and a locator
for console errors. Each edit is mechanical and idempotent (skipped when already in the code) and uses only facts the project holds: nothing is invented.

Every function takes the fix agent's `ctx` and a `cur(path)` that answers the text a file will have after the edits already made in this run, and returns
{path: new text} (empty when there is nothing to do) or raises Skip-style notes through the returned notes list.
"""
from __future__ import annotations

import json
import re
from typing import Any, Callable

NEXT_CFG = re.compile(r"^(?:(.+)/)?next\.config\.(js|mjs|ts|cjs)$")
VITE_CFG = re.compile(r"(^|/)vite\.config\.(ts|js|mjs|mts)$")
CSS_MARK = "/* growzen: reserve picture space */"
CSS_RULE = CSS_MARK + "\nimg[width][height], video[width][height] { height: auto; }\n"


def _slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:48] or "service"


def agent_card(b: Any, public: str, paths: list[str]) -> dict[str, str]:
    """/.well-known/agent-card.json: what the business is and does, from the project's own profile. Nothing is added that the profile does not say."""
    target = public + ".well-known/agent-card.json"
    if target in paths or public + ".well-known/mcp.json" in paths or not (b.website and b.name):
        return {}
    skills = []
    for s in (b.services or [])[:12]:
        name = str(s.get("name") if isinstance(s, dict) else s or "").strip()
        if not name:
            continue
        desc = (s.get("description") if isinstance(s, dict) else None) or f"{name} from {b.name}."
        skills.append({"id": _slug(name), "name": name, "description": str(desc)[:240], "tags": []})
    card = {"name": b.name, "description": (b.description or f"{b.name}: {b.website}")[:400], "url": b.website.rstrip("/"), "version": "1.0.0",
            "provider": {"organization": b.name, "url": b.website.rstrip("/")}, "capabilities": {"streaming": False}, "defaultInputModes": ["text/plain"],
            "defaultOutputModes": ["text/plain"], "skills": skills}
    return {target: json.dumps(card, ensure_ascii=False, indent=2) + "\n"}


def agents_md(b: Any, public: str, paths: list[str]) -> dict[str, str]:
    """/AGENTS.md: a short guide for AI agents, written only from what the project's profile says (name, what it does, services, where it is, how to reach it). Nothing is invented."""
    target = public + "AGENTS.md"
    if target in paths or public.rstrip("/") + "/agents.md" in paths or not (b.website and b.name):
        return {}
    site = b.website.rstrip("/")
    lines = [f"# {b.name}", "", (b.description or "").strip() or f"{b.name}: {site}", "", "## Where to read", f"- Website: {site}", f"- Sitemap: {site}/sitemap.xml"]
    if (public + "llms.txt") in paths:
        lines.append(f"- Summary for AI assistants: {site}/llms.txt")
    svc = [str(s.get("name") if isinstance(s, dict) else s or "").strip() for s in (b.services or [])[:12]]
    if any(svc):
        lines += ["", "## What we offer"] + [f"- {n}" for n in svc if n]
    place = ", ".join(x for x in (getattr(b, "address", None), getattr(b, "city", None)) if x)
    contact = [f"- {k}: {v}" for k, v in (("Address", place), ("Phone", getattr(b, "phone", None)), ("Email", getattr(b, "email", None))) if v]
    if contact:
        lines += ["", "## Contact"] + contact
    lines += ["", "## Notes for agents", "- Quote the pages above; do not state prices, hours or availability that are not written on them.", "- For anything an agent cannot answer from the site, point the person to the contact details."]
    return {target: "\n".join(lines) + "\n"}


def source_maps(paths: list[str], cur: Callable[[str], str]) -> tuple[dict[str, str], str | None]:
    """Build-config switch so the browser bundle ships source maps (Next.js: productionBrowserSourceMaps, Vite: build.sourcemap). Returns the edit and a note when it could not be done."""
    for p in paths:
        if "node_modules" in p:
            continue
        if NEXT_CFG.match(p):
            t = cur(p)
            if "productionBrowserSourceMaps" in t:
                return {}, None
            n, k = re.subn(r"(const\s+nextConfig\s*(?::\s*[\w.]+)?\s*=\s*\{|module\.exports\s*=\s*\{|export\s+default\s*\{)", r"\1\n  productionBrowserSourceMaps: true,", t, count=1)
            return ({p: n}, None) if k else ({}, f"Source maps: could not find the config object in {p}")
        if VITE_CFG.search(p):
            t = cur(p)
            if re.search(r"\bsourcemap\s*:", t):
                return {}, None
            n, k = re.subn(r"(\bbuild\s*:\s*\{)", r"\1\n    sourcemap: true,", t, count=1)
            if not k:
                n, k = re.subn(r"(defineConfig\(\s*\{)", r"\1\n  build: { sourcemap: true },", t, count=1)
            return ({p: n}, None) if k else ({}, f"Source maps: could not find the config object in {p}")
    return {}, None


def layout_shift(paths: list[str], cur: Callable[[str], str]) -> dict[str, str]:
    """Pictures that have width and height attributes keep their shape while loading (height:auto lets the browser use the attributes' ratio); Google Fonts load with font-display: swap."""
    out: dict[str, str] = {}
    css = next((p for p in ("src/app/globals.css", "app/globals.css", "src/app/(site)/globals.css", "src/index.css", "src/styles/globals.css", "styles/globals.css", "src/main.css") if p in paths), None) \
        or next((p for p in paths if re.search(r"(^|/)(globals|index)\.css$", p) and "node_modules" not in p and "dist/" not in p), None)
    if css:
        t = cur(css)
        if CSS_MARK not in t:
            out[css] = t.rstrip("\n") + "\n\n" + CSS_RULE
    for p in paths:
        if re.search(r"(^|/)index\.html$", p) and "node_modules" not in p and "dist/" not in p and "public/" not in p:
            t = cur(p)
            n = re.sub(r'(href="https://fonts\.googleapis\.com/css[^"]*?)"', lambda m: m.group(1) + '"' if "display=" in m.group(1) else m.group(1) + ("&" if "?" in m.group(1) else "?") + 'display=swap"', t)
            if n != t:
                out[p] = n
    return out


def author_meta(b: Any, paths: list[str], cur: Callable[[str], str]) -> dict[str, str]:
    """Next.js root layout: name the author and creator in the page head metadata (the business, as the project knows it)."""
    lay = next((p for p in ("src/app/layout.tsx", "app/layout.tsx", "src/app/layout.jsx", "app/layout.jsx", "src/app/layout.js", "app/layout.js") if p in paths), None)
    if not lay or not b.name:
        return {}
    t = cur(lay)
    if re.search(r"\bauthors\s*:", t):
        return {}
    name = json.dumps(b.name, ensure_ascii=False)
    n, k = re.subn(r"(export\s+const\s+metadata\s*(?::\s*\w+)?\s*=\s*\{)", r"\1\n  authors: [{ name: %s }],\n  creator: %s," % (name, name), t, count=1)
    return {lay: n} if k else {}


def console_pointers(lines: list[str], paths: list[str], read: Callable[[str], bytes | None], host: str) -> list[str]:
    """For each failing address the audit lists, say which source file mentions it, so the broken reference can be removed or fixed. Not an edit: a missing file needs a real file or a removed reference."""
    notes: list[str] = []
    src = [p for p in paths if re.search(r"(^|/)(src|app|public)/.+\.(tsx|jsx|ts|js|html|css)$|(^|/)index\.html$", p) and "node_modules" not in p][:400]
    texts: dict[str, str] = {}
    for line in lines[:6]:
        m = re.search(r"(https?://[^\s)]+|/[\w./%-]{3,})", line)
        if not m:
            continue
        ref = m.group(1)
        path = re.sub(r"^https?://[^/]+", "", ref).split("?")[0]
        if ref.startswith("http") and host not in ref or len(path) < 4:
            continue
        for p in src:
            if p not in texts:
                texts[p] = (read(p) or b"").decode("utf-8", "replace")
            if path in texts[p]:
                notes.append(f"Console error: {path} is requested by {p} but answers an error. Add the file or remove the reference.")
                break
    return notes


# ── indexing and mobile ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1">'
PAGE_FILES = re.compile(r"\.(html?|php|ejs|hbs|njk)$", re.I)
SKIP_DIRS = ("node_modules/", "dist/", "build/", ".next/", "vendor/", "out/", "coverage/")
# pages that are kept out of search on purpose: never touched, whatever the audit says
KEEP_OUT = re.compile(r"/(admin|login|logout|signin|sign-in|signup|sign-up|register|account|my-account|dashboard|cart|checkout|thank|thanks|success|search|preview|draft|staging|test|wp-admin|wp-login|api|private|tag|tags|author|feed|print|unsubscribe|reset|password)(/|-|$)|/page/\d+|[?&]", re.I)
CATEGORY = re.compile(r"^/(category|categories|product-category|collections?)/", re.I)


def viewport(paths: list[str], cur: Callable[[str], str]) -> dict[str, str]:
    """Every page template (html, php, ejs...) that has a <head> and no viewport tag gets the standard one, so phones show the page at its real width."""
    out: dict[str, str] = {}
    for p in paths:
        if not PAGE_FILES.search(p) or any(d in p for d in SKIP_DIRS):
            continue
        t = cur(p)
        if not re.search(r"<head\b", t, re.I) or re.search(r"""name\s*=\s*["']viewport["']""", t, re.I):
            continue
        n, k = re.subn(r"(<head\b[^>]*>)", r"\1\n    " + VIEWPORT, t, count=1, flags=re.I)
        if k:
            out[p] = n
    return out


_SCRIPT = re.compile(r"<script\b([^>]*)>(.*?)</script>", re.I | re.S)


def defer_scripts(paths: list[str], cur: Callable[[str], str]) -> tuple[dict[str, str], int]:
    """Scripts in the <head> that stop the page from showing until they have loaded get `defer` (they still run in the same order, after the page is read). Only done on a page where that
    cannot change what runs first: it has no inline script that could depend on them (data blocks such as JSON-LD are fine), and the script is a plain external one (not async, not a
    module, not already deferred). Returns the edits and the number of scripts changed."""
    out: dict[str, str] = {}
    total = 0
    for p in paths:
        if not PAGE_FILES.search(p) or any(d in p for d in SKIP_DIRS):
            continue
        t = cur(p)
        h = re.search(r"<head\b[^>]*>(.*?)</head>", t, re.I | re.S)
        if not h or "<?php" in t or "{{" in t or "{%" in t:  # a template language: the page is built by code, so it is not touched
            continue
        tags = list(_SCRIPT.finditer(t))
        if any(not re.search(r"\bsrc\s*=", m.group(1)) and m.group(2).strip() and not re.search(r"type\s*=\s*[\"']application/(ld\+)?json", m.group(1), re.I) for m in tags):
            continue  # an inline script may use the files above it: leave this page alone
        new, n = t, 0
        for m in tags:
            if not (h.start(1) <= m.start() < h.end(1)):
                continue
            a = m.group(1)
            if not re.search(r"\bsrc\s*=", a) or re.search(r"\b(async|defer)\b|type\s*=\s*[\"']module", a, re.I) or re.search(r"type\s*=\s*[\"'](?!text/javascript)", a, re.I):
                continue
            new = new.replace(m.group(0), f"<script{a.rstrip()} defer>{m.group(2)}</script>", 1)
            n += 1
        if n:
            out[p], total = new, total + n
    return out, total


def robots_open(paths: list[str], cur: Callable[[str], str]) -> tuple[dict[str, str], str | None]:
    """robots.txt (or Next's robots.ts) that blocks every crawler: the block on User-agent: * is lifted ("Disallow: /" becomes an empty Disallow). Other groups and specific paths stay as they are."""
    out: dict[str, str] = {}
    note = None
    for p in paths:
        if any(d in p for d in SKIP_DIRS):
            continue
        if re.search(r"(^|/)robots\.txt$", p):
            lines, star, changed = cur(p).splitlines(), False, False
            for i, ln in enumerate(lines):
                s = ln.strip()
                if re.match(r"(?i)user-agent\s*:", s):
                    star = s.split(":", 1)[1].strip() == "*" if not (i and re.match(r"(?i)user-agent\s*:", lines[i - 1].strip())) else (star or s.split(":", 1)[1].strip() == "*")
                elif star and re.match(r"(?i)disallow\s*:\s*/\s*(#.*)?$", s):
                    lines[i] = "Disallow:"
                    changed = True
            if changed:
                out[p] = "\n".join(lines) + "\n"
        elif re.search(r"(^|/)app/robots\.(ts|js)$", p):
            t = cur(p)
            n = re.sub(r"""(disallow\s*:\s*)(["'])/\2""", r"\1''", t)
            if n != t:
                out[p] = n
            elif re.search(r"""disallow\s*:\s*[\[\w]""", t) and re.search(r"""["']/["']""", t):
                note = f"robots: {p} blocks the whole site in a form that needs a person to read (an array or a condition)."
    return out, note


def route_files(path: str, paths: list[str]) -> list[str]:
    """The source files that make one address: a Next.js page file (route groups like (site) are skipped over), or the matching html file."""
    seg = path.strip("/")
    found = [p for p in paths if re.match(r"^(?:src/)?app/(?:\([^/]+\)/)*" + re.escape(seg) + r"/?page\.(tsx|jsx|js|ts)$" if seg else r"^(?:src/)?app/(?:\([^/]+\)/)*page\.(tsx|jsx|js|ts)$", p)]
    found += [p for p in paths if p in (f"{seg}.html", f"{seg}/index.html", f"public/{seg}.html", f"public/{seg}/index.html") and not any(d in p for d in SKIP_DIRS)]
    return found


def _robots_object(t: str) -> str:
    def obj(m: re.Match) -> str:
        return re.sub(r"(follow\s*:\s*)false", r"\1true", re.sub(r"(index\s*:\s*)false", r"\1true", m.group(0)))
    t = re.sub(r"robots\s*:\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}", obj, t)
    t = re.sub(r"""(robots\s*:\s*)(["'])[^"']*noindex[^"']*\2""", r'\1"index, follow"', t)
    return re.sub(r"""[ \t]*<meta\s+name=["']robots["']\s+content=["'][^"']*noindex[^"']*["']\s*/?>[ \t]*\n?""", "", t, flags=re.I)


def noindex_pages(noindex_paths: list[str], planned: set[str], paths: list[str], cur: Callable[[str], str]) -> tuple[dict[str, str], list[str]]:
    """Take noindex off the public pages the project plans to rank. A page is changed only when it is one of the project's planned pages and its address is not a login, admin,
    cart, search, tag, author, paged or category address (those may be hidden on purpose). Everything else is listed for a person, with the file that sets it."""
    out: dict[str, str] = {}
    notes: list[str] = []
    for path in dict.fromkeys(noindex_paths):
        wanted = path in planned or path.rstrip("/") in planned or path.rstrip("/") + "/" in planned or path == "/"
        if KEEP_OUT.search(path) or CATEGORY.match(path) or not wanted:
            notes.append(f"noindex: {path} is left as it is (it looks hidden on purpose, or it is not one of the pages planned to rank). Remove it by hand if it should rank.")
            continue
        files = route_files(path, paths)
        if not files:
            notes.append(f"noindex: {path} is set outside a page file (a shared component, a header or a plugin). Remove it where it is set.")
            continue
        for f in files:
            t = out.get(f) or cur(f)
            n = _robots_object(t)
            if n != t:
                out[f] = n
            else:
                notes.append(f"noindex: {path}: {f} has no noindex of its own, so it comes from a shared setting.")
    return out, notes[:8]


# ── redirects ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
# A page whose address stopped working (usually an article that moved from /slug to /blog/slug) loses every link that points to it. The fix gives the OLD address a
# permanent (301) redirect to the page's live address. It never changes the address of a page that works, and it only pairs addresses with an exact last-segment match.

MARK = "growzen: redirects"


def match_redirects(broken: list[str], live: set[str]) -> tuple[dict[str, str], list[str]]:
    """{old address: live address} for each broken address that has exactly one live page with the same last segment; the rest are returned unmatched (never guessed)."""
    by_last: dict[str, list[str]] = {}
    for u in live:
        seg = u.rstrip("/").rsplit("/", 1)[-1].lower()
        if seg and u.rstrip("/") != "":
            by_last.setdefault(seg, []).append(u.rstrip("/") or "/")
    pairs: dict[str, str] = {}
    left: list[str] = []
    for old in dict.fromkeys(broken):
        o = old.rstrip("/")
        seg = o.rsplit("/", 1)[-1].lower()
        cand = [c for c in by_last.get(seg, []) if c.lower() != o.lower()]
        if o and len(set(cand)) == 1 and o.lower() not in {x.rstrip("/").lower() for x in live}:
            pairs[o] = cand[0]
        else:
            left.append(old)
    return pairs, left


def redirect_edits(pairs: dict[str, str], paths: list[str], cur: Callable[[str], str]) -> tuple[dict[str, str], str | None]:
    """Write the redirects the way the site's host reads them: next.config (Next.js), vercel.json, a Netlify _redirects file, .htaccess, or a prepared nginx file. Nothing is written when
    every pair is already there. Returns the edit and a note when the site type could not be handled."""
    if not pairs:
        return {}, None
    nxt = next((p for p in paths if NEXT_CFG.match(p) and "node_modules" not in p), None)
    if nxt:
        t = cur(nxt)
        todo = {a: c for a, c in pairs.items() if f'"{a}"' not in t and f"'{a}'" not in t}
        if not todo:
            return {}, None
        items = "".join(f'      {{ source: {json.dumps(a)}, destination: {json.dumps(c)}, permanent: true }},\n' for a, c in todo.items())
        if "async redirects()" in t:
            n, k = re.subn(r"(async\s+redirects\s*\(\s*\)\s*\{\s*return\s*\[)", r"\1\n" + items.replace("\\", "\\\\"), t, count=1)
        else:
            block = f"\n  // {MARK}\n  async redirects() {{\n    return [\n{items}    ];\n  }},"
            n, k = re.subn(r"(const\s+nextConfig\s*(?::\s*[\w.]+)?\s*=\s*\{|module\.exports\s*=\s*\{|export\s+default\s*\{)", lambda m: m.group(1) + block, t, count=1)
        return ({nxt: n}, None) if k else ({}, f"Redirects: could not find the config object in {nxt}.")
    vj = next((p for p in paths if p == "vercel.json"), None)
    if vj:
        try:
            data = json.loads(cur(vj) or "{}")
        except ValueError:
            return {}, "Redirects: vercel.json could not be read."
        have = {r.get("source") for r in data.get("redirects", [])}
        new = [{"source": a, "destination": c, "permanent": True} for a, c in pairs.items() if a not in have]
        if not new:
            return {}, None
        data["redirects"] = [*data.get("redirects", []), *new]
        return {vj: json.dumps(data, indent=2) + "\n"}, None
    nl = next((p for p in paths if p.endswith("_redirects") and "node_modules" not in p), None) or ("public/_redirects" if "netlify.toml" in paths else None)
    if nl:
        t = cur(nl) if nl in paths else ""
        add = [f"{a} {c} 301" for a, c in pairs.items() if not re.search(r"^" + re.escape(a) + r"\s", t, re.M)]
        return ({nl: (t.rstrip("\n") + "\n" if t else "") + "\n".join(add) + "\n"}, None) if add else ({}, None)
    ht = next((p for p in paths if p.endswith(".htaccess") and "node_modules" not in p), None)
    if ht:
        t = cur(ht)
        add = [f"Redirect 301 {a} {c}" for a, c in pairs.items() if f"Redirect 301 {a} " not in t]
        return ({ht: t.rstrip("\n") + f"\n# {MARK}\n" + "\n".join(add) + "\n"}, None) if add else ({}, None)
    if any(p.startswith("deploy/") and "nginx" in p for p in paths):
        target = "deploy/nginx-redirects.conf"
        t = cur(target) if target in paths else f"# {MARK}: include this file in the server block, then reload nginx\n"
        add = [f"location = {a} {{ return 301 {c}; }}" for a, c in pairs.items() if f"location = {a} " not in t]
        return ({target: t.rstrip("\n") + "\n" + "\n".join(add) + "\n"}, "Redirects: prepared deploy/nginx-redirects.conf. Include it in the nginx server block once and reload nginx.") if add else ({}, None)
    return {}, "Redirects: this site type has no place for them in its code (a hosted builder or a WordPress site). Add them in its own redirect settings."


# ── visible page text for Next.js (answer paragraph, questions, author) ────────────────────────────────────────────────────────────────────────────────────────

NEXT_SEO_COMPONENT = '''"use client";
// growzen: visible page text. The text comes from ../seo-content.json (written by the SEO agent from the business's own facts); it is shown for the page's own address.
import { usePathname } from "next/navigation";
import data from "../seo-content.json";

type Entry = { intro?: string[]; faq?: { q: string; a: string }[]; author?: string; updated?: string };

export default function SeoContent() {
  const path = (usePathname() || "/").replace(/\\/+$/, "") || "/";
  const e = (data as Record<string, Entry>)[path];
  if (!e || (!e.intro?.length && !e.faq?.length)) return null;
  const ld = e.faq?.length
    ? JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: e.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) })
    : null;
  return (
    <section className="mx-auto max-w-4xl px-4 py-10" aria-label="About this page">
      {e.intro?.map((p, i) => (
        <p key={i} className="mb-4 leading-7">{p}</p>
      ))}
      {e.faq && e.faq.length > 0 && (
        <div className="mt-6">
          <h2 className="mb-3 text-xl font-semibold">Frequently asked questions</h2>
          {e.faq.map((f, i) => (
            <div key={i} className="mb-4">
              <h3 className="font-semibold">{f.q}</h3>
              <p className="leading-7">{f.a}</p>
            </div>
          ))}
        </div>
      )}
      {(e.author || e.updated) && (
        <p className="mt-6 text-sm opacity-70">
          {e.author ? <>Written by <span rel="author">{e.author}</span></> : null}
          {e.author && e.updated ? " · " : ""}
          {e.updated ? <>Last updated <time>{e.updated}</time></> : null}
        </p>
      )}
      {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ld }} />}
    </section>
  );
}
'''


def next_layout(paths: list[str]) -> str | None:
    """The layout that wraps the public pages: the one in a route group such as (site) when there is one (the admin area then stays without it), else the root layout."""
    lays = [p for p in paths if re.match(r"^(?:src/)?app/(?:\([^/]+\)/)?layout\.(tsx|jsx|js)$", p)]
    return next((p for p in lays if "(" in p), None) or next(iter(lays), None)


def next_root(paths: list[str]) -> str:
    return "src/" if any(p.startswith("src/app/") for p in paths) else ""


def mount_seo_content(layout_text: str, layout_path: str, component_path: str) -> str | None:
    """Add the import and the <SeoContent /> element (before the footer when there is one, else right after {children}). None when it is already there or the layout has no {children}."""
    import posixpath
    if "SeoContent" in layout_text or "{children}" not in layout_text:
        return None
    rel = posixpath.relpath(component_path.rsplit(".", 1)[0], posixpath.dirname(layout_path))
    rel = rel if rel.startswith(".") else "./" + rel
    imp = f'import SeoContent from "{rel}";\n'
    m = list(re.finditer(r"^import .*$", layout_text, re.M))
    t = layout_text[: m[-1].end()] + "\n" + imp.rstrip("\n") + layout_text[m[-1].end():] if m else imp + layout_text
    if re.search(r"<Footer\b", t):
        return re.sub(r"(\n[ \t]*)(<Footer\b)", r"\1<SeoContent />\1\2", t, count=1)
    return t.replace("{children}", "{children}\n        <SeoContent />", 1)


# ── pages with a changing part in the address ([slug]) ─────────────────────────────────────────────────────────────────────────────────────────────────────────
# Those pages cannot be edited one by one: one template makes all of them. The fix is made once in the template: its title and description are fitted to the lengths search
# engines show, with the business's own description as the only filler. Nothing about the page's address or its content changes.

SEO_FIT_TS = '''// growzen: fit titles and descriptions made by a page template to the lengths search engines show.
export function fitTitle(value: unknown, max = 60): string {
  const s = String(value ?? "").replace(/\\s+/g, " ").trim();
  if (s.length <= max) return s;
  const parts = s.split(/\\s[|\\u2013\\u2014-]\\s/);
  let t = s;
  while (t.length > max && parts.length > 1) {
    parts.pop(); // the brand after the last separator goes first, the page's own words stay
    t = parts.join(" | ");
  }
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const i = cut.lastIndexOf(" ");
  return (i > 20 ? cut.slice(0, i) : cut).replace(/[\\s,;:|\\u2013\\u2014-]+$/, "");
}

export function fitDesc(value: unknown, fallback = "", min = 70, max = 160): string {
  let s = String(value ?? "").replace(/\\s+/g, " ").trim();
  if (s.length < min && fallback) s = (s ? s.replace(/[.\\s]+$/, "") + ". " : "") + fallback.replace(/\\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const i = cut.lastIndexOf(" ");
  return (i > 40 ? cut.slice(0, i) : cut).replace(/[\\s,;:-]+$/, "") + ".";
}
'''


def _expr_end(t: str, i: int) -> int:
    """Index just after the expression that starts at i: up to the first comma or closing bracket that is not inside quotes, a template string or nested brackets."""
    depth, q = 0, ""
    while i < len(t):
        c = t[i]
        if q:
            if c == "\\":
                i += 1
            elif c == q:
                q = ""
            elif q == "`" and c == "$" and t[i + 1:i + 2] == "{":
                n, i = 1, i + 2  # skip the ${ ... } part of a template string as a whole
                while i < len(t) and n:
                    n += (t[i] == "{") - (t[i] == "}")
                    i += 1
                continue
        elif c in "\"'`":
            q = c
        elif c in "([{":
            depth += 1
        elif c in ")]}":
            if depth == 0:
                return i
            depth -= 1
        elif c == "," and depth == 0:
            return i
        elif c == "\n" and depth == 0 and t[i + 1:].lstrip().startswith(("description", "openGraph", "twitter", "alternates", "robots", "keywords")):
            return i
        i += 1
    return i


def fit_template(text: str, lib_import: str, fallback: str) -> str | None:
    """Wrap the title and description of a generateMetadata function in fitTitle / fitDesc. None when there is nothing to change (no generateMetadata, or already done)."""
    g = text.find("generateMetadata")
    if g < 0 or "fitTitle(" in text:
        return None
    out, pos = text, g
    changed = False
    for key, fn, extra in (("title", "fitTitle", ""), ("description", "fitDesc", f", {json.dumps(fallback, ensure_ascii=False)}")):
        for m in re.finditer(r"(?<![\w.])" + key + r"\s*:\s*", out[pos:]):
            s = pos + m.end()
            before = out[max(g, pos + m.start() - 80): pos + m.start()]
            if re.search(r"(openGraph|twitter)\s*:\s*\{[^{}]*$", before):
                continue  # the share tags have their own copy: only the page's own title and description are fitted
            e = _expr_end(out, s)
            expr = out[s:e].strip()
            if not expr or expr.startswith(fn):
                break
            out = out[:s] + f"{fn}({expr}{extra})" + out[e:]
            changed = True
            break
    if not changed:
        return None
    imp = f'import {{ fitTitle, fitDesc }} from "{lib_import}";\n'
    last = list(re.finditer(r"^import .*$", out, re.M))
    return out[: last[-1].end()] + "\n" + imp.rstrip("\n") + out[last[-1].end():] if last else imp + out


def route_of(page_path: str) -> str | None:
    """'src/app/blog/[slug]/page.tsx' -> ('/blog/', 'slug'-style template '/blog/{slug}'). None for catch-all or route-group-only shapes it cannot name."""
    m = re.match(r"^(?:src/)?app/(.*)/page\.(?:tsx|jsx|js|ts)$", page_path)
    if not m or "[..." in m.group(1) or "@" in m.group(1):
        return None
    segs = [s for s in m.group(1).split("/") if not (s.startswith("(") and s.endswith(")"))]
    return "/" + "/".join(re.sub(r"^\[([^\]]+)\]$", r"{\1}", s) for s in segs)


def add_canonical(text: str, page_path: str, origin: str) -> str | None:
    """Give a [slug] page template's generateMetadata a canonical address (its own address, without filters). Only when generateMetadata has none, the parameter is read in plain view
    (params.slug or const { slug } = ...) and the return object can be found. None when nothing is changed."""
    g = text.find("generateMetadata")
    route = route_of(page_path)
    if g < 0 or not route or not origin or re.search(r"\balternates\b", text[g:]):
        return None
    url = origin.rstrip("/") + route
    for name in re.findall(r"\{(\w+)\}", route):
        if re.search(r"\bparams\s*\.\s*" + name + r"\b", text[g:]):
            ref = "${params." + name + "}"
        elif re.search(r"(const|let)\s*\{[^}]*\b" + name + r"\b[^}]*\}\s*=\s*(await\s+)?\(?params", text[g:]):
            ref = "${" + name + "}"
        else:
            return None
        url = url.replace("{" + name + "}", ref)
    rets = list(re.finditer(r"return\s*\{", text[g:]))
    if not rets:
        return None
    last = rets[-1]  # the last return is the full one; an early return is usually the "not found" fallback
    at = g + last.end()
    if "title" not in text[at:at + 400] and "description" not in text[at:at + 600]:
        return None
    return text[:at] + f" alternates: {{ canonical: `{url}` }}," + text[at:]


def dynamic_pages(paths: list[str]) -> list[str]:
    return [p for p in paths if re.match(r"^(?:src/)?app/.*\[[^/\]]+\]/(?:[^/]+/)*page\.(tsx|jsx|js|ts)$", p) or re.match(r"^(?:src/)?app/(?:.*/)?\[[^/\]]+\]/page\.(tsx|jsx|js|ts)$", p)]


def fit_all_templates(paths: list[str], cur: Callable[[str], str], fallback: str, origin: str = "", canonical_only: bool = False) -> dict[str, str]:
    import posixpath
    pages = dynamic_pages(paths)
    if not pages:
        return {}
    root = next_root(paths)
    lib = root + "lib/growzen-seo.ts"
    out: dict[str, str] = {}
    for p in pages:
        rel = posixpath.relpath(lib[:-3], posixpath.dirname(p))
        rel = rel if rel.startswith(".") else "./" + rel
        n = None if canonical_only else fit_template(cur(p), rel, fallback)
        c = add_canonical(n or cur(p), p, origin) if origin else None
        if c or n:
            out[p] = c or n
    if out and lib not in paths and not canonical_only:
        out[lib] = SEO_FIT_TS
    return out
