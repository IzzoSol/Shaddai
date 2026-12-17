// node tools/tests/world-navi-round2.test.cjs — Navi round 2 (2026-11-28): theme changer, deeper buttons,
// clickable left screen with the real realm map + spot icons.
const fs = require('fs'), path = require('path'), assert = require('assert');
const s = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-navi.js'), 'utf8');
let pass = 0; const t = (n, fn) => { fn(); pass++; console.log('  ok ', n); };
t('five colour themes with a persisted picker', () => {
  ['cyan', 'emerald', 'gold', 'violet', 'crimson'].forEach(v => assert(s.includes("'" + v + "'"), 'missing theme ' + v));
  assert(/shd_navi_theme/.test(s) && /function setTheme\(/.test(s) && /data-theme/.test(s));
  assert(/st-navitheme/.test(s) && /theme:/.test(s), 'settings must offer the theme picker');
});
t('buttons are deeper with real press travel', () => {
  assert(/button\.b\{border-bottom-width:4px/.test(s));
  assert(/button\.b:active\{transform:translateY\(3px\)/.test(s));
  assert(/\.node:active\{transform:scale\(\.94\)/.test(s));
});
t('realm map draws the actual layout with spot icons', () => {
  assert(/function drawRealmMap\(/.test(s) && /WORLD_LAYOUT/.test(s));
  assert(/biomes/.test(s) && /transit/.test(s) && /sectors/.test(s) && /landmarks/.test(s) && /stations/.test(s));
  assert(/nvRealmMap/.test(s) && /class=\\"rmap\\"|class="rmap"/.test(s));
});
t('clicking the map sets a waypoint', () => {
  assert(/function realmMapClick\(/.test(s) && /setWaypoint\(\{ x: best\.x/.test(s));
  assert(/rmc\.onclick/.test(s));
});
t('theme API is exposed on window.Navi', () => assert(/setTheme: setTheme/.test(s) && /THEMES: THEMES\.map/.test(s)));
console.log(`${pass} passed, 0 failed`);
