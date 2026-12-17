"""Phase 3: validated saved keywords, keyword clusters (primary / secondary / long-tail, no duplicates) and existing-article overlap.
No external call: everything is read from the database."""
from sqlalchemy import func, select

from app.db import SessionLocal
from app.models import Article, Keyword, KeywordReport
from app.services import keyword_clusters as kc

VOCAB = {"seo", "rank", "google", "keyword", "backlink", "traffic", "website", "agency"}


def rows(*items):
    return kc.validate([{"keyword": k, "volume": v} for k, v in items], VOCAB)


# --- validation ----------------------------------------------------------------------------------------------------------

def test_spam_and_unrelated_are_flagged_not_selectable():
    r = {x["keyword"]: x for x in rows(("situs gacor cepat rajadewa138", 5000), ("monkey app", 9000), ("seo agency", 6600))}
    assert not r["situs gacor cepat rajadewa138"]["selectable"] and r["situs gacor cepat rajadewa138"]["spam"]
    assert not r["monkey app"]["selectable"] and "no word in common" in r["monkey app"]["hidden_reason"]
    assert r["seo agency"]["selectable"] and r["seo agency"]["hidden_reason"] is None


def test_without_business_context_only_spam_is_flagged():
    r = {x["keyword"]: x for x in kc.validate([{"keyword": "monkey app", "volume": 10}, {"keyword": "situs gacor", "volume": 10}], None)}
    assert r["monkey app"]["selectable"] and not r["situs gacor"]["selectable"]


def test_intent_confidence_and_difficulty_fields():
    r = {x["keyword"]: x for x in kc.validate([{"keyword": "best seo agency", "volume": 1600}, {"keyword": "seo help", "volume": 70}], VOCAB,
                                               difficulty={"best seo agency": {"score": 41}})}
    assert r["best seo agency"]["intent"] == "commercial" and r["best seo agency"]["confidence"] == "high"
    assert r["best seo agency"]["seo_difficulty"] == 41 and r["best seo agency"]["seo_difficulty_checked"]
    assert r["seo help"]["confidence"] == "low" and r["seo help"]["confidence_reasons"] == ["low_volume"]
    assert r["seo help"]["seo_difficulty"] is None and not r["seo help"]["seo_difficulty_checked"]  # never checked: no score, not 0


# --- clusters --------------------------------------------------------------------------------------------------------------

def test_duplicates_are_one_keyword_and_listed_as_variants():
    out = kc.cluster(rows(("seo company", 4400), ("SEO companies", 900), ("company seo", 300), ("seo company near me", 1000)))
    every = [k for c in out["clusters"] for k in c["keywords"]]
    assert out["duplicates_merged"] == 2 and every.count("seo company") == 1
    assert "SEO companies" not in every and "company seo" not in every
    main = next(c for c in out["clusters"] if c["name"] == "seo company")
    assert set(main["primary"]["variants"]) == {"SEO companies", "company seo"}


def test_different_searches_are_not_duplicates():
    """Words like free and tool make another search: "free keyword research tool" is kept, not merged into "keyword research"."""
    out = kc.cluster(rows(("keyword research", 44900), ("free keyword research tool", 2900), ("check my backlinks", 900), ("check backlinks", 2400)))
    every = [k for c in out["clusters"] for k in c["keywords"]]
    assert "free keyword research tool" in every and "keyword research" in every
    assert out["duplicates_merged"] == 1 and "check my backlinks" not in every  # filler word "my": the same search


def test_primary_secondary_and_long_tail():
    out = kc.cluster(rows(("seo agency", 6600), ("seo agency services", 900), ("best seo agency for small business", 400), ("seo agency pricing plans", 200)))
    c = next(c for c in out["clusters"] if "seo agency" in c["keywords"])
    assert c["primary"]["keyword"] == "seo agency"
    assert [m["keyword"] for m in c["long_tail"]] == ["best seo agency for small business", "seo agency pricing plans"] or all(
        len(m["keyword"].split()) >= 4 for m in c["long_tail"])
    assert all(len(m["keyword"].split()) < 4 for m in c["secondary"])
    assert c["keywords"][0] == "seo agency" and len(c["keywords"]) == len(set(c["keywords"]))


def test_primary_prefers_a_short_keyword_over_a_bigger_long_tail():
    out = kc.cluster(rows(("how to do keyword research for seo", 9000), ("keyword research", 4000)))
    c = next(c for c in out["clusters"] if "keyword research" in c["keywords"])
    assert c["primary"]["keyword"] == "keyword research"


