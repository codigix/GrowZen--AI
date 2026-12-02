"""Independent database reads run side by side. The database is reached over a network link, so every query costs a round trip (tens of milliseconds): a page that reads 30 things one after
another waits for 30 round trips, one that reads them together waits for about four. Each read gets a session of its own (a session is not for use from two threads).

    rows, total = parallel_db.read([(select(...), "rows"), (select(func.count()...), "scalar")])

Kinds: rows (every row), scalars (the first column of every row, or the objects of a query on a model), scalar (the first value), one (exactly one row), call (a function that takes the session)."""
from __future__ import annotations

import contextvars
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable

from ..db import SessionLocal

WORKERS = 8  # at most the pool's resting size (10): a connection beyond it is closed after use and has to be opened again, which costs far more than it saves


def _run(job: tuple[Any, str]) -> Any:
    stmt, kind = job
    with SessionLocal() as db:
        if kind == "call":
            return stmt(db)
        res = db.execute(stmt)
        if kind == "rows":
            return res.all()
        if kind == "scalars":
            return res.scalars().all()
        if kind == "scalar":
            return res.scalar()
        if kind == "one":
            return res.one()
        raise ValueError(kind)


def read(jobs: list[tuple[Any, str]]) -> list[Any]:
    """The answers, in the order of `jobs`. An error in any read is raised here, as it would have been when reading in turn."""
    if len(jobs) <= 1:
        return [_run(j) for j in jobs]
    with ThreadPoolExecutor(max_workers=min(WORKERS, len(jobs))) as pool:
        futures = [pool.submit(contextvars.copy_context().run, _run, j) for j in jobs]
        return [f.result() for f in futures]


def call(fn: Callable[[Any], Any]) -> tuple[Callable, str]:
    return (fn, "call")
