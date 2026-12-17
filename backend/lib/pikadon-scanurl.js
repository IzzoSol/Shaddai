'use strict';
/**
 * PIKADON URL-field scanUrl coverage (SIM/local, 2026-11-27).
 * NOT mounted in server-production.js or any live router. This closes, in
 * SIM only, the route-binding prep gap: canonical payloads were hashed and
 * text-scanned, but embedded url/image/cover fields were never run through
 * scanUrl, so an SSRF/private/shortener URL inside a clean-looking payload
 * could PASS on text alone.
 *
 * How it routes through the same gate: auditUrlFields() builds the exact
 * canonical content the route gate hashes (canonicalContentForBinding) and
 * hands auditUpload a composite scan — scanText over the canonical content
 * plus scanUrl over each URL field. The receipt therefore carries the same
 * contentHash the gate checks, the same PASS/FAIL/UNKNOWN verdicts
 * (safe -> PASS; suspect/blocked -> FAIL 403; scanner/resolver failure ->
 * UNKNOWN 503), and the same receipt shape the durable store accepts.
 *
 * No real network fetch: scanUrl is lexical/pure, and hostname resolution
 * is an injected stub resolver only — (hostname) => { addresses: [...] }.
 * A stub returning a private/internal/metadata address blocks (FAIL);
 * a stub that throws or returns a malformed result is UNKNOWN (fail
 * closed). With no resolver supplied, only lexical scanUrl checks run and
 * no DNS claim is made. Live DNS, redirect chasing, and content fetching
 * are NOT performed here and remain a live-integration decision.
 *
 * SIM spec notes: null/empty URL fields mean "no URL supplied" and are
 * skipped; a non-string URL field is UNKNOWN. Bazaar `image` is scanned
 * only when URL-like (scheme or // prefix); a bare asset ref such as
 * "cover.png" is not a URL claim in this SIM. URLs embedded inside
 * free-text body/desc are text-scanned only — not claimed covered.
 *
 * Resolver-policy slice (SIM refill, 2026-11-27): each URL field also
 * runs through lib/pikadon-resolver-policy (https-only lexical policy,
 * credentials/metadata/private-literal DENY, stub-resolver answer
 * validation with a pinned validated set). Policy DENY blocks (FAIL);
 * policy UNKNOWN fails closed (UNKNOWN 503) unless scanUrl already
 * blocks the value definitively (e.g. unparseable input scanUrl marks
 * blocked stays FAIL). The real-DNS vs lexical-only decision remains
 * owed; see RESOLVER_POLICY.decisionOwed.
 */
const { auditUpload, receiptIntact } = require('./pikadon-audit-gate');
const { scanUrl, scanText } = require('./pikadon-scan');
const { evaluateUrlPolicy, normalizeHostname, RESOLVER_POLICY } = require('./pikadon-resolver-policy');
const {
  MOUNT_STATUS,
  canonicalContentForBinding,
  sessionOwnerId,
  assertDurableReceiptStoreShape,
} = require('./pikadon-audit-gate-route-binding');

const URL_FIELDS_BY_BINDING = {
  'upload.audit': ['url'],
  'library.note.create': [],
  'library.book.create': ['url', 'cover'],
  'gallery.save': ['url'],
  'gallery.list': ['url'],
  'gallery.mint': ['url'],
  'bazaar.listItem': ['image'],
};
const GENERIC_URL_FIELDS = ['url', 'image', 'cover'];

