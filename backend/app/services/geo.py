"""GEO / AEO tracker: does the business get named when customers ask AI engines?

Runs each prompt through every configured engine (OpenAI-compatible: Gemini, Groq,
NVIDIA; plus Anthropic), then checks the answer for the business name, its position in a
list, cited URLs and competitors. Engines without a key are skipped and shown as "not connected";
with none at all nothing is stored (DataUnavailable): results are never invented. API answers can
differ from logged-in apps: read as a trend. Only the engines in ENGINE_NAMES are ever queried:
"AI Overviews" has no API and is never reported.
"""
import logging
import re
from typing import Any

import httpx
from openai import OpenAI
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import release_connection
from ..errors import DataUnavailable
from ..models import Business, Competitor, GeoPrompt, GeoResult

log = logging.getLogger("seo.geo")
URL_RE = re.compile(r"https?://[^\s)\]>\"']+")


def _engines() -> dict[str, Any]:
    s = get_settings()
    found: dict[str, Any] = {}
    if s.openai_api_key:
        found["ChatGPT"] = ("openai", "https://api.openai.com/v1", s.openai_api_key, "gpt-4o-mini")
    if s.perplexity_api_key:
        found["Perplexity"] = ("openai", "https://api.perplexity.ai", s.perplexity_api_key, "sonar")
    if s.gemini_api_key:
        found["Gemini"] = ("openai", "https://generativelanguage.googleapis.com/v1beta/openai/", s.gemini_api_key, "gemini-flash-latest")
    if s.groq_api_key:
        found["Groq"] = ("openai", "https://api.groq.com/openai/v1", s.groq_api_key, "openai/gpt-oss-120b")
    if s.nvidia_api_key:
        found["NVIDIA"] = ("openai", "https://integrate.api.nvidia.com/v1", s.nvidia_api_key, "nvidia/nemotron-3.5-lightning-30b-a3b")
    if s.anthropic_api_key:
        found["Claude"] = ("anthropic", None, s.anthropic_api_key, "claude-haiku-5-5")
    return found


ENGINE_NAMES = ("ChatGPT", "Perplexity", "Gemini", "Groq", "NVIDIA", "Claude")


def engine_status() -> list[dict[str, Any]]:
    """Every engine we can query and whether its key is set: an engine without a key is "not connected", never faked."""
    on = _engines()
    return [{"engine": n, "connected": n in on, "env": ENV_NAMES[n]} for n in ENGINE_NAMES]


ENV_NAMES = {"ChatGPT": "OPENAI_API_KEY", "Perplexity": "PERPLEXITY_API_KEY", "Gemini": "GEMINI_API_KEY", "Groq": "GROQ_API_KEY", "NVIDIA": "NVIDIA_API_KEY", "Claude": "ANTHROPIC_API_KEY"}


def test_engine(name: str) -> dict[str, Any]:
    """One tiny real question to the engine: proves the key works (and what the error is when it does not)."""
    engine = _engines().get(name)
    if name not in ENV_NAMES:
        return {"engine": name, "ok": False, "message": "Unknown engine."}
    if engine is None:
        return {"engine": name, "ok": False, "message": f"Not connected: set {ENV_NAMES[name]} on the server and restart it."}
    try:
        _ask((engine[0], engine[1], engine[2], engine[3]), "Reply with the single word: OK")
        return {"engine": name, "ok": True, "message": "Connected: the engine answered."}
    except Exception as exc:  # the provider's own message (bad key, no credit, rate limit) is what the person needs
        return {"engine": name, "ok": False, "message": f"The key is set but the engine refused it: {str(exc)[:200]}"}


def require_engines() -> dict[str, Any]:
    """The engines that have a key. With none there is nothing real to run: say what to set up."""
    engines = _engines()
    if not engines:
        raise DataUnavailable("AI visibility needs at least one AI engine key: set OPENAI_API_KEY, PERPLEXITY_API_KEY, GEMINI_API_KEY, GROQ_API_KEY, NVIDIA_API_KEY or ANTHROPIC_API_KEY.")
    return engines


def _ask(engine: tuple, prompt: str) -> str:
    kind, base, key, model = engine
    if kind == "anthropic":
        r = httpx.post("https://api.anthropic.com/v1/messages", headers={"x-api-key": key, "anthropic-version": "2023-06-01"},
                       json={"model": model, "max_tokens": 800, "messages": [{"role": "user", "content": prompt}]}, timeout=60)
        r.raise_for_status()
        return "".join(c.get("text", "") for c in r.json().get("content", []))
    client = OpenAI(base_url=base, api_key=key, timeout=60)
    r = client.chat.completions.create(model=model, max_tokens=800, messages=[{"role": "user", "content": prompt}])
    return r.choices[0].message.content or ""


