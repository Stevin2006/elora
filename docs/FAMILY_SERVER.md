# Elora on a server that runs other sites

For a small family test at `elora.jerrycomputers.com`, beside two existing apps behind Caddy. Files are in `infrastructure/family`. The same files were run on a development computer on 25 December 2026: sign-up by email, an invitation, a photo, a live message, a video call, and a backup restored. Installed on the server the same day: two browsers held a video call through it over both UDP and TCP, and the other apps still responded.

1. Take a snapshot in the hosting panel.
2. At the domain's DNS, add two A records, `elora` and `api.elora`, both to the server's address. The Android app uses the second.
3. `scripts/deploy-family.sh root@server`. This makes new secrets in `/opt/elora/.env` and starts Elora, reachable only on the server itself.
4. Add `Caddyfile.elora` to the end of Caddy's settings, after a copy. Append in place, because Caddy has that one file mounted. Validate, then reload.
5. Allow 7881/tcp and 7882/udp, in the hosting panel's firewall too if it's on.
6. On the server: `/opt/elora/setup.sh keys` asks for the Gmail app password and Sarvam key.
7. Add a nightly run of `/opt/elora/backup.sh` to cron.

## Android app

`.github/workflows/android.yml` builds it on GitHub when the app's code changes on `main`, and replaces the file at `releases/download/android/elora.apk`. Run `scripts/make-android-key.sh` once first: it makes the signing key in `~/elora-android-key` and stores it in the repository's secrets. Losing that key means everyone must uninstall before updating.

## Calls and messages when the app is closed

Google delivers these, so they need a Firebase project of your own. It is free.

1. At console.firebase.google.com, create a project. Analytics isn't needed.
2. Add an Android app with the package name `app.elora.family` and download `google-services.json`.
3. In Project settings, Service accounts, choose Generate new private key. Whoever has this file can send notifications as Elora, so keep it private.
4. `scripts/set-up-push.sh google-services.json private-key.json root@server`. It checks both files, stores them, and starts a new build of the app.
5. Install the new app, sign in and allow notifications.

Google sees who wrote or called, never the words of a message.

## Let people try it without an account

"Try the demo" on the welcome page opens a private copy of the invented family. It is hidden until you switch it on. In `/opt/elora/.env` on the server, set `DEMO_VISITS_PER_DAY=60`, then run `docker compose up -d` there. Set it back to 0 to hide it.

- Each copy lasts a day or until the visitor leaves, then it is deleted. Demo visitors and real accounts can't find, message or invite each other.
- All visitors together may use `DEMO_DAILY_AI_LIMIT` requests to Sarvam a day (500). These also count towards the server's own limit, so your family keeps the rest.
- One address can open 10 copies an hour.

## Later

To update the server, repeat step 3. To remove it, run `docker compose down` in `/opt/elora` and take Elora's part out of Caddy; data stays until its volumes are deleted.

Differences from the full setup: no Neo4j, memory limits, 60 April requests per person per day, 1,500 requests to Sarvam a day for everyone together (`SERVER_DAILY_AI_LIMIT` in `/opt/elora/.env`; run `docker compose up -d` there after changing it), one UDP port for calls. The shared demo accounts aren't added, because their password is public. Phone-number sign-up doesn't work, because no text sender is set up.
