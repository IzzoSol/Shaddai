'use strict';
/**
 * PIKADON resolver policy (SIM/local, 2026-11-27).
 * NOT mounted in server-production.js or any live router. This is the
 * resolver-policy SIM slice behind the scanUrl coverage: a lexical URL
 * policy plus a stub-resolver policy, with ALLOW / DENY / UNKNOWN
 * verdicts that fail closed (DENY blocks, UNKNOWN blocks; only ALLOW
 * lets the scanUrl composite proceed on its own heuristics).
 *
 * No real network, no DNS: hostname resolution is an injected stub
 * resolver only — (hostname) => { addresses: [...] } (or a bare array).
 * Nothing here opens a socket, resolves a real name, or retrieves a URL.
 *
 * Lexical policy (pure, no resolver needed):
 *   - scheme allowlist: https only; http/data/file/etc are DENY.
 *   - URL credentials (userinfo) are DENY.
 *   - IP-literal hosts in private/loopback/link-local/metadata/reserved
 *     ranges are DENY (the URL parser normalises obfuscated IPv4 forms
 *     such as 0x7f000001 or 2130706433 to dotted decimal before checks).
 *   - metadata/internal hostnames (metadata.google.internal, metadata,
 *     instance-data, localhost, *.local, *.internal) are DENY.
 *   - unparseable or non-string input is UNKNOWN (fail closed).
 * Resolver policy (stub resolver injected, non-literal hostname):
 *   - any returned address that is private/metadata/reserved is DENY;
 *   - resolver throw, malformed result, empty answer, or a malformed
 *     address is UNKNOWN (fail closed);
 *   - an all-public answer is ALLOW and the validated address set is
 *     returned as `pinnedAddresses` — the pin for this check.
 * Rebinding defence: a later lookup must never silently replace the
 * pin. verifyPinnedAddresses() re-runs the stub resolver and DENYs if
 * the new answer contains a non-public address or any address outside
 * the pinned set; evaluateUrlPolicy({ confirm: true }) performs that
 * second lookup inside one check, and createPolicyChecker() keeps the
 * pin per hostname across checks. A resolver that answers public first
 * and private second is therefore DENY.
 *
 * Redirect re-validation (SIM refill, 2026-11-27): evaluateRedirectChain
 * re-runs every redirect target through evaluateUrlPolicy with the stub
 * resolver — https→http downgrade DENY, max 5 hops (6th DENY), redirect
 * loop DENY, private/metadata hop DENY, UNKNOWN hop fails closed, and
 * relative targets are resolved against the current URL first. This is
 * policy logic over a caller-supplied hop list only; no fetch follows
 * any redirect here.
 *
 * CNAME-chain validation (SIM refill, 2026-11-27): evaluateCnameChain
 * follows stub CNAME targets from a hostname — max depth 8 (9th DENY),
 * loop DENY, every target re-checked against the lexical policy
 * (metadata/internal DENY), final A/AAAA answers validated through the
 * stub resolver (non-public DENY; throw/malformed/empty UNKNOWN),
 * dangling CNAME UNKNOWN, ALLOW returns the validated final answer
 * set as pinnedAddresses. Stub CNAME answers only; no DNS lookup runs.
 *
 * Still owed before any live claim (real-DNS vs lexical-only decision):
 * real DNS would additionally need pinned resolution at retrieval time
 * (connect only to the validated pinned addresses, with TLS SNI/Host
 * bound to the original hostname), fetch-time redirect re-validation
 * and fetch-time CNAME-chain validation (the SIM chain policies above
 * applied at retrieval, with a fresh pinned resolution per hop), plus
 * resolver timeouts and TTL/rebinding-window handling. None of that
 * exists here; SIM_NOT_MOUNTED stays.
 */

const MOUNT_STATUS = 'SIM_NOT_MOUNTED';

const VERDICTS = ['ALLOW', 'DENY', 'UNKNOWN'];

const METADATA_IPS = new Set([
  '169.254.169.254', // AWS/GCP/Azure IMDS
  '169.254.170.2', // ECS task metadata
  '100.100.100.200', // Alibaba Cloud metadata
  '192.0.0.192', // Oracle Cloud metadata
]);

const METADATA_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata.google',
  'metadata',
  'instance-data',
  'instance-data-compute',
]);