def test_generic_words_do_not_join_topics():
    items = [("check my backlinks", 2400), ("check web traffic", 1900), ("web traffic of a website", 800), ("traffic checker", 800), ("da pa checker", 700)]
    out = kc.cluster(kc.validate([{"keyword": k, "volume": v} for k, v in items], None))  # grouping only: no business filter
    together = {k: c["name"] for c in out["clusters"] for k in c["keywords"]}
    assert together["check my backlinks"] != together["check web traffic"]  # only "check" in common
    assert together["web traffic of a website"] == together["check web traffic"]  # same topic, same intent
    assert together["da pa checker"] != together["traffic checker"]  # only "checker" in common
    assert together["traffic checker"] != together["check web traffic"]  # a tool search (commercial) is not the how-to (informational)


def test_intent_families_are_kept_apart():
    out = kc.cluster(rows(("seo agency", 6600), ("seo agency near me", 900), ("what is an seo agency", 300)))
    together = {k: c["name"] for c in out["clusters"] for k in c["keywords"]}
    assert together["seo agency near me"] != together["seo agency"]  # local
    assert together["what is an seo agency"] != together["seo agency"]  # informational


def test_unselectable_keywords_never_reach_a_cluster():
    out = kc.cluster(rows(("seo agency", 6600), ("monkey app", 9000), ("situs gacor", 5000)))
    every = [k for c in out["clusters"] for k in c["keywords"]]
    assert every == ["seo agency"] and out["not_selectable"] == 2


def test_a_cluster_sends_at_most_ten_keywords():
    many = [("seo agency", 9000)] + [(f"seo agency {w}", 1000 - i) for i, w in enumerate(["pune", "mumbai", "delhi", "india", "reviews", "list", "team", "jobs", "cost", "fees", "plans", "tips"])]
    c = next(c for c in kc.cluster(rows(*many))["clusters"] if c["name"] == "seo agency")
    assert len(c["keywords"]) <= kc.MAX_CLUSTER_KEYWORDS and c["left_out"]
    assert not set(c["left_out"]) & set(c["keywords"])


# --- API -----------------------------------------------------------------------------------------------------------------------

def _business(client, name):
    bid = client.post("/api/v1/businesses", json={"name": name, "description": "SEO agency that helps websites rank on Google: keyword research, backlinks and traffic"}).json()["id"]
    with SessionLocal() as db:
        db.add_all([Keyword(business_id=bid, keyword="seo agency", volume=6600, difficulty=0, tracked=True),  # 0 = Ads competition index, not SEO difficulty
                    Keyword(business_id=bid, keyword="seo agency pricing", volume=480, difficulty=0, tracked=True),
                    Keyword(business_id=bid, keyword="keyword research", volume=44900, difficulty=37, tracked=True),
                    Keyword(business_id=bid, keyword="situs gacor cepat rajadewa138", volume=5000, difficulty=0, tracked=True),
                    Keyword(business_id=bid, keyword="monkey app", volume=9000, difficulty=0, tracked=True)])
        db.add(KeywordReport(business_id=bid, kind="difficulty", keyword="keyword research", country="IN", places="", payload={"score": 52}))
        db.commit()
    return bid


def test_saved_keywords_endpoint_validates_clusters_and_changes_nothing(client):
    bid = _business(client, "Cluster Endpoint SEO")
    with SessionLocal() as db:
        before = sorted((k.keyword, k.difficulty, k.tracked) for k in db.scalars(select(Keyword).where(Keyword.business_id == bid)))
    body = client.get(f"/api/v1/businesses/{bid}/blog-flow/keyword-clusters").json()
    r = {x["keyword"]: x for x in body["keywords"]}
    assert body["hidden"] == 2 and not r["monkey app"]["selectable"] and not r["situs gacor cepat rajadewa138"]["selectable"]
    assert r["seo agency"]["seo_difficulty"] is None  # the stored 0 is not shown as SEO difficulty
    assert r["keyword research"]["seo_difficulty"] == 52  # the real check, not the stored 37
    assert "difficulty" not in r["seo agency"]
    names = [c["name"] for c in body["clusters"]]
    assert "monkey app" not in str(body["clusters"]) and "seo agency" in names
    with SessionLocal() as db:
        after = sorted((k.keyword, k.difficulty, k.tracked) for k in db.scalars(select(Keyword).where(Keyword.business_id == bid)))
    assert before == after  # nothing deleted or changed


