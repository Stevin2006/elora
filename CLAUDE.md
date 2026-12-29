# Elora

Private family network: FastAPI backend, Next.js web, Expo Android. Assistant is April (Sarvam AI). Current state and gaps: `docs/IMPLEMENTATION_STATUS.md`, `docs/WORKFLOW_TEST_REPORT.md` and `docs/KNOWN_LIMITATIONS.md`; update them after each milestone. Decisions go in `docs/ARCHITECTURE_DECISIONS.md`.

## Commands

- Stack: `docker compose up -d --build`. API 8000, web 3000, Postgres 5440, Redis 6390, Neo4j 7690, MinIO 9010
- Backend tools run through `scripts/dev.sh`, e.g. `cd services/api && ../../scripts/dev.sh pytest -q -n 4 --dist loadfile`
- Lint: same folder, `../../scripts/dev.sh ruff check elora tests ../../database ../../scripts ../../tests/security`
- Android app: `scripts/build-android.sh` (phone) or `scripts/build-android.sh x86_64` (emulator)
- Family server: `scripts/deploy-family.sh root@server`, see `docs/FAMILY_SERVER.md`. GitHub builds the public APK (`.github/workflows/android.yml`) for `api.elora.jerrycomputers.com`
- Clients: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm e2e`, `pnpm --filter @elora/mobile bundle`
- After changing API shapes: `pnpm types`, then `scripts/dev.sh python scripts/generate-docs.py`
- "Too many attempts" in tests: `scripts/reset-login-limits.sh`
- Demo data: `scripts/dev.sh python database/seeds/demo.py --reset`. The people are in `elora/demo/family.py`

## Rules

- Permission lives in `elora/authz.py` as SQL predicates. Routers, search and April all use them. Never fetch first and filter afterwards, and never put a permission or consent rule in a prompt.
- Being related grants nothing. Chat membership doesn't mean April may read it: that is `conversation_members.ai_consent`, per author.
- Direct messages and calls need `authz.can_contact`: a shared family or an accepted friendship. A friend sees no posts, tree or briefings. Strangers are found by exact username only (`authz.profile_visible`).
- Check consent with `consent.active()` at the moment of use; never cache it.
- Two languages per person: `preferred_language` for menus (4), `communication_language` for April and chats (11). Chat translation is `elora/translation.py`; the author's consent decides (asked once in the chat, `translation.allow`), and it never opens a chat to April.
- A reader sees a translation when `translation.wanted()` says so: automatic for that kind of message, or asked for with Translate. A chat's own switch (`conversation_members.auto_translate_*`, empty = follow Settings) comes first. Use it in every query that shows or makes one.
- Kinship comes from `kinship/engine.py`, never from a model. A note that says who is whose relative is dropped (`retrieval.says_kinship`). `problems_with` refuses couples who are close blood relatives; cousins and uncle-niece are allowed on purpose.
- Where people stand in the tree is `arrange` in `packages/core/src/tree-layout.ts`, for web and Android. Its result may not depend on the order people come in.
- Facts about two relatives are worked out in `tools.between`, an unknown name in `tools.unknown_name`; both reach April as `turn.about`. Don't leave either to the prompt.
- Every message April sees says who it was written to (`Evidence.to`). "What did I tell X" reads the chat with X (`retrieval.chat_with`).
- April proposes; the user confirms. No tool sends, calls or shares.
- Side effects go through `infra.enqueue` in the same transaction. Job handlers re-read state and must be safe to run twice.
- Don't log message text, transcripts, audio or tokens.
- Without a key or provider, say the feature is unavailable. Don't fake it.
- Anything April writes for a person gets `prompts.everyday()`, so she uses the spoken form of the language. Stock voices come from `provider.VOICES`, one pair per language; Bulbul v4 and v3 refuse each other's names.
- No endpoint may speak arbitrary text in a cloned voice.
- Permission to copy a voice is a new sentence read aloud: `spoken_yes.py`, for rehearsals and for one's own translated voice messages.
- A partner's voice in a rehearsal comes only from `rehearsal_voice.speak_line`, after their spoken yes in the chat.
- What April finds in a chat or call goes on that person's own calendar (`retrieval.my_plans`), never straight to the family's.
- A call is captured per person: `recording.mine` tells a device whether to record its owner's microphone.
- A story read from paper (`text_origin` READ) keeps its photos: the words are a computer's reading. The order of the pages is only in the `story.process` job.
- A check-in needs Prism (`provider.decide`) and April to agree. If Prism is down, April decides alone.
- Every request to Sarvam goes through `provider.reserve()`, which holds the server's daily limit. A new call that skips `_send` must call it itself.
- Take Sarvam model names and parameters from its documentation, not memory.
- "Try the demo" (`elora/demo/visits.py`) gives each visitor their own copy, marked by `users.demo_id`. Anything new that reaches people outside it, or an outside service, takes `OwnAccount` instead of `Me`.
- Test data must be invented. Never commit `.env`.

## Traps

- On an NTFS drive Linux lists some package links as files. `apps/mobile/metro.config.js` corrects this for Metro; don't remove it. Turbopack doesn't work there, hence `--webpack`.
- `localhost` in `.env` means the phone itself on Android. `scripts/set-address.sh` sets the network address; the app must then be rebuilt.
- Android native code of our own is in `apps/mobile/modules/call-service` (keeps the call's microphone on when the app is left).
- LiveKit's `adaptiveStream` leaves video black after returning to the Android app; `lib/call.ts` pauses video itself.
- Choose earpiece or speaker with `AudioSession.configureAudio` before `startAudioSession`. `selectAudioOutput` right after starting is ignored, and the loudspeaker wins.
- React Native packages are pinned in `pnpm-workspace.yaml` overrides; Expo decides the versions.
- `apps/mobile/android` is generated. Change `app.config`/plugins instead.
- API `link` fields use web paths. On Android open them with `go()` from `components/parts.tsx`, which maps `/tree` to `/roots`.
- Expo replaces `fetch` in Jest; `test/before.js` and `test/setup.ts` put Node's back. expo-router's test kit fakes the clock, so use the `until` helper instead of `waitFor`.
- With `SARVAM_API_KEY` in `.env`, browser and Android tests make real, paid calls. Start the API with an empty key for tests.
- Ask the model for notes as numbered plain lines, not forced JSON: JSON came back empty, wrong or accusing. Quarrels never become notes.
- Sarvam makes speech faster than it plays. April's voice turn ends when the client reports it played, not when `reply_done` is sent.
- Sarvam's `vad.speech_start` means a sound, not a person. Only a transcript with words in it may interrupt April (`voice.py`, `_words`); otherwise a fan or a cough silences her on phones.
- Refresh tokens rotate, and browsers offer `navigator.locks` only on https and localhost, so tabs retry in `lib/session.ts`. Don't clear the cookie on a 401.
- Sarvam's language detection calls Tamil in English letters English. `translate_chat` asks `mayura:v1` with `auto` instead, then translates real English with the more exact `sarvam-translate:v1`.
- Sarvam's live recognition says `or-IN` for Odia (everything else `od-IN`), and with `auto` keeps the first language it heard until a `config.update`.
- Browsers in India report `Asia/Calcutta`, which Debian leaves out of its list; the `tzdata` package has it. The computer running the tests may know more zones than the image does.
- If the computer changes network, run tests with `LIVEKIT_INTERNAL_URL=http://localhost:7880`. If the drive's name changes, use `scripts/dev.sh python -m pytest`.
- `scripts/dev.sh` loads `.env` last, so `DATABASE_URL=... scripts/dev.sh alembic` still changes the development database. Set the address after loading `.env`, and print it first.
- `ruff --fix` strips the needed `noqa` in `database/migrations/env.py`; restore it.
- Don't run the browser and Android tests at the same time: they share the sign-in limit.
- `sarvam-105b` does everything, voice included. It thinks before answering and that counts towards `max_tokens`; `provider.py` adds `THINKING_ROOM`. Only `reasoning_effort: "none"` stops it: `null`, which the documentation names, thinks anyway and can come back empty.
- April chooses the family's news, she doesn't report it: `orchestrator._news` has every post judged and the code picks. Days counted from today ("in 4 days") are worked out by `memory.relative_day`, never by the model.
- Playwright needs `E2E_CHANNEL=chrome` to use an installed Chrome.
- Android sends the API's own address as the origin of a live connection. `known_origin` in `routers/ws.py` must let it in; development servers skip that check, so only a test in production mode notices.

