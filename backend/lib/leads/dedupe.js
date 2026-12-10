'use strict';
const crypto = require('crypto');
const TRACKING = /^(utm_|fbclid$|gclid$|ref$|source$)/i;
function normalizeUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    u.hash = '';
    [...u.searchParams.keys()].forEach((k) => { if (TRACKING.test(k)) u.searchParams.delete(k); });
    u.hostname = u.hostname.toLowerCase();
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '');
    return u.toString();
  } catch { return String(raw || '').trim().toLowerCase(); }
}
function sha1(s) { return crypto.createHash('sha1').update(String(s)).digest('hex'); }
function leadKey(lead) { return sha1(normalizeUrl(lead.url) + '|' + String(lead.quote || '').toLowerCase().trim()); }
function suppressHash(source, handle) { return sha1(String(source || '').toLowerCase() + ':' + String(handle || '').toLowerCase().replace(/^@/, '')); }
function tokens(s) { return new Set(String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean)); }
function jaccard(a, b) {
  const A = tokens(a); const B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0; A.forEach((t) => { if (B.has(t)) inter += 1; });
  return inter / (A.size + B.size - inter);
}
function dedupeLeads(leads) {
  const seen = new Set(); const kept = []; let duplicates = 0;
  for (const lead of leads) {
    const key = leadKey(lead);
    if (seen.has(key) || kept.some((k) => jaccard(k.quote, lead.quote) >= 0.8)) { duplicates += 1; continue; }
    seen.add(key); kept.push({ ...lead, id: key.slice(0, 16) });
  }
  return { kept, duplicates };
}
module.exports = { normalizeUrl, sha1, leadKey, suppressHash, jaccard, dedupeLeads };
