"""The keyword decision logic (services/keyword_intel.py): scoring with unknown metrics, SERP-checked intent, clustering, primary choice, URL decisions, cannibalization, feedback."""
from app.services import keyword_intel as ki

POOLS = {"volume": [10, 50, 100, 500, 1000, 5000], "cpc": [0.2, 0.5, 1.0, 2.0, 4.0]}


def kw(keyword, **k):
    d = {"keyword": keyword, "intent": "commercial", "volume": None, "kd": None, "cpc": None, "fit": "yes", "trend": None, "rank": None, "rank_checked": False}
    d.update(k)
    return d


# ---------------------------------------------------------------------------------------------------------------------------------------- scoring
def test_missing_metrics_are_unknown_not_zero():
    full = ki.score(kw("lehenga on rent", volume=1000, kd=20, cpc=2.0), POOLS)
    missing_kd = ki.score(kw("lehenga on rent", volume=1000, cpc=2.0), POOLS)
    assert full["components"]["feasibility"] == 80 and missing_kd["components"]["feasibility"] is None
    assert missing_kd["score"] is not None and "Unknown" in missing_kd["why"] and "feasibility" in missing_kd["why"]
    assert missing_kd["coverage"] < full["coverage"]


def test_too_little_data_is_unrated_not_low():
    r = ki.score(kw("lehenga on rent", fit=None, intent=None), POOLS)
    assert r["score"] is None and r["priority"] == "unrated"


def test_irrelevant_keywords_are_excluded_whatever_the_volume():
    r = ki.score(kw("free movies online", volume=5000, kd=10, cpc=4.0, fit="no"), POOLS)
    assert r["priority"] == "excluded" and r["score"] is None


def test_high_volume_alone_does_not_make_a_high_priority():
    hard = ki.score(kw("clothes", volume=5000, kd=95, cpc=0.2, fit="maybe", intent="informational"), POOLS)
    easy = ki.score(kw("bridal lehenga rental pune", volume=100, kd=15, cpc=2.0, fit="yes", intent="transactional"), POOLS)
    assert easy["score"] > hard["score"] and easy["priority"] == "high"


def test_page_two_is_the_best_position_and_never_checked_is_unknown():
    assert ki.position_score(15, True) == 100 and ki.position_score(2, True) < ki.position_score(15, True)
    assert ki.position_score(None, False) is None and ki.position_score(None, True) is not None


def test_weights_are_configurable_and_scale_over_known_parts():
    only_demand = ki.score(kw("x y", volume=5000, fit="yes"), POOLS, {"relevance": 50, "demand": 50})
    assert only_demand["score"] is not None and only_demand["coverage"] == 1.0


def test_trend_needs_six_months_and_flat_is_fifty():
    assert ki.trend_score([{"searches": 10}] * 5) is None
    assert ki.trend_score([{"searches": 10}] * 6) == 50
    assert ki.trend_score([{"searches": 10}] * 3 + [{"searches": 40}] * 3) == 100


# ---------------------------------------------------------------------------------------------------------------------------------------- intent
def serp(kind, n=8):
    paths = {"info": "/blog/how-to-choose", "buy": "/product/lehenga", "svc": "/lehenga-rental"}
    titles = {"info": "How to choose a lehenga: a guide", "buy": "Buy lehenga price", "svc": "Lehenga rental in Pune"}
    return {"organic": [{"url": f"https://s{i}.com{paths[kind]}", "title": titles[kind], "description": ""} for i in range(n)]}


def test_serp_overrides_the_wording_when_they_disagree():
    out = ki.classify_intent("lehenga rental pune", None, serp("info"))
    assert out["intent"] == "informational" and out["source"] == "serp" and "disagree" in out["basis"]


def test_wording_and_serp_agreeing_gives_high_confidence():
    out = ki.classify_intent("how to choose a lehenga", None, serp("info"))
    assert out["intent"] == "informational" and out["confidence"] == "high"


