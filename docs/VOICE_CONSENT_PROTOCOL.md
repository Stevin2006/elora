# Voice Consent Protocol

A synthetic voice exists only if its owner, live and by name, has allowed one person to use it for one purpose until one date.

There are three ways, each with its own permission: a *saved* voice for stories and rehearsal, described first and switched off; [a voice for one person's rehearsals](#rehearsing-with-someones-voice), asked for in the chat; and [translated voice messages](#translated-voice-messages).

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

## Rehearsing with someone's voice

Code: `routers/rehearsal_voice.py`.

1. You ask from the rehearsal screen. A request appears in your one-to-one chat. It never says what you want to rehearse.
2. Your partner sees what it means, in their app language, and can say no. After a no you can't ask again for seven days. An unanswered request closes after 14 days.
3. To say yes they read a new sentence aloud. It is in the language they use with April, and they can pick another of the 11 before or while reading. It names both of you, the use and the 90 days, and starts with a 4-digit code. The code must be heard exactly and the words must be close. Each sentence works once, for five minutes, and an earlier recording is refused.
4. That recording is the only thing their voice is copied from. Elora keeps up to 14 seconds of it, encrypted, and deletes the upload. It is sent to Sarvam with each line; Sarvam isn't asked to save a voice.

- Only the person who asked can use it, only for lines of their own rehearsal, typed or spoken. No request can supply other text.
- Every line checks the permission again, and that neither has blocked the other. Every line is labelled as simulated.
- Your partner can stop it in the chat. It stops at once and a job deletes the recording. Deleting the request does the same, and so does deleting either account.
- People under 18 can't be asked.
- Copying how someone writes is a separate permission.
- **Limit: Elora can't tell who is speaking.** Someone holding your partner's unlocked phone could read the sentence in their own voice, which would give a copy of the wrong person. The check proves a fresh reading, not an identity. That is why it covers one person's private rehearsals and nothing else.

## Translated voice messages

Code: `routers/translation_voice.py`. The check itself is shared with rehearsals: `spoken_yes.py`.

- The owner, 18 or over, switches this on in Settings by reading a new sentence aloud, under the same rules as for rehearsals: a code, one try, five minutes, any of the 11 languages. It lasts 365 days.
- Saying yes also allows their messages to be translated, because it can't work without that. The window says so first.
- The copy is made from that recording. Elora keeps up to 14 seconds of it, encrypted, and deletes the upload. It is sent to Sarvam with each translation; Sarvam isn't asked to save a voice.
- People who switched it on before 29 December 2026 weren't asked for a recording. Theirs is still copied from each voice message.
- It can only say the translation of that message. No request can supply other text, and a voice message can't be edited.
- It is labelled as an AI copy, the original can always be played, and each use is audited without the words.
- Switching it off hides the audio at once, and a job deletes it with the recording. What Sarvam keeps is decided by its own terms.
- Limit: Elora can't tell who is speaking. Someone who had another person read the sentence would get that person's voice on their own translated messages.

## Before turning the saved voice on

Choose a speaker-verification and anti-spoofing provider, implement `verify_speaker` in `routers/voice_profiles.py`, test it against replayed and synthetic audio, and get legal review. A spoken code alone isn't proof of identity.
