# Decisions

| Decision | Why | Cost |
|---|---|---|
| One backend package instead of six services | One permission model and one transaction; small team | The API and voice sessions scale together until split. `worker` is already a separate process |
| PostgreSQL is the authority, Neo4j a copy | A graph outage or lag can't change who sees what | Two stores. PostgreSQL alone works if `NEO4J_URI` is empty |
| Permission rules are SQL predicates in `authz.py` | Pages, search and April can't disagree | Queries are longer |
| Relatives get everyday names, not exact ones: a mother's cousin is an uncle | "First cousin once removed" and "spouse's grandmother" are nobody's words for family | Two people can have the same name for different relations; the sentence beside it says how |
| Kinship is a plain algorithm | A language model would get "second cousin once removed" wrong with confidence | Terms are maintained by hand in four languages |
| Embeddings and full text in PostgreSQL | Permission joins happen inside the search | One very large network would need partitioning |
| Each client uploads its own call track | Speakers are certain, no diarisation guesswork, and consent is per person | If an app is killed mid-call its track is lost |
| April's voice loop is our own state machine | Needed exact control of interruption and of what was actually heard | No LiveKit Agents, TEN VAD or Smart Turn; speech detection is Sarvam's |
| Web refresh token lives in an httpOnly cookie | A script injection can't steal the session | A small Next.js route sits between the browser and the API |
| Sub-sections live in the address (`?view=`), from one list in `apps/web/lib/nav.ts` | Each can be linked to, and going back works. The menu and the row on each page can't disagree | A new sub-section needs a line in that list |
| `/april/suggestion` picks one relative to call | Uses the same permission checks and per-person limits as briefings, with no language model | It reads up to eight cached briefings |
| One pop-up for problems, with Close, on web and Android | People notice it, and it waits until it has been read. The same message is never stacked | It interrupts, so hints about a single form field stay beside the field |
| Marigold garland as Elora's identity, rani pink and marigold colours, Anek type | It means something at an Indian family occasion, and Anek is one family across all four scripts | It replaced a purple design the user had approved. That is kept at the tag `before-redesign` |
| Five places, the same on web and phone: Home, Chats, April, Family, Memories | Fourteen menu items made Elora feel like a dashboard | Calls, calendar and Echo are one step deeper |
| Notes are asked for as numbered plain lines, not JSON | With forced JSON the model returned empty, wrong or accusing notes | We parse the lines ourselves |
| Quarrels never become notes | A machine's summary of an argument, shown later, can restart it | April can't remind you of something agreed inside one, except dated plans |
| A search hit in a chat brings its neighbouring lines | Questions and answers are separate messages | Slightly more text per question. The same permission rule covers the extra lines |
| April's spoken turn ends when it has been heard | Speech arrives faster than it plays, so she couldn't be interrupted near the end | Depends on playback reports, with a clock as fallback |
| Family words are matched by sound | Paatti, paati and patti are the same word | Rare words could collide |
| App language and communication language are separate | Menus exist in four languages, but April speaks eleven, and many people read English menus and talk in another language | One more question at sign-up |
| The author, not the reader, allows chat translation | Their words go to Sarvam. Off until they say yes, and separate from April reading the chat | A reader waits until the relative switches it on |
| That permission is asked for once in a chat, not in Settings | Nobody found the switch, so relatives saw nothing translated. The question comes where it matters | A no is remembered; the switch is then in the chat's details |
| Readers choose automatic translation for chat and voice messages separately, and can ask for one message at any time | Some read both languages, or want to hear the real voice. A request is saved per person, so it stays and changes nothing for others | The author's permission still comes first, so asking can be refused |
| A chat's own translation switches come before the general ones, and are empty until used | One chat can differ without copying settings into every chat, and a change in Settings still reaches the rest | A chat switched by hand no longer follows Settings, and nothing resets it yet |
| A translated voice message is spoken from a sentence its author read aloud to allow it | A switch alone was a weak yes to copying a voice, and short messages had too little sound to copy | One encrypted recording is kept until they stop. We can't check who is speaking |
| `sarvam-translate:v1` translates chats; `mayura:v1` recognises the language of English letters and handles Indian words typed in them | Sarvam's language detection takes Tamil typed in English letters for English. On six English sentences Mayura's casual mode got one wrong, Sarvam Translate none | English text costs two calls |
| A friendship allows calling and writing, and nothing else | People asked for contact outside the family. Posts, the tree and April's briefings stay a family matter | Friends see each other's name, photo, bio and shared friends, not posts |
| Direct chats and calls check for a shared family or a friendship each time | Before, two people who had once chatted could go on after one left the family | Unfriending or leaving closes the private chat for new messages; old ones stay readable |
| People who aren't relatives are found only by the whole username. First usernames end in random digits | A search by name would let anyone browse strangers, and a bare first name could be guessed | You have to be told someone's username |
| A declined request is kept for 30 days, and the sender isn't told | Asking again and again is a way to pester | The sender sees that they can't ask yet, if they try |
| The server's daily AI limit is counted where requests leave for Sarvam, not where people ask | Background work such as embeddings and transcripts costs money too, and a per-person limit doesn't stop many sign-ups | One busy person can use up a small server's day for everyone |
| Each language has its own voice, chosen in code instead of one setting | One voice read all eleven languages, and Sarvam says voices aren't equally strong in each | Changing a voice needs an update, and April sounds like a different person in each language |
| April is given examples of everyday speech for each language | Asked only to be "warm and brief", she wrote newspaper Tamil | A longer instruction with each request |
| Rehearsal is open to anyone you have a one-to-one chat with | People also have hard talks with friends. It uses only the name you already see | Copying their style or voice still needs their own permission |
| A rehearsal partner's voice is asked for in the chat, and the spoken yes is the sample | The person sees who is asking and can answer or stop it in one place. One recording proves a fresh yes and gives the sound | We can't check who is speaking, so it is limited to one person's private rehearsals. Lines take longer than a stock voice |
| Their recording is kept encrypted and sent with each line; no voice is saved at Sarvam | Stopping only means deleting one file here | The sample is sent again for every line |
| Plans from chats go on the person's own calendar, not the family's | The family calendar shows everything to everyone | Two people who both use April each get their own entry |
| Writing down calls is a switch in each chat that covers only your own side | Being asked in every call was easily missed. One person can't agree for the other | If only one side is on, April knows half the talk |
| A quick model fills in a form before April answers | Fixed English rules missed Tamil requests and follow-ups such as "write that to him" | One more request per question |
| Prism decides whether a chat went badly before April looks for the words that show it | It gives a probability instead of text, was right on ten invented chats in English, Tamil and Hindi, and saves the longer request when a chat is calm | One more request for a tense chat. If Prism is down, April decides alone as before |
| Photographed pages become a story's text through a job, and the photos stay | Handwriting is misread sometimes, so the original must be there to check against | The words appear a few seconds after saving |
| Each person who tries the demo gets a private copy of the invented family, deleted after a day | A shared demo account would let strangers read each other's messages and spoil it for the next one. A copy is ordinary data behind the ordinary rules, so nothing in the app is faked | About 20 accounts and 3 MB of drawings per visitor until they are deleted |
| Copies of the demo reuse the meaning vectors of equal texts | Only the first copy costs requests to Sarvam | A lookup by text hash when a copy is made |
| Only friends in common are shown, never a full list | A list of someone's friends says a lot about them | None |
| Adding a relative also links who follows from it: full brothers and sisters share both parents, a child belongs to both partners, two parents are a couple | People expected it, and a tree with one link per person looked broken | It can be wrong, so these links are marked as worked out, stay "not confirmed", and can be removed. Nothing is worked out from private or questioned links, halves, steps or adoption |
| The tree refuses a couple, or two birth parents, who are brother and sister or parent and child. Cousins, and an uncle and niece, are allowed | Such a link is nearly always a mistake, often two relatives with one name. Families here do marry cousins and an uncle and niece | Couples entered before this rule stay until someone removes the wrong link |
| Asked what was said to someone, April reads the chat with that person instead of searching for their name | A name is mostly written in chats with others, so a search found those and told them as messages to that person | One more lookup for such questions |
| A husband or wife from another family joins by request, not automatically | A place in a family opens its posts, stories and chat, and lets its members call. Being related must not do that by itself | One extra tap on each side. After a refusal nobody in that family can ask again for a month |
| The server sends phone notifications to Firebase itself, not through Expo | One account to make instead of two, and one company fewer sees who writes to whom | We handle Google's sign-in and dead addresses ourselves |

## Changing the design safely

The redesign changed no data. Before it: tag `before-redesign` in git, and a database copy in `backups/` on the development computer, which git ignores.
