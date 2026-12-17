// Guard (2026-11-30 polish): side-wall sconces in standard interiors, reef decor round 3,
// void material lift, swamp cypress species + data. Pure Node, no browser.
const fs = require('fs'); const path = require('path');
const R = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log('FAIL', m)); };
const read = f => fs.readFileSync(path.join(R, f), 'utf8');

// interiors: side-wall sconce pass present and scoped
const iv3 = read('public/world-interiors-v3.js');
ok(iv3.includes('addSideWallSconces'), 'side-wall sconce pass exists');
ok(/addSideWallSconces[\s\S]{0,300}castle-hall[\s\S]{0,80}dungeon/.test(iv3), 'castle/dungeon keep own torch placement');
ok(iv3.includes("d.type === 'wall-sconce' && d.q === q"), 'sconce dedupe against existing sconces');

// reef decor round 3
const reef = read('public/world-reef-interiors.js');
ok(reef.includes('porthole frame') && reef.includes('porthole glow'), 'reef portholes present');
ok(reef.includes('baseboard ring'), 'reef baseboard ring present');
ok(reef.includes('centre floor ring'), 'reef centre floor ring present');
ok(reef.includes("type === 'shop'"), 'reef shop still excluded from decor');

// void lift
const dress = read('public/world-realm-dress.js');
ok(dress.includes('_voidLift') && dress.includes('emissiveIntensity = 0.55'), 'void material lift present');
ok(dress.includes('meshMat.clone()'), 'void lift clones material (master untouched)');

// cypress species + data
const scat = read('public/world-biome-scatter.js');
ok(scat.includes('P.cypress'), 'cypress proto exists');
ok(/cypress[\s\S]{0,200}buttressed/.test(scat), 'cypress documented as swamp species');
const D = JSON.parse(read('public/assets/world/biome-scatter-v1.json'));
const cy = D.items.filter(e => e[0] === 'cypress');
ok(cy.length >= 200, 'cypress planted in data (' + cy.length + ')');
ok(cy.every(e => e.length === 5 && e[3] > 0), 'cypress entries well-formed');
const backup = JSON.parse(read('tools/tests/fixtures/biome-scatter-v1-backup.json'));
ok(D.items.length >= backup.items.length + cy.length, 'append-only: no existing items lost');
ok(JSON.stringify(D.items.slice(0, backup.items.length)) === JSON.stringify(backup.items), 'existing items byte-identical order');
// Crystal Sea scatter (2026-12-05 T18): ocean wedge carries its own crystal/boulder dress
const meta = JSON.parse(read('public/assets/terrain/terrain.json'));
const realmAt = (x, z) => { const c = (Math.atan2(x, -z) * 180 / Math.PI + 360) % 360, r = Math.hypot(x, z); let best = null;
  for (const R of meta.realms) { const c0 = R.c0, c1 = R.c1 < c0 ? R.c1 + 360 : R.c1, cc = c < c0 ? c + 360 : c;
    if (cc >= c0 && cc <= c1 && r >= R.r0_m && r <= (R.r1_m || meta.rim_m)) { if (!best || R.id === 'forest') best = R; } }
  return best ? best.id : null; };
const oceanItems = D.items.filter(e => realmAt(e[1], e[2]) === 'ocean');
const oceanCrystal = oceanItems.filter(e => e[0] === 'crystal');
ok(oceanItems.length >= 400, 'Crystal Sea scatter present (' + oceanItems.length + ' ocean items)');
ok(oceanCrystal.length >= 150, 'Crystal Sea crystals planted (' + oceanCrystal.length + ')');
ok(oceanItems.every(e => e.length === 5 && e[3] > 0), 'ocean entries well-formed');

console.log('world-buildings-insides-reef-terrain:', pass, 'passed,', fail, 'failed');
process.exit(fail ? 1 : 0);
