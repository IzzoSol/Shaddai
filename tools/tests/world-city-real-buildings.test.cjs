/* world-city-real-buildings.test.cjs — Israel (2026-11-29) rejected the procedural plan-block
   buildings ("just like blocks... delete those"). The organized-city default must render ZERO
   plan-block tiers; the city's buildings are the GLB-backed designed district items only. */
const fs = require('fs');
const path = require('path');
const REPO = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function t(name, cond, detail) { if (cond) { pass++; console.log('ok -', name); } else { fail++; console.log('FAIL -', name, detail || ''); } }

const builder = fs.readFileSync(path.join(REPO, 'public/world-city-builder.js'), 'utf8');
const main = fs.readFileSync(path.join(REPO, 'public/world-main.js'), 'utf8');
const clusters = fs.readFileSync(path.join(REPO, 'public/world-clusters-v4.js'), 'utf8');

t('plan blocks gated off by default in builder', /var planBlocks = o\.planBlocks === true;/.test(builder));
t('box tiers render only with planBlocks', /if \(planBlocks && boxTiers\.length\)/.test(builder));
t('taper tiers render only with planBlocks', /if \(planBlocks && taperTiers\.length\)/.test(builder));
t('entry accents render only with planBlocks', /if \(planBlocks && entryList\.length\)/.test(builder));
t('stats report zero buildings rendered by default', /buildingsRendered: planBlocks \? D\.stats\.buildings : 0/.test(builder));
t('world-main passes planBlocks only via ?planblocks=1', /planBlocks: \/\[\?&\]\planblocks=1\\b\/\.test\(location\.search\)/.test(main));
t('clusters default stays designed (raw fabric opt-in only)', /organizedCityFabricMode/.test(clusters) && /rawfabric=1/.test(clusters));

// Every designed district item key has a real GLB on disk (Israel's actual buildings).
const layout = JSON.parse(fs.readFileSync(path.join(REPO, 'public/assets/world/grid-fabric-districts-v1.json'), 'utf8'));
const keys = [...new Set(layout.items.map(i => i.key))];
const missing = keys.filter(k => !fs.existsSync(path.join(REPO, 'public/assets/models/shaddai-city', k + '.glb')));
t('all designed district keys have GLBs', missing.length === 0, 'missing=' + missing.join(','));
t('designed district items == 245', layout.items.length === 245, 'n=' + layout.items.length);
const inCore = layout.items.filter(i => Math.hypot(i.x_m, i.y_m) < 170).length;
t('zero designed buildings inside the 170 m open centre', inCore === 0, 'n=' + inCore);

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
