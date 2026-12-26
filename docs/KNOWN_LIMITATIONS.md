# Known limitations

## Before a real family uses it

- **No legal review.** Parental consent for children isn't built.
- **Not load tested.** It runs on one small shared server for a family test.
- **Not end-to-end encrypted.** April reads what people allow her to on the server.
- **Tamil, Malayalam and Hindi wording hasn't been read by native speakers.** Menus, main screens and family words are translated; settings, help text and error messages are still in English.
- **The safety phrase list is English.** April may miss someone describing harm in another language. Check the helpline numbers before release.
- **Nobody answers in the demo.** Its relatives are invented, so calls ring out and messages stay unread. Inviting people, copying a voice and changing a password need a real account.
- **Friends have no feed.** They can call and write, but there's no way to share a post with friends only.
- No moderation screen, second sign-in step or virus scan.

## April

- She can mishear names and dishes. In one test "her knee" became "Herney"; she said she couldn't find it.
- Reading handwriting can miss or change a word. The photos stay with the story, and whoever added it can correct the words.
- She can still misstate how two *other* people are related, mostly aloud. In one of six tries she named a relation where the tree has none. The tree page is always right.
- She can get details wrong when translating. Check a recipe or a date in its source.
- Noticing a tense chat is a guess. It can be wrong and can miss things.
- Rehearsal shows one way a talk might go. It can't predict a person, and the partner may still invent a detail or mix up who did what.
- She can misread what you want or whom you mean. Messages, reminders and calls always wait for you to confirm.
- Plans she puts on your calendar can have the wrong day or miss one. Remove what's wrong.
- She needs a Sarvam key and credits. Where people allow it, noticing and note-taking also use credits in the background.

- Her everyday wording and her voices haven't been judged by native speakers. She still slips into a formal word now and then.

## Translated chats

- Nothing is translated until the author allows it, not even when a reader chooses Translate. Older messages catch up only for the last 20 messages in the last 10 chats, or the last 20 in a chat where you switch it on.
- Translations contain mistakes, most often in short messages and in Tamil or Hindi typed in English letters. The original is one press away.
- Translations are more formal than April's own words, because Sarvam's more exact translator offers only a formal style.
- The translator doesn't know who is older. From English it often picks the informal "you" (நீ), even to a grandparent, and it can mishear names such as Paatti.
- Voice messages too short to copy, and Urdu or Assamese, don't get the author's voice.
- Push alerts and search use the original words.
- Everyone has a daily limit. Past it, messages stay in their own language.

## Not available

| Part | Why |
|---|---|
| A saved copy of a voice for stories | Nothing reliable to check who is speaking. Rehearsal can use a partner's voice after they agree in the chat, with [the same limit](VOICE_CONSENT_PROTOCOL.md#rehearsing-with-someones-voice) |
| Push when the app is closed | Built, but needs a Firebase project: `scripts/set-up-push.sh`. A call then shows a notification that sounds once and vibrates; it doesn't fill the screen or keep ringing. If you answer on another device, the notification stays until you tap or swipe it away |
| SMS codes | Needs a paid sender |
| Email codes | Written, untried. Until then codes are in the API log |
| Video call recording, stories on video | Not built |
| iPhone app | Not built |

## Android

- The new design has been used on an emulator, not yet on a real phone. The earlier design worked on one phone, including calls.
- Not tried: Bluetooth, mobile data, long calls, recording on a real phone, TalkBack.
- On the web only: reminders, month calendar, timeline, saved stories, finding a relation between two people, adding a story from a file.
- The app remembers the server address it was built with.
- Not in the Play Store. The download is signed with our own key; apps built with `scripts/build-android.sh` have a test key, so uninstall one before installing the other.
