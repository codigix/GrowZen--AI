"""Make the blocks the SEO agent adds to a website look like that website.

The agent adds two small components to React sites (the page text with its questions, and the category links). They used to be
written in plain grey utility classes, so on every site they looked like pasted text. This module reads the site's own design
(the Tailwind colour names, whether its headings are the wide-spaced uppercase kind, the width its sections use) and writes the
two components in that design. A site with no Tailwind gets a neutral version.

Nothing here knows about one particular website: the same code serves every project onboarded on the platform.
"""
import re
from typing import Any

MARK = "themed:v2"  # in every component written here; a component with the agent's header comment but without it is upgraded once
AGENT_NOTE = "Written by the SEO agent"

_ACCENTS = ("accent", "brand", "gold", "secondary", "highlight")
_INKS = ("primary", "ink", "foreground", "dark", "text")


def _text(ctx: dict[str, Any], path: str) -> str:
    try:
        r = ctx["read"](path)
    except Exception:  # noqa: BLE001
        return ""
    return r.decode("utf-8", "replace") if isinstance(r, bytes) else (r or "")


def _colors(cfg: str) -> set[str]:
    """Colour names the site's tailwind config defines (theme.extend.colors and theme.colors)."""
    m = re.search(r"colors\s*:\s*\{", cfg)
    if not m:
        return set()
    depth, i = 1, m.end()
    while i < len(cfg) and depth:
        depth += {"{": 1, "}": -1}.get(cfg[i], 0)
        i += 1
    block = cfg[m.end():i - 1]
    names = set()
    d = 0
    for line in block.splitlines():  # only the top level names: "accent: {" or "accent: '#fff'", not "light: ..."
        s = line.strip()
        n = re.match(r"""["']?([\w-]+)["']?\s*:\s*(\{|["'#]|[\w.]+\()""", s)
        if n and d == 0:
            names.add(n.group(1))
        d += line.count("{") - line.count("}")
    return names


def detect(ctx: dict[str, Any]) -> dict[str, Any]:
    """The tokens the templates use. Anything not found stays None and the neutral look is used for it."""
    paths = ctx.get("paths") or []
    cfg_path = next((p for p in paths if re.search(r"(^|/)tailwind\.config\.(js|cjs|mjs|ts)$", p) and "node_modules" not in p), None)
    cfg = _text(ctx, cfg_path) if cfg_path else ""
    names = _colors(cfg) if cfg else set()
    accent = next((n for n in _ACCENTS if n in names), None)
    ink = next((n for n in _INKS if n in names), None)
    soft = None
    if re.search(r"surface\s*:\s*\{[^}]*muted", cfg):
        soft = "surface-muted"
    elif "surface-muted" in names:
        soft = "surface-muted"
    elif "surface" in names:
        soft = "surface"
    # the way the site's own sections are written: sample its components
    comps = [p for p in paths if re.search(r"(^|/)src/(components|pages)/.+\.(tsx|jsx)$", p) and "admin" not in p.lower() and "node_modules" not in p][:60]
    upper = tracking = container = narrow = 0
    for p in comps:
        t = _text(ctx, p)
        upper += len(re.findall(r"\buppercase\b", t))
        tracking += len(re.findall(r"tracking-(?:wide|wider|widest|\[)", t))
        container += len(re.findall(r"\bcontainer mx-auto\b", t))
        narrow += len(re.findall(r"\bmax-w-(?:5xl|6xl|7xl)\b[^\"]*\bmx-auto\b", t))
    editorial = upper >= 8 and tracking >= 8
    wrap = "container mx-auto px-4 max-w-5xl" if container >= narrow else "max-w-6xl mx-auto px-4"
    return {"accent": accent, "ink": ink, "soft": soft, "editorial": editorial, "wrap": wrap, "tailwind": bool(cfg)}


