from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

from app.services import google_rank, gsc


def _sc(calls, conn_id=1):
    return SimpleNamespace(client=SimpleNamespace(conn=SimpleNamespace(id=conn_id)), host="a.example", query=lambda site, body: calls.append(body) or [len(calls)])


def test_rows_are_read_once_per_key_and_again_when_old(monkeypatch):
    google_rank._rows_cache.clear()
    calls: list = []
    with ThreadPoolExecutor(5) as pool:
        got = list(pool.map(lambda _: google_rank._cached_rows(_sc(calls), "s", {"c": "ind"}), range(5)))
    assert got == [[1]] * 5 and len(calls) == 1
    google_rank._cached_rows(_sc(calls), "s", {"c": "usa"})
    google_rank._cached_rows(_sc(calls, 2), "s", {"c": "ind"})
    assert len(calls) == 3  # another country or another account never shares rows
    monkeypatch.setattr(gsc, "CACHE_SECONDS", 0)
    google_rank._cached_rows(_sc(calls), "s", {"c": "ind"})
    assert len(calls) == 4
