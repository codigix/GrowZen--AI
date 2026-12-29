"""The owner is asked to connect the website in the bell and by email, not only on the autopilot page."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from app.services import connect_alert as ca


class _Db:
    def __init__(self, last=None):
        self.added, self.last = [], last

    def scalar(self, q):
        return self.last

    def add(self, x):
        self.added.append(x)

    def commit(self):
        pass


B = SimpleNamespace(id=1, name="Acme", owner_id="5")


def test_one_alert_per_week_and_none_without_waiting_problems(monkeypatch):
    monkeypatch.setattr(ca, "get_settings", lambda: SimpleNamespace(smtp_host=None, smtp_from=None, frontend_url="http://x"))
    db = _Db()
    assert ca.ask(db, B, 0) is False and not db.added
    assert ca.ask(db, B, 3) is True and db.added[0].kind == "connect_site" and db.added[0].link == "/project-settings?connect=1" and "3 SEO problems" in db.added[0].title
    recent = SimpleNamespace(created_at=datetime.now(timezone.utc) - timedelta(days=2))
    assert ca.ask(_Db(recent), B, 3) is False
    old = SimpleNamespace(created_at=datetime.now(timezone.utc) - timedelta(days=9))
    assert ca.ask(_Db(old), B, 1) is True


def test_the_email_goes_to_the_project_contact_when_mail_is_set_up(monkeypatch):
    sent = []
    monkeypatch.setattr(ca, "get_settings", lambda: SimpleNamespace(smtp_host="h", smtp_from="f", frontend_url="http://x/"))
    from app.services import notify
    monkeypatch.setattr(notify, "_recipient", lambda db, b: "owner@example.com")
    monkeypatch.setattr(notify, "send_email", lambda to, subject, body, **k: sent.append((to, subject, body)) or True)
    db = _Db()
    ca.ask(db, B, 1)
    assert sent and sent[0][0] == "owner@example.com" and "http://x/project-settings?connect=1" in sent[0][2] and db.added[0].emailed is True
