# April

April answers questions about your family from things you can already see, and says where each fact came from.

```mermaid
sequenceDiagram
  participant You
  participant O as Orchestrator
  participant T as Tools
  participant DB as PostgreSQL
  participant L as Sarvam
  You->>O: What did Kamala say about the wedding?
  O->>O: Work out type of question, dates, people named
  O->>T: Search as you
  T->>DB: Only rows you may see and April may read
  DB-->>O: Evidence S1, S2...
  O->>L: Rules, evidence as JSON, question
  L-->>O: Answer citing [S1]
  O->>O: Remove any citation that doesn't exist
  O-->>You: Answer and sources
```

## What the code does, not the model

- **Permission.** The model only receives evidence that has passed the SQL rules. It has no way to ask for more.
- **Choosing tools.** First the quick model fills in a small form: what you want (a chat, a fact, advice, a message, a reminder, a call, a rehearsal), about whom, words to search for, and any text or time. Code checks the form and picks the tools, which apply the same permission rules. The model never calls a tool. If the form is unusable, fixed English rules are used. Group chats skip this step.
- **Kinship, dates, commitments.** Computed or read from the database.
- **One model.** `sarvam-105b` does everything. For advice, promises and the family tree it thinks first; for speech, plain facts and filling in the form it answers at once with `reasoning_effort: "none"` (measured 29 December 2026: 0.5 s instead of 5 to 10 s, equally correct on four plain facts).
- **What's new.** She judges every post as waiting for you, serious, happy or small. The code picks three in that order and adds their sources. Happy news is hinted at, so there is something left to ask the relative.
- **Reminder days.** "In 4 days" and named days are worked out by code in English, Tamil, Malayalam and Hindi. A plan you mention gets a reminder the evening before. A correction changes the same reminder.
- **Actions.** Reminders, message drafts, calls and rehearsals come back as a card. Nothing happens until you confirm it.

## Helping, not reporting

April is told to work out what you're after and give an answer, an idea, the words to say or a small plan, and to read messages back only if you ask for that. For advice she gets what a briefing would say about the person, open promises and what is coming up. The last few lines of your talk go along, so "write that to him" works. This costs one more request to Sarvam per question, and took 0.5 to 1 second in trials.

Small talk and feelings come with no evidence at all, so there is nothing old for her to bring up. Asked how to tell someone something, such as "I love you", she offers words to say, whether or not the app knows that person.

## The family tree

A question about the tree, in any language, gives her the whole tree as one source (`get_family_tree`): everyone the asker may know of, how each is related to them, whose child or partner they are, and how many cousins, uncles and so on there are. The kinship engine works all of it out. For a named person it also lists how the others are related to *them*, and who isn't. It isn't used in group chats.

She also knows who your accepted friends are, so she can prepare a message to one. They get no briefing.

## How she talks

`prompts.everyday()` is added wherever April writes for a person: answers, voice, rehearsals, talks after an argument, summaries and drafts. It asks for the language as it is spoken at home, with examples of what to say and what to avoid for each of the eleven languages, and rules out stock assistant lines. In Tamil that means "நல்லா இருக்காங்க", not "நலமாக இருக்கிறார்". The examples haven't been checked by native speakers.

If the thinking model uses up its room before saying anything, the same question goes to the quicker conversation model.

## Text that tries to give April orders

Evidence is JSON-encoded, so text in a post can't close the block, and the instructions say to treat it as information only. The real protection is that the model has no tools and no access: at worst, a hostile post could produce a badly worded answer to someone who could already read that post.

## In group chats

Mentioning April works only if an admin turned April on in that chat. The answer uses that chat (authors who allow it, and only history every member can see), plus that family's own posts and events. Your private chats, memories and calls are never used.

## Without a Sarvam key

April runs in **extractive** mode: she lists what she found, with sources, and writes nothing of her own. The app labels it.

## Briefing before a call

Up to five items ranked by type, importance, age and nearness of dates: promises, things to follow up, recent posts, events, birthdays. It is private to the caller, can be switched off per person, and is cached for 15 minutes. Any change to either person clears the cache.

## Memories

With permission, April notes facts from a call or chat: plans, promises, things to follow up. The model sees numbered lines and answers with short plain notes that name a line; the code checks the line and works out the date. Arguments are left out. From a tense chat only promises and dated plans are kept. Each keeps the exact words it rests on and a confidence score; health facts need separate consent. You can correct or delete any of them. Deleting the source deletes memories that relied only on it.

She looks at a chat a while after it goes quiet, in one-to-one chats and in groups, for each person who switched her on there. Meals, visits, trips and appointments with a date go on that person's own calendar, with the hour if one was said. See [Privacy](PRIVACY_MODEL.md#your-own-calendar).

## Tone

If you opt in, April Voice guesses at mood from your words, with sound only strengthening the guess. It changes how gently she replies to that one turn. It's never stored, logged or stated as fact.

## Limits

300 AI requests per person per day (`AI_DAILY_REQUEST_LIMIT`), 30 questions a minute.

`SERVER_DAILY_AI_LIMIT` caps requests to Sarvam for everyone together, by the Indian day. `provider.reserve()` counts each one just before it's sent: answers, embeddings, speech both ways, translation, copied voices, and every minute of an open voice line. One question usually takes several. Past the limit, April and translation say they're back tomorrow, background jobs wait until then, and chats and calls go on. Deleting a copied voice is never blocked. It counts requests, not rupees.
