"""Review request emails: consent, one reminder, opt-out, no repeats (offline)."""
from datetime import datetime, timedelta, timezone

import pytest

from app.db import SessionLocal
from app.models import Review, ReviewRequest
from app.services import review_requests as rr
from test_autopilot import project  # noqa: F401 - fixture


@pytest.fixture
def mail(monkeypatch):
    out = []
    monkeypatch.setattr(rr, "not_ready", lambda: None)
    monkeypatch.setattr(rr, "send_email", lambda to, subject, body, **kw: out.append((to, subject, body)) or True)
    with SessionLocal() as db:  # the sender reads every project: start with nothing waiting
        db.query(ReviewRequest).delete()
        db.commit()
    return out


def _add(client, bid, *emails, consent=True):
    return client.post(f"/api/v1/businesses/{bid}/review-requests", json={"consent": consent, "people": [{"name": e.split("@")[0].title(), "email": e} for e in emails]})


def _age(days):
    with SessionLocal() as db:
        for r in db.query(ReviewRequest).filter(ReviewRequest.sent_at.is_not(None)):
            r.sent_at = datetime.now(timezone.utc) - timedelta(days=days)
        db.commit()


def _send():
    with SessionLocal() as db:
        return rr.send_due(db)


def test_nothing_is_queued_without_consent(client, project, mail):
    assert _add(client, project, "asha@example.com", consent=False).status_code == 422
    assert _send() == 0 and mail == []


def test_one_request_then_one_reminder_and_never_a_third(client, project, mail):
    out = _add(client, project, "asha@example.com", "ASHA@example.com", "not-an-email").json()
    assert out["added"] == 1 and len(out["skipped"]) == 2
    assert _send() == 1 and "/r/" in mail[0][2] and "/public/review/stop/" in mail[0][2]
    assert _send() == 0  # not due again yet
    _age(4)
    assert _send() == 1 and mail[1][1].startswith("Reminder")
    _age(30)
    assert _send() == 0 and len(mail) == 2
    assert _add(client, project, "asha@example.com").json()["added"] == 0  # not asked again within 90 days


def test_no_reminder_when_the_customer_has_reviewed(client, project, mail):
    _add(client, project, "ravi@example.com")
    _send()
    _age(4)
    with SessionLocal() as db:
        db.add(Review(business_id=project, external_id="x1", author="Ravi", rating=2, review_date=datetime.now(timezone.utc).date(), reply_status="none"))
        db.commit()
    assert _send() == 0 and len(mail) == 1


def test_opening_the_stop_link_changes_nothing_but_pressing_it_stops_for_good(client, project, mail):
    _add(client, project, "meera@example.com")
    _send()
    path = mail[0][2].split("To stop these emails: ")[1].strip()
    path = path[path.index("/api/"):]
    assert client.get(path).status_code == 200
    _age(4)
    assert client.post(path).status_code == 200
    assert _send() == 0 and len(mail) == 1
    assert _add(client, project, "meera@example.com").json()["skipped"][0]["why"] == "asked not to be written to"
    assert client.post(path[:-2] + "zz").status_code == 404


def test_nothing_goes_out_when_email_or_the_public_address_is_missing(client, project):
    assert client.get(f"/api/v1/businesses/{project}/review-requests").json()["not_ready"]
    assert _send() == 0
