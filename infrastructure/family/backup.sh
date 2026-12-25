#!/usr/bin/env bash
# Nightly, from cron: the database, photos and secrets, for seven days. Download one now and then: these sit on the same disk.
set -euo pipefail; cd "$(dirname "$0")"; umask 077
to=backups/$(date +%F); mkdir -p "$to"
docker compose exec -T postgres pg_dump -U elora -Fc elora > "$to/elora.dump.part" && mv "$to/elora.dump.part" "$to/elora.dump"
docker run --rm -v "${COMPOSE_PROJECT_NAME:-elora}_miniodata":/data:ro -v "$PWD/$to":/out redis:8-alpine tar czf /out/media.tar.gz -C /data .
cp .env "$to/env"
find backups -mindepth 1 -maxdepth 1 -type d -name '20??-??-??' -mtime +7 -exec rm -r {} +
