# SHADDAI RAG Brain — Retrieval Upgrade (NVIDIA RAG Blueprint port)

**Status log for a resumable, multi-session task.** Append one line per significant step.
**Owner:** SHADDAI · **Agent:** NEXUS (Technical Architect)

## Task shape

Port NVIDIA RAG Blueprint *retrieval patterns* into SHADDAI's custom RAG brain as
zero-infrastructure Node. NO containers (this box has no Docker / nvidia-smi / GPU tooling,
and no checkout of NVIDIA-AI-Blueprints/rag). We are NOT deploying the Blueprint stack.

Source of truth for patterns:
- `C:\Users\Brittany\.claude\skills\rag-blueprint\references\configure\search-and-retrieval.md`
- `...\configure\query-and-conversation.md`
- `...\configure\evaluation.md`
- `...\configure\reasoning-and-generation.md`
- `...\configure\agentic-rag.md`
- `C:\Users\Brittany\.claude\skills\rag-eval\SKILL.md`

## Non-negotiables (from the brief)

- No `git commit` / `checkout` / `stash` / `reset` / any destructive git op. Working tree is
  dirty with the owner's uncommitted work.
- Do not delete / move / rename any pre-existing file. Do not touch `backend/data/rag/**`,
  the 4 GB Python store, or the deep_brains corpus.