## Design

Elora's identity is a marigold garland (toran): relatives hang from it on the home page, couples in the tree are joined by it, and a flower marks the current place in the menu. Rani pink `#C2185B` for actions, marigold `#F2A516` for the garland and small marks, plain black in dark mode. All type is Anek, which covers Latin, Tamil, Malayalam and Devanagari. Corners are 12 (controls) and 20 (cards). It replaced the purple design, which is at the tag `before-redesign`. The user doesn't want green (only the Answer button is green) or a face for April: Elora's mark is the heart with two relatives, April's is the four-pointed sparkle.

Five places everywhere: Home, Chats, April, Family, Memories. The web list with its sub-sections is `apps/web/lib/nav.ts`; sub-sections live in the address, some as `?view=`. Computers have a narrow rail (`components/rail.tsx`), phones a bar at the bottom. On Android, Family is the tab `roots` and Memories is `heritage`. Every page is 56rem wide except Home, chats and the sections of Family, which fill the screen like the tree (`useWide` in `lib/nav.ts`), so titles and tabs stay in one spot within a place; the user cares about alignment. Page titles match their menu name. Prefer lists to rows of cards. Full-height pages subtract `--top` and `--dock`. Tokens are in `packages/design-tokens`: `primary` colours text and lines, `fill` goes behind white text.

It mustn't look AI-made: no gradients, glows or pill buttons. Plain words, no guilt, no exclamation marks. New button, tab and title text belongs in `packages/core/src/words.ts` in Tamil, Malayalam and Hindi; shared controls translate it themselves. Several demo relatives read Tamil or Malayalam, so browser tests must match both forms.

Problems always go through `problem()` or `failed()`, which show one pop-up with a Close button (`lib/problem.ts` on web and Android). Don't put error boxes in the page or use toasts for them. Only a hint about one form field stays beside that field.
