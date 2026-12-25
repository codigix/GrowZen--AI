"""Tables in blog articles, for every client and website.

One place does it all, so the editor, the preview, the final review and every publisher show the same table:
  convert(body)     Markdown tables, pasted HTML tables and tables an older version saved as "cell | cell" text -> a plain semantic <table> (what is stored)
  design_for(...)   how the connected website draws tables: read from its own pages and stylesheets, never from a list of clients
  decorate(body, d) that design put on the tables of the HTML that is previewed or published (the stored article stays plain)
"""
import html as html_lib
import logging
import re
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urljoin, urlsplit

from bs4 import BeautifulSoup, Tag
from sqlalchemy.orm import Session

from ..models import Article, Business

log = logging.getLogger("seo.blog_tables")

# ------------------------------------------------------------------------------------------------------------------------ content -> <table>
_DASHES = r":?(?:-{2,}|[–—]+-?):?"  # Word turns --- into a long dash
_SEPARATOR = re.compile(rf"^\s*\|?\s*{_DASHES}\s*(?:\|\s*{_DASHES}\s*)*\|?\s*$|^\s*\|(?::?-:?\|)+\s*$")
_P = re.compile(r"(<p\b[^>]*>[\s\S]*?</p>)", re.I)
_TABLE = re.compile(r"<table\b[^>]*>[\s\S]*?</table>", re.I)
_SCRIPT = re.compile(r"<script\b[\s\S]*?</script>", re.I)
_BLOCK = re.compile(r"</?(?:p|h[1-6]|ul|ol|li|div|table|thead|tbody|tr|td|th|blockquote|figure|section)\b", re.I)
_CELL_TAGS = {"strong", "b", "em", "i", "br", "a", "span", "mark", "code", "sup", "sub"}


def _is_separator(line: str) -> bool:
    text = html_lib.unescape(re.sub(r"<[^>]+>", "", line))
    return "|" in text and bool(_SEPARATOR.match(text))


def _split_row(line: str) -> list[str]:
    """The cells of one row: pipes outside tags, an escaped pipe (\\|) is text, the outer pipes are optional."""
    cells, cur = [], ""
    for tok in re.split(r"(<[^>]+>)", line):
        if tok.startswith("<"):
            cur += tok
            continue
        parts = re.split(r"(?<!\\)\|", tok)
        cur += parts[0]
        for p in parts[1:]:
            cells.append(cur)
            cur = p
    cells.append(cur)
    cells = [c.replace("\\|", "|").strip() for c in cells]
    blank = lambda c: not re.sub(r"<[^>]+>|&nbsp;|\s", "", c)  # noqa: E731
    text = re.sub(r"<[^>]+>", "", line).strip()
    if text.startswith("|") and len(cells) > 1 and blank(cells[0]):
        cells = cells[1:]
    if text.endswith("|") and not text.endswith("\\|") and len(cells) > 1 and blank(cells[-1]):
        cells = cells[:-1]
    return cells


def _has_pipe(line: str) -> bool:
    return bool(re.search(r"(?<!\\)\|", re.sub(r"<[^>]+>", "", line)))


def _inline_md(cell: str) -> str:
    cell = re.sub(r"\[([^\]]+)\]\(((?:[^()\s\"<>]|\([^()\s\"<>]*\))+)\)", r'<a href="\2">\1</a>', cell)
    cell = re.sub(r"(\*\*|__)(?=\S)(.+?)(?<=\S)\1", r"<strong>\2</strong>", cell)
    return re.sub(r"(?<![\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?![\w*])", r"<em>\1</em>", cell)


