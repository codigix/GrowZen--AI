"""Fix agent: turns audit problems that live in the site's CODE into real commits in the site's repository.

Only fixes that can be made safely and from real data are built in (each is a small, checked edit, not a free-form rewrite):
  no_localbusiness_schema          adds LocalBusiness structured data (name, address, phone from the project profile) to the page shell
  lighthouse:unused-javascript     loads each page's code only when the page is opened (route-level lazy loading in App.tsx)
  javascript_only                  answered by the pre-render step of the build (reported, not edited)
Everything else is listed with the reason it needs a developer or the server, never guessed at.

Delivery: "ask"  -> the fix goes to its own branch (growzen/seo-fixes); nothing reaches the live site until it is merged
          "auto" -> committed to the main branch (the host rebuilds); the earlier file is kept so it can be undone
Needs the site's files connected through GitHub (Website changes panel).
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Business


class Skip(Exception):
    """This fix does not apply (the reason is shown)."""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _shell(paths: list[str], read) -> str:
    """The page shell of a single-page app: the index.html that holds <div id="root">."""
    cands = sorted((p for p in paths if p.endswith("index.html") and "node_modules" not in p), key=lambda p: (p.count("/"), p))
    for p in cands:
        raw = read(p)
        if raw and b'id="root"' in raw:
            return p
    raise Skip("No page shell (index.html with an app root) was found in the site's files.")


def _schema(ctx: dict[str, Any]) -> dict[str, str]:
    b: Business = ctx["b"]
    p = _shell(ctx["paths"], ctx["read"])
    html = ctx["read"](p).decode("utf-8", "replace")
    if re.search(r'"@type"\s*:\s*"(LocalBusiness|Store|ClothingStore|[A-Za-z]*Business)"', html):
        raise Skip("The page shell already has business structured data.")
    if not (b.name and b.website):
        raise Skip("The project needs a name and a website address first.")
    data: dict[str, Any] = {"@context": "https://schema.org", "@type": "LocalBusiness", "name": b.name, "url": b.website}
    if b.phone:
        data["telephone"] = b.phone
    if b.address:
        addr: dict[str, Any] = {"@type": "PostalAddress", "streetAddress": b.address}
        if getattr(b, "city", None):
            addr["addressLocality"] = b.city
        data["address"] = addr
    if b.description:
        data["description"] = " ".join(b.description.split())[:300]
    tag = '    <script type="application/ld+json">' + json.dumps(data, ensure_ascii=False).replace("</", "<\\/") + "</script>\n"
    if "</head>" not in html:
        raise Skip("The page shell has no </head>.")
    return {p: html.replace("</head>", tag + "  </head>", 1)}


def _lazy(ctx: dict[str, Any]) -> dict[str, str]:
    paths = ctx["paths"]
    app = next((p for p in paths if re.search(r"(^|/)src/App\.(tsx|jsx)$", p)), None)
    if not app:
        raise Skip("No App.tsx was found.")
    src = ctx["read"](app).decode("utf-8", "replace")
    if "lazy(" in src:
        raise Skip("The routes already load lazily.")
    keep = {"Home"}  # the home page stays in the first download: it is what most visitors and the speed test open
    pat = re.compile(r'^import\s+([A-Z][A-Za-z0-9_]*)\s+from\s+(["\'])(\./pages/[^"\']+)\2;?[ \t]*$', re.M)
    found = [m for m in pat.finditer(src) if m.group(1) not in keep]
    if len(found) < 3:
        raise Skip("The page imports are not in the usual form.")
    if src.count("<Routes") != 1 or src.count("</Routes>") != 1:
        raise Skip("The routes are not in one <Routes> block.")
    consts = "\n".join(f'const {m.group(1)} = lazy(() => import("{m.group(3)}"));' for m in found)
    out = pat.sub(lambda m: "" if m.group(1) not in keep else m.group(0), src)
    imps = list(re.finditer(r"^import\b.*?['\"];?[ \t]*$", out, re.M | re.S))
    if not imps:
        raise Skip("No imports found.")
    out = out[:imps[-1].end()] + "\n\n" + consts + "\n" + out[imps[-1].end():]
    out = 'import { lazy, Suspense } from "react";\n' + out
    out = out.replace("<Routes", '<Suspense fallback={<div style={{ minHeight: "60vh" }} />}>\n<Routes', 1).replace("</Routes>", "</Routes>\n</Suspense>", 1)
    out = re.sub(r"\n{3,}", "\n\n", out)
    return {app: out}


_CLOUD = re.compile(r"(res\.cloudinary\.com/[^/\s\"'`]+/image/upload/)(v\d+/)")


def _cloudinary(ctx: dict[str, Any]) -> dict[str, str]:
    """Images hosted on Cloudinary are served as the original file (often a 2-3 MB PNG). Adding f_auto,q_auto to the address makes Cloudinary send the smallest good format (WebP/AVIF) at the right quality. Same picture, same address otherwise."""
    out: dict[str, str] = {}
    for p in ctx["paths"]:
        if not p.endswith((".tsx", ".ts", ".jsx", ".js", ".html", ".css")) or "node_modules" in p:
            continue
        raw = ctx["read"](p)
        if not raw or b"res.cloudinary.com" not in raw:
            continue
        t = raw.decode("utf-8", "replace")
        new = _CLOUD.sub(lambda m: m.group(1) + "f_auto,q_auto/" + m.group(2), t)
        if new != t:
            out[p] = new
    if not out:
        raise Skip("No Cloudinary image address without optimisation was found in the code.")
    return out


def _prerender(ctx: dict[str, Any]) -> dict[str, str]:
    if any(p.endswith("scripts/prerender.mjs") for p in ctx["paths"]):
        raise Skip("The pre-render step is in the build already; a new audit after the next deploy confirms it.")
    raise Skip("Needs the pre-render step in the build (see the SEO autopilot notes).")


FIXERS = {"no_localbusiness_schema": ("Add LocalBusiness structured data", _schema), "lighthouse:unused-javascript": ("Load each page's code only when it is opened", _lazy),
          "javascript_only": ("Pre-render the pages", _prerender), "lighthouse:image-delivery-insight": ("Serve Cloudinary images in a smaller format (f_auto,q_auto)", _cloudinary)}
WHY_NOT = {
           "lighthouse:cache-insight": "Cache lifetimes are set by the web server, not the code. This site deploys to nginx: add to its site config  location /assets/ { expires 1y; add_header Cache-Control \"public, immutable\"; }  then reload nginx.",
           "lighthouse:image-delivery-insight": "Images need to be compressed or resized, which needs the image files and a build step.",
           "lighthouse:render-blocking-insight": "Needs a developer to decide which styles and scripts can load later.",
           "lighthouse:cls-culprits-insight": "Needs the images and boxes to get fixed sizes: a design decision per page.",
           "lighthouse:layout-shifts": "Needs the images and boxes to get fixed sizes: a design decision per page.",
           "lighthouse:valid-source-maps": "A build setting, and only matters for debugging.", "lighthouse:errors-in-console": "The errors come from files or addresses the page loads that answer with an error (listed below). If they are in the site's database (for example image links saved in the admin), they are fixed there, not in the code."}


def _site(db: Session, b: Business):
    from . import html_deploy as hd, site_changes as sc
    row = sc._integration(db, b)
    dep = hd.for_site(b.website, sc._deploy_of(row)) if row else None
    if dep is None or dep.name != "github":
        raise Skip("The fix agent needs the site's files connected through GitHub (Website changes panel).")
    return dep


def _details(db: Session, b: Business) -> dict[str, list[str]]:
    """What the audit measured for each speed problem: the exact files, addresses and sizes behind it, so a person (or a developer) knows where to look."""
    from . import audits
    a = audits.latest(db, b).get("technical")
    out: dict[str, list[str]] = {}
    for sp in ((a.result or {}).get("speed_problems") or []) + ((a.result or {}).get("opportunities") or []) if a and a.status == "done" else []:
        lines = []
        for it in (sp.get("items") or [])[:6]:
            what = it.get("sourceLocation") or it.get("url") or it.get("node", {}).get("snippet") if isinstance(it.get("node"), dict) else it.get("sourceLocation") or it.get("url")
            note = it.get("description") or ""
            if it.get("wastedBytes"):
                note = f"wastes {round(it['wastedBytes'] / 1024)} KiB"
            elif it.get("totalBytes") and not note:
                note = f"{round(it['totalBytes'] / 1024)} KiB"
            if what:
                lines.append(f"{str(what)[:140]}" + (f" ({str(note)[:90]})" if note else ""))
        if lines:
            out["lighthouse:" + sp["id"]] = lines
    return out


GROWTH_FILES = ("fix.xray.llms_txt", "fix.site.sitemap.incomplete")  # Growth Plan tasks whose answer is a file that can be committed to the site


def _public_dir(ctx: dict[str, Any]) -> str:
    shell = _shell(ctx["paths"], ctx["read"])
    return (shell.rsplit("/", 1)[0] + "/public/") if "/" in shell else "public/"


def growth_open(db: Session, b: Business) -> list[Any]:
    from ..models import GrowthAction
    from sqlalchemy import select
    return list(db.scalars(select(GrowthAction).where(GrowthAction.business_id == b.id, GrowthAction.area.in_(("seo", "aeo", "geo")), GrowthAction.status.in_(("todo", "failed"))).order_by(GrowthAction.id)))


def _growth_files(db: Session, b: Business, ctx: dict[str, Any]) -> tuple[dict[str, str], list[dict[str, str]], list[str]]:
    """The Growth Plan's file answers (sitemap.xml, robots.txt line, llms.txt) written into the site's public folder. Built by the Growth Plan's own builders from real crawl and profile data."""
    from . import growth_solutions as gs
    files: dict[str, str] = {}
    done: list[dict[str, str]] = []
    notes: list[str] = []
    try:
        pub = _public_dir(ctx)
    except Skip as exc:
        return files, done, [str(exc)]
    have = (b.seo_autopilot or {}).get("fixes") or {}
    for a in growth_open(db, b):
        if not a.key.startswith(GROWTH_FILES) or f"growth:{a.key}" in have:
            continue
        sol = (a.evidence or {}).get("solution") if isinstance(a.evidence, dict) else None
        if not sol:
            sol = gs.build(db, b, a)
        got = False
        for bl in sol.get("blocks") or []:
            lab, text = (bl.get("label") or "").strip(), bl.get("text") or ""
            if lab == "sitemap.xml":
                files[pub + "sitemap.xml"] = text if text.endswith("\n") else text + "\n"
                got = True
            elif lab == "llms.txt":
                titles = [m for m in re.findall(r"^- \[(.+?)\]\(", text, re.M)]
                if titles and len(set(titles)) * 2 <= len(titles):
                    notes.append("llms.txt waits: most page titles it would list are the same (the crawler still reads the empty page shell). It is written after the pre-render deploy.")
                    continue
                files[pub + "llms.txt"] = text if text.endswith("\n") else text + "\n"
                got = True
            elif lab == "Add to robots.txt":
                cur = ctx["read"](pub + "robots.txt")
                base = cur.decode("utf-8", "replace") if cur else "User-agent: *\nAllow: /\n"
                if text.strip() not in base:
                    files[pub + "robots.txt"] = base.rstrip("\n") + "\n\n" + text.strip() + "\n"
                    got = True
        if got:
            done.append({"code": f"growth:{a.key}", "label": a.title[:80]})
    return files, done, notes


