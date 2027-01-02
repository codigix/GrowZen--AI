"""Regression tests for GET /businesses/{id}/backlink-check (list_checks).

Verifies that the two-phase parallel optimisation (Fix #4) produces
identical results to the sequential path and preserves the API contract.
"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://bevisiby_user:oMx5BKZD3Y9GtJzuwyvX@127.0.0.1:5433/bevisiby_seo_local")

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

engine = create_engine(os.environ["DATABASE_URL"])
BIZ = 20


def _sequential():
    """Run the old sequential code path."""
    from app.models import BacklinkCheck, Business
    from app.routers.backlink_check import _own_counts, _out, _with_site
    from app.backlinks.urls import is_noise_page, is_referral_only
    with Session(engine) as db:
        b = db.get(Business, BIZ)
        own_all = _own_counts(db, b)
        saved = [_out(r) for r in db.scalars(
            select(BacklinkCheck).where(BacklinkCheck.business_id == b.id)
            .order_by(BacklinkCheck.updated_at.desc(), BacklinkCheck.id.desc()).limit(3000))]
        # _with_site with its own DB session (not parallel)
        from app.backlinks import hub, pitch
        from urllib.parse import urlsplit
        from app.services import backlink_checker as bc
        from app.routers.backlink_check import _crawler_life, _spam_report
        rows = [r for r in saved if not is_noise_page(r.get("source_url")) and not is_referral_only(r.get("source_url"))]
        doms = {pitch._registrable(urlsplit(r.get("source_url") or "").hostname or "") for r in rows}
        sig = hub.crawler_signals(db, [d for d in doms if d])
        ranks = bc.opr_ranks([d for d in doms if d])
        life = _crawler_life(db, rows)
        for r in rows:
            dom = pitch._registrable(urlsplit(r.get("source_url") or "").hostname or "")
            site = sig.get(dom)
            r["site"] = site
            u = r.get("source_url") or ""
            r["crawler"] = life.get(u) or life.get(u.rstrip("/")) or life.get(u.rstrip("/") + "/")
            r["domain_rank"] = (ranks.get(dom) or {}).get("rank")
            r["spam_report"] = _spam_report(r, site)
            r["own_links"] = own_all.get(u) or own_all.get(u.rstrip("/")) or own_all.get(u.rstrip("/") + "/") or 0
    return rows, own_all


def _parallel():
    """Run the new parallel code path (matches list_checks endpoint)."""
    from app.models import BacklinkCheck, Business
    from app.routers.backlink_check import _own_counts, _out, _with_site
    from app.backlinks.urls import is_noise_page, is_referral_only
    from app.services import parallel_db
    with Session(engine) as db:
        b = db.get(Business, BIZ)
        biz_id = b.id
        checks_q = select(BacklinkCheck).where(BacklinkCheck.business_id == biz_id).order_by(BacklinkCheck.updated_at.desc(), BacklinkCheck.id.desc()).limit(3000)
        own_all, checks_raw = parallel_db.read([parallel_db.call(lambda s2: _own_counts(s2, business_id=biz_id)), (checks_q, "scalars")])
        saved = [_out(r) for r in checks_raw]
        rows = [r for r in saved if not is_noise_page(r.get("source_url")) and not is_referral_only(r.get("source_url"))]
        rows = _with_site(db, b=b, own=own_all, rows=rows)
    return rows, own_all


# ---------- tests ----------

def test_row_count():
    rows, _ = _parallel()
    assert len(rows) > 0, "Expected at least one row"

def test_parallel_matches_sequential():
    seq_rows, seq_own = _sequential()
    par_rows, par_own = _parallel()
    assert len(par_rows) == len(seq_rows), f"Row count: {len(par_rows)} vs {len(seq_rows)}"
    assert par_own == seq_own, "own_counts mismatch"
    for i, (p, s) in enumerate(zip(par_rows, seq_rows)):
        for key in set(p.keys()) | set(s.keys()):
            assert p.get(key) == s.get(key), f"Row {i}, key '{key}': {p.get(key)!r} != {s.get(key)!r}"

def test_required_keys():
    rows, _ = _parallel()
    required = {"id", "target", "state", "source_url", "site", "crawler", "domain_rank", "spam_report", "own_links", "lifespan_days", "expired"}
    for i, r in enumerate(rows):
        missing = required - set(r.keys())
        assert not missing, f"Row {i} missing keys: {missing}"

def test_coverage_fields():
    _, own = _parallel()
    assert isinstance(own, dict)
    assert all(isinstance(v, int) for v in own.values())

def test_own_counts_business_id_kwarg():
    from app.routers.backlink_check import _own_counts
    with Session(engine) as db:
        from app.models import Business
        b = db.get(Business, BIZ)
        by_obj = _own_counts(db, b)
        by_id = _own_counts(db, business_id=BIZ)
    assert by_obj == by_id, "business_id kwarg should produce same result"

def test_site_signal_structure():
    rows, _ = _parallel()
    for r in rows:
        site = r.get("site")
        if site is not None:
            assert "links" in site, f"site missing 'links': {site}"
            assert "pages" in site

def test_crawler_structure():
    rows, _ = _parallel()
    for r in rows:
        crawler = r.get("crawler")
        if crawler is not None:
            assert "first_seen" in crawler
            assert "last_seen" in crawler

def test_no_noise_pages_in_output():
    from app.backlinks.urls import is_noise_page, is_referral_only
    rows, _ = _parallel()
    for r in rows:
        url = r.get("source_url", "")
        assert not is_noise_page(url), f"Noise page in output: {url}"
        assert not is_referral_only(url), f"Referral-only in output: {url}"


if __name__ == "__main__":
    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    passed = failed = 0
    for t in tests:
        try:
            t()
            passed += 1
            print(f"  PASS  {t.__name__}")
        except Exception as e:
            failed += 1
            print(f"  FAIL  {t.__name__}: {e}")
    print(f"\n{passed}/{passed+failed} passed")
    sys.exit(1 if failed else 0)
