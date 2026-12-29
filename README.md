<p align="center"><img src="docs/screenshots/home.webp" alt="Elora's home page: relatives hang from a marigold garland, and April suggests calling Raghavan because his birthday is in 12 days" width="860"></p>

<h1 align="center">Elora</h1>
<p align="center"><b>Closer hearts. Timeless bonds.</b><br>A private place for one family, across homes, cities and languages. Built for "Call Family More".</p>
<p align="center"><a href="https://elora.jerrycomputers.com/welcome"><b>Try the demo</b></a> · <a href="https://github.com/Stevin2006/elora/releases/download/android/elora.apk"><b>Download for Android</b></a></p>
<p align="center">No account needed: open the link and press <b>Try the demo</b>. You get your own copy of an invented family for a day.</p>
<p align="center"><b>Works in 10 Indian languages and English:</b><br>தமிழ் · हिन्दी · മലയാളം · తెలుగు · ಕನ್ನಡ · বাংলা · मराठी · ગુજરાતી · ਪੰਜਾਬੀ · ଓଡ଼ିଆ · English</p>
<p align="center"><a href="#the-problem">Problem</a> · <a href="#a-walk-through-elora">Walk through</a> · <a href="#languages">Languages</a> · <a href="#get-the-app">Get the app</a> · <a href="#start-it-yourself">Start</a> · <a href="#april-and-sarvam-ai">April and Sarvam</a> · <a href="#privacy-and-consent">Privacy</a> · <a href="#how-its-built">Architecture</a> · <a href="#testing">Testing</a> · <a href="docs/HACKATHON_DEMO.md">Demo and pitch</a> · <a href="docs/KNOWN_LIMITATIONS.md">Limits</a></p>

## The problem

Most of us mean to call home. Then it's late, or we can't think what to say beyond "Have you eaten?", or the last call ended badly. Family chats fill with forwards, grandparents' stories go unrecorded, and cousins become strangers.

## What Elora does

Elora gives you a person to call and something real to ask them. An assistant called **April** remembers what your family lets her remember: the knee check-up, the promised photos, the birthday lunch. Then she gets out of the way, because the call is the point.

Everything else supports that: a family tree that knows exactly how you're related, chats and calls, stories in the teller's own words, and quiet help before or after a hard conversation.

## A walk through Elora

Open any part. Every picture is the running app, with an invented family.

<details open><summary><b>1. Know who to call, and what to ask</b></summary><br>

Your relatives hang on a garland, and April suggests one to call today, with the reason. Before a call, April lists a few things worth asking about, each with where it came from. Only you see it.

<img src="docs/screenshots/before-call.webp" alt="Before calling Kamala: her recipe, her knee check-up and the photos Ananya promised" width="820">
</details>

<details><summary><b>2. See how everyone is related</b></summary><br>

The tree covers several families at once and follows marriages, adoption and step-relations. "Your maternal grandmother's sister's son's wife" is an aunt, மாமி in Tamil. That is worked out by an algorithm, never guessed by a language model, and shown in English, Tamil, Malayalam or Hindi.

<img src="docs/screenshots/tree.webp" alt="Three generations of the Iyer and Menon families" width="820">

You can find a cousin in a family you've never met. Being related still doesn't let you read what they post.
</details>

<details><summary><b>3. Ask April, in your own language</b></summary><br>

She answers only from what you're allowed to see, and each fact links to its source.

<img src="docs/screenshots/april.webp" alt="April answers a question about Paatti's knee with two sources" width="560"> <img src="docs/screenshots/phone-april-tamil.webp" alt="April gives a grandmother's recipe in Tamil" width="250">
</details>

<details><summary><b>4. After an argument</b></summary><br>

If you've turned check-ins on, April may notice that a chat became tense. She tells you alone, says she could be wrong, and never takes a side. The other person isn't told.

<img src="docs/screenshots/checkin.webp" alt="A private note above a chat: some words may have hurt" width="820">
</details>

<details><summary><b>5. Practise the hard conversation first</b></summary><br>

Every one-to-one chat has Rehearse. The partner is simulated and labelled on every line. What you say never reaches the real person. You can ask them, in the chat, to let you hear it in a copy of their voice; they agree by reading a sentence aloud, and can stop it any time.

