# Implementation status

Last updated 25 December 2026.

## In short

| Area | State |
|---|---|
| Backend, web app, container stack | Built and tested on this machine |
| Android app | Release build runs on an Android 16 emulator: sign-in, chat, April, voice and video calls, consented recording. On a real phone (Nothing A059, Android 17): sign-in, voice and video calls both ways |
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
| Android release build, installed on an emulator | Works; 16 main screens opened with no errors |
| Calls on a real phone, same Wi-Fi | Microphone, echo removal, earpiece and speaker, video up to 720p at 30 fps, leaving and returning: work. No packets lost |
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
- Only one phone model tried, on fast Wi-Fi. Not tried: Bluetooth headsets, mobile data, slow phones, battery use, long calls, recording on a real phone. How natural a voice sounds hasn't been judged by a person.
- The app holds the server's address from when it was built. After changing networks, run `scripts/set-address.sh` and build again.
- With the app closed, an incoming call is a loud notification, not a full-screen ringing screen. It needs push to be set up.
- Recording during a call uses a second recorder alongside LiveKit. It worked on the emulator but may not on every phone, so test it first.
- With a physical keyboard attached, April's question box is partly hidden.
- Installable builds are signed with a test key, so they can't be published.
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

1. Try the Android app on more phones, with Bluetooth and on mobile data.
2. Add a Sarvam key; check answers and speech in all four languages; measure voice delay.
3. Native-speaker review.
4. Android ringing screen for when the app is closed.
5. Choose speaker verification, or leave cloning out.
6. Legal review before any real family uses it.
