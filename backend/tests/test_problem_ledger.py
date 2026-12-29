"""The audit, not the fix, decides when a problem is solved."""
from datetime import datetime, timedelta, timezone

from app.services import problem_ledger as pl

NOW = datetime(2026, 12, 29, 12, 0, tzinfo=timezone.utc)
ISS = [{"code": "duplicate_titles", "title": "Same title", "level": "serious", "area": "On-page"}, {"code": "duplicate_titles", "title": "Same title", "level": "serious"}]
AGENT = lambda c: ("agent", "Write a different title")  # noqa: E731
PERSON = lambda c: ("you", "Needs a developer")  # noqa: E731


def test_new_problem_is_queued_and_counted():
    led, forget = pl.step({}, ISS, {}, AGENT, NOW)
    assert led["duplicate_titles"]["state"] == "queued" and led["duplicate_titles"]["count"] == 2 and not forget


def test_a_fresh_fix_waits_and_an_unconfirmed_old_fix_is_run_again_then_handed_to_a_person():
    fresh = {"duplicate_titles": {"at": (NOW - timedelta(hours=2)).isoformat()}}
    led, forget = pl.step({}, ISS, fresh, AGENT, NOW)
    assert led["duplicate_titles"]["state"] == "waiting" and not forget
    old = {"duplicate_titles": {"at": (NOW - timedelta(days=2)).isoformat()}}
    led, forget = pl.step({}, ISS, old, AGENT, NOW)
    assert led["duplicate_titles"]["state"] == "retrying" and forget == {"duplicate_titles"} and led["duplicate_titles"]["tries"] == 1
    for _ in range(3):
        led, forget = pl.step(led, ISS, old, AGENT, NOW)
    assert led["duplicate_titles"]["state"] == "needs_person" and not forget and "deploy" in led["duplicate_titles"]["reason"]


def test_problem_the_audit_stops_finding_is_solved_and_a_return_reopens_it():
    led, _ = pl.step({}, ISS, {}, AGENT, NOW)
    led, _ = pl.step(led, [], {}, AGENT, NOW + timedelta(days=1))
    assert led["duplicate_titles"]["state"] == "solved"
    led, _ = pl.step(led, ISS, {}, AGENT, NOW + timedelta(days=2))
    assert led["duplicate_titles"]["state"] == "queued" and led["duplicate_titles"]["tries"] == 0
    gone, _ = pl.step({"x": {"state": "solved", "solved_at": (NOW - timedelta(days=30)).isoformat()}}, [], {}, AGENT, NOW)
    assert "x" not in gone


def test_no_fixer_means_a_person_and_a_long_open_covered_problem_is_called_stalled():
    led, _ = pl.step({}, ISS, {}, PERSON, NOW)
    assert led["duplicate_titles"]["state"] == "needs_person" and led["duplicate_titles"]["reason"] == "Needs a developer"
    led = {}
    for d in range(3):
        led, _ = pl.step(led, ISS, {}, AGENT, NOW + timedelta(days=d))
    assert led["duplicate_titles"]["state"] == "stalled"


def test_a_fixable_problem_on_an_unconnected_site_asks_for_the_connection():
    led, _ = pl.step({}, ISS, {}, PERSON, NOW, lambda c: True)
    assert led["duplicate_titles"]["state"] == "needs_connection" and "Connect the website" in led["duplicate_titles"]["reason"]
    led, _ = pl.step({}, ISS, {}, PERSON, NOW, lambda c: False)
    assert led["duplicate_titles"]["state"] == "needs_person"


def test_which_problems_need_the_connection():
    from app.services import seo_autopilot as sa
    assert sa.needs_connection("javascript_only", True, False, False) and not sa.needs_connection("javascript_only", True, True, False)
    assert sa.needs_connection("duplicate_titles", False, False, False) and not sa.needs_connection("duplicate_titles", True, False, False)
    assert sa.needs_connection("missing_alt", True, False, False) and not sa.needs_connection("missing_alt", True, False, True)
    assert not sa.needs_connection("lighthouse:cls-culprits-insight-unknown", False, False, False)


def test_server_errors_are_not_the_agents_job():
    from app.services import seo_autopilot as sa
    out = sa.split_server_errors([{"code": "http_error", "title": "/a returns 404"}, {"code": "http_error", "title": "/b returns 503"}, {"code": "noindex", "title": "x"}])
    assert [i["code"] for i in out] == ["http_error", sa.SERVER_ERROR, "noindex"]
    assert sa.who_fixes(sa.SERVER_ERROR, True, True, False)[0] == "you"


def test_a_problem_the_agent_left_alone_goes_to_a_person_not_stalled():
    from datetime import datetime, timezone
    from app.services import problem_ledger as pl
    now = datetime(2026, 12, 29, tzinfo=timezone.utc)
    issues = [{"code": "no_viewport", "level": "critical", "title": "x"}]
    led = {"no_viewport": {"first_seen": "2026-12-20T00:00:00+00:00", "days": ["2026-12-25", "2026-12-26", "2026-12-27"], "tries": 0}}
    route = lambda c: ("agent", "Add the mobile viewport tag")  # noqa: E731
    out, _ = pl.step(led, issues, {}, route, now)
    assert out["no_viewport"]["state"] == "stalled"  # the agent never ran on it
    out, _ = pl.step(led, issues, {}, route, now, idle={"no_viewport": {"at": "2026-12-28T10:00:00+00:00"}})
    assert out["no_viewport"]["state"] == "needs_person" and "found nothing it can change" in out["no_viewport"]["reason"]
