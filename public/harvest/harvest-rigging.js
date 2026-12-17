/**
 * harvest-rigging.js — rig validation helpers for skinned GLB characters.
 *
 * Shaddai original implementation. Clean-room: techniques were re-derived
 * from general rigging practice (joint-chain audits, normalized skin-weight
 * checks, loop-closure and hip-offset checks) and written from scratch for
 * this codebase. No third-party code, assets, or naming are reproduced here.
 *
 * What it checks, per GLB:
 *   - Joint structure: skin presence, joint count, duplicate joint names,
 *     inverse-bind-matrix count and finiteness.
 *   - Skin weights: per-vertex weight sums, influence counts, zero-weight
 *     vertices, out-of-range joint indices, non-finite values.
 *   - Leg placement: left/right thigh-shin-foot-toe chains exist, parent
 *     links are correct, bind-pose heights descend monotonically, segment
 *     lengths are usable and roughly symmetric.
 *   - Leg deformation: per-joint skin-weight mass (dead joints), dominant
 *     leg weights landing on the wrong side of the body, leg-joint swing in
 *     locomotion clips, loop-closure angle, quaternion sanity, and hip
 *     offset drift between clips.
 *
 * Compressed buffers: GLBs whose buffer views use EXT_meshopt_compression
 * need a decoder. Pass one via options.meshoptDecoder (an object with
 * decodeGltfBuffer(target, count, stride, source, mode, filter), plus an
 * optional ready promise for validateRigAsync). Without a decoder, checks
 * that need compressed data report a DECODE_UNAVAILABLE error instead of
 * guessing — a failed read is never reported as a pass.
 *
 * Browser: exposes window.ShaddaiRigging. Node: module.exports.
 */