const SCANURL_COVERAGE = {
  status: MOUNT_STATUS,
  label: 'SIM/local scanUrl coverage only — not mounted in live routes',
  network: 'none — scanUrl is lexical/pure; hostname resolution is an injected stub resolver only',
  urlFields: URL_FIELDS_BY_BINDING,
  verdictMapping: {
    safe: 'PASS (gate may open for owner + exact content hash)',
    suspect: 'FAIL 403',
    blocked: 'FAIL 403',
    'resolver-policy DENY (non-https scheme, credentials, private/metadata host or stub answer)': 'FAIL 403',
    'resolver-policy UNKNOWN / resolver-down or malformed resolver result': 'UNKNOWN 503 (fail closed)',
    'receipt store down': 'UNKNOWN 503 (fail closed, no mutation)',
  },
  resolverPolicy: 'lib/pikadon-resolver-policy (SIM): https-only lexical policy + stub-resolver validation with pinned validated addresses; real-DNS vs lexical-only decision still owed',
  notCovered: [
    'URLs embedded inside free-text body/desc (text scan only)',
    'live DNS resolution, redirect chasing, or fetched-content scanning — none performed in SIM',
    'bazaar image values that are bare asset refs, not URL-like strings',
  ],
  prerequisites: [
    'Add softAuth before gallery-routes and bazaar-routes mounts (district-routes already mounts with softAuth).',
    'Replace caller-named owner fields (owner/user/seller/addedBy) with sessionOwnerId(req) at each wiring point.',
    'Back the receipt store with durable storage behind the same put/getForOwner/getForGate/getLatestForAsset shape.',
    'Stamp pikadonReceiptId and pikadonContentHash on Library/Gallery/Bazaar assets at creation; re-audit on any content edit.',
    'Mount auditUrlFieldsHook (or fold its composite scan into auditUploadHook) at the ROUTE_BINDINGS gate points; decide live resolver policy (real DNS vs lexical-only) before claiming SSRF coverage beyond literal hosts.',
  ],
};

function sourceFor(bindingId, payload, asset) {
  return asset && (bindingId === 'gallery.list' || bindingId === 'gallery.mint') ? asset : (payload || {});
}

function extractUrlFields(bindingId, payload = {}, asset = null) {
  const src = sourceFor(bindingId, payload, asset);
  const fields = Object.prototype.hasOwnProperty.call(URL_FIELDS_BY_BINDING, bindingId)
    ? URL_FIELDS_BY_BINDING[bindingId]
    : GENERIC_URL_FIELDS.filter((f) => Object.prototype.hasOwnProperty.call(src, f));
  return fields.map((field) => ({ field, value: src[field] }));
}

function isUrlLike(value) {
  return /^[a-zA-Z][a-zA-Z0-9+\-.]*:/.test(value) || value.startsWith('//');
}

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

/** Private/internal/metadata address check for stub-resolver results. */
function isPrivateAddress(addr) {
  const a = String(addr == null ? '' : addr).trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!a) return false;
  if (a === '::1' || /^fe80:/.test(a) || /^f[cd][0-9a-f]{2}:/.test(a)) return true;
  if (a === '169.254.169.254' || a === '100.100.100.200' || a === '192.0.0.192') return true;
  const n = ipv4ToInt(a);
  if (n === null) return false;
  if ((n >>> 24) === 127 || (n >>> 24) === 10 || (n >>> 24) === 0) return true;
  if ((n >>> 20) === (172 * 16 + 1)) return true;
  if ((n >>> 16) === (192 * 256 + 168)) return true;
  if ((n >>> 16) === (169 * 256 + 254)) return true;
  if ((n >>> 22) === (100 * 4 + 1)) return true;
  return false;
}

/** SIM stub resolver factory: map hostname -> addresses; never touches DNS. */
function createStubResolver(map = {}, { down = false } = {}) {
  const calls = [];
  const resolver = (hostname) => {
    calls.push(String(hostname));
    if (down) throw new Error('stub resolver down');
    const addresses = map[hostname] || map[String(hostname).toLowerCase()] || [];
    return { addresses: [...addresses], stub: true };
  };
  resolver.calls = calls;
  return resolver;
}

function hostnameOf(value) {
  try { return normalizeHostname(new URL(value).hostname); } catch (_) { return ''; }
}

/**
 * Scan one URL value through scanUrl + the resolver policy (which owns
 * the stub-resolver check and pins the validated answer set).
 * Returns { risk, reasons } or null for UNKNOWN (caller fails closed).
 * Policy DENY blocks; policy UNKNOWN fails closed unless scanUrl
 * already blocks the value definitively (unparseable input stays FAIL).
 */
