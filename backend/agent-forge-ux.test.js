// node backend/agent-forge-ux.test.js
// Guided Forge UX: one-sentence drafts, templates, counters/tags, checklist,
// cost-before-charge copy, post-build next steps, and backend tag/body gates.
'use strict';
const assert = require('assert');
const UX = require('../public/agent-forge-ux-core');
const forge = require('./lib/agent-forge');

let pass = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ok ', name); }
  catch (e) { console.log('  FAIL', name, '\n      ', e.message); process.exitCode = 1; }
}

t('field limits match the guided wizard counters', () => {
  assert.strictEqual(UX.FIELD_LIMITS.name, 32);
  assert.strictEqual(UX.FIELD_LIMITS.role, 64);
  assert.strictEqual(UX.FIELD_LIMITS.description, 280);
  assert.strictEqual(UX.FIELD_LIMITS.tags, 8);
  assert.deepStrictEqual(UX.JOURNEY.map((j) => j.title), ['Office & job', 'Skills', 'Review', '3D Forge body', 'Confirm']);
  assert.deepStrictEqual(UX.JOURNEY.map((j) => j.time), ['about 1 minute', 'about 3 minutes', 'about 1 minute', 'existing step', 'receipt']);
});

t('one sentence drafts a market agent for review', () => {
  const d = UX.draftFromSentence('A market scout that watches small coins, explains risk in plain words, and never trades without approval.');
  assert.strictEqual(d.name, 'Market Scout');
  assert.strictEqual(d.role, 'Market scout');
  assert(d.kits.includes('trade') && d.kits.includes('research'));
  assert.deepStrictEqual(d.traits, ['precise', 'skeptical']);
  assert.strictEqual(d.body, 'glow-orb');
  assert(d.tags.length <= 8);
  assert(d.description.length <= 280);
  assert(/0 Sparks/.test(d.note));
});

t('one sentence drafts content and keeps a called name', () => {
  const d = UX.draftFromSentence('A content maker called Bright Post that turns one idea into posts and captions.');
  assert.strictEqual(d.name, 'Bright Post');
  assert(d.kits.includes('content'));
  assert.deepStrictEqual(d.traits, ['warm', 'playful']);
});

t('surprise me is deterministic and cycles examples', () => {
  const a = UX.surpriseDraft(0);
  const b = UX.surpriseDraft(UX.EXAMPLES.length);
  const c = UX.surpriseDraft(1);
  assert.strictEqual(a.sentence, b.sentence);
  assert.notStrictEqual(a.sentence, c.sentence);
  assert.strictEqual(a.surpriseIndex, 0);
});

t('templates only reference real kits, traits, bodies and tag limits', () => {
  for (const tpl of UX.TEMPLATES) {
    const d = UX.draftFromTemplate(tpl.id);
    assert.strictEqual(d.name, tpl.label);
    assert(d.kits.every((k) => forge.JOB_KITS[k]), tpl.id + ' kit');
    assert(d.traits.every((x) => forge.TRAITS[x]), tpl.id + ' trait');
    assert(UX.isBody(d.body), tpl.id + ' body');
    assert(d.tags.length <= 8, tpl.id + ' tags');
  }
});

t('tags normalize, dedupe and stop at eight', () => {
  const ok = UX.normalizeTags('Markets, research, markets, Risk Management');
  assert.deepStrictEqual(ok.tags, ['markets', 'research', 'risk-management']);
  assert.strictEqual(ok.errors.length, 0);
  const many = UX.normalizeTags(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']);
  assert.strictEqual(many.tags.length, 8);
  assert(many.errors.some((e) => /limited to 8/.test(e)));
  const bad = UX.normalizeTags(['!!!']);
  assert(bad.errors.some((e) => /letters/.test(e)));
});

t('draft readiness requires name, purpose, kit, skill and valid body/tags', () => {
  const ready = { name: 'Atlas', role: 'Coin analyst', description: 'Watches coins.', kits: ['research'], skills: ['research'], body: 'glow-orb', tags: ['markets'], personaMode: 'authored' };
  assert.strictEqual(UX.isReady(ready), true);
  assert(UX.draftErrors({ ...ready, skills: [] }).some((e) => /at least one skill/.test(e)));
  assert(UX.draftErrors({ ...ready, body: 'spaceship' }).some((e) => /body must be/.test(e)));
  assert(UX.draftErrors({ ...ready, tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] }).some((e) => /limited to 8/.test(e)));
});

