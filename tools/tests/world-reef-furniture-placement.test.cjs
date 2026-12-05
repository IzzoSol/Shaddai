/* Reef furniture seam (2026-11-30): reef homes validate + place through
 * world-furniture-placement with WorldReefInteriors as the round-shell validator. */
const path = require('path');
const REPO = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function ok(cond, name) { if (cond) { pass++; } else { fail++; console.log('FAIL', name); } }

global.window = global;
const P = require(path.join(REPO, 'public/world-interiors-v3.js'));
const RI = require(path.join(REPO, 'public/world-reef-interiors.js'));
const FP = require(path.join(REPO, 'public/world-furniture-placement.js'));

// dress a reef home (no THREE: frame-only registration for the seam)
const parent = { add() {}, remove() {} };
RI.dressHome({ THREE: null, parent, centre: { x: 1000, z: 2000 }, y: 40, a: 0.4, type: 'home', hub: { x: 900, z: 1900 }, yaw: 0.2, stationId: 'reef-a', setIndex: 0, homeId: 'home:reef-a:0', U: 3.889, furnished: true });
const desc = RI.descriptor('home:reef-a:0');
ok(!!desc && desc.reef && desc.recipe === 'reef-home', 'reef descriptor built');
ok(FP.isHomeBuilding(desc), 'placement recognizes reef home');
ok(RI.descriptorAt({ x: desc.x, z: desc.z }) && RI.descriptorAt({ x: desc.x, z: desc.z }).id === desc.id, 'descriptorAt finds home at centre');
ok(RI.descriptorAt({ x: desc.x + 5000, z: desc.z }) === null, 'descriptorAt null far away');

// validator rules
ok(RI.validatePlaced('home', [], { kind: 'planter', x: 0, z: -6.5, ry: 0 }).ok, 'planter at back wall ok');
ok(!RI.validatePlaced('home', [], { kind: 'planter', x: 0, z: 0, ry: 0 }).ok, 'rest centre rejected');
ok(!RI.validatePlaced('home', [], { kind: 'planter', x: 0, z: 6.5, ry: 0 }).ok, 'door corridor rejected');
ok(!RI.validatePlaced('home', [], { kind: 'sofa', x: -4.9, z: 2.2, ry: Math.PI / 2 }).ok, 'plan overlap rejected');
ok(!RI.validatePlaced('home', [], { kind: 'planter', x: 7.5, z: 7.5, ry: 0 }).ok, 'outside shell rejected');
ok(RI.validatePlaced('home', [], { kind: 'rug', x: 0, z: 0, ry: 0 }).ok, 'non-solid rug may sit at centre');

// end-to-end place/pickup through the placement module with a stub inventory + deed proof
const store = new Map();
const storage = { getItem: k => store.get(k) || null, setItem: (k, v) => store.set(k, v) };
const counts = { 'furn-planter': 2, 'furn-sofa': 1 };
const inv = { get: id => counts[id] || 0, take: (id, n) => { if ((counts[id] || 0) < n) return false; counts[id] -= n; return true; }, add: (id, n) => { counts[id] = (counts[id] || 0) + n; return counts[id]; } };
const placement = FP.create({ P, inventory: inv, storage, isOwnedHome: b => b.id === 'home:reef-a:0' });
const placed = placement.place(desc, 'furn-planter', 0, -6.5, 0, 0);
ok(placed.ok, 'place planter in reef home: ' + placed.msg);
ok(counts['furn-planter'] === 1, 'placement consumed one owned piece');
ok(placement.list(desc).length === 1, 'placement listed');
const blocked = placement.place(desc, 'furn-sofa', -4.9, 2.2, 1, 2);
ok(!blocked.ok, 'overlap placement refused: ' + blocked.msg);
ok(counts['furn-sofa'] === 1, 'refused placement kept inventory');
const picked = placement.pickup(desc, placed.placement.id);
ok(picked.ok && counts['furn-planter'] === 2, 'pickup returns the piece');
ok(placement.list(desc).length === 0, 'placement removed after pickup');
ok(RI.setPlacedFurniture('home:reef-a:0', []) === true, 'setPlacedFurniture runs headless');
ok(RI.setPlacedFurniture('home:nope:9', []) === false, 'unknown home refused');

console.log('world-reef-furniture-placement:', pass, 'passed,', fail, 'failed');
process.exit(fail ? 1 : 0);
