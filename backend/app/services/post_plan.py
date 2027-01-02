"""What the next Google posts are about: the searches the profile should win, one brief for each post, and the hashtags that go under it.

A brief comes from the keyword plan (real searches and the business's own services), never from an invented topic. Hashtags are for readers only: Google does not use them for ranking, so there are at most three."""
import re
from typing import Any

from sqlalchemy.orm import Session

from ..models import Business

ANGLES = ("what is included and how it works, step by step", "how to choose the right one: two or three practical tips", "one question customers often ask, answered plainly",
          "who it suits and when to book or visit", "what to bring or prepare before the visit")
MAX_TAGS = 3
_EMPTY = re.compile(r"\b(near me|nearby|best|top|cheap(est)?|no\.? ?1|number one|affordable)\b", re.I)
_SMALL = {"in", "at", "on", "of", "for", "and", "the", "a", "an", "to", "near", "with", "or"}


def clean(keyword: str | None) -> str:
    """The search without the words a business should not write about itself ("best") or that make no sense in a text ("near me")."""
    out = " ".join(_EMPTY.sub(" ", str(keyword or "")).split())
    return re.sub(r"^(in|at|for)\s+|\s+(in|at|for|near)$", "", out, flags=re.I).strip()


def _need(r: dict[str, Any]) -> tuple[int, int, int]:
    """What helps most comes first: no post about it yet, a search people really make, a Maps place that is within reach (4 to 20)."""
    place = (r.get("maps") or {}).get("position")
    return (1 if r.get("posts") else 0, 0 if r["group"] in ("tracked", "google") else 1, 0 if place and place > 3 else 2 if place else 1)