_IMG = re.compile(r"<img\b(?:[^>{]|\{[^}]*\})*?/?>", re.S)


def _markup(db: Session, b: Business, ctx: dict[str, Any], say) -> tuple[dict[str, str], list[dict[str, str]], list[str]]:
    """Missing image descriptions (alt text) and missing page headings (H1) in the page components.
    The edit itself is mechanical (an attribute is added, one <h2> becomes <h1>); the AI only writes the alt text, from the picture's file name and the code around it."""
    keys = {a.key for a in growth_open(db, b)}
    want_alt = any(k == "fix.onpage.missing_alt" for k in keys)
    want_h1 = any(k.startswith("fix.site.meta.h1") for k in keys)
    files: dict[str, str] = {}
    done: list[dict[str, str]] = []
    notes: list[str] = []
    src = [p for p in ctx["paths"] if re.search(r"(^|/)src/.+\.(tsx|jsx)$", p) and "node_modules" not in p]
    texts = {p: (ctx["read"](p) or b"").decode("utf-8", "replace") for p in src} if (want_alt or want_h1) else {}
    if want_h1:
        say("Looking for pages without a main heading (H1)")
        fixed = []
        for p, t in texts.items():
            if not re.search(r"(^|/)pages?/", p) or re.search(r"<h1\b", t) or not re.search(r"<h2\b", t):
                continue
            kids = re.findall(r"from\s+[\"'](\.{1,2}/[^\"']+|@/[^\"']+)[\"']", t)
            if any(re.search(r"<h1\b", texts.get(q, "")) for k in kids for q in src if q.rsplit(".", 1)[0].endswith(k.split("/")[-1])):
                continue  # the heading lives in a component this page uses
            m = re.search(r"<h2\b([^>]*)>(.*?)</h2>", t, re.S)
            if m and "{" not in m.group(2)[:0]:
                files[p] = t[:m.start()] + f"<h1{m.group(1)}>{m.group(2)}</h1>" + t[m.end():]
                fixed.append(p)
        if fixed:
            say(f"Main heading added to {len(fixed)} page{'s' if len(fixed) != 1 else ''}")
            done.append({"code": "markup:h1", "label": f"Give {len(fixed)} page{'s' if len(fixed) != 1 else ''} one H1 heading"})
        else:
            notes.append("H1: no page without a heading in its own file was found")
    if want_alt:
        say("Looking for images without alt text")
        todo: list[tuple[str, re.Match]] = []
        for p, t in texts.items():
            for m in _IMG.finditer(files.get(p, t)):
                tag = m.group(0)
                if re.search(r"\salt\s*=", tag) or "{..." in tag or not re.search(r"""src=(?:"[^"]+"|\{\s*["'`][^}]+\})""", tag):
                    continue
                todo.append((p, m))
        todo = todo[:30]
        if not todo:
            notes.append("Alt text: no image with a fixed address and no alt was found")
        else:
            say(f"Writing alt text for {len(todo)} image{'s' if len(todo) != 1 else ''} with AI")
            from . import ai
            items = []
            for i, (p, m) in enumerate(todo):
                t = files.get(p, texts[p])
                items.append({"i": i, "file": p.rsplit("/", 1)[-1], "tag": " ".join(m.group(0).split())[:300], "around": " ".join(t[max(0, m.start() - 220):m.start()].split())[-220:]})
            try:
                out = ai.complete_json("You write alt text for website images. Describe what the picture most likely shows from its file name and the code around it. 4 to 14 words, plain, no quotes, never start with 'image of' or 'picture of', work in the business's subject where it fits naturally, never stuff keywords. If an image is clearly decorative (an icon, a divider, a background shape), answer an empty string for it. Reply with JSON only: {\"alts\":[{\"i\":0,\"alt\":\"...\"}]}",
                                       json.dumps({"business": b.name, "about": (b.description or "")[:300], "images": items}, ensure_ascii=False), max_tokens=2500)
                alts = {int(x["i"]): " ".join(str(x.get("alt", "")).replace('"', "").replace("{", "").replace("}", "").split())[:120] for x in out.get("alts", []) if "i" in x}
            except Exception as exc:  # noqa: BLE001
                alts = {}
                notes.append(f"Alt text: the AI did not answer ({str(exc)[:80]})")
            by_file: dict[str, list[tuple[int, re.Match]]] = {}
            for i, (p, m) in enumerate(todo):
                by_file.setdefault(p, []).append((i, m))
            n = 0
            for p, lst in by_file.items():
                t = files.get(p, texts[p])
                for i, m in sorted(lst, key=lambda x: -x[1].start()):  # from the end so earlier positions stay valid
                    alt = alts.get(i, "")
                    tag = m.group(0)
                    if not alt:
                        if i in alts:  # decorative: an empty alt tells screen readers to skip it
                            alt = ""
                        else:
                            continue
                    if t[m.start():m.end()] != tag:
                        continue
                    t = t[:m.start()] + tag.replace("<img", f'<img alt="{alt}"', 1) + t[m.end():]
                    n += 1
                files[p] = t
            if n:
                say(f"Alt text added to {n} image{'s' if n != 1 else ''}")
                done.append({"code": "markup:alt", "label": f"Add alt text to {n} image{'s' if n != 1 else ''}"})
    return files, done, notes


