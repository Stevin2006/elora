#!/usr/bin/env bash
# Tests sign the demo accounts in often enough to reach the login limit. This clears those counters, and nothing
# else, in the local development Redis started by docker compose.
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose exec -T redis sh -c "redis-cli --scan --pattern 'rl:login*' | xargs -r redis-cli del" >/dev/null
