# Sparks vs LLM Credits

ShaddaiAI has **two separate currencies** so people can play without burning the
budget they set aside for AI, and AI usage can never be farmed from gameplay.

| | **Sparks** (game) | **LLM Credits** |
|---|---|---|
| What | In-game soft currency | Prepaid model usage, **1 credit = $0.001** |
| Earned by | Playing (capped faucets), signup grant, daily free play (optional) | Buying a credit pack (Stripe), admin grant |
| Spent on | Items, vendors, arena tickets, city actions | LLM chat, image/voice generation, paid agent actions |
| Store | `economy-service` (SQLite by default, Postgres via `DATABASE_URL`) | `lib/credits/credit-ledger.js` (same DB) |
| Ledger | Append-only, idempotent | Append-only (DB triggers), idempotency keys, reserve → settle |

**Game spending never touches credits.** The only bridge is **credits → Sparks**, and it is:
- **off by default** (`CREDITS_TO_SPARKS_ENABLED=true` to enable),
- rate-limited (`CREDITS_PER_SPARK`, default 10; `CREDITS_TO_SPARKS_DAILY_MAX`, default 1000 credits/day),
- idempotent (`Idempotency-Key` header) and refunded automatically if the Sparks grant fails.

There is deliberately **no Sparks → credits path**: free/farmed Sparks must never buy real compute.

## How an LLM call is billed
1. Free daily demo pool first (per visitor + global cap, `demo-limit.js`).
2. Otherwise a signed-in user needs credits: the meter **reserves** a hold (`LLM_HOLD_CREDITS`, default 50).
3. On response the hold is **settled** at the real provider cost (`costUSD` × `LLM_PRICE_MARKUP`),
   or by tokens (`LLM_FALLBACK_USD_PER_1K_TOKENS`), or `LLM_UNKNOWN_COST_CREDITS`; never above the hold.
   Failed responses release the hold; unsettled holds expire.
4. If the ledger is unavailable the call is refused (**503 — fails closed**).
5. BYOK: a caller-supplied key is only exempt when it is verified (format off-prod, live provider check in prod)
   and the route actually sends **that** key upstream.

## API (`/api/credits`)
- `GET /config` — currency, bridge settings.
- `GET /balance`, `GET /history?limit=` — signed-in user.
- `POST /bridge/daily` — claim daily free-play Sparks (if `SPARKS_DAILY_FREE_PLAY` > 0).
- `POST /bridge/convert` `{ credits }` + `Idempotency-Key` — credits → Sparks (if enabled).
- `POST /admin/grant` `{ userId, credits, reason }` + `Idempotency-Key` — admin only.

## Migration
Legacy billing credits ($0.01 each) are migrated once per account at ×10
(`migrate:billing:<uid>` idempotency key). Stripe credit packs now land in the
durable ledger keyed `stripe:<session>:credits`; a failed write returns 500 so Stripe retries.

## $SPARKS token (future)
`lib/credits/token-topup.js` is an interface stub only (`SPARKS_TOKEN_TOPUPS_ENABLED`
is off and every path throws `NotImplementedError`). Nothing is on-chain. The core
platform does not depend on any token.