def own(b: Business, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Google also reports searches that hold another company's name. Only the ones made of words this business uses about itself are written about or followed; a search the owner follows stays."""
    from ..routers.gbp_local_seo import _GENERIC, _words
    known = set(_words(" ".join([b.primary_category or "", *[str(c.get("name") if isinstance(c, dict) else c) for c in (b.secondary_categories or [])], b.description or "",
                                 *[f"{s.get('name') or ''} {s.get('description') or ''}" for s in (b.services or []) if isinstance(s, dict)]]))) | _GENERIC
    here = {"india"} | set(_words(" ".join([b.city or "", b.area or "", b.address or "", " ".join(map(str, b.target_areas or [])), *[str(p.get("name") or "") for p in (b.service_area_places or []) if isinstance(p, dict)]])))
    return [r for r in rows if r["group"] in ("tracked", "idea") or (r["service_words"] and all(w in known for w in r["service_words"]) and all(w in here | known for w in r["place_words"]))]


def briefs(db: Session, b: Business, count: int, recent: list[str], fallback: list[str], turn: int = 0, areas: list[dict[str, Any] | None] | None = None) -> list[dict[str, Any]]:
    """`count` different things to write about: {topic, keyword, angle, area}. `recent` is the text of the last posts, the newest first, `fallback` the plain topics used when the plan has too few,
    `areas` the place each post names (gmb_strategy.post_areas): its search words then come without another place in them."""
    from ..routers.gbp_local_seo import _toks, keyword_plan
    try:
        rows = own(b, sorted(keyword_plan(b, db)["rows"], key=_need))
    except Exception:  # noqa: BLE001 - without the plan the services are still something real to write about
        rows = []
    past = [x.lower() for x in recent]
    found: list[dict[str, str]] = []
    seen: set[str] = set()
    places = {w for r in rows for w in r["place_words"]} | set(_toks(b.city or ""))

    def add(topic: str, keyword: str) -> None:
        key = " ".join(sorted(w for w in _toks(topic) if w not in places))  # the same service in two places is one topic
        if topic and key and key not in seen:
            seen.add(key)
            found.append({"topic": topic[:80], "keyword": keyword[:80]})

    for r in rows:
        if r["group"] != "tracked" and not (r["services"] or r["category"]):
            continue  # not something this business offers
        add(r["services"] or clean(r["keyword"]), clean(r["keyword"]))
    for t in fallback:
        add(clean(t), clean(t))

    def since(x: dict[str, str]) -> int:
        """How many posts ago this was written about, with or without its place in the words."""
        names = {x["topic"].lower(), " ".join(w for w in x["topic"].lower().split() if w not in places)} - {""}
        return next((i for i, text in enumerate(past) if any(n in text for n in names)), len(past))

    picked = sorted(found, key=since, reverse=True)  # what no post was about comes first, then what was longest ago
    picked = [picked[i % len(picked)] for i in range(count)] if picked else []  # few services: the same one again, from another angle
    out = [{**x, "angle": ANGLES[(turn + i + (turn + i) // len(ANGLES)) % len(ANGLES)], "area": (areas or [])[i] if i < len(areas or []) else None} for i, x in enumerate(picked)]
    if any(x["area"] for x in out):
        from .gmb_strategy import place_free
        out = [{**x, "keyword": place_free(b, x["keyword"], places) or x["keyword"], "topic": place_free(b, x["topic"], places) or x["topic"]} if x["area"] else x for x in out]
    return out


def _where(area: dict[str, Any] | None) -> str:
    return "" if not area else f" Name {area['name']} once, " + ("as the place the business is in." if area["home"] else "only as a place customers come from. Never write that the business has a shop, branch, office or team there.")


def lines(items: list[dict[str, Any]]) -> str:
    from . import season
    return "\n".join(f"{i}. Topic: {x['topic']}. Search words to use once, naturally: {x['keyword']}. Write about: {x['angle']}.{_where(x.get('area'))}{season.line(x.get('occasion'))}" for i, x in enumerate(items, 1))


_PLACE = r"(?:shops?|stores?|showrooms?|branch(?:es)?|offices?|outlets?|studios?|boutiques?|centers?|centres?|teams?|locations?)"


def claims_place(text: str | None, area: dict[str, Any] | None) -> bool:
    """The text says the business has a shop or office in an area it only serves: that would be untrue on the profile."""
    if not area or area.get("home"):
        return False
    name = re.escape(area["name"])
    return bool(re.search(rf"\b(?:our|the|a|new)\s+{name}\s+{_PLACE}\b|\b{_PLACE}\s+(?:is\s+|are\s+)?(?:located\s+)?(?:in|at)\s+{name}\b|\b(?:located|based|situated)\s+(?:in|at)\s+{name}\b", text or "", re.I))


def _tag(text: str | None, words: int = 4) -> str:
    parts = [w for w in re.findall(r"[^\W_]+", str(text or "")) if w.lower() not in _SMALL][:words]
    joined = "".join(w if w.isupper() else w[:1].upper() + w[1:] for w in parts)
    return f"#{joined}" if 2 < len(joined) <= 32 and not joined.isdigit() else ""


def hashtags(b: Business, topic: str | None) -> list[str]:
    """The service, the city and the business's own name."""
    out: list[str] = []
    city = {w.lower() for w in re.findall(r"[^\W_]+", b.city or "")}
    service = " ".join(w for w in re.findall(r"[^\W_]+", clean(topic)) if w.lower() not in city)
    for t in (_tag(service), _tag(b.city), _tag(b.name, 2)):
        if t and t.lower() not in [x.lower() for x in out]:
            out.append(t)
    return out[:MAX_TAGS]


def with_hashtags(body: str, tags: list[str], limit: int = 1500) -> str:
    """The text with its hashtags on a last line. A text that already has some keeps its own."""
    if not tags or re.search(r"#\w", body):
        return body
    full = f"{body}\n\n{' '.join(tags)}"
    return full if len(full) <= limit else body


_SUITS = re.compile(r"\b(suits?|fits?|works?|feels?)((?:\s+(?:you|your|her|him|them|the|this|day|event|occasion|body|style|plans?)){0,3})\s+best\b", re.I)


def settle(text: str | None, name: str = "") -> str:
    """Harmless phrases that read like a claim or a discount ("suits you best", "our studio offers lehengas") in plain words. A real claim ("the best shop") is left for a person to see."""
    out = _SUITS.sub(r"\1\2", str(text or ""))
    out = re.sub(r"\b(look(?:s|ing)?)\s+(?:your|their|his|her)\s+best\b", r"\1 good", out, flags=re.I)
    who = "|".join(["studio", "shop", "team", "collection", "range", *([re.escape(name)] if name else [])])
    out = re.sub(rf"\b({who})\s+offers(?=\s+[a-z])(?!\s+(?:end|ends|valid|on|up|off|a\s+discount|discounts?)\b)", r"\1 has", out, flags=re.I)
    return re.sub(r"\b(we)\s+(also\s+)?offer(?=\s+[a-z])(?!\s+(?:a\s+discount|discounts?|up|free)\b)", lambda m: f"{m.group(1)} {m.group(2) or ''}have", out, flags=re.I)


def without_hashtags(text: str | None) -> str:
    return " ".join(re.sub(r"#\w+", " ", str(text or "")).split())
