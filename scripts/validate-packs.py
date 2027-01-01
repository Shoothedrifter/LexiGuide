#!/usr/bin/env python3
"""Audit draft batches, release eligibility and optional built student bundles."""
import argparse
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))


def private_strings(catalog):
    for pack in catalog.packs.values():
        if pack.pool != "practice" or pack.review_status == "draft":
            yield from (sentence["text"] for sentence in pack.sentences)
        for question in pack.questions:
            yield from question["reasons"]
            for value in (question["ask"], question["rephrase"], *question["hints"]):
                yield value["en"]
                yield value["zh"]


def exposed_files(catalog, root):
    chunks = [p for p in root.rglob("*") if p.suffix in (".html", ".js", ".mjs", ".map", ".json", ".txt")]
    if not chunks:
        raise ValueError(f"No student bundle in {root}")
    needles = {s for text in private_strings(catalog)
               for s in (text, json.dumps(text, ensure_ascii=False)[1:-1], json.dumps(text)[1:-1])}
    for path in chunks:
        body = path.read_text(encoding="utf-8")
        if any(secret in body for secret in needles):
            yield str(path.relative_to(root))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release", action="store_true", help="require 12 reviewed passages and baseline, five weekly forms and endline")
    parser.add_argument("--dist", type=Path, action="append", default=[], help="check a student bundle for private text")
    args = parser.parse_args()
    try:
        # All pools, including drafts, are validated before any catalogue is exposed.
        from lexiguide.pack_catalog import CATALOG
        report = CATALOG.audit()
        report["exposedFiles"] = [str(path / name) for path in args.dist for name in exposed_files(CATALOG, path)]
        if report["exposedFiles"]:
            report["releaseReady"] = False
    except (ValueError, KeyError, OSError, TypeError) as error:
        print(json.dumps({"releaseReady": False, "error": str(error)}, ensure_ascii=False))
        return 1
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return int(bool(report["exposedFiles"]) or (args.release and not report["releaseReady"]))


if __name__ == "__main__":
    raise SystemExit(main())
