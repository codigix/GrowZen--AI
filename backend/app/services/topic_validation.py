"""Validates Keyword Planner ideas before they are shown as blog topics (Topic Finder).

Every check here works only on what the Planner returned: no volume, growth or difficulty is
invented. A value that cannot be worked out honestly is ``None``, with the reason alongside.

- Spam: a keyword on the gambling / adult / piracy lists or that looks like a spam code
  ("rajadewa138") is rejected and reported with its reason. Nothing else is ever dropped.
- Relevance: "direct" (shares a word with the seed), "related" (its words belong to the topic's
  vocabulary, built from the direct ideas: "link building" for "seo"), or "weak". Weak rows are
  still returned, marked to be hidden by default, so a valid keyword is never lost to the filter.
- Duplicates: rows whose case / spacing / punctuation differ are merged; the higher-volume row
  stays and the others are listed in ``variants``.
- Growth: average of the last 3 months against the 3 months before, and the same 3 months a
  year earlier (YoY). Missing months or a zero baseline give ``None``, never a made-up number.
- Confidence: Planner rounds volumes into fixed steps (…3,600 → 4,400 → 5,400…). A change of at
  most one step is flagged as a possible rounding effect; low volume and missing history lower
  the confidence too.
- Intent: rule-based, five types, each with a confidence and the rule that matched.
"""
from __future__ import annotations

import bisect
import math
import re
import unicodedata
from typing import Any

DEFAULT_MIN_VOLUME = 200  # below this a growth percentage is mostly noise (110 → 260 reads as +136%)

MONTHS = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"]

# The volume steps Keyword Planner rounds its figures to (average and monthly). Above the table the
# steps keep growing by roughly 22%, which _step_index() extends to.
PLANNER_BUCKETS = [
    10, 20, 30, 40, 50, 70, 90, 110, 140, 170, 210, 260, 320, 390, 480, 590, 720, 880, 1000, 1300, 1600, 1900,
    2400, 2900, 3600, 4400, 5400, 6600, 8100, 9900, 12100, 14800, 18100, 22200, 27100, 33100, 40500, 49500,
    60500, 74000, 90500, 110000, 135000, 165000, 201000, 246000, 301000, 368000, 450000, 550000, 673000, 823000,
    1000000, 1220000, 1500000, 1830000, 2240000, 2740000, 3350000, 4090000, 5000000,
]

# --- text helpers -------------------------------------------------------------------------------

STOPWORDS = {
    "a", "an", "the", "and", "or", "of", "for", "to", "in", "on", "at", "by", "with", "from", "is", "are", "was", "be",
    "how", "what", "why", "when", "who", "which", "where", "do", "does", "can", "i", "my", "me", "you", "your", "it",
    "near", "nearby", "best", "top", "free", "online", "app", "apps", "com", "www", "new", "vs", "versus",
    # generic business words: two keywords sharing only these ("seo services", "cleaning services") are not related
    "service", "company", "agency", "tool", "software", "price", "pricing", "cost", "near", "india", "list",
}


def normalize(keyword: str) -> str:
    """Lower case, punctuation to spaces, single spaces: the key two keywords are duplicates under."""
    text = unicodedata.normalize("NFKC", str(keyword)).lower()
    text = re.sub(r"[^\w\s]|_", " ", text)
    return " ".join(text.split())


def stem(word: str) -> str:
    """A light suffix strip, enough to make "backlinks" meet "backlink" and "building" meet "build"."""
    w = word.lower()
    if len(w) > 4 and w.endswith("ies"):
        return w[:-3] + "y"
    if len(w) > 4 and w.endswith(("ches", "shes", "sses", "xes")):
        return w[:-2]
    if len(w) > 3 and w.endswith("s") and not w.endswith(("ss", "us", "is")):
        return w[:-1]
    if len(w) > 5 and w.endswith("ing"):
        return w[:-3]
    return w


def content_stems(keyword: str) -> list[str]:
    return [stem(t) for t in normalize(keyword).split() if t not in STOPWORDS and not t.isdigit()]


def _same_word(a: str, b: str) -> bool:
    """Equal stems, or one a prefix of the other when both are at least 4 letters ("rent" / "rental")."""
    if a == b:
        return True
    short, long_ = sorted((a, b), key=len)
    return len(short) >= 4 and long_.startswith(short)


