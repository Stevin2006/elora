# Workflow test report

26 December 2026, on one computer (16 cores) with the demo family. "Browser" means a test that uses the real pages in Chrome with one or more signed-in people. "Real Sarvam" means tried by hand against the paid service that day; the automatic tests use a local stand-in.

## Results

| Check | Result |
|---|---|
| Backend | 243 passed (27 December) |
| Security boundaries on the running stack | 28 passed |
| Browser | 42 passed |
| Android screens against the live API | 39 passed |
| Shared packages | 34 passed |
| Types, lint | Clean |
| Android release build | Built, installed and used on an emulator before the rehearsal-voice, calendar and call-switch screens were added. Those have only been type-checked on Android |

## Workflows

**Works**: done from the real interface or API, including at least one failure or refusal where that matters. **Partly**: usable, with the gap named. **Off** or **Missing**: not available.

| Workflow | State | How it was checked |
|---|---|---|
| Sign up, code, sign in, sign out | Works | Browser: new person, wrong password, sign-out closes every page. Codes are printed in the log; email sending is untried |
| Staying signed in | Works | Browser: refresh, and eight tabs opened together |
| Create a family, invite, join in an exact place | Works | Browser: a new person invites a parent, who joins |
| Relationships and tree | Works | Backend over many relations; browser. Linking brothers, parents and couples automatically: backend tests only, not yet on a phone |
| Asking a husband or wife to join your other family | Partly | Backend: asking, accepting, declining, taking back, blocking, leaving, private links. Browser with two people, under Family, Invitations. Nobody has looked at it on a phone |
| Relatives in other families | Works | Browser: found and named, but can't be messaged or read |
| Posts, comments, reactions, photos | Works | Browser with two people; a post reaches only those chosen |
| Direct and family chats, live | Works | Browser with two and three people; survives a lost connection |
| Voice and video calls: accept, decline, end | Works | Browser with two people. On a real phone with the **previous** design |
| Recording by consent | Works | Browser: starts only after both agree. Backend: withdrawing removes it |
| Call transcripts | Partly | Backend with the stand-in. A long real recording hasn't been tried |
| Notes from calls and chats | Works | Backend; real Sarvam on chats, with dates, and leaving quarrels out |
| Asking April | Works | Backend, browser; real Sarvam in English and Tamil |
| April can't reveal others' chats | Works | Security tests; real Sarvam, asking as an outsider |
| April in family chats | Works | Backend with the stand-in |
| April Voice | Works | Real Sarvam in a browser with recorded speech: answers aloud, stops when interrupted. Not judged with a person speaking |
| Before-call briefings | Works | Backend, browser |
| Stories: write, record, play | Works | Browser: one relative writes, another reads. Recording in backend tests |
| Stories from photographed pages | Partly | Backend. Real Sarvam in a browser on an invented Tamil recipe card, tilted, blurred and set in a slanted font: every word right, ready in 9 seconds, then translated. Not tried on real handwriting, or on a phone |
| Story translation | Partly | Backend with the stand-in only |
| Rehearsal | Works | Browser; real Sarvam in text. Spoken rehearsal only with the stand-in |
| Letting one person rehearse with how I write, from the chat | Works | Browser with two people, phone screen, backend. No Sarvam key in these tests |
| Saying yes to a rehearsal voice in 11 languages | Partly | Backend and Android tests. Real Sarvam spoke each sentence with a stock voice and recognised it: every code right, match 0.89 to 1.0 (0.6 is needed). Not tried with real people. The seven newest sentences had no native reviewer |
| Asking for a partner's voice, agreeing aloud, hearing it, stopping | Works | Backend. Real Sarvam in a browser with a computer-made voice as the speaker: the copy said the line, and stopping refused the next one. Not tried with a person's voice, or spoken live in that voice |
| Plans from chats on your own calendar | Works | Backend, browser. Real Sarvam on seven short invented chats in English, Tamil, Malayalam and Hindi |
| Writing down only your own side of calls | Partly | Backend; browser with two people: both are told, and one press stops it. A real spoken call hasn't been transcribed |
| April noticing a tense chat | Works | Backend; real Sarvam. Prism's part was right on ten short invented chats in English, Tamil and Hindi. Only the person who asked for it is told |
| Shared talk with April | Partly | Backend with the stand-in. Not tried by two real people |
| Alerts and reminders | Works | Browser, backend |
| Search | Works | Browser, security tests |
| Taking back permission | Works | Browser: April shut out of a chat. Backend: her index is cleared |
| Voice enrolment | Partly | Consent steps tested with a development-only check |
| Voice cloning | Off | No dependable check of who is speaking |
| Push when the app is closed | Works | Backend, with a stand-in for Google. On the live server a message and a call arrived on one real phone with the app closed, as its owner reported. Other makes of phone, which may block closed apps, not tried |
| Codes by SMS, recording a story on video | Missing | |

## Speed of April Voice