def analyse_answer(answer: str, business: Business, competitors: list[str]) -> dict[str, Any]:
    """Is the business named, where in a list, with which competitors and cited URLs (pure)."""
    low = answer.lower()
    names = [business.name.lower()] + ([business.name.split(" ")[0].lower()] if len(business.name.split(" ")[0]) > 4 else [])
    hit = next((low.find(n) for n in names if n in low), -1)
    position = None
    if hit >= 0:
        # List items started before the mention, its own line included: the 2nd item -> 2.
        position = max(1, len(re.findall(r"(?m)^\s*(?:\d+[.)]|[-*•])\s+", answer[:hit])))
    tone = None
    if hit >= 0:
        window = low[max(0, hit - 200): hit + 300]
        tone = "negative" if re.search(r"complain|poor|bad|avoid|negative", window) else "positive" if re.search(r"highly|recommend|best|excellent|top|trusted|popular", window) else "neutral"
    return {"mentioned": hit >= 0, "position": position, "sentiment": tone,
            "competitors": [c for c in competitors if c.lower() in low], "cited_urls": URL_RE.findall(answer)[:10],
            "excerpt": answer[max(0, hit - 150): hit + 350] if hit >= 0 else answer[:400]}


def default_prompts(b: Business) -> list[str]:
    cat = (b.primary_category or "business").lower()
    place = (b.area or b.city or "").strip(" ,")
    svc = [s.get("name", "").lower() for s in (b.services or []) if s.get("name")]
    out = [f"best {cat} in {place}", f"{cat} near {place} {b.city or ''}".strip(), f"is {b.name} good", f"top rated {cat} {b.city or place}",
           f"alternatives to {b.name}", f"{b.name} vs other {cat} in {b.city or place}", f"how to choose a {cat} in {b.city or place}"]
    if svc:
        out += [f"{svc[0]} in {b.city or place} cost", f"where to get {svc[0]} in {place}"]
    return out


def known_competitors(db: Session, b: Business) -> list[str]:
    """Names of the competitors saved for the project (Competitor Finder), so AI answers can be checked for them."""
    names: list[str] = []
    seen: set[str] = set()

    def add(n: str) -> None:
        n = n.strip(" -|,.")
        if len(n) >= 4 and n.lower() not in seen and n.lower() != (b.name or "").lower():
            seen.add(n.lower())
            names.append(n)

    for c in db.scalars(select(Competitor).where(Competitor.business_id == b.id)):
        # Google listing names carry a tagline ("GrowthPixel - Healthcare Digital Marketing Agency in Pune"): an AI answer says the brand part only
        add(re.split(r"\s+[-–—|:]\s+|\s*\|\s*", c.name or "")[0])
        host = re.sub(r"^https?://(www\.)?", "", c.website or "").split("/")[0].lower()
        stem = host.split(".")[0] if host.count(".") else ""
        if len(stem) >= 6:
            add(stem)
    return names[:60]


def run_prompts(db: Session, b: Business, competitors: list[str] | None = None) -> dict[str, Any]:
    engines = require_engines()  # raises DataUnavailable before anything is stored
    prompts = list(db.scalars(select(GeoPrompt).where(GeoPrompt.business_id == b.id, GeoPrompt.active.is_(True))))
    if not prompts:
        prompts = [GeoPrompt(business_id=b.id, prompt=p) for p in default_prompts(b)]
        db.add_all(prompts)
        db.commit()
    competitors = competitors or known_competitors(db, b)  # the project's own competitor list: the brands to look for inside every AI answer
    saved = 0
    release_connection(db)  # the prompts are read: no connection is held while the AI engines answer (the results are saved together at the end)
    if engines:
        for p in prompts:
            for name, engine in engines.items():
                try:
                    a = analyse_answer(_ask(engine, p.prompt), b, competitors)
                except Exception as exc:  # one engine failing must not stop the run, and a failure is not "you were not named": nothing is stored for it
                    log.warning("GEO: %s failed on %r: %s", name, p.prompt[:60], str(exc)[:160])
                    continue
                db.add(GeoResult(business_id=b.id, prompt_id=p.id, engine=name, mentioned=a["mentioned"], position=a["position"], sentiment=a["sentiment"],
                                 competitors=a["competitors"], cited_urls=a["cited_urls"], answer_excerpt=a["excerpt"], data_source="live"))
                saved += 1
    db.commit()
    return share_of_voice(db, b)


def share_of_voice(db: Session, b: Business, results: list[GeoResult] | None = None) -> dict[str, Any]:
    """Share of prompts naming the business, per engine, from the latest result per prompt+engine.
    `results` (this business's results, newest first) saves the query when a caller has already loaded them for many businesses."""
    latest: dict[tuple[int, str], GeoResult] = {}
    for g in (results if results is not None else db.scalars(select(GeoResult).where(GeoResult.business_id == b.id).order_by(GeoResult.created_at.desc()))):
        latest.setdefault((g.prompt_id, g.engine), g)
    by_engine: dict[str, list[bool]] = {}
    for (_, engine), g in latest.items():
        by_engine.setdefault(engine, []).append(g.mentioned)
    per = {e: round(sum(v) / len(v) * 100) for e, v in by_engine.items() if v}
    sources: dict[str, int] = {}
    for g in latest.values():
        for u in g.cited_urls or []:
            host = re.sub(r"^https?://(www\.)?", "", u).split("/")[0]
            sources[host] = sources.get(host, 0) + 1
    return {"overall": round(sum(per.values()) / len(per)) if per else 0, "per_engine": per,
            "top_sources": sorted(({"host": h, "citations": n} for h, n in sources.items()), key=lambda x: -x["citations"])[:10],
            "data_source": next(iter(latest.values())).data_source if latest else None}
