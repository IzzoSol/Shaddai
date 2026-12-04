# Page gate (server-side PIN)

The ZEROX / Pro Signals / MiroFish / Codex / Blueprint / Brain pages and the Worlds hub used to
check a hard-coded `4444` in browser JavaScript (and the home page printed it). That was never
access control: anyone could read the PIN from the page source, and the data APIs were open anyway.

Now the PIN lives only on the server (`backend/lib/security/page-gate.js`):

| Setting | Effect |
|---|---|
| `PAGE_GATE_PIN` unset | Gate **off**. Pages and their APIs are public (same real exposure as before, without pretending). |
| `PAGE_GATE_PIN=<4+ chars>` | Gated pages return a small unlock page (401) and gated APIs return 401 until the visitor unlocks. |
| `PAGE_GATE_SECRET` (optional) | Key for the signed cookie. Defaults to an HMAC of `JWT_SECRET`; a per-boot random key if neither is set. |

- `POST /api/page-gate/unlock {pin}`: constant-time check, 5 tries per minute per IP, sets an
  HttpOnly, SameSite=Lax (Secure in production) cookie valid for 12 hours.
- `GET /api/page-gate/status`: returns `{required, unlocked}`. The Worlds hub and the 3D world's
  owner key use it.
- `POST /api/page-gate/lock`: clears the cookie.
- Gated pages: see `GATED_PAGES` in the module. Gated APIs: `/api/signal-analysis`,
  `/api/signal-engine`, `/api/signal-forensics`, `/api/signal-scoring`.
- Paths are normalised the way `express.static` resolves them (percent-encoding, `//`, case,
  trailing slash), so encoded variants can't bypass the gate.

What it does **not** cover:
- The Worlds hub view is inside the main dashboard page. The PIN is checked by the server, but the
  "unlocked" flag that hides the overlay sits in sessionStorage. Worlds data and writes have to be
  protected by the Worlds API's own auth, not by this gate.
- The 3D world's owner perks (every gate open, every operative owned) are client-side cosmetics. They
  turn on only after the server confirms the gate cookie (or with `?unlockall` on localhost). They
  never grant Sparks, items or money.
- Shared APIs used by other pages too (`/api/markets`, `/api/signals`, the RAG brain `/api/*`) are
  not gated here.
