"""Shared evaluation fingerprints. Hash paths and contents; never environment secrets."""
import hashlib
from pathlib import Path


def files_fingerprint(root: Path, files):
    digest = hashlib.sha256()
    for file in sorted(files):
        if file.is_symlink():
            raise ValueError("评测源码树不能含符号链接")
        digest.update(file.relative_to(root).as_posix().encode() + b"\0" + file.read_bytes() + b"\0")
    return digest.hexdigest()


def source_fingerprint(root: Path):
    return files_fingerprint(root, [*root.joinpath("backend/lexiguide").rglob("*.py"),
                                   *root.joinpath("skills").rglob("*.md"),
                                   *root.joinpath("prompts").rglob("*.md"), root / "uv.lock"])


def harness_fingerprint(root: Path):
    return files_fingerprint(root, [file for file in root.joinpath("scripts").iterdir()
                                   if file.suffix in {".mjs", ".py"} and file.name.startswith(("eval-", "eval_"))])
