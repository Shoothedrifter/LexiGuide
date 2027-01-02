#!/bin/sh
# Local rehearsal with isolated demo data. Never expose this direct listener to the network.
set -eu
cd "$(dirname "$0")/.."
export PYTHONPATH=backend PYTHON_DOTENV_DISABLED=1 NODE_ENV=production APP_PROFILE=demo
export HOST=127.0.0.1 PORT="${PORT:-5491}" TRUST_PROXY=0
export VITE_WADE_DEMO=1 VITE_WADE_MANUAL_ONLY=0
export STATIC_DIR="$PWD/output/playwright/acceptance/wade" DATA_DIR="$PWD/data/team-preview"
unset SILICONFLOW_API_KEY SILICONFLOW_TTS_API_KEY MATERIAL_ORIGIN MATERIAL_MODEL_ENABLED MATERIAL_LAYOUT_MODEL_ENABLED
if [ ! -x .venv/bin/python ]; then
  echo 'Run uv sync --locked --python 3.11 before starting the preview.' >&2
  exit 1
fi
if [ "${1:-}" = --build ] || [ ! -f "$STATIC_DIR/wade-demo.json" ]; then
  npm run build -- --outDir "$STATIC_DIR"
fi
exec .venv/bin/python -m lexiguide
