#!/usr/bin/env bash
# Local helper: quiet output, screenshots and traces in one scratch folder.
set -u; out="${E2E_SCRATCH:-/tmp/elora-e2e}"; mkdir -p "$out/shots"
export E2E_CHANNEL="${E2E_CHANNEL-chrome}" E2E_OUT="$out/results" E2E_SHOTS="$out/shots"
cd "$(dirname "$0")" && ../../scripts/reset-login-limits.sh && npx playwright test "$@"
