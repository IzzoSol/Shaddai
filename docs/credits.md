# Paid Sparks (model usage) vs in-game Sparks

**One unit, one price:** 1 Spark = `USD_PER_SPARK` dollars (default **$1.00**, set in
`backend/lib/credits/config.js` / env `USD_PER_SPARK`). That is the only price constant.
Sparks are shown with 2 decimals (4 below one Spark, e.g. `0.0025`).

There are still **two separate ledgers**, so people can play without burning what they
paid for AI, and AI usage can never be farmed from gameplay:

| | **In-game Sparks** (items economy) | **Paid Sparks** (model usage) |
|---|---|---|
| Earned by | Playing (capped faucets), signup grant, optional daily free play | Buying a Sparks pack (Stripe), admin grant |
| Spent on | Items, vendors, arena tickets, city actions | LLM runs, image/voice generation, paid agent actions |
| Stored as | integer units, 100 units = 1 Spark (`economy-service`) | integer **micro-Sparks**, 1,000,000 = 1 Spark (`lib/credits/credit-ledger.js`, currency `SPARKS_MICRO`) |
| Ledger | Append-only, idempotent | Append-only (DB triggers), idempotency keys, reserve → settle |

Micro-units let a token-metered call be charged exactly (a $0.0025 call = 2,500 micros)
with no floats. Every USD → micro conversion rounds **up** by at most one micro.

**Game spending never touches paid Sparks.** The only bridge is paid → in-game, and it is
off by default (`CREDITS_TO_SPARKS_ENABLED=true`), 1:1 in value by default
(`MICROS_PER_GAME_SPARK=1000000`), capped (`CREDITS_TO_SPARKS_DAILY_MAX_SPARKS`, default 1/day),
idempotent and auto-refunded if the game grant fails. There is no in-game → paid path.

## How a model run is billed
1. **Quote first.** The meter estimates the worst case (input tokens ≈ chars/4 + the full
   output budget, × margin) and returns it as `X-Spark-Estimate`. `POST /api/credits/quote`
   gives the same number before sending anything.
2. **Caller cap.** Send `X-Max-Sparks: 0.05` (or `body.maxSparks`). If the estimate is above it the
   run is refused with 402 before any model is called.
3. **Kill switch.** `LLM_KILL_SWITCH=1` or `POST /api/credits/admin/kill-switch {"on":true}`
   pauses every platform-paid run (BYOK keeps working). Ledger errors fail closed.
4. **BYOK.** When a route proves it will send the caller's own key upstream (`detectByok`),
   the model costs **0**; only the optional platform fee `LLM_BYOK_PLATFORM_USD` (default 0) is held.
   Actions can carry a BYOK platform fee via `platformCredits` in `data/credit-costs.json`.
5. **Free demo pool** (`demo-limit.js`), still bounded by the platform daily budget.
6. **Hold.** Otherwise hold `min(estimate, LLM_MAX_USD_PER_RUN)` in the same DB transaction that
   checks the per-user (`LLM_USER_DAILY_CAP_USD`, default $5), per-agent
   (`LLM_AGENT_DAILY_CAP_USD`, default $2) and platform (`LLM_GLOBAL_DAILY_CAP_USD`, default $25)
   daily caps. Live holds count toward the caps, so parallel runs cannot overshoot.
7. **Settle on success only.** Charge = real provider cost from real token usage
   (`lib/credits/pricing.js`, rates per 1M tokens, override with `LLM_PRICES_JSON`) ×
   `LLM_PRICE_MARKUP` (default 1.25), never above the hold. A failed run or a closed connection
   releases the hold and charges **nothing**.
8. **Receipt for every run** (`llm_runs` table, `GET /api/credits/receipts`): mode
   (demo/byok/credits), estimate, hold, charge, provider, model, tokens, status.

**Provider terms.** Only resell hosted usage where the provider's terms allow it. List the
providers you have confirmed in `LLM_HOSTED_RESALE_PROVIDERS`; runs on other providers are
flagged on the receipt (`termsConfirmed:false`). Review this before charging real users.

## API (`/api/credits`)
- `GET /config` — unit, `usdPerSpark`, limits, bridge settings.
- `POST /quote` — estimate for a request body. No charge.
- `GET /balance`, `GET /history?limit=`, `GET /receipts?limit=` — signed-in user.
- `POST /bridge/daily`; `POST /bridge/convert` `{ sparks }` + `Idempotency-Key`.
- Admin: `POST /admin/grant` `{ userId, sparks, reason }` + `Idempotency-Key`; `GET|POST /admin/kill-switch`.

## Migration (Dec 2026)
- Old paid-ledger balances (`LLM_CREDITS`, integer credits worth $0.001 each) move once to
  micro-Sparks at equal dollar value: `micros = credits × 1,000` at $1/Spark
  (`migrateLegacy`, both legs in one transaction, idempotent, runs at boot and on account access;
  accounts with live holds are retried later).
- Billing-service credits (100 = 1 Spark) migrate at 10,000 micros each.
- Stripe packs land as `billing credits × 10,000` micros (`$10` pack = 10 Sparks + any bonus).

## $SPARKS token (future)
`lib/credits/token-topup.js` is an interface stub only (`SPARKS_TOKEN_TOPUPS_ENABLED` off, every
path throws). Nothing is on-chain and the core platform does not depend on any token.
