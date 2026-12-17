/* world-reef.js — the REEF STATION (reference: reef clip d93016…): white clearcoat pods, glass band, wooden deck,
 * gold rail, pier piles. Built in code, attached to the existing ocean (no second ocean), budget 32 draws.
 * Finish polish (2026-11-30): gold pod base rings, glass-band mullions + gold band rims, gem finials,
 * gold deck trim, instanced deck planking, framed glazed pod doors + gold portholes, and animated
 * foam collars where the piles meet the water — update(t) pulses the foam inside bounded foamPulse limits.
 * Loop 2 close-detail pass: baked pod panel/shading bands on the fallback dome, instanced meridian
 * panel seams, deeper door casing/handle/transom trim, tangent-seated portholes with gaskets, and
 * secondary foam flecks at pile waterlines (same foam draw).
 *   var r = WorldReef.create({ THREE, scene, U, x, z, waterY(x,z)->y|null, groundY?(x,z)->y, rot? });
 *   r.group · r.draws (count) · r.update(t) (foam pulse) · r.dispose()
 * All sizes are in METRES; U = world units per metre (the host's V4_U). Materials are reused, nothing per frame.
 * UMD: window.WorldReef or module.exports. */
(function (root) {
  'use strict';
  var PODS = [   // [dx, dz, radiusM, height offset M] — a loose ring of five pods around a centre
    [0, 0, 22, 0], [-38, -14, 16, 0.4], [36, -18, 17, 0.2], [-22, 30, 14, 0.6], [30, 28, 15, 0.3]
  ];
  var DECK_M = 60, DECK_T = 1.2, PILE_N = 8, PILE_R = 0.9;

  // pure: foam collar pulse — every term bounded (scale 0.86..1.14, lift ±0.04 m, opacity
  // 0.33..0.57) so the waterline motion can never overshoot, whatever t arrives.
  function foamPulse(t, ph) {
    t = +t || 0; ph = +ph || 0;
    return { scale: 1 + Math.sin(t * 1.3 + ph) * 0.14, lift: Math.sin(t * 0.9 + ph) * 0.04, opacity: 0.45 + Math.sin(t * 0.7) * 0.12 };
  }

  function create(o) {
    var THREE = o.THREE, U = o.U || 1, cx = o.x || 0, cz = o.z || 0;
    var water = o.waterY || function () { return 0; };
    var g = new THREE.Group(); g.name = 'reef-station';
    var draws = 0;

    // Materials (shared; reused for every pod so the draw count stays flat)
    var white = new THREE.MeshPhysicalMaterial({ color: 0xf2f6f9, roughness: 0.42, clearcoat: 0.75, clearcoatRoughness: 0.16, specularIntensity: 0.7, specularColor: 0xdff4ff });
    var glass = new THREE.MeshPhysicalMaterial({ color: 0x9fd8e8, roughness: 0.04, transparent: true, opacity: 0.38, depthWrite: false, emissive: 0x0a2e3a, emissiveIntensity: 0.5 });
    var wood = new THREE.MeshStandardMaterial({ color: 0xa7774a, roughness: 0.8 });
    var gold = new THREE.MeshStandardMaterial({ color: 0xd4b46a, metalness: 0.85, roughness: 0.3, emissive: 0x2a1e08, emissiveIntensity: 0.55 });   // warm emissive floor so the metal reads gold even without an env map
    var seam = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.48, metalness: 0.18 });   // instance colours carry the seam tints
    var pile = new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.6 });
    var foamMat = new THREE.MeshBasicMaterial({ color: 0xeafcff, transparent: true, opacity: 0.55, depthWrite: false });

    // Surface height at a point: the water surface if it's water, else the ground (or 0)
    function surfaceAt(x, z) { var w = water(x, z); if (w != null) return w; return o.groundY ? o.groundY(x, z) : 0; }
    var baseY = surfaceAt(cx, cz) + 1.2 * U;   // deck sits 1.2 m above the surface at the centre

    // Pods: sphere scaled to a flattened dome (1 x 0.45 x 1), radius in metres
    // o.podGeometry = a hero pod from Blender (assets/reef/reef-pod.glb, 2 m wide, already flattened to 0.45 m tall):
    // it is scaled uniformly by radius; the code sphere is the fallback and is flattened here instead.
    var podGeo = o.podGeometry || new THREE.SphereGeometry(1, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    var heroPod = !!o.podGeometry;
    var podMat = white;
    if (heroPod) {   // Loop 3: equivalent band/seam reads on the hero GLB path via shader bands from local position — GLB geometry (positions/attributes) untouched, zero extra draws
      var hPos = podGeo.getAttribute('position'), hMinY = Infinity, hMaxY = -Infinity, hRad = 0;
      for (var hi2 = 0; hi2 < hPos.count; hi2++) { var hy = hPos.getY(hi2); if (hy < hMinY) hMinY = hy; if (hy > hMaxY) hMaxY = hy; var hr = Math.hypot(hPos.getX(hi2), hPos.getZ(hi2)); if (hr > hRad) hRad = hr; }
      podMat = white.clone();
      podMat.userData.heroBands = true;
      podMat.onBeforeCompile = function (sh) {
        sh.uniforms.uPodMinY = { value: hMinY }; sh.uniforms.uPodMaxY = { value: hMaxY };
        sh.vertexShader = 'varying vec3 vPodLocal;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vPodLocal = position;');
        sh.fragmentShader = 'varying vec3 vPodLocal;\nuniform float uPodMinY;\nuniform float uPodMaxY;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n { float py01 = clamp((vPodLocal.y - uPodMinY) / max(uPodMaxY - uPodMinY, 0.0001), 0.0, 1.0); float pf = fract(atan(vPodLocal.z, vPodLocal.x) / 0.5235988); float panelK = (pf < 0.055 || pf > 0.945) ? 0.78 : 1.0; float bandK = py01 < 0.12 ? 0.88 : (py01 > 0.82 ? 1.0 : 0.94 + 0.06 * sin(py01 * 3.1415927)); float pv = min(panelK * bandK, 1.0); diffuseColor.rgb *= vec3(pv * 0.96, pv * 0.99, pv); }');
      };
      podMat.customProgramCacheKey = function () { return 'reef-hero-pod-bands'; };
    }
    if (!heroPod) {   // baked panel/shading bands on the fallback dome: zero extra draws, close surfaces stop reading flat white
      var pPos = podGeo.getAttribute('position'), pCols = new Float32Array(pPos.count * 3), pCol = new THREE.Color();
      for (var pci = 0; pci < pPos.count; pci++) {
        var pvx = pPos.getX(pci), pvy = pPos.getY(pci), pvz = pPos.getZ(pci);
        var pf = ((Math.atan2(pvz, pvx) / (Math.PI / 6)) % 1 + 1) % 1;
        var panelK = (pf < 0.055 || pf > 0.945) ? 0.78 : 1;
        var bandK = pvy < 0.12 ? 0.88 : (pvy > 0.82 ? 1.0 : 0.94 + 0.06 * Math.sin(pvy * Math.PI));
        var pv = Math.min(1, panelK * bandK);
        pCol.setRGB(pv * 0.96, pv * 0.99, pv);
        pCols[pci * 3] = pCol.r; pCols[pci * 3 + 1] = pCol.g; pCols[pci * 3 + 2] = pCol.b;
      }
      podGeo.setAttribute('color', new THREE.BufferAttribute(pCols, 3));
      white.vertexColors = true;
    }
    PODS.forEach(function (p) {
      var m = new THREE.Mesh(podGeo, podMat);
      m.scale.set(p[2] * U, (heroPod ? p[2] : 0.45 * p[2]) * U, p[2] * U);
      m.position.set(cx + p[0] * U, baseY + p[3] * U, cz + p[1] * U);
      m.castShadow = false; m.receiveShadow = false; g.add(m); draws++;
      // glass band: a thin ring of glass around each pod's waist
      var band = new THREE.Mesh(new THREE.CylinderGeometry(p[2] * U * 1.01, p[2] * U * 1.01, 1.4 * U, 28, 1, true), glass);
      band.position.set(m.position.x, m.position.y + 0.3 * p[2] * U * 0.45, m.position.z); g.add(band); draws++;
    });

    // Pod dressing (instanced, one draw each): gold base ring at each pod's waterline foot,
    // mullion posts around the glass band so the band reads as framed glazing, gem finial on top.
    var ringGeo = new THREE.TorusGeometry(1, 0.05, 5, 32); ringGeo.rotateX(Math.PI / 2);
    var baseRings = new THREE.InstancedMesh(ringGeo, gold, PODS.length); baseRings.name = 'reef-pod-rings';
    var MULL_PER = 12;
    var mullions = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16 * U, 1.5 * U, 0.16 * U), pile, PODS.length * MULL_PER); mullions.name = 'reef-glass-mullions';
    var finials = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.7 * U), gold, PODS.length); finials.name = 'reef-pod-finials';
    var fm = new THREE.Matrix4(), fq = new THREE.Quaternion(), fe = new THREE.Euler(), fv = new THREE.Vector3(), fs = new THREE.Vector3();
    PODS.forEach(function (p, pi) {
      var px = cx + p[0] * U, pz = cz + p[1] * U, py = baseY + p[3] * U;
      fe.set(0, 0, 0); fq.setFromEuler(fe); fv.set(px, py + 0.12 * U, pz); fs.set(p[2] * U * 1.01, U, p[2] * U * 1.01);
      fm.compose(fv, fq, fs); baseRings.setMatrixAt(pi, fm);
      fv.set(px, py + 0.45 * p[2] * U + 0.5 * U, pz); fs.setScalar(1); fm.compose(fv, fq, fs); finials.setMatrixAt(pi, fm);
      for (var mi = 0; mi < MULL_PER; mi++) {
        var a = mi / MULL_PER * Math.PI * 2;
        fe.set(0, -a, 0); fq.setFromEuler(fe);
        fv.set(px + Math.cos(a) * p[2] * U * 1.01, py + 0.3 * p[2] * U * 0.45, pz + Math.sin(a) * p[2] * U * 1.01); fs.setScalar(1);
        fm.compose(fv, fq, fs); mullions.setMatrixAt(pi * MULL_PER + mi, fm);
      }
    });
    baseRings.instanceMatrix.needsUpdate = true; mullions.instanceMatrix.needsUpdate = true; finials.instanceMatrix.needsUpdate = true;
    g.add(baseRings); g.add(mullions); g.add(finials); draws += 3;
    // gold rims top and bottom of each glass band — the glazing reads framed, edges finished
    var bandRimGeo = new THREE.TorusGeometry(1, 0.04, 5, 32); bandRimGeo.rotateX(Math.PI / 2);
    var bandRims = new THREE.InstancedMesh(bandRimGeo, gold, PODS.length * 2); bandRims.name = 'reef-band-rims';
    PODS.forEach(function (p, pi) {
      var px = cx + p[0] * U, pz = cz + p[1] * U, bandY = baseY + p[3] * U + 0.3 * p[2] * U * 0.45;
      [-0.7, 0.7].forEach(function (dy, di) {
        fe.set(0, 0, 0); fq.setFromEuler(fe); fv.set(px, bandY + dy * U, pz); fs.set(p[2] * U * 1.015, U, p[2] * U * 1.015);
        fm.compose(fv, fq, fs); bandRims.setMatrixAt(pi * 2 + di, fm);
      });
    });
    bandRims.instanceMatrix.needsUpdate = true; g.add(bandRims); draws++;

    // Per-pod door + windows (detail pass): a framed glazed door facing the deck centre with
    // handle and threshold step, plus three gold-framed portholes on the dome. All instanced.
    // Loop 2: the door casing is built from five same-draw instances (backing, posts, lintel,
    // sill), the handle is seated on the slab face (backplate + lever + post), a transom joins
    // the centre mullion, and portholes sit tangent to the dome with a dark gasket ring.
    var doorGlass = new THREE.MeshPhysicalMaterial({ color: 0x14424e, roughness: 0.15, metalness: 0.15, transparent: true, opacity: 0.96, emissive: 0x06222c, emissiveIntensity: 0.6 });
    var doorFrames = new THREE.InstancedMesh(new THREE.BoxGeometry(1.7 * U, 2.7 * U, 0.22 * U), gold, PODS.length * 5); doorFrames.name = 'reef-pod-doors';
    var doorSlabs = new THREE.InstancedMesh(new THREE.BoxGeometry(1.35 * U, 2.35 * U, 0.12 * U), doorGlass, PODS.length); doorSlabs.name = 'reef-pod-door-glass';
    var doorHandles = new THREE.InstancedMesh(new THREE.BoxGeometry(0.32 * U, 0.07 * U, 0.07 * U), gold, PODS.length * 7); doorHandles.name = 'reef-pod-door-handles';
    var doorSteps = new THREE.InstancedMesh(new THREE.BoxGeometry(2.0 * U, 0.18 * U, 0.7 * U), pile, PODS.length); doorSteps.name = 'reef-pod-door-steps';
    var portFrames = new THREE.InstancedMesh(new THREE.TorusGeometry(0.8, 0.09, 6, 20), gold, PODS.length * 3 * 3); portFrames.name = 'reef-pod-portholes';
    var portGlass = new THREE.InstancedMesh(new THREE.CircleGeometry(0.72, 20), doorGlass, PODS.length * 3); portGlass.name = 'reef-pod-porthole-glass';
    var doorMullions = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09 * U, 2.35 * U, 0.06 * U), gold, PODS.length * 2); doorMullions.name = 'reef-pod-door-mullions';
    var landings = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4 * U, 0.16 * U, 1.7 * U), wood, PODS.length); landings.name = 'reef-pod-landings';
    var seamGeo = new THREE.TorusGeometry(1, 0.03, 5, 40); seamGeo.rotateX(Math.PI / 2);
    var seamRings = new THREE.InstancedMesh(seamGeo, seam, PODS.length * 7); seamRings.name = 'reef-pod-seams';
    var panelSeams = new THREE.InstancedMesh(new THREE.TorusGeometry(1, 0.022, 5, 40, Math.PI), seam, PODS.length * 6); panelSeams.name = 'reef-pod-panel-seams';
    var doorLightMat = new THREE.MeshBasicMaterial({ color: 0x9fe8ff });
    var doorLights = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.13 * U), doorLightMat, PODS.length); doorLights.name = 'reef-pod-door-lights';
    var scol = new THREE.Color();
    function doorAt(im, idx, px, pz, py, ux, uz, yaw, rad, lat, y, sx, sy, sz, rz) {
      fe.set(0, yaw, rz || 0, 'YXZ'); fq.setFromEuler(fe);
      fv.set(px + ux * rad - uz * lat, py + y, pz + uz * rad + ux * lat); fs.set(sx, sy, sz);
      fm.compose(fv, fq, fs); im.setMatrixAt(idx, fm);
    }
    PODS.forEach(function (p, pi) {
      var px = cx + p[0] * U, pz = cz + p[1] * U, py = baseY + p[3] * U;
      var dx = cx - px, dz = cz - pz, dl = Math.hypot(dx, dz), ux = dl > 0 ? dx / dl : 0, uz = dl > 0 ? dz / dl : 1;
      var yaw = Math.atan2(ux, uz), slabRad = p[2] * U * 1.045, slabFront = slabRad + 0.06 * U;
      doorAt(doorFrames, pi * 5, px, pz, py, ux, uz, yaw, p[2] * U * 1.03, 0, 1.35 * U, 1, 1, 1);   // portal sits proud of the glass band, interrupting it
      doorAt(doorFrames, pi * 5 + 1, px, pz, py, ux, uz, yaw, slabRad + 0.08 * U, -0.82 * U, 1.35 * U, 0.16, 1.04, 1.55);
      doorAt(doorFrames, pi * 5 + 2, px, pz, py, ux, uz, yaw, slabRad + 0.08 * U, 0.82 * U, 1.35 * U, 0.16, 1.04, 1.55);
      doorAt(doorFrames, pi * 5 + 3, px, pz, py, ux, uz, yaw, slabRad + 0.08 * U, 0, 2.78 * U, 1.06, 0.15, 1.55);
      doorAt(doorFrames, pi * 5 + 4, px, pz, py, ux, uz, yaw, slabRad + 0.08 * U, 0, 0.02 * U, 1.06, 0.12, 1.8);
      doorAt(doorSlabs, pi, px, pz, py, ux, uz, yaw, slabRad, 0, 1.3 * U, 1, 1, 1);
      doorAt(doorHandles, pi * 7, px, pz, py, ux, uz, yaw, slabFront + 0.025 * U, 0.5 * U, 1.25 * U, 0.34, 4.6, 0.55);
      doorAt(doorHandles, pi * 7 + 1, px, pz, py, ux, uz, yaw, slabFront + 0.11 * U, 0.42 * U, 1.28 * U, 1.15, 1, 1);
      doorAt(doorHandles, pi * 7 + 2, px, pz, py, ux, uz, yaw, slabFront + 0.07 * U, 0.26 * U, 1.28 * U, 0.22, 0.8, 1.6);
      [[-0.82, 0.25], [0.82, 0.25], [-0.82, 2.5], [0.82, 2.5]].forEach(function (rv, ri) {   // casing rivet studs, same draw
        doorAt(doorHandles, pi * 7 + 3 + ri, px, pz, py, ux, uz, yaw, slabFront + 0.16 * U, rv[0] * U, rv[1] * U, 0.18, 0.18, 0.18);
      });
      doorAt(doorSteps, pi, px, pz, py, ux, uz, yaw, p[2] * U * 1.04, 0, 0.09 * U, 1, 1, 1);
      doorAt(doorMullions, pi * 2, px, pz, py, ux, uz, yaw, slabFront + 0.02 * U, 0, 1.3 * U, 1, 1, 1);
      doorAt(doorMullions, pi * 2 + 1, px, pz, py, ux, uz, yaw, slabFront + 0.02 * U, 0, 1.95 * U, 1, 0.58, 1, Math.PI / 2);
      doorAt(landings, pi, px, pz, py, ux, uz, yaw, p[2] * U * 1.05, 0, 0.02 * U, 1, 1, 1);
      doorAt(doorLights, pi, px, pz, py, ux, uz, yaw, slabRad + 0.12 * U, 0, 2.92 * U, 1, 1, 1);
      [-0.7, 0, 0.7].forEach(function (da, di) {
        var a = yaw + da, nx = Math.sin(a) * 0.408, nz = Math.cos(a) * 0.408, ny = 0.912;   // dome tangent normal at the porthole seat
        var bx = px + Math.sin(a) * p[2] * U * 0.86, bz = pz + Math.cos(a) * p[2] * U * 0.86, by = py + 0.2295 * p[2] * U;
        fe.set(-1.15, a, 0, 'YXZ'); fq.setFromEuler(fe);
        fv.set(bx + nx * 0.08 * U, by + ny * 0.08 * U, bz + nz * 0.08 * U); fs.setScalar(U); fm.compose(fv, fq, fs);
        portFrames.setMatrixAt((pi * 3 + di) * 3, fm); scol.setHex(0xffffff); portFrames.setColorAt((pi * 3 + di) * 3, scol);
        fv.set(bx + nx * 0.03 * U, by + ny * 0.03 * U, bz + nz * 0.03 * U); fs.setScalar(U * 0.82); fm.compose(fv, fq, fs);
        portFrames.setMatrixAt((pi * 3 + di) * 3 + 1, fm); scol.setHex(0x33424e); portFrames.setColorAt((pi * 3 + di) * 3 + 1, scol);
        fv.set(bx + nx * 0.055 * U, by + ny * 0.055 * U, bz + nz * 0.055 * U); fs.setScalar(U * 0.62); fm.compose(fv, fq, fs);
        portFrames.setMatrixAt((pi * 3 + di) * 3 + 2, fm); scol.setHex(0xd7e6ef); portFrames.setColorAt((pi * 3 + di) * 3 + 2, scol);   // inner trim ring: third depth step
        fv.set(bx - nx * 0.02 * U, by - ny * 0.02 * U, bz - nz * 0.02 * U); fs.setScalar(U); fm.compose(fv, fq, fs);
        portGlass.setMatrixAt(pi * 3 + di, fm);
      });
      [[0.02, 0.995, 1.6, 0x33424e], [0.06, 0.991, 1.25, 0x5f7686], [0.15, 0.943, 0.8, 0xd7e6ef], [0.24, 0.846, 1.15, 0x6f8798], [0.33, 0.68, 0.8, 0xd7e6ef], [0.4, 0.458, 1.0, 0x7d95a8], [0.43, 0.39, 0.9, 0xd7e6ef]].forEach(function (hk, hi) {   // base skirt + 5 shading bands + roof cap ring
        fe.set(0, 0, 0); fq.setFromEuler(fe);
        fv.set(px, py + hk[0] * p[2] * U, pz); fs.set(p[2] * U * hk[1], U * hk[2], p[2] * U * hk[1]); fm.compose(fv, fq, fs);
        seamRings.setMatrixAt(pi * 7 + hi, fm); scol.setHex(hk[3]); seamRings.setColorAt(pi * 7 + hi, scol);
      });
      for (var psi = 0; psi < 6; psi++) {
        fe.set(0, yaw + Math.PI / 12 + psi * Math.PI / 6, 0); fq.setFromEuler(fe);
        fv.set(px, py + 0.01 * U, pz); fs.set(p[2] * U * 1.006, 0.45 * p[2] * U * 1.006, U); fm.compose(fv, fq, fs);
        panelSeams.setMatrixAt(pi * 6 + psi, fm); scol.setHex(psi % 2 ? 0xa9bfce : 0x7d95a8); panelSeams.setColorAt(pi * 6 + psi, scol);
      }
    });
    [doorFrames, doorSlabs, doorHandles, doorSteps, portFrames, portGlass, doorMullions, landings, seamRings, panelSeams, doorLights].forEach(function (im) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; g.add(im); });
    draws += 11;

    // Deck: one box across the pod ring, with a gold trim slab under its edge
    var deck = new THREE.Mesh(new THREE.BoxGeometry(DECK_M * U, DECK_T * U, DECK_M * U * 0.5), wood);
    deck.position.set(cx, baseY - 0.2 * DECK_T * U, cz); g.add(deck); draws++;
    var trim = new THREE.Mesh(new THREE.BoxGeometry(DECK_M * U * 1.015, 0.18 * U, DECK_M * U * 0.515), gold);
    trim.position.set(cx, baseY - 0.2 * DECK_T * U - DECK_T * U / 2 - 0.05 * U, cz); trim.name = 'reef-deck-trim'; g.add(trim); draws++;
    // deck planking: instanced boards with per-board tone variation so the deck reads as
    // laid timber with seams, not one flat slab (one draw)
    var PLANK_N = 15;
    var planks = new THREE.InstancedMesh(new THREE.BoxGeometry(DECK_M * U * 0.98, 0.09 * U, 1.7 * U), wood, PLANK_N); planks.name = 'reef-deck-planks';
    var pcol = new THREE.Color();
    for (var pli2 = 0; pli2 < PLANK_N; pli2++) {
      fe.set(0, 0, 0); fq.setFromEuler(fe);
      fv.set(cx, baseY + 0.4 * U, cz + (pli2 - (PLANK_N - 1) / 2) * 2 * U); fs.setScalar(1);
      fm.compose(fv, fq, fs); planks.setMatrixAt(pli2, fm);
      pcol.setHex(pli2 % 3 === 0 ? 0xb98a58 : (pli2 % 3 === 1 ? 0xa7774a : 0x9a6c40)); planks.setColorAt(pli2, pcol);
    }
    if (planks.instanceColor) planks.instanceColor.needsUpdate = true;
    planks.instanceMatrix.needsUpdate = true; g.add(planks); draws++;

    // Walkways: one InstancedMesh (one draw) — a raised plank from the centre pod out to each outer pod, as in the reference
    var walkGeo = new THREE.BoxGeometry(1, 0.5 * U, 2.2 * U);
    var walk = new THREE.InstancedMesh(walkGeo, wood, PODS.length - 1);
    var wm = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), tp = new THREE.Vector3(), wn = 0;
    for (var k = 1; k < PODS.length; k++) {
      var ax = cx + PODS[k][0] * U, az = cz + PODS[k][1] * U, dx = ax - cx, dz = az - cz, len = Math.hypot(dx, dz);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-dz, dx));   // local +X (the long axis) maps onto (dx, dz)
      sc.set(len, 1, 1);   // X length (box is 1 wide along X before rotation)
      tp.set((cx + ax) / 2, baseY + 0.25 * U, (cz + az) / 2);
      wm.compose(tp, q, sc); walk.setMatrixAt(wn++, wm);
    }
    walk.count = wn; walk.instanceMatrix.needsUpdate = true; g.add(walk); draws++;

    // Gold rail: a tube along the deck's outer edge (rectangle, 4 segments)
    var hw = DECK_M * U / 2, hd = DECK_M * U * 0.25, y = baseY + 1.1 * U;
    var pts = [
      new THREE.Vector3(cx - hw, y, cz - hd), new THREE.Vector3(cx + hw, y, cz - hd),
      new THREE.Vector3(cx + hw, y, cz + hd), new THREE.Vector3(cx - hw, y, cz + hd),
      new THREE.Vector3(cx - hw, y, cz - hd)
    ];
    var rail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 96, 0.12 * U, 6, true), gold);
    g.add(rail); draws++;

    // Pier piles: one InstancedMesh, placed under the deck where water is deep enough
    var pileGeo = new THREE.CylinderGeometry(PILE_R * U, PILE_R * U, 1, 8);
    var inst = new THREE.InstancedMesh(pileGeo, pile, PILE_N);
    var mtx = new THREE.Matrix4(), n = 0;
    for (var i = 0; i < PILE_N; i++) {
      var a = i / PILE_N * Math.PI * 2, px = cx + Math.cos(a) * hw * 0.9, pz = cz + Math.sin(a) * hd * 0.9;
      var bottom = (o.groundY ? o.groundY(px, pz) : surfaceAt(px, pz) - 10 * U);
      var top = baseY - 0.2 * DECK_T * U, h = Math.max(1 * U, top - bottom);
      mtx.makeScale(1, h, 1); mtx.setPosition(px, bottom + h / 2, pz);
      inst.setMatrixAt(n++, mtx);
    }
    inst.count = n; inst.instanceMatrix.needsUpdate = true; g.add(inst); draws++;

    // Foam collars where piles meet the water (only on real water, never on dry ground):
    // one instanced draw; update(t) pulses scale/opacity so the station sits IN living water.
    // Loop 2 adds three smaller foam flecks around each collar in the same draw, so the
    // waterline reads broken and foamy at close range instead of one clean ring per pile.
    var foamGeo = new THREE.TorusGeometry(PILE_R * 1.6, 0.16, 5, 14); foamGeo.rotateX(Math.PI / 2);
    var foam = new THREE.InstancedMesh(foamGeo, foamMat, PILE_N * 4); foam.name = 'reef-pile-foam';
    var foamData = [], foamCollars = 0;
    for (var fi = 0; fi < PILE_N; fi++) {
      var fa = fi / PILE_N * Math.PI * 2, fx = cx + Math.cos(fa) * hw * 0.9, fz = cz + Math.sin(fa) * hd * 0.9;
      var fw = water(fx, fz); if (fw == null) continue;
      foamCollars++;
      foamData.push({ x: fx, y: fw + 0.06 * U, z: fz, ph: fi * 1.37, k: 1 });
      for (var fj = 0; fj < 3; fj++) {
        var fang = fa + 0.8 + fj * 2.1, frad = PILE_R * 2.4 * U;
        foamData.push({ x: fx + Math.cos(fang) * frad, y: fw + 0.05 * U, z: fz + Math.sin(fang) * frad, ph: fi * 1.37 + fj * 0.9, k: 0.32 + fj * 0.12 });
      }
    }
    foam.count = foamData.length;
    function foamAt(t) {
      foamData.forEach(function (d, i) {
        var fp = foamPulse(t, d.ph), s = U * fp.scale * d.k;
        fe.set(0, 0, 0); fq.setFromEuler(fe); fv.set(d.x, d.y + fp.lift * U, d.z); fs.set(s, U, s);
        fm.compose(fv, fq, fs); foam.setMatrixAt(i, fm);
      });
      foam.instanceMatrix.needsUpdate = true;
      foamMat.opacity = foamPulse(t, 0).opacity;
    }
    foamAt(0); g.add(foam); draws++;

    if (o.rot) g.rotation.y = o.rot;
    if (o.scene) o.scene.add(g);
    return {
      group: g, draws: draws, foamCount: foamCollars, foamInstances: foamData.length, heroBands: !!podMat.userData.heroBands,
      update: function (t) { foamAt(+t || 0); },
      dispose: function () {
        if (o.scene) o.scene.remove(g);
        g.traverse(function (m) { if (m.geometry) m.geometry.dispose(); });
        [white, podMat, glass, wood, gold, pile, foamMat, doorGlass, seam, doorLightMat].forEach(function (mt) { mt.dispose(); });
      }
    };
  }

  var api = { create: create, PODS: PODS, DECK_M: DECK_M, foamPulse: foamPulse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WorldReef = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
