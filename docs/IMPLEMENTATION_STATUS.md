# Implementation status

Last updated 25 December 2026.

## In short

| Area | State |
|---|---|
| Backend, web app, container stack | Built and tested on this machine |
| Android app | All screens built; bundles for release; screens tested off-device. **Never installed on a phone or emulator** |
| April with Sarvam | Built to the published documentation and tested against a stand-in. **Never run against the real service** |
| Voice cloning | Consent protocol built; **switched off**, because there's no speaker verification |
| Production | Configuration written and validated. **Never deployed** |

## Test results, 25 December 2026

| Check | Result |
|---|---|
| Backend tests | 101 passed |
| Security boundary tests on the running stack | 28 passed |
| Browser: all screens on two sizes, and five journeys | 12 passed |
| Android screens drawn from the live API | 30 passed |
| Shared package tests | 27 passed |
| Type checks, web lint, Python lint | Clean |
| Android release bundle, native project generation | Succeed |
| CI workflow | Written, **never run** (no repository yet) |

Response times, 5 people at once on a 16-core computer, no AI provider time included:

| | 95th percentile | Target |
|---|---|---|
| Feed | 74 ms | 300 ms |
| Relationship between two people | 21 ms | 200 ms |
| Message delivery | 35 ms | 500 ms |
| April finding sources | 233 ms | 1 s |
| Cached briefing | 10 ms | 300 ms |
| Voice reply (median) | **not measured** | 1.5 s |

This isn't a load test.

## Finished

- Accounts, sessions, onboarding, profiles, data export, account deletion
- Several families, invitations, tree, kinship in four languages, discovery across families
- Posts, comments, reactions, polls, events, reminders, notifications, search
- Chats with live updates, receipts and offline resend
- Audio and video calls, briefings, recording by consent, transcripts, memories
- April: questions with sources, confirmed actions, group replies, voice
- Heritage, Echo archive, rehearsal, check-ins and shared sessions
- Metrics, structured logs, dashboards, demo data

"Finished" for anything using Sarvam means our side. See the first table.

## Stand-ins and parts that are off

| Part | State |
|---|---|
| Speaker verification | No provider. `dev_mock` for development only, refused in production |
| Sarvam in tests | Local copy of its documented responses |
| Sign-in codes | Printed in the API log in development; email needs SMTP, which hasn't been tried |
| Phone number codes (SMS) | Not built |
| Push notifications | Code present; need Firebase and an Expo project; untested |
| Video call recording | Not built; audio only |

## Known gaps

**Android**
- With the app closed, an incoming call is a loud notification, not a full-screen ringing screen. It needs push to be set up.
- A call may lose its microphone when the app goes to the background, because there's no foreground service yet.
- Recording during a call uses a second recorder alongside LiveKit. This may not work on every phone, so test it first.
- April Voice is tap-to-interrupt. Adding a story from an existing audio file is web only.

**Everywhere**
- Tamil, Malayalam and Hindi text, including kinship terms, needs native speakers to review it.
- The safety phrase list is in English.
- No moderation screen, parental consent, second sign-in factor or malware scan.
- No iOS build.

Security and privacy limits are in `SECURITY_MODEL.md` and `PRIVACY_MODEL.md`. Architecture decisions are in `SYSTEM_ARCHITECTURE.md`.

## Changes from the brief

| Brief | Built | Why |
|---|---|---|
| Six services | One package run as API and worker | The brief allowed it; one permission model |
| `memory_embeddings` | `search_documents` | One index for everything searchable |
| LiveKit recording | Each app records its own microphone | Consent per person, certain speakers |
| LiveKit Agents, TEN VAD, Smart Turn | Own voice loop with Sarvam's speech detection | Exact control of interruption |

## Credentials

| For | Need |
|---|---|
| April's writing, voice, transcription | `SARVAM_API_KEY` (paid) |
| Email codes | An SMTP account |
| Android push | Firebase project and Expo project id |
| Production | Server, domain, certificate |

## Next

1. Run the Android app on a phone and fix what appears, starting with calls.
2. Add a Sarvam key; check answers and speech in all four languages; measure voice delay.
3. Native-speaker review.
4. Android ringing screen and foreground service.
5. Choose speaker verification, or leave cloning out.
6. Legal review before any real family uses it.
