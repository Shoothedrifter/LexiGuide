#!/bin/sh
# Keep the classroom pilot, ordinary environment and rehearsal on separate volumes.
set -eu
cd "$(dirname "$0")/.."
if [ ! -r .env.wade ]; then
  echo 'Create .env.wade from deploy/wade.env.example and set the hostname and team password hash.' >&2
  exit 1
fi
unset DEMO_HOST DEMO_PASSWORD_HASH WADE_MANUAL_ONLY SILICONFLOW_API_KEY MATERIAL_LAYOUT_MODEL_ENABLED
compose() {
  docker compose --project-name lexiguide-wade --env-file .env.wade -f compose.yaml -f compose.wade.yaml "$@"
}
check() {
  compose config --format json | python3 deploy/check_wade.py "$@"
}
case "${1:-check}" in
  check) check ;;
  up) check && compose up -d --build --wait && compose ps ;;
  verify) check --verify ;;
  status) compose ps ;;
  logs) compose logs --tail=80 ;;
  stop) compose stop ;;
  *) echo "Usage: sh deploy/wade.sh [check|up|verify|status|logs|stop]" >&2; exit 2 ;;
esac
