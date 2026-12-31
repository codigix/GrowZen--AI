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
from ..services import site_theme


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


def same_as(b: Any) -> list[str]:
    """The business's own social pages as saved on the project (Facebook address, Instagram name): the 'sameAs' list of its structured data. Nothing is added that the project does not hold."""
    s = getattr(b, "social_accounts", None) or {}
    out = []
    if s.get("facebook"):
        out.append(str(s["facebook"]))
    if s.get("instagram"):
        out.append("https://www.instagram.com/" + str(s["instagram"]).lstrip("@") + "/")
    return out


def _schema_next(ctx: dict[str, Any], nroot: str) -> dict[str, str]:
    """LocalBusiness structured data for a Next.js site: one more JSON-LD script in the root layout, built only from the project's saved profile."""
    b: Business = ctx["b"]
    lay = next((p for p in ctx["paths"] if re.fullmatch(re.escape(nroot) + r"(src/)?app/layout\.(tsx|jsx)", p)), None)
    if not lay:
        raise Skip("No root layout (app/layout.tsx) was found.")
    src = ctx["read"](lay).decode("utf-8", "replace")
    if re.search(r"LocalBusiness|ProfessionalService|\"Store\"", src):
        raise Skip("The root layout already has business structured data.")
    if "</body>" not in src:
        raise Skip("The root layout has no </body>.")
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
    if same_as(b):
        data["sameAs"] = same_as(b)
    lit = json.dumps(data, ensure_ascii=False).replace("<", "\\u003c")
    tag = '        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(' + lit + ') }} />\n'
    i = src.rindex("</body>")
    pre = src[:i].rstrip(" ")
    return {lay: pre + ("" if pre.endswith("\n") else "\n") + tag + "      " + src[i:]}


def _schema(ctx: dict[str, Any]) -> dict[str, str]:
    b: Business = ctx["b"]
    nr = _next_root(ctx["paths"])
    if nr is not None:
        return _schema_next(ctx, nr)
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
    if same_as(b):
        data["sameAs"] = same_as(b)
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


FIXERS = {"no_localbusiness_schema": ("Add LocalBusiness structured data", _schema), "cat:eeat:address": ("Put the business address in the site's structured data (from the project's profile)", _schema), "lighthouse:unused-javascript": ("Load each page's code only when it is opened", _lazy),
          "javascript_only": ("Pre-render the pages", _prerender), "lighthouse:image-delivery-insight": ("Serve Cloudinary images in a smaller format (f_auto,q_auto)", _cloudinary)}
WHY_NOT = {
           "lighthouse:cache-insight": "Cache lifetimes are set by the web server, not the code. This site deploys to nginx: add to its site config  location /assets/ { expires 1y; add_header Cache-Control \"public, immutable\"; }  then reload nginx.",
           "lighthouse:image-delivery-insight": "Images need to be compressed or resized, which needs the image files and a build step.",
           "lighthouse:render-blocking-insight": "Needs a developer to decide which styles and scripts can load later.",
           "lighthouse:cls-culprits-insight": "Needs the images and boxes to get fixed sizes: a design decision per page.",
           "lighthouse:layout-shifts": "Needs the images and boxes to get fixed sizes: a design decision per page.",
           "lighthouse:valid-source-maps": "A build setting, and only matters for debugging.", "lighthouse:errors-in-console": "The errors come from files or addresses the page loads that answer with an error (listed below). If they are in the site's database (for example image links saved in the admin), they are fixed there, not in the code."}


CODE_HOSTS = ("github", "gitlab", "netlify", "ftp", "sftp")  # hosts the code fixes can write to; only GitHub has branches and pull requests to review first


def _site(db: Session, b: Business, any_host: bool = False):
    from ..services import html_deploy as hd, site_changes as sc
    row = sc._integration(db, b)
    dep = hd.for_site(b.website, sc._deploy_of(row)) if row else None
    if dep is None or dep.name not in (CODE_HOSTS if any_host else ("github",)):
        raise Skip("The fix agent needs the site's files connected through GitHub, GitLab, Netlify, FTP or SFTP (Website changes panel)." if any_host else "This step needs the site's files connected through GitHub (Website changes panel).")
    return dep


_DETAILS_KEPT: dict[int, tuple[float, dict[str, list[str]]]] = {}


def _details(db: Session, b: Business) -> dict[str, list[str]]:
    """What the audit measured for each speed problem: the exact files, addresses and sizes behind it, so a person (or a developer) knows where to look."""
    import time as _t
    from sqlalchemy import select as _sel
    from ..models import Audit
    hit = _DETAILS_KEPT.get(b.id)
    if hit and _t.monotonic() - hit[0] < 30:  # one overview asks twice; the audit's result is large
        return hit[1]
    a = db.scalars(_sel(Audit).where(Audit.business_id == b.id, Audit.kind == "technical", Audit.status == "done").order_by(Audit.finished_at.desc(), Audit.id.desc()).limit(1)).first()  # only the technical audit, not the newest of every kind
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
    _DETAILS_KEPT[b.id] = (_t.monotonic(), out)
    return out


def key_file_path(paths: list[str], read) -> str:
    """Where the IndexNow key file must go so it is served at the site root."""
    return _public_dir({"paths": paths, "read": read}) + "{key}.txt"


def place_key_file(db: Session, b: Business, key: str) -> str:
    """Write the IndexNow key file to the connected site (GitHub, GitLab, Netlify, FTP or SFTP). One tiny text file, written straight to the live branch. Returns what happened."""
    dep = _site(db, b, any_host=True)
    paths = dep.list_paths()
    target = key_file_path(paths, dep.read).format(key=key)
    if (dep.read(target) or b"").decode("utf-8", "replace").strip() == key:
        return "The key file is already in the site's files."
    dep.write({target: key.encode("utf-8")}, "SEO: add the IndexNow key file")
    return f"Added the key file ({target}) to the site" + ("; it is live after the next deploy." if getattr(dep, "rebuilds", True) else ".")


GROWTH_FILES = ("fix.xray.llms_txt", "fix.site.sitemap.incomplete")  # Growth Plan tasks whose answer is a file that can be committed to the site


def _next_root(paths: list[str]) -> str | None:
    """'' when the site is a Next.js app at the repository root (next.config.* beside src/app or app), else None."""
    for p in paths:
        m = re.match(r"^(?:(.+)/)?next\.config\.(js|mjs|ts|cjs)$", p)
        if m and "node_modules" not in p:
            return (m.group(1) + "/") if m.group(1) else ""
    return None


def _public_dir(ctx: dict[str, Any]) -> str:
    nr = _next_root(ctx["paths"])
    if nr is not None:  # Next.js serves files from public/ at the site root
        return nr + "public/"
    shell = _shell(ctx["paths"], ctx["read"])
    return (shell.rsplit("/", 1)[0] + "/public/") if "/" in shell else "public/"


def growth_open(db: Session, b: Business) -> list[Any]:
    from ..models import GrowthAction
    from sqlalchemy import select
    return list(db.scalars(select(GrowthAction).where(GrowthAction.business_id == b.id, GrowthAction.area.in_(("seo", "aeo", "geo")), GrowthAction.status.in_(("todo", "failed"))).order_by(GrowthAction.id)))


def _growth_files(db: Session, b: Business, ctx: dict[str, Any]) -> tuple[dict[str, str], list[dict[str, str]], list[str]]:
    """The Growth Plan's file answers (sitemap.xml, robots.txt line, llms.txt) written into the site's public folder. Built by the Growth Plan's own builders from real crawl and profile data."""
    from ..services import growth_solutions as gs
    files: dict[str, str] = {}
    done: list[dict[str, str]] = []
    notes: list[str] = []
    try:
        pub = _public_dir(ctx)
    except Skip as exc:
        return files, done, [str(exc)]
    have = (b.seo_autopilot or {}).get("fixes") or {}
    nroot = _next_root(ctx["paths"])
    generated = {n for n in ("sitemap", "robots") if nroot is not None and any(re.search(r"(^|/)app/" + n + r"\.(ts|js|tsx)$", p) for p in ctx["paths"])}
    for a in growth_open(db, b):
        if not a.key.startswith(GROWTH_FILES) or f"growth:{a.key}" in have:
            continue
        sol = (a.evidence or {}).get("solution") if isinstance(a.evidence, dict) else None
        if not sol:
            sol = gs.build(db, b, a)
        got = False
        for bl in sol.get("blocks") or []:
            lab, text = (bl.get("label") or "").strip(), bl.get("text") or ""
            if lab == "sitemap.xml" and "sitemap" in generated:
                notes.append("sitemap.xml: this Next.js site builds its sitemap from src/app/sitemap.ts, so no static file is added.")
            elif lab == "Add to robots.txt" and "robots" in generated:
                notes.append("robots.txt: this Next.js site builds it from src/app/robots.ts, so no static file is added.")
            elif lab == "sitemap.xml":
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
            from ..services import ai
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


_RENT_TSX = """import { useEffect, useState } from "react";
import { useParams, Navigate, Link } from "react-router-dom";
import SEO from "../../components/common/SEO";
import ProductCard, { ProductCardSkeleton } from "../../components/common/ProductCard";
import { getProducts } from "../../services/api";
import pages from "../../seo-category.json";

type Entry = { category: string; title: string; description: string; h1: string };

/* One page for one shop category (written by the SEO agent). Edit src/seo-category.json to change its title, description and heading. */
const RentCategory = () => {
  const { slug = "" } = useParams<{ slug: string }>();
  const entry = (pages as Record<string, Entry>)[slug];
  const [items, setItems] = useState<any[] | null>(null);
  useEffect(() => {
    if (!entry) return;
    getProducts()
      .then((r: any) => setItems((Array.isArray(r) ? r : r?.products || []).filter((p: any) => p.category === entry.category)))
      .catch(() => setItems([]));
  }, [entry?.category]);
  if (!entry) return <Navigate to="/products" replace />;
  return (
    <div className="bg-white min-h-screen py-24 px-6 lg:px-10">
      <SEO title={entry.title} description={entry.description} />
      <div className="max-w-7xl mx-auto">
        <h1 className="text-2xl sm:text-3xl font-light text-primary mb-2">{entry.h1}</h1>
        <p className="text-sm text-primary/60 mb-8"><Link to="/products" className="underline">See all outfits</Link></p>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
          {items === null && [0, 1, 2, 3].map((i) => <ProductCardSkeleton key={i} />)}
          {(items || []).map((product: any) => (
            <ProductCard
              key={product.id}
              id={product.id}
              name={product.name}
              category={product.category}
              price={Number(product.price)}
              rating={product.rating || 5.0}
              imageUrl={product.imageUrl}
              shortDescription={product.description}
              designer={product.designer}
              size={(() => {
                const size = product.size;
                const parsed = Array.isArray(size) ? size : (typeof size === "string" && size.startsWith("[") ? JSON.parse(size) : [size]);
                return Array.isArray(parsed) ? parsed[0] : parsed;
              })()}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

export default RentCategory;
"""


def _slug(name: str) -> str:
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", name.lower())).strip("-")


