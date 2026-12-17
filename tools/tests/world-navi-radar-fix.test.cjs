// node tools/tests/world-navi-radar-fix.test.cjs — Navi radar/map correction (2026-11-28):
// the radar IS the map — right-side screen, RADAR/MAP button switch on that same screen.
const fs = require('fs'), path = require('path'), assert = require('assert');
const s = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-navi.js'), 'utf8');
let pass = 0; const t = (n, fn) => { fn(); pass++; console.log('  ok ', n); };
t('right screen has a RADAR/MAP button switch', () => {
  assert(/data-a="view:radar"/.test(s) && /data-a="view:map"/.test(s), 'toggle buttons missing');
  assert(/nvswitch/.test(s), 'switch styling missing');
  assert(/function setMapView\(/.test(s) && /shd_navi_mapview/.test(s), 'switch state must persist');
});
t('map canvas lives in the right detail screen, not the left plate', () => {
  assert(/elR\.querySelector\('#nvRealmMap'\)/.test(s), 'canvas must wire from elR');
  assert(!/elL\.querySelector\('#nvRealmMap'\)/.test(s), 'canvas must not wire from elL');
  const renderLine = s.split('\n').find(l => l.includes('elL.innerHTML'));
  assert(renderLine && !renderLine.includes('nvRealmMap'), 'left plate must not render the map canvas');
});
t('both views share the screen and keep waypoint actions', () => {
  assert(/mapView === 'map'/.test(s) && /class="radar"/.test(s) && /nvRealmMap/.test(s));
  assert(/function realmMapClick\(/.test(s) && /setWaypoint\(\{ x: best\.x/.test(s), 'map click still sets waypoint');
  assert(/data-a="go"/.test(s) && /data-a="wp"/.test(s) && /data-a="clr"/.test(s), 'travel/waypoint/clear kept');
});
t('themes and deeper buttons untouched', () => {
  assert(/function setTheme\(/.test(s) && /button\.b\{border-bottom-width:4px/.test(s));
});
console.log(`${pass} passed, 0 failed`);
