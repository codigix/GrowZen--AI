"""hub._rows() was changed from a full-ORM join (select(Backlink, BiPage, domain)) to a column-projection
query returning lightweight namedtuples, to cut SQLAlchemy object-hydration cost for businesses with many
backlinks. These tests pin that the new rows carry the exact same data as a full-ORM query would, in every
shape downstream code depends on (zero rows, a few rows, hundreds/thousands, lost links, duplicate links,
missing optional fields, different statuses), and that hub.links()/hub.counts() keep producing identical
output. No additional SQL queries should be introduced."""
from datetime import timedelta

import pytest
from sqlalchemy import event, select

from app.backlinks import hub
from app.backlinks.models import Backlink, BiDomain, BiPage
from app.backlinks.repository import LinkRecord, upsert_imported_link
from app.db import utcnow
from app.models import Business
from test_backlinks import db  # noqa: F401  (shared fixture: wipes backlink tables before/after)


def _biz(db, name="Acme"):
    b = Business(name=name)
    db.add(b)
    db.commit()
    return b


def _link(db, source, target="https://client.com/", **kw):
    bl, _ = upsert_imported_link(db, LinkRecord(source, target, kw.pop("anchor_text", "Client"), kw.pop("rel_attributes", []), **kw), "manual_import")
    db.commit()
    return bl


def _reference_rows(db, domain):
    """The pre-optimization query: full ORM entities. Used only as the correctness oracle in these tests."""
    from sqlalchemy.orm import aliased
    SD, TD = aliased(BiDomain), aliased(BiDomain)
    q = (select(Backlink, BiPage, SD.registrable_domain).join(BiPage, BiPage.id == Backlink.source_page_id).join(SD, SD.id == Backlink.source_domain_id)
         .join(TD, TD.id == Backlink.target_domain_id).where(TD.registrable_domain == domain))
    rows = db.execute(q.order_by(Backlink.last_seen_at.desc().nullslast(), Backlink.id.desc()).limit(hub.MAX_LINKS)).all()
    from app.backlinks.urls import is_noise_page
    return [r for r in rows if not is_noise_page(r[1].normalized_url)]


FIELDS_BL = ("id", "rel_attributes", "anchor_text", "target_url", "placement", "current_status", "verification_status", "first_seen_at", "last_seen_at", "last_verified_at")
FIELDS_PAGE = ("id", "normalized_url", "title")


_DATETIME_FIELDS = {"first_seen_at", "last_seen_at", "last_verified_at"}


def _assert_matches_reference(db, domain):
    """Compares through hub._aware(), exactly as every real caller does before using a timestamp: on
    SQLite (tests only) a freshly-deserialized row loses tzinfo while an ORM entity already in the
    session's identity map keeps the original Python value, so a bare == would fail on a test-only
    artifact the application already normalizes away. On Postgres (prod) both paths are tz-aware."""
    ref = _reference_rows(db, domain)
    got = hub._rows(db, domain)
    assert len(got) == len(ref)
    for (bl2, page2, dom2), (bl1, page1, dom1) in zip(got, ref):
        assert dom2 == dom1
        for f in FIELDS_BL:
            v2, v1 = getattr(bl2, f), getattr(bl1, f)
            if f in _DATETIME_FIELDS:
                v2, v1 = hub._aware(v2), hub._aware(v1)
            assert v2 == v1, f"backlink.{f} differs"
        for f in FIELDS_PAGE:
            assert getattr(page2, f) == getattr(page1, f), f"page.{f} differs"


def test_zero_backlinks_returns_empty_list(db):
    assert hub._rows(db, "nowhere.example.com") == []


def test_a_small_number_of_backlinks_matches_the_full_orm_query(db):
    _link(db, "https://blog.example.org/a", anchor_text="hi", rel_attributes=["nofollow"], placement="main")
    _link(db, "https://blog.example.org/b", anchor_text=None, rel_attributes=[], placement=None)
    _assert_matches_reference(db, "client.com")


def test_hundreds_of_backlinks_match_the_full_orm_query(db):
    for i in range(250):
        _link(db, f"https://site{i}.example.org/post")
    _assert_matches_reference(db, "client.com")


def test_thousands_of_backlinks_match_the_full_orm_query(db):
    for i in range(1500):
        _link(db, f"https://site{i}.example.org/post")
    _assert_matches_reference(db, "client.com")
    assert len(hub._rows(db, "client.com")) == 1500


