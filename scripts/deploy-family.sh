#!/usr/bin/env bash
# Builds Elora here and starts it in /opt/elora on the family server. Doesn't touch Caddy, the firewall or other apps.
# Usage: scripts/deploy-family.sh root@server
set -euo pipefail; cd "$(dirname "$0")/.."; host=${1:?root@server}
docker build -q -f infrastructure/docker/web.Dockerfile --build-arg NEXT_PUBLIC_API_URL=https://elora.jerrycomputers.com -t elora-web:family .
docker build -q -f infrastructure/docker/api.Dockerfile -t elora-api:family .
ssh "$host" 'mkdir -p /opt/elora && chmod 700 /opt/elora'
scp -q infrastructure/family/* "$host":/opt/elora/
docker save elora-web:family elora-api:family | gzip -1 | ssh "$host" 'gunzip | docker load'
ssh "$host" 'cd /opt/elora && chmod +x *.sh && ./setup.sh && chmod 644 livekit.yaml && docker compose up -d --no-build && docker compose ps'
