'use strict';
// ssrf-guard-loader.js — fail-closed loading for the SSRF guard.
//
// agent-engine's user-URL tools (fetch_url, get_rss_feed) must never fetch
// when the guard cannot be loaded: a missing/corrupt guard module used to
// fall back to an allow-all stub, silently disabling SSRF protection
// (loopback, private ranges, cloud metadata) while the tools kept working.
// This loader returns a guard whose checks throw instead, so the tools
// report "Blocked (SSRF guard)" and no outbound request is made.
function unavailableGuard() {
  const fail = async () => { throw new Error('SSRF guard unavailable'); };
  return { assertPublicUrl: fail, assertPublicHost: fail };
}

function loadSsrfGuard(loader) {
  const load = typeof loader === 'function' ? loader : () => require('./ssrf-guard');
  let guard;
  try { guard = load(); } catch (_) { return unavailableGuard(); }
  if (!guard || typeof guard.assertPublicUrl !== 'function') return unavailableGuard();
  return guard;
}

module.exports = { loadSsrfGuard };
