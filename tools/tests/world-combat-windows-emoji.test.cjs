'use strict';
/* Combat/windows/emoji lane tests: window-standard wiring + emoji icon scrubbing.
   Visual/UI only; asserts the shared frame standard is loaded on dashboard + realm
   and that primary realm chrome no longer carries stock emoji icons. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '../..');
function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }
let pass = 0, fail = 0;
function ok(name, fn) { try { fn(); pass++; console.log('ok -', name); } catch (e) { fail++; console.log('FAIL -', name, '-', e.message); } }

ok('window standard sheet carries the media-tile frame language', () => {
  const css = read('public/shd-window-standard.css');
  assert(css.includes('--shd-win-emerald:#00e5a0'), 'emerald token');
  assert(css.includes('--shd-win-gold:#ffd45e'), 'one gold accent token');
  assert(/border:3px solid var\(--shd-win-emerald-strong\)/.test(css), 'thick emerald rim');
  assert(css.includes('.shd-window::after'), 'vine signature pseudo-element');
  assert(css.includes('.modal-box'), 'dashboard modal windows covered');
  assert(css.includes('#dossier'), 'realm dossier covered');
  assert(css.includes('[data-shd-spellbar]'), 'combat spell bar covered');
  assert(/\[data-shd-spellbar\]\{\s*position:fixed!important/.test(css), 'spell bar stays fixed above the window layer');
  assert(css.includes('@media (max-width:700px)'), 'phone window sizing covered');
});

ok('dashboard and realm load the window standard; realm loads icon scrubber', () => {
  const dash = read('public/index.html');
  const realm = read('public/SHADDAI-WORLD-3D.html');
  assert(dash.includes('/shd-window-standard.css?v=20261201'), 'dashboard window css');
  assert(realm.includes('/shd-window-standard.css?v=20261130'), 'realm window css');
  assert(realm.includes('/shd-icons.js?v=20261130'), 'realm icon scrubber');
});

ok('icon scrubber covers realm roots and dashboard window chrome', () => {
  const icons = read('public/shd-icons.js');
  assert(icons.includes('REALM_ROOTS'), 'realm roots');
  assert(icons.includes('#dossier'), 'realm dossier root');
  assert(icons.includes('[data-shd-spellbar]'), 'spell bar root');
  assert(icons.includes("'.modal-box,.card-head,.card-title,.tab-header,#topBar,#shdMobileFlow"), 'dashboard window chrome sweep');
  ['map', 'game', 'briefcase', 'bag', 'compass', 'bike', 'leaf', 'snow', 'fish', 'sword'].forEach(name => {
    assert(icons.includes(name + ':'), 'icon path ' + name);
  });
});

ok('primary realm chrome is source-clean of stock emoji icons', () => {
  const realm = read('public/SHADDAI-WORLD-3D.html');
  const navi = read('public/world-navi.js');
  const main = read('public/world-main.js');
  ['🏍 GRID BIKE', '🌿 Meadow', '🧭 Press', '🏛 ENTER', '📰 SHADDAI NEWS'].forEach(s => assert(!realm.includes(s), 'realm still has ' + s));
  assert(!/ic: '/.test(navi), 'navi module emoji fields removed; SVG icon() is the renderer');
  assert(!main.includes('🐉'), 'dragon toast emoji removed');
  assert(realm.includes('data-shd-icon="bike"'), 'bike HUD uses drawn icon');
  assert(realm.includes('data-shd-icon="compass"'), 'nexus help uses drawn icon');
});

console.log(`world-combat-windows-emoji: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
