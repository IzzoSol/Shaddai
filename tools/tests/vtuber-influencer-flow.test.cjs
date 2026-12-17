'use strict';
/**
 * tools/tests/vtuber-influencer-flow.test.cjs — VTuber Studio + AI Influencer live
 * inside Media as sections with one shared persona (Izzo 2026-12-06 consolidation).
 * Behavioural run of ai-influencer.js in a vm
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
  const attrs = {};
  return { id, value: '', checked: false, textContent: '', innerHTML: '', style: {}, selectedOptions: [{ textContent: 'Test Voice' }],
    classList: { toggle() {}, contains() { return false; } }, querySelector() { return makeEl('q'); },
    setAttribute(k, v) { attrs[k] = String(v); }, removeAttribute(k) { delete attrs[k]; },
    getAttribute(k) { return k in attrs ? attrs[k] : null; }, addEventListener() {} };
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

test('studios live inside Media as sections, unpriced, honest SIM/PREVIEW labels', () => {
  // Old routes still exist and land in Media on the right section.
  assert.ok(INDEX.includes("showView('vtuber')") && INDEX.includes("showView('influencer')"));
  assert.ok(INDEX.includes("_mediaSection = v; v = 'media'"), 'vtuber/influencer routes remap to Media');
  // No standalone top-level tabs remain in the sidebar.
  assert.ok(!INDEX.includes("showView('vtuber');lySetSb") && !INDEX.includes("showView('influencer');lySetSb"));
  // Both studio views sit inside mediaView as sections, not standalone views.
  const mediaAt = INDEX.indexOf('id="mediaView"');
  const vtAt = INDEX.indexOf('id="vtuberView"');
  const infAt = INDEX.indexOf('id="influencerView"');
  const mediaEnd = INDEX.indexOf('</div><!-- /mediaView -->');
  assert.ok(mediaAt < vtAt && vtAt < infAt && infAt < mediaEnd, 'studio sections inside Media');
  assert.ok(INDEX.includes('id="vtuberView" class="media-studio-section"'));
  assert.ok(INDEX.includes('id="influencerView" class="media-studio-section"'));
  assert.ok(INDEX.includes('preview only — nothing here is live or broadcasting'));
  assert.ok(INDEX.includes('Prices are unpriced until set on a call'));
  const views = INDEX.slice(vtAt, mediaEnd);
  assert.ok(!/\$\d/.test(views), 'no prices on VTuber/Influencer surfaces');
});

test('vtuber: stage draws as a Media section (not .active) and create comes before Connect', () => {
  assert.ok(!VT.includes("panel.classList.contains('active')"), 'drawBot must not gate on .active — section never gets it');
  assert.ok(VT.includes('getClientRects'));
  const vtAt = INDEX.indexOf('id="vtuberView"');
  const studioAt = INDEX.indexOf('VTuber Studio', vtAt);
  const connectAt = INDEX.indexOf('>Connect</span>', vtAt);
  assert.ok(studioAt > vtAt && connectAt > studioAt, 'create/studio card before Connect card');
  assert.ok(INDEX.includes('Create your own VTuber'));
  assert.ok(INDEX.includes('no face tracking'), 'honest no-tracking label');
  assert.ok(INDEX.includes('#vtuberView button{min-height:44px!important}'), '44px touch targets');
  assert.ok(INDEX.includes('id="infUseVtuber"') && /id="infUseVtuber"[^>]*disabled/.test(INDEX), 'Use as VTuber disabled until persona exists');
});

test('lane8: refused create marks the exact fields aria-invalid, success clears them', () => {
  const { ctx, el } = runInfluencer();
  el('infName').value = 'Mara Vale'; // niche + audience missing
  ctx.infCreate();
  assert.strictEqual(el('infName').getAttribute('aria-invalid'), null);
  assert.strictEqual(el('infNiche').getAttribute('aria-invalid'), 'true');
  assert.strictEqual(el('infAudience').getAttribute('aria-invalid'), 'true');
  el('infNiche').value = 'skincare'; el('infAudience').value = 'beginners'; // attestation missing
  ctx.infCreate();
  assert.strictEqual(el('infNiche').getAttribute('aria-invalid'), null);
  assert.strictEqual(el('infAttest').getAttribute('aria-invalid'), 'true');
  el('infAttest').checked = true;
  ctx.infCreate();
  assert.strictEqual(el('infAttest').getAttribute('aria-invalid'), null);
});

test('lane8: scoped emerald/gold controls with real states; slider wired to TTS rate', () => {
  const vtAt = INDEX.indexOf('id="vtuberView"');
  const scoped = INDEX.slice(vtAt, INDEX.indexOf('</div><!-- /mediaView -->'));
  for (const pin of ['#c9a86a', ':focus-visible', ':hover:not(:disabled)', ':active:not(:disabled)',
    '[aria-invalid="true"]', '[aria-busy="true"]', 'input[type="checkbox"]:checked',
    'input[type="range"]::-webkit-slider-thumb', 'clip-path:none!important',
    'id="vtVoiceRate"', 'aria-busy="true"', 'id="vtObsConnectBtn"']) {
    assert.ok(scoped.includes(pin), 'missing scoped control pin: ' + pin);
  }
  assert.ok(VT.includes('u.rate'), 'voice speed slider drives TTS rate');
  assert.ok(VT.includes("setAttribute('aria-busy', 'true')"), 'OBS connect shows loading state');
  assert.ok(VT.includes("setAttribute('aria-invalid', 'true')"), 'empty persona name shows error state');
  assert.ok(INF.includes('markInvalid'), 'influencer refusals mark fields');
  // Honest labels survive the polish.
  assert.ok(scoped.includes('PREVIEW · NOT LIVE') && scoped.includes('no face tracking'));
});

let pass = 0, fail = 0;
for (const t of tests) {
  try { t.fn(); pass++; console.log('ok -', t.name); }
  catch (e) { fail++; console.log('FAIL -', t.name, '\n  ', String(e.message).slice(0, 300)); }
}
console.log(`\nvtuber-influencer-flow: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
