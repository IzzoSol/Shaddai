/* gradient-mesh — flowing multi-blob gradient field (GPU, WebGL).
   Drop-in: <div data-shui-bg="gradient-mesh"></div> and include this script,
   or call SHUIBackgrounds.gradientMesh(canvasOrHost). Palette: deep green-black
   base, emerald + teal blobs, one gold bloom. Respects reduced motion (renders
   a single still frame) and pauses while off-screen. */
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
    'float blob(vec2 uv, vec2 c, float r){',
    '  float d = length(uv - c);',
    '  return exp(-d * d / (r * r));',
    '}',
    'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    '',
    'void main(){',
    '  vec2 uv = gl_FragCoord.xy / uRes;',
    '  vec2 a = uv; a.x *= uRes.x / uRes.y;',
    '  float t = uTime * 0.07;',
    '',
    '  vec3 base = vec3(0.012, 0.027, 0.020);',
    '  vec3 emerald = vec3(0.00, 0.90, 0.63);',
    '  vec3 teal = vec3(0.02, 0.42, 0.34);',
    '  vec3 deep = vec3(0.01, 0.20, 0.22);',
    '  vec3 gold = vec3(1.00, 0.78, 0.34);',
    '',
    '  vec2 c1 = vec2(0.28 + 0.16 * sin(t * 1.3), 0.34 + 0.14 * cos(t * 1.1)); c1.x *= uRes.x / uRes.y;',
    '  vec2 c2 = vec2(0.74 + 0.13 * cos(t * 0.9), 0.62 + 0.17 * sin(t * 1.4)); c2.x *= uRes.x / uRes.y;',
    '  vec2 c3 = vec2(0.52 + 0.20 * sin(t * 0.6 + 2.1), 0.80 + 0.10 * cos(t * 0.8)); c3.x *= uRes.x / uRes.y;',
    '  vec2 c4 = vec2(0.86 + 0.08 * sin(t * 0.5 + 4.0), 0.16 + 0.09 * cos(t * 0.7 + 1.0)); c4.x *= uRes.x / uRes.y;',
    '  vec2 cm = uMouse; cm.x *= uRes.x / uRes.y;',
    '',
    '  vec3 col = base;',
    '  col += teal * blob(a, c1, 0.55) * 0.55;',
    '  col += emerald * blob(a, c2, 0.48) * 0.42;',
    '  col += deep * blob(a, c3, 0.62) * 0.60;',
    '  col += gold * blob(a, c4, 0.30) * 0.30;',
    '  col += emerald * blob(a, cm, 0.34) * 0.16;',
    '',
    '  float vig = smoothstep(1.25, 0.35, length(uv - 0.5) * 1.4);',
    '  col *= mix(0.72, 1.0, vig);',
    '  col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) * 0.028;',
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
  window.SHUIBackgrounds.gradientMesh = api;

  function auto() {
    var nodes = document.querySelectorAll('[data-shui-bg="gradient-mesh"]');
    for (var i = 0; i < nodes.length; i++) mount(nodes[i]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto);
  else auto();
})();
