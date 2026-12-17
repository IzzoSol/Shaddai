/* world-realm-dress windows/style: realm kit buildings carry windows on every face and the
 * desert/snow/void style identities from Israel's references; glow follows the day clock. */
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const src = fs.readFileSync(require('path').join(__dirname, '../../public/world-realm-dress.js'), 'utf8');
const sandbox = { console };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const D = sandbox.WorldRealmDress;
assert.ok(D && D.realmWindowPlan && D.realmStyle && D.realmWindowGlow, 'dress exports window helpers');

let passed = 0;
function ok(name, fn) { fn(); passed++; console.log('  ok   ' + name); }

ok('desert style: sand trim, warm windows, dust skirt (Desert Terminal reference)', () => {
  const p = D.realmWindowPlan(10, 6, 8, 'desert');
  assert.strictEqual(p.style.key, 'desert');
  assert.strictEqual(p.style.win, 0xffc46b);
  assert.ok(p.trim.some(b => b.s[1] > 0.5 && b.c[1] < 1), 'dust skirt present');
});
ok('snow style: white roof cap, warm windows (snow outpost reference)', () => {
  const p = D.realmWindowPlan(10, 6, 8, 'arctic');
  assert.strictEqual(p.style.key, 'snow');
  assert.ok(p.trim.some(b => b.hex === 0xf4f8fb && b.c[1] > 6), 'snow roof cap present');
});
ok('void style: violet windows, dark trim (purple vortex reference)', () => {
  const p = D.realmWindowPlan(10, 6, 8, 'void');
  assert.strictEqual(p.style.key, 'void');
  assert.strictEqual(p.style.win, 0xc9a0ff);   // Loop 11: brighter violet glass, value-separated from the deep frame
  assert.ok(p.windows.every(b => b.hex === 0xc9a0ff));
});
ok('windows sit on all four faces inside the measured bounds', () => {
  const p = D.realmWindowPlan(10, 6, 8, 'forest');
  const front = p.windows.filter(b => b.c[2] > 4).length;
  const back = p.windows.filter(b => b.c[2] < -4).length;
  const sides = p.windows.filter(b => Math.abs(b.c[0]) > 5).length;
  assert.ok(front >= 6 && back >= 6 && sides >= 8, JSON.stringify({ front, back, sides }));
  for (const b of p.windows.concat(p.trim)) {
    assert.ok(Math.abs(b.c[0]) <= 5.3 && Math.abs(b.c[2]) <= 4.3 && b.c[1] >= 0 && b.c[1] <= 6.4, 'box outside bounds ' + JSON.stringify(b));
  }
});
ok('measured profile seats windows on the real surface, not the bounds', () => {
  const dome = [{ f: 0, hx: 5, hz: 4 }, { f: 0.5, hx: 3, hz: 2.4 }, { f: 1, hx: 0.4, hz: 0.4 }];
  const p = D.realmWindowPlan(10, 6, 8, 'desert', dome);
  const mid = p.windows.filter(b => Math.abs(b.c[1] - 3.6) < 0.01 && b.c[2] > 0);
  assert.ok(mid.length >= 3 && mid.every(b => b.c[2] <= 2.4 + 0.2), 'front windows hug dome profile: ' + JSON.stringify(mid.map(b => b.c[2])));
  assert.ok(!p.trim.some(b => b.c[1] > 6 && b.s[0] > 3), 'no floating roof slab on a mast-thin top');
});
ok('window glow follows the day clock', () => {
  assert.ok(D.realmWindowGlow({ night: 0, golden: 0 }).scalar < D.realmWindowGlow({ night: 1, golden: 0 }).scalar);
  assert.strictEqual(D.realmWindowGlow(null).glow, 0);
});
ok('detail pass 2: every window is framed (head + jambs + sill) in a contrast frame colour', () => {
  for (const realm of ['desert', 'void', 'arctic']) {
    const p = D.realmWindowPlan(10, 6, 8, realm);
    const framed = p.trim.filter(b => b.hex === p.style.frame).length;
    assert.ok(framed >= p.windows.length * 3, realm + ' frame boxes=' + framed + ' windows=' + p.windows.length);
    assert.ok(p.style.frame !== p.style.win && p.style.frame !== p.style.roof, realm + ' frame colour must contrast');
  }
  assert.strictEqual(D.realmStyle('void').frame, 0x7458cc);   // Loop 11: deep violet frame (Loop 2's bright violet sat at the glass value, frame/win 1.07)
  assert.strictEqual(D.realmStyle('desert').frame, 0x8a6a3e);
});
ok('Loop 2: void trim contrast/depth — gold trim, deep reveals, mullions + accent inlays, caps held', () => {
  const vs = D.realmStyle('void');
  assert.strictEqual(vs.trim, 0xd8a83c, 'void trim must be celestial gold, not near-black');
  assert.ok(vs.depth > D.realmStyle('desert').depth, 'void reveals deepest');
  for (const realm of ['desert', 'void', 'arctic', 'forest']) {
    const p = D.realmWindowPlan(10, 6, 8, realm);
    assert.ok(p.windows.length + p.trim.length <= 200, realm + ' over 200-box cap: ' + (p.windows.length + p.trim.length));
    const panes = p.windows.filter(b => b.c[1] > 1.5).length;   // Loop 4: door lanterns ride the glow mesh too; pane counts exclude them
    const accents = p.trim.filter(b => b.hex === p.style.accent).length;
    assert.ok(accents >= panes, realm + ' accent inlays thin: ' + accents);
    const mullions = p.trim.filter(b => b.hex === p.style.frame && Math.abs(b.s[0] - 0.08) < 0.01 || (b.hex === p.style.frame && Math.abs(b.s[2] - 0.08) < 0.01)).length;
    assert.ok(mullions >= panes, realm + ' mullions thin: ' + mullions);
  }
  const desert = D.realmWindowPlan(10, 6, 8, 'desert');
  assert.strictEqual(desert.trim.filter(b => b.hex === 0x6b4a2e).length, 10, 'desert viga ends');
  assert.ok(desert.windows.some(b => b.hex === 0xffc46b && b.c[1] < 1.3), 'desert door lanterns in glow mesh (Loop 4; Loop 6: band follows the taller aligned door)');
  const voidP = D.realmWindowPlan(10, 6, 8, 'void');
  const pulls = voidP.trim.filter(b => b.hex === 0xffd27a && b.c[1] < 1 && b.s[1] > 0.1 && b.s[1] < 0.5);   // Loop 5: pull length follows the character-scale door (dh*0.3)
  assert.ok(pulls.length >= 2, 'void door pulls in accent gold: ' + pulls.length);
});
ok('detail pass 2: silhouette finish — corner pilasters on boxy profiles, springing ring on domes', () => {
  const boxy = D.realmWindowPlan(10, 6, 8, 'void');
  const pilasters = boxy.trim.filter(b => b.s[1] > 4 && Math.abs(b.c[0]) > 4.5 && Math.abs(b.c[2]) > 3.5);
  assert.strictEqual(pilasters.length, 4, 'pilasters=' + pilasters.length);
  const dome = [{ f: 0, hx: 5, hz: 4 }, { f: 0.5, hx: 3, hz: 2.4 }, { f: 1, hx: 0.4, hz: 0.4 }];
  const domed = D.realmWindowPlan(10, 6, 8, 'desert', dome);
  const ring = domed.trim.filter(b => Math.abs(b.c[1] - 1.8) < 0.01 && b.hex === domed.style.frame);
  assert.ok(ring.length >= 4, 'springing ring boxes=' + ring.length);
  assert.ok(!domed.trim.some(b => b.s[1] > 4 && Math.abs(b.c[0]) > 4.5), 'no floating pilasters on a dome');
});
ok('inside pass: window/door frames reveal inward through the wall plane (hollow kit shells)', () => {
  const p = D.realmWindowPlan(10, 6, 8, 'desert');
  const frontFrames = p.trim.filter(b => b.hex === p.style.frame && b.c[2] > 3.5 && b.s[1] < 1.2 && b.s[2] >= 0.2);   // depth-bearing frames; door pulls stay exterior by design
  assert.ok(frontFrames.length >= 12, 'front frame boxes=' + frontFrames.length);
  assert.ok(frontFrames.every(b => b.c[2] - b.s[2] / 2 < 4), 'front frames must extend inward of the wall plane (hz=4)');
  const doorJambs = p.trim.filter(b => b.hex === p.style.frame && b.s[1] > 1 && b.c[2] > 3.5);
  assert.ok(doorJambs.length >= 2 && doorJambs.every(b => b.c[2] - b.s[2] / 2 < 4), 'door jambs must reveal inward');
});
ok('Loop 3: snow density — slate contrast frames, head snow caps, lanterns, drift skirt, caps held', () => {
  const p = D.realmWindowPlan(10, 6, 8, 'arctic');
  assert.strictEqual(p.style.frame, 0x3e5f75, 'snow frame must be deep slate, not pale-on-pale');
  assert.strictEqual(p.style.trim, 0x7fa8c0);
  const caps = p.trim.filter(b => b.hex === p.style.roof && b.c[1] > 1.5 && b.c[1] < 5 && b.s[1] < 0.1);
  assert.strictEqual(caps.length, p.windows.filter(b => b.c[1] > 1.5).length, 'snow cap per window head: ' + caps.length);
  assert.strictEqual(p.windows.filter(b => b.hex === p.style.accent && b.c[1] < 1.3 && b.s[1] > 0.2).length, 2, 'snow door lanterns in amber accent, glow mesh (Loop 4; Loop 6 band)');
  assert.ok(p.trim.some(b => b.hex === p.style.roof && b.c[1] < 0.5 && b.s[1] > 0.3), 'snowdrift skirt');
  assert.ok(p.windows.length + p.trim.length >= 185 && p.windows.length + p.trim.length <= 200, 'snow density ' + (p.windows.length + p.trim.length));
});
ok('Loop 3: forest identity — bark frames, timber corbels, lanterns, planters, moss skirt', () => {
  const p = D.realmWindowPlan(10, 6, 8, 'forest');
  assert.strictEqual(p.style.key, 'forest');
  assert.strictEqual(p.style.frame, 0x8f6238);   // Loop 5: warm timber bark (was 0x5a3d24, value-matched to the kit masses)
  assert.strictEqual(p.trim.filter(b => b.hex === 0x74502e).length, 10, 'forest corbel ends');
  assert.strictEqual(p.windows.filter(b => b.hex === p.style.win && b.c[1] < 1.2).length, 2, 'forest door lanterns in glow mesh (Loop 4)');
  assert.strictEqual(p.trim.filter(b => b.hex === p.style.win).length, 0, 'no lamp bodies left in dark trim');
  assert.strictEqual(p.trim.filter(b => b.hex === p.style.trim && b.c[2] > 4 && b.c[1] > 1 && b.c[1] < 1.8 && b.s[0] > 1 && b.s[2] < 0.2).length, 3, 'front moss planters');   // depth bound excludes the door transom (Loop 6: wider transom entered the width band)
  assert.ok(p.trim.some(b => b.hex === p.style.trim && b.c[1] < 0.5 && b.s[1] > 0.3), 'moss base skirt');
  assert.ok(p.windows.length + p.trim.length >= 185 && p.windows.length + p.trim.length <= 200, 'forest density ' + (p.windows.length + p.trim.length));
});
ok('Loop 3: forge density — ember-copper trim, lanterns, ember strip, vents, buttress feet', () => {
  const p = D.realmWindowPlan(10, 6, 8, 'volcano');
  assert.strictEqual(p.style.key, 'forge');
  assert.strictEqual(p.style.trim, 0xe09a4e, 'forge trim must be ember copper, not near-black');
  assert.strictEqual(p.windows.filter(b => b.hex === p.style.win && b.c[1] < 1.2).length, 2, 'forge door lanterns in glow mesh (Loop 4)');
  assert.strictEqual(p.trim.filter(b => b.hex === p.style.accent && b.c[1] > 5 && b.c[1] < 5.6 && b.s[1] < 0.1).length, 4, 'ember parapet strip');
  assert.strictEqual(p.trim.filter(b => b.hex === p.style.accent && b.c[1] > 6).length, 4, 'vent ember caps');
  assert.strictEqual(p.trim.filter(b => b.hex === p.style.frame && b.c[1] < 0.5 && Math.abs(b.c[0]) > 4.5).length, 4, 'buttress feet');
  assert.ok(p.windows.length + p.trim.length >= 185 && p.windows.length + p.trim.length <= 200, 'forge density ' + (p.windows.length + p.trim.length));
});
ok('Loop 3: interior-facing finish — frame/sill/pilaster/parapet backs protrude past the wall plane', () => {
  for (const realm of ['desert', 'void', 'arctic', 'forest', 'volcano']) {
    const p = D.realmWindowPlan(10, 6, 8, realm);
    const frames = p.trim.filter(b => b.hex === p.style.frame && b.c[2] > 3.5 && b.s[1] < 1.2 && b.s[2] >= 0.3);
    assert.ok(frames.length >= 12 && frames.every(b => b.c[2] - b.s[2] / 2 < 3.9), realm + ' frame backs must protrude >=0.1 inward');
    const sills = p.trim.filter(b => b.hex === p.style.frame && b.c[2] > 3.5 && b.s[0] > 1 && b.s[1] < 0.2 && b.c[1] < 5);
    assert.ok(sills.length >= 6 && sills.every(b => b.c[2] - b.s[2] / 2 < 3.88), realm + ' sill interior ledges');
    const pilasters = p.trim.filter(b => b.s[1] > 4 && Math.abs(b.c[0]) > 4.5);
    assert.ok(pilasters.length === 4 && pilasters.every(b => Math.abs(b.c[0]) - b.s[0] / 2 < 4.95), realm + ' pilaster interior posts');
    const parapet = p.trim.filter(b => b.hex === p.style.trim && b.c[1] > 5.5 && b.c[2] > 3.5);
    assert.ok(parapet.length >= 1 && parapet.every(b => b.c[2] - b.s[2] / 2 < 3.97), realm + ' parapet interior reveal');
    const glass = p.windows.filter(b => b.c[2] > 3.5 && b.c[1] > 1.5);   // panes only; Loop 4 lanterns sit proud at the door by design
    assert.ok(glass.every(b => b.s[2] >= 0.12 && b.c[2] + b.s[2] / 2 > 4.05 && b.c[2] - b.s[2] / 2 > 3.9), realm + ' glass seated in the outer reveal: clears kit protrusions outside, recessed from the interior frame back');
  }
});
ok('Loop 3: domed glass clears the centre surface (steep-dome panes not buried in the kit mesh)', () => {
  const dome = [{ f: 0, hx: 5, hz: 4 }, { f: 0.5, hx: 3, hz: 2.4 }, { f: 1, hx: 0.4, hz: 0.4 }];
  const p = D.realmWindowPlan(10, 6, 8, 'volcano', dome);
  const mid = p.windows.filter(b => Math.abs(b.c[1] - 3.6) < 0.01 && b.c[2] > 0 && b.s[0] > 0.3);
  assert.ok(mid.length >= 3 && mid.every(b => b.c[2] + b.s[2] / 2 > 2.0), 'glass front must clear hz=2.0 at rf 0.6: ' + JSON.stringify(mid.map(b => +(b.c[2] + b.s[2] / 2).toFixed(3))));
});
ok('Loop 3: 200-box cap held across realms and profiles', () => {
  const dome = [{ f: 0, hx: 5, hz: 4 }, { f: 0.5, hx: 3, hz: 2.4 }, { f: 1, hx: 0.4, hz: 0.4 }];
  for (const realm of ['desert', 'arctic', 'void', 'forest', 'volcano', 'ocean']) {
    for (const p of [D.realmWindowPlan(10, 6, 8, realm), D.realmWindowPlan(10, 6, 8, realm, dome), D.realmWindowPlan(4, 2, 3, realm)]) {
      assert.ok(p.windows.length + p.trim.length <= 200, realm + ' over cap: ' + (p.windows.length + p.trim.length));
    }
  }
});
ok('Loop 4: night lift rides the shared lamp curve — window scalar unchanged, trim lifts with glow', () => {
  const day = D.realmWindowGlow({ night: 0, golden: 0 });
  const dusk = D.realmWindowGlow({ night: 0.2, golden: 1 });
  const night = D.realmWindowGlow({ night: 1, golden: 0 });
  assert.strictEqual(day.scalar, 0.55); assert.strictEqual(night.scalar, 0.55 + 0.85 * 1.4, 'window scalar must stay on the shared curve');
  assert.strictEqual(day.trimScalar, 1, 'day trim unlifted');
  assert.ok(dusk.trimScalar > 1.5 && night.trimScalar > 1.7, 'trim lift dusk/night: ' + dusk.trimScalar + '/' + night.trimScalar);
  assert.strictEqual(D.realmWindowGlow(null).trimScalar, 1);
});
ok('Loop 4: door lanterns glow at night — lamp bodies in the basic glow mesh, hoods stay trim, zero-net', () => {
  for (const realm of ['desert', 'arctic', 'forest', 'volcano']) {
    const p = D.realmWindowPlan(10, 6, 8, realm);
    const lamps = p.windows.filter(b => b.c[1] < 1.2 && b.s[1] > 0.2);
    assert.strictEqual(lamps.length, 2, realm + ' glow-mesh lanterns: ' + lamps.length);
    assert.ok(lamps.every(b => b.s[2] >= 0.12), realm + ' lantern bodies deep enough to read');
    const hoods = p.trim.filter(b => b.hex === p.style.frame && b.c[1] > 0.5 && b.c[1] < 1.4 && Math.abs(b.c[0]) < 1);   // Loop 5: hoods ride the taller character-scale door
    assert.ok(hoods.length >= 2, realm + ' lantern hoods stay in trim: ' + hoods.length);
  }
  const snow = D.realmWindowPlan(10, 6, 8, 'arctic');
  assert.strictEqual(snow.windows.length + snow.trim.length, 195, 'snow total zero-net after lantern move');
  const caps = snow.trim.filter(b => b.hex === snow.style.roof && b.c[1] > 1.5 && b.c[1] < 5 && b.s[1] < 0.1);
  assert.ok(caps.every(b => b.s[1] >= 0.06), 'snow caps thickened for night read: ' + caps[0].s[1]);
});
ok('Loop 4: domed proud-glass reseat — glass back clears centre surface, shallow recess vs frame front', () => {
  const dome = [{ f: 0, hx: 5, hz: 4 }, { f: 0.5, hx: 3, hz: 2.4 }, { f: 1, hx: 0.4, hz: 0.4 }];
  const p = D.realmWindowPlan(10, 6, 8, 'volcano', dome);
  const t = 0.16;
  const fronts = p.windows.filter(b => b.c[2] > 0 && b.s[0] > b.s[2] && b.c[1] > 1.5);
  assert.ok(fronts.length >= 6, 'front panes: ' + fronts.length);
  for (const g of fronts) {
    const head = p.trim.find(b => b.hex === p.style.frame && Math.abs(b.c[0] - g.c[0]) < 0.01 && b.c[1] > g.c[1] && b.s[0] > g.s[0] && b.c[2] > 0);
    assert.ok(head, 'head bar for pane x=' + g.c[0]);
    const recess = (head.c[2] + head.s[2] / 2) - (g.c[2] + g.s[2] / 2);
    assert.ok(recess >= 0 && recess <= 0.5 * t + 0.01, 'shallow recess x=' + g.c[0] + ' recess=' + recess.toFixed(3));
  }
  const centre = fronts.find(b => Math.abs(b.c[0]) < 0.01 && Math.abs(b.c[1] - 3.6) < 0.01);
  assert.ok(centre && centre.c[2] - centre.s[2] / 2 >= 2.0 + 0.5 * t - 0.01, 'centre glass back clears hz=2.0 surface by >=0.5t: ' + (centre && (centre.c[2] - centre.s[2] / 2).toFixed(3)));
  const side = p.windows.filter(b => b.c[0] > 0 && b.s[2] > b.s[0] && b.c[1] > 1.5);
  assert.ok(side.length >= 4 && side.every(b => b.c[0] - b.s[0] / 2 > 1.2), 'side glass backs clear the dome surface');
});
ok('Loop 4: profile repair — hz=0 slices no longer pull the front surface to zero', () => {
  // fake part: vertices only near y=0 and y=h (slice at f=0.2 has no vertices and
  // the lone triangle sits at x=10 so the x=0 front raycast misses) — pre-fix the
  // f=0.2 sample measured hz=0 while hx>0.
  const verts = [[10, 0, 4], [10, 0, -4], [10, 6, 4], [10, 6, -4], [-10, 0, 4], [-10, 6, -4]];
  const pos = { count: verts.length, getX: i => verts[i][0], getY: i => verts[i][1], getZ: i => verts[i][2] };
  const prof = D.measureDressProfile([{ geo: { attributes: { position: pos }, index: null } }], 6);
  assert.ok(prof && prof.every(s => s.hz > 0), 'every slice hz>0: ' + JSON.stringify(prof && prof.map(s => s.hz)));
});
ok('Loop 4: lanterns seat above the base-skirt top on the door wall line (not buried, not orphaned)', () => {
  const prof = [{ f: 0, hx: 5, hz: 6 }, { f: 0.1, hx: 5, hz: 6 }, { f: 0.5, hx: 5, hz: 3 }, { f: 1, hx: 5, hz: 3 }];
  for (const realm of ['desert', 'arctic', 'forest']) {
    const p = D.realmWindowPlan(10, 6, 12, realm, prof);
    const lamps = p.windows.filter(b => b.c[1] < 1.2 && b.s[1] > 0.2);
    assert.strictEqual(lamps.length, 2, realm + ' lamps');
    const skTop = realm === 'desert' ? 6 * 0.108 : 6 * 0.088;
    assert.ok(lamps.every(b => b.c[1] - b.s[1] / 2 >= skTop - 0.01), realm + ' lamp bottoms clear skirt top ' + skTop.toFixed(3) + ': ' + lamps.map(b => (b.c[1] - b.s[1] / 2).toFixed(2)).join(','));
    assert.ok(lamps.every(b => b.c[2] < 6.5), realm + ' lamps stay on the door wall line, not pushed to the skirt front');
  }
});
ok('Loop 5: forest trim contrast — bark/moss value-separated, hues preserved, shared curve untouched', () => {
  const lum = h => { const c = [(h >> 16) & 255, (h >> 8) & 255, h & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const fs5 = D.realmStyle('forest');
  assert.strictEqual(fs5.frame, 0x8f6238); assert.strictEqual(fs5.trim, 0x6fae72); assert.strictEqual(fs5.accent, 0x3ecf8e, 'emerald accent unchanged');
  assert.ok(lum(fs5.frame) > 2.4 * lum(0x5a3d24), 'bark luminance up: ' + lum(fs5.frame).toFixed(3) + ' vs old ' + lum(0x5a3d24).toFixed(3));
  assert.ok(lum(fs5.trim) > 2 * lum(0x4f7a52), 'moss luminance up: ' + lum(fs5.trim).toFixed(3));
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  assert.ok(ratio(fs5.frame, fs5.roof) > 1.8, 'bark vs dark roof green separated: ' + ratio(fs5.frame, fs5.roof).toFixed(2) + ' (old ~1.0)');
  assert.ok(ratio(fs5.trim, fs5.roof) > 3.5, 'moss vs roof separated: ' + ratio(fs5.trim, fs5.roof).toFixed(2));
  const rgb = h => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
  const fr = rgb(fs5.frame), tr = rgb(fs5.trim);
  assert.ok(fr[0] > fr[1] && fr[1] > fr[2], 'bark hue family kept (warm brown R>G>B)');
  assert.ok(tr[1] > tr[0] && tr[1] > tr[2], 'moss hue family kept (green dominant)');
  // night read rides the SAME shared lamp curve — no forest-only scalar
  assert.strictEqual(D.realmWindowGlow({ night: 1, golden: 0 }).trimScalar, 1 + 0.85 * 0.9);
  assert.strictEqual(D.realmWindowGlow({ night: 0, golden: 0 }).trimScalar, 1, 'day read comes from palette value, not a day scalar');
  const p = D.realmWindowPlan(10, 6, 8, 'forest');
  assert.ok(p.trim.filter(b => b.hex === 0x74502e).length === 10, 'corbels in darker bark variant');
  assert.ok(p.windows.length + p.trim.length === 188, 'forest total zero-net after palette pass');
});
ok('Loop 5: dress door at character scale — height/width clear a 1.8 m character, clear of the window row', () => {
  for (const [w, h, d] of [[17.2, 12.1, 15], [16.6, 11.3, 14.7], [18.6, 12.9, 14.7], [10, 6, 8]]) {
    const p = D.realmWindowPlan(w, h, d, 'forest');
    const jambs = p.trim.filter(b => b.hex === p.style.frame && Math.abs(b.c[0]) > 0.2 && Math.abs(b.c[0]) < 1.6 && b.c[2] > d / 2 - 1 && b.s[1] > h * 0.15);
    assert.strictEqual(jambs.length, 2, 'door jambs h=' + h + ': ' + jambs.length);
    const dh = jambs[0].s[1];
    // Loop 6: boxy plans align to the measured kit recess (dh = min(0.26h, 3.0,
    // sill-clearance cap)); clearance itself is asserted against the sill below
    assert.ok(dh <= Math.min(h * 0.26, 3.0) + 0.01 && dh >= Math.min(h * 0.26, 3.0) - 0.35, 'dh=' + dh.toFixed(2) + ' h=' + h);
    if (h > 10) assert.ok(dh >= 2.3, 'real-kit door clears 1.8 m character in model units: ' + dh.toFixed(2));
    const opening = Math.abs(jambs[0].c[0]) * 2;
    assert.ok(opening >= dh * 0.45 && opening <= 3.0, 'opening follows height, inside the 3.00 kit recess: ' + opening.toFixed(2) + ' vs dh ' + dh.toFixed(2));
    const lintel = p.trim.find(b => b.hex === p.style.frame && Math.abs(b.c[0]) < 0.01 && b.c[1] > dh && b.c[1] < dh + 0.35 && b.s[0] > opening * 0.7 && b.s[0] < opening + 0.4 && b.s[1] > 0.1 && b.c[2] > d / 2 - 1);   // lintel spans the opening just above dh; bounds exclude sills/mullions (Loop 6)
    assert.ok(lintel, 'lintel above door h=' + h);
    const doorTop = lintel.c[1] + lintel.s[1] / 2;
    const lowerSill = Math.min(...p.trim.filter(b => b.hex === p.style.frame && b.c[2] > d / 2 - 1 && b.s[0] > 1 && b.s[1] < lintel.s[1] && b.c[1] > dh).map(b => b.c[1]));   // sills are thinner than the lintel (0.5t vs 0.8t); Loop 6 wider lintel entered the old s[1]<0.2 band
    assert.ok(doorTop < lowerSill, 'door top ' + doorTop.toFixed(2) + ' clears lower sill ' + lowerSill.toFixed(2) + ' h=' + h);
    const lamps = p.windows.filter(b => b.s[1] > 0.2 && b.c[1] < dh);
    assert.strictEqual(lamps.length, 2, 'door lanterns h=' + h);
    assert.ok(lamps.every(b => b.c[1] > dh * 0.6), 'lanterns at door height, not ankle height: ' + lamps.map(b => b.c[1].toFixed(2)).join(','));
  }
  // placement-scale proof: town scales 0.76-1.27x keep the physical door above
  // character height at every placement (Loop 6 gateway scale: 2.28-3.81 m)
  assert.ok(3.0 * 0.76 >= 1.8 && 3.0 * 1.27 <= 3.85, 'physical door band across town placements');
  // Loop 6 recess alignment vs measured kit openings (2026-12-01 raycast):
  // boxy b1 kits opening 3.00 wide (half 1.50), top ~3.3; dress jambs must sit
  // inside the recess edges and the lintel below the opening top.
  for (const [w, h, d] of [[17.2, 12.1, 15], [16.6, 11.3, 14.7], [18.6, 12.9, 14.7]]) {
    const p = D.realmWindowPlan(w, h, d, 'forest');
    const jambs = p.trim.filter(b => b.hex === p.style.frame && Math.abs(b.c[0]) > 0.2 && Math.abs(b.c[0]) < 1.6 && b.c[2] > d / 2 - 1 && b.s[1] > h * 0.15);
    const half = Math.abs(jambs[0].c[0]);
    assert.ok(half >= 1.2 && half + jambs[0].s[0] / 2 <= 1.55, 'jambs aligned inside 1.50 recess half-width: half=' + half.toFixed(2));
    // height aligns toward the 3.3 opening top but stays sill-clearance-capped:
    // on the shorter kits the dress window sill sits below 3.3, so full height
    // alignment would collide with the window row (stated remainder, Loop 6)
    assert.ok(jambs[0].s[1] >= 2.75 && jambs[0].s[1] <= 3.3, 'door height aligned toward 3.3 opening top: ' + jambs[0].s[1].toFixed(2));
  }
  const snow = D.realmWindowPlan(10, 6, 8, 'arctic');
  assert.strictEqual(snow.windows.length + snow.trim.length, 195, 'door resize zero-net (snow)');
  const forest = D.realmWindowPlan(10, 6, 8, 'forest');
  assert.strictEqual(forest.windows.length + forest.trim.length, 188, 'door resize zero-net (forest)');
});
ok('Loop 7: ocean/default recess alignment — jambs inside measured 3.00 opening, lintel sill-clear, zero-net', () => {
  // Measured 2026-12-01 by the Loop 6 raycast (Loop 6 kits as controls, all
  // reproduced): ocean/grid/suburb b1 opening 3.00 wide (half 1.50), top 3.30.
  // Grid/suburb realms map to the default style. Dims are the measured b1 bounds.
  for (const [w, h, d, realm] of [[19.42, 13.38, 13.11, 'ocean'], [16.4, 15.63, 18.6, 'grid'], [21, 11.48, 17.5, 'suburb']]) {
    const p = D.realmWindowPlan(w, h, d, realm);
    const jambs = p.trim.filter(b => b.hex === p.style.frame && Math.abs(b.c[0]) > 0.2 && Math.abs(b.c[0]) < 1.6 && b.c[2] > d / 2 - 1 && b.s[1] > h * 0.15);
    assert.strictEqual(jambs.length, 2, realm + ' door jambs: ' + jambs.length);
    const dh = jambs[0].s[1], half = Math.abs(jambs[0].c[0]);
    assert.ok(half >= 1.15 && half + jambs[0].s[0] / 2 <= 1.55, realm + ' jambs inside 1.50 recess half-width: half=' + half.toFixed(2));
    assert.ok(dh >= 2.7 && dh <= 3.3, realm + ' door height toward 3.3 opening top, sill-capped: ' + dh.toFixed(2));
    const opening = half * 2;
    const lintel = p.trim.find(b => b.hex === p.style.frame && Math.abs(b.c[0]) < 0.01 && b.c[1] > dh && b.c[1] < dh + 0.35 && b.s[0] > opening * 0.7 && b.s[0] < opening + 0.4 && b.s[1] > 0.1 && b.c[2] > d / 2 - 1);
    assert.ok(lintel, realm + ' lintel above door');
    const doorTop = lintel.c[1] + lintel.s[1] / 2;
    const lowerSill = Math.min(...p.trim.filter(b => b.hex === p.style.frame && b.c[2] > d / 2 - 1 && b.s[0] > 1 && b.s[1] < lintel.s[1] && b.c[1] > dh).map(b => b.c[1]));
    assert.ok(doorTop < lowerSill, realm + ' door top ' + doorTop.toFixed(2) + ' clears lower sill ' + lowerSill.toFixed(2));
  }
  const ocean = D.realmWindowPlan(10, 6, 8, 'ocean');
  assert.strictEqual(ocean.windows.length + ocean.trim.length, 173, 'ocean total after Loop 10 lantern parity (+4, inside cap)');
  const grid = D.realmWindowPlan(10, 6, 8, 'grid');
  assert.strictEqual(grid.windows.length + grid.trim.length, 173, 'default total after Loop 9 lantern parity (+4, inside cap)');
});
ok('Loop 8: domed exact-stack cap — void door rises to the 0.26h cap with transom clear of the accent stack, zero-net', () => {
  // Measured 2026-12-01 on the real void b1 harness plan: domed profile, lower
  // row at 0.38h, centre accent-inlay bottom 3.387, formula cap held dh at
  // 2.769. The exact-stack cap relaxes only domed plans with proven headroom.
  const prof = [{ f: 0, hx: 7, hz: 4.9 }, { f: 0.35, hx: 7, hz: 7.3 }, { f: 0.4, hx: 7, hz: 4.9 }, { f: 0.6, hx: 7.2, hz: 5.1 }, { f: 0.9, hx: 3.85, hz: 0.85 }, { f: 1, hx: 3.85, hz: 2.05 }];
  const p = D.realmWindowPlan(14.4, 11.08, 14.6, 'void', prof);
  const t = Math.max(Math.min(14.4, 14.6) * 0.02, 0.02);
  const jambs = p.trim.filter(b => b.hex === p.style.frame && Math.abs(b.c[0]) > 0.2 && Math.abs(b.c[0]) < 1.6 && b.c[2] > 0 && b.s[1] > 11.08 * 0.15);
  assert.strictEqual(jambs.length, 2, 'void domed door jambs: ' + jambs.length);
  const dh = jambs[0].s[1], dw = Math.abs(jambs[0].c[0]);
  assert.ok(Math.abs(dh - 11.08 * 0.26) < 0.01, 'void dh rises to the 0.26h cap: ' + dh.toFixed(3));
  const transom = p.trim.find(b => Math.abs(b.c[0]) < 0.01 && b.c[1] > dh && Math.abs(b.s[0] - dw * 1.8) < 0.05 && b.c[2] > 0);
  assert.ok(transom, 'void transom above door');
  const pane = p.windows.filter(b => Math.abs(b.c[0]) < 0.01 && b.c[2] > 0 && b.s[0] > 0.3 && b.s[0] > b.s[2]).sort((a, b) => a.c[1] - b.c[1])[0];
  const accent = p.trim.find(b => b.hex === p.style.accent && Math.abs(b.c[0] - pane.c[0]) < 0.01 && b.c[1] < pane.c[1] && b.c[1] > pane.c[1] - 1.4 && b.c[2] > 0 && Math.abs(b.s[1] - t * 0.28) < 0.05);
  assert.ok(accent, 'void centre accent inlay');
  const gap = (accent.c[1] - accent.s[1] / 2) - (transom.c[1] + transom.s[1] / 2);
  assert.ok(gap >= 0.04, 'transom top clears accent-inlay bottom: gap=' + gap.toFixed(3));
  assert.strictEqual(p.windows.length + p.trim.length, 169, 'void domed total after Loop 11 lantern parity (165+4, inside cap)');
  // boxy suburb keeps the formula cap: its accent stack (bottom 2.994) proves
  // no headroom, so the Loop 8 remainder stays spec'd, not landed
  const sub = D.realmWindowPlan(21, 11.48, 17.5, 'suburb');
  const sj = sub.trim.filter(b => b.hex === sub.style.frame && Math.abs(b.c[0]) > 0.2 && Math.abs(b.c[0]) < 1.6 && b.c[2] > 17.5 / 2 - 1 && b.s[1] > 11.48 * 0.15);
  assert.ok(Math.abs(sj[0].s[1] - 2.735) < 0.01, 'suburb dh unchanged at formula cap: ' + sj[0].s[1].toFixed(3));
  assert.strictEqual(sub.windows.length + sub.trim.length, 173, 'suburb total after Loop 9 lantern parity (+4, inside cap)');
});
ok('Loop 9: default family detail — bronze frame value-separated from gold trim, door lanterns at parity, cap held', () => {
  // Audit 2026-12-01: default was the weakest measured family — frame==trim hex
  // (ratio 1.00, the only style), 169 boxes tied-lowest, zero door lanterns.
  const lum = h => { const c = [(h >> 16) & 255, (h >> 8) & 255, h & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const ds = D.realmStyle('grid');
  assert.strictEqual(ds.key, 'default');
  assert.strictEqual(ds.frame, 0x82632a, 'default frame must be bronze-gold, not the trim hex (Loop 13 deepened 0x96742f)');
  assert.strictEqual(ds.trim, 0xd8a83c, 'gold trim unchanged');
  assert.strictEqual(ds.win, 0xffbe6e); assert.strictEqual(ds.accent, 0xffedba, 'Loop 13 amber glass / pale gold accent');
  assert.ok(ratio(ds.frame, ds.trim) > 1.8, 'frame/trim separated: ' + ratio(ds.frame, ds.trim).toFixed(2) + ' (was 1.00)');
  assert.ok(ratio(ds.frame, ds.win) > 3.0, 'frame vs glass separated: ' + ratio(ds.frame, ds.win).toFixed(2) + ' (was 1.64)');
  assert.ok(ratio(ds.frame, ds.roof) > 2.3, 'frame vs dark roof still separated: ' + ratio(ds.frame, ds.roof).toFixed(2));   // Loop 13: guard 2.5 -> 2.3 as frame deepened into the family band (2.42)
  const fr = [(ds.frame >> 16) & 255, (ds.frame >> 8) & 255, ds.frame & 255];
  assert.ok(fr[0] > fr[1] && fr[1] > fr[2], 'gold hue family kept (R>G>B)');
  // door lanterns at parity with desert/snow/forest/forge: glow-mesh bodies at
  // door height, trim hoods, +4 boxes inside the 200 cap, draws unchanged
  for (const realm of ['grid', 'suburb']) {
    const p = D.realmWindowPlan(10, 6, 8, realm);
    const lamps = p.windows.filter(b => b.c[1] < 1.2 && b.s[1] > 0.2);
    assert.strictEqual(lamps.length, 2, realm + ' glow-mesh door lanterns: ' + lamps.length);
    assert.ok(lamps.every(b => b.hex === ds.win && b.s[2] >= 0.12), realm + ' lamp bodies in window tone, deep enough to read');
    const jambs = p.trim.filter(b => b.hex === ds.frame && Math.abs(b.c[0]) > 0.2 && Math.abs(b.c[0]) < 1.6 && b.c[2] > 3 && b.s[1] > 0.9);
    assert.strictEqual(jambs.length, 2, realm + ' door jambs in new bronze frame');
    assert.ok(lamps.every(b => b.c[1] > jambs[0].s[1] * 0.6), realm + ' lanterns at door height');
    const hoods = p.trim.filter(b => b.hex === ds.frame && b.c[1] > 0.5 && b.c[1] < 1.4 && Math.abs(b.c[0]) < 1);
    assert.ok(hoods.length >= 2, realm + ' lantern hoods stay in trim: ' + hoods.length);
    assert.strictEqual(p.windows.length + p.trim.length, 173, realm + ' total 169+4 inside cap');
    assert.ok(p.windows.length + p.trim.length <= 200, realm + ' cap held');
  }
  // real-kit suburb: Loop 8 sill-cap remainder untouched (dh still 2.735)
  const sub = D.realmWindowPlan(21, 11.48, 17.5, 'suburb');
  const sj = sub.trim.filter(b => b.hex === ds.frame && Math.abs(b.c[0]) > 0.2 && Math.abs(b.c[0]) < 1.6 && b.c[2] > 17.5 / 2 - 1 && b.s[1] > 11.48 * 0.15);
  assert.ok(Math.abs(sj[0].s[1] - 2.735) < 0.01, 'suburb dh unchanged: ' + sj[0].s[1].toFixed(3));
  assert.strictEqual(sub.windows.filter(b => b.c[1] < sj[0].s[1] && b.s[1] > 0.2 && b.c[2] > 0).length, 2, 'suburb real-kit lanterns flank the capped door');
  // neighbouring families: ocean landed in Loop 10 (173); void landed in Loop 11 (173)
  assert.strictEqual(D.realmWindowPlan(10, 6, 8, 'ocean').windows.length + D.realmWindowPlan(10, 6, 8, 'ocean').trim.length, 173, 'ocean total after Loop 10');
  assert.strictEqual(D.realmWindowPlan(10, 6, 8, 'void').windows.length + D.realmWindowPlan(10, 6, 8, 'void').trim.length, 173, 'void total after Loop 11 lantern parity');
});
ok('Loop 10: ocean family detail — accent/window collision broken, trim lifted off the roof, lantern parity, cap held', () => {
  // Audit 2026-12-01: after Loop 9, ocean tied void at 169 boxes / 0 lamps but
  // carried the only exact hex collision left (accent == win 0x9fe8ff, ratio
  // 1.00), the shallowest reveal (1.1) and a near-black trim (lum 0.059,
  // trim/roof 1.44 — the Loop 5 forest failure value).
  const lum = h => { const c = [(h >> 16) & 255, (h >> 8) & 255, h & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const os = D.realmStyle('ocean');
  assert.strictEqual(os.key, 'ocean');
  assert.strictEqual(os.win, 0x9fe8ff, 'ice-cyan glass unchanged');
  assert.strictEqual(os.roof, 0x12303e, 'dark roof unchanged');
  assert.strictEqual(os.frame, 0x256b84, 'deep marine frame');
  assert.strictEqual(os.trim, 0x3a9bb5, 'lagoon trim lifted off the roof');
  assert.strictEqual(os.accent, 0x35c8a8, 'seafoam accent, no longer the window hex');
  assert.notStrictEqual(os.accent, os.win, 'accent/window collision broken');
  assert.strictEqual(os.depth, 1.2, 'reveal depth at the snow/forest/forge bar');
  assert.ok(ratio(os.frame, os.trim) > 1.8, 'frame/trim separated: ' + ratio(os.frame, os.trim).toFixed(2));
  assert.ok(ratio(os.frame, os.win) > 4.0, 'frame vs glass separated: ' + ratio(os.frame, os.win).toFixed(2));
  assert.ok(ratio(os.frame, os.roof) > 2.0, 'frame vs dark roof separated: ' + ratio(os.frame, os.roof).toFixed(2));
  assert.ok(ratio(os.trim, os.roof) > 4.0, 'trim vs roof separated: ' + ratio(os.trim, os.roof).toFixed(2) + ' (was 1.44)');
  assert.ok(ratio(os.accent, os.win) > 1.4, 'accent vs glass separated: ' + ratio(os.accent, os.win).toFixed(2) + ' (was 1.00)');
  assert.ok(ratio(os.accent, os.frame) > 2.5, 'accent vs frame separated: ' + ratio(os.accent, os.frame).toFixed(2));
  const ac = [(os.accent >> 16) & 255, (os.accent >> 8) & 255, os.accent & 255];
  const wn = [(os.win >> 16) & 255, (os.win >> 8) & 255, os.win & 255];
  assert.ok(ac[1] > ac[2] && ac[2] > ac[0], 'accent green-dominant (seafoam)');
  assert.ok(wn[2] > wn[1] && wn[1] > wn[0], 'glass stays blue-dominant (ice cyan)');
  // door lanterns at parity: glow-mesh bodies at door height, trim hoods, +4 boxes
  const p = D.realmWindowPlan(10, 6, 8, 'ocean');
  const lamps = p.windows.filter(b => b.c[1] < 1.2 && b.s[1] > 0.2);
  assert.strictEqual(lamps.length, 2, 'ocean glow-mesh door lanterns: ' + lamps.length);
  assert.ok(lamps.every(b => b.hex === os.win && b.s[2] >= 0.12), 'lamp bodies in window tone, deep enough to read');
  const jambs = p.trim.filter(b => b.hex === os.frame && Math.abs(b.c[0]) > 0.2 && Math.abs(b.c[0]) < 1.6 && b.c[2] > 3 && b.s[1] > 0.9);
  assert.strictEqual(jambs.length, 2, 'ocean door jambs in deep marine frame');
  assert.ok(lamps.every(b => b.c[1] > jambs[0].s[1] * 0.6), 'lanterns at door height');
  const hoods = p.trim.filter(b => b.hex === os.frame && b.c[1] > 0.5 && b.c[1] < 1.4 && Math.abs(b.c[0]) < 1);
  assert.ok(hoods.length >= 2, 'lantern hoods stay in trim: ' + hoods.length);
  assert.strictEqual(p.windows.length + p.trim.length, 173, 'ocean total 169+4 inside cap');
  assert.ok(p.windows.length + p.trim.length <= 200, 'cap held');
  // accent boxes now render in the seafoam tone, none left in the glass hex
  assert.ok(p.trim.some(b => b.hex === os.accent), 'accent inlays/pulls in seafoam');
  assert.strictEqual(p.trim.filter(b => b.hex === os.win).length, 0, 'no trim boxes left in the glass hex');
  // domed profile total also inside cap (164+4)
  const dome = [{ f: 0, hx: 5, hz: 4 }, { f: 0.5, hx: 3, hz: 2.4 }, { f: 1, hx: 0.4, hz: 0.4 }];
  const pd = D.realmWindowPlan(10, 6, 8, 'ocean', dome);
  assert.strictEqual(pd.windows.length + pd.trim.length, 168, 'ocean domed total 164+4 inside cap');
  // neighbouring families: void landed in Loop 11 (173); default holds its Loop 9 total
  assert.strictEqual(D.realmWindowPlan(10, 6, 8, 'void').windows.length + D.realmWindowPlan(10, 6, 8, 'void').trim.length, 173, 'void total after Loop 11 lantern parity');
  assert.strictEqual(D.realmWindowPlan(10, 6, 8, 'grid').windows.length + D.realmWindowPlan(10, 6, 8, 'grid').trim.length, 173, 'default unchanged');
});
ok('Loop 11: void family detail — frame/glass value separation, lantern parity, cap held', () => {
  // Audit 2026-12-01: after Loop 10, void was the last family without door
  // lanterns (169 boxes) and carried the weakest frame/glass separation left
  // (frame lum 0.336 vs win 0.363, frame/win 1.07; frame/trim 1.24). Reveal
  // depth 1.25 is the deepest in the set, so depth is unchanged.
  const lum = h => { const c = [(h >> 16) & 255, (h >> 8) & 255, h & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const vs = D.realmStyle('void');
  assert.strictEqual(vs.key, 'void');
  assert.strictEqual(vs.frame, 0x7458cc, 'deep violet frame');
  assert.strictEqual(vs.win, 0xc9a0ff, 'brighter violet glass');
  assert.strictEqual(vs.trim, 0xd8a83c, 'celestial gold trim unchanged');
  assert.strictEqual(vs.accent, 0xffd27a, 'celestial gold accent unchanged');
  assert.strictEqual(vs.roof, 0x171126, 'near-black roof unchanged');
  assert.strictEqual(vs.depth, 1.25, 'reveal depth stays deepest in the set');
  assert.ok(ratio(vs.frame, vs.win) > 2.3, 'frame vs glass separated: ' + ratio(vs.frame, vs.win).toFixed(2) + ' (was 1.07)');
  assert.ok(ratio(vs.frame, vs.trim) > 2.2, 'frame vs gold trim separated: ' + ratio(vs.frame, vs.trim).toFixed(2) + ' (was 1.24)');
  assert.ok(ratio(vs.frame, vs.roof) > 3.0, 'frame vs near-black roof still separated: ' + ratio(vs.frame, vs.roof).toFixed(2));
  assert.ok(ratio(vs.accent, vs.frame) > 3.4, 'accent vs frame separated: ' + ratio(vs.accent, vs.frame).toFixed(2));
  assert.ok(ratio(vs.accent, vs.win) > 1.4, 'accent vs glass separated: ' + ratio(vs.accent, vs.win).toFixed(2));
  const fr = [(vs.frame >> 16) & 255, (vs.frame >> 8) & 255, vs.frame & 255];
  const wn = [(vs.win >> 16) & 255, (vs.win >> 8) & 255, vs.win & 255];
  const tr = [(vs.trim >> 16) & 255, (vs.trim >> 8) & 255, vs.trim & 255];
  assert.ok(fr[2] > fr[0] && fr[0] > fr[1], 'frame stays violet (B>R>G)');
  assert.ok(wn[2] > wn[0] && wn[0] > wn[1], 'glass stays violet (B>R>G)');
  assert.ok(tr[0] > tr[1] && tr[1] > tr[2], 'trim stays gold (R>G>B), hue-separated from the glass');
  // door lanterns at parity: glow-mesh bodies at door height, trim hoods, +4 boxes
  const p = D.realmWindowPlan(10, 6, 8, 'void');
  const lamps = p.windows.filter(b => b.c[1] < 1.2 && b.s[1] > 0.2);
  assert.strictEqual(lamps.length, 2, 'void glow-mesh door lanterns: ' + lamps.length);
  assert.ok(lamps.every(b => b.hex === vs.win && b.s[2] >= 0.12), 'lamp bodies in window tone, deep enough to read');
  const jambs = p.trim.filter(b => b.hex === vs.frame && Math.abs(b.c[0]) > 0.2 && Math.abs(b.c[0]) < 1.6 && b.c[2] > 3 && b.s[1] > 0.9);
  assert.strictEqual(jambs.length, 2, 'void door jambs in deep violet frame');
  assert.ok(lamps.every(b => b.c[1] > jambs[0].s[1] * 0.6), 'lanterns at door height');
  const hoods = p.trim.filter(b => b.hex === vs.frame && b.c[1] > 0.5 && b.c[1] < 1.4 && Math.abs(b.c[0]) < 1);
  assert.ok(hoods.length >= 2, 'lantern hoods stay in trim: ' + hoods.length);
  assert.strictEqual(p.windows.length + p.trim.length, 173, 'void total 169+4 inside cap');
  assert.ok(p.windows.length + p.trim.length <= 200, 'cap held');
  // domed profile total also inside cap (164+4)
  const dome = [{ f: 0, hx: 5, hz: 4 }, { f: 0.5, hx: 3, hz: 2.4 }, { f: 1, hx: 0.4, hz: 0.4 }];
  const pd = D.realmWindowPlan(10, 6, 8, 'void', dome);
  assert.strictEqual(pd.windows.length + pd.trim.length, 168, 'void domed total 164+4 inside cap');
  // neighbouring families untouched this loop
  assert.strictEqual(D.realmWindowPlan(10, 6, 8, 'ocean').windows.length + D.realmWindowPlan(10, 6, 8, 'ocean').trim.length, 173, 'ocean unchanged');
  assert.strictEqual(D.realmWindowPlan(10, 6, 8, 'grid').windows.length + D.realmWindowPlan(10, 6, 8, 'grid').trim.length, 173, 'default unchanged');
});
ok('Loop 12: forge family detail — ember-copper value ladder, cap held, zero-net', () => {
  // Audit 2026-12-01: after Loop 11, forge was the next weakest measured
  // family — frame lum 0.245, trim 0.395, win 0.489, accent 0.526 all sat in
  // one orange band (frame/trim 1.51, frame/win 1.83, accent/win 1.07), so
  // frames, mullions, ember inlays and panes merged up close. Reveal depth
  // 1.2 is at the snow/forest bar, so depth is unchanged; lanterns, ember
  // strip, vents and buttress feet already at parity (Loop 3) — palette only.
  const lum = h => { const c = [(h >> 16) & 255, (h >> 8) & 255, h & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const fs = D.realmStyle('volcano');
  assert.strictEqual(fs.key, 'forge');
  assert.strictEqual(fs.frame, 0x8a5426, 'deep copper frame');
  assert.strictEqual(fs.win, 0xff9e36, 'deeper ember glass');
  assert.strictEqual(fs.accent, 0xffd98a, 'pale ember accent');
  assert.strictEqual(fs.trim, 0xe09a4e, 'ember-copper trim unchanged (Loop 3)');
  assert.strictEqual(fs.roof, 0x241a16, 'basalt roof unchanged');
  assert.strictEqual(fs.depth, 1.2, 'reveal depth at the snow/forest bar');
  assert.ok(ratio(fs.frame, fs.trim) > 2.4, 'frame vs trim separated: ' + ratio(fs.frame, fs.trim).toFixed(2) + ' (was 1.51)');
  assert.ok(ratio(fs.frame, fs.win) > 2.8, 'frame vs glass separated: ' + ratio(fs.frame, fs.win).toFixed(2) + ' (was 1.83)');
  assert.ok(ratio(fs.accent, fs.win) > 1.4, 'accent vs glass separated: ' + ratio(fs.accent, fs.win).toFixed(2) + ' (was 1.07)');
  assert.ok(ratio(fs.accent, fs.frame) > 4.2, 'accent vs frame separated: ' + ratio(fs.accent, fs.frame).toFixed(2));
  assert.ok(ratio(fs.accent, fs.trim) > 1.6, 'accent vs trim separated: ' + ratio(fs.accent, fs.trim).toFixed(2));
  assert.ok(ratio(fs.frame, fs.roof) > 2.5, 'frame vs basalt roof still separated (Loop 3 dark-frame guard): ' + ratio(fs.frame, fs.roof).toFixed(2));
  assert.ok(lum(fs.frame) < lum(fs.trim) && lum(fs.trim) < lum(fs.win) && lum(fs.win) < lum(fs.accent), 'ladder order frame < trim < glass < accent');
  const ch = h => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
  for (const [name, hex] of [['frame', fs.frame], ['trim', fs.trim], ['win', fs.win], ['accent', fs.accent]]) {
    const c = ch(hex);
    assert.ok(c[0] > c[1] && c[1] > c[2], name + ' stays ember-copper (R>G>B)');
  }
  const ac = ch(fs.accent), wn = ch(fs.win);
  assert.ok(ac[1] / ac[0] > wn[1] / wn[0], 'accent yellower than glass (hue separation where luminance is close)');
  // zero-net: density, lanterns and Loop 3 forge furniture unchanged
  const p = D.realmWindowPlan(10, 6, 8, 'volcano');
  assert.strictEqual(p.windows.length + p.trim.length, 189, 'forge total unchanged (palette only)');
  assert.ok(p.windows.length + p.trim.length <= 200, 'cap held');
  assert.strictEqual(p.windows.filter(b => b.hex === fs.win && b.c[1] < 1.2).length, 2, 'forge door lanterns still in glow mesh');
  assert.strictEqual(p.trim.filter(b => b.hex === fs.accent && b.c[1] > 5 && b.c[1] < 5.6 && b.s[1] < 0.1).length, 4, 'ember parapet strip in pale ember accent');
  assert.strictEqual(p.trim.filter(b => b.hex === fs.frame && b.c[1] < 0.5 && Math.abs(b.c[0]) > 4.5).length, 4, 'buttress feet in deep copper frame');
  const jambs = p.trim.filter(b => b.hex === fs.frame && Math.abs(b.c[0]) > 0.2 && Math.abs(b.c[0]) < 1.6 && b.c[2] > 3 && b.s[1] > 0.9);
  assert.strictEqual(jambs.length, 2, 'forge door jambs in deep copper frame');
  const dome = [{ f: 0, hx: 5, hz: 4 }, { f: 0.5, hx: 3, hz: 2.4 }, { f: 1, hx: 0.4, hz: 0.4 }];
  const pd = D.realmWindowPlan(10, 6, 8, 'volcano', dome);
  assert.strictEqual(pd.windows.length + pd.trim.length, 184, 'forge domed total unchanged inside cap');
  // neighbouring families untouched this loop
  assert.strictEqual(D.realmWindowPlan(10, 6, 8, 'void').windows.length + D.realmWindowPlan(10, 6, 8, 'void').trim.length, 173, 'void unchanged');
  assert.strictEqual(D.realmWindowPlan(10, 6, 8, 'grid').windows.length + D.realmWindowPlan(10, 6, 8, 'grid').trim.length, 173, 'default unchanged');
  assert.strictEqual(D.realmStyle('grid').depth, 1.2, 'default depth landed at the bar in Loop 13 (was 1.1, spec candidate)');
});
ok('Loop 13: default family detail — gold value ladder + reveal depth at the bar, cap held, zero-net', () => {
  // Audit 2026-12-01: after Loop 12, default was the next weakest measured
  // family — shallowest reveal (depth 1.1) and weakest accent/glass ratio
  // (accent/win 1.06: accent lum 0.688 sat just under glass 0.734), frame lum
  // 0.192 above the 0.105–0.161 frame band. Ladder rebuilt in the same gold
  // family; depth 1.1 -> 1.2 (snow/forest/forge/ocean bar). Lanterns already
  // at parity (Loop 9) — palette + depth only, zero-net boxes.
  const lum = h => { const c = [(h >> 16) & 255, (h >> 8) & 255, h & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const ds = D.realmStyle('grid');
  assert.strictEqual(ds.key, 'default');
  assert.strictEqual(ds.frame, 0x82632a, 'deep bronze frame');
  assert.strictEqual(ds.win, 0xffbe6e, 'deeper amber glass');
  assert.strictEqual(ds.accent, 0xffedba, 'pale gold accent');
  assert.strictEqual(ds.trim, 0xd8a83c, 'gold trim unchanged (Loop 9)');
  assert.strictEqual(ds.roof, 0x2a2f36, 'slate roof unchanged');
  assert.strictEqual(ds.depth, 1.2, 'reveal depth at the snow/forest/forge/ocean bar (was 1.1)');
  assert.ok(lum(ds.frame) > 0.105 && lum(ds.frame) < 0.161, 'frame lum in the family band: ' + lum(ds.frame).toFixed(3));
  assert.ok(ratio(ds.frame, ds.trim) > 2.4, 'frame vs trim separated: ' + ratio(ds.frame, ds.trim).toFixed(2) + ' (was 1.98)');
  assert.ok(ratio(ds.frame, ds.win) > 3.2, 'frame vs glass separated: ' + ratio(ds.frame, ds.win).toFixed(2) + ' (was 3.24)');
  assert.ok(ratio(ds.accent, ds.win) > 1.35, 'accent vs glass separated: ' + ratio(ds.accent, ds.win).toFixed(2) + ' (was 1.06)');
  assert.ok(ratio(ds.accent, ds.frame) > 4.5, 'accent vs frame separated: ' + ratio(ds.accent, ds.frame).toFixed(2));
  assert.ok(ratio(ds.accent, ds.trim) > 1.8, 'accent vs trim separated: ' + ratio(ds.accent, ds.trim).toFixed(2));
  assert.ok(ratio(ds.frame, ds.roof) > 2.3, 'frame vs slate roof still separated: ' + ratio(ds.frame, ds.roof).toFixed(2));
  assert.ok(lum(ds.frame) < lum(ds.trim) && lum(ds.trim) < lum(ds.win) && lum(ds.win) < lum(ds.accent), 'ladder order frame < trim < glass < accent');
  const ch = h => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
  for (const [name, hex] of [['frame', ds.frame], ['trim', ds.trim], ['win', ds.win], ['accent', ds.accent]]) {
    const c = ch(hex);
    assert.ok(c[0] > c[1] && c[1] > c[2], name + ' stays gold (R>G>B)');
  }
  const ac = ch(ds.accent), wn = ch(ds.win);
  assert.ok(ac[1] / ac[0] > wn[1] / wn[0], 'accent yellower than glass (hue separation where luminance is close)');
  // zero-net: density, lanterns and suburb sill-cap remainder unchanged
  for (const realm of ['grid', 'suburb']) {
    const p = D.realmWindowPlan(10, 6, 8, realm);
    assert.strictEqual(p.windows.length + p.trim.length, 173, realm + ' total unchanged (palette + depth only)');
    assert.ok(p.windows.length + p.trim.length <= 200, realm + ' cap held');
    assert.strictEqual(p.windows.filter(b => b.hex === ds.win && b.c[1] < 1.2).length, 2, realm + ' door lanterns still in glow mesh');
    const jambs = p.trim.filter(b => b.hex === ds.frame && Math.abs(b.c[0]) > 0.2 && Math.abs(b.c[0]) < 1.6 && b.c[2] > 3 && b.s[1] > 0.9);
    assert.strictEqual(jambs.length, 2, realm + ' door jambs in deep bronze frame');
  }
  const dome = [{ f: 0, hx: 5, hz: 4 }, { f: 0.5, hx: 3, hz: 2.4 }, { f: 1, hx: 0.4, hz: 0.4 }];
  const pd = D.realmWindowPlan(10, 6, 8, 'grid', dome);
  assert.strictEqual(pd.windows.length + pd.trim.length, 168, 'default domed total unchanged inside cap');
  const sub = D.realmWindowPlan(21, 11.48, 17.5, 'suburb');
  const sj = sub.trim.filter(b => b.hex === ds.frame && Math.abs(b.c[0]) > 0.2 && Math.abs(b.c[0]) < 1.6 && b.c[2] > 17.5 / 2 - 1 && b.s[1] > 11.48 * 0.15);
  assert.ok(Math.abs(sj[0].s[1] - 2.735) < 0.01, 'suburb dh unchanged (Loop 8 sill-cap spec stands): ' + sj[0].s[1].toFixed(3));
  // neighbouring families untouched this loop
  assert.strictEqual(D.realmWindowPlan(10, 6, 8, 'volcano').windows.length + D.realmWindowPlan(10, 6, 8, 'volcano').trim.length, 189, 'forge unchanged');
  assert.strictEqual(D.realmStyle('arctic').accent, 0xffc46b, 'snow accent/win 1.17 remains the next spec candidate, not landed');
});
console.log('\nworld-realm-dress-windows: ' + passed + ' passed, 0 failed');
