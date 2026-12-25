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

What was chosen, why and at what cost: [ARCHITECTURE_DECISIONS.md](ARCHITECTURE_DECISIONS.md).

## If parts are missing

| Missing | What happens |
|---|---|
| Sarvam key | April quotes sources without writing prose; voice, rehearsal and mediation say they're unavailable |
| Neo4j | Relationships are read from PostgreSQL |
| LiveKit | Calls can't start; everything else works |
| Worker | Messages and posts work; indexing, media processing, push and reminders wait |

`GET /health` reports which graph store and which April mode are in use.
