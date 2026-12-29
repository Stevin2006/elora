# Implementation status

Last updated 29 December 2026.

## In short

| Area | State |
|---|---|
| Backend, web app, container stack | Built and tested on this machine |
| Android app | New design built and used on an emulator. The previous design was used on a real phone (Nothing A059), with voice and video calls both ways |
| April with Sarvam | Questions in English and Tamil, notes, tense chats, rehearsal in text, and April Voice in English work with the real service. Translation, long transcripts and spoken rehearsal have only met a stand-in |
| Voice cloning | Translated voice messages can use a copy of the author's voice, made from a sentence they read aloud to allow it. A rehearsal can use the partner's voice after they agree aloud in the chat. A saved voice: consent protocol built; **switched off**, because there's no speaker verification |
| Family server | Running at elora.jerrycomputers.com since 25 December 2026, beside two other apps. See [FAMILY_SERVER.md](FAMILY_SERVER.md) |
| Larger production setup | Written and validated, never run |

Test results and the state of each workflow: [WORKFLOW_TEST_REPORT.md](WORKFLOW_TEST_REPORT.md). What isn't available: [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

Response times, 5 people at once on a 16-core computer, no AI provider time included:

| | 95th percentile | Target |
|---|---|---|
| Feed | 74 ms | 300 ms |
| Relationship between two people | 21 ms | 200 ms |
| Message delivery | 35 ms | 500 ms |
| April finding sources | 233 ms | 1 s |
| Cached briefing | 10 ms | 300 ms |
| Voice reply | 1.0 to 4.0 s over six replies; too few for a median | 1.5 s |

This isn't a load test.

## Finished

- Accounts, sessions, onboarding, profiles, data export, account deletion
- Several families, invitations, asking a relative from one family to join another, tree, kinship in four languages, discovery across families
- Posts, comments, reactions, polls, events, reminders, notifications, search
- Chats with live updates, receipts and offline resend
- Chats translated into each reader's language, voice messages included, with the author's permission: automatically, or one message at a time. Each chat has its own switches for messages and voice messages
- A second language for April Voice
- Usernames, friend requests, friends in common, and a small tree on each relative's page showing how you connect
- Audio and video calls, briefings, recording by consent, transcripts, memories
- April: questions with sources, confirmed actions, group replies, voice
- Heritage, Echo archive, rehearsal, check-ins and shared sessions
- Metrics, structured logs, dashboards, demo data


## Stand-ins and parts that are off

| Part | State |
|---|---|
| Speaker verification | No provider. `dev_mock` for development only, refused in production |
| Sarvam in tests | Local copy of its documented responses |
| Sign-in codes | Printed in the API log in development; email needs SMTP, which hasn't been tried |
| Phone number codes (SMS) | Not built |
| Push notifications | On for the family server: a message and a call reached one real phone with the app closed (26 December 2026). Any other server needs its own Firebase project (`scripts/set-up-push.sh`) |
| Video call recording | Not built; audio only |

Security and privacy limits are in `SECURITY_MODEL.md` and `PRIVACY_MODEL.md`. Decisions are in `ARCHITECTURE_DECISIONS.md`.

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
| Android push | Firebase project (the family server has one) |
| Production | Server, domain, certificate |

## Next

1. Put the new Android build on a real phone; try Bluetooth and mobile data.
2. Native-speaker review of Tamil, Malayalam and Hindi, and translate settings and error messages.
3. Try translation, long transcripts and a shared talk with the real service.
4. Switch on "Try the demo" on the public server (`FAMILY_SERVER.md`).
5. A call that keeps ringing and fills the screen when the app is closed; now it is one notification.
6. Legal review before any real family uses it.
