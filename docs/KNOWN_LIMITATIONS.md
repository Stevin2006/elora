# Known limitations

## Before a real family uses it

- **No legal review.** Parental consent for children isn't built.
- **Not load tested.** It runs on one small shared server for a family test.
- **Not end-to-end encrypted.** April reads what people allow her to on the server.
- **Tamil, Malayalam and Hindi wording hasn't been read by native speakers.** Menus, main screens and family words are translated; settings, help text and error messages are still in English.
- **The safety phrase list is English.** April may miss someone describing harm in another language. Check the helpline numbers before release.
- No moderation screen, second sign-in step or virus scan.

## April

- She can mishear names and dishes. In one test "her knee" became "Herney"; she said she couldn't find it.
- She can get details wrong when translating. Check a recipe or a date in its source.
- Noticing a tense chat is a guess. It can be wrong and can miss things.
- Rehearsal shows one way a talk might go. It can't predict a person.
- She needs a Sarvam key and credits. Where people allow it, noticing and note-taking also use credits in the background.

## Not available

| Part | Why |
|---|---|
| Voice cloning | Nothing reliable to check who is speaking. The rehearsal partner uses a stock voice |
| Push when the app is closed | Needs a Firebase project |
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
