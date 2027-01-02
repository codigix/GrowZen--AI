"""Benchmark: old prune (ORM loops) vs new prune (SQL window function).

Run from backend/: python -m pytest tests/bench_prune.py -xvs
This is a pytest test so it uses the test DB (in-memory SQLite), not production.
"""
import gc
import time
import tracemalloc

import pytest
from datetime import datetime, timedelta, timezone
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Audit, Business
from app.services import jobs

N_BIZ = 20
PER_BIZ = 50
KINDS = ["gbp", "technical", "onpage", "rankings", "backlinks"]


def _seed(db):
    ids = []
    for i in range(N_BIZ):
        b = Business(name=f"Bench {i}")
        db.add(b)
        db.commit()
        ids.append(b.id)
    for bid in ids:
        for k in KINDS:
            for j in range(PER_BIZ):
                a = Audit(business_id=bid, kind=k, status="done", score=50,
                          result={"d": "x" * 500})
                db.add(a)
                db.commit()
                a.created_at = datetime.now(timezone.utc) - timedelta(days=400 - j)
                db.commit()
    return db.query(Audit).count()


def _old_prune(db):
    from app.config import get_settings
    cutoff = jobs._now() - timedelta(days=get_settings().audit_retention_days)
    keep, seen = set(), {}
    for a in db.scalars(select(Audit).order_by(Audit.id.desc())):
        k = (a.business_id, a.kind, a.target if a.business_id is None else None)
        seen[k] = seen.get(k, 0) + 1
        if seen[k] <= 5:
            keep.add(a.id)
    n = 0
    for a in db.scalars(select(Audit).where(Audit.created_at < cutoff)):
        if a.id not in keep:
            db.delete(a)
            n += 1
    if n:
        db.commit()
    return n


def test_benchmark_prune(capsys):
    db = SessionLocal()
    total = _seed(db)

    # --- Old ---
    gc.collect()
    tracemalloc.start()
    t0 = time.perf_counter()
    d1 = _old_prune(db)
    t1 = time.perf_counter() - t0
    _, p1 = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    r1 = db.query(Audit).count()

    # reset
    db.query(Audit).delete()
    db.query(Business).delete()
    db.commit()
    jobs._last_prune[0] = None

    # --- New ---
    _seed(db)
    gc.collect()
    tracemalloc.start()
    t0 = time.perf_counter()
    d2 = jobs.prune(db, force=True)
    t2 = time.perf_counter() - t0
    _, p2 = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    r2 = db.query(Audit).count()

    db.close()

    assert d1 == d2, f"Delete count mismatch: old={d1} new={d2}"
    assert r1 == r2, f"Retained count mismatch: old={r1} new={r2}"

    with capsys.disabled():
        print(f"\n{'Metric':<20} {'Old':>12} {'New':>12}")
        print(f"{'Seeded':<20} {total:>12}")
        print(f"{'Time (ms)':<20} {t1*1000:>12.0f} {t2*1000:>12.0f}")
        print(f"{'Peak mem (KB)':<20} {p1/1024:>12.0f} {p2/1024:>12.0f}")
        print(f"{'Rows deleted':<20} {d1:>12} {d2:>12}")
        print(f"{'Rows retained':<20} {r1:>12} {r2:>12}")