<img src="docs/screenshots/rehearsal.webp" alt="Practising how to tell Suresh about leaving a job, with a labelled simulated reply" width="820">
</details>

<details><summary><b>6. Keep the stories</b></summary><br>

Record a grandparent, write it down, or photograph the page: a recipe card, a letter, a diary. Elora types out the words, translates them and keeps them with the teller's name, next to the original.

<img src="docs/screenshots/from-paper.webp" alt="A photographed recipe card in Tamil, typed out below, with the choice to read it in another language" width="560">

<img src="docs/screenshots/stories.webp" alt="Family stories, including a recipe in Tamil" width="820">
</details>

<details><summary><b>7. On a phone, light or dark, in Tamil</b></summary><br>

<img src="docs/screenshots/phone-home.webp" alt="Home on a phone" width="200"> <img src="docs/screenshots/phone-tamil.webp" alt="Home in Tamil" width="200"> <img src="docs/screenshots/phone-tree.webp" alt="Family tree on a phone" width="200"> <img src="docs/screenshots/phone-chat-dark.webp" alt="A chat in dark mode" width="200">
</details>

### All the features

| Together | Family | April | Memory |
|---|---|---|---|
| Feed with photos, video, voice notes and polls | Tree across several families | Questions with sources | Stories recorded, written or read from handwritten pages |
| Direct, family and group chats, live | Exact kinship in four languages | Things to ask before a call | Transcripts and translations |
| Voice and video calls | Find how any two people are related | Voice conversation you can interrupt | Family timeline |
| Events, birthdays, reminders | Relatives in other families, if they allow it | Notes from calls, by consent | Voice archive |
| Messages and voice notes in each reader's language | Eleven languages for April and chats | An AI copy of the sender's own voice, if they allow it | Original always kept |
| Friends outside the family, found by username | See the tree between you and any relative | No briefings about friends, only family | Friends in common |
| Search and alerts | Invitations into an exact place in the tree | Rehearsals, check-ins and shared talks | Saved stories |

[docs/WORKFLOW_TEST_REPORT.md](docs/WORKFLOW_TEST_REPORT.md) says how each was tested and what isn't finished.

## Languages

**Elora works in 10 Indian languages and English.** Each person chooses their own, so a grandmother can write in Tamil and her grandson can read it in Hindi.

| Language | Write to April | Talk with April and hear her | Chats translated, voice messages too | Rehearse a hard talk | Menus, family words and stories |
|---|:-:|:-:|:-:|:-:|:-:|
| **Tamil** · தமிழ் | Yes | Yes | Yes | Yes | Yes |
| **Hindi** · हिन्दी | Yes | Yes | Yes | Yes | Yes |
| **Malayalam** · മലയാളം | Yes | Yes | Yes | Yes | Yes |
| **Telugu** · తెలుగు | Yes | Yes | Yes | Yes | – |
| **Kannada** · ಕನ್ನಡ | Yes | Yes | Yes | Yes | – |
| **Bengali** · বাংলা | Yes | Yes | Yes | Yes | – |
| **Marathi** · मराठी | Yes | Yes | Yes | Yes | – |
| **Gujarati** · ગુજરાતી | Yes | Yes | Yes | Yes | – |
| **Punjabi** · ਪੰਜਾਬੀ | Yes | Yes | Yes | Yes | – |
| **Odia** · ଓଡ଼ିଆ | Yes | Yes | Yes | Yes | – |
| **English** | Yes | Yes | Yes | Yes | Yes |

- **Two choices per person.** One language for the menus, another for April and chats. Someone can keep English menus and still talk with April in Telugu.
- **Tamil typed in English letters works too**, such as "Paatti enna sonnanga?" Chats written this way are translated, and April understands questions.
- **Spoken, not bookish.** April is told to write the way people talk at home, and has a voice for each language.
- **Family words stay.** The tree shows அத்தை beside "paternal aunt", and does the same in Malayalam and Hindi.
- **Only with the writer's permission.** Chats are translated once their author allows it, and the original stays one press away.

Set yours under **Settings**, or when you sign up. Tamil has been tested most. Which checks were done in which language is in the [workflow report](docs/WORKFLOW_TEST_REPORT.md).

## Get the app

