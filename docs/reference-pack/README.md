# Reference Pack — external code drops (GitHub + Grok), organized for Opus 5.5
**Status:** REFERENCE ONLY — not wired into the runtime. Nothing here is imported by `backend/` or `server/`.
**Rule for Opus:** adopt / adapt / reject per `OPUS-REVIEW.md`. Where a mature counterpart exists in `backend/lib/`, the counterpart wins; take only the missing pieces.
**Source:** engineering drops pasted 2026-10-13 (sprint specs, SQL, JSON schemas, backend templates, migration script, event protocol + client handler).

## Contents

| File | What it is | Verdict (see OPUS-REVIEW) |
|---|---|---|
| `sql/schema.sql` | 10-table Postgres schema (agents, revisions, providers, jobs, wallets, ledger, skills, events, aura_savings, audits) | ADAPT — reconcile with `backend/economy-schema.sql`, fix gaps |
| `schemas/connector-manifest.json` | Connector manifest schema (from master §12) | ADOPTED → `docs/schemas/` |
| `schemas/job_submission.json` | Job POST schema | ADOPTED → `docs/schemas/` |
| `schemas/agent_create.json` | Agent create schema | ADOPTED → `docs/schemas/` |
| `backend/atomic-writes.js` | Atomic JSON write helper | REJECT — `backend/lib/json-store.js` already superior |
| `backend/credentials-vault.js` | AES-GCM env-key vault | REJECT — `backend/lib/api-vault.js` already superior (scrypt, per-user) |
| `backend/provider-manager.js` | Pluggable provider adapters | ADAPT — merge metering + grok/muse adapters into provider layer |
| `backend/model-router.js` | Heuristic cost router | ADAPT — merge tiers into `backend/lib/llm-router.js` (failover-only today) |
| `scripts/migrate-json-to-postgres.js` | NAME→UUID migration sketch | REWORK — real version per review |
| `events/envelope.example.json` | Versioned event envelope | ADOPT as protocol |
| `events/client-handler.js` | three.js `bindEventHandlers` sketch | ADOPT + EXTEND (queue, snapshot, reconnect) |
| `OPUS-REVIEW.md` | Bug findings + adopt/adapt/reject + sprint tickets | READ FIRST |
| `academy-economy/` | Academy/Colosseum/Races/Sparks/Navi spec + ACADEMY-REVIEW | §13 pointer |
| `dropins/` | Promotion-ready code (NOT wired): `academy/` skills.js + sandbox stub + manifest sample · `events/` api-events.js + event-client.js · `wallets/` sparks-ledger.js | Sprint 4–6 |
| n8n fixed flows | `docs/n8n/flows/*-fixed.json` (W3 → W1 → W2) + review | §B9b |
