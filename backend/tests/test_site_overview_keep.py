from app.services import site_overview as so

OLD = {"at": "2026-12-20T10:00:00+00:00", "host": "x.test", "score": 70, "pages_read": 40, "setup": {"https": True},
       "areas": {"onpage": {"score": 70, "critical": 2}, "technical": {"score": 60, "critical": 1}, "backlinks": {"score": 50, "critical": 0}}}


def test_an_audit_that_read_nothing_keeps_the_last_overview():
    assert so.merge(OLD, {"at": "2026-12-28T10:00:00+00:00", "host": "x.test", "score": None, "areas": {}}) is None


def test_the_first_audit_is_stored_as_it_is():
    new = {"at": "t", "score": 55, "areas": {"onpage": {"score": 55}}}
    assert so.merge(None, new) == new


def test_a_partial_audit_replaces_what_it_measured_and_keeps_the_rest():
    new = {"at": "2026-12-28T10:00:00+00:00", "host": "x.test", "score": 64, "areas": {"technical": {"score": 80, "critical": 0}}}
    out = so.merge(OLD, new)
    assert out["at"] == new["at"] and out["score"] == 64
    assert out["areas"]["technical"] == {"score": 80, "critical": 0}  # replaced
    assert out["areas"]["onpage"] == OLD["areas"]["onpage"] and out["areas"]["backlinks"] == OLD["areas"]["backlinks"]  # kept from the last audit
    assert out["pages_read"] == 40 and out["setup"] == {"https": True}  # not measured this time: kept
    assert set(out) == set(OLD)  # one overview, no history inside it
