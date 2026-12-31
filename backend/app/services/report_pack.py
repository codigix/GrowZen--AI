"""The complete report sold on the free-audit page (Rs 99): every finding grouped as technical, non-technical, on-page and off-page, plus a 3 month growth plan.

Built only from what the audit measured. The plan orders those findings (month 1: the most serious technical problems, month 2: on-page and content, month 3: off-page and the rest);
it never adds a finding the audit did not make. `teaser` is what a visitor sees before paying: counts and titles of the sections, never a finding's text or its fix.
"""
import re
from typing import Any

PRICE_INR = 99
GROUPS = [("technical", "Technical"), ("non_technical", "Non-technical"), ("on_page", "On-page"), ("off_page", "Off-page")]
_OFF = re.compile(r"backlink|authority|link building|citation|mention|social|directory|directories|competitor|nearby|reputation", re.I)
_ON = re.compile(r"title|meta|heading|\bh1\b|content|word|thin|image|alt text|keyword|duplicate|internal link|anchor|description|services|summary|categor", re.I)
_NON = re.compile(r"user experience|\bux\b|accessib|brand|conversion|trust|contact|review|photo|reply|replies|post|hours|phone|address|\bai\b|faq|llms|rating", re.I)
PRIO = {"High": 0, "Medium": 1, "Low": 2}


def _group(text: str) -> str:
    if _OFF.search(text):
        return "off_page"
    if _ON.search(text):
        return "on_page"
    if _NON.search(text):
        return "non_technical"
    return "technical"


def _items(tool: str, r: dict[str, Any]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    if tool == "seo":
        for i in (r.get("technical") or {}).get("issues") or []:
            text = f"{i.get('area') or ''} {i.get('title') or ''} {i.get('kind') or ''}"
            out.append({"title": i.get("title"), "priority": i.get("priority") or "Medium", "fix": i.get("fix"), "pages": i.get("pages"), "group": _group(text)})
        for c in ((r.get("checklist") or {}).get("categories") or []):
            for p in c.get("problems") or []:
                if any(o["title"] == p.get("name") for o in out):
                    continue
                out.append({"title": p.get("name"), "priority": "High" if p.get("status") == "fail" else "Medium", "fix": p.get("fix"), "pages": None, "group": _group(f"{c.get('label')} {p.get('name')}")})
        off = next((c for c in r.get("categories") or [] if c.get("key") == "offpage"), None)
        if off and off.get("score") is not None and off["score"] < 60:
            out.append({"title": f"Low site authority ({off['score']} of 100)", "priority": "Medium", "fix": "Earn links from relevant sites: local directories, suppliers, partners, press and your own content.", "pages": None, "group": "off_page"})
    else:
        from .gmb_quick import _area
        for p in r.get("problems") or []:
            area = p.get("area") or _area(p.get("key") or "")
            group = {"Website": "technical", "Services and description": "on_page", "Against nearby competitors": "off_page", "Photos and reviews": "non_technical", "Replies and activity": "non_technical"}.get(area, "non_technical")
            out.append({"title": p.get("label"), "priority": p.get("priority") or "Medium", "fix": p.get("fix"), "pages": None, "group": group})
    seen, uniq = set(), []
    for i in out:
        if i["title"] and i["title"] not in seen:
            seen.add(i["title"])
            uniq.append(i)
    return sorted(uniq, key=lambda i: PRIO.get(i["priority"], 1))


def build(tool: str, r: dict[str, Any]) -> dict[str, Any]:
    items = _items(tool, r)
    sections = [{"key": k, "title": t, "items": [i for i in items if i["group"] == k]} for k, t in GROUPS]
    by = {s["key"]: s["items"] for s in sections}
    first = [i for i in by["technical"] if i["priority"] != "Low"] + [i for i in by["non_technical"] if i["priority"] == "High"]
    second = by["on_page"] + [i for i in by["non_technical"] if i["priority"] != "High"] + [i for i in by["technical"] if i["priority"] == "Low"]
    third = by["off_page"]
    plan = [
        {"month": 1, "title": "Fix what holds you back", "tasks": first},
        {"month": 2, "title": "Improve pages and profile content", "tasks": second},
        {"month": 3, "title": "Build authority and keep it growing", "tasks": third + [{"title": "Run the audit again and compare every score with today", "priority": "Low", "fix": None, "pages": None, "group": "technical"}]},
    ]
    return {"total": len(items), "sections": sections, "plan": plan}


def teaser(pack: dict[str, Any]) -> dict[str, Any]:
    """Counts only. No finding's title, no fix, no page."""
    return {
        "total": pack["total"],
        "high": sum(1 for s in pack["sections"] for i in s["items"] if i["priority"] == "High"),
        "sections": [{"key": s["key"], "title": s["title"], "count": len(s["items"])} for s in pack["sections"]],
        "plan": [{"month": m["month"], "title": m["title"], "tasks": len(m["tasks"])} for m in pack["plan"]],
    }