function scanUrlField(field, value, { resolver, scanUrlFn = scanUrl, policyFn = evaluateUrlPolicy } = {}) {
  const result = scanUrlFn(value);
  if (!result || typeof result !== 'object' || !['safe', 'suspect', 'blocked'].includes(result.risk)) return null;
  const risk = result.risk;
  const reasons = (Array.isArray(result.reasons) ? result.reasons : []).map((r) => `${field}: ${String(r)}`);
  let policy = null;
  try { policy = policyFn(value, { resolver }); } catch (_) { policy = null; }
  if (!policy || typeof policy !== 'object' || !['ALLOW', 'DENY', 'UNKNOWN'].includes(policy.verdict)) return null;
  const policyReasons = (Array.isArray(policy.reasons) ? policy.reasons : []).map((r) => `${field}: resolver-policy: ${String(r)}`);
  if (policy.verdict === 'DENY') {
    reasons.push(...policyReasons);
    return { risk: 'blocked', reasons };
  }
  if (policy.verdict === 'UNKNOWN') {
    if (risk === 'blocked') {
      reasons.push(...policyReasons);
      return { risk, reasons };
    }
    return null;
  }
  return { risk, reasons };
}

function mergeRisk(current, next) {
  if (current === 'blocked' || next === 'blocked') return 'blocked';
  if (current === 'suspect' || next === 'suspect') return 'suspect';
  return 'safe';
}

/**
 * Composite audit: canonical text + URL fields, one receipt.
 * kind is 'text+url' when at least one URL field was scanned, else 'text'.
 */
function auditUrlFields({ ownerId, assetId, bindingId = 'upload.audit', payload = {}, asset = null, tier, now, resolver, scanUrlFn = scanUrl, scanTextFn = scanText } = {}) {
  const content = canonicalContentForBinding(bindingId, payload, asset);
  const entries = extractUrlFields(bindingId, payload, asset);
  let scanned = 0;
  const scan = () => {
    const textResult = scanTextFn(content);
    if (!textResult || typeof textResult !== 'object' || !['safe', 'suspect', 'blocked'].includes(textResult.risk)) return null;
    let risk = textResult.risk;
    const reasons = (Array.isArray(textResult.reasons) ? textResult.reasons : []).map((r) => `text: ${String(r)}`);
    for (const { field, value } of entries) {
      if (value == null || (typeof value === 'string' && !value.trim())) continue;
      if (typeof value !== 'string') return null;
      if (field === 'image' && !isUrlLike(value.trim())) continue;
      scanned += 1;
      const urlResult = scanUrlField(field, value, { resolver, scanUrlFn });
      if (!urlResult) return null;
      risk = mergeRisk(risk, urlResult.risk);
      reasons.push(...urlResult.reasons);
    }
    return { risk, reasons };
  };
  // scanned is only known after scan runs; auditUpload stores kind before
  // scanning, so pre-count scannable fields for an honest kind label.
  const willScan = entries.some(({ field, value }) =>
    typeof value === 'string' && value.trim() && !(field === 'image' && !isUrlLike(value.trim())));
  return auditUpload({ ownerId, assetId, kind: willScan ? 'text+url' : 'text', content, tier, now, scan });
}

/** Direct single-URL audit (upload.audit kind 'url' path), same verdicts. */
function auditSingleUrl({ ownerId, assetId, url, tier, now, resolver, scanUrlFn = scanUrl } = {}) {
  const scan = () => scanUrlField('url', url, { resolver, scanUrlFn });
  return auditUpload({ ownerId, assetId, kind: 'url', content: url, tier, now, scan });
}

function receiptSummary(receipt) {
  return receipt ? { receiptId: receipt.receiptId, assetId: receipt.assetId, kind: receipt.kind, tier: receipt.tier, contentHash: receipt.contentHash, verdict: receipt.verdict, reasons: receipt.reasons, issuedAt: receipt.issuedAt } : null;
}

