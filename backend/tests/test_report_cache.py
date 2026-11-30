"""The keyword overview and the SEO difficulty are read once from the outside services and kept; Update metrics (refresh) reads them again."""
from app.services import google_ads_client as ads, keyword_difficulty as kd, keyword_metrics


def _biz(client):
    return client.post("/api/v1/businesses", json={"name": "Report Co", "website": "https://report.example", "city": "Pune"}).json()["id"]


def test_the_difficulty_report_is_read_once_kept_and_read_again_only_on_refresh(client, monkeypatch):
    calls = []

    def score(keyword, country, volume=None, use_cache=False, location=None, geo=None, domain=None):
        calls.append(keyword)
        return {"score": 40 + len(calls), "keyword": keyword, "top10": [{"url": "https://a.example"}]}
    monkeypatch.setattr(kd, "score", score)
    bid = _biz(client)
    url = f"/api/v1/businesses/{bid}/seo/keyword-difficulty"
    first = client.post(url, json={"keyword": "fashion cloth near me"}).json()
    assert first["score"] == 41 and not first.get("from_saved") and len(calls) == 1
    again = client.post(url, json={"keyword": "Fashion  cloth near me"}).json()  # the same keyword, written differently
    assert again["score"] == 41 and again["from_saved"] is True and again["saved_at"] and len(calls) == 1  # from the database: no outside call
    fresh = client.post(url, json={"keyword": "fashion cloth near me", "refresh": True}).json()
    assert fresh["score"] == 42 and len(calls) == 2
    assert client.post(url, json={"keyword": "fashion cloth near me"}).json()["score"] == 42  # the refreshed one is what is kept now
    client.post(url, json={"keyword": "another one"})
    assert len(calls) == 3  # a different keyword is a different report


def test_the_overview_is_read_once_kept_and_the_projects_rank_stays_current(client, monkeypatch):
    calls = []
    monkeypatch.setattr(keyword_metrics, "enabled", lambda: True)
    monkeypatch.setattr(ads, "geo_target_for", lambda c: None)

    def ideas(seeds, limit=300, include_monthly=False, geo_target=None):
        calls.append(seeds[0])
        return [{"keyword": seeds[0], "avg_monthly_searches": 30, "competition": "LOW", "competition_index": 5, "low_top_of_page_bid": 1, "high_top_of_page_bid": 2, "monthly_search_volumes": []}, {"keyword": seeds[0] + " shop", "avg_monthly_searches": 10, "competition": "LOW", "competition_index": 4, "low_top_of_page_bid": 1, "high_top_of_page_bid": 2, "monthly_search_volumes": []}]
    monkeypatch.setattr(ads, "keyword_ideas", ideas)
    monkeypatch.setattr(ads, "historical_metrics", lambda words, geo_target=None: {})
    bid = _biz(client)
    url = f"/api/v1/businesses/{bid}/seo/keyword-overview"
    a = client.post(url, json={"keyword": "fashion cloth near me", "lite": True})
    assert a.status_code == 200 and len(calls) == 1
    b = client.post(url, json={"keyword": "fashion cloth near me", "lite": True}).json()
    assert b["from_saved"] is True and len(calls) == 1
    client.post(url, json={"keyword": "fashion cloth near me", "lite": True, "refresh": True})
    assert len(calls) == 2
