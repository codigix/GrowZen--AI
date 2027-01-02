"""Regression tests for the audit pruning optimisation (SQL window function)."""
from datetime import datetime, timedelta, timezone

from app.db import SessionLocal
from app.models import Audit, Business
from app.services import jobs


def _make(db, business_id, kind, *, days_ago=0, target=None):
    a = Audit(business_id=business_id, kind=kind, status="done", score=50, target=target)
    db.add(a)
    db.commit()
    a.created_at = datetime.now(timezone.utc) - timedelta(days=days_ago)
    db.commit()
    return a


def _biz(db, name="Test Co"):
    b = Business(name=name)
    db.add(b)
    db.commit()
    return b


def _alive(db, audit_id):
    return db.get(Audit, audit_id) is not None


def test_more_than_five_same_group():
    db = SessionLocal()
    biz = _biz(db)
    audits = [_make(db, biz.id, "gbp", days_ago=400 - i) for i in range(8)]
    assert jobs.prune(db, force=True) == 3
    for a in audits[:3]:
        assert not _alive(db, a.id)
    for a in audits[3:]:
        assert _alive(db, a.id)
    db.close()


def test_fewer_than_five_all_kept():
    db = SessionLocal()
    biz = _biz(db)
    audits = [_make(db, biz.id, "technical", days_ago=300) for _ in range(3)]
    assert jobs.prune(db, force=True) == 0
    for a in audits:
        assert _alive(db, a.id)
    db.close()


def test_exactly_five_all_kept():
    db = SessionLocal()
    biz = _biz(db)
    audits = [_make(db, biz.id, "onpage", days_ago=300) for _ in range(5)]
    assert jobs.prune(db, force=True) == 0
    for a in audits:
        assert _alive(db, a.id)
    db.close()


def test_multiple_businesses_and_kinds():
    db = SessionLocal()
    b1 = _biz(db, "Biz A")
    b2 = _biz(db, "Biz B")
    a1 = [_make(db, b1.id, "gbp", days_ago=400 - i) for i in range(7)]
    a2 = [_make(db, b2.id, "technical", days_ago=400 - i) for i in range(6)]
    a3 = [_make(db, b1.id, "technical", days_ago=400 - i) for i in range(3)]
    deleted = jobs.prune(db, force=True)
    assert deleted == (7 - 5) + (6 - 5)  # 2 + 1 = 3
    for a in a1[:2]:
        assert not _alive(db, a.id)
    for a in a1[2:]:
        assert _alive(db, a.id)
    for a in a2[:1]:
        assert not _alive(db, a.id)
    for a in a2[1:]:
        assert _alive(db, a.id)
    for a in a3:
        assert _alive(db, a.id)
    db.close()


def test_recent_audits_not_deleted():
    db = SessionLocal()
    biz = _biz(db)
    old = [_make(db, biz.id, "gbp", days_ago=400 - i) for i in range(8)]
    recent = [_make(db, biz.id, "gbp", days_ago=10 - i) for i in range(3)]
    deleted = jobs.prune(db, force=True)
    for a in recent:
        assert _alive(db, a.id)
    assert deleted == 6  # 11 total, top 5 kept (3 recent + 2 newest old), 6 old ones past cutoff deleted
    db.close()


def test_within_retention_not_deleted_even_if_many():
    """Audits within the retention window are never deleted, regardless of count."""
    db = SessionLocal()
    biz = _biz(db)
    from app.config import get_settings
    safe_days = get_settings().audit_retention_days - 10
    audits = [_make(db, biz.id, "gbp", days_ago=safe_days) for _ in range(10)]
    assert jobs.prune(db, force=True) == 0
    for a in audits:
        assert _alive(db, a.id)
    db.close()


def test_no_business_id_groups_by_target():
    """When business_id is None, target becomes part of the grouping key."""
    db = SessionLocal()
    url_a = [_make(db, None, "website", days_ago=400 - i, target="https://a.com") for i in range(7)]
    url_b = [_make(db, None, "website", days_ago=400 - i, target="https://b.com") for i in range(6)]
    deleted = jobs.prune(db, force=True)
    assert deleted == (7 - 5) + (6 - 5)  # each target group keeps its own 5
    for a in url_a[:2]:
        assert not _alive(db, a.id)
    for a in url_a[2:]:
        assert _alive(db, a.id)
    for a in url_b[:1]:
        assert not _alive(db, a.id)
    for a in url_b[1:]:
        assert _alive(db, a.id)
    db.close()


def test_empty_table():
    db = SessionLocal()
    assert jobs.prune(db, force=True) == 0
    db.close()
