// Real-build city + extravagant entry (2026-11-29).
// Guards: organized-city default renders designed district items only (raw fabric extra
// buildings hidden unless ?rawfabric=1), counts reconcile by layer, and the grand entry
// gateways/boulevard structure exists in world-city-layout.js.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const REPO = path.resolve(__dirname, '..', '..');
let pass = 0, fail = 0;
function ok(name, cond, detail) { if (cond) { pass++; console.log('ok', name); } else { fail++; console.log('FAIL', name, detail || ''); } }

const window = {};
vm.runInNewContext(fs.readFileSync(path.join(REPO, 'public', 'world-clusters-v4.js'), 'utf8'), { window, Math, console }, { filename: 'world-clusters-v4.js' });
const I = window.__clustersV4Internals;
ok('clusters: organizedCityFabricMode exposed', I && typeof I.organizedCityFabricMode === 'function');
ok('clusters: default mode is designed (real build only)', I.organizedCityFabricMode('') === 'designed' && I.organizedCityFabricMode('?cityfull=1') === 'designed');
ok('clusters: raw fabric is explicit opt-in only', I.organizedCityFabricMode('?rawfabric=1') === 'raw' && I.organizedCityFabricMode('?fullcity=1') === 'raw');

const W = path.join(REPO, 'public', 'assets', 'world');
const F = JSON.parse(fs.readFileSync(path.join(W, 'grid-fabric-v4.json'), 'utf8'));
const L = JSON.parse(fs.readFileSync(path.join(W, 'grid-fabric-districts-v1.json'), 'utf8'));
const dc = I.fabricDeclutter(F.items, L);
ok('counts: designed district items = 245 (real build layer)', L.items.length === 245, 'n=' + L.items.length);
ok('counts: raw fabric decluttered extra layer = 1318 before removal', dc.kept.length === 1318, 'n=' + dc.kept.length);
const BUILDING_LIKE = /storefront|techlab|office|market|civic-tower/;
const extraBuildings = dc.kept.filter((it) => BUILDING_LIKE.test(it.key)).length;
ok('counts: extra building-like fabric removed from default = 1062', extraBuildings === 1062, 'n=' + extraBuildings);
ok('counts: default visible cluster layer = designed 245, raw 0', I.organizedCityFabricMode('') === 'designed' && L.items.length === 245);

const clustersSrc = fs.readFileSync(path.join(REPO, 'public', 'world-clusters-v4.js'), 'utf8');
ok('clusters: raw swap gated on organizedCityFabricMode raw', clustersSrc.includes("organizedCityFabricMode(typeof location !== 'undefined' ? location.search : '') === 'raw'"));

const layout = fs.readFileSync(path.join(REPO, 'public', 'world-city-layout.js'), 'utf8');
ok('layout: grand entry gateways present', layout.includes('GRAND CITY ENTRY') && layout.includes('city-gate-pylons') && layout.includes('city-gate-beams'));
ok('layout: boulevard inlay + lanterns present', layout.includes('ceremonial boulevard inlay') && layout.includes('city-gate-lanterns') && layout.includes('city-gate-banners'));
ok('layout: returns gates + gateLanterns', layout.includes('gates: gates') && layout.includes('gateLanterns: gateLanterns'));
ok('layout: gates on diagonal district axes at outer ring', layout.includes('[45, 135, 225, 315]') && layout.includes('1350 * U'));
ok('layout: citygates off-switch present', layout.includes('citygates=0'));

console.log(`world-city-entry-extravagant: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
