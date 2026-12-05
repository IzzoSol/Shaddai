'use strict';
/**
 * tools/tests/vtuber-influencer-flow.test.cjs — VTuber Studio + AI Influencer stay
 * separate tabs with one shared persona. Behavioural run of ai-influencer.js in a vm
 * with a minimal DOM stub; static pins for vtuber.js go-live gating and index.html.
 * Run: node tools/tests/vtuber-influencer-flow.test.cjs (exits non-zero on failure)
 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
const VT = fs.readFileSync(path.join(ROOT, 'public', 'js', 'vtuber.js'), 'utf8');
const INF = fs.readFileSync(path.join(ROOT, 'public', 'js', 'ai-influencer.js'), 'utf8');

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

/* ── minimal DOM stub for the influencer IIFE ── */
function makeEl(id) {
  return { id, value: '', checked: false, textContent: '', innerHTML: '', style: {}, selectedOptions: [{ textContent: 'Test Voice' }],
    classList: { toggle() {}, contains() { return false; } }, querySelector() { return makeEl('q'); } };
}
function runInfluencer() {
  const els = {};
  const store = {};
  const ctx = {
    console, setTimeout, clearTimeout,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    document: { readyState: 'complete', getElementById: id => (els[id] = els[id] || makeEl(id)), addEventListener() {} },
    notify() {}, showView() {},
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(INF, ctx, { filename: 'ai-influencer.js' });
  const el = id => ctx.document.getElementById(id);
  return { ctx, els, store, el };
}

test('influencer: create → plan → queue carries AI label and #ad when paid', () => {
  const { ctx, store, el } = runInfluencer();
  el('infName').value = 'Mara Vale'; el('infNiche').value = 'skincare'; el('infAudience').value = 'beginners';
  el('infOffer').value = 'morning routine'; el('infAttest').checked = true; el('infPaid').checked = true;
  ctx.infCreate();
  const db = JSON.parse(store.shaddai_ai_influencer);
  assert.strictEqual(db.profiles.length, 1);
  assert.strictEqual(db.profiles[0].disclosure, 'AI-generated synthetic influencer content');
  ctx.infPlan();
  const plan = JSON.parse(store.shaddai_ai_influencer).plans[0];
  assert.strictEqual(plan.clips.length, 4);
  assert.ok(plan.clips[0].caption.includes('#AIgenerated'));
  assert.ok(plan.clips[0].caption.includes('#ad'));
  ctx.infQueueClips();
  const q = JSON.parse(store.shaddai_post_queue);
  assert.strictEqual(q.length, 4);
  assert.ok(q.every(d => d.aiLabel === true && d.status === 'draft'));
});

test('influencer: unsafe and unattested personas are refused, nothing saved', () => {
  const { ctx, store, el } = runInfluencer();
  el('infName').value = 'Celebrity Clone'; el('infNiche').value = 'x'; el('infAudience').value = 'y'; el('infAttest').checked = true;
  ctx.infCreate();
  assert.strictEqual((JSON.parse(store.shaddai_ai_influencer).profiles || []).length, 0);
  el('infName').value = 'Mara Vale'; el('infAttest').checked = false;
  ctx.infCreate();
  assert.strictEqual((JSON.parse(store.shaddai_ai_influencer).profiles || []).length, 0);
});

test('influencer: voice preview without a persona is refused, not faked', () => {
  const { ctx, store } = runInfluencer();
  ctx.infSpeak();
  const rs = JSON.parse(store.shaddai_ai_influencer).receipts;
  assert.strictEqual(rs[0].kind, 'REFUSED');
});

test('influencer: VTuber bridge carries persona, body and voice', () => {
  const { ctx, store, el } = runInfluencer();
  el('infName').value = 'Mara Vale'; el('infNiche').value = 'skincare'; el('infAudience').value = 'beginners'; el('infAttest').checked = true;
  ctx.infCreate(); ctx.infMakeVtuber();
  const bridge = JSON.parse(store.shaddai_vtuber_persona);
  assert.strictEqual(bridge.name, 'Mara Vale');
  assert.ok(bridge.persona.includes('skincare'));
  assert.ok(bridge.body && bridge.voice);
});

test('vtuber: go-live stays gated — Start disabled until OBS connected + approval + confirm', () => {
  assert.ok(INDEX.includes('id="vtObsStart"') && /id="vtObsStart"[^>]*disabled/.test(INDEX));
  assert.ok(VT.includes("if (!state.obs.connected || !go || !go.checked) return;"));
  assert.ok(VT.includes("window.confirm('Start the OBS stream now?"));
  assert.ok(VT.includes("state.obs.streaming == null ? 'unknown'"));
});

test('vtuber: pre-live checklist reflects state and never enables Start itself', () => {
  assert.ok(INDEX.includes('id="vtChecklist"'));
  assert.ok(VT.includes('function renderChecklist()'));
  assert.ok(!/renderChecklist[\s\S]{0,600}start\.disabled\s*=\s*false/.test(VT));
});

test('vtuber: persona save-back never overwrites an unlinked influencer', () => {
  assert.ok(!VT.includes('if (idx < 0) idx = 0;'));
  assert.ok(VT.includes('not linked to an influencer, so no influencer was changed'));
});

test('vtuber: custom persona GLB never shows an agent body as theirs', () => {
  assert.ok(VT.includes('No GLB body for '));
  assert.ok(VT.includes('never show an agent'));
});

test('tabs stay separate and unpriced, with honest SIM/PREVIEW labels', () => {
  assert.ok(INDEX.includes("showView('vtuber')") && INDEX.includes("showView('influencer')"));
  assert.ok(INDEX.includes('preview only — nothing here is live or broadcasting'));
  assert.ok(INDEX.includes('Prices are unpriced until set on a call'));
  const views = INDEX.slice(INDEX.indexOf('id="vtuberView"'), INDEX.indexOf('id="newsView"'));
  assert.ok(!/\$\d/.test(views), 'no prices on VTuber/Influencer surfaces');
});

let pass = 0, fail = 0;
for (const t of tests) {
  try { t.fn(); pass++; console.log('ok -', t.name); }
  catch (e) { fail++; console.log('FAIL -', t.name, '\n  ', String(e.message).slice(0, 300)); }
}
console.log(`\nvtuber-influencer-flow: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