def test_clusters_endpoint_for_topic_finder_rows(client):
    bid = _business(client, "Cluster Post SEO")
    body = client.post(f"/api/v1/businesses/{bid}/blog-flow/clusters", json={"keywords": [
        {"keyword": "keyword research", "volume": 44900}, {"keyword": "keyword research tool", "volume": 2900}, {"keyword": "Keyword  Research", "volume": 10},
        {"keyword": "monkey app", "volume": 9000}]}).json()
    every = [k for c in body["clusters"] for k in c["keywords"]]
    assert every.count("keyword research") == 1 and "Keyword  Research" not in every and "monkey app" not in every
    c = next(c for c in body["clusters"] if c["name"] == "keyword research")
    assert c["primary"]["seo_difficulty"] == 52


def test_overlap_finds_existing_articles(client):
    bid = _business(client, "Overlap SEO")
    with SessionLocal() as db:
        db.add_all([Article(business_id=bid, keyword="keyword research", secondary_keywords=["keyword research tool"], status="completed", title="Keyword Research: A Plain Guide"),
                    Article(business_id=bid, keyword="seo agency pricing", secondary_keywords=[], status="completed", title="What an SEO Agency Costs"),
                    Article(business_id=bid, keyword="backlinks", secondary_keywords=[], status="failed", title="Backlinks")])
        db.commit()
        ids = {a.keyword: a.id for a in db.scalars(select(Article).where(Article.business_id == bid))}
    m = client.post(f"/api/v1/businesses/{bid}/blog-flow/overlap", json={"primary": "Keyword Research", "secondary": ["seo tips"]}).json()["matches"]
    assert m[0]["article_id"] == ids["keyword research"] and m[0]["level"] == "high"
    m = client.post(f"/api/v1/businesses/{bid}/blog-flow/overlap", json={"primary": "seo agency", "secondary": ["seo agency pricing"]}).json()["matches"]
    assert any(x["article_id"] == ids["seo agency pricing"] and x["level"] == "high" for x in m)
    m = client.post(f"/api/v1/businesses/{bid}/blog-flow/overlap", json={"primary": "backlinks"}).json()["matches"]
    assert m == []  # a failed article does not count
    m = client.post(f"/api/v1/businesses/{bid}/blog-flow/overlap", json={"primary": "keyword research", "exclude_article_id": ids["keyword research"]}).json()["matches"]
    assert all(x["article_id"] != ids["keyword research"] for x in m)  # the article being edited is not its own duplicate
    m = client.post(f"/api/v1/businesses/{bid}/blog-flow/overlap", json={"primary": "garden design"}).json()["matches"]
    assert m == []
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(Article).where(Article.business_id == bid)) == 3  # read only

def test_topic_finder_save_uses_existing_endpoint_and_shows_up_in_saved_keywords(client):
    """Topic Finder's Save sends only new keywords to the existing POST /keywords: saved for blogs, with its source, and listed
    in My saved keywords at once; the saved keywords already there keep their own details."""
    bid = _business(client, "Topic Finder Save SEO")
    with SessionLocal() as db:
        before = {k.keyword: (k.volume, k.difficulty, k.priority) for k in db.scalars(select(Keyword).where(Keyword.business_id == bid))}
    r = client.post(f"/api/v1/businesses/{bid}/keywords", json=[
        {"keyword": "seo audit checklist", "volume": 1900, "intent": "informational", "uses": ["blog"],
         "source": {"kind": "topic_finder", "label": "Topic Finder: seo", "detail": "Google Keyword Planner idea", "at": "2026-12-17"}}])
    assert r.status_code == 201 and r.json()["added"] == 1
    with SessionLocal() as db:
        k = db.scalar(select(Keyword).where(Keyword.business_id == bid, Keyword.keyword == "seo audit checklist"))
        assert k.volume == 1900 and k.intent == "informational" and "blog" in (k.uses or []) and k.source["kind"] == "topic_finder"
        after = {x.keyword: (x.volume, x.difficulty, x.priority) for x in db.scalars(select(Keyword).where(Keyword.business_id == bid)) if x.keyword in before}
    assert after == before
    saved = {x["keyword"]: x for x in client.get(f"/api/v1/businesses/{bid}/blog-flow/keyword-clusters").json()["keywords"]}
    assert saved["seo audit checklist"]["selectable"] and saved["seo audit checklist"]["seo_difficulty"] is None
