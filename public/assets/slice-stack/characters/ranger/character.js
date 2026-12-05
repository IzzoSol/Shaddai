// character.js — "Ranger": a small hooded wayfarer in emerald and gold.
// The cloak flares as it falls; the face stays in shadow under the hood.
//
// Sections and build command: see courier/character.js — same format.
(function (root, def) {
  if (typeof module === 'object' && module.exports) module.exports = def; else root.CHARACTER = def;
})(typeof self !== 'undefined' ? self : this, (function () {
  const ell = function (x, y, rx, ry) { return (x * x) / (rx * rx) + (y * y) / (ry * ry) <= 1; };

  return {
    name: 'ranger',

    materials: {
      cloak: ['#14532d', '#1d7a44', '#35a862'],   // emerald
      gold:  ['#a87c1a', '#d6a428', '#f2c94f'],
      shade: ['#10131a', '#1a1f2a', '#2b3242'],   // face shadow
      cloth: ['#5b4a38', '#77644c', '#99835f'],   // tunic / wraps
      bootm: ['#3a2c20', '#52402e', '#705a40']
    },

    parts: [
      { name: 'head', w: 12, h: 12, layers: 9, fn: function (x, y, z) {
        const zc = z + 0.5 - 4.2, r2 = 5.8 * 5.8 - zc * zc * 1.2;
        if (r2 <= 0 || x * x + y * y > r2) return null;
        if (z <= 4 && x > 1.4) {                                                  // face opening
          if (Math.abs(y) < 3.0 && z >= 2) {
            if (z === 3 && Math.abs(Math.abs(y) - 1.4) < 0.8) return 'gold';      // the eyes
            return 'shade';
          }
        }
        if (z === 5 && x > 2.6) return 'gold';                                    // hood trim line
        return 'cloak';
      } },
      { name: 'torso', w: 12, h: 15, layers: 11, fn: function (x, y, z) {
        // the cloak: narrow at the shoulders, flaring to the hem
        const flare = 1 - z / 10;                       // 1 at hem, 0 at top
        const ry = 4.0 + 2.6 * flare, rx = 2.6 + 0.9 * flare;
        if (z === 0) return ell(x, y, rx + 0.5, ry + 0.5) ? 'cloak' : null;
        if (!ell(x, y, rx, ry)) return null;
        if (z === 5) return 'gold';                                               // belt line
        if (z >= 9) return ell(x, y, rx, ry) ? 'cloak' : null;                    // shoulders stay cloak
        if (x > 0.8 && Math.abs(y) < 2.2 && z >= 6 && z <= 8) return 'cloth';     // tunic front
        return 'cloak';
      } },
      { name: 'arm', w: 5, h: 5, layers: 1, fn: function (x, y) { return ell(x, y, 1.8, 1.8) ? 'cloak' : null; } },
      { name: 'hand', w: 5, h: 5, layers: 1, fn: function (x, y) { return ell(x, y, 1.4, 1.4) ? 'cloth' : null; } },
      { name: 'thigh', w: 5, h: 5, layers: 1, fn: function (x, y) { return ell(x, y, 1.95, 1.95) ? 'cloth' : null; } },
      { name: 'shin', w: 5, h: 5, layers: 1, fn: function (x, y) { return ell(x, y, 1.7, 1.7) ? 'cloth' : null; } },
      { name: 'boot', w: 7, h: 5, layers: 3, fn: function (x, y, z) {
        if (Math.abs(y) >= 2.0) return null;
        if (z === 2) return x > -2.2 && x < 0.4 ? 'bootm' : null;
        return x > -2.4 && x < 2.8 ? 'bootm' : null;
      } }
    ],

    rig: {
      thigh: 6.5, shin: 6.5, ankle: 1.4,
      hipHalf: 2.7, standHip: 12.2,
      kneeHint: 1,
      stride: 15, duty: 0.62, lift: 2.4,
      bob: 0.3, twist: 0.18,
      spine: 8.5,
      arms: true, shoulderHalf: 6.4, upperArm: 4.2, foreArm: 4.2, armSwing: 0.5
    },

    view: { scale: 8, pitch: 42, shadow: 3.0 },
    walk: { strides: 10, lapFrames: 520 },

    draw: function (R, art, P) {
      for (let i = 0; i < 2; i++) {
        const L = P.legs[i], A = P.arms[i];
        const sh = Math.tan(L.pitch || 0), fx = Math.cos(L.rot), fy = Math.sin(L.rot);
        for (let b = 0; b < art.boot.n; b++) R.slice(art.boot, b, L.sole[0] - fx * sh * b, L.sole[1] - fy * sh * b, L.sole[2] + b, L.rot, 1);
        R.limb(art.shin, L.ankle, L.knee, 5); R.limb(art.thigh, L.knee, L.hip, 5);
        if (A) {
          R.limb(art.arm, A.shoulder, A.elbow, 4); R.limb(art.arm, A.elbow, A.hand, 4);
          R.limb(art.hand, A.hand, A.hand, 1);
        }
      }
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
