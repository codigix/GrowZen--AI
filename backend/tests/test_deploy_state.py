"""Why applied changes are not live: the site's deploy."""
from types import SimpleNamespace

from app.services import site_changes as sc


class _Db:
    def add(self, x): pass
    def commit(self): pass


class _Dep:
    name = "github"
    def __init__(self, runs, allowed=True):
        self.runs, self.allowed, self.calls = runs, allowed, []
    def deploy_runs(self): return self.runs
    def rerun_failed(self, i):
        self.calls.append(i)
        return self.allowed


def _run(monkeypatch, runs, ap=None, allowed=True):
    dep = _Dep(runs, allowed)
    from app.services import html_deploy as hd
    monkeypatch.setattr(sc, "_integration", lambda db, b: SimpleNamespace())
    monkeypatch.setattr(sc, "_deploy_of", lambda row: {})
    monkeypatch.setattr(hd, "for_site", lambda w, c: dep)
    b = SimpleNamespace(website="https://a.example", seo_autopilot=ap or {})
    return sc.deploy_state(_Db(), b), dep, b


def test_a_failed_deploy_is_found_and_re_run_once(monkeypatch):
    runs = [{"id": 7, "name": "Deploy", "state": "failure", "url": "u", "at": "2026-12-28T10:00:00Z", "sha": "abc"}]
    info, dep, b = _run(monkeypatch, runs)
    assert info["state"] == "failure" and info["rerun"] == "started" and dep.calls == [7] and b.seo_autopilot["deploy"]["run"] == 7
    info2, dep2, _ = _run(monkeypatch, runs, ap=b.seo_autopilot)
    assert info2["rerun"] == "started" and dep2.calls == []  # the same run is never re-run twice


def test_token_without_actions_access_says_so_and_a_green_deploy_is_not_touched(monkeypatch):
    info, dep, _ = _run(monkeypatch, [{"id": 1, "name": "Deploy", "state": "failure", "url": "u", "at": "t", "sha": "x"}], allowed=False)
    assert info["rerun"].startswith("not allowed")
    info, dep, _ = _run(monkeypatch, [{"id": 2, "name": "Deploy", "state": "success", "url": "u", "at": "t", "sha": "x"}])
    assert info["state"] == "success" and dep.calls == []
    assert _run(monkeypatch, [])[0] is None