def test_without_a_saved_results_page_the_wording_decides():
    out = ki.classify_intent("buy manufacturing erp software", None, None)
    assert out["intent"] == "transactional" and out["source"] == "wording"
    assert ki.classify_intent("what is manufacturing erp", None, None)["intent"] == "informational"


# ---------------------------------------------------------------------------------------------------------------------------------------- clusters
def item(keyword, intent="commercial", urls=None, volume=None, score=50, priority="medium"):
    return {"keyword": keyword, "intent": intent, "urls": set(urls or []), "volume": volume, "score": score, "priority": priority}


SHARED = {f"a.com/p{i}" for i in range(10)}


def test_serp_overlap_joins_different_wording():
    a, b = item("lehenga hire pune", urls=SHARED), item("rent bridal lehenga", urls=set(list(SHARED)[:5]) | {f"z.com/{i}" for i in range(5)})
    cl = ki.cluster([a, b])
    assert len(cl) == 1 and cl[0]["evidence"] == "results pages compared"


def test_similar_words_with_different_results_stay_apart():
    a, b = item("lehenga on rent", urls=SHARED), item("lehenga on rent pune", urls={f"q.com/{i}" for i in range(10)})
    assert len(ki.cluster([a, b])) == 2


def test_different_intents_never_share_a_cluster():
    a = item("lehenga rental", intent="commercial", urls=SHARED)
    b = item("lehenga rental guide", intent="informational", urls=SHARED)
    assert len(ki.cluster([a, b])) == 2


def test_wording_variants_merge_when_no_results_page_is_saved():
    cl = ki.cluster([item("bridal lehenga rental"), item("lehenga rental bridal"), item("saree rental")])
    assert sorted(len(c["members"]) for c in cl) == [1, 2]


def test_primary_is_central_and_relevant_not_just_the_biggest():
    big_off = item("clothes", volume=100000, score=20, urls={f"x.com/{i}" for i in range(10)})
    mid = item("lehenga rental pune", volume=500, score=70, urls=SHARED)
    other = item("rent lehenga pune", volume=300, score=65, urls=set(list(SHARED)[:6]) | {"m.com/1", "m.com/2", "m.com/3", "m.com/4"})
    cl = ki.cluster([big_off, mid, other])
    main = next(c for c in cl if "lehenga rental pune" in c["members"])
    assert main["primary"] == "lehenga rental pune" and "clothes" not in main["members"]


def test_questions_and_long_tail_are_separated_from_secondary():
    items = [item("lehenga rental pune", urls=SHARED, score=80), item("lehenga rental pune price list for weddings", urls=set(list(SHARED)[:6]) | {"k.com/1", "k.com/2", "k.com/3", "k.com/4"}),
             item("how does lehenga rental pune work", urls=set(list(SHARED)[:5]) | {f"w.com/{i}" for i in range(5)}, intent="commercial")]
    cl = ki.cluster(items)[0]
    assert cl["primary"] == "lehenga rental pune" and cl["questions"] == ["how does lehenga rental pune work"] and cl["long_tail"]


# ---------------------------------------------------------------------------------------------------------------------------------------- mapping
def page(path, title, h1="", types=None):
    return {"url": "https://s.com" + path, "title": title, "h1": h1, "schema_types": types or [], "status": 200}


def mk(primary, intent="commercial", **kw_):
    prim = item(primary, intent=intent, urls=SHARED, **kw_)
    prim["fit_value"] = "yes"
    cl = ki.cluster([prim])[0]
    return cl


def test_existing_page_that_carries_the_topic_is_mapped():
    d = ki.decide(mk("lehenga rental pune"), [page("/lehenga-rental-pune/", "Lehenga Rental in Pune", "Lehenga Rental Pune"), page("/blog/x/", "Other")], {}, {}, True)
    assert d["decision"] == "map_existing" and d["url"].endswith("/lehenga-rental-pune/")


def test_partial_coverage_means_optimise_not_a_new_page():
    d = ki.decide(mk("bridal lehenga rental pune"), [page("/lehenga/", "Lehenga collection", "Lehenga")], {}, {}, True)
    assert d["decision"] == "optimize_existing"


