/* world-reef-insides.test.cjs — reef home interior furnishing (2026-11-28): plan validity,
 * both-city wiring, exteriors/deed price untouched. Run: node tools/tests/world-reef-insides.test.cjs */
const assert = require('assert'), fs = require('fs'), path = require('path');
const RI = require(path.join(__dirname, '../../public/world-reef-interiors.js'));

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

const REQUIRED = ['bed-pod', 'sofa', 'wardrobe', 'stash', 'holo-shelf', 'hydro-station', 'terminal', 'planter', 'ceiling-light'];

t('home plan is furnished (sleep/seating/storage/work/light) and valid', () => {
  const kinds = RI.plan('home').map(p => p.kind);
  REQUIRED.forEach(k => assert.ok(kinds.includes(k), 'home missing ' + k));
  assert.deepStrictEqual(RI.issues('home'), [], RI.issues('home').join('; '));
});

t('dome plan is furnished and valid', () => {
  const kinds = RI.plan('dome').map(p => p.kind);
  REQUIRED.forEach(k => assert.ok(kinds.includes(k), 'dome missing ' + k));
  assert.ok(kinds.includes('desk'), 'dome missing desk');
  assert.deepStrictEqual(RI.issues('dome'), [], RI.issues('dome').join('; '));
});

t('loop 2 interior finish: gallery frames and richer shell decor, exteriors untouched', () => {
  ['home', 'dome'].forEach((type) => {
    const frames = RI.plan(type).filter(p => p.kind === 'gallery-frame');
    assert.strictEqual(frames.length, 2, type + ' carries two gallery frames');
    assert.ok(frames.every(p => p.y > 1.5), type + ' frames hang at wall height');
    assert.strictEqual(RI.decorPlan(type).length, 386, type + ' decor instances (base + round 3 + loop 2 finish + themed built-ins + E13 octagonal porthole rework r2 + reef detail pass door panels/vents/spokes + interior finish round skirting/rails/backplates/screen + shelf detail niche brackets/items)');
  });
  assert.deepStrictEqual(RI.decorPlan('shop'), [], 'shop shell decor unchanged');
  const src = fs.readFileSync(path.join(__dirname, '../../public/world-reef-interiors.js'), 'utf8');
  assert.ok(src.includes('wall panel seam') && src.includes('ceiling beams') && src.includes('wall sconce'), 'loop 2 decor landings present');
  assert.ok(src.includes('built-in window seats') && src.includes('aquarium divider') && src.includes('ceiling pipe runs') && src.includes('wall niches'), 'themed built-ins present (anchor + built-ins + palette discipline)');
  assert.ok(src.includes('skirting second course') && src.includes('wall panel rail') && src.includes('sconce backplate') && src.includes('wall screen glow'), 'interior finish round present');
});

t('shelf detail pass (2026-12-05): niche items seated on the shelf top; kit shelves dressed', () => {
  ['home', 'dome'].forEach((type) => {
    const T = RI.TYPES[type], dec = RI.decorPlan(type);
    const seated = dec.filter(d => Math.abs(d.y - (T.floorTop + 1.43)) < 1e-9 && Math.abs(Math.hypot(d.x, d.z) - (T.radius - 0.55)) < 0.02);
    assert.strictEqual(seated.length, 16, type + ' two niches × (2 cheeks + 6 base items) seated on the shelf top');
    const cheeks = seated.filter(d => d.sx === 0.08 && d.sy === 0.6);
    assert.strictEqual(cheeks.length, 4, type + ' niche cheeks seated, not floating');
    const items = seated.filter(d => !(d.sx === 0.08 && d.sy === 0.6));
    assert.strictEqual(items.length, 12, type + ' niche books/stacks/jars/crates present');
    items.forEach(d => assert.ok(d.sx <= 0.2 && d.sz <= 0.18, type + ' niche item inside the shelf depth'));
  });
  const src = fs.readFileSync(path.join(__dirname, '../../public/world-reef-interiors.js'), 'utf8');
  assert.ok(src.includes('reef-shelf-items-') && src.includes('r.local ? m.clone().multiply(r.local) : m'), 'kit shelf items ride the furnished scale');
});

