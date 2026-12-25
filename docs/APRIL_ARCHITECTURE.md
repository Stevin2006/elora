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
- **Choosing tools.** Rules in `orchestrator.py` and `retrieval.route` pick them. The model doesn't call tools.
- **Kinship, dates, commitments.** Computed or read from the database.
- **Actions.** Reminders, message drafts, calls and rehearsals come back as a card. Nothing happens until you confirm it.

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

## Tone

If you opt in, April Voice guesses at mood from your words, with sound only strengthening the guess. It changes how gently she replies to that one turn. It's never stored, logged or stated as fact.

## Limits

300 AI requests per person per day (`AI_DAILY_REQUEST_LIMIT`), 30 questions a minute.

`SERVER_DAILY_AI_LIMIT` caps requests to Sarvam for everyone together, by the Indian day. `provider.reserve()` counts each one just before it's sent: answers, embeddings, speech both ways, translation, copied voices, and every minute of an open voice line. One question usually takes several. Past the limit, April and translation say they're back tomorrow, background jobs wait until then, and chats and calls go on. Deleting a copied voice is never blocked. It counts requests, not rupees.
