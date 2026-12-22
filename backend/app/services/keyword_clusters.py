"""Keyword clusters for the AI Article Generator (Phase 3), built on the Topic Finder's validation (services/topic_validation.py).

- validate: each keyword gets its spam verdict, its fit with the business, intent (with confidence), a volume confidence, and its SEO difficulty
  ONLY when a real difficulty check was kept for it (keyword_reports). Keyword.difficulty is not used: keyword_metrics.fill() stores Google Ads'
  paid competition index there, so a 0 means "few advertisers", not "easy to rank". Spam and off-topic keywords are flagged (``selectable`` false),
  never deleted.
- cluster: groups selectable keywords by topic (shared word stems) and intent family, removes duplicates (same words in another case, spacing,
  punctuation, plural or order are one keyword: kept once, the others listed as variants), and names one primary keyword per cluster with its
  secondary and long-tail keywords.
- overlap: existing articles of the project (drafts and published) that already target the same keyword or a very similar topic.

Everything here only reads: no keyword or article is changed."""
from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import defer
from sqlalchemy.orm import Session

from ..models import Article, Business, Keyword, KeywordReport
from . import topic_validation as tv

INTENT_FAMILY = {"informational": "learn", "commercial": "buy", "transactional": "buy", "local": "local", "navigational": "brand"}
LONG_TAIL_WORDS = 4  # four or more words is a long-tail search
MAX_CLUSTER_KEYWORDS = 10  # primary + secondary + long-tail sent to the writer (it works best with 5 to 10)


def _key(keyword: str) -> str:
    return tv.normalize(keyword)


# Words whose presence does not make another search ("check my backlinks" = "check backlinks"). Words like free, best, tool or near me do.
_DUP_IGNORE = {"a", "an", "the", "of", "for", "to", "in", "on", "my", "your", "our", "and", "is", "with", "at", "by"}


def _dup_key(keyword: str) -> tuple[str, ...]:
    """The same search, whatever the case, spacing, punctuation, plural, word order or filler words: "SEO companies" = "company seo"."""
    words = [tv.stem(t) for t in _key(keyword).split() if t not in _DUP_IGNORE]
    return tuple(sorted(set(words or [tv.stem(t) for t in _key(keyword).split()])))


def _family_key(keyword: str) -> tuple[str, ...]:
    """The topic words of a keyword (generic search words left out), for measuring how related two keywords are."""
    return tuple(sorted(set(tv.content_stems(keyword) or [tv.stem(t) for t in _key(keyword).split()])))


# ------------------------------------------------------------------------------------------------------------------------ difficulty
def verified_difficulty(db: Session, business_id: int, keywords: list[str]) -> dict[str, dict]:
    """SEO difficulty actually worked out for these keywords (the difficulty endpoints keep each check in keyword_reports), any country and
    places, the latest one: {normalized keyword: {score, country, saved_at}}. A keyword never checked is absent: shown as "Not checked", never 0."""
    keys = list({" ".join(k.lower().split())[:255] for k in keywords if k})
    out: dict[str, dict] = {}
    for i in range(0, len(keys), 500):
        rows = db.execute(select(KeywordReport.keyword, KeywordReport.country, KeywordReport.payload, KeywordReport.fetched_at).where(
            KeywordReport.business_id == business_id, KeywordReport.kind == "difficulty", KeywordReport.keyword.in_(keys[i:i + 500]))).all()
        for kw, country, payload, at in rows:
            score = payload.get("score") if isinstance(payload, dict) else None
            if score is None:
                continue
            if kw not in out or (at and out[kw]["_at"] and at > out[kw]["_at"]):
                out[kw] = {"score": score, "country": country, "saved_at": at.isoformat() if at else None, "_at": at}
    for v in out.values():
        v.pop("_at", None)
    return out


