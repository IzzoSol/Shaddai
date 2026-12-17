'use strict';
/* Shaddai Workflow Engine — slice 1 tests (2026-12-07).
 * Run: node --test tools/tests/sh-workflow-engine.test.cjs
 * Labels: engine runs are SIM (injected fake skill runner, in-memory
 * Gallery sink, no charge, no network). The engine code under test is real.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const WF = require('../../public/js/sh-workflow-engine.js');

function seeded() {
  const r = WF.createRegistry();
  WF.seedRegistry(r);
  return r;
}

const fakeSkill = async ({ agent, skill, prompt }) => `POST[${agent}/${skill}]: ${prompt}`;
const fast = { sleep: () => Promise.resolve() };

test('registry rejects prototype ids, duplicates, unknown kinds, missing execute', () => {
  const r = WF.createRegistry();
  assert.equal(r.register({ id: '__proto__', kind: 'skill', label: 'x', execute: async () => 1 }).ok, false);
  assert.equal(r.register({ id: 'constructor', kind: 'skill', label: 'x', execute: async () => 1 }).ok, false);
  assert.equal(r.register({ id: 'ok.node', kind: 'nope', label: 'x', execute: async () => 1 }).ok, false);
  assert.equal(r.register({ id: 'ok.node', kind: 'skill', label: 'x' }).ok, false);
  assert.equal(r.register({ id: 'ok.node', kind: 'skill', label: 'x', execute: async () => 1 }).ok, true);
  assert.equal(r.register({ id: 'ok.node', kind: 'skill', label: 'y', execute: async () => 1 }).ok, false);
  assert.equal(r.list().length, 1);
});

test('seed registry carries the four slice-1 nodes', () => {
  const r = seeded();
  assert.deepEqual(
    r.list().map((d) => d.id).sort(),
    ['logic.validate', 'output.gallery', 'skill.run', 'trigger.manual'],
  );
  assert.equal(r.get('skill.run').kind, 'skill');
});

test('validateChain accepts the example chain and rejects bad chains', () => {
  const r = seeded();
  assert.equal(WF.validateChain(WF.EXAMPLE_CHAIN_GALLERY_POST, r).ok, true);

  const unknown = JSON.parse(JSON.stringify(WF.EXAMPLE_CHAIN_GALLERY_POST));
  unknown.nodes[1].type = 'skill.nope';
  assert.equal(WF.validateChain(unknown, r).ok, false);

  const noTrigger = JSON.parse(JSON.stringify(WF.EXAMPLE_CHAIN_GALLERY_POST));
  noTrigger.nodes.shift();
  assert.ok(WF.validateChain(noTrigger, r).errors.includes('first-node-must-be-trigger'));

  const cycle = JSON.parse(JSON.stringify(WF.EXAMPLE_CHAIN_GALLERY_POST));
  cycle.connections.save = [{ node: 'write', type: 'main' }];
  assert.ok(WF.validateChain(cycle, r).errors.includes('cycle'));

  const dangling = JSON.parse(JSON.stringify(WF.EXAMPLE_CHAIN_GALLERY_POST));
  dangling.connections.write = [{ node: 'ghost', type: 'main' }];
  assert.ok(WF.validateChain(dangling, r).errors.some((e) => e.startsWith('dangling-target')));
});

test('quoteCost shows tokens + Sparks before any run; broken chains quote 0', () => {
  const r = seeded();
  const q = WF.quoteCost(WF.EXAMPLE_CHAIN_GALLERY_POST, r);
  assert.equal(q.ok, true);
  assert.equal(q.tokens, 400); // one skill step; trigger + output are free
  assert.equal(q.sparks, 0.1); // 0.1 Sparks per skill step, 1 Spark = $1
  assert.equal(q.usd, 0.1);
  const bad = JSON.parse(JSON.stringify(WF.EXAMPLE_CHAIN_GALLERY_POST));
  bad.nodes[1].type = 'skill.nope';
  const qb = WF.quoteCost(bad, r);
  assert.equal(qb.ok, false);
  assert.equal(qb.tokens, 0);
  assert.equal(qb.sparks, 0);
});

test('E2E chain: trigger -> QUILL skill -> Gallery, receipts hash-chained', async () => {
  const r = seeded();
  const sinks = { gallery: [], projects: [], marketplace: [], wallet: [] };
  const res = await WF.runChain(WF.EXAMPLE_CHAIN_GALLERY_POST, {
    registry: r, host: { runSkill: fakeSkill }, sinks, ...fast,
  });
  assert.equal(res.status, 'complete');
  assert.equal(res.tokensSpent, 400);
  assert.equal(res.sparksSpent, 0);
  assert.match(res.sparksLabel, /SIM — no charge/);
  assert.equal(sinks.gallery.length, 1);
  assert.equal(sinks.gallery[0].title, 'Gallery post');
  assert.equal(
    sinks.gallery[0].content,
    'POST[QUILL/social-writer]: Write a post about ShaddaiAI realm',
  );
  // Receipt chain: genesis -> each hash links to the previous receipt.
  assert.equal(res.receipts.length, 3);
  assert.equal(res.receipts[0].prevHash, 'genesis');
  assert.equal(res.receipts[1].prevHash, res.receipts[0].hash);
  assert.equal(res.receipts[2].prevHash, res.receipts[1].hash);
  assert.ok(res.receipts.every((x) => x.status === 'ok' && x.hash && x.executionId === res.executionId));
  assert.equal(res.receipts[2].kind, 'output');
});

test('{input} placeholder resolves from run input', async () => {
  const r = seeded();
  let seen = null;
  const res = await WF.runChain(WF.EXAMPLE_CHAIN_GALLERY_POST, {
    registry: r,
    host: {
      runSkill: async (args) => { seen = args.prompt; return 'ok'; },
    },
    ...fast,
  });
  assert.equal(res.status, 'complete');
  assert.equal(seen, 'Write a post about ShaddaiAI realm');
});

test('failing skill retries 3 times, then fails closed with no Gallery write', async () => {
  const r = seeded();
  let calls = 0;
  const sinks = { gallery: [], projects: [], marketplace: [], wallet: [] };
  const res = await WF.runChain(WF.EXAMPLE_CHAIN_GALLERY_POST, {
    registry: r,
    host: { runSkill: async () => { calls++; throw new Error('boom'); } },
    sinks, ...fast,
  });
  assert.equal(calls, 3); // MAX_TRIES
  assert.equal(res.status, 'failed');
  assert.equal(res.tokensSpent, 0); // failed step spends nothing
  assert.equal(res.sparksSpent, 0);
  assert.equal(sinks.gallery.length, 0); // nothing downstream wrote
  assert.equal(res.receipts.at(-1).status, 'failed');
  assert.equal(res.receipts.at(-1).tries, 3);
});

test('unvalidated chain refuses to run', async () => {
  const r = seeded();
  const bad = JSON.parse(JSON.stringify(WF.EXAMPLE_CHAIN_GALLERY_POST));
  bad.nodes[1].type = 'skill.nope';
  const res = await WF.runChain(bad, { registry: r, host: { runSkill: fakeSkill }, ...fast });
  assert.equal(res.status, 'blocked');
  assert.equal(res.receipts.length, 0);
  assert.equal(res.tokensSpent, 0);
});

test('sensitive step without approval fails closed; with approval it runs', async () => {
  const r = seeded();
  r.register({
    id: 'tool.send', kind: 'tool', label: 'Send', icon: 'send',
    costTokens: 10, sensitive: true,
    execute: async () => 'sent',
  });
  const chain = {
    id: 'send-it', name: 'send', input: 'hi',
    nodes: [
      { id: 'start', type: 'trigger.manual', params: {} },
      { id: 'send', type: 'tool.send', params: {} },
    ],
    connections: { start: [{ node: 'send', type: 'main' }] },
  };
  const denied = await WF.runChain(chain, { registry: r, ...fast });
  assert.equal(denied.status, 'failed');
  assert.match(denied.errors[0], /approval-required/);
  const allowed = JSON.parse(JSON.stringify(chain));
  allowed.nodes[1].params = { approval: true };
  const ok = await WF.runChain(allowed, { registry: r, ...fast });
  assert.equal(ok.status, 'complete');
});

test('empty skill output fails closed with no Gallery write', async () => {
  const r = seeded();
  const sinks = { gallery: [], projects: [], marketplace: [], wallet: [] };
  const res = await WF.runChain(WF.EXAMPLE_CHAIN_GALLERY_POST, {
    registry: r, host: { runSkill: async () => '' }, sinks, ...fast,
  });
  assert.equal(res.status, 'failed');
  assert.equal(sinks.gallery.length, 0);
});

test('continueOnError routes past a failed step', async () => {
  const r = seeded();
  const chain = {
    id: 'resilient', name: 'resilient', input: 'x',
    nodes: [
      { id: 'start', type: 'trigger.manual', params: {} },
      { id: 'write', type: 'skill.run', params: { agent: 'QUILL', skill: 's', prompt: 'p', continueOnError: true } },
      { id: 'save', type: 'output.gallery', params: { title: 't' } },
    ],
    connections: {
      start: [{ node: 'write', type: 'main' }],
      write: [{ node: 'save', type: 'main' }],
    },
  };
  const sinks = { gallery: [], projects: [], marketplace: [], wallet: [] };
  const res = await WF.runChain(chain, {
    registry: r, host: { runSkill: async () => { throw new Error('nope'); } }, sinks, ...fast,
  });
  assert.equal(res.status, 'complete');
  assert.equal(res.receipts[1].status, 'failed-continued');
  assert.equal(sinks.gallery.length, 1);
});

test('safety is always on and has no disable path', () => {
  assert.equal(WF.SAFETY_ALWAYS_ON, true);
  assert.equal(typeof WF.disableSafety, 'undefined');
  assert.equal(WF.SPARKS_PER_USE, 0.1);
  assert.equal(WF.SPARK_USD, 1);
  assert.equal(WF.MAX_TRIES, 3);
});
