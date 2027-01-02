"""One durable, private PostgreSQL cluster for the loopback-only synthetic Pilot."""
from contextlib import contextmanager
import fcntl
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import quote

from lexiguide.pilot_access import check_roster
from lexiguide.pilot_admin import provision_synthetic


DEFAULT_PORT = 58497
# The longest finite interval supported by Pilot. Never applied to school data or tests.
SYNTHETIC_DAYS = 3650


def preview_home():
    if "LEXIGUIDE_PREVIEW_HOME" in os.environ:
        root = Path(os.environ["LEXIGUIDE_PREVIEW_HOME"]).expanduser()
        if not root.is_absolute():
            raise ValueError("LEXIGUIDE_PREVIEW_HOME must be an absolute, dedicated directory")
        return root
    if sys.platform == "darwin":
        return Path.home() / "Library/Application Support/LexiGuide/Pilot-preview"
    return Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share") / "lexiguide/pilot-preview"


def _postgres_bin():
    bundled = Path(__file__).resolve().parents[1] / ".tools.local/pg/bin"
    binary = bundled / "pg_ctl" if (bundled / "pg_ctl").is_file() else shutil.which("pg_ctl")
    if not binary or not Path(binary).with_name("initdb").is_file():
        raise RuntimeError("Install PostgreSQL 16 server tools (initdb and pg_ctl) on PATH.")
    return Path(binary).parent


def _cluster(root, tools):
    data = root / "postgres"
    marker = data / "lexiguide-preview-v1"
    if data.is_symlink():
        raise RuntimeError("Refusing a symlink to a different cluster.")
    if not data.exists():
        # Never replace a missing or damaged database with a new empty roster.
        if any(item.name not in (".lock", ".DS_Store") for item in root.iterdir()):
            raise RuntimeError(f"No preview cluster in nonempty directory {root}. Check your data path.")
        with tempfile.TemporaryDirectory(dir=root) as stage:
            fresh = Path(stage) / "db"
            subprocess.run([tools / "initdb", "-D", fresh, "-U", "pilot_preview",
                            "--auth-local=trust", "--auth-host=reject", "--no-locale", "-E", "UTF8"],
                           check=True, stdout=subprocess.DEVNULL)
            with (fresh / "postgresql.conf").open("a") as config:
                config.write("\nlisten_addresses = ''\nport = 5432\n")
            (fresh / marker.name).touch(mode=0o600)
            fresh.rename(data)
    if not marker.is_file() or not (data / "PG_VERSION").is_file():
        raise RuntimeError(f"Unrecognized or incomplete preview database at {data}. Nothing was reset.")
    return data


@contextmanager
def preview_database(root):
    # This command intentionally does not consult either a school or a test database URL.
    tools = _postgres_bin()
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    if root.is_symlink() or root.stat().st_uid != os.getuid() or root.stat().st_mode & 0o077:
        raise RuntimeError(f"Use a private, owner-only preview directory (mode 0700): {root}")
    with (root / ".lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError("This Pilot preview is already running. Use the existing window.") from None
        data = _cluster(root, tools)
        ctl = [tools / "pg_ctl", "-D", data, "-w"]
        # Only the socket is temporary. A previous ungraceful app exit may have
        # left our dedicated postmaster running after the preview lock was released.
        if subprocess.run([*ctl, "status"], stdout=subprocess.DEVNULL).returncode == 0:
            subprocess.run([*ctl, "-m", "fast", "stop"], check=True, stdout=subprocess.DEVNULL)
        with tempfile.TemporaryDirectory(prefix="lexi-socket-", dir="/tmp") as socket_dir:
            subprocess.run([*ctl, "-l", root / "postgres.log", "-o", f"-k {socket_dir}", "start"],
                           check=True, stdout=subprocess.DEVNULL)
            try:
                yield "postgresql://pilot_preview@/postgres?host=" + quote(socket_dir, safe="") + "&port=5432"
            finally:
                subprocess.run([*ctl, "-m", "fast", "stop"], check=True, stdout=subprocess.DEVNULL)


def prepare_preview(pilot):
    # Only a genuinely empty, freshly migrated database gets invitations.
    # Never replenish codes, resurrect erased accounts or restore withdrawn consent.
    with pilot.transaction() as db:
        if db.execute("SELECT 1 FROM schools LIMIT 1").fetchone():
            check_roster(pilot, db)
            return
    provision_synthetic(pilot, consent_days=SYNTHETIC_DAYS)