def _clean_cell(cell: Tag) -> str:
    """The inside of a cell: inline formatting only (paragraphs in a cell become lines)."""
    for t in cell.find_all(["script", "style"]):
        t.decompose()
    for t in cell.find_all(["p", "div", "li", "h1", "h2", "h3", "h4", "h5", "h6", "tr"]):
        t.append(BeautifulSoup("<br>", "html.parser").br)
        if t.previous_sibling is not None and str(t.previous_sibling).strip() and getattr(t.previous_sibling, "name", None) not in ("p", "div", "li", "br"):
            t.insert_before(BeautifulSoup("<br>", "html.parser").br)
    for t in cell.find_all(True):
        if t.name not in _CELL_TAGS:
            t.unwrap()
    inner = cell.decode_contents(formatter="minimal").replace("<br/>", "<br>")
    return re.sub(r"\s*\n\s*", " ", re.sub(r"^(?:\s|<br>)+|(?:\s|<br>)+$", "", inner)).strip()


def _table_html(rows: list[list[dict]], header: bool) -> str:
    """rows of {"html", "attrs"}. Short rows get empty cells, so every column stays in its place."""
    spans = any("span" in c["attrs"] for r in rows for c in r)
    width = max(len(r) for r in rows)
    out = ["<table>"]
    for i, r in enumerate(rows):
        if not spans:
            r = r + [{"html": "", "attrs": ""}] * (width - len(r))
        tag = "th" if header and i == 0 else "td"
        if i == 0:
            out.append("<thead>" if header else "<tbody>")
        elif i == 1 and header:
            out.append("<tbody>")
        out.append("<tr>" + "".join(f"<{'th' if c.get('th') else tag}{c['attrs']}>{c['html']}</{'th' if c.get('th') else tag}>" for c in r) + "</tr>")
        if i == 0 and header:
            out.append("</thead>")
    if not (header and len(rows) == 1):
        out.append("</tbody>")
    return "\n".join([*out, "</table>"])


def _from_lines(lines: list[str], aligns: list[str] | None = None) -> str:
    rows = [_split_row(x) for x in lines]
    width = len(rows[0])
    built = []
    for r in rows:
        cells = []
        for i, c in enumerate(r[:width] if aligns is not None else r):  # as Markdown does: a row is as wide as its heading row
            attr = f' align="{aligns[i]}"' if aligns and i < len(aligns) and aligns[i] else ""
            cells.append({"html": _clean_cell(BeautifulSoup(f"<div>{_inline_md(c)}</div>", "html.parser").div), "attrs": attr})
        built.append(cells)
    return _table_html(built, header=True)


def _normalize(table: str) -> str:
    """Any HTML table (Google Docs, Word, another website) as plain semantic HTML: no styles, the first row as the heading row, merged cells kept."""
    soup = BeautifulSoup(table, "html.parser").find("table")
    if soup is None:
        return ""
    rows, head = [], bool(soup.find("thead"))
    for tr in [t for t in soup.find_all("tr") if t.find_parent("table") is soup]:
        cells = []
        for c in tr.find_all(["td", "th"], recursive=False):
            attrs = "".join(f' {k}="{int(c[k])}"' for k in ("colspan", "rowspan") if str(c.get(k) or "").isdigit() and 1 < int(c[k]) <= 100)
            align = str(c.get("align") or "").lower() or (re.search(r"text-align\s*:\s*(center|right)", c.get("style") or "", re.I) or [None, ""])[1].lower()
            attrs += f' align="{align}"' if align in ("left", "center", "right") else ""
            cells.append({"html": _clean_cell(c), "attrs": attrs, "th": c.name == "th" and bool(rows)})
        if cells:
            rows.append(cells)
    if not rows or not any(c["html"] for r in rows for c in r):
        return ""
    if len(rows) == 1 and len(rows[0]) == 1:  # a box drawn with a table: its text
        return f"<p>{rows[0][0]['html']}</p>"
    return _table_html(rows, header=head or len(rows) > 1)


def _alignments(sep: str) -> list[str]:
    out = []
    for c in _split_row(html_lib.unescape(re.sub(r"<[^>]+>", "", sep))):
        out.append("center" if c.startswith(":") and c.endswith(":") and len(c) > 1 else "right" if c.endswith(":") else "left" if c.startswith(":") else "")
    return out


