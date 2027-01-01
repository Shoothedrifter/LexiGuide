"""Print the synthetic rehearsal to stdout. No files, endpoints or live data as inputs."""

import argparse
import json
from pathlib import Path
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fixture", required=True, choices=["paired-six-weeks"])
    parser.parse_args()
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
    from lexiguide.pilot_metrics import rehearsal

    print(json.dumps(rehearsal(), sort_keys=True, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
