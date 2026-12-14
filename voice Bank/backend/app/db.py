"""SQLite helpers: one connection per request, explicit atomic transactions."""
import contextlib
import sqlite3
from datetime import datetime, timezone

from .config import settings


class _Row:
    """sqlite3.Row look-alike for the libsql driver (index, name, keys())."""
    __slots__ = ("_v", "_k")

    def __init__(self, values, keys):
        self._v, self._k = tuple(values), tuple(keys)

    def __getitem__(self, i):
        return self._v[self._k.index(i)] if isinstance(i, str) else self._v[i]

    def keys(self):
        return list(self._k)

    def __iter__(self):
        return iter(self._v)

    def __len__(self):
        return len(self._v)


def _translate(exc: Exception) -> Exception:
    msg = str(exc)
    if "constraint failed" in msg or "UNIQUE" in msg:
        return sqlite3.IntegrityError(msg)
    return sqlite3.OperationalError(msg) if isinstance(exc, ValueError) else exc


class _Cursor:
    def __init__(self, cur):
        self._c = cur

    def _wrap(self, row):
        if row is None:
            return None
        desc = self._c.description or ()
        return _Row(row, [d[0] for d in desc])

    def fetchone(self):
        return self._wrap(self._c.fetchone())

    def fetchall(self):
        return [self._wrap(r) for r in self._c.fetchall()]

    def __iter__(self):
        return iter(self.fetchall())

    @property
    def lastrowid(self):
        return self._c.lastrowid

    @property
    def rowcount(self):
        return self._c.rowcount


class _TursoConn:
    """Thin adapter so the rest of the app can keep using sqlite3-style calls on a Turso/libsql connection."""

    def __init__(self, raw):
        self._raw = raw

    def execute(self, sql, params=()):
        try:
            return _Cursor(self._raw.execute(sql, tuple(params)))
        except ValueError as e:
            raise _translate(e) from e

    def close(self):
        try:
            self._raw.close()
        except Exception:
            pass


def connect():
    if settings.turso_database_url:
        import libsql  # imported lazily: only needed when Turso is configured
        raw = libsql.connect(settings.turso_database_url, auth_token=settings.turso_auth_token, isolation_level=None)
        return _TursoConn(raw)
    # isolation_level=None -> autocommit; we open transactions explicitly with BEGIN IMMEDIATE
    # check_same_thread=False: FastAPI may run a request's dependency and endpoint on different pool
    # threads; each connection is still used by exactly one request, one step at a time.
    conn = sqlite3.connect(settings.db_path, timeout=30, isolation_level=None, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        conn.execute("PRAGMA journal_mode=WAL")
    except sqlite3.DatabaseError:
        pass
    return conn


def get_db():
    conn = connect()
    try:
        yield conn
    finally:
        conn.close()


@contextlib.contextmanager
def immediate(conn: sqlite3.Connection):
    """Write transaction: takes the write lock up front so concurrent requests cannot interleave."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    else:
        conn.execute("COMMIT")


# ---- time helpers (DB stores UTC as 'YYYY-MM-DD HH:MM:SS') -------------------------------------
def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def ts(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def parse_ts(value: str) -> datetime:
    return datetime.strptime(value[:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)


def iso(value):
    """DB timestamp -> ISO-8601 with Z so browsers show correct local time."""
    if not value:
        return None
    return value[:19].replace(" ", "T") + "Z"
