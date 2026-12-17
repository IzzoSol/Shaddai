'use strict';
/* tools/tests/simple-phone-chrome.test.cjs — simple-view phone chrome contract.
   Run: node tools/tests/simple-phone-chrome.test.cjs
   Pins the 2026-12-07 simple-phone slice in public/sh-ui.css (the dashboard
   stylesheet already linked from public/index.html on realm-latest):
   at phone widths the SHADDAI wordmark was clipped by the edit button
   (360px: 51px of 93px visible; 390px: 81px of 93px) and the fixed
   SHADDAI/SHOP dock covered the SIGNALS tile (44px) and the right end of
   the ACCOUNT tile at max scroll, with #simpleView unscrollable so the
   covered content could never be reached. No public/index.html edit is
   needed or used: the simple-view rules live inline in index.html and the
   sh-ui.css link (line ~62785) loads AFTER that <style> block, so equal-
   specificity rules here win. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const css = fs.readFileSync(path.join(ROOT, 'public/sh-ui.css'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok - ' + name); }
  catch (e) { fail++; console.log('FAIL - ' + name + ': ' + e.message); }
}

const MARK = 'Simple-view phone chrome (2026-12-07';

test('fix block present in sh-ui.css', () => {
  assert.ok(css.includes(MARK), 'fix block marker');
});

test('simple view scrolls on phones so the last row can clear the dock', () => {
  assert.ok(css.includes('body.simple-on #simpleView.active{overflow-y:auto !important}'),
    'overflow-y:auto override of the inline overflow:hidden');
});

test('grid reserves the dock zone (144px dock + 12px gap + 10px offset)', () => {
  assert.ok(css.includes('padding-bottom:calc(166px + env(safe-area-inset-bottom, 0px))'),
    '166px + safe-area reserve');
  assert.ok(css.includes('#simpleView .sm-grid{'), 'grid rule present');
  assert.ok(css.includes('min-height:calc(5 * 104px + 4 * 12px + 14px + 166px)'),
    'grid min-height forces the box past the viewport on short screens (padding alone cannot: flex:1 rows paint into it)');
});

test('tiles never crush below a readable height', () => {
  assert.ok(css.includes('#simpleView .sm-tile{min-height:104px}'), '104px tile floor');
});

test('topbar fits at <=400px without shrinking any tap target below 44px', () => {
  assert.ok(css.includes('@media (max-width:400px){'), '<=400px block present');
  assert.ok(css.includes('#simpleView .sm-brand .sm-name{font-size:15px;letter-spacing:.12em}'),
    'name 15px/.12em at <=400px');
  assert.ok(css.includes('#simpleView .sm-top-actions .sm-btn-frame{padding:10px 12px;font-size:11px;letter-spacing:.12em}'),
    'CTA keeps 44px height at <=400px');
  assert.ok(css.includes('#simpleView .sm-topbar{padding:10px 12px;gap:8px}'), 'tighter topbar at <=400px');
});

test('brand name fails closed instead of painting under the edit button', () => {
  assert.ok(css.includes('#simpleView .sm-brand .sm-name{min-width:0;overflow:hidden;text-overflow:ellipsis}'),
    'ellipsis safety on .sm-name');
});

test('fix lives in sh-ui.css; index.html untouched by it', () => {
  assert.ok(!html.includes(MARK), 'no fix marker in index.html');
  assert.ok(!html.includes('overflow-y:auto !important'), 'no overflow override in index.html');
  assert.ok(html.includes('/sh-ui.css?v='), 'sh-ui.css stays linked from index.html');
});

/* Medallion icons (2026-12-07) — Izzo on the frames: the Simple
   tiles showed plain unicode (🗣️ ⚒️ 🤖 🪐 🏢 📡 🪪) from the live
   curated map in sh-emoji-map.js applySimple(). The approved art is
   Set B Deep Shaddai, background-off (set-b-clean), and the set
   apply code never reached the Simple tiles. Pins: the art exists,
   both set appliers cover #simpleView .sm-tile, Set B resolves to
   set-b-clean, and the medallions are sized for the tiles. */
const SIMPLE_DESTS = ['chat', 'forge', 'agents', 'worlds', 'office', 'signals', 'account'];
const proposalJs = fs.readFileSync(path.join(ROOT, 'public/js/sh-emoji-sets-proposal.js'), 'utf8');
const refJs = fs.readFileSync(path.join(ROOT, 'public/js/sh-emoji-reference-set.js'), 'utf8');
const setCss = fs.readFileSync(path.join(ROOT, 'public/css/sh-emoji-sets-proposal.css'), 'utf8');

test('approved Set B background-off medallion exists for every Simple tile', () => {
  for (const d of SIMPLE_DESTS) {
    const p = path.join(ROOT, 'public/assets/emoji-sets-proposal/set-b-clean', d + '.png');
    assert.ok(fs.existsSync(p), 'missing approved art: set-b-clean/' + d + '.png');
    assert.ok(fs.statSync(p).size > 10000, 'suspiciously small art: ' + d);
  }
});

test('Set B resolves to the background-off clean art, not the plated set', () => {
  assert.ok(proposalJs.includes("var dir = setId === 'B' ? 'set-b-clean'"),
    "assetFor('B') must use set-b-clean");
});