_CLEAN_MARK = "// growzen: drop duplicate head tags"
_CLEAN_JS = """    %s
    await page.evaluate(() => {
      // react-helmet manages tags it marks with data-rh; the static copies from index.html would stay next to them (two descriptions, two canonicals)
      const sel = ['meta[name="description"]', 'meta[name="keywords"]', 'link[rel="canonical"]', 'meta[property="og:title"]', 'meta[property="og:description"]', 'meta[property="og:url"]', 'meta[property="og:image"]', 'meta[name="twitter:title"]', 'meta[name="twitter:description"]', 'meta[name="twitter:image"]'];
      for (const s of sel) {
        const all = [...document.head.querySelectorAll(s)];
        if (all.some(e => e.hasAttribute('data-rh'))) all.filter(e => !e.hasAttribute('data-rh')).forEach(e => e.remove());
      }
      const ld = [...document.head.querySelectorAll('script[type="application/ld+json"]')]; const seen = new Set();
      ld.forEach(e => { const t = e.textContent.trim(); if (seen.has(t)) e.remove(); else seen.add(t); });
    });
""" % _CLEAN_MARK
_SKIP_LAZY = re.compile(r"(header|navbar|nav|hero|banner|logo|slider|carousel|topbar|optimized|tryon)", re.I)


def _structure(ctx: dict[str, Any], say) -> tuple[dict[str, str], list[dict[str, str]], list[str]]:
    """Heading levels that jump (H1 then H3): in a page file that has an <h1> and <h3> but no <h2>, the <h3> tags become <h2>."""
    say("Looking for pages that skip a heading level")
    files: dict[str, str] = {}
    for p in ctx["paths"]:
        if not re.search(r"(^|/)src/.*pages?/.+\.(tsx|jsx)$", p):
            continue
        raw = ctx["read"](p)
        t = raw.decode("utf-8", "replace") if isinstance(raw, bytes) else (raw or "")
        if re.search(r"<h1\b", t) and re.search(r"<h3\b", t) and not re.search(r"<h2\b", t):
            files[p] = re.sub(r"</h3>", "</h2>", re.sub(r"<h3\b", "<h2", t))
    done: list[dict[str, str]] = []
    notes: list[str] = []
    if files:
        say(f"Heading levels fixed in {len(files)} page{'s' if len(files) != 1 else ''}")
        done.append({"code": "markup:heading_levels", "label": f"Stop {len(files)} page{'s' if len(files) != 1 else ''} skipping heading levels"})
    else:
        notes.append("Heading levels: no page file skips a level on its own")
    n = _dimensions(ctx, files, say)
    if n:
        done.append({"code": "markup:img_size", "label": f"Give {n} image{'s' if n != 1 else ''} their real width and height"})
    return files, done, notes


