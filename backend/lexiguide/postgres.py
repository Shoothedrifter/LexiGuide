"""PostgreSQL adapter for Pilot's synchronous transactions and existing SQL.

Only trusted application statements are translated. Values are bound separately
by psycopg, including the named parameters used by learning_facts.
"""
from functools import lru_cache
from pathlib import Path
import re

import psycopg
from psycopg.pq import TransactionStatus

from .retention import DAY_MS


class _Row(tuple):
    """SQLite rows iterate over values yet also expose keys to dict(row)."""

    def keys(self):
        return list(self._names)

    def __getitem__(self, key):
        if isinstance(key, str):
            try:
                key = self._index[key.lower()]
            except KeyError:
                raise IndexError("No item with that key") from None
        return super().__getitem__(key)


def _rows(cursor):
    names = tuple(column.name for column in cursor.description or ())
    index = {}
    for i, name in enumerate(names):
        index.setdefault(name.lower(), i)

    def make_row(values):
        row = _Row(values)
        row._names, row._index = names, index
        return row

    return make_row


class _Cursor(psycopg.Cursor):
    lastrowid = None


# The original INSERT OR REPLACE sites replace only mutable fields. An upsert
# avoids the implicit deletion (and potential cascading deletes) of REPLACE.
_UPSERTS = {
    "em_notes": ("thread,author", "learner,body,version,updated_ms"),
    "eg_dress": ("learner_id", "theme,updated_ms"),
    "eg_rooms": ("class_id", "open,revision"),
    "eg_reactions": ("post_id,learner_id", "phrase,updated_ms"),
}

# Keep quoted text, identifiers and SQL comments opaque to placeholder rewriting.
_QUOTED = re.compile(r"""('(?:''|[^'])*'|"(?:""|[^"])*"|--[^\n]*|/\*.*?\*/)""", re.S)
_ALIAS = re.compile(r"\bAS\s+([a-z_]\w*[A-Z]\w*)\b")
_MASTER = ("(SELECT table_name AS name, 'table' AS type FROM information_schema.tables "
           "WHERE table_schema=current_schema()) AS pilot_catalog")


def _translate_part(part):
    part = _ALIAS.sub(r'AS "\1"', part)
    part = re.sub(r"\bIS\s+\?", "IS NOT DISTINCT FROM ?", part, flags=re.I)
    part = re.sub(r"\?\s+IS\s+NULL", "CAST(? AS text) IS NULL", part, flags=re.I)
    part = re.sub(r"\(\?\s+OR\b", "(? <> 0 OR", part, flags=re.I)
    part = re.sub(r"\bOR\s+\?\)", "OR ? <> 0)", part, flags=re.I)
    # Measurement checks pass a literal pack prefix followed by one trailing '*'.
    # PostgreSQL LIKE would also interpret '_' and '%' in pack identifiers.
    part = re.sub(r"\b([a-z_][.\w]*)\s+GLOB\s+\?", r"starts_with(\1, left(CAST(? AS text), -1))",
                  part, flags=re.I)
    part = re.sub(r"\bsqlite_master\b", _MASTER, part, flags=re.I)
    # These legacy reports use physical row order only as a tie-breaker.
    part = re.sub(r"\browid\b", "ctid", part, flags=re.I)
    part = re.sub(r"\bmax\(\?,\s*coalesce\(", "greatest(?, coalesce(", part, flags=re.I)
    part = part.replace("?", "%s")
    return re.sub(r"(?<!:):([a-zA-Z_]\w*)", r"%(\1)s", part)


@lru_cache(maxsize=512)
def _sql(statement):
    text = statement.strip().removesuffix(";")
    if re.match(r"INSERT\s+OR\s+IGNORE\s+INTO\b", text, re.I):
        text = re.sub(r"^INSERT\s+OR\s+IGNORE", "INSERT", text, flags=re.I) + " ON CONFLICT DO NOTHING"
    replace = re.match(r"INSERT\s+OR\s+REPLACE\s+INTO\s+(\w+)", text, re.I)
    if replace:
        table = replace[1].lower()
        keys, fields = _UPSERTS[table]
        updates = ",".join(f"{field}=excluded.{field}" for field in fields.split(","))
        text = "INSERT INTO " + table + text[replace.end():] + f" ON CONFLICT ({keys}) DO UPDATE SET {updates}"
    last_id = bool(re.match(r"INSERT INTO em_messages\s*\(", text, re.I) and "RETURNING" not in text.upper())
    if last_id:
        text += " RETURNING id"
    # PostgreSQL doesn't coerce Boolean aggregates to numeric results.
    text = text.replace("sum(action='next')", "sum((action='next')::integer)")
    text = text.replace("sum(result='known')", "sum((result='known')::integer)")
    text = text.replace("MAX(kind='hint' OR outcome_code IN ('retry','skipped'))",
                        "bool_or(kind='hint' OR outcome_code IN ('retry','skipped'))::integer")
    text = text.replace("MAX(kind='next')=1", "bool_or(kind='next')")
    parts = _QUOTED.split(text)
    parts[::2] = [_translate_part(p) for p in parts[::2]]
    # psycopg also interprets percent signs inside quoted SQL when binding.
    parts[1::2] = [p.replace("%", "%%") for p in parts[1::2]]
    return "".join(parts), last_id


