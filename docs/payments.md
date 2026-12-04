# Sparks, wallets and PayBox: how money moves (and how it is stopped)

## Sparks
- 1 Spark = `USD_PER_SPARK` (default $1). Paid Sparks are stored as integer micro-Sparks (`lib/credits/credit-ledger.js`).
  Game Sparks are integer units, with 100 units = 1 Spark (`economy-service`). See `docs/credits.md`.
- `GET /api/credits/wallet` is the single read that every surface should use: dashboard, game HUD and the LLM meter.
  It returns both pools in Sparks plus `totalSparks`.
- Model runs: quote, then cap and hold, then settle on success only, then a receipt. Idempotency keys, daily caps per user, agent
  and platform, and a kill switch (`LLM_KILL_SWITCH=1`).

## Wallets (Sign-In With Solana)
- `GET /api/wallet/nonce` returns a one-time challenge that expires in 5 minutes. `POST /api/wallet/session` then requires an Ed25519
  signature over **exactly** that challenge. The nonce is burned on first use. Production always requires the signature.
- Sessions are signed with `X402_SECRET`, or with a key derived from `JWT_SECRET`. The old public fallback secret is gone.
- The server never stores private keys or seed phrases. Balances always come from server ledgers, never from the client.
- `POST /api/wallet/debit`: `base`/`solana` are **simulated** (`simulated: true`, no RPC, no funds move).
- Solana Ed25519 signing is **not post-quantum**. It is flagged, not changed.

## PayBox (agent payments)
Real money moves only when **all** of these hold:
1. `backend/data/paybox-config.json` has `"enabled": true`, and
2. the env has `PAYBOX_LIVE_ENABLED=1`, and
3. `PAYBOX_API_KEY` (or `PAYBOX_API_KEY_<AGENT>`) is set, and
4. the call is under `per_call_cap_usd` and `daily_budget_usd`, and
5. if it is above `approval_threshold_usd`, or its USD value can't be read from its arguments, an admin
   approved **that exact call** (`POST /api/paybox/approvals/:id {"decision":"approved"}`). Each approval works once.

Other rules:
- `PAYBOX_DRY_RUN=1` (or `dry_run: true`) runs every check and calls nothing. `GET /api/paybox/status` reports `off`, `dry-run` or `live`.
- `idempotency_key` / `Idempotency-Key` stops the same payment from being sent twice.
- The agent-reported cost is only trusted upward: the checked value is `max(estimate, amount in the args)`.
- Agents that have read untrusted web or MCP content can't call `paybox_pay` in that task (taint guard).
- Tips (`POST /api/paybox/agent-tip`) charge the signed-in user only. They take whole credits from 1 to 1000 and need an Idempotency-Key.
- Webhook `POST /api/billing/webhook/paybox`: HMAC-SHA256 over the raw body (`PAYBOX_WEBHOOK_SECRET`), an optional
  `x-paybox-timestamp` within 5 minutes, and an amount check against the order. Confirmation is idempotent.
- The PayBox base URL is pinned (`PAYBOX_BASE_URL` env only), so the API key can't be sent to another host.
