/* office-accessories-3d.js — real equipped geometry for the office accessory
 * catalog. Lane X 2026-12-15, detail pass Lane 1 2026-12-15 (Izzo: "Keep
 * working on this in detail"): engraved metal, faceted gems, layered feathers,
 * drone rotors+lens, owl feather scallops/eyes, halo glow, horn ridges, blade
 * fuller/edge, staff orb. Every card picture is a render of THIS geometry:
 * thumbnail = build() alone; equipped = same build() attached by equip() to
 * the real glow bot, or equipPremium() onto a premium GLB body by measured
 * bounding box. No sticker art, no stand-ins, no rejected mask/hair styles.
 *   OfficeAccessories.build(THREE, id)              -> Group (origin = equip anchor)
 *   OfficeAccessories.equip(THREE, bot, id)         -> group on glow-bot sockets
 *   OfficeAccessories.equipPremium(THREE, root, id) -> group fitted to a GLB body
 *   OfficeAccessories.IDS
 * Sizes are metres, tuned to the scrap glow bot (head top ~0.38 in head
 * space, handR at the right wrist, back socket behind the torso). */
(function (root) {
  'use strict';
  function mat(THREE, c, o) { return new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.42, metalness: 0.55 }, o || {})); }
  function P(THREE, parent, geo, material, x, y, z, rx, ry, rz, sx, sy, sz) {
    var m = new THREE.Mesh(geo, material);
    m.position.set(x || 0, y || 0, z || 0);
    if (rx || ry || rz) m.rotation.set(rx || 0, ry || 0, rz || 0);
    if (sx != null) m.scale.set(sx, sy == null ? sx : sy, sz == null ? sx : sz);
    parent.add(m); return m;
  }
  /* Faceted cut gem: octahedron, flat shading, seated in a gold bezel. */
  function gem(THREE, parent, color, r, x, y, z, ry) {
    var holder = new THREE.Group(); holder.position.set(x, y, z); holder.rotation.y = ry || 0; parent.add(holder);
    P(THREE, holder, new THREE.TorusGeometry(r * 1.02, r * 0.22, 8, 20),
      mat(THREE, 0xe8c45c, { metalness: 0.95, roughness: 0.22 }), 0, 0, 0);
    P(THREE, holder, new THREE.OctahedronGeometry(r, 0),
      mat(THREE, color, { emissive: color, emissiveIntensity: 0.5, metalness: 0.1, roughness: 0.12, flatShading: true }),
      0, 0, r * 0.25, 0, 0, 0, 1, 1.35, 0.72);
    return holder;
  }
  /* Real feather: pointed-oval vane (extruded shape, bevelled) + centre shaft.
   * Origin at the quill base, vane runs +Y, face toward +Z. */
  function featherGeo(THREE, len, wid) {
    var s = new THREE.Shape();
    s.moveTo(0, 0);
    s.bezierCurveTo(wid * 0.62, len * 0.18, wid * 0.55, len * 0.68, 0, len);
    s.bezierCurveTo(-wid * 0.55, len * 0.68, -wid * 0.62, len * 0.18, 0, 0);
    return new THREE.ExtrudeGeometry(s, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, curveSegments: 10 });
  }
  function feather(THREE, parent, material, shaftMat, len, wid, x, y, z, rz, ry) {
    var f = new THREE.Group(); f.position.set(x, y, z); f.rotation.set(0, ry || 0, rz || 0); parent.add(f);
    P(THREE, f, featherGeo(THREE, len, wid), material, 0, 0, -0.004);
    P(THREE, f, new THREE.CylinderGeometry(0.0045, 0.002, len * 0.94, 6), shaftMat, 0, len * 0.47, 0.006);
    return f;
  }
  /* Engraved band: torus rails + diamond studs + inset dark groove ring. */
  function engravedBand(THREE, parent, R, y, gold, dark) {
    P(THREE, parent, new THREE.TorusGeometry(R, 0.011, 8, 40), dark, 0, y, 0, Math.PI / 2);
    for (var i = 0; i < 24; i++) {
      var a = i / 24 * Math.PI * 2;
      P(THREE, parent, new THREE.OctahedronGeometry(0.011, 0), gold,
        Math.cos(a) * R, y, Math.sin(a) * R, 0, -a, 0, 1, 1.5, 0.6);
    }
  }

  function build(THREE, id) {
    var g = new THREE.Group(); g.name = 'acc-' + id;
    var gold = mat(THREE, 0xe8c45c, { metalness: 0.95, roughness: 0.24 });
    var goldDark = mat(THREE, 0x9a742a, { metalness: 0.9, roughness: 0.38 });
    var goldGlow = mat(THREE, 0xffe9a8, { emissive: 0xe8c45c, emissiveIntensity: 0.95, metalness: 0.4, roughness: 0.28 });
    var steel = mat(THREE, 0xe8eef4, { metalness: 0.85, roughness: 0.18, flatShading: true, emissive: 0x2a3644, emissiveIntensity: 0.55 });
    var steelDark = mat(THREE, 0x5a6470, { metalness: 0.9, roughness: 0.34 });
    var darkMetal = mat(THREE, 0x2c313a, { metalness: 0.78, roughness: 0.36 });
    var wood = mat(THREE, 0x8a5a30, { metalness: 0.05, roughness: 0.78 });
    var leather = mat(THREE, 0x3d2a1a, { metalness: 0.05, roughness: 0.9 });
    var i, a, s;

    if (id === 'hat_crown') {
      /* Engraved gold crown: lathed band, rails, diamond studs, 6 fleur points
       * with ball finials, faceted gems in bezels, velvet cap inside. */
      var pts = [];
      [[0.248, 0], [0.252, 0.02], [0.238, 0.055], [0.242, 0.1], [0.232, 0.135]].forEach(function (p) { pts.push(new THREE.Vector2(p[0], p[1])); });
      P(THREE, g, new THREE.LatheGeometry(pts, 40), gold, 0, 0, 0);
      P(THREE, g, new THREE.SphereGeometry(0.225, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
        mat(THREE, 0x5c1030, { metalness: 0.05, roughness: 0.95 }), 0, 0.045, 0, 0, 0, 0, 1, 0.82, 1); // velvet cap
      engravedBand(THREE, g, 0.25, 0.018, gold, goldDark);
      engravedBand(THREE, g, 0.238, 0.122, gold, goldDark);
      var gems = [0xff3a5c, 0x33d6ff, 0x39d353, 0xff3a5c, 0x9b59ff, 0x33d6ff];
      for (i = 0; i < 6; i++) {
        a = i / 6 * Math.PI * 2 + Math.PI / 6;
        var px = Math.cos(a) * 0.228, pz = Math.sin(a) * 0.228;
        /* fleur point: tapered leaf (extruded) + side curls + ball finial */
        var leaf = new THREE.Shape();
        leaf.moveTo(0, 0); leaf.bezierCurveTo(0.052, 0.04, 0.04, 0.1, 0, 0.145);
        leaf.bezierCurveTo(-0.04, 0.1, -0.052, 0.04, 0, 0);
        var point = P(THREE, g, new THREE.ExtrudeGeometry(leaf, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 1, curveSegments: 8 }),
          gold, px, 0.125, pz, 0, -a + Math.PI / 2, 0);
        point.translateZ(-0.008);
        P(THREE, g, new THREE.SphereGeometry(0.018, 12, 10), goldGlow, px, 0.282, pz);
        [-1, 1].forEach(function (sd) {
          var ca = a + sd * 0.34;
          P(THREE, g, new THREE.SphereGeometry(0.016, 10, 8), gold,
            Math.cos(ca) * 0.232, 0.155, Math.sin(ca) * 0.232);
        });
        gem(THREE, g, gems[i], 0.032, Math.cos(a) * 0.246, 0.07, Math.sin(a) * 0.246, -a + Math.PI / 2);
      }
      /* front crest gem, larger */
      gem(THREE, g, 0xff3a5c, 0.042, 0, 0.07, 0.25, 0);
    } else if (id === 'hat_halo') {
      /* Double gold ring, engraved studs, inner glow, orbiting light motes. */
      var tilt = Math.PI / 2 - 0.1;
      P(THREE, g, new THREE.TorusGeometry(0.25, 0.024, 16, 64), goldGlow, 0, 0, 0, tilt);
      P(THREE, g, new THREE.TorusGeometry(0.25, 0.055, 16, 64),
        new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false }),
        0, 0, 0, tilt);
      P(THREE, g, new THREE.TorusGeometry(0.205, 0.008, 10, 56), gold, 0, 0.012, 0, tilt);
      for (i = 0; i < 12; i++) {
        a = i / 12 * Math.PI * 2;
        P(THREE, g, new THREE.OctahedronGeometry(0.014, 0),
          mat(THREE, 0xfff3c8, { emissive: 0xffd97a, emissiveIntensity: 1.6, flatShading: true }),
          Math.cos(a) * 0.25, Math.sin(a) * 0.25 * Math.sin(0.16) + 0.01, Math.sin(a) * 0.25 * Math.cos(0.16));
      }
      for (i = 0; i < 5; i++) { // motes drifting above the ring
        a = i / 5 * Math.PI * 2 + 0.4;
        P(THREE, g, new THREE.SphereGeometry(0.011, 8, 6),
          new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
          Math.cos(a) * 0.31, 0.05 + (i % 3) * 0.035, Math.sin(a) * 0.31);
      }
    } else if (id === 'hat_horns') {
      /* Swept horns (cleaned 2026-12-15, Izzo: "horns weird clean up"): slim
       * tapered curve rising from the skull and sweeping back, subtle growth
       * ridges, small gold collar seated at the base, polished bone tip. */
      [-1, 1].forEach(function (sd) {
        var hornMat = mat(THREE, 0x3d2c33, { metalness: 0.25, roughness: 0.46 });
        var hornMid = mat(THREE, 0x5c4450, { metalness: 0.3, roughness: 0.4 });
        var hornTip = mat(THREE, 0xcbb59a, { metalness: 0.15, roughness: 0.38 });
        var base = new THREE.Group(); base.position.set(sd * 0.125, 0.01, -0.01); base.rotation.z = -sd * 0.34; g.add(base);
        var seg = base, r = 0.058;
        for (var k = 0; k < 6; k++) {
          var len = 0.085 - k * 0.006;
          P(THREE, seg, new THREE.CylinderGeometry(r * 0.82, r, len, 18), k > 3 ? hornMid : hornMat, 0, len / 2, 0);
          if (k < 5) P(THREE, seg, new THREE.TorusGeometry(r * 0.85, 0.005, 8, 22), hornMid, 0, len, 0, Math.PI / 2);
          var next = new THREE.Group(); next.position.y = len; next.rotation.z = -sd * 0.09; next.rotation.x = -0.13; seg.add(next);
          seg = next; r *= 0.82;
        }
        P(THREE, seg, new THREE.ConeGeometry(r * 1.02, 0.13, 16), hornTip, 0, 0.055, 0);
        P(THREE, base, new THREE.CylinderGeometry(0.066, 0.072, 0.04, 20, 1, true), gold, 0, 0.012, 0);
        P(THREE, base, new THREE.TorusGeometry(0.068, 0.008, 8, 24), gold, 0, 0.032, 0, Math.PI / 2);
        for (var j = 0; j < 8; j++) {
          var ca = j / 8 * Math.PI * 2;
          P(THREE, base, new THREE.OctahedronGeometry(0.008, 0), goldGlow,
            Math.cos(ca) * 0.07, 0.012, Math.sin(ca) * 0.07, 0, -ca, 0, 1, 1.4, 0.6);
        }
      });
    } else if (id === 'pet_drone') {
      /* Hover drone: lathed shell, panel seams, gimbal camera eye with lens
       * glass + focus ring, 4 arms with motor pods, guarded 3-blade rotors,
       * nav lights, underside sensor + gold trim. */
      var shellPts = [];
      [[0.001, -0.1], [0.1, -0.095], [0.155, -0.05], [0.17, 0.01], [0.15, 0.07], [0.1, 0.105], [0.04, 0.12], [0.001, 0.125]]
        .forEach(function (p) { shellPts.push(new THREE.Vector2(p[0], p[1])); });
      P(THREE, g, new THREE.LatheGeometry(shellPts, 36), darkMetal, 0, 0, 0);
      P(THREE, g, new THREE.TorusGeometry(0.168, 0.014, 10, 40), gold, 0, 0.005, 0, Math.PI / 2);
      P(THREE, g, new THREE.TorusGeometry(0.128, 0.006, 8, 36), steelDark, 0, 0.085, 0, Math.PI / 2); // panel seam
      for (i = 0; i < 6; i++) { // shell vents
        a = i / 6 * Math.PI * 2 + 0.26;
        P(THREE, g, new THREE.BoxGeometry(0.012, 0.035, 0.05), steelDark,
          Math.cos(a) * 0.158, 0.045, Math.sin(a) * 0.158, 0, -a, 0);
      }
      P(THREE, g, new THREE.CylinderGeometry(0.035, 0.045, 0.03, 16), gold, 0, 0.13, 0); // top beacon base
      P(THREE, g, new THREE.SphereGeometry(0.02, 12, 10),
        mat(THREE, 0x111111, { emissive: 0xffb020, emissiveIntensity: 1.8 }), 0, 0.155, 0);
      /* gimbal eye */
      var eye = new THREE.Group(); eye.position.set(0, -0.01, 0.14); g.add(eye);
      P(THREE, eye, new THREE.SphereGeometry(0.072, 24, 18), steelDark, 0, 0, 0);
      P(THREE, eye, new THREE.TorusGeometry(0.058, 0.013, 10, 28), gold, 0, 0, 0.045);
      P(THREE, eye, new THREE.CylinderGeometry(0.05, 0.055, 0.035, 24), darkMetal, 0, 0, 0.05, Math.PI / 2);
      for (i = 0; i < 12; i++) { // focus-ring knurling
        a = i / 12 * Math.PI * 2;
        P(THREE, eye, new THREE.BoxGeometry(0.008, 0.008, 0.03), steel,
          Math.cos(a) * 0.054, Math.sin(a) * 0.054, 0.05, 0, 0, a);
      }
      P(THREE, eye, new THREE.SphereGeometry(0.04, 24, 16),
        mat(THREE, 0x0a1626, { emissive: 0x33d6ff, emissiveIntensity: 1.15, metalness: 0.2, roughness: 0.08 }),
        0, 0, 0.062, 0, 0, 0, 1, 1, 0.55); // lens glass
      P(THREE, eye, new THREE.SphereGeometry(0.013, 12, 8),
        mat(THREE, 0xd8f4ff, { emissive: 0xbfeaff, emissiveIntensity: 2.2 }), 0.014, 0.016, 0.082); // glint
      P(THREE, g, new THREE.SphereGeometry(0.028, 14, 10),
        mat(THREE, 0x111111, { emissive: 0x00ff9c, emissiveIntensity: 1.2 }), 0, -0.105, 0); // belly sensor
      [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (c) {
        var ax = c[0] * 0.27, az = c[1] * 0.27;
        P(THREE, g, new THREE.BoxGeometry(0.34, 0.03, 0.055), darkMetal, c[0] * 0.15, 0.055, c[1] * 0.15, 0, -c[0] * c[1] * Math.PI / 4, 0);
        P(THREE, g, new THREE.BoxGeometry(0.3, 0.01, 0.02), gold, c[0] * 0.15, 0.072, c[1] * 0.15, 0, -c[0] * c[1] * Math.PI / 4, 0);
        P(THREE, g, new THREE.CylinderGeometry(0.032, 0.038, 0.055, 16), steelDark, ax, 0.075, az); // motor pod
        P(THREE, g, new THREE.TorusGeometry(0.105, 0.011, 8, 36), steel, ax, 0.1, az, Math.PI / 2); // guard ring
        for (var b = 0; b < 3; b++) { // 3 rotor blades, pitched
          var ba = b / 3 * Math.PI * 2 + c[0] * 0.5;
          P(THREE, g, new THREE.BoxGeometry(0.19, 0.004, 0.032), darkMetal,
            ax + Math.cos(ba) * 0.0, 0.1, az, 0.35, -ba, 0);
        }
        P(THREE, g, new THREE.CircleGeometry(0.1, 28),
          new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false }),
          ax, 0.102, az, -Math.PI / 2); // rotor blur disc
        P(THREE, g, new THREE.SphereGeometry(0.016, 10, 8), gold, ax, 0.108, az); // hub cap
        P(THREE, g, new THREE.SphereGeometry(0.018, 10, 8),
          mat(THREE, 0x111111, { emissive: c[0] > 0 ? 0x00ff9c : 0xff3a5c, emissiveIntensity: 1.7 }),
          ax, 0.04, az); // nav light: green right, red left
      });
    } else if (id === 'pet_owl') {
      /* Perched owl: layered feather scallops on breast + folded wings, facial
       * discs, amber eyes with pupils + glints, ear tufts, barred tail, talons. */
      var featherM = mat(THREE, 0x8a6540, { metalness: 0.05, roughness: 0.88 });
      var featherD = mat(THREE, 0x654628, { metalness: 0.05, roughness: 0.9 });
      var bellyM = mat(THREE, 0xf0e2c4, { metalness: 0.05, roughness: 0.88 });
      var shaftM = mat(THREE, 0x4a341e, { roughness: 0.9 });
      P(THREE, g, new THREE.SphereGeometry(0.165, 28, 20), featherM, 0, 0.21, 0, 0, 0, 0, 1, 1.28, 0.94); // body
      P(THREE, g, new THREE.SphereGeometry(0.13, 24, 18), bellyM, 0, 0.185, 0.052, 0, 0, 0, 0.88, 1.18, 0.78); // breast
      /* breast feather barring: chevron arcs seated on the breast surface */
      for (var row = 0; row < 4; row++) {
        for (var colI = -2; colI <= 2; colI++) {
          if (row === 3 && Math.abs(colI) === 2) continue;
          var bx2 = colI * 0.044 + (row % 2 ? 0.022 : 0), by2 = 0.315 - row * 0.058;
          var bz2 = 0.064 + 0.1 * Math.sqrt(Math.max(0.05, 1 - Math.pow((by2 - 0.185) / 0.153, 2) - Math.pow(bx2 / 0.114, 2))) + 0.004;
          P(THREE, g, new THREE.TorusGeometry(0.026, 0.006, 6, 14, Math.PI), mat(THREE, 0x4a341e, { roughness: 0.9 }),
            bx2, by2, bz2, 0.25, bx2 * -2.2, Math.PI);
        }
      }
      P(THREE, g, new THREE.SphereGeometry(0.142, 28, 20), featherM, 0, 0.455, 0.008, 0, 0, 0, 1.06, 0.94, 0.96); // head
      [-1, 1].forEach(function (sd) {
        /* facial disc + brow feathering */
        P(THREE, g, new THREE.SphereGeometry(0.062, 20, 14), bellyM, sd * 0.058, 0.475, 0.098, 0, sd * 0.22, 0, 1, 1.12, 0.42);
        P(THREE, g, new THREE.TorusGeometry(0.058, 0.009, 8, 24), featherD, sd * 0.058, 0.475, 0.118, 0, sd * 0.22, 0, 1, 1.12, 1);
        /* amber iris, black pupil, glint */
        P(THREE, g, new THREE.SphereGeometry(0.033, 18, 14),
          mat(THREE, 0xe8a02a, { emissive: 0xcf7d12, emissiveIntensity: 0.55, roughness: 0.25 }), sd * 0.058, 0.478, 0.124, 0, 0, 0, 1, 1, 0.55);
        P(THREE, g, new THREE.SphereGeometry(0.017, 14, 10), mat(THREE, 0x120c06, { roughness: 0.2 }), sd * 0.058, 0.478, 0.142, 0, 0, 0, 1, 1, 0.5);
        P(THREE, g, new THREE.SphereGeometry(0.006, 8, 6),
          new THREE.MeshBasicMaterial({ color: 0xffffff }), sd * 0.058 + 0.009, 0.49, 0.15);
        /* ear tufts: 3 layered feathers */
        for (var t = 0; t < 3; t++)
          feather(THREE, g, t === 1 ? featherD : featherM, shaftM, 0.15 - t * 0.02, 0.045,
            sd * (0.085 + t * 0.018), 0.545, -0.01 - t * 0.012, -sd * (0.32 + t * 0.16), sd * 0.15);
        /* folded wing: covert rows over long flight feathers */
        var wing = new THREE.Group(); wing.position.set(sd * 0.135, 0.36, -0.015); wing.rotation.set(0.12, sd * 0.28, sd * 0.18); g.add(wing);
        for (var fI = 0; fI < 4; fI++)
          feather(THREE, wing, fI % 2 ? featherD : featherM, shaftM, 0.34 - fI * 0.025, 0.062,
            sd * fI * 0.028, 0.02 - fI * 0.012, -fI * 0.014, Math.PI + sd * (0.1 + fI * 0.07), sd * 0.1);
        for (var cI = 0; cI < 3; cI++)
          feather(THREE, wing, featherM, shaftM, 0.15, 0.07,
            sd * cI * 0.04, 0.06 - cI * 0.045, 0.016 - cI * 0.008, Math.PI + sd * 0.22, sd * 0.12);
        /* leg + talons */
        P(THREE, g, new THREE.CylinderGeometry(0.017, 0.015, 0.075, 10), mat(THREE, 0xe8a02a, { roughness: 0.55 }), sd * 0.062, 0.038, 0.025);
        for (var tn = -1; tn <= 1; tn++) {
          P(THREE, g, new THREE.CylinderGeometry(0.009, 0.011, 0.05, 8), mat(THREE, 0xe8a02a, { roughness: 0.55 }),
            sd * 0.062 + tn * 0.028, 0.012, 0.055, Math.PI / 2.3, tn * 0.5, 0);
          P(THREE, g, new THREE.ConeGeometry(0.008, 0.035, 8), mat(THREE, 0x2a2018, { roughness: 0.4 }),
            sd * 0.062 + tn * 0.04, 0.004, 0.088, Math.PI / 1.8, tn * 0.5, 0);
        }
      });
      /* beak: hooked, two parts */
      P(THREE, g, new THREE.ConeGeometry(0.03, 0.065, 12), mat(THREE, 0xd98a1e, { roughness: 0.45 }), 0, 0.425, 0.128, Math.PI / 2.15);
      P(THREE, g, new THREE.ConeGeometry(0.016, 0.04, 10), mat(THREE, 0xb56e12, { roughness: 0.45 }), 0, 0.398, 0.132, Math.PI / 1.55);
      /* barred tail feathers */
      for (i = -2; i <= 2; i++)
        feather(THREE, g, i % 2 ? featherD : featherM, shaftM, 0.24, 0.055,
          i * 0.038, 0.13, -0.115, Math.PI + i * 0.1, i * -0.06);
    } else if (id === 'pet_wisp') {
      /* Wisp spirit: glowing core, inner flame teardrop, orbiting spark motes,
       * curling tail wisps, soft halo shell, two dark eyes. */
      P(THREE, g, new THREE.SphereGeometry(0.105, 28, 20),
        mat(THREE, 0xe2fff4, { emissive: 0x00ff9c, emissiveIntensity: 1.35, roughness: 0.2 }), 0, 0, 0, 0, 0, 0, 1, 1.12, 1);
      var flamePts = [];
      [[0.001, -0.16], [0.055, -0.1], [0.075, -0.02], [0.055, 0.07], [0.025, 0.15], [0.001, 0.21]]
        .forEach(function (p) { flamePts.push(new THREE.Vector2(p[0], p[1])); });
      P(THREE, g, new THREE.LatheGeometry(flamePts, 24),
        mat(THREE, 0xbffce4, { emissive: 0x2affb0, emissiveIntensity: 1.9, roughness: 0.2 }), 0, 0.02, 0);
      P(THREE, g, new THREE.SphereGeometry(0.185, 28, 20),
        new THREE.MeshBasicMaterial({ color: 0x00ff9c, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0, 0);
      P(THREE, g, new THREE.TorusGeometry(0.16, 0.006, 8, 44),
        new THREE.MeshBasicMaterial({ color: 0x7dffd0, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }),
        0, -0.02, 0, Math.PI / 2.25, 0.3);
      [-0.042, 0.042].forEach(function (x) {
        P(THREE, g, new THREE.SphereGeometry(0.019, 12, 10), mat(THREE, 0x04241a, { roughness: 0.35 }), x, 0.025, 0.095, 0, 0, 0, 0.85, 1.25, 0.6);
        P(THREE, g, new THREE.SphereGeometry(0.005, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), x + 0.006, 0.038, 0.108);
      });
      for (i = 0; i < 5; i++) { // curling tail
        var tt = i / 4;
        P(THREE, g, new THREE.SphereGeometry(0.062 - tt * 0.04, 16, 12),
          new THREE.MeshBasicMaterial({ color: 0x00ff9c, transparent: true, opacity: 0.42 - tt * 0.32, blending: THREE.AdditiveBlending, depthWrite: false }),
          Math.sin(i * 1.25) * 0.055, -0.16 - i * 0.085, Math.cos(i * 1.25) * 0.02, 0, 0, 0, 0.8, 1.6, 0.8);
      }
      for (i = 0; i < 9; i++) { // orbiting motes
        a = i / 9 * Math.PI * 2;
        P(THREE, g, new THREE.SphereGeometry(0.01 + (i % 3) * 0.004, 8, 6),
          new THREE.MeshBasicMaterial({ color: 0x9fffe0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
          Math.cos(a) * 0.21, Math.sin(a * 2) * 0.07, Math.sin(a) * 0.21);
      }
    } else if (id === 'weapon_axe') {
      /* Battle axe: extruded crescent blade with bevel + bright cutting edge,
       * engraved cheek + gem, back spike, wrapped grip, gold pommel. */
      P(THREE, g, new THREE.CylinderGeometry(0.027, 0.033, 1.0, 14), wood, 0, 0.16, 0);
      for (i = 0; i < 6; i++) // leather grip wraps
        P(THREE, g, new THREE.TorusGeometry(0.033, 0.008, 8, 18), leather, 0, -0.2 + i * 0.055, 0, Math.PI / 2);
      P(THREE, g, new THREE.SphereGeometry(0.048, 14, 10), gold, 0, -0.36, 0);
      gem(THREE, g, 0xff3a5c, 0.02, 0, -0.36, 0.042, 0);
      P(THREE, g, new THREE.CylinderGeometry(0.046, 0.046, 0.2, 14), darkMetal, 0, 0.6, 0); // eye block
      engravedBand(THREE, g, 0.048, 0.52, gold, goldDark);
      engravedBand(THREE, g, 0.048, 0.68, gold, goldDark);
      /* crescent blade profile, extruded with bevel */
      var bs = new THREE.Shape();
      bs.moveTo(0.02, 0.34);
      bs.bezierCurveTo(0.3, 0.36, 0.42, 0.18, 0.43, 0.0);
      bs.bezierCurveTo(0.42, -0.18, 0.3, -0.36, 0.02, -0.34);
      bs.bezierCurveTo(0.14, -0.16, 0.16, 0.16, 0.02, 0.34);
      var bladeGeo = new THREE.ExtrudeGeometry(bs, { depth: 0.034, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.014, bevelSegments: 2, curveSegments: 20 });
      P(THREE, g, bladeGeo, steel, 0.01, 0.6, -0.017);
      /* bright cutting edge following the crescent */
      var edgePts = [];
      for (i = 0; i <= 16; i++) {
        var et = i / 16, ea = Math.PI * (0.5 - et);
        edgePts.push(new THREE.Vector3(0.01 + 0.415 * Math.cos(ea * 0.92), 0.6 + 0.345 * Math.sin(ea), 0));
      }
      P(THREE, g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edgePts), 32, 0.011, 8),
        mat(THREE, 0xf2f7fc, { metalness: 0.95, roughness: 0.1 }), 0, 0, 0);
      /* engraved cheek ring + gem on both faces */
      [0.032, -0.032].forEach(function (z) {
        P(THREE, g, new THREE.TorusGeometry(0.085, 0.009, 8, 28), gold, 0.2, 0.6, z);
        P(THREE, g, new THREE.TorusGeometry(0.058, 0.006, 8, 24), goldDark, 0.2, 0.6, z);
      });
      gem(THREE, g, 0x33d6ff, 0.03, 0.2, 0.6, 0.038, 0);
      /* back spike + top spike */
      P(THREE, g, new THREE.ConeGeometry(0.045, 0.26, 12), steel, -0.16, 0.6, 0, 0, 0, Math.PI / 2);
      P(THREE, g, new THREE.ConeGeometry(0.032, 0.18, 12), gold, 0, 0.79, 0);
    } else if (id === 'weapon_blade') {
      /* Longsword: extruded diamond-section blade profile, glowing fuller,
       * swept gold guard with quillon finials, wrapped grip, faceted pommel gem. */
      P(THREE, g, new THREE.CylinderGeometry(0.029, 0.032, 0.27, 14), leather, 0, -0.03, 0);
      for (i = 0; i < 5; i++)
        P(THREE, g, new THREE.TorusGeometry(0.032, 0.006, 8, 18), goldDark, 0, -0.13 + i * 0.05, 0, Math.PI / 2);
      P(THREE, g, new THREE.CylinderGeometry(0.045, 0.03, 0.05, 14), gold, 0, -0.19, 0);
      gem(THREE, g, 0x33d6ff, 0.034, 0, -0.25, 0, 0).rotation.x = Math.PI / 2;
      /* guard: centre block + swept quillons */
      P(THREE, g, new THREE.BoxGeometry(0.09, 0.05, 0.075), gold, 0, 0.13, 0);
      gem(THREE, g, 0xff3a5c, 0.022, 0, 0.13, 0.045, 0);
      [-1, 1].forEach(function (sd) {
        var qPts = [new THREE.Vector3(sd * 0.03, 0.13, 0), new THREE.Vector3(sd * 0.13, 0.125, 0),
                    new THREE.Vector3(sd * 0.2, 0.15, 0), new THREE.Vector3(sd * 0.235, 0.2, 0)];
        P(THREE, g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(qPts), 16, 0.017, 10), gold, 0, 0, 0);
        P(THREE, g, new THREE.SphereGeometry(0.028, 12, 10), goldGlow, sd * 0.24, 0.21, 0);
      });
      /* blade: extruded profile with bevel = diamond cross-section + point */
      var bl = new THREE.Shape();
      bl.moveTo(-0.045, 0); bl.lineTo(0.045, 0); bl.lineTo(0.04, 0.78);
      bl.lineTo(0, 0.98); bl.lineTo(-0.04, 0.78); bl.closePath();
      P(THREE, g, new THREE.ExtrudeGeometry(bl, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.011, bevelSize: 0.016, bevelSegments: 2 }),
        steel, 0, 0.155, -0.006);
      /* fuller: recessed dark channel + glowing core line, both faces */
      [0.014, -0.014].forEach(function (z) {
        P(THREE, g, new THREE.BoxGeometry(0.02, 0.72, 0.004), steelDark, 0, 0.53, z);
        P(THREE, g, new THREE.BoxGeometry(0.008, 0.7, 0.005),
          mat(THREE, 0x111111, { emissive: 0x33d6ff, emissiveIntensity: 1.1 }), 0, 0.53, z * 1.15);
      });
      /* ricasso engraving */
      engravedBand(THREE, g, 0.052, 0.19, gold, goldDark);
    } else if (id === 'weapon_staff') {
      /* Staff: twisted-look shaft with gold collars, claw prongs holding a
       * glowing orb with inner core, orbiting ring + gems, hanging charms. */
      P(THREE, g, new THREE.CylinderGeometry(0.025, 0.032, 1.55, 14), wood, 0, 0.28, 0);
      for (i = 0; i < 14; i++) { // spiral vine wrap up the shaft
        a = i / 14 * Math.PI * 4;
        P(THREE, g, new THREE.SphereGeometry(0.011, 8, 6), goldDark,
          Math.cos(a) * 0.031, -0.42 + i * 0.095, Math.sin(a) * 0.031);
      }
      [0.88, 0.1, -0.42].forEach(function (y) {
        P(THREE, g, new THREE.CylinderGeometry(0.042, 0.042, 0.05, 16), gold, 0, y, 0);
        engravedBand(THREE, g, 0.043, y, goldGlow, goldDark);
      });
      P(THREE, g, new THREE.ConeGeometry(0.03, 0.12, 12), gold, 0, -0.55, 0, Math.PI); // butt spike
      /* orb + inner core + shell */
      P(THREE, g, new THREE.SphereGeometry(0.115, 32, 22),
        mat(THREE, 0xcdf1ff, { emissive: 0x33d6ff, emissiveIntensity: 1.25, roughness: 0.12 }), 0, 1.22, 0);
      P(THREE, g, new THREE.IcosahedronGeometry(0.055, 0),
        mat(THREE, 0xffffff, { emissive: 0x9fe4ff, emissiveIntensity: 2.0, flatShading: true }), 0, 1.22, 0, 0.4, 0.6, 0);
      P(THREE, g, new THREE.SphereGeometry(0.175, 28, 20),
        new THREE.MeshBasicMaterial({ color: 0x33d6ff, transparent: true, opacity: 0.15, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 1.22, 0);
      /* orbiting engraved ring with gems */
      var ring = new THREE.Group(); ring.position.set(0, 1.22, 0); ring.rotation.set(Math.PI / 2.5, 0.35, 0); g.add(ring);
      P(THREE, ring, new THREE.TorusGeometry(0.175, 0.013, 10, 48), gold, 0, 0, 0);
      for (i = 0; i < 6; i++) {
        a = i / 6 * Math.PI * 2;
        gem(THREE, ring, i % 2 ? 0x9b59ff : 0x33d6ff, 0.018, Math.cos(a) * 0.175, Math.sin(a) * 0.175, 0, 0);
      }
      /* claw prongs cradling the orb */
      for (i = 0; i < 4; i++) {
        a = i / 4 * Math.PI * 2 + Math.PI / 4;
        var clawPts = [new THREE.Vector3(Math.cos(a) * 0.045, 0.92, Math.sin(a) * 0.045),
                       new THREE.Vector3(Math.cos(a) * 0.13, 1.04, Math.sin(a) * 0.13),
                       new THREE.Vector3(Math.cos(a) * 0.135, 1.2, Math.sin(a) * 0.135),
                       new THREE.Vector3(Math.cos(a) * 0.1, 1.33, Math.sin(a) * 0.1)];
        P(THREE, g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(clawPts), 20, 0.014, 8), gold, 0, 0, 0);
        P(THREE, g, new THREE.SphereGeometry(0.017, 10, 8), goldGlow, Math.cos(a) * 0.1, 1.345, Math.sin(a) * 0.1);
      }
      /* hanging charms */
      [-1, 1].forEach(function (sd) {
        P(THREE, g, new THREE.CylinderGeometry(0.003, 0.003, 0.14, 6), goldDark, sd * 0.07, 0.8, 0.02, 0, 0, sd * 0.18);
        gem(THREE, g, sd > 0 ? 0x39d353 : 0xff3a5c, 0.02, sd * 0.083, 0.71, 0.02, 0);
      });
    } else if (id === 'wings_dark' || id === 'wings_feather') {
      /* Layered wings: arm bone, covert rows, long primary + secondary flight
       * feathers (real feather shapes with shafts). Dark = violet-black with
       * purple sheen + gold claw; feather = ivory/gold. Anchor: back socket. */
      var dark = id === 'wings_dark';
      var cols = dark ? [0x3a2450, 0x2c1a40, 0x20122e] : [0xf7efdc, 0xefe0c0, 0xe2cd9c];
      var shaftC = dark ? 0x12081c : 0xbfa06a;
      var mats = cols.map(function (c, ix) {
        return mat(THREE, c, { metalness: dark ? 0.32 : 0.08, roughness: 0.58,
          emissive: dark ? 0x341058 : 0x201804, emissiveIntensity: dark ? 0.5 : 0.25, side: THREE.DoubleSide });
      });
      var shaftM2 = mat(THREE, shaftC, { roughness: 0.7, side: THREE.DoubleSide });
      [-1, 1].forEach(function (sd) {
        var wing = new THREE.Group();
        wing.position.set(sd * 0.07, 0.05, -0.03);
        wing.rotation.set(-0.08, -sd * 0.34, sd * 0.1);
        g.add(wing);
        /* arm bone sweeping up-out */
        var armPts = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(sd * 0.3, 0.34, -0.02),
                      new THREE.Vector3(sd * 0.62, 0.52, -0.05), new THREE.Vector3(sd * 0.88, 0.58, -0.07)];
        P(THREE, wing, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(armPts), 24, 0.032, 10), mats[1], 0, 0, 0);
        P(THREE, wing, new THREE.SphereGeometry(0.075, 16, 12), mats[0], sd * 0.04, 0.06, 0, 0, 0, 0, 1.25, 0.85, 0.7); // shoulder
        if (dark) P(THREE, wing, new THREE.ConeGeometry(0.02, 0.11, 10), gold, sd * 0.62, 0.58, -0.05, 0, 0, -sd * 0.7); // wing claw
        else gem(THREE, wing, 0xe8c45c, 0.026, sd * 0.1, 0.1, 0.045, 0);
        /* primaries: longest, fanning from the tip down */
        var nP = 6;
        for (i = 0; i < nP; i++) {
          var t = i / (nP - 1);
          feather(THREE, wing, mats[2], shaftM2, 0.95 - t * 0.28, 0.13,
            sd * (0.86 - t * 0.3), 0.56 - t * 0.2, -0.06 - t * 0.02,
            Math.PI + sd * (0.95 - t * 0.62), sd * 0.12);
        }
        /* secondaries: mid row along the arm */
        var nS = 6;
        for (i = 0; i < nS; i++) {
          var t2 = i / (nS - 1);
          feather(THREE, wing, mats[1], shaftM2, 0.72 - t2 * 0.16, 0.125,
            sd * (0.52 - t2 * 0.42), 0.44 - t2 * 0.3, -0.035 - t2 * 0.015,
            Math.PI + sd * (0.55 - t2 * 0.4), sd * 0.1);
        }
        /* coverts: two short overlapping rows dressing the arm */
        for (var rI = 0; rI < 2; rI++) {
          var nC = 6 - rI;
          for (i = 0; i < nC; i++) {
            var t3 = i / (nC - 1);
            feather(THREE, wing, mats[rI], shaftM2, 0.4 - rI * 0.09 - t3 * 0.05, 0.115,
              sd * (0.58 - t3 * 0.5), 0.5 - t3 * 0.34 + rI * 0.07, -0.012 + rI * 0.02,
              Math.PI + sd * (0.6 - t3 * 0.45), sd * 0.08);
          }
        }
      });
      /* centre mount plate where wings meet the back */
      P(THREE, g, new THREE.SphereGeometry(0.11, 18, 12),
        mat(THREE, dark ? 0x241430 : 0xe8c45c, { metalness: 0.7, roughness: 0.35 }),
        0, 0.08, -0.02, 0, 0, 0, 1.15, 1.3, 0.55);
      gem(THREE, g, dark ? 0x9b59ff : 0xff3a5c, 0.03, 0, 0.1, -0.085, Math.PI);
    } else if (id === 'weapon_dagger') {
      /* Emerald dagger: leaf blade, fuller glow, swept guard, wrapped grip. */
      P(THREE,g,new THREE.CylinderGeometry(0.024,0.027,0.2,12),leather,0,-0.02,0);
      for(i=0;i<4;i++)P(THREE,g,new THREE.TorusGeometry(0.027,0.005,8,16),gold,0,-0.09+i*0.045,0,Math.PI/2);
      gem(THREE,g,0x00c853,0.026,0,-0.16,0,0);
      P(THREE,g,new THREE.BoxGeometry(0.2,0.032,0.05),gold,0,0.1,0);
      [-1,1].forEach(function(sd){P(THREE,g,new THREE.SphereGeometry(0.024,12,10),goldGlow,sd*0.105,0.1,0);});
      var ds=new THREE.Shape();ds.moveTo(-0.038,0);ds.bezierCurveTo(-0.045,0.2,-0.02,0.36,0,0.48);ds.bezierCurveTo(0.02,0.36,0.045,0.2,0.038,0);ds.closePath();
      P(THREE,g,new THREE.ExtrudeGeometry(ds,{depth:0.01,bevelEnabled:true,bevelThickness:0.009,bevelSize:0.012,bevelSegments:2,curveSegments:14}),steel,0,0.12,-0.005);
      P(THREE,g,new THREE.BoxGeometry(0.007,0.34,0.004),mat(THREE,0x111111,{emissive:0x00ff9c,emissiveIntensity:1.2}),0,0.3,0.016);
      gem(THREE,g,0x00c853,0.018,0,0.1,0.032,0);
    } else if (id === 'weapon_katana') {
      /* Katana: curved single-edge blade, round tsuba, diamond-wrapped tsuka. */
      P(THREE,g,new THREE.CylinderGeometry(0.026,0.026,0.34,12),mat(THREE,0x14213a,{roughness:0.8}),0,-0.05,0);
      for(i=0;i<6;i++){a=i*0.9;P(THREE,g,new THREE.BoxGeometry(0.014,0.014,0.006),gold,Math.cos(a)*0.026,-0.19+i*0.055,Math.sin(a)*0.026,0,-a,0.7);}
      P(THREE,g,new THREE.CylinderGeometry(0.032,0.032,0.025,14),gold,0,-0.235,0);
      P(THREE,g,new THREE.CylinderGeometry(0.085,0.085,0.014,28),darkMetal,0,0.135,0);
      P(THREE,g,new THREE.TorusGeometry(0.085,0.008,8,32),gold,0,0.135,0,Math.PI/2);
      for(i=0;i<8;i++){a=i/8*Math.PI*2;P(THREE,g,new THREE.OctahedronGeometry(0.009,0),goldGlow,Math.cos(a)*0.068,0.145,Math.sin(a)*0.068);}
      var ks=new THREE.Shape();ks.moveTo(-0.042,0);ks.bezierCurveTo(-0.034,0.45,0.008,0.8,0.082,1.02);ks.lineTo(0.122,0.97);ks.bezierCurveTo(0.058,0.72,0.04,0.4,0.044,0);ks.closePath();
      P(THREE,g,new THREE.ExtrudeGeometry(ks,{depth:0.016,bevelEnabled:true,bevelThickness:0.01,bevelSize:0.012,bevelSegments:2,curveSegments:20}),steel,0,0.15,-0.004);
      var kPts=[];for(i=0;i<=10;i++){var kt=i/10;kPts.push(new THREE.Vector3(0.032+0.07*kt*kt,0.18+0.8*kt,0.012));}
      P(THREE,g,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(kPts),24,0.008,6),mat(THREE,0x111111,{emissive:0x00ff9c,emissiveIntensity:1.5}),0,0,0);
    } else if (id === 'weapon_bow') {
      /* Recurve bow: swept limbs, gold tips, string, nocked emerald arrow. Grip at origin. */
      [-1,1].forEach(function(sd){
        var pts=[new THREE.Vector3(0,sd*0.06,0),new THREE.Vector3(0.09,sd*0.34,0),new THREE.Vector3(0.13,sd*0.62,0),new THREE.Vector3(0.05,sd*0.86,0)];
        P(THREE,g,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),24,0.044,12),wood,0,0,0);
        P(THREE,g,new THREE.ConeGeometry(0.04,0.15,12),gold,0.045,sd*0.9,0,0,0,sd>0?-0.35:Math.PI+0.35);
        for(i=1;i<4;i++)P(THREE,g,new THREE.TorusGeometry(0.046,0.01,8,16),gold,0.06+i*0.022,sd*(0.24+i*0.17),0,Math.PI/2,0,sd*0.25);
      });
      P(THREE,g,new THREE.CylinderGeometry(0.05,0.05,0.24,14),leather,0,0,0);
      gem(THREE,g,0x00c853,0.03,0.05,0,0.03,0);
      P(THREE,g,new THREE.CylinderGeometry(0.007,0.007,1.72,8),mat(THREE,0xe8e0c8,{roughness:0.7}),0.05,0,0);
      P(THREE,g,new THREE.CylinderGeometry(0.013,0.013,0.84,10),wood,0.05,0,0.01,0,0,Math.PI/2);
      P(THREE,g,new THREE.ConeGeometry(0.034,0.14,12),steel,0.5,0,0.01,0,0,-Math.PI/2);
      [-1,1].forEach(function(sd){feather(THREE,g,mat(THREE,0x00a86b,{side:THREE.DoubleSide,roughness:0.7}),goldDark,0.13,0.045,-0.3,sd*0.035,0.01,Math.PI/2+sd*0.5,0);});
    } else if (id === 'weapon_spear') {
      /* Spear: long shaft, leaf blade with emerald fuller, wings, butt spike. */
      P(THREE,g,new THREE.CylinderGeometry(0.036,0.042,1.7,16),wood,0,0.25,0);
      for(i=0;i<8;i++)P(THREE,g,new THREE.TorusGeometry(0.028,0.005,8,16),leather,0,-0.35+i*0.06,0,Math.PI/2);
      [0.95,0.35,-0.5].forEach(function(y){P(THREE,g,new THREE.CylinderGeometry(0.04,0.04,0.045,16),gold,0,y,0);engravedBand(THREE,g,0.041,y,goldGlow,goldDark);});
      P(THREE,g,new THREE.ConeGeometry(0.028,0.16,12),gold,0,-0.68,0,Math.PI);
      var ss=new THREE.Shape();ss.moveTo(-0.078,0);ss.bezierCurveTo(-0.085,0.22,-0.035,0.42,0,0.6);ss.bezierCurveTo(0.035,0.42,0.085,0.22,0.078,0);ss.closePath();
      P(THREE,g,new THREE.ExtrudeGeometry(ss,{depth:0.012,bevelEnabled:true,bevelThickness:0.01,bevelSize:0.013,bevelSegments:2,curveSegments:16}),steel,0,1.08,-0.006);
      P(THREE,g,new THREE.BoxGeometry(0.014,0.46,0.006),mat(THREE,0x111111,{emissive:0x00ff9c,emissiveIntensity:1.6}),0,1.32,0.018);
      [-1,1].forEach(function(sd){P(THREE,g,new THREE.ConeGeometry(0.02,0.16,10),gold,sd*0.1,1.02,0,0,0,sd*1.15);});
      gem(THREE,g,0x00c853,0.024,0,1.02,0.04,0);
    } else if (id === 'weapon_mace') {
      /* Flanged mace: steel head, 8 gold-edged flanges, emerald core. */
      P(THREE,g,new THREE.CylinderGeometry(0.026,0.03,0.72,14),darkMetal,0,0.05,0);
      for(i=0;i<5;i++)P(THREE,g,new THREE.TorusGeometry(0.03,0.006,8,16),leather,0,-0.24+i*0.06,0,Math.PI/2);
      P(THREE,g,new THREE.SphereGeometry(0.045,14,10),gold,0,-0.36,0);gem(THREE,g,0x00c853,0.02,0,-0.36,0.04,0);
      P(THREE,g,new THREE.CylinderGeometry(0.075,0.055,0.34,18),steelDark,0,0.58,0);
      for(i=0;i<8;i++){a=i/8*Math.PI*2;
        P(THREE,g,new THREE.BoxGeometry(0.018,0.34,0.085),steel,Math.cos(a)*0.1,0.58,Math.sin(a)*0.1,0,-a,0);
        P(THREE,g,new THREE.BoxGeometry(0.008,0.3,0.012),gold,Math.cos(a)*0.145,0.58,Math.sin(a)*0.145,0,-a,0);}
      P(THREE,g,new THREE.ConeGeometry(0.035,0.16,12),gold,0,0.83,0);
      gem(THREE,g,0x00c853,0.028,0,0.58,0.105,0);
      engravedBand(THREE,g,0.062,0.4,gold,goldDark);
    } else if (id === 'weapon_hammer') {
      /* War hammer: block head, beak spike, engraved faces, emerald inlay. */
      P(THREE,g,new THREE.CylinderGeometry(0.028,0.034,0.95,14),wood,0,0.1,0);
      for(i=0;i<6;i++)P(THREE,g,new THREE.TorusGeometry(0.032,0.007,8,16),leather,0,-0.3+i*0.06,0,Math.PI/2);
      P(THREE,g,new THREE.SphereGeometry(0.048,14,10),gold,0,-0.42,0);
      P(THREE,g,new THREE.BoxGeometry(0.42,0.24,0.24),steelDark,0.02,0.62,0);
      P(THREE,g,new THREE.BoxGeometry(0.46,0.18,0.18),steel,0.02,0.62,0);
      [-0.2,0.24].forEach(function(x){P(THREE,g,new THREE.BoxGeometry(0.05,0.27,0.27),gold,x,0.62,0);});
      [0.135,-0.135].forEach(function(z){P(THREE,g,new THREE.TorusGeometry(0.075,0.01,8,24),gold,0.02,0.62,z);});
      gem(THREE,g,0x00c853,0.04,0.02,0.62,0.14,0);
      P(THREE,g,new THREE.ConeGeometry(0.045,0.3,12),steel,-0.36,0.62,0,0,0,Math.PI/2);
      P(THREE,g,new THREE.ConeGeometry(0.032,0.18,12),gold,0.02,0.83,0);
      engravedBand(THREE,g,0.045,0.42,gold,goldDark);
    } else if (id === 'weapon_pick') {
      /* War pick: curved twin beaks, gold collars, wrapped haft. */
      P(THREE,g,new THREE.CylinderGeometry(0.027,0.033,0.95,14),wood,0,0.08,0);
      for(i=0;i<6;i++)P(THREE,g,new THREE.TorusGeometry(0.031,0.007,8,16),leather,0,-0.3+i*0.06,0,Math.PI/2);
      P(THREE,g,new THREE.SphereGeometry(0.046,14,10),gold,0,-0.43,0);
      P(THREE,g,new THREE.CylinderGeometry(0.055,0.055,0.18,14),darkMetal,0,0.58,0);
      engravedBand(THREE,g,0.057,0.5,gold,goldDark);engravedBand(THREE,g,0.057,0.66,gold,goldDark);
      [-1,1].forEach(function(sd){
        var pts=[new THREE.Vector3(0,0.62,0),new THREE.Vector3(sd*0.22,0.68,0),new THREE.Vector3(sd*0.4,0.58,0),new THREE.Vector3(sd*0.5,0.38,0)];
        P(THREE,g,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),20,0.032,10),steel,0,0,0);
        P(THREE,g,new THREE.ConeGeometry(0.03,0.18,10),steel,sd*0.52,0.3,0,0,0,sd*0.25+Math.PI);
      });
      P(THREE,g,new THREE.ConeGeometry(0.03,0.16,12),gold,0,0.76,0);
      gem(THREE,g,0x00c853,0.026,0,0.58,0.055,0);
    } else if (id === 'weapon_shield') {
      /* Heater shield: emerald enamel, gold rim/boss, silver crest, back straps. Origin centre. */
      var hs=new THREE.Shape();hs.moveTo(-0.34,0.42);hs.lineTo(0.34,0.42);hs.bezierCurveTo(0.36,0.05,0.24,-0.3,0,-0.5);hs.bezierCurveTo(-0.24,-0.3,-0.36,0.05,-0.34,0.42);
      P(THREE,g,new THREE.ExtrudeGeometry(hs,{depth:0.045,bevelEnabled:true,bevelThickness:0.02,bevelSize:0.022,bevelSegments:2,curveSegments:20}),
        mat(THREE,0x0a8a4a,{metalness:0.55,roughness:0.28}),0,0,-0.02);
      var rimPts=[[-0.34,0.42],[0.34,0.42],[0.355,0.15],[0.3,-0.18],[0.16,-0.38],[0,-0.5],[-0.16,-0.38],[-0.3,-0.18],[-0.355,0.15]].map(function(q){return new THREE.Vector3(q[0],q[1],0.05);});
      P(THREE,g,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts,true),64,0.018,8),gold,0,0,0);
      P(THREE,g,new THREE.SphereGeometry(0.11,24,16),gold,0,0.05,0.05,0,0,0,1,1,0.55);
      gem(THREE,g,0x00c853,0.045,0,0.05,0.115,0);
      P(THREE,g,new THREE.BoxGeometry(0.09,0.74,0.025),goldGlow,0,-0.02,0.045);
      P(THREE,g,new THREE.BoxGeometry(0.54,0.09,0.025),goldGlow,0,0.24,0.045);
      for(i=0;i<10;i++){a=i/10*Math.PI*2;P(THREE,g,new THREE.OctahedronGeometry(0.016,0),goldGlow,Math.sin(a)*0.29,Math.cos(a)*0.36-0.02,0.06);}
      [-0.12,0.12].forEach(function(x){P(THREE,g,new THREE.TorusGeometry(0.09,0.018,8,20),leather,x,0.05,-0.07,0,0.3,0);});
    } else if (id === 'weapon_wand') {
      /* Wand: tapered ebony, gold spiral, emerald crystal in claw setting. */
      P(THREE,g,new THREE.CylinderGeometry(0.012,0.03,0.72,14),mat(THREE,0x1c1420,{roughness:0.5,metalness:0.2}),0,0.18,0);
      for(i=0;i<12;i++){a=i/12*Math.PI*5;P(THREE,g,new THREE.SphereGeometry(0.008,8,6),gold,Math.cos(a)*0.024,-0.12+i*0.055,Math.sin(a)*0.024);}
      P(THREE,g,new THREE.SphereGeometry(0.04,14,10),gold,0,-0.2,0);gem(THREE,g,0x9b59ff,0.02,0,-0.2,0.035,0);
      P(THREE,g,new THREE.CylinderGeometry(0.04,0.025,0.07,14),gold,0,0.56,0);
      P(THREE,g,new THREE.OctahedronGeometry(0.075,0),mat(THREE,0x00c853,{emissive:0x00c853,emissiveIntensity:0.9,flatShading:true,roughness:0.12}),0,0.72,0,0,0.4,0,0.75,1.7,0.75);
      P(THREE,g,new THREE.SphereGeometry(0.13,20,14),new THREE.MeshBasicMaterial({color:0x00ff9c,transparent:true,opacity:0.14,blending:THREE.AdditiveBlending,depthWrite:false}),0,0.72,0);
      for(i=0;i<4;i++){a=i/4*Math.PI*2+0.4;P(THREE,g,new THREE.ConeGeometry(0.012,0.14,8),gold,Math.cos(a)*0.045,0.63,Math.sin(a)*0.045,Math.sin(a)*0.4,0,-Math.cos(a)*0.4);}
    } else if (id === 'hat_circlet') {
      /* Emerald circlet: engraved band, leaf sides, drop gem. */
      P(THREE,g,new THREE.TorusGeometry(0.24,0.018,12,48),gold,0,0,0,Math.PI/2);
      engravedBand(THREE,g,0.24,0.012,goldGlow,goldDark);
      for(i=0;i<12;i++){a=i/12*Math.PI*2;P(THREE,g,new THREE.OctahedronGeometry(0.013,0),i%2?goldGlow:mat(THREE,0x00c853,{emissive:0x00c853,emissiveIntensity:0.7,flatShading:true}),Math.cos(a)*0.24,0.025,Math.sin(a)*0.24,0,-a,0,1,1.6,0.6);}
      gem(THREE,g,0x00c853,0.04,0,0.01,0.245,0);
      P(THREE,g,new THREE.CylinderGeometry(0.004,0.004,0.07,6),gold,0,-0.07,0.24);
      gem(THREE,g,0x00c853,0.022,0,-0.13,0.24,0);
      [-1,1].forEach(function(sd){feather(THREE,g,gold,goldDark,0.16,0.05,sd*0.23,0.01,0.03,-sd*1.15,sd*0.4);});
    } else if (id === 'shoulder_pauldrons') {
      /* Layered emerald/gold pauldrons. Origin chest centre, shells at +-0.34. */
      [-1,1].forEach(function(sd){
        for(var L=0;L<3;L++)
          P(THREE,g,new THREE.SphereGeometry(0.19-L*0.018,24,14,0,Math.PI*2,0,Math.PI*0.55),
            L===1?mat(THREE,0x046a38,{metalness:0.7,roughness:0.3}):gold,
            sd*(0.34+L*0.035),0.02-L*0.085,0,0,0,sd*(0.25+L*0.18),1.15,0.85,1.15);
        P(THREE,g,new THREE.TorusGeometry(0.17,0.014,8,28),goldGlow,sd*0.36,-0.14,0,Math.PI/2,0,sd*0.3);
        gem(THREE,g,0x00c853,0.032,sd*0.36,0.1,0.15,sd*0.3);
        P(THREE,g,new THREE.ConeGeometry(0.025,0.14,10),gold,sd*0.48,0.16,-0.02,0,0,-sd*0.5);
      });
      P(THREE,g,new THREE.TorusGeometry(0.3,0.012,8,36),goldDark,0,0.06,-0.05,Math.PI/2.3);
    } else if (id === 'cape_emerald') {
      /* Emerald cape: shaped cloth, gold trim, clasp chain. Origin neck, hangs -Y. */
      var cs=new THREE.Shape();cs.moveTo(-0.3,0);cs.bezierCurveTo(-0.42,-0.5,-0.46,-0.95,-0.38,-1.25);
      cs.bezierCurveTo(-0.15,-1.12,0.15,-1.12,0.38,-1.25);cs.bezierCurveTo(0.46,-0.95,0.42,-0.5,0.3,0);cs.closePath();
      P(THREE,g,new THREE.ExtrudeGeometry(cs,{depth:0.018,bevelEnabled:true,bevelThickness:0.008,bevelSize:0.01,bevelSegments:1,curveSegments:18}),
        mat(THREE,0x035c30,{roughness:0.85,metalness:0.05,side:THREE.DoubleSide}),0,0,-0.01);
      var trim=[];for(i=0;i<=16;i++){var tt2=i/16;trim.push(new THREE.Vector3(-0.38+tt2*0.76,-1.24+Math.sin(tt2*Math.PI)*0.1,0.02));}
      P(THREE,g,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(trim),32,0.014,8),gold,0,0,0);
      P(THREE,g,new THREE.TorusGeometry(0.3,0.016,8,32,Math.PI),gold,0,0.02,0.03,0,0,Math.PI);
      [-1,1].forEach(function(sd){gem(THREE,g,0x00c853,0.03,sd*0.29,0.02,0.05,0);});
      [-0.3,-0.18,-0.06,0.06,0.18,0.3].forEach(function(fx,fi){var fp=[new THREE.Vector3(fx*0.7,-0.04,-0.03),new THREE.Vector3(fx,-0.55,-0.055-(fi%2)*0.035),new THREE.Vector3(fx*1.08,-1.18,-0.04)];P(THREE,g,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(fp),16,0.02,8),mat(THREE,fi%2?0x0a7a42:0x024a26,{roughness:0.9,side:THREE.DoubleSide}),0,0,0);});
      gem(THREE,g,0xe8c45c,0.045,0,-0.55,-0.09,Math.PI);
      P(THREE,g,new THREE.TorusGeometry(0.11,0.01,8,28),gold,0,-0.55,0.025);
    } else if (id === 'amulet_emerald') {
      /* Amulet: gold chain arc + emerald pendant in engraved setting. Origin neck. */
      var ch=[];for(i=0;i<=16;i++){a=Math.PI*(i/16);ch.push(new THREE.Vector3(Math.cos(a)*0.24,-Math.sin(a)*0.3,0.02+Math.sin(a)*0.05));}
      P(THREE,g,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ch),40,0.009,8),gold,0,0,0);
      for(i=0;i<9;i++){a=Math.PI*(i/8);P(THREE,g,new THREE.SphereGeometry(0.013,8,6),goldGlow,Math.cos(a)*0.24,-Math.sin(a)*0.3,0.03+Math.sin(a)*0.05);}
      P(THREE,g,new THREE.TorusGeometry(0.085,0.016,10,28),gold,0,-0.38,0.08);
      P(THREE,g,new THREE.OctahedronGeometry(0.062,0),mat(THREE,0x00c853,{emissive:0x00c853,emissiveIntensity:0.85,flatShading:true,roughness:0.12}),0,-0.38,0.085,0,0,0,0.8,1.25,0.6);
      for(i=0;i<8;i++){a=i/8*Math.PI*2;P(THREE,g,new THREE.OctahedronGeometry(0.011,0),goldGlow,Math.cos(a)*0.085,-0.38+Math.sin(a)*0.085,0.09);}
    } else if (id === 'belt_pouches') {
      /* Adventurer belt: leather, gold buckle, pouches, potion vial. Origin waist. */
      P(THREE,g,new THREE.TorusGeometry(0.29,0.03,12,40),leather,0,0,0,Math.PI/2,0,0,1,1,0.74);
      P(THREE,g,new THREE.TorusGeometry(0.3,0.012,8,40),gold,0,0.04,0,Math.PI/2,0,0,1,1,0.82);
      P(THREE,g,new THREE.BoxGeometry(0.11,0.085,0.035),gold,0,0,0.225);
      gem(THREE,g,0x00c853,0.026,0,0,0.255,0);
      [-1,1].forEach(function(sd){
        P(THREE,g,new THREE.SphereGeometry(0.085,18,12),mat(THREE,0x6a4526,{roughness:0.9}),sd*0.26,-0.11,0.1,0,sd*0.5,0,1,1.15,0.72);
        P(THREE,g,new THREE.SphereGeometry(0.088,18,10),goldDark,sd*0.26,-0.035,0.1,0,sd*0.5,0,1,0.42,0.75);
        P(THREE,g,new THREE.SphereGeometry(0.018,10,8),goldGlow,sd*0.27,-0.05,0.175);
      });
      P(THREE,g,new THREE.CylinderGeometry(0.032,0.038,0.13,14),mat(THREE,0x00c853,{emissive:0x00c853,emissiveIntensity:0.8,roughness:0.15}),0.16,-0.12,0.24);
      P(THREE,g,new THREE.CylinderGeometry(0.014,0.014,0.04,10),wood,0.16,-0.035,0.24);
    } else if (id === 'backpack_adventurer') {
      /* Backpack: emerald canvas, flap, straps, bedroll, side lantern hook. Origin centre back. */
      P(THREE,g,new THREE.SphereGeometry(0.32,26,18),mat(THREE,0x035c30,{roughness:0.9}),0,-0.02,0,0,0,0,0.78,1.05,0.52);
      P(THREE,g,new THREE.SphereGeometry(0.24,20,12),mat(THREE,0x046a38,{roughness:0.9}),0,0.3,0,0,0,0,1,0.55,0.65);
      P(THREE,g,new THREE.BoxGeometry(0.4,0.24,0.05),leather,0,0.16,-0.16);
      P(THREE,g,new THREE.SphereGeometry(0.19,22,14),mat(THREE,0x5a3d22,{roughness:0.9}),0,-0.14,-0.15,0,0,0,1,0.9,0.42);
      gem(THREE,g,0x00c853,0.03,0,0.16,-0.2,Math.PI);
      [-1,1].forEach(function(sd){
        P(THREE,g,new THREE.TorusGeometry(0.17,0.016,8,24),leather,sd*0.16,0.05,0.15,0,sd*0.25,0);
        P(THREE,g,new THREE.BoxGeometry(0.07,0.5,0.03),goldDark,sd*0.17,0,-0.17);
      });
      P(THREE,g,new THREE.CylinderGeometry(0.09,0.09,0.5,16),mat(THREE,0x7a2e4a,{roughness:0.9}),0,0.44,0,0,0,Math.PI/2);
      [-0.16,0.16].forEach(function(x){P(THREE,g,new THREE.TorusGeometry(0.092,0.012,8,20),gold,x,0.44,0,0,Math.PI/2,0);});
      P(THREE,g,new THREE.CylinderGeometry(0.045,0.05,0.16,12),mat(THREE,0x33d6ff,{emissive:0x33d6ff,emissiveIntensity:0.6,roughness:0.2}),0.29,-0.12,-0.05);
    } else if (id === 'pet_lantern') {
      /* Floating lantern spirit: gold cage, emerald flame, ring handle, tassel. */
      P(THREE,g,new THREE.TorusGeometry(0.07,0.012,8,24),gold,0,0.34,0);
      P(THREE,g,new THREE.ConeGeometry(0.16,0.12,8),gold,0,0.24,0);
      P(THREE,g,new THREE.CylinderGeometry(0.13,0.13,0.03,8),goldDark,0,0.17,0);
      P(THREE,g,new THREE.CylinderGeometry(0.13,0.13,0.03,8),goldDark,0,-0.17,0);
      for(i=0;i<8;i++){a=i/8*Math.PI*2;P(THREE,g,new THREE.BoxGeometry(0.016,0.34,0.016),gold,Math.cos(a)*0.125,0,Math.sin(a)*0.125,0,-a,0);}
      P(THREE,g,new THREE.SphereGeometry(0.095,24,16),mat(THREE,0xd8ffe9,{emissive:0x00ff9c,emissiveIntensity:1.6,roughness:0.2}),0,0,0,0,0,0,0.85,1.25,0.85);
      [-0.035,0.035].forEach(function(x){P(THREE,g,new THREE.SphereGeometry(0.014,10,8),mat(THREE,0x04241a,{roughness:0.4}),x,0.03,0.082,0,0,0,0.8,1.3,0.5);});
      P(THREE,g,new THREE.SphereGeometry(0.19,20,14),new THREE.MeshBasicMaterial({color:0x00ff9c,transparent:true,opacity:0.13,blending:THREE.AdditiveBlending,depthWrite:false}),0,0,0);
      P(THREE,g,new THREE.ConeGeometry(0.045,0.18,10),mat(THREE,0xb01e3c,{roughness:0.85}),0,-0.3,0,Math.PI);
      gem(THREE,g,0x00c853,0.022,0,0.24,0.13,0);
    } else if (id === 'pet_fox') {
      /* Sitting fox companion: orange coat, cream chest, big ears, curled tail. */
      var foxM=mat(THREE,0xd96c26,{roughness:0.9}),creamM=mat(THREE,0xf7ead2,{roughness:0.9}),darkM=mat(THREE,0x3a2418,{roughness:0.9});
      P(THREE,g,new THREE.SphereGeometry(0.16,24,16),foxM,0,0.22,0,0,0,0,0.88,1.25,0.9);
      P(THREE,g,new THREE.SphereGeometry(0.12,20,14),creamM,0,0.2,0.075,0,0,0,0.85,1.15,0.7);
      P(THREE,g,new THREE.SphereGeometry(0.125,24,16),foxM,0,0.5,0.02,0,0,0,0.92,0.95,1.0);
      P(THREE,g,new THREE.ConeGeometry(0.055,0.24,14),creamM,0,0.45,0.16,Math.PI/2.25);
      P(THREE,g,new THREE.SphereGeometry(0.022,10,8),darkM,0,0.47,0.27);
      [-1,1].forEach(function(sd){
        P(THREE,g,new THREE.ConeGeometry(0.042,0.24,12),foxM,sd*0.078,0.66,0,0,0,-sd*0.22);
        P(THREE,g,new THREE.ConeGeometry(0.024,0.16,10),creamM,sd*0.075,0.65,0.028,0,0,-sd*0.22);
        P(THREE,g,new THREE.SphereGeometry(0.014,12,10),mat(THREE,0x8a4a00,{emissive:0xcc7700,emissiveIntensity:0.7,roughness:0.25}),sd*0.05,0.53,0.125);
        P(THREE,g,new THREE.SphereGeometry(0.006,8,6),new THREE.MeshBasicMaterial({color:0xffffff}),sd*0.05+0.005,0.54,0.138);
        P(THREE,g,new THREE.CylinderGeometry(0.032,0.028,0.24,10),foxM,sd*0.085,0.12,0.11,0.15,0,sd*0.08);
        P(THREE,g,new THREE.SphereGeometry(0.04,12,8),darkM,sd*0.09,0.025,0.16,0,0,0,1,0.55,1.3);
        P(THREE,g,new THREE.SphereGeometry(0.075,14,10),foxM,sd*0.16,0.08,0.05,0,0,sd*0.4,1,0.7,1.25);
      });
      var tailPts=[new THREE.Vector3(0.12,0.08,-0.12),new THREE.Vector3(0.3,0.07,-0.05),new THREE.Vector3(0.34,0.12,0.14),new THREE.Vector3(0.24,0.16,0.24)];
      P(THREE,g,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tailPts),24,0.075,12),foxM,0,0,0);
      P(THREE,g,new THREE.SphereGeometry(0.08,16,12),creamM,0.23,0.16,0.25,0,0,0,1,0.85,1.15);
      P(THREE,g,new THREE.TorusGeometry(0.095,0.012,8,24),gold,0,0.39,0.03,Math.PI/2.25);
      gem(THREE,g,0x00c853,0.022,0,0.33,0.13,0);
    } else {
      return null; // no real geometry -> caller must hide the card, never fake it
    }
    g.userData.accessoryId = id;
    return g;
  }

  /* Attach to the real glow bot. bot = WorldBotBodies.setBody(...) result. */
  function equip(THREE, bot, id) {
    var item = build(THREE, id);
    if (!item || !bot) return null;
    var sock = bot.sockets || {};
    if (id === 'hat_crown') { item.position.set(0, 0.345, 0); (sock.head || bot.root).add(item); }
    else if (id === 'hat_halo') { item.position.set(0, 0.6, 0); (sock.head || bot.root).add(item); }
    else if (id === 'hat_horns') { item.position.set(0, 0.335, 0); (sock.head || bot.root).add(item); }
    else if (id === 'wings_dark' || id === 'wings_feather') { item.position.set(0, 0.02, -0.03); (sock.back || bot.root).add(item); }
    else if (id.indexOf('weapon_') === 0) {
      if (id === 'weapon_axe') { item.rotation.y = Math.PI; item.rotation.z = -0.32; item.scale.setScalar(1.12); }
      else if (id === 'weapon_staff') { item.rotation.z = 0.1; }
      else item.rotation.z = 0.16;
      if (id === 'weapon_spear' || id === 'weapon_bow' || id === 'weapon_katana') item.scale.setScalar(0.82);
      if (id === 'weapon_shield') { item.rotation.y = 0.25; item.position.set(0.12, 0.05, 0.16); }
      else item.position.set(0.02, -0.1, 0.06);
      (sock.handR || bot.root).add(item);
    }
    else if (id === 'pet_drone') { item.position.set(0.72, 1.96, 0.24); item.rotation.y = -0.35; bot.root.add(item); }
    else if (id === 'pet_owl') { item.position.set(-0.38, 1.47, 0.07); item.scale.setScalar(0.85); item.rotation.y = 0.16; item.rotation.z = -0.04; bot.root.add(item); }
    else if (id === 'pet_wisp') { item.position.set(0.66, 1.58, 0.26); item.scale.setScalar(1.2); bot.root.add(item); }
    else if (id === 'hat_circlet') { item.position.set(0, 0.42, 0); item.scale.setScalar(0.72); (sock.head || bot.root).add(item); }
    else if (id === 'cape_emerald') { item.position.set(0, 1.52, -0.24); item.scale.setScalar(0.95); bot.root.add(item); }
    else if (id === 'backpack_adventurer') { item.position.set(0, 1.18, -0.34); bot.root.add(item); }
    else if (id === 'shoulder_pauldrons') { item.position.set(0, 1.44, 0); item.scale.setScalar(0.9); bot.root.add(item); }
    else if (id === 'amulet_emerald') { item.position.set(0, 1.5, 0.2); item.scale.setScalar(0.85); bot.root.add(item); }
    else if (id === 'belt_pouches') { item.position.set(0, 0.98, 0); item.scale.setScalar(0.95); bot.root.add(item); }
    else if (id === 'pet_lantern') { item.position.set(0.68, 1.72, 0.26); bot.root.add(item); }
    else if (id === 'pet_fox') { item.position.set(-0.62, 0, 0.34); item.rotation.y = 0.35; bot.root.add(item); }
    else bot.root.add(item);
    return item;
  }


  /* ── Premium body poses (Izzo 2026-12-15: "You have all their arms crossed
   * fix it"). The GLB idle clip is arms-crossed on every premium body, so
   * posePremium takes the natural arm quaternions from the body's own walk
   * clip, applies them over the idle lower body, then tweaks per pose so
   * each body stands differently. Caller normalizes root (feet y=0, +Z). */
  var ARM_BONES = ['LeftShoulder','RightShoulder','LeftArm','RightArm','LeftForeArm','RightForeArm','LeftHand','RightHand'];
  function findBone(root, name) { var f = null; root.traverse(function (o) { if (o.name === name) f = o; }); return f; }
  var BODY_POSES = {
    vanguard: 'presenting', ghost: 'relaxed', artisan: 'hand-on-hip', oracle: 'open-hands',
    'street-deity': 'wave', 'gaia-link': 'open-wide', psionic: 'palms-forward', harvester: 'relaxed-tilt'
  };
  function posePremium(THREE, bodyRoot, animations, pose) {
    if (!bodyRoot || !animations) return null;
    var walk = null, idle = null;
    animations.forEach(function (a) { if (a.name === 'walk') walk = a; if (a.name === 'idle') idle = a; });
    if (!walk || !idle) return null;
    var mixer = new THREE.AnimationMixer(bodyRoot);
    var wa = mixer.clipAction(walk); wa.play(); mixer.update(0.45);
    var quats = {};
    bodyRoot.updateMatrixWorld(true);
    ARM_BONES.forEach(function (n) { var b = findBone(bodyRoot, n); if (b) { quats[n] = new THREE.Quaternion(); b.getWorldQuaternion(quats[n]); } });
    wa.enabled=false;
    var ia = mixer.clipAction(idle); ia.play(); mixer.update(0.4);
    ARM_BONES.forEach(function (n) {
      var b = findBone(bodyRoot, n); if (!b || !quats[n]) return;
      bodyRoot.updateMatrixWorld(true);
      var pq = new THREE.Quaternion();
      if (b.parent) b.parent.getWorldQuaternion(pq);
      b.quaternion.copy(pq.invert().multiply(quats[n]));
    });
    ia.enabled=false;
    var Z = new THREE.Vector3(0, 0, 1);
    function rot(name, axis, ang) { var b = findBone(bodyRoot, name); if (b) b.rotateOnWorldAxis(axis, ang); }
    /* Deterministic arm aim (Izzo 2026-12-15 palms-down pass): rotate each
     * arm/forearm bone in world space so the segment points along a target
     * direction, then pronate the forearm around its own axis so the palm
     * faces down/to the thigh. Arms hang at the sides by default — no A/T
     * shrug, no crossed arms, no palms-up. No finger bones exist on these
     * rigs, so grip reads from hand orientation + weapon alignment. */
    function aim(name, childName, tx, ty, tz) {
      var b = findBone(bodyRoot, name), c = findBone(bodyRoot, childName);
      if (!b || !c) return;
      bodyRoot.updateMatrixWorld(true);
      var bp = new THREE.Vector3(), cp = new THREE.Vector3();
      b.getWorldPosition(bp); c.getWorldPosition(cp);
      var cur = cp.sub(bp).normalize();
      var tgt = new THREE.Vector3(tx, ty, tz).normalize();
      var q = new THREE.Quaternion().setFromUnitVectors(cur, tgt);
      var bw = new THREE.Quaternion(); b.getWorldQuaternion(bw);
      var pw = new THREE.Quaternion(); if (b.parent) b.parent.getWorldQuaternion(pw);
      b.quaternion.copy(pw.invert().multiply(q.multiply(bw)));
      bodyRoot.updateMatrixWorld(true);
    }
    function pronate(side, ang) { /* rotate forearm+hand around forearm axis */
      var f = findBone(bodyRoot, side + 'ForeArm'), h = findBone(bodyRoot, side + 'Hand');
      if (!f || !h) return;
      bodyRoot.updateMatrixWorld(true);
      var fp = new THREE.Vector3(), hp = new THREE.Vector3();
      f.getWorldPosition(fp); h.getWorldPosition(hp);
      var axis = hp.sub(fp).normalize();
      f.rotateOnWorldAxis(axis, ang); h.rotateOnWorldAxis(axis, ang * 0.4);
    }
    /* pose table: [L upper, L fore, R upper, R fore, L pronate, R pronate]
     * character faces +Z, left = +X. Default = relaxed at sides, palms down. */
    var REL = [[0.24, -1, 0.04], [0.17, -1, 0.15], [-0.24, -1, 0.04], [-0.17, -1, 0.15], -0.85, 0.85];
    var POSES = {
      'relaxed': REL,
      'presenting': [REL[0], REL[1], [-0.5, -0.62, 0.62], [-0.22, -0.12, 1], -0.85, -0.55],
      'hand-on-hip': [[0.78, -0.62, 0.02], [-0.5, -0.78, 0.3], REL[2], [-0.17, -1, 0.2], -0.5, 0.85],
      'open-hands': [[0.4, -1, 0.14], [0.32, -1, 0.32], [-0.4, -1, 0.14], [-0.32, -1, 0.32], -0.7, 0.7],
      'wave': [REL[0], REL[1], [-0.58, 1, 0.18], [-0.12, 1, 0.3], -0.85, 0.2],
      'open-wide': [[0.44, -1, 0.02], [0.38, -1, 0.1], [-0.44, -1, 0.02], [-0.38, -1, 0.1], -0.85, 0.85],
      'palms-forward': [[0.3, -0.85, 0.45], [0.22, -0.5, 0.85], [-0.3, -0.85, 0.45], [-0.22, -0.5, 0.85], -0.35, 0.35],
      'grip': [REL[0], REL[1], [-0.3, -1, 0.18], [-0.16, -0.82, 0.48], -0.85, 0.45],
      'relaxed-tilt': [REL[0], [0.17, -1, 0.34], REL[2], [-0.17, -1, 0.06], -0.85, 0.85]
    };
    pose = POSES[pose] ? pose : 'relaxed';
    var P = POSES[pose];
    aim('LeftArm', 'LeftForeArm', P[0][0], P[0][1], P[0][2]);
    aim('RightArm', 'RightForeArm', P[2][0], P[2][1], P[2][2]);
    aim('LeftForeArm', 'LeftHand', P[1][0], P[1][1], P[1][2]);
    aim('RightForeArm', 'RightHand', P[3][0], P[3][1], P[3][2]);
    pronate('Left', P[4]); pronate('Right', P[5]);
    if (pose === 'relaxed-tilt') { var h = findBone(bodyRoot, 'Head'); if (h) h.rotateOnWorldAxis(Z, 0.12); }
    bodyRoot.updateMatrixWorld(true);
    return pose;
  }
  function boneWorld(THREE, bodyRoot, name) {
    var b = findBone(bodyRoot, name); if (!b) return null;
    var v = new THREE.Vector3(); b.getWorldPosition(v); return v;
  }

  /* Attach to a premium GLB body by its measured bounding box (the GLB has no
   * named sockets we can trust across bodies): head items sit on the measured
   * top scaled to head width, wings behind the measured back, weapons at the
   * measured right-hand side, pets hover/perch at shoulder height.
   * root must already be normalized (feet at y=0, facing +Z). Returns item. */
  function equipPremium(THREE, bodyRoot, id) {
    var item = build(THREE, id);
    if (!item || !bodyRoot) return null;
    bodyRoot.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(bodyRoot);
    var size = new THREE.Vector3(); box.getSize(size);
    var cx = (box.min.x + box.max.x) / 2, top = box.max.y, H = size.y;
    var shoulderY = box.min.y + H * 0.8;
    if (id === 'hat_crown') { item.scale.setScalar(0.82); item.position.set(cx, top - H * 0.078, 0.01); }
    else if (id === 'hat_halo') { item.scale.setScalar(0.9); item.position.set(cx, top + H * 0.055, 0); }
    else if (id === 'hat_horns') { item.scale.setScalar(0.85); item.position.set(cx, top - H * 0.075, 0); }
    else if (id === 'wings_dark' || id === 'wings_feather') {
      item.scale.setScalar(H / 2.05);
      item.position.set(cx, box.min.y + H * 0.62, box.min.z + size.z * 0.18);
    } else if (id.indexOf('weapon_') === 0) {
      /* gripped: grip point of the built weapon sits in the right hand */
      item.scale.setScalar(H / 2.1);
      var hand = boneWorld(THREE, bodyRoot, id === 'weapon_shield' ? 'LeftHand' : 'RightHand');
      var gripY = id === 'weapon_staff' ? -0.3 : (id === 'weapon_axe' ? -0.1 : (id === 'weapon_spear' ? 0.1 : (id === 'weapon_shield' ? 0.05 : -0.04)));
      if (hand) item.position.set(hand.x, hand.y - gripY * item.scale.x, hand.z + 0.02);
      else item.position.set(box.min.x, box.min.y + H * 0.42, size.z * 0.22);
      item.rotation.z = id === 'weapon_axe' ? 0.1 : -0.05;
      if (id === 'weapon_axe') item.rotation.y = Math.PI;
    }
    else if (id === 'pet_drone') {
      var sh = boneWorld(THREE, bodyRoot, 'LeftShoulder');
      item.scale.setScalar(0.95); if (sh) item.position.set(sh.x + H * 0.27, sh.y + H * 0.09, sh.z + 0.2);
      else item.position.set(cx + size.x * 0.62, shoulderY + H * 0.14, size.z * 0.3);
      item.rotation.y = -0.35;
    }
    else if (id === 'pet_owl') {
      /* perched: talons on the left shoulder pauldron */
      item.scale.setScalar(0.8);
      var sh2 = boneWorld(THREE, bodyRoot, 'LeftShoulder');
      if (sh2) item.position.set(sh2.x + H * 0.07, sh2.y + H * 0.018, sh2.z + 0.04);
      else item.position.set(cx - size.x * 0.4, shoulderY, size.z * 0.14);
      item.rotation.y = 0.16; item.rotation.z = -0.04;
    }
    else if (id === 'pet_wisp') { item.scale.setScalar(1.15); item.position.set(cx + size.x * 0.52, shoulderY - H * 0.06, size.z * 0.34); }
    else if (id === 'hat_circlet') { item.scale.setScalar(0.62); item.position.set(cx, top - H * 0.045, 0.01); }
    else if (id === 'cape_emerald') { item.scale.setScalar(H / 1.85); item.position.set(cx, box.min.y + H * 0.84, box.min.z - 0.06); }
    else if (id === 'backpack_adventurer') { item.scale.setScalar(H / 2.0); item.position.set(cx, box.min.y + H * 0.62, box.min.z - 0.04); }
    else if (id === 'shoulder_pauldrons') { item.scale.setScalar(H / 2.7); item.position.set(cx, box.min.y + H * 0.8, 0.01); }
    else if (id === 'amulet_emerald') { item.scale.setScalar(H / 2.1); item.position.set(cx, box.min.y + H * 0.84, size.z * 0.32); }
    else if (id === 'belt_pouches') { item.scale.setScalar(H / 2.0); item.position.set(cx, box.min.y + H * 0.52, 0.01); }
    else if (id === 'pet_lantern') { item.scale.setScalar(0.95); item.position.set(cx + size.x * 0.52, shoulderY + H * 0.1, size.z * 0.34); }
    else if (id === 'pet_fox') { item.scale.setScalar(0.95); item.position.set(cx - size.x * 0.72, box.min.y, size.z * 0.42); item.rotation.y = 0.35; }
    bodyRoot.parent ? bodyRoot.parent.add(item) : bodyRoot.add(item);
    return item;
  }

  root.OfficeAccessories = {
    build: build, equip: equip, equipPremium: equipPremium, posePremium: posePremium, BODY_POSES: BODY_POSES,
    IDS: ['hat_crown', 'hat_halo', 'hat_horns', 'hat_circlet', 'pet_drone', 'pet_owl', 'pet_wisp', 'pet_lantern', 'pet_fox',
          'weapon_axe', 'weapon_blade', 'weapon_staff', 'weapon_dagger', 'weapon_katana', 'weapon_bow', 'weapon_spear',
          'weapon_mace', 'weapon_hammer', 'weapon_pick', 'weapon_shield', 'weapon_wand',
          'wings_dark', 'wings_feather', 'shoulder_pauldrons', 'cape_emerald', 'amulet_emerald', 'belt_pouches', 'backpack_adventurer']
  };
})(typeof window !== 'undefined' ? window : globalThis);
