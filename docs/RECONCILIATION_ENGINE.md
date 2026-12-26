# Reconnect

Private help after a disagreement, and a shared session only if both people want one. Code: `routers/mediation.py`.

## Safety first

Before anything reaches a language model, the text is checked for signs of violence, threats, stalking, abuse or self-harm. If found, April stops suggesting reconciliation, says you don't owe anyone contact, and gives Indian helplines: 112, 181, 1098 and Tele-MANAS 14416. This works without a Sarvam key.

It's a list of English phrases, so it will miss things, especially in other languages. It isn't a substitute for a person. Check the numbers before release.

## Check-ins

Off by default. If you turn them on, April looks at a direct chat once it goes quiet, reading only people who let her read that chat. She mentions the same person at most once in three days. Two models must agree before she speaks up: Sarvam Prism gives the odds that all is well, and April must then point to the exact words. The result is shown only to you, as a guess you can dismiss. Not talking to someone is never treated as a sign.

## Shared sessions

```mermaid
stateDiagram-v2
  [*] --> INVITED: one person asks
  INVITED --> DECLINED
  INVITED --> ACTIVE: the other accepts
  ACTIVE --> ACTIVE: take turns, April restates both sides
  ACTIVE --> ENDED: either person leaves
```

- April sees only what the two write in the session, never either person's private check-ins or chats.
- She doesn't decide who is right.
- Nobody can ask the same person again within 30 days, so an invitation can't become pressure.
- If someone's statement triggers the safety check, the session ends.
