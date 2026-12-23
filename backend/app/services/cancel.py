"""A way for a long job (a crawl, a page scan) to notice that a person pressed Stop. The SEO autopilot sets a check for the thread that runs a step; the job calls check()
between its units of work, and the check raises the autopilot's StopRun there. Outside an autopilot run nothing is set and check() does nothing."""
import threading
from collections.abc import Callable

_local = threading.local()


def set_check(fn: Callable[[], None] | None) -> None:
    _local.fn = fn


def check() -> None:
    fn = getattr(_local, "fn", None)
    if fn:
        fn()