const RESOLVER_POLICY = {
  status: MOUNT_STATUS,
  label: 'SIM/local resolver policy only — not mounted in live routes',
  network: 'none — lexical checks are pure; hostname resolution is an injected stub resolver only',
  verdicts: {
    ALLOW: 'policy passes; scanUrl heuristics still apply in the composite',
    DENY: 'composite audit FAIL 403',
    UNKNOWN: 'composite audit UNKNOWN 503 (fail closed), unless scanUrl already blocks definitively',
  },
  lexical: [
    'https scheme only; every other scheme DENY',
    'URL credentials (userinfo) DENY',
    'IP-literal private/loopback/link-local/metadata/reserved DENY',
    'metadata/internal hostnames DENY (metadata.google.internal, metadata, instance-data, localhost, *.local, *.internal)',
    'unparseable input UNKNOWN',
  ],
  resolver: [
    'stub resolver interface: (hostname) => { addresses: [...] } or a bare address array; synchronous only',
    'any non-public address in the answer DENY; throw/malformed/empty answer UNKNOWN',
    'validated public answer returned as pinnedAddresses for the check',
    'second lookup outside the pin (rebinding) DENY via verifyPinnedAddresses / confirm / createPolicyChecker',
  ],
  redirect: [
    'SIM chain policy only: evaluateRedirectChain re-runs the start URL and every redirect target through evaluateUrlPolicy (stub resolver, no fetch)',
    'https→http downgrade DENY; max 5 hops (6th DENY); redirect loop DENY; private/metadata hop DENY; UNKNOWN hop UNKNOWN (fail closed)',
    'relative redirect targets resolved against the current URL, then re-evaluated',
    'evaluation stops at the first non-ALLOW hop; per-hop verdicts plus a final verdict are returned',
  ],
  cname: [
    'SIM chain policy only: evaluateCnameChain follows stub CNAME targets (max depth 8; 9th DENY; loop DENY), re-checking every target against lexical policy',
    'final A/AAAA answers validated through the stub resolver; dangling CNAME UNKNOWN (fail closed); ALLOW returns the validated set as pinnedAddresses',
  ],
  decisionOwed: [
    'real DNS vs lexical-only remains undecided; this SIM makes no DNS claim',
    'real DNS would additionally need pinned resolution at retrieval time (connect only to validated pinned addresses, TLS SNI/Host bound to the original hostname)',
    'real DNS would additionally need fetch-time redirect re-validation (the SIM chain policy applied at retrieval, every redirect target re-run through policy with a fresh pinned resolution)',
    'real DNS would additionally need fetch-time CNAME-chain validation (the SIM evaluateCnameChain policy applied at retrieval), resolver timeouts, and TTL/rebinding-window handling',
  ],
};

const MAX_REDIRECT_HOPS = 5;

const REDIRECT_POLICY = {
  status: MOUNT_STATUS,
  label: 'SIM/local redirect re-validation policy only — not mounted in live routes',
  network: 'none — chain policy over a caller-supplied hop list; hostname resolution is an injected stub resolver only',
  maxHops: MAX_REDIRECT_HOPS,
  rules: [
    'start URL and every hop re-evaluated through evaluateUrlPolicy',
    'https→http downgrade DENY',
    'more than 5 hops DENY (6th hop)',
    'redirect loop (a resolved target repeats an earlier URL) DENY',
    'hop to private/metadata/reserved DENY (via evaluateUrlPolicy)',
    'UNKNOWN hop → UNKNOWN final verdict (fail closed)',
    'relative hop resolved against the current URL, then re-evaluated',
  ],
  decisionOwed: [
    'fetch-time pinning per hop (connect only to validated pinned addresses, TLS SNI/Host bound to the hop hostname) still owed',
    'CNAME-chain validation has a SIM proof over stubs (evaluateCnameChain); fetch-time application with real DNS, resolver timeouts, and TTL/rebinding-window handling still owed',
  ],
};

const MAX_CNAME_DEPTH = 8;

const CNAME_POLICY = {
  status: MOUNT_STATUS,
  label: 'SIM/local CNAME-chain validation policy only — not mounted in live routes',
  network: 'none — chain policy over injected stub CNAME/resolver functions only; no DNS lookup is performed',
  maxDepth: MAX_CNAME_DEPTH,
  rules: [
    'start hostname and every CNAME target re-checked against lexical policy (metadata/internal DENY, non-public IP literal DENY, malformed UNKNOWN)',
    'more than 8 CNAME hops DENY (9th hop)',
    'CNAME loop (a target repeats an earlier hostname) DENY',
    'final A/AAAA answers validated through the stub resolver: any non-public address DENY; throw/malformed/empty UNKNOWN',
    'dangling CNAME (chain ends with no final answers) UNKNOWN (fail closed)',
    'ALLOW returns the validated final answer set as pinnedAddresses',
  ],
  decisionOwed: [
    'fetch-time pinning per hop (connect only to validated pinned addresses, TLS SNI/Host bound to the original hostname) still owed',
    'applying this chain policy at retrieval time with real DNS still owed; resolver timeouts and TTL/rebinding-window handling still owed',
  ],
};

