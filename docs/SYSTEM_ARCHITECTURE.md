# System architecture

```mermaid
flowchart LR
  web[Web app<br/>Next.js] --> api
  android[Android app<br/>Expo] --> api
  web & android <-->|audio, video| lk[LiveKit]
  web & android -->|signed upload links| s3[(S3 / MinIO)]
  subgraph elora[One Python package]
    api[API and WebSockets<br/>FastAPI]
    worker[Worker and scheduler<br/>Celery]
  end
  api --> pg[(PostgreSQL<br/>pgvector, full text)]
  api --> redis[(Redis)]
  api -.->|reads| neo[(Neo4j)]
  worker -->|projects| neo
  worker --> pg & redis & s3
  api & worker --> sarvam[Sarvam AI]
```

## How a change travels

```mermaid
sequenceDiagram
  participant App
  participant API
  participant PG as PostgreSQL
  participant W as Worker
  App->>API: Send a message
  API->>PG: Save message and outbox event together
  API-->>App: Saved
  API-->>App: Live update to everyone in the chat (Redis, WebSocket)
  W->>PG: Claim the event
  W->>PG: Index it if the author allows AI, send push, and so on
```

The outbox means a crash can't lose work: either both the change and its follow-up are saved, or neither is. Jobs re-read the current state, so running one twice is harmless. A failing job is retried with growing delays and parked as `FAILED` after five attempts.

## Where things are

| Path | Holds |
|---|---|
| `services/api/elora` | API, WebSockets, April, voice, jobs |
| `apps/web`, `apps/mobile` | The two clients |
| `packages/core` | Logic both clients share, including the offline message queue |
| `packages/api-client`, `packages/shared-types` | Typed client, generated from the API |
| `packages/design-tokens`, `packages/validation` | Colours, type, form rules |
| `infrastructure`, `database` | Deployment files, migrations, demo data |

## Decisions

| Decision | Why | Cost |
|---|---|---|
| One backend package instead of six services | One permission model and one transaction; small team | The API and voice sessions scale together until split. `worker` is already a separate process |
| PostgreSQL is the authority, Neo4j a copy | A graph outage or lag can't change who sees what | Two stores. PostgreSQL alone works if `NEO4J_URI` is empty |
| Permission rules are SQL predicates in `authz.py` | Pages, search and April can't disagree | Queries are longer |
| Kinship is a plain algorithm | A language model would get "second cousin once removed" wrong with confidence | Terms are maintained by hand in four languages |
| Embeddings and full text in PostgreSQL | Permission joins happen inside the search | One very large network would need partitioning |
| Each client uploads its own call track | Speakers are certain, no diarisation guesswork, and consent is per person | If an app is killed mid-call its track is lost |
| April's voice loop is our own state machine | Needed exact control of interruption and of what was actually heard | No LiveKit Agents, TEN VAD or Smart Turn; speech detection is Sarvam's |
| Web refresh token lives in an httpOnly cookie | A script injection can't steal the session | A small Next.js route sits between the browser and the API |
| A fixed left sidebar on computers, a five-tab dock on phones | The user asked for it after trying a dock everywhere. All 14 places are named and grouped, with Simulations and Reconnect folded under April | Takes 16rem of width. Phones reach the rest from Profile |
| Sub-sections live in the address (`?view=`), from one list in `apps/web/lib/nav.ts` | Each can be linked to, and going back works. The sidebar and the row on each page can't disagree | A new sub-section needs a line in that list |
| `/april/suggestion` picks one relative to call | Uses the same permission checks and per-person limits as briefings, with no language model | It reads up to eight cached briefings |
| One pop-up for problems, with Close, on web and Android | People notice it, and it waits until it has been read. The same message is never stacked | It interrupts, so hints about a single form field stay beside the field |

## If parts are missing

| Missing | What happens |
|---|---|
| Sarvam key | April quotes sources without writing prose; voice, rehearsal and mediation say they're unavailable |
| Neo4j | Relationships are read from PostgreSQL |
| LiveKit | Calls can't start; everything else works |
| Worker | Messages and posts work; indexing, media processing, push and reminders wait |

`GET /health` reports which graph store and which April mode are in use.
