// world-splats.js — Shaddai Gaussian splat core (original implementation).
// Parsers (.splat, .ply gaussian, .spz subset), depth sorting, covariance
// math, budget governor, and a THREE.js instanced-quad splat renderer with
// screen-space covariance projection. Pure parts run under Node for tests.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.WorldSplats = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SH_C0 = 0.28209479177387814;
  const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
  const sigmoid = v => 1 / (1 + Math.exp(-v));

  function makeCloud(count) {
    return {
      count,
      positions: new Float32Array(count * 3),
      scales: new Float32Array(count * 3),
      rotations: new Float32Array(count * 4), // xyzw, normalized
      colors: new Float32Array(count * 4),    // rgba 0..1
    };
  }

  // ---- .splat: 32-byte records: pos 3f32, scale 3f32, rgba 4u8, rot 4u8 ----
  function parseSplatBuffer(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (u8.byteLength % 32 !== 0) throw new Error('splat: length not multiple of 32');
    const count = u8.byteLength / 32;
    const cloud = makeCloud(count);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    for (let i = 0; i < count; i++) {
      const o = i * 32;
      cloud.positions.set([dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)], i * 3);
      cloud.scales.set([dv.getFloat32(o + 12, true), dv.getFloat32(o + 16, true), dv.getFloat32(o + 20, true)], i * 3);
      for (let c = 0; c < 4; c++) cloud.colors[i * 4 + c] = u8[o + 24 + c] / 255;
      let x = (u8[o + 28] - 128) / 128, y = (u8[o + 29] - 128) / 128, z = (u8[o + 30] - 128) / 128, w = (u8[o + 31] - 128) / 128;
      const n = Math.hypot(x, y, z, w) || 1;
      cloud.rotations.set([x / n, y / n, z / n, w / n], i * 4);
    }
    return cloud;
  }

  // ---- .ply gaussian splats (ascii + binary_little_endian) ----
  const PLY_TYPES = { char: [1, 'getInt8'], uchar: [1, 'getUint8'], short: [2, 'getInt16'], ushort: [2, 'getUint16'], int: [4, 'getInt32'], uint: [4, 'getUint32'], float: [4, 'getFloat32'], double: [8, 'getFloat64'] };
  function parsePlyBuffer(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const headText = new TextDecoder().decode(u8.subarray(0, Math.min(u8.length, 65536)));
    const endIdx = headText.indexOf('end_header');
    if (endIdx < 0) throw new Error('ply: missing end_header');
    const headerEnd = endIdx + 'end_header'.length + (headText[endIdx + 10] === '\r' ? 2 : 1);
    const lines = headText.slice(0, endIdx).split(/\r?\n/);
    let format = 'ascii', count = 0; const props = [];
    for (const ln of lines) {
      const p = ln.trim().split(/\s+/);
      if (p[0] === 'format') format = p[1];
      else if (p[0] === 'element' && p[1] === 'vertex') count = parseInt(p[2], 10);
      else if (p[0] === 'property' && p[1] !== 'list') props.push({ type: p[1], name: p[2] });
    }
    if (!count) throw new Error('ply: no vertex element');
    const cloud = makeCloud(count);
    const idx = {}; props.forEach((p, i) => idx[p.name] = i);
    const get = (row, name, dflt) => idx[name] === undefined ? dflt : row[idx[name]];
    const fill = (i, row) => {
      cloud.positions.set([get(row, 'x', 0), get(row, 'y', 0), get(row, 'z', 0)], i * 3);
      cloud.scales.set([Math.exp(get(row, 'scale_0', -4)), Math.exp(get(row, 'scale_1', -4)), Math.exp(get(row, 'scale_2', -4))], i * 3);
      let qw = get(row, 'rot_0', 1), qx = get(row, 'rot_1', 0), qy = get(row, 'rot_2', 0), qz = get(row, 'rot_3', 0);
      const n = Math.hypot(qx, qy, qz, qw) || 1;
      cloud.rotations.set([qx / n, qy / n, qz / n, qw / n], i * 4);
      let r, g, b;
      if (idx.f_dc_0 !== undefined) { r = 0.5 + SH_C0 * get(row, 'f_dc_0', 0); g = 0.5 + SH_C0 * get(row, 'f_dc_1', 0); b = 0.5 + SH_C0 * get(row, 'f_dc_2', 0); }
      else { r = get(row, 'red', 255) / 255; g = get(row, 'green', 255) / 255; b = get(row, 'blue', 255) / 255; }
      const a = idx.opacity !== undefined ? sigmoid(get(row, 'opacity', 0)) : 1;
      cloud.colors.set([clamp01(r), clamp01(g), clamp01(b), clamp01(a)], i * 4);
    };
    if (format === 'ascii') {
      const body = new TextDecoder().decode(u8.subarray(headerEnd)).trim().split(/\r?\n/);
      for (let i = 0; i < count; i++) fill(i, body[i].trim().split(/\s+/).map(Number));
    } else if (format === 'binary_little_endian') {
      const stride = props.reduce((s, p) => s + PLY_TYPES[p.type][0], 0);
      const dv = new DataView(u8.buffer, u8.byteOffset + headerEnd, count * stride);
      const offs = []; let off = 0; for (const p of props) { offs.push(off); off += PLY_TYPES[p.type][0]; }
      for (let i = 0; i < count; i++) {
        const row = props.map((p, j) => dv[PLY_TYPES[p.type][1]](i * stride + offs[j], true));
        fill(i, row);
      }
    } else throw new Error('ply: unsupported format ' + format);
    return cloud;
  }

  // ---- .spz subset: header + 24-bit positions + alpha + colors + scales.
  // Rotations use the 3-byte xyz packing with w reconstructed (best-effort,
  // flagged on the cloud). Caller supplies inflate (gzip) for the payload.
  async function parseSpzBuffer(buf, inflate) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const raw = inflate ? await inflate(u8) : u8;
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const magic = dv.getUint32(0, true);
    if (magic !== 0x5053474e) throw new Error('spz: bad magic');
    const version = dv.getUint32(4, true);
    const count = dv.getUint32(8, true);
    const fractionalBits = raw[13];
    const cloud = makeCloud(count);
    cloud.spzVersion = version; cloud.rotationApproximate = true;
    let o = 16;
    const scale = 1 / (1 << fractionalBits);
    for (let i = 0; i < count; i++) {
      for (let a = 0; a < 3; a++) {
        const v = raw[o] | (raw[o + 1] << 8) | (raw[o + 2] << 16); o += 3;
        cloud.positions[i * 3 + a] = (v & 0x800000 ? v - 0x1000000 : v) * scale;
      }
    }
    for (let i = 0; i < count; i++) cloud.colors[i * 4 + 3] = raw[o++] / 255;
    for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) cloud.colors[i * 4 + c] = clamp01(raw[o++] / 255);
    for (let i = 0; i < count; i++) for (let a = 0; a < 3; a++) cloud.scales[i * 3 + a] = Math.exp(raw[o++] / 16 - 10);
    for (let i = 0; i < count; i++) {
      const x = (raw[o++] - 128) / 128, y = (raw[o++] - 128) / 128, z = (raw[o++] - 128) / 128;
      const w = Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z));
      const n = Math.hypot(x, y, z, w) || 1;
      cloud.rotations.set([x / n, y / n, z / n, w / n], i * 4);
    }
    return cloud;
  }

  // ---- depth sort: two-pass 16-bit radix over float depth bits (back-to-front) ----
  function sortIndicesByDepth(positions, view) {
    const n = positions.length / 3;
    const depth = new Float32Array(n);
    const m2 = view[2], m6 = view[6], m10 = view[10], m14 = view[14];
    for (let i = 0; i < n; i++) depth[i] = -(m2 * positions[i * 3] + m6 * positions[i * 3 + 1] + m10 * positions[i * 3 + 2] + m14);
    const bits = new Uint32Array(depth.buffer);
    const keys = new Uint32Array(n);
    for (let i = 0; i < n; i++) { const b = bits[i]; keys[i] = (b & 0x80000000) ? ~b : (b | 0x80000000); }
    let src = new Uint32Array(n), dst = new Uint32Array(n);
    for (let i = 0; i < n; i++) src[i] = i;
    for (let pass = 0; pass < 2; pass++) {
      const shift = pass * 16, buckets = new Uint32Array(65536);
      for (let i = 0; i < n; i++) buckets[(keys[src[i]] >>> shift) & 0xffff]++;
      let sum = 0; for (let b = 0; b < 65536; b++) { const t = buckets[b]; buckets[b] = sum; sum += t; }
      for (let i = 0; i < n; i++) { const id = src[i]; dst[buckets[(keys[id] >>> shift) & 0xffff]++] = id; }
      const tmp = src; src = dst; dst = tmp;
    }
    // keys ascend with depth; we need farthest first
    const out = new Uint32Array(n);
    for (let i = 0; i < n; i++) out[i] = src[n - 1 - i];
    return out;
  }

  // ---- covariance: R * S^2 * R^T from quat (xyzw) + scale ----
  function covariance3(scale, quat) {
    const [x, y, z, w] = quat;
    const R = [
      1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
      2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
      2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
    const s2 = [scale[0] * scale[0], scale[1] * scale[1], scale[2] * scale[2]];
    const cov = new Float64Array(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      let v = 0; for (let k = 0; k < 3; k++) v += R[r * 3 + k] * s2[k] * R[c * 3 + k];
      cov[r * 3 + c] = v;
    }
    return cov;
  }
  // Project 3D covariance to screen space (EWA): returns {a,b,c} of 2x2 cov.
  function projectCovariance2D(cov, viewPos, focal) {
    const [x, y, z] = viewPos;
    const iz = 1 / Math.max(1e-6, -z);
    const J = [focal * iz, 0, -focal * x * iz * iz, 0, focal * iz, -focal * y * iz * iz];
    const a = J[0] * J[0] * cov[0] + 2 * J[0] * J[2] * cov[2] + J[2] * J[2] * cov[8] + 0.3;
    const b = J[0] * J[4] * cov[1] + J[0] * J[5] * cov[2] + J[2] * J[4] * cov[7] + J[2] * J[5] * cov[8];
    const c = J[4] * J[4] * cov[4] + 2 * J[4] * J[5] * cov[7] + J[5] * J[5] * cov[8] + 0.3;
    return { a, b, c };
  }

  // ---- budget governor: cap splats per device tier with stride sampling ----
  const TIERS = { phone: 220000, tablet: 450000, desktop: 1200000, ultra: 3000000 };
  function budgetPlan(count, tier) {
    const cap = TIERS[tier] || TIERS.desktop;
    if (count <= cap) return { cap, draw: count, stride: 1 };
    const stride = Math.ceil(count / cap);
    return { cap, draw: Math.ceil(count / stride), stride };
  }

  // ---- editable cloud wrapper ----
  function editableCloud(cloud) {
    return {
      cloud,
      setColor(i, r, g, b, a) { cloud.colors.set([clamp01(r), clamp01(g), clamp01(b), a === undefined ? cloud.colors[i * 4 + 3] : clamp01(a)], i * 4); },
      translate(dx, dy, dz) { for (let i = 0; i < cloud.count; i++) { cloud.positions[i * 3] += dx; cloud.positions[i * 3 + 1] += dy; cloud.positions[i * 3 + 2] += dz; } },
      stats() {
        let alphaSum = 0; for (let i = 0; i < cloud.count; i++) alphaSum += cloud.colors[i * 4 + 3];
        return { count: cloud.count, meanAlpha: cloud.count ? alphaSum / cloud.count : 0 };
      },
    };
  }

  // ---- THREE renderer: instanced quads, covariance projected in shader ----
  const VERT = `
    attribute vec3 iPos; attribute vec3 iScale; attribute vec4 iRot; attribute vec4 iColor;
    uniform vec2 uViewport; uniform float uFocal;
    varying vec4 vColor; varying vec2 vQuad;
    mat3 quatMat(vec4 q){ float x=q.x,y=q.y,z=q.z,w=q.w;
      return mat3(1.-2.*(y*y+z*z),2.*(x*y+z*w),2.*(x*z-y*w), 2.*(x*y-z*w),1.-2.*(x*x+z*z),2.*(y*z+x*w), 2.*(x*z+y*w),2.*(y*z-x*w),1.-2.*(x*x+y*y)); }
    void main(){
      vec4 mv = modelViewMatrix * vec4(iPos,1.0);
      mat3 R = quatMat(iRot);
      mat3 S = mat3(iScale.x*iScale.x,0.,0., 0.,iScale.y*iScale.y,0., 0.,0.,iScale.z*iScale.z);
      mat3 cov3 = R * S * transpose(R);
      mat3 W = mat3(modelViewMatrix);
      mat3 covV = W * cov3 * transpose(W);
      float iz = 1.0 / max(0.1, -mv.z);
      mat3 J = mat3(uFocal*iz,0.,0., 0.,uFocal*iz,0., -uFocal*mv.x*iz*iz,-uFocal*mv.y*iz*iz,0.);
      mat3 cov2 = J * covV * transpose(J);
      float a = cov2[0][0] + 0.3, b = cov2[0][1], c = cov2[1][1] + 0.3;
      float det = max(a*c - b*b, 1e-6);
      float mid = 0.5*(a+c); float disc = sqrt(max(mid*mid - det, 0.0));
      float l1 = mid + disc, l2 = max(mid - disc, 0.1);
      vec2 e1 = normalize(vec2(b, l1 - a) + vec2(1e-6, 0.0));
      if (abs(b) < 1e-6) e1 = vec2(1.0, 0.0);
      vec2 e2 = vec2(-e1.y, e1.x);
      float r1 = 3.0 * sqrt(l1), r2 = 3.0 * sqrt(l2);
      vec2 corner = position.xy;
      vec2 px = corner.x * r1 * e1 + corner.y * r2 * e2;
      vec4 clip = projectionMatrix * mv;
      clip.xy += px / uViewport * 2.0 * clip.w;
      vQuad = corner * 3.0;
      vColor = iColor;
      gl_Position = clip;
    }`;
  const FRAG = `
    varying vec4 vColor; varying vec2 vQuad;
    void main(){
      float d2 = dot(vQuad, vQuad);
      if (d2 > 9.0) discard;
      // Two-lobe falloff: a hot core inside a soft halo, so splats read as
      // lit volume with detail instead of flat soft discs.
      float core = exp(-1.35 * d2);
      float halo = exp(-0.32 * d2);
      float alpha = vColor.a * (0.8 * core + 0.38 * halo);
      if (alpha < 0.004) discard;
      vec3 rgb = vColor.rgb * (1.0 + 0.45 * core);
      gl_FragColor = vec4(min(rgb, vec3(1.6)), alpha);
    }`;

  function buildSplatMesh(THREE, cloud, opts) {
    opts = opts || {};
    const plan = budgetPlan(cloud.count, opts.tier || 'desktop');
    const draw = plan.draw;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const attrs = {
      iPos: new THREE.InstancedBufferAttribute(new Float32Array(draw * 3), 3),
      iScale: new THREE.InstancedBufferAttribute(new Float32Array(draw * 3), 3),
      iRot: new THREE.InstancedBufferAttribute(new Float32Array(draw * 4), 4),
      iColor: new THREE.InstancedBufferAttribute(new Float32Array(draw * 4), 4),
    };
    for (const k in attrs) { attrs[k].setUsage(THREE.DynamicDrawUsage); geo.setAttribute(k, attrs[k]); }
    geo.instanceCount = draw;
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      uniforms: { uViewport: { value: new THREE.Vector2(1, 1) }, uFocal: { value: 600 } },
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = opts.renderOrder || 10;
    const sampled = [];
    for (let i = 0; i < cloud.count; i += plan.stride) sampled.push(i);
    let lastSortMs = 0;
    function writeOrder(order) {
      for (let d = 0; d < draw; d++) {
        const i = sampled[order[d]];
        attrs.iPos.array.set(cloud.positions.subarray(i * 3, i * 3 + 3), d * 3);
        attrs.iScale.array.set(cloud.scales.subarray(i * 3, i * 3 + 3), d * 3);
        attrs.iRot.array.set(cloud.rotations.subarray(i * 4, i * 4 + 4), d * 4);
        attrs.iColor.array.set(cloud.colors.subarray(i * 4, i * 4 + 4), d * 4);
      }
      for (const k in attrs) attrs[k].needsUpdate = true;
    }
    function updateSort(camera, rendererSize) {
      const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const sub = new Float32Array(draw * 3);
      for (let d = 0; d < draw; d++) sub.set(cloud.positions.subarray(sampled[d] * 3, sampled[d] * 3 + 3), d * 3);
      const order = sortIndicesByDepth(sub, camera.matrixWorldInverse.elements);
      writeOrder(order);
      if (rendererSize) {
        mat.uniforms.uViewport.value.set(rendererSize.x, rendererSize.y);
        mat.uniforms.uFocal.value = rendererSize.y * 0.5 * camera.projectionMatrix.elements[5];
      }
      lastSortMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      return lastSortMs;
    }
    writeOrder(sortIndicesByDepth(cloud.positions.subarray(0, draw * 3), [0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
    return { mesh, cloud, plan, updateSort, stats: () => ({ draw, total: cloud.count, lastSortMs }) };
  }

  return { SH_C0, makeCloud, parseSplatBuffer, parsePlyBuffer, parseSpzBuffer, sortIndicesByDepth, covariance3, projectCovariance2D, budgetPlan, TIERS, editableCloud, buildSplatMesh };
});