def _category_pages(db: Session, b: Business, ctx: dict[str, Any], say) -> tuple[dict[str, Any], list[dict[str, str]], list[str]]:
    """A page of its own (/rent/<category>/) for each shop category that has items and a tracked keyword. Until now the category keywords pointed at
    /products/?category=X, an address the shop's listing page does not even read, so every such address showed the same unfiltered page.
    The page reads its products from the shop's own API; its title, description and heading come from the keyword plan, written once into src/seo-category.json."""
    import json
    from urllib.parse import unquote, urlsplit, parse_qs
    import httpx
    from sqlalchemy import select
    from ..models import Keyword, PagePlan
    from ..services import ai, agent_profile
    paths = ctx["paths"]
    app = next((p for p in paths if re.search(r"(^|/)src/App\.(tsx|jsx)$", p)), None)
    if not app or not b.website:
        return {}, [], []
    root = app.rsplit("/src/", 1)[0] + "/src/" if "/src/" in app else "src/"
    data_path, page_path = root + "seo-category.json", root + "pages/products/RentCategory.tsx"
    raw = ctx["read"](data_path)
    try:
        have = json.loads(raw.decode("utf-8")) if raw else {}
    except Exception:  # noqa: BLE001
        have = {}
    site = b.website.rstrip("/")
    try:
        prods = httpx.get(site + "/api/products", timeout=20).json()
        prods = prods if isinstance(prods, list) else prods.get("products", [])
    except Exception:  # noqa: BLE001
        return {}, [], ["Category pages: the shop's product list could not be read, so none were made"]
    with_items = {str(x.get("category")) for x in prods if x.get("category")}
    kws = db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True))).all()
    todo: list[tuple[str, str, Any]] = []
    for k in kws:
        q = parse_qs(urlsplit(k.target_url or "").query).get("category")
        if not q:
            continue
        cat = unquote(q[0])
        sl = _slug(cat)
        if cat in with_items and sl and sl not in have and not any(t[0] == sl for t in todo):
            todo.append((sl, cat, k))
    todo = todo[:10]
    if not todo:
        return {}, [], ["Category pages: every category with items and a keyword already has its page"]
    say(f"Making {len(todo)} category page{'s' if len(todo) != 1 else ''}")
    out = dict(have)
    with agent_profile.active(b):
        for sl, cat, k in todo:
            title, desc, h1 = f"{cat} on Rent in Wagholi, Pune", "", f"{cat} on rent"
            try:
                r = ai.complete_json(
                    "You write the title, meta description and heading of one product-category page of a clothing and jewellery rental shop. Use only the facts given; never invent prices, years, offers or delivery promises. "
                    'Reply with JSON only: {"title":"30 to 60 characters, the keyword near the start, no brand name","description":"120 to 155 characters, a plain invitation to browse and book","h1":"a short natural heading containing the keyword"}.',
                    json.dumps({"business": b.name, "category": cat, "main_keyword": k.keyword}), max_tokens=300)
                title = str(r.get("title") or title).strip()[:70]
                desc = str(r.get("description") or "").strip()[:160]
                h1 = str(r.get("h1") or h1).strip()[:90]
            except Exception:  # noqa: BLE001
                desc = f"Browse {cat.lower()} available on rent at {b.name} in Wagholi, Pune. Pick your outfit and book it for your occasion."
            out[sl] = {"category": cat, "title": title, "description": desc, "h1": h1}
            url = f"{site}/rent/{sl}/"
            plan = db.scalar(select(PagePlan).where(PagePlan.business_id == b.id, PagePlan.url == url))
            body = {"primary": {"keyword": k.keyword, "volume": 0, "competition": "UNSPECIFIED"}, "secondary": [], "title": title, "description": desc, "h1": h1}
            if plan:
                plan.plan = body
            else:
                db.add(PagePlan(business_id=b.id, url=url, plan=body, status="done"))  # the page reads its text from src/seo-category.json, so no separate website change is needed
            k.target_url = url
        db.commit()
    files: dict[str, Any] = {data_path: json.dumps(out, indent=2, ensure_ascii=False) + "\n"}
    if not ctx["read"](page_path):
        files[page_path] = _RENT_TSX.replace("\\\\", "\\")
    t = (ctx["read"](app) or b"").decode("utf-8", "replace")
    if "RentCategory" not in t:
        t = re.sub(r"(const ProductListing = lazy\([^\n]*\);)", r'\1\nconst RentCategory = lazy(() => import("./pages/products/RentCategory"));', t, 1)
        t = re.sub(r'(\s*)(<Route path="/products" element=\{<ProductListing />\} />)', r'\1\2\1<Route path="/rent/:slug" element={<RentCategory />} />', t, 1)
        files[app] = t
    pre = next((p for p in paths if p.endswith("scripts/prerender.mjs")), None)
    if pre:
        pt = (ctx["read"](pre) or b"").decode("utf-8", "replace")
        if "seo-category.json" not in pt and "\nconst types = {" in pt:
            pt = pt.replace("\nconst types = {", "\n// growzen: category pages (/rent/<category>) come from src/seo-category.json\ntry { for (const s of Object.keys(JSON.parse(fs.readFileSync('src/seo-category.json', 'utf8')))) routes.push('/rent/' + s); } catch { /* none yet */ }\n\nconst types = {", 1)
            files[pre] = pt
    sm = next((p for p in paths if p.endswith("public/sitemap.xml")), None)
    if sm:
        st = (ctx["read"](sm) or b"").decode("utf-8", "replace")
        add = "".join(f"  <url><loc>{site}/rent/{sl}/</loc></url>\n" for sl, _c, _k in todo if f"/rent/{sl}/" not in st)
        if add and "</urlset>" in st:
            files[sm] = st.replace("</urlset>", add + "</urlset>", 1)
    n = len(todo)
    return files, [{"code": "pages:category", "label": f"Make {n} category page{'s' if n != 1 else ''} (/rent/…)"}], []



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
    try:  # the IndexNow key file: the search engines accept submissions only when the site serves it
        from ..services import indexing
        key = indexing.setting(ctx["db"], ctx["b"]).indexnow_key if ctx.get("db") is not None else None
        pub = next((p.rsplit("/", 1)[0] for p in ctx["paths"] if re.search(r"(^|/)public/robots\.txt$", p)), None)
        if key and pub and not any(p.endswith(f"/{key}.txt") for p in ctx["paths"]):
            files[f"{pub}/{key}.txt"] = key
            done.append({"code": "indexing:key_file", "label": "Add the IndexNow key file"})
    except Exception:  # noqa: BLE001
        pass
    c = _sitemap_clean(ctx, files, say)
    if c:
        done.append({"code": "sitemap:clean", "label": f"Take {c} filter and admin address{'es' if c != 1 else ''} out of the sitemap"})
    done.extend(_server_settings(ctx, files, say))
    done.extend(_ai_signals(ctx, files, say))
    if _llms_file(ctx, files, say):
        done.append({"code": "geo:llms_txt", "label": "Write llms.txt for AI assistants"})
    done.extend(_site_extras(ctx, files, say))
    if _html_lang(ctx, files, say):
        done.append({"code": "markup:html_lang", "label": "Set the page language on the <html> tag"})
    done.extend(_filter_canonical(ctx, files, say))
    if _category_links(ctx, files, say):
        done.append({"code": "links:categories", "label": "Link the category pages from every page"})
    k = _blog_sitemap(ctx, files, say)
    if k:
        done.append({"code": "sitemap:blog_posts", "label": f"Add {k} blog post{'s' if k != 1 else ''} to the sitemap"})
    k2 = _product_sitemap(ctx, files, say)
    if k2:
        done.append({"code": "sitemap:products", "label": f"Add {k2} product page{'s' if k2 != 1 else ''} to the sitemap"})
    m = _legal_seo(ctx, files, say)
    if m:
        done.append({"code": "markup:legal_seo", "label": f"Give {m} policy page{'s' if m != 1 else ''} their own title and description"})
    n = _dimensions(ctx, files, say)
    if n:
        done.append({"code": "markup:img_size", "label": f"Give {n} image{'s' if n != 1 else ''} their real width and height"})
    k = _heading_order(ctx, files, say)
    if k:
        done.append({"code": "markup:heading_order", "label": f"Fix skipped heading levels in {k} component{'s' if k != 1 else ''}"})
    if _fit_meta(ctx, files, say):
        done.append({"code": "markup:fit_meta", "label": "Keep every title within 60 characters and every description within 160"})
    if _product_prerender(ctx, files, say):
        done.append({"code": "prerender:products", "label": "Pre-render each product page so it has its own title and description"})
    n = _image_attrs(ctx, files, say)
    if n:
        done.append({"code": "markup:img_attrs", "label": f"Give {n} image tag{'s' if n != 1 else ''} width and height so the page does not jump"})
    if ctx.get("db") is not None:
        n = _alt_fill(ctx["db"], ctx["b"], ctx, files, say)
        if n:
            done.append({"code": "markup:alt_fill", "label": f"Write alt text for {n} picture{'s' if n != 1 else ''}"})
    return files, done, notes


_LINKS_TSX = """import { Link } from "react-router-dom";
import cats from "../../seo-category.json";

type Cat = { category?: string };

/* Written by the SEO agent: a link to every category page, on every page, so Google can reach them. The list is src/seo-category.json. */
export default function CategoryLinks() {
  const items = Object.entries(cats as Record<string, Cat>);
  if (!items.length) return null;
  return (
    <nav aria-label="Browse by category" className="max-w-5xl mx-auto px-4 py-6 text-sm">
      <h2 className="text-base font-medium text-gray-900 mb-3">Browse by category</h2>
      <ul className="flex flex-wrap gap-x-5 gap-y-2">
        {items.map(([slug, c]) => (
          <li key={slug}><Link to={`/rent/${slug}/`} className="text-gray-700 hover:underline">{c.category || slug} on rent</Link></li>
        ))}
      </ul>
    </nav>
  );
}
"""


def _category_links(ctx: dict[str, Any], files: dict[str, str], say) -> int:
    """Internal links to the category pages from every page: Google only gives time to pages it can reach by links. A small component placed next to the page text before the footer."""
    paths = ctx["paths"]
    app = next((p for p in paths if re.search(r"(^|/)src/App\.(tsx|jsx)$", p)), None)
    seoc = next((p for p in paths if p.endswith("components/layout/SeoContent.tsx")), None)
    cat_json = next((p for p in paths if p.endswith("src/seo-category.json")), None)
    if not (app and seoc and cat_json):
        return 0
    comp0 = seoc.rsplit("/", 1)[0] + "/CategoryLinks.tsx"
    cur0 = ctx["read"](comp0)
    cur0 = cur0.decode("utf-8", "replace") if isinstance(cur0, bytes) else (cur0 or "")
    if site_theme.needs_upgrade(cur0):  # written earlier in the plain look: restyle it to this site once
        files[comp0] = site_theme.links_tsx(ctx)
        say("Restyled the category links to match the site")
        return 1
    t = files.get(app)
    if t is None:
        r = ctx["read"](app)
        t = r.decode("utf-8", "replace") if isinstance(r, bytes) else (r or "")
    if "CategoryLinks" in t or "<SeoContent />" not in t:
        return 0
    comp = seoc.rsplit("/", 1)[0] + "/CategoryLinks.tsx"
    rel = "./" + comp.split("/src/", 1)[1].rsplit(".", 1)[0]
    imp = re.search(r"^import SeoContent from [^\n]+;?$", t, re.M)
    if not imp:
        return 0
    t = t[:imp.end()] + f'\nimport CategoryLinks from "{rel}";' + t[imp.end():]
    t = t.replace("<SeoContent />", "<SeoContent /><CategoryLinks />", 1)
    files[app] = t
    files[comp] = site_theme.links_tsx(ctx)
    say("Linked the category pages from every page")
    return 1


def _legal_seo(ctx: dict[str, Any], files: dict[str, str], say) -> int:
    """Terms, privacy and refund pages that have no <SEO> component keep the home page's title and a canonical address pointing at the home page: give each its own."""
    from ..services import site_changes as sc
    b = ctx.get("b")
    paths = ctx["paths"]
    app = next((p for p in paths if re.search(r"(^|/)src/App\.(tsx|jsx)$", p)), None)
    seo = next((p for p in paths if re.search(r"(^|/)src/components/(common/)?SEO\.(tsx|jsx)$", p)), None)
    if not app or not seo or b is None:
        return 0
    rd = lambda p: (lambda r: r.decode("utf-8", "replace") if isinstance(r, bytes) else (r or ""))(ctx["read"](p))  # noqa: E731
    app_src = rd(app)
    name = (b.name or "the shop").strip()
    pages = {"/terms": ("Terms and Conditions", f"The terms and conditions for renting outfits and jewellery from {name}."),
             "/privacy-policy": ("Privacy Policy", f"How {name} collects, uses and protects your personal information."),
             "/return-refund": ("Return and Refund Policy", f"How returns, late returns and refunds work when you rent from {name}.")}
    n = 0
    for route, (title, desc) in pages.items():
        f = sc._route_file(None, app_src, app, route, paths)
        if not f:
            continue
        src = files.get(f) or rd(f)
        if re.search(r"<SEO\b", src):
            continue
        try:
            new = sc._edit_seo_component(src, title, desc)
        except RuntimeError:
            continue
        if "@@SEO@@" in new:
            a, c = f.rsplit("/", 1)[0].split("/"), seo.rsplit(".", 1)[0].split("/")
            while a and c and a[0] == c[0] and len(c) > 1:
                a, c = a[1:], c[1:]
            new = new.replace("@@SEO@@", ("../" * len(a) or "./") + "/".join(c))
        files[f] = new
        n += 1
    if n:
        say(f"Gave {n} policy page{'s' if n != 1 else ''} their own title and description")
    return n