t('getting started progresses to the 3D Forge body step', () => {
  const empty = UX.gettingStarted({}, {});
  assert.strictEqual(empty.label, '0/4');
  const ready = { name: 'Atlas', role: 'Coin analyst', kits: ['research'], skills: ['research'], body: 'glow-figure', tags: [], personaMode: 'authored' };
  assert.strictEqual(UX.gettingStarted(ready, {}).label, '3/4');
  assert.strictEqual(UX.gettingStarted(ready, { bodyStepDone: true, bodyLabel3d: 'Glow orb · free' }).label, '4/4');
});

t('cost panel keeps Sparks fixed, BYOK/local at zero, and no token launch', () => {
  const cost = UX.costPanel({ kits: ['trade'] });
  assert.strictEqual(cost.forgeSparks, 0);
  assert.strictEqual(cost.sparkValueUsd, 1);
  assert.deepStrictEqual(cost.plans, ['$9', '$19', '$49']);
  assert(cost.lines.some((l) => /3D Forge body step/.test(l)));
  assert(cost.lines.some((l) => /Glow bot body: free standard body/.test(l)));
  assert(cost.lines.some((l) => /Full 3D bodies: premium shelf/.test(l)));
  assert(cost.lines.some((l) => /Wheel-bot free inclusion: proposal, not locked/.test(l)));
  assert.strictEqual(UX.BODY_ECONOMY.glow.tier, 'free');
  assert.strictEqual(UX.BODY_ECONOMY.glb.tier, 'premium');
  assert.strictEqual(UX.BODY_ECONOMY.wheel.tier, 'proposal');
  assert(cost.lines.some((l) => /own key or a free local model: 0 Sparks/.test(l)));
  assert(cost.lines.some((l) => /spend wallet opens empty/.test(l)));
  assert(/No token launch/.test(cost.tokenNote));
});

t('post-build cards cover work, Atheneum learning, Bazaar, sell at 95%, SIM embed and creations', () => {
  const steps = UX.nextSteps({ name: 'Atlas' });
  assert.deepStrictEqual(steps.map((s) => s.id), ['work', 'skills', 'bazaar', 'sell', 'embed', 'creations']);
  // Skill learning belongs to the Atheneum/Bazaar, not the Forge itself.
  assert(/Atheneum/.test(steps.find((s) => s.id === 'skills').label + steps.find((s) => s.id === 'skills').text));
  assert(/Bazaar/.test(steps.find((s) => s.id === 'bazaar').label + steps.find((s) => s.id === 'bazaar').text));
  assert(/95%/.test(steps.find((s) => s.id === 'sell').text));
  assert.strictEqual(steps.find((s) => s.id === 'embed').labelChip, 'SIM');
  assert.strictEqual(steps.find((s) => s.id === 'creations').href, '#mine');
});

t('backend accepts tags/body and rejects bad body or too many tags', () => {
  const base = { name: 'Atlas', role: 'Coin analyst', kits: ['research'], skills: ['research'], tags: ['Markets', 'research'], body: 'glow-orb' };
  assert.strictEqual(forge.validate(base).length, 0);
  assert(forge.validate({ ...base, body: 'spaceship' }).some((e) => /body must be/.test(e)));
  assert(forge.validate({ ...base, tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] }).some((e) => /limited to 8/.test(e)));
  assert(forge.validate({ ...base, description: 'x'.repeat(281) }).some((e) => /280/.test(e)));
  assert.deepStrictEqual(forge.normalizeTags('Markets, research, markets').tags, ['markets', 'research']);
  assert.strictEqual(forge.resolveBody('bad'), 'glow-figure');
  assert.strictEqual(forge.validate({ ...base, body: 'full-body' }).length, 0);
  assert.strictEqual(forge.resolveBody('full-body'), 'full-body');
});

t('persona markdown records starting body and tags', () => {
  const md = forge.personaMarkdown({ name: 'Atlas', role: 'Coin analyst', kits: ['research'], skills: ['research'], body: 'glow-crystal', tags: ['markets', 'risk'], owner: 'u1' });
  assert(md.includes('Starting body: glow-crystal.'));
  assert(md.includes('Tags: markets, risk.'));
});

