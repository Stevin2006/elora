#!/usr/bin/env bash
# Run a command inside the API virtualenv from anywhere: scripts/dev.sh pytest -q
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$root/services/api/.venv/bin:$PATH" PYTHONPATH="$root/services/api"
set -a; [ -f "$root/.env" ] && . "$root/.env"; set +a
exec "$@"