def test_lost_backlinks_keep_their_fields(db):
    bl = _link(db, "https://blog.example.org/gone")
    bl.current_status = "LOST_CONFIRMED"
    db.commit()
    _assert_matches_reference(db, "client.com")
    got = hub._rows(db, "client.com")
    assert got[0][0].current_status == "LOST_CONFIRMED"


def test_duplicate_links_from_the_same_page_are_all_returned_not_collapsed(db):
    """_rows() itself does not dedupe (that is _dedupe()'s job downstream): two instances of a link
    on the same page must both come back."""
    _link(db, "https://blog.example.org/post", instance=0)
    _link(db, "https://blog.example.org/post", instance=1)
    got = hub._rows(db, "client.com")
    assert len(got) == 2
    _assert_matches_reference(db, "client.com")


def test_missing_domain_information_is_handled(db):
    """A target with no registrable domain match returns nothing for that domain; an unrelated domain
    does not leak in."""
    _link(db, "https://blog.example.org/post", target="https://other.com/")
    assert hub._rows(db, "client.com") == []
    assert len(hub._rows(db, "other.com")) == 1


def test_missing_optional_fields_are_none_not_errors(db):
    bl = _link(db, "https://blog.example.org/bare", anchor_text=None, rel_attributes=[], placement=None)
    bl.last_verified_at = None
    db.commit()
    got = hub._rows(db, "client.com")
    assert len(got) == 1
    row_bl, row_page, dom = got[0]
    assert row_bl.anchor_text is None and row_bl.placement is None and row_bl.last_verified_at is None
    assert row_page.title is None
    _assert_matches_reference(db, "client.com")


def test_different_statuses_are_filtered_by_the_states_argument(db):
    a = _link(db, "https://blog.example.org/a")
    b = _link(db, "https://blog.example.org/b")
    a.current_status, b.current_status = "LIVE", "BROKEN_TARGET"
    db.commit()
    assert [r[0].current_status for r in hub._rows(db, "client.com", {"BROKEN_TARGET"})] == ["BROKEN_TARGET"]
    assert {r[0].current_status for r in hub._rows(db, "client.com")} == {"LIVE", "BROKEN_TARGET"}


def test_rows_still_ordered_by_last_seen_then_id_descending(db):
    now = utcnow()
    bl1 = _link(db, "https://blog.example.org/old")
    bl1.last_seen_at = now - timedelta(days=5)
    bl2 = _link(db, "https://blog.example.org/new")
    bl2.last_seen_at = now
    db.commit()
    got = hub._rows(db, "client.com")
    assert [r[0].id for r in got] == [bl2.id, bl1.id]


def test_rows_uses_a_constant_number_of_sql_statements_regardless_of_row_count(db):
    for i in range(300):
        _link(db, f"https://site{i}.example.org/post")
    statements = []

    def _on(*a):
        statements.append(1)

    event.listen(db.bind, "before_cursor_execute", _on)
    try:
        got = hub._rows(db, "client.com")
    finally:
        event.remove(db.bind, "before_cursor_execute", _on)
    assert len(got) == 300
    assert len(statements) == 1  # one SELECT, no per-row lazy loads


def test_links_and_counts_outputs_are_unchanged_end_to_end(db):
    """hub.links()/hub.counts() build on _rows(): their output shape and figures must be identical
    to before this change (same fields, same counts, same ordering)."""
    b = _biz(db)
    from app.backlinks.models import BiTrackedTarget
    db.add(BiTrackedTarget(business_id=b.id, domain="client.com"))
    db.commit()
    _link(db, "https://blog.example.org/a", anchor_text="Acme reviews", rel_attributes=[])
    bl2 = _link(db, "https://blog.example.org/b", anchor_text=None, rel_attributes=["nofollow"])
    bl2.current_status = "LOST_CONFIRMED"
    db.commit()

    data = hub.links(db, b, status="all", limit=hub.MAX_LINKS)
    assert data["state"] == "ok" and data["domain"] == "client.com"
    assert data["total"] == 2 and data["live_total"] == 1
    live_row = next(x for x in data["links"] if x["is_live"])
    assert live_row["anchor"] == "Acme reviews" and live_row["follow"] == "dofollow"
    lost_row = next(x for x in data["links"] if not x["is_live"])
    assert lost_row["follow"] == "nofollow" and lost_row["status"] == "LOST_CONFIRMED"

    hub._counted.clear()
    counts = hub.counts(db, b)
    assert counts == {"backlinks": 1, "referring_domains": 1, "lost": 1, "crawler_verified": 0}
