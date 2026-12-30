"""One run, one push.

A SEO autopilot run finds problems and writes fixes in many steps (head tags, code fixes, page text, AI answers, schema, page-2 pushes). Each of those used to be its own commit on
the site's repository, and every commit starts a build on the host: several builds started within minutes of each other, and some of them failed or were cancelled.

While a run is open for a site that deploys from Git, every write goes into a buffer instead. Reads see the buffered files first, so a later step builds on an earlier step's edit.
When the run ends (finished, failed or stopped) everything is committed once, so the host builds once and the live site changes once.

Writes meant for a review branch (the "ask" mode pull requests) are not buffered: they never reach the live site and build nothing on it.
"""
import logging
import threading
from datetime import datetime, timezone
from typing import Any

logger = logging.getLogger(__name__)

_LOCK = threading.Lock()
_OPEN: dict[str, "_State"] = {}  # site host -> what the open run has written so far
GIT = ("github", "gitlab")  # the hosts that rebuild the site after every commit


class _State:
    def __init__(self) -> None:
        self.files: dict[str, bytes] = {}
        self.messages: list[str] = []
        self.inner: Any = None
        self.started = datetime.now(timezone.utc)


class Buffered:
    """Stands in for the real deployer while a run is open."""

    def __init__(self, inner: Any, state: _State):
        self._inner, self._state = inner, state
        state.inner = inner

    def __getattr__(self, name: str) -> Any:
        return getattr(self._inner, name)

    @staticmethod
    def _k(path: str) -> str:
        return path.lstrip("/")

    def read(self, path: str) -> bytes | None:
        hit = self._state.files.get(self._k(path))
        return hit if hit is not None else self._inner.read(path)

    def list_paths(self) -> list[str] | None:
        real = self._inner.list_paths()
        if real is None:
            return None
        return sorted(set(real) | set(self._state.files))

    def write(self, files: dict[str, bytes], message: str, branch: str | None = None) -> str:
        if branch:  # a review branch: goes straight out, it builds nothing on the live site
            return self._inner.write(files, message, branch=branch)
        with _LOCK:
            for p, data in files.items():
                self._state.files[self._k(p)] = data if isinstance(data, bytes) else str(data).encode("utf-8")
            if message and message not in self._state.messages:
                self._state.messages.append(message)
        return "Queued for this run's single commit: it goes to the site once, when the run ends."


def _host(url: str | None) -> str:
    from ..services import html_deploy
    return html_deploy._host(url)


def begin(website: str | None) -> str | None:
    """Open a run for this site. Returns the key to hand back to finish()."""
    host = _host(website) if website else ""
    if not host:
        return None
    with _LOCK:
        _OPEN.setdefault(host, _State())
    return host


def wrap(deployer: Any, website_url: str | None) -> Any:
    """Called by html_deploy.for_site: the deployer of a Git site becomes the buffering one while a run is open."""
    if getattr(deployer, "name", "") not in GIT:
        return deployer
    state = _OPEN.get(_host(website_url))
    return Buffered(deployer, state) if state is not None else deployer


def pending(website: str | None) -> int:
    st = _OPEN.get(_host(website)) if website else None
    return len(st.files) if st else 0


def finish(db: Any, b: Any, host: str | None) -> dict[str, Any] | None:
    """Close the run: one commit with everything it wrote. On failure the changes this run marked as applied are marked failed with the reason, so nothing claims to be live that is not."""
    if not host:
        return None
    with _LOCK:
        st = _OPEN.pop(host, None)
    if st is None or not st.files:
        return None
    n = len(st.messages)
    subject = f"SEO autopilot: {n} change{'s' if n != 1 else ''} in one run"
    body = "\n".join(f"- {m}" for m in st.messages[:40]) + (f"\n- and {n - 40} more" if n > 40 else "")
    out: dict[str, Any] = {"at": datetime.now(timezone.utc).isoformat(), "files": len(st.files), "changes": n}
    try:
        out["result"] = st.inner.write(st.files, f"{subject}\n\n{body}")
        logger.info("seo autopilot pushed %s files for %s in one commit", len(st.files), host)
    except Exception as exc:  # noqa: BLE001
        out["error"] = str(exc)[:300]
        logger.exception("seo autopilot: the one commit for %s failed", host)
        try:
            from sqlalchemy import select

            from ..models import SiteChange
            db.rollback()
            for ch in db.scalars(select(SiteChange).where(SiteChange.business_id == b.id, SiteChange.status.in_(("applied", "verified")), SiteChange.applied_at >= st.started)):
                ch.status, ch.note = "failed", f"The one push for this run failed, so this is not on the site: {out['error'][:160]}"
            db.commit()
        except Exception:  # noqa: BLE001
            db.rollback()
    try:
        b.seo_autopilot = {**(b.seo_autopilot or {}), "last_push": out}
        db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()
    return out
