"""Tests for analytics summary() — focused on the AgentTask SQL aggregation fix."""
import pytest
from datetime import date, datetime, timedelta
from unittest.mock import patch

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from app.services.analytics import summary, slots


@pytest.fixture
def db():
    import os
    from dotenv import load_dotenv
    load_dotenv()
    engine = create_engine(os.environ["DATABASE_URL"])
    with Session(engine) as session:
        yield session


class TestSummaryResponseContract:
    """The analytics response must contain all expected keys and types."""

    def test_response_keys(self, db):
        result = summary(db, 12, None)
        assert set(result.keys()) == {"weeks", "granularity", "from", "to", "series", "lead_types", "notes", "change"}

    def test_series_keys(self, db):
        result = summary(db, 12, None)
        expected = {"week", "health", "avg_rank", "top3", "found", "calls", "directions",
                    "website_clicks", "leads", "reviews", "rating", "proposed", "applied",
                    "projects", "added"}
        for item in result["series"]:
            assert set(item.keys()) == expected

    def test_proposed_applied_are_ints(self, db):
        result = summary(db, 12, None)
        for item in result["series"]:
            assert isinstance(item["proposed"], int), f"proposed should be int, got {type(item['proposed'])}"
            assert isinstance(item["applied"], int), f"applied should be int, got {type(item['applied'])}"

    def test_proposed_applied_nonnegative(self, db):
        result = summary(db, 12, None)
        for item in result["series"]:
            assert item["proposed"] >= 0
            assert item["applied"] >= 0


class TestSummaryGranularity:
    """All granularity modes must produce valid results."""

    @pytest.mark.parametrize("gran", ["day", "week", "month", "year"])
    def test_granularity(self, db, gran):
        result = summary(db, 12, None, gran)
        assert result["granularity"] == gran
        assert len(result["series"]) > 0

    def test_custom_granularity(self, db):
        result = summary(db, 12, None, "custom", date.today() - timedelta(days=30), date.today())
        assert result["granularity"] in ("day", "week", "month", "year")


class TestSummaryTenantIsolation:
    """Filtered results must only include data for specified businesses."""

    def test_filtered_vs_unfiltered(self, db):
        all_result = summary(db, 12, None)
        filtered = summary(db, 12, [5])
        # Filtered proposed count should be <= unfiltered
        total_all = sum(s["proposed"] for s in all_result["series"])
        total_filtered = sum(s["proposed"] for s in filtered["series"])
        assert total_filtered <= total_all

    def test_empty_business_list(self, db):
        result = summary(db, 12, [])
        for item in result["series"]:
            assert item["proposed"] == 0
            assert item["applied"] == 0