t('skill text box suggests only real catalog skills, ranked by plain words', () => {
  const kits = [
    { id: 'trade', label: 'Trading', blurb: 'Market tools', skillDetails: [
      { id: 'fetch_price', desc: 'Fetch a live coin price', locked: false },
      { id: 'risk_score', desc: 'Score market risk in plain words', locked: false } ] },
    { id: 'content', label: 'Content', blurb: 'Posts and captions', skillDetails: [
      { id: 'write_post', desc: 'Write a social post', locked: false },
      { id: 'pro_only', desc: 'Premium post tool', locked: true, minTier: 'Pro' } ] }
  ];
  const sugs = UX.suggestSkills('watches small coins and explains market risk', kits, ['risk_score'], 8);
  assert(sugs.length >= 2);
  assert.strictEqual(sugs[0].id, 'risk_score');
  assert.strictEqual(sugs[0].selected, true);
  assert.strictEqual(sugs[0].name, 'Risk Score');
  assert(sugs.every((s) => ['fetch_price', 'risk_score', 'write_post', 'pro_only'].includes(s.id)));
  const locked = UX.suggestSkills('write a premium post', kits, [], 8).find((s) => s.id === 'pro_only');
  assert.strictEqual(locked.locked, true);
  assert.strictEqual(locked.minTier, 'Pro');
  assert.deepStrictEqual(UX.suggestSkills('zzzqqq', kits, [], 8), []);
});

t('flow steps run office/job to review to 3D body to confirm', () => {
  const empty = UX.flowSteps({}, {});
  assert.deepStrictEqual(empty.steps.map((s) => s.id), ['describe', 'skills', 'review', 'body3d', 'confirm']);
  assert.strictEqual(empty.current.id, 'describe');
  assert.strictEqual(empty.ready, false);
  const ready = { name: 'Atlas', role: 'Coin analyst', kits: ['research'], skills: ['research'], body: 'glow-orb', tags: [], personaMode: 'authored' };
  const reviewed = UX.flowSteps(ready, { sentence: 'watches coins' });
  assert.strictEqual(reviewed.ready, true);
  assert.strictEqual(reviewed.canConfirm, false);
  assert.strictEqual(reviewed.current.id, 'body3d');
  assert.strictEqual(reviewed.label, '3/5');
  const bodied = UX.flowSteps(ready, { bodyStepDone: true, bodyLabel3d: 'Glow orb · free' });
  assert.strictEqual(bodied.canConfirm, true);
  assert.strictEqual(bodied.current.id, 'confirm');
  assert.strictEqual(bodied.label, '4/5');
  const done = UX.flowSteps(ready, { bodyStepDone: true, forged: true });
  assert.strictEqual(done.label, '5/5');
});

t('3D Forge body seam points at the existing body step and normalizes returns', () => {
  assert(UX.BODY_STEP.href.includes('/forge-demo.html?from=agent-forge-review&step=body'));
  assert.strictEqual(UX.BODY_STEP.returnHref, '/agent-forge.html#preview');
  assert.deepStrictEqual(UX.normalize3dBody({ glow: 'orb', kind: 'ZEROX', label: 'Glow orb free standard · Zerox premium GLB role/model' }), {
    body: 'glow-orb', label: 'Glow orb · free', glow: 'orb', look: null, source: '3D Forge'
  });
  assert.deepStrictEqual(UX.normalize3dBody({ body: 'full-body', look: 'full' }), {
    body: 'full-body', label: 'Full 3D body · premium shelf', glow: null, look: 'full', source: '3D Forge'
  });
  const state = UX.bodyStepState({ body: 'glow-figure' }, {});
  assert.strictEqual(state.done, false);
  assert.strictEqual(UX.bodyStepState({ body: 'glow-orb' }, { forged: true }).done, false, 'having forged before does not mark a new draft body picked');
  assert(/free glow bot/.test(state.text));
  assert(/premium full 3D body/.test(state.text));
  const fs = require('fs');
  const forgeHtml = fs.readFileSync(require('path').join(__dirname, '..', 'public', 'agent-forge.html'), 'utf8');
  const demoHtml = fs.readFileSync(require('path').join(__dirname, '..', 'public', 'forge-demo.html'), 'utf8');
  assert(forgeHtml.includes('Glow free; GLB premium'), 'review journey labels body economy');
  assert(demoHtml.includes('Glow bodies · free'), '3D body step labels glow free');
  assert(demoHtml.includes('Full 3D body · premium'), '3D body step labels GLB premium');
  assert(demoHtml.includes('id="bodyPlate"'), 'body stage plate present');
  assert(demoHtml.includes('bodystep'), 'body stage console layout present');
  assert(demoHtml.includes('Accessory candidates'), 'accessories stay candidates');
  assert(!demoHtml.includes('name="kind"'), '3D body step has no agent/model radio pick');
  assert(!demoHtml.includes('role/model'), '3D body step has no role/model label');
  assert(demoHtml.includes('All agents are included'), '3D body step says no agent pick is needed');
  const tabJs = fs.readFileSync(require('path').join(__dirname, '..', 'public', 'forge-tab.js'), 'utf8');
  assert(!tabJs.includes('CHOOSE YOUR MODEL'), 'legacy Forge tab has no model picker');
  const twoD = fs.readFileSync(require('path').join(__dirname, '..', 'public', 'forge.html'), 'utf8');
  assert(!twoD.includes('Choose an archetype'), '2D Forge no longer asks for an archetype pick');
  assert(twoD.includes('All agents are included'), '2D Forge says no agent pick is needed');
});