test('proposal set apply covers the Simple tiles (was Dash/topbar only)', () => {
  assert.ok(proposalJs.includes("document.querySelectorAll('#simpleView .sm-tile[data-sm-tile]')"),
    'applyEmojiSet must iterate #simpleView .sm-tile[data-sm-tile]');
  assert.ok(proposalJs.includes("tile.getAttribute('data-sm-tile')"),
    'simple swap must use the tile destination');
});

test('reference-set apply covers the Simple tiles too (Shaddai alt R/N)', () => {
  assert.ok(refJs.includes("document.querySelectorAll('#simpleView .sm-tile[data-sm-tile]')"),
    'applyReferenceSet must iterate #simpleView .sm-tile[data-sm-tile]');
  for (const d of SIMPLE_DESTS) {
    assert.ok(fs.existsSync(path.join(ROOT, 'public/assets/emoji-reference-set/icons-clean', d + '.png')),
      'missing reference alt art: icons-clean/' + d + '.png');
  }
});

test('set apply guards the tile so the unicode map cannot repaint it', () => {
  assert.ok(proposalJs.includes("tile.dataset.shEmoji = '1'"), 'proposal apply must set the shEmoji guard');
  assert.ok(refJs.includes("tile.dataset.shEmoji = '1'"), 'reference apply must set the shEmoji guard');
});

test('Simple medallions sized for the tiles in the set CSS', () => {
  assert.ok(setCss.includes('#simpleView .sm-ic .sh-set-img{ width:64px;height:64px; }'),
    '64px medallions in .sm-ic');
});

test('no index.html edit for the icons either', () => {
  assert.ok(!html.includes('set-b-clean'), 'medallion wiring lives in JS/CSS, not index.html');
});

/* Button spacing (2026-12-07) — Izzo on the medallion frames: inside-
   tile rhythm uneven, CHAT half-width with a dead right cell, FORGE row
   lumpy, dock over ACCOUNT at rest, topbar gaps uneven. Every pin
   below is a measured before/after number from
   tools/simple-phone-audit.cjs (before-run 2026-12-07). */
test('CHAT spans the grid so row 1 has no dead half-cell (2-col widths only)', () => {
  assert.ok(css.includes('#simpleView .sm-tile[data-sm-tile="chat"]{grid-column:1 / -1}'),
    'CHAT grid-column 1/-1');
  assert.ok(css.includes('@media (max-width:759px){'), '<=759px block present (desktop 3-col untouched)');
});

test('rows share free space evenly instead of auto rows taking the slack', () => {
  assert.ok(css.includes('#simpleView .sm-grid{grid-template-rows:repeat(5,1fr)}'),
    'repeat(5,1fr) rows at <=759px');
});

test('medallion display sizes normalise ink height, not box size', () => {
  // Ink heights measured by canvas alpha bbox at 64px: chat 57.3,
  // forge 50.8, agents 61.3, worlds 56.3, office 61.3, signals 58.5,
  // account 40.5 (spread 20.8px). These sizes put every motif's ink
  // at 47-48px. Art unchanged — sizing only.
  const want = { chat: 54, forge: 60, agents: 50, worlds: 54, office: 50, signals: 53, account: 74 };
  for (const [d, s] of Object.entries(want)) {
    assert.ok(css.includes(`#simpleView .sm-tile[data-sm-tile="${d}"] .sm-ic .sh-set-img{width:${s}px;height:${s}px}`),
      `medallion size ${d} ${s}px`);
  }
});

test('tile rhythm gives the label/icon group air instead of 3px edge margins', () => {
  assert.ok(css.includes('#simpleView .sm-tile{padding:10px 12px;gap:10px}'),
    'tile padding 10px + gap 10px at <=400px');
  assert.ok(css.includes('#simpleView .sm-grid{padding-top:12px;gap:10px;min-height:calc(5 * 104px + 4 * 10px + 12px + 166px)}'),
    'grid top pad 12 + gap 10 + min-height to match at <=400px');
});

test('topbar intra-group gaps are even (brand | CTA separator stays flexible)', () => {
  assert.ok(css.includes('#simpleView .sm-brand{gap:12px}'), 'brand gap 12px at <=400px');
  assert.ok(css.includes('#simpleView .sm-brand .sm-edit-btn{margin-left:0}'),
    'edit button margin removed so name->edit equals mark->name');
});

test('FORGE label is centred between icon and ENTER', () => {
  assert.ok(css.includes('#simpleView .sm-tile.sm-forge .sm-left{flex:1 1 auto;gap:0}'),
    '.sm-left flexes to fill the row');
  assert.ok(css.includes('#simpleView .sm-tile.sm-forge .sm-lbl{flex:1;text-align:center}'),
    'label flexes and centres its text');
  assert.ok(css.includes('#simpleView .sm-tile.sm-forge{padding:12px 20px;gap:0}'),
    'FORGE padding 12px top/bottom + gap 0 at <=400px (the inline gap:16px ate the free space flex-grow needed)');
});

test('ACCOUNT content is left-pinned so it clears the dock at rest', () => {
  assert.ok(css.includes('#simpleView .sm-tile.sm-account{justify-content:flex-start;padding:10px 12px}'),
    'ACCOUNT flex-start + padding 10px at <=400px');
});

console.log(`simple-phone-chrome: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
