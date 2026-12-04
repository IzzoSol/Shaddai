# Worlds: Create + World Feed

Dashboard → Worlds → **✨ Create** and **📡 Feed** tabs. Backend: `backend/routes/worlds-routes.js`
(`/api/worlds`), `backend/lib/worlds/*`. Player + UI: `public/worlds/*`.

## What a world is
Validated **data**, never code (`lib/worlds/spec.js`): a template id, palette, up to 80 primitive props,
up to 6 NPC lines, music mood. `sanitizeSpec()` rebuilds every spec from an allow-list (colours must be
`#rrggbb`, numbers clamped, text stripped, 16 KB cap). Six templates: meadow, desert, isles, neon, crystal, frost.

## Create
Prompt → world → **draft** (owner-only) → edit title/tagline/entry fee/max players → publish.
Three ways to build:
| Mode | Model cost | How |
|---|---|---|
| Quick build | none | deterministic template builder, no model |
| My own key (BYOK) | **0 Sparks** (your provider bills you) | key sent for ONE request, verified by `lib/security/byok.js`, sent only to a fixed provider host, never stored/logged; no fallback to a platform key |
| Shaddai credits | real token cost × margin | price shown first (`POST /generate/quote`), `maxSparks` cap enforced before the run, hold → settle on success only, receipt in `llm_runs`; failure/bad output = nothing charged |

## Feed and joining
`GET /feed?sort=trending|new|top&entry=all|free|paid&q=` (public, no specs shipped). Live count = members whose
player is sending heartbeats (`lib/worlds/presence.js`, in-memory per instance; a head-count, not avatar sync).

**Paid join** (`lib/worlds/joins.js`, integer micro-Sparks, 1 Spark = `USD_PER_SPARK`, default $1):
1. price is read from the database; a client price is only an `expectedMicros` check (409 `PRICE_CHANGED` if stale)
2. `Idempotency-Key` required; receipt row + pending membership + per-user daily cap in ONE transaction
3. ledger **reserve** → re-validate world/price/capacity → **settle**; any failure before settle releases the hold (nothing charged)
4. creator earnings (price − platform fee) are written to a separate ledger currency `WORLD_EARNINGS_MICRO`
   (not spendable on models); if that step fails the buyer is **refunded** in full (`world_join_refund`)
5. `reconcile()` (every 60 s) finishes or fails any receipt stuck mid-flight after a crash
Kill switch: `WORLDS_PAID_JOINS_DISABLED` or `POST /api/worlds/admin/paid-joins {paused:true}`.

**Payouts / cash-out are disabled** (`POST /earnings/cashout` → 403 `PAYOUTS_DISABLED`; with
`WORLDS_PAYOUTS_ENABLED=true` it still returns 501, no rail exists). No real-money or token transfer is implemented.

## Security
- Player runs in `<iframe sandbox="allow-scripts">` (no `allow-same-origin` → opaque origin, no cookies/storage/DOM of the app),
  the player page has its own CSP (`default-src 'none'`, `connect-src 'none'`, `sandbox allow-scripts`). For a true separate origin set `WORLDS_PLAYER_ORIGIN`.
- The spec is only released to members (`GET /:id/play`), never in the feed. UI renders server data with `textContent` only.
- Authz: writes need a real (non-guest) account; edit/publish/delete are owner-only (others get 404, drafts can't be probed); admin can remove.
- Limits: per-user rate limits, 40 KB JSON bodies, 150 KB image uploads (PNG/JPEG/WebP magic bytes checked, served `nosniff` + sandbox CSP), draft/publish quotas.
- Moderation: report button (one per user per world); N distinct reports auto-hide a world to `pending_review`; `GET /admin/queue`, `POST /admin/:id/decision {approve|remove}`.
- Handles are `@creator-xxxxxxxx` or a unique custom handle — emails are never exposed.
- No secrets in the client.

Tests: `backend/tests/security/worlds.test.js` (spec sanitising, authz matrix, uploads, moderation, feed, generation metering,
free/paid joins, idempotency, refunds, caps, kill switch, reconcile, payouts-off).