def _classes(t: dict[str, Any]) -> dict[str, str]:
    acc, ink = t.get("accent"), t.get("ink")
    c_acc = f"text-{acc}" if acc else "text-indigo-600"
    line = f"bg-{acc}/40" if acc else "bg-indigo-300"
    ink_ = (lambda o: f"text-{ink}/{o}" if ink else {"90": "text-gray-900", "80": "text-gray-800", "60": "text-gray-600", "40": "text-gray-500"}[o])
    hover_bd = f"hover:border-{acc}/20 open:border-{acc}/20" if acc else "hover:border-gray-300"
    soft = f"bg-{t['soft']}/40" if t.get("soft") else "bg-gray-50"
    edit = bool(t.get("editorial"))
    return {
        "section": f"{soft} border-t border-black/5 py-14 md:py-20",
        "wrap": t.get("wrap") or "max-w-5xl mx-auto px-4",
        "eyebrow": f"text-sm {c_acc} tracking-[0.4em] uppercase" if edit else f"text-xs font-semibold {c_acc} tracking-widest uppercase",
        "line": f"h-[1px] w-12 {line}",
        "lead": f"text-base md:text-lg font-light {ink_('80')} leading-relaxed tracking-wide" if edit else f"text-base md:text-lg {ink_('80')} leading-relaxed",
        "para": f"text-sm font-light {ink_('60')} leading-relaxed tracking-wide max-w-3xl mx-auto" if edit else f"text-sm {ink_('60')} leading-relaxed max-w-3xl mx-auto",
        "h2": f"text-2xl md:text-4xl font-light uppercase tracking-widest {ink_('90')}" if edit else f"text-2xl md:text-3xl font-semibold {ink_('90')}",
        "accent": c_acc,
        "card": f"group bg-white border border-black/5 transition-colors duration-300 {hover_bd}",
        "q": f"text-xs md:text-sm tracking-widest uppercase font-light {ink_('90')}" if edit else f"text-sm md:text-base font-medium {ink_('90')}",
        "a": f"text-sm {ink_('60')} leading-relaxed" + (" font-light tracking-wide" if edit else ""),
        "meta": f"mt-10 text-center text-[11px] uppercase tracking-widest {ink_('40')}",
        "link": (f"inline-block text-xs md:text-sm tracking-widest uppercase font-light {ink_('90')} hover:{c_acc} border-b border-transparent hover:border-{acc} pb-1 transition-colors"
                 if edit and acc else f"inline-block text-sm {ink_('80')} hover:underline"),
        "icon": f"w-4 h-4 shrink-0 {ink_('40')} transition-colors group-hover:{c_acc} group-open:{c_acc}",
        "chev": f"w-4 h-4 shrink-0 {ink_('40')} transition-transform duration-500 group-open:rotate-180 group-open:{c_acc}",
    }


