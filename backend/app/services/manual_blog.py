"""Paste my own blog: the title, keywords, meta description and slug are read from a pasted blog. The blog text itself is never rewritten.

Order of trust: lines the writer labelled ("Meta description: ...", "Focus keyword: ...") and the H1 are taken as they are (confident);
what is still missing is asked from the AI in one short request (suggested); without the AI, simple fallbacks (also suggested)."""
from __future__ import annotations

import html
import json
import logging
import re

from ..models import Business
from . import articles as svc

log = logging.getLogger("seo.manual_blog")

# "Meta description: ..." style lines a writer often puts above or below the blog: used for the fields and left out of the saved blog
_LABELS = {
    "title": r"(?:seo\s*title|meta\s*title|title\s*tag|page\s*title|title)",
    "h1": r"(?:h1(?:\s*heading|\s*title)?|heading\s*1|blog\s*heading|blog\s*title|main\s*heading)",
    "meta": r"(?:meta\s*description|meta\s*desc|description)",
    "primary": r"(?:primary\s*keyword|focus\s*keyword|focus\s*keyphrase|main\s*keyword|target\s*keyword|keyword)",
    "secondary": r"(?:secondary\s*keywords?|lsi\s*keywords?|related\s*keywords?|supporting\s*keywords?|other\s*keywords?|keywords|tags)",
    "slug": r"(?:url\s*slug|slug|permalink|url)",
}
_HEADER_RE = re.compile(r"^\s*(?:seo\s*)?(?:meta\s*data|metadata|meta\s*details|seo\s*details|seo\s*data|seo\s*info(?:rmation)?|seo)\s*:?\s*$", re.I)  # a line that only announces the metadata block
_BLOCK_RE = re.compile(r"<(p|h[1-6]|li|div)\b[^>]*>([\s\S]*?)</\1>", re.I)


def _plain(fragment: str) -> str:
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", fragment or "")).split())


def _label_of(text: str) -> tuple[str, str] | None:
    """('meta', 'value') for a labelled metadata line, ('_header', '') for a line like "SEO Metadata"; None for ordinary blog text."""
    if _HEADER_RE.match(text or ""):
        return "_header", ""
    for key, pat in _LABELS.items():
        m = re.match(rf"^\s*{pat}\s*[:\-–—]\s*(.+)$", text, re.I)
        if m and len(text) <= 400:
            return key, m.group(1).strip().strip('"“”')
    return None


def strip_labels(body: str) -> str:
    """The blog without its labelled metadata lines (only short block elements that are nothing but "Label: value")."""
    return _BLOCK_RE.sub(lambda m: "" if _label_of(_plain(m.group(2))) else m.group(0), body)


def _keywords(value: str) -> list[str]:
    return [k for k in dict.fromkeys(" ".join(re.findall(r"[\w'&]+", x.lower())) for x in re.split(r"[,;|\n]", value)) if k]


def extract(body: str, b: Business) -> dict:
    """{title, keyword, secondary, meta, slug} plus which of them were found in the text (`found`) and which are only suggestions."""
    blocks = [(m.group(1).lower(), _plain(m.group(2))) for m in _BLOCK_RE.finditer(body)]
    if not blocks:  # plain text
        blocks = [("p", " ".join(line.split())) for line in re.split(r"\n+", html.unescape(re.sub(r"<[^>]+>", "\n", body)))]
    blocks = [(t, x) for t, x in blocks if x]
    labelled: dict[str, str] = {}
    for _, text in blocks:
        hit = _label_of(text)
        if hit and hit[0] != "_header" and hit[0] not in labelled:
            labelled[hit[0]] = hit[1]
    content = [(t, x) for t, x in blocks if not _label_of(x)]
    found: dict[str, bool] = {}

    blog_title = labelled.get("h1", "") or next((x for t, x in content if t == "h1"), "")  # the heading on the page (H1)
    title = labelled.get("title", "") or blog_title  # the SEO title (shown on Google)
    found["title"], found["blog_title"] = bool(title), bool(blog_title)
    keyword = " ".join(re.findall(r"[\w'&]+", labelled.get("primary", "").lower()))
    found["keyword"] = bool(keyword)
    secondary = [k for k in _keywords(labelled.get("secondary", "")) if k != keyword]
    found["secondary"] = bool(secondary)
    meta = labelled.get("meta", "")
    found["meta"] = bool(meta)

    text = "\n".join(x for _, x in content)
    first_para = next((x for t, x in content if t in ("p", "div") and len(x) >= 60), "")
    ai_used = False
    if not (title and keyword and secondary and meta):
        prompt = "\n".join([
            "You read a blog post that a business wrote itself and give its SEO details. Do NOT rewrite the post.",
            "Business (only to judge the audience):", svc.ai.profile_text(b), "",
            "The post (it may be cut short):", text[:8000], "",
            "Answer with ONE JSON object and nothing else:",
            '{"title": "the blog title, from the post (its first heading or first line) when it has one, else a short title of 40-65 characters",',
            ' "primary": "the ONE keyword of 2-5 words the post is mainly about, lowercase, as people type it into Google",',
            ' "secondary": ["4 to 8 other keywords of 2-6 words the post really covers, lowercase, no duplicates"],',
            ' "meta": "a meta description of 120-155 characters that sums up the post, holding the primary keyword"}',
        ])
        try:
            d = json.loads(re.search(r"\{[\s\S]*\}", svc._chat(prompt, num_predict=500, timeout=60, temperature=0.2)).group(0))
            ai_used = isinstance(d, dict)
        except Exception as exc:  # noqa: BLE001 - no AI answer: the fallbacks below still fill every field
            log.warning("Paste my own blog: AI extraction failed: %s", exc)
            d = {}
        if not isinstance(d, dict):
            d = {}
        title = title or " ".join(str(d.get("title") or "").split())[:255]
        keyword = keyword or " ".join(re.findall(r"[\w'&]+", str(d.get("primary") or "").lower()))
        if not secondary:
            secondary = [k for k in _keywords(",".join(str(x) for x in (d.get("secondary") or []) if isinstance(x, (str, int)))) if k != keyword][:10]
        meta = meta or " ".join(str(d.get("meta") or "").split())

    if not title:  # no H1 and no AI: the first heading, else a short first line
        title = next((x for t, x in content if t.startswith("h")), "") or next((x for _, x in content if len(x) <= 120), "")
    title = title[:255]
    blog_title = (blog_title or title)[:255]
    if not keyword and title:
        keyword = " ".join(re.findall(r"[\w'&]+", title.lower())[:5])
    if not meta and first_para:
        meta = svc.fit_meta(first_para)
    slug_src = labelled.get("slug", "").rstrip("/").rsplit("/", 1)[-1]
    return {"title": title, "blog_title": blog_title, "keyword": keyword[:255], "secondary": secondary[:20], "meta": meta[:500],
            "slug": svc.slugify(slug_src or title, 100), "found": found, "ai": ai_used,
            "labels_removed": len(blocks) - len(content),
            "body": promote_h1(strip_labels(body).strip(), blog_title)}  # the main content only: the metadata lines are in the fields now


def promote_h1(body: str, heading: str) -> str:
    """When the blog has no H1 but its first line is the heading, that line becomes the H1 (so the heading is not shown twice). Text unchanged."""
    if not heading or re.search(r"<h1\b", body, re.I):
        return body
    first = re.match(r"\s*<(p|h[2-6]|div)\b[^>]*>([\s\S]*?)</\1>", body, re.I)
    if first and _plain(first.group(2)).lower() == " ".join(heading.split()).lower():
        return f"<h1>{first.group(2).strip()}</h1>" + body[first.end():]
    return body