def _bare_lines(text: str) -> str:
    """Text outside any block (Markdown typed into the HTML editor): the lines of a table become paragraphs, the rest is left alone."""
    lines = text.split("\n")
    inside = set()
    for i in range(1, len(lines)):
        if _is_separator(lines[i]) and not _BLOCK.search(lines[i] + lines[i - 1]) and _has_pipe(lines[i - 1]):
            inside |= {i - 1, i}
            j = i + 1
            while j < len(lines) and _has_pipe(lines[j]) and not _BLOCK.search(lines[j]):
                inside.add(j)
                j += 1
    return "\n".join(f"<p>{x.strip()}</p>" if i in inside else x for i, x in enumerate(lines))


def _run(lines: list[str]) -> list[str]:
    """Consecutive paragraphs (their inner HTML) -> HTML blocks, with every table found in them."""
    out, i, n = [], 0, len(lines)
    plain = [" ".join(html_lib.unescape(re.sub(r"<[^>]+>", "", x)).split()) for x in lines]
    while i < n:
        if i + 1 < n and _has_pipe(lines[i]) and not _is_separator(lines[i]) and _is_separator(lines[i + 1]):  # a Markdown table
            j = i + 2
            while j < n and _has_pipe(lines[j]) and plain[j] != "|":
                j += 1
            aligns = _alignments(lines[i + 1])
            if len(_split_row(lines[i])) == len(aligns):
                out.append(_from_lines([lines[i], *lines[i + 2:j]], aligns))
                i = j
                continue
        if i + 1 < n and plain[i + 1] == "|" and plain[i] != "|":  # saved by an older version: cell, "|", cell ... each in its own paragraph
            rows, j = [], i
            while j < n and plain[j] != "|" and j + 1 < n and plain[j + 1] == "|":
                row = [lines[j]]
                while j + 2 < n and plain[j + 1] == "|" and plain[j + 2] != "|":
                    row.append(lines[j + 2])
                    j += 2
                rows.append(row)
                j += 1
            if len(rows) >= 2 and len({len(r) for r in rows}) == 1:
                cells = [[{"html": _clean_cell(BeautifulSoup(f"<div>{c}</div>", "html.parser").div), "attrs": ""} for c in r] for r in rows]
                out.append(_table_html(cells, header=True))
                i = j
                continue
        if _has_pipe(lines[i]) and not _is_separator(lines[i]) and plain[i] != "|":  # the same, one row per paragraph: only when at least three rows agree
            width, j = len(_split_row(lines[i])), i
            while j < n and _has_pipe(lines[j]) and plain[j] != "|" and len(_split_row(lines[j])) == width:
                j += 1
            if width >= 2 and j - i >= 3 and not (j < n and _is_separator(lines[j])):
                out.append(_from_lines(lines[i:j]))
                i = j
                continue
        out.append(None)  # not a table: the caller keeps the paragraph exactly as it was
        out.append(i)
        i += 1
    return out


def convert(body: str | None) -> str:
    """The article with every table as a semantic <table>. Text, order and values are kept; converting twice changes nothing."""
    body = body or ""
    if "|" not in body and "<table" not in body.lower():
        return body
    kept: list[str] = []

    def keep(h: str) -> str:
        kept.append(h)
        return f"\x00{len(kept) - 1}\x00"
    body = _SCRIPT.sub(lambda m: keep(m.group(0)), body)
    body = _TABLE.sub(lambda m: keep(_normalize(m.group(0))), body)
    if "|" in body:
        pieces: list[str] = []  # paragraphs and what is between them, with a paragraph of several table lines cut into its lines
        for x in _P.split(body):
            if not _P.fullmatch(x):
                x = _bare_lines(x) if "|" in x else x
                pieces += _P.split(x)
                continue
            inner = re.sub(r"^<p\b[^>]*>|</p>$", "", x, flags=re.I)
            lines = [ln for ln in re.split(r"<br\s*/?>|\n", inner, flags=re.I) if ln.strip()]
            pieces += [y for ln in lines for y in (f"<p>{ln.strip()}</p>", "\n")] if any(_is_separator(ln) for ln in lines) and len(lines) > 1 else [x]
        out, group = [], []

        def flush() -> None:
            res, i = _run([re.sub(r"^<p\b[^>]*>|</p>$", "", p, flags=re.I) for p in group]), 0
            while i < len(res):
                if res[i] is None:
                    out.append(group[res[i + 1]] + "\n")
                    i += 2
                else:
                    out.append(res[i] + "\n")
                    i += 1
            group.clear()
        for x in pieces:
            if _P.fullmatch(x):
                group.append(x)
            elif x.strip():
                flush()
                out.append(x.lstrip("\n") if out else x)
            elif not group and x:
                out.append(x if not out else "")
        flush()
        body = "".join(out)
    while "\x00" in body:
        body = re.sub(r"\x00(\d+)\x00", lambda m: kept[int(m.group(1))], body)
    return body.strip()


