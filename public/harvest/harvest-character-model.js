/**
 * harvest-character-model.js — character roster, turnaround and selector helpers.
 *
 * Shaddai original implementation. Clean-room: techniques re-derived from
 * general character-pipeline practice (roster audits, turnaround capture
 * plans, proportion checks, grid selection state) and written from scratch.
 * No third-party code, assets, or naming are reproduced here.
 *
 * Browser: exposes window.ShaddaiCharacterModel. Node: module.exports.
 */
(function (global) {
  'use strict';

  function isFiniteNumber(x) { return typeof x === 'number' && isFinite(x); }

  /** Deterministic seeded RNG (mulberry32) so plans are reproducible. */
  function mulberry32(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Validate a character roster: unique ids, required fields, sane scale.
   * entries: [{ id, name, glb, heightM, role }] -> { ok, errors, warnings }
   */
  function validateRoster(entries, opts) {
    opts = opts || {};
    var minH = isFiniteNumber(opts.minHeightM) ? opts.minHeightM : 0.4;
    var maxH = isFiniteNumber(opts.maxHeightM) ? opts.maxHeightM : 3.0;
    var errors = [], warnings = [], seen = {};
    if (!Array.isArray(entries) || entries.length === 0) {
      return { ok: false, errors: ['roster is empty or not an array'], warnings: [] };
    }
    entries.forEach(function (e, i) {
      var tag = 'entry[' + i + ']' + (e && e.id ? ' (' + e.id + ')' : '');
      if (!e || typeof e !== 'object') { errors.push(tag + ': not an object'); return; }
      if (!e.id || typeof e.id !== 'string') errors.push(tag + ': missing string id');
      else if (seen[e.id]) errors.push(tag + ': duplicate id "' + e.id + '"');
      else seen[e.id] = true;
      if (!e.name) warnings.push(tag + ': missing display name');
      if (!e.glb || typeof e.glb !== 'string' || !/\.glb$/i.test(e.glb)) {
        errors.push(tag + ': glb must be a .glb path');
      }
      if (!isFiniteNumber(e.heightM)) errors.push(tag + ': heightM must be a finite number');
      else if (e.heightM < minH || e.heightM > maxH) {
        errors.push(tag + ': heightM ' + e.heightM + ' outside [' + minH + ', ' + maxH + ']');
      }
      if (e.role && ['agent', 'archetype', 'npc', 'villain'].indexOf(e.role) === -1) {
        warnings.push(tag + ': unknown role "' + e.role + '"');
      }
    });
    return { ok: errors.length === 0, errors: errors, warnings: warnings };
  }

  /**
   * Proportion audit from a bounding box { min:[x,y,z], max:[x,y,z] }.
   * Checks: positive extents, ground contact (min.y near 0), height/width
   * ratio within a humanoid-plausible band, center offset near origin.
   */
  function auditProportions(bbox, opts) {
    opts = opts || {};
    var groundTol = isFiniteNumber(opts.groundTolM) ? opts.groundTolM : 0.05;
    var maxCenterOff = isFiniteNumber(opts.maxCenterOffsetM) ? opts.maxCenterOffsetM : 0.25;
    var errors = [], warnings = [];
    if (!bbox || !Array.isArray(bbox.min) || !Array.isArray(bbox.max) ||
        bbox.min.length !== 3 || bbox.max.length !== 3 ||
        !bbox.min.concat(bbox.max).every(isFiniteNumber)) {
      return { ok: false, errors: ['bbox must have finite min/max vec3'], warnings: [], metrics: null };
    }
    var w = bbox.max[0] - bbox.min[0], h = bbox.max[1] - bbox.min[1], d = bbox.max[2] - bbox.min[2];
    if (w <= 0 || h <= 0 || d <= 0) errors.push('bbox has non-positive extent');
    if (Math.abs(bbox.min[1]) > groundTol) {
      warnings.push('feet not at ground: min.y=' + bbox.min[1].toFixed(3));
    }
    var cx = (bbox.min[0] + bbox.max[0]) / 2, cz = (bbox.min[2] + bbox.max[2]) / 2;
    if (Math.abs(cx) > maxCenterOff || Math.abs(cz) > maxCenterOff) {
      warnings.push('bbox center offset from origin: (' + cx.toFixed(3) + ', ' + cz.toFixed(3) + ')');
    }
    var ratio = w > 0 ? h / w : 0;
    if (ratio < 1.2 || ratio > 6) warnings.push('height/width ratio ' + ratio.toFixed(2) + ' outside humanoid band [1.2, 6]');
    return {
      ok: errors.length === 0, errors: errors, warnings: warnings,
      metrics: { widthM: w, heightM: h, depthM: d, heightWidthRatio: ratio, centerX: cx, centerZ: cz }
    };
  }

  /**
   * Turnaround capture plan: N evenly spaced azimuths at fixed elevation,
   * camera distance derived from subject height and vertical FOV so the
   * subject fills `fill` of the frame height. Returns shot list.
   */
  function planTurnaround(opts) {
    opts = opts || {};
    var shots = Math.max(4, Math.floor(opts.shots || 8));
    var heightM = isFiniteNumber(opts.heightM) ? opts.heightM : 1.8;
    var fovDeg = isFiniteNumber(opts.fovDeg) ? opts.fovDeg : 40;
    var fill = isFiniteNumber(opts.fill) ? Math.min(0.95, Math.max(0.1, opts.fill)) : 0.8;
    var elevationDeg = isFiniteNumber(opts.elevationDeg) ? opts.elevationDeg : 8;
    var halfFov = (fovDeg * Math.PI / 180) / 2;
    var distance = (heightM / 2) / (Math.tan(halfFov) * fill);
    var el = elevationDeg * Math.PI / 180;
    var out = [];
    for (var i = 0; i < shots; i++) {
      var az = (i / shots) * Math.PI * 2;
      out.push({
        index: i,
        azimuthDeg: Math.round((i / shots) * 3600) / 10,
        elevationDeg: elevationDeg,
        camera: [
          Math.sin(az) * Math.cos(el) * distance,
          heightM / 2 + Math.sin(el) * distance,
          Math.cos(az) * Math.cos(el) * distance
        ],
        target: [0, heightM / 2, 0],
        distanceM: distance
      });
    }
    return out;
  }

  /**
   * Grid selector state machine: paging + wrap-around cursor + selection.
   * Pure state transitions; rendering is the caller's job.
   */
  function createSelector(ids, opts) {
    opts = opts || {};
    var pageSize = Math.max(1, Math.floor(opts.pageSize || 8));
    var list = Array.isArray(ids) ? ids.slice() : [];
    var cursor = list.length ? 0 : -1;
    var selected = null;
    function clampCursor() {
      if (!list.length) { cursor = -1; return; }
      cursor = ((cursor % list.length) + list.length) % list.length;
    }
    return {
      move: function (delta) { if (list.length) { cursor += delta; clampCursor(); } return this.current(); },
      page: function (dir) { return this.move(dir * pageSize); },
      current: function () { return cursor >= 0 ? list[cursor] : null; },
      select: function () { selected = this.current(); return selected; },
      selected: function () { return selected; },
      pageIndex: function () { return cursor >= 0 ? Math.floor(cursor / pageSize) : 0; },
      pageCount: function () { return Math.max(1, Math.ceil(list.length / pageSize)); },
      pageItems: function () {
        var p = this.pageIndex();
        return list.slice(p * pageSize, p * pageSize + pageSize);
      },
      setList: function (next) {
        list = Array.isArray(next) ? next.slice() : [];
        cursor = list.length ? 0 : -1;
        if (selected !== null && list.indexOf(selected) === -1) selected = null;
      },
      size: function () { return list.length; }
    };
  }

  var api = {
    mulberry32: mulberry32,
    validateRoster: validateRoster,
    auditProportions: auditProportions,
    planTurnaround: planTurnaround,
    createSelector: createSelector
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ShaddaiCharacterModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
