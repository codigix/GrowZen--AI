"""Database engine and session. PostgreSQL in production; any SQLAlchemy URL works for tests."""
import threading
from collections.abc import AsyncIterator, Iterator
from datetime import datetime, timezone

from sqlalchemy import DateTime, create_engine, event
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker
from sqlalchemy.pool import StaticPool
from sqlalchemy.types import TypeDecorator

from .config import get_settings


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


_settings = get_settings()
# PostgreSQL: give up after 10 s instead of waiting forever (an unreachable host would otherwise
# hang start-up before the server ever listens).
def connect_args(url: str, statement_timeout_seconds: int) -> dict:
    if url.startswith("sqlite"):
        return {"check_same_thread": False}
    # keepalives: a database reached through an SSH tunnel loses its connections whenever the tunnel restarts; without them a request on such a
    # dead connection waits minutes. With them the dead connection is noticed within about a minute and replaced.
    args: dict = {"connect_timeout": 10, "keepalives": 1, "keepalives_idle": 20, "keepalives_interval": 5, "keepalives_count": 3}
    if statement_timeout_seconds and statement_timeout_seconds > 0:
        args["options"] = f"-c statement_timeout={int(statement_timeout_seconds) * 1000}"
    return args


def _reject_non_local_db_outside_production(url: str, environment: str) -> None:
    """Outside production, refuse to start against a database that isn't on this machine — a stray
    DATABASE_URL (e.g. still pointing at a production host/tunnel) must not be used for local dev."""
    if environment == "production" or url.startswith("sqlite"):
        return
    host = make_url(url).host
    if host not in (None, "localhost", "127.0.0.1", "::1"):
        raise RuntimeError(
            f"DATABASE_URL host {host!r} is not localhost but environment={environment!r} (not production). "
            "Refusing to start: point DATABASE_URL at a local database for non-production use."
        )


_reject_non_local_db_outside_production(_settings.database_url, _settings.environment)
_connect_args = connect_args(_settings.database_url, _settings.db_statement_timeout_seconds)
# pool_pre_ping would cost one extra round trip to the database on every request; recycling idle connections after 5 minutes avoids stale ones instead.
_pool = {} if _settings.database_url.startswith("sqlite") else {"pool_recycle": 300, "pool_size": 10, "max_overflow": 20}
engine = create_engine(_settings.database_url, pool_pre_ping=False, connect_args=_connect_args, **_pool)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

# Async engine, for routes migrated one at a time to AsyncSession (see get_async_db below): a separate, smaller pool,
# not yet used by any route. SQLAlchemy's psycopg dialect serves both create_engine and create_async_engine from the
# same postgresql+psycopg:// URL, so no URL change or asyncpg is needed. None for the sqlite test database: sqlite has
# no async driver installed here (would need aiosqlite).
async_engine = (
    create_async_engine(_settings.database_url, pool_size=5, max_overflow=5, pool_timeout=10, pool_pre_ping=True, connect_args=_connect_args)
    if not _settings.database_url.startswith("sqlite")
    else None
)
AsyncSessionLocal = (
    async_sessionmaker(bind=async_engine, class_=AsyncSession, expire_on_commit=False, autoflush=False)
    if async_engine is not None
    else None
)

# Website audits are never written to the database: the `audits` table is bound (in models.py) to this private in-memory SQLite, so every existing query keeps working
# but a result lives only inside this running server and is gone on restart. What is kept for other operations is the small business overview (services/site_overview.py).
_audit_write = threading.Lock()  # one writer at a time
_audit_owner: list[int | None] = [None]  # the thread whose write transaction is open


_audit_stmt = threading.RLock()  # one statement at a time on the shared connection, and its rows are read inside the same lock


