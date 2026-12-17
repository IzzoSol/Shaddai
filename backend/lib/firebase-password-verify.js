'use strict';
/* firebase-password-verify — real email/password verification for the
 * server login route. Firebase Admin SDK (auth.getUser) does NOT check a
 * password; it only proves the account exists. The supported server-side
 * check is the Identity Toolkit REST signInWithPassword call, which needs
 * the project's Web API key in FIREBASE_API_KEY (or FIREBASE_WEB_API_KEY).
 * FAIL CLOSED: no key, network error, or any non-ok answer = not verified.
 * Never logs the password or the key. */
async function verifyFirebasePassword(email, password, opts = {}) {
  const apiKey = opts.apiKey || process.env.FIREBASE_API_KEY || process.env.FIREBASE_WEB_API_KEY || '';
  if (!apiKey || !email || !password) return { ok: false, reason: 'not-configured' };
  const fetchFn = opts.fetchFn || globalThis.fetch;
  if (typeof fetchFn !== 'function') return { ok: false, reason: 'no-fetch' };
  try {
    const r = await fetchFn(
      'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(apiKey),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: String(email), password: String(password), returnSecureToken: false }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!r.ok) return { ok: false, reason: 'rejected' };
    const data = await r.json().catch(() => null);
    if (!data || !data.localId) return { ok: false, reason: 'rejected' };
    return { ok: true, uid: String(data.localId) };
  } catch (_) {
    return { ok: false, reason: 'unreachable' };
  }
}
module.exports = { verifyFirebasePassword };
