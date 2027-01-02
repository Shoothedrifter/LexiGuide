"""Bundle only the server build inputs. Never include credentials, workspaces or runtime data."""
import argparse
from pathlib import Path
import subprocess
import tarfile


ROOT = Path(__file__).resolve().parents[1]
FILES = (
    ".dockerignore", "Dockerfile", "compose.yaml", "compose.wade.yaml", "deploy/Caddyfile",
    "deploy/Caddyfile.wade", "deploy/check_wade.py", "deploy/wade.env.example", "deploy/wade.sh",
    "docs/operations/HONG_KONG_DEPLOYMENT.md", "index.html", "package.json", "package-lock.json",
    "tsconfig.json", "tsconfig.app.json", "tsconfig.node.json", "tsconfig.server.json",
    "vite.config.ts", "pyproject.toml", "uv.lock",
)
SOURCES = ("backend/lexiguide/", "shared/", "src/", "server/", "test/", "skills/", "prompts/")
EXTENSIONS = {".css", ".html", ".js", ".json", ".md", ".mjs", ".mp3", ".py", ".sql", ".svg", ".ts", ".tsx", ".webp", ".woff2"}


def inputs():
    names = subprocess.check_output(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", *SOURCES], cwd=ROOT,
    ).decode().split("\0")
    selected = set(FILES)
    for name in filter(None, names):
        path = Path(name)
        if not (ROOT / path).exists():
            continue
        if path.suffix not in EXTENSIONS or any(part.startswith(".") for part in path.parts):
            raise ValueError(f"Review unexpected build input before packaging: {name}")
        selected.add(name)
    for name in sorted(selected):
        path = ROOT / name
        if not path.is_file() or path.resolve() != path:
            raise ValueError(f"Expected a regular source file: {name}")
        yield name, path


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="New .tar.gz file to create")
    target = parser.parse_args().archive
    files = list(inputs())
    with tarfile.open(target, "x:gz") as archive:
        for name, path in files:
            info = tarfile.TarInfo(f"LexiGuide-Wade/{name}")
            info.size = path.stat().st_size
            with path.open("rb") as source:
                archive.addfile(info, source)
    print(f"{target}: {len(files)} build inputs")
