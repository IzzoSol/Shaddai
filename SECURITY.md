# Security policy

## Reporting a vulnerability
Please report privately through **GitHub → Security → Report a vulnerability**
(private advisory) on this repository. Do not open a public issue. Include the
route/file, steps to reproduce and impact. We aim to acknowledge within 72 hours.

## How the platform is protected (summary)

| Area | Control |
|---|---|
| Boot | `backend/lib/security/boot-check.js` — production **refuses to start** without `SHADDAI_ADMIN_ID`, `ADMIN_TOKEN`, `JWT_SECRET`, `KEY_STORE_SECRET`, `ARENA_SECRET` (strength-checked). |
| Identity | Only a verified bearer (Firebase ID token or our HS256 session/guest JWT) sets `req.userId`. In production `x-user-id` / `x-user-email` / `x-telegram-user-id` headers are stripped (`identityContext`). No shared `local` owner. |
| Auth default | Production requires auth by default (anonymous writes → 401). Opting out needs both `REQUIRE_AUTH=false` and `ALLOW_ANONYMOUS_PRODUCTION=true`. |
| Admin | `ADMIN_TOKEN` (constant-time compare) or a Firebase-verified email in `ADMIN_EMAILS`. Admin is fail-closed in production. |
| CSRF / CORS | `originGuard` refuses cookie-carrying cross-site writes. CORS allows only `RENDER_EXTERNAL_URL` + `ALLOWED_ORIGINS` in production (no `*.onrender.com`, no `null`). |
| Code execution | Off unless `CODE_EXECUTION_ENABLED=true`, admin-only, and only inside a real V8 isolate (`isolated-vm`). No `node:vm` fallback. `run_js` is not a default agent tool. |
| SSRF | `backend/lib/ssrf-guard.js`: scheme allowlist, no credentials, private/loopback/link-local/metadata/IPv4-mapped ranges blocked, **DNS-pinned** connections, manual redirect re-checks, size/time limits, content-type allowlists. |
| Secrets at rest | AES-256-GCM **envelope encryption** (per-record DEK, KEK from `DATA_ENCRYPTION_KEYS` or HKDF(`KEY_STORE_SECRET`)), context-bound AAD, rotation by re-wrap. No plaintext fallback in production. |
| Money | LLM Credits ledger: append-only, idempotency keys, reserve→settle, DB-level non-negative checks; metering **fails closed**. |
| Rate limiting | `trust proxy` = 1 hop (Render); limiter keys on `req.ip`, never raw `X-Forwarded-For`. |
| Supply chain | CI runs tests, lint, `npm audit`, gitleaks and CodeQL; Dependabot weekly; installs use `--ignore-scripts` in CI. |

Details: [docs/security/CRYPTO.md](docs/security/CRYPTO.md) · credits: [docs/credits.md](docs/credits.md)

## Firebase web API key
The Firebase **web** key in the client HTML is public by design; it is not a
secret, but it must be restricted:
1. Google Cloud Console → APIs & Services → Credentials → the browser key →
   **Application restrictions: HTTP referrers** = your production origin(s) only.
2. **API restrictions**: only Identity Toolkit / Firebase Auth (and Firestore/Storage if used).
3. Enable **Firebase App Check**, and deploy deny-by-default `firestore.rules` / `storage.rules`.
4. Rotate the key if it was ever unrestricted.

## Operator checklist (production)
- Set every `sync: false` secret declared in `render.yaml` (generate with `openssl rand -base64 48`).
- Use Postgres (`DATABASE_URL`) or a persistent disk (`SHADDAI_DB_PATH`) — Render free disk is ephemeral.
- Never commit anything under `backend/data/` that holds secrets (see `.gitignore`).
