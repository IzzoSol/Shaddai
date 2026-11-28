# SHADDAI RAG retrieval eval — `quill-legacy`

Generated: 2026-11-05T17:57:31.446Z · duration 2452 ms · scope: **QUILL**

Retrieval flags in effect: `{"SHADDAI_RAG_SOURCE_ALIAS":"0"}` (empty = legacy behavior)

## Self-consistency check

A document must be retrievable at rank 1 when queried with its own name. **0/0 passed.**

## Headline — retrieval stack, layer 1 BYPASSED

| scope | matching | n | recall@1 | recall@3 | recall@5 | recall@10 | setCover@10 | MRR |
|---|---|---|---|---|---|---|---|---|
| **OVERALL** | strict | 6 | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.000 |
| QUILL | strict | 6 | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.000 |

| scope | matching | n | recall@1 | recall@3 | recall@5 | recall@10 | setCover@10 | MRR |
|---|---|---|---|---|---|---|---|---|
| **OVERALL** | normalized | 6 | 33.3% | 50.0% | 83.3% | 100.0% | 75.0% | 0.496 |
| QUILL | normalized | 6 | 33.3% | 50.0% | 83.3% | 100.0% | 75.0% | 0.496 |

## Headline — full grounding context (what the agent receives)

| scope | n | expected sources named in context | (normalized) |
|---|---|---|---|
| **OVERALL** | 6 | 100.0% | 100.0% |
| QUILL | 6 | 100.0% | 100.0% |

> The context number is an END-TO-END GROUNDING number, not a retrieval number:
> layer 1 (`routeContext`) prints the route's source ids verbatim, so any query
> matching a route keyword scores full marks without the retrieval stack doing
> anything. The bypassed-retrieval table above is the real signal.

## Layer attribution (which layer actually contributed the expected source)

Across 6 evaluated queries:

| layer | named the expected source | mentioned it (loose) |
|---|---|---|
| route | 6 (100.0%) | 6 (100.0%) |
| digest | 0 (0.0%) | 0 (0.0%) |
| static | 0 (0.0%) | 2 (33.3%) |
| tools | 0 (0.0%) | 0 (0.0%) |
| learned | 2 (33.3%) | 6 (100.0%) |

Rows where at least one layer named the expected source: **6/6**
Rows where the tools layer surfaced the route's amplify tools: **0/6**

## Per query variant (retrieval stack, normalized matching)

| variant | n | recall@1 | recall@3 | recall@5 | recall@10 | setCover@10 | MRR |
|---|---|---|---|---|---|---|
| title | 2 | 50.0% | 50.0% | 100.0% | 100.0% | 83.3% | 0.625 |
| template | 2 | 50.0% | 50.0% | 50.0% | 100.0% | 83.3% | 0.572 |
| keywords | 2 | 0.0% | 50.0% | 100.0% | 100.0% | 58.3% | 0.292 |

## Per-route detail (retrieval stack, normalized matching)

| route | query kind | expected | found @10 | first rank | MRR |
|---|---|---|---|---|---|
| QUILL/write-to-move | title | 3 | DIGEST_pulitzer_writing_process@4, DIGEST_jordan_peterson_power_writing@1 | 1 | 1.000 |
| QUILL/write-to-move | template | 3 | DIGEST_pulitzer_writing_process@5, DIGEST_jordan_peterson_power_writing@1 | 1 | 1.000 |
| QUILL/write-to-move | keywords | 3 | DIGEST_pulitzer_writing_process@5, DIGEST_jordan_peterson_power_writing@4 | 4 | 0.250 |
| QUILL/influence-without-friction | title | 2 | DIGEST_dale_carnegie_win_friends@4, DIGEST_stoic_self_discipline@9 | 4 | 0.250 |
| QUILL/influence-without-friction | template | 2 | DIGEST_dale_carnegie_win_friends@9, DIGEST_stoic_self_discipline@7 | 7 | 0.143 |
| QUILL/influence-without-friction | keywords | 2 | DIGEST_dale_carnegie_win_friends@3 | 3 | 0.333 |
