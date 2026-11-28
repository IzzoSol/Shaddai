# ACADEMY-REVIEW — spec-vs-repo verification (read with OPUS-REVIEW.md)
**Reviewer:** Muse Spark 1.3 · **Date:** 2026-10-13 · Verified on disk, not assumed.

## Claim verification

| Spec claim | On-disk truth | Verdict |
|---|---|---|
| Socket.IO in `Shaddai-Arcade/server.js` + `engine.js` | **No Shaddai-Arcade dir found** (root/OneDrive/Desktop); only `Shaddai-Royale/story-mode.js` | UNVERIFIED — locate repo or treat transport as to-build; in-repo fallback exists (`agent-event-bus.js` SSE + `backend/academy-socket.js`) |
| `story-mode.js` NPC scaffolding | Exists at `Shaddai-Royale/story-mode.js` (different repo) | CONFIRMED but out-of-repo — port or link, don't assume import |
| SKILLS-HUB + MCP bridge | `gamedev-tools/SKILLS-HUB/` + `SHADDAI-MCP-BRIDGE/` confirmed earlier | CONFIRMED |
| Clipper pipeline | `clipper-deploy/` confirmed earlier | CONFIRMED |
| Academy publish/lessons/join/start endpoints | `backend/academy-routes.js` exists but is a **metered-tab model** (catalog/quote/open_tab/spend/close_tab/lesson01 + x402 pay-lab on `lib/academy-engine.js`) — no publish/lessons/sessions | EXTEND — new tables + routes coexist; do not replace tabs |
| Atomic Sparks ledger | `backend/economy-schema.sql` exists: append-only, idempotent, materialized balance in-tx, **closed-loop (NO cash-out)** | ADOPT as the Sparks rail — spec's `wallets.balance_sparks` must map here, not to a second ledger |
| Colosseum / Races / Districts / Navi | `colosseum-viewer-improved.html` + `backend/arena/` + `backend/race-routes.js` + `race-service.js` + `docs/SHADDAI_DISTRICTS.md` + Navi mockups (`navi-*.png`) exist | EXTEND — matchmaker, race engine, plots, Navi agent are new; visuals/services exist |
| Proposed paths `backend/{events,academy,colosseum,races,wallets}/` + `frontend/world/` | Repo layout is flat (`backend/*-routes.js`), no `frontend/` (it's `public/`) | REMAP — e.g. `backend/academy-lessons.js`, `backend/colosseum-matches.js`, `backend/sparks-ledger.js`, `public/world/*.js` — or create dirs deliberately |

## Hard constraints the spec must respect

1. **Two money rails, never mixed:** Sparks = soft, closed-loop, no cash-out (`economy-schema.sql`); USD/Stripe = escrow/payouts (Part B). Lesson fees/tickets/stakes in Sparks run on the Sparks ledger; skill purchases for fiat run Stripe escrow. Every `wallet_update` must name its rail.
2. **Academy has two models:** metered tabs (exists, x402) + publish/teach/earn (proposed). Keep both; shared certification + sandbox.
3. **Transport undecided until Arcade is located:** default to extending `agent-event-bus.js` → persisted `POST /api/events` + gateway (§B6); adopt Arcade socket.io only if repo found.
4. **Judging costs:** provider-mediated match judging must route AURA-first (deterministic sim preferred) with per-match token budget, or spectator fees won't cover it.

## Tickets for Opus (after §B6 bus lands)

1. Sparks mapping: `balance_sparks` ↔ `economy_accounts` + event emitter; rail-tagged `wallet_update`.
2. Academy extension tables + 4 endpoints + sandbox worker + certification.
3. Teaching loop E2E (§F) incl. escrow-hold → release-minus-fee.
4. Colosseum matchmaker + deterministic sim + AURA-first judging + bets + tickets.
5. Race tracks + Rapier controllers + checkpoint events.
6. 7-building plots + Navi agent + `/api/discovery`.
7. World client handlers per building (Academy/Colosseum/Race/Bank/Marketplace) on the §B6 client lib.
