"""After Apply the software confirms the live page itself: nobody has to press Verify."""
from types import SimpleNamespace

from app.services import site_changes as sc


def test_follow_up_runs_once_per_business_and_skips_empty(monkeypatch):
    started = []
    import threading
    monkeypatch.setattr(threading.Thread, "start", lambda self: started.append(self.name))
    sc._following.discard(991)
    sc.follow_up(991, [])
    assert started == []
    sc.follow_up(991, [1, 2])
    sc.follow_up(991, [3])
    assert started == ["verify-changes-991"]
    sc._following.discard(991)


def test_verify_waiting_counts_the_ones_still_not_live(monkeypatch):
    rows = [SimpleNamespace(id=1), SimpleNamespace(id=2), SimpleNamespace(id=3)]
    db = SimpleNamespace(scalars=lambda q: iter(rows), rollback=lambda: None)
    live = {1: True, 2: False, 3: None}

    def fake_verify(_db, ch):
        if live[ch.id] is None:
            raise RuntimeError("network")
        return live[ch.id]
    monkeypatch.setattr(sc, "verify", fake_verify)
    assert sc.verify_waiting(db, SimpleNamespace(id=5)) == 2