# ------------------------------------------------------------------------------------------------------------------------ validation
def validate(rows: list[dict[str, Any]], business_vocab: set[str] | None, difficulty: dict[str, dict] | None = None,
             places: list[str] | None = None, min_volume: int = tv.DEFAULT_MIN_VOLUME) -> list[dict[str, Any]]:
    """Adds the validation fields to keyword rows ({keyword, volume, ...}): spam, business fit, selectable, intent, confidence and verified SEO difficulty."""
    out = []
    for r in rows:
        kw = str(r.get("keyword") or "").strip()
        if not kw:
            continue
        spam = tv.spam_reason(kw)
        fit, basis = tv.business_relevance(kw, business_vocab) if business_vocab else (None, None)
        intent = tv.classify_intent(kw, places)
        vol = r.get("volume")
        reasons = ["no_volume"] if not vol else ["low_volume"] if vol < min_volume else []
        kd = (difficulty or {}).get(" ".join(kw.lower().split()))
        hidden_reason = f"spam ({spam})" if spam else (basis if fit == "weak" else None)
        out.append({**r, "keyword": kw,
                    "spam": spam is not None, "spam_reason": spam, "business_relevance": fit, "business_basis": basis,
                    "selectable": hidden_reason is None, "hidden_reason": hidden_reason,
                    "intent": intent["intent"], "intent_confidence": intent["confidence"], "intent_basis": intent["basis"],
                    # no monthly history here (that is on Topic Finder): the confidence says whether the search volume is enough to trust
                    "confidence": "low" if reasons else "high", "confidence_reasons": reasons,
                    "seo_difficulty": kd["score"] if kd else None, "seo_difficulty_checked": kd is not None})
    return out


# ------------------------------------------------------------------------------------------------------------------------ clusters
# Action and tool words that say nothing about the topic: "check my backlinks" and "check web traffic" are different topics.
GENERIC_STEMS = {"check", "checker", "find", "finder", "get", "use", "make", "guide", "tip", "idea", "way", "list", "analyzer", "analyser",
                 "generator", "calculator", "example", "type", "learn", "meaning", "definition"}


def _topic_stems(stems: tuple[str, ...]) -> tuple[str, ...]:
    return tuple(s for s in stems if s not in GENERIC_STEMS) or stems


def _related(a: tuple[str, ...], b: tuple[str, ...]) -> float:
    """Share of the shorter keyword's topic word stems that the other one has (prefix-tolerant: "rent" ~ "rental"); generic words do not count."""
    a, b = _topic_stems(a), _topic_stems(b)
    if not a or not b:
        return 0.0
    hits = sum(1 for x in a if any(tv._same_word(x, y) for y in b))
    return hits / min(len(a), len(b))


def cluster(rows: list[dict[str, Any]], max_keywords: int = MAX_CLUSTER_KEYWORDS) -> dict[str, Any]:
    """Clusters of selectable keywords. rows: validated rows (validate()); unselectable ones are left out and counted.

    Duplicates first: rows with the same words (case, spacing, punctuation, plural, order) are one keyword, the higher-volume one kept.
    Then, by volume (highest first), each keyword joins the first cluster in its intent family whose primary or members share at least half of its
    word stems, or starts a new one. In a cluster: the primary is the most-searched keyword of at most three words (else the most-searched),
    long-tail = four or more words, secondary = the rest."""
    usable = [r for r in rows if r.get("selectable", True)]
    skipped = len(rows) - len(usable)
    by_family: dict[tuple[str, ...], dict[str, Any]] = {}
    duplicates = 0
    for r in sorted(usable, key=lambda x: -(x.get("volume") or 0)):
        fk = _dup_key(r["keyword"])
        if fk in by_family:
            duplicates += 1
            by_family[fk].setdefault("variants", []).append(r["keyword"])
            continue
        by_family[fk] = {**r, "variants": list(r.get("variants") or [])}

    groups: list[dict[str, Any]] = []
    for r in by_family.values():  # already highest volume first
        stems = _family_key(r["keyword"])
        fam = INTENT_FAMILY.get(r.get("intent") or "informational", "learn")
        home = next((g for g in groups if g["family"] == fam and any(_related(stems, s) >= 0.5 for s in g["stems"][:4])), None)
        if home is None:
            groups.append({"family": fam, "stems": [stems], "members": [r]})
        else:
            home["stems"].append(stems)
            home["members"].append(r)

    clusters = []
    for g in groups:
        members = g["members"]
        short = [m for m in members if len(_key(m["keyword"]).split()) < LONG_TAIL_WORDS]
        primary = max(short or members, key=lambda m: m.get("volume") or 0)
        rest = [m for m in members if m is not primary]
        long_tail = [m for m in rest if len(_key(m["keyword"]).split()) >= LONG_TAIL_WORDS]
        secondary = [m for m in rest if m not in long_tail]
        room = max(0, max_keywords - 1)
        sec_in, lt_in = secondary[:room], long_tail[:max(0, room - len(secondary[:room]))]
        intents = [m.get("intent") for m in members]
        clusters.append({
            "id": _key(primary["keyword"]).replace(" ", "-"),
            "name": primary["keyword"],
            "intent": max(set(intents), key=intents.count),
            "primary": primary,
            "secondary": sec_in,
            "long_tail": lt_in,
            "left_out": [m["keyword"] for m in (secondary[room:] + long_tail[len(lt_in):])],  # past the writer's 10 keywords
            "keywords": [primary["keyword"], *[m["keyword"] for m in sec_in], *[m["keyword"] for m in lt_in]],
            "total_volume": sum(m.get("volume") or 0 for m in members),
            "size": len(members),
        })
    clusters.sort(key=lambda c: (c["size"] == 1, -c["total_volume"]))  # real groups first, then single keywords; each by searches
    return {"clusters": clusters, "duplicates_merged": duplicates, "not_selectable": skipped}


