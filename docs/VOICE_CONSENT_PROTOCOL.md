# Voice Consent Protocol

A synthetic voice exists only if its owner, live and by name, has allowed one person to use it for one purpose until one date.

This page is about a *saved* voice for rehearsal and stories. Translated voice messages work differently: see [Translated voice messages](#translated-voice-messages).

**Current state: enrolment is off.** The protocol needs a way to check that the speaker is the account owner. No such service is included: none was found in the Sarvam documentation read on 24 December 2026. With `SPEAKER_VERIFICATION_PROVIDER=disabled` the app explains this instead of offering enrolment. `dev_mock` accepts any speaker, is recorded as `MOCK_PASSED`, and the server refuses to start with it in production.

```mermaid
sequenceDiagram
  participant O as Owner
  participant API
  participant V as Speaker check
  participant C as Cloning provider
  O->>API: Password again, person, purpose, days
  API-->>O: Sentence with names, purpose and a 4-digit code (5 minutes)
  O->>API: Fresh recording of that sentence
  API->>API: Code exact? Words close enough?
  API->>V: Is this the owner, live?
  V-->>API: Yes
  API->>C: Create voice
  API->>API: Store encrypted recording and grant
```

## Rules

- The owner must be 18 or over and must sign in again. Nobody can enrol anyone else.
- Uploading a relative's old recordings never leads to a clone. The voice archive is a separate permission that only stores audio.
- One attempt per sentence. A wrong code needs a new one. A recording made before the sentence was issued is refused.
- A grant names one recipient, one purpose (`VOICE_SIMULATION` or `VOICE_LEGACY`), and lasts at most 365 days.
- **There is no way to make the voice say arbitrary text.** It can read a story its owner narrated, or a line inside a rehearsal the owner allowed.
- Every use checks the live grant in the database. Nothing generated is cached, every use is audited, and audio is marked synthetic in a header and labelled in the app.

## Withdrawing

Use stops at once. A job then deletes the provider's copy and the encrypted consent recording, and retries if the provider can't be reached.

## Translated voice messages

- The owner, 18 or over, switches this on in Settings. It lasts 365 days and also needs permission to translate their messages.
- The copy is made from up to 15 seconds of the voice message being translated. Elora stores no voice, and asks Sarvam for none to be saved.
- It can only say the translation of that message. No request can supply other text, and a voice message can't be edited.
- It is labelled as an AI copy, the original can always be played, and each use is audited without the words.
- Switching it off hides the audio at once and a job deletes it. What Sarvam keeps is decided by its own terms.
- Limit: Elora can't tell who is speaking. Someone who records another person inside their own voice message would get a copy of that voice for that message.

## Before turning this on

Choose a speaker-verification and anti-spoofing provider, implement `verify_speaker` in `routers/voice_profiles.py`, test it against replayed and synthetic audio, and get legal review. A spoken code alone isn't proof of identity.