t('E13 porthole depth: reveal ring + recessed glow + bolt dots, door arc clear, two mats only', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../public/world-reef-interiors.js'), 'utf8');
  assert.ok(src.includes('porthole reveal ring') && src.includes('porthole bolt dots') && src.includes('porthole glow (recessed)'), 'E13 porthole parts present');
  ['home', 'dome'].forEach((type) => {
    const dec = RI.decorPlan(type);
    assert.ok(dec.every(d => d.mat === 'teal' || d.mat === 'gold'), type + ' decor stays on the two instanced draws');
    // porthole centres: octagonal housing — glow recessed at R-0.42 behind frame R-0.56, clear of the door arc
    const glow = dec.filter(d => d.mat === 'teal' && d.sx === 0.62 && d.sy === 0.62);
    assert.strictEqual(glow.length, 5, type + ' five recessed porthole glows');
    glow.forEach((g) => {
      const th = Math.atan2(g.x, g.z);
      assert.ok(Math.abs(th) >= 0.6 - 0.01, type + ' porthole clear of door arc');
      assert.ok(Math.abs(Math.hypot(g.x, g.z) - (RI.TYPES[type].radius - 0.42)) < 0.02, type + ' glow recessed behind octagonal frame');
    });
    assert.ok(src.includes('porthole frame (octagonal)') && src.includes('porthole bolt dots (proud, 8)'), 'octagonal frame + 8 proud bolts present');
  });
  assert.deepStrictEqual(RI.decorPlan('shop'), [], 'shop exclusion unchanged');
});

t('door-frame conversion keeps the door on the hub side for every bearing', () => {
  [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2].forEach(a => {
    const doorDir = Math.cos(2 * a) >= 0 ? 1 : -1;
    const local = RI.localOf({ kind: 'planter', x: 2.2, z: 5.6, ry: 0 }, doorDir);
    // local z sign must match doorDir (door-frame +z maps onto the local door side)
    assert.strictEqual(Math.sign(local.z), doorDir, 'bearing ' + a);
  });
});

t('world-main dresses both reef cities and places no S/L homes', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../public/world-main.js'), 'utf8');
  assert.ok(src.includes("_dressReefHomes(scene, _sites[0], YAW_A, 'reef-a', _sp"), 'reef-a dressed');
  assert.ok(src.includes("_dressReefHomes(pivB, tA, YAW_B, 'reef-b', tSp"), 'reef-b dressed');
  assert.ok(!src.includes('reef-home-S.glb'), 'S home must stay unplaced');
  assert.ok(!src.includes('reef-home-L.glb'), 'L home must stay unplaced');
});

t('deed price stays the existing 2500 Sparks', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../backend/home-deed-routes.js'), 'utf8');
  assert.ok(src.includes('|| 2500'), 'default deed price unchanged');
});


t('furnished gating: only a furnished deed dresses a home', () => {
  const deeds = { 'home:reef-a:0': { owner: 'u1', furnished: true }, 'home:reef-a:1': { owner: 'u1', furnished: false } };
  assert.strictEqual(RI.deedFurnished(deeds, 'home:reef-a:0'), true);
  assert.strictEqual(RI.deedFurnished(deeds, 'home:reef-a:1'), false, 'owned but unfurnished stays bare');
  assert.strictEqual(RI.deedFurnished(deeds, 'home:reef-a:2'), false, 'unowned lot stays bare');
  assert.strictEqual(RI.deedFurnished(null, 'home:reef-a:0'), false, 'no deed data = bare, never guessed dressed');
  const src = fs.readFileSync(path.join(__dirname, '../../public/world-reef-interiors.js'), 'utf8');
  assert.ok(src.includes('syncFurnished'), 'interiors expose the deed sync hook');
  const main = fs.readFileSync(path.join(__dirname, '../../public/world-main.js'), 'utf8');
  assert.ok(main.includes("homeId: 'home:' + stationId + ':' + (si * 2 + hi)"), 'world-main passes the deed id per home');
});

t('wall colliders ring home/dome and box the shop, door gap open', () => {
  ['home', 'dome'].forEach((type) => {
    const segs = RI.wallSegments(type, 1);
    assert.ok(segs.length >= 20, type + ' ring has segments');
    segs.forEach((sg) => {
      const th = Math.atan2(sg.x, sg.z);
      assert.ok(Math.abs(th) > Math.asin(1.3 / RI.WALLS[type].R), type + ' segment blocks the door gap');
      assert.ok(Math.abs(Math.hypot(sg.x, sg.z) - RI.WALLS[type].R) < 0.01, type + ' segment off the shell radius');
    });
  });
  const shop = RI.wallSegments('shop', 1);
  assert.strictEqual(shop.length, 5, 'shop: 2 sides + back + 2 front segments');
  shop.filter((sg) => sg.z === RI.WALLS.shop.front).forEach((sg) => assert.ok(Math.abs(sg.x) - sg.hx >= 0.69, 'shop door gap stays open'));
  assert.deepStrictEqual(RI.wallSegments('nope', 1), []);
});

