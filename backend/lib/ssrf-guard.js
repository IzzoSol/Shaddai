/* ══════════════════════════════════════════════════════════════════
   ssrf-guard.js — block Server-Side Request Forgery.
   Any tool that fetches a USER-supplied URL must go through here.

   - assertPublicUrl(url): http/https only, no credentials, public host
     (resolves hostnames; every resolved address must be public).
   - safeFetch(url, opts): the fetch to actually use. Validates the URL,
     connects through an agent whose DNS lookup REJECTS private addresses
     at connect time (defeats DNS rebinding — the IP that is checked is the
     IP that is dialled), follows redirects MANUALLY re-validating every hop,
     caps size/time, and can enforce a content-type allowlist.

   Address classification uses node:net BlockList (IPv4, IPv6 and
   IPv4-mapped IPv6), so decimal/hex/IPv6-mapped tricks normalise first.
   ══════════════════════════════════════════════════════════════════ */
'use strict';
const dns = require('dns');
const net = require('net');
const http = require('http');
const https = require('https');

const BLOCK = new net.BlockList();
[
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
].forEach(([a, p]) => BLOCK.addSubnet(a, p, 'ipv4'));
[
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 32],
  ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
].forEach(([a, p]) => BLOCK.addSubnet(a, p, 'ipv6'));

function ipIsPrivate(ip) {
  const s = String(ip || '').replace(/^\[|\]$/g, '');
  if (net.isIPv4(s)) return BLOCK.check(s, 'ipv4');
  if (net.isIPv6(s)) {
    const m = s.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/) || s.toLowerCase().match(/^::(\d+\.\d+\.\d+\.\d+)$/);
    if (m) return BLOCK.check(m[1], 'ipv4');
    const hex = s.toLowerCase().match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const n = (parseInt(hex[1], 16) << 16) >>> 0 | parseInt(hex[2], 16);
      return BLOCK.check([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'), 'ipv4');
    }
    return BLOCK.check(s, 'ipv6');
  }
  return true; // not an IP we can classify → treat as unsafe
}

function hostIsBlockedLiteral(host) {
  const h = String(host || '').toLowerCase().trim().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local') ||
      h.endsWith('.lan') || h.endsWith('.home.arpa') || h === 'metadata.google.internal' || h === 'metadata') return true;
  if (net.isIP(h)) return ipIsPrivate(h);
  return false;
}

async function assertPublicHost(host) {
  const h = String(host || '').trim().replace(/^\[|\]$/g, '');
  if (!h) throw new Error('host required');
  if (hostIsBlockedLiteral(h)) throw new Error('blocked: private/loopback/internal host not allowed');
  if (!net.isIP(h)) {
    let addrs;
    try { addrs = await dns.promises.lookup(h, { all: true, verbatim: true }); }
    catch (e) { throw new Error('cannot resolve host'); }
    if (!addrs.length) throw new Error('cannot resolve host');
    for (const a of addrs) if (ipIsPrivate(a.address)) throw new Error('blocked: host resolves to a private IP');
  }
  return h;
}

function parseUserUrl(url) {
  let u;
  try { u = new URL(/^https?:\/\//i.test(String(url)) ? String(url) : 'https://' + String(url)); }
  catch (e) { throw new Error('invalid URL'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('only http/https URLs allowed');
  if (u.username || u.password) throw new Error('credentials in URLs are not allowed');
  return u;
}

async function assertPublicUrl(url) {
  const u = parseUserUrl(url);
  await assertPublicHost(u.hostname);
  return u.toString();
}

// DNS lookup used by the connecting socket: refuses private answers, so the
// checked address IS the dialled address (no TOCTOU / rebinding).
function guardedLookup(hostname, options, cb) {
  if (typeof options === 'function') { cb = options; options = {}; }
  dns.lookup(hostname, { ...options, all: true, verbatim: true }, (err, addrs) => {
    if (err) return cb(err);
    const list = Array.isArray(addrs) ? addrs : [{ address: addrs, family: options.family || 4 }];
    const bad = list.find((a) => ipIsPrivate(a.address));
    if (bad || !list.length) { const e = new Error('blocked: host resolves to a private IP'); e.code = 'ESSRF'; return cb(e); }
    if (options.all) return cb(null, list);
    return cb(null, list[0].address, list[0].family);
  });
}
const httpAgent = new http.Agent({ lookup: guardedLookup, keepAlive: false });
const httpsAgent = new https.Agent({ lookup: guardedLookup, keepAlive: false });

/**
 * safeFetch(url, { method, headers, data, maxRedirects=3, timeoutMs=10000,
 *                  maxBytes=10MB, allowContentTypes:[RegExp], responseType })
 * → { status, headers, data, finalUrl }. Throws on any blocked hop.
 */
async function safeFetch(url, opts = {}) {
  const axios = require('axios');
  const maxRedirects = opts.maxRedirects == null ? 3 : opts.maxRedirects;
  let current = await assertPublicUrl(url);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const r = await axios.request({
      url: current,
      method: opts.method || 'GET',
      headers: opts.headers || {},
      data: opts.data,
      timeout: opts.timeoutMs || 10000,
      maxRedirects: 0,
      maxContentLength: opts.maxBytes || 10 * 1024 * 1024,
      maxBodyLength: 1024 * 1024,
      responseType: opts.responseType || 'arraybuffer',
      httpAgent, httpsAgent, proxy: false,
      validateStatus: () => true,
    });
    if (r.status >= 300 && r.status < 400 && r.headers.location) {
      current = await assertPublicUrl(new URL(r.headers.location, current).toString());
      continue;
    }
    if (opts.allowContentTypes) {
      const ct = String(r.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (!opts.allowContentTypes.some((re) => re.test(ct))) {
        const e = new Error('blocked: unexpected content-type ' + (ct || 'none')); e.code = 'ECONTENTTYPE'; throw e;
      }
    }
    return { status: r.status, headers: r.headers, data: r.data, finalUrl: current };
  }
  throw new Error('too many redirects');
}

module.exports = { assertPublicHost, assertPublicUrl, ipIsPrivate, hostIsBlockedLiteral, safeFetch, guardedLookup, httpAgent, httpsAgent };
