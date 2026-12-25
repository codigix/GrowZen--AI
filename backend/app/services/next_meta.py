"""Next.js (App Router) pages: find the file that holds a route's metadata and set its title and description there.

A page's metadata sits in `page.tsx` or, for a client page, in the `layout.tsx` beside it: `export const metadata = {...}` or
`export const generateMetadata = () => pageMetadata({ title: '...', description: '...', path: '...' })`. Only the title and description string
inside that one object are replaced; nothing else in the file is touched. A route with a dynamic part ([slug]) or with no metadata of its own is not edited.
"""
from __future__ import annotations

import re
from urllib.parse import urlsplit

_FILE = re.compile(r"^(?P<root>(?:src/)?app)/(?P<dir>.*?)/?(?P<name>page|layout)\.(tsx|jsx|ts|js)$")
_ANCHORS = (r"pageMetadata\s*\(\s*\{", r"generateMetadata\b[^=]*=\s*(?:async\s*)?\(\s*\)\s*(?:=>)?\s*\(?\s*\{", r"export\s+const\s+metadata\b[^=]*=\s*\{", r"return\s*\{")


def route_of(path: str) -> str | None:
    """'src/app/(site)/services/page.tsx' -> '/services' (route groups and parallel slots do not count). None when it is not a page or layout."""
    m = _FILE.match(path)
    if not m:
        return None
    segs = [s for s in m.group("dir").split("/") if s and not (s.startswith("(") and s.endswith(")")) and not s.startswith("@")]
    return "/" + "/".join(segs)


def candidates(paths: list[str], url_path: str) -> tuple[list[str], str]:
    """The page and layout files of the route, page first. Second value: why none was found ('' when there are some)."""
    want = "/" + "/".join(x for x in urlsplit(url_path).path.split("/") if x)
    hits = [p for p in paths if route_of(p) == want and "/admin/" not in p]
    if want == "/":  # a layout above the home page is shared by every page: only the home page file is edited
        hits = [p for p in hits if "/page." in p]
    hits.sort(key=lambda p: (0 if "/page." in p else 1))
    if hits:
        return hits, ""
    dyn = any("[" in p for p in paths if _FILE.match(p) and p.rsplit("/", 1)[0].count("/") >= want.count("/"))
    return [], "This route has no page file in the site's app folder." + (" Pages with a changing part of the address ([slug]) are not edited by the software." if dyn else "")


def _object_span(src: str, open_at: int) -> int:
    """The index just after the `}` that closes the `{` at `open_at` (strings and template text are skipped)."""
    depth, i, q = 0, open_at, None
    while i < len(src):
        c = src[i]
        if q:
            if c == "\\":
                i += 1
            elif c == q:
                q = None
        elif c in "'\"`":
            q = c
        elif c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return i + 1
        i += 1
    raise ValueError("unbalanced braces")


def _literal(v: str, q: str) -> str:
    v = v.replace("\\", "\\\\").replace("\r", " ").replace("\n", " ")
    if q == "`":
        return "`" + v.replace("`", "\\`").replace("${", "\\${") + "`"
    return q + v.replace(q, "\\" + q) + q


def edit(src: str, title: str, description: str) -> tuple[str, list[str]]:
    """The source with the metadata object's title and description replaced. Returns (new source, which of the two were set). Raises when the file has no metadata object."""
    spans = []
    for a in _ANCHORS[:3]:
        m = re.search(a, src)
        if m:
            spans.append((m.end() - 1, _object_span(src, m.end() - 1)))
            break
    if not spans:
        raise ValueError("This file has no metadata of its own.")
    a0, a1 = spans[0]
    body = src[a0:a1]
    done: list[str] = []
    for prop, val in (("title", title), ("description", description)):
        if not val:
            continue
        # title may be `title: '...'`, `title: { absolute: '...' }`, `title: { default: '...' }` or a name (`title: TITLE`, `title,`) of a text constant at the top of the file
        pat = re.compile(r"(\b" + prop + r"\s*:\s*(?:\{\s*(?:absolute|default)\s*:\s*)?)(['\"`])((?:\\.|(?!\2)[^\\])*)\2", re.S)
        m = pat.search(body)
        if m and not ("${" in m.group(3) and m.group(2) == "`"):
            body = body[:m.start()] + m.group(1) + _literal(val, m.group(2)) + body[m.end():]
            done.append(prop)
            continue
        ref = re.search(r"\b" + prop + r"\s*:\s*([A-Za-z_][A-Za-z0-9_]*)\s*[,}\n]", body) or re.search(r"[{,]\s*(" + prop + r")\s*[,}]", body)
        if ref:
            name = ref.group(1) if ref.group(1) != prop or re.search(r"\b" + prop + r"\s*:\s*" + prop + r"\b", body) else prop
            cm = re.search(r"(\bconst\s+" + re.escape(name) + r"\s*(?::[^=]+)?=\s*)(['\"`])((?:\\.|(?!\2)[^\\])*)\2", src)
            if cm and not ("${" in cm.group(3) and cm.group(2) == "`"):
                delta = len(body)
                new_const = cm.group(1) + _literal(val, cm.group(2))
                src = src[:cm.start()] + new_const + src[cm.end():]
                shift = len(new_const) - (cm.end() - cm.start())
                if cm.start() < a0:  # the constant sits above the metadata object: that moves the object
                    a0, a1 = a0 + shift, a1 + shift
                done.append(prop)
    if not done:
        raise ValueError("The metadata has no plain title or description text that can be replaced.")
    return src[:a0] + body + src[a1:], done