def _latin_share(text: str) -> float:
    letters = [c for c in text if c.isalpha()]
    if not letters:
        return 1.0
    return sum(1 for c in letters if "LATIN" in unicodedata.name(c, "")) / len(letters)


# --- spam -------------------------------------------------------------------------------------------

SPAM_TOKENS = {
    "gambling": {"situs", "gacor", "togel", "judi", "maxwin", "sbobet", "slot88", "1xbet", "bet365", "parimatch", "satta", "matka", "casino", "betting", "bandar"},
    "adult": {"porn", "porno", "xxx", "xnxx", "xvideos", "hentai", "nsfw", "onlyfans", "nude", "nudes", "escort", "escorts"},
    "piracy": {"keygen", "torrent", "torrents", "cracked", "warez"},
}
SPAM_PHRASES = {"gambling": ("slot online", "online slot", "slot gacor", "slot demo"), "piracy": ("mod apk", "crack download")}
SPAM_CODE = re.compile(r"^[a-z]{4,}\d{3,}$")  # "rajadewa138": spam-site names, never a search people make about a topic


def spam_reason(keyword: str) -> str | None:
    """Why a keyword is spam ("gambling", "adult", "piracy", "spam_code"), or None when it is not."""
    norm = normalize(keyword)
    tokens = set(norm.split())
    for reason, words in SPAM_TOKENS.items():
        if tokens & words:
            return reason
    for reason, phrases in SPAM_PHRASES.items():
        if any(p in norm for p in phrases):
            return reason
    if any(SPAM_CODE.match(t) for t in tokens):
        return "spam_code"
    return None


# --- relevance --------------------------------------------------------------------------------------

def topic_vocabulary(seed: str, keywords: list[str]) -> set[str]:
    """The topic's own words: the seed's, plus every word stem that comes up in at least two of the Planner's ideas.
    Google already chose the ideas as related to the seed, so a word they share ("backlink", "rank", "semrush") is part of
    the topic even without the seed word; a keyword whose words appear nowhere else in the set ("monkey app") is the outlier."""
    seed_stems = content_stems(seed) or [stem(t) for t in normalize(seed).split()]
    counts: dict[str, int] = {}
    for k in keywords:
        for s in set(content_stems(k)):
            counts[s] = counts.get(s, 0) + 1
    return {s for s, n in counts.items() if n >= 2} | set(seed_stems)


def _shares(stems: list[str], others: list[str] | set[str]) -> bool:
    return any(_same_word(a, b) for a in stems for b in others)


def relevance(keyword: str, seed: str, vocabulary: set[str]) -> tuple[str, str]:
    """("direct" | "related" | "weak", why)."""
    if _latin_share(seed) >= 0.8 and _latin_share(keyword) < 0.5:
        return "weak", "written in a different script from the seed"
    seed_stems = content_stems(seed) or [stem(t) for t in normalize(seed).split()]
    stems = content_stems(keyword) or [stem(t) for t in normalize(keyword).split()]
    if _shares(stems, seed_stems):
        return "direct", "shares a word with the seed"
    # A joined-up word that starts with the seed ("seositecheckup"); long enough not to catch "cargo" for "car".
    if any(t.startswith(s) and len(t) >= len(s) + 5 for t in normalize(keyword).split() for s in seed_stems if len(s) >= 3):
        return "direct", "a joined-up word starting with the seed"
    if any(_shares([s], vocabulary) for s in stems):
        return "related", "its words recur across the seed's ideas"
    return "weak", "no word in common with the seed or its topic"


# --- intent -----------------------------------------------------------------------------------------

LOCAL_PHRASES = ("near me", "nearby", "near by", "close to me", "open now", "around me")
NAV_TERMS = ("login", "log in", "sign in", "signin", "sign up", "signup", "customer care", "customer service number", "contact number",
             "helpline", "official site", "official website", "dashboard", "my account", "download app")
