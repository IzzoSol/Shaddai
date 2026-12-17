/* world-volcano.js — EMBERFALL: the volcano realm (2D world-regions/volcano parity).
 *
 * FULL MAP (2026-09-21): outer-realm build in the NE. Everything here is EXISTING
 * shipped models — zero fal spend (realer assets come Thursday with the fal session):
 *   volcano-fortress (crater shelf centerpiece) · volcano-forge-tower · volcano-bridge
 *   volcano-gate (realm entrance, on the mountain pass) · volcano-ritual-circle
 *   volcano-dragon (perched above the fortress, slow menace-bob)
 * plus the lavaMat shader + ember particles ported from world3d.html.
 *
 * Integration (classic script, same pattern as world-ocean.js):
 *   <script src="/world-volcano.js"></script>
 *   worldVolcano = window.buildWorldVolcano({ THREE, scene, layout, loader });
 *   worldVolcano.update(t);   // each frame (lava scroll + embers + dragon sway)
 */
window.buildWorldVolcano = function (opts) {
  var THREE = opts.THREE, scene = opts.scene, layout = opts.layout || window.WORLD_LAYOUT;
  if (!THREE || !scene || !layout) return null;
  var b = (layout.biomes || []).find(function (x) { return x.id === 'volcano'; });
  if (!b) return null;

  var CX = b.center[0], CZ = b.center[1], RAD = b.radius || 170;
  var V4 = layout.mapVersion === 'v4';   // Map v4: the baked terrain volcano + canon lava channel (build_canon step 5) + flying dragons replace the v3 shelf/strips/lights/statue
  var group = new THREE.Group();
  group.name = 'world-volcano';
  scene.add(group);
  var disposables = [];
  var track = function (o) { disposables.push(o); return o; };

  // ── LAVA SHADER (ported from world3d.html lavaMat — uv-scroll fbm crust) ──
  var lavaMats = [];
  function makeLavaMat() {
    var m = new THREE.ShaderMaterial({
      fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { t: { value: 0 } }]),
      vertexShader: ['varying vec2 vUv;', '#include <fog_pars_vertex>',
        'void main(){ vUv=uv; vec4 mvPosition=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mvPosition;',
        '#include <fog_vertex>', '}'].join('\n'),
      fragmentShader: [
        'varying vec2 vUv; uniform float t;',
        '#include <fog_pars_fragment>',
        'float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}',
        'float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}',
        'float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n(p);p*=2.03;a*=.5;}return s;}',
        'void main(){ vec2 p=vUv*vec2(3.,14.); p.y-=t*.22; float f=fbm(p+fbm(p*1.6+t*.08)*1.6); float crust=smoothstep(.38,.58,f);',
        ' float hot=smoothstep(.70,.95,1.-f); vec3 lava=mix(vec3(.62,.07,.005),vec3(.98,.34,.03),smoothstep(.15,.55,1.-f)); lava=mix(lava,vec3(1.,.68,.20),hot*.45);',
        ' vec3 col=mix(lava*1.35,vec3(.05,.02,.012),crust); col+=vec3(1.,.42,.10)*hot*.35; col=min(col,vec3(1.1)); float edge=smoothstep(0.,.20,vUv.x)*smoothstep(1.,.80,vUv.x); col=mix(vec3(.05,.02,.012),col,mix(.2,1.,edge)); gl_FragColor=vec4(col,1.);',
        '#include <fog_fragment>', '}'].join('\n'),
    });
    lavaMats.push(m);
    return m;
  }

  // ── CRATER SHELF: obsidian plaza under the fortress (terrain case raises a plateau ~6.5) ──
  var shelf = new THREE.Mesh(
    track(new THREE.CircleGeometry(RAD * 0.52, 72)),
    track(new THREE.MeshStandardMaterial({ color: 0x1a0d08, roughness: 0.55, metalness: 0.3, emissive: 0x2a0a00, emissiveIntensity: 0.55 })));
  shelf.rotation.x = -Math.PI / 2;
  shelf.position.set(CX, 6.56, CZ);
  shelf.receiveShadow = true;
  if (!V4) group.add(shelf);

  // ── LAVA CHANNELS: 4 uv-scroll strips radiating off the shelf (like world3d buildVolcano) ──
  var lavaLights = [];
  [[0.3, RAD * 0.62, RAD * 0.22], [2.5, RAD * 0.72, RAD * 0.20], [4.4, RAD * 0.68, RAD * 0.24], [5.6, RAD * 0.62, RAD * 0.17]]
    .forEach(function (cfg) {
      if (V4) return;   // v4: no flat strips / 400-intensity point lights (perf + they float over the real relief)
      var a = cfg[0], len = cfg[1], w = cfg[2];
      var m = new THREE.Mesh(track(new THREE.PlaneGeometry(w, len)), makeLavaMat());
      m.rotation.x = -Math.PI / 2; m.rotation.z = a;
      var rr = RAD * 0.52 + len / 2;
      m.position.set(CX + Math.sin(a) * rr, 6.6, CZ + Math.cos(a) * rr);
      group.add(m);
      var l = new THREE.PointLight(0xff5a1a, 400, 90, 1.7);
      l.position.set(m.position.x, 10, m.position.z);
      group.add(l);
      lavaLights.push(l);
    });

  // ── EMBERS — 500 additive points drifting over the crater (ported from world3d) ──
  var embers = (function () {
    var n = 180, g = new THREE.BufferGeometry(), a = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) {
      var _er = Math.sqrt(Math.random()) * RAD * 0.27, _ea = Math.random() * Math.PI * 2;
      a[i * 3] = Math.cos(_ea) * _er;
      a[i * 3 + 1] = Math.random() * RAD * 0.045;
      a[i * 3 + 2] = Math.sin(_ea) * _er;
    }
    g.setAttribute('position', new THREE.BufferAttribute(a, 3));
    var p = new THREE.Points(g, track((typeof WorldVFX !== 'undefined' && WorldVFX.softPointsMaterial) ? WorldVFX.softPointsMaterial(THREE, { color: 0xff7a2a, size: 0.25, opacity: 0.55, additive: true }) : new THREE.PointsMaterial({
      color: 0xff7a2a, size: 0.25, transparent: true, opacity: 0.55,
      depthWrite: false, blending: THREE.AdditiveBlending,
    })));
    p.position.set(CX, 6.5, CZ);
    group.add(p);
    return p;
  })();

  // ── MOUNTAIN SKYLINE + CRATER + LAVA + STAIRS (2026-12-05 rebuild) ───────
  // Rocky displaced peaks ring the caldera; a lathe crater bowl holds a lava
  // lake; lava runs in dark carved channels to crust-ringed pools; a wide
  // stone stairway with landings climbs the city-side rim.
  var _H = function (x, z) {
    var h = (opts.heightAt ? opts.heightAt(x, z) : 6.5);
    return (typeof h === 'number' && isFinite(h)) ? h : 6.5;
  };
  // Anchor the caldera to the REAL baked summit, not the wedge centroid:
  // scan the heightfield for the highest ground inside the wedge (2026-12-05
  // audit: centroid anchoring floated the crater ~189 m off the mountain).
  var SX = CX, SZ = CZ, summitY = _H(CX, CZ);
  for (var _sx = -20; _sx <= 20; _sx++) for (var _sz = -20; _sz <= 20; _sz++) {
    var _px = CX + _sx * RAD * 0.048, _pz = CZ + _sz * RAD * 0.048;
    if (Math.hypot(_px - CX, _pz - CZ) > RAD * 0.98) continue;
    var _py = _H(_px, _pz);
    if (_py > summitY) { summitY = _py; SX = _px; SZ = _pz; }
  }
  var _rimH0 = RAD * 0.085;
  var _baseY = summitY - _rimH0 * 0.55;   // bowl seated INTO the peak, rim above it
  embers.position.set(SX, _baseY + _rimH0 * 0.15, SZ);
  var _stats = { peaks: 0, lavaSegs: 0, lavaPools: 0, stairSteps: 0, crater: 0 };
  {
    var _distC = Math.hypot(SX, SZ) || 1;
    var _ux = -SX / _distC, _uz = -SZ / _distC;            // summit → city
    var _stairA = Math.atan2(_uz, _ux);
    var _seed = function (n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
    var rockMat = track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.05, flatShading: true, emissive: 0x1d0500, emissiveIntensity: 0.38 }));
    var crustMat = track(new THREE.MeshStandardMaterial({ color: 0x140a06, roughness: 0.9, metalness: 0.05, emissive: 0x1c0500, emissiveIntensity: 0.4 }));
    // Irregular rocky peak: displaced cone stack with vertex-colour rock shading.
    var _makePeak = function (rad, hgt, seed) {
      var geo = new THREE.ConeGeometry(rad, hgt, 13, 7);
      var pos = geo.attributes.position;
      var col = new Float32Array(pos.count * 3);
      var cDark = [0.045, 0.03, 0.025], cMid = [0.11, 0.075, 0.055], cAsh = [0.24, 0.19, 0.15], cWarm = [0.16, 0.06, 0.025];
      for (var vi = 0; vi < pos.count; vi++) {
        var vx = pos.getX(vi), vy = pos.getY(vi), vz = pos.getZ(vi);
        var t = (vy + hgt / 2) / hgt;                       // 0 base → 1 summit
        var ang = Math.atan2(vz, vx);
        var ridge = Math.sin(ang * 3 + seed * 6.28) * 0.55 + Math.sin(ang * 6 - seed * 4.1) * 0.35 + Math.sin(ang * 9 + seed * 2.3) * 0.2;
        var disp = 1 + ridge * 0.52 * (1 - t * 0.5) + (_seed(seed * 91 + Math.round(ang * 10) * 7 + Math.round(t * 7)) - 0.5) * 0.30;
        pos.setX(vi, vx * disp + Math.sin(seed * 9.4) * rad * 0.16 * t);
        pos.setZ(vi, vz * disp + Math.cos(seed * 7.7) * rad * 0.16 * t);
        pos.setY(vi, vy + (_seed(seed * 57 + Math.round(ang * 10)) - 0.5) * hgt * 0.09 * (1 - t));
        var c = t > 0.82 ? cAsh : (t > 0.42 ? cMid : cDark);
        if (t < 0.2 && _seed(seed * 31 + vi) > 0.55) c = cWarm;
        // finish pass: warm rim feel on the sun side, ash streaks, dark crevices
        var sunFace = Math.max(0, Math.cos(ang - 0.8)) * (0.35 + 0.65 * t);
        var streak = _seed(seed * 13 + Math.round(ang * 8) * 3 + Math.round(t * 5));
        var crev = ridge < -0.35 ? 0.55 : 1;
        var ashMix = (streak > 0.78 && t > 0.3) ? 0.5 : 0;
        col[vi * 3] = (c[0] * (1 - ashMix) + cAsh[0] * ashMix + 0.10 * sunFace) * crev;
        col[vi * 3 + 1] = (c[1] * (1 - ashMix) + cAsh[1] * ashMix + 0.045 * sunFace) * crev;
        col[vi * 3 + 2] = (c[2] * (1 - ashMix) + cAsh[2] * ashMix + 0.012 * sunFace) * crev;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo = geo.toNonIndexed();                             // faceted rock faces
      geo.computeVertexNormals();
      return track(geo);
    };
    // Ground-conforming disc (2026-12-05 keep-working T6/T7): flat discs
    // floated on the downhill side of every slope they crossed. Vertices sit
    // on _H at their own world position, with a skirt ring below the rim so
    // the rendered LOD chord can never open a gap under the edge.
    var _discGeo = function (cx, cz, radius, yOff, skirt, innerR) {
      var rings = innerR ? [innerR, (innerR + radius) / 2, radius] : [0, radius * 0.3, radius * 0.55, radius * 0.78, radius * 0.92, radius];
      var SEG = 28, pos = [], col = [], idx = [];
      rings.forEach(function (rr, ri) {
        for (var si = 0; si <= SEG; si++) {
          var a = si / SEG * Math.PI * 2, x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
          pos.push(x, _H(x, z) + yOff, z);
          var m = Math.min(1, (rr / radius) * 1.15);
          col.push(0.30 * (1 - m) + 0.07 * m, 0.24 * (1 - m) + 0.04 * m, 0.18 * (1 - m) + 0.025 * m);
        }
      });
      var skirtBase = pos.length / 3;
      for (var sj = 0; sj <= SEG; sj++) {
        var a2 = sj / SEG * Math.PI * 2, x2 = cx + Math.cos(a2) * radius, z2 = cz + Math.sin(a2) * radius;
        pos.push(x2, _H(x2, z2) + yOff - skirt, z2);
        col.push(0.07, 0.04, 0.025);
      }
      var W = SEG + 1;
      for (var ri2 = 0; ri2 + 1 < rings.length; ri2++) for (var sj2 = 0; sj2 < SEG; sj2++) {
        var a3 = ri2 * W + sj2, b3 = a3 + W;
        if (ri2 === 0 && !innerR) { idx.push(a3, b3 + 1, b3); } else { idx.push(a3, a3 + 1, b3, a3 + 1, b3 + 1, b3); }
      }
      var rimBase = (rings.length - 1) * W;
      for (var sj3 = 0; sj3 < SEG; sj3++) idx.push(rimBase + sj3, rimBase + sj3 + 1, skirtBase + sj3, rimBase + sj3 + 1, skirtBase + sj3 + 1, skirtBase + sj3);
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
      geo.setIndex(idx); geo.computeVertexNormals();
      return track(geo);
    };
    var _footMin = function (cx, cz, r) {
      var m = _H(cx, cz);
      for (var fi = 0; fi < 12; fi++) { var a = fi / 12 * Math.PI * 2, h = _H(cx + Math.cos(a) * r, cz + Math.sin(a) * r); if (h < m) m = h; }
      return m;
    };
    var _ashMat = track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97, metalness: 0.02, emissive: 0x140400, emissiveIntensity: 0.3 }));
    var NP = 24;
    for (var pi = 0; pi < NP; pi++) {
      var pa = (pi / NP) * Math.PI * 2 + 0.11;
      var dA = Math.abs(pa - _stairA); if (dA > Math.PI) dA = Math.PI * 2 - dA;
      if (dA < 0.12) continue;                              // keep the stair pass clear
      var pr = RAD * (0.62 + 0.045 * Math.sin(pi * 2.7));
      var px = SX + Math.cos(pa) * pr, pz = SZ + Math.sin(pa) * pr;
      if (_H(px, pz) < summitY * 0.35) continue;            // no cones on lowland flats
      var ph = RAD * (0.15 + 0.08 * (0.5 + 0.5 * Math.sin(pi * 3.9 + 1.2)));
      var peakG = new THREE.Group();
      var main = new THREE.Mesh(_makePeak(RAD * 0.105, ph, pi + 1), rockMat);
      main.castShadow = true; main.name = 'emberfall-peak';
      peakG.add(main);
      var spur = new THREE.Mesh(_makePeak(RAD * 0.06, ph * 0.55, pi + 40), rockMat);
      spur.position.set(RAD * 0.07, -ph * 0.22, RAD * 0.03); spur.castShadow = true;
      peakG.add(spur);
      var apron = new THREE.Mesh(_discGeo(px, pz, RAD * 0.15, 0.5, 14), _ashMat);
      apron.name = 'emberfall-apron'; apron.receiveShadow = true;
      group.add(apron);
      peakG.position.set(px, _footMin(px, pz, RAD * 0.14) + ph * 0.5 - 2, pz);   // cone base buried to the footprint low edge, not the centre sample (T6)
      peakG.rotation.y = pi * 0.7;
      group.add(peakG); _stats.peaks++;
    }
    // Crater bowl with real depth: lathe profile from outer rim down to the lake.
    var _cr = RAD * 0.30, _rimH = RAD * 0.085;
    var _prof = [];
    [[1.0, 0.0], [0.94, 0.55], [0.86, 1.0], [0.76, 0.88], [0.62, 0.42], [0.48, 0.12], [0.30, 0.04], [0.0, 0.02]].forEach(function (p) {
      _prof.push(new THREE.Vector2(Math.max(p[0] * _cr, 0.001), p[1] * _rimH));
    });
    var _cgeo = new THREE.LatheGeometry(_prof, 30);
    (function () {                                          // break the lathe smoothness into rock
      var cp = _cgeo.attributes.position, cc = new Float32Array(cp.count * 3);
      for (var ci = 0; ci < cp.count; ci++) {
        var cx = cp.getX(ci), cy0 = cp.getY(ci), cz = cp.getZ(ci);
        var ang = Math.atan2(cz, cx), rr = Math.hypot(cx, cz);
        var wob = 1 + (Math.sin(ang * 5 + 1.3) * 0.5 + Math.sin(ang * 9 - 0.7) * 0.3) * 0.10;
        cp.setX(ci, cx * wob); cp.setZ(ci, cz * wob);
        cp.setY(ci, cy0 + (Math.sin(ang * 7 + 2.1) * 0.5 + (_seed(Math.round(ang * 12) * 3 + Math.round(rr)) - 0.5)) * _rimH * 0.14 * (cy0 / _rimH));
        if (rr > _cr * 0.9) {   // outer rim ring hugs the terrain: no floating bowl edge on the downhill flank (T6)
          var gLocal = _H(SX + cx * wob, SZ + cz * wob) - _baseY;
          if (cp.getY(ci) > gLocal - 2) cp.setY(ci, gLocal - 2);
        }
        var cy = cy0 / _rimH;
        var c = cy > 0.8 ? [0.22, 0.17, 0.13] : (cy > 0.35 ? [0.11, 0.07, 0.05] : [0.06, 0.035, 0.025]);
        var innerGlow = (rr < _cr * 0.55) ? (1 - rr / (_cr * 0.55)) : 0;   // lava-lit inner bowl
        var rimSun = Math.max(0, Math.cos(ang - 0.8)) * (cy > 0.75 ? 1 : 0.3);
        cc[ci * 3] = c[0] + 0.16 * innerGlow + 0.07 * rimSun;
        cc[ci * 3 + 1] = c[1] + 0.05 * innerGlow + 0.03 * rimSun;
        cc[ci * 3 + 2] = c[2] + 0.008 * rimSun;
      }
      _cgeo.setAttribute('color', new THREE.BufferAttribute(cc, 3));
      _cgeo = _cgeo.toNonIndexed(); _cgeo.computeVertexNormals();
    })();
    var crater = new THREE.Mesh(track(_cgeo), rockMat);
    for (var rki = 0; rki < 9; rki++) {                     // rim rocks
      var rka = (rki / 9) * Math.PI * 2 + 0.4;
      var rk = new THREE.Mesh(_makePeak(RAD * 0.035, RAD * 0.06, rki + 80), rockMat);
      rk.position.set(SX + Math.cos(rka) * _cr * 0.88, _baseY + _rimH * 0.92, SZ + Math.sin(rka) * _cr * 0.88);
      rk.castShadow = true; rk.name = 'emberfall-peak';
      group.add(rk); _stats.peaks++;
    }
    crater.position.set(SX, _baseY, SZ);
    crater.castShadow = true; crater.receiveShadow = true; crater.name = 'emberfall-crater';
    group.add(crater); _stats.crater++;
    var lake = new THREE.Mesh(track(new THREE.CircleGeometry(_cr * 0.46, 36)), makeLavaMat());
    lake.rotation.x = -Math.PI / 2;
    lake.position.set(SX, _baseY + _rimH * 0.10, SZ);
    lake.name = 'emberfall-lava-pool';
    group.add(lake); _stats.lavaPools++;
    var lakeLight = new THREE.PointLight(0xff5a1a, 1400, RAD * 1.25, 1.8); lakeLight.userData.base = 1400;
    lakeLight.position.set(SX, _baseY + _rimH * 0.5, SZ);
    group.add(lakeLight); lavaLights.push(lakeLight);
    // Lava flows in carved dark channels, crater rim to crust-ringed pools.
    // Channels and pools are ground-conforming ribbons/discs (2026-12-05
    // T7): the old flat boxes/discs floated on cross-slopes.
    var _ribbonGeo = function (pts, halfW, yOff, skirt) {
      var pos = [], idx = [], CROSS = [-1, -0.5, 0, 0.5, 1];
      pts.forEach(function (p, pi3) {
        var q = pts[Math.min(pi3 + 1, pts.length - 1)], o = pts[Math.max(pi3 - 1, 0)];
        var dx = q[0] - o[0], dz = q[1] - o[1], dl = Math.hypot(dx, dz) || 1;
        var nx = -dz / dl, nz = dx / dl, taper = 1 - (pi3 / Math.max(1, pts.length - 1)) * 0.45;
        CROSS.forEach(function (c) {
          var x = p[0] + nx * halfW * taper * c, z = p[1] + nz * halfW * taper * c;
          pos.push(x, _H(x, z) + yOff, z);
        });
        [-1, 1].forEach(function (sd) {
          var x = p[0] + nx * halfW * taper * sd, z = p[1] + nz * halfW * taper * sd;
          pos.push(x, _H(x, z) + yOff - skirt, z);
        });
      });
      var W = CROSS.length + 2;
      for (var pi4 = 0; pi4 + 1 < pts.length; pi4++) {
        for (var ci2 = 0; ci2 + 1 < CROSS.length; ci2++) {
          var a3 = pi4 * W + ci2, b3 = a3 + W;
          idx.push(a3, b3, a3 + 1, a3 + 1, b3, b3 + 1);
        }
        var l0 = pi4 * W, l1 = l0 + W;
        idx.push(l0, l0 + 5, l1, l0 + 5, l1 + 5, l1);
        idx.push(l0 + 4, l1 + 4, l0 + 6, l0 + 6, l1 + 4, l1 + 6);
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
      geo.setIndex(idx); geo.computeVertexNormals();
      return track(geo);
    };
    [0.7, 2.4, 4.5].forEach(function (fa) {
      var SEG = 36, pts = [];
      for (var si = 0; si <= SEG; si++) {
        var r0 = _cr * 0.9 + (RAD * 0.78 - _cr * 0.9) * (si / SEG);
        var a0 = fa + Math.sin(si * 0.6 + fa * 3) * 0.055;
        pts.push([SX + Math.cos(a0) * r0, SZ + Math.sin(a0) * r0]);
      }
      var bed = new THREE.Mesh(_ribbonGeo(pts, RAD * 0.0375, 0.55, 10), crustMat);
      bed.name = 'emberfall-lava-channel'; bed.receiveShadow = true;
      group.add(bed);
      var seg = new THREE.Mesh(_ribbonGeo(pts, RAD * 0.024, 0.9, 10), makeLavaMat());
      seg.name = 'emberfall-lava-flow';
      group.add(seg); _stats.lavaSegs += SEG;
      var bx = SX + Math.cos(fa) * RAD * 0.80, bz = SZ + Math.sin(fa) * RAD * 0.80;
      var ring = new THREE.Mesh(_discGeo(bx, bz, RAD * 0.105, 0.45, 12, RAD * 0.075), crustMat);
      ring.name = 'emberfall-pool-ring'; ring.receiveShadow = true;
      group.add(ring);
      var pool = new THREE.Mesh(_discGeo(bx, bz, RAD * 0.078, 0.8, 12), makeLavaMat());
      pool.name = 'emberfall-lava-pool';
      group.add(pool); _stats.lavaPools++;
    });
    // Wide stone stairway with landings up the city-side rim.
    var stairMat = track(new THREE.MeshStandardMaterial({ color: 0xa87c55, roughness: 0.78, metalness: 0.06, emissive: 0xff5a1a, emissiveIntensity: 0.07 }));
    var stairMatB = track(new THREE.MeshStandardMaterial({ color: 0x8a5f3d, roughness: 0.82, metalness: 0.06, emissive: 0xff5a1a, emissiveIntensity: 0.05 }));
    var wallMat = track(new THREE.MeshStandardMaterial({ color: 0x6b4a33, roughness: 0.88, metalness: 0.05, emissive: 0x1c0500, emissiveIntensity: 0.35 }));
    // Stairway descends FROM the crater rim: fixed-rise profile, tall grounded
    // treads, monotonic descent until it meets the terrain (2026-12-05 audit:
    // the old run ended ~122 m below the crater it was meant to reach).
    var _rimY = _baseY + _rimH;
    var _stepY = _rimY;
    var _spacing = RAD * 0.011;
    for (var ti = 0; ti < 240; ti++) {
      var tr = _cr * 0.92 + ti * _spacing;
      if (tr > RAD * 1.05) break;
      var tx = SX + _ux * tr, tz = SZ + _uz * tr;
      var groundY = _H(tx, tz);
      _stepY = Math.min(_stepY - 3.4, Math.max(groundY + 1.2, _stepY - 11));
      if (_stepY > groundY + 12) _stepY = groundY + 12;   // cap pier height: stair tracks terrain, never a tall slab
      if (ti === 0) _stepY = _rimY - 1.2;
      var landing = (ti % 16 === 15);
      // Tread mass seated to the footprint low edge across its width, piers
      // and side walls grounded at their own ground (2026-12-05 T6/T7):
      // centre-sample seating floated the downhill edge of every wide tread.
      var gMinT = groundY;
      [-0.0375, -0.018, 0.018, 0.0375].forEach(function (off) {
        var hh = _H(tx - _uz * off * RAD, tz + _ux * off * RAD); if (hh < gMinT) gMinT = hh;
      });
      var treadH = Math.max(1.7, _stepY - gMinT + 1.5);
      var tread = new THREE.Mesh(track(new THREE.BoxGeometry(RAD * 0.075, treadH, RAD * (landing ? 0.03 : 0.0135))), (ti % 2 ? stairMatB : stairMat));
      tread.position.set(tx, _stepY - treadH / 2, tz);
      tread.rotation.y = Math.atan2(_ux, _uz);
      tread.castShadow = true; tread.receiveShadow = true; tread.name = 'emberfall-stair';
      group.add(tread); _stats.stairSteps++;
      var stringer = new THREE.Mesh(track(new THREE.BoxGeometry(RAD * 0.05, Math.max(0.8, _stepY - gMinT + 1.0), _spacing * 1.1)), wallMat);
      stringer.position.set(tx, _stepY - Math.max(0.8, _stepY - gMinT + 1.0) / 2 - 0.4, tz);
      stringer.rotation.y = Math.atan2(_ux, _uz);
      stringer.receiveShadow = true;
      group.add(stringer);
      if (ti % 4 === 0) {
        [-1, 1].forEach(function (pside) {
          var pox = -_uz * pside * RAD * 0.028, poz = _ux * pside * RAD * 0.028;
          var pierGround = _H(tx + pox, tz + poz);
          var pierH = Math.max(1.5, _stepY - pierGround + 2.0);
          var pier = new THREE.Mesh(track(new THREE.BoxGeometry(RAD * 0.012, pierH, RAD * 0.009)), wallMat);
          pier.position.set(tx + pox, _stepY - pierH / 2 - 0.8, tz + poz);
          pier.rotation.y = Math.atan2(_ux, _uz);
          pier.castShadow = true; pier.receiveShadow = true;
          group.add(pier);
        });
      }
      if (ti % 4 === 0) [-1, 1].forEach(function (side) {
        var ox = -_uz * side * RAD * 0.042, oz = _ux * side * RAD * 0.042;
        var drop = Math.min(24, Math.max(0, _stepY - _H(tx + ox, tz + oz)));
        var wall = new THREE.Mesh(track(new THREE.BoxGeometry(1.6, 4.2 + drop, RAD * 0.014)), wallMat);
        wall.position.set(tx + ox, _stepY + 0.8 - drop / 2, tz + oz);
        wall.rotation.y = Math.atan2(_ux, _uz);
        wall.castShadow = true; wall.receiveShadow = true;
        group.add(wall);
      });
      if (_stepY <= groundY + 1.4 && ti > 10) break;   // met the terrain: stair complete
    }
  }

  // ── MODELS — every shipped volcano asset, seated on the crater shelf/rim ──
  // MAP v2: the master realm-model list in world-layout.js (real sizes) wins; the literal below is the v1 fallback
  var MODELS = (layout.realmModelsFor && layout.realmModelsFor('volcano').length) ? layout.realmModelsFor('volcano').map(function (m) {
    return { id: m.id, w: m.w, x: m.x, z: m.z, y: m.y || 0, ry: m.ry || 0, anim: m.anim, url: m.url };
  }).filter(function (m) { return !(V4 && m.id === 'volcano-dragon'); }) : [
    { id: 'volcano-fortress',     w: RAD * 0.62, x: CX,                 z: CZ,                 y: 6.6,  ry: 0.26 },
    { id: 'volcano-forge-tower',  w: RAD * 0.40, x: CX - RAD * 0.52,    z: CZ + RAD * 0.30,    y: 6.6,  ry: -0.4 },
    { id: 'volcano-ritual-circle',w: RAD * 0.30, x: CX + RAD * 0.56,    z: CZ - RAD * 0.34,    y: 6.6,  ry: 0.9 },
    { id: 'volcano-dragon',       w: RAD * 0.55, x: CX + RAD * 0.18,    z: CZ + RAD * 0.10,    y: 26,   ry: -2.2, anim: 'dragon' },
    { id: 'volcano-bridge',       w: RAD * 0.34, x: CX + RAD * 0.86,    z: CZ + RAD * 0.62,    y: 0,    ry: 0.7 },
    { id: 'volcano-gate',         w: RAD * 0.30, x: CX * 0.86,          z: CZ * 0.86,          y: 0,    ry: 2.4 }, // on the SW approach
  ];
  var placed = [];
  var dragonMesh = null;

  function fit(m, w) {
    var box = new THREE.Box3().setFromObject(m);
    var sz = box.getSize(new THREE.Vector3());
    var len = Math.max(sz.x, sz.z, 0.001);
    m.scale.multiplyScalar(w / len);
    var box2 = new THREE.Box3().setFromObject(m);
    return -box2.min.y;
  }

  function mountModel(cfg, m, fromGLB) {
    if (fromGLB) m.traverse(function (o) {
      if (o.isMesh && o.material && o.material.map) o.material.map.colorSpace = THREE.SRGBColorSpace;
    });
    var yOff = fit(m, cfg.w);
    m.name = 'volcano-' + cfg.id;
    // Seat on the footprint MINIMUM height so steep footprints never float a corner
    var gH = cfg.y || 0;
    if (opts.heightAt) {
      gH = opts.heightAt(cfg.x, cfg.z);
      var _fr = (cfg.w || 20) * 0.3;
      [[_fr, 0], [-_fr, 0], [0, _fr], [0, -_fr]].forEach(function (o) {
        var _hh = opts.heightAt(cfg.x + o[0], cfg.z + o[1]);
        if (typeof _hh === 'number' && isFinite(_hh) && _hh < gH) gH = _hh;
      });
    }
    m.position.set(cfg.x, (opts.heightAt ? gH + (cfg.anim === 'dragon' ? (cfg.y || 0) : 0) : gH) + yOff, cfg.z);
    m.rotation.y = cfg.ry || 0;
    group.add(m);
    placed.push({ m: m, cfg: cfg });
    if (window.__registerPlaceable) window.__registerPlaceable('realm:volcano:' + cfg.id, m, { source: 'world-layout.js realmModels', realm: 'volcano', id: cfg.id });
    if (cfg.anim === 'dragon') { dragonMesh = m; m.userData.baseY = m.position.y; }
  }

  function fallback(cfg) {
    var g = new THREE.Group();
    var core = new THREE.Mesh(track(new THREE.BoxGeometry(cfg.w * 0.4, cfg.w * 0.5, cfg.w * 0.4)),
      track(new THREE.MeshStandardMaterial({ color: 0x1a0d0a, roughness: 0.6, metalness: 0.4, emissive: 0xff3a10, emissiveIntensity: 0.18 })));
    core.position.y = cfg.w * 0.25; g.add(core);
    return g;
  }

  if (opts.loader) {
    MODELS.forEach(function (cfg) {
      opts.loader.load(cfg.url || ('/assets/models/' + cfg.id + '.glb'), function (g) { mountModel(cfg, g.scene, true); },
        undefined, function () { mountModel(cfg, fallback(cfg), false); });
    });
  } else {
    MODELS.forEach(function (cfg) { mountModel(cfg, fallback(cfg), false); });
  }

  var api = {
    group: group,
    center: [CX, CZ],
    stats: _stats,
    update: function (t) {
      for (var i = 0; i < lavaMats.length; i++) lavaMats[i].uniforms.t.value = t;
      embers.rotation.y = t * 0.05;
      embers.position.y = _baseY + _rimH0 * 0.15 + Math.sin(t * 0.4) * 0.8;
      if (dragonMesh) {                       // slow menace-sway over the fortress
        dragonMesh.rotation.y = -2.2 + Math.sin(t * 0.18) * 0.35;
        dragonMesh.position.y = (dragonMesh.userData.baseY || 26) + Math.sin(t * 0.5) * 1.4;
      }
      for (var j = 0; j < lavaLights.length; j++) { var lb = lavaLights[j].userData.base || 400; lavaLights[j].intensity = lb + Math.sin(t * 2.1 + j) * lb * 0.18; }
    },
    dispose: function () {
      scene.remove(group);
      disposables.forEach(function (d) { if (d.geometry) d.geometry.dispose(); if (d.material) d.material.dispose(); });
      lavaMats.forEach(function (m) { m.dispose(); });
      try { if (window.__worldVolcano === api) delete window.__worldVolcano; } catch (e) {}
    },
  };
  try { window.__worldVolcano = api; } catch (e) {}
  return api;
};