**Just looking?** Open [elora.jerrycomputers.com](https://elora.jerrycomputers.com/welcome) and press **Try the demo**. You step in as Ananya, with four things to try on her home page. Nobody else sees your copy, and nobody answers calls or messages in it.

**Android 8 or newer:** [download elora.apk](https://github.com/Stevin2006/elora/releases/download/android/elora.apk) and open it. Android asks once to allow installing from your browser; Play Protect may warn, because Elora isn't in the Play Store. To update, download it again and install over the old one.

**iPhone or computer:** open [elora.jerrycomputers.com](https://elora.jerrycomputers.com).

For your own family, you need an email address to sign up. The app connects to `api.elora.jerrycomputers.com`, a small server for a family test.

GitHub builds the app again whenever its code changes on `main`: [![Android app](https://github.com/Stevin2006/elora/actions/workflows/android.yml/badge.svg)](https://github.com/Stevin2006/elora/actions/workflows/android.yml)

## Start it yourself

You need Docker, and [`uv`](https://docs.astral.sh/uv/) for the demo family.

```bash
cp .env.example .env
```
```bash
docker compose up -d --build
```
```bash
(cd services/api && uv sync) && scripts/dev.sh python database/seeds/demo.py
```

Open http://localhost:3000. For April's writing and speech, put a [Sarvam AI](https://www.sarvam.ai) key in `.env` as `SARVAM_API_KEY` and run `docker compose up -d api worker`. This uses Sarvam credits. Without a key everything else works, and April shows matching quotes instead of writing.

| Demo account | Who | Try |
|---|---|---|
| `ananya@example.com` | Works in Bengaluru, on both sides of the family | Start here |
| `kamala@example.com` | Her grandmother, reads Tamil | Answer Ananya's call in a second browser |
| `suresh@example.com` | Her father, after last night's argument | See that he isn't told |
| `ammini@example.com` | Her other grandmother, reads Malayalam | The app in Malayalam |

The shared password is in [`demo_accounts.json`](database/seeds/demo_accounts.json). All 20 people are invented.

To let people look around without an account, set `DEMO_VISITS_PER_DAY` in `.env`. The welcome page then shows **Try the demo**, which opens a private copy of this family for a day.

<details><summary><b>Settings</b></summary><br>

`.env.example` explains every setting. The ones you may need:

| Setting | For |
|---|---|
| `SARVAM_API_KEY` | April's writing, speech and search by meaning |
| `NEXT_PUBLIC_API_URL`, `WEB_ORIGIN` | Using another address. `scripts/set-address.sh` sets them for your network |
| `SMTP_*` | Sending sign-in codes by email. Otherwise they're printed in the API's log |
</details>

<details><summary><b>Android app for your own server</b></summary><br>

```bash
scripts/set-address.sh
```
```bash
scripts/build-android.sh
```

The installable file appears in `apps/mobile/apk`. The phone must be on the same network. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
</details>

<details><summary><b>Putting it on a server</b></summary><br>

[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) has a production configuration with nginx. [docs/FAMILY_SERVER.md](docs/FAMILY_SERVER.md) is the smaller setup that runs the family test.
</details>

## April and Sarvam AI

| Sarvam product | Model | What it does in Elora |
|---|---|---|
| Chat | `sarvam-105b` | Answers, notes from calls and chats, rehearsal partner, calm rewording |
| Chat for conversation | `sarvam-105b`, without thinking | Replies in a spoken conversation, plain facts, choosing what news to tell |
| Speech to text | `saaras:v4` | April Voice, call transcripts, recorded stories |
| Text to speech | `bulbul:v4-flash` | A voice made for each of the eleven languages, and a different one for the rehearsal partner. Punjabi uses `bulbul:v3` for April |
| Embeddings | `embeddinggemma-2` | Search by meaning across four languages |
| Translation | `sarvam-translate:v1` | Stories and chats in the reader's language |
| Translation of Indian words typed in English letters | `mayura:v1` | Chats in the reader's language |
| Document AI | `/doc-ai/v1/job/parse` | Reads photographed recipe cards, letters and diaries into stories the family can search and translate |
| Prism (Decisions API) | `sarvam-prism` | Before April says a chat went badly, Prism gives the odds that it didn't. She speaks up only if both agree, so there are fewer false alarms |
| Voice cloning | `/voices/clone` with a sample | Translated voice messages in the sender's own voice, if they read a sentence aloud to allow it. Sarvam isn't asked to save a voice |

All of it goes through one file, [`provider.py`](services/api/elora/april/provider.py).

```mermaid
sequenceDiagram
  participant You
  participant E as Elora
  participant DB as Database
  participant S as Sarvam
  You->>E: What did Paatti say about her knee?
  E->>DB: Search only what you may see and April may read
  DB-->>E: A call transcript, a chat message and its reply
  E->>S: Question and those lines
  S-->>E: Answer that names its sources
  E->>E: Drop any source that doesn't exist
  E-->>You: Answer, with links to open
```

April can prepare a reminder, a message or a call. She can't send one: you confirm it.

## Privacy and consent

```mermaid
flowchart TD
  a[A message is written] --> b{Did its author let April<br/>read this chat?}
  b -->|no, the default| c[April never stores or sees it]
  b -->|yes| d[It can be searched]
  d --> e{Is the person asking<br/>in this chat?}
  e -->|no| f[Never found]
  e -->|yes| g[Can be used, with a link to it]
  d --> h[Author changes their mind] --> c
```

- **Being related grants nothing.** It shows a name and a relationship, not posts or messages.
- **Friends can call and write, nothing more.** Both sides agree first, and you can stop strangers finding you.
- **These rules are in the database queries**, not in a prompt, so April can't be talked out of them.
- **Recording a whole call needs everyone.** You can also let April write down just your own side of calls in a chat. Everyone in the call sees that it's on.
- **A copy of a voice needs that person's own spoken yes.** It names one person and one use, and is always labelled. Elora can't check who is speaking, so a saved voice for stories stays switched off.
- **Plans April finds go on your own calendar.** The family sees them only if you share them.
- **When someone describes harm**, April stops suggesting contact and shows helplines.
- **Not end-to-end encrypted.** April reads what people allow her to on the server.

More in [Privacy](docs/PRIVACY_MODEL.md), [Voice consent](docs/VOICE_CONSENT_PROTOCOL.md) and [Security](docs/SECURITY_MODEL.md).

## How it's built

```mermaid
flowchart LR
  web[Web<br/>Next.js] & android[Android<br/>Expo] --> api[API<br/>FastAPI]
  web & android <-->|calls| lk[LiveKit]
  api --> pg[(PostgreSQL<br/>text and meaning search)]
  api --> redis[(Redis)]
  worker[Worker<br/>Celery] --> pg & s3[(Files<br/>MinIO)]
  worker -->|copies the tree| neo[(Neo4j)]
  api & worker --> sarvam[Sarvam AI]
```

| Folder | Holds |
|---|---|
| `services/api/elora` | API, April, calls, jobs |
| `apps/web`, `apps/mobile` | The two apps |
| `packages` | Shared colours, types, words and logic |
| `database`, `tests` | Migrations, shared demo accounts, security and browser tests |

[System architecture](docs/SYSTEM_ARCHITECTURE.md) · [Decisions](docs/ARCHITECTURE_DECISIONS.md) · [April](docs/APRIL_ARCHITECTURE.md) · [Search](docs/RAG_PIPELINE.md) · [Family graph](docs/FAMILY_GRAPH.md) · [Voice](docs/VOICE_PIPELINE.md) · [Rehearsal](docs/SIMULATION_ENGINE.md) · [Reconnect](docs/RECONCILIATION_ENGINE.md) · [Database](docs/DATABASE_SCHEMA.md) · [API](docs/API_REFERENCE.md)

## Testing

| Check, 26 December 2026 | Result |
|---|---|
| Backend | 221 passed |
| Security boundaries on the running stack | 28 passed |
| Browser, with up to three people at once | 38 passed |
| Android screens against the live API | 39 passed |
| Shared packages | 34 passed |

Automatic tests use a stand-in for Sarvam. Questions, notes, rehearsal and April Voice were also tried against the real service. [The workflow report](docs/WORKFLOW_TEST_REPORT.md) lists every workflow, what was only partly tested, and the faults found.

Commands and stand-ins are in [docs/TESTING.md](docs/TESTING.md).

## What to know before relying on it

This is a working prototype, not a finished service. Tamil, Malayalam and Hindi wording needs native readers. Push notifications, SMS codes and voice cloning aren't available. It hasn't been load tested or legally reviewed. The full list is in [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md).
