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
TRANSLATION_DAILY_LIMIT=200
VOICE_CLONING_PROVIDER=sarvam
OTP_PROVIDER=smtp
SMTP_PORT=587
V
  echo "Made new secrets in .env. Keep a private copy: without DATA_ENCRYPTION_SECRET some data can't be read."
fi
# Requests to Sarvam a day for everyone together. Added here too, for servers set up before it existed.
grep -q "^SERVER_DAILY_AI_LIMIT=" .env || echo "SERVER_DAILY_AI_LIMIT=1500" >> .env
# "Try the demo" stays hidden until you change 0 to, say, 60 copies a day and run: docker compose up -d
grep -q "^DEMO_VISITS_PER_DAY=" .env || printf 'DEMO_VISITS_PER_DAY=0\nDEMO_DAILY_AI_LIMIT=500\n' >> .env
[ "${1:-}" = keys ] || exit 0
echo "Press Enter to keep what is already saved."
read -rp "Gmail address that sends sign-up codes: " mail
read -rsp "Its app password (nothing shows while you type): " pass; echo
read -rsp "Sarvam API key: " key; echo
key=${key//[[:space:]]/}
if [ -n "$key" ]; then
  # An empty request costs nothing: Sarvam answers 400 to a good key and 401 or 403 to a wrong one. The key goes in through stdin, so it isn't in the process list.
  code=$(printf 'header = "api-subscription-key: %s"\n' "$key" | curl -s -m 15 -o /dev/null -w '%{http_code}' -K - -H 'Content-Type: application/json' -d '{}' https://api.sarvam.ai/translate || true)
  case $code in
    401|403) echo "Sarvam doesn't accept that key, so nothing was changed. Copy it again from dashboard.sarvam.ai; it usually starts with sk_."; exit 1;;
    400|422) echo "Sarvam accepts the key.";;
    *) echo "Couldn't check the key with Sarvam just now (answer: $code). Saving it anyway.";;
  esac
  put SARVAM_API_KEY "$key"
fi
put SMTP_HOST smtp.gmail.com
[ -z "$mail" ] || { put SMTP_USERNAME "$mail"; put SMTP_FROM "$mail"; }
[ -z "$pass" ] || put SMTP_PASSWORD "${pass//[[:space:]]/}"
docker compose up -d --no-build api worker
echo "Saved, and Elora restarted."