def _sitemap_clean(ctx: dict[str, Any], files: dict[str, str], say) -> int:
    """Addresses that must not be in a sitemap: filter links (?category=…, ?gender=…) show the same page and the same title as the list page, and /admin pages are private. They are what the audit counts as "duplicate titles"."""
    sm = next((p for p in ctx["paths"] if p.endswith("public/sitemap.xml")), None)
    if not sm:
        return 0
    raw = files.get(sm)
    if raw is None:
        r0 = ctx["read"](sm)
        raw = r0.decode("utf-8", "replace") if isinstance(r0, bytes) else (r0 or "")
    pat = re.compile(r"[ \t]*<url>\s*<loc>[^<]*(?:\?|/admin)[^<]*</loc>.*?</url>[ \t]*\n?", re.S | re.I)
    n = len(pat.findall(raw))
    m = 0
    try:  # pages taken off the website must leave the sitemap too (the audit finds them: removed_pages)
        from ..services import removed_pages
        gone = removed_pages.gone_urls(ctx["b"]) if ctx.get("b") is not None else set()
    except Exception:  # noqa: BLE001
        gone = set()
    cur = pat.sub("", raw)
    if gone:
        def _drop(mo):
            nonlocal m
            if mo.group(1).strip().rstrip("/").lower() in gone:
                m += 1
                return ""
            return mo.group(0)
        cur = re.sub(r"[ \t]*<url>\s*<loc>([^<]*)</loc>.*?</url>[ \t]*\n?", _drop, cur, flags=re.S | re.I)
    if not n and not m:
        return 0
    files[sm] = cur
    if n:
        say(f"Took {n} filter and admin address{'es' if n != 1 else ''} out of the sitemap")
    if m:
        say(f"Took {m} removed page{'s' if m != 1 else ''} out of the sitemap")
    return n + m


_FILTER_MW = """import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// A list page with a filter on it (/blog?tag=Seo, ?page=2, ?q=...) repeats the list. Its canonical address is the list page without the filter.
const FILTERS = %s;
const SITE = %s;

export function middleware(req: NextRequest) {
  const res = NextResponse.next();
  const url = req.nextUrl;
  if ([...url.searchParams.keys()].some((k) => FILTERS.includes(k.toLowerCase()))) {
    res.headers.set("Link", `<${SITE}${url.pathname}>; rel="canonical"`);
  }
  return res;
}

export const config = { matcher: ["/((?!_next|api|.*\\\\..*).*)"] };
"""


_LANG = {"english": "en", "hindi": "hi", "marathi": "mr", "gujarati": "gu", "tamil": "ta", "telugu": "te", "kannada": "kn", "bengali": "bn", "punjabi": "pa", "urdu": "ur", "malayalam": "ml", "spanish": "es", "french": "fr", "german": "de", "arabic": "ar", "portuguese": "pt"}


def _html_lang(ctx: dict[str, Any], files: dict[str, str], say) -> int:
    """lang on the <html> tag, from the language the project profile names (the first one). Nothing is written when the profile names none or the tag already has it."""
    b = ctx.get("b")
    first = re.split(r"[,/;&]| and ", (getattr(b, "languages", None) or "").lower())[0].strip() if b else ""
    code = _LANG.get(first)
    if not code:
        return 0
    n = 0
    for p in ctx["paths"]:
        if not re.search(r"(^|/)(index\.html|src/app/layout\.(tsx|jsx)|app/layout\.(tsx|jsx))$", p) or "node_modules" in p:
            continue
        t = files.get(p)
        if t is None:
            r = ctx["read"](p)
            t = r.decode("utf-8", "replace") if isinstance(r, bytes) else (r or "")
        m = re.search(r"<html\b([^>]*)>", t)
        if not m or re.search(r"\blang\s*=", m.group(1)) or "{...props}" in m.group(1):
            continue
        files[p] = t[:m.start()] + f'<html lang="{code}"{m.group(1)}>' + t[m.end():]
        n += 1
    if n:
        say(f"Page language ({code}) set on {n} file{'s' if n != 1 else ''}")
    return n


def _filter_canonical(ctx: dict[str, Any], files: dict[str, str], say) -> list[dict[str, str]]:
    """Next.js: filtered list views (/blog?tag=x) answer with a canonical pointing at the list page, so Google keeps one page instead of one per filter. A middleware file, so no page code is edited; an existing middleware is never touched."""
    import json as _json
    from ..services import crawler
    b = ctx.get("b")
    root = _next_root(ctx["paths"])
    if b is None or not b.website or root is None:
        return []
    if any(re.fullmatch(re.escape(root) + r"(src/)?middleware\.(ts|js)", p) for p in ctx["paths"]):
        return []
    target = root + ("src/" if any(p.startswith(root + "src/app/") or p.startswith(root + "src/pages/") for p in ctx["paths"]) else "") + "middleware.ts"
    if target in files:
        return []
    from urllib.parse import urlparse
    u = urlparse(b.website if "://" in b.website else "https://" + b.website)
    files[target] = _FILTER_MW % (_json.dumps(sorted(crawler.FILTER_PARAMS)), _json.dumps(f"{u.scheme}://{u.netloc}"))
    say("Added the canonical for filtered list views")
    return [{"code": "indexing:filter_canonical", "label": "Point filtered list views (?tag=, ?page=) at the list page with a canonical"}]


def _site_extras(ctx: dict[str, Any], files: dict[str, str], say) -> list[dict[str, str]]:
    """security.txt (the project's saved contact e-mail) and a web app manifest (its name and the site's own start page). Only what the profile says: with no contact e-mail there is no security.txt, and no icons are listed that the site does not have."""
    import json as _json
    from datetime import datetime, timedelta, timezone
    b = ctx.get("b")
    done: list[dict[str, str]] = []
    if b is None or not b.website:
        return done
    pub = next((p.rsplit("/", 1)[0] + "/" for p in ctx["paths"] if re.search(r"(^|/)public/robots\.txt$", p)), None)
    if not pub:
        return done
    site = b.website.rstrip("/")

    def have(path: str) -> bool:
        return path in files or any(p == path for p in ctx["paths"])
    mail = (getattr(b, "contact_email", None) or "").strip()
    if mail and "@" in mail and not have(pub + ".well-known/security.txt"):
        exp = (datetime.now(timezone.utc) + timedelta(days=365)).strftime("%Y-%m-%dT%H:%M:%SZ")
        files[pub + ".well-known/security.txt"] = f"Contact: mailto:{mail}\nExpires: {exp}\nCanonical: {site}/.well-known/security.txt\nPreferred-Languages: en\n"
        say("Wrote security.txt")
        done.append({"code": "site:security_txt", "label": "Add security.txt with the project's contact e-mail"})
    if not any(have(pub + n) for n in ("manifest.webmanifest", "manifest.json", "site.webmanifest")):
        icons = [{"src": "/" + n, "sizes": z, "type": "image/png"} for n, z in (("android-chrome-192x192.png", "192x192"), ("android-chrome-512x512.png", "512x512")) if have(pub + n)]
        man = {"name": b.name, "short_name": b.name[:12], "start_url": "/", "display": "browser", **({"icons": icons} if icons else {})}
        files[pub + "manifest.webmanifest"] = _json.dumps(man, indent=2) + "\n"
        try:  # the page shell points to it (a single-page app); other kinds of site are told in the note
            shell = _shell(ctx["paths"], ctx["read"])
            raw = files.get(shell)
            if raw is None:
                r0 = ctx["read"](shell)
                raw = r0.decode("utf-8", "replace") if isinstance(r0, bytes) else (r0 or "")
            if 'rel="manifest"' not in raw and "</head>" in raw:
                files[shell] = raw.replace("</head>", '  <link rel="manifest" href="/manifest.webmanifest" />\n  </head>', 1)
        except Skip:
            pass
        say("Wrote the web app manifest")
        done.append({"code": "site:manifest", "label": "Add a web app manifest"})
    return done


def _llms_file(ctx: dict[str, Any], files: dict[str, str], say) -> int:
    """llms.txt, the plain-text guide to the site for AI assistants. Built from the profile and from each sitemap page's LIVE title and description (read now, so a stale crawl of the empty page shell cannot spoil it).
    Written when the file is missing or when the page list or text changed."""
    import html as _html
    import httpx
    from concurrent.futures import ThreadPoolExecutor
    from ..services import growth_solutions as gs
    b, db = ctx.get("b"), ctx.get("db")
    if b is None or db is None or not b.website:
        return 0
    paths = ctx["paths"]
    pub = next((p.rsplit("/", 1)[0] + "/" for p in paths if re.search(r"(^|/)public/robots\.txt$", p)), None)
    if not pub:
        return 0
    smp = files.get(pub + "sitemap.xml")
    if smp is None:
        r0 = ctx["read"](pub + "sitemap.xml")
        smp = r0.decode("utf-8", "replace") if isinstance(r0, bytes) else (r0 or "")
    urls = [u for u in re.findall(r"<loc>([^<]+)</loc>", smp) if "?" not in u and "/admin" not in u][:30]
    site = b.website.rstrip("/")
    def one(u: str):
        try:
            h = httpx.get(u, timeout=15, follow_redirects=True).text
            t = re.search(r"<title[^>]*>([^<]*)", h)
            d = re.search(r'<meta name="description" content="([^"]*)"', h)
            return u, _html.unescape((t.group(1) if t else "").strip()), _html.unescape((d.group(1) if d else "").strip())
        except Exception:  # noqa: BLE001
            return u, "", ""
    with ThreadPoolExecutor(max_workers=6) as ex:
        rows = [r for r in ex.map(one, urls) if r[1]]
    if len(rows) < 3 or len({r[1] for r in rows}) * 2 <= len(rows):
        return 0  # the live pages do not yet have their own titles: nothing true to list
    first = re.split(r"(?<=[.!?])\s", " ".join((b.description or "").split()))[0] if (b.description or "").strip() else ""
    blurb = (first[:200] or ((b.primary_category or "Local business") + (" in " + b.city if b.city else "")))
    lines = [f"# {b.name}", "", f"> {blurb}", ""]
    facts = [x for x in (f"Address: {b.address}" if b.address else "", f"Phone: {b.phone}" if b.phone else "", f"Website: {site}") if x]
    lines += ["## Contact"] + [f"- {f}" for f in facts] + [""]
    try:
        from sqlalchemy import select
        from ..models import CatalogItem
        svc = gs._services(b, list(db.scalars(select(CatalogItem).where(CatalogItem.business_id == b.id))))
    except Exception:  # noqa: BLE001
        svc = []
    if svc:
        lines += ["## Services"] + [f"- {x}" for x in svc[:15]] + [""]
    lines += ["## Key pages"] + [f"- [{t[:70]}]({u}){': ' + d[:110] if d else ''}" for u, t, d in rows] + [""]
    text = "\n".join(lines).rstrip() + "\n"
    cur = ctx["read"](pub + "llms.txt")
    cur_t = cur.decode("utf-8", "replace") if isinstance(cur, bytes) else (cur or "")
    if cur_t == text:
        return 0
    files[pub + "llms.txt"] = text
    say("Wrote llms.txt for AI assistants")
    return 1