/**
 * SIM hook mirroring auditUploadHook, but auditing URL fields too.
 * Async stub resolvers are pre-resolved per hostname; a resolver failure
 * is replayed into the sync composite scan so the verdict is UNKNOWN.
 */
function auditUrlFieldsHook({ store, resolver, now, tierForRequest } = {}) {
  return async (req, res, next) => {
    const ownerId = sessionOwnerId(req);
    if (!ownerId) return res.status(401).json({ ok: false, error: 'sign in to audit an upload', pikadon: { verdict: 'UNKNOWN', status: MOUNT_STATUS } });
    if (!assertDurableReceiptStoreShape(store).ok) return res.status(503).json({ ok: false, error: 'PIKADON receipt store unavailable', pikadon: { verdict: 'UNKNOWN', status: MOUNT_STATUS } });
    const body = (req && req.body) || {};
    const bindingId = body.bindingId || (req && req.pikadonBindingId) || 'upload.audit';
    const assetId = body.assetId || body.id || (req && req.params && req.params.id) || '';
    const asset = (req && req.pikadonAsset) || null;
    let syncResolver;
    if (typeof resolver === 'function') {
      const outcomes = new Map();
      const hostnames = new Set();
      for (const { value } of extractUrlFields(bindingId, body, asset)) {
        if (typeof value === 'string' && value.trim()) {
          const h = hostnameOf(value);
          if (h) hostnames.add(h);
        }
      }
      for (const h of hostnames) {
        try { outcomes.set(h, { ok: true, value: await resolver(h) }); }
        catch (err) { outcomes.set(h, { ok: false, err }); }
      }
      syncResolver = (h) => {
        const outcome = outcomes.get(normalizeHostname(h));
        if (!outcome) return { addresses: [], stub: true };
        if (!outcome.ok) throw outcome.err;
        return outcome.value;
      };
    }
    let tier = body.tier;
    try { if (typeof tierForRequest === 'function') tier = tierForRequest(req); } catch (_) { tier = 'free'; }
    let receipt;
    try {
      receipt = auditUrlFields({ ownerId, assetId, bindingId, payload: body, asset, tier, now, resolver: syncResolver });
    } catch (_) {
      return res.status(503).json({ ok: false, error: 'PIKADON audit inconclusive', pikadon: { verdict: 'UNKNOWN', status: MOUNT_STATUS } });
    }
    if (!receiptIntact(receipt)) return res.status(503).json({ ok: false, error: 'PIKADON audit inconclusive', pikadon: { verdict: 'UNKNOWN', status: MOUNT_STATUS } });
    let stored = false;
    try { stored = await store.put(receipt); } catch (_) { stored = false; }
    if (!stored) return res.status(503).json({ ok: false, error: 'PIKADON receipt store unavailable', pikadon: { verdict: 'UNKNOWN', status: MOUNT_STATUS } });
    req.pikadonReceipt = receipt;
    req.pikadonReceiptId = receipt.receiptId;
    req.pikadonContentHash = receipt.contentHash;
    req.pikadonVerdict = receipt.verdict;
    req.pikadonUrlFields = extractUrlFields(bindingId, body, asset).map((e) => e.field);
    if (receipt.verdict === 'PASS') {
      if (typeof next === 'function') return next();
      return res.status(200).json({ ok: true, pikadon: receiptSummary(receipt), status: MOUNT_STATUS });
    }
    if (receipt.verdict === 'FAIL') return res.status(403).json({ ok: false, error: 'PIKADON audit failed', pikadon: receiptSummary(receipt), status: MOUNT_STATUS });
    return res.status(503).json({ ok: false, error: 'PIKADON audit inconclusive', pikadon: receiptSummary(receipt), status: MOUNT_STATUS });
  };
}

module.exports = {
  MOUNT_STATUS,
  URL_FIELDS_BY_BINDING,
  SCANURL_COVERAGE,
  RESOLVER_POLICY,
  evaluateUrlPolicy,
  extractUrlFields,
  isPrivateAddress,
  createStubResolver,
  scanUrlField,
  auditUrlFields,
  auditSingleUrl,
  auditUrlFieldsHook,
};