def _dimensions(ctx: dict[str, Any], files: dict[str, str], say) -> int:
    """Adds the picture's real width and height to <img> tags with a fixed address (measured from the picture itself)."""
    import io
    import httpx
    from PIL import Image
    seen: dict[str, tuple[int, int] | None] = {}
    count = 0
    for p in ctx["paths"]:
        if count >= 20 or not re.search(r"(^|/)src/.+\.(tsx|jsx)$", p):
            continue
        raw = files.get(p)
        if raw is None:
            r = ctx["read"](p)
            raw = r.decode("utf-8", "replace") if isinstance(r, bytes) else (r or "")
        out, last = [], 0
        for m in _IMG.finditer(raw):
            tag = m.group(0)
            u = re.search(r"""\ssrc=["'](https?://[^"']+)["']""", tag)
            if count >= 20 or not u or re.search(r"\s(width|height)\s*=", tag) or "{..." in tag:
                continue
            url = u.group(1)
            if url not in seen:
                try:
                    c = httpx.get(url, timeout=8, follow_redirects=True)
                    seen[url] = Image.open(io.BytesIO(c.content)).size if c.status_code == 200 else None
                except Exception:  # noqa: BLE001
                    seen[url] = None
            wh = seen[url]
            if not wh:
                continue
            new = re.sub(r"<img\b", f'<img width="{wh[0]}" height="{wh[1]}"', tag, count=1)
            out.append(raw[last:m.start()] + new); last = m.end(); count += 1
        if out:
            files[p] = "".join(out) + raw[last:]
    if count:
        say(f"Width and height added to {count} picture{'s' if count != 1 else ''}")
    return count


_SEOC_TSX = """import { useLocation } from "react-router-dom";
import content from "../../seo-content.json";

type Faq = { q: string; a: string };
type Entry = { intro?: string[]; faq?: Faq[]; author?: string; updated?: string };

/* Written by the SEO agent from the shop's own categories. Edit src/seo-content.json to change the text. */
export default function SeoContent() {
  const { pathname } = useLocation();
  const key = pathname.length > 1 ? pathname.replace(/\\/+$/, "") : pathname;
  const e = (content as Record<string, Entry>)[key];
  if (!e) return null;
  const faq = e.faq || [];
  const ld = faq.length
    ? JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(f => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) })
    : "";
  return (
    <section className="max-w-5xl mx-auto px-4 py-10 text-sm text-gray-600 leading-relaxed">
      {(e.intro || []).map((t, i) => <p key={i} className="mb-3">{t}</p>)}
      {faq.length > 0 && (
        <div className="mt-6">
          <h2 className="text-base font-medium text-gray-900 mb-3">Frequently asked questions</h2>
          {faq.map((f, i) => (
            <details key={i} className="border-b border-gray-200 py-2">
              <summary className="cursor-pointer text-gray-900">{f.q}</summary>
              <p className="mt-1">{f.a}</p>
            </details>
          ))}
        </div>
      )}
      {(e.author || e.updated) && <p className="mt-6 text-xs text-gray-500">{e.author ? `Written by ${e.author}` : ""}{e.author && e.updated ? " · " : ""}{e.updated ? `Last updated ${e.updated}` : ""}</p>}
      {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ld }} />}
    </section>
  );
}
"""


def _content(db: Session, b: Business, ctx: dict[str, Any], say) -> tuple[dict[str, Any], list[dict[str, str]], list[str]]:
    """Thin pages: real text for each page the agent planned (an introduction and questions with FAQPage data, an author and a date).
    The text is written by the AI from the shop's own categories and the project brief; it is stored in src/seo-content.json and shown by one small component placed before the footer."""
    import json
    from datetime import date
    from urllib.parse import urlsplit
    from sqlalchemy import select
    from ..models import PagePlan
    from . import ai, agent_profile
    paths = ctx["paths"]
    app = next((p for p in paths if re.search(r"(^|/)src/App\.(tsx|jsx)$", p)), None)
    if not app:
        return {}, [], ["Page text: no App file found"]
    root = app.rsplit("/src/", 1)[0] + "/src/" if "/src/" in app else "src/"
    data_path, comp_path = root + "seo-content.json", root + "components/layout/SeoContent.tsx"
    raw = ctx["read"](data_path)
    try:
        have = json.loads(raw.decode("utf-8")) if raw else {}
    except Exception:  # noqa: BLE001
        have = {}
    plans = db.scalars(select(PagePlan).where(PagePlan.business_id == b.id)).all()
    todo = []
    for pl in plans:
        path = urlsplit(pl.url).path.rstrip("/") or "/"
        if path in have or path == "/" or re.search(r"/(admin|checkout|login|cart)", path) or path.startswith("/products/") and len(path) > 10:
            continue
        pp = pl.plan or {}
        if pp.get("primary"):
            todo.append((path, pp))
    todo = todo[:8]
    if not todo:
        return {}, [], ["Page text: every planned page already has its text"]
    say(f"Writing the text for {len(todo)} page{'s' if len(todo) != 1 else ''}")
    out = dict(have)
    with agent_profile.active(b):
        for path, pp in todo:
            try:
                r = ai.complete_json(
                    "You write the visible text of one page of a business website, for real customers and for search engines. Use ONLY facts given to you or in the project brief: never invent prices, numbers, awards, years, addresses, delivery promises or policies. "
                    'Plain, warm, specific language; use the main keyword naturally, never stuff it. Reply with JSON only: {"intro":["paragraph 1 (45 to 70 words)","paragraph 2 (45 to 70 words)"],"faq":[{"q":"a question a customer really asks","a":"a short honest answer (25 to 45 words) that makes no promise you cannot know"}]} with exactly 4 questions.',
                    json.dumps({"business": b.name, "page": path, "main_keyword": pp.get("primary"), "other_keywords": pp.get("secondary"), "page_title": pp.get("title"), "page_description": pp.get("description")}),
                    max_tokens=1400)
                intro = [str(x).strip() for x in (r.get("intro") or []) if str(x).strip()][:3]
                faq = [{"q": str(f.get("q", "")).strip(), "a": str(f.get("a", "")).strip()} for f in (r.get("faq") or []) if f.get("q") and f.get("a")][:5]
                if intro:
                    out[path] = {"intro": intro, "faq": faq, "author": b.name, "updated": date.today().strftime("%d %B %Y")}
            except Exception:  # noqa: BLE001
                continue
    if len(out) == len(have):
        return {}, [], ["Page text: the AI could not write the text this time; it tries again next run"]
    files: dict[str, Any] = {data_path: json.dumps(out, indent=2, ensure_ascii=False) + "\n"}
    if not ctx["read"](comp_path):
        files[comp_path] = _SEOC_TSX.replace("\\\\/", "\\/")
    t = (ctx["read"](app) or b"").decode("utf-8", "replace")
    if "SeoContent" not in t and "<Footer" in t:
        t = re.sub(r'(import Footer from "[^"]+";)', r'\1\nimport SeoContent from "./components/layout/SeoContent";', t, 1)
        t = re.sub(r"(&&\s*)<Footer\s*/>", r"\1<><SeoContent /><Footer /></>", t, 1) if re.search(r"&&\s*<Footer\s*/>", t) else t.replace("<Footer", "<SeoContent />\n        <Footer", 1)
        files[app] = t
    n = len(out) - len(have)
    return files, [{"code": "content:page_text", "label": f"Write the text, questions and author for {n} page{'s' if n != 1 else ''}"}], []