_SEOC = r"""import { useLocation } from "react-router-dom";
import { ChevronDown, HelpCircle } from "lucide-react";
import content from "../../seo-content.json";

type Faq = { q: string; a: string };
type Entry = { intro?: string[]; faq?: Faq[]; author?: string; updated?: string };

const isoDate = (v?: string) => {
  if (!v) return "";
  const d = new Date(v + " UTC");
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
};

/* __NOTE__ from the shop's own categories, in the look of this site (__MARK__). Edit src/seo-content.json to change the text. */
export default function SeoContent() {
  const { pathname } = useLocation();
  const key = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const e = (content as Record<string, Entry>)[key];
  if (!e || (!(e.intro || []).length && !(e.faq || []).length)) return null;
  const faq = e.faq || [];
  const date = isoDate(e.updated);
  const ld = JSON.stringify([
    ...(faq.length ? [{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(f => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }] : []),
    { "@context": "https://schema.org", "@type": "WebPage", url: window.location.origin + pathname, ...(e.author ? { author: { "@type": "Organization", name: e.author } } : {}), ...(date ? { dateModified: date, datePublished: date } : {}) },
  ]);
  return (
    <section className="__SECTION__">
      <div className="__WRAP__">
        {(e.intro || []).length > 0 && (
          <div className="text-center space-y-6 mb-14 md:mb-16">
            <div className="flex items-center justify-center gap-4">
              <div className="__LINE__" />
              <span className="__EYEBROW__">Good to know</span>
              <div className="__LINE__" />
            </div>
            {(e.intro || []).map((t, i) => (
              <p key={i} className={i === 0 ? "__LEAD__" : "__PARA__"}>{t}</p>
            ))}
          </div>
        )}
        {faq.length > 0 && (
          <div>
            <div className="text-center mb-10 space-y-3">
              <div className="flex items-center justify-center gap-4">
                <div className="__LINE__" />
                <span className="__EYEBROW__">Assistance</span>
                <div className="__LINE__" />
              </div>
              <h2 className="__H2__">Frequently Asked <span className="__ACCENT__">Questions</span></h2>
            </div>
            <div className="space-y-3">
              {faq.map((f, i) => (
                <details key={i} className="__CARD__">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 md:px-6 py-4 md:py-5 [&::-webkit-details-marker]:hidden">
                    <span className="flex items-center gap-3 md:gap-4">
                      <HelpCircle className="__ICON__" aria-hidden="true" />
                      <h3 className="__Q__">{f.q}</h3>
                    </span>
                    <ChevronDown className="__CHEV__" aria-hidden="true" />
                  </summary>
                  <div className="px-10 md:px-14 pb-5 md:pb-6">
                    <p className="__A__">{f.a}</p>
                  </div>
                </details>
              ))}
            </div>
          </div>
        )}
        {(e.author || date) && (
          <p className="__META__">
            {e.author ? <>Written by <span rel="author">{e.author}</span></> : null}
            {e.author && date ? " \u00b7 " : ""}
            {date ? <>Last updated <time dateTime={date}>{e.updated}</time></> : null}
          </p>
        )}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ld }} />
      </div>
    </section>
  );
}
"""

_LINKS = r"""import { Link, useLocation } from "react-router-dom";
import cats from "../../seo-category.json";
import content from "../../seo-content.json";

type Cat = { category?: string };

/* __NOTE__: a link to every category page, on every page, so Google can reach them, in the look of this site (__MARK__). The list is src/seo-category.json. */
export default function CategoryLinks() {
  const { pathname } = useLocation();
  const key = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if ((content as Record<string, { links?: boolean }>)[key]?.links === false) return null;
  const items = Object.entries(cats as Record<string, Cat>);
  if (!items.length) return null;
  return (
    <nav aria-label="Browse by category" className="bg-white border-t border-black/5 py-12">
      <div className="__WRAP__ text-center">
        <div className="flex items-center justify-center gap-4 mb-3">
          <div className="__LINE__" />
          <h2 className="__EYEBROW__ font-normal">Browse by category</h2>
          <div className="__LINE__" />
        </div>
        <ul className="flex flex-wrap justify-center gap-x-8 gap-y-3 mt-6">
          {items.map(([slug, c]) => (
            <li key={slug}><Link to={`/rent/${slug}/`} className="__LINK__">{c.category || slug} on rent</Link></li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
"""


def _fill(tpl: str, cls: dict[str, str]) -> str:
    out = tpl.replace("__NOTE__", AGENT_NOTE).replace("__MARK__", MARK)
    for k, v in cls.items():
        out = out.replace(f"__{k.upper()}__", v)
    return out


def seoc_tsx(ctx: dict[str, Any]) -> str:
    """The page-text component (intro, questions, author and date) in this site's design."""
    return _fill(_SEOC, _classes(detect(ctx)))


def links_tsx(ctx: dict[str, Any]) -> str:
    """The category-links component in this site's design."""
    return _fill(_LINKS, _classes(detect(ctx)))


def needs_upgrade(current: str) -> bool:
    """A component the agent wrote earlier in the plain look: replace it once. A component a person has edited (no agent header) is left alone."""
    return bool(current) and AGENT_NOTE in current and MARK not in current