# ------------------------------------------------------------------------------------------------------------------------ business context
def business_vocab(db: Session, b: Business) -> set[str] | None:
    tracked = db.scalars(select(Keyword.keyword).where(Keyword.business_id == b.id)).all()
    return tv.business_vocabulary(tv.business_profile_texts(b), list(tracked)) or None


def places_of(b: Business) -> list[str]:
    return [p for p in (b.city, b.area) if p]


# ------------------------------------------------------------------------------------------------------------------------ article overlap
def _topic_overlap(a: str, b: str) -> float:
    from .seo_workflow.stages import _overlap  # the writer's own measure of "same topic" (meaningful words of the shorter text)
    return _overlap(a, b)


def overlap(db: Session, b: Business, primary: str, secondary: list[str] | None = None, topic: str | None = None,
            exclude_article_id: int | None = None) -> list[dict[str, Any]]:
    """Existing articles of this project (written, being written or published; failed ones are skipped) that a new article on these keywords
    would compete with: the same primary keyword, the new primary used by them (or theirs by it), or a very similar title / topic."""
    p = _key(primary)
    if not p:
        return []
    ours = {p, *(_key(k) for k in (secondary or []) if k)}
    subject = topic or primary
    matches = []
    for a in db.scalars(select(Article).options(defer(Article.body)).where(Article.business_id == b.id, Article.status != "failed")):
        if exclude_article_id and a.id == exclude_article_id:
            continue
        theirs_primary = _key(a.keyword or "")
        theirs = {theirs_primary, *(_key(k) for k in (a.secondary_keywords or []) if k)} - {""}
        reason, level = None, None
        if theirs_primary and theirs_primary == p:
            reason, level = "Targets the same primary keyword", "high"
        elif p in theirs or (theirs_primary and theirs_primary in ours):
            reason, level = "Uses this primary keyword (or yours uses theirs)", "high"
        else:
            shared = sorted(ours & theirs)
            title_like = max(_topic_overlap(subject, a.title or ""), _topic_overlap(subject, a.topic or ""), _topic_overlap(primary, a.keyword or ""))
            if title_like >= 0.75:
                reason, level = "A very similar topic", "medium"
            elif len(shared) >= 2:
                reason, level = f"Shares {len(shared)} keywords: {', '.join(shared[:3])}", "medium"
        if reason:
            matches.append({"article_id": a.id, "title": a.title or a.topic or a.keyword, "keyword": a.keyword, "status": a.status,
                            "publishing_status": getattr(a, "publishing_status", None), "reason": reason, "level": level})
    matches.sort(key=lambda m: (m["level"] != "high", -m["article_id"]))
    return matches[:10]