def _hygiene(db: Session, b: Business, ctx: dict[str, Any], say) -> tuple[dict[str, str], list[dict[str, str]], list[str]]:
    """Two speed and search hygiene edits that are safe on any page: pictures below the top of the page load only when scrolled to,
    and the pre-render keeps one copy of each head tag. Both are skipped when they are already in the code."""
    files: dict[str, str] = {}
    done: list[dict[str, str]] = []
    pre = next((p for p in ctx["paths"] if p.endswith("scripts/prerender.mjs")), None)
    if pre:
        t = (ctx["read"](pre) or b"").decode("utf-8", "replace")
        anchor = "    const html = '<!DOCTYPE html>' + await page.evaluate(() => document.documentElement.outerHTML);"
        if _CLEAN_MARK not in t and anchor in t:
            files[pre] = t.replace(anchor, _CLEAN_JS + anchor, 1)
            done.append({"code": "hygiene:head", "label": "Keep one copy of each head tag in the pre-rendered pages"})
            say("Pre-render: removing duplicate description and canonical tags")
    n = 0
    for p in ctx["paths"]:
        if not re.search(r"(^|/)src/.+\.(tsx|jsx)$", p) or "node_modules" in p or _SKIP_LAZY.search(p.rsplit("/", 1)[-1]) or re.search(r"/(layout|header|navbar)/", p, re.I):
            continue
        raw = ctx["read"](p)
        if not raw or b"<img" not in raw:
            continue
        t = raw.decode("utf-8", "replace")

        def add(m: re.Match) -> str:
            tag = m.group(0)
            if re.search(r"\sloading\s*=", tag) or "{..." in tag or re.search(r"fetchpriority|priority", tag, re.I) or re.search(r"(logo|hero|banner)", tag, re.I):
                return tag
            return tag.replace("<img", '<img loading="lazy" decoding="async"', 1)
        new = _IMG.sub(add, t)
        if new != t:
            files[p] = new
            n += len(re.findall(r'<img loading="lazy"', new)) - len(re.findall(r'<img loading="lazy"', t))
    if n:
        say(f"{n} picture{'s' if n != 1 else ''} will load only when scrolled to")
        done.append({"code": "hygiene:lazy_images", "label": f"Load {n} picture{'s' if n != 1 else ''} only when scrolled to"})
    return files, done, []


_NGINX = """# Server settings for the SEO audit, prepared by the SEO autopilot. Paste inside the `server { ... }` block of the site in nginx, then run: nginx -t && systemctl reload nginx
# (these are server settings, so the website's code alone cannot set them)

# compress text files (the main script is sent uncompressed today)
gzip on;
gzip_comp_level 6;
gzip_min_length 1024;
gzip_vary on;
gzip_types text/plain text/css application/javascript application/json image/svg+xml application/xml;

# security headers
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "SAMEORIGIN" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=(self)" always;
add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.google-analytics.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https:; frame-ancestors 'self'; base-uri 'self'" always;

# long cache for the built files (their names change with every build)
location /assets/ {
    expires 1y;
    add_header Cache-Control "public, immutable";
}
"""


def _rewrite(ctx: dict[str, Any], fn, pat: str = r"(^|/)src/.+\.(tsx|jsx|ts|js)$|(^|/)index\.html$") -> dict[str, str]:
    out: dict[str, str] = {}
    for p in ctx["paths"]:
        if "node_modules" in p or not re.search(pat, p):
            continue
        raw = ctx["read"](p)
        if not raw:
            continue
        t = raw.decode("utf-8", "replace")
        new = fn(t, p)
        if new != t:
            out[p] = new
    return out


_PLAIN = re.compile(r"""(["'`(])http://(?!localhost|127\.|0\.0\.0\.0|www\.w3\.org|schemas\.|purl\.org|\$\{)""")
_FIELD = re.compile(r"<(?:input|textarea|select)\b(?:[^>{]|\{[^}]*\})*?/?>", re.S)
_ICON_ONLY = re.compile(r"<(button|a|Link)\b((?:[^>{]|\{[^}]*\})*)>\s*(<[A-Z][\w.]*\b(?:[^>{]|\{[^}]*\})*?/>)\s*</\1>", re.S)
_FONTS = re.compile(r'<link\s+(?:[^>]*?\s)?href="(https://fonts\.googleapis\.com/css[^"]+)"(?:[^>]*?)>', re.S)


