# Voice

## April Voice

```mermaid
stateDiagram-v2
  [*] --> LISTENING
  LISTENING --> USER_SPEAKING
  USER_SPEAKING --> THINKING: finished speaking
  THINKING --> ASSISTANT_SPEAKING: first sentence ready
  ASSISTANT_SPEAKING --> LISTENING: done
  ASSISTANT_SPEAKING --> INTERRUPTED: you speak
  THINKING --> INTERRUPTED: you speak
  INTERRUPTED --> USER_SPEAKING
  LISTENING --> RECONNECTING: speech service dropped
  RECONNECTING --> LISTENING
  LISTENING --> ENDED
```

1. The app streams microphone audio (16 kHz) to `/ws/april-voice`.
2. Sarvam's realtime recognition returns partial and final text.
3. April waits 0.05 s if the sentence sounds complete, 0.25 s if unclear, 0.9 s if it ended on something like "and".
4. The usual retrieval runs, then the reply streams from the model.
5. Each finished sentence goes to speech at once, so she starts before the whole reply is written.

**Two languages.** A person can choose a second language in Settings. Recognition then works out the language of each thing said (`language_code=auto`), and April answers in it. If it hears a third language, she keeps the one before. Sarvam stays with the first language it hears, so the server sends `config.update` after every sentence to make it listen afresh.

**Voices.** `provider.VOICES` holds two stock voices for each language: April's, and the rehearsal partner's, which never sounds like hers. Almost all are Bulbul v4 Flash voices recorded for that language. Sarvam ranks voices only for English and Hindi; for the others we took its conversational or customer-care voices. It has no such woman's voice for Punjabi, so April uses the Bulbul v3 voice recommended for it. A typed answer that is read aloud uses the voice of the language it is written in. On 25 December 2026 each voice said one line and Sarvam's own recognition got the words back. That checks clarity, not how pleasant they sound.

**A partner's own voice.** In a rehearsal they agreed to, `rehearsal_voice.speak_line` sends each sentence with their recording to Sarvam's streaming clone endpoint. In three real tries, sound started after 1.4 to 1.6 s.

**Interrupting.** Every reply has a number. When you speak, the number changes and any late audio with the old one is thrown away. The saved conversation holds only the sentences you actually heard.

**On Android** this is half-duplex: while April speaks the microphone sends silence, and you tap to interrupt. Phone echo would otherwise make her interrupt herself.

Each stage is timed (`elora_voice_stage_seconds` in Prometheus). The median target is 1.5 s. **It hasn't been measured**, because that needs a real Sarvam key.

## Calls

When someone has switched on "Write down my calls here for April", only their device records, and only its own microphone (`recording.mine`). Everyone in the call sees whose side is written down.

Audio and video go through LiveKit. The API creates the room and issues a short token only to people in the chat. A call rings for a limited time, and a sweep closes calls whose participants vanished.

```mermaid
sequenceDiagram
  participant A as Caller
  participant API
  participant B as Relative
  A->>API: Ask to record, with a reason
  API-->>B: Request shown, nothing recorded yet
  B->>API: Agrees, choosing what for
  API-->>A: Recording active
  Note over A,B: Each app records only its own microphone
  B->>API: Withdraws
  API-->>A: Recording stops for both
```

Four separate permissions: recording, transcription, AI memory and health memory. After the call each track is transcribed on its own, so speaker names are certain. Memories are then extracted for each person who allowed it. Withdrawing later deletes that person's recording and transcript lines, and everyone's memories from that call.

## Stories

Recordings are split with ffmpeg and transcribed in pieces under Sarvam's 30-second limit. The narrator's own words stay as the original; summaries and translations are marked as made by AI.