# ------------------------------------------------------------------------------------------------------------------------ the website's own table design
_design_cache: dict[tuple, tuple[float, dict]] = {}
CACHE_SECONDS = 600
_TABLE_SELECTOR = re.compile(r"(?:^|[\s>+~])(?:table|thead|tbody|tr|td|th)(?:[:.\[][^\s>+~]*)?$", re.I)
_EMPTY = r"\s*(?:0(?:px|em|rem)?(?![.\d])|none|unset|initial|inherit|transparent|#fff0|rgba?\([^)]*[,/]\s*0\s*\))"
_VISIBLE = re.compile(rf"(?:^|;)\s*(?:border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?(?:-width)?|background(?:-color)?)\s*:(?!{_EMPTY})", re.I)


def _attrs_of(el: Tag | None) -> dict[str, str]:
    """The class and inline look of a table part on the website, without its own size and anything that could load or run."""
    if el is None:
        return {}
    out = {}
    cls = " ".join(c for c in (el.get("class") or []) if re.fullmatch(r"[\w:/.\[\]#%-]{1,60}", c))
    style = ";".join(d.strip() for d in (el.get("style") or "").split(";") if ":" in d and re.fullmatch(r"[\w\s#%.,()+:!'-]{3,160}", d.strip())
                     and not re.match(r"\s*(?:(?:min-|max-)?(?:width|height)|position|display|float)\b", d, re.I) and "url(" not in d.lower())
    if cls:
        out["class"] = cls
    if style:
        out["style"] = style
    return out


def _content_area(soup: BeautifulSoup) -> Tag | None:
    from . import site_preview as sp
    return sp._first(soup, [".elementor-widget-text-editor .elementor-widget-container", ".elementor-widget-text-editor", *sp.CONTENT_SELECTORS, "article", "main"]) or soup.body


def _sample(soup: BeautifulSoup) -> dict | None:
    """The design of a table the website already has in a post, when it carries classes or inline styles of its own."""
    from . import site_preview as sp
    for t in soup.find_all("table"):
        rows = t.find_all("tr")
        if len(rows) < 2 or sp._inside(t, ("header", "footer", "nav", "aside")) or t.find_parent(class_=re.compile(r"calendar|woocommerce|cart")):
            continue
        fig = t.parent if t.parent is not None and t.parent.name == "figure" else None
        d = {"wrap": _attrs_of(fig), "table": _attrs_of(t), "thead": _attrs_of(t.find("thead")), "tbody": _attrs_of(t.find("tbody")), "head_row": _attrs_of(rows[0]), "th": _attrs_of(rows[0].find(["th", "td"])),
             "rows": [_attrs_of(r) for r in rows[1:3]], "td": _attrs_of(rows[1].find(["td", "th"]))}
        if any(v for v in d.values() if not isinstance(v, list)) or any(d["rows"]):
            return {"kind": "sample", **d}
    return None


