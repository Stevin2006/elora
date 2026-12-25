#!/usr/bin/env bash
# Runs on the server, in /opt/elora. Makes this server's own secrets once, then asks for the keys only you have.
set -euo pipefail; cd "$(dirname "$0")"; umask 077
put() { K=$1 V=$2 python3 - <<'P'
import os, pathlib
k, v = os.environ["K"], os.environ["V"].replace("'", "")
f = pathlib.Path(".env"); lines = [l for l in f.read_text().splitlines() if not l.startswith(k + "=")]
f.write_text("\n".join([*lines, f"{k}='{v}'"]) + "\n")
P
}
if [ ! -f .env ]; then
  r() { openssl rand -hex "${1:-32}"; }; pg=$(r 24); cat > .env <<V
ELORA_ENV=production
WEB_ORIGIN=https://elora.jerrycomputers.com
POSTGRES_PASSWORD=$pg
DATABASE_URL=postgresql+asyncpg://elora:$pg@postgres:5432/elora
REDIS_URL=redis://redis:6379/0
JWT_SECRET=$(r)
DATA_ENCRYPTION_SECRET=$(r)
S3_ENDPOINT=http://minio:9000
S3_PUBLIC_ENDPOINT=https://elora.jerrycomputers.com
S3_ACCESS_KEY=elora$(r 6)
S3_SECRET_KEY=$(r 24)
LIVEKIT_URL=wss://elora.jerrycomputers.com
LIVEKIT_INTERNAL_URL=http://livekit:7880
LIVEKIT_NODE_IP=${LIVEKIT_NODE_IP:-$(getent ahostsv4 elora.jerrycomputers.com | awk 'NR==1{print $1}')}
LIVEKIT_API_KEY=elora$(r 6)
LIVEKIT_API_SECRET=$(r)
FORWARDED_ALLOW_IPS=*
AI_DAILY_REQUEST_LIMIT=60
OTP_PROVIDER=smtp
SMTP_PORT=587
V
  echo "Made new secrets in .env. Keep a private copy: without DATA_ENCRYPTION_SECRET some data can't be read."
fi
[ "${1:-}" = keys ] || exit 0
read -rp "Gmail address that sends sign-up codes: " mail
read -rsp "Its app password (nothing shows while you type): " pass; echo
read -rsp "Sarvam API key (press Enter to leave April off): " key; echo
put SMTP_HOST smtp.gmail.com; put SMTP_USERNAME "$mail"; put SMTP_FROM "$mail"; put SMTP_PASSWORD "${pass// /}"
[ -z "$key" ] || put SARVAM_API_KEY "$key"
docker compose up -d --no-build api worker
echo "Saved, and Elora restarted."
