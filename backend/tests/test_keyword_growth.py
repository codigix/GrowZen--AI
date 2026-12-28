from datetime import datetime, timedelta, timezone

from app.services import keyword_growth as kg

NOW = datetime(2026, 12, 28, 12, tzinfo=timezone.utc)


def kw(name, pos, imp=100, clicks=2, url="https://x.test/p"):
    return {"keyword": name, "position": pos, "impressions": imp, "clicks": clicks, "url": url}


def doer(log, fail=()):
    def do(rung, k, it):
        log.append((rung, k["keyword"]))
        it["url"] = k.get("url")
        return (False, "not applicable") if rung in fail else (True, f"did {rung}")
    return do


def test_candidates_are_near_misses_and_rarely_clicked_page_one():
    c = kg.candidates([kw("a", 11), kw("b", 2), kw("c", 30), kw("d", 5, imp=200, clicks=1), kw("e", 5, imp=200, clicks=20), kw("f", None), kw("g", 12, imp=3)])
    assert [x[1]["keyword"] for x in c] == ["d", "a"]  # best score first (200 impressions beats 100 x 1.5); 12 with 3 impressions is too little data, 30 is out of reach, 2 is already top 3


def test_opens_at_most_three_and_acts_on_each_at_once():
    items, log = {}, []
    ev = kg.advance(items, [kw(f"k{i}", 10 + i) for i in range(5)], NOW, doer(log))
    assert sum(1 for it in items.values() if it["status"] == "open") == 3 and len(log) == 3 and all(r == "text" for r, _ in log) and len(ev) == 3


def test_waits_14_days_then_moves_to_the_next_rung_only_if_it_did_not_move():
    items, log = {}, []
    kg.advance(items, [kw("a", 12)], NOW, doer(log))
    kg.advance(items, [kw("a", 12)], NOW + timedelta(days=5), doer(log))
    assert [r for r, _ in log] == ["text"]  # still being measured
    kg.advance(items, [kw("a", 12)], NOW + timedelta(days=15), doer(log))
    assert [r for r, _ in log] == ["text", "links"]
    kg.advance(items, [kw("a", 9.5)], NOW + timedelta(days=30), doer(log))  # moved up 2.5 places
    assert items["a"]["status"] == "improving" and [r for r, _ in log] == ["text", "links"]


def test_a_rung_that_cannot_apply_is_logged_and_skipped():
    items, log = {}, []
    kg.advance(items, [kw("a", 12)], NOW, doer(log, fail=("text", "links")))
    assert [r for r, _ in log] == ["text", "links", "blog"] and [a["ok"] for a in items["a"]["actions"]] == [False, False, True]


def test_stalled_after_the_ladder_and_not_picked_again_during_the_cooldown():
    items, log = {}, []
    t = NOW
    for _ in range(5):
        kg.advance(items, [kw("a", 12)], t, doer(log))
        t += timedelta(days=15)
    assert items["a"]["status"] == "stalled" and [r for r, _ in log] == ["text", "links", "blog"]
    kg.advance(items, [kw("a", 12)], t, doer(log))
    assert items["a"]["status"] == "stalled" and len(log) == 3  # set aside for 60 days
    kg.advance(items, [kw("a", 12)], t + timedelta(days=70), doer(log))
    assert items["a"]["status"] == "open" and len(items["a"]["actions"]) == 1  # a fresh try after the cooldown


def test_reached_and_dropped():
    items, log = {}, []
    kg.advance(items, [kw("a", 12), kw("b", 15)], NOW, doer(log))
    kg.advance(items, [kw("a", 6), kw("b", None)], NOW + timedelta(days=20), doer(log))
    assert items["a"]["status"] == "reached"
    kg.advance(items, [kw("b", None)], NOW + timedelta(days=100), doer(log))
    assert items["b"]["status"] == "dropped"


def test_focus_routes_only_for_open_keywords_with_a_text_action():
    items, log = {}, []
    kg.advance(items, [kw("a", 12, url="https://x.test/services/seo")], NOW, doer(log))
    b = type("B", (), {"seo_autopilot": {kg.STATE: {"items": items}}})()
    f = kg.focus_routes(b)
    assert list(f) == ["/services/seo"] and "a" in f["/services/seo"] and "12" in f["/services/seo"]
