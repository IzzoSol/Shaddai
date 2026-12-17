// slice-stack.js — SliceStack renderer: pseudo-3D characters and props from stacked 2D slices.
//
// A stack is one PNG strip: horizontal cross-sections of the object, side by side, lowest
// layer first. Drawing a stack means blitting its slices bottom to top, each a fixed step
// higher on screen than the one below, every slice rotated by the same angle around the
// same pivot. No meshes, no depth buffer: draw order is the depth test, so all slices from
// all stacks go into one queue, sorted by world height, and flush bottom to top.
//
// World units are art pixels: x/y on the ground plane, z up. The camera is a fixed pitch:
// the ground flattens by sin(pitch), one layer of height costs cos(pitch) screen rows.
(function (global) {
  'use strict';

  // Load strip images. parts: [{ name, cw, ch, n }] — cell width/height, slice count.
  // base: folder holding <name>.png per part. Resolves to { name: strip }.
  function load(parts, base) {
    const art = {};
    return Promise.all(parts.map(function (p) {
      return new Promise(function (resolve, reject) {
        const img = new Image();
        img.onload = function () {
          // A silhouette copy in near-black: drawn under a slice in spread view so the
          // floating layers keep a readable edge.
          const sil = document.createElement('canvas');
          sil.width = img.width; sil.height = img.height;
          const sctx = sil.getContext('2d');
          sctx.drawImage(img, 0, 0);
          sctx.globalCompositeOperation = 'source-in';
          sctx.fillStyle = '#04060a';
          sctx.fillRect(0, 0, sil.width, sil.height);
          art[p.name] = { name: p.name, img: img, sil: sil, cw: p.cw, ch: p.ch, n: p.n };
          resolve();
        };
        img.onerror = function () { reject(new Error('SliceStack: could not load ' + base + p.name + '.png')); };
        img.src = base + p.name + '.png';
      });
    })).then(function () { return art; });
  }

  // createRenderer(ctx, { scale, pitch }) — scale: screen px per art px; pitch: radians
  // above the ground (PI/2 is straight down).
  function createRenderer(ctx, opt) {
    const scale = opt.scale;
    const flat = Math.sin(opt.pitch);            // vertical squash of the ground plane
    const rise = scale * Math.cos(opt.pitch);    // screen rows per layer of height
    let queue = [], ox = 0, oy = 0, spread = 0;

    const R = {
      scale: scale, flat: flat, rise: rise, calls: 0,

      // Begin a frame. (x0, y0): where the world origin lands. s: 0..1 exploded view.
      begin: function (x0, y0, s) { queue = []; ox = x0; oy = y0; spread = s || 0; },

      // Screen position of a world point.
      project: function (x, y, z) {
        return [ox + scale * x, oy + scale * y * flat - z * rise * (1 + 1.2 * spread)];
      },

      // Queue slice i of a stack: axis at (x, y), underside at height z, facing rot.
      // thick: height in layers — the slice repeats one screen row apart to fill it,
      // otherwise tall stacks show gaps between layers.
      slice: function (stack, i, x, y, z, rot, thick) {
        const sx = ox + Math.round(scale * x);
        const sy = oy + Math.round(scale * y * flat);
        const up = Math.round(z * rise * (1 + 1.2 * spread));
        const rows = Math.max(1, Math.ceil(rise * (thick || 1) * (1 - 0.8 * spread) - 0.02));
        if (spread > 0) queue.push({ s: stack, i: i, x: sx, y: sy - up + Math.max(2, scale / 2), rot: rot, h: up, n: queue.length, edge: true });
        for (let k = 0; k < rows; k++) queue.push({ s: stack, i: i, x: sx, y: sy - up - k, rot: rot, h: up + k, n: queue.length, edge: false });
      },

      // Queue a whole stack standing at (x, y, z), facing rot.
      stack: function (stack, x, y, z, rot) {
        for (let i = 0; i < stack.n; i++) R.slice(stack, i, x, y, z + i, rot, 1);
      },

      // Queue a limb: one single-slice part repeated n times along the bone a -> b
      // ([x, y, z] each). Copies sit half a layer under the bone so the bone runs
      // through the limb's middle.
      limb: function (stack, a, b, n) {
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n;
          R.slice(stack, 0,
            a[0] + (b[0] - a[0]) * t,
            a[1] + (b[1] - a[1]) * t,
            a[2] + (b[2] - a[2]) * t - 0.5, 0, 1);
        }
      },

      // Draw the queue, lowest first.
      flush: function () {
        queue.sort(function (a, b) { return a.h - b.h || a.n - b.n; });
        ctx.imageSmoothingEnabled = false;
        for (let q = 0; q < queue.length; q++) {
          const it = queue[q], s = it.s;
          ctx.setTransform(1, 0, 0, 1, it.x, it.y);
          ctx.scale(1, flat);
          ctx.rotate(it.rot);
          ctx.globalAlpha = it.edge ? spread : 1;
          ctx.drawImage(it.edge ? s.sil : s.img,
            it.i * s.cw, 0, s.cw, s.ch,
            -s.cw * scale / 2, -s.ch * scale / 2, s.cw * scale, s.ch * scale);
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        R.calls = queue.length;
      }
    };
    return R;
  }

  global.SliceStack = { load: load, createRenderer: createRenderer };
})(typeof window !== 'undefined' ? window : this);