def _more(db: Session, b: Business, ctx: dict[str, Any], say) -> tuple[dict[str, str], list[dict[str, str]], list[str]]:
    """The rest of the code-level audit fixes. Each is a mechanical, idempotent edit (nothing is guessed); the AI only writes the short labels for icon-only buttons and links."""
    from . import seo_autopilot as sa
    codes = {i.get("code") for i in sa._issues(db, b)}
    files: dict[str, str] = {}
    done: list[dict[str, str]] = []
    notes: list[str] = []

    def put(new: dict[str, str], code: str, label: str) -> None:
        for k, v in new.items():
            files[k] = v
        if new:
            done.append({"code": code, "label": label})
            say(label)

    if "cat:security:mixed" in codes:
        put(_rewrite(ctx, lambda t, p: _PLAIN.sub(r"\1https://", t)), "audit:mixed", "Load every file over https (no plain http addresses)")
    if "cat:accessibility:labels" in codes:
        def lab(t: str, p: str) -> str:
            def one(m: re.Match) -> str:
                tag = m.group(0)
                if re.search(r"aria-label|aria-labelledby|type=[\"'](hidden|submit|button|checkbox|radio)", tag) or "{..." in tag:
                    return tag
                ph = re.search(r'placeholder="(?!Ex[:.])([^"]{2,60})"', tag) or re.search(r'name="([A-Za-z][\w-]{1,30})"', tag)
                if not ph:
                    return tag
                text = ph.group(1).replace("_", " ").replace("-", " ").strip().capitalize()
                return re.sub(r"^<(input|textarea|select)", lambda x: f'<{x.group(1)} aria-label="{text}"', tag, count=1)
            return _FIELD.sub(one, t)
        put(_rewrite(ctx, lab, r"(^|/)src/.+\.(tsx|jsx)$"), "audit:labels", "Give every form field a label for screen readers")
    if "lighthouse:render-blocking-insight" in codes:
        def fonts(t: str, p: str) -> str:
            if not p.endswith("index.html"):
                return t
            m = re.search(r'<link\s[^>]*href="(https://fonts\.googleapis\.com/css[^"]+)"', t)
            if not m:
                return t
            u = m.group(1)
            clean = f'<link rel="preload" as="style" href="{u}" onload="this.onload=null;this.rel=\'stylesheet\'" />\n    <noscript><link rel="stylesheet" href="{u}" /></noscript>'
            if t.count("<noscript>") == 1 and t.count(clean) == 1:
                return t  # already in its final form
            # one clean pair, whatever the file held before (a stylesheet link, or an earlier run's output)
            pat = re.compile(r'(?:<noscript>\s*)*<link\s[^>]*href="' + re.escape(u) + r'"[^>]*?/?>(?:\s*</noscript>)*(?:\s*(?:<noscript>\s*)*<link\s[^>]*href="' + re.escape(u) + r'"[^>]*?/?>(?:\s*</noscript>)*)*', re.S)
            return pat.sub(lambda _m: clean, t, count=1)
        put(_rewrite(ctx, fonts, r"(^|/)index\.html$"), "audit:fonts", "Load the web fonts without blocking the first paint")
    if codes & {"lighthouse:image-delivery-insight", "lighthouse:total-byte-weight"}:
        put(_rewrite(ctx, lambda t, p: re.sub(r"(res\.cloudinary\.com/[^/\s\"'`]+/image/upload/)f_auto,q_auto/", r"\1f_auto,q_auto,w_1600,c_limit/", t)), "audit:image_width", "Cap picture width at 1600 px (no upscaling)")
    shell = next((p for p in ctx["paths"] if p.endswith("index.html") and "node_modules" not in p and not p.startswith("dist")), None)
    if shell and "og-image.jpg" in (ctx["read"](shell) or b"").decode("utf-8", "replace"):
        pub = _public_dir(ctx)
        if pub is not None and pub + "og-image.jpg" not in ctx["paths"]:
            try:
                from ..models import PagePlan
                from . import page_tags
                home = db.scalar(select(PagePlan).where(PagePlan.business_id == b.id, PagePlan.url.in_([(b.website or "").rstrip("/") + "/", (b.website or "").rstrip("/")])))
                headline = ((home.plan or {}).get("h1") or (home.plan or {}).get("title")) if home and home.plan else None
                host = re.sub(r"^https?://(www\.)?", "", b.website or "").strip("/")
                img = page_tags.share_card(b.name or host, headline or b.name or host, host, None)
                files[pub + "og-image.jpg"] = img  # type: ignore[assignment]  -- a picture (bytes), written as it is
                done.append({"code": "audit:share_image", "label": "Make the share picture the pages already point to (og-image.jpg)"})
                say("Making the 1200x630 share picture")
            except Exception as exc:  # noqa: BLE001
                notes.append(f"Share picture: {str(exc)[:80]}")
    if codes & {"cat:social:og_desc", "cat:social:og_image", "cat:social:twitter"}:
        seo0 = next((p for p in ctx["paths"] if p.endswith("components/common/SEO.tsx") or p.endswith("common/SEO.jsx")), None)
        if seo0:
            t0 = (ctx["read"](seo0) or b"").decode("utf-8", "replace")
            n0 = t0.replace("{ogDescription && <meta property=\"og:description\" content={ogDescription} />}", "{(ogDescription || description) && <meta property=\"og:description\" content={ogDescription || description} />}")
            n0 = n0.replace("{twitterDescription && (\n        <meta name=\"twitter:description\" content={twitterDescription} />\n      )}", "{(twitterDescription || description) && (\n        <meta name=\"twitter:description\" content={twitterDescription || description} />\n      )}")
            if any(x.endswith("og-image.jpg") for x in list(ctx["paths"]) + list(files)):
                n0 = n0.replace("{ogImage && <meta property=\"og:image\" content={ogImage} />}", "<meta property=\"og:image\" content={ogImage || (typeof window !== 'undefined' ? window.location.origin : '') + '/og-image.jpg'} />")
                n0 = n0.replace("{twitterImage && <meta name=\"twitter:image\" content={twitterImage} />}", "<meta name=\"twitter:image\" content={twitterImage || ogImage || (typeof window !== 'undefined' ? window.location.origin : '') + '/og-image.jpg'} />")
            put({seo0: n0} if n0 != t0 else {}, "audit:og_fallback", "Every page shares with its own description (and the default picture)")
    if codes & {"cat:structured:breadcrumb", "cat:structured:schema"}:
        seo = next((p for p in ctx["paths"] if p.endswith("components/common/SEO.tsx") or p.endswith("common/SEO.jsx")), None)
        if seo:
            t = (ctx["read"](seo) or b"").decode("utf-8", "replace")
            if "BreadcrumbList" not in t and "  return (\n    <Helmet>" in t and "{jsonLd && (" in t:
                calc = """  const segs = typeof window !== 'undefined' ? window.location.pathname.split('/').filter(Boolean) : [];
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const crumbs = segs.length ? [{ name: 'Home', url: origin + '/' }, ...segs.map((s, i) => ({ name: decodeURIComponent(s).replace(/-/g, ' ').replace(/\\b\\w/g, (c) => c.toUpperCase()), url: origin + '/' + segs.slice(0, i + 1).join('/') }))] : [];

"""
                tag = """      {crumbs.length > 0 && (
        <script type="application/ld+json">
          {JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.url })) })}
        </script>
      )}
"""
                t = t.replace("  return (\n    <Helmet>", calc + "  return (\n    <Helmet>", 1)
                t = t.replace("      {jsonLd && (", tag + "      {jsonLd && (", 1)
                put({seo: t}, "audit:breadcrumb", "Add breadcrumb structured data to every page")
    if codes & {"cat:accessibility:buttons", "cat:links:empty_links"}:
        todo: list[tuple[str, re.Match]] = []
        texts = {}
        for p in ctx["paths"]:
            if re.search(r"(^|/)src/.+\.(tsx|jsx)$", p) and "node_modules" not in p:
                t = (ctx["read"](p) or b"").decode("utf-8", "replace")
                texts[p] = t
                for m in _ICON_ONLY.finditer(t):
                    if not re.search(r"aria-label|title=|aria-labelledby|\{\.\.\.", m.group(2)):
                        todo.append((p, m))
        todo = todo[:25]
        if todo:
            say(f"Writing labels for {len(todo)} icon-only button{'s' if len(todo) != 1 else ''} and link{'s' if len(todo) != 1 else ''} with AI")
            from . import ai
            items = [{"i": i, "file": p.rsplit("/", 1)[-1], "element": m.group(1), "attributes": " ".join(m.group(2).split())[:200], "icon": " ".join(m.group(3).split())[:80]} for i, (p, m) in enumerate(todo)]
            try:
                out = ai.complete_json('You write accessible names for icon-only buttons and links. From the icon name, the click handler and the class names, say what pressing it does in 1 to 4 words ("Open cart", "Close menu", "Instagram"). No quotes. Reply with JSON only: {"labels":[{"i":0,"label":"..."}]}',
                                       json.dumps({"business": b.name, "items": items}, ensure_ascii=False), max_tokens=1500)
                labels = {int(x["i"]): " ".join(str(x.get("label", "")).replace('"', "").replace("{", "").replace("}", "").split())[:40] for x in out.get("labels", []) if x.get("label")}
            except Exception as exc:  # noqa: BLE001
                labels = {}
                notes.append(f"Icon labels: the AI did not answer ({str(exc)[:80]})")
            by: dict[str, list[tuple[int, re.Match]]] = {}
            for i, (p, m) in enumerate(todo):
                if i in labels:
                    by.setdefault(p, []).append((i, m))
            put({p: _apply_labels(files.get(p, texts[p]), texts[p], lst, labels) for p, lst in by.items()}, "audit:icon_labels", f"Add names to {sum(len(v) for v in by.values())} icon-only buttons and links")
    if codes & {"cat:security:hsts", "cat:security:nosniff", "cat:security:csp", "cat:security:referrer", "cat:security:frame", "lighthouse:cache-insight"}:
        if "deploy/nginx-seo.conf" not in ctx["paths"]:
            put({"deploy/nginx-seo.conf": _NGINX}, "audit:server_file", "Prepare the server settings file (security headers, compression, cache): deploy/nginx-seo.conf")
    return files, done, notes


