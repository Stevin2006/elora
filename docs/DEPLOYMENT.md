# Running and deploying

## On your computer

```bash
cp .env.example .env
```
```bash
docker compose up -d --build
```

The first build downloads a few hundred packages and can take several minutes. Then add the demo families (needs `uv sync` in `services/api` once):

```bash
scripts/dev.sh python database/seeds/demo.py
```

| Address | What |
|---|---|
| http://localhost:3000 | Web app |
| http://localhost:8000/docs | API |
| http://localhost:8000/health | Status |
| http://localhost:9011 | MinIO console |

Migrations run by themselves on start. Optional extras:

```bash
docker compose --profile monitoring up -d
```

adds Prometheus (9095) and Grafana (3005). `--profile proxy` adds nginx on 8080. To actually use the app through 8080, set both `NEXT_PUBLIC_API_URL` and `WEB_ORIGIN` to that address and rebuild `web`.

| To | Run |
|---|---|
| Watch logs | `docker compose logs -f api worker` |
| Restart the worker | `docker compose restart worker` |
| Apply migrations | `scripts/dev.sh alembic -c database/alembic.ini upgrade head` |
| Reset demo data | `scripts/dev.sh python database/seeds/demo.py --reset` |
| Stop, keep data | `docker compose down` |
| Stop, **delete all data** | `docker compose down -v` |

## April

Put `SARVAM_API_KEY` in `.env`, then `docker compose up -d api worker`. This uses paid credits. The model names in `.env.example` come from Sarvam's documentation as read on 24 December 2026.

## Developing the web app

```bash
pnpm install
```
```bash
docker compose stop web
```
```bash
pnpm dev:web
```

After changing the API's shapes, run `pnpm types` and `scripts/dev.sh python scripts/generate-docs.py`.

## Android

You need Android Studio (SDK and an emulator, or a phone with USB debugging). Expo Go doesn't work, because calls need native code.

```bash
pnpm dev:android
```

This generates `apps/mobile/android`, builds a development app and installs it. The emulator reaches your computer at `10.0.2.2`, which is already in `.env.example`; also set `S3_PUBLIC_ENDPOINT=http://10.0.2.2:9010`, `LIVEKIT_URL=ws://10.0.2.2:7880` and `LIVEKIT_NODE_IP=10.0.2.2` so media and calls work. For a real phone, use your computer's network address in all of them.

Expo reads `EXPO_PUBLIC_*` from the shell or `apps/mobile/.env`, not the root `.env`.

Push notifications also need a Firebase project and an Expo project id. Without them, calls and messages arrive only while the app is open.

**On an NTFS or exFAT drive:** run `node scripts/check-links.mjs --fix` after every `pnpm install`, or the Android bundler reports "Unable to resolve module". The web app uses `--webpack` for a similar reason. A normal Linux filesystem needs neither.

## Production on one server

You need a server with a public address, three DNS names (app, media, calls) and a certificate covering them. These cost money, and nothing here has been deployed.

1. In `.env` set new values for `JWT_SECRET` and `DATA_ENCRYPTION_SECRET` (`openssl rand -hex 32` each), `POSTGRES_PASSWORD`, `NEO4J_PASSWORD`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.
2. Set `WEB_ORIGIN` and `NEXT_PUBLIC_API_URL` to `https://<app>`, `S3_PUBLIC_ENDPOINT` to `https://<media>`, `LIVEKIT_URL` to `wss://<calls>`, `LIVEKIT_NODE_IP` to the public address, and `CERTS_DIR` to the folder with `fullchain.pem` and `privkey.pem`.
3. Set `OTP_PROVIDER=smtp` and the `SMTP_*` values. The server won't start with console codes.
4. Replace `example.com` in `infrastructure/deployment/nginx.prod.conf`.
5. Open ports 80, 443, 7881 and UDP 50000-50200.

```bash
docker compose -f docker-compose.yml -f infrastructure/deployment/docker-compose.prod.yml up -d --build
```

Many mobile networks block UDP, so add TURN (`livekit.prod.yaml` shows where). Pin image versions, back up PostgreSQL and MinIO, and practise restoring. Neo4j needs no backup. The configuration has been checked for validity but **not run**.

## On AWS or another cloud

| Part | AWS equivalent |
|---|---|
| `api`, `worker`, `web` | ECS or EKS, behind a load balancer that allows WebSockets |
| PostgreSQL | RDS with `vector` and `pg_trgm` |
| Redis | ElastiCache |
| MinIO | S3: change the `S3_*` values |
| Neo4j | Aura, or leave `NEO4J_URI` empty |
| LiveKit | LiveKit Cloud, or EC2 with UDP open |

Several `api` copies can run together; live updates go through Redis. Run only one scheduler: the compose worker includes it (`-B`), so extra workers must drop that flag.
