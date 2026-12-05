/* liquid-metal — slow domain-warped metallic flow (GPU, WebGL).
   Drop-in: <div data-shui-bg="liquid-metal"></div> and include this script,
   or call SHUIBackgrounds.liquidMetal(canvasOrHost). Dark chrome field with
   emerald body tones and gold specular streaks; the pointer drags the light.
   Respects reduced motion (single still frame) and pauses while off-screen. */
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
    '  for (int i = 0; i < 5; i++){ v += a * noise(p); p = p * 2.11 + vec2(13.7, 7.9); a *= 0.55; }',
    '  return v;',
    '}',
    '',
    'vec3 metal(float x, float light){',
    '  vec3 c1 = vec3(0.012, 0.030, 0.024);',
    '  vec3 c2 = vec3(0.02, 0.30, 0.24);',
    '  vec3 c3 = vec3(0.00, 0.90, 0.63);',
    '  vec3 c4 = vec3(1.00, 0.80, 0.36);',
    '  vec3 c5 = vec3(0.92, 1.00, 0.96);',
    '  vec3 col = mix(c1, c2, smoothstep(0.05, 0.45, x));',
    '  col = mix(col, c3, smoothstep(0.45, 0.68, x));',
    '  col = mix(col, c4, smoothstep(0.68, 0.86, x));',
    '  col = mix(col, c5, smoothstep(0.90, 0.99, x));',
    '  return col * (0.55 + 0.65 * light);',
    '}',
    '',
    'void main(){',
    '  vec2 uv = gl_FragCoord.xy / uRes;',
    '  vec2 p = uv; p.x *= uRes.x / uRes.y;',
    '  float t = uTime * 0.06;',
    '',
    '  vec2 q = vec2(fbm(p * 1.7 + vec2(0.0, t * 0.7)), fbm(p * 1.7 + vec2(5.2, 1.3) - t * 0.5));',
    '  vec2 r = vec2(fbm(p * 1.7 + 2.4 * q + vec2(1.7, 9.2) + t * 0.4),',
    '                fbm(p * 1.7 + 2.4 * q + vec2(8.3, 2.8) - t * 0.3));',
    '  float f = fbm(p * 1.7 + 2.8 * r);',
    '',
    '  float light = clamp(0.35 + 1.1 * (r.x - 0.5) + (uMouse.x - 0.5) * 0.7 + (uMouse.y - 0.5) * 0.4, 0.0, 1.4);',
    '  float bands = 0.5 + 0.5 * sin((f * 9.0 + r.y * 3.5 + t * 1.4) * 3.14159);',
    '  float x = clamp(f * 0.75 + bands * 0.30, 0.0, 1.0);',
    '',
    '  vec3 col = metal(x, light);',
    '  float vig = smoothstep(1.3, 0.4, length(uv - 0.5) * 1.4);',
    '  col *= mix(0.62, 1.0, vig);',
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
  window.SHUIBackgrounds.liquidMetal = api;

  function auto() {
    var nodes = document.querySelectorAll('[data-shui-bg="liquid-metal"]');
    for (var i = 0; i < nodes.length; i++) mount(nodes[i]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto);
  else auto();
})();
