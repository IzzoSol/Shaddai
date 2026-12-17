'use strict';

/**
 * Deployed smoke checks (Release Gate G3, 2026-11-27).
 *
 * The CI gate proves the code; these checks prove a deployment.
 * Each check is safe to run against production: plain GETs plus
 * one anonymous import-preview POST that must refuse 401 and
 * registers nothing either way. No credentials, no money moves,
 * no records written. A check passes only on the exact status
 * and payload shape the real routes return, so a suspended,
 * misrouted, or half-booted deployment fails loudly instead of
 * looking healthy. Pure apart from the injected fetch: callers
 * surface the returned checks and exit nonzero on any failure.
 */

const DEFAULT_TIMEOUT_MS = 10000;

async function fetchJson(fetchImpl, url, init, timeoutMs) {
  try {
    const res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    let json = null;
    try { json = await res.json(); } catch (e) { /* non-JSON body: status still reported */ }
    return { status: res.status, json };
  } catch (e) {
    return { status: 0, json: null, error: e && e.message ? e.message : String(e) };
  }
}

function check(name, ok, status, detail) {
  return { name, ok: !!ok, status: status || 0, detail: String(detail || '') };
}

async function runSmokeChecks(baseUrl, opts = {}) {
  const fetchImpl = typeof opts.fetchImpl === 'function' ? opts.fetchImpl : fetch;
  const timeoutMs = Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0 ? opts.timeoutMs : DEFAULT_TIMEOUT_MS;
  const checkedAt = new Date().toISOString();

  let base;
  try {
    const parsed = new URL(String(baseUrl || ''));
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('protocol must be http or https');
    base = parsed.href.replace(/\/+$/, '');
  } catch (e) {
    return { ok: false, baseUrl: String(baseUrl || ''), checkedAt, checks: [check('config', false, 0, `invalid base URL: ${e.message}`)] };
  }

  const checks = [];

  // Health: the deployment answers and reports itself operational
  // with a version a human can compare against the release.
  const health = await fetchJson(fetchImpl, `${base}/api/health`, { method: 'GET' }, timeoutMs);
  const healthOk = health.status === 200 && health.json && health.json.status === 'operational'
    && typeof health.json.version === 'string' && health.json.version.length > 0;
  checks.push(check('health', healthOk, health.status,
    health.error ? health.error : `status=${health.json && health.json.status} version=${health.json && health.json.version}`));

  // Public catalog: the forge page can render its kits without a
  // session, so the dashboard's first paint has real data.
  const kits = await fetchJson(fetchImpl, `${base}/api/agent-forge/kits`, { method: 'GET' }, timeoutMs);
  const kitsOk = kits.status === 200 && kits.json && kits.json.ok === true && Array.isArray(kits.json.kits);
  checks.push(check('forge-kits', kitsOk, kits.status,
    kits.error ? kits.error : `kits=${kits.json && Array.isArray(kits.json.kits) ? kits.json.kits.length : 'missing'}`));

  // Public catalog, second surface: trait options for the same page.
  const traits = await fetchJson(fetchImpl, `${base}/api/agent-forge/traits`, { method: 'GET' }, timeoutMs);
  const traitsOk = traits.status === 200 && traits.json && traits.json.ok === true && Array.isArray(traits.json.traits);
  checks.push(check('forge-traits', traitsOk, traits.status,
    traits.error ? traits.error : `traits=${traits.json && Array.isArray(traits.json.traits) ? traits.json.traits.length : 'missing'}`));

  // Write gate: importing a bot needs a signed-in identity. An
  // anonymous preview must refuse 401; anything else means the
  // deployment's auth gate is open. Preview registers nothing,
  // so this probe writes nothing even if the gate were broken.
  const gate = await fetchJson(fetchImpl, `${base}/api/agent-forge/import/preview`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ source: 'grok', name: 'Smoke Check', persona: 'smoke probe' }),
  }, timeoutMs);
  checks.push(check('import-auth-gate', gate.status === 401, gate.status,
    gate.error ? gate.error : `anonymous import preview answered ${gate.status}, expected 401`));

  return { ok: checks.every((c) => c.ok), baseUrl: base, checkedAt, checks };
}

module.exports = { runSmokeChecks, DEFAULT_TIMEOUT_MS };
