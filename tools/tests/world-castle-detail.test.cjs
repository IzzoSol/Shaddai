/* world-castle-detail.test.cjs — lane 12 castle front stonework/lighting + throne-hall dressing.
 * Run: node tools/tests/world-castle-detail.test.cjs
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
global.window = global;
global.location = { search: '' };
global.XMLHttpRequest = class {
  open(method, url) { this.url = url; }
  send() {
    const file = path.join(root, 'public', this.url.replace(/^\//, ''));
    this.responseText = fs.readFileSync(file, 'utf8');
    this.status = 200;
  }
};
require('../../public/world-layout.js');

let pass = 0;
const t = (name, fn) => {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { console.log('  FAIL ' + name + ': ' + e.message); process.exitCode = 1; }
};

const realmprops = fs.readFileSync(path.join(root, 'public/world-realmprops.js'), 'utf8');
const interiors = fs.readFileSync(path.join(root, 'public/world-interiors-v3.js'), 'utf8');

t('front detail pieces are wired in buildCastleGrounds', () => {
  for (const name of ['castle-front-joint-ring', 'castle-front-plaza-spoke', 'castle-front-pylon-plinth',
    'castle-front-pylon-collar', 'castle-front-brazier-disc', 'castle-front-edge-stones',
    'castle-front-stair-lantern', 'castle-front-stair-lantern-glow', 'castle-front-stair-lantern-cap']) {
    assert(realmprops.includes(name), 'missing ' + name);
  }
  for (const field of ['jointRings: 2', 'plazaSpokes: 5', 'pylonPlinths', 'pylonCollars', 'brazierDiscs', 'edgeStones', 'stairLanterns']) {
    assert(realmprops.includes(field), 'frontCounts field missing: ' + field);
  }
  assert(realmprops.includes('new THREE.InstancedMesh(stoneGeo, ribMat, spots3.length)'), 'edge stones not one instanced draw');
});

t('detail adds no colliders and leaves access/ground logic untouched', () => {
  assert(!/castle-front-(joint|plaza-spoke|pylon-plinth|pylon-collar|brazier-disc|edge-stones|stair-lantern)[\s\S]{0,400}realmColliders/.test(realmprops), 'detail pushes a collider');
  assert(realmprops.includes('function castleAccessResolve(pos, prevX, prevZ)'), 'access resolve missing');
  assert(realmprops.includes('function castleGroundAt(x, z)'), 'ground hook missing');
  const L = global.WORLD_LAYOUT;
  const col = L.realmColliders.find(c => c.label === 'hero-castle');
  assert(col && col.r === 233, 'castle collider changed: ' + (col && col.r));
});

t('throne-hall dressing is recipe-gated, visual-only, and rendered', () => {
  assert(interiors.includes("b.recipe !== 'castle-hall'"), 'castle decor not recipe-gated');
  assert(interiors.includes("type: 'castle-banner'"), 'castle banner decor missing');
  assert(interiors.includes("d.type === 'castle-banner'"), 'castle banner render branch missing');
  assert(interiors.includes("'int3-castle-banners'"), 'castle banner instanced mesh missing');
  assert(interiors.includes("c.place('planter', -1.7, i.z0 + 0.55, 0)"), 'lectern planter missing');
  // decor contract: the castle block pushes decor only — no colliders/uses inside it
  const block = interiors.slice(interiors.indexOf('addCastleHallDecor'), interiors.indexOf('if (!L.lights.length) light(0, 0);'));
  assert(!/colliders\.push|uses\.push|L\.items\.push/.test(block), 'castle decor block adds colliders/uses/items');
});

console.log(pass + ' passed');
