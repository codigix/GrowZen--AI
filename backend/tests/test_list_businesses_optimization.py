"""Verifies the GET /api/v1/businesses optimization (one joined query instead of three) returns exactly
what the old three-query implementation returned, for the edge cases that implementation had to get right.
Runs only against the disposable SQLite test database conftest.py sets up (never the shared Postgres)."""
from datetime import datetime, timedelta, timezone

from sqlalchemy import event, func, select

from app.auth import User
from app.db import SessionLocal, engine
from app.deps import only_mine
from app.models import AgentTask, Business, Schedule
from app.routers.businesses import list_businesses
from app.serialize import row
from app.services import project_services


def _old_list_businesses(db, user):
    """The exact pre-optimization implementation (three round trips), kept here only as a reference to diff against."""
    pending = dict(db.execute(select(AgentTask.business_id, func.count(AgentTask.id)).where(AgentTask.status == "pending").group_by(AgentTask.business_id)).all())
    nxt = dict(db.execute(select(Schedule.business_id, func.min(Schedule.next_run_at)).where(Schedule.every != "off").group_by(Schedule.business_id)).all())
    out = []
    for b in db.scalars(only_mine(select(Business), user).order_by(Business.name)):
        r = row(b, exclude={"business_brief", "seo_autopilot", "autopilot", "gmb_fix_state", "google_watch"})
        r["gbp_status"] = {k: v for k, v in (r.get("gbp_status") or {}).items() if k != "live"}
        n = nxt.get(b.id)
        out.append(r | {"pending_tasks": pending.get(b.id, 0), "next_run_at": n.isoformat() if n else None, "services_on": project_services.enabled(b)})
    return out


def _make_business(db, name, owner_id):
    b = Business(name=name, owner_id=owner_id, source="manual")
    db.add(b)
    db.commit()
    db.refresh(b)
    # SQLite reuses a deleted row's rowid: another test's AgentTask/Schedule rows, orphaned because SQLite does not
    # enforce ON DELETE CASCADE, can otherwise still be attached to this "fresh" id. Start every test from a clean slate.
    db.query(AgentTask).filter(AgentTask.business_id == b.id).delete()
    db.query(Schedule).filter(Schedule.business_id == b.id).delete()
    db.commit()
    return b


def _count_queries(fn):
    counted = [0]

    def _hook(conn, cursor, statement, parameters, context, executemany):
        counted[0] += 1
    event.listen(engine, "before_cursor_execute", _hook)
    try:
        result = fn()
    finally:
        event.remove(engine, "before_cursor_execute", _hook)
    return result, counted[0]


def test_business_with_zero_pending_tasks():
    db = SessionLocal()
    try:
        b = _make_business(db, "No Pending Co", "owner-a")
        db.add(Schedule(business_id=b.id, job="rank_scan", every="weekly", next_run_at=datetime.now(timezone.utc)))
        db.commit()
        user = User(id="owner-a", name="A", source="seo")
        old = _old_list_businesses(db, user)
        new = list_businesses(db, user)
        assert old == new
        assert new[0]["pending_tasks"] == 0
    finally:
        db.query(AgentTask).delete()
        db.query(Schedule).delete()
        db.query(Business).delete()
        db.commit()
        db.close()


def test_business_without_scheduled_runs():
    db = SessionLocal()
    try:
        b = _make_business(db, "No Schedule Co", "owner-b")
        db.add(AgentTask(business_id=b.id, agent="planner", kind="profile_edit", title="x", status="pending"))
        db.add(Schedule(business_id=b.id, job="rank_scan", every="off", next_run_at=None))  # "off" must not count
        db.commit()
        user = User(id="owner-b", name="B", source="seo")
        old = _old_list_businesses(db, user)
        new = list_businesses(db, user)
        assert old == new
        assert new[0]["next_run_at"] is None and new[0]["pending_tasks"] == 1
    finally:
        db.query(AgentTask).delete()
        db.query(Schedule).delete()
        db.query(Business).delete()
        db.commit()
        db.close()


def test_business_with_both_values_missing():
    db = SessionLocal()
    try:
        _make_business(db, "Bare Co", "owner-c")
        user = User(id="owner-c", name="C", source="seo")
        old = _old_list_businesses(db, user)
        new = list_businesses(db, user)
        assert old == new
        assert new[0]["pending_tasks"] == 0 and new[0]["next_run_at"] is None
    finally:
        db.query(AgentTask).delete()
        db.query(Schedule).delete()
        db.query(Business).delete()
        db.commit()
        db.close()


def test_multiple_businesses_different_owners_only_see_their_own():
    db = SessionLocal()
    try:
        _make_business(db, "Mine 1", "owner-d")
        _make_business(db, "Mine 2", "owner-d")
        _make_business(db, "Someone Else's", "owner-e")
        user = User(id="owner-d", name="D", source="seo")
        old = _old_list_businesses(db, user)
        new = list_businesses(db, user)
        assert old == new
        assert {r["name"] for r in new} == {"Mine 1", "Mine 2"}
    finally:
        db.query(AgentTask).delete()
        db.query(Schedule).delete()
        db.query(Business).delete()
        db.commit()
        db.close()


def test_empty_business_list():
    db = SessionLocal()
    try:
        user = User(id="owner-nobody", name="Nobody", source="seo")
        old = _old_list_businesses(db, user)
        new = list_businesses(db, user)
        assert old == new == []
    finally:
        db.close()


def test_multiple_schedules_for_one_business_picks_the_earliest():
    db = SessionLocal()
    try:
        b = _make_business(db, "Many Schedules Co", "owner-f")
        now = datetime.now(timezone.utc)
        db.add(Schedule(business_id=b.id, job="rank_scan", every="weekly", next_run_at=now + timedelta(days=5)))
        db.add(Schedule(business_id=b.id, job="full_audit", every="monthly", next_run_at=now + timedelta(days=1)))  # earliest: this one should win
        db.add(Schedule(business_id=b.id, job="report", every="off", next_run_at=now - timedelta(days=99)))  # off: excluded even though it is earliest of all
        db.commit()
        user = User(id="owner-f", name="F", source="seo")
        old = _old_list_businesses(db, user)
        new = list_businesses(db, user)
        assert old == new
        assert new[0]["next_run_at"].startswith((now + timedelta(days=1)).isoformat()[:19])  # SQLite drops tzinfo on round-trip; old and new agreeing is the real assertion above
    finally:
        db.query(Schedule).delete()
        db.query(Business).delete()
        db.commit()
        db.close()


def test_the_optimized_route_runs_exactly_one_sql_statement():
    db = SessionLocal()
    try:
        b = _make_business(db, "Query Count Co", "owner-g")
        db.add(AgentTask(business_id=b.id, agent="planner", kind="profile_edit", title="x", status="pending"))
        db.add(Schedule(business_id=b.id, job="rank_scan", every="weekly", next_run_at=datetime.now(timezone.utc)))
        db.commit()
        user = User(id="owner-g", name="G", source="seo")
        _, n = _count_queries(lambda: list_businesses(db, user))
        assert n == 1, f"expected exactly 1 SQL statement, saw {n}"
    finally:
        db.query(AgentTask).delete()
        db.query(Schedule).delete()
        db.query(Business).delete()
        db.commit()
        db.close()