t('one-window proof keeps the skill box on the emerald-tile standard', () => {
  const fs = require('fs');
  const html = fs.readFileSync(require('path').join(__dirname, '..', 'public', 'agent-forge.html'), 'utf8');
  assert(html.includes('/shd-window-standard.css?v=20261130'), 'shared window standard is loaded');
  assert(html.includes('<div id="skillBox" class="shd-window">'), 'skill box carries the window frame');
  const start = html.indexOf('<div id="skillBox"');
  const end = html.indexOf('<div class="cards" id="kits"', start);
  const skillWindow = html.slice(start, end);
  assert(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(skillWindow), 'skill window has no emoji icons');
  assert(skillWindow.includes('Suggesting skills charges 0 Sparks') || html.includes('Suggesting skills charges 0 Sparks'), 'zero-cost suggestion copy is present');
});

t('spec hash is stable per spec and changes when picks change', () => {
  const s = { name: 'Atlas', role: 'Coin analyst', kits: ['research'], skills: ['research'], traits: [], tags: ['markets'], body: 'glow-orb', personaMode: 'authored' };
  assert.strictEqual(UX.specHash(s), UX.specHash({ ...s, skills: ['research'] }));
  assert.notStrictEqual(UX.specHash(s), UX.specHash({ ...s, skills: ['research', 'strategic-planning'] }));
  assert.notStrictEqual(UX.specHash(s), UX.specHash({ ...s, name: 'Nova' }));
});

t('typed forge errors become plain words with the field to fix', () => {
  const taken = UX.plainForgeError({ code: 'name_taken', error: 'You already have an agent named "Atlas". Pick a different name, or delete the old one first.' });
  assert.strictEqual(taken.field, 'fName');
  assert(/already have/.test(taken.message));
  const purpose = UX.plainForgeError({ code: 'validation', details: ['purpose (job title) is required'] });
  assert.strictEqual(purpose.field, 'fRole');
  const skill = UX.plainForgeError({ code: 'invalid_skills', details: ['skill not available today: x'] });
  assert.strictEqual(skill.field, 'skillJob');
  const internal = UX.plainForgeError({ code: 'internal' });
  assert.strictEqual(internal.field, null);
  assert(/Nothing was created/.test(internal.message));
});

t('top-tier details: focus rings, 44px targets, skeletons, live region, contrast', () => {
  const fs = require('fs');
  const html = fs.readFileSync(require('path').join(__dirname, '..', 'public', 'agent-forge.html'), 'utf8');
  assert(html.includes(':focus-visible'), 'visible focus ring for keyboard path');
  assert(html.includes('.chipbtn{ min-height:44px; }'), 'example chips meet 44px targets');
  assert(html.includes('.mrow .md{ min-height:44px; min-width:44px; }'), 'delete target is 44px');
  assert(html.includes('class="skel cardskel"'), 'catalog loading skeleton present');
  assert(html.includes('id="sbLive" class="sr-only" aria-live="polite"'), 'picked changes announced');
  assert(html.includes('id="eGo" role="alert"'), 'forge errors announced');
  assert(html.includes('aria-current="step"'), 'current flow step exposed to AT');
  assert(html.includes('idempotencyKey: idempotencyKeyFor()'), 'submit carries an idempotency key');
  assert(html.includes('shd_forge_draft_v1'), 'draft persists across back-navigation');
  assert(html.includes('What happens next:'), 'review states what happens next in plain words');
  assert(html.includes('Enter 3D Forge body step'), 'review hands into the existing 3D Forge body step');
  assert(html.includes('Confirm and forge'), 'final confirm is separate from the body step');
  assert(html.includes('not a second forge'), 'front door is not framed as a second forge');
  assert(html.includes('kitsRetry'), 'catalog failure offers a retry, never a dead end');
  // Contrast: every text ink on the shell background clears WCAG AA (4.5:1).
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  for (const ink of ['#e9efe9', '#a7bab0', '#8fa398']) {
    assert(ratio(ink, '#06080b') >= 4.5, ink + ' contrast ' + ratio(ink, '#06080b').toFixed(2));
  }
  assert(ratio('#c7ddd2', '#051210') >= 4.5, 'skill chip text contrast');
});

console.log(`agent-forge-ux: ${pass} passed, ${process.exitCode ? 'failures above' : '0 failed'}`);