def _bind(params):
    # The portable Pilot schema stores flags as integers.
    if isinstance(params, dict):
        return {name: int(v) if isinstance(v, bool) else v for name, v in params.items()}
    return tuple(int(v) if isinstance(v, bool) else v for v in params)


class PostgresConnection:
    def __init__(self, url, preview_days):
        if not url:
            raise ValueError("Missing Pilot PostgreSQL connection URL")
        self.preview_days = preview_days
        self.raw = psycopg.connect(url, connect_timeout=5)

    def preview_cutoff(self, now):
        return now - self.preview_days * DAY_MS

    def __enter__(self):
        return self

    def __exit__(self, exc_type, *_):
        if exc_type is not None:
            self.rollback()
        else:
            self.commit()

    def close(self):
        self.raw.close()

    def commit(self):
        self.raw.commit()

    def rollback(self):
        self.raw.rollback()

    def _begin(self, write):
        if self.raw.info.transaction_status != TransactionStatus.IDLE:
            raise psycopg.ProgrammingError("Pilot transaction already open")
        # Readers share one stable snapshot per request. Writers acquire a
        # transaction-scoped lock *before* reading any rows. READ COMMITTED then
        # sees the previous writer's commit even when lock acquisition waited.
        self.raw.isolation_level = (psycopg.IsolationLevel.READ_COMMITTED if write
                                    else psycopg.IsolationLevel.REPEATABLE_READ)
        self.raw.read_only = not write
        if write:
            return self.raw.execute("SELECT pg_advisory_xact_lock(1280857153, hashtext(current_schema()))")
        return self.raw.execute("SELECT 1")

    def _cursor(self):
        # Direct connection contexts (e.g. retention cleanup) omit BEGIN.
        if self.raw.info.transaction_status == TransactionStatus.IDLE:
            self._begin(write=True)
        return _Cursor(self.raw, row_factory=_rows)

    def execute(self, statement, parameters=()):
        command = statement.strip().rstrip(";").upper()
        if command in ("BEGIN", "BEGIN IMMEDIATE"):
            return self._begin(write=command == "BEGIN IMMEDIATE")
        query, last_id = _sql(statement)
        cursor = self._cursor()
        cursor.execute(query, _bind(parameters))
        if last_id:
            cursor.lastrowid = cursor.fetchone()[0]
        return cursor

    def executemany(self, statement, rows):
        cursor = self._cursor()
        cursor.executemany(_sql(statement)[0], map(_bind, rows))
        return cursor


def _migration(path):
    # Keep shared table and column order identical for the SQLite importer.
    # SQLite's INTEGER stores 64-bit UTC milliseconds. PostgreSQL INTEGER cannot.
    override = Path(__file__).with_name("postgres_migrations") / path.name
    if override.exists():
        return override.read_text(encoding="utf-8")
    sql = re.sub(r"\bINTEGER\b", "BIGINT", path.read_text(encoding="utf-8"))
    if path.name == "003_facts.sql":
        sql = sql.replace("first_pick IS 1", "first_pick IS NOT DISTINCT FROM 1")
        sql = sql.replace("outcome_code GLOB '[1-4]>[1-4]'", "outcome_code ~ '^[1-4]>[1-4]$'")
    elif path.name == "018_messages.sql":
        sql = sql.replace("BIGINT PRIMARY KEY AUTOINCREMENT", "BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY")
    return sql


def initialize(raw, scripts, through, clock):
    """Apply each numbered migration once in the caller's locked transaction."""
    if raw.execute("SELECT to_regclass('pilot_snapshot_seal') IS NOT NULL").fetchone()[0]:
        raise RuntimeError("Use the verified restore command before starting a snapshot")
    raw.execute("""CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY, applied_at BIGINT NOT NULL)""")
    installed = [row[0] for row in raw.execute("SELECT version FROM schema_migrations ORDER BY version")]
    if installed != list(range(1, len(installed) + 1)) or len(installed) > len(scripts):
        raise RuntimeError("Incompatible pilot schema. Use maintenance mode.")
    for version, path in enumerate(scripts, start=1):
        if version <= len(installed) or (through is not None and version > through):
            continue
        raw.execute(_migration(path), prepare=False)
        raw.execute("INSERT INTO schema_migrations VALUES (%s,%s)", (version, clock()))