_SEOC_V2 = r"""import { useLocation } from "react-router-dom";
import content from "../../seo-content.json";

type Faq = { q: string; a: string };
type Entry = { intro?: string[]; faq?: Faq[]; author?: string; updated?: string };

const isoDate = (v?: string) => {
  if (!v) return "";
  const d = new Date(v + " UTC");
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
};

/* Written by the SEO agent from the shop's own categories. Edit src/seo-content.json to change the text. */
export default function SeoContent() {
  const { pathname } = useLocation();
  const key = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const e = (content as Record<string, Entry>)[key];
  if (!e) return null;
  const faq = e.faq || [];
  const date = isoDate(e.updated);
  const ld = JSON.stringify([
    ...(faq.length ? [{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(f => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }] : []),
    { "@context": "https://schema.org", "@type": "WebPage", url: window.location.origin + pathname, ...(e.author ? { author: { "@type": "Organization", name: e.author } } : {}), ...(date ? { dateModified: date, datePublished: date } : {}) },
  ]);
  return (
    <section className="max-w-5xl mx-auto px-4 py-10 text-sm text-gray-600 leading-relaxed">
      {(e.intro || []).map((t, i) => <p key={i} className="mb-3">{t}</p>)}
      {faq.length > 0 && (
        <div className="mt-6">
          <h2 className="text-base font-medium text-gray-900 mb-3">Frequently asked questions</h2>
          {faq.map((f, i) => (
            <details key={i} className="border-b border-gray-200 py-2">
              <summary className="cursor-pointer"><h3 className="inline text-sm font-normal text-gray-900">{f.q}</h3></summary>
              <p className="mt-1">{f.a}</p>
            </details>
          ))}
        </div>
      )}
      {(e.author || date) && (
        <p className="mt-6 text-xs text-gray-500">
          {e.author ? <>Written by <span rel="author">{e.author}</span></> : null}
          {e.author && date ? " \u00b7 " : ""}
          {date ? <>Last updated <time dateTime={date}>{e.updated}</time></> : null}
        </p>
      )}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ld }} />
    </section>
  );
}
"""


def _ai_signals(ctx: dict[str, Any], files: dict[str, str], say) -> list[dict[str, str]]:
    """What the Page X-Ray asks for on the home page that a content block alone does not give: question headings, a dated and named author in the markup (<time>, WebPage schema, meta author),
    a <main> landmark, and a home page HTML small enough to read (product pictures stored as base64 text in the shop's database are left out of the pre-rendered copy; visitors still get them)."""
    b = ctx.get("b")
    paths = ctx["paths"]
    done: list[dict[str, str]] = []
    rd = lambda p: (lambda r: r.decode("utf-8", "replace") if isinstance(r, bytes) else (r or ""))(ctx["read"](p))  # noqa: E731
    seoc = next((p for p in paths if p.endswith("components/layout/SeoContent.tsx")), None)
    cur_s = (files.get(seoc) or rd(seoc)) if seoc else ""
    if seoc and ("<time" not in cur_s or site_theme.needs_upgrade(cur_s)):
        files[seoc] = site_theme.seoc_tsx(ctx)
        done.append({"code": "aeo:markup", "label": "Mark up the author, the date and the questions in the page text"})
    app = next((p for p in paths if re.search(r"(^|/)src/App\.(tsx|jsx)$", p)), None)
    if app:
        t = files.get(app) or rd(app)
        has_main = "<main" in t or any(re.search(r"<main\b", rd(p)) for p in paths if re.search(r"src/(pages|components)/.*\.(tsx|jsx)$", p) and "admin" not in p.lower())
        m = re.search(r"(\n[ \t]*)(<Suspense\b[^>]*>[\s\S]*?</Suspense>)", t)
        if m and not has_main:
            files[app] = t[:m.start()] + m.group(1) + "<main id=\"main\">" + m.group(1) + m.group(2) + m.group(1) + "</main>" + t[m.end():]
            done.append({"code": "a11y:main", "label": "Wrap the page content in a <main> landmark"})
    idx = next((p for p in paths if re.fullmatch(r"(.*/)?index\.html", p) and "public" not in p and "dist" not in p), None)
    if idx and b is not None:
        t = files.get(idx) or rd(idx)
        if 'name="author"' not in t and "</head>" in t:
            files[idx] = t.replace('<meta name="viewport"', f'<meta name="author" content="{(b.name or "").replace(chr(34), "")}" />\n    <meta name="viewport"', 1)
            done.append({"code": "aeo:author_meta", "label": "Name the author in the page head"})
    pre = next((p for p in paths if p.endswith("scripts/prerender.mjs")), None)
    if pre:
        t = files.get(pre) or rd(pre)
        if "growzen: lighter html" not in t and "const text = await page.evaluate" in t:
            t = t.replace("    const text = await page.evaluate", "    // growzen: lighter html. Pictures stored as base64 text in the shop data would make the saved page megabytes long: keep a 1px placeholder, the app loads the real pictures in the browser\n    html = html.replace(/(\\ssrc=\")data:image\\/[a-z0-9.+-]+;base64,[A-Za-z0-9+\\/=]{3000,}\"/g, '$1data:image/gif;base64,R0lGODlhAQABAAAAACw=\"');\n    const text = await page.evaluate", 1)
            t = t.replace("    const html = ('<!DOCTYPE html>'", "    let html = ('<!DOCTYPE html>'", 1)
            files[pre] = t
            done.append({"code": "sxo:light_html", "label": "Keep the pre-rendered pages light (no pictures stored as text)"})
    if done:
        say("Marked up the home page for AI answers and reading")
    return done


_NGINX_HEADERS = """# Security headers, prepared by the SEO autopilot and installed by the deploy workflow (included inside the site's HTTPS server block).
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "SAMEORIGIN" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=(self)" always;
add_header Content-Security-Policy "default-src 'self' https: data: blob:; script-src 'self' 'unsafe-inline' https:; style-src 'self' 'unsafe-inline' https:; img-src 'self' data: blob: https: http:; font-src 'self' data: https:; connect-src 'self' https:; frame-ancestors 'self'; object-src 'none'; base-uri 'self'" always;
"""

_NGINX_CACHE = """# Long cache for the built files (their names change with every build). Installed by the deploy workflow.
location /assets/ {
    expires 1y;
    add_header Cache-Control "public, immutable";
}
"""

_WF_MARK = "growzen-server-settings"
_WF_SSH_SCRIPT = r"""            set +e
            DIR=__DIR__/deploy
            SN=/etc/nginx/snippets
            CONF=$(grep -rl "__DOMAIN__" /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null | head -1)
            if [ -z "$CONF" ]; then echo "growzen: no nginx site file mentions the domain, server settings not applied"; exit 0; fi
            sudo mkdir -p $SN
            apply() {
              name="$1"
              [ -f "$DIR/$name.conf" ] || return 0
              sudo cp "$DIR/$name.conf" "$SN/growzen-$name.conf" || { echo "growzen: cannot write $SN (needs sudo), $name not applied"; return 0; }
              if ! grep -q "growzen-$name.conf" "$CONF"; then
                sudo cp "$CONF" "$CONF.growzen.bak" || { echo "growzen: cannot back up $CONF"; return 0; }
                awk -v inc="    include $SN/growzen-$name.conf;" '{print} /ssl_certificate_key/ && !d {print inc; d=1}' "$CONF.growzen.bak" > /tmp/growzen-site.new 2>/dev/null
                if [ -s /tmp/growzen-site.new ] && grep -q "growzen-$name.conf" /tmp/growzen-site.new; then sudo cp /tmp/growzen-site.new "$CONF"; else echo "growzen: no HTTPS block found in $CONF, $name not applied"; return 0; fi
              fi
              if sudo nginx -t >/dev/null 2>&1; then echo "growzen: $name applied"; else echo "growzen: nginx test failed, undoing $name"; [ -f "$CONF.growzen.bak" ] && sudo cp "$CONF.growzen.bak" "$CONF"; sudo rm -f "$SN/growzen-$name.conf"; fi
            }
            apply nginx-headers
            apply nginx-cache
            exit 0
"""


def _server_settings(ctx: dict[str, Any], files: dict[str, str], say) -> list[dict[str, str]]:
    """Security headers and cache lifetimes are nginx settings, so the deploy workflow installs them: two small files in deploy/ are uploaded on every deploy and included in the site's HTTPS block.
    Safe by design: the step never fails the deploy, backs the nginx file up, runs `nginx -t` and puts the old file back when the test fails."""
    paths = ctx["paths"]
    wf = next((p for p in paths if p == ".github/workflows/deploy.yml" or re.fullmatch(r"\.github/workflows/[^/]*deploy[^/]*\.ya?ml", p)), None)
    if not wf:
        return []
    rd = lambda p: (lambda r: r.decode("utf-8", "replace") if isinstance(r, bytes) else (r or ""))(ctx["read"](p))  # noqa: E731
    done: list[dict[str, str]] = []
    for name, text in (("deploy/nginx-headers.conf", _NGINX_HEADERS), ("deploy/nginx-cache.conf", _NGINX_CACHE)):
        if rd(name) != text:
            files[name] = text
            done.append({"code": "server:file", "label": f"Write {name}"})
    t = rd(wf)
    if _WF_MARK not in t:
        m = re.search(r"(\n[ \t]*- name: [^\n]*Restart Services[^\n]*\n[ \t]*uses: appleboy/ssh-action@[^\n]*\n[ \t]*with:\n)((?:[ \t]+[^\n]*\n)+)", t)
        if not m:
            return done
        with_block = m.group(2)
        pick = lambda k: re.search(r"^[ \t]*" + k + r":[^\n]*$", with_block, re.M)  # noqa: E731
        host, user, key = pick("host"), pick("username"), pick("key")
        if not (host and user and key):
            return done
        site_dir = re.search(r"/var/www/[\w.-]+", t)  # the folder this site is deployed to, read from its own workflow; and its own domain from the project
        from urllib.parse import urlparse
        site = (ctx["b"].website if ctx.get("b") is not None else "") or ""
        domain = re.sub(r"^www\.", "", urlparse(site if "://" in site else "https://" + site).netloc.lower()) if site else ""
        if not site_dir or not domain:
            return done  # nothing is written about a server folder or domain that the project and its workflow do not name
        ind = re.match(r"[ \t]*", with_block).group(0)
        ln = lambda x: ind + x.group(0).strip() + "\n"  # noqa: E731
        step = (f"\n      - name: 📄 Upload server settings ({_WF_MARK})\n        continue-on-error: true\n        uses: appleboy/scp-action@v0.1.7\n        with:\n"
                + ln(host) + ln(user) + ln(key)
                + f'{ind}source: "deploy/nginx-headers.conf,deploy/nginx-cache.conf"\n{ind}target: "{site_dir.group(0)}"\n{ind}rm: false\n'
                + f"\n      - name: 🛡️ Apply server settings ({_WF_MARK})\n        continue-on-error: true\n        uses: appleboy/ssh-action@v1.0.3\n        with:\n"
                + ln(host) + ln(user) + ln(key) + f"{ind}script: |\n" + _WF_SSH_SCRIPT.replace("__DIR__", site_dir.group(0)).replace("__DOMAIN__", domain))
        files[wf] = t[:m.start()] + step + t[m.start():]
        done.append({"code": "server:workflow", "label": "Add the server-settings step to the deploy workflow"})
    if done:
        say("Set up the server settings (security headers, cache) through the deploy workflow")
    b, db = ctx.get("b"), ctx.get("db")
    if b is not None and db is not None and not (b.seo_autopilot or {}).get("server_pipeline") and (_WF_MARK in t or "server:workflow" in {d["code"] for d in done}):
        b.seo_autopilot = {**(b.seo_autopilot or {}), "server_pipeline": True}  # the Growth Plan list now shows these tasks as the agent's own
        db.commit()
    return done


def _blog_sitemap(ctx: dict[str, Any], files: dict[str, str], say) -> int:
    """Published blog posts (read from the site's own blog list) that the static sitemap.xml does not list, so Google can find them."""
    import httpx
    b = ctx.get("b")
    sm = next((p for p in ctx["paths"] if p.endswith("public/sitemap.xml")), None)
    if not sm or b is None or not b.website:
        return 0
    site = b.website.rstrip("/")
    try:
        r = httpx.get(site + "/api/blogs", timeout=20, follow_redirects=True)
        posts = r.json() if r.status_code == 200 else []
    except Exception:  # noqa: BLE001
        return 0
    posts = posts.get("data", []) if isinstance(posts, dict) else posts
    raw = files.get(sm)
    if raw is None:
        r0 = ctx["read"](sm)
        raw = r0.decode("utf-8", "replace") if isinstance(r0, bytes) else (r0 or "")
    add = "".join(f"  <url><loc>{site}/blog/{x['slug']}/</loc></url>\n" for x in posts if isinstance(x, dict) and x.get("slug") and x.get("isPublished") is not False and f"/blog/{x['slug']}/" not in raw)
    if not add or "</urlset>" not in raw:
        return 0
    files[sm] = raw.replace("</urlset>", add + "</urlset>", 1)
    n = add.count("<url>")
    say(f"Added {n} blog post{'s' if n != 1 else ''} to the sitemap")
    return n


