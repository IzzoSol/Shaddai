/* world-biome-scatter.js — forests, desert and mountain dress for the realms (owner 2026-10-23: "there should be a forest in the green and
 * desert in the sand mountains and terrain in the mountains"). Data: /assets/world/biome-scatter-v1.json (tools/gen-biome-scatter.cjs).
 *
 *   window.WorldBiomeScatter.build({ THREE, scene, heightAt, getPlayer }) -> Promise<{ group, stats }>
 *
 * Code-built low-poly species (no downloads), vertex-coloured, each ~20-60 triangles; realm tech fusion = a faint glow band / glowing tips.
 * Perf: one InstancedMesh per species per 1200 m chunk; chunks beyond VIEW_M of the player are hidden (checked twice a second).
 * ?biomescatter=0 = off. Same species shapes are mirrored in tools/blender/realm_finish_to_blender.py (scene REALM_VIEW).
 */
(function (root) {
  'use strict';
  var DATA = '/assets/world/biome-scatter-v1.json?v=20261024a', CH = 1200, VIEW_M = 1700;
  function protos(THREE) {
    var C = THREE.Color;
    function part(geo, hex, emis) { var g = geo.toNonIndexed(), n = g.attributes.position.count, c = new C(hex), arr = new Float32Array(n * 3), e = new Float32Array(n), w = new Float32Array(n);
      var greenK = emis ? 0 : Math.max(0, Math.min(1, (c.g - Math.max(c.r, c.b)) * 2.4));   // foliage only: trunks, stone, snow caps and glow bands stay still
      for (var i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; e[i] = emis || 0; w[i] = greenK; }
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3)); g.setAttribute('aGlow', new THREE.BufferAttribute(e, 1)); g.setAttribute('aWind', new THREE.BufferAttribute(w, 1)); if (g.attributes.uv) g.deleteAttribute('uv'); return g; }
    function at(g, x, y, z) { g.translate(x, y, z); return g; }
    function merge(parts) { var n = 0; parts.forEach(function (p) { n += p.attributes.position.count; }); var pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), gl = new Float32Array(n), wi = new Float32Array(n), o = 0;
      parts.forEach(function (p) { p.computeVertexNormals(); pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3); col.set(p.attributes.color.array, o * 3); gl.set(p.attributes.aGlow.array, o); wi.set(p.attributes.aWind.array, o); o += p.attributes.position.count; });
      var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aGlow', new THREE.BufferAttribute(gl, 1)); g.setAttribute('aWind', new THREE.BufferAttribute(wi, 1)); g.computeBoundingSphere(); return g; }
    var trunk = 0x4a3426, P = {};
    // metres; origin at the ground
    P.pine = merge([part(at(new THREE.CylinderGeometry(0.3, 0.55, 4.6, 6), 0, 2.3, 0), trunk), part(at(new THREE.CylinderGeometry(0.12, 0.2, 2.2, 5).rotateZ(0.7), 0.8, 3.6, 0.2), trunk), part(at(new THREE.CylinderGeometry(0.12, 0.2, 2.0, 5).rotateZ(-0.75), -0.8, 4.1, -0.2), trunk), part(at(new THREE.ConeGeometry(4.1, 5.4, 8), 0, 5.4, 0), 0x1a4026), part(at(new THREE.ConeGeometry(3.3, 5, 8), 0.25, 8.2, 0.15), 0x21522e), part(at(new THREE.ConeGeometry(2.5, 4.6, 8), -0.2, 11, -0.1), 0x2a6338), part(at(new THREE.ConeGeometry(1.5, 3.8, 7), 0, 13.6, 0), 0x357844), part(at(new THREE.ConeGeometry(1.9, 3, 7), 1.5, 6.8, 0.7), 0x1e4d2a), part(at(new THREE.ConeGeometry(1.6, 2.6, 7), -1.4, 7.4, -0.6), 0x255c33), part(at(new THREE.ConeGeometry(3.6, 2.2, 8).scale(1.15, 0.6, 1.15), 0.1, 4.4, 0), 0x173a22), part(at(new THREE.ConeGeometry(1.1, 1.6, 7), 0, 15.2, 0), 0x468c52), part(at(new THREE.IcosahedronGeometry(0.5, 0).scale(1.3, 0.4, 1), 0.3, 1.8, 0.2), 0x4f7038), part(at(new THREE.CylinderGeometry(0.75, 1.25, 1.1, 6), 0, 0.45, 0), 0x3d2a1e), part(at(new THREE.IcosahedronGeometry(1.35, 0), 2.0, 9.3, -0.8), 0x2a6338), part(at(new THREE.TorusGeometry(2.3, 0.06, 4, 14).rotateX(Math.PI / 2), 0, 8.4, 0), 0x7dffb0, 1)]);   // deeper layered canopy: dark skirt + lit tip + trunk moss + root flare + shoulder lobe (2026-12-05 trees pass)
    P.snowpine = merge([part(at(new THREE.CylinderGeometry(0.3, 0.55, 4.6, 6), 0, 2.3, 0), trunk), part(at(new THREE.ConeGeometry(3.9, 5.4, 8), 0, 5.4, 0), 0x24453a), part(at(new THREE.ConeGeometry(3.1, 4.8, 8), 0.2, 8.2, 0.1), 0x2c5242), part(at(new THREE.ConeGeometry(2.4, 2.2, 8), 0.2, 9.6, 0.1), 0xdfeaf2), part(at(new THREE.ConeGeometry(2.3, 4.4, 8), -0.15, 11, -0.1), 0x335c4a), part(at(new THREE.ConeGeometry(1.6, 2.4, 7), -0.15, 12.3, -0.1), 0xf4f8fc), part(at(new THREE.ConeGeometry(1.3, 3.4, 7), 0, 13.6, 0), 0x3a6a54), part(at(new THREE.ConeGeometry(0.9, 1.8, 7), 0, 14.6, 0), 0xf8fbfe)]);   // snow caps per layer (2026-11-28 r2)
    P.broad = merge([part(at(new THREE.CylinderGeometry(0.35, 0.65, 5.2, 6), 0, 2.6, 0), trunk), part(at(new THREE.CylinderGeometry(0.14, 0.24, 2.6, 5).rotateZ(0.65), 1.0, 4.6, 0.3), trunk), part(at(new THREE.CylinderGeometry(0.14, 0.24, 2.4, 5).rotateZ(-0.7), -1.0, 4.9, -0.3), trunk), part(at(new THREE.IcosahedronGeometry(3.9, 1), 0, 7.6, 0), 0x37702f), part(at(new THREE.IcosahedronGeometry(2.9, 1), 2.1, 8.8, 0.9), 0x478a38), part(at(new THREE.IcosahedronGeometry(2.7, 1), -2.0, 8.5, -1.1), 0x2f6329), part(at(new THREE.IcosahedronGeometry(2.3, 0), 0.6, 10.2, -0.7), 0x559c42), part(at(new THREE.IcosahedronGeometry(1.9, 0), -0.9, 6.4, 1.5), 0x407d33), part(at(new THREE.IcosahedronGeometry(1.6, 0), 1.4, 6.1, -1.4), 0x2c5c27), part(at(new THREE.IcosahedronGeometry(2.2, 0).scale(1.25, 0.55, 1.25), 0.2, 5.6, 0.2), 0x2a5a26), part(at(new THREE.IcosahedronGeometry(1.5, 0), -0.4, 11.3, 0.5), 0x6ab04e), part(at(new THREE.IcosahedronGeometry(2.0, 0), 2.6, 7.2, -1.6), 0x3d7d34), part(at(new THREE.IcosahedronGeometry(1.8, 0), -2.7, 7.0, 1.2), 0x478a38), part(at(new THREE.IcosahedronGeometry(1.7, 0).scale(1.1, 0.8, 1.1), 0.3, 9.4, 1.8), 0x5da348), part(at(new THREE.CylinderGeometry(0.05, 0.09, 2.6, 4), 2.6, 6.4, 1.1), 0x3f6e35), part(at(new THREE.CylinderGeometry(0.05, 0.08, 2.1, 4), -2.4, 6.7, -1.3), 0x4a7a3c), part(at(new THREE.CylinderGeometry(0.04, 0.07, 1.8, 4), 0.9, 5.2, 2.2), 0x527f42), part(at(new THREE.IcosahedronGeometry(0.55, 0).scale(1.4, 0.5, 1), 0.5, 2.2, 0.3), 0x5a7d3a), part(at(new THREE.CylinderGeometry(0.9, 1.5, 1.2, 6), 0, 0.5, 0), 0x3d2a1e), part(at(new THREE.IcosahedronGeometry(1.7, 0), -1.2, 9.8, 2.0), 0x478a38), part(at(new THREE.IcosahedronGeometry(1.45, 0), 1.8, 5.4, 2.0), 0x37702f)]);   // rounder main lobes (detail 1) + fuller shoulders + root flare + extra canopy lobes (2026-12-05 trees pass)
    P.shrub = merge([part(at(new THREE.IcosahedronGeometry(1.15, 0), 0, 0.75, 0), 0x5f6e33), part(at(new THREE.IcosahedronGeometry(0.85, 0), 0.75, 0.65, 0.3), 0x71803c), part(at(new THREE.IcosahedronGeometry(0.7, 0), -0.65, 0.55, -0.35), 0x67763a), part(at(new THREE.IcosahedronGeometry(0.55, 0), 0.15, 1.15, -0.1), 0x84954a)]);   // undergrowth clump (2026-11-28 r2)
    P.fern = merge([part(at(new THREE.ConeGeometry(0.5, 1.5, 4).scale(1, 1, 0.3).rotateZ(0.5), 0.55, 0.6, 0.1), 0x2f6e33), part(at(new THREE.ConeGeometry(0.5, 1.5, 4).scale(1, 1, 0.3).rotateZ(-0.5), -0.55, 0.6, -0.1), 0x35783a), part(at(new THREE.ConeGeometry(0.45, 1.4, 4).scale(1, 1, 0.3).rotateX(0.5), 0.1, 0.55, 0.55), 0x2a6330), part(at(new THREE.ConeGeometry(0.45, 1.4, 4).scale(1, 1, 0.3).rotateX(-0.5), -0.1, 0.55, -0.55), 0x3d8042), part(at(new THREE.ConeGeometry(0.4, 1.2, 4).scale(1, 1, 0.3), 0, 0.7, 0), 0x478a48), part(at(new THREE.IcosahedronGeometry(0.4, 0).scale(1.4, 0.4, 1.4), 0, 0.1, 0), 0x2c5428)]);   // forest understory fern rosette (2026-11-28 r4)
    P.lily = merge([part(at(new THREE.CylinderGeometry(1.1, 1.1, 0.18, 8), 0, 0.26, 0), 0x2e6e3e), part(at(new THREE.CylinderGeometry(0.8, 0.8, 0.18, 8), 1.15, 0.26, 0.5), 0x35783f), part(at(new THREE.CylinderGeometry(0.65, 0.65, 0.18, 7), -1.0, 0.26, -0.4), 0x2a6338), part(at(new THREE.CylinderGeometry(0.5, 0.5, 0.18, 7), 0.35, 0.26, -1.05), 0x3d8042), part(at(new THREE.ConeGeometry(0.34, 0.48, 6), 0.15, 0.45, 0.1), 0xf2e6f0), part(at(new THREE.IcosahedronGeometry(0.18, 0), 0.15, 0.66, 0.1), 0xf7c948), part(at(new THREE.ConeGeometry(0.24, 0.34, 6), -0.95, 0.38, -0.35), 0xf2e6f0)]);   // swamp lily: raised larger pads + bigger twin blooms so they read over grass tufts (2026-11-29 lane13; r4 pads read weakly)
    P.bloom = merge([part(at(new THREE.IcosahedronGeometry(0.7, 0).scale(1.3, 0.5, 1.3), 0, 0.3, 0), 0x4a7a35), part(at(new THREE.IcosahedronGeometry(0.45, 0).scale(1.2, 0.5, 1.2), 0.6, 0.25, 0.3), 0x557f3c), part(at(new THREE.IcosahedronGeometry(0.16, 0), 0.2, 0.62, 0.1), 0xf7d154), part(at(new THREE.IcosahedronGeometry(0.15, 0), -0.35, 0.58, -0.2), 0xf2e6f0), part(at(new THREE.IcosahedronGeometry(0.14, 0), 0.55, 0.55, -0.3), 0xe88ab0), part(at(new THREE.IcosahedronGeometry(0.13, 0), -0.1, 0.66, 0.4), 0xf7d154), part(at(new THREE.IcosahedronGeometry(0.12, 0), 0.75, 0.5, 0.45), 0xf2e6f0)]);   // meadow flower clump (2026-11-28 r4)
    P.reed = merge([part(at(new THREE.CylinderGeometry(0.07, 0.12, 3.8, 4), 0, 1.9, 0), 0x4a6a3a), part(at(new THREE.CylinderGeometry(0.15, 0.23, 1.0, 7), 0, 3.6, 0), 0x6a4a2a), part(at(new THREE.ConeGeometry(0.06, 0.5, 5), 0, 4.3, 0), 0x8a6a3a), part(at(new THREE.CylinderGeometry(0.07, 0.12, 3.2, 4).rotateZ(0.16), 0.5, 1.6, 0.2), 0x55753f), part(at(new THREE.CylinderGeometry(0.14, 0.22, 0.9, 7), 0.76, 3.05, 0.2), 0x75522f), part(at(new THREE.ConeGeometry(0.05, 0.42, 5), 0.76, 3.68, 0.2), 0x8a6a3a), part(at(new THREE.CylinderGeometry(0.07, 0.12, 4.3, 4).rotateZ(-0.12), -0.45, 2.15, -0.15), 0x3f5f33), part(at(new THREE.CylinderGeometry(0.15, 0.23, 0.95, 7), -0.71, 4.05, -0.15), 0x6a4a2a), part(at(new THREE.ConeGeometry(0.06, 0.46, 5), -0.71, 4.72, -0.15), 0x8a6a3a), part(at(new THREE.CylinderGeometry(0.06, 0.1, 3.0, 4).rotateZ(0.22), 0.15, 1.5, -0.5), 0x4f7038), part(at(new THREE.CylinderGeometry(0.06, 0.1, 3.5, 4).rotateZ(-0.2), -0.2, 1.75, 0.45), 0x466636), part(at(new THREE.CylinderGeometry(0.06, 0.1, 2.7, 4).rotateZ(0.3), 0.65, 1.35, -0.35), 0x5a7d42), part(at(new THREE.CylinderGeometry(0.06, 0.1, 2.9, 4).rotateX(-0.28), -0.55, 1.45, 0.3), 0x3c5c30), part(at(new THREE.ConeGeometry(0.38, 1.9, 4).scale(1, 1, 0.55).rotateZ(0.35), 0.45, 0.85, 0.55), 0x4f7a3c), part(at(new THREE.ConeGeometry(0.36, 1.7, 4).scale(1, 1, 0.55).rotateZ(-0.4), -0.4, 0.75, -0.5), 0x456e36), part(at(new THREE.IcosahedronGeometry(0.7, 0).scale(1.5, 0.35, 1.2), 0.1, 0.14, 0), 0x2e4a2e)]);   // cattail clump: tapered 7-seg heads + tip spikes, thicker blades (2026-11-29 lane13; r4 heads read blocky)
    P.giant = merge([part(at(new THREE.CylinderGeometry(1.2, 1.95, 16.8, 7), 0, 8.4, 0), trunk), part(at(new THREE.CylinderGeometry(0.5, 1.1, 3.2, 5).rotateZ(0.55), 1.5, 1.2, 0.4), trunk), part(at(new THREE.CylinderGeometry(0.5, 1.1, 3.2, 5).rotateZ(-0.55), -1.5, 1.2, -0.4), trunk), part(at(new THREE.CylinderGeometry(0.45, 1.0, 3.0, 5).rotateX(0.55), 0.3, 1.1, 1.5), trunk), part(at(new THREE.CylinderGeometry(0.28, 0.45, 5.5, 5).rotateZ(0.7), 2.2, 12.5, 0.6), trunk), part(at(new THREE.CylinderGeometry(0.28, 0.45, 5.2, 5).rotateZ(-0.75), -2.2, 13.4, -0.6), trunk), part(at(new THREE.CylinderGeometry(0.24, 0.4, 4.6, 5).rotateX(-0.6), 0.4, 14.2, -2.0), trunk), part(at(new THREE.IcosahedronGeometry(7.6, 1), 0, 21.6, 0), 0x2f6329), part(at(new THREE.IcosahedronGeometry(6.0, 1), 4.0, 23.8, 1.6), 0x478a38), part(at(new THREE.IcosahedronGeometry(5.6, 1), -3.8, 23.0, -1.8), 0x37702f), part(at(new THREE.IcosahedronGeometry(4.7, 0), 0.9, 26.8, -0.9), 0x559c42), part(at(new THREE.IcosahedronGeometry(3.4, 0), -1.6, 17.2, 2.6), 0x407d33), part(at(new THREE.IcosahedronGeometry(3.0, 0), 2.4, 16.8, -2.4), 0x2c5c27), part(at(new THREE.IcosahedronGeometry(5.2, 0).scale(1.35, 0.5, 1.35), 0, 17.9, 0), 0x28541f), part(at(new THREE.IcosahedronGeometry(2.9, 0), -0.7, 29.2, 0.4), 0x6ab04e), part(at(new THREE.IcosahedronGeometry(3.6, 0), 5.2, 20.4, -3.0), 0x3d7d34), part(at(new THREE.IcosahedronGeometry(3.3, 0), -5.4, 20.0, 2.4), 0x478a38), part(at(new THREE.IcosahedronGeometry(3.0, 0).scale(1.1, 0.8, 1.1), 0.6, 25.2, 3.4), 0x5da348), part(at(new THREE.CylinderGeometry(0.11, 0.17, 6.2, 4), 4.9, 15.9, 1.8), 0x3f6e35), part(at(new THREE.CylinderGeometry(0.1, 0.15, 5.3, 4), -4.7, 16.6, -2.0), 0x4a7a3c), part(at(new THREE.CylinderGeometry(0.1, 0.15, 4.6, 4), 2.0, 15.0, 3.8), 0x527f42), part(at(new THREE.CylinderGeometry(0.09, 0.14, 5.7, 4), -2.2, 15.7, 3.6), 0x456f38), part(at(new THREE.IcosahedronGeometry(1.15, 0).scale(1.5, 0.45, 1.1), 1.0, 4.6, 0.4), 0x5a7d3a), part(at(new THREE.IcosahedronGeometry(0.75, 0).scale(1.3, 0.4, 1), -0.8, 8.6, -0.5), 0x4f7038), part(at(new THREE.IcosahedronGeometry(0.65, 0).scale(1.2, 0.4, 1), 0.6, 11.8, 0.7), 0x678a45), part(at(new THREE.IcosahedronGeometry(2.8, 0), -4.6, 24.8, 3.2), 0x3d7d34), part(at(new THREE.IcosahedronGeometry(2.4, 0), 4.8, 18.6, 3.4), 0x2f6329), part(at(new THREE.TorusGeometry(4.9, 0.09, 4, 16).rotateX(Math.PI / 2), 0, 22.6, 0), 0x7dffb0, 1)]);   // massive walk-through forest tree: +12% trunk/canopy, thicker vines, larger moss + extra canopy lobes (2026-12-05 trees pass)
    P.snag = merge([part(at(new THREE.CylinderGeometry(0.14, 0.48, 7.6, 6), 0, 3.8, 0), 0x5a4a3a), part(at(new THREE.CylinderGeometry(0.05, 0.13, 2.3, 5).rotateZ(0.62), 0.75, 6.1, 0.15), 0x66543f), part(at(new THREE.CylinderGeometry(0.04, 0.11, 1.9, 5).rotateZ(-0.7), -0.65, 6.9, -0.15), 0x4f4033), part(at(new THREE.CylinderGeometry(0.04, 0.1, 1.6, 5).rotateX(0.6), 0.15, 5.4, 0.6), 0x5f4e3c), part(at(new THREE.CylinderGeometry(0.03, 0.08, 1.3, 5).rotateZ(0.95), 0.5, 4.6, -0.3), 0x54432f), part(at(new THREE.CylinderGeometry(0.3, 0.7, 1.4, 5).rotateZ(0.5), 0.65, 0.5, 0.25), 0x4a3b2e), part(at(new THREE.CylinderGeometry(0.3, 0.7, 1.4, 5).rotateZ(-0.5), -0.65, 0.5, -0.25), 0x54432f), part(at(new THREE.CylinderGeometry(0.07, 0.11, 2.3, 4), 1.15, 5.4, 0.2), 0x5f7a4a), part(at(new THREE.CylinderGeometry(0.06, 0.1, 1.9, 4), -1.05, 6.2, -0.2), 0x6a8a52), part(at(new THREE.CylinderGeometry(0.03, 0.06, 1.3, 4), 0.3, 4.9, 0.85), 0x557040), part(at(new THREE.IcosahedronGeometry(0.4, 0).scale(1.3, 0.4, 1), 0.25, 1.6, 0.2), 0x4f7038)]);   // dead swamp snag with hanging moss strands (2026-11-28 r4)
    P.hoodoo = merge([part(at(new THREE.CylinderGeometry(2.6, 3.6, 3.4, 7), 0, 1.7, 0), 0xa56c36), part(at(new THREE.CylinderGeometry(1.9, 2.6, 3.2, 7), 0.3, 4.9, 0.1), 0xbd7f42), part(at(new THREE.CylinderGeometry(2.3, 1.8, 2.6, 7), -0.25, 7.7, -0.1), 0x9a5f30), part(at(new THREE.CylinderGeometry(1.4, 1.9, 2.8, 7), 0.2, 10.3, 0.15), 0xc98a4c), part(at(new THREE.CylinderGeometry(2.7, 1.6, 1.7, 7), 0, 12.5, 0), 0x8a5228), part(at(new THREE.DodecahedronGeometry(1.1, 0), 2.6, 0.6, 1.2), 0x9a5f30), part(at(new THREE.TorusGeometry(2.35, 0.09, 4, 12).rotateX(Math.PI / 2), 0.1, 3.4, 0), 0xd9a05a), part(at(new THREE.TorusGeometry(1.85, 0.08, 4, 12).rotateX(Math.PI / 2), -0.1, 9.1, 0), 0xe0aa64), part(at(new THREE.DodecahedronGeometry(0.7, 0), -2.4, 0.35, -1.0), 0xa56c36), part(at(new THREE.TorusGeometry(2.1, 0.06, 4, 14).rotateX(Math.PI / 2), 0.15, 6.4, 0), 0xffc94a, 1)]);   // strata stack with pale sediment bands (2026-11-28 r4)
    P.cypress = merge([part(at(new THREE.CylinderGeometry(0.32, 1.15, 9.5, 7), 0, 4.75, 0), 0x5a4632), part(at(new THREE.CylinderGeometry(0.5, 1.3, 2.6, 5).rotateZ(0.5), 0.9, 0.8, 0.3), 0x4f3d2c), part(at(new THREE.CylinderGeometry(0.5, 1.3, 2.6, 5).rotateZ(-0.5), -0.9, 0.8, -0.3), 0x5a4632), part(at(new THREE.CylinderGeometry(0.45, 1.2, 2.4, 5).rotateX(0.5), 0.2, 0.7, 0.95), 0x54402e), part(at(new THREE.ConeGeometry(0.22, 1.1, 5), 1.7, 0.4, 0.8), 0x6a543c), part(at(new THREE.ConeGeometry(0.18, 0.9, 5), -1.5, 0.35, -0.9), 0x6a543c), part(at(new THREE.ConeGeometry(0.2, 1.0, 5), 0.4, 0.4, -1.7), 0x5f4a34), part(at(new THREE.CylinderGeometry(0.12, 0.2, 3.4, 5).rotateZ(0.65), 1.1, 7.6, 0.2), 0x5a4632), part(at(new THREE.CylinderGeometry(0.12, 0.2, 3.0, 5).rotateZ(-0.7), -1.0, 8.4, -0.2), 0x4f3d2c), part(at(new THREE.IcosahedronGeometry(2.9, 1).scale(1.15, 0.62, 1.15), 0, 10.6, 0), 0x3d5a33), part(at(new THREE.IcosahedronGeometry(2.1, 1).scale(1.1, 0.6, 1.1), 1.7, 9.4, 0.8), 0x47683a), part(at(new THREE.IcosahedronGeometry(1.9, 1).scale(1.1, 0.6, 1.1), -1.6, 9.8, -0.7), 0x35502e), part(at(new THREE.CylinderGeometry(0.05, 0.09, 3.1, 4), 2.2, 7.9, 0.9), 0x6a8a52), part(at(new THREE.CylinderGeometry(0.05, 0.08, 2.6, 4), -1.9, 8.3, -0.8), 0x5f7a4a), part(at(new THREE.CylinderGeometry(0.04, 0.07, 2.2, 4), 0.7, 8.6, 1.9), 0x6a8a52), part(at(new THREE.CylinderGeometry(0.04, 0.07, 2.8, 4), -0.6, 8.1, 1.6), 0x557040), part(at(new THREE.IcosahedronGeometry(0.5, 0).scale(1.3, 0.4, 1), 0.3, 2.4, 0.2), 0x4f7038), part(at(new THREE.IcosahedronGeometry(1.5, 1).scale(1.1, 0.55, 1.1), 0.8, 11.4, -1.2), 0x47683a), part(at(new THREE.TorusGeometry(1.7, 0.05, 4, 12).rotateX(Math.PI / 2), 0, 10.2, 0), 0x7dffb0, 1)]);   // swamp cypress: buttressed trunk, knees, flat sparse canopy + shoulder lobe, hanging moss — swamp must read as swamp (2026-12-05 trees pass)
    P.crystal = merge([part(at(new THREE.ConeGeometry(0.9, 6, 6), 0, 3, 0), 0x8fe6ff, 0.8), part(at(new THREE.ConeGeometry(0.6, 4, 6).rotateZ(0.35), 0.9, 1.8, 0.2), 0xb38cff, 0.8), part(at(new THREE.ConeGeometry(0.5, 3, 6).rotateZ(-0.4), -0.8, 1.4, -0.3), 0x8fe6ff, 0.8)]);
    P.boulder = merge([part(at(new THREE.DodecahedronGeometry(2.2, 0).scale(1.3, 0.75, 1), 0, 0.7, 0), 0x65615c), part(at(new THREE.DodecahedronGeometry(1.3, 0).scale(1.1, 0.7, 1), 0.4, 1.7, 0.2), 0x7d7872), part(at(new THREE.DodecahedronGeometry(1.2, 0), 1.9, 0.35, 0.8), 0x716c66), part(at(new THREE.DodecahedronGeometry(0.7, 0), -1.7, 0.25, -0.7), 0x5c5852)]);   // seated cluster, lower origin (2026-11-28 r2)
    P.lavarock = merge([part(at(new THREE.DodecahedronGeometry(2.0, 0).scale(1.2, 0.8, 1.1), 0, 1.0, 0), 0x2a1a14), part(at(new THREE.TorusGeometry(1.6, 0.09, 3, 10).rotateX(Math.PI / 2), 0, 1.15, 0), 0xff5a10, 1)]);
    var arch = new THREE.TorusGeometry(46, 9, 6, 18, Math.PI); arch.scale(1, 1, 0.8);
    P.arch = merge([part(arch, 0xb8763c), part(at(new THREE.CylinderGeometry(11, 14, 6, 8), 46, 0, 0), 0x9a5f30), part(at(new THREE.CylinderGeometry(11, 14, 6, 8), -46, 0, 0), 0x9a5f30)]);
    // ── ground detail (2026-12-05 terrain detail pass): small seated dressing, ~20-40 tris each ──
    P.pebble = merge([part(at(new THREE.DodecahedronGeometry(0.55, 0).scale(1.2, 0.55, 1), 0, 0.12, 0), 0x6e6a63), part(at(new THREE.DodecahedronGeometry(0.38, 0).scale(1.1, 0.5, 1), 0.55, 0.08, 0.3), 0x7d7870), part(at(new THREE.DodecahedronGeometry(0.3, 0), -0.45, 0.07, -0.25), 0x5f5b55), part(at(new THREE.DodecahedronGeometry(0.22, 0), 0.15, 0.06, -0.5), 0x8a857c)]);
    P.tuftdry = merge([part(at(new THREE.ConeGeometry(0.32, 1.1, 4).scale(1, 1, 0.35).rotateZ(0.4), 0.3, 0.45, 0.05), 0xa8905a), part(at(new THREE.ConeGeometry(0.3, 1.0, 4).scale(1, 1, 0.35).rotateZ(-0.45), -0.3, 0.42, -0.05), 0x9a7f4e), part(at(new THREE.ConeGeometry(0.28, 0.9, 4).scale(1, 1, 0.35).rotateX(0.4), 0.05, 0.4, 0.3), 0xb59a62), part(at(new THREE.ConeGeometry(0.26, 0.85, 4).scale(1, 1, 0.35), 0, 0.45, 0), 0xa8905a), part(at(new THREE.IcosahedronGeometry(0.3, 0).scale(1.3, 0.35, 1.3), 0, 0.06, 0), 0x8a7444)]);
    P.drift = merge([part(at(new THREE.IcosahedronGeometry(1.6, 0).scale(1.5, 0.32, 1.1), 0, 0.1, 0), 0xeef4fa), part(at(new THREE.IcosahedronGeometry(1.0, 0).scale(1.4, 0.3, 1), 1.2, 0.08, 0.5), 0xe2ecf6), part(at(new THREE.IcosahedronGeometry(0.7, 0).scale(1.2, 0.28, 1), -1.1, 0.07, -0.4), 0xf6fafd)]);
    P.iceshard = merge([part(at(new THREE.ConeGeometry(0.4, 2.2, 5).rotateZ(0.18), 0, 0.9, 0), 0xbfe6f5, 0.25), part(at(new THREE.ConeGeometry(0.28, 1.4, 5).rotateZ(-0.3), 0.45, 0.55, 0.2), 0xd6f0fa, 0.25), part(at(new THREE.ConeGeometry(0.22, 1.0, 5).rotateX(0.25), -0.4, 0.4, -0.15), 0xa8d8ee, 0.2), part(at(new THREE.IcosahedronGeometry(0.6, 0).scale(1.4, 0.3, 1.2), 0, 0.05, 0), 0xe8f2f8)]);
    P.ashrock = merge([part(at(new THREE.DodecahedronGeometry(0.7, 0).scale(1.2, 0.7, 1), 0, 0.22, 0), 0x2e2019), part(at(new THREE.DodecahedronGeometry(0.45, 0), 0.6, 0.14, 0.3), 0x241812), part(at(new THREE.TorusGeometry(0.5, 0.05, 3, 8).rotateX(Math.PI / 2), 0, 0.3, 0), 0xff5a10, 1), part(at(new THREE.IcosahedronGeometry(0.5, 0).scale(1.4, 0.25, 1.2), -0.3, 0.04, -0.3), 0x3a2c22)]);
    P.fungi = merge([part(at(new THREE.CylinderGeometry(0.09, 0.13, 0.55, 5), 0, 0.27, 0), 0xd8cfc0), part(at(new THREE.ConeGeometry(0.34, 0.3, 7), 0, 0.62, 0), 0x8a6ab8, 0.35), part(at(new THREE.CylinderGeometry(0.07, 0.1, 0.4, 5), 0.35, 0.2, 0.2), 0xcfc4b2), part(at(new THREE.ConeGeometry(0.26, 0.24, 7), 0.35, 0.46, 0.2), 0x7a5aa8, 0.35), part(at(new THREE.CylinderGeometry(0.06, 0.09, 0.32, 5), -0.3, 0.16, -0.15), 0xd8cfc0), part(at(new THREE.ConeGeometry(0.2, 0.2, 6), -0.3, 0.38, -0.15), 0x9a7ac8, 0.3), part(at(new THREE.IcosahedronGeometry(0.35, 0).scale(1.3, 0.3, 1.2), 0, 0.05, 0), 0x3a4a30)]);
    P.rootarc = merge([part(at(new THREE.TorusGeometry(1.1, 0.16, 4, 8, Math.PI * 0.8).rotateZ(0.3), 0, 0.12, 0), 0x4a3426), part(at(new THREE.TorusGeometry(0.8, 0.13, 4, 8, Math.PI * 0.7).rotateY(1.2).rotateZ(-0.2), 0.3, 0.1, 0.3), 0x54402e), part(at(new THREE.IcosahedronGeometry(0.5, 0).scale(1.3, 0.35, 1), 0.2, 0.08, 0.1), 0x4f7038), part(at(new THREE.IcosahedronGeometry(0.35, 0).scale(1.2, 0.3, 1), -0.5, 0.06, -0.3), 0x5a7d3a)]);
    P.shard = merge([part(at(new THREE.ConeGeometry(0.32, 1.6, 6).rotateZ(0.15), 0, 0.7, 0), 0x8fe6ff, 0.8), part(at(new THREE.ConeGeometry(0.22, 1.0, 6).rotateZ(-0.3), 0.35, 0.4, 0.15), 0xb38cff, 0.8), part(at(new THREE.ConeGeometry(0.18, 0.7, 6).rotateX(0.2), -0.3, 0.28, -0.1), 0x8fe6ff, 0.7)]);
    P.shorestone = merge([part(at(new THREE.DodecahedronGeometry(0.6, 0).scale(1.3, 0.4, 1), 0, 0.08, 0), 0x9a958c), part(at(new THREE.DodecahedronGeometry(0.42, 0).scale(1.2, 0.38, 1), 0.6, 0.06, 0.25), 0x8a857c), part(at(new THREE.DodecahedronGeometry(0.3, 0).scale(1.1, 0.35, 1), -0.5, 0.05, -0.2), 0xa8a29a), part(at(new THREE.IcosahedronGeometry(0.18, 0).scale(1.2, 0.4, 1), 0.2, 0.05, -0.45), 0xf2ece0)]);
    P.sandpebble = merge([part(at(new THREE.DodecahedronGeometry(0.45, 0).scale(1.2, 0.5, 1), 0, 0.1, 0), 0xa56c36), part(at(new THREE.DodecahedronGeometry(0.32, 0).scale(1.1, 0.45, 1), 0.5, 0.07, 0.25), 0xbd7f42), part(at(new THREE.DodecahedronGeometry(0.24, 0), -0.4, 0.06, -0.2), 0x9a5f30), part(at(new THREE.IcosahedronGeometry(0.4, 0).scale(1.4, 0.25, 1.2), 0, 0.04, 0), 0xc98a4c)]);
    P.log = merge([part(at(new THREE.CylinderGeometry(0.32, 0.42, 4.6, 7).rotateZ(Math.PI / 2 - 0.06), 0, 0.34, 0), 0x5a4230), part(at(new THREE.TorusGeometry(0.3, 0.05, 4, 9).rotateY(Math.PI / 2), 2.28, 0.36, 0), 0x8a6a4a), part(at(new THREE.TorusGeometry(0.34, 0.05, 4, 9).rotateY(Math.PI / 2), -2.26, 0.3, 0), 0x7a5c3e), part(at(new THREE.IcosahedronGeometry(0.7, 0).scale(1.6, 0.3, 0.8), 0.6, 0.55, 0.1), 0x4f7038), part(at(new THREE.IcosahedronGeometry(0.5, 0).scale(1.4, 0.28, 0.8), -1.0, 0.5, -0.1), 0x5a7d3a), part(at(new THREE.CylinderGeometry(0.05, 0.08, 0.3, 5), 1.2, 0.62, 0.25), 0xd8cfc0), part(at(new THREE.ConeGeometry(0.18, 0.16, 6), 1.2, 0.82, 0.25), 0x8a6ab8, 0.3), part(at(new THREE.CylinderGeometry(0.1, 0.16, 1.4, 5).rotateZ(0.7), -0.8, 0.55, 0.4), 0x4a3426)]);   // fallen log: end rings, moss saddle, fungi (2026-12-05 forest pass)
    // ── centre-fill detail (2026-12-06 shortfall fixes): dune/arctic/void centre reads ──
    P.bone = merge([part(at(new THREE.CylinderGeometry(0.09, 0.09, 1.9, 5).rotateZ(Math.PI / 2 - 0.08), 0, 0.14, 0), 0xe8ddc8), part(at(new THREE.IcosahedronGeometry(0.2, 0), 0.95, 0.16, 0), 0xf2e9d6), part(at(new THREE.IcosahedronGeometry(0.18, 0), -0.95, 0.14, 0), 0xe2d4ba), part(at(new THREE.TorusGeometry(0.42, 0.05, 4, 8, Math.PI * 0.85).rotateZ(0.4), 0.25, 0.1, 0.3), 0xeee3cc), part(at(new THREE.TorusGeometry(0.34, 0.045, 4, 8, Math.PI * 0.8).rotateZ(-0.3), -0.3, 0.09, -0.25), 0xe6d9c0), part(at(new THREE.IcosahedronGeometry(0.45, 0).scale(1.5, 0.22, 1.2), 0, 0.03, 0), 0xc98a4c)]);   // sun-bleached ribcage fragment on sand
    P.snowrock = merge([part(at(new THREE.DodecahedronGeometry(0.75, 0).scale(1.25, 0.7, 1), 0, 0.28, 0), 0x7a828c), part(at(new THREE.IcosahedronGeometry(0.7, 0).scale(1.3, 0.32, 1.1), 0.05, 0.62, 0), 0xf2f7fc), part(at(new THREE.DodecahedronGeometry(0.45, 0), 0.7, 0.16, 0.3), 0x6a727c), part(at(new THREE.IcosahedronGeometry(0.5, 0).scale(1.4, 0.25, 1.2), -0.5, 0.05, -0.3), 0xe8f0f8)]);   // grey rock wearing a snow cap
    P.voidrock = merge([part(at(new THREE.DodecahedronGeometry(0.8, 0).scale(1.2, 0.85, 1), 0, 0.3, 0), 0x241a33), part(at(new THREE.DodecahedronGeometry(0.5, 0), 0.65, 0.18, 0.25), 0x1c1429), part(at(new THREE.TorusGeometry(0.55, 0.045, 3, 9).rotateX(Math.PI / 2 - 0.3), 0, 0.42, 0), 0xb38cff, 0.9), part(at(new THREE.ConeGeometry(0.14, 0.7, 5).rotateZ(0.3), -0.4, 0.3, -0.2), 0x8fe6ff, 0.8), part(at(new THREE.IcosahedronGeometry(0.55, 0).scale(1.4, 0.22, 1.2), 0, 0.04, 0), 0x171021)]);   // dark void rock with glowing crack ring + shard tip
    return P;
  }
  // ── ground detail placement (2026-12-05): deterministic, seated, slope/water gated ──
  function hash2(x, z) { var h = (x * 374761393 + z * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; h = h ^ (h >>> 16); return (h >>> 0) / 4294967296; }
  var DETAIL = {
    pine: { keep: 0.66, list: ['rootarc', 'fungi', 'pebble', 'log'] },
    snowpine: { keep: 0.66, list: ['drift', 'iceshard', 'snowrock', 'pebble'] },
    broad: { keep: 0.66, list: ['rootarc', 'fungi', 'pebble', 'log'] },
    giant: { keep: 0.72, list: ['rootarc', 'fungi', 'pebble', 'log'] },
    cypress: { keep: 0.65, list: ['fungi', 'shorestone', 'rootarc', 'log'] },
    snag: { keep: 0.6, list: ['fungi', 'pebble', 'log'] },
    shrub: { keep: 0.36, list: ['pebble', 'tuftdry'] },
    fern: { keep: 0.36, list: ['pebble', 'fungi'] },
    bloom: { keep: 0.34, list: ['pebble', 'tuftdry'] },
    reed: { keep: 0.4, list: ['shorestone', 'pebble'] },
    lily: { keep: 0.4, list: ['shorestone'] },
    crystal: { keep: 0.55, list: ['shard', 'voidrock', 'pebble'] },
    hoodoo: { keep: 0.55, list: ['sandpebble', 'tuftdry', 'bone'] },
    arch: { keep: 0.6, list: ['sandpebble', 'tuftdry', 'bone'] },
    lavarock: { keep: 0.5, list: ['ashrock', 'pebble'] },
    boulder: { keep: 0.4, list: ['pebble'] }
  };
  var DETAIL_SHORE = { shorestone: 1 };
  // bare-ground fill variety per dominant species (2026-12-06): centres read dressed, not one repeated pebble
  var FILL = {
    hoodoo: ['sandpebble', 'tuftdry', 'bone', 'sandpebble'],
    arch: ['sandpebble', 'tuftdry', 'bone'],
    snowpine: ['drift', 'iceshard', 'snowrock', 'drift'],
    crystal: ['shard', 'voidrock', 'voidrock', 'pebble'],
    lavarock: ['ashrock', 'pebble'],
    pine: ['pebble', 'rootarc', 'fungi'],
    broad: ['pebble', 'rootarc', 'fungi'],
    giant: ['pebble', 'rootarc', 'log']
  };
  // slope-tolerant detail (2026-12-06): embedded kinds may seat on steeper ground, sunk + tilted to the slope; everything else keeps the 1.0 gate
  var SLOPE_OK = { drift: 1.7, iceshard: 1.5, snowrock: 1.7, sandpebble: 1.5, bone: 1.4, tuftdry: 1.4, shard: 1.6, voidrock: 1.6, ashrock: 1.4, pebble: 1.3, shorestone: 1.3 };
  // contact occlusion radii (metres): soft radial falloff ground shadow per species (Visual Anchor approach)
  var SHADOW_R = { pine: 4.2, snowpine: 4.0, broad: 4.4, giant: 8.0, cypress: 3.4, snag: 1.6, shrub: 1.3, fern: 0.8, bloom: 0.9, reed: 0.9, lily: 0, crystal: 1.2, hoodoo: 3.4, arch: 10, lavarock: 2.2, boulder: 2.4, pebble: 0.8, tuftdry: 0.6, drift: 0, iceshard: 0.7, ashrock: 0.9, fungi: 0.5, rootarc: 1.2, shard: 0.5, shorestone: 0.8, sandpebble: 0.7, log: 1.6, bone: 0.7, snowrock: 0.9, voidrock: 0.9 };
  // organic contact edges (2026-12-06 realm slice): perfect circles read stamped/basic at bases.
  // contactAlpha bakes an angular wobble into the falloff; contactShape gives each instance a
  // deterministic rotation + ellipse so no two ground contacts share an outline. Litter discs
  // (warm, wider, fainter) ground tree species in a forest-floor ring beyond the contact shadow.
  function contactAlpha(u, v) {   // u,v in -1..1 disc space; returns 0..1
    var d = Math.sqrt(u * u + v * v);
    if (!(d < 1.25)) return 0;
    var ang = Math.atan2(v, u);
    var wobble = 1 + 0.16 * Math.sin(3 * ang + 1.7) + 0.10 * Math.sin(5 * ang - 0.6) + 0.06 * Math.sin(8 * ang + 2.1);
    var edge = d * wobble;
    if (edge >= 1) return 0;
    return Math.pow(1 - edge, 1.8);
  }
  function contactShape(x, z) {   // data metres in; deterministic per-instance outline
    var cx = Math.round(x * 2), cz = Math.round(z * 2);
    var h1 = hash2(cx + 911, cz - 517), h2 = hash2(cx * 3 - 271, cz * 5 + 733);
    return { rot: h1 * Math.PI * 2, sx: 0.84 + h1 * 0.32, sz: 0.84 + h2 * 0.32 };
  }
  var LITTER_R = { pine: 6.4, snowpine: 5.6, broad: 6.8, giant: 12.5, cypress: 5.2, snag: 2.6 };   // forest-floor litter ring radii (metres), tree species only
  // (per-instance tint variety lives in the main instancing loop — trees pass 2026-12-05)
  function detailFor(sp, x, z, i) {   // x,z in data metres; deterministic per parent item + attempt
    var D = DETAIL[sp]; if (!D) return null;
    var cx = Math.round(x * 2), cz = Math.round(z * 2);
    var h = hash2(cx + i * 131, cz - i * 57);
    if (h >= D.keep) return null;
    var h2 = hash2(cx * 3 + i * 17, cz * 5 - i * 29), h3 = hash2(cx - i * 71, cz + i * 43), h4 = hash2(cx * 7 + i * 11, cz * 13 + i * 3);
    var ang = h2 * Math.PI * 2, rad = 1.6 + h3 * 7.2;
    return { species: D.list[Math.floor(h4 * D.list.length) % D.list.length], dx: Math.cos(ang) * rad, dz: Math.sin(ang) * rad, scale: 0.7 + h2 * 0.95, rot: h3 * Math.PI * 2 };
  }
  function fillFor(cx, cz, i, species) {   // sparse bare-ground fill inside a chunk (chunk coords in metres)
    var h = hash2(cx * 7 + i * 101, cz * 11 - i * 67);
    if (h >= 0.8) return null;
    var h2 = hash2(cx - i * 31, cz + i * 47), h3 = hash2(cx * 13 + i * 7, cz * 17 + i * 19);
    return { species: species, dx: h2 * CH, dz: h3 * CH, scale: 0.7 + h * 0.9, rot: h2 * Math.PI * 2 };
  }
  function detailSeatN(H, x, z, shore, slopeMax) {   // world units in/out; null = do not place (water or too steep). Returns seat height + ground normal + slope.
    var PM = 7 / 1.8, y = H(x, z), lim = (slopeMax > 0) ? slopeMax : 1.0;
    if (!isFinite(y)) return null;
    if (y < (shore ? 0.9 : 2.3) * PM) return null;
    var e = 2.6 * PM;
    var gx = (H(x + e, z) - H(x - e, z)) / (2 * e), gz = (H(x, z + e) - H(x, z - e)) / (2 * e);
    if (!isFinite(gx) || !isFinite(gz)) return null;
    var slope = Math.max(Math.abs(gx), Math.abs(gz));
    if (slope > lim) return null;
    var sink = 0.08 + (lim > 1.0 ? slope * 0.30 : 0);   // slope-tolerant kinds embed deeper so they sit in the slope, never float on it
    var inv = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
    return { y: y - sink * PM, nx: -gx * inv, ny: inv, nz: -gz * inv, slope: slope };
  }
  function detailSeat(H, x, z, shore, slopeMax) { var s = detailSeatN(H, x, z, shore, slopeMax); return s ? s.y : null; }
  function build(o) {
    if (typeof location !== 'undefined' && /[?&]biomescatter=0\b/.test(location.search)) return Promise.resolve(null);
    var THREE = o.THREE, PM = 7 / 1.8, H = o.heightAt || function () { return 0; };
    var group = new THREE.Group(); group.name = 'biome-scatter'; o.scene.add(group);
    var stats = { items: 0, meshes: 0, visibleMeshes: 0, visibleItems: 0 };
    var tryJ = function (n) { return fetch(DATA).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).catch(function (e) { if (n <= 0) throw e; return new Promise(function (res) { setTimeout(res, 900); }).then(function () { return tryJ(n - 1); }); }); };
    return tryJ(3).then(function (D) {
      var P = protos(THREE), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05, flatShading: true });
      var windUniform = { value: 0 };
      mat.onBeforeCompile = function (sh) {   // aGlow: per-vertex emissive (glow bands, crystal flora, lava cracks) without a second material
        sh.uniforms.uWindTime = windUniform;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow; attribute float aWind; varying float vGlow; varying float vWind; varying float vWindY; uniform float uWindTime;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow; vWind = aWind; vWindY = position.y;\nfloat windPhase = uWindTime * 1.35 + position.x * 0.35 + position.z * 0.27;\n#ifdef USE_INSTANCING\nwindPhase += instanceMatrix[3][0] * 0.013 + instanceMatrix[3][2] * 0.017;\n#endif\nfloat windAmt = aWind * smoothstep(0.6, 7.0, position.y);\ntransformed.x += sin(windPhase) * 0.055 * windAmt;\ntransformed.z += cos(windPhase * 0.83) * 0.04 * windAmt;\ntransformed.y += sin(windPhase * 1.7) * 0.012 * windAmt;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow; varying float vWind; varying float vWindY;').replace('#include <color_fragment>', '#include <color_fragment>\nfloat canopyShade = 1.0 - vWind * (0.16 * (1.0 - smoothstep(1.0, 12.0, vWindY)) - 0.05 * smoothstep(8.0, 18.0, vWindY));\ndiffuseColor.rgb *= canopyShade;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vGlow * 1.6;');
      };
      var buckets = {};   // species|chunk -> list
      var shadowBuckets = {};   // chunk -> contact-shadow transforms (Visual Anchor soft radial falloff)
      var litterBuckets = {};   // chunk -> forest-floor litter transforms (tree species, 2026-12-06)
      function shadowPush(x, z, rM, scale) { if (!(rM > 0)) return; var k = Math.floor(x / CH) + ',' + Math.floor(z / CH); (shadowBuckets[k] = shadowBuckets[k] || []).push([x, z, rM * scale]); }
      function litterPush(x, z, sp, scale) { var rM = LITTER_R[sp]; if (!(rM > 0)) return; var k = Math.floor(x / CH) + ',' + Math.floor(z / CH); (litterBuckets[k] = litterBuckets[k] || []).push([x, z, rM * scale]); }
      D.items.forEach(function (e) { var k = e[0] + '|' + Math.floor(e[1] / CH) + ',' + Math.floor(e[2] / CH); (buckets[k] = buckets[k] || []).push(e); shadowPush(e[1], e[2], SHADOW_R[e[0]] || 0, e[3]); litterPush(e[1], e[2], e[0], e[3]); });
      var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3(), chunks = [], tintC = new THREE.Color();
      Object.keys(buckets).forEach(function (k) {
        var sp = k.split('|')[0], list = buckets[k], geo = P[sp]; if (!geo) return;
        var im = new THREE.InstancedMesh(geo, mat, list.length); im.name = 'scatter-' + sp; im.castShadow = sp !== 'shrub'; im.receiveShadow = true;
        var cx = 0, cz = 0;
        list.forEach(function (e, i) { var x = e[1] * PM, z = e[2] * PM; cx += x; cz += z; var hh = Math.abs(Math.sin(e[1] * 12.9898 + e[2] * 78.233) * 43758.5453) % 1, hh2 = Math.abs(Math.sin(e[1] * 26.651 + e[2] * 41.317) * 28001.8384) % 1; m4.compose(v.set(x, H(x, z) - 0.3 * PM, z), q.setFromAxisAngle(up, e[4] * Math.PI / 180), s.set(e[3] * PM * (0.9 + hh * 0.22), e[3] * PM * (0.94 + hh2 * 0.14), e[3] * PM * (0.9 + hh2 * 0.22))); im.setMatrixAt(i, m4); if (im.setColorAt) { tintC.setRGB(0.90 + hh * 0.16, 0.93 + hh2 * 0.13, 0.88 + hh * 0.14); im.setColorAt(i, tintC); } });   // per-instance canopy shape + tint variety, deterministic (2026-12-05 trees pass)
        im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.computeBoundingSphere(); group.add(im); stats.meshes++; stats.items += list.length;
        chunks.push({ m: im, x: cx / list.length, z: cz / list.length, n: list.length });
      });
      // ── ground detail: derived from dressed items + sparse chunk fill, seated and gated ──
      stats.detailItems = 0; stats.detailMeshes = 0;
      if (!(typeof location !== 'undefined' && /[?&]terraindetail=0\b/.test(location.search))) {
        var dBuckets = {};
        function dPush(sp, x, z, scale, rot) { var k = sp + '|' + Math.floor(x / CH) + ',' + Math.floor(z / CH); (dBuckets[k] = dBuckets[k] || []).push([x, z, scale, rot]); }
        D.items.forEach(function (e) {
          for (var i = 0; i < 2; i++) { var d = detailFor(e[0], e[1], e[2], i); if (d) dPush(d.species, e[1] + d.dx, e[2] + d.dz, d.scale, d.rot); }
        });
        var chunkDom = {};
        D.items.forEach(function (e) { var k = Math.floor(e[1] / CH) + ',' + Math.floor(e[2] / CH); var c = chunkDom[k] || (chunkDom[k] = {}); c[e[0]] = (c[e[0]] || 0) + 1; });
        Object.keys(chunkDom).forEach(function (k) {
          var c = chunkDom[k], dom = null, best = -1;
          Object.keys(c).forEach(function (sp) { if (c[sp] > best) { best = c[sp]; dom = sp; } });
          if (!dom || !DETAIL[dom]) return;
          var parts = k.split(','), cx = +parts[0], cz = +parts[1];
          var fillList = FILL[dom] || [DETAIL[dom].list[0]];
          for (var i = 0; i < 40; i++) { var f = fillFor(cx, cz, i, fillList[i % fillList.length]); if (f) dPush(f.species, cx * CH + f.dx, cz * CH + f.dz, f.scale, f.rot); }
        });
        Object.keys(dBuckets).forEach(function (k) {
          var sp = k.split('|')[0], list = dBuckets[k], geo = P[sp]; if (!geo) return;
          var seated = [];
          list.forEach(function (e) {
            var x = e[0] * PM, z = e[1] * PM, sn = detailSeatN(H, x, z, !!DETAIL_SHORE[sp], SLOPE_OK[sp] || 1.0);
            if (!sn) return;
            seated.push({ x: x, y: sn.y, z: z, s: e[2] * PM, r: e[3], nx: sn.nx, ny: sn.ny, nz: sn.nz, slope: sn.slope });
          });
          if (!seated.length) return;
          var im = new THREE.InstancedMesh(geo, mat, seated.length); im.name = 'detail-' + sp; im.castShadow = false; im.receiveShadow = true;
          var cx2 = 0, cz2 = 0, qT = new THREE.Quaternion(), nrm = new THREE.Vector3();
          seated.forEach(function (t, i) { cx2 += t.x; cz2 += t.z; q.setFromAxisAngle(up, t.r); if (t.slope > 0.25) { nrm.set(t.nx * 0.55, t.ny + 0.45, t.nz * 0.55).normalize(); qT.setFromUnitVectors(up, nrm); q.multiply(qT); } m4.compose(v.set(t.x, t.y, t.z), q, s.set(t.s, t.s, t.s)); im.setMatrixAt(i, m4); shadowPush(t.x / PM, t.z / PM, SHADOW_R[sp] || 0, t.s / PM); });
          im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); group.add(im);
          stats.detailMeshes++; stats.detailItems += seated.length; stats.meshes++; stats.items += seated.length;
          chunks.push({ m: im, x: cx2 / seated.length, z: cz2 / seated.length, n: seated.length });
        });
      }
      var R2 = Math.pow((VIEW_M + CH * 0.7) * PM, 2);
      function cull(player) { var p = player || (o.getPlayer && o.getPlayer()); if (!p) return stats; var vm = 0, vi = 0; for (var i = 0; i < chunks.length; i++) { var c = chunks[i], dx = c.x - p.x, dz = c.z - p.z; c.m.visible = dx * dx + dz * dz < R2; if (c.m.visible) { vm++; vi += c.n || 0; } } stats.visibleMeshes = vm; stats.visibleItems = vi; return stats; }
      cull(); setInterval(cull, 500);
      if (typeof requestAnimationFrame !== 'undefined') (function windTick() { requestAnimationFrame(windTick); windUniform.value = performance.now() * 0.001; })();   // one shared uniform: canopy sway, no extra draws
      stats.wind = true;
      root.__biomeScatter = { group: group, stats: stats, update: cull, cull: cull };
      // contact occlusion: soft radial-falloff ground shadows under scatter (Visual Anchor approach, 2026-12-05 edges pass)
      (function () {
        var N = 64;
        function discTexture(rgb, peak) {
          var data = new Uint8Array(N * N * 4);
          for (var yy = 0; yy < N; yy++) for (var xx = 0; xx < N; xx++) { var dx = (xx / (N - 1)) * 2 - 1, dy = (yy / (N - 1)) * 2 - 1; var o = (yy * N + xx) * 4; data[o] = rgb[0]; data[o + 1] = rgb[1]; data[o + 2] = rgb[2]; data[o + 3] = Math.round(contactAlpha(dx, dy) * peak); }
          var tex = new THREE.DataTexture(data, N, N); tex.needsUpdate = true; return tex;
        }
        var shadowMat = new THREE.MeshBasicMaterial({ map: discTexture([8, 14, 8], 128), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
        var litterMat = new THREE.MeshBasicMaterial({ map: discTexture([34, 28, 12], 72), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
        var planeGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
        var qSlope = new THREE.Quaternion(), qRot = new THREE.Quaternion(), nSlope = new THREE.Vector3();
        function buildDiscs(bucketsIn, mat, yOff, statMeshKey, statItemKey) {
          Object.keys(bucketsIn).forEach(function (ck) {
            var list = bucketsIn[ck]; if (!list.length) return;
            var im = new THREE.InstancedMesh(planeGeo, mat, list.length); im.castShadow = false; im.receiveShadow = false;
            var cx3 = 0, cz3 = 0;
            // tilt each disc to the ground normal (2026-12-06) and give it a deterministic organic outline:
            // per-instance rotation + ellipse over the wobbled alpha, so bases never read as stamped circles
            list.forEach(function (t, i) { var x = t[0] * PM, z = t[1] * PM, r = t[2] * PM; cx3 += x; cz3 += z; var e2 = 2.2 * PM, gx2 = (H(x + e2, z) - H(x - e2, z)) / (2 * e2), gz2 = (H(x, z + e2) - H(x, z - e2)) / (2 * e2); if (isFinite(gx2) && isFinite(gz2)) { nSlope.set(-gx2, 1, -gz2).normalize(); qSlope.setFromUnitVectors(up, nSlope); } else qSlope.identity(); var cs = contactShape(t[0], t[1]); qRot.setFromAxisAngle(up, cs.rot); qSlope.multiply(qRot); m4.compose(v.set(x, H(x, z) + yOff * PM, z), qSlope, s.set(r * cs.sx, 1, r * cs.sz)); im.setMatrixAt(i, m4); });
            im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); group.add(im);
            chunks.push({ m: im, x: cx3 / list.length, z: cz3 / list.length, n: list.length });
            stats[statMeshKey] = (stats[statMeshKey] || 0) + 1; stats[statItemKey] = (stats[statItemKey] || 0) + list.length;
          });
        }
        buildDiscs(shadowBuckets, shadowMat, 0.05, 'shadowMeshes', 'shadowItems');
        if (!(typeof location !== 'undefined' && /[?&]litter=0\b/.test(location.search))) buildDiscs(litterBuckets, litterMat, 0.03, 'litterMeshes', 'litterItems');
      })();
      console.info('[biome-scatter]', stats);
      return { group: group, stats: stats, update: cull, cull: cull };
    }).catch(function (e) { console.warn('[biome-scatter]', e && e.message); return null; });
  }
  root.WorldBiomeScatter = { build: build, DETAIL: DETAIL, detailFor: detailFor, fillFor: fillFor, detailSeat: detailSeat, detailSeatN: detailSeatN, SHADOW_R: SHADOW_R, hash2: hash2, FILL: FILL, SLOPE_OK: SLOPE_OK, contactAlpha: contactAlpha, contactShape: contactShape, LITTER_R: LITTER_R };
})(typeof window !== 'undefined' ? window : globalThis);