QUESTION_STARTS = ("how", "what", "why", "when", "who", "which", "where", "is", "are", "does", "do", "can", "should", "will")
INFO_WORDS = ("guide", "tutorial", "tips", "meaning", "definition", "examples", "example", "course", "learn", "checklist", "ideas", "basics", "for beginners", "explained", "types of", "benefits of")
INVESTIGATION_WORDS = ("best", "top", "vs", "versus", "review", "reviews", "compare", "comparison", "alternative", "alternatives", "competitors", "like")
TRANSACTION_WORDS = ("buy", "order", "hire", "book", "booking", "price", "prices", "pricing", "cost", "costs", "cheap", "cheapest", "affordable", "discount",
                     "coupon", "deal", "deals", "quote", "rent", "rental", "subscribe", "subscription", "free trial", "for sale", "packages", "plans", "charges", "fees", "rates")
PROVIDER_WORDS = ("services", "service", "agency", "agencies", "company", "companies", "consultant", "consultants", "expert", "experts", "freelancer",
                  "provider", "providers", "firm", "firms", "specialist", "tool", "tools", "software", "platform",
                  "checker", "analyzer", "analyser", "generator", "calculator", "plugin", "extension")
KNOWN_BRANDS = {"google", "ahrefs", "semrush", "moz", "ubersuggest", "yoast", "rankmath", "wordpress", "shopify", "wix", "facebook", "instagram",
                "youtube", "whatsapp", "amazon", "flipkart", "linkedin", "twitter", "chatgpt", "openai", "canva", "hubspot", "surfer", "neil patel"}


def _has(norm: str, words: tuple[str, ...]) -> str | None:
    padded = f" {norm} "
    return next((w for w in words if f" {w} " in padded), None)


def classify_intent(keyword: str, places: list[str] | None = None) -> dict[str, str]:
    """{"intent", "confidence": high|medium|low, "basis"}. The first rule that matches wins, in this order:
    local, navigational (login-type words), question, comparison, buying words, a provider noun, a brand alone, default."""
    norm = normalize(keyword)
    tokens = norm.split()
    place = next((p for p in (normalize(x) for x in places or []) if p and f" {p} " in f" {norm} "), None)
    if hit := _has(norm, LOCAL_PHRASES):
        return {"intent": "local", "confidence": "high", "basis": f"contains “{hit}”"}
    if place:
        return {"intent": "local", "confidence": "medium", "basis": f"names the place “{place}”"}
    if hit := _has(norm, NAV_TERMS):
        return {"intent": "navigational", "confidence": "high", "basis": f"contains “{hit}”"}
    if re.search(r"\.(com|in|org|net|io|co)\b", str(keyword).lower()):
        return {"intent": "navigational", "confidence": "high", "basis": "contains a web address"}
    if tokens and tokens[0] in QUESTION_STARTS:
        return {"intent": "informational", "confidence": "high", "basis": f"a question (“{tokens[0]} …”)"}
    if hit := _has(norm, INVESTIGATION_WORDS):
        return {"intent": "commercial", "confidence": "high", "basis": f"comparing options (“{hit}”)"}
    if hit := _has(norm, TRANSACTION_WORDS):
        return {"intent": "transactional", "confidence": "high", "basis": f"ready to buy (“{hit}”)"}
    if hit := _has(norm, INFO_WORDS):
        return {"intent": "informational", "confidence": "high", "basis": f"looking to learn (“{hit}”)"}
    if hit := _has(norm, PROVIDER_WORDS):
        return {"intent": "commercial", "confidence": "medium", "basis": f"looking for a provider (“{hit}”)"}
    if norm in KNOWN_BRANDS:
        return {"intent": "navigational", "confidence": "medium", "basis": "a brand name on its own"}
    return {"intent": "informational", "confidence": "low", "basis": "no intent words; a broad topic search"}


# --- growth and confidence -----------------------------------------------------------------------------

def _month_index(entry: dict) -> int | None:
    month = entry.get("month")
    name = month if isinstance(month, str) else None
    if name is None and isinstance(month, int) and 1 <= month <= 12:
        num = month
    elif name and name.upper() in MONTHS:
        num = MONTHS.index(name.upper()) + 1
    else:
        return None
    year = entry.get("year")
    return int(year) * 12 + (num - 1) if isinstance(year, int) or str(year).isdigit() else None


