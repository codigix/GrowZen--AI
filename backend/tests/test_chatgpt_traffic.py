from datetime import date, timedelta

from app.services import chatgpt_traffic as ct

READY = {"items": [{"key": "feed", "label": "Products or services in the feed", "done": False, "hint": "Add one.", "core": True},
                   {"key": "logo", "label": "Logo set", "done": True, "hint": "", "core": False}]}


class FakeGa:
    def timezone(self, prop):
        from zoneinfo import ZoneInfo
        return ZoneInfo("UTC")

    def run(self, prop, body):
        mets = [m["name"] for m in body["metrics"]]
        dims = [d["name"] for d in body.get("dimensions", [])]
        filtered = "dimensionFilter" in body
        if dims == ["date"]:
            d = (date.today() - timedelta(days=2)).strftime("%Y%m%d")
            return [{"date": d, "sessions": 5, "activeUsers": 4}]
        if dims == ["date", "sessionSource"]:
            d = (date.today() - timedelta(days=2)).strftime("%Y%m%d")
            return [{"date": d, "sessionSource": "chatgpt.com", "sessions": 5}, {"date": d, "sessionSource": "perplexity.ai", "sessions": 2}]
        if dims == ["sessionSource"] and "keyEvents" in mets:
            return [{"sessionSource": "chatgpt.com", "sessions": 30, "activeUsers": 20, "keyEvents": 1}, {"sessionSource": "perplexity.ai", "sessions": 10, "activeUsers": 8, "keyEvents": 0}]
        if dims == ["sessionSource"] and "activeUsers" not in mets:
            return [{"sessionSource": "chatgpt.com", "sessions": 20}]
        if dims == ["sessionSource"]:
            return [{"sessionSource": "chatgpt.com", "sessions": 30, "activeUsers": 20}]
        if dims == ["landingPage"]:
            return [{"landingPage": "/pricing", "sessions": 25, "engagedSessions": 5, "engagementRate": 0.2, "keyEvents": 0}, {"landingPage": "(not set)", "sessions": 1, "engagementRate": 0, "keyEvents": 0}]
        if not filtered:
            return [{"sessions": 1000, "engagedSessions": 600, "engagementRate": 0.6, "keyEvents": 12}]
        return [{"sessions": 30, "activeUsers": 20, "newUsers": 18, "engagedSessions": 6, "engagementRate": 0.2, "keyEvents": 0}]


def test_report_reads_only_chatgpt_visits_and_fills_quiet_days():
    t = ct.report(FakeGa(), "properties/1", 30)
    assert t["sessions"] == 30 and t["share_pct"] == 3.0 and t["site_engagement_rate"] == 60.0
    assert len(t["series"]) == 30 and sum(x["sessions"] for x in t["series"]) == 5
    assert [p["page"] for p in t["pages"]] == ["/pricing"]
    ai = t["ai"]
    assert ai["sessions"] == 40 and ai["key_events"] == 1 and [p["platform"] for p in ai["platforms"]] == ["ChatGPT", "Perplexity"]
    assert ai["platforms"][0]["change_pct"] == 50.0 and ai["platforms"][0]["share_pct"] == 75.0 and len(ai["series"]) == 30


def test_strategy_uses_real_numbers_and_readiness():
    t = ct.report(FakeGa(), "properties/1", 30)
    titles = [s["title"] for s in ct.strategy(t, READY)]
    assert "Products or services in the feed" in titles
    assert "ChatGPT visitors leave sooner than your other visitors" in titles
    assert "ChatGPT visits are not turning into leads" in titles
    zero = dict(t, sessions=0)
    out = ct.strategy(zero, READY)
    assert any("No visits from ChatGPT" in s["title"] for s in out) and not any("leave sooner" in s["title"] for s in out)