def _product_sitemap(ctx: dict[str, Any], files: dict[str, str], say) -> int:
    """Product pages (read from the site's own product list) that the static sitemap.xml does not list. They are pre-rendered, so each has its own title and text."""
    import httpx
    b = ctx.get("b")
    sm = next((p for p in ctx["paths"] if p.endswith("public/sitemap.xml")), None)
    if not sm or b is None or not b.website or not any(p.endswith("scripts/prerender.mjs") for p in ctx["paths"]):
        return 0
    site = b.website.rstrip("/")
    try:
        r = httpx.get(site + "/api/products", timeout=20, follow_redirects=True)
        items = r.json() if r.status_code == 200 else []
    except Exception:  # noqa: BLE001
        return 0
    items = items.get("data", []) if isinstance(items, dict) else items
    raw = files.get(sm)
    if raw is None:
        r0 = ctx["read"](sm)
        raw = r0.decode("utf-8", "replace") if isinstance(r0, bytes) else (r0 or "")
    add = "".join(f"  <url><loc>{site}/product/{x['id']}/</loc></url>\n" for x in items if isinstance(x, dict) and x.get("id") is not None and re.fullmatch(r"[0-9A-Za-z-]+", str(x["id"])) and f"/product/{x['id']}/" not in raw)
    if not add or "</urlset>" not in raw:
        return 0
    files[sm] = raw.replace("</urlset>", add + "</urlset>", 1)
    n = add.count("<url>")
    say(f"Added {n} product page{'s' if n != 1 else ''} to the sitemap")
    return n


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


def _heading_order(ctx: dict[str, Any], files: dict[str, str], say) -> int:
    """Heading levels that skip (H1 then H3, H2 then H4) in the HTML the site really sends, found on the live pages and traced to the component that writes the heading.
    The offending heading and the headings below it in the same file move up by the size of the gap, so the outline in that component stays as nested as it was."""
    import httpx
    site = (ctx["b"].website or "").rstrip("/")
    if not site:
        return 0
    urls = [site + "/"]
    try:
        sm = httpx.get(site + "/sitemap.xml", timeout=10, follow_redirects=True).text
        urls += [u for u in re.findall(r"<loc>([^<]+)</loc>", sm) if "?" not in u and u.rstrip("/") != site][:10]
    except Exception:  # noqa: BLE001
        pass
    found: dict[str, int] = {}  # heading text -> level it should have
    extra_h1: set[str] = set()  # a second H1 on a page: the page keeps its first one, the others become H2
    for u in urls:
        try:
            html = httpx.get(u, timeout=12, follow_redirects=True).text
        except Exception:  # noqa: BLE001
            continue
        html = re.sub(r"<(script|style)\b.*?</\1>", "", html, flags=re.S)
        prev = 1  # a heading before the page's H1 (a drawer, a menu) is brought to level 2
        seen_h1 = False
        for m in re.finditer(r"<h([1-6])\b[^>]*>(.*?)</h\1>", html, re.S):
            lvl = int(m.group(1))
            text = " ".join(re.sub(r"<[^>]+>", "", m.group(2)).split())
            if lvl == 1:
                if seen_h1 and text and "{" not in text:
                    extra_h1.add(text[:60])
                seen_h1 = True
            if lvl > prev + 1 and text and "{" not in text:
                found.setdefault(text[:60], prev + 1)
                lvl = prev + 1
            prev = lvl
    if not found and not extra_h1:
        return 0
    n = 0
    for p in ctx["paths"]:
        if not re.search(r"(^|/)src/.+\.(tsx|jsx)$", p) or "/admin/" in p or "node_modules" in p:
            continue
        t = files.get(p)
        if t is None:
            r = ctx["read"](p)
            t = r.decode("utf-8", "replace") if isinstance(r, bytes) else (r or "")
        new = t
        for text in extra_h1:  # the heading's own tags only: its opening <h1 and the next </h1>
            m1 = re.search(r"<h1\b([^>]*)>(\s*" + re.escape(text.split(" (")[0]) + r"[\s\S]*?)</h1>", new)
            if m1 and "<h1" not in m1.group(2):
                new = new[:m1.start()] + f"<h2{m1.group(1)}>{m1.group(2)}</h2>" + new[m1.end():]
        for text, want in found.items():
            m = re.search(r"<h([2-6])\b[^>]*>\s*" + re.escape(text.split(" (")[0]), new)
            if not m:
                continue
            have = int(m.group(1))
            if have <= want:
                continue
            delta = have - want
            def bump(mm: re.Match) -> str:
                lv = int(mm.group(2))
                return f"<{mm.group(1)}h{lv - delta}" if lv >= have and lv - delta >= 2 else mm.group(0)
            new = re.sub(r"(</?)h([2-6])(?=[\s>])", lambda mm: (mm.group(1) + "h" + str(int(mm.group(2)) - delta)) if int(mm.group(2)) >= have and int(mm.group(2)) - delta >= 2 else mm.group(0), new)
        if new != t:
            files[p] = new
            n += 1
    if n:
        say(f"Heading levels fixed in {n} component{'s' if n != 1 else ''} (the live pages skipped a level)")
    return n


_FIT_MARK = "growzen: fit title and description"
_FIT_JS = """  // growzen: fit title and description (only a backstop for an over-long title: it cuts at 65 characters and 170 for a description, the same limits the safety check allows, so it never shortens what the meta engine approved; cut at a word)
  const fit = (t: string, n: number) => {
    if (t.length <= n) return t;
    const cut = t.slice(0, n + 1);
    const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf(': '), cut.lastIndexOf(' '));
    let out = (stop > n * 0.6 ? cut.slice(0, stop) : t.slice(0, n)).replace(/[\\s,:;\\-\u2013|]+$/, '');
    out = out.replace(/(\\s+(and|or|for|to|of|the|a|an|in|on|with|at|by|how|your|our))+$/i, '').replace(/[\\s,:;\\-\u2013|]+$/, '');
    return out;
  };
  const brandTail = ` | ${siteName}`;
  const plainTitle = fullTitle.replace(new RegExp('\\\\s*[|\\\\-\u2013]\\\\s*' + siteName + '$', 'i'), '');
  const shownTitle = !title ? fullTitle : fit(plainTitle, 65 - brandTail.length) + brandTail;
  const metaDesc = description ? fit(description, 170) : description;
"""


def _fit_meta(ctx: dict[str, Any], files: dict[str, str], say) -> int:
    """SEO.tsx is the one place every page's <title> and meta description pass through: it cuts a title over 65 characters with the brand
    (at a word) and a description over 170 (the safety check's limits), so a long product, blog or category name can no longer break the limits."""
    path = next((p for p in ctx["paths"] if re.search(r"(^|/)src/components/common/SEO\.tsx$", p)), None)
    if not path:
        return 0
    t = files.get(path) or (ctx["read"](path) or b"").decode("utf-8", "replace")
    if _FIT_MARK in t or "const fullTitle" not in t or "const siteName" not in t:
        return 0
    m = re.search(r"  // Add the brand once.*?;\n", t, re.S)
    if not m:
        return 0
    t = t[:m.end()] + _FIT_JS + t[m.end():]
    t = t.replace("<title>{fullTitle}</title>", "<title>{shownTitle}</title>")
    t = t.replace("{description && <meta name=\"description\" content={description} />}", "{metaDesc && <meta name=\"description\" content={metaDesc} />}")
    t = t.replace("<meta property=\"og:title\" content={ogTitle || fullTitle} />", "<meta property=\"og:title\" content={ogTitle || shownTitle} />")
    t = t.replace("(ogDescription || description) && <meta property=\"og:description\" content={ogDescription || description} />", "(ogDescription || metaDesc) && <meta property=\"og:description\" content={ogDescription || metaDesc} />")
    t = t.replace("<meta name=\"twitter:title\" content={twitterTitle || fullTitle} />", "<meta name=\"twitter:title\" content={twitterTitle || shownTitle} />")
    t = t.replace("(twitterDescription || description) && (", "(twitterDescription || metaDesc) && (").replace("content={twitterDescription || description}", "content={twitterDescription || metaDesc}")
    if "shownTitle}</title>" not in t:
        return 0
    files[path] = t
    say("Over-long titles (65+) and descriptions (170+) are cut at a word where every page's tags are written")
    return 1


_PRODUCT_PRERENDER = """
// growzen: product pages (/product/<id>) come from the live site's product API, so each has its own title, text and schema in the HTML
try {
  const r = await fetch(LIVE + '/api/products');
  const items = r.ok ? await r.json() : [];
  for (const p of Array.isArray(items) ? items : []) if (p && p.id != null && /^[0-9a-z-]+$/i.test(String(p.id))) routes.push('/product/' + p.id);
} catch { /* the product pages are simply not pre-rendered this time */ }
"""


def _product_prerender(ctx: dict[str, Any], files: dict[str, str], say) -> int:
    path = next((p for p in ctx["paths"] if p.endswith("scripts/prerender.mjs")), None)
    if not path:
        return 0
    t = files.get(path) or (ctx["read"](path) or b"").decode("utf-8", "replace")
    if "/api/products" in t or "// growzen: category pages" not in t:
        return 0
    i = t.index("// growzen: category pages")
    j = t.index("\n", t.index("catch", i)) + 1
    files[path] = t[:j] + _PRODUCT_PRERENDER + t[j:]
    say("Product pages are added to the pre-render step")
    return 1


_STR_CONST = re.compile(r"""^\s*(?:export\s+)?const\s+([A-Za-z_]\w*)\s*(?::\s*string\s*)?=\s*["'](https?://[^"']+)["']""", re.M)
_IMP_ASSET = re.compile(r"""^import\s+([A-Za-z_]\w*)\s+from\s+["']([^"']+\.(?:png|jpe?g|webp|gif))["']""", re.M)
_PUBLIC_PAGE = re.compile(r"(^|/)src/.+\.(tsx|jsx)$")