def monthly_series(history: list[dict] | None) -> list[tuple[int, int | None]]:
    """[(month index, searches or None)], oldest first, with a None for every month missing from the history."""
    known: dict[int, int | None] = {}
    for entry in history or []:
        idx = _month_index(entry)
        if idx is None:
            continue
        value = entry.get("monthly_searches")
        known[idx] = int(value) if isinstance(value, (int, float)) and not (isinstance(value, float) and math.isnan(value)) else None
    if not known:
        return []
    first, last = min(known), max(known)
    return [(i, known.get(i)) for i in range(first, last + 1)]


def _avg(values: list[int | None]) -> float | None:
    if not values or any(v is None for v in values):
        return None
    return sum(values) / len(values)  # type: ignore[arg-type]


def _pct(new: float | None, old: float | None) -> float | None:
    if new is None or old is None or old <= 0:
        return None
    return round((new - old) / old * 100, 1)


def _step_index(value: float) -> float:
    """Position of a volume on the Planner's step scale (fractional between steps; extends ~22% a step past the table)."""
    if value <= 0:
        return -1.0
    top = PLANNER_BUCKETS[-1]
    if value > top:
        return len(PLANNER_BUCKETS) - 1 + math.log(value / top) / math.log(1.22)
    i = bisect.bisect_left(PLANNER_BUCKETS, value)
    if i == 0:
        return value / PLANNER_BUCKETS[0] - 1
    lo, hi = PLANNER_BUCKETS[i - 1], PLANNER_BUCKETS[i]
    return (i - 1) + (math.log(value / lo) / math.log(hi / lo))


def growth(history: list[dict] | None) -> dict[str, Any]:
    """Recent-3-month average against the 3 months before (growth_3m) and against the same 3 months a year earlier (growth_yoy).
    Each is None when a month it needs is missing or its baseline is zero, with the reason in growth_note / yoy_note."""
    series = monthly_series(history)
    values = [v for _, v in series]
    out: dict[str, Any] = {"recent_3m_avg": None, "previous_3m_avg": None, "year_ago_3m_avg": None, "growth_3m": None, "growth_3m_note": None,
                           "growth_yoy": None, "growth_yoy_note": None, "months_of_history": sum(1 for v in values if v is not None),
                           "avg_12m": None, "steps_moved": None}
    if len(values) < 6:
        out["growth_3m_note"] = f"needs 6 months of history, has {len(values)}"
    else:
        recent, previous = _avg(values[-3:]), _avg(values[-6:-3])
        out["recent_3m_avg"], out["previous_3m_avg"] = recent, previous
        if recent is None or previous is None:
            out["growth_3m_note"] = "a month in the last 6 is missing"
        elif previous <= 0:
            out["growth_3m_note"] = "no searches in the 3 months before"
        else:
            out["growth_3m"] = _pct(recent, previous)
            out["steps_moved"] = round(_step_index(recent) - _step_index(previous), 2)
    if len(values) < 15:
        out["growth_yoy_note"] = f"needs 15 months of history, has {len(values)}"
    else:
        recent, year_ago = _avg(values[-3:]), _avg(values[-15:-12])
        out["recent_3m_avg"] = out["recent_3m_avg"] if out["recent_3m_avg"] is not None else recent
        out["year_ago_3m_avg"] = year_ago
        if recent is None or year_ago is None:
            out["growth_yoy_note"] = "a month needed for the year-on-year comparison is missing"
        elif year_ago <= 0:
            out["growth_yoy_note"] = "no searches in the same months a year ago"
        else:
            out["growth_yoy"] = _pct(recent, year_ago)
    last12 = values[-12:]
    if len(last12) == 12 and all(v is not None for v in last12):
        out["avg_12m"] = round(sum(last12) / 12)  # type: ignore[arg-type]
    return out


def confidence(volume: int | None, g: dict[str, Any], min_volume: int) -> tuple[str, list[str]]:
    """("high" | "medium" | "low", reasons) for the trend figures of one keyword."""
    reasons: list[str] = []
    if not volume:
        reasons.append("no_volume")
    elif volume < min_volume:
        reasons.append("low_volume")
    if g.get("growth_3m") is None:
        reasons.append("insufficient_history")
    elif g.get("steps_moved") is not None and abs(g["steps_moved"]) <= 1.0 and g["growth_3m"] != 0:
        reasons.append("possible_rounding")
    if {"no_volume", "low_volume", "insufficient_history"} & set(reasons):
        return "low", reasons
    if reasons:
        return "medium", reasons
    return "high", reasons