class _AuditCursor:
    """sqlite3 shares no cursor state between threads safely when one connection serves them all, so each statement runs and has its rows read under one lock."""

    def __init__(self, raw):
        object.__setattr__(self, "_raw", raw)
        object.__setattr__(self, "_rows", None)

    def __getattr__(self, name):
        return getattr(self._raw, name)

    def __setattr__(self, name, value):
        setattr(self._raw, name, value)

    def _run(self, op, *args):
        with _audit_stmt:
            getattr(self._raw, op)(*args)
            object.__setattr__(self, "_rows", iter(self._raw.fetchall()) if self._raw.description is not None else None)
        return self

    def execute(self, *args):
        return self._run("execute", *args)

    def executemany(self, *args):
        return self._run("executemany", *args)

    def fetchone(self):
        return next(self._rows, None) if self._rows is not None else None

    def fetchall(self):
        return list(self._rows) if self._rows is not None else []

    def fetchmany(self, size=None):
        if self._rows is None:
            return []
        out = []
        for _ in range(size or self._raw.arraysize):
            row = next(self._rows, None)
            if row is None:
                break
            out.append(row)
        return out

    def __iter__(self):
        return iter(self._rows or ())


class _AuditConn:
    """The one SQLite connection shared by every thread. A thread that only reads never starts a transaction (sqlite3 begins one at the first INSERT/UPDATE/DELETE), but its session
    still calls commit/rollback when it ends: those would end ANOTHER thread's unsaved write on this shared connection, so they are ignored unless this thread is the writer
    (or nobody is). The writer's own commit or rollback ends the write and lets the next writer in."""

    def __init__(self, raw):
        object.__setattr__(self, "_raw", raw)

    def __getattr__(self, name):
        return getattr(self._raw, name)

    def __setattr__(self, name, value):
        setattr(self._raw, name, value)

    def cursor(self, *args):
        return _AuditCursor(self._raw.cursor(*args))

    def _end(self, op):
        me = threading.get_ident()
        if _audit_owner[0] not in (None, me):
            return
        try:
            with _audit_stmt:
                getattr(self._raw, op)()
        finally:
            if _audit_owner[0] == me:
                _audit_owner[0] = None
                _audit_write.release()

    def commit(self):
        self._end("commit")

    def rollback(self):
        self._end("rollback")


def _audit_connect():
    import sqlite3
    return _AuditConn(sqlite3.connect(":memory:", check_same_thread=False))


audit_engine = create_engine("sqlite://", creator=_audit_connect, poolclass=StaticPool, pool_reset_on_return=None)


@event.listens_for(audit_engine, "before_cursor_execute")
def _audit_before(conn, cursor, statement, parameters, context, executemany):
    me = threading.get_ident()
    if _audit_owner[0] != me and statement.lstrip()[:6].upper() in ("INSERT", "UPDATE", "DELETE", "REPLAC"):
        _audit_write.acquire()
        _audit_owner[0] = me


class UTCDateTime(TypeDecorator):
    """A timezone-aware DateTime that also comes back aware from SQLite, which drops the zone."""
    impl = DateTime(timezone=True)
    cache_ok = True

    def process_result_value(self, value, dialect):
        return value.replace(tzinfo=timezone.utc) if value is not None and value.tzinfo is None else value


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


async def get_async_db() -> AsyncIterator[AsyncSession]:
    """Not wired into any route yet; a route opts in by depending on this instead of get_db."""
    async with AsyncSessionLocal() as session:
        yield session


def release_connection(db: Session) -> None:
    """Give this session's pooled connection back before a slow call (Google, Apify, an AI provider, a website, Chrome).

    A session keeps its connection from its first statement until commit, rollback or close, so a handler that reads the database and then waits on an outside service
    would hold the connection for the whole wait. Everything the handler still needs must already be read: loaded attributes stay readable after this (the sessions keep
    `expire_on_commit=False`), but an attribute that was never loaded is read from the database again later, which takes a connection again.

    It only ends a transaction that has nothing unsaved. When the session holds unsaved changes it does nothing, because committing would save them earlier than the caller meant to.
    It never rolls back and never closes the session (rolling back would expire every loaded object, closing would detach them).
    """
    if db.new or db.dirty or db.deleted:
        return
    if db.in_transaction():
        db.commit()