def _image_attrs(ctx: dict[str, Any], files: dict[str, str], say) -> int:
    """Width and height on every public <img> that lacks them (the audit's "images without width and height").
    1) A picture whose address is a constant or an imported file in the code: its real size is measured and written.
    2) The shared OptimizedImage component: default size, which a page's own width/height still overrides.
    3) A picture that fills a box set by its CSS (w-full with h-full or a fixed height): attributes only tell the browser the picture's shape, so it can reserve the space; a nominal 4:5 shape is written."""
    import io
    import posixpath
    import httpx
    from PIL import Image
    paths = set(ctx["paths"])
    seen: dict[str, tuple[int, int] | None] = {}

    def size(key: str, loader) -> tuple[int, int] | None:
        if key not in seen:
            try:
                seen[key] = Image.open(io.BytesIO(loader())).size
            except Exception:  # noqa: BLE001
                seen[key] = None
        return seen[key]

    def url_bytes(u: str) -> bytes:
        c = httpx.get(u, timeout=10, follow_redirects=True)
        if c.status_code != 200:
            raise ValueError(c.status_code)
        return c.content

    measured = nominal = shared = 0
    for p in sorted(paths):
        if not _PUBLIC_PAGE.search(p) or "node_modules" in p or re.search(r"(^|/)(admin|Admin)", p.split("src/", 1)[-1]) or "/admin/" in p:
            continue
        raw = files.get(p)
        if raw is None:
            r = ctx["read"](p)
            raw = r.decode("utf-8", "replace") if isinstance(r, bytes) else (r or "")
        if "<img" not in raw:
            continue
        consts: dict[str, tuple[str, str]] = {m.group(1): ("url", m.group(2)) for m in _STR_CONST.finditer(raw)}
        for m in _IMP_ASSET.finditer(raw):
            consts[m.group(1)] = ("file", posixpath.normpath(posixpath.join(posixpath.dirname(p), m.group(2))))
        out, last = [], 0
        for m in _IMG.finditer(raw):
            tag = m.group(0)
            if re.search(r"\s(width|height)\s*=", tag):
                continue
            wh = None
            kind = ""
            if "{...props}" in tag:
                new = tag.replace("{...props}", 'width="800" height="1000" {...props}', 1)
                out.append(raw[last:m.start()] + new); last = m.end(); shared += 1
                continue
            if "{..." in tag:
                continue
            sm = re.search(r"\ssrc=\{\s*([A-Za-z_]\w*)\s*\}", tag)
            if sm and sm.group(1) in consts:
                how, ref = consts[sm.group(1)]
                if how == "url":
                    wh = size(ref, lambda ref=ref: url_bytes(ref))
                elif ref in paths:
                    wh = size(ref, lambda ref=ref: ctx["read"](ref))
                kind = "m"
            if not wh:
                cls = re.search(r"""className=(?:"([^"]*)"|\{`([^`]*)`\})""", tag)
                c = (cls.group(1) or cls.group(2) or "") if cls else ""
                if re.search(r"\bw-full\b", c) and re.search(r"\bh-(full|\[[^\]]+\]|\d+)\b", c) and not re.search(r"\bw-auto\b|\bh-auto\b", c):
                    wh, kind = (800, 1000), "n"
            if not wh:
                continue
            new = tag.replace("<img", f'<img width="{wh[0]}" height="{wh[1]}"', 1)
            out.append(raw[last:m.start()] + new); last = m.end()
            if kind == "m":
                measured += 1
            else:
                nominal += 1
        if out:
            files[p] = "".join(out) + raw[last:]
    total = measured + nominal + shared
    if total:
        say(f"Width and height added to {total} picture tag{'s' if total != 1 else ''} ({measured} measured, {shared} in the shared image component, {nominal} filling a fixed box)")
    return total


def _alt_fill(db: Session, b: Business, ctx: dict[str, Any], files: dict[str, str], say) -> int:
    """Public images with an empty or missing alt attribute whose picture is content (the audit counts an empty alt as missing).
    The edit is one attribute; the AI writes only the text, from the code around the picture. Cap of 24 a run (the rest follow on the next runs)."""
    todo: list[tuple[str, re.Match]] = []
    texts: dict[str, str] = {}
    for p in ctx["paths"]:
        if not _PUBLIC_PAGE.search(p) or "node_modules" in p or "/admin/" in p or "/Admin" in p:
            continue
        raw = files.get(p)
        if raw is None:
            r = ctx["read"](p)
            raw = r.decode("utf-8", "replace") if isinstance(r, bytes) else (r or "")
        if "<img" not in raw:
            continue
        texts[p] = raw
        for m in _IMG.finditer(raw):
            tag = m.group(0)
            if "{..." in tag or not re.search(r"\ssrc=", tag):
                continue
            if re.search(r"""\salt=\{""", tag) or re.search(r"""\salt=["'][^"']+["']""", tag):
                continue
            if re.search(r"""\saria-hidden=""", tag) or re.search(r"\brole=[\"']presentation", tag):
                continue
            todo.append((p, m))
    todo = todo[:24]
    if not todo:
        return 0
    say(f"Writing alt text for {len(todo)} picture{'s' if len(todo) != 1 else ''} with AI")
    from ..services import ai
    items = [{"i": i, "file": p.rsplit("/", 1)[-1], "tag": " ".join(m.group(0).split())[:260], "around": " ".join(texts[p][max(0, m.start() - 600):m.start()].split())[-500:], "after": " ".join(texts[p][m.end():m.end() + 250].split())}
             for i, (p, m) in enumerate(todo)]
    try:
        out = ai.complete_json("You write alt text for website images. Describe what the picture shows from the code around it (the step or card it belongs to). 4 to 14 words, plain, no quotes, never start with 'image of' or 'picture of'. Reply with JSON only: {\"alts\":[{\"i\":0,\"alt\":\"...\"}]}",
                               json.dumps({"business": b.name, "about": (b.description or "")[:300], "images": items}, ensure_ascii=False), max_tokens=3200)
        alts = {int(x["i"]): " ".join(str(x.get("alt", "")).replace('"', "").replace("{", "").replace("}", "").split())[:120] for x in out.get("alts", []) if "i" in x}
    except Exception as exc:  # noqa: BLE001
        say(f"Alt text: the AI did not answer ({str(exc)[:80]})")
        return 0
    n = 0
    by_file: dict[str, list[tuple[int, re.Match]]] = {}
    for i, (p, m) in enumerate(todo):
        by_file.setdefault(p, []).append((i, m))
    for p, lst in by_file.items():
        t = texts[p]
        for i, m in sorted(lst, key=lambda x: -x[1].start()):
            alt = alts.get(i)
            if not alt:
                continue
            tag = m.group(0)
            new = re.sub(r"""\salt=(["'])\1""", f' alt="{alt}"', tag, count=1) if re.search(r"""\salt=(["'])\1""", tag) else tag.replace("<img", f'<img alt="{alt}"', 1)
            t = t[:m.start()] + new + t[m.end():]
            n += 1
        files[p] = t
    if n:
        say(f"Alt text added to {n} picture{'s' if n != 1 else ''}")
    return n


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


def _content_next(db: Session, b: Business, ctx: dict[str, Any], say) -> tuple[dict[str, Any], list[dict[str, str]], list[str]]:
    """Visible page text for a Next.js site: the AI writes an answer paragraph, questions and an author line for each planned page from the project's own facts; they are stored in
    seo-content.json and one small client component, mounted once in the public layout, shows the text that belongs to the page's address (it is part of the server-rendered HTML)."""
    import json
    from urllib.parse import urlsplit
    from sqlalchemy import select
    from ..models import PagePlan
    from . import fix_extras as fx
    if ctx.get("mode") == "auto":  # AI-written text on public pages is read by a person first: it goes out as a pull request, never straight to the live site
        return {}, [], ["Page text for the Next.js site is written only while code fixes are set to 'Ask me first', so you read it in the pull request before it goes live."]
    paths = ctx["paths"]
    layout = fx.next_layout(paths)
    if not layout:
        return {}, [], ["Page text: no layout file found in the Next.js app"]
    root = fx.next_root(paths)
    data_path, comp_path = root + "seo-content.json", root + "components/SeoContent.tsx"
    raw = ctx["read"](data_path)
    try:
        have = json.loads(raw.decode("utf-8")) if raw else {}
    except Exception:  # noqa: BLE001
        have = {}
    todo = []
    for pl in db.scalars(select(PagePlan).where(PagePlan.business_id == b.id)).all():
        path = urlsplit(pl.url).path.rstrip("/") or "/"
        if path in have or re.search(r"/(admin|checkout|login|cart|account|search|thank)", path) or re.search(r"\[|\]", path) or (pl.plan or {}).get("new_page"):
            continue
        if (pl.plan or {}).get("primary"):
            todo.append((path, pl.plan or {}))
    todo = todo[:8]
    mount = fx.mount_seo_content((ctx["read"](layout) or b"").decode("utf-8", "replace"), layout, comp_path) if not (ctx["read"](comp_path)) else None
    if not todo and mount is None:
        return {}, [], ["Page text: every planned page already has its text"]
    say(f"Writing the text for {len(todo)} page{'s' if len(todo) != 1 else ''}")
    out = _page_texts(b, todo, have, set(), set())
    n = len(out) - len(have)
    if not n:
        return {}, [], ["Page text: the AI could not write the text this time; it tries again next run"]
    files: dict[str, Any] = {data_path: json.dumps(out, indent=2, ensure_ascii=False) + "\n"}
    if not ctx["read"](comp_path):
        files[comp_path] = fx.NEXT_SEO_COMPONENT
        if mount:
            files[layout] = mount
    return files, [{"code": "content:page_text", "label": f"Write the text, questions and author for {n} page{'s' if n != 1 else ''} (Next.js)"}], []


def _page_texts(b: Business, todo: list, have: dict, own_intro: set, own_faq: set) -> dict:
    """The AI writes the visible text of each planned page (intro, questions, author, date) from the project's own facts only. Returns `have` plus the new entries."""
    import json
    from datetime import date
    from ..services import ai, agent_profile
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
                intro = [] if path in own_intro else intro
                faq = [] if path in own_faq else faq
                if intro or faq:
                    out[path] = {"intro": intro, "faq": faq, "author": b.name, "updated": date.today().strftime("%d %B %Y")}
            except Exception:  # noqa: BLE001
                continue
    return out