# --- the whole pass -------------------------------------------------------------------------------------

def validate_ideas(seed: str, ideas: list[dict], *, min_volume: int = DEFAULT_MIN_VOLUME, places: list[str] | None = None,
                   business_vocab: set[str] | None = None) -> dict[str, Any]:
    """Planner ideas (as google_ads_client.keyword_ideas returns them, with monthly history) → validated topics.

    Returns {"keywords": [...], "rejected": [{keyword, reason}], "duplicates_merged": n, "hidden_weak": n}.
    Spam rows are the only ones removed; weak-relevance rows are returned with ``hidden_by_default``. With ``business_vocab``, a row weak
    against the seed but matching the business's own words ("rank tracker" for a company whose profile talks about rankings) is related, not hidden."""
    rejected: list[dict[str, str]] = []
    clean: list[dict] = []
    for idea in ideas:
        kw = str(idea.get("keyword") or "").strip()
        if not kw:
            continue
        if reason := spam_reason(kw):
            rejected.append({"keyword": kw, "reason": reason})
            continue
        clean.append(idea)

    # Duplicates: keep the higher-volume row of each normalized form.
    merged: dict[str, dict] = {}
    variants: dict[str, list[str]] = {}
    duplicates = 0
    for idea in clean:
        key = normalize(idea["keyword"])
        if key not in merged:
            merged[key], variants[key] = idea, []
            continue
        duplicates += 1
        keep, other = (idea, merged[key]) if (idea.get("avg_monthly_searches") or 0) > (merged[key].get("avg_monthly_searches") or 0) else (merged[key], idea)
        merged[key] = keep
        variants[key].append(other["keyword"])

    vocab = topic_vocabulary(seed, [i["keyword"] for i in merged.values()])
    rows: list[dict[str, Any]] = []
    for key, idea in merged.items():
        g = growth(idea.get("monthly_search_volumes"))
        planner_avg = idea.get("avg_monthly_searches")
        volume = g["avg_12m"] if g["avg_12m"] is not None else planner_avg
        level, reasons = confidence(volume, g, min_volume)
        rel, rel_basis = relevance(idea["keyword"], seed, vocab)
        biz_fit = business_relevance(idea["keyword"], business_vocab)[0] if business_vocab else None
        if rel == "weak" and biz_fit == "related" and not rel_basis.startswith("written in"):
            rel, rel_basis = "related", business_relevance(idea["keyword"], business_vocab)[1]
        intent = classify_intent(idea["keyword"], places)
        low_bid, high_bid = idea.get("low_top_of_page_bid") or None, idea.get("high_top_of_page_bid") or None
        rows.append({
            "keyword": idea["keyword"],
            "variants": variants[key],
            "avg_monthly_searches": volume,
            "planner_avg_monthly_searches": planner_avg,
            "monthly_search_volumes": (idea.get("monthly_search_volumes") or [])[-12:],
            "growth_3m": g["growth_3m"], "growth_3m_note": g["growth_3m_note"],
            "recent_3m_avg": g["recent_3m_avg"], "previous_3m_avg": g["previous_3m_avg"], "year_ago_3m_avg": g["year_ago_3m_avg"],
            "growth_yoy": g["growth_yoy"], "growth_yoy_note": g["growth_yoy_note"],
            "months_of_history": g["months_of_history"],
            "steps_moved": g["steps_moved"],
            "confidence": level, "confidence_reasons": reasons,
            "rising_eligible": g["growth_3m"] is not None and g["growth_3m"] > 0 and level != "low",
            "relevance": rel, "relevance_basis": rel_basis, "hidden_by_default": rel == "weak", "business_relevance": biz_fit,
            "intent": intent["intent"], "intent_confidence": intent["confidence"], "intent_basis": intent["basis"],
            # Paid-search figures from Google Ads: advertiser competition and bids, not how hard it is to rank organically.
            "paid_competition": idea.get("competition") if idea.get("competition") not in (None, "UNSPECIFIED", "UNKNOWN") else None,
            "paid_competition_index": idea.get("competition_index"),
            "cpc_low": low_bid, "cpc_high": high_bid,
            "seo_difficulty": None,  # worked out on request by keyword_difficulty.score(); never guessed here
        })
    return {"keywords": rows, "rejected": rejected, "duplicates_merged": duplicates,
            "hidden_weak": sum(1 for r in rows if r["hidden_by_default"])}


