# Elora

**Closer hearts. Timeless bonds.**

A private social network for families, on the web and Android, with an assistant called April who helps people call and talk to their real relatives more.

- **Roots**: a family tree across several families that works out exactly how any two people are related
- **Moments and Connect**: a feed, chats, audio and video calls
- **April**: answers from what you're allowed to see, with sources, and suggests what to ask before a call
- **Heritage**: family stories recorded, transcribed and translated
- **Rehearse and Reconnect**: practise a hard conversation; cool down after an argument

Interface in English, Tamil, Malayalam and Hindi.

## Start

You need Docker, plus `uv` for the demo data.

```bash
cp .env.example .env
```
```bash
docker compose up -d --build
```
```bash
(cd services/api && uv sync) && scripts/dev.sh python database/seeds/demo.py
```

Open http://localhost:3000 and sign in with an account from `database/seeds/demo_accounts.json`. Everyone in it is invented.

Everything except April's writing and speech works without any key. For those, put a Sarvam AI key in `.env` as `SARVAM_API_KEY`.

## What works today

[docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md) says what's finished, what's a stand-in and what hasn't been tested. In short: the web app and backend are tested end to end. The Android app builds its bundle and its screens are tested, but **it hasn't run on a phone**. April **hasn't been tried against the real Sarvam service**.

## Read more

| | |
|---|---|
| [Demo script](docs/HACKATHON_DEMO.md) | [Requirements](docs/PRODUCT_REQUIREMENTS.md) |
| [Architecture](docs/SYSTEM_ARCHITECTURE.md) | [Database](docs/DATABASE_SCHEMA.md) |
| [Family graph](docs/FAMILY_GRAPH.md) | [API](docs/API_REFERENCE.md) |
| [April](docs/APRIL_ARCHITECTURE.md) | [Retrieval](docs/RAG_PIPELINE.md) |
| [Voice and calls](docs/VOICE_PIPELINE.md) | [Voice consent](docs/VOICE_CONSENT_PROTOCOL.md) |
| [Rehearsal](docs/SIMULATION_ENGINE.md) | [Reconnect](docs/RECONCILIATION_ENGINE.md) |
| [Security](docs/SECURITY_MODEL.md) | [Privacy](docs/PRIVACY_MODEL.md) |
| [Running and deploying](docs/DEPLOYMENT.md) | [Testing](docs/TESTING.md) |