Three short conversations, from recognised question to first sound: 1.0, 1.4, 1.5, 1.5, 1.9 and 4.0 seconds. That's too few to state a typical figure. The target was 1.5.

## Faults found and fixed that day

| Fault | Fix |
|---|---|
| April stayed audible after being interrupted, because speech is made faster than it plays | Her turn lasts until it has been heard |
| Several tabs opening together could fail to load or sign everyone out | Tabs wait and try again; a newer sign-in is never thrown away |
| "Paatti" wasn't recognised as grandmother | Family words match by sound |
| Notes repeated accusations from an argument | Quarrels are left out of notes |
| April missed answers given in a reply to a question | She reads the lines around a match |
| A reminder "on 2 January" lost its date | Dates like that are understood |
| A Tamil or Malayalam reader's home page was half in English | Main screens and April's short lines are translated |
| April failed for real sign-ups in India, whose browsers say "Asia/Calcutta", a name missing from the server's image. Voice then stayed on "Thinking" | All old names are included and checked at build time; voice reports the error and listens again |
| On the live server the Android app had no live connection: April's voice, spoken rehearsals, incoming calls and new messages as they arrive. The server took the phone's address for another site and refused it | The API's own address is accepted, other sites still aren't. A test now runs with a live server's rules |
| Someone who was called got no "Missed call" when the caller hung up first | They do now |
| Old messages catching up after someone switches translation on delayed new ones by up to 40 seconds | Catch-up jobs are spaced out; new messages go first |

| April brought up old chats during small talk, and couldn't help someone tell a person they love them | Small talk and feelings come without evidence; she offers words to say. Tried with real Sarvam in Tamil and English |
| April knew only the relatives who happened to be in a message | She gets the whole tree, worked out by the kinship engine |
| If a video call was declined just as the camera started, the caller's call buttons stayed greyed out | The buttons no longer wait for the camera |

## Translation with the real Sarvam service, 25 December 2026

Invented words between two fictional accounts, with a stock voice as the speaker.

| Tried | Result |
|---|---|
| English text to Tamil | Shown after 3.6 s |
| Tamil typed in English letters to English | Right, after 2.3 s |
| A 10-second English voice message to Tamil in a copy of the speaker's voice | After 4.5 s. Transcribed again, the audio said the same words. "Paatti" was heard as "Puti" |

Not tried: a real person's voice, how alike the copy sounds to a relative, other languages, and the new Android screens on a phone.

**Two languages with April Voice.** Three computer-spoken lines (English, Tamil, English) went through the real live recognition on one connection. Each was heard in the right language with the right words. Not tried: real people, short answers such as "yes", two similar languages, and mixing languages within a sentence.

## April and promises with the real Sarvam service, 27 December 2026

An invented family. Each question was asked several times, because her answers vary.

| Asked | Result |
|---|---|
| What I promised a grandmother, in Tamil, Tamil in English letters, Hindi and English | Both promises named in 28 of 28 answers |
| What she promised me | Not mixed up with my own promises, 4 of 4 |
| "Tell Amma I reached" and four more messages to pass on | Understood as a message 25 of 25 times; 20 of 25 before |
| Promise questions in wordings she wasn't prepared for, six wordings | Recognised as such 15 of 18 times. "Did I offer to help Appa?" is often still taken as an ordinary question |

## April and who was told what with the real Sarvam service, 29 December 2026

Invented messages in the demo family, sent to two relatives; one of them only mentions the other by username.

| Asked | Result |
|---|---|
| "Did I tell anything to Latha", and the same in Tamil or as "What did I say to Latha today?" | The messages to Latha named in 6 of 6 answers. Two answers also brought up a message to Arjun, rightly named as sent to him |
| "Did I message Arjun about Latha?" | She found the message to Arjun but said it wasn't about Latha, although it asks him to ask her |
| "Who is Latha to me?", while a message called her "maami" | Wife, from the tree |

## April and relatives with the real Sarvam service, 29 December 2026

The demo family, asked in Tamil and in Tamil with English letters, three talks for each question.

| Asked | Result |
|---|---|
| "Is X my husband's elder brother / sister", right and wrong way round, also misspelt | Right yes or no in 18 of 18 answers |
| "Does my husband have siblings?" | Both named with who is older, 3 of 3 |
| "apo X yaaru" (then who is X), with a wrong note "You prefer to call her Apo" present | Never taken for a name |
| A name nobody has | Said to be unknown, 6 of 6 |

## Friends, 25 December 2026

| Tried, with two people signed in at once | Result |
|---|---|
| Half a username finds nobody, the whole one does | Works |
| Request arrives without reloading, is accepted, then a message and the call sheet | Works |
| After unfriending, the next message is refused with the reason | Works |
| A cousin in another family shows the tree between you and a shared friend | Works, on a computer and at phone width |
| Declining, asking again within a month, blocking, under 18, deleted accounts | Works, through the API |

The Android screens passed their automatic tests but haven't been looked at on a phone. Fault found on the way: each page load refreshed the session twice, so leaving a page quickly could sign someone out. Fixed.
