'use strict';
const crypto = require('crypto');

function isPrivateHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (!h || h === 'localhost' || /(^|\.)(local|internal|intranet)$/.test(h)) return true;
  if (h === '::1' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) || (a === 169 && b === 254) || a >= 224) return true;
  }
  return false;
}
function assertPublicUrl(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { throw new Error('invalid url'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('url must be http(s)');
  if (isPrivateHost(u.hostname)) throw new Error('private host rejected');
  if (u.username || u.password) throw new Error('url credentials rejected');
  return u;
}
function normalizeUrl(raw) {
  try {
    const u = assertPublicUrl(raw);
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_|ref|ref_src|fbclid|gclid|mc_|igshid)/i.test(k)) u.searchParams.delete(k);
    }
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '');
    return u.toString();
  } catch { return String(raw || '').trim().toLowerCase(); }
}
function sha1(s) { return crypto.createHash('sha1').update(String(s)).digest('hex'); }
function dedupeKey(lead) {
  return sha1(normalizeUrl(lead && lead.url) + '|' + String((lead && lead.quote) || '').toLowerCase().trim());
}
function tokens(s) {
  return new Set(String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2));
}
function jaccard(a, b) {
  const A = tokens(a); const B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}
function dedupeLeads(leads) {
  const kept = []; const seen = new Set(); let duplicate = 0;
  for (const lead of leads || []) {
    const key = dedupeKey(lead);
    if (seen.has(key) || kept.some((k) => jaccard(k.quote, lead.quote) >= 0.8)) { duplicate++; continue; }
    seen.add(key);
    kept.push({ ...lead, id: lead.id || key.slice(0, 16) });
  }
  return { leads: kept, duplicate };
}
// Outreach-memory suppression (slice 3). The client sends only
// sha1(source + ':' + handle) hashes; raw handles never reach the server.
function normalizeHandle(handle) {
  return String(handle || '').trim().replace(/^@+/, '').toLowerCase();
}
function authorHash(source, handle) {
  return sha1(String(source || '').trim().toLowerCase() + ':' + normalizeHandle(handle));
}
function filterSuppressed(leads, suppressHashes) {
  const suppress = new Set((Array.isArray(suppressHashes) ? suppressHashes : [])
    .filter((h) => typeof h === 'string' && /^[a-f0-9]{40}$/i.test(h))
    .map((h) => h.toLowerCase()));
  const kept = []; let suppressed = 0;
  for (const lead of leads || []) {
    if (suppress.has(authorHash(lead && lead.source, lead && (lead.author || lead.handle)))) { suppressed++; continue; }
    kept.push(lead);
  }
  return { leads: kept, suppressed };
}
module.exports = { isPrivateHost, assertPublicUrl, normalizeUrl, sha1, dedupeKey, jaccard, dedupeLeads,
  normalizeHandle, authorHash, filterSuppressed };