function ipv4ToInt(str) {
  const parts = String(str).split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const byte = parseInt(p, 10);
    if (byte > 255) return null;
    n = (n << 8) | byte;
  }
  return n >>> 0;
}

function classifyIPv4(n) {
  const a = n >>> 24;
  const b = (n >>> 16) & 0xff;
  if (a === 0) return 'reserved'; // 0.0.0.0/8
  if (a === 10) return 'private'; // 10.0.0.0/8
  if (a === 127) return 'loopback'; // 127.0.0.0/8
  if (a === 169 && b === 254) return 'link-local'; // 169.254.0.0/16
  if ((n >>> 20) === (172 * 16 + 1)) return 'private'; // 172.16.0.0/12
  if (a === 192 && b === 168) return 'private'; // 192.168.0.0/16
  if ((n >>> 22) === (100 * 4 + 1)) return 'private'; // 100.64.0.0/10 shared
  if (a === 192 && b === 0) return 'reserved'; // 192.0.0.0/24 (incl. 192.0.0.192 metadata)
  if (a === 192 && b === 88 && ((n >>> 8) & 0xff) === 99) return 'reserved'; // 192.88.99.0/24
  if (a === 198 && (b === 18 || b === 19)) return 'reserved'; // 198.18.0.0/15 benchmarking
  if ((a === 192 && b === 0 && ((n >>> 8) & 0xff) === 2) || (a === 198 && b === 51 && ((n >>> 8) & 0xff) === 100) || (a === 203 && b === 0 && ((n >>> 8) & 0xff) === 113)) return 'reserved'; // TEST-NET 1/2/3
  if (a >= 224) return 'reserved'; // multicast 224/4 + reserved 240/4
  return 'public';
}