- No new npm dependencies. Pure Node.
- Groq free tier only. Never print `.env` values.
- Existing behavior stays the DEFAULT until the eval proves an improvement.
- `mcp-server-rag.js` has two byte-identical copies (MD5 `92ACDF84B85CDC3BA5D6320B70FB261C`):
  - `C:\Users\Brittany\Shaddai\backend\mcp-server-rag.js`
  - `C:\Users\Brittany\Desktop\SHADDAI MASTER FINAL BUILD\backend\mcp-server-rag.js` (the one
    wired into Claude Desktop's MCP config). Mirror changes; verify hashes match. Never delete.

## Phase status

> Last updated 2026-11-06. The table below is the CURRENT state. The log
> further down is append-only history — earlier entries may describe a state
> that has since changed; corrections are appended, not rewritten in place.

| Phase | What | Status |
|-------|------|--------|
| 0 | Recon (read Blueprint refs + brain source) | DONE |
| 1 | Eval harness + labeled set + baseline | **DONE** |
| 2a | Digest classification fix (shared `lib/digest-index.js`, 3 call sites) | **DONE** |
| 2b | Citation-as-first-class-output (Blueprint `ENABLE_CITATIONS`) | **DONE** |
| 2c | Provider hard filter (`options.providers` + `FREE_PROVIDERS`) | **DONE** |
| 2d | RRF fusion in `searchChunks2()` | NOT STARTED (fusion point identified) |
| 2e | BM25 / query rewrite / reranker | NOT STARTED (deferred) |
| 2f | Dense / embedding retrieval | DEFERRED — no embedding provider in `llm-client.js`, no paid budget |
| 3 | Wire through `knowledge.contextFor()` + MCP tool + citations | **DONE** (citations on `/api/ask` + `/api/synthesize`; canonical MCP now 8 tools incl. `eval_retrieval`) |
| 4 | Guardrails, flags, regression tests, self-tests | **DONE** (security set + eval harness + MCP self-test 21/21) |
| 5 | Duplicate-file hazard (hash-check script) | **DONE** (`backend/scripts/mcp-sync-check.js` → IN SYNC) |
| 6 | Documentation | PARTIAL — this file + handoff doc done; repo docs + Obsidian NOT done |
| 7 | Perf harness (rag-perf port) | IN PROGRESS (`eval/perf.config.json` done; `eval/perf-eval.js` + results outstanding) |
| 8 | Security audit + containment (PIKADON C1/H1/H3/L1/L3/M1) | **DONE** — see the 2026-11-05/06 log entries |

### Current top-level state (2026-11-06)

- **Retrieval quality: unchanged by every change made so far.** The pure
  retrieval stack (recall@1/3/5/10, setCoverage@10, MRR, strict + normalized,
  overall + per-agent) is bit-identical between `retrieval-eval-baseline.json`
  and `retrieval-eval-h3-post.json` — 0 of 32 labeled sources changed presence.
  Every improvement so far is in the CONTEXT layer, not the store.
- **Two corpora, both live.** Path A `rag-index.js` (small agent KB,
  2,355 chunks / 181 docs) and Path B `brain-index.js` (big corpus,
  401,767 chunks / 8,847 videos / ~43.7M words, prebuilt 1.26 GB compact vec
  index). The 4 GB Python store is NOT orphaned. The fusion point is
  `brain-server.js::searchChunks2()`.
- **Two divergent git trees exist** — see the 2026-11-06 entry. The live
  server on port 3000 runs `Shaddai-3d`, NOT this working tree.


---

## Log

### 2026-11-05 — Phase 0 recon (COMPLETE)

Read all Blueprint reference files listed above + `rag-eval/SKILL.md`. Key patterns extracted:

- **search-and-retrieval.md** → hybrid search (`APP_VECTORSTORE_SEARCHTYPE=hybrid`),
  reranker stage (`ENABLE_RERANKER`, `VECTOR_DB_TOPK` = candidates into reranker,
  `APP_RETRIEVER_TOPK` = chunks after reranking), multi-collection, metadata filters.
  Note: "Hybrid search requires re-ingesting" — NOT applicable to us, we fuse two
  *existing* rankings at query time, so no re-ingestion and no persisted index change.
- **query-and-conversation.md** → `ENABLE_QUERYREWRITER`, `CONVERSATION_HISTORY > 0`
  prerequisite, query decomposition (separate feature, `MAX_RECURSION_DEPTH=3`).
- **evaluation.md** + **rag-eval/SKILL.md** → recall measured at top-k cutoffs
  (1/3/5/10); `train.json` = question + expected context; compare quality across
  retrieval-config flag combos; RAGAS metrics need `NVIDIA_API_KEY` (we have no
  budget for a paid judge → use deterministic retrieval metrics only).
- **reasoning-and-generation.md** → `ENABLE_CITIONS` — citations are a first-class
  generation-stage output, not an afterthought.
- **agentic-rag.md** → per-request enablement preferred over global flip; agentic
  retrieval is multi-hop planning (out of scope — we port search-level patterns).

### 2026-11-05 — Phase 0 recon: brain source read

Read `backend/rag-index.js` (19.9 KB), `backend/lib/knowledge.js`, `backend/knowledge/routes.json`
(15 routes), `backend/knowledge/tools-ledger.json`, `backend/mcp-server-rag.js` (31.9 KB),
`backend/llm-client.js`, `backend/brain-server.js` (relevant slices), `backend/knowledge/index.js`.

The 5 grounding layers in `knowledge.contextFor(agent, query)`, in order:
1. `routeContext()` — hand-curated keyword match → `ROUTE · <title>` + `Ground in: <source ids>`
2. `digestRecall(agent, query, 3)` — `rag.searchUser(ns, q, 9)` filtered to `/^DIGEST_|^MASTERY_/`
3. `staticKnowledge(agent, query)` — curated `<agent>-kb.js` lookup, capped 1200 chars
4. `toolsContext(query)` — tools-ledger, always emits something
5. `recall(agent, query, 2)` — `rag.searchUser(ns, q, 4)` filtered to NOT digest/mastery,
   and `score > 0.03`

Retrieval core: TF-IDF + cosine over chunk vectors; per-namespace `idf.json`; 500-word chunks.
No BM25, no reranker, no query rewriting, no dense retrieval.

### 2026-11-05 — Phase 0 recon: MEASURED FINDINGS (important)

Corpus size (from `backend/data/rag/kb_<agent>/docs.json`):

| agent | docs | chunks | words | docs.json KB |
|-------|------|--------|-------|--------------|
| shaddai | 39 | 300 | 150,046 | 3,546 |
| nexus | 17 | 173 | 81,651 | 1,960 |
| oracle | 24 | 285 | 132,682 | 3,224 |
| zerox | 48 | 907 | 436,006 | 8,886 |
| turtle | 16 | 105 | 47,795 | 1,240 |
| quill | 22 | 512 | 249,768 | 6,648 |
| pikadon | 15 | 73 | 32,504 | 862 |
| **TOTAL** | **181** | **2,355** | **1,130,452** | **28,366** |

**FINDING 1 — QUILL's digest layer is DEAD and its route grounding is BROKEN.**
`routes.json` points QUILL at `DIGEST_pulitzer_writing_process`, `DIGEST_jordan_peterson_power_writing`,
`DIGEST_rhetoric_get_what_you_want`, `DIGEST_dale_carnegie_win_friends`, `DIGEST_stoic_self_discipline`.
**None of those doc names exist in `kb_quill/docs.json`** — QUILL's digests were never prefixed
`DIGEST_`. Consequence: `digestRecall('QUILL', …)` returns `[]` for EVERY query (the
`/^DIGEST_|^MASTERY_/` filter rejects all 22 QUILL docs), and the route's
`Ground in: DIGEST_pulitzer_writing_process` names a document that does not exist.
Measured: `digestRecall` digests=0 for both QUILL routes. All other 13 routes have
100% of their source ids present in the KB.

**FINDING 2 — `digests.json` is the real "what is a digest" index, not the name prefix.**
Each `kb_<agent>/digests.json` = `{agent, generatedAt, digests:[{name, title, thesis, chapters[], …}]}`.
QUILL has 17 digests whose names match its doc names exactly (no prefix). So digest
classification should read `digests.json`, not sniff a `DIGEST_` prefix.

**FINDING 3 — the MASTERY_* docs are opaque.** `kb_shaddai` has 25 `MASTERY_<opaque>` docs
(e.g. `MASTERY_P3KDebPTUrw`) that map 1:1 to `backend/knowledge/mastery/SHADDAI/<same-id>.md`.
Their *names* carry no meaning, so layer 2 can never cite them usefully. Only ZEROX has a
semantic one (`MASTERY_hormozi_100m_offer`). `backend/knowledge/mastery/` exists for only
3 agents (ORACLE, SHADDAI, ZEROX) — not all 7.

**FINDING 4 — layer 1 short-circuits the eval.** `routeContext()` prints
`Ground in: <source ids>` verbatim, so ANY query that matches a route's `match`
keywords puts the expected source ids into the context text. A naive "does the context
contain the expected source id" metric will score ~100% and measure nothing.
→ The eval MUST have a layer-1-bypassing variant that scores the retrieval stack directly.

**FINDING 5 — `contextFor` is SYNC and has exactly 3 call sites**
(`brain-server.js:316`, `lib/agent-tool-run.js:189`, `mcp-server-rag.js:223`), all inside
`async` functions. `knowledge.digestRecall` has 1 external call site
(`brain-server.js:501`, inside a SYNC express handler).
→ Design decision: keep `contextFor` SYNCHRONOUS (zero caller churn, zero risk of a
silently-unawaited Promise). The async LLM tiers (rewrite / rerank) are implemented as a
**cache-priming** pattern: `retrieval.prepare()` (async) warms a keyed cache; the sync
`retrieval.search()` reads it. If not primed, it degrades to the sync path.

**FINDING 6 — `llm-client.js` has NO embedding support** (zero occurrences of "embed"),
so dense retrieval would need a new embedding provider. Deferred (per the brief).

**FINDING 7 — `llm-client.callLLM` falls through the whole provider chain on failure.**
`options.provider` only REORDERS the chain; it does not restrict it. To honour
"Groq free tier only", `callLLM` needs an additive `options.providers` hard filter.

### 2026-11-05 — Phase 1: rag-index.js refactor (DONE — behavior-preserving)

`backend/rag-index.js` extended (additive only; `searchUser` output shape unchanged):
- `_loadHealed(user)` — extracted the legacy-doc self-heal from `searchUser` (was inline).
- `scanChunks(user)` — flat doc-major `[{doc, chunk}]` list = raw substrate for BM25.
- `storeSignature(user)` — `mtimeMs:size` of `docs.json` for cache invalidation.
- `searchAll(user, query, expansion)` — same scoring as `searchUser`, NOT sliced; hits carry
  internal `_i` = position in `scanChunks` order (aligns BM25 postings with TF-IDF hits).
- `vectorizeQuery(query, idf, expansion)` — optional `[{term, weight}]` pseudo-relevance
  expansion folded in at `weight * idf(term)` before normalization. With `expansion`
  omitted the function is byte-identical to the original.
- `searchUser` now = `searchAll(...).slice(0, topK).map(_stripInternal)`.

Verified after refactor: `searchUser('kb_nexus','langgraph agent memory',3)` returns the same
3 hits / same scores / same key set as before; `scanChunks` = 173 for nexus; `_i` aligns.

**NEXT:** Phase 1 — write `backend/eval/labeled-set.js`, `backend/eval/metrics.js`,
`backend/eval/retrieval-eval.js`; run the baseline; write `backend/eval/results/*`.

### 2026-11-05 — Phase 1: BLOCKER RESOLVED (3 syntax defects, all in MY new files)

Root cause of `ReferenceError: CUTOFFS is not defined` was **NOT** a module-resolution quirk.
It was **three plain syntax defects** in the files I had just written:

1. `backend/eval/metrics.js` — the header `/** ... */` block comment was **never closed**
   before `'use strict';`. The first `*/` in the file belonged to a LATER JSDoc block, so
   lines 1..56 were swallowed as ONE comment — including `const CUTOFFS = [1,3,5,10]`.
   `module.exports = { CUTOFFS, ... }` was live code referencing a commented-out binding.
   `node --check` PASSES (syntactically valid) — the failure is a *scope* error, which is
   why `vm.Script` compiled OK yet execution threw.
2. `backend/eval/labeled-set.js` — same defect (`const ROUTES_FILE` swallowed).
3. `backend/eval/retrieval-eval.js` — same defect.
4. `backend/lib/knowledge.js:50` — stray extra `}` in `toolsLedger()`'s catch block
   (`... { _tools = { tools: [] }; } }`) → `SyntaxError: Unexpected token '}'`.
   Never noticed because the file had never been executed in this session.

**Lesson recorded (applies to every new file I write):** use `//` line comments for file
headers, never `/** */`. A block-comment header is one stray `*/` away from silently
swallowing the first ~50 lines of code, and `node --check` will NOT catch it.
All 3 eval headers converted to `//` comments. All 5 touched files now pass `node --check`.

### 2026-11-05 — Phase 1: BASELINE MEASURED ✅ (artifacts on disk)

`node backend/eval/retrieval-eval.js --label baseline` → exit 0, 45 queries, 180.9 s.
Artifacts: `backend/eval/results/retrieval-eval-baseline.{json,md}` + `latest.{json,md}`.

**Self-consistency: 12/16 PASS** — 4 docs are NOT retrievable at rank 1 by their own name:
`DIGEST_hormozi_life_advice_27min` (r5), `DIGEST_ai_agents_full_course` (r2),
`DIGEST_kanye_creative_process` (r7), `DIGEST_kanye_7_principles` (r7).
→ Long compound digest names underperform their own title. Candidate for query expansion.

**Retrieval stack, layer 1 BYPASSED (the real signal), n=45:**

| matching | r@1 | r@3 | r@5 | r@10 | setCover@10 | MRR |
|---|---|---|---|---|---|---|
| strict    | 11.1% | 33.3% | 44.4% | 57.8% | 33.7% | 0.242 |
| normalized| 64.4% | 77.8% | 84.4% | 97.8% | 78.2% | 0.734 |

The **strict-vs-normalized gap (11.1% → 64.4% at r@1) IS the QUILL digest-prefix bug**:
strict fails whenever the route names `DIGEST_x` but the store holds `x`.

Per-agent (normalized r@1): TURTLE 100%, ZEROX 88.9%, NEXUS 83.3%, PIKADON 83.3%,
ORACLE 50.0%, QUILL 33.3%, SHADDAI 0.0%.
→ SHADDAI is the new worst case (opaque `MASTERY_<hash>` ids = FINDING 3).

**Full grounding context (end-to-end): 97.0% overall** — but that is NOT a retrieval number:
layer 1 prints `Ground in: <source ids>` verbatim, so it short-circuits (FINDING 4). The
bypassed table above is the signal. Confirmed the harness's two-variant design was necessary.

**Layer attribution (45 queries):** route 43 (95.6%) · digest 25 (55.6%) · static 0 named /
8 mentioned · tools 0/0 · learned 30 (66.7%). Rows with ≥1 layer naming the source: 44/45.
**Tools layer surfaced the route's `amplify` tools in 0/45 rows** → the tools layer never
actually amplifies what a route asks for. Candidate fix.

**Per-variant (normalized):** title r@1 53.3% / template 73.3% / keywords (see md) — natural
language beats bare keywords, as expected for lexical retrieval.

**Labeled set verified:** 15 routes × 3 variants = 45. 5 QUILL source ids NOT FOUND by exact
name (all 5 reachable by alias) — FINDING 1 confirmed at the data level.

### 2026-11-05 — SCOPE EXPANSION received (owner corrections 1-6)

New requirements folded in; Phase 1-6 brief still stands.

- **CORRECTION 1** — there are **15** `mcp-server-rag.js` copies on disk, not 2. The LIVE one
  is the npm-installed package (`C:\Users\Brittany\AppData\Roaming\npm\node_modules\shaddai-mcp\`)
  per `C:\Users\Brittany\.claude.json`. It is MISSING `get_route` + `list_digests` that the
  repo copy has. Must inventory all, determine canonical source + publish path, converge,
  and make the hash-check script read the live MCP config (not assume).
- **CORRECTION 2** — server on :3000 is LIVE (PID 22128). DO NOT restart. Note reload need
  in the report instead.
- **CORRECTION 3** — **TWO corpora, and the big one is live.** Path A =
  `backend/rag-index.js` → `backend/data/rag/kb_<agent>/docs.json` (181 docs / 2,355 chunks)
  — this is what `knowledge.contextFor()` grounds prompts with. Path B =
  `backend/brain-index.js` → `C:\Users\Brittany\Documents\SHADDAI-SYSTEM\rag\`
  (chunks.jsonl 890 MB + books_chunks.jsonl 217 MB; **401,767 chunks / 43.7 M words**)
  — this is what the dashboard `/api/search` uses. The 4 GB store is **NOT orphaned**.
  Eval MUST cover both paths + the fused result, reported separately then combined.
- **CORRECTION 4** — the real fusion point is `brain-server.js::searchChunks2()` (line 214),
  NOT `rag-index.js`. It already fuses Path A + Path B but naively: `normScores()`
  max-normalizes each list independently (each list's #1 hit becomes exactly 1.0 regardless
  of real quality), then hardcodes 1.35x digest / 1.05x transcript boosts, then merges.
  → Port **RRF** (k=60) there, behind a flag, A/B against the existing path.
  → Dedupe key `text.slice(0,60).toLowerCase() + '|' + title` will NOT dedupe Path A vs Path B
  for the same source (Path A title = `docName`, Path B title = corpus title) → measure how
  many top-k slots are wasted on duplicate sources.
- **CORRECTION 5** — the `DIGEST_`-prefix bug has **THREE** call sites, all sniffing
  `/^DIGEST_|^MASTERY_/`: `lib/knowledge.js:digestRecall()`, `brain-server.js:226` (kind ->
  wrong boost + wrong merge bucket), `brain-server.js:237` (title/topics/url resolution ->
  **LIVE USER-VISIBLE BUG**: QUILL search returns raw id `jordan_peterson_power_writing`
  instead of a real title). Fix all three with ONE shared helper keyed by BOTH bare and
  `DIGEST_`-prefixed names. Also: find the digest that has 5 entries but only 4 matching docs.
- **CORRECTION 6** — `brain-server.js:319` calls `llm.callLLM` with NO provider restriction
  (can spend real money on paid providers) -> apply the `options.providers` hard filter at
  every call site in `brain-server.js` + `mcp-server-rag.js`. And port Blueprint
  `ENABLE_CITATIONS`: return structured provenance (title/system/topic/timestamp/deep-link)
  alongside the answer; merge Path A (`t0/t1/timeLabel/deepLink`) and Path B
  (`system/topic/channel/video_id`) into one citation shape.
- **SCOPE: rag-perf** -> new `backend/eval/perf-eval.js` (config-driven, per-stage + per-layer
  profiling, p50/p90/p95/p99, throughput, error rate, cache hit rate, topK/candidate-pool
  sweep, bottleneck inference). No aiperf/uv/Python/deps.
- **SCOPE: kb-retriever** -> audit the corpus index/nav layer; check PDF/Excel coverage gaps.
- **PERF TARGET** — `brain-index.js::vecIndex()` reads + JSON-parses the ENTIRE per-agent vec
  file (47-164 MB) synchronously on first use and caches it forever. Measure cold-load time
  + RSS delta per agent, the 7-agent worst case, warm percentiles, and `scored.sort` cost.
  Do NOT rebuild `brain_cache/vec` (1.26 GB of prebuilt state).
- **DIAGNOSE** — `/api/council` returns `{"agents":[],"ms":0}`; `/api/rooms` returns 404 though
  `server-production.js` logs it as mounted. Diagnose, do not guess-fix.

**MCP copy inventory (found by `Get-ChildItem -Recurse`, 15 hits):**

| MD5 | size | path |
|---|---|---|
| 92ACDF84... | 31.19 KB | `Shaddai\backend\mcp-server-rag.js` (repo, 08-29) |
| 92ACDF84... | 31.19 KB | `Desktop\SHADDAI MASTER FINAL BUILD\backend\...` (08-30) |
| 92ACDF84... | 31.19 KB | `Shaddai-3d\backend\...` / `Shaddai-Beta\backend\...` / `Shaddai-brain\backend\...` / `Shaddai-city-backend\backend\...` / `Shaddai-consultancy\backend\...` / `Shaddai-v1013\backend\...` |
| 709D5A0F... | 23.74 KB | `Shaddai\public-mcp\...` / `Shaddai-3d\public-mcp\...` / `Shaddai-city-backend\public-mcp\...` / `Shaddai-consultancy\public-mcp\...` / `OneDrive\Desktop\OPENCODE-MCP-TOOLS\shaddai-mcp-repo-rag\...` |
| 6581CBE6... | 25.22 KB | `Desktop\SHADDAI MASTER FINAL BUILD\backend\shaddai-mcp-dist\backend\...` |
| 59F441C7... | 23.27 KB | `Desktop\SHADDAI MASTER FINAL BUILD\public-mcp\...` |
| 30031480... | 29.25 KB | `C:\Users\Brittany\shaddai-mcp-repo\mcp-server-rag.js` (11-05 00:50 — NEWEST) |
| C3CDF6AB... | 23.31 KB | npm `node_modules\shaddai-mcp\mcp-server-rag.js` (**LIVE**, 11-01) |

npm package dir also contains `mcp-server-rag.js.bak-2.3.0` (23,829 B) + its own
`rag-index.js` (8,551 B) + `package.json` + `data\`. -> npm pkg is a SELF-CONTAINED bundle
(own rag-index + own data), not a copy of the repo file. Canonical determination pending.

**NEXT:** (1) shared `digestIndex(agent)` helper -> fix all 3 sites; (2) extend eval to cover
Path B + fused result; (3) RRF in `searchChunks2()` behind a flag; (4) `perf-eval.js`;
(5) MCP convergence; (6) citations + provider hard filter; (7) docs.

---

## 2026-11-05 — CRITICAL (out of band): port 8000 served the whole user profile to the LAN

Not a RAG finding, but it was found while probing the council agents and it is the worst
issue in this session, so it is logged here.

`python -m http.server 8000` (PID 6824) was serving `C:\Users\Brittany` on `::` (all
interfaces). Proven reachable from the LAN at `http://192.168.1.191:8000/`:
`/.ssh/` -> HTTP 200, `/.npmrc` -> 200, `/.claude.json` -> 200 (86,872 B),
`/.ollama/id_ed25519` -> 200, `/Documents/`, `/OneDrive/` -> 200. The council agent on
port 8000 was supposed to be SHADDAI's HTTP server.

**Remediation:** process stopped; `shaddai_server.py` now binds `127.0.0.1` only.
Lesson for the council: every local agent server must bind loopback explicitly, and
`host = "0.0.0.0"` / bare `::` is never the default for a service holding credentials.

## 2026-11-05 — PIKADON security audit of the RAG brain + agent runtime

PIKADON owned a read-only audit; NEXUS owns all code changes. Verdict:
**1 Critical / 5 High / 7 Medium / 4 Low / 3 Info. Recommendation: DO NOT SHIP on C1.**

| ID | Sev | Issue | Reachability |
|----|-----|-------|--------------|
| C1 | Critical | vm-escape RCE in `lib/sandbox.js` — host intrinsics reachable (`parseInt.constructor('return process')()`) -> arbitrary file read + child-process spawn | unauthenticated `POST /api/agent/skill/NEXUS/nonexistent` |
| H1 | High | path traversal on `/api/digests` + `/api/digest` (agent name used to build a path) | unauthenticated |
| H2 | High | SSRF on `POST /api/scrape` — `http://[::ffff:127.0.0.1]:3000/api/tools` returned 200 with the internal body | unauthenticated |
| H3 | High | global learned-recall poisoning — learned Q->A written to the SHARED curated namespace, then injected into the SYSTEM prompt of every future answer for every user | unauthenticated `POST /api/agentic/run` |
| H4 | High | `x-shaddai-key` never validated server-side (0 backend matches) while `mcp-unified.js` advertises BYOK | MCP callers |
| H5 | High | free-quota bypass via spoofable `x-user-id` / `x-telegram-user-id` / `Authorization: Bearer` headers (5/5 fresh headers got 200; `/api/synthesize` = 7 paid LLM calls per request) | unauthenticated |
| L1 | Low | no query-length cap on `/ask` / `/synthesize` | unauthenticated |
| L3 | Low | `detail: String(e.message)` leaked internals in both digest 500 responses | unauthenticated |
| M1 | Medium | live web results were interpolated into the SYSTEM prompt (prompt-injection sink) | via `/api/synthesize` |
| M2 | Medium | `options.provider` only reordered the provider chain — not a restriction | callers |
| M4 | Medium | `backend/lib/rag-scrape.js` not vendored into `shaddai-mcp` -> `MODULE_NOT_FOUND` for `hall_web_scrape` | MCP callers |
| M6 | Medium | `backend/data/mcp-external-keys.json` compared in plaintext, not hashed; not constant-time | federation |
| M7 | Medium | inbox IDOR (`api-proxy-routes.js` L7301-7302) | authed users |

**PIKADON NOT-a-findings (already sound — do not "fix" these):** N1 `agent-tool-run.js`
DENY set blocks `run_js`/`run_python` on `/api/agentic/run`, `/api/a2a`, `/mcp/tools/call`;
N2 federation excludes `run_agent`; N3 `rag-index.js` `safeUser` strips traversal chars;
N4 `brain-index.js` `userToAgent` is a strict whitelist; N5 `assertAgent` blocks cross-agent
KB reads; N6 npm LIVE copy has no learn sink; N7 `mcp-unified.js` API-base guard sound;
N8 `/api/scrape` blocks `127.0.0.1`/decimal-IP/`file:`; N9 `moneyLimiter` well-built;
N10 150 req/min per-IP limiter present; N12 brain-server does not shadow `/api/rooms`;
N14 sandbox length cap + timeout present; N15 MCP protocol framing correct.

## 2026-11-05 — C1 containment (all layers), no server restart

- `backend/lib/sandbox.js` rewritten (90 lines): realm-correct context (the output array
  and the console shim are created INSIDE the vm context) PLUS
  `codeGeneration: { strings: false, wasm: false }`. All 13 escape vectors blocked.
- `backend/agent-engine.js`: `run_js` removed from `BASE_TOOLS`; `CODE_EXEC_TOOLS =
  new Set(['run_js','run_python'])`; `extractAndRunTools(text, agentName, taskId, allowed,
  execOpts)` denies unless `execOpts.allowCodeExec === true` — the gate is INDEPENDENT of
  the allow-list, so removing a tool from `BASE_TOOLS` alone is not the control.
- `backend/api-proxy-routes.js`: `resolveCodeExecGrant(req)` decides the grant from
  `isAdminUser` (NOT `requireAdmin` — `requireAdmin` is dev-permissive when `ADMIN_TOKEN`
  is unset). Client-supplied `options.allowCodeExec` is ALWAYS stripped and re-derived
  server-side. Grants added on `/agent/run` (L6886), `/agent/skill/:agentName/:skillId`
  (L7304), `/agent/skill/run` (L7548).
- `backend/mcp-server-rag.js`: `run_agent` sets `opts.allowCodeExec = true` (the MCP path
  is trusted-by-construction).
- `backend/agent-engine.js`: `runWorkflow` forwards `allowCodeExec` (L3736);
  `createTask` stores `options` (L3525).

**Verification:** `h3-verify.js` 21/21; `live-tree-verify.js` 33/33 (all 8 modules load,
13/13 sandbox escapes blocked, timeout fires, `BASE_TOOLS` excludes `run_js`, execOpts gate
present, route strips client `allowCodeExec`, grant helper never reads `req.body`,
`safeKbDir`/`safeKbFile` present, no `detail:` leak, `MAX_QUERY_LEN` 2000, H3 exports
present, anonymous `learn()` no-op, live-web delimiters + user-message routing,
`FREE_PROVIDERS` correct).

**Live server probe (port 3000):** `POST /api/execute-code` escape probes
(`parseInt.constructor(...)`, `output.push.constructor(...)`, `console.log.constructor(...)`)
all returned `"undefined"` -> the HARDENED sandbox IS live and the host escape is blocked.
`POST /api/agent/run` with `options.allowCodeExec:true` -> task `options.allowCodeExec = True`
-> the `/agent/run` ROUTE GRANT IS NOT LIVE in the running process (that edit landed after
the 02:43:58 boot). The live server is therefore NOT exploitable for RCE — the residual is
"anonymous users can request *sandboxed* code execution". A restart closes it.
**OWNER DECISION PENDING: restart port 3000 so the `/agent/run` grant takes effect.**

## 2026-11-05 — H1 / L1 / L3 / M1 fixes (RAG brain)

- **H1 path traversal FIXED.** `backend/brain-server.js`: `KB_ROOT`, `safeKbDir(agent)`,
  `safeKbFile(agent, ...rest)`; `/digests` + `/digest` now resolve through
  `safeKbFile(agent,'digests.json')` and return 400 `unknown agent` otherwise.
- **L1 FIXED.** `MAX_QUERY_LEN = 2000` + `cleanQuery(raw)` on `/ask` and `/synthesize`.
- **L3 FIXED.** stripped `detail: String(e.message || e)` from both digest 500 responses.
- **M1 FIXED.** live web results are wrapped in `--- UNTRUSTED WEB DATA (BEGIN/END) ---`
  and moved OUT of the system prompt INTO the user message
  (`const userMsg = liveBlock ? ... : query`).
- **MCP learn sink REMOVED** from `rag_ask` in `backend/mcp-server-rag.js`.

## 2026-11-06 — H3 fix: learned knowledge is per-user and untrusted (verified 21/21)

**Design (final):**
1. **NAMESPACE** — learned Q->A is written to `kb_<agent>__learn__<user>`, never to the
   shared curated namespace. A user's own runs can only be recalled for that user.
2. **ANONYMOUS REFUSED** — `ANON_USERS = new Set(['', 'local', 'anon', 'anonymous',
   'guest', 'unknown'])`; `learn()` returns early for anonymous identities.
3. **UNTRUSTED MARKING** — recalled content is wrapped in
   `UNTRUSTED LEARNED CONTEXT (BEGIN/END)` delimiters.
4. **LEGACY QUARANTINE (not re-labelled)** — the 6 pre-existing shared-namespace `run_*`
   docs (ZEROX 4, NEXUS 1, PIKADON 1) are EXCLUDED from trusted recall AND not injected
   at all; they stay on disk and are reported only through a trace-only
   `learned-quarantine` layer. No legacy `run_*` body contains any `DIGEST_`/`MASTERY_` id,
   so quarantining them cannot withhold curated knowledge.

**User threading:** `contextFor(agent, query, opts)` accepts `opts.user`;
`lib/agent-tool-run.js` L189 passes `opts.user`, L205
`learn(A, task, msg.content, callerUser)`; the handler derives `callerUser` from
`req.userId` (set by `softAuth`); `brain-server.js` `groundedLLM` takes `opt.user`;
`/ask` + `/synthesize` pass `req.userId`. Service paths (`federation-routes.js`,
`lib/orchestrate.js`, `routes/zerox-paid.js`) intentionally pass no user.

## 2026-11-06 — TWO-TREE TOPOLOGY DISCOVERED (critical)

| Tree | Branch | HEAD | Role |
|------|--------|------|------|
| `C:\Users\Brittany\Shaddai-3d\backend` | `feat/sap-treasury` | `ef666fc8` | **the LIVE tree** — port 3000 runs `server-production.js` from here (PID 24352, booted 2026-11-06 02:43:58) |
| `C:\Users\Brittany\Shaddai\backend` | `feat/market-intel` | `e446d50a` | the working tree — 157 dirty files, nothing staged |

Both point at remote `clipper` -> `IzzoSol/Shaddai-Clipper-Feature.git`. The live server
was running the VULNERABLE code until this session.

**Action taken:** the security set was ported into `Shaddai-3d` (the live tree) WITHOUT
restarting the server. Copied: `lib/sandbox.js`, `lib/knowledge.js`, `lib/agent-tool-run.js`,
`lib/digest-index.js` (NEW), `brain-server.js`, `agent-engine.js`, `llm-client.js`,
`mcp-server-rag.js`. `api-proxy-routes.js` was ported SURGICALLY via 4 targeted edits so
the owner's 8-line `/shaddai/chat` edit at L482 was preserved. `node --check` passes on
all 9.

**Base-blob verification (nothing lost in the copy):** `lib/sandbox.js`, `lib/knowledge.js`,
`lib/digest-index.js` (new), `brain-server.js`, `agent-engine.js`, `llm-client.js`,
`mcp-server-rag.js`, `lib/agent-tool-run.js` all had IDENTICAL base blobs to `Shaddai`'s
HEAD. `api-proxy-routes.js` shared blob `15390fe3`; owner's edit at L482 vs my edits at
L7/L6886/L7304/L7548 -> no conflict.

## 2026-11-06 — retrieval-eval `h3-post` run: NO RETRIEVAL REGRESSION

`backend/eval/results/retrieval-eval-h3-post.{json,md}` (generated 2026-11-06T08:17:40Z,
durationMs 16,599 — 10.9x faster than the 180,947 ms baseline).

Compared with new scripts `compare-eval.js` (aggregate-leaf diff) and `row-diff.js`
(per-row diff; composite key `agent|routeId|queryKind|query` because `id` repeats across
the 3 query variants of a route):

- **451 shared aggregate leaves; only 6 changed; ALL of them `contextHit*`.**
- **Pure retrieval: 0 of 32 labeled sources changed presence.** recall@1/3/5/10,
  setCoverage@10 and MRR are bit-identical in strict AND normalized mode, overall and
  per-agent.
- `selfCheck` IDENTICAL: 12/16 passed, same 4 failures
  (`DIGEST_hormozi_life_advice_27min` r5, `DIGEST_ai_agents_full_course` r2,
  `DIGEST_kanye_creative_process` r7, `DIGEST_kanye_7_principles` r7).
- 43 of 45 rows changed ONLY in `ctxLen`; **0 rows regressed on any retrieval metric.**

**Conclusion:** the H3 change is retrieval-neutral. Every movement is in the grounding
CONTEXT layer, which is exactly what the change was supposed to touch.

## 2026-11-06 — the TURTLE `contextHitStrict` drop, fully attributed (NOT knowledge loss)

`SHADDAI/strategic-decision[title]` ctxNorm 0 -> 0.5 (improvement).
`TURTLE/art-history-lens[title]` ctxStrict 0.6667 -> 0 with ctxNorm UNCHANGED at 0.6667.

Attribution (`turtle-attribute.js`):
- TURTLE has **0** legacy `run_*` docs, so **H3 is NOT the cause**.
- `kb_turtle/docs.json` holds BOTH `picasso_cubism` (`kind:'transcript'`, raw) and
  `DIGEST_picasso_cubism` (`kind:'digest'`, synthesized; chunk0 starts
  `"DIGEST · TURTLE · picasso_cubism · runtime ≈17:13 · mode:estimate TITLE: ..."`).
- The new digests.json-based classification admits BOTH twins, so ranking selects the
  RAW-TRANSCRIPT twin. Normalized holds at 0.6667 -> this is a naming/duplicate-selection
  artifact, **not knowledge loss**.

**Corpus-wide measurement — every agent has digest TWINS:**

| agent | digests.json | bare-named doc kind | `DIGEST_<name>` twin kind |
|-------|--------------|---------------------|---------------------------|
| SHADDAI | 6 | `(none)` | `(none)` |
| ORACLE | 8 | `transcript` | `digest` |
| ZEROX | 8 | `transcript` | `digest` |
| NEXUS | 6 | `transcript` | `digest` |
| TURTLE | 6 | `transcript` | `digest` |
| QUILL | 17 | bare ONLY (IS the digest) | n/a |
| PIKADON | 5 (4 with twins) | `transcript` | `digest` |

**Therefore a `kind === 'digest'`-only rule would silently kill QUILL's and SHADDAI's
entire digest layer.** The rule must prefer the digest twin where a kind distinction
exists and fall back safely where it does not.

**SECOND DEFECT FOUND:** `digestRecall` slices the RANKED HIT LIST, so multiple chunks of
ONE doc can occupy 2-3 of the 3 digest slots (observed `• picasso_cubism` twice). Layer 2
must surface up to `k` DISTINCT SOURCES, not distinct chunks.

-> Delegated to NEXUS (background session `ses_e4ffd0bb3ffezcyJulQRNLyE47`) with hard
guardrails: touch ONLY `backend/lib/knowledge.js` + `backend/lib/digest-index.js`; no deps;
no server restart; no git ops; no deletes; must not alter any pure-retrieval number or the
selfCheck result; must produce `backend/eval/results/retrieval-eval-digest-fix.{json,md}`
and a comparison at `%TEMP%\opencode\digest-fix-compare.txt`.

## 2026-11-06 — DIGEST LAYER FIX SHIPPED (both defects), independently re-verified

**FILES:** `backend/lib/knowledge.js` (layer-2 selection rewritten, +88/-5) and
`backend/lib/digest-index.js` (new corpus view, +199/-0). No other file touched.

**Defect 1 — the layer rendered RAW TRANSCRIPT prose under the "ORGANIZED KNOWLEDGE"
heading.** Fix: `digest-index.js` gained `corpusIndex` / `docInfoFor` /
`canonicalDigestDoc`, which answers "which document IS the synthesized digest for this
source?" via a **priority ladder** on the prefix-stripped, lowercased source key:

| pri | rule | applies to |
|-----|------|-----------|
| 4 | `kind === 'digest'` | ORACLE, ZEROX, NEXUS, TURTLE, PIKADON |
| 3 | `DIGEST_`/`MASTERY_` prefix AND `kind !== 'transcript'` | SHADDAI (kind is *undefined* there) |
| 2 | kind undefined | QUILL (no prefixed twin exists) |
| 1 | `kind === 'transcript'` | raw twin — last-resort fallback |

`knowledge.js` gained `digestHit()`, which swaps a raw-transcript twin hit for the
canonical digest document while KEEPING the original ranked hit's `≈timeLabel` (the
retrieval's own "where in the source" signal). The corpus view is cached by the
`(mtime,size)` signature of `docs.json` + `digests.json`, so the 9 MB ZEROX corpus is
parsed once per corpus change, not once per query.

**CORRECTION TO THE EARLIER PREMISE (important):** the table above said SHADDAI has no
`DIGEST_<name>` twin. **That was wrong, and following it literally would have preserved
Defect 1.** Verified against the live corpus: SHADDAI has **6 bare + 6 `DIGEST_` twins**;
the bare docs are raw transcripts, the twins are the synthesized digests
(`DIGEST_hormozi_motivation_2025` -> `"DIGEST · SHADDAI · …"`, 7,207 chars, 0 chunks).
SHADDAI's digest docs carry `kind` **undefined**, not `'digest'`. QUILL genuinely has NO
prefixed twin and ZERO `kind:'digest'` docs. So a `kind === 'digest'` FILTER would have
silently emptied BOTH SHADDAI's and QUILL's digest layers — the ladder always falls back
to "show the document the retriever found".

**Defect 2 — one doc occupied 2-3 of the 3 slots.** Fix: `selectDigestHits()` groups by
`digestIndex.sourceKey(docName)` and keeps only the first (best-ranked) hit per distinct
source, max `k`. Slot count can now drop BELOW `k` when the top window holds fewer than
`k` distinct digest sources (e.g. `PIKADON/harden-privacy` now renders 1 line instead of 3
repeat chunks). That is the intended behaviour.

**Per-agent outcome:**

| agent | bare doc | `DIGEST_` twin | canonical chosen | before | after |
|-------|----------|---------------|------------------|--------|-------|
| SHADDAI | raw transcript (kind undef) | synthesized digest (kind undef) | `DIGEST_<name>` pri 3 | bare transcript | `DIGEST_` twin |
| NEXUS | transcript | digest | `DIGEST_` pri 4 | bare transcript | `DIGEST_` twin |
| ZEROX | transcript | digest | `DIGEST_` pri 4 | bare transcript | `DIGEST_` twin |
| ORACLE | transcript | digest | `DIGEST_` pri 4 | bare transcript | `DIGEST_` twin |
| TURTLE | transcript | digest | `DIGEST_` pri 4 | bare transcript | `DIGEST_` twin |
| PIKADON | transcript | digest | `DIGEST_` pri 4 | bare transcript | `DIGEST_` twin |
| QUILL | the only doc (kind undef) | **none exists** | bare pri 2 | bare | bare (unchanged) |

**PROOF (re-verified independently with `row-diff.js`):**
- **Pure retrieval: 0 of 32 labeled sources changed presence.** All 132 aggregate cells
  identical; all 45 rows identical on recall@1/3/5/10, setCoverage@10 and MRR, strict AND
  normalized, overall and per-agent.
- **`contextHit` moved in exactly 2 of 45 rows — BOTH IMPROVED, ZERO regressions:**
  - `SHADDAI/strategic-decision[title]` strict 0 -> 0.5 (normalized 0.5 -> 0.5)
  - `TURTLE/art-history-lens[title]` strict 0 -> **1.0** (normalized 0.6667 -> **1.0**)
- **OVERALL `contextHit` strict 0.9556 -> 0.9889, normalized 0.9815 -> 0.9889.**
- **Layer isolation: only layer 2 moved.** route/static/tools/learned/learned-user/
  learned-quarantine changed in **0 of 45 rows**; digest changed in 43.
- **`selfCheck` UNCHANGED: 12/16 before and after**, same 4 failures, same ranks.
- `node --check` passes on both files; `require()` succeeds; `contextFor()` non-empty 7/7.

**Residual (NOT a regression, follow-up ticket):** QUILL's layer 2 is STILL
transcript-derived, because there is no synthesized digest in QUILL's corpus to swap in —
`kb_quill/digests.json` entries are `extractive-v1` structured fields with NO flat `text`
body, and `kb_quill/docs.json` has zero `kind:'digest'` docs. The fix belongs in the
DIGEST PIPELINE (emit a `text` body + a `kind:'digest'` document like the other 6
agents), which is a different set of files and is not measurable by `contextHit` (QUILL's
ids are bare either way). Per the "revert unprovable changes" rule, no speculative QUILL
change was made.

**Also reported, out of scope:** `rag-index.js` `loadDocs()` re-parses `docs.json` on
EVERY search (9 MB ZEROX ~= 321 ms) — a pre-existing performance defect.

## 2026-11-06 — canonical MCP gains `eval_retrieval` (7 -> 8 tools)

`backend/mcp-server-rag.js` (canonical, internal) now exposes **8 tools**:
`list_agents`, `list_rag_docs`, `rag_search`, `rag_ask`, `get_route`, `list_digests`,
**`eval_retrieval`**, `run_agent`.

- `loadEvalRunner()` — LAZY + DEFENSIVE loader. The harness pulls in `lib/knowledge` + the
  labeled route set; a deployment that ships the MCP without `eval/` must still start.
  A missing harness degrades THIS tool, not the whole server.
- Handler calls `runner.runEval({agent, label, variants:['title','template','keywords'],
  flags:{}, write:false, quiet:true})`, then adds `aggregateRows` / `attributeSummary`,
  and returns a compact payload: overall + perAgent strict/normalized
  recall@1/3/5/10 + setCoverage@10 + MRR, `contextHit*`, `selfCheck`, `attribution`.
- `write:false` — the MCP must never touch `backend/eval/results/` from a tool call.
- Self-test updated: `names.length === 7` -> `8`, tool list extended, new
  `eval_retrieval returns real metrics` assertion -> **21 passed, 0 failed**.
- Live stdio probe (`mcp-eval-probe.js`): 8 tools listed; all-agents run 13,415 ms ->
  strict r@1/3/5/10 = 0.1111/0.3333/0.4444/0.5778, cov@10 0.337, MRR 0.242;
  normalized = 0.6444/0.7778/0.8444/0.9778, cov@10 0.7815, MRR 0.7337;
  contextHit strict 0.9556 / normalized 0.9815; selfCheck 12/16;
  perAgent normalized r@1 = SHADDAI 0, ORACLE 0.5, ZEROX 0.8889, NEXUS 0.8333,
  TURTLE 1, QUILL 0.3333, PIKADON 0.8333. Agent-scoped PIKADON: n=6,
  r@1/3/5/10 0.8333/1/1/1, MRR 0.9167. Bad agent -> clean `isError`.
- **No files written to `backend/eval/results/`** (newest still `retrieval-eval-h3-post`).
- The numbers match the baseline EXACTLY, independently re-confirming no H3 regression.

**MCP topology (final):** copies B (`shaddai-mcp-repo`) and C (npm global) are
byte-identical, both exposing **10 tools** (they also carry `nvidia-skills` tooling).
Canonical A (internal `Shaddai\backend`) is 8 tools. `mcp-sync-check.js` verdict scope is
B-vs-C byte-identity; A appears only in the tool-set MATRIX, so A diverging at 8 tools is
EXPECTED, not drift. Public editions stay key-free, retrieval-only (no API key, no
external LLM, no localhost server, no `learn()` sink, no new npm deps).

## 2026-11-06 — strict-vs-normalized gap is a NAMING artifact, not retrieval failure

`kb_quill/docs.json` stores bare names (`pulitzer_writing_process`) while `routes.json`
expects `DIGEST_*`. `metrics.js::normalizeSourceId` strips the prefix, so the NORMALIZED
number is the achievable ceiling. `eval_retrieval` defaults to `normalized` and always
reports BOTH.

**Remaining known defects (NOT fixed, out of the RAG-eval scope):**
`/api/council` -> `{"agents":[],"ms":0}` (degraded stub); `/api/rooms` -> 404 despite
`server-production.js:2098` mounting it; the tools layer never surfaces route `amplify`
tools (0/45); MCP/HTTP corpus asymmetry (HTTP `/api/overview` serves the big corpus,
MCP `brain_overview` renders the small one — `built:"rag-store"`, 172 sources /
2,346 chunks); `brain_agent_stats.json` stopword leak (`brain-index.js:602` aggregates
raw `c.tf` without `STOPWORDS`; QUILL `top_terms` = the(352661), and(241918),
to(184634)…, PIKADON has a `gt(16503)` caption artifact) — regeneration must be atomic
(temp+rename) and stream the 890 MB `chunks.jsonl`.
