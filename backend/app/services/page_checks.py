"""The Page SEO checks of ONE page, from its HTML, so a change can be measured: which checks were red before it and which are green after it.
Same checks as the Page SEO screen (without the two that need the whole site: unique title / description)."""
from __future__ import annotations

from typing import Any

TITLE, DESC = (20, 65), (70, 170)  # the same limits the safety check allows


def evaluate(p: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """{check: {ok, soft, value}} for one analysed page (crawler.analyse_html)."""
    def rng(n, r):
        return bool(n) and r[0] <= n <= r[1]
    rows = [
        ("Page loads", p.get("status") == 200, False, f"HTTP {p.get('status') or '?'}"),
        ("Can be indexed", not p.get("noindex"), False, "noindex is set" if p.get("noindex") else "Allowed"),
        ("Text is in the HTML", not p.get("js_only"), False, "Empty without JavaScript" if p.get("js_only") else "Yes"),
        ("Title length", rng(p.get("title_length"), TITLE), False, f"{p.get('title_length')} characters" if p.get("title_length") else "Missing"),
        ("Meta description", rng(p.get("description_length"), DESC), False, f"{p.get('description_length')} characters" if p.get("description_length") else "Missing"),
        ("One H1", p.get("h1_count") == 1, False, f"{p.get('h1_count') or 0} H1"),
        ("Sub-headings (H2)", (p.get("h2_count") or 0) > 0, True, f"{p.get('h2_count') or 0} H2"),
        ("Language set", bool(p.get("lang")), True, p.get("lang") or "Missing"),
        ("Canonical URL", bool(p.get("canonical")), True, "Set" if p.get("canonical") else "Not set"),
        ("Structured data", bool(p.get("schema")), True, ", ".join(p.get("schema") or []) or "None"),
        ("Share image (Open Graph)", bool(p.get("og_image")), True, "Set" if p.get("og_image") else "Missing"),
        ("Image alt text", not p.get("images_missing_alt"), True, f"{p.get('images_missing_alt')} images without" if p.get("images_missing_alt") else "All have alt text"),
        ("Mobile viewport", bool(p.get("viewport")), False, "Set" if p.get("viewport") else "Missing"),
        ("Analytics tag (Google)", bool(p.get("analytics")), True, ", ".join(p.get("analytics") or []) or "None found"),
        ("Content depth", (p.get("words") or 0) >= 300, True, f"{p.get('words') or 0} words"),
    ]
    return {k: {"ok": bool(ok), "soft": soft, "value": v} for k, ok, soft, v in rows}


def of_html(url: str, status: int, html: str) -> dict[str, dict[str, Any]]:
    from . import crawler, head_spec
    c = crawler.analyse_html(url, status, html or "")
    return evaluate({"status": c.get("status"), "noindex": c.get("noindex"), "js_only": c.get("javascript_only"), "title_length": c.get("title_length"),
                     "description_length": c.get("meta_description_length"), "h1_count": c.get("h1_count"), "h2_count": c.get("h2_count"), "lang": c.get("lang"),
                     "canonical": c.get("canonical"), "schema": c.get("schema_types"), "og_image": c.get("og_image"), "images_missing_alt": c.get("images_missing_alt"),
                     "viewport": c.get("has_viewport"), "words": c.get("word_count"), "analytics": head_spec.analytics_in(html or "")})


def compare(before: dict, after: dict) -> dict[str, Any]:
    """What the change did: checks that turned green, checks still red (must fix) or amber (recommended), and any that got worse."""
    fixed = [k for k, a in after.items() if a["ok"] and not (before.get(k) or {"ok": True})["ok"]]
    worse = [k for k, a in after.items() if not a["ok"] and (before.get(k) or {"ok": False})["ok"]]
    still = [{"check": k, "value": a["value"], "level": "amber" if a["soft"] else "red"} for k, a in after.items() if not a["ok"] and k not in worse]
    return {"fixed": fixed, "worse": worse, "still": still, "red_before": sum(1 for v in before.values() if not v["ok"] and not v["soft"]), "red_after": sum(1 for v in after.values() if not v["ok"] and not v["soft"])}
