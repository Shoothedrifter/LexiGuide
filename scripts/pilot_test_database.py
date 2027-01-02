"""Disposable PostgreSQL for the browser suite. Never read PILOT_DATABASE_URL."""
from contextlib import contextmanager
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from urllib.parse import quote
from uuid import uuid4

import psycopg
from psycopg import sql
from psycopg.conninfo import conninfo_to_dict


@contextmanager
def test_database():
    url = os.environ.get("LEXIGUIDE_TEST_POSTGRES_URL")
    if url:
        if not url.startswith(("postgresql://", "postgres://")) or "options" in conninfo_to_dict(url):
            raise ValueError("Use a separate PostgreSQL test URI without options")
        schema = "pilot_test_" + uuid4().hex
        name = sql.Identifier(schema)
        with psycopg.connect(url, autocommit=True) as conn:
            conn.execute(sql.SQL("CREATE SCHEMA {}").format(name))
            try:
                yield url + ("&" if "?" in url else "?") + "options=" + quote("-csearch_path=" + schema)
            finally:
                conn.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(name))
        return
    if not shutil.which("initdb") or not shutil.which("pg_ctl"):
        raise RuntimeError("Set LEXIGUIDE_TEST_POSTGRES_URL to a dedicated test database or install PostgreSQL server tools.")
    # A short private directory avoids Unix socket path length limits on macOS.
    with tempfile.TemporaryDirectory(prefix="pilot-", dir="/tmp") as directory:
        root = Path(directory)
        data = root / "db"
        subprocess.run(["initdb", "-D", data, "-U", "pilot_test", "-A", "trust", "--no-locale", "-E", "UTF8"],
                       check=True, stdout=subprocess.DEVNULL)
        ctl = ["pg_ctl", "-D", data, "-w"]
        subprocess.run([*ctl, "-l", root / "log", "-o", f"-p 5432 -k {root} -c listen_addresses=''", "start"],
                       check=True, stdout=subprocess.DEVNULL)
        try:
            yield "postgresql://pilot_test@/postgres?host=" + quote(str(root), safe="") + "&port=5432"
        finally:
            subprocess.run([*ctl, "-m", "fast", "stop"], check=True, stdout=subprocess.DEVNULL)
