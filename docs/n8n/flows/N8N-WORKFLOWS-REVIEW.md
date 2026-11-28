# N8N-WORKFLOWS-REVIEW — import-blockers Opus must fix (do not import raw)
**Reviewer:** Muse Spark 1.3 · **Date:** 2026-10-13 · **Files:** `docs/n8n/flows/01–03` (verbatim drops) + `04-12-skeletons.md`.

## Import-blockers (fix before activating)

**W1 — Connector Onboard (`01`), 4 faults:**
1. `Test Passed?` wires only the TRUE branch. FALSE (sandbox failed) has no connection → execution hangs, webhook never responds. Add: false → `Respond {status: rejected, reason}` + audit entry.
2. Field refs break after `Validate Fields`: the Set node outputs flat `manifestId/baseUrl/sandboxPrompt`, but `Sandbox Test` reads `$json.body.default_model` (undefined there) and `messages` embeds `{{ $json.sandboxPrompt }}` inside a `=[...]` literal (expression-in-string won't resolve). Fix: Set must also pass through `default_model` + `expected_contains`, and body must be built with a proper expression/object.
3. Sandbox posts the platform's stored credential, but at onboard time the key only exists inside the pasted manifest — either pass the user-supplied key per-request (never log it) or split into test-with-supplied-key → store → register. Also `expected_contains` is hardcoded to `"ready"`; use `manifest.sandbox_test.expected_contains`.
4. `Register Connector` posts to `/api/connectors`, contract is `/api/connectors/register` with `{manifest, userId}`; no audit write, no `agent_spawn` emission. Add both per §B4/n8n-mapping.
5. Minor: no HTTP timeout on sandbox (hung provider = hung webhook); add 15s timeout + retry once.

**W2 — Agent Forge (`02`), 2 faults:**
1. `Create Agent` wraps body as `{payload: body}`; contract `agent_create.json` expects top-level `owner_id/name/persona_md`. Unwrap or the backend 422s.
2. No validation/error branch — backend error returns 200 `forged` regardless. Add IF on status code + failure Respond.

**W3 — Job Orchestration (`03`), 4 faults (highest leverage, fix first):**
1. `Fetch Agent` URL has a leading `=` typo (`"=http://..."`) — strip it.
2. **The money path is missing**: only the free-answer branch exists (`Ledger Free`). No `POST /api/jobs`, no budget check, no provider call, no callback wait, no `job_complete` event. The wired half is the free half. Add: create job → budget IF → provider request → callback → ledger → events.
3. No `Respond` node at all with `responseMode: responseNode` → every execution times out the caller. Add terminal Respond on all branches.
4. Ledger payload `{type: job_complete_free, jobId}` doesn't match append-only contract (`wallet_id/from/to/amount_cents/kind`). Conform to `POST /api/ledger/entries` spec.

## Safe to use as patterns
Node ordering, credential placeholders (`Shaddai Backend` header auth), `localhost:3000` base convention, and the 04–12 skeleton topology are all sound. Skeletons 04–12 are correctly scoped as outlines — expand each with the must-haves in `04-12-skeletons.md` (buffer keying, hysteresis, approval branch, ACL, restore drill).

## Fix order for Opus
W3 (unlocks metered loop) → W1 (unlocks external agents) → W2 → expand 05 + 04 (Sprint 4) → 06 (Sprint 2) → rest per sprint map. Keep fixed JSONs as `*-fixed.json` beside originals; never overwrite the verbatim drops.
