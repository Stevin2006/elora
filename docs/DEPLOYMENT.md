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

You need the Android SDK in `~/Android/Sdk` (or `ANDROID_HOME`) and a JDK, 17 or newer. JDK 26 works. The SDK needs `platform-tools`, `platforms/android-37.0`, `build-tools/37.0.0` and `36.0.0`, `ndk/27.1.12297006` and `cmake/3.22.1`. Expo Go doesn't work, because calls need native code.

Photos and calls come straight from your computer, so a phone needs its network address, not `localhost`. This sets it in `.env` and restarts three services. `scripts/set-address.sh local` undoes it.

```bash
scripts/set-address.sh
```

Build an app for a phone (add `x86_64` for the emulator):

```bash
scripts/build-android.sh
```

Connect a phone with USB debugging on, or an emulator, and install:

```bash
~/Android/Sdk/platform-tools/adb install -r apps/mobile/apk/elora-arm64-v8a.apk
```

The phone must be on the same Wi-Fi, and a firewall must allow ports 8000, 9010, 7880, 7881 and UDP 50000-50040. The address is built into the app, so after changing networks do the first two steps again. Traffic isn't encrypted in this setup: use it only with demo data on a network you trust.

For live reloading while developing, use `pnpm dev:android`. Expo reads `EXPO_PUBLIC_*` from the shell or `apps/mobile/.env`, not the root `.env`.

Calls and messages reach a closed app only with a Firebase project. For the family server see [there](FAMILY_SERVER.md#calls-and-messages-when-the-app-is-closed). For your own build, put `google-services.json` in `apps/mobile` and the private key, in base64, in `FIREBASE_SERVICE_ACCOUNT`.

**On an NTFS drive** Linux sometimes lists package links as plain files. `apps/mobile/metro.config.js` works around it, so the Android build needs no extra step. `scripts/check-links.mjs --fix` repairs the links for other tools, but only until the drive's cache is cleared. The web app uses `--webpack` for a similar reason.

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
