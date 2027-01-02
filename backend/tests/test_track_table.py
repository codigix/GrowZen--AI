"""Tests for the rank-tracking table optimisation: column projection for KeywordRankLog
and GeoResult, plus preloaded share_of_voice instead of N+1 queries."""
from datetime import date, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest


def _fake_db(rank_logs=None, tracked=None, prompts=None, last_ai=None, geo_results=None, businesses=None):
    """Build a mock Session whose .execute()/.scalars() return the given data."""
    db = MagicMock()
    calls = []

    rank_logs = rank_logs or []
    tracked = tracked or []
    prompts = prompts or []
    last_ai = last_ai or []
    geo_results = geo_results or []
    businesses = businesses or []

    def _execute(stmt):
        calls.append("execute")
        q = str(stmt)
        if "keyword_rank_log" in q and "business_id" in q and "keyword" in q:
            return _rows(rank_logs)
        if "keywords" in q and "tracked" in q:
            return _rows(tracked)
        if "geo_prompts" in q and "count" in q.lower():
            return _rows(prompts)
        if "geo_results" in q and "max" in q.lower():
            return _rows(last_ai)
        if "geo_results" in q:
            return _rows(geo_results)
        return _rows([])

    def _scalars(stmt):
        calls.append("scalars")
        q = str(stmt)
        if "businesses" in q:
            return businesses
        return []

    def _rows(data):
        m = MagicMock()
        m.all.return_value = data
        m.__iter__ = lambda self: iter(data)
        return m

    db.execute = _execute
    db.scalars = _scalars
    db._calls = calls
    return db


def test_table_response_structure():
    """Each row has the expected fields."""
    from app.services.track_table import table
    b = SimpleNamespace(id=1, name="Test", website="https://test.com", track_config={"device": "desktop", "engines": ["google"], "language": "en", "location": "NYC"}, city="NYC")
    today = date.today()
    rank_logs = [(1, "seo tool", 5, today), (1, "seo tool", 3, today - timedelta(days=1))]
    tracked = [(1, 2)]
    db = _fake_db(rank_logs=rank_logs, tracked=tracked, businesses=[b])
    result = table(db, ids=[1])
    assert len(result) == 1
    r = result[0]
    assert r["id"] == 1
    assert r["name"] == "Test"
    assert "seo" in r
    assert "ai" in r
    assert "device" in r
    assert "period" in r
    assert r["period"]["end"] == today.isoformat()


def test_table_no_geo_data():
    """A business with no GEO prompts has ai=None."""
    from app.services.track_table import table
    b = SimpleNamespace(id=1, name="NoGeo", website="https://nogeo.com", track_config={}, city=None)
    db = _fake_db(businesses=[b])
    result = table(db, ids=[1])
    assert result[0]["ai"] is None


def test_table_with_geo_data():
    """A business with GEO prompts gets ai.visibility from share_of_voice."""
    from app.services.track_table import table
    b = SimpleNamespace(id=1, name="WithGeo", website="https://geo.com", track_config={}, city=None)
    prompts = [(1, 3)]
    last_ai = [(1, datetime(2027, 1, 1))]
    geo_results = [
        (1, 10, "ChatGPT", True, ["https://geo.com/page"], "live"),
        (1, 10, "Gemini", False, [], "live"),
        (1, 11, "ChatGPT", True, [], "live"),
    ]
    db = _fake_db(prompts=prompts, last_ai=last_ai, geo_results=geo_results, businesses=[b])
    result = table(db, ids=[1])
    ai = result[0]["ai"]
    assert ai is not None
    assert ai["keywords"] == 3
    assert ai["visibility"] is not None
    assert ai["updated"] == "2027-01-01"


def test_table_tenant_isolation():
    """Each business gets only its own GEO results."""
    from app.services.track_table import table
    b1 = SimpleNamespace(id=1, name="Biz1", website="https://biz1.com", track_config={}, city=None)
    b2 = SimpleNamespace(id=2, name="Biz2", website="https://biz2.com", track_config={}, city=None)
    prompts = [(1, 2), (2, 1)]
    last_ai = [(1, datetime(2027, 1, 1)), (2, datetime(2027, 1, 1))]
    geo_results = [
        (1, 10, "ChatGPT", True, [], "live"),
        (1, 11, "ChatGPT", True, [], "live"),
        (2, 20, "ChatGPT", False, [], "live"),
    ]
    db = _fake_db(prompts=prompts, last_ai=last_ai, geo_results=geo_results, businesses=[b1, b2])
    result = table(db, ids=[1, 2])
    by_id = {r["id"]: r for r in result}
    assert by_id[1]["ai"]["visibility"] == 100  # both mentioned
    assert by_id[2]["ai"]["visibility"] == 0    # not mentioned


def test_no_n_plus_one_geo_queries():
    """The table function should NOT call share_of_voice with db queries — results are preloaded."""
    from app.services.track_table import table
    b = SimpleNamespace(id=1, name="Test", website="https://test.com", track_config={}, city=None)
    prompts = [(1, 1)]
    last_ai = [(1, datetime(2027, 1, 1))]
    geo_results = [(1, 10, "ChatGPT", True, [], "live")]
    db = _fake_db(prompts=prompts, last_ai=last_ai, geo_results=geo_results, businesses=[b])
    with patch("app.services.geo.share_of_voice", wraps=__import__("app.services.geo", fromlist=["x"]).share_of_voice) as mock_sov:
        result = table(db, ids=[1])
        assert mock_sov.call_count == 1
        _, kwargs = mock_sov.call_args
        # The third positional arg (results) should be a list, not None — meaning preloaded, no DB query
        args = mock_sov.call_args[0]
        assert len(args) == 3, "share_of_voice should be called with preloaded results"
        assert isinstance(args[2], list), "results should be a list, not None"


def test_rank_log_column_projection():
    """Rank logs use only the 4 needed columns, not full ORM objects."""
    from app.services.track_table import table
    b = SimpleNamespace(id=1, name="Test", website="https://test.com", track_config={"device": "desktop", "engines": ["google"]}, city=None)
    today = date.today()
    rank_logs = [(1, "keyword1", 5, today), (1, "keyword1", 3, today - timedelta(days=7))]
    tracked = [(1, 1)]
    db = _fake_db(rank_logs=rank_logs, tracked=tracked, businesses=[b])
    result = table(db, ids=[1])
    seo = result[0]["seo"]
    assert seo is not None
    assert seo["keywords"] == 1