def _apply_labels(cur: str, orig: str, lst: list[tuple[int, re.Match]], labels: dict[int, str]) -> str:
    """Put aria-label on each icon-only element. Positions come from the original text, so earlier edits are applied from the end of the file."""
    if cur != orig:
        return cur  # the file was already changed by another fix this run: not stacked on top
    out = orig
    for i, m in sorted(lst, key=lambda x: -x[1].start()):
        head = m.group(0)
        new = head.replace("<" + m.group(1), f'<{m.group(1)} aria-label="{labels[i]}"', 1)
        out = out[:m.start()] + new + out[m.end():]
    return out


COVERS = {  # audit problems the agent handles through another step of the run (no entry in FIXERS)
    "cat:security:mixed": "Load every file over https", "cat:accessibility:labels": "Label every form field", "cat:accessibility:buttons": "Name icon-only buttons",
    "cat:links:empty_links": "Name icon-only links", "lighthouse:render-blocking-insight": "Load fonts without blocking", "lighthouse:image-delivery-insight": "Resize and compress pictures",
    "lighthouse:total-byte-weight": "Cap picture width", "cat:structured:breadcrumb": "Add breadcrumb data", "cat:structured:schema": "Add structured data",
    "cat:security:hsts": "Prepare the server settings file (paste once in nginx)", "cat:security:nosniff": "Prepare the server settings file (paste once in nginx)",
    "cat:security:csp": "Prepare the server settings file (paste once in nginx)", "cat:security:referrer": "Prepare the server settings file (paste once in nginx)",
    "cat:security:frame": "Prepare the server settings file (paste once in nginx)", "lighthouse:cache-insight": "Prepare the server settings file (paste once in nginx)",
    "duplicate_titles": "Write a different title for each page", "title_length": "Rewrite the long title", "cat:content:dup_meta": "Write a different description for each page",
    "missing_alt": "Write alt text", "cat:images:dimensions": "Give pictures their real width and height", "lighthouse:unsized-images": "Give pictures their real width and height", "cat:content:heading_skip": "Stop pages skipping heading levels", "h1_count": "Add the missing H1", "cat:images:lazy": "Load pictures when scrolled to",
}


def plan(db: Session, b: Business) -> list[dict[str, Any]]:
    """Every audit problem, what the agent can do about it, and what it already did."""
    from . import seo_autopilot as sa
    done = (b.seo_autopilot or {}).get("fixes") or {}
    out, seen = [], set()
    det = _details(db, b)
    for i in sa._issues(db, b):
        code = i.get("code") or ""
        if code in seen:
            continue
        seen.add(code)
        out.append({"code": code, "title": i.get("title"), "level": i.get("level"), "can_fix": code in FIXERS or code in COVERS, "what": FIXERS[code][0] if code in FIXERS else COVERS.get(code),
                    "why_not": None if (code in FIXERS or code in COVERS) else WHY_NOT.get(code, "Needs a developer."), "done": done.get(code), "detail": det.get(code, [])})
    return out


