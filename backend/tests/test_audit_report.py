"""Tests for GET /api/v1/businesses/{id}/backlink-hub/audit/report — response contract and performance fix."""
import os, sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ["DATABASE_URL"] = "postgresql+psycopg://bevisiby_user:oMx5BKZD3Y9GtJzuwyvX@127.0.0.1:5433/bevisiby_seo_local"

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

_engine = create_engine(os.environ["DATABASE_URL"])
BIZ_ID = 20


@pytest.fixture
def db():
    with Session(_engine) as s:
        yield s


@pytest.fixture
def biz(db):
    from app.models import Business
    b = db.get(Business, BIZ_ID)
    assert b is not None, f"Business {BIZ_ID} not found"
    return b


class TestAuditReportResponseContract:
    REQUIRED_KEYS = {
        "state", "domain", "domains", "links", "markers", "not_told",
        "lost_domain_rows", "daily", "counts", "target_pages", "found",
        "lost", "series", "totals", "summary", "timeline", "lost_domains",
        "categories", "by_authority", "authority_unknown", "anchor_types",
        "anchors", "attributes", "link_types",
    }

    def test_response_keys(self, db, biz):
        from app.backlinks import audit
        result = audit.report(db, biz)
        assert result["state"] == "ok"
        missing = self.REQUIRED_KEYS - set(result.keys())
        assert not missing, f"Missing keys: {missing}"

    def test_domains_have_required_fields(self, db, biz):
        from app.backlinks import audit
        result = audit.report(db, biz)
        if result.get("domains"):
            d = result["domains"][0]
            for field in ("domain", "live", "links", "toxicity", "band", "markers", "follow", "nofollow", "anchor", "first_seen", "review", "group"):
                assert field in d, f"Domain entry missing '{field}'"

    def test_links_have_required_fields(self, db, biz):
        from app.backlinks import audit
        result = audit.report(db, biz)
        if result.get("links"):
            link = result["links"][0]
            for field in ("id", "source_url", "source_domain", "target_url", "anchor", "follow", "link_type", "first_seen", "status"):
                assert field in link, f"Link entry missing '{field}'"

    def test_totals(self, db, biz):
        from app.backlinks import audit
        result = audit.report(db, biz)
        t = result["totals"]
        assert t["links"] >= 0
        assert t["domains"] >= 0
        assert t["lost"] >= 0

    def test_markers_structure(self, db, biz):
        from app.backlinks import audit
        result = audit.report(db, biz)
        for m in result["markers"]:
            assert "key" in m and "label" in m and "domains" in m


class TestAuditReportSkipOptimization:
    def test_report_produces_valid_output(self, db, biz):
        from app.backlinks import audit
        result = audit.report(db, biz)
        assert result["state"] == "ok"
        assert len(result["domains"]) > 0
        assert len(result["links"]) > 0
        s = result["summary"]
        assert "risk" in s
        assert "toxic_share" in s

    def test_links_endpoint_still_has_lost_reason(self, db, biz):
        from app.backlinks import hub
        data = hub.links(db, biz, status="lost", limit=10)
        lost = data.get("links", [])
        if lost:
            assert "lost_reason" in lost[0], "lost_reason must be present in normal links() call"

    def test_links_with_skip_omits_lost_reason(self, db, biz):
        from app.backlinks import hub
        data = hub.links(db, biz, status="all", limit=50, _skip_lost_details=True)
        lost = [x for x in data.get("links", []) if not x["is_live"]]
        if lost:
            assert "lost_reason" not in lost[0], "_skip_lost_details should skip lost_reason"


class TestTenantIsolation:
    def test_report_uses_own_domain(self, db, biz):
        from app.backlinks import audit, hub
        d = hub.own_domain(db, biz.id)
        r = audit.report(db, biz)
        if r["state"] == "ok":
            assert r["domain"] == d
