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

## Family tree

- A wide family opens small on a computer, so that all of it fits. Zoom in to read it.
- The tree leaves out "maternal" and "paternal" under a name. The window beside the tree says it in full.
- Links added before 27 December 2026 are completed only when someone runs `python -m elora.old_links --write` on the server (without `--write` it only lists them). Run it once: a worked-out link that somebody removed since would come back.
- A husband or wife from another of your families isn't added by itself: you ask with one tap, and they join once they accept. Only husbands and wives are suggested. For anyone else, choose them under Add a relative.
- Someone without an account can't be asked, so a relative from another family who isn't on Elora has to be added again as someone new.
- Names for relatives exist in English, Tamil, Malayalam and Hindi only. Speakers of the other seven languages see English. Some words vary by region and community, and nobody can change them in the app yet.
- A birth date can be set when adding someone, but not corrected on a screen afterwards.
- Someone with an account sets their own gender under Settings; nobody else can.
- Hiding a post from your mother's or father's side is settled when you post. It covers relatives the tree links to that parent; people with no known link still see it, and the choice can't be changed afterwards.
- A couple who are brother and sister can no longer be entered. Ones entered before 29 December 2026 stay until someone removes the wrong link.
- Two parents are taken for a couple when neither has another partner. Remove the link if that is wrong.

## April

- She can mishear names and dishes. In one test "her knee" became "Herney"; she said she couldn't find it.
- Reading handwriting can miss or change a word. The photos stay with the story, and whoever added it can correct the words.
- She can still misstate how two *other* people are related, mostly aloud. In one of six tries she named a relation where the tree has none. The tree page is always right.
- Asked what you told someone, she reads the latest eight messages in your chat with them, not voice messages or calls, and only what each writer lets her read. She can still say a message wasn't about a person it does mention.
- A wrong note about who is whose relative, made before 29 December 2026, is no longer used but stays under April, Remembered until you delete it.
- She gets who is whose brother or sister, and who is older, from the tree. In a longer answer she can still use a wrong family word for somebody she mentions in passing.
- An unknown name is recognised only in a short question such as "Who is Farhan?", in English letters.
- She can get details wrong when translating. Check a recipe or a date in its source.
- Noticing a tense chat is a guess. It can be wrong and can miss things.
- Rehearsal shows one way a talk might go. It can't predict a person, and the partner may still invent a detail or mix up who did what.
- Asked what you promised, she can miss one or take the question for an ordinary search, mostly when it is worded unusually.
- She can misread what you want or whom you mean. Messages, reminders and calls always wait for you to confirm.
- Asked what's new, she picks three things and leaves details for the relative to tell. She can pick a less useful one, or give a detail away. Ask for everything to hear it all.
- She can't delete a reminder for you. Change or remove them under April, Reminders.
- Plans she puts on your calendar can have the wrong day or miss one. Remove what's wrong.
- She needs a Sarvam key and credits. Where people allow it, noticing and note-taking also use credits in the background.

- Her everyday wording and her voices haven't been judged by native speakers. She still slips into a formal word now and then.

## Translated chats

- Nothing is translated until the author allows it, not even when a reader chooses Translate. Older messages catch up only for the last 20 messages in the last 10 chats, or the last 20 in a chat where you switch it on.
- Translations contain mistakes, most often in short messages and in Tamil or Hindi typed in English letters. The original is one press away.
- Translations are more formal than April's own words, because Sarvam's more exact translator offers only a formal style.
- The translator doesn't know who is older. From English it often picks the informal "you" (நீ), even to a grandparent, and it can mishear names such as Paatti.
- The chat asks each person once whether their words may be translated. After a no, the switch is in the details of any chat.
- Urdu and Assamese don't get the author's voice. Someone who switched their voice on before it asked for a recording gets a standard voice for very short messages; switching it off and on again fixes that.
- Push alerts and search use the original words.
- Everyone has a daily limit. Past it, messages stay in their own language.

## Not available

| Part | Why |
|---|---|
| A saved copy of a voice for stories | Nothing reliable to check who is speaking. Rehearsal can use a partner's voice after they agree in the chat, with [the same limit](VOICE_CONSENT_PROTOCOL.md#rehearsing-with-someones-voice) |
| A full ring when the app is closed | A call shows a notification that sounds once and vibrates; it doesn't fill the screen or keep ringing. A server without a Firebase project (`scripts/set-up-push.sh`) sends nothing to a closed app. If you answer on another device, the notification stays until you tap or swipe it away |
| SMS codes | Needs a paid sender |
| Email codes | Written, untried. Until then codes are in the API log |
| Video call recording, stories on video | Not built |
| iPhone app | Not built |

## Android

- The new design has been used on an emulator, not yet on a real phone. The earlier design worked on one phone, including calls.
- Not tried: Bluetooth, mobile data, long calls, recording on a real phone, TalkBack.
- On the web only: month calendar, timeline, saved stories, finding a relation between two people, adding a story from a file.
- The app remembers the server address it was built with.
- Not in the Play Store. The download is signed with our own key; apps built with `scripts/build-android.sh` have a test key, so uninstall one before installing the other.