/** Parse an IPv6 literal into 8 groups, or null when malformed. */
function ipv6Groups(str) {
  let s = String(str).trim().toLowerCase().replace(/^\[|\]$/g, '');
  const zone = s.indexOf('%');
  if (zone !== -1) s = s.slice(0, zone);
  if (!s) return null;
  const v4 = s.match(/(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  let tail = [];
  if (v4) {
    const n = ipv4ToInt(v4[1]);
    if (n === null) return null;
    tail = [(n >>> 16) & 0xffff, n & 0xffff];
    s = s.slice(0, s.length - v4[1].length).replace(/:$/, '');
    if (s.endsWith(':')) s += ':';
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const parsePart = (part) => {
    if (!part) return [];
    const out = [];
    for (const g of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };
  const head = parsePart(halves[0]);
  const rest = halves.length === 2 ? parsePart(halves[1]) : [];
  if (head === null || rest === null) return null;
  let groups;
  if (halves.length === 2) {
    const missing = 8 - tail.length - head.length - rest.length;
    if (missing < 1) return null;
    groups = [...head, ...Array(missing).fill(0), ...rest, ...tail];
  } else {
    groups = [...head, ...tail];
  }
  return groups.length === 8 ? groups : null;
}

function classifyIPv6(groups) {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
  const zeros = (from, to) => groups.slice(from, to + 1).every((g) => g === 0);
  if (zeros(0, 7)) return 'reserved'; // :: unspecified
  if (zeros(0, 6) && g7 === 1) return 'loopback'; // ::1
  if (zeros(0, 4) && g5 === 0xffff) {
    const n = ((g6 << 16) | g7) >>> 0; // ::ffff:a.b.c.d mapped
    return classifyIPv4(n);
  }
  if ((g0 & 0xffc0) === 0xfe80) return 'link-local'; // fe80::/10
  if ((g0 & 0xfe00) === 0xfc00) return 'private'; // fc00::/7 unique local
  if ((g0 & 0xff00) === 0xff00) return 'reserved'; // ff00::/8 multicast
  if (g0 === 0x2001 && g1 === 0x0db8) return 'reserved'; // 2001:db8::/32 documentation
  if (g0 === 0x0100 && (g1 & 0xffc0) === 0) return 'reserved'; // 100::/64 discard-only (approx)
  return 'public';
}

/**
 * Classify one address string: 'public' | 'private' | 'loopback' |
 * 'link-local' | 'metadata' | 'reserved' | 'invalid'. Metadata IPs are
 * named before their range class so reasons can say why.
 */
function classifyAddress(addr) {
  const a = String(addr == null ? '' : addr).trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!a) return 'invalid';
  if (METADATA_IPS.has(a)) return 'metadata';
  const n = ipv4ToInt(a);
  if (n !== null) return classifyIPv4(n);
  const groups = ipv6Groups(a);
  if (groups) {
    const mapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
    if (mapped) {
      const dotted = [groups[6] >>> 8, groups[6] & 0xff, groups[7] >>> 8, groups[7] & 0xff].join('.');
      if (METADATA_IPS.has(dotted)) return 'metadata';
    }
    return classifyIPv6(groups);
  }
  return 'invalid';
}

function isPublicAddress(addr) {
  return classifyAddress(addr) === 'public';
}

function normalizeHostname(hostname) {
  return String(hostname == null ? '' : hostname).trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
}

function isMetadataHostname(hostname) {
  const h = normalizeHostname(hostname);
  return METADATA_HOSTNAMES.has(h)
    || h === 'localhost' || h.endsWith('.localhost')
    || h === 'ip6-localhost' || h === 'ip6-loopback'
    || h.endsWith('.local') || h.endsWith('.internal');
}

function isIpLiteral(hostname) {
  const h = normalizeHostname(hostname);
  return ipv4ToInt(h) !== null || ipv6Groups(h) !== null;
}

function resolverAddresses(resolved) {
  if (Array.isArray(resolved)) return resolved.map(String);
  if (resolved && typeof resolved === 'object' && Array.isArray(resolved.addresses)) {
    return resolved.addresses.map(String);
  }
  return null;
}

/** Validate one stub-resolver answer set. Returns { addresses } or { verdict, reasons }. */
function validateAnswerSet(hostname, resolved) {
  const addresses = resolverAddresses(resolved);
  if (addresses === null) {
    return { verdict: 'UNKNOWN', reasons: [`resolver returned a malformed result for ${hostname}`] };
  }
  if (addresses.length === 0) {
    return { verdict: 'UNKNOWN', reasons: [`resolver returned no addresses for ${hostname}`] };
  }
  const reasons = [];
  const pinned = [];
  for (const addr of addresses) {
    const cls = classifyAddress(addr);
    if (cls === 'invalid') {
      return { verdict: 'UNKNOWN', reasons: [`resolver returned a malformed address for ${hostname}`] };
    }
    if (cls !== 'public') {
      reasons.push(`resolver returned internal/private address ${addr} for ${hostname} (${cls})`);
    } else if (!pinned.includes(addr)) {
      pinned.push(addr);
    }
  }
  if (reasons.length) return { verdict: 'DENY', reasons };
  return { addresses: pinned };
}

function resolveOnce(hostname, resolver) {
  let resolved;
  try {
    resolved = resolver(hostname);
  } catch (_) {
    return { verdict: 'UNKNOWN', reasons: [`resolver failed for ${hostname}`] };
  }
  return validateAnswerSet(hostname, resolved);
}

/**
 * Second-lookup rebinding guard: re-run the stub resolver for a
 * hostname whose validated answer set was pinned by an earlier check.
 * DENY when the new answer holds a non-public address or any address
 * outside the pin; UNKNOWN when the resolver fails or answers badly.
 */
function verifyPinnedAddresses(hostname, pinnedAddresses, resolver) {
  const host = normalizeHostname(hostname);
  if (!host || !Array.isArray(pinnedAddresses) || pinnedAddresses.length === 0 || typeof resolver !== 'function') {
    return { verdict: 'UNKNOWN', reasons: ['pinned-address verification requires a hostname, a pinned set, and a resolver'], hostname: host, pinnedAddresses: null };
  }
  const again = resolveOnce(host, resolver);
  if (again.verdict) return { verdict: again.verdict, reasons: again.reasons, hostname: host, pinnedAddresses: null };
  const outside = again.addresses.filter((addr) => !pinnedAddresses.includes(addr));
  if (outside.length) {
    return { verdict: 'DENY', reasons: [`resolver answer for ${host} escaped the pinned set (rebinding): ${outside.join(', ')}`], hostname: host, pinnedAddresses: null };
  }
  return { verdict: 'ALLOW', reasons: [`resolver answer for ${host} still matches the pinned set`], hostname: host, pinnedAddresses: [...pinnedAddresses] };
}

function result(verdict, reasons, extra = {}) {
  return { verdict, reasons, hostname: '', scheme: '', pinnedAddresses: null, lexicalOnly: false, resolverUsed: false, status: MOUNT_STATUS, ...extra };
}

/**
 * Evaluate the resolver policy for one URL value.
 * Options: { resolver, confirm } — resolver is a synchronous stub;
 * confirm performs the second-lookup rebinding guard inside the check.
 */
function evaluateUrlPolicy(value, { resolver, confirm = false } = {}) {
  if (typeof value !== 'string' || !value.trim()) {
    return result('UNKNOWN', ['URL is empty or not a string']);
  }
  let parsed;
  try {
    parsed = new URL(value.trim());
  } catch (_) {
    return result('UNKNOWN', ['URL could not be parsed']);
  }
  const scheme = parsed.protocol.toLowerCase();
  const hostname = normalizeHostname(parsed.hostname);
  const base = { hostname, scheme };
  if (scheme !== 'https:') {
    return result('DENY', [`scheme "${scheme}" is not allowed (https only)`], base);
  }
  if (parsed.username || parsed.password) {
    return result('DENY', ['URL credentials (userinfo) are not allowed'], base);
  }
  if (!hostname) {
    return result('UNKNOWN', ['URL has no hostname'], base);
  }
  if (isIpLiteral(hostname)) {
    const cls = classifyAddress(hostname);
    if (cls === 'invalid') return result('UNKNOWN', [`IP-literal host "${hostname}" could not be classified`], base);
    if (cls !== 'public') {
      return result('DENY', [`IP-literal host ${hostname} is ${cls} (internal/private address)`], base);
    }
    return result('ALLOW', [`IP-literal host ${hostname} is public`], { ...base, pinnedAddresses: [hostname] });
  }
  if (isMetadataHostname(hostname)) {
    return result('DENY', [`hostname ${hostname} is a metadata/internal name`], base);
  }
  if (typeof resolver !== 'function') {
    return result('ALLOW', [`hostname ${hostname} passes lexical policy (no resolver supplied; no DNS claim)`], { ...base, lexicalOnly: true });
  }
  const first = resolveOnce(hostname, resolver);
  if (first.verdict) return result(first.verdict, first.reasons, { ...base, resolverUsed: true });
  const pinnedAddresses = first.addresses;
  if (confirm) {
    const check = verifyPinnedAddresses(hostname, pinnedAddresses, resolver);
    if (check.verdict !== 'ALLOW') {
      return result(check.verdict, [...check.reasons], { ...base, resolverUsed: true });
    }
  }
  return result('ALLOW', [`hostname ${hostname} resolves (stub) to public addresses only`], { ...base, resolverUsed: true, pinnedAddresses });
}

function loopKey(urlString) {
  try {
    const u = new URL(urlString);
    u.hash = '';
    return u.href;
  } catch (_) {
    return String(urlString);
  }
}

/**
 * Evaluate a redirect chain in SIM: the start URL plus each redirect
 * target in `hops` (raw Location values, absolute or relative) is
 * re-run through evaluateUrlPolicy with the stub resolver. Rules:
 * https→http downgrade DENY; more than MAX_REDIRECT_HOPS hops DENY;
 * a resolved target repeating an earlier URL (loop) DENY; a DENY hop
 * (e.g. private/metadata) DENYs the chain; an UNKNOWN hop makes the
 * chain UNKNOWN. Evaluation stops at the first non-ALLOW hop (a
 * blocked redirect is never followed). Returns per-hop verdicts
 * (index 0 is the start URL) plus the final verdict. No fetch, no DNS.
 * Third argument: a stub resolver function, or { resolver, confirm }.
 */
function evaluateRedirectChain(startUrl, hops, resolverOrOptions) {
  const options = typeof resolverOrOptions === 'function'
    ? { resolver: resolverOrOptions }
    : (resolverOrOptions && typeof resolverOrOptions === 'object' ? resolverOrOptions : {});
  const { resolver, confirm = false } = options;
  const chainResult = (verdict, reasons, hopVerdicts, finalUrl) => ({
    verdict,
    reasons,
    hops: hopVerdicts,
    finalUrl: finalUrl || '',
    hopCount: hopVerdicts.length ? hopVerdicts.length - 1 : 0,
    maxHops: MAX_REDIRECT_HOPS,
    status: MOUNT_STATUS,
  });
  if (!Array.isArray(hops)) {
    return chainResult('UNKNOWN', ['redirect hops must be an array'], [], '');
  }
  const hopVerdicts = [];
  const seen = new Set();
  let current = typeof startUrl === 'string' ? startUrl.trim() : startUrl;
  let previousScheme = '';
  const steps = [startUrl, ...hops];
  for (let i = 0; i < steps.length; i += 1) {
    const raw = steps[i];
    if (i > MAX_REDIRECT_HOPS) {
      hopVerdicts.push({ index: i, url: '', raw: typeof raw === 'string' ? raw : '', verdict: 'DENY', reasons: [`redirect chain exceeds ${MAX_REDIRECT_HOPS} hops`], hostname: '', scheme: '', pinnedAddresses: null });
      return chainResult('DENY', [`redirect chain exceeds ${MAX_REDIRECT_HOPS} hops`], hopVerdicts, current);
    }
    let resolved = raw;
    if (i > 0) {
      if (typeof raw !== 'string' || !raw.trim()) {
        hopVerdicts.push({ index: i, url: '', raw: '', verdict: 'UNKNOWN', reasons: ['redirect hop is empty or not a string'], hostname: '', scheme: '', pinnedAddresses: null });
        return chainResult('UNKNOWN', ['redirect hop is empty or not a string'], hopVerdicts, current);
      }
      try {
        resolved = new URL(raw.trim(), current).href;
      } catch (_) {
        hopVerdicts.push({ index: i, url: '', raw: raw.trim(), verdict: 'UNKNOWN', reasons: ['redirect hop could not be resolved against the current URL'], hostname: '', scheme: '', pinnedAddresses: null });
        return chainResult('UNKNOWN', ['redirect hop could not be resolved against the current URL'], hopVerdicts, current);
      }
      const key = loopKey(resolved);
      if (seen.has(key)) {
        hopVerdicts.push({ index: i, url: resolved, raw: raw.trim(), verdict: 'DENY', reasons: [`redirect loop: ${resolved} already visited`], hostname: '', scheme: '', pinnedAddresses: null });
        return chainResult('DENY', [`redirect loop: ${resolved} already visited`], hopVerdicts, current);
      }
    }
    const verdict = evaluateUrlPolicy(resolved, { resolver, confirm });
    const reasons = [...verdict.reasons];
    let hopVerdict = verdict.verdict;
    if (i > 0 && previousScheme === 'https:' && verdict.scheme === 'http:') {
      hopVerdict = 'DENY';
      reasons.unshift('https→http downgrade is not allowed');
    }
    hopVerdicts.push({
      index: i,
      url: typeof resolved === 'string' ? resolved : '',
      raw: typeof raw === 'string' ? raw.trim() : '',
      verdict: hopVerdict,
      reasons,
      hostname: verdict.hostname,
      scheme: verdict.scheme,
      pinnedAddresses: verdict.pinnedAddresses,
      lexicalOnly: verdict.lexicalOnly,
      resolverUsed: verdict.resolverUsed,
    });
    if (hopVerdict !== 'ALLOW') {
      return chainResult(hopVerdict, reasons.map((r) => `hop ${i}: ${r}`), hopVerdicts, current);
    }
    seen.add(loopKey(resolved));
    previousScheme = verdict.scheme;
    current = resolved;
  }
  return chainResult('ALLOW', [`redirect chain of ${hops.length} hop(s) passes policy`], hopVerdicts, current);
}

function isValidHostnameSyntax(host) {
  if (!host || host.length > 253) return false;
  const labels = host.split('.');
  if (labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return false;
  if (/^\d+$/.test(labels[labels.length - 1])) return false; // all-numeric TLD is not a hostname
  return true;
}

/**
 * Lexical re-check for one hostname in a CNAME chain. Returns
 * { verdict, reasons, hostname } on DENY/UNKNOWN, { hostname } when the
 * name passes, or { hostname, terminalAddress } for a public IP literal
 * (mirrors evaluateUrlPolicy: literals never consult a resolver).
 */
function lexicalHostnameCheck(hostname) {
  if (typeof hostname !== 'string' || !hostname.trim()) {
    return { verdict: 'UNKNOWN', reasons: ['hostname is empty or not a string'], hostname: '' };
  }
  const host = normalizeHostname(hostname);
  if (!host) return { verdict: 'UNKNOWN', reasons: ['hostname is empty'], hostname: '' };
  if (isIpLiteral(host)) {
    const cls = classifyAddress(host);
    if (cls === 'invalid') return { verdict: 'UNKNOWN', reasons: [`IP-literal host "${host}" could not be classified`], hostname: host };
    if (cls !== 'public') return { verdict: 'DENY', reasons: [`IP-literal host ${host} is ${cls} (internal/private address)`], hostname: host };
    if (host.includes('%')) return { verdict: 'UNKNOWN', reasons: [`IP-literal host "${host}" carries a zone id`], hostname: host };
    return { hostname: host, terminalAddress: host };
  }
  if (isMetadataHostname(host)) {
    return { verdict: 'DENY', reasons: [`hostname ${host} is a metadata/internal name`], hostname: host };
  }
  if (!isValidHostnameSyntax(host)) {
    return { verdict: 'UNKNOWN', reasons: [`hostname "${host}" is malformed`], hostname: host };
  }
  return { hostname: host };
}

function cnameTargetOf(raw, hostname) {
  if (raw === null || raw === undefined || raw === false) return { target: null };
  let value = raw;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    if (Object.prototype.hasOwnProperty.call(raw, 'cname')) value = raw.cname;
    else if (Object.prototype.hasOwnProperty.call(raw, 'target')) value = raw.target;
    else return { verdict: 'UNKNOWN', reasons: [`cname stub returned a malformed result for ${hostname}`] };
    if (value === null || value === undefined || value === false) return { target: null };
  }
  if (typeof value !== 'string' || !value.trim()) {
    return { verdict: 'UNKNOWN', reasons: [`cname stub returned a malformed target for ${hostname}`] };
  }
  return { target: value.trim() };
}

/**
 * One stub CNAME lookup. The stub is a synchronous function
 * (hostname) => target string | { cname } | { target } | null, or a
 * plain hostname -> target map. Missing stub, throw, or a malformed
 * answer is UNKNOWN (fail closed).
 */
function cnameLookup(hostname, cnameStub) {
  let raw;
  if (typeof cnameStub === 'function') {
    try {
      raw = cnameStub(hostname);
    } catch (_) {
      return { verdict: 'UNKNOWN', reasons: [`cname stub failed for ${hostname}`] };
    }
  } else if (cnameStub && typeof cnameStub === 'object' && !Array.isArray(cnameStub)) {
    raw = null;
    for (const key of Object.keys(cnameStub)) {
      if (normalizeHostname(key) === hostname) { raw = cnameStub[key]; break; }
    }
  } else {
    return { verdict: 'UNKNOWN', reasons: ['cname stub is required to validate the CNAME chain'] };
  }
  return cnameTargetOf(raw, hostname);
}

/** Validate the final A/AAAA answer set for a terminal hostname. */
function resolveFinalAddresses(hostname, resolverStub, depth) {
  if (typeof resolverStub !== 'function') {
    return { verdict: 'UNKNOWN', reasons: ['resolver stub is required to validate final A/AAAA answers'] };
  }
  let resolved;
  try {
    resolved = resolverStub(hostname);
  } catch (_) {
    return { verdict: 'UNKNOWN', reasons: [`resolver failed for ${hostname}`] };
  }
  const addresses = resolverAddresses(resolved);
  if (addresses === null) {
    return { verdict: 'UNKNOWN', reasons: [`resolver returned a malformed result for ${hostname}`] };
  }
  if (addresses.length === 0) {
    return { verdict: 'UNKNOWN', reasons: [depth > 0 ? `dangling CNAME: ${hostname} has no final A/AAAA answers` : `resolver returned no addresses for ${hostname}`] };
  }
  return validateAnswerSet(hostname, resolved);
}

/**
 * Evaluate a CNAME chain in SIM: starting from `hostname`, follow stub
 * CNAME targets (cnameStub), re-checking every target against the
 * lexical policy, then validate the terminal hostname's A/AAAA answers
 * through the stub resolver (resolverStub). Rules: more than
 * MAX_CNAME_DEPTH hops DENY (9th hop); a target repeating an earlier
 * hostname (loop) DENY; metadata/internal target DENY; any non-public
 * final address DENY; cname/resolver throw, malformed or empty answers
 * UNKNOWN; a dangling CNAME (no final answers) UNKNOWN. ALLOW returns
 * the validated final answer set as pinnedAddresses. Returns per-step
 * verdicts (step 0 is the start hostname) plus the final verdict.
 * Evaluation stops at the first non-ALLOW step. No DNS, no network.
 */
function evaluateCnameChain(hostname, cnameStub, resolverStub) {
  const steps = [];
  const initial = typeof hostname === 'string' ? normalizeHostname(hostname) : '';
  const chainResult = (verdict, reasons, finalHostname, depth, pinnedAddresses) => ({
    verdict,
    reasons,
    steps,
    hostname: initial,
    finalHostname: finalHostname || '',
    depth,
    maxDepth: MAX_CNAME_DEPTH,
    pinnedAddresses: pinnedAddresses || null,
    status: MOUNT_STATUS,
  });
  const pushStep = (index, host, verdict, reasons, cnameTarget, pinnedAddresses) => {
    steps.push({ index, hostname: host, verdict, reasons, cnameTarget: cnameTarget || null, pinnedAddresses: pinnedAddresses || null });
  };
  const fail = (verdict, reasons, index, finalHostname, depth) => chainResult(verdict, reasons.map((r) => `step ${index}: ${r}`), finalHostname, depth, null);

  const start = lexicalHostnameCheck(hostname);
  if (start.verdict) {
    pushStep(0, start.hostname, start.verdict, start.reasons, null, null);
    return fail(start.verdict, start.reasons, 0, start.hostname, 0);
  }
  if (start.terminalAddress) {
    pushStep(0, start.hostname, 'ALLOW', [`IP-literal host ${start.hostname} is public`], null, [start.terminalAddress]);
    return chainResult('ALLOW', [`CNAME chain of 0 hop(s) from ${start.hostname} passes policy`], start.hostname, 0, [start.terminalAddress]);
  }
  const seen = new Set([start.hostname]);
  let current = start.hostname;
  let index = 0;
  for (;;) {
    const lookup = cnameLookup(current, cnameStub);
    if (lookup.verdict) {
      pushStep(index, current, lookup.verdict, lookup.reasons, null, null);
      return fail(lookup.verdict, lookup.reasons, index, current, index);
    }
    if (lookup.target === null) {
      const final = resolveFinalAddresses(current, resolverStub, index);
      if (final.verdict) {
        pushStep(index, current, final.verdict, final.reasons, null, null);
        return fail(final.verdict, final.reasons, index, current, index);
      }
      pushStep(index, current, 'ALLOW', [`${current} resolves (stub) to public addresses only`], null, final.addresses);
      return chainResult('ALLOW', [`CNAME chain of ${index} hop(s) from ${start.hostname} to ${current} passes policy`], current, index, final.addresses);
    }
    const target = normalizeHostname(lookup.target);
    const nextIndex = index + 1;
    pushStep(index, current, 'ALLOW', [`${current} CNAME -> ${target || lookup.target}`], target || lookup.target, null);
    if (nextIndex > MAX_CNAME_DEPTH) {
      const reasons = [`CNAME chain exceeds ${MAX_CNAME_DEPTH} hops`];
      pushStep(nextIndex, target, 'DENY', reasons, null, null);
      return fail('DENY', reasons, nextIndex, current, index);
    }
    if (seen.has(target)) {
      const reasons = [`CNAME loop: ${target} already visited`];
      pushStep(nextIndex, target, 'DENY', reasons, null, null);
      return fail('DENY', reasons, nextIndex, current, index);
    }
    const checked = lexicalHostnameCheck(lookup.target);
    if (checked.verdict) {
      pushStep(nextIndex, checked.hostname, checked.verdict, checked.reasons, null, null);
      return fail(checked.verdict, checked.reasons, nextIndex, current, index);
    }
    if (checked.terminalAddress) {
      pushStep(nextIndex, checked.hostname, 'ALLOW', [`IP-literal host ${checked.hostname} is public`], null, [checked.terminalAddress]);
      return chainResult('ALLOW', [`CNAME chain of ${nextIndex} hop(s) from ${start.hostname} to ${checked.hostname} passes policy`], checked.hostname, nextIndex, [checked.terminalAddress]);
    }
    seen.add(checked.hostname);
    current = checked.hostname;
    index = nextIndex;
  }
}

/**
 * Stateful checker that keeps the validated pin per hostname across
 * checks. check() evaluates and pins on ALLOW; recheck() is the
 * retrieval-time second lookup against the stored pin.
 */
function createPolicyChecker({ resolver } = {}) {
  const pins = new Map();
  return {
    check(value) {
      const verdict = evaluateUrlPolicy(value, { resolver });
      if (verdict.verdict === 'ALLOW' && verdict.hostname && verdict.pinnedAddresses) {
        pins.set(verdict.hostname, [...verdict.pinnedAddresses]);
      }
      return verdict;
    },
    recheck(hostname) {
      const host = normalizeHostname(hostname);
      return verifyPinnedAddresses(host, pins.get(host), resolver);
    },
    pinFor(hostname) {
      const pin = pins.get(normalizeHostname(hostname));
      return pin ? [...pin] : null;
    },
  };
}

module.exports = {
  MOUNT_STATUS,
  VERDICTS,
  RESOLVER_POLICY,
  METADATA_IPS,
  classifyAddress,
  isPublicAddress,
  normalizeHostname,
  isMetadataHostname,
  isIpLiteral,
  evaluateUrlPolicy,
  evaluateRedirectChain,
  MAX_REDIRECT_HOPS,
  REDIRECT_POLICY,
  evaluateCnameChain,
  MAX_CNAME_DEPTH,
  CNAME_POLICY,
  verifyPinnedAddresses,
  createPolicyChecker,
};