def run(db: Session, b: Business, mode: str) -> dict[str, Any]:
    from . import seo_autopilot as sa
    say = lambda t: sa.progress(db, b, t)  # noqa: E731
    say("Connecting to the site's code repository")
    dep = _site(db, b)
    dep.check()
    say("Reading the list of files")
    paths = dep.list_paths()
    ctx = {"b": b, "paths": paths, "read": dep.read}
    say("Checking the audit for problems that can be fixed in code")
    todo = [p for p in plan(db, b) if p["code"] in FIXERS and not p["done"]]
    say(f"{len(todo)} problem{'s' if len(todo) != 1 else ''} to fix in code" if todo else "No code problem is due")
    files: dict[str, str] = {}
    notes, applied = [], []
    before: dict[str, str] = {}
    for p in todo:
        say(f"Fixing: {FIXERS[p['code']][0]}")
        try:
            edit = FIXERS[p["code"]][1](ctx)
        except Skip as exc:
            notes.append(f"{p['title']}: {exc}")
            say(f"Skipped {FIXERS[p['code']][0]}: {str(exc)[:90]}")
            continue
        say(f"Edited {len(edit)} file{'s' if len(edit) != 1 else ''} for: {FIXERS[p['code']][0]}")
        for path, new in edit.items():
            if path not in before:
                before[path] = (dep.read(path) or b"").decode("utf-8", "replace")
            ctx["read"] = (lambda orig, cur: (lambda q: cur[q].encode("utf-8") if q in cur else orig(q)))(dep.read, {**files, path: new})
            files[path] = new
        applied.append(p)
    say("Checking the Growth Plan's sitemap and llms.txt tasks")
    try:
        gfiles, gdone, gnotes = _growth_files(db, b, ctx)
    except Exception as exc:  # noqa: BLE001
        gfiles, gdone, gnotes = {}, [], [f"Growth Plan files: {str(exc)[:100]}"]
    try:
        mfiles, mdone, mnotes = _markup(db, b, ctx, say)
    except Exception as exc:  # noqa: BLE001
        mfiles, mdone, mnotes = {}, [], [f"Headings and alt text: {str(exc)[:100]}"]
    for path, new in mfiles.items():
        if path not in before:
            before[path] = (dep.read(path) or b"").decode("utf-8", "replace")
        files[path] = new
    try:
        hfiles, hdone, _ = _hygiene(db, b, ctx, say)
    except Exception as exc:  # noqa: BLE001
        hfiles, hdone = {}, []
        notes.append(f"Page speed edits: {str(exc)[:100]}")
    for path, new in hfiles.items():
        if path not in before:
            before[path] = (dep.read(path) or b"").decode("utf-8", "replace")
        files[path] = new
    try:
        ctx["read"] = (lambda orig, cur: (lambda q: cur[q].encode("utf-8") if q in cur else orig(q)))(dep.read, {**files, **mfiles, **hfiles})
        ofiles, odone, onotes = _more(db, b, ctx, say)
    except Exception as exc:  # noqa: BLE001
        ofiles, odone, onotes = {}, [], [f"More audit fixes: {str(exc)[:100]}"]
    try:
        ctx["read"] = (lambda orig, cur: (lambda q: cur[q].encode("utf-8") if isinstance(cur.get(q), str) else orig(q)))(dep.read, {**files, **mfiles, **hfiles, **ofiles})
        cfiles, cdone, cnotes = _content(db, b, ctx, say)
        for path, new in cfiles.items():
            if path not in before:
                before[path] = (dep.read(path) or b"").decode("utf-8", "replace")
        ofiles.update(cfiles); odone += cdone; onotes += cnotes
    except Exception as exc:  # noqa: BLE001
        onotes.append(f"Page text: {str(exc)[:100]}")
    try:
        ctx["read"] = (lambda orig, cur: (lambda q: cur[q].encode("utf-8") if isinstance(cur.get(q), str) else orig(q)))(dep.read, {**files, **mfiles, **hfiles, **ofiles})
        sfiles, sdone, snotes = _structure(ctx, say)
        ofiles.update(sfiles); odone += sdone; onotes += snotes
    except Exception as exc:  # noqa: BLE001
        onotes.append(f"Heading levels: {str(exc)[:100]}")
    for path, new in ofiles.items():
        if path not in before and not isinstance(new, bytes):
            before[path] = (dep.read(path) or b"").decode("utf-8", "replace")
        files[path] = new
    hfiles.update(ofiles)
    hdone += odone
    notes += onotes
    mfiles.update(hfiles)
    mdone += hdone
    gfiles.update(mfiles)
    gdone += mdone
    notes += mnotes
    for path, new in gfiles.items():
        if path not in before:
            before[path] = (dep.read(path) or b"").decode("utf-8", "replace")
        files[path] = new
    notes += gnotes
    if not files:
        return {"done": 0, "note": "; ".join(notes)[:300] or "No code fix is due."}
    day = datetime.now(timezone.utc).strftime("%Y%m%d")
    branch = None if mode == "auto" else f"growzen/seo-fixes-{day}"
    msg = "SEO: " + "; ".join([FIXERS[p["code"]][0] for p in applied] + [g["label"] for g in gdone])[:200]
    say(f"Committing {len(files)} file{'s' if len(files) != 1 else ''} to " + (branch or dep.branch))
    result = dep.write({k: (v if isinstance(v, bytes) else v.encode("utf-8")) for k, v in files.items()}, msg, branch=branch)
    fixes = dict((b.seo_autopilot or {}).get("fixes") or {})
    link = f"https://github.com/{dep.repo}/compare/{dep.branch}...{branch}?expand=1" if branch else None
    pr = None
    if branch:  # the pull request is opened for you; when the token cannot, the compare link below does the same in one click
        try:
            body = "Prepared by the SEO autopilot from the site audit.\n\n" + "\n".join(f"- {FIXERS[p['code']][0]} ({p['title']})" for p in applied) + "\n\nNothing is live until this is merged."
            say("Opening a pull request")
            pr = dep.open_pr(branch, msg[:120], body)
        except Exception:  # noqa: BLE001
            pr = None
    for g in gdone:
        fixes[g["code"]] = {"at": _now(), "where": branch or dep.branch, "mode": mode, "compare": pr or link, "pr": pr, "files": sorted(gfiles), "merged": not branch}
    for p in applied:
        fixes[p["code"]] = {"at": _now(), "where": branch or dep.branch, "mode": mode, "compare": pr or link, "pr": pr, "files": sorted(files), "merged": not branch}
    if not branch:
        fixes["_undo"] = {"at": _now(), "message": msg, "before": before}
    b.seo_autopilot = {**(b.seo_autopilot or {}), "fixes": fixes}
    db.add(b)
    db.commit()
    where = (f"on branch {branch} and opened a pull request: {pr} . Review and merge it" if pr else f"on branch {branch}: open {link} and press Create pull request, then merge it") if branch else "on the main branch: the host is rebuilding the site"
    names = [FIXERS[p["code"]][0] for p in applied] + [g["label"] for g in gdone]
    return {"done": len(names), "note": f"{len(names)} fix{'es' if len(names) != 1 else ''} ({', '.join(names)}) committed {where}." + (f" Skipped: {'; '.join(notes)}" if notes else "")}


def undo(db: Session, b: Business) -> str:
    """Put back the files as they were before the last fix committed straight to main."""
    dep = _site(db, b)
    u = ((b.seo_autopilot or {}).get("fixes") or {}).get("_undo")
    if not u:
        raise Skip("There is no fix committed to the main branch to undo.")
    dep.check()
    dep.write({k: v.encode("utf-8") for k, v in u["before"].items()}, "SEO: undo " + u["message"][:80])
    fixes = {k: v for k, v in b.seo_autopilot["fixes"].items() if k != "_undo" and v.get("at") != None and not v.get("merged")}
    b.seo_autopilot = {**b.seo_autopilot, "fixes": fixes}
    db.add(b)
    db.commit()
    return "The files were put back as they were."
