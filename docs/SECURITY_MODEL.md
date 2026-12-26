# Security model

## What we protect against

| Threat | Protection |
|---|---|
| A relative reading what wasn't shared with them | One set of SQL permission rules (`authz.py`) behind pages, search and April. Refusals answer 404 |
| April revealing private content | She receives only rows that passed those rules, plus the author's AI permission |
| A post that tries to instruct April | Evidence is quoted data; the model has no tools or database access |
| Stolen session | 15-minute access tokens; refresh tokens change on each use, and reusing an old one ends the session |
| Script injection on the web | Refresh token in an httpOnly, SameSite=Strict cookie; access token only in memory |
| Password guessing | Argon2id; 10 tries per account and 60 per address in 15 minutes; same reply and timing for unknown accounts |
| Leaked invitation link | Random token stored only as a keyed hash; kept after `#` so servers don't log it; expires, limited uses, can be revoked; the family's name is hidden until sign-in |
| Someone misusing the open demo | Each visitor has a separate copy. `authz.profile_visible` keeps demo and real accounts apart, `deps.OwnAccount` refuses invitations, voice copies and account changes, and copies a day, uploads and Sarvam requests are limited |
| Hostile upload | Type checked from content, size limits, links valid for 10 minutes. Photos and videos are re-encoded, which removes location and other metadata |
| Voice impersonation | `VOICE_CONSENT_PROTOCOL.md`; enrolment is off |
| Unwanted contact | Blocking applies to posts, chats, calls, search, relationships and April |

## Secrets

Everything comes from the environment. In production the server refuses to start with the development secrets, console codes or the mock speaker check. Consent recordings and provider voice ids are encrypted using `DATA_ENCRYPTION_SECRET`. There is no key rotation tool yet; changing that secret makes existing ones unreadable.

## Logs

Logs hold the route, status, time and a request id. They never hold message text, transcripts, audio or tokens. Sensitive actions (consent, exports, synthetic speech) go to `audit_logs`.

## Known limits

- **Not end-to-end encrypted.** The server can read messages; April, search and moderation depend on it. Calls are encrypted in transit and pass through your LiveKit server.
- Text sent to April is processed by Sarvam. Check its retention terms before real use.
- No second sign-in factor. SMS codes aren't implemented; codes go by email.
- Reports are stored, but there's no moderation screen.
- No malware scanner on uploads. Audio files and PDFs are stored as sent, with any metadata they contain.
- The web security policy blocks framing, plugins and foreign form targets, but doesn't restrict scripts yet.
- In development the API trusts forwarded addresses, so a direct caller can fake the address used for rate limits. In production nginx is the only way in and overwrites them.
- No outside security review has been done.

Tests for these boundaries are in `tests/security` and `services/api/tests`.
