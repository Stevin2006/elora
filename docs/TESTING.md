# Testing

Start the stack and add the demo data first (`DEPLOYMENT.md`). The Android and browser tests add messages and accounts, so reset the demo data before a demo.

| What | Command | Covers |
|---|---|---|
| Backend | `cd services/api && ../../scripts/dev.sh pytest -q -n 4 --dist loadfile` | Kinship, permission, consent, calls, April, jobs. Real PostgreSQL, Redis and storage |
| Security | `scripts/dev.sh pytest tests/security -q -c services/api/pyproject.toml --rootdir .` | Attempts to cross boundaries on the running stack |
| Browser | `E2E_CHANNEL=chrome pnpm e2e` | Every screen on desktop and phone sizes with accessibility checks, and five full journeys including a two-person call |
| Android screens | `EXPO_PUBLIC_API_URL=http://localhost:8000 pnpm --filter @elora/mobile test` | Every screen drawn with real data from the API |
| Shared packages | `pnpm test` | Offline message queue, client, validation, contrast. Includes the Android screens, so set the variable above |
| Types and lint | `pnpm typecheck`, `pnpm lint` | |
| Speed | `scripts/dev.sh python scripts/benchmark.py` | Response times against the targets |

If sign-in is refused with "Too many attempts", run `scripts/reset-login-limits.sh`. It clears only the login counters in local Redis.

## What is a stand-in

- **Sarvam.** Backend tests use a small local server that copies the documented request and response shapes (`services/api/tests/sarvam_stub.py`). They prove our handling, not Sarvam's behaviour or quality.
- **Speaker verification** uses `dev_mock`.
- **Android tests** replace phone hardware: microphone, call media, video, secure storage, animations. They don't prove that calls, audio or push work on a phone. The app was also driven by hand-written scripts on an Android 16 emulator on 25 December 2026; those aren't part of the project.
- **Browser calls** use Chrome's fake microphone, but real LiveKit.

All test people are invented.

## Still to be done by hand

On an emulator, done: install, sign in, chat, make and receive calls, leave the app during a call, record with consent, dark mode, large text. On a real phone, done: install, sign in, voice and video calls, earpiece and speaker, leaving the app during a call. Still to do: how calls sound to a person, Bluetooth, recording, a call with the app closed, April Voice, camera upload, TalkBack. With a Sarvam key: answers and speech in all four languages, and voice delay.
