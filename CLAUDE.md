# Elora

Private family network: FastAPI backend, Next.js web, Expo Android. Assistant is April (Sarvam AI). Current state and gaps: `docs/IMPLEMENTATION_STATUS.md`; update it after each milestone.

## Commands

- Stack: `docker compose up -d --build`. API 8000, web 3000, Postgres 5440, Redis 6390, Neo4j 7690, MinIO 9010
- Backend tools run through `scripts/dev.sh`, e.g. `cd services/api && ../../scripts/dev.sh pytest -q -n 4 --dist loadfile`
- Lint: same folder, `../../scripts/dev.sh ruff check elora tests ../../database ../../scripts ../../tests/security`
- Android app: `scripts/build-android.sh` (phone) or `scripts/build-android.sh x86_64` (emulator)
- Clients: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm e2e`, `pnpm --filter @elora/mobile bundle`
- After changing API shapes: `pnpm types`, then `scripts/dev.sh python scripts/generate-docs.py`
- "Too many attempts" in tests: `scripts/reset-login-limits.sh`
- Demo data: `scripts/dev.sh python database/seeds/demo.py --reset`

## Rules

- Permission lives in `elora/authz.py` as SQL predicates. Routers, search and April all use them. Never fetch first and filter afterwards, and never put a permission or consent rule in a prompt.
- Being related grants nothing. Chat membership doesn't mean April may read it: that is `conversation_members.ai_consent`, per author.
- Check consent with `consent.active()` at the moment of use; never cache it.
- Kinship comes from `kinship/engine.py`, never from a model.
- April proposes; the user confirms. No tool sends, calls or shares.
- Side effects go through `infra.enqueue` in the same transaction. Job handlers re-read state and must be safe to run twice.
- Don't log message text, transcripts, audio or tokens.
- Without a key or provider, say the feature is unavailable. Don't fake it.
- No endpoint may speak arbitrary text in a cloned voice.
- Take Sarvam model names and parameters from its documentation, not memory.
- Test data must be invented. Never commit `.env`.

## Traps

- On an NTFS drive Linux lists some package links as files. `apps/mobile/metro.config.js` corrects this for Metro; don't remove it. Turbopack doesn't work there, hence `--webpack`.
- `localhost` in `.env` means the phone itself on Android. `scripts/set-address.sh` sets the network address; the app must then be rebuilt.
- Android native code of our own is in `apps/mobile/modules/call-service` (keeps the call's microphone on when the app is left).
- LiveKit's `adaptiveStream` leaves video black after returning to the Android app; `lib/call.ts` pauses video itself.
- Choose earpiece or speaker with `AudioSession.configureAudio` before `startAudioSession`. `selectAudioOutput` right after starting is ignored, and the loudspeaker wins.
- React Native packages are pinned in `pnpm-workspace.yaml` overrides; Expo decides the versions.
- `apps/mobile/android` is generated. Change `app.config`/plugins instead.
- API `link` fields use web paths. On Android open them with `go()` from `components/parts.tsx`, which maps `/tree` to `/roots`.
- Expo replaces `fetch` in Jest; `test/before.js` and `test/setup.ts` put Node's back. expo-router's test kit fakes the clock, so use the `until` helper instead of `waitFor`.
- Playwright needs `E2E_CHANNEL=chrome` to use an installed Chrome.

## Design

Violet `#8B5CF6`/`#6D28D9`, turmeric `#E8A317` used sparingly, Anek typeface, and a kolam line as April's mark. Tokens are in `packages/design-tokens`. Plain words, no guilt, no exclamation marks.
