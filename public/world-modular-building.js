/* world-modular-building.js — original structured-building generator.
 * Techniques: footprint + circulation first, bays defined in local coordinates,
 * geometry spent by viewing distance, occupied-building inspection (entrance,
 * windows, roof, signs) so a building never reads as a plain block.
 */
(function (root) {
  'use strict';
  function baySpec(w, floorH) {
    return { width: w, floorH: floorH, pier: 0.28, window: { w: w * 0.52, h: floorH * 0.52, sill: floorH * 0.24 }, spandrel: floorH * 0.2 };
  }
  // Build one structured building spec on a plot. Returns parts with local coords.
  function buildBuilding(opts) {
    opts = opts || {};
    var plotW = opts.plotW || 24, plotD = opts.plotD || 24, floors = opts.floors || 4, floorH = opts.floorH || 3.4;
    var baysX = Math.max(2, Math.round(plotW / 4.2)), baysZ = Math.max(2, Math.round(plotD / 4.2));
    var bayW = plotW / baysX, bayD = plotD / baysZ;
    var parts = [];
    // Plinth + entrance steps (circulation first).
    parts.push({ kind: 'plinth', w: plotW + 1.2, d: plotD + 1.2, h: 0.45, y: 0.22 });
    parts.push({ kind: 'steps', w: 4.4, d: 1.8, h: 0.45, y: 0.22, z: plotD / 2 + 1.1 });
    parts.push({ kind: 'door', w: 2.2, h: 2.9, z: plotD / 2 + 0.03, y: 1.9 });
    parts.push({ kind: 'canopy', w: 5.2, d: 1.6, h: 0.18, y: 3.6, z: plotD / 2 + 0.8 });
    parts.push({ kind: 'sign', w: 4.6, h: 0.7, y: 4.25, z: plotD / 2 + 0.06 });
    var windows = 0;
    for (var f = 0; f < floors; f++) {
      var y0 = 0.45 + f * floorH;
      parts.push({ kind: 'floor-band', w: plotW, d: plotD, h: 0.22, y: y0 + floorH - 0.11 });
      var bx = baySpec(bayW, floorH), bz = baySpec(bayD, floorH);
      for (var i = 0; i < baysX; i++) {
        var x = -plotW / 2 + bayW * (i + 0.5);
        if (!(f === 0 && Math.abs(x) < bayW)) { parts.push({ kind: 'window', w: bx.window.w, h: bx.window.h, x: x, y: y0 + bx.window.sill + bx.window.h / 2, z: plotD / 2 + 0.02 }); windows++; }
        parts.push({ kind: 'window', w: bx.window.w, h: bx.window.h, x: x, y: y0 + bx.window.sill + bx.window.h / 2, z: -plotD / 2 - 0.02 }); windows++;
        parts.push({ kind: 'pier', w: bx.pier, h: floorH, x: -plotW / 2 + bayW * i, y: y0 + floorH / 2, z: plotD / 2 });
      }
      for (var j = 0; j < baysZ; j++) {
        var z = -plotD / 2 + bayD * (j + 0.5);
        parts.push({ kind: 'window', w: bz.window.w, h: bz.window.h, x: plotW / 2 + 0.02, y: y0 + bz.window.sill + bz.window.h / 2, z: z, side: true }); windows++;
        parts.push({ kind: 'window', w: bz.window.w, h: bz.window.h, x: -plotW / 2 - 0.02, y: y0 + bz.window.sill + bz.window.h / 2, z: z, side: true }); windows++;
      }
    }
    var topY = 0.45 + floors * floorH;
    parts.push({ kind: 'cornice', w: plotW + 0.7, d: plotD + 0.7, h: 0.4, y: topY + 0.2 });
    parts.push({ kind: 'roof', w: plotW - 0.6, d: plotD - 0.6, h: 0.3, y: topY + 0.55 });
    parts.push({ kind: 'roof-unit', w: 3.2, d: 2.2, h: 1.1, y: topY + 1.2, x: plotW * 0.2, z: -plotD * 0.15 });
    // LOD spend by viewing distance: full bays near, banded mass far.
    var lod = { near: parts.length, mid: Math.ceil(parts.length * 0.45), far: 6 };
    return { plotW: plotW, plotD: plotD, floors: floors, floorH: floorH, baysX: baysX, baysZ: baysZ, windows: windows, height: topY + 0.7, parts: parts, lod: lod, structured: windows >= floors * 6 && parts.some(function (p) { return p.kind === 'door'; }) };
  }
  // Placement: seat a building inside its plot, aligned to the street edge.
  function placeOnPlot(building, plot) {
    var fits = building.plotW <= plot.w && building.plotD <= plot.d;
    return { fits: fits, x: plot.x, z: plot.z, yaw: plot.yaw || 0, setback: fits ? Math.min((plot.w - building.plotW) / 2, (plot.d - building.plotD) / 2) : 0 };
  }
  root.WorldModularBuilding = { buildBuilding: buildBuilding, placeOnPlot: placeOnPlot, baySpec: baySpec };
})(typeof window !== 'undefined' ? window : globalThis);
