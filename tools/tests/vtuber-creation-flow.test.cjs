'use strict';
/* VTuber creation flow: state machine, fail-closed gates, proportions,
   Gallery save, draft export. Run: node tools/tests/vtuber-creation-flow.test.cjs */
const assert = require('assert');
const F = require('../../public/js/sh-vtuber-creation-flow.js');
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; } catch (e) { fail++; console.log('FAIL', name, '-', e.message); } }

t('7 steps in order', () => {
  const s = F.steps(F.createDraft(), { tripo: { connected: false, credits: null }, meshy: { connected: false, credits: null } }, null);
  assert.strictEqual(s.length, 7);
  assert.deepStrictEqual(s.map(x => x.key),
    ['source','views','mesh','proportions','rigging','expressions','test-export']);
});
t('honest labels with nothing connected/loaded', () => {
  const s = F.steps(F.createDraft(), undefined, null);
  const by = Object.fromEntries(s.map(x => [x.key, x.label]));
  assert.strictEqual(by.source, 'REAL'); assert.strictEqual(by.views, 'BLOCKED');
  assert.strictEqual(by.mesh, 'BLOCKED'); assert.strictEqual(by.proportions, 'SIM');
  assert.strictEqual(by.rigging, 'BLOCKED'); assert.strictEqual(by.expressions, 'BLOCKED');
  assert.strictEqual(by['test-export'], 'PROPOSAL');
});
t('mesh gate NOT CONNECTED fail-closed', () => {
  const g = F.meshGate({ tripo: { connected: false, credits: 99 }, meshy: { connected: false, credits: 99 } });
  assert.strictEqual(g.ok, false); assert.strictEqual(g.state, 'NOT CONNECTED');
});
t('mesh gate NO CREDITS when connected at zero/unknown', () => {
  assert.strictEqual(F.meshGate({ tripo: { connected: true, credits: 0 }, meshy: { connected: false, credits: null } }).state, 'NO CREDITS');
  assert.strictEqual(F.meshGate({ tripo: { connected: true, credits: null }, meshy: { connected: false, credits: null } }).state, 'NO CREDITS');
});
t('mesh gate READY only connected + funded (route still proposal)', () => {
  const g = F.meshGate({ tripo: { connected: true, credits: 5 }, meshy: { connected: false, credits: null } });
  assert.strictEqual(g.ok, true); assert.match(g.reason, /backend route/);
});
t('keyStatus defaults not-connected, never exposes key values', () => {
  const ks = F.keyStatus();
  assert.strictEqual(ks.tripo.connected, false); assert.strictEqual(ks.meshy.credits, null);
  assert.ok(!JSON.stringify(ks).match(/key|secret|token/i));
});
t('8 view prompts from features; empty features -> none', () => {
  const p = F.viewPrompts('silver hair, emerald robe');
  assert.strictEqual(p.length, 8); assert.match(p[0], /head front/); assert.match(p[7], /body back/);
  assert.deepStrictEqual(F.viewPrompts('  '), []);
});
t('proportions validation ranges', () => {
  assert.ok(F.validateProportions(F.createDraft().proportions).ok);
  assert.ok(!F.validateProportions({ head: 9, torso: 1, arms: 1, legs: 1, shoulders: 1 }).ok);
  assert.ok(!F.validateProportions(null).ok);
  assert.ok(!F.validateProportions({ head: NaN, torso: 1, arms: 1, legs: 1, shoulders: 1 }).ok);
});
t('loaded VRM flips proportions/rigging/expressions to REAL', () => {
  const vrm = { state: { status: 'loaded', boneCount: 54 } };
  const by = Object.fromEntries(F.steps(F.createDraft(), undefined, vrm).map(x => [x.key, x]));
  assert.strictEqual(by.proportions.label, 'REAL');
  assert.strictEqual(by.rigging.label, 'REAL'); assert.match(by.rigging.note, /54/);
  assert.strictEqual(by.expressions.label, 'REAL');
});
t('marketplace gate refuses draft-only, unpriced, signed-out', () => {
  const d = F.createDraft(); d.modelInfo = { name: 'Mara', author: 'Izzo' };
  assert.match(F.marketplaceGate(d, {}).reason, /No model file/);
  assert.match(F.marketplaceGate(d, { hasModelFile: true }).reason, /price/);
  assert.match(F.marketplaceGate(d, { hasModelFile: true, price: 10 }).reason, /Sign in/);
  assert.ok(F.marketplaceGate(d, { hasModelFile: true, price: 10, signedIn: true, hasMarket: true }).ok);
});
t('save to Gallery writes shaddai.gallery entry', () => {
  const store = { m: {}, getItem(k) { return this.m[k] || null; }, setItem(k, v) { this.m[k] = v; } };
  const d = F.createDraft(); d.modelInfo = { name: 'Mara Vale', author: 'Izzo' };
  const r = F.saveToGallery(d, store);
  assert.ok(r.ok); assert.strictEqual(r.count, 1);
  const g = JSON.parse(store.m['shaddai.gallery']);
  assert.strictEqual(g[0].name, 'Mara Vale'); assert.strictEqual(g[0].kind, 'vtuber-draft');
});
t('save to Gallery refuses nameless / bad proportions, repairs poisoned store', () => {
  const store = { m: { 'shaddai.gallery': 'not-json{' }, getItem(k) { return this.m[k]; }, setItem(k, v) { this.m[k] = v; } };
  assert.ok(!F.saveToGallery(F.createDraft(), store).ok);
  const d = F.createDraft(); d.modelInfo = { name: 'Mara', author: 'Izzo' }; d.proportions.head = 9;
  assert.ok(!F.saveToGallery(d, store).ok);
  d.proportions.head = 1; assert.ok(F.saveToGallery(d, store).ok);
});
t('draft export is honest JSON, never .vrm', () => {
  const d = F.createDraft(); d.modelInfo.name = 'Mara Vale!';
  const out = F.exportDraft(d);
  assert.strictEqual(out.filename, 'mara-vale-draft.json');
  assert.strictEqual(JSON.parse(out.text).kind, 'vtuber-draft');
});
console.log(`vtuber-creation-flow: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
