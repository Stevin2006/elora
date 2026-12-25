#!/usr/bin/env bash
# Regenerates packages/shared-types from the API's OpenAPI document. No server needed.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/packages/shared-types"
bash "$root/scripts/dev.sh" python -c "import json; from elora.main import app; print(json.dumps(app.openapi(), indent=1, sort_keys=True))" > "$out/openapi.json"
cd "$out" && pnpm exec openapi-typescript openapi.json -o src/openapi.ts --alphabetize