def _styled_by_css(soup: BeautifulSoup, css: str) -> str | None:
    """'theme' when the website's stylesheets draw a plain table inside its blog content, 'block' when they draw the WordPress table block, else None.
    A test table is put in the content and each rule about tables is matched against it, so rules for a cart or a calendar do not count."""
    area = _content_area(soup)
    if area is None:
        return None
    grid = "<table><thead><tr><th>a</th></tr></thead><tbody><tr><td>b</td></tr><tr><td>c</td></tr></tbody></table>"
    area.append(BeautifulSoup(f"<figure data-gz-probe='theme'>{grid}</figure><figure class='wp-block-table' data-gz-probe='block'>{grid}</figure>", "html.parser"))
    found = set()
    for selectors, rules in re.findall(r"([^{}]+)\{([^{}]*)\}", re.sub(r"/\*[\s\S]*?\*/", "", css)):
        if not _VISIBLE.search(rules):
            continue
        for sel in selectors.split(","):
            sel = sel.strip()
            if not _TABLE_SELECTOR.search(sel) or re.search(r":(?:hover|focus|active)", sel):
                continue
            try:
                for hit in soup.select(sel):
                    probe = hit.find_parent(attrs={"data-gz-probe": True})
                    if probe is not None:
                        found.add(probe["data-gz-probe"])
            except Exception:  # noqa: BLE001 - a selector the parser does not know says nothing about tables
                continue
        if "theme" in found:
            return "theme"
    return "block" if "block" in found else None


def _stylesheets(soup: BeautifulSoup, base: str) -> str:
    from .site_preview_brand import _css_text
    urls = [urljoin(base, x["href"]) for x in soup.find_all("link", href=True) if "stylesheet" in " ".join(x.get("rel") or []) and "fonts.googleapis" not in x["href"]]
    with ThreadPoolExecutor(8) as pool:
        return "\n".join([*(s.get_text() for s in soup.find_all("style")), *pool.map(_css_text, list(dict.fromkeys(urls))[:45])])


def _fallback(color: str) -> dict:
    """A website with no table design of its own: thin neutral lines that suit a light or a dark page, its own font and text colour, and its brand colour under the headings."""
    line = "1px solid rgba(127,127,127,.35)"
    return {"kind": "fallback", "table": {"style": "width:100%;border-collapse:collapse"},
            "th": {"style": f"padding:.7em .9em;border:{line};border-bottom:2px solid {color};background-color:rgba(127,127,127,.1);font-weight:700;text-align:left;vertical-align:top"},
            "td": {"style": f"padding:.7em .9em;border:{line};text-align:left;vertical-align:top"}}


def read_design(pages: list[tuple[str, str]], color: str) -> dict:
    """The table design of the website whose pages (address, HTML) are given, the most telling first."""
    soups = [(u, BeautifulSoup(h, "html.parser")) for u, h in pages]
    for u, s in soups:
        d = _sample(s)
        if d:
            return {**d, "source": u}
    for u, s in soups[:1]:
        kind = _styled_by_css(s, _stylesheets(s, u))
        if kind:
            return {"kind": kind, "source": u, **({"wrap": {"class": "wp-block-table"}} if kind == "block" else {})}
    return {**_fallback(color), "source": soups[0][0] if soups else ""}


def design_for(db: Session, b: Business, destination: str | None = None) -> dict:
    """How the website this article goes to draws its tables (kept for ten minutes). When the site cannot be read, the neutral design is used and says so."""
    from . import site_preview as sp, site_preview_brand as brand
    ps = sp.publish_site(db, b, destination)
    key = (b.id, destination, ps["site"])
    hit = _design_cache.get(key)
    if hit and time.time() - hit[0] < CACHE_SECONDS:
        return hit[1]
    pages: list[tuple[str, str]] = []
    try:
        list_url, list_html = sp.listing_page(db, b, destination)
        pages.append(sp.reference_post(db, b, list_url, list_html, destination=destination))
        seen = {pages[0][0].rstrip("/")}
        more = []
        for c in sp._cards(BeautifulSoup(list_html, "html.parser"))[:4]:  # a table may be in another of its posts
            u = urljoin(list_url, sp._anchors(c)[0]["href"])
            if u.rstrip("/") not in seen and urlsplit(u).hostname == urlsplit(list_url).hostname:
                seen.add(u.rstrip("/"))
                more.append(u)

        def read(u: str) -> tuple[str, str] | None:
            try:
                return u, sp._fetch(u)
            except sp.PreviewError:
                return None
        with ThreadPoolExecutor(3) as pool:
            pages += [x for x in pool.map(read, more) if x]
    except sp.PreviewError:
        try:
            pages = [(ps["site"] + "/", sp._fetch(ps["site"] + "/"))] if ps["site"] else []
        except sp.PreviewError:
            pages = []
    try:
        design = read_design(pages, "currentColor") if pages else {**_fallback("currentColor"), "unread": True}
        if design["kind"] == "fallback":
            br = brand.brand(b, ps["site"])
            design = {**design, **(_fallback(br["color"]) if br["read"] else {})}
    except Exception:  # noqa: BLE001 - an unusual page must never stop a preview or a publish
        log.warning("Table design of %s could not be read", ps["site"], exc_info=True)
        design = {**_fallback("currentColor"), "unread": True}
    if len(_design_cache) > 200:
        _design_cache.clear()
    _design_cache[key] = (time.time(), design)
    return design


