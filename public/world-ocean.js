/* world-ocean.js — CRYSTAL SEA: shader ocean + gold harbor + moored boats (handoff step 2).
 *
 * Mirrors the 2D world's beach realm (deep water at far SW) as an animated open-ocean
 * cove in the SW corner of the 3D world. Ported from world3d.html:
 *   • the multi-wave sine sum (WAVES / waveH / WH_GLSL) — the SAME function runs on the
 *     GPU (vertex displacement) and the CPU (boat bobbing), so vessels ride the real
 *     surface, exactly like the source realm;
 *   • the reflective/foam fragment shading, retuned to the host's night palette
 *     (emerald→obsidian water, gold sun sparkle, warm-lamp harbor).
 *
 * The biome region + terrain basin (seafloor / sandy shelf / dock jetty pad) live in
 * world-layout.js (id:'ocean', center, radius, dock) and world-terrain.js (case 'ocean').
 *
 * Integration (classic script, called from the main world module):
 *   <script src="/world-ocean.js"></script>
 *   worldOcean = window.buildWorldOcean({ THREE, scene, layout, loader });   // loader = GLTFLoader with Draco+Meshopt
 *   worldOcean.update(t);   // each frame
 *   worldOcean.dispose();   // cleanup
 */
window.buildWorldOcean = function (opts) {
  var THREE = opts.THREE, scene = opts.scene, layout = opts.layout || window.WORLD_LAYOUT;
  if (!THREE || !scene || !layout) return null;
  var b = (layout.biomes || []).find(function (x) { return x.id === 'ocean'; });
  if (!b) return null;

  var CX = b.center[0], CZ = b.center[1];
  var RAD = b.radius || 95;                    // FULL MAP: every zone scales with the biome radius
  var DOCK = b.dock || [CX + 70, CZ - 66];
  var F = function (x) { return Number(x).toFixed(5); };
  var sstep = function (a, bb, x) { x = Math.min(1, Math.max(0, (x - a) / (bb - a))); return x * x * (3 - 2 * x); };

  var group = new THREE.Group();
  group.name = 'world-ocean';
  scene.add(group);
  var disposables = [];
  var track = function (o) { disposables.push(o); return o; };

  var WAVE_IN  = +(RAD * 0.74).toFixed(2);     // full wave height inside
  var WAVE_OUT = +(RAD * 0.93).toFixed(2);     // calm past (flat shore)
  var DEEP_IN  = +(RAD * 0.26).toFixed(2);     // deep-gradient start
  var DEEP_OUT = +(RAD * 0.63).toFixed(2);     // deep-gradient end
  var FOAM_A   = +(RAD * 0.84).toFixed(2);     // shoreline foam band (≈ the waterline)
  var FOAM_B   = +(RAD * 1.01).toFixed(2);

  // ── WAVES — same 4-wave sum as world3d.html; radial fade so the cove is lively
  //    in the middle and flat calm at the shore + over the dock jetty. ──
  var WAVES = [[1, 0.2, 0.55, 38, 1.0], [0.4, 1, 0.35, 23, 1.3], [-0.6, 0.8, 0.2, 13, 1.7], [0.9, -0.5, 0.12, 7, 2.1]];
  function waveH(x, z, t) {
    var h = 0;
    for (var i = 0; i < WAVES.length; i++) {
      var w = WAVES[i], l = Math.hypot(w[0], w[1]);
      h += w[2] * Math.sin(((w[0] * x + w[1] * z) / l) * (6.28318 / w[3]) + t * w[4]);
    }
    return h * (1 - sstep(WAVE_IN, WAVE_OUT, Math.hypot(x - CX, z - CZ)));
  }
  var WH_GLSL = 'float wh(vec2 p,float t,out vec2 g){float h=0.;g=vec2(0.);'
    + WAVES.map(function (w) {
      var l = Math.hypot(w[0], w[1]), k = 6.28318 / w[3];
      return '{float ph=dot(p,vec2(' + F(w[0] / l) + ',' + F(w[1] / l) + '))*' + F(k) + '+t*' + F(w[4])
        + ';h+=' + F(w[2]) + '*sin(ph);g+=' + F(w[2] * k) + '*cos(ph)*vec2(' + F(w[0] / l) + ',' + F(w[1] / l) + ');}';
    }).join('')
    + 'float c=1.-smoothstep(' + F(WAVE_IN) + ',' + F(WAVE_OUT) + ',length(p-uC));g*=c;return h*c;}';

  var oceanMat = new THREE.ShaderMaterial({
    fog: true, side: THREE.DoubleSide,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      t:      { value: 0 },
      uC:     { value: new THREE.Vector2(CX, CZ) },
      uDock:  { value: new THREE.Vector2(DOCK[0], DOCK[1]) },
      skyTop: { value: new THREE.Color(0x101c3a) },
      skyBot: { value: new THREE.Color(0x060a18) },
      sunDir: { value: new THREE.Vector3(0.5, 0.7, 0.3) },
      sunCol: { value: new THREE.Color(0xffe0b8) },
    }]),
    vertexShader: [
      'uniform float t; uniform vec2 uC; varying vec3 vW; varying vec3 vN; varying float vH; varying float vD;',
      WH_GLSL,
      '#include <fog_pars_vertex>',
      'void main(){ vec4 w=modelMatrix*vec4(position,1.); vec2 g; float h=wh(w.xz,t,g); w.y+=h;',
      ' vW=w.xyz; vH=h; vD=distance(w.xz,uC); vN=normalize(vec3(-g.x,1.,-g.y));',
      ' vec4 mvPosition=viewMatrix*w; gl_Position=projectionMatrix*mvPosition;',
      '#include <fog_vertex>',
      '}'].join('\n'),
    fragmentShader: [
      'uniform float t; uniform vec3 skyTop; uniform vec3 skyBot; uniform vec3 sunDir; uniform vec3 sunCol; uniform vec2 uDock;',
      'varying vec3 vW; varying vec3 vN; varying float vH; varying float vD;',
      '#include <fog_pars_fragment>',
      // 2026-11-28 water upgrade: value-noise detail (foam lace + fine normal octave + glint sparkle), same geometry/draws
      'float whash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}',
      'float wnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(whash(i),whash(i+vec2(1,0)),f.x),mix(whash(i+vec2(0,1)),whash(i+vec2(1,1)),f.x),f.y);}',
      'void main(){',
      ' vec3 N=normalize(vN);',
      ' N.xz+=0.06*vec2(sin(vW.x*1.7+t*1.3+sin(vW.z*.9)),cos(vW.z*1.9+t*1.1));',
      ' vec2 dp=vW.xz*.55+vec2(t*.22,t*.16); float dn=wnoise(dp)*.6+wnoise(dp*2.7-vec2(t*.3))*.4;',
      ' N.xz+=0.10*vec2(wnoise(dp+vec2(3.7,0.))-dn, wnoise(dp+vec2(0.,5.1))-dn); N=normalize(N);',
      ' vec3 V=normalize(cameraPosition-vW); float fr=pow(1.-max(dot(N,V),0.),4.);',
      ' float deep=1.-smoothstep(' + F(DEEP_IN) + ',' + F(DEEP_OUT) + ',vD); vec3 body=mix(vec3(.05,.62,.58),vec3(.012,.09,.26),deep);',
      ' body*=0.92+0.16*wnoise(vW.xz*.045+vec2(t*.012));',
      ' vec3 R=reflect(-V,N); vec3 refl=mix(skyBot,skyTop,clamp(R.y*1.6,0.,1.));',
      ' vec3 col=mix(body,refl,clamp(fr*.85+.1,0.,1.));',
      ' float sp=pow(max(dot(reflect(-sunDir,N),V),0.),110.); col+=sunCol*sp*1.6;',
      ' float spark=pow(max(dot(reflect(-sunDir,N),V),0.),640.); col+=sunCol*spark*(2.2+3.2*wnoise(vW.xz*2.6+vec2(t*1.4,t)));',
      ' float dockD=distance(vW.xz,uDock); float lampRef=exp(-dockD*0.030)*(0.30+0.70*pow(max(dot(reflect(-sunDir,N),V),0.),18.))*(0.65+0.35*wnoise(vW.xz*1.9+vec2(t*.8,-t*.6))); col+=sunCol*lampRef*.30;',   // warm harbour-lamp reflection pool around the dock (2026-12-05 boats pass)
      ' col+=sunCol*pow(max(dot(reflect(-sunDir,N),V),0.),260.)*.35*(1.-deep)*(.6+.4*wnoise(vW.xz*3.4+vec2(-t*1.2,t*.8)));',   // shallow sparkle near the shore shelf
      ' float lace=wnoise(vW.xz*.8+vec2(t*.35,-t*.2))*.55+wnoise(vW.xz*2.3-vec2(t*.5))*.45;',
      ' float shore=1.-smoothstep(' + F(FOAM_A) + ',' + F(FOAM_B) + ',vD); float pulse=.55+.45*sin(vW.x*.35+vW.z*.22+t*1.7+lace*5.);',
      ' float foam=smoothstep(.5,.95,vH/.9)*(.45+.55*lace)+shore*.45*(.35+.65*lace)*(.5+.5*sin(vW.x*.5+t*2.+lace*4.))+shore*.35*pulse*lace;',   // readable pulsing shoreline band
      ' col=mix(col,vec3(1.),clamp(foam,0.,1.)*.75); gl_FragColor=vec4(col,1.);',
      '#include <fog_fragment>',
      '}'].join('\n'),
  });

  // ── WATER PLANE — 2·RAD covers the whole cove incl. the buried corners, GPU waves ──
  var PLANE = RAD * 2, PSEG = Math.max(64, Math.round(RAD * 0.73));
  var waterGeo = new THREE.PlaneGeometry(PLANE, PLANE, PSEG, PSEG);
  waterGeo.rotateX(-Math.PI / 2);
  var waterMesh = new THREE.Mesh(waterGeo, oceanMat);
  waterMesh.position.set(CX, 0.05, CZ);
  waterMesh.name = 'ocean-water';
  waterMesh.frustumCulled = false;   // waves displace ±1.2u; skip edge-on culling pops
  group.add(waterMesh);

  // ── GOLD HARBOR (biome.dock) — flush disc + rim curb + mooring posts + beacon ──
  var dockMat  = track(new THREE.MeshStandardMaterial({ color: 0xdfe6ee, roughness: 0.45, metalness: 0.5 }));
  var goldMat  = track(new THREE.MeshStandardMaterial({ color: 0xe8c45c, roughness: 0.3, metalness: 0.9, emissive: 0xe8c45c, emissiveIntensity: 0.25 }));
  var darkMat  = track(new THREE.MeshStandardMaterial({ color: 0x14121c, roughness: 0.4, metalness: 0.7 }));
  var glowMat  = track(new THREE.MeshStandardMaterial({ color: 0xffe0a8, roughness: 0.2, emissive: 0xffe0a8, emissiveIntensity: 1.4 }));

  var dock = new THREE.Group();
  dock.name = 'ocean-dock';
  dock.position.set(DOCK[0], 0, DOCK[1]);
  group.add(dock);

  // paved disc set flush into the jetty plateau (terrain pad top ≈ 1.78)
  var disc = new THREE.Mesh(track(new THREE.CylinderGeometry(7, 7.2, 0.22, 48)), dockMat);
  disc.position.y = 1.80; disc.receiveShadow = true; dock.add(disc);
  var rim = new THREE.Mesh(track(new THREE.TorusGeometry(7, 0.14, 8, 64)), goldMat);
  rim.rotation.x = Math.PI / 2; rim.position.y = 1.84; dock.add(rim);

  // mooring posts around the disc
  for (var p = 0; p < 8; p++) {
    var a = (p / 8) * Math.PI * 2;
    var post = new THREE.Mesh(track(new THREE.CylinderGeometry(0.14, 0.18, 1.15, 10)), goldMat);
    post.position.set(Math.sin(a) * 6.4, 2.35, Math.cos(a) * 6.4);
    dock.add(post);
  }
  // two lamp posts
  [-4.6, 4.6].forEach(function (lx) {
    var pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.09, 0.12, 4.2, 8)), darkMat);
    pole.position.set(lx, 3.9, 3.4); dock.add(pole);
    var bulb = new THREE.Mesh(track(new THREE.SphereGeometry(0.42, 12, 12)), glowMat);
    bulb.position.set(lx, 6.15, 3.4); dock.add(bulb);
  });
  var lamp = new THREE.PointLight(0xffe0a8, 14, 48, 1.8);
  lamp.position.set(DOCK[0], 6, DOCK[1]);
  group.add(lamp);

  // harbor beacon tower (slim obsidian spire with gold rings + pulsing crown)
  var tower = new THREE.Group();
  tower.position.set(0, 0, -5.8);
  dock.add(tower);
  var spire = new THREE.Mesh(track(new THREE.CylinderGeometry(0.55, 1.05, 11, 12)), darkMat);
  spire.position.y = 7.3; tower.add(spire);
  [2.8, 5.6, 8.4].forEach(function (yy, i) {
    var ring = new THREE.Mesh(track(new THREE.TorusGeometry(1.02 - i * 0.14, 0.07, 8, 32)), goldMat);
    ring.rotation.x = Math.PI / 2; ring.position.y = yy + 1.9; tower.add(ring);
  });
  var beaconMat = track(new THREE.MeshStandardMaterial({ color: 0xffe0a8, roughness: 0.2, emissive: 0xffe0a8, emissiveIntensity: 1.2 }));
  var beacon = new THREE.Mesh(track(new THREE.SphereGeometry(0.55, 14, 14)), beaconMat);
  beacon.position.y = 13.2; tower.add(beacon);

  // ── OPTIMIZATION (2026-11-28): merge dock statics by material (19 draws → 5).
  //    Transforms bake into dock-local space; materials/behaviour unchanged (beacon keeps
  //    its own pulsing material, so it stays a single mesh either way). ──
  (function mergeDockStatics() {
    dock.updateMatrixWorld(true);
    var inv = new THREE.Matrix4().copy(dock.matrixWorld).invert();
    var byMat = new Map(), remove = [];
    dock.traverse(function (o) {
      if (!o.isMesh || o.isSkinnedMesh) return;
      var g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      if (!byMat.has(o.material)) byMat.set(o.material, []);
      byMat.get(o.material).push(g); remove.push(o);
    });
    remove.forEach(function (o) { if (o.parent) o.parent.remove(o); });
    byMat.forEach(function (geos, mat) {
      var pos = [], nor = [], uv = [];
      geos.forEach(function (g) {
        var p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
        for (var i = 0; i < p.count; i++) {
          pos.push(p.getX(i), p.getY(i), p.getZ(i));
          if (n) nor.push(n.getX(i), n.getY(i), n.getZ(i)); else nor.push(0, 1, 0);
          if (u) uv.push(u.getX(i), u.getY(i)); else uv.push(0, 0);
        }
      });
      var mg = new THREE.BufferGeometry();
      mg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      mg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      mg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      var mesh = new THREE.Mesh(mg, mat); mesh.name = 'ocean-dock-merged'; mesh.receiveShadow = true;
      track(mesh); dock.add(mesh);
    });
  })();

  // ── BOATS/SHIPS — moored in the wave zone near the harbor, riding the real surface.
  //    FULL MAP: positions are dir/perp fractions of RAD (dir = toward the plaza),
  //    sizes scale with RAD so the sea grows, the fleet grows with it. ──
  var DIR = [0.714, -0.702], PERP = [0.702, 0.714], SC = 7 / 1.8;   // MAP v2: hull sizes in REAL metres (w: 12 * SC = a 12 m skiff), not scaled with the sea
  function atB(dfr, pfr) {
    return [CX + (DIR[0] * dfr + PERP[0] * pfr) * RAD, CZ + (DIR[1] * dfr + PERP[1] * pfr) * RAD];
  }
  var BOATS = [
    { id: 'ocean-skiff',      name: 'HOVER SKIFF',  w: 12 * SC, d: 0.57, p:  0.19, ry: -0.80, bob: 0.55, ph: 0.0, draftFrac: 0.45 },
    { id: 'ocean-catamaran',  name: 'CATAMARAN',    w: 19 * SC, d: 0.76, p: -0.06, ry: -0.45, bob: 0.50, ph: 1.7, draftFrac: 0.50 },
    { id: 'ocean-superyacht', name: 'SUPER-YACHT', w: 30 * SC, d: 0.53, p: -0.21, ry: -1.05, bob: 0.35, ph: 3.1, draftFrac: 0.50 },
    { id: 'ocean-submarine',  name: 'RESEARCH SUB', w: 14 * SC, d: 0.42, p:  0.25, ry:  0.35, bob: 0.45, ph: 4.4, draftFrac: 0.65 },
  ];
  BOATS.forEach(function (c) { var P = atB(c.d, c.p); c.x = P[0]; c.z = P[1]; });
  var boats = [];

  function fitBoat(m, w) {
    var box = new THREE.Box3().setFromObject(m);
    var sz = box.getSize(new THREE.Vector3());
    var len = Math.max(sz.x, sz.z, 0.001);
    m.scale.multiplyScalar(w / len);
    var box2 = new THREE.Box3().setFromObject(m);
    return { yOff: -box2.min.y };
  }

  // ── DECK SPOTS (2026-11-28): measured standing points per boat so agents/player
  //    ride ON the deck (parented → bob/roll inherited), never sinking or floating.
  //    Raycast down the hull at three stations along the long axis; local coords. ──
  var _ray = null;
  function measureDeck(m) {
    m.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(m);
    var sz = box.getSize(new THREE.Vector3());
    var axis = sz.x >= sz.z ? 'x' : 'z';
    var L = Math.max(sz.x, sz.z);
    var c = box.getCenter(new THREE.Vector3());
    if (!_ray) _ray = new THREE.Raycaster();
    var down = new THREE.Vector3(0, -1, 0);
    function hitsAt(x, z) {
      _ray.set(new THREE.Vector3(x, box.max.y + 4, z), down);
      return _ray.intersectObject(m, true);
    }
    // deck level = modal top-hit band in lower 45% of hull height (walkable deck, not mast/cabin roof)
    var bins = {}, deckLevel = null, bestN = -1;
    for (var gx = -4; gx <= 4; gx++) for (var gz = -4; gz <= 4; gz++) {
      var h = hitsAt(c.x + gx * (sz.x / 10), c.z + gz * (sz.z / 10));
      if (!h.length) continue;
      var rel = (h[0].point.y - box.min.y) / sz.y;
      if (rel > 0.45) continue;
      var bin = Math.round(h[0].point.y * 2) / 2;
      bins[bin] = (bins[bin] || 0) + 1;
      if (bins[bin] > bestN) { bestN = bins[bin]; deckLevel = bin; }
    }
    var spots = [];
    var defs = [['helm', -0.30], ['deck', 0.0], ['bow', 0.30]];
    var perp = axis === 'x' ? 'z' : 'x';
    for (var i = 0; i < defs.length; i++) {
      var base = new THREE.Vector3(c.x, 0, c.z);
      base[axis] += defs[i][1] * L;
      var chosen = null;
      var offs = [0, 0.08, -0.08, 0.16, -0.16, 0.24, -0.24];
      for (var o = 0; o < offs.length && !chosen; o++) {
        var px = base.x, pz = base.z;
        if (perp === 'x') px += offs[o] * L; else pz += offs[o] * L;
        var hh = hitsAt(px, pz);
        for (var k = 0; k < hh.length; k++) {
          if (deckLevel === null || Math.abs(hh[k].point.y - deckLevel) < 2.5) { chosen = { x: px, y: hh[k].point.y, z: pz }; break; }
        }
      }
      if (!chosen) chosen = { x: base.x, y: deckLevel !== null ? deckLevel : box.min.y + sz.y * 0.55, z: base.z };
      var local = m.worldToLocal(new THREE.Vector3(chosen.x, chosen.y, chosen.z));
      spots.push({ id: defs[i][0], x: +local.x.toFixed(3), y: +local.y.toFixed(3), z: +local.z.toFixed(3), hit: true });
    }
    return { axis: axis, len: +L.toFixed(2), height: +sz.y.toFixed(2), deckLevel: deckLevel, spots: spots };
  }
  function boatById(id) { for (var i = 0; i < boats.length; i++) if (boats[i].cfg.id === id) return boats[i]; return null; }

  // ── DRAFT (2026-11-28): boats sit IN the water, not on it. Hull bottom = 1st-percentile
  //    vertex Y (sparse foils/keels below the hull don't count); hull depth = deck band − hull
  //    bottom; the waterline cuts the hull at cfg.draftFrac of that depth. Measured 2026-11-28
  //    (world units): skiff depth 5.81, catamaran 10.94, superyacht 8.05, submarine 12.46. ──
  function measureDraft(m, deckLevel, frac) {
    m.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(m);
    var ys = [], v = new THREE.Vector3();
    m.traverse(function (o) {
      if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
      var p = o.geometry.attributes.position;
      for (var i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); ys.push(v.y); }
    });
    if (!ys.length) return 0;
    ys.sort(function (a, b) { return a - b; });
    var hullBottom = ys[Math.min(ys.length - 1, Math.floor(0.01 * ys.length))];
    var deckY = (deckLevel !== null && deckLevel !== undefined) ? deckLevel : box.min.y + (box.max.y - box.min.y) * 0.35;
    var depth = Math.max(0.5, deckY - hullBottom);
    return (hullBottom - box.min.y) + depth * (frac || 0.5);   // sink this far below the keel-at-surface fit
  }

  // Boat trim (2026-12-05 boats pass): a waterline foam collar + bow/stern
  // lanterns on every mounted boat (GLB or fallback), placed from the
  // measured deck spots so hulls read seated and lit at night.
  var trimCount = 0;
  function addBoatTrim(cfg, m, deck) {
    if (!deck || !deck.spots || !deck.spots.length) return;
    m.updateMatrixWorld(true);
    var ws = m.getWorldScale(new THREE.Vector3());
    var sx = Math.abs(ws.x) || 1, sy = Math.abs(ws.y) || 1, sz = Math.abs(ws.z) || 1;
    var cx = 0, cz = 0;
    deck.spots.forEach(function (s) { cx += s.x; cz += s.z; });
    cx /= deck.spots.length; cz /= deck.spots.length;
    var waterLocal = m.worldToLocal(new THREE.Vector3(cfg.x, 0.05, cfg.z));
    var len = Math.max(1, deck.len || cfg.w);
    var foamGeo = new THREE.RingGeometry(0.82, 1, 28); foamGeo.rotateX(-Math.PI / 2);
    var foam = new THREE.Mesh(track(foamGeo), track(new THREE.MeshBasicMaterial({ color: 0xdff4ff, transparent: true, opacity: 0.32, depthWrite: false })));
    foam.name = 'ocean-boat-foam-collar';
    var longR = len * 0.56, shortR = len * 0.24;
    if (deck.axis === 'x') foam.scale.set(longR / sx, 1, shortR / sz); else foam.scale.set(shortR / sx, 1, longR / sz);
    foam.position.set(cx, waterLocal.y + 0.10 / sy, cz);
    m.add(foam); trimCount++;
    [deck.spots[0], deck.spots[deck.spots.length - 1]].forEach(function (s) {
      var lampM = new THREE.Mesh(track(new THREE.SphereGeometry(0.34, 8, 6)), glowMat);
      lampM.name = 'ocean-boat-lantern';
      lampM.scale.set(1 / sx, 1 / sy, 1 / sz);
      lampM.position.set(s.x, s.y + 1.15 / sy, s.z);
      m.add(lampM); trimCount++;
    });
  }

  function mountBoat(cfg, m, fromGLB) {
    if (fromGLB) {
      m.traverse(function (o) {
        if (o.isMesh && o.material && o.material.map) o.material.map.colorSpace = THREE.SRGBColorSpace;
      });
    }
    var fit = fitBoat(m, cfg.w);
    m.name = 'ocean-boat-' + cfg.id;
    m.position.set(cfg.x, 0.05 + fit.yOff, cfg.z);
    m.rotation.y = cfg.ry;
    group.add(m);
    var deck = measureDeck(m);
    var draft = measureDraft(m, deck.deckLevel, cfg.draftFrac);
    var bb = { m: m, cfg: cfg, yOff: fit.yOff - draft, draft: draft, deck: deck };
    m.position.y = 0.05 + bb.yOff;   // waterline now cuts the hull; deck spots are local, unaffected
    addBoatTrim(cfg, m, deck);
    boats.push(bb);
    if (window.__registerPlaceable) window.__registerPlaceable('ocean:' + cfg.id, m, { source: 'world-ocean.js BOATS', id: cfg.id });
  }

  function fallbackBoat(cfg) {
    // Detailed procedural fallback (2026-11-30): if a boat GLB ever fails, the harbour still
    // shows a readable craft — tapered extruded hull, deck, gunwales, lit cabin windows and a
    // per-boat silhouette — never three bare boxes. Same footprint/draft contract as before.
    var g = new THREE.Group(); g.name = 'ocean-fallback-' + cfg.id;
    var w = cfg.w;
    function add(geo, mat, x, y, z, name) { var m = new THREE.Mesh(track(geo), mat); m.position.set(x, y, z); if (name) m.name = name; g.add(m); return m; }
    function hullGeo(hw, len, hgt) {
      var s = new THREE.Shape();
      s.moveTo(-hw, -len * 0.42); s.lineTo(hw, -len * 0.42); s.lineTo(hw, len * 0.16); s.lineTo(hw * 0.55, len * 0.38); s.lineTo(0, len * 0.5); s.lineTo(-hw * 0.55, len * 0.38); s.lineTo(-hw, len * 0.16); s.closePath();
      var geo = new THREE.ExtrudeGeometry(s, { depth: hgt, bevelEnabled: true, bevelThickness: hgt * 0.18, bevelSize: hw * 0.08, bevelSegments: 1 });
      geo.rotateX(Math.PI / 2); return geo;   // shape length -> z, extrusion -> downward height
    }
    function cabinWithWindows(cw, ch, cl, x, y, z) {
      add(new THREE.BoxGeometry(cw, ch, cl), dockMat, x, y, z, 'ocean-fallback-cabin');
      add(new THREE.BoxGeometry(cw * 1.02, ch * 0.34, cl * 0.82), darkMat, x, y + ch * 0.12, z, 'ocean-fallback-window-band');
      [-1, 1].forEach(function (sd) { add(new THREE.BoxGeometry(0.02 * w, ch * 0.2, cl * 0.7), glowMat, x + sd * cw * 0.52, y + ch * 0.12, z, 'ocean-fallback-window-glow'); });
      add(new THREE.BoxGeometry(cw * 1.08, ch * 0.12, cl * 1.04), goldMat, x, y + ch * 0.56, z, 'ocean-fallback-roof-trim');
    }
    if (cfg.id === 'ocean-submarine') {
      var tube = add(new THREE.CylinderGeometry(w * 0.11, w * 0.11, w * 0.78, 18), darkMat, 0, w * 0.13, 0, 'ocean-fallback-sub-hull'); tube.rotation.x = Math.PI / 2;
      [-0.39, 0.39].forEach(function (zo) { var cap = add(new THREE.SphereGeometry(w * 0.11, 14, 10), darkMat, 0, w * 0.13, zo * w, 'ocean-fallback-sub-cap'); cap.scale.z = 0.7; });
      add(new THREE.CylinderGeometry(w * 0.055, w * 0.07, w * 0.12, 12), dockMat, 0, w * 0.28, -w * 0.08, 'ocean-fallback-conning-tower');
      add(new THREE.BoxGeometry(w * 0.02, w * 0.09, w * 0.02), goldMat, 0, w * 0.38, -w * 0.08, 'ocean-fallback-periscope');
      [-0.24, -0.08, 0.08, 0.24].forEach(function (zo) { [-1, 1].forEach(function (sd) { add(new THREE.SphereGeometry(w * 0.018, 8, 6), glowMat, sd * w * 0.105, w * 0.15, zo * w, 'ocean-fallback-porthole'); }); });
      [-1, 1].forEach(function (sd) { var fin = add(new THREE.BoxGeometry(w * 0.16, w * 0.015, w * 0.07), goldMat, sd * w * 0.13, w * 0.13, -w * 0.36, 'ocean-fallback-fin'); fin.rotation.z = sd * 0.12; });
      return g;
    }
    if (cfg.id === 'ocean-catamaran') {
      [-1, 1].forEach(function (sd) { add(hullGeo(w * 0.055, w * 0.9, w * 0.1), darkMat, sd * w * 0.12, w * 0.12, 0, 'ocean-fallback-twin-hull'); });
      add(new THREE.BoxGeometry(w * 0.34, w * 0.03, w * 0.62), dockMat, 0, w * 0.15, -w * 0.02, 'ocean-fallback-deck');
      cabinWithWindows(w * 0.2, w * 0.1, w * 0.26, 0, w * 0.22, -w * 0.14);
      add(new THREE.CylinderGeometry(w * 0.012, w * 0.016, w * 0.42, 8), goldMat, 0, w * 0.36, w * 0.08, 'ocean-fallback-mast');
      var sailShape = new THREE.Shape(); sailShape.moveTo(0, 0); sailShape.lineTo(0, w * 0.34); sailShape.lineTo(w * 0.2, w * 0.02); sailShape.closePath();
      var sail = add(new THREE.ShapeGeometry(sailShape), dockMat, 0, w * 0.18, w * 0.09, 'ocean-fallback-sail'); sail.material = dockMat; sail.rotation.y = Math.PI / 2;
      return g;
    }
    add(hullGeo(w * 0.17, w * 0.9, w * 0.11), darkMat, 0, w * 0.13, 0, 'ocean-fallback-hull');
    add(new THREE.BoxGeometry(w * 0.28, w * 0.025, w * 0.68), dockMat, 0, w * 0.145, -w * 0.02, 'ocean-fallback-deck');
    [-1, 1].forEach(function (sd) { add(new THREE.BoxGeometry(w * 0.025, w * 0.035, w * 0.66), goldMat, sd * w * 0.155, w * 0.16, -w * 0.02, 'ocean-fallback-gunwale'); });
    if (cfg.id === 'ocean-superyacht') {
      cabinWithWindows(w * 0.24, w * 0.09, w * 0.34, 0, w * 0.21, -w * 0.12);
      cabinWithWindows(w * 0.19, w * 0.08, w * 0.24, 0, w * 0.29, -w * 0.14);
      var arch = add(new THREE.TorusGeometry(w * 0.09, w * 0.012, 8, 20, Math.PI), goldMat, 0, w * 0.34, -w * 0.3, 'ocean-fallback-radar-arch');
      add(new THREE.BoxGeometry(w * 0.1, w * 0.02, w * 0.03), glowMat, 0, w * 0.36, w * 0.3, 'ocean-fallback-bow-light');
    } else {
      cabinWithWindows(w * 0.2, w * 0.09, w * 0.24, 0, w * 0.205, -w * 0.16);
      [-1, 1].forEach(function (sd) { var fin2 = add(new THREE.BoxGeometry(w * 0.02, w * 0.09, w * 0.12), goldMat, sd * w * 0.13, w * 0.2, -w * 0.36, 'ocean-fallback-stern-fin'); fin2.rotation.z = sd * 0.18; });
      add(new THREE.BoxGeometry(w * 0.12, w * 0.018, w * 0.03), glowMat, 0, w * 0.19, w * 0.34, 'ocean-fallback-bow-light');
    }
    return g;
  }

  if (opts.loader) {
    BOATS.forEach(function (cfg) {
      opts.loader.load('/assets/models/' + cfg.id + '.glb', function (g) {
        mountBoat(cfg, g.scene, true);
      }, undefined, function () {
        console.warn('[world-ocean] GLB failed, procedural fallback:', cfg.id);
        mountBoat(cfg, fallbackBoat(cfg), false);
      });
    });
  } else {
    BOATS.forEach(function (cfg) { mountBoat(cfg, fallbackBoat(cfg), false); });
  }

  // ── tide (2026-11-28 tides lane): slow level offset on the same 300 s cycle as world-water.js;
  //    applied to the water mesh AND the boats, so the fleet rides the tide with the surface. ──
  var TIDE_AMP = 0.3, TIDE_PERIOD = 300;
  function tideY(t) { return TIDE_AMP * Math.sin(6.28318 * t / TIDE_PERIOD); }
  function tideStateAt(t) {
    var ph = ((t / TIDE_PERIOD) % 1 + 1) % 1;
    var dH = Math.abs(ph - 0.25), dL = Math.abs(ph - 0.75);
    return { state: dH < 0.08 ? 'high' : dL < 0.08 ? 'low' : (Math.cos(6.28318 * ph) > 0 ? 'rising' : 'falling'), level: tideY(t), phase: ph };
  }

  // ── frame update — zero allocations; boats ride waveH + tide, pitch/roll from the sampled
  //    surface slope (bow/stern + port/starboard), beacon breathes ──
  var api = {
    group: group,
    waveH: waveH,
    tideAt: tideY,
    tideStateAt: tideStateAt,
    dockPos: [DOCK[0], DOCK[1]],
    center: [CX, CZ],
    radius: RAD,
    boats: function () { return boats.map(function (bb) { return { m: bb.m, name: bb.cfg.name }; }); },
    cfgOf: function (mesh) { for (var i = 0; i < boats.length; i++) { if (boats[i].m === mesh) return boats[i].cfg; } return null; },
    boatCount: function () { return boats.length; },
    trimCount: function () { return trimCount; },
    deckSpots: function (id) { var b = boatById(id); return b && b.deck ? b.deck.spots : []; },
    deckWorld: function (id, spotId, out) {
      var b = boatById(id); if (!b || !b.deck) return null;
      var s = null;
      for (var i = 0; i < b.deck.spots.length; i++) if (b.deck.spots[i].id === spotId) s = b.deck.spots[i];
      if (!s) s = b.deck.spots[0];
      out = out || new THREE.Vector3();
      out.set(s.x, s.y, s.z);
      return b.m.localToWorld(out);
    },
    attachToDeck: function (obj, id, spotId, soleLift) {
      var b = boatById(id); if (!b || !b.deck || !obj) return false;
      var s = null;
      for (var i = 0; i < b.deck.spots.length; i++) if (b.deck.spots[i].id === spotId) s = b.deck.spots[i];
      if (!s) s = b.deck.spots[0];
      b.m.add(obj);
      obj.position.set(s.x, s.y + (soleLift || 0), s.z);
      obj.rotation.set(0, b.deck.axis === 'x' ? Math.PI / 2 : 0, 0);
      return true;
    },
    boatList: function () { return boats.map(function (b) { return b.cfg.id; }); },
    update: function (t) {
      oceanMat.uniforms.t.value = t;
      var ty = tideY(t);
      waterMesh.position.y = 0.05 + ty;
      for (var i = 0; i < boats.length; i++) {
        var bb = boats[i], cf = bb.cfg;
        // pitch/roll from the real surface slope at the hull (same sampling naval-view uses),
        // smoothed per boat so moored hulls settle with inertia instead of snapping to samples
        var fx = Math.sin(cf.ry), fz = Math.cos(cf.ry), sx = fz, sz = -fx, d = cf.w * 0.3;
        var targetY = 0.05 + ty + bb.yOff + waveH(cf.x, cf.z, t) * cf.bob;
        var targetPitch = Math.atan2(waveH(cf.x - fx * d, cf.z - fz * d, t) - waveH(cf.x + fx * d, cf.z + fz * d, t), 2 * d) * cf.bob;
        var targetRoll = Math.atan2(waveH(cf.x + sx * d, cf.z + sz * d, t) - waveH(cf.x - sx * d, cf.z - sz * d, t), 2 * d) * cf.bob;
        var dt = bb._lastT == null ? 0.016 : Math.max(0.001, Math.min(0.1, t - bb._lastT)); bb._lastT = t;
        if (bb._sy == null) { bb._sy = targetY; bb._sp = targetPitch; bb._sr = targetRoll; }
        var kh = 1 - Math.exp(-dt * 2.2), kr = 1 - Math.exp(-dt * 1.6);
        bb._sy += (targetY - bb._sy) * kh; bb._sp += (targetPitch - bb._sp) * kr; bb._sr += (targetRoll - bb._sr) * kr;
        bb.m.position.y = bb._sy;
        bb.m.rotation.x = bb._sp;
        bb.m.rotation.z = bb._sr;
        bb.m.rotation.y = cf.ry + Math.sin(t * 0.23 + (cf.ph || 0)) * 0.01;   // gentle moored yaw drift
      }
      beaconMat.emissiveIntensity = 1.2 + Math.sin(t * 2.2) * 0.6;
      lamp.intensity = 14 + Math.sin(t * 3.1) * 1.2;
    },
    dispose: function () {
      scene.remove(group);
      for (var i = 0; i < disposables.length; i++) {
        var d = disposables[i];
        if (d.geometry) d.geometry.dispose();
        if (d.material) d.material.dispose();
      }
      waterGeo.dispose(); oceanMat.dispose();
      boats.length = 0;
      try { if (window.__worldOcean === api) delete window.__worldOcean; } catch (e) {}
    },
  };
  try { window.__worldOcean = api; } catch (e) {}   // probe/console hook
  return api;
};
