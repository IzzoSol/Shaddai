# n8n Flows — Shaddai orchestration layer
Importable workflows + skeletons for the 12 flows in the master plan (§8 / Part B §B9).

| File | Flow | Status |
|---|---|---|
| `01-connector-onboard.json` | Connector Onboard & Sandbox Test | VERBATIM DROP — fix per review before import |
| `02-agent-forge.json` | Agent Forge | VERBATIM DROP — fix per review before import |
| `03-job-orchestration.json` | Job Submission & Orchestration | VERBATIM DROP — fix per review before import |
| `04-12-skeletons.md` | Provider Callback, Budget Alert, AURA Aggregator, Skill Cert, Escrow, Clipper Ingest, Backup, KYC/Payout, Telegram Router | Outlines with must-haves |
| `N8N-WORKFLOWS-REVIEW.md` | **READ FIRST** — 10 import-blockers + fix order | Required |
| `01-connector-onboard-fixed.json` | W1 fixed: false branch, flat field refs, register endpoint, audit + event | Ready to test |
| `02-agent-forge-fixed.json` | W2 fixed: unwrapped payload, success/failure branches | Ready to test |
| `03-job-orchestration-fixed.json` | W3 fixed: full money path, budget gate, Respond on all branches | Ready to test |

Setup (every workflow): import via Workflows → Import from File → add `Shaddai Backend` header-auth credential → replace `http://localhost:3000` with real base URL → test with sample payloads → activate. Money/registry writes go through backend APIs only. See also `../shaddai-orchestra.json` (always-on council layer) and `../README.md`.