def test_a_blog_post_does_not_serve_a_buying_search_so_a_page_is_needed():
    d = ki.decide(mk("sherwani rental pune", priority="high", score=80), [page("/blog/sherwani-rental-pune/", "Sherwani rental pune", "Sherwani rental pune", ["Article"])], {}, {}, True)
    assert d["decision"] == "create_new" and any("does not match" in e for e in d["evidence"])


def test_no_new_page_without_evidence_of_relevance_and_value():
    cl = mk("odd keyword here", score=None, priority="unrated")
    assert ki.decide(cl, [page("/a/", "A")], {}, {}, True)["decision"] == "hold"


def test_uncrawled_site_holds_and_irrelevant_is_excluded():
    assert ki.decide(mk("lehenga rental pune"), [], {}, {}, False)["decision"] == "hold"
    bad = item("free movies", priority="excluded")
    bad["fit_value"] = "no"
    assert ki.decide(ki.cluster([bad])[0], [page("/a/", "A")], {}, {}, True)["decision"] == "exclude"


def test_the_page_google_already_ranks_is_trusted():
    cl = mk("lehenga rental pune")
    pages = [page("/lehenga-rental/", "Lehenga rental pune", "Lehenga rental pune"), page("/collections/lehenga-rental-pune/", "Lehenga rental pune", "Lehenga rental pune")]
    d = ki.decide(cl, pages, {"lehenga rental pune": "https://s.com/collections/lehenga-rental-pune/"}, {}, True)
    assert d["url"].endswith("/collections/lehenga-rental-pune/") and "already ranks" in " ".join(d["evidence"])


def test_a_cluster_with_the_same_intent_and_results_as_the_page_owner_is_merged():
    cl = mk("lehenga rental pune")
    taken = {ki.url_key("https://s.com/lehenga-rental-pune/"): {"cluster": "other", "label": "rent lehenga", "intent": "commercial", "overlap": 0.6}}
    d = ki.decide(cl, [page("/lehenga-rental-pune/", "Lehenga rental pune", "Lehenga rental pune")], {}, taken, True)
    assert d["decision"] == "merge" and d["merge_with"] == "other"


# ---------------------------------------------------------------------------------------------------------------------------------------- cannibalization
def logs(*rows):
    return {"lehenga rental": [{"url": u, "own_urls": o} for u, o in rows]}


def test_two_pages_of_the_same_kind_over_time_is_genuine_cannibalization():
    A, B = "https://s.com/lehenga-rental/", "https://s.com/lehenga-hire/"
    out = ki.cannibalization(logs((A, [A, B]), (B, [A, B]), (A, [A, B])), {"lehenga rental": A}, {ki.url_key(A): "service", ki.url_key(B): "service"}, {"lehenga rental": "commercial"})
    kinds = {o["kind"] for o in out}
    assert "genuine" in kinds and "switching" in kinds
    assert all("redirect" not in o["recommendation"].lower() or "nothing is merged" in o["recommendation"].lower() for o in out)


def test_a_blog_and_a_service_page_for_one_query_is_normal():
    A, B = "https://s.com/lehenga-rental/", "https://s.com/blog/lehenga-rental-guide/"
    out = ki.cannibalization(logs((A, [A, B]), (A, [A, B])), {"lehenga rental": A}, {ki.url_key(A): "service", ki.url_key(B): "blog"}, {"lehenga rental": "commercial"})
    assert [o["kind"] for o in out] == ["normal"]


def test_a_second_page_seen_once_is_not_cannibalization():
    A, B = "https://s.com/a/", "https://s.com/b/"
    assert ki.cannibalization(logs((A, [A]), (A, [A, B])), {}, {}, {"lehenga rental": "commercial"}) == []


