"""Topic Finder validation (Phase 1): spam, relevance, duplicates, growth from monthly averages, rounding-step confidence, intent,
and the /keyword-planner/topics and /screen endpoints. No call reaches Google Ads."""
from datetime import date

import pytest

from app.services import google_ads_client as ads
from app.services import topic_validation as tv

MONTHS = tv.MONTHS


def history(values, end=(2026, 11)):
    """Planner-shaped monthly history ending at `end` (year, month), oldest first."""
    ey, em = end
    last = ey * 12 + em - 1
    first = last - len(values) + 1
    return [{"year": i // 12, "month": MONTHS[i % 12], "monthly_searches": v} for i, v in zip(range(first, last + 1), values)]


def idea(keyword, avg=1000, values=None, competition="LOW"):
    return {"keyword": keyword, "avg_monthly_searches": avg, "competition": competition, "competition_index": 10,
            "low_top_of_page_bid": 12.5, "high_top_of_page_bid": 80.0, "monthly_search_volumes": history(values or [avg] * 12)}


SEO_IDEAS = [idea(k) for k in [
    "seo", "seo agency", "seo services", "seo company", "google seo", "seo tools", "seo backlinks", "backlinks seo", "seo link building",
    "link building seo", "local seo", "seo audit", "seo checker", "backlinks", "link building", "monkey app", "situs gacor cepat rajadewa138", "SEO  Agency",
]]


@pytest.fixture()
def validated():
    return {r["keyword"]: r for r in tv.validate_ideas("seo", SEO_IDEAS)["keywords"]}


# --- relevance and spam --------------------------------------------------------------------------

def test_direct_matches_are_accepted(validated):
    assert validated["seo agency"]["relevance"] == "direct"
    assert validated["seo services"]["relevance"] == "direct"
    assert not validated["seo agency"]["hidden_by_default"]


def test_topic_words_without_the_seed_word_are_kept(validated):
    """Backlinks and link building share no word with "seo" but are SEO topics: kept as related, not dropped."""
    assert validated["link building"]["relevance"] == "related"
    assert validated["backlinks"]["relevance"] == "related"
    assert not validated["link building"]["hidden_by_default"]


def test_words_shared_across_ideas_count_as_topic_words():
    """From a live "seo" lookup: competitor tools and ranking words were wrongly hidden when only seed-matching ideas built the vocabulary."""
    rows = {r["keyword"]: r for r in tv.validate_ideas("seo", [idea(k) for k in [
        "seo agency", "semrush pricing", "semrush alternative", "semrush competitor analysis", "se ranking", "google ranking", "website ranking",
        "seositecheckup", "monkey app"]])["keywords"]}
    assert all(rows[k]["relevance"] == "related" for k in ("semrush pricing", "semrush alternative", "semrush competitor analysis", "se ranking", "google ranking"))
    assert rows["seositecheckup"]["relevance"] == "direct"
    assert rows["monkey app"]["relevance"] == "weak"
    assert tv.relevance("cargo van", "car", {"car"})[0] == "weak"  # a short seed does not swallow longer words


def test_unrelated_keyword_is_hidden_not_deleted(validated):
    row = validated["monkey app"]
    assert row["relevance"] == "weak" and row["hidden_by_default"]


def test_spam_is_rejected_with_reason():
    out = tv.validate_ideas("seo", SEO_IDEAS)
    assert {"keyword": "situs gacor cepat rajadewa138", "reason": "gambling"} in out["rejected"]
    assert all("gacor" not in r["keyword"] for r in out["keywords"])
    assert tv.spam_reason("rajadewa138") == "spam_code"
    assert tv.spam_reason("iphone15 price") is None  # a model number is not a spam code
    assert tv.spam_reason("slot booking dentist") is None  # "slot" alone is not gambling


def test_duplicates_keep_one(validated):
    out = tv.validate_ideas("seo", SEO_IDEAS)
    agencies = [r for r in out["keywords"] if tv.normalize(r["keyword"]) == "seo agency"]
    assert len(agencies) == 1 and out["duplicates_merged"] == 1
    assert agencies[0]["variants"]


def test_duplicate_keeps_the_higher_volume_row():
    out = tv.validate_ideas("seo", [idea("seo agency", 500), idea("SEO-agency", 900)])
    assert len(out["keywords"]) == 1 and out["keywords"][0]["keyword"] == "SEO-agency"


# --- growth -----------------------------------------------------------------------------------------

def test_growth_compares_two_3_month_averages():
    g = tv.growth(history([1000] * 9 + [1500] * 3))
    assert g["previous_3m_avg"] == 1000 and g["recent_3m_avg"] == 1500 and g["growth_3m"] == 50.0


def test_missing_history_gives_no_growth():
    g = tv.growth(None)
    assert g["growth_3m"] is None and "needs 6 months" in g["growth_3m_note"]
    gap = history([1000] * 12)
    del gap[-2]  # a month missing inside the last six
    g = tv.growth(gap)
    assert g["growth_3m"] is None and "missing" in g["growth_3m_note"]


def test_zero_baseline_gives_no_growth():
    g = tv.growth(history([0] * 9 + [500] * 3))
    assert g["growth_3m"] is None and "no searches" in g["growth_3m_note"]


def test_year_on_year_needs_15_months():
    assert tv.growth(history([1000] * 12))["growth_yoy"] is None
    g = tv.growth(history([1000] * 3 + [1200] * 9 + [2000] * 3))
    assert g["growth_yoy"] == 100.0 and g["year_ago_3m_avg"] == 1000 and g["recent_3m_avg"] == 2000


def test_year_on_year_uses_the_same_three_months_a_year_earlier():
    """24 months, oldest first: the last 3 (months 22-24) against months 10-12, not against the oldest months or a single month."""
    values = [100] * 9 + [400, 500, 600] + [700] * 9 + [900, 1000, 1100]
    g = tv.growth(history(values))
    assert g["year_ago_3m_avg"] == 500 and g["recent_3m_avg"] == 1000 and g["growth_yoy"] == 100.0
    assert g["previous_3m_avg"] == 700 and g["growth_3m"] == round((1000 - 700) / 700 * 100, 1)


def test_similar_keywords_are_all_kept_for_clustering():
    """Only the exact same search (case, spacing, punctuation) is merged; plurals, reordered and longer variants stay as their own rows."""
    names = ["seo company", "seo companies", "company seo", "best seo company", "seo company near me", "SEO Company"]
    out = tv.validate_ideas("seo", [idea(k) for k in names])
    kept = [r["keyword"] for r in out["keywords"]]
    assert len(kept) == 5 and out["duplicates_merged"] == 1
    assert {"seo companies", "company seo", "best seo company", "seo company near me"} <= set(kept)
    merged = next(r for r in out["keywords"] if tv.normalize(r["keyword"]) == "seo company")
    assert merged["variants"]  # the merged spelling is kept on the row, not lost


def test_one_rounding_step_is_flagged():
    row = tv.validate_ideas("google seo", [idea("google seo", 4400, [4400] * 9 + [5400] * 3)])["keywords"][0]
    assert row["growth_3m"] > 0 and "possible_rounding" in row["confidence_reasons"] and row["confidence"] == "medium"


def test_real_growth_is_not_flagged_as_rounding():
    row = tv.validate_ideas("seo", [idea("seo", 1000, [1000] * 9 + [1600] * 3)])["keywords"][0]
    assert row["confidence"] == "high" and row["rising_eligible"]


def test_zero_and_low_volume_are_low_confidence():
    zero = tv.validate_ideas("seo", [idea("seo help", 0, [0] * 12)])["keywords"][0]
    assert zero["confidence"] == "low" and "no_volume" in zero["confidence_reasons"] and not zero["rising_eligible"]
    small = tv.validate_ideas("ahrefs", [idea("ahrefs alternatives", 110, [50] * 9 + [110] * 3)])["keywords"][0]
    assert small["confidence"] == "low" and "low_volume" in small["confidence_reasons"] and not small["rising_eligible"]


def test_min_volume_is_configurable():
    row = tv.validate_ideas("ahrefs", [idea("ahrefs alternatives", 110, [50] * 9 + [110] * 3)], min_volume=50)["keywords"][0]
    assert "low_volume" not in row["confidence_reasons"]


# --- intent ------------------------------------------------------------------------------------------

@pytest.mark.parametrize("keyword,intent", [
    ("ahrefs alternatives", "commercial"),
    ("ahrefs login", "navigational"),
    ("what is seo", "informational"),
    ("best seo agency", "commercial"),
    ("seo services", "commercial"),
    ("buy seo services", "transactional"),
    ("seo company near me", "local"),
    ("seo", "informational"),
    ("semrush", "navigational"),
])
def test_intent(keyword, intent):
    assert tv.classify_intent(keyword)["intent"] == intent


def test_intent_has_confidence_and_basis():
    assert tv.classify_intent("seo")["confidence"] == "low"
    out = tv.classify_intent("seo agency kothrud", places=["Kothrud", "Pune"])
    assert out["intent"] == "local" and "kothrud" in out["basis"]


# --- Planner history window ------------------------------------------------------------------------------

def test_history_range_ends_last_month():
    assert ads.history_range(24, today=date(2026, 12, 17)) == ((2024, 12), (2026, 11))
    assert ads.history_range(12, today=date(2026, 1, 5)) == ((2025, 1), (2025, 12))


# --- endpoints ---------------------------------------------------------------------------------------------

def test_topics_endpoint(client, monkeypatch):
    calls = []

    def fake(seeds, **kw):
        calls.append(kw)
        return SEO_IDEAS
    monkeypatch.setattr(ads, "keyword_ideas", fake)
    r = client.get("/api/v1/keyword-planner/topics", params={"keyword": "seo", "country": "IN"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert calls[0]["history_months"] == 24 and calls[0]["include_monthly"] is True
    assert body["rejected"] and body["duplicates_merged"] == 1 and body["history_note"] is None
    row = next(k for k in body["keywords"] if k["keyword"] == "seo agency")
    assert row["paid_competition"] == "LOW" and row["cpc_high"] == 80.0 and row["seo_difficulty"] is None


def test_topics_falls_back_to_12_months(client, monkeypatch):
    def fake(seeds, **kw):
        if kw.get("history_months"):
            raise ads.GoogleAdsRequestError("bad range", code="INVALID_ARGUMENT", details=["range"])
        return SEO_IDEAS
    monkeypatch.setattr(ads, "keyword_ideas", fake)
    body = client.get("/api/v1/keyword-planner/topics", params={"keyword": "seo"}).json()
    assert body["keywords"] and "12 months" in body["history_note"]


def test_metrics_endpoint_is_unchanged(client, monkeypatch):
    seen = {}

    def fake(seeds, **kw):
        seen.update(kw)
        return [{"keyword": "seo", "avg_monthly_searches": 1000}]
    monkeypatch.setattr(ads, "keyword_ideas", fake)
    body = client.get("/api/v1/keyword-planner/metrics", params={"keyword": "seo"}).json()
    assert "history_months" not in seen and body["keywords"][0]["keyword"] == "seo"


def test_business_vocabulary_ignores_unrelated_and_spam_tracked_keywords():
    """From the live project: junk tracked keywords repeat ("monkey app", "app monkey"), so they must not vouch for each other."""
    vocab = tv.business_vocabulary(["Bevisibe SEO Software", "We help businesses rank higher on Google"],
                                   ["monkey app", "app monkey", "aavot com", "tn aavot", "google business profile", "console search google",
                                    "situs gacor google", "situs gacor slot"])
    assert {"seo", "rank", "google", "profile", "console"} <= vocab  # a tracked keyword linked to the profile adds its words
    assert not {"monkey", "aavot", "gacor", "situ", "we"} & vocab
    assert tv.business_relevance("monkey app", vocab)[0] == "weak"
    assert tv.business_relevance("app monkey", vocab)[0] == "weak"
    assert tv.business_relevance("google business profile", vocab)[0] == "related"


def test_business_words_rescue_a_weak_topic():
    ideas = [idea(k) for k in ["seo agency", "seo services", "rank tracker"]]
    plain = {r["keyword"]: r for r in tv.validate_ideas("seo", ideas)["keywords"]}
    assert plain["rank tracker"]["hidden_by_default"]
    with_biz = {r["keyword"]: r for r in tv.validate_ideas("seo", ideas, business_vocab={"seo", "rank"})["keywords"]}
    assert with_biz["rank tracker"]["relevance"] == "related" and not with_biz["rank tracker"]["hidden_by_default"]
    assert with_biz["rank tracker"]["business_relevance"] == "related"


def _seo_business(client, name):
    from app.db import SessionLocal
    from app.models import Keyword
    bid = client.post("/api/v1/businesses", json={"name": name, "description": "SEO software that helps businesses rank on Google"}).json()["id"]
    with SessionLocal() as db:
        db.add_all([Keyword(business_id=bid, keyword=k, tracked=True) for k in
                    ("situs gacor cepat rajadewa138", "monkey app", "google business profile", "console search google", "seo services")])
        db.commit()
    return bid


def test_topics_with_business_attaches_cached_difficulty(client, monkeypatch):
    from app.db import SessionLocal
    from app.models import KeywordReport
    bid = _seo_business(client, "Topics Biz SEO")
    with SessionLocal() as db:
        db.add(KeywordReport(business_id=bid, kind="difficulty", keyword="seo agency", country="IN", places="", payload={"score": 42}))
        db.add(KeywordReport(business_id=bid, kind="difficulty", keyword="seo services", country="US", places="", payload={"score": 70}))  # another country: not this lookup
        db.commit()
    monkeypatch.setattr(ads, "keyword_ideas", lambda seeds, **kw: SEO_IDEAS)
    body = client.get("/api/v1/keyword-planner/topics", params={"keyword": "seo", "country": "IN", "business_id": bid}).json()
    rows = {r["keyword"]: r for r in body["keywords"]}
    assert body["business_context"] is True
    assert rows["seo agency"]["seo_difficulty"]["score"] == 42
    assert rows["seo services"]["seo_difficulty"] is None


def test_difficulty_checked_in_bulk_is_reused_by_topics(client, monkeypatch):
    """The Topics tab's Check / bulk check go through the existing batch endpoint; the score is kept and comes back with /topics, with no new lookup."""
    from app.services import keyword_difficulty as kd
    bid = _seo_business(client, "KD Reuse SEO")
    calls = []

    def fake_score(word, country, *a, **k):
        calls.append((word, country))
        return {"score": {"seo agency": 35, "seo company": 61}.get(word)}
    monkeypatch.setattr(kd, "score", fake_score)
    r = client.post(f"/api/v1/businesses/{bid}/seo/keyword-difficulty/batch", json={"keywords": ["seo agency", "seo company", "backlinks"], "country": "IN"})
    assert r.status_code == 200, r.text
    assert {x["keyword"]: x["score"] for x in r.json()["results"]} == {"seo agency": 35, "seo company": 61, "backlinks": None}
    monkeypatch.setattr(ads, "keyword_ideas", lambda seeds, **kw: SEO_IDEAS)
    calls.clear()
    rows = {x["keyword"]: x for x in client.get("/api/v1/keyword-planner/topics", params={"keyword": "seo", "country": "IN", "business_id": bid}).json()["keywords"]}
    assert rows["seo agency"]["seo_difficulty"]["score"] == 35 and rows["seo company"]["seo_difficulty"]["score"] == 61
    assert rows["backlinks"]["seo_difficulty"] is None  # a failed lookup is not kept: it shows Check / retry again
    assert calls == []  # /topics never computes difficulty itself
    again = client.post(f"/api/v1/businesses/{bid}/seo/keyword-difficulty/batch", json={"keywords": ["seo agency"], "country": "IN"}).json()
    assert again["results"][0]["from_saved"] is True and calls == []  # a second check of the same keyword reuses the saved score


def test_topics_refuses_a_business_the_user_cannot_open(client, monkeypatch):
    monkeypatch.setattr(ads, "keyword_ideas", lambda seeds, **kw: SEO_IDEAS)
    assert client.get("/api/v1/keyword-planner/topics", params={"keyword": "seo", "business_id": 987654}).status_code == 404


def test_screen_with_business_hides_unrelated_chips(client):
    bid = _seo_business(client, "Screen Biz SEO")
    body = client.post("/api/v1/keyword-planner/screen", json={"business_id": bid, "keywords": [
        "situs gacor cepat rajadewa138", "monkey app", "google business profile", "seo services"]}).json()
    verdict = {k["keyword"]: k for k in body["keywords"]}
    assert body["business_context"] is True
    assert verdict["situs gacor cepat rajadewa138"]["hidden"] and verdict["situs gacor cepat rajadewa138"]["spam"]
    assert verdict["monkey app"]["hidden"] and not verdict["monkey app"]["spam"] and verdict["monkey app"]["business_relevance"] == "weak"
    assert not verdict["google business profile"]["hidden"] and not verdict["seo services"]["hidden"]


def test_screen_flags_spam_and_never_touches_tracked_keywords(client):
    from sqlalchemy import select

    from app.db import SessionLocal
    from app.models import Keyword
    bid = client.post("/api/v1/businesses", json={"name": "Screen Test SEO"}).json()["id"]
    with SessionLocal() as db:
        db.add_all([Keyword(business_id=bid, keyword="situs gacor cepat rajadewa138", tracked=True), Keyword(business_id=bid, keyword="seo services", tracked=True)])
        db.commit()
    body = client.post("/api/v1/keyword-planner/screen", json={"keywords": ["situs gacor cepat rajadewa138", "seo services"]}).json()
    assert [k["spam"] for k in body["keywords"]] == [True, False]
    with SessionLocal() as db:
        kept = db.scalars(select(Keyword.keyword).where(Keyword.business_id == bid)).all()
    assert sorted(kept) == ["seo services", "situs gacor cepat rajadewa138"]