def screen_keywords(keywords: list[str], business_vocab: set[str] | None = None) -> list[dict[str, Any]]:
    """Spam and business-fit verdict for keywords (the Topic Finder's seed chips). Read-only: nothing is deleted or changed.
    ``hidden`` is true for spam, and for a keyword with no word in common with the business when the business is known."""
    out = []
    for k in keywords:
        reason = spam_reason(k)
        fit, basis = business_relevance(k, business_vocab) if business_vocab else (None, None)
        out.append({"keyword": k, "spam": reason is not None, "reason": reason, "business_relevance": fit, "business_basis": basis,
                    "hidden": reason is not None or fit == "weak"})
    return out


# --- the business's own words -----------------------------------------------------------------------------

# Words common in profile prose that say nothing about what the business does.
PROSE_STOPWORDS = {
    "we", "our", "us", "they", "their", "this", "that", "these", "those", "will", "has", "have", "been", "being", "more", "most", "also", "all",
    "any", "each", "every", "other", "such", "into", "over", "about", "using", "use", "used", "help", "helps", "helping", "provide", "provides",
    "providing", "offer", "offers", "offering", "get", "make", "makes", "based", "well", "just", "very", "one", "two", "year", "years", "day",
    "days", "customer", "customers", "client", "clients", "team", "people", "work", "works", "world", "leading", "quality", "trusted", "solution",
    "solutions", "need", "needs", "want", "way", "ways", "time", "great", "good", "better", "it's", "its", "than", "then", "there", "here", "since",
    "ltd", "pvt", "private", "limited", "llp", "inc", "llc",
}


def _profile_stems(text: str) -> set[str]:
    return {stem(t) for t in normalize(text).split() if len(t) > 1 and t not in STOPWORDS and t not in PROSE_STOPWORDS and not t.isdigit()}


def business_vocabulary(profile_texts: list[str], tracked_keywords: list[str]) -> set[str]:
    """Word stems that describe the business: every word of its profile (name, categories, description, services, brief), plus the words of
    each tracked keyword that already shares a word with that profile ("google business profile" adds "profile" when the profile says Google).
    Tracked keywords never vouch for each other: imported junk often repeats ("monkey app", "app monkey"), so recurring among the tracked
    keywords proves nothing; only a link to the profile does. Spam tracked keywords count for nothing."""
    profile: set[str] = set()
    for text in profile_texts:
        if text:
            profile |= _profile_stems(str(text))
    vocab = set(profile)
    for k in tracked_keywords:
        stems = content_stems(k)
        if not spam_reason(k) and _shares(stems, profile):
            vocab |= set(stems)
    return vocab


def business_relevance(keyword: str, vocab: set[str]) -> tuple[str, str]:
    """("related" | "weak", why) for a keyword against the business's own words."""
    stems = content_stems(keyword) or [stem(t) for t in normalize(keyword).split()]
    hit = next((s for s in stems if _shares([s], vocab)), None)
    if hit:
        return "related", f"“{hit}” matches the business"
    return "weak", "no word in common with the business profile or its keywords"


def business_profile_texts(b: Any) -> list[str]:
    """The texts that say what a business does: name, categories, description, services, and the business brief (industry, offerings, search words)."""
    brief = getattr(b, "business_brief", None) or {}
    texts = [getattr(b, "name", None), getattr(b, "primary_category", None), *(getattr(b, "secondary_categories", None) or []),
             getattr(b, "description", None), *[s.get("name") for s in (getattr(b, "services", None) or []) if isinstance(s, dict)],
             brief.get("industry_focus"), brief.get("business_type"), *(brief.get("offerings") or []), *(brief.get("customer_search_terms") or [])]
    return [str(t) for t in texts if t and isinstance(t, (str, int, float))]