NOTES = {"sample": "Tables use the design of a table already on your website.", "theme": "Tables are drawn by your website's own styles.", "block": "Tables use your website's table block style.",
         "fallback": "Your website has no table design, so tables use thin lines with your site's font and brand colour."}


def note(design: dict) -> str:
    return "Your website could not be read, so tables use a neutral design." if design.get("unread") else NOTES[design["kind"]]


def decorate(body: str, design: dict | None) -> str:
    """The website's design on every table of an article about to be shown or published. Each table scrolls sideways inside its own box on a narrow screen."""
    if "<table" not in (body or "").lower():
        return body or ""
    d = design or {"kind": "theme"}

    def put(el: Tag, attrs: dict | None) -> None:
        for k, v in (attrs or {}).items():
            el[k] = v
        el["data-gz-table"] = ""  # keeps these attributes when the article is cleaned for the website (elementor_layout.clean_body)

    def one(m: re.Match) -> str:
        soup = BeautifulSoup(m.group(0), "html.parser")
        t = soup.table
        put(t, d.get("table"))
        for part in ("thead", "tbody"):
            if t.find(part) is not None and d.get(part):
                put(t.find(part), d[part])
        rows = d.get("rows") or []
        for i, tr in enumerate(t.find_all("tr")):
            head = tr.parent.name == "thead"
            put(tr, d.get("head_row") if head else rows[(i - 1) % len(rows)] if rows and i else None)
            for c in tr.find_all(["th", "td"], recursive=False):
                put(c, d.get("th" if c.name == "th" else "td"))
                if c.get("align"):
                    c["style"] = (c.get("style", "") + f";text-align:{c['align']}").lstrip(";")
        wrap = d.get("wrap") or {}
        cls = f' class="{html_lib.escape(wrap["class"], quote=True)}"' if wrap.get("class") else ""
        style = html_lib.escape("margin:0;max-width:100%;overflow:auto" if not cls else "max-width:100%;overflow:auto", quote=True)
        return f'<figure{cls} data-gz-table="" style="{style}">{soup.decode(formatter="minimal")}</figure>'
    return _TABLE.sub(one, body)


def remember_design(db: Session, b: Business, a: Article, destination: str) -> dict | None:
    """The design for this article's tables on this destination, kept on the article: what was reviewed is what is published."""
    if "<table" not in (a.body or "").lower():
        return None
    saved = saved_designs(a)
    if destination not in saved:
        saved = {**saved, destination: design_for(db, b, destination)}
    a.stats = {**(a.stats or {}), "table_designs": saved, "table_design": saved[destination]}  # table_design: the one site_body() uses now
    return saved[destination]


def saved_designs(a: Article) -> dict[str, dict]:
    return (a.stats or {}).get("table_designs") or {}


def site_body(a: Article) -> str:
    """The article's HTML as it goes to the website: what every publisher sends."""
    return decorate(convert(a.body), (a.stats or {}).get("table_design"))
