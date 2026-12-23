"""The meta engine's scoring and decisions (no AI)."""
from types import SimpleNamespace

from app.services import meta_engine as me

B = SimpleNamespace(name="vastrbhushan Rental", city="Pune", address="Wagholi", place_id="x")
SITE_TITLES = ["Clothes on Rent in Wagholi, Pune | vastrbhushan", "Lehengas on Rent in Pune | vastrbhushan", "Earrings on Rent in Wagholi, Pune | vastrbhushan", "Saree on Rent | vastrbhushan"]
WORDS = set(me._content_stems("designer sarees rent wedding party collection book pick up shop Wagholi occasion statement look"))


def sit(url="https://x.com/rent/sarees/", intent="local", titles=SITE_TITLES, b=B, primary="saree on rent"):
    return me.situation({"url": url}, b, primary, intent, titles)


def test_brand_is_left_out_when_the_site_adds_it_itself():
    s = sit()
    assert s["site_adds_brand"] and s["brand"] is None
    assert me.strip_brand("Saree on Rent in Pune | vastrbhushan", "vastrbhushan Rental") == "Saree on Rent in Pune"


def test_brand_decision_for_a_site_that_does_not_add_it():
    s = me.situation({"url": "https://x.com/"}, B, "clothes on rent", "commercial", ["Clothes on Rent", "Lehengas", "About us", "Contact"])
    assert not s["site_adds_brand"] and s["brand_helps"]           # home page: the brand helps
    g = me.situation({"url": "https://x.com/blog/how-to-choose-a-saree/", "schema_types": ["Article"]}, B, "how to choose a saree", "informational", ["a", "b", "c", "d"])
    assert not g["brand_helps"] and not g["want_place"]            # a guide needs neither the brand nor a place


def test_place_only_when_local_and_not_already_in_keyword():
    assert sit(primary="saree on rent")["want_place"]
    assert not sit(primary="saree on rent in pune")["want_place"]
    assert not me.situation({"url": "https://x.com/blog/x/", "schema_types": ["Article"]}, B, "what is a saree", "informational", [])["want_place"]


def test_bare_keyword_title_scores_below_a_real_title():
    s = sit()
    bare = me.score_title("Saree On Rent", "saree on rent", s, WORDS, [], "vastrbhushan Rental")
    good = me.score_title("Saree on Rent in Pune: Designer Sarees for Weddings", "saree on rent", s, WORDS, [], "vastrbhushan Rental")
    assert good["score"] >= bare["score"] + 15
    assert any("only the keyword" in n for n in bare["notes"])


def test_stuffing_and_too_wide_titles_are_penalised():
    s = sit()
    stuffed = me.score_title("Saree on Rent | Rent Saree | Saree Rental | Sarees on Rent Pune", "saree on rent", s, WORDS, [], None)
    clean = me.score_title("Saree on Rent in Pune: Designer Sarees for Weddings", "saree on rent", s, WORDS, [], None)
    assert clean["score"] > stuffed["score"]
    long = "Designer Saree on Rent in Pune for Weddings, Receptions, Engagements, Parties and Every Festive Occasion"
    assert me.title_width(long) > me.TITLE_PX
    assert me.score_title(long, "saree on rent", s, WORDS, [], None)["parts"]["width"] < 15


def test_duplicate_of_another_page_loses_uniqueness():
    s = sit()
    dup = me.score_title("Lehengas on Rent in Pune", "saree on rent", s, WORDS, ["Lehengas on Rent in Pune"], None)
    new = me.score_title("Saree on Rent in Pune: Designer Sarees", "saree on rent", s, WORDS, ["Lehengas on Rent in Pune"], None)
    assert new["parts"]["unique"] > dup["parts"]["unique"]


def test_the_current_title_is_kept_unless_the_new_one_is_clearly_better():
    s = sit()
    cur = "Saree on Rent in Pune: Designer Sarees for Weddings | vastrbhushan"
    out = me.choose("saree on rent", s, {}, ["Lehengas on Rent in Pune"], [], ["Saree Rent Pune", "Saree on Rent in Pune: Designer Sarees for Weddings"], [], WORDS, cur, "")
    assert not out["title_changed"] and out["title"] == cur
    out2 = me.choose("saree on rent", s, {}, [], [], ["Saree on Rent in Pune: Designer Sarees for Weddings"], [], WORDS, "Saree", "")
    assert out2["title_changed"] and out2["quality"]["title"]["proposed"] > out2["quality"]["title"]["now"]


def test_history_keeps_every_version():
    p1 = me.remember(None, {"title": "B", "description": "d1", "quality": {"title": {"proposed": 70}}}, {"title": "A", "description": "d0"}, "autopilot")
    assert [h["title"] for h in p1["history"]] == ["A", "B"]
    p2 = me.remember(p1, {"title": "C", "description": "d2"}, None, "a person")
    assert [h["title"] for h in p2["history"]] == ["A", "B", "C"]
    assert me.remember(p2, {"title": "C", "description": "d2"}, None, "a person")["history"] == p2["history"]


def test_a_plan_for_a_page_that_does_not_exist_is_never_proposed_as_a_change():
    from app.services import site_changes as sc
    assert sc.propose(None, None, "https://x.com/new-page/", {"new_page": True, "title": "A Title That Is Long Enough To Pass"}) is None


def test_blog_slug_is_short_readable_and_unique():
    from app.services.articles import blog_slug
    assert blog_slug("wedding dresses for women") == "wedding-dresses-for-women"
    assert blog_slug("diabetologist near me within 8.1 km") == "diabetologist-near-me-within-81-km"
    assert len(blog_slug("how to choose a saree for a wedding in pune near me").split("-")) <= 6
    assert blog_slug("wedding dresses for women", taken={"wedding-dresses-for-women"}) == "wedding-dresses-for-women-2"


def test_competitors_are_chosen_by_relevance_and_need_a_website():
    from app.services import competitor_flow as cf
    found = [{"name": "A", "website": "https://a.com", "appearances": 3, "best_rank": 1, "reviews": 400, "lat": 18.5, "lng": 73.8},
             {"name": "B", "website": "https://b.com", "appearances": 1, "best_rank": 9, "reviews": 5, "lat": 19.5, "lng": 74.8},
             {"name": "C", "website": "", "appearances": 4, "best_rank": 1, "reviews": 900},
             {"name": "D", "website": "https://d.com", "appearances": 2, "best_rank": 3, "reviews": 80, "lat": 18.52, "lng": 73.85}]
    top = cf.choose(found, 18.51, 73.80, keep=2)
    assert [c["name"] for c in top] == ["A", "D"]          # C has no website; B is far and shown once
    assert top[0]["relevance"] > top[1]["relevance"]