(function (global) {
  'use strict';

  var COMPONENT = {
    5120: { size: 1, read: function (v, o) { return v.getInt8(o); }, norm: function (x) { return Math.max(x / 127, -1); } },
    5121: { size: 1, read: function (v, o) { return v.getUint8(o); }, norm: function (x) { return x / 255; } },
    5122: { size: 2, read: function (v, o) { return v.getInt16(o, true); }, norm: function (x) { return Math.max(x / 32767, -1); } },
    5123: { size: 2, read: function (v, o) { return v.getUint16(o, true); }, norm: function (x) { return x / 65535; } },
    5125: { size: 4, read: function (v, o) { return v.getUint32(o, true); }, norm: function (x) { return x / 4294967295; } },
    5126: { size: 4, read: function (v, o) { return v.getFloat32(o, true); }, norm: function (x) { return x; } }
  };
  var TYPE_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

  function isFiniteNumber(x) { return typeof x === 'number' && isFinite(x); }

  function toUint8(bytes) {
    if (bytes instanceof Uint8Array) return bytes;
    if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
    if (bytes && bytes.buffer instanceof ArrayBuffer) {
      return new Uint8Array(bytes.buffer, bytes.byteOffset || 0, bytes.byteLength);
    }
    throw new Error('expected Uint8Array or ArrayBuffer');
  }

  /** Parse a GLB container into { json, bin, version }. Throws on bad input. */
  function parseGlb(bytes) {
    var u8 = toUint8(bytes);
    if (u8.byteLength < 20) throw new Error('GLB too small');
    var view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var magic = String.fromCharCode(u8[0], u8[1], u8[2], u8[3]);
    if (magic !== 'glTF') throw new Error('not a GLB (bad magic)');
    var version = view.getUint32(4, true);
    var total = view.getUint32(8, true);
    if (total > u8.byteLength) throw new Error('GLB length exceeds buffer');
    var json = null, bin = null, offset = 12;
    while (offset + 8 <= u8.byteLength) {
      var len = view.getUint32(offset, true);
      var type = view.getUint32(offset + 4, true);
      var start = offset + 8;
      if (start + len > u8.byteLength) throw new Error('GLB chunk overruns buffer');
      if (type === 0x4e4f534a) { // JSON
        json = JSON.parse(new TextDecoder('utf-8').decode(u8.subarray(start, start + len)));
      } else if (type === 0x004e4942) { // BIN\0
        bin = u8.subarray(start, start + len);
      }
      offset = start + len;
    }
    if (!json) throw new Error('GLB has no JSON chunk');
    return { json: json, bin: bin || new Uint8Array(0), version: version };
  }

  /**
   * Accessor reader over a parsed GLB. Decodes plain and (with a decoder)
   * meshopt-compressed buffer views; supports sparse accessors.
   * decodeAccessor(index) returns an array of number-arrays, or throws an
   * Error with .code === 'DECODE_UNAVAILABLE' when data cannot be read.
   */
  function createAccessorReader(parsed, options) {
    options = options || {};
    var json = parsed.json, bin = parsed.bin;
    var decoder = options.meshoptDecoder || null;
    var viewCache = {};

    function unavailable(msg) {
      var e = new Error(msg); e.code = 'DECODE_UNAVAILABLE'; return e;
    }

    function bufferViewBytes(viewIndex) {
      if (viewCache[viewIndex]) return viewCache[viewIndex];
      var bv = (json.bufferViews || [])[viewIndex];
      if (!bv) throw unavailable('missing bufferView ' + viewIndex);
      var ext = bv.extensions && bv.extensions.EXT_meshopt_compression;
      var bytes;
      if (ext) {
        if (!decoder || typeof decoder.decodeGltfBuffer !== 'function') {
          throw unavailable('bufferView ' + viewIndex + ' is meshopt-compressed and no decoder was supplied');
        }
        var srcStart = ext.byteOffset || 0;
        var source = bin.subarray(srcStart, srcStart + (ext.byteLength || 0));
        var target = new Uint8Array((ext.count || 0) * (ext.byteStride || 0));
        decoder.decodeGltfBuffer(target, ext.count, ext.byteStride, source, ext.mode, ext.filter);
        bytes = target;
      } else {
        if ((bv.buffer || 0) !== 0) throw unavailable('bufferView ' + viewIndex + ' uses a non-GLB buffer');
        var s = bv.byteOffset || 0;
        bytes = bin.subarray(s, s + (bv.byteLength || 0));
      }
      viewCache[viewIndex] = bytes;
      return bytes;
    }

    function readRaw(acc, countOverride) {
      var comp = COMPONENT[acc.componentType];
      var nComp = TYPE_COUNT[acc.type];
      if (!comp || !nComp) throw unavailable('unsupported accessor type ' + acc.type + '/' + acc.componentType);
      var count = countOverride != null ? countOverride : acc.count;
      var rows = [];
      if (acc.bufferView == null) {
        for (var z = 0; z < count; z++) rows.push(new Array(nComp).fill(0));
        return rows;
      }
      var bv = (json.bufferViews || [])[acc.bufferView];
      var bytes = bufferViewBytes(acc.bufferView);
      var stride = (bv && bv.byteStride) || comp.size * nComp;
      var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      var base = acc.byteOffset || 0;
      for (var i = 0; i < count; i++) {
        var row = [];
        for (var c = 0; c < nComp; c++) {
          var v = comp.read(view, base + i * stride + c * comp.size);
          row.push(acc.normalized ? comp.norm(v) : v);
        }
        rows.push(row);
      }
      return rows;
    }

    function decodeAccessor(index) {
      var acc = (json.accessors || [])[index];
      if (!acc) throw unavailable('missing accessor ' + index);
      var rows = readRaw(acc);
      if (acc.sparse) {
        var sp = acc.sparse;
        var idxRows = readRaw({ bufferView: sp.indices.bufferView, byteOffset: sp.indices.byteOffset || 0, componentType: sp.indices.componentType, type: 'SCALAR', normalized: false }, sp.count);
        var valRows = readRaw({ bufferView: sp.values.bufferView, byteOffset: sp.values.byteOffset || 0, componentType: acc.componentType, type: acc.type, normalized: !!acc.normalized }, sp.count);
        for (var k = 0; k < sp.count; k++) {
          var at = idxRows[k][0];
          if (at >= 0 && at < rows.length) rows[at] = valRows[k];
        }
      }
      return rows;
    }

    return { decodeAccessor: decodeAccessor, bufferViewBytes: bufferViewBytes };
  }

  // --- small vector / quaternion helpers -----------------------------------

  function normalizeWeights(weights) {
    var sum = 0, i;
    for (i = 0; i < weights.length; i++) sum += weights[i] || 0;
    if (!(sum > 0)) return weights.map(function () { return 0; });
    return weights.map(function (w) { return (w || 0) / sum; });
  }

  function weightSumDeviation(weights) {
    var sum = 0;
    for (var i = 0; i < weights.length; i++) sum += weights[i] || 0;
    return Math.abs(sum - 1);
  }

  function quatAngleDeg(a, b) {
    var dot = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
    var la = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2] + a[3] * a[3]);
    var lb = Math.sqrt(b[0] * b[0] + b[1] * b[1] + b[2] * b[2] + b[3] * b[3]);
    if (!(la > 0) || !(lb > 0)) return NaN;
    dot = Math.min(1, dot / (la * lb));
    return 2 * Math.acos(dot) * 180 / Math.PI;
  }

  /**
   * Pure skin-weight audit over decoded rows. jointRows[i] and weightRows[i]
   * are the (possibly combined JOINTS_0+JOINTS_1) influences for vertex i.
   */
  function summarizeWeightRows(jointRows, weightRows, jointCount, options) {
    options = options || {};
    var maxInfluences = options.maxInfluences != null ? options.maxInfluences : 4;
    var tolerance = options.weightTolerance != null ? options.weightTolerance : 0.012;
    var out = {
      vertices: jointRows.length,
      maxInfluencesObserved: 0,
      maxWeightDeviation: 0,
      badWeightSumVertices: 0,
      zeroWeightVertices: 0,
      outOfRangeJoints: 0,
      nonFiniteValues: 0,
      overInfluenceVertices: 0,
      influenceHistogram: {},
      jointMass: new Array(jointCount).fill(0),
      jointDominantVertices: new Array(jointCount).fill(0)
    };
    for (var i = 0; i < jointRows.length; i++) {
      var js = jointRows[i] || [], ws = weightRows[i] || [];
      var active = 0, sum = 0, bestJ = -1, bestW = -1;
      for (var k = 0; k < Math.max(js.length, ws.length); k++) {
        var j = js[k], w = ws[k];
        if (!isFiniteNumber(j) || !isFiniteNumber(w)) { out.nonFiniteValues++; continue; }
        if (w > 0) {
          active++;
          sum += w;
          if (j < 0 || j >= jointCount || Math.floor(j) !== j) out.outOfRangeJoints++;
          else {
            out.jointMass[j] += w;
            if (w > bestW) { bestW = w; bestJ = j; }
          }
        } else if (w < 0) {
          out.nonFiniteValues++;
        }
      }
      if (bestJ >= 0) out.jointDominantVertices[bestJ]++;
      out.influenceHistogram[active] = (out.influenceHistogram[active] || 0) + 1;
      if (active > out.maxInfluencesObserved) out.maxInfluencesObserved = active;
      if (active > maxInfluences) out.overInfluenceVertices++;
      if (active === 0) out.zeroWeightVertices++;
      var dev = Math.abs(sum - 1);
      if (dev > out.maxWeightDeviation) out.maxWeightDeviation = dev;
      if (active > 0 && dev > tolerance) out.badWeightSumVertices++;
    }
    return out;
  }

  // --- node transforms ------------------------------------------------------

  function matIdentity() { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }

  function matMul(a, b) { // column-major a * b
    var out = new Array(16).fill(0);
    for (var col = 0; col < 4; col++) {
      for (var row = 0; row < 4; row++) {
        var s = 0;
        for (var k = 0; k < 4; k++) s += a[k * 4 + row] * b[col * 4 + k];
        out[col * 4 + row] = s;
      }
    }
    return out;
  }

  function nodeLocalMatrix(node) {
    if (node.matrix && node.matrix.length === 16) return node.matrix.slice();
    var t = node.translation || [0, 0, 0];
    var q = node.rotation || [0, 0, 0, 1];
    var s = node.scale || [1, 1, 1];
    var x = q[0], y = q[1], z = q[2], w = q[3];
    var r = [
      1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
      2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
      2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
      0, 0, 0, 1
    ];
    var m = r.slice();
    m[0] *= s[0]; m[1] *= s[0]; m[2] *= s[0];
    m[4] *= s[1]; m[5] *= s[1]; m[6] *= s[1];
    m[8] *= s[2]; m[9] *= s[2]; m[10] *= s[2];
    m[12] = t[0]; m[13] = t[1]; m[14] = t[2];
    return m;
  }

  function buildHierarchy(json) {
    var nodes = json.nodes || [];
    var parent = {};
    var problems = [];
    nodes.forEach(function (node, i) {
      (node.children || []).forEach(function (c) {
        if (c < 0 || c >= nodes.length) problems.push('node ' + i + ' has invalid child ' + c);
        else if (parent[c] != null) problems.push('node ' + c + ' has multiple parents');
        else parent[c] = i;
      });
    });
    var world = {};
    function compute(i, seen) {
      if (world[i]) return world[i];
      if (seen[i]) { problems.push('cycle in node hierarchy at ' + i); return matIdentity(); }
      seen[i] = true;
      var local = nodeLocalMatrix(nodes[i] || {});
      var m = parent[i] != null ? matMul(compute(parent[i], seen), local) : local;
      world[i] = m;
      return m;
    }
    nodes.forEach(function (_, i) { compute(i, {}); });
    function worldPos(i) { var m = world[i] || matIdentity(); return [m[12], m[13], m[14]]; }
    function worldScale(i) {
      var m = world[i] || matIdentity();
      var sx = Math.sqrt(m[0] * m[0] + m[1] * m[1] + m[2] * m[2]);
      var sy = Math.sqrt(m[4] * m[4] + m[5] * m[5] + m[6] * m[6]);
      var sz = Math.sqrt(m[8] * m[8] + m[9] * m[9] + m[10] * m[10]);
      return (sx + sy + sz) / 3;
    }
    return { parent: parent, worldPos: worldPos, worldScale: worldScale, problems: problems };
  }

  function normName(name) { return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }

  function classifyJoint(name) {
    var n = normName(name);
    var side = null;
    if (n.indexOf('left') === 0 || n.indexOf('l') === 0 && /^(l)(upleg|leg|foot|toe|thigh|shin)/.test(n)) side = 'left';
    else if (n.indexOf('right') === 0 || /^(r)(upleg|leg|foot|toe|thigh|shin)/.test(n)) side = 'right';
    else if (n.indexOf('left') >= 0) side = 'left';
    else if (n.indexOf('right') >= 0) side = 'right';
    var role = null;
    if (/(upleg|upperleg|thigh)/.test(n)) role = 'thigh';
    else if (/(toe)/.test(n)) role = 'toe';
    else if (/(foot|ankle)/.test(n)) role = 'foot';
    else if (/(lowerleg|shin|calf|leg)/.test(n)) role = 'shin';
    else if (/(hips|pelvis|root)/.test(n)) role = 'hips';
    else if (/(head)/.test(n)) role = 'head';
    return { side: side, role: role };
  }

  /** Locate left/right leg chains (thigh, shin, foot, toe) among skin joints. */
  function findLegChains(json) {
    var nodes = json.nodes || [];
    var chains = { left: {}, right: {}, hips: null };
    (json.skins || []).forEach(function (skin) {
      (skin.joints || []).forEach(function (nodeIndex) {
        var c = classifyJoint(nodes[nodeIndex] && nodes[nodeIndex].name);
        if (c.role === 'hips' && chains.hips == null) chains.hips = nodeIndex;
        if (c.side && c.role && c.role !== 'hips' && c.role !== 'head') {
          if (chains[c.side][c.role] == null) chains[c.side][c.role] = nodeIndex;
        }
      });
    });
    return chains;
  }

  function dist(a, b) {
    var dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2];
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  // --- main validation ------------------------------------------------------

  function validateRig(bytes, options) {
    options = options || {};
    var expectedJoints = options.expectedJointCount != null ? options.expectedJointCount : 24;
    var requiredClips = (options.requiredClips || ['idle', 'walk', 'run']).map(function (s) { return String(s).toLowerCase(); });
    var loopWarnDeg = options.loopClosureWarnDeg != null ? options.loopClosureWarnDeg : 12;
    var frozenDeg = options.frozenSwingDeg != null ? options.frozenSwingDeg : 2;
    var errors = [], warnings = [];
    function err(code, message, detail) { errors.push({ code: code, message: message, detail: detail || null }); }
    function warn(code, message, detail) { warnings.push({ code: code, message: message, detail: detail || null }); }

    var parsed;
    try { parsed = parseGlb(bytes); } catch (e) {
      err('GLB_PARSE', String(e && e.message || e));
      return { ok: false, errors: errors, warnings: warnings, facts: {} };
    }
    var json = parsed.json;
    var reader = createAccessorReader(parsed, options);
    var nodes = json.nodes || [];
    var hierarchy = buildHierarchy(json);
    hierarchy.problems.forEach(function (p) { err('HIERARCHY', p); });

    var facts = { skins: [], clips: [], weights: null, legs: {}, height: 0 };

    // Skins and joints.
    var skins = json.skins || [];
    if (!skins.length) err('NO_SKIN', 'GLB has no skins');
    var jointNameToIndex = {};
    skins.forEach(function (skin, si) {
      var joints = skin.joints || [];
      var names = joints.map(function (j) { return nodes[j] ? String(nodes[j].name || '') : ''; });
      facts.skins.push({ index: si, jointCount: joints.length, jointNames: names });
      if (expectedJoints != null && joints.length !== expectedJoints) {
        err('JOINT_COUNT', 'skin ' + si + ' has ' + joints.length + ' joints, expected ' + expectedJoints);
      }
      var seen = {};
      joints.forEach(function (j, k) {
        if (j < 0 || j >= nodes.length) err('JOINT_NODE', 'skin ' + si + ' joint ' + k + ' references missing node ' + j);
        var nm = names[k];
        if (nm && seen[nm]) err('JOINT_NAME_DUP', 'duplicate joint name "' + nm + '" in skin ' + si);
        seen[nm] = true;
        if (nm && jointNameToIndex[nm] == null) jointNameToIndex[nm] = j;
        var node = nodes[j] || {};
        ['translation', 'rotation', 'scale'].forEach(function (key) {
          (node[key] || []).forEach(function (v) {
            if (!isFiniteNumber(v)) err('JOINT_TRANSFORM', 'joint "' + nm + '" has non-finite ' + key);
          });
        });
        if (node.scale && node.scale.some(function (v) { return !(v > 0); })) {
          warn('JOINT_SCALE', 'joint "' + nm + '" has non-positive scale');
        }
      });
      if (skin.inverseBindMatrices != null) {
        var ibmAcc = (json.accessors || [])[skin.inverseBindMatrices];
        if (!ibmAcc) err('IBM_MISSING', 'skin ' + si + ' inverseBindMatrices accessor missing');
        else {
          if (ibmAcc.count !== joints.length) err('IBM_COUNT', 'skin ' + si + ' inverseBindMatrices count ' + ibmAcc.count + ' != joints ' + joints.length);
          try {
            var ibm = reader.decodeAccessor(skin.inverseBindMatrices);
            var bad = 0;
            ibm.forEach(function (row) { row.forEach(function (v) { if (!isFiniteNumber(v)) bad++; }); });
            if (bad) err('IBM_FINITE', 'skin ' + si + ' has ' + bad + ' non-finite inverse-bind values');
          } catch (e) { err(e.code || 'DECODE', 'skin ' + si + ' inverseBindMatrices: ' + e.message); }
        }
      } else {
        warn('IBM_ABSENT', 'skin ' + si + ' has no inverseBindMatrices (identity bind assumed)');
      }
    });

    // Height estimate from joint world positions (for relative thresholds).
    var ys = [];
    skins.forEach(function (skin) {
      (skin.joints || []).forEach(function (j) { if (nodes[j]) ys.push(hierarchy.worldPos(j)[1]); });
    });
    if (ys.length) facts.height = Math.max.apply(null, ys) - Math.min.apply(null, ys);
    var height = facts.height > 0 ? facts.height : 1;

    // Skin weights per skinned primitive.
    var meshSkin = {};
    nodes.forEach(function (node) {
      if (node.mesh != null && node.skin != null) {
        (meshSkin[node.mesh] = meshSkin[node.mesh] || []).push(node.skin);
      }
    });
    var weightTotals = null;
    var crossSide = { left: { dominant: 0, wrongSide: 0 }, right: { dominant: 0, wrongSide: 0 } };
    var legJointSet = {};
    var chains = findLegChains(json);
    ['left', 'right'].forEach(function (side) {
      Object.keys(chains[side]).forEach(function (role) { legJointSet[chains[side][role]] = { side: side, role: role }; });
    });

    (json.meshes || []).forEach(function (mesh, mi) {
      (mesh.primitives || []).forEach(function (prim, pi) {
        var attrs = prim.attributes || {};
        var hasSkinAttrs = attrs.JOINTS_0 != null || attrs.WEIGHTS_0 != null;
        var skinIdxs = meshSkin[mi] || [];
        if (!hasSkinAttrs) return;
        if (attrs.JOINTS_0 == null || attrs.WEIGHTS_0 == null) {
          err('SKIN_ATTRS', 'mesh ' + mi + ' primitive ' + pi + ' has only one of JOINTS_0/WEIGHTS_0');
          return;
        }
        if (!skinIdxs.length) {
          err('SKIN_UNBOUND', 'mesh ' + mi + ' primitive ' + pi + ' is skinned but no node binds it to a skin');
          return;
        }
        var jointCount = (skins[skinIdxs[0]].joints || []).length;
        try {
          var joints0 = reader.decodeAccessor(attrs.JOINTS_0);
          var weights0 = reader.decodeAccessor(attrs.WEIGHTS_0);
          var jointRows = joints0, weightRows = weights0;
          if (attrs.JOINTS_1 != null && attrs.WEIGHTS_1 != null) {
            var joints1 = reader.decodeAccessor(attrs.JOINTS_1);
            var weights1 = reader.decodeAccessor(attrs.WEIGHTS_1);
            jointRows = joints0.map(function (r, i) { return r.concat(joints1[i] || []); });
            weightRows = weights0.map(function (r, i) { return r.concat(weights1[i] || []); });
          }
          if (attrs.POSITION != null) {
            var posAcc = (json.accessors || [])[attrs.POSITION];
            if (posAcc && posAcc.count !== jointRows.length) {
              err('SKIN_COUNT', 'mesh ' + mi + ' primitive ' + pi + ' POSITION count ' + posAcc.count + ' != JOINTS count ' + jointRows.length);
            }
          }
          var summary = summarizeWeightRows(jointRows, weightRows, jointCount, options);
          if (!weightTotals) {
            weightTotals = summary;
            weightTotals.primitives = 1;
          } else {
            weightTotals.primitives++;
            weightTotals.vertices += summary.vertices;
            weightTotals.maxInfluencesObserved = Math.max(weightTotals.maxInfluencesObserved, summary.maxInfluencesObserved);
            weightTotals.maxWeightDeviation = Math.max(weightTotals.maxWeightDeviation, summary.maxWeightDeviation);
            weightTotals.badWeightSumVertices += summary.badWeightSumVertices;
            weightTotals.zeroWeightVertices += summary.zeroWeightVertices;
            weightTotals.outOfRangeJoints += summary.outOfRangeJoints;
            weightTotals.nonFiniteValues += summary.nonFiniteValues;
            weightTotals.overInfluenceVertices += summary.overInfluenceVertices;
            Object.keys(summary.influenceHistogram).forEach(function (k) {
              weightTotals.influenceHistogram[k] = (weightTotals.influenceHistogram[k] || 0) + summary.influenceHistogram[k];
            });
            summary.jointMass.forEach(function (m, j) { weightTotals.jointMass[j] = (weightTotals.jointMass[j] || 0) + m; });
            summary.jointDominantVertices.forEach(function (m, j) { weightTotals.jointDominantVertices[j] = (weightTotals.jointDominantVertices[j] || 0) + m; });
          }
          // Cross-side leg weight check using local X sign vs leg side.
          if (attrs.POSITION != null) {
            var positions = reader.decodeAccessor(attrs.POSITION);
            var xs = positions.map(function (p) { return p[0]; });
            var xRange = Math.max.apply(null, xs) - Math.min.apply(null, xs);
            var margin = xRange * 0.04;
            var skinJoints = skins[skinIdxs[0]].joints || [];
            positions.forEach(function (p, vi) {
              var js = jointRows[vi] || [], ws = weightRows[vi] || [];
              var bestJ = -1, bestW = -1;
              for (var k = 0; k < js.length; k++) if (ws[k] > bestW) { bestW = ws[k]; bestJ = js[k]; }
              if (bestJ < 0 || bestJ >= skinJoints.length) return;
              var leg = legJointSet[skinJoints[bestJ]];
              if (!leg) return;
              crossSide[leg.side].dominant++;
              if (leg.side === 'left' && p[0] < -margin) crossSide.left.wrongSide++;
              if (leg.side === 'right' && p[0] > margin) crossSide.right.wrongSide++;
            });
          }
        } catch (e) {
          err(e.code || 'DECODE', 'mesh ' + mi + ' primitive ' + pi + ' skin data: ' + e.message);
        }
      });
    });

    if (weightTotals) {
      facts.weights = weightTotals;
      if (weightTotals.badWeightSumVertices > 0) {
        err('WEIGHT_SUM', weightTotals.badWeightSumVertices + ' vertices have weight sums off by more than tolerance (max deviation ' + weightTotals.maxWeightDeviation.toFixed(4) + ')');
      }
      if (weightTotals.zeroWeightVertices > 0) err('WEIGHT_ZERO', weightTotals.zeroWeightVertices + ' vertices have no positive skin weight');
      if (weightTotals.outOfRangeJoints > 0) err('JOINT_INDEX_RANGE', weightTotals.outOfRangeJoints + ' skin influences reference joints outside the skin');
      if (weightTotals.nonFiniteValues > 0) err('WEIGHT_FINITE', weightTotals.nonFiniteValues + ' skin values are negative or non-finite');
      if (weightTotals.overInfluenceVertices > 0) err('WEIGHT_INFLUENCES', weightTotals.overInfluenceVertices + ' vertices exceed the influence limit');
      // Dead leg joints: a leg joint that moves almost no skin will deform badly.
      var totalMass = weightTotals.jointMass.reduce(function (a, b) { return a + b; }, 0);
      Object.keys(legJointSet).forEach(function (nodeIndex) {
        var leg = legJointSet[nodeIndex];
        var skinJoints = (skins[0] && skins[0].joints) || [];
        var slot = skinJoints.indexOf(Number(nodeIndex));
        if (slot < 0 || !(totalMass > 0)) return;
        var share = (weightTotals.jointMass[slot] || 0) / totalMass;
        if (share < 0.001) {
          warn('LEG_JOINT_DEAD', leg.side + ' ' + leg.role + ' carries only ' + (share * 100).toFixed(3) + '% of skin weight mass');
        }
      });
      ['left', 'right'].forEach(function (side) {
        var cs = crossSide[side];
        if (cs.dominant > 0) {
          var frac = cs.wrongSide / cs.dominant;
          facts.legs[side + 'CrossSideFraction'] = frac;
          if (frac > 0.05) {
            warn('LEG_CROSS_SIDE', (frac * 100).toFixed(1) + '% of ' + side + '-leg-dominant vertices sit on the opposite side of the body');
          }
        }
      });
    } else if (skins.length) {
      err('NO_SKINNED_MESH', 'no skinned primitive could be audited');
    }

    // Leg placement in bind pose.
    var roles = ['thigh', 'shin', 'foot', 'toe'];
    ['left', 'right'].forEach(function (side) {
      var chain = chains[side];
      var fact = { joints: {}, segments: {}, worldY: {} };
      roles.forEach(function (role) {
        if (chain[role] == null) err('LEG_CHAIN_MISSING', side + ' leg is missing its ' + role + ' joint');
        else {
          fact.joints[role] = nodes[chain[role]] ? String(nodes[chain[role]].name || '') : '';
          fact.worldY[role] = hierarchy.worldPos(chain[role])[1];
        }
      });
      if (chains.hips != null && chain.thigh != null && hierarchy.parent[chain.thigh] !== chains.hips) {
        warn('LEG_PARENT', side + ' thigh is not a direct child of hips');
      }
      for (var r = 1; r < roles.length; r++) {
        var child = chain[roles[r]], par = chain[roles[r - 1]];
        if (child != null && par != null) {
          if (hierarchy.parent[child] !== par) {
            err('LEG_PARENT', side + ' ' + roles[r] + ' is not a child of ' + roles[r - 1]);
          }
          var seg = dist(hierarchy.worldPos(child), hierarchy.worldPos(par));
          fact.segments[roles[r - 1] + 'To' + roles[r]] = seg;
          if (!(seg > height * 0.005)) err('LEG_SEGMENT', side + ' ' + roles[r - 1] + '->' + roles[r] + ' segment is degenerate (' + seg.toFixed(4) + ')');
        }
      }
      for (var y = 1; y < roles.length; y++) {
        var upper = fact.worldY[roles[y - 1]], lower = fact.worldY[roles[y]];
        if (upper != null && lower != null && lower > upper + height * 0.01) {
          err('LEG_HEIGHT_ORDER', side + ' ' + roles[y] + ' sits above ' + roles[y - 1] + ' in bind pose');
        }
      }
      facts.legs[side] = fact;
    });
    if (facts.legs.left && facts.legs.right) {
      Object.keys(facts.legs.left.segments).forEach(function (key) {
        var l = facts.legs.left.segments[key], rgt = facts.legs.right.segments[key];
        if (l > 0 && rgt > 0) {
          var ratio = Math.max(l, rgt) / Math.min(l, rgt);
          if (ratio > 1.3) warn('LEG_ASYMMETRY', key + ' length differs by ' + ((ratio - 1) * 100).toFixed(0) + '% between legs');
        }
      });
    }

    // Clips: presence, sampler integrity, leg motion, hip drift.
    var animations = json.animations || [];
    var clipByRole = {};
    animations.forEach(function (anim) {
      var name = String(anim.name || '');
      var lower = name.toLowerCase();
      requiredClips.forEach(function (role) {
        if (lower === role || lower.indexOf(role) >= 0) { if (!clipByRole[role]) clipByRole[role] = anim; }
      });
    });
    requiredClips.forEach(function (role) {
      if (!clipByRole[role]) err('CLIP_MISSING', 'required clip "' + role + '" not found');
    });

    var hipsMeans = {};
    animations.forEach(function (anim) {
      var name = String(anim.name || '');
      var fact = { name: name, channels: (anim.channels || []).length, duration: 0, legMotion: {} };
      (anim.channels || []).forEach(function (channel) {
        var sampler = (anim.samplers || [])[channel.sampler];
        var target = channel.target || {};
        if (!sampler || target.node == null || !nodes[target.node]) {
          err('CLIP_CHANNEL', 'clip "' + name + '" has a channel with a bad sampler or target');
          return;
        }
        var inAcc = (json.accessors || [])[sampler.input];
        var outAcc = (json.accessors || [])[sampler.output];
        if (!inAcc || !outAcc) { err('CLIP_ACCESSOR', 'clip "' + name + '" references a missing accessor'); return; }
        var expectedOut = sampler.interpolation === 'CUBICSPLINE' ? inAcc.count * 3 : inAcc.count;
        if (outAcc.count !== expectedOut) {
          err('CLIP_KEY_COUNT', 'clip "' + name + '" channel on "' + (nodes[target.node].name || target.node) + '" has ' + outAcc.count + ' output keys for ' + inAcc.count + ' input keys');
        }
        if (inAcc.max && inAcc.max[0] > fact.duration) fact.duration = inAcc.max[0];
        var leg = legJointSet[target.node];
        var isHips = chains.hips != null && target.node === chains.hips;
        if (!leg && !isHips) return;
        try {
          var values = reader.decodeAccessor(sampler.output);
          if (leg && target.path === 'rotation') {
            var badNorm = 0, swing = 0;
            values.forEach(function (q) {
              var n = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
              if (!isFiniteNumber(n) || Math.abs(n - 1) > 0.05) badNorm++;
              var a = quatAngleDeg(values[0], q);
              if (isFiniteNumber(a) && a > swing) swing = a;
            });
            var loop = values.length > 1 ? quatAngleDeg(values[0], values[values.length - 1]) : 0;
            fact.legMotion[leg.side + '.' + leg.role] = { keys: values.length, swingDeg: swing, loopClosureDeg: loop, badQuaternions: badNorm };
            if (badNorm) err('CLIP_QUATERNION', 'clip "' + name + '" ' + leg.side + ' ' + leg.role + ' has ' + badNorm + ' malformed rotation keys');
          }
          if (isHips && target.path === 'translation') {
            var mean = [0, 0, 0];
            values.forEach(function (v) { mean[0] += v[0]; mean[1] += v[1]; mean[2] += v[2]; });
            if (values.length) { mean = mean.map(function (v) { return v / values.length; }); }
            fact.hipsMean = mean;
            hipsMeans[name.toLowerCase()] = { mean: mean, scale: hierarchy.worldScale(target.node) };
          }
        } catch (e) {
          err(e.code || 'DECODE', 'clip "' + name + '" channel data: ' + e.message);
        }
      });
      if (!(fact.duration > 0)) err('CLIP_DURATION', 'clip "' + name + '" has no positive duration');
      facts.clips.push(fact);
    });

    // Locomotion leg motion + loop closure on required clips.
    ['walk', 'run'].forEach(function (role) {
      var fact = facts.clips.filter(function (c) { return c.name.toLowerCase() === role; })[0];
      if (!fact) return;
      ['left.thigh', 'left.shin', 'left.foot', 'right.thigh', 'right.shin', 'right.foot'].forEach(function (key) {
        var motion = fact.legMotion[key];
        if (!motion) warn('LEG_CHANNEL_MISSING', 'clip "' + role + '" has no rotation channel for ' + key);
        else if (motion.swingDeg < frozenDeg) warn('LEG_FROZEN', 'clip "' + role + '" ' + key + ' swings only ' + motion.swingDeg.toFixed(2) + ' degrees');
      });
    });
    requiredClips.forEach(function (role) {
      var fact = facts.clips.filter(function (c) { return c.name.toLowerCase() === role; })[0];
      if (!fact) return;
      Object.keys(fact.legMotion).forEach(function (key) {
        var motion = fact.legMotion[key];
        if (motion.loopClosureDeg > loopWarnDeg) {
          warn('LOOP_CLOSURE', 'clip "' + role + '" ' + key + ' ends ' + motion.loopClosureDeg.toFixed(1) + ' degrees from its first key (loop hitch risk)');
        }
      });
    });
    // Hip offset drift vs idle.
    if (hipsMeans.idle) {
      ['walk', 'run'].forEach(function (role) {
        var entry = hipsMeans[role];
        if (!entry) return;
        var d = dist(entry.mean, hipsMeans.idle.mean) * (entry.scale || 1);
        var ratio = d / height;
        if (ratio > 0.05) {
          warn('HIP_OFFSET', 'clip "' + role + '" hip mean sits ' + (ratio * 100).toFixed(1) + '% of body height away from idle (clip-change jump risk)');
        }
      });
    }

    return { ok: errors.length === 0, errors: errors, warnings: warnings, facts: facts };
  }

  /** validateRig with decoder readiness awaited (for async decoders). */
  function validateRigAsync(bytes, options) {
    options = options || {};
    var ready = options.meshoptDecoder && options.meshoptDecoder.ready;
    if (ready && typeof ready.then === 'function') {
      return ready.then(function () { return validateRig(bytes, options); });
    }
    return Promise.resolve(validateRig(bytes, options));
  }

  var api = {
    parseGlb: parseGlb,
    createAccessorReader: createAccessorReader,
    normalizeWeights: normalizeWeights,
    weightSumDeviation: weightSumDeviation,
    quatAngleDeg: quatAngleDeg,
    summarizeWeightRows: summarizeWeightRows,
    findLegChains: findLegChains,
    classifyJoint: classifyJoint,
    validateRig: validateRig,
    validateRigAsync: validateRigAsync
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  global.ShaddaiRigging = api;
})(typeof self !== 'undefined' ? self : this);
