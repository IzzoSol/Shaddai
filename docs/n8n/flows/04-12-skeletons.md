# Workflows 04–12 — build skeletons (expand to full JSON on request)
**Status:** OUTLINES, not importable. Each follows the same Webhook/Cron → HTTP → IF → ledger/event pattern as 01–03. Build order: 04 + 05 with Sprint 4, 06 with Sprint 2, 07–08 Sprint 5, 09–10 Sprint 6, 11 Sprint 3, 12 Sprint 2.

## 04. Provider Callback
`Webhook (POST provider-callback/:jobId)` → `Function (append chunk to buffer)` → `IF (isFinal)` → `HTTP POST /api/ledger/entries` + `POST /api/events (job_complete)` → `Respond`. Must-have: per-job buffer keyed by jobId, token accumulation, timeout flush.

## 05. Budget Alert & Auto-Pause
`Cron (every 1 min)` → `HTTP GET /api/usage/agent/:id` → `IF (over budget)` → `HTTP POST /api/agents/:id/pause` + notify owner (Telegram/Email) + `POST /api/events (agent_paused)`. Must-have: threshold from agent budget, hysteresis (don't flap), audit entry.

## 06. AURA Savings Aggregator
`Cron (every 10 min)` → `HTTP GET /api/aura/savings` → `Function (aggregate per agent)` → `HTTP POST metrics endpoint` → dashboard. Must-have: `savedTokens/savedUSD` per agent per window.

## 07. Skill Publish + Certification
`Webhook` → `HTTP POST /api/academy/validate` → `IF (deterministic)` → `HTTP POST /api/academy/sandbox-run` → `IF (pass)` → `HTTP set certified`. Must-have: test output attached to skill record.

## 08. Marketplace Purchase + Escrow
`Webhook` → `Stripe node (PaymentIntent)` → `HTTP POST /api/ledger (escrow_hold)` → `HTTP assign skill` → `Wait (completion)` → `HTTP POST /api/ledger (escrow_release)` + `POST /api/events`. Must-have: human-approval branch above money threshold.

## 09. Clipper Job Ingest
`Webhook` → `HTTP POST /api/assets` → `S3 upload` → `HTTP POST /api/events (clip_rendered {asset_id,agent_id,url})`. Must-have: `agent_id` ownership + ACL on asset.

## 10. Backup Snapshot
`Cron (nightly)` → `HTTP GET /api/exports/snapshot` → `S3 upload (versioned key)` → `retention cleanup`. Must-have: restore drill quarterly.

## 11. KYC & Payout
`Webhook` → `HTTP GET KYC status` → `IF (cleared)` → `Stripe Connect transfer` → `HTTP POST /api/ledger (payout)` + audit. Must-have: threshold gating, manual review queue.

## 12. Telegram Signals Router
`Webhook` → `Function (parse signal)` → `HTTP POST /api/jobs (targeted trading agents)` → `notify`. Must-have: signal schema validation, severity routing.

## How to finish any skeleton
1. Import `01-connector-onboard.json` as the template. 2. Swap webhook path + URLs to the endpoints above. 3. Add IF conditions + notify nodes + credentials. 4. Test with sample payloads, then activate.