def _content(db: Session, b: Business, ctx: dict[str, Any], say) -> tuple[dict[str, Any], list[dict[str, str]], list[str]]:
    """Thin pages: real text for each page the agent planned (an introduction and questions with FAQPage data, an author and a date).
    The text is written by the AI from the shop's own categories and the project brief; it is stored in src/seo-content.json and shown by one small component placed before the footer."""
    import json
    from datetime import date
    from urllib.parse import urlsplit
    from sqlalchemy import select
    from ..models import PagePlan
    from ..services import ai, agent_profile
    paths = ctx["paths"]
    app = next((p for p in paths if re.search(r"(^|/)src/App\.(tsx|jsx)$", p)), None)
    if not app:
        if _next_root(paths) is not None:
            return _content_next(db, b, ctx, say)
        return {}, [], ["Page text: no App file found"]
    root = app.rsplit("/src/", 1)[0] + "/src/" if "/src/" in app else "src/"
    data_path, comp_path = root + "seo-content.json", root + "components/layout/SeoContent.tsx"
    raw = ctx["read"](data_path)
    try:
        have = json.loads(raw.decode("utf-8")) if raw else {}
    except Exception:  # noqa: BLE001
        have = {}
    from ..services import content_audit
    own = content_audit.own_sections(ctx)  # sections a page already has (questions, text about the business, category list): they are updated, a second one is never added
    own_faq = {k_ for k_, s_ in own.items() if s_.get("faq")}
    own_intro = {k_ for k_, s_ in own.items() if s_.get("intro")}
    cleaned = 0
    for k_, v_ in list(have.items()):
        if not isinstance(v_, dict):
            continue
        if k_ in own_faq and v_.get("faq"):
            v_.pop("faq", None)
            cleaned += 1
        if k_ in own_intro and v_.get("intro"):
            v_.pop("intro", None)
            cleaned += 1
        if k_ in own and own[k_].get("categories") and v_.get("links") is not False:
            v_["links"] = False
            cleaned += 1
        if not v_.get("intro") and not v_.get("faq") and v_.get("links") is not False:
            have.pop(k_, None)
    plans = db.scalars(select(PagePlan).where(PagePlan.business_id == b.id)).all()
    todo = []
    for pl in plans:
        path = urlsplit(pl.url).path.rstrip("/") or "/"
        if path in have or (path in own_faq and path in own_intro) or re.search(r"/(admin|checkout|login|cart)", path) or path.startswith("/products/") and len(path) > 10:
            continue
        pp = pl.plan or {}
        if pp.get("primary"):
            todo.append((path, pp))
    todo = todo[:8]
    if not todo:
        if cleaned:
            return {data_path: json.dumps(have, indent=2, ensure_ascii=False) + "\n"}, [{"code": "content:no_double_faq", "label": f"Remove {cleaned} duplicate section{'s' if cleaned != 1 else ''} the site already has on its own"}], []
        return {}, [], ["Page text: every planned page already has its text"]
    say(f"Writing the text for {len(todo)} page{'s' if len(todo) != 1 else ''}")
    out = _page_texts(b, todo, have, own_intro, own_faq)
    if len(out) == len(have) and not cleaned:
        return {}, [], ["Page text: the AI could not write the text this time; it tries again next run"]
    files: dict[str, Any] = {data_path: json.dumps(out, indent=2, ensure_ascii=False) + "\n"}
    if not ctx["read"](comp_path):
        files[comp_path] = site_theme.seoc_tsx(ctx)
    t = (ctx["read"](app) or b"").decode("utf-8", "replace")
    if "SeoContent" not in t and "<Footer" in t:
        t = re.sub(r'(import Footer from "[^"]+";)', r'\1\nimport SeoContent from "./components/layout/SeoContent";', t, 1)
        t = re.sub(r"(&&\s*)<Footer\s*/>", r"\1<><SeoContent /><Footer /></>", t, 1) if re.search(r"&&\s*<Footer\s*/>", t) else t.replace("<Footer", "<SeoContent />\n        <Footer", 1)
        files[app] = t
    n = len(out) - len(have)
    done_ = [{"code": "content:page_text", "label": f"Write the text, questions and author for {n} page{'s' if n != 1 else ''}"}] if n else []
    if cleaned:
        done_.append({"code": "content:no_double_faq", "label": f"Remove {cleaned} duplicate section{'s' if cleaned != 1 else ''} the site already has on its own"})
    return files, done_, []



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
    from . import fix_extras as fx, engine as sa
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
                from ..services import page_tags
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
            from ..services import ai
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
    from . import fix_extras as fx
    cur = lambda p: (files.get(p) if isinstance(files.get(p), str) else (ctx["read"](p) or b"").decode("utf-8", "replace"))  # noqa: E731 - a file as this run has already changed it
    if "cat:geo:mcp" in codes:
        put(fx.agent_card(b, _public_dir(ctx), ctx["paths"]), "geo:agent_card", "Publish an agent card (/.well-known/agent-card.json) from the project's own profile")
    if "lighthouse:render-blocking-insight" in codes:
        new_d, n_d = fx.defer_scripts(ctx["paths"], cur)
        put(new_d, "audit:defer_scripts", f"Load {n_d} script{'s' if n_d != 1 else ''} after the page shows (defer)")
    if "cat:geo:agents_md" in codes:
        put(fx.agents_md(b, _public_dir(ctx), ctx["paths"]), "geo:agents_md", "Publish AGENTS.md (a guide for AI agents) from the project's own profile")
    if "lighthouse:valid-source-maps" in codes:
        new, why = fx.source_maps(ctx["paths"], cur)
        put(new, "audit:source_maps", "Ship source maps with the production build")
        notes += [why] if why else []
    if codes & {"lighthouse:cls-culprits-insight", "lighthouse:layout-shifts"}:
        put(fx.layout_shift(ctx["paths"], cur), "audit:layout_shift", "Keep pictures their shape while loading and show text while fonts load")
    if any(k.endswith(("fix.xray.author", "fix.xray.eeat")) for k in {a.key for a in growth_open(db, b)}):
        put(fx.author_meta(b, ctx["paths"], cur), "aeo:author_next", "Name the author in the page head (Next.js layout)")
    if "http_error" in codes or _broken_targets(db, b):
        new, rn = _redirects(db, b, ctx, cur, sa)
        put(new, "audit:redirects", "Redirect addresses that no longer work to the page's live address (301)")
        notes += rn
    if codes & {"title_length", "cat:content:dup_meta", "missing_meta_description", "duplicate_titles"} and _next_root(ctx["paths"]) is not None:
        first = re.split(r"(?<=[.!?])\s", (b.description or "").strip())[0][:110] if b.description else ""
        filler = first or f"{b.name}" + (f" in {b.city}" if getattr(b, "city", None) else "")
        put(fx.fit_all_templates(ctx["paths"], cur, filler), "audit:template_meta", "Fit the titles and descriptions made by page templates ([slug] pages) to search lengths")
    if "missing_canonical" in codes and _next_root(ctx["paths"]) is not None and b.website:
        from urllib.parse import urlparse as _up
        _u = _up(b.website if "://" in b.website else "https://" + b.website)
        put(fx.fit_all_templates(ctx["paths"], cur, "", origin=f"{_u.scheme}://{_u.netloc}", canonical_only=True), "audit:template_canonical", "Add a canonical address to the [slug] page templates")
    if "no_viewport" in codes:
        put(fx.viewport(ctx["paths"], cur), "audit:viewport", "Add the mobile viewport tag to every page template")
    if "robots_blocks_all" in codes:
        new, why = fx.robots_open(ctx["paths"], cur)
        put(new, "audit:robots_open", "Lift the block on all crawlers in robots.txt")
        notes += [why] if why else []
    if "noindex" in codes:
        import re as _re2
        from urllib.parse import urlsplit
        from ..models import PagePlan
        planned = {urlsplit(u).path or "/" for u in db.scalars(select(PagePlan.url).where(PagePlan.business_id == b.id))}
        bad = [m.group(1) for i in sa._issues(db, b) if i.get("code") == "noindex" and (m := _re2.match(r"(\S+) has noindex", str(i.get("title") or "")))]
        new, nn = fx.noindex_pages(bad, planned, ctx["paths"], cur)
        put(new, "audit:noindex", "Take noindex off the public pages planned to rank")
        notes += nn
    if "lighthouse:errors-in-console" in codes:
        import re as _re
        notes += fx.console_pointers(_details(db, b).get("lighthouse:errors-in-console", []), ctx["paths"], ctx["read"], _re.sub(r"^https?://(www\.)?", "", b.website or "").strip("/"))
    return files, done, notes


def _broken_targets(db: Session, b: Business) -> list[str]:
    """Addresses of this site that other sites link to and that no longer load (the backlink audit's "target page broken")."""
    from urllib.parse import urlsplit
    try:
        from ..backlinks import hub
        dom = hub.own_domain(db, b.id)
        if not dom:
            return []
        return list(dict.fromkeys((urlsplit(bl.target_url).path or "/") for bl, _pg, _sd in hub._rows(db, dom, {"BROKEN_TARGET"}, 500)))
    except Exception:  # noqa: BLE001 - no backlink data: the audit's own 404 list is used
        db.rollback()
        return []


def redirect_pairs(db: Session, b: Business, sa) -> tuple[dict[str, str], list[str]]:
    """{old address: live address} for addresses that answer 404 now and have exactly one live page with the same last segment, and the addresses left unmatched.
    Both ends are checked live first: an address that works is never touched."""
    import re as _re
    from urllib.parse import urlsplit
    from sqlalchemy import select as _select
    from ..models import PagePlan
    from . import fix_extras as fx
    from ..services import site_changes as sc
    base = (b.website or "").rstrip("/")
    cand = [m.group(1) for i in sa._issues(db, b) if i.get("code") == "http_error" and (m := _re.match(r"(\S+) returns 404", str(i.get("title") or "")))] + _broken_targets(db, b)
    live = {urlsplit(u).path.rstrip("/") or "/" for u in db.scalars(_select(PagePlan.url).where(PagePlan.business_id == b.id)) if urlsplit(u).path.strip("/")}
    gone = []
    for p in list(dict.fromkeys(cand))[:60]:
        try:
            if p.strip("/") and sc.read_live(base + p).get("status") == 404:
                gone.append(p)
        except Exception:  # noqa: BLE001 - not reachable now: not judged
            continue
    pairs, left = fx.match_redirects(gone, live)
    ok: dict[str, str] = {}
    for old, new in pairs.items():
        try:
            if sc.read_live(base + new).get("status") == 200:
                ok[old] = new
            else:
                left.append(old)
        except Exception:  # noqa: BLE001
            left.append(old)
    return ok, left


def _redirects(db: Session, b: Business, ctx: dict[str, Any], cur, sa) -> tuple[dict[str, str], list[str]]:
    """301 redirects written into the site's code for the pairs `redirect_pairs` finds."""
    from . import fix_extras as fx
    ok, left = redirect_pairs(db, b, sa)
    new, why = fx.redirect_edits(ok, ctx["paths"], cur)
    notes = [why] if why else []
    if left:
        notes.append(f"Redirects: {len(left)} address{'es' if len(left) != 1 else ''} that no longer load ha{'ve' if len(left) != 1 else 's'} no single matching live page (e.g. {', '.join(left[:3])}). Choose where each should go; nothing was guessed.")
    return new, notes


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
    "cat:links:empty_links": "Name icon-only links", "lighthouse:render-blocking-insight": "Load fonts without blocking and defer plain scripts on pages with no inline script", "lighthouse:image-delivery-insight": "Resize and compress pictures",
    "lighthouse:total-byte-weight": "Cap picture width", "cat:structured:breadcrumb": "Add breadcrumb data", "cat:structured:schema": "Add structured data",
    "cat:security:hsts": "Prepare the server settings file (paste once in nginx)", "cat:security:nosniff": "Prepare the server settings file (paste once in nginx)",
    "cat:security:csp": "Prepare the server settings file (paste once in nginx)", "cat:security:referrer": "Prepare the server settings file (paste once in nginx)",
    "cat:security:frame": "Prepare the server settings file (paste once in nginx)", "lighthouse:cache-insight": "Prepare the server settings file (paste once in nginx)",
    "noindex": "Take noindex off the public pages planned to rank (login, admin, cart, search, tag and category pages are left alone)", "robots_blocks_all": "Lift the block on all crawlers in robots.txt",
    "no_viewport": "Add the mobile viewport tag to every page template", "http_error": "Redirect addresses that no longer work to the page's live address (301); the rest are listed",
    "cat:geo:agents_md": "Publish AGENTS.md (a guide for AI agents) from the project's own profile", "cat:geo:mcp": "Publish an agent card from the project's own profile", "lighthouse:valid-source-maps": "Ship source maps with the production build",
    "lighthouse:cls-culprits-insight": "Keep pictures their shape while loading and show text while fonts load", "lighthouse:layout-shifts": "Keep pictures their shape while loading and show text while fonts load",
    "missing_canonical": "Add a canonical address to the [slug] page templates (Next.js)", "duplicate_titles": "Write a different title for each page", "title_length": "Rewrite the long title", "cat:content:dup_meta": "Write a different description for each page",
    "missing_alt": "Write alt text", "cat:images:dimensions": "Give pictures their real width and height", "lighthouse:unsized-images": "Give pictures their real width and height", "cat:content:heading_skip": "Stop pages skipping heading levels", "h1_count": "Add the missing H1", "cat:images:lazy": "Load pictures when scrolled to",
}


AUDIT_CODES = {  # what a step records as done  ->  the audit problems it answers (the problem tracker follows the audit's own codes)
    "audit:robots_open": ["robots_blocks_all"], "audit:viewport": ["no_viewport"], "audit:noindex": ["noindex"], "audit:redirects": ["http_error"],
    "audit:source_maps": ["lighthouse:valid-source-maps"], "audit:layout_shift": ["lighthouse:cls-culprits-insight", "lighthouse:layout-shifts"],
    "geo:agent_card": ["cat:geo:mcp"], "geo:agents_md": ["cat:geo:agents_md"], "audit:template_canonical": ["missing_canonical"],
    "audit:template_meta": ["title_length", "duplicate_titles", "cat:content:dup_meta", "missing_meta_description"],
    "audit:defer_scripts": ["lighthouse:render-blocking-insight"], "audit:fonts": ["lighthouse:render-blocking-insight"], "audit:mixed": ["cat:security:mixed"],
    "audit:labels": ["cat:accessibility:labels"], "audit:icon_labels": ["cat:accessibility:buttons", "cat:links:empty_links"],
    "audit:image_width": ["cat:images:dimensions", "lighthouse:unsized-images"], "audit:breadcrumb": ["cat:structured:breadcrumb"],
    "audit:server_file": ["cat:security:hsts", "cat:security:nosniff", "cat:security:csp", "cat:security:referrer", "cat:security:frame", "lighthouse:cache-insight"],
    "markup:alt": ["missing_alt"], "markup:alt_fill": ["missing_alt"], "markup:h1": ["h1_count"], "markup:heading_levels": ["cat:content:heading_skip"], "markup:heading_order": ["cat:content:heading_skip"],
    "markup:img_size": ["cat:images:dimensions", "lighthouse:unsized-images"], "geo:llms_txt": ["cat:geo:llms_txt"], "sitemap:clean": ["cat:sitemap:noindex"],
}


def plan(db: Session, b: Business) -> list[dict[str, Any]]:
    """Every audit problem, what the agent can do about it, and what it already did."""
    from . import engine as sa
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


