# OPUS-REVIEW — reference-pack findings (read before touching `backend/`)
**Reviewer:** Muse Spark 1.3 · **Date:** 2026-10-13 · **Scope:** all 10 dropped artifacts vs. existing repo truth.
**Headline:** the repo already owns mature counterparts for 2 of 7 code templates. Do NOT import duplicates — cherry-pick per verdict below.

## Verdict table

| # | Dropped artifact | Existing counterpart | Verdict |
|---|---|---|---|
| R1 | `backend/atomic-writes.js` | `backend/lib/json-store.js` (atomic + lock, proven) | **REJECT** — migrate remaining direct writers TO json-store |
| R2 | `backend/credentials-vault.js` (env-key) | `backend/lib/api-vault.js` (669 lines, scrypt, per-user BYOK) | **REJECT** — add only `credential_ref` pointer convention for connectors |
| R3 | `backend/provider-manager.js` skeleton | `backend/providers.js` + `backend/lib/llm-router.js` (failover) | **ADAPT** — add DB configs + metering + grok/muse adapters |
| R4 | `backend/model-router.js` skeleton | `backend/lib/llm-router.js` (no cost tiers) | **ADAPT** — add skill/cache/semantic/cheap/mid/frontier tiers |
| R5 | `scripts/migrate-json-to-postgres.js` | none (fresh) | **REWORK** — 6 blockers below |
| R6 | `events/` envelope + client handler | `backend/agent-event-bus.js` (in-memory, task-scoped) | **ADOPT envelope, EXTEND bus + handler** |
| R7 | `sql/schema.sql` (10 tables) | `backend/economy-schema.sql` (uncompared) | **ADAPT** — diff first, then merge |
| R8 | `schemas/{connector-manifest,job_submission,agent_create}.json` | none existed | **ADOPTED 2026-10-13** → canonical `docs/schemas/` (all three, validated) |

## Bugs / gaps (must-fix, mapped to sprints)

**R1 — atomic-writes template (S0, 30 min):** `fs.promises.fsync(numericFd)` throws (expects FileHandle) → every call fails; fd from `openFd` never closed (leak); no write lock (concurrent writers interleave); tmp never cleaned on failure; directory entry never fsynced. json-store already solves all five — ticket is "grep all direct `writeFile` on data/*.json, route through JsonStore," not "add helper."
**R2 — vault template (S1, 1 h):** single env key, no length validation (non-32B key fails at runtime), no rotation/versioning, no per-user isolation. api-vault.js already better. Ticket: "define `credential_ref` format (`vault:<owner>:<label>`) + connector read path against api-vault."
**R3 — provider-manager (S2):** `db` undefined (ReferenceError on first call); no token/cost metering (breaks §B4 contract + savings dashboard); `muse` type falls through silently to openai_compatible (make explicit); no timeout/cancel. Ticket: "DB-backed configs, `{text,tokensIn,tokensOut,costCents}` return contract enforced + tested, explicit grok + muse-openai-compat adapters."
**R4 — router (S2):** `estimateTokens/isDeterministic/exactCacheHit` undefined; missing semantic-cache tier (master requires ≥0.85) and budget-cap check; needs `config/router.json` (absent). Ticket: "implement helpers, tier order skill→exact→semantic→short→tools→pinned→frontier, hot-tunable config, decision logged to `jobs.route`."
**R5 — migration (S1, blocking):** `owner_id || null` violates `agents.owner_id NOT NULL` (aborts on first legacy agent); no idempotency (re-run duplicates); wallets/ledger body unimplemented (comments only); no snapshot/checksum/verify; no input-shape guard (assumes NAME-keyed object). Ticket: "dry-run + idempotent + verify (counts, sums, per-agent persona/tools) + rollback doc §B8."
**R6 — events (S6):** `events` table stores payload only — envelope `id`/`actor`/`type`/`ts` must be columns (dedupe + ordering + audit); no indexes (`event_type`, `created_at`); handler covers 4 of 11 types, no per-agent action queue (popping), no snapshot/reconnect, no zone gating. `agent-event-bus.js` is in-memory + task-scoped (ring 200, no persistence). Ticket: "extend bus → `POST /api/events` (DB + Redis), gateway, full client lib per §B6."
**R7 — schema (S1):** diff vs `economy-schema.sql` first; add: `UNIQUE(agent_id, revision)`, `ledger_entries.wallet_id NOT NULL + CHECK(amount_cents > 0)`, events envelope columns + indexes, `pgcrypto` note (`gen_random_uuid` native PG13+), `updated_at` triggers.

## Sprint tickets for Opus (in order)

1. S0: writers→JsonStore audit; `docs/schemas/` adopt; full draft-07 schemas (incl. connector manifest).
2. S1: schema diff + merged DDL; migration rework; `credential_ref` convention.
3. S2: provider adapters + metering; router tiers + `config/router.json`; AURA hook; `/api/model-router/decide`, `/api/aura/optimize` stubs.
4. S4: job-runner + ledger tx guard + escrow + auto-pause; 100-parallel-hold test.
5. S5: Academy publish/certify/buy; Stripe escrow flow.
6. S6: events persist + gateway + full client lib + clipper gallery; dashboards.
