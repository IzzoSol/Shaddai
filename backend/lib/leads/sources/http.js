'use strict';
const UA = 'ShaddaiLeadDesk/1 (+https://shaddai-g81x.onrender.com/leads/)';
function isPrivateHost(host) {
  const h = String(host || '').toLowerCase();
  if (!h || h === 'localhost' || /\.(local|internal|intranet)$/.test(h)) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  return h === '::1' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd');
}
function assertPublicHttpsUrl(raw) {
  const u = new URL(String(raw));
  if (u.protocol !== 'https:' || isPrivateHost(u.hostname)) throw new Error('blocked non-public URL');
  return u;
}
function stripHtml(s) {
  return String(s || '').replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ').trim();
}
async function fetchJson(url, opts) {
  const o = opts || {};
  assertPublicHttpsUrl(url);
  const res = await fetch(url, {
    signal: o.signal || AbortSignal.timeout(5000),
    headers: { 'user-agent': UA, accept: 'application/json', ...(o.headers || {}) },
    method: o.method || 'GET', body: o.body,
  });
  if (res.status === 429) {
    const err = new Error('rate limited (429)');
    err.retryAfter = res.headers.get('retry-after') || null;
    throw err;
  }
  if (!res.ok) {
    let detail = '';
    try { const body = await res.json(); detail = body.error_message || body.message || ''; } catch {}
    throw new Error(`HTTP ${res.status}${detail ? ': ' + detail : ''}`);
  }
  return res.json();
}
function lead(source, fields) {
  const quote = stripHtml(fields.quote || fields.title || '').slice(0, 280);
  if (!fields.url || !quote) return null;
  return {
    id: String(fields.id || fields.url), source, url: String(fields.url),
    author: String(fields.author || 'unknown').slice(0, 80),
    title: stripHtml(fields.title || '').slice(0, 200), quote,
    postedAt: fields.postedAt || null, retrievedAt: new Date().toISOString(),
  };
}
module.exports = { UA, isPrivateHost, assertPublicHttpsUrl, stripHtml, fetchJson, lead };
