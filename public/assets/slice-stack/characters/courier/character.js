// character.js — "Courier": a lanky delivery bot in cream plate and signal red.
// Big shoes, twin eye lenses, a glowing chest cell and a parcel pack on its back.
//
//   materials  colours, three tones each: [side in shade, side, top]
//   parts      the stacks. w is front-to-back (+x forward), h side-to-side, layers is the
//              height, all in art pixels. fn(x, y, z) names the material at that point of
//              layer z (x, y measured from the cell's middle), or null for empty.
//   rig        the skeleton and the walk (see slice-rig.js for each number)
//   view       how the demo page shows it
//   draw       puts the stacks on the joints every frame
//
// After changing materials or parts:  node ../../slice-build.js .
(function (root, def) {
  if (typeof module === 'object' && module.exports) module.exports = def; else root.CHARACTER = def;
})(typeof self !== 'undefined' ? self : this, (function () {
  const ell = function (x, y, rx, ry) { return (x * x) / (rx * rx) + (y * y) / (ry * ry) <= 1; };

  return {
    name: 'courier',

    materials: {
      plate: ['#9a917e', '#c9c0aa', '#efe8d6'],   // cream plating
      red:   ['#8e2f26', '#bd4436', '#e2604f'],   // signal red
      joint: ['#2b2e36', '#3c404c', '#545a68'],   // dark joint metal
      glass: ['#0d1424', '#182238', '#2a3a5e'],   // eye lenses
      glow:  ['#2f8fae', '#37c6e8', '#a8ecff'],   // chest cell light
      sole:  ['#4a4038', '#66584a', '#8a7862']    // shoe soles
    },

    parts: [
      { name: 'head', w: 12, h: 12, layers: 9, fn: function (x, y, z) {
        const zc = z + 0.5 - 4.5, r2 = 5.6 * 5.6 - zc * zc * 1.35;
        if (r2 <= 0 || x * x + y * y > r2) return null;
        if (z === 8) return Math.abs(y) < 1 && x > -1 ? 'red' : 'plate';        // antenna base cap
        if (x > 2.2 && z >= 3 && z <= 5) {                                       // the twin lenses
          if (Math.abs(Math.abs(y) - 2.2) < 1.15) return 'glass';
          return 'joint';
        }
        if (x < -3.4 && z >= 2 && z <= 6) return 'joint';                        // back of the skull: vents
        return 'plate';
      } },
      { name: 'torso', w: 12, h: 15, layers: 12, fn: function (x, y, z) {
        if (x < -2.6 && x > -5.8 && Math.abs(y) < 3.4 && z >= 4 && z <= 10) return 'red';   // parcel pack
        if (z <= 1) return ell(x, y, 2.9, 4.6) ? 'joint' : null;                            // hip block
        if (z === 2) return ell(x, y, 3.1, 4.8) ? 'red' : null;                             // waist band
        if (z === 11) return ell(x, y, 1.8, 2.0) ? 'joint' : null;                          // neck ring
        const t = (z - 3) / 6, ry = z >= 9 ? 6.9 : 4.7 + 1.4 * Math.min(1, t), rx = z >= 9 ? 2.8 : 3.1;
        if (!ell(x, y, rx, ry)) return null;
        if (x > 1.7 && Math.abs(y) < 1.7 && (z === 6 || z === 7)) return 'glow';            // chest cell
        if (x > 1.7 && Math.abs(y) >= 1.7 && Math.abs(y) < 2.6 && (z === 6 || z === 7)) return 'joint';
        return 'plate';
      } },
      // limbs: one small disc each, repeated along a bone by draw()
      { name: 'arm', w: 5, h: 5, layers: 1, fn: function (x, y) { return ell(x, y, 1.8, 1.8) ? 'joint' : null; } },
      { name: 'hand', w: 5, h: 5, layers: 1, fn: function (x, y) { return ell(x, y, 1.5, 1.5) ? 'plate' : null; } },
      { name: 'thigh', w: 5, h: 5, layers: 1, fn: function (x, y) { return ell(x, y, 2.05, 2.05) ? 'plate' : null; } },
      { name: 'shin', w: 5, h: 5, layers: 1, fn: function (x, y) { return ell(x, y, 1.85, 1.85) ? 'joint' : null; } },
      { name: 'boot', w: 8, h: 5, layers: 3, fn: function (x, y, z) {
        if (Math.abs(y) >= 2.0) return null;
        if (z === 0) return x > -3.2 && x < 3.6 ? 'sole' : null;                 // the sole runs long
        if (z === 2) return x > -2.6 && x < 0.6 ? 'red' : null;                  // heel cup
        return x > -2.8 && x < 3.2 ? 'red' : null;                               // big red shoe
      } }
    ],

    rig: {
      thigh: 8, shin: 8, ankle: 1.6,
      hipHalf: 2.9, standHip: 15,
      kneeHint: 1,
      stride: 19, duty: 0.6, lift: 3.0,
      bob: 0.35, twist: 0.15,
      spine: 10,
      arms: true, shoulderHalf: 7.6, upperArm: 5, foreArm: 5, armSwing: 0.5
    },

    view: { scale: 8, pitch: 42, shadow: 3.4 },
    walk: { strides: 10, lapFrames: 560 },

    draw: function (R, art, P) {
      for (let i = 0; i < 2; i++) {
        const L = P.legs[i], A = P.arms[i];
        // the boot, sheared by the foot's pitch: upper layers trail the toe, so a
        // dropped toe and a heel-strike both read in the silhouette
        const sh = Math.tan(L.pitch || 0), fx = Math.cos(L.rot), fy = Math.sin(L.rot);
        for (let b = 0; b < art.boot.n; b++) R.slice(art.boot, b, L.sole[0] - fx * sh * b, L.sole[1] - fy * sh * b, L.sole[2] + b, L.rot, 1);
        R.limb(art.shin, L.ankle, L.knee, 6); R.limb(art.thigh, L.knee, L.hip, 7);
        if (A) {
          R.limb(art.arm, A.shoulder, A.elbow, 5); R.limb(art.arm, A.elbow, A.hand, 5);
          R.limb(art.hand, A.hand, A.hand, 1);
        }
      }
      // the torso rides the body's lean and bank, growing slice by slice to the shoulders
      const T = art.torso, z0 = P.pelvis[2] - 1;
      const ox = (P.lean ? P.lean[0] : 0) + (P.bank ? P.bank[0] : 0);
      const oy = (P.lean ? P.lean[1] : 0) + (P.bank ? P.bank[1] : 0);
      for (let i = 0; i < T.n; i++) {
        const t = Math.min(1, i / (T.n - 3));
        R.slice(T, i, P.x + ox * t, P.y + oy * t, z0 + i, P.hipsAngle + (P.shouldersAngle - P.hipsAngle) * t, 1);
      }
      R.stack(art.head, P.x + ox, P.y + oy, z0 + T.n, P.heading);
    }
  };
})());
