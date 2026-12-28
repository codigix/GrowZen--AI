"""Several page changes written to one GitHub repository at once take turns, and a branch that moved under a write is retried."""
import threading
import time

from app.services import html_deploy as hd


def _dep():
    return hd.GitHub({"repo": "acme/site", "token": "x"})


def test_writes_to_one_repository_never_overlap(monkeypatch):
    live, peak = [0], [0]

    def once(self, files, message, branch=None):
        live[0] += 1
        peak[0] = max(peak[0], live[0])
        time.sleep(0.05)
        live[0] -= 1
        return "ok"

    monkeypatch.setattr(hd.GitHub, "_write_once", once)
    ts = [threading.Thread(target=lambda: _dep().write({"a": b"1"}, "m")) for _ in range(4)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert peak[0] == 1


def test_a_branch_that_moved_is_tried_again(monkeypatch):
    calls = [0]

    def once(self, files, message, branch=None):
        calls[0] += 1
        if calls[0] < 3:
            raise RuntimeError('Move the branch: 422 {"message":"Update is not a fast forward"}')
        return "ok"

    monkeypatch.setattr(hd.GitHub, "_write_once", once)
    monkeypatch.setattr(hd.time, "sleep", lambda s: None)
    assert _dep().write({"a": b"1"}, "m") == "ok" and calls[0] == 3