def _record_idle(db: Session, b: Business) -> None:
    """After a run: the problems the agent covers, that the audit still lists, and that it looked at but changed nothing for (the stack has nothing it can edit mechanically). The problem
    tracker hands those to a person with a plain reason, instead of calling them stalled."""
    now = _now()
    ap = dict(b.seo_autopilot or {})
    fx_ = ap.get("fixes") or {}
    ap["idle"] = {p["code"]: {"at": now} for p in plan(db, b) if p["can_fix"] and not isinstance(fx_.get(p["code"]), dict)}
    b.seo_autopilot = ap
    db.add(b)
    db.commit()


def run(db: Session, b: Business, mode: str) -> dict[str, Any]:
    from . import engine as sa
    say = lambda t: sa.progress(db, b, t)  # noqa: E731
    say("Connecting to the site's files")
    dep = _site(db, b, any_host=True)
    github = dep.name == "github"
    if not github and mode != "auto":
        raise Skip(f"{dep.name.upper()} has no branch or pull request to review first: a fix is written straight to the site (each run can be undone). Set code fixes to Auto to let it write.")
    dep.check()
    say("Reading the list of files")
    paths = dep.list_paths()
    if not paths:
        raise Skip(f"The file list of the {dep.name} site could not be read (empty folder or a login that cannot list it).")
    ctx = {"b": b, "db": db, "paths": paths, "read": dep.read, "mode": mode}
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
        gfiles, gdone, gnotes = _category_pages(db, b, ctx, say)
        for path, new in gfiles.items():
            if path not in before:
                before[path] = (dep.read(path) or b"").decode("utf-8", "replace") if not isinstance(new, bytes) else ""
        ofiles.update(gfiles); odone += gdone; onotes += gnotes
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
        _record_idle(db, b)
        return {"done": 0, "note": "; ".join(notes)[:300] or "No code fix is due."}
    day = datetime.now(timezone.utc).strftime("%Y%m%d")
    branch = None if mode == "auto" else f"growzen/seo-fixes-{day}"
    msg = "SEO: " + "; ".join([FIXERS[p["code"]][0] for p in applied] + [g["label"] for g in gdone])[:200]
    where_ = branch or getattr(dep, "branch", None) or dep.name
    say(f"Writing {len(files)} file{'s' if len(files) != 1 else ''} to " + where_)
    payload = {k: (v if isinstance(v, bytes) else v.encode("utf-8")) for k, v in files.items()}
    result = dep.write(payload, msg, branch=branch) if github else dep.write(payload, msg)
    fixes = dict((b.seo_autopilot or {}).get("fixes") or {})
    link = f"https://github.com/{dep.repo}/compare/{dep.branch}...{branch}?expand=1" if branch and github else None
    pr = None
    if branch:  # the pull request is opened for you; when the token cannot, the compare link below does the same in one click
        try:
            body = "Prepared by the SEO autopilot from the site audit.\n\n" + "\n".join(f"- {FIXERS[p['code']][0]} ({p['title']})" for p in applied) + "\n\nNothing is live until this is merged."
            say("Opening a pull request")
            pr = dep.open_pr(branch, msg[:120], body)
        except Exception:  # noqa: BLE001
            pr = None
    for g in gdone:
        fixes[g["code"]] = {"at": _now(), "where": where_, "mode": mode, "compare": pr or link, "pr": pr, "files": sorted(gfiles), "merged": not branch}
        for ac in AUDIT_CODES.get(g["code"], []):  # the problem tracker follows the audit's own code: so it sees this fix and can tell whether the next audit still finds the problem
            fixes[ac] = {**fixes[g["code"]], "via": g["code"]}
    for p in applied:
        fixes[p["code"]] = {"at": _now(), "where": where_, "mode": mode, "compare": pr or link, "pr": pr, "files": sorted(files), "merged": not branch}
    if not branch:
        fixes["_undo"] = {"at": _now(), "message": msg, "before": before}
    b.seo_autopilot = {**(b.seo_autopilot or {}), "fixes": fixes}
    db.add(b)
    db.commit()
    _record_idle(db, b)
    where = (f"on branch {branch} and opened a pull request: {pr} . Review and merge it" if pr else f"on branch {branch}: open {link} and press Create pull request, then merge it") if branch else ("on the main branch: the host is rebuilding the site" if dep.rebuilds else f"on the {dep.name.upper()} site: the files are live now")
    names = [FIXERS[p["code"]][0] for p in applied] + [g["label"] for g in gdone]
    return {"done": len(names), "note": f"{len(names)} fix{'es' if len(names) != 1 else ''} ({', '.join(names)}) committed {where}." + (f" Skipped: {'; '.join(notes)}" if notes else "")}


def run_copy(db: Session, b: Business, mode: str) -> dict[str, Any]:
    """The visible text of the site's pages: the business name, address and contact details as on the profile, claims nobody can check taken out,
    headings and introductions that say what is offered and where, with the tracked keywords used naturally (services/content_audit.py).
    Its own permission in the autopilot: ask = a branch and pull request to review; auto = straight to the main branch (undoable)."""
    from . import engine as sa
    from ..services import content_audit
    say = lambda t: sa.progress(db, b, t)  # noqa: E731
    wp = _wordpress(db, b, mode, "copy")
    if wp is not None:
        return wp
    say("Connecting to the site's code repository")
    dep = _site(db, b)
    dep.check()
    paths = dep.list_paths()
    ctx = {"b": b, "db": db, "paths": paths, "read": dep.read}
    files, done, notes = content_audit.review(db, b, ctx, say)
    if not done:
        # keep the "reviewed" memory even when nothing needed changing, but do not commit a file on its own
        return {"done": 0, "note": "; ".join(notes)[:300] or "The page text needs no change."}
    before = {p: (dep.read(p) or b"").decode("utf-8", "replace") for p in files}
    day = datetime.now(timezone.utc).strftime("%Y%m%d")
    branch = None if mode == "auto" else f"growzen/seo-copy-{day}"
    msg = "SEO: " + "; ".join(d["label"] for d in done)[:200]
    say(f"Committing {len(files)} file{'s' if len(files) != 1 else ''} to " + (branch or dep.branch))
    dep.write({k: v.encode("utf-8") for k, v in files.items()}, msg, branch=branch)
    link = f"https://github.com/{dep.repo}/compare/{dep.branch}...{branch}?expand=1" if branch else None
    pr = None
    if branch:
        try:
            pr = dep.open_pr(branch, msg[:120], "Prepared by the SEO autopilot: the site text corrected and sharpened for search.\n\nNothing is live until this is merged.")
        except Exception:  # noqa: BLE001
            pr = None
    from ..services import copy_outcomes
    copy_outcomes.record(b, sorted(files), msg, pr=(pr or link) if branch else None)
    fixes = dict((b.seo_autopilot or {}).get("fixes") or {})
    fixes["content:copy"] = {"at": _now(), "where": branch or dep.branch, "mode": mode, "compare": pr or link, "pr": pr, "files": sorted(files), "merged": not branch}
    if not branch:
        fixes["_undo"] = {"at": _now(), "message": msg, "before": before}
    b.seo_autopilot = {**(b.seo_autopilot or {}), "fixes": fixes}
    db.add(b)
    db.commit()
    where = (f"on branch {branch} and opened a pull request: {pr} . Review and merge it" if pr else f"on branch {branch}: open {link} and press Create pull request, then merge it") if branch else f"on {dep.branch}"
    return {"done": len(files) - 1, "note": f"{done[0]['label']}, committed {where}." + (f" Skipped: {'; '.join(notes)[:200]}" if notes else "")}


def _wordpress(db: Session, b: Business, mode: str, what: str) -> dict[str, Any] | None:
    """The page steps for a WordPress site, through the GrowZen SEO Bridge 2.0. None when the project is not a connected WordPress site."""
    from . import engine as sa
    from ..services import wp_bridge, wp_pages
    br = wp_bridge.WpBridge.for_business(db, b)
    if br is None:
        return None
    if mode != "auto":
        raise Skip("WordPress has no branch to review: a change goes straight onto the page (each one can be undone). Set this step to Auto to let it write to the pages.")
    need = "answers" if what == "answers" else "content"
    if not br.has(need):
        raise Skip("The GrowZen SEO Bridge on the site is older than 2.0 (or not installed). Download growzen-seo-bridge.zip in Website changes and install it as a plugin.")
    say = lambda t: sa.progress(db, b, t)  # noqa: E731
    say("Reading the WordPress pages")
    try:
        done, notes = (wp_pages.answers if what == "answers" else wp_pages.copy)(db, b, br, say)
    except wp_bridge.BridgeError as exc:
        raise Skip(f"WordPress: {str(exc)[:200]}") from exc
    if not done:
        return {"skipped": "; ".join(notes)[:300] or "Nothing to change."}
    return {"done": len(done), "note": done[0]["label"] + "." + (f" Skipped: {'; '.join(notes)[:200]}" if notes else "")}


def run_ai_pages(db: Session, b: Business, mode: str) -> dict[str, Any]:
    """AEO, GEO and SXO on the pages of a Next.js site: a direct answer, the questions customers ask (FAQPage markup), a dated line, written from the live page text (services/next_answers.py).
    Its own permission: ask = a branch and pull request to review; auto = straight to the main branch (undoable)."""
    from . import engine as sa
    from ..services import next_answers
    say = lambda t: sa.progress(db, b, t)  # noqa: E731
    wp = _wordpress(db, b, mode, "answers")
    if wp is not None:
        return wp
    say("Connecting to the site's code repository")
    dep = _site(db, b)
    dep.check()
    paths = dep.list_paths()
    nroot = _next_root(paths)
    vite = False
    if nroot is None:  # a Vite/React app: its root is the folder that holds src/App.tsx
        app = next((p for p in sorted(paths, key=lambda x: x.count("/")) if re.search(r"(^|/)src/App\.(tsx|jsx)$", p) and "node_modules" not in p and "admin" not in p.lower()), None)
        if not app:
            raise Skip("No Next.js app and no Vite/React src/App file was found.")
        nroot, vite = app[: -len("src/App.tsx")], True
    ctx = {"b": b, "db": db, "paths": paths, "read": dep.read}
    files, done, notes = next_answers.review(db, b, ctx, say, nroot, vite=vite)
    if not done:
        return {"skipped": "; ".join(notes)[:300] or "Every page already has its answers."}
    before = {p: (dep.read(p) or b"").decode("utf-8", "replace") for p in files}
    day = datetime.now(timezone.utc).strftime("%Y%m%d")
    branch = None if mode == "auto" else f"growzen/ai-answers-{day}"
    msg = "SEO: " + done[0]["label"][:190]
    say(f"Committing {len(files)} file{'s' if len(files) != 1 else ''} to " + (branch or dep.branch))
    dep.write({k: v.encode("utf-8") for k, v in files.items()}, msg, branch=branch)
    link = f"https://github.com/{dep.repo}/compare/{dep.branch}...{branch}?expand=1" if branch else None
    pr = None
    if branch:
        try:
            pr = dep.open_pr(branch, msg[:120], "Prepared by the SEO autopilot: a direct answer and customer questions for AI search, written from each page's own text.\n\nNothing is live until this is merged.")
        except Exception:  # noqa: BLE001
            pr = None
    fixes = dict((b.seo_autopilot or {}).get("fixes") or {})
    fixes["ai:answers"] = {"at": _now(), "where": branch or dep.branch, "mode": mode, "compare": pr or link, "pr": pr, "files": sorted(files), "merged": not branch}
    if not branch:
        fixes["_undo"] = {"at": _now(), "message": msg, "before": before}
    b.seo_autopilot = {**(b.seo_autopilot or {}), "fixes": fixes}
    db.add(b)
    db.commit()
    where = (f"on branch {branch} and opened a pull request: {pr} . Review and merge it" if pr else f"on branch {branch}: open {link} and press Create pull request, then merge it") if branch else f"on {dep.branch}"
    return {"done": len(done), "note": f"{done[0]['label']}, committed {where}." + (f" Skipped: {'; '.join(notes)[:200]}" if notes else "")}


def undo(db: Session, b: Business) -> str:
    """Put back the files as they were before the last fix committed straight to main."""
    dep = _site(db, b, any_host=True)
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
