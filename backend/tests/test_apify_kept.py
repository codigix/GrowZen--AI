"""Every read that asks Apify answers from the database when it was read before: nothing is paid for twice."""
from app.services import apify_metrics, competitor_keyword_report as ck, organic_rankings, url_overview


def _fake_lookup(calls):
    def lookup(domains):
        calls.append(list(domains))
        return [{"domain": d, "domain_authority": 31, "home_page_authority": 28, "spam_score": 2, "linking_root_domains": 140, "ranking_keywords": 910, "report_link": f"https://moz.example/{d}"} for d in domains]
    return lookup


def test_the_authority_of_a_site_is_asked_once_and_every_page_after_uses_the_kept_answer(client, monkeypatch):
    calls = []
    monkeypatch.setattr(apify_metrics, "lookup", _fake_lookup(calls))
    first = url_overview.authority("kept-site-a.example")
    assert first["da"] == 31 and first["ranking_keywords"] == 910 and first["report"].endswith("kept-site-a.example") and len(calls) == 1
    again = url_overview.authority("kept-site-a.example")  # another page, another day: from the database
    assert again == first and len(calls) == 1
    many = organic_rankings.authorities(["kept-site-a.example", "kept-site-b.example"])
    assert many["kept-site-a.example"]["ranking_keywords"] == 910 and calls[-1] == ["kept-site-b.example"]  # only the site never read is asked


def test_a_competitor_refresh_forces_the_authority_but_a_plain_analysis_does_not(client, monkeypatch):
    from app.db import SessionLocal
    from app.models import Business
    from app.services import competitor_analysis as ca
    calls = []
    monkeypatch.setattr(apify_metrics, "lookup", _fake_lookup(calls))
    monkeypatch.setattr(ck, "ranked", lambda db, b, d, limit=100, **k: {"rows": [], "cost": 0, "note": "no rows"})
    bid = client.post("/api/v1/businesses", json={"name": "Kept Co", "website": "https://kept.example", "city": "Pune"}).json()["id"]
    db = SessionLocal()
    b = db.get(Business, bid)
    ca.analyze_one(db, b, "kept-rival-x.example", force=True)
    n = len(calls)
    ca.analyze_one(db, b, "kept-rival-x.example", force=True)
    assert len(calls) == n + 1  # Refresh asks again
    ca.analyze_one(db, b, "kept-rival-x.example", force=False, trigger="manual")
    db.close()
    assert len(calls) == n + 1  # a plain analysis uses the kept authority


def test_estimated_visits_are_read_once_a_month_for_every_project(monkeypatch):
    from app.backlinks import overview
    import httpx

    hits = []

    class R:
        status_code = 200

        def json(self):
            return [{"estimatedMonthlyVisits": {"2026-10-01": 1234}, "globalRank": 5000, "trafficChangeMoM": 3}]
    monkeypatch.setattr(httpx, "post", lambda *a, **k: hits.append(1) or R())
    from app.services import paid
    monkeypatch.setattr(paid, "usable_keys", lambda: [(1, "token")])  # the key pool lives in services/paid.py
    monkeypatch.setattr(paid, "note_status", lambda *a, **k: None)
    a = overview._visits("visits-site.example")
    b = overview._visits("visits-site.example")
    assert a["visits"] == 1234 and a == b and len(hits) == 1


def test_apify_keys_are_used_one_by_one_in_key_order(monkeypatch):
    from app.services import paid
    monkeypatch.setattr(apify_metrics, "keys", lambda: [(0, "t0"), (1, "t1"), (2, "t2"), (3, "t3")])
    monkeypatch.setattr(apify_metrics, "_cool", {})
    rows = {0: {"n": 0, "left_usd": 0.0}, 1: {"n": 1, "left_usd": 1.0}, 2: {"n": 2, "left_usd": 4.9}, 3: {"n": 3, "error": "not reachable"}}
    monkeypatch.setattr(paid, "key_rows", lambda force=False: rows)
    # the main key has no credit: skipped; key 1 comes first although key 2 has more left; the key whose credit cannot be read is last
    assert [n for n, _t in paid.usable_keys()] == [1, 2, 3]
    rows[1]["left_usd"] = 0.0  # key 1 used up: the next one takes over
    assert [n for n, _t in paid.usable_keys()] == [2, 3]
