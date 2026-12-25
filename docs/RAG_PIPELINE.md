# Retrieval

Code: `april/index.py` (indexing), `april/retrieval.py` (search).

```mermaid
flowchart LR
  s[Post, message, story,<br/>event, memory, transcript] --> o[Outbox] --> i[Index job]
  i -->|author allows AI?| d[(search_documents<br/>text, full text, embedding)]
  q[Question] --> p[Rows this person may see<br/>and April may read]
  d --> p
  p --> a[Embedding rank] & b[Full-text rank] & c[Spelling-tolerant rank]
  a & b & c --> f[Fused ranking] --> e[Evidence with links]
```

## Permission is part of the search

`allowed_documents` builds the set of usable rows from the same predicates the API uses. Ranking happens inside that set, so there's no step where a forbidden row is fetched and then removed.

| Source | You can see it, and… |
|---|---|
| Post, comment | the author allows April to use posts (on by default) |
| Message | the author turned April on for themselves in that chat (off by default) |
| Story, event | nothing more |
| Memory, including plans on your own calendar | it's yours; never used in a group chat |
| Call transcript | you were on the call, and that speaker's AI-memory consent is still live |

Messages from people who haven't consented are never indexed at all.

## Ranking

Three lists are merged by reciprocal rank fusion (k = 60): embedding distance, full-text match, and trigram similarity, which catches spellings like "Deepavali" and "Dipavali". Questions with a date or person but no other words fall back to the newest matches.

If someone is named, or called by a family word such as Paatti, their own words come first, but the general search always runs too. The best three chat or call matches also bring the line before and two after, through the same permission rule, so a reply isn't separated from its question. Stories count as the teller's words.

Embeddings are Sarvam's `embeddinggemma-2`, 768 dimensions, sent with its documented search prefixes. If the provider is down, the other two lists still answer.

## Staying current

Each row holds a hash of its text, so unchanged content isn't embedded again. Edits re-index, deletions remove. Changing the embedding model re-embeds a row the next time it's indexed; there's no bulk re-embedding command yet.
