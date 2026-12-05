'use strict';
/**
 * PIKADON resolver policy (SIM/local, 2026-11-27).
 * SIM_NOT_MOUNTED: exercises lib/pikadon-resolver-policy.js and its
 * wiring into the scanUrl composite. No real network or DNS — hostname
 * resolution is a stub resolver only.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const gate = require('../lib/pikadon-audit-gate');
const binding = require('../lib/pikadon-audit-gate-route-binding');
const scanurl = require('../lib/pikadon-scanurl');
const policy = require('../lib/pikadon-resolver-policy');
const BACKEND = path.join(__dirname, '..');

const OWNER = 'user_owner_1';
const ev = (value, opts) => policy.evaluateUrlPolicy(value, opts);
const decide = (r, bindingId, payload) => gate.gateDecision(r, {
  requesterId: OWNER, contentHash: binding.contentHashForBinding(bindingId, payload), surface: 'library',
});
const galWith = (url) => ({ agent: 'QUILL', type: 'article', title: 'Notes', url, meta: {} });

test('lexical ALLOW: https public host, public IP literal, port and path', () => {
  const host = ev('https://example.com/notes?x=1');
  assert.equal(host.verdict, 'ALLOW');
  assert.equal(host.lexicalOnly, true);
  assert.equal(host.resolverUsed, false);
  const ip = ev('https://93.184.216.34/notes');
  assert.equal(ip.verdict, 'ALLOW');
  assert.deepEqual(ip.pinnedAddresses, ['93.184.216.34']);
  assert.equal(ev('https://example.com:8443/a/b').verdict, 'ALLOW');
  assert.equal(ev('https://[2606:4700:4700::1111]/').verdict, 'ALLOW');
  assert.equal(policy.classifyAddress('93.184.216.34'), 'public');
});

test('scheme DENY and unparseable UNKNOWN (fail closed)', () => {
  for (const bad of ['http://example.com/', 'data:text/html,hi', 'file:///etc/passwd', 'javascript:alert(1)', 'ftp://example.com/x', 'ws://example.com/']) {
    assert.equal(ev(bad).verdict, 'DENY', bad);
  }
  for (const unknown of ['not a url', '', '   ', '//example.com/x', 'https://999.1.1.1/', null, undefined, 42, {}]) {
    assert.equal(ev(unknown).verdict, 'UNKNOWN', String(unknown));
  }
});

test('URL credentials DENY', () => {
  assert.equal(ev('https://user:pass@example.com/').verdict, 'DENY');
  assert.equal(ev('https://user@example.com/').verdict, 'DENY');
  assert.equal(ev('https://example.com@evil.example/').verdict, 'DENY');
});

test('IP-literal private/loopback/link-local/metadata DENY, incl. obfuscated forms', () => {
  for (const bad of [
    'https://127.0.0.1/admin', 'https://10.0.0.5/', 'https://172.16.0.9/', 'https://192.168.1.9/',
    'https://169.254.169.254/latest/meta-data/', 'https://100.100.100.200/', 'https://192.0.0.192/',
    'https://0.0.0.0/', 'https://100.64.0.1/', 'https://[::1]/', 'https://[fe80::1]/', 'https://[fd00::1]/',
    'https://[::ffff:127.0.0.1]/', 'https://0x7f000001/', 'https://2130706433/', 'https://0177.0.0.1/',
  ]) {
    assert.equal(ev(bad).verdict, 'DENY', bad);
  }
  assert.equal(policy.classifyAddress('169.254.169.254'), 'metadata');
  assert.equal(policy.classifyAddress('::ffff:7f00:1'), 'loopback');
  assert.equal(policy.classifyAddress('not-an-ip'), 'invalid');
});

test('metadata/internal hostnames DENY, trailing dot included', () => {
  for (const bad of [
    'https://metadata.google.internal/computeMetadata/v1/', 'https://metadata.google.internal./',
    'https://metadata/', 'https://instance-data/latest/', 'https://localhost:3000/',
    'https://printer.local/', 'https://db.internal/', 'https://foo.localhost/',
  ]) {
    assert.equal(ev(bad).verdict, 'DENY', bad);
  }
  assert.equal(policy.isMetadataHostname('Metadata.Google.Internal.'), true);
  assert.equal(policy.isMetadataHostname('example.com'), false);
});

test('stub resolver: public ALLOW pins set, any non-public DENY, down/malformed UNKNOWN', () => {
  const pub = scanurl.createStubResolver({ 'example.com': ['93.184.216.34', '93.184.216.34'] });
  const ok = ev('https://example.com/notes', { resolver: pub });
  assert.equal(ok.verdict, 'ALLOW');
  assert.deepEqual(ok.pinnedAddresses, ['93.184.216.34']);
  assert.deepEqual(pub.calls, ['example.com']);

  const mixed = scanurl.createStubResolver({ 'example.com': ['93.184.216.34', '10.0.0.5'] });
  assert.equal(ev('https://example.com/', { resolver: mixed }).verdict, 'DENY');
  const meta = scanurl.createStubResolver({ 'example.com': ['169.254.169.254'] });
  const metaResult = ev('https://example.com/', { resolver: meta });
  assert.equal(metaResult.verdict, 'DENY');
  assert.match(metaResult.reasons.join(' '), /internal\/private address 169\.254\.169\.254/);

  const down = scanurl.createStubResolver({}, { down: true });
  assert.equal(ev('https://example.com/', { resolver: down }).verdict, 'UNKNOWN');
  for (const bad of [() => ({ nope: true }), () => null, () => ({ addresses: 'x' }), () => ({ addresses: [] }), () => ({ addresses: ['bogus'] }), async () => ({ addresses: ['93.184.216.34'] })]) {
    assert.equal(ev('https://example.com/', { resolver: bad }).verdict, 'UNKNOWN');
  }
  const literal = scanurl.createStubResolver({});
  assert.equal(ev('https://93.184.216.34/', { resolver: literal }).verdict, 'ALLOW');
  assert.deepEqual(literal.calls, [], 'IP literals never consult the resolver');
});

test('rebinding: second lookup outside the pin DENYs (confirm, verify, checker)', () => {
  const flip = () => {
    let n = 0;
    return () => ({ addresses: [++n === 1 ? '93.184.216.34' : '169.254.169.254'] });
  };
  assert.equal(ev('https://example.com/', { resolver: flip(), confirm: true }).verdict, 'DENY');
  assert.equal(ev('https://example.com/', { resolver: scanurl.createStubResolver({ 'example.com': ['93.184.216.34'] }), confirm: true }).verdict, 'ALLOW');

  const resolver = flip();
  const first = ev('https://example.com/', { resolver });
  assert.equal(first.verdict, 'ALLOW');
  assert.deepEqual(first.pinnedAddresses, ['93.184.216.34']);
  assert.equal(policy.verifyPinnedAddresses('example.com', first.pinnedAddresses, resolver).verdict, 'DENY');

  const checker = policy.createPolicyChecker({ resolver: flip() });
  assert.equal(checker.check('https://example.com/').verdict, 'ALLOW');
  assert.deepEqual(checker.pinFor('example.com'), ['93.184.216.34']);
  assert.equal(checker.recheck('example.com').verdict, 'DENY');
  assert.equal(policy.verifyPinnedAddresses('example.com', null, flip()).verdict, 'UNKNOWN');
});

test('composite wiring: policy DENY FAILs, UNKNOWN stays UNKNOWN 503, https still PASSes', () => {
  const httpGal = galWith('http://example.com/notes');
  const httpReceipt = scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'gal_http', bindingId: 'gallery.save', payload: httpGal });
  assert.equal(httpReceipt.verdict, 'FAIL');
  assert.match(httpReceipt.reasons.join(' '), /resolver-policy: scheme "http:"/);
  assert.equal(decide(httpReceipt, 'gallery.save', httpGal).status, 403);

  const credGal = galWith('https://user:pass@example.com/notes');
  assert.equal(scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'gal_cred', bindingId: 'gallery.save', payload: credGal }).verdict, 'FAIL');
  const metaGal = galWith('https://metadata.google.internal/computeMetadata/v1/');
  assert.equal(scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'gal_meta', bindingId: 'gallery.save', payload: metaGal }).verdict, 'FAIL');
  assert.equal(scanurl.auditSingleUrl({ ownerId: OWNER, assetId: 'url_http', url: 'http://example.com/' }).verdict, 'FAIL');

  const gal = galWith('https://example.com/notes');
  assert.equal(scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'gal_ok', bindingId: 'gallery.save', payload: gal }).verdict, 'PASS');
  const down = scanurl.createStubResolver({}, { down: true });
  const unknown = scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'gal_down', bindingId: 'gallery.save', payload: gal, resolver: down });
  assert.equal(unknown.verdict, 'UNKNOWN');
  assert.equal(decide(unknown, 'gallery.save', gal).status, 503);
  assert.equal(scanurl.auditSingleUrl({ ownerId: OWNER, assetId: 'url_garbage', url: 'not a url' }).verdict, 'FAIL', 'scanUrl definitive block stays FAIL');
});

test('composite rebinding: flipped stub resolver PASSes first audit, FAILs the second', () => {
  let n = 0;
  const flip = () => ({ addresses: [++n === 1 ? '93.184.216.34' : '10.0.0.5'] });
  const gal = galWith('https://example.com/notes');
  assert.equal(scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'gal_rb1', bindingId: 'gallery.save', payload: gal, resolver: flip }).verdict, 'PASS');
  const second = scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'gal_rb2', bindingId: 'gallery.save', payload: gal, resolver: flip });
  assert.equal(second.verdict, 'FAIL');
  assert.equal(decide(second, 'gallery.save', gal).status, 403);
});

test('redirect chain: clean 2-hop https chain ALLOWs with per-hop verdicts', () => {
  const resolver = scanurl.createStubResolver({ 'example.com': ['93.184.216.34'], 'cdn.example.net': ['93.184.216.35'] });
  const chain = policy.evaluateRedirectChain('https://example.com/start', ['https://cdn.example.net/a', 'https://example.com/final'], resolver);
  assert.equal(chain.verdict, 'ALLOW');
  assert.equal(chain.hopCount, 2);
  assert.equal(chain.finalUrl, 'https://example.com/final');
  assert.deepEqual(chain.hops.map((h) => h.verdict), ['ALLOW', 'ALLOW', 'ALLOW']);
  assert.deepEqual(chain.hops[1].pinnedAddresses, ['93.184.216.35']);
  assert.equal(chain.status, 'SIM_NOT_MOUNTED');
  const noHops = policy.evaluateRedirectChain('https://example.com/only', [], resolver);
  assert.equal(noHops.verdict, 'ALLOW');
  assert.equal(noHops.hopCount, 0);
});

test('redirect chain: https→http downgrade DENYs', () => {
  const chain = policy.evaluateRedirectChain('https://example.com/start', ['http://example.com/final']);
  assert.equal(chain.verdict, 'DENY');
  assert.match(chain.reasons.join(' '), /downgrade/);
  assert.equal(chain.hops[1].verdict, 'DENY');
  assert.equal(chain.finalUrl, 'https://example.com/start', 'blocked hop is never followed');
});

test('redirect chain: loop DENYs', () => {
  const chain = policy.evaluateRedirectChain('https://example.com/a', ['https://example.com/b', 'https://example.com/a']);
  assert.equal(chain.verdict, 'DENY');
  assert.match(chain.reasons.join(' '), /loop/);
  const self = policy.evaluateRedirectChain('https://example.com/a', ['/a']);
  assert.equal(self.verdict, 'DENY');
  assert.match(self.reasons.join(' '), /loop/);
});

test('redirect chain: 6th hop DENYs, 5 hops ALLOW', () => {
  const five = policy.evaluateRedirectChain('https://example.com/0', ['/1', '/2', '/3', '/4', '/5']);
  assert.equal(five.verdict, 'ALLOW');
  assert.equal(five.hopCount, 5);
  const six = policy.evaluateRedirectChain('https://example.com/0', ['/1', '/2', '/3', '/4', '/5', '/6']);
  assert.equal(six.verdict, 'DENY');
  assert.match(six.reasons.join(' '), /exceeds 5 hops/);
  assert.equal(policy.MAX_REDIRECT_HOPS, 5);
});

test('redirect chain: private/metadata hop DENYs', () => {
  const priv = policy.evaluateRedirectChain('https://example.com/start', ['https://10.0.0.5/internal']);
  assert.equal(priv.verdict, 'DENY');
  assert.equal(priv.hops[1].verdict, 'DENY');
  const meta = policy.evaluateRedirectChain('https://example.com/start', ['https://169.254.169.254/latest/meta-data/']);
  assert.equal(meta.verdict, 'DENY');
  const resolver = scanurl.createStubResolver({ 'example.com': ['93.184.216.34'], 'evil.example': ['10.0.0.5'] });
  const viaResolver = policy.evaluateRedirectChain('https://example.com/start', ['https://evil.example/x'], resolver);
  assert.equal(viaResolver.verdict, 'DENY');
});

test('redirect chain: resolver-throw hop is UNKNOWN (fail closed)', () => {
  const resolver = (host) => {
    if (host === 'down.example') throw new Error('stub resolver down');
    return { addresses: ['93.184.216.34'] };
  };
  const chain = policy.evaluateRedirectChain('https://example.com/start', ['https://down.example/x'], resolver);
  assert.equal(chain.verdict, 'UNKNOWN');
  assert.equal(chain.hops[1].verdict, 'UNKNOWN');
  assert.equal(policy.evaluateRedirectChain('https://example.com/', 'not-an-array').verdict, 'UNKNOWN');
  assert.equal(policy.evaluateRedirectChain('https://example.com/', [42]).verdict, 'UNKNOWN');
  assert.equal(policy.evaluateRedirectChain('not a url', []).verdict, 'UNKNOWN');
});

test('redirect chain: relative hop resolved against current URL, ALLOW when public', () => {
  const resolver = scanurl.createStubResolver({ 'example.com': ['93.184.216.34'] });
  const chain = policy.evaluateRedirectChain('https://example.com/a/b', ['../c', '/final?x=1'], resolver);
  assert.equal(chain.verdict, 'ALLOW');
  assert.equal(chain.hops[1].url, 'https://example.com/c');
  assert.equal(chain.hops[2].url, 'https://example.com/final?x=1');
  assert.equal(chain.finalUrl, 'https://example.com/final?x=1');
  const protoRelative = policy.evaluateRedirectChain('https://example.com/a', ['//example.com/b'], resolver);
  assert.equal(protoRelative.verdict, 'ALLOW');
  assert.equal(protoRelative.hops[1].url, 'https://example.com/b');
});

test('redirect policy descriptors SIM-only, mount grep clean for chain symbols', () => {
  assert.equal(policy.REDIRECT_POLICY.status, 'SIM_NOT_MOUNTED');
  assert.equal(policy.REDIRECT_POLICY.maxHops, 5);
  assert.match(JSON.stringify(policy.REDIRECT_POLICY), /fetch-time pinning/);
  assert.match(JSON.stringify(policy.RESOLVER_POLICY), /redirect/);
  for (const f of ['server-production.js', 'district-routes.js', 'gallery-routes.js', 'bazaar-routes.js']) {
    const p = path.join(BACKEND, f);
    if (fs.existsSync(p)) {
      const src = fs.readFileSync(p, 'utf8');
      assert.equal(src.includes('evaluateRedirectChain'), false, f);
      assert.equal(src.includes('pikadon-resolver-policy'), false, f);
    }
  }
});

const cnameFrom = (map) => (host) => (Object.prototype.hasOwnProperty.call(map, host) ? map[host] : null);

test('cname chain: clean 2-step chain ALLOWs with pins, direct host ALLOWs at depth 0', () => {
  const cname = cnameFrom({ 'www.example.com': 'cdn.example.net', 'cdn.example.net': 'edge.example.net' });
  const resolver = scanurl.createStubResolver({
    'edge.example.net': ['93.184.216.35', '93.184.216.35', '2606:4700:4700::1111'],
    'example.com': ['93.184.216.34'],
  });
  const chain = policy.evaluateCnameChain('www.example.com', cname, resolver);
  assert.equal(chain.verdict, 'ALLOW');
  assert.equal(chain.depth, 2);
  assert.equal(chain.finalHostname, 'edge.example.net');
  assert.deepEqual(chain.pinnedAddresses, ['93.184.216.35', '2606:4700:4700::1111']);
  assert.deepEqual(chain.steps.map((s) => s.verdict), ['ALLOW', 'ALLOW', 'ALLOW']);
  assert.equal(chain.steps[0].cnameTarget, 'cdn.example.net');
  assert.deepEqual(chain.steps[2].pinnedAddresses, ['93.184.216.35', '2606:4700:4700::1111']);
  assert.equal(chain.status, 'SIM_NOT_MOUNTED');
  const direct = policy.evaluateCnameChain('example.com', cname, resolver);
  assert.equal(direct.verdict, 'ALLOW');
  assert.equal(direct.depth, 0);
  assert.deepEqual(direct.pinnedAddresses, ['93.184.216.34']);
  const mapStub = policy.evaluateCnameChain('www.example.com', {
    'www.example.com': { cname: 'cdn.example.net' },
    'cdn.example.net': { target: 'edge.example.net' },
  }, resolver);
  assert.equal(mapStub.verdict, 'ALLOW');
});

test('cname chain: loop DENYs (pair, self, case/trailing-dot forms)', () => {
  const resolver = scanurl.createStubResolver({ 'a.example.com': ['93.184.216.34'] });
  const pair = policy.evaluateCnameChain('a.example.com', cnameFrom({ 'a.example.com': 'b.example.com', 'b.example.com': 'a.example.com' }), resolver);
  assert.equal(pair.verdict, 'DENY');
  assert.match(pair.reasons.join(' '), /loop/);
  assert.equal(pair.steps[pair.steps.length - 1].verdict, 'DENY');
  const self = policy.evaluateCnameChain('a.example.com', cnameFrom({ 'a.example.com': 'A.Example.COM.' }), resolver);
  assert.equal(self.verdict, 'DENY');
  assert.match(self.reasons.join(' '), /loop/);
});

test('cname chain: depth 8 ALLOWs, 9th hop DENYs', () => {
  const map = {};
  for (let i = 0; i < 8; i += 1) map[`h${i}.example.com`] = `h${i + 1}.example.com`;
  const resolver = scanurl.createStubResolver({ 'h8.example.com': ['93.184.216.34'] });
  const eight = policy.evaluateCnameChain('h0.example.com', cnameFrom(map), resolver);
  assert.equal(eight.verdict, 'ALLOW');
  assert.equal(eight.depth, 8);
  assert.equal(eight.steps.length, 9);
  const nine = policy.evaluateCnameChain('h0.example.com', cnameFrom({ ...map, 'h8.example.com': 'h9.example.com' }), resolver);
  assert.equal(nine.verdict, 'DENY');
  assert.match(nine.reasons.join(' '), /exceeds 8 hops/);
  assert.equal(nine.steps[9].verdict, 'DENY');
  assert.equal(policy.MAX_CNAME_DEPTH, 8);
});

test('cname chain: private/metadata final answer DENYs', () => {
  const cname = cnameFrom({ 'a.example.com': 'b.example.com' });
  const mixed = scanurl.createStubResolver({ 'b.example.com': ['93.184.216.34', '10.0.0.5'] });
  const mixedResult = policy.evaluateCnameChain('a.example.com', cname, mixed);
  assert.equal(mixedResult.verdict, 'DENY');
  assert.equal(mixedResult.steps[1].verdict, 'DENY');
  assert.equal(mixedResult.pinnedAddresses, null);
  const meta = scanurl.createStubResolver({ 'b.example.com': ['169.254.169.254'] });
  assert.equal(policy.evaluateCnameChain('a.example.com', cname, meta).verdict, 'DENY');
});

test('cname chain: metadata/internal target DENYs, public IP target pins', () => {
  const resolver = scanurl.createStubResolver({});
  for (const target of ['metadata.google.internal', '169.254.169.254', 'db.internal', 'printer.local']) {
    const chain = policy.evaluateCnameChain('a.example.com', cnameFrom({ 'a.example.com': target }), resolver);
    assert.equal(chain.verdict, 'DENY', target);
    assert.equal(chain.steps[1].verdict, 'DENY', target);
    assert.equal(chain.finalHostname, 'a.example.com', 'blocked target is never followed');
  }
  assert.equal(policy.evaluateCnameChain('metadata.google.internal', cnameFrom({}), resolver).verdict, 'DENY');
  const ipTarget = policy.evaluateCnameChain('a.example.com', cnameFrom({ 'a.example.com': '93.184.216.34' }), resolver);
  assert.equal(ipTarget.verdict, 'ALLOW');
  assert.deepEqual(ipTarget.pinnedAddresses, ['93.184.216.34']);
});

test('cname chain: dangling CNAME is UNKNOWN (fail closed)', () => {
  const cname = cnameFrom({ 'a.example.com': 'gone.example.com' });
  const resolver = scanurl.createStubResolver({});
  const chain = policy.evaluateCnameChain('a.example.com', cname, resolver);
  assert.equal(chain.verdict, 'UNKNOWN');
  assert.match(chain.reasons.join(' '), /dangling CNAME/);
  assert.equal(chain.pinnedAddresses, null);
  const direct = policy.evaluateCnameChain('gone.example.com', cname, resolver);
  assert.equal(direct.verdict, 'UNKNOWN');
  assert.match(direct.reasons.join(' '), /no addresses/);
});

test('cname chain: stub throw/malformed/missing is UNKNOWN (fail closed)', () => {
  const cname = cnameFrom({ 'a.example.com': 'b.example.com' });
  const throwingResolver = () => { throw new Error('stub resolver down'); };
  assert.equal(policy.evaluateCnameChain('a.example.com', cname, throwingResolver).verdict, 'UNKNOWN');
  const throwingCname = () => { throw new Error('stub cname down'); };
  assert.equal(policy.evaluateCnameChain('a.example.com', throwingCname, throwingResolver).verdict, 'UNKNOWN');
  const resolver = scanurl.createStubResolver({ 'b.example.com': ['93.184.216.34'] });
  assert.equal(policy.evaluateCnameChain('a.example.com', () => 42, resolver).verdict, 'UNKNOWN');
  assert.equal(policy.evaluateCnameChain('a.example.com', () => 'not a host!!', resolver).verdict, 'UNKNOWN');
  assert.equal(policy.evaluateCnameChain('a.example.com', async () => 'b.example.com', resolver).verdict, 'UNKNOWN');
  assert.equal(policy.evaluateCnameChain('a.example.com', undefined, resolver).verdict, 'UNKNOWN');
  assert.equal(policy.evaluateCnameChain('a.example.com', cname, undefined).verdict, 'UNKNOWN');
  assert.equal(policy.evaluateCnameChain(42, cname, resolver).verdict, 'UNKNOWN');
  assert.equal(policy.evaluateCnameChain('', cname, resolver).verdict, 'UNKNOWN');
});

test('cname policy descriptors SIM-only, mount grep clean for chain symbols', () => {
  assert.equal(policy.CNAME_POLICY.status, 'SIM_NOT_MOUNTED');
  assert.equal(policy.CNAME_POLICY.maxDepth, 8);
  assert.match(JSON.stringify(policy.CNAME_POLICY), /fetch-time pinning/);
  assert.match(JSON.stringify(policy.CNAME_POLICY), /TTL/);
  assert.match(JSON.stringify(policy.RESOLVER_POLICY), /evaluateCnameChain/);
  for (const f of ['server-production.js', 'district-routes.js', 'gallery-routes.js', 'bazaar-routes.js']) {
    const p = path.join(BACKEND, f);
    if (fs.existsSync(p)) {
      const src = fs.readFileSync(p, 'utf8');
      assert.equal(src.includes('evaluateCnameChain'), false, f);
      assert.equal(src.includes('CNAME_POLICY'), false, f);
      assert.equal(src.includes('pikadon-resolver-policy'), false, f);
    }
  }
});

test('SIM_NOT_MOUNTED descriptors, decision owed, mount grep and no-network guard', () => {
  assert.equal(policy.MOUNT_STATUS, 'SIM_NOT_MOUNTED');
  assert.equal(policy.RESOLVER_POLICY.status, 'SIM_NOT_MOUNTED');
  assert.deepEqual(policy.VERDICTS, ['ALLOW', 'DENY', 'UNKNOWN']);
  assert.match(JSON.stringify(policy.RESOLVER_POLICY), /pinned resolution at retrieval time/);
  assert.match(JSON.stringify(policy.RESOLVER_POLICY), /redirect re-validation/);
  assert.equal(scanurl.RESOLVER_POLICY.status, 'SIM_NOT_MOUNTED');
  for (const f of ['pikadon-resolver-policy.js', 'pikadon-scanurl.js']) {
    const src = fs.readFileSync(path.join(BACKEND, 'lib', f), 'utf8');
    assert.doesNotMatch(src, /require\(['"](node:)?(http|https|net|dns)['"]\)/, f);
    assert.doesNotMatch(src, /\bfetch\s*\(/, f);
  }
  for (const f of ['server-production.js', 'district-routes.js', 'gallery-routes.js', 'bazaar-routes.js']) {
    const p = path.join(BACKEND, f);
    if (fs.existsSync(p)) {
      const src = fs.readFileSync(p, 'utf8');
      assert.equal(src.includes('pikadon-resolver-policy'), false, f);
      assert.equal(src.includes('evaluateUrlPolicy'), false, f);
    }
  }
});
