#!/usr/bin/env bash
# Photos and calls are fetched straight from this computer, so phones need its network address, not "localhost".
# scripts/set-address.sh          use this computer's network address (browser, emulator and phones on the same Wi-Fi)
# scripts/set-address.sh local    back to localhost (browser on this computer only)
# Run it again after changing networks, then rebuild the Android app: the address is built into it.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "Copy .env.example to .env first."; exit 1; }
if [ "${1:-}" = local ]; then host=localhost node=127.0.0.1 api=10.0.2.2
else
  host=${1:-$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')}
  [[ $host =~ ^[0-9]+(\.[0-9]+){3}$ ]] || { echo "No network address found. Pass one: scripts/set-address.sh 192.168.1.20"; exit 1; }
  node=$host api=$host
fi
put() { if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >> .env; fi; }
put S3_PUBLIC_ENDPOINT "http://$host:9010"
put LIVEKIT_URL "ws://$host:7880"
put LIVEKIT_NODE_IP "$node"
put EXPO_PUBLIC_API_URL "http://$api:8000"
put EXPO_PUBLIC_WEB_URL "http://$host:3000"
docker compose up -d --no-deps livekit api worker
echo "Photos and calls now use $host."
