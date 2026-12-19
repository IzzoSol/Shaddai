'use strict';
const { assertPublicUrl } = require('../dedupe');
const UA = 'ShaddaiLeadDesk/1 (+https://shaddai-g81x.onrender.com/leads/)';

async function fetchJson(url, opts) {
  const o = opts || {};
  assertPublicUrl(url);
  const doFetch = o.fetchImpl || globalThis.fetch;
  if (!doFetch) throw new Error('fetch unavailable');
  const timeoutMs = o.timeoutMs || 5000;
  const signals = [AbortSignal.timeout(timeoutMs)];
  if (o.signal) signals.push(o.signal);
  const signal = typeof AbortSignal.any === 'function' ? AbortSignal.any(signals) : signals[0];
  const res = await doFetch(url, {
    method: 'GET',
    signal,
    redirect: 'follow',
    headers: { 'user-agent': UA, accept: 'application/json', ...(o.headers || {}) },
  });
  if (res.status === 429) {
    const retry = res.headers && res.headers.get ? res.headers.get('retry-after') : null;
    const err = new Error('rate limited (429)' + (retry ? '; retry-after ' + retry : ''));
    err.status = 429; err.retryAfter = retry;
    throw err;
  }
  if (!res.ok) {
    let detail = '';
    try { const b = await res.json(); detail = b.error_message || b.error || ''; } catch {}
    const err = new Error('HTTP ' + res.status + (detail ? ': ' + String(detail).slice(0, 160) : ''));
    err.status = res.status;
    throw err;
  }
  return res.json();
}
module.exports = { fetchJson, UA };
