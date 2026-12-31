"""Competitor website metadata caching: homepage title/description are persisted on the
Competitor row and reused instead of re-fetching when fresh."""
import threading
import time
from datetime import datetime, timezone
from unittest.mock import patch

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Business, Competitor


@pytest.fixture()
def biz():
    with SessionLocal() as db:
        b = Business(name="TestBiz", website="https://testbiz.com", primary_category="plumber")
        db.add(b)
        db.flush()
        bid = b.id
        db.commit()
    yield bid
    with SessionLocal() as db:
        db.execute(Competitor.__table__.delete().where(Competitor.business_id == bid))
        db.execute(Business.__table__.delete().where(Business.id == bid))
        db.commit()


@pytest.fixture()
def comps(biz):
    with SessionLocal() as db:
        rows = [
            Competitor(business_id=biz, name="Alpha", website="https://alpha.com", source="manual"),
            Competitor(business_id=biz, name="Beta", website="https://beta.com", source="manual"),
        ]
        db.add_all(rows)
        db.flush()
        ids = [r.id for r in rows]
        db.commit()
    return ids


def _stub_scan(url, **kw):
    return {"pages": [{"title": f"Title of {url}", "meta_description": f"Desc of {url}"}]}


def _stub_scan_fail(url, **kw):
    raise ConnectionError("offline")


def test_first_scan_persists(biz, comps):
    from app.services import competitor_analysis as ca
    ca._rated.clear()
    with SessionLocal() as db:
        b = db.get(Business, biz)
        with patch("app.competitors.intel.scan_site", side_effect=_stub_scan):
            ca.ratings(db, b, None)
        c1 = db.get(Competitor, comps[0])
        assert c1.site_title == "Title of https://alpha.com"
        assert c1.site_description == "Desc of https://alpha.com"
        assert c1.site_scanned_at is not None
        assert c1.site_scanned_url == "https://alpha.com"


def test_reuses_stored_metadata(biz, comps):
    from app.services import competitor_analysis as ca
    ca._rated.clear()
    with SessionLocal() as db:
        c = db.get(Competitor, comps[0])
        c.site_title = "Stored Title"
        c.site_description = "Stored Desc"
        c.site_scanned_at = datetime.now(timezone.utc)
        c.site_scanned_url = "https://alpha.com"
        db.commit()

    scan_calls = []
    def tracking_scan(url, **kw):
        scan_calls.append(url)
        return _stub_scan(url, **kw)

    ca._rated.clear()
    with SessionLocal() as db:
        b = db.get(Business, biz)
        with patch("app.competitors.intel.scan_site", side_effect=tracking_scan):
            ca.ratings(db, b, None)
    assert "https://alpha.com" not in scan_calls
    assert "https://beta.com" in scan_calls


def test_expired_metadata_rescans(biz, comps):
    from app.services import competitor_analysis as ca
    ca._rated.clear()
    with SessionLocal() as db:
        c = db.get(Competitor, comps[0])
        c.site_title = "Old Title"
        c.site_description = "Old Desc"
        c.site_scanned_at = datetime(2020, 1, 1, tzinfo=timezone.utc)
        c.site_scanned_url = "https://alpha.com"
        db.commit()

    ca._rated.clear()
    with SessionLocal() as db:
        b = db.get(Business, biz)
        with patch("app.competitors.intel.scan_site", side_effect=_stub_scan):
            ca.ratings(db, b, None)
        c = db.get(Competitor, comps[0])
        assert c.site_title == "Title of https://alpha.com"


def test_url_change_invalidates(biz, comps):
    from app.services import competitor_analysis as ca
    ca._rated.clear()
    with SessionLocal() as db:
        c = db.get(Competitor, comps[0])
        c.site_title = "Old"
        c.site_description = "Old"
        c.site_scanned_at = datetime.now(timezone.utc)
        c.site_scanned_url = "https://old-domain.com"
        c.website = "https://alpha.com"
        db.commit()

    scan_calls = []
    def tracking_scan(url, **kw):
        scan_calls.append(url)
        return _stub_scan(url, **kw)

    ca._rated.clear()
    with SessionLocal() as db:
        b = db.get(Business, biz)
        with patch("app.competitors.intel.scan_site", side_effect=tracking_scan):
            ca.ratings(db, b, None)
    assert "https://alpha.com" in scan_calls


def test_failed_scan_keeps_old(biz, comps):
    from app.services import competitor_analysis as ca
    ca._rated.clear()
    with SessionLocal() as db:
        c = db.get(Competitor, comps[0])
        c.site_title = "Good Title"
        c.site_description = "Good Desc"
        c.site_scanned_at = datetime(2020, 1, 1, tzinfo=timezone.utc)
        c.site_scanned_url = "https://alpha.com"
        db.commit()

    ca._rated.clear()
    with SessionLocal() as db:
        b = db.get(Business, biz)
        with patch("app.competitors.intel.scan_site", side_effect=_stub_scan_fail):
            ca.ratings(db, b, None)
        c = db.get(Competitor, comps[0])
        assert c.site_title == "Good Title"


def test_concurrent_requests_single_flight(biz, comps):
    from app.services import competitor_analysis as ca
    ca._rated.clear()
    scan_count = {"n": 0}
    lock = threading.Lock()

    def counting_scan(url, **kw):
        with lock:
            scan_count["n"] += 1
        time.sleep(0.05)
        return _stub_scan(url, **kw)

    results = [None, None]
    errors = [None, None]

    def call_ratings(idx):
        try:
            with SessionLocal() as db:
                b = db.get(Business, biz)
                with patch("app.competitors.intel.scan_site", side_effect=counting_scan):
                    r = ca.ratings(db, b, "concurrent-test")
                results[idx] = r
        except Exception as e:
            errors[idx] = e

    t1 = threading.Thread(target=call_ratings, args=(0,))
    t2 = threading.Thread(target=call_ratings, args=(1,))
    t1.start()
    t2.start()
    t1.join(timeout=30)
    t2.join(timeout=30)
    assert errors[0] is None, errors[0]
    assert errors[1] is None, errors[1]
    assert results[0] is not None
    assert results[1] is not None
    assert scan_count["n"] <= 2, f"expected at most 2 scans (one per competitor), got {scan_count['n']}"


def test_response_schema_unchanged(biz, comps, client):
    from app.services import competitor_analysis as ca
    ca._rated.clear()
    with patch("app.competitors.intel.scan_site", side_effect=_stub_scan):
        resp = client.get(f"/api/v1/businesses/{biz}/competitor-table?place=India")
    assert resp.status_code == 200
    data = resp.json()
    assert "rows" in data
    assert "rating" in data