t('furnished seat pieces carry seat points and work chairs face their work point', () => {
  assert.deepStrictEqual(RI.SEAT_OFFSETS.sofa, [-0.55, 0.55]);
  assert.deepStrictEqual(RI.SEAT_OFFSETS.bench, [-0.4, 0.4]);
  assert.deepStrictEqual(RI.SEAT_OFFSETS.chair, [0]);
  assert.deepStrictEqual(RI.SEAT_OFFSETS.stool, [0]);
  assert.deepStrictEqual(RI.SEAT_OFFSETS['bed-pod'], [0]);
  ['home', 'dome', 'shop'].forEach((type) => {
    RI.plan(type).filter(p => ['sofa', 'bench', 'chair', 'stool', 'bed-pod'].includes(p.kind)).forEach(p => {
      assert.ok(RI.SEAT_OFFSETS[p.kind], type + ' ' + p.kind + ' registers a furnished seat');
    });
  });
  const facing = (type, workKind) => {
    const chair = RI.plan(type).find(p => p.kind === 'chair');
    const work = RI.plan(type).find(p => p.kind === workKind);
    const dx = work.x - chair.x, dz = work.z - chair.z, d = Math.hypot(dx, dz);
    return (Math.sin(chair.ry) * dx + Math.cos(chair.ry) * dz) / d;
  };
  assert.ok(facing('home', 'terminal') > 0.99, 'home chair faces the terminal');
  assert.ok(facing('dome', 'desk') > 0.99, 'dome chair faces the desk');
  const src = fs.readFileSync(path.join(__dirname, '../../public/world-reef-interiors.js'), 'utf8');
  assert.ok(src.includes('WorldSit') && src.includes('registerSeats'), 'seats register with WorldSit');
  const sit = fs.readFileSync(path.join(__dirname, '../../public/world-sit.js'), 'utf8');
  assert.ok(sit.includes('unregister'), 'WorldSit can unregister seats when a home undresses');
});

t('deed panel shows furnished state, coming-soon while price unset, no invented price', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../public/world-home-deeds.js'), 'utf8');
  assert.ok(src.includes('furnishedPrice = (j.furnishedPrice != null'), 'panel populates furnishedPrice from the API');
  assert.ok(src.includes('Furnished upgrade — coming soon'), 'plain coming-soon line while price is unset');
  assert.ok(src.includes("data-a=\"furnish\""), 'Furnish action exists for when a price is set');
  assert.ok(src.includes("if (furnishedPrice == null)"), 'furnish() refuses to post a charge with no price');
  assert.ok(src.includes('syncFurnished(deeds)'), 'refresh syncs deed state into the world');
  assert.ok(!/furnishedPrice\s*=\s*\d/.test(src), 'no invented furnished price literal in the client');
  const be = fs.readFileSync(path.join(__dirname, '../../backend/home-deed-routes.js'), 'utf8');
  assert.ok(be.includes('const furnishedPrice = _fp > 0 ? _fp : null'), 'server price slot still defaults to null');
});

t('reef-dark-lift: near-black kit masses lifted on cloned materials, shared kit untouched', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../public/world-reef-interiors.js'), 'utf8');
  assert.ok(src.includes('reef-dark-lift') && src.includes('mat.clone()'), 'dark lift clones before mutating');
  assert.ok(src.includes('reefLiftMat(o.material)'), 'template routes kit materials through the lift');
  assert.ok(src.includes('reef-vert-lift') && src.includes('reefLiftGeo(g)'), 'near-black baked vertex colours lifted on the cloned geometry');
  assert.ok(!src.includes('parts.push({ geo: g, mat: o.material })'), 'no raw shared material reaches reef instancing');
});

t('bounded kit dims: absurd/coercive kit meta reads as the DIMS fallback, valid meta wins', () => {
  const dims = RI.DIMS.sofa;
  globalThis.SHADDAI_FURNITURE = { meta: () => ({ footprint_m: [500, 1], height_m: 1e308 }) };
  try {
    assert.deepStrictEqual(RI.kitDims('sofa'), { fp: [dims[0], dims[1]], h: dims[2] }, 'absurd meta falls back to DIMS');
    globalThis.SHADDAI_FURNITURE = { meta: () => ({ footprint_m: ['2.2', '0.9'], height_m: '0.8' }) };
    assert.deepStrictEqual(RI.kitDims('sofa'), { fp: [dims[0], dims[1]], h: dims[2] }, 'coercive meta falls back to DIMS');
    globalThis.SHADDAI_FURNITURE = { meta: k => (k === 'sofa' ? { footprint_m: [2.4, 1.0], height_m: 0.85 } : null) };
    assert.deepStrictEqual(RI.kitDims('sofa'), { fp: [2.4, 1.0], h: 0.85 }, 'valid kit meta wins');
    assert.strictEqual(RI.kitDims('constructor'), null, 'unknown kind reads null, never a prototype member');
  } finally { delete globalThis.SHADDAI_FURNITURE; }
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
