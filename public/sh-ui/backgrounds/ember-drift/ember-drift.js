/* ember-drift — rising ember field over a deep hearth glow (GPU, WebGL).
   Drop-in: <div data-shui-bg="ember-drift"></div> and include this script,
   or call SHUIBackgrounds.emberDrift(canvasOrHost). Gold embers drift upward
   through a slow flame-noise body, over an emerald under-glow. Respects
   reduced motion (single still frame) and pauses while off-screen. */
(function () {
  'use strict';

  var VERT = [
    'attribute vec2 p;',
    'void main(){ gl_Position = vec4(p, 0.0, 1.0); }'
  ].join('\n');

  var FRAG = [
    'precision highp float;',
    'uniform vec2 uRes;',
    'uniform float uTime;',
    'uniform vec2 uMouse;',
    '',
    'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'float noise(vec2 p){',
    '  vec2 i = floor(p), f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),',
    '             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);',
    '}',
    'float fbm(vec2 p){',
    '  float v = 0.0, a = 0.5;',
    '  for (int i = 0; i < 5; i++){ v += a * noise(p); p = p * 2.07 + vec2(11.3, 5.7); a *= 0.55; }',
    '  return v;',
    '}',
    '',
    'void main(){',
    '  vec2 uv = gl_FragCoord.xy / uRes;',
    '  vec2 p = uv; p.x *= uRes.x / uRes.y;',
    '  float t = uTime;',
    '',
    '  vec3 col = mix(vec3(0.006, 0.016, 0.012), vec3(0.002, 0.006, 0.005), uv.y);',
    '',
    '  float hearth = exp(-uv.y * 3.4);',
    '  col += vec3(0.00, 0.55, 0.38) * hearth * 0.20;',
    '  col += vec3(1.00, 0.62, 0.20) * hearth * 0.10;',
    '',
    '  vec2 fp = vec2(p.x * 2.6 + (uMouse.x - 0.5) * 0.3, p.y * 1.9 - t * 0.16);',
    '  float flame = fbm(fp + fbm(fp * 1.4 - vec2(0.0, t * 0.10)) * 1.2);',
    '  float body = smoothstep(0.48, 0.85, flame) * exp(-uv.y * 2.1) * 0.5;',
    '  col += vec3(1.00, 0.55, 0.16) * body * 0.55;',
    '  col += vec3(1.00, 0.82, 0.42) * body * body * 0.9;',
    '',
    '  for (int i = 0; i < 2; i++){',
    '    float fi = float(i);',
    '    float scale = 26.0 + fi * 17.0;',
    '    vec2 g = p * scale;',
    '    g.y += t * (1.4 + fi * 0.9);',
    '    g.x += sin(t * 0.7 + hash(floor(g)) * 6.28) * 0.35;',
    '    vec2 id = floor(g);',
    '    vec2 cell = fract(g) - 0.5;',
    '    float on = step(0.93 - fi * 0.02, hash(id + fi * 41.7));',
    '    float tw = 0.55 + 0.45 * sin(t * (2.0 + hash(id) * 3.0) + hash(id) * 40.0);',
    '    float spark = smoothstep(0.16, 0.0, length(cell)) * on * tw;',
    '    col += vec3(1.00, 0.72, 0.30) * spark * (0.75 - fi * 0.25);',
    '  }',
    '',
    '  float vig = smoothstep(1.3, 0.4, length(uv - 0.5) * 1.4);',
    '  col *= mix(0.66, 1.0, vig);',
    '  col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) * 0.024;',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  function compile(gl, type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s) || 'shader compile failed');
    }
    return s;
  }

  function mount(host) {
    var canvas = host.tagName === 'CANVAS' ? host : document.createElement('canvas');
    if (canvas !== host) {
      canvas.className = 'shui-bg-canvas';
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
      if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
      host.insertBefore(canvas, host.firstChild);
    }
    var gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false });
    if (!gl) return null;

    var prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    gl.useProgram(prog);

    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    var uRes = gl.getUniformLocation(prog, 'uRes');
    var uTime = gl.getUniformLocation(prog, 'uTime');
    var uMouse = gl.getUniformLocation(prog, 'uMouse');

    var mouse = { x: 0.5, y: 0.5 };
    var running = true, visible = true, raf = 0, start = performance.now();
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      var w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      var h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w; canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
    }
    function frame(now) {
      resize();
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, (now - start) / 1000);
      gl.uniform2f(uMouse, mouse.x, mouse.y);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (running && visible && !reduced) raf = requestAnimationFrame(frame);
    }
    function onMove(e) {
      var r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      mouse.x = (e.clientX - r.left) / r.width;
      mouse.y = 1 - (e.clientY - r.top) / r.height;
    }

    window.addEventListener('resize', resize);
    canvas.addEventListener('pointermove', onMove);
    var io = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(function (entries) {
        visible = entries[0].isIntersecting;
        if (visible && running && !reduced) { cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); }
      }, { threshold: 0.02 });
      io.observe(canvas);
    }
    raf = requestAnimationFrame(frame);

    return {
      stop: function () {
        running = false;
        cancelAnimationFrame(raf);
        window.removeEventListener('resize', resize);
        canvas.removeEventListener('pointermove', onMove);
        if (io) io.disconnect();
      }
    };
  }

  var api = { mount: mount };
  window.SHUIBackgrounds = window.SHUIBackgrounds || {};
  window.SHUIBackgrounds.emberDrift = api;

  function auto() {
    var nodes = document.querySelectorAll('[data-shui-bg="ember-drift"]');
    for (var i = 0; i < nodes.length; i++) mount(nodes[i]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto);
  else auto();
})();