# ---------------------------------------------------------------------------------------------------------------------------------------- feedback
def test_feedback_signals():
    rows = [{"keyword": "a", "rank": 15, "prev_rank": 22, "impressions": 100, "clicks": 5, "url": "https://s.com/x/"}]
    rows += [{"keyword": f"p{i}", "rank": 4, "prev_rank": 4, "impressions": 100, "clicks": 12, "url": None} for i in range(5)]
    rows += [{"keyword": "low", "rank": 4, "prev_rank": 4, "impressions": 200, "clicks": 2, "url": "https://s.com/other/"}]
    sig = {(s["keyword"], s["signal"]) for s in ki.feedback(rows, {"low": "https://s.com/mapped/"})}
    assert ("a", "improving") in sig and ("a", "striking_distance") in sig and ("low", "low_ctr") in sig and ("low", "wrong_page") in sig


def _pg(path, title, h1=""):
    return {"url": "https://x.com" + path, "title": title, "h1": h1 or title, "status": 200}


SITE = [_pg("/", "Clothes on Rent in Pune | Brand"), _pg("/about/", "About Brand Rental Pune | Brand"), _pg("/contact/", "Contact Rental Shop Pune | Brand"),
        _pg("/rent/sarees/", "Saree on Rent in Pune | Brand"), _pg("/rent/lehengas/", "Lehengas on Rent in Pune | Brand"), _pg("/rent/gowns/", "Gowns on Rent in Pune | Brand"),
        _pg("/rent/earrings/", "Earrings on Rent in Pune | Brand")]


def test_page_names_and_repeated_words_are_not_searches():
    assert ki.not_a_search("about brand rental pune")
    assert ki.not_a_search("pune designer in pune")
    assert ki.not_a_search("saree on rent in pune") is None


def test_site_page_proves_the_business_offers_it_and_word_tells_pages_apart():
    gen = ki.generic_words(SITE)
    assert "pune" in gen and "saree" not in gen
    assert ki.site_offer(ki.words_of("saree on rent in pune"), SITE, gen) == "https://x.com/rent/sarees/"
    assert ki.site_offer(ki.words_of("tractor on rent in pune"), SITE, gen) is None


def test_new_page_proposals_join_groups_that_share_a_topic_and_keep_guides_apart():
    def cl(i, kw, intent):
        item = {"keyword": kw, "words": ki.words_of(kw), "urls": set(), "score": 80}
        return {"id": i, "primary": kw, "secondary": [], "dominant_intent": intent, "_items": [item]}
    cs = [cl("a", "wedding dress rental", "transactional"), cl("b", "wedding attire rental", "transactional"), cl("c", "wedding dress guide", "informational"), cl("d", "tractor hire", "transactional")]
    dec = {c["id"]: {"decision": "create_new", "evidence": ["x"]} for c in cs}
    out = ki.new_page_proposals(cs, dec)
    sizes = sorted(p["groups"] for p in out)
    assert sizes == [1, 1, 2]


def test_page_title_that_is_only_the_keyword_is_rejected():
    from app.routers.page_seo import text_problems
    assert text_problems("Plant Shop Near Me", "", "plant shop near me")
    assert text_problems("Buy Plants in Muscat: Indoor, Outdoor & Garden Plants", "x" * 140, "buy plants in muscat") == []


def _catalog_pages():
    base = "https://shop.example"
    paths = ["/", "/products", "/rent/sarees/", "/rent/lehengas/", "/rent/earrings/", "/rent/necklaces/", "/about", "/contact"]
    return [{"url": base + p, "title": t, "h1": t, "schema_types": []} for p, t in zip(paths, ["Shop home", "All products", "Sarees", "Lehengas", "Earrings", "Necklaces", "About us", "Contact us"])]


def test_a_catalogue_site_never_gets_a_page_for_a_broad_keyword_it_goes_on_the_listing():
    pages = _catalog_pages()
    assert ki.catch_all(pages)["url"].endswith("/products")
    assert ki.catch_all(pages[:3]) is None                                  # two category pages are not a catalogue
    assert ki.catch_all([p for p in pages if "/products" not in p["url"]])["url"].rstrip("/").endswith("example")   # no listing: the home page
