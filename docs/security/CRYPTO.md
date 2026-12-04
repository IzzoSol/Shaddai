# Cryptography (crypto-agile, no hand-rolled primitives)

All primitives come from Node's built-in `crypto` (OpenSSL 3). One module owns
them: `backend/lib/security/crypto.js`. Callers never pick algorithms directly,
so an algorithm change is a one-file change plus a version tag in the output.

| Use | Algorithm | Notes |
|---|---|---|
| Symmetric encryption | **AES-256-GCM** (96-bit IV, 128-bit tag, AAD) | 256-bit keys keep ~128-bit security against Grover-style quantum search. |
| Secrets at rest | **Envelope encryption**: random DEK per record (AES-256-GCM), DEK wrapped by a KEK (AES-256-GCM) | Format `shd.env1.<base64url JSON>` with `kid`; AAD binds the ciphertext to its context (e.g. `user-secret:<uid>:<name>`) so it cannot be replayed for another user. |
| KEK source | `DATA_ENCRYPTION_KEYS="kid:base64(32B)[,kid2:…]"` + `DATA_ENCRYPTION_ACTIVE_KEY_ID`, else **HKDF-SHA-384**(`KEY_STORE_SECRET`) | Production throws `NO_KEK` if neither is set. Dev uses `backend/data/.dev-encryption-key` (git-ignored). |
| Password hashing | **Argon2id** (PHC string, m=19 MiB, t=2, p=1 — OWASP baseline) via `crypto.argon2` (Node 24) | Legacy bcrypt hashes verify and are flagged `needsRehash`. |
| Hashing / MAC | **SHA-384** / HMAC-SHA-384 default | SHA-256 only where an external protocol requires it. |
| Token compare | `crypto.timingSafeEqual` on SHA-384 digests | Length-independent. |
| Signatures | **ML-DSA-65** (FIPS 204) when the runtime's OpenSSL supports it, else Ed25519 | `capabilities()` reports what is available. |

## Key rotation
1. Add a new key: `DATA_ENCRYPTION_KEYS="k1:<old>,k2:<new>"`, set `DATA_ENCRYPTION_ACTIVE_KEY_ID=k2`, deploy.
   New writes use `k2`; old records still decrypt with `k1`.
2. Re-wrap: `UserKeyStore#rotate()` (and `envelopeRewrap` for other stores) re-wraps DEKs under `k2` without touching the data ciphertext.
3. When nothing references `k1` (`kid` column), remove it from the env.

## Post-quantum path (documented, not yet enforced)
- **Transport (TLS):** terminate TLS with the hybrid group **X25519MLKEM768** (Cloudflare / modern
  OpenSSL 3.5+ and browsers already negotiate it). On Render this is controlled by the edge; for
  self-hosting with Node 24 + OpenSSL ≥ 3.5, set `ecdhCurve: 'X25519MLKEM768:X25519'` on the TLS server.
- **Key encapsulation at rest:** `capabilities().mlKem768` reports ML-KEM-768 (FIPS 203) support.
  The envelope format carries `kw` (key-wrap algorithm) so a hybrid wrap
  (`X25519 + ML-KEM-768 → HKDF-SHA-384 → AES-256-GCM`) can be added as `shd.env2` without a data migration.
- **Signatures:** receipts/webhooks can move to ML-DSA-65 (or hybrid Ed25519 + ML-DSA-65) via
  `generateSigningKeyPair()`/`sign()`/`verifySignature()`.
- Symmetric AES-256 and SHA-384 are already considered quantum-resistant at the chosen sizes.
