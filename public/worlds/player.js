/* Shaddai world player. Runs ONLY inside a sandboxed iframe (CSP sandbox allow-scripts, no same-origin).
   Input: a world spec (plain data) sent by the host page via postMessage. Nothing from the spec is ever
   evaluated, inserted as HTML or used as a URL: colours are regex-checked, numbers clamped, text via textContent. */
(function () {
  'use strict';
  var parentWin = window.parent;
  var msg = document.getElementById('msg');
  function say(t) { msg.textContent = t; msg.style.display = 'flex'; }
  var HEX = /^#[0-9a-fA-F]{6}$/;
  function col(c, d) { return typeof c === 'string' && HEX.test(c) ? c : d; }
  function num(v, lo, hi, d) { v = Number(v); return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; }
  function str(v, n) { return typeof v === 'string' ? v.slice(0, n) : ''; }

  var started = false;
  window.addEventListener('message', function (e) {
    if (e.source !== parentWin) return;                // only our host
    var d = e.data;
    if (!d || d.type !== 'sw-spec' || started || !d.spec || typeof d.spec !== 'object') return;
    started = true;
    start(d.spec).catch(function (err) { try { console.error('world player:', err && err.message); } catch (_) {} say('This world could not be shown.'); });
  });
  try { parentWin.postMessage({ type: 'sw-ready' }, '*'); } catch (_) {}

  async function start(spec) {
    var THREE = await import(new URL('/vendor/three/three.module.js', location.href).href);
    var sky = spec.sky || {}, ground = spec.ground || {}, water = spec.water || {}, music = spec.music || {};
    var skyTop = col(sky.top, '#6fb7ff'), skyBot = col(sky.bottom, '#dff3ff'), fogC = col(sky.fog, skyBot), sunC = col(sky.sun, '#fff4c2');
    document.getElementById('ttl').textContent = str(spec.title, 60);
    document.getElementById('tag').textContent = str(spec.tagline, 140);

    var renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    document.body.insertBefore(renderer.domElement, document.body.firstChild);
    var scene = new THREE.Scene();
    // sky: big gradient sphere
    var skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(skyTop) }, bot: { value: new THREE.Color(skyBot) } },
      vertexShader: 'varying float h;void main(){h=normalize(position).y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'uniform vec3 top;uniform vec3 bot;varying float h;void main(){gl_FragColor=vec4(mix(bot,top,clamp(h*1.4,0.,1.)),1.);}'
    });
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(300, 24, 12), skyMat));
    scene.fog = new THREE.Fog(fogC, 40, 150);
    var camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 400);
    scene.add(new THREE.HemisphereLight(skyTop, col(ground.color, '#4f9b4a'), 0.9));
    var sun = new THREE.DirectionalLight(sunC, 1.1); sun.position.set(30, 50, 20); scene.add(sun);

    var mat = {};
    function M(c, emissive) {
      var k = c + (emissive ? 'e' : '');
      if (!mat[k]) mat[k] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, metalness: 0.05, emissive: emissive ? c : 0x000000, emissiveIntensity: emissive ? 0.9 : 0, flatShading: true });
      return mat[k];
    }
    var gColor = col(ground.color, '#4f9b4a');
    var waterLevel = num(water.level, 0, 0.8, 0), waterColor = col(water.color, '#3a8fd1');
    var props = (Array.isArray(spec.props) ? spec.props : []).slice(0, 80);
    var obstacles = [];
    var isles = waterLevel >= 0.4;
    var spawn = { x: num(spec.spawn && spec.spawn.x, -40, 40, 0), z: num(spec.spawn && spec.spawn.z, -40, 40, 0) };

    var groundMesh;
    if (String(ground.kind) !== 'void' && !isles) {
      groundMesh = new THREE.Mesh(new THREE.CircleGeometry(90, 48), M(gColor));
      groundMesh.rotation.x = -Math.PI / 2; scene.add(groundMesh);
    }
    if (waterLevel > 0) {
      var wm = new THREE.MeshStandardMaterial({ color: waterColor, transparent: true, opacity: 0.8, roughness: 0.2, metalness: 0.1 });
      if (isles) {
        var w = new THREE.Mesh(new THREE.CircleGeometry(160, 48), wm); w.rotation.x = -Math.PI / 2; w.position.y = 0.05; scene.add(w);
        var disc = function (x, z, r) { var m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.08, 0.5, 20), M(gColor)); m.position.set(x, 0.1, z); scene.add(m); };
        disc(spawn.x, spawn.z, 7);
        props.forEach(function (p) { disc(num(p.x, -40, 40, 0), num(p.z, -40, 40, 0), 3 + num(p.s, 0.4, 4, 1) * 2.2); });
      } else {
        for (var i = 0; i < Math.ceil(waterLevel * 14); i++) {
          var a = (i * 2.399) % (Math.PI * 2), rr = 14 + ((i * 7) % 26);
          var px = Math.cos(a) * rr, pz = Math.sin(a) * rr;
          var pool = new THREE.Mesh(new THREE.CircleGeometry(4 + (i % 4) * 1.6, 20), wm);
          pool.rotation.x = -Math.PI / 2; pool.position.set(px, 0.04, pz); scene.add(pool);
        }
      }
    }

    function build(p) {
      var t = String(p.type), s = num(p.s, 0.4, 4, 1), c = col(p.color, '#8a7a6a'), g = new THREE.Group(), r = 0.8 * s;
      var C = THREE.CylinderGeometry, B = THREE.BoxGeometry, K = THREE.ConeGeometry;
      function add(geo, m, x, y, z) { var o = new THREE.Mesh(geo, m); o.position.set(x || 0, y || 0, z || 0); g.add(o); return o; }
      if (t === 'tree') { add(new C(0.25, 0.35, 2, 6), M('#6b4a2b'), 0, 1, 0); add(new K(1.5, 3.2, 7), M(c), 0, 3.2, 0); add(new K(1.1, 2.2, 7), M(c), 0, 4.4, 0); r = 0.6 * s; }
      else if (t === 'rock') { var rk = add(new THREE.DodecahedronGeometry(1, 0), M(c), 0, 0.6, 0); rk.scale.set(1.2, 0.8, 1); r = 1.1 * s; }
      else if (t === 'house') { add(new B(3, 2, 3), M(c), 0, 1, 0); var rf = add(new K(2.6, 1.6, 4), M('#7a3b2e'), 0, 2.8, 0); rf.rotation.y = Math.PI / 4; add(new B(0.6, 1.1, 0.1), M('#3a2a1a'), 0, 0.55, 1.52); r = 2.2 * s; }
      else if (t === 'tower') { add(new B(2.4, 9, 2.4), M('#2a2a44'), 0, 4.5, 0); for (var y = 1.5; y < 9; y += 2) add(new B(2.5, 0.35, 2.5), M(c, true), 0, y, 0); r = 1.9 * s; }
      else if (t === 'crystal') { var cr = add(new THREE.OctahedronGeometry(1, 0), M(c, true), 0, 1.4, 0); cr.scale.set(0.8, 1.8, 0.8); var c2 = add(new THREE.OctahedronGeometry(0.6, 0), M(c, true), 0.9, 0.7, 0.3); c2.scale.set(0.7, 1.4, 0.7); r = 1.2 * s; }
      else if (t === 'lamp') { add(new C(0.08, 0.1, 3.2, 6), M('#2a2a2a'), 0, 1.6, 0); add(new THREE.SphereGeometry(0.3, 10, 8), M(c, true), 0, 3.3, 0); r = 0.4 * s; }
      else if (t === 'crate') { add(new B(1.3, 1.3, 1.3), M(c), 0, 0.65, 0); r = 1 * s; }
      else if (t === 'arch') { add(new B(0.7, 4, 0.7), M(c), -1.6, 2, 0); add(new B(0.7, 4, 0.7), M(c), 1.6, 2, 0); add(new B(4, 0.7, 0.8), M(c), 0, 4.2, 0); r = 0.9 * s; }
      else if (t === 'pillar') { add(new C(0.55, 0.65, 5, 10), M(c), 0, 2.5, 0); add(new B(1.5, 0.4, 1.5), M(c), 0, 5.1, 0); r = 0.8 * s; }
      else if (t === 'campfire') { add(new K(0.5, 1.2, 7), M('#ff8a2a', true), 0, 0.6, 0); add(new C(0.8, 0.9, 0.2, 8), M('#4a4a4a'), 0, 0.1, 0); r = 0.9 * s; }
      else if (t === 'tent') { var tn = add(new K(1.8, 2.2, 4), M(c), 0, 1.1, 0); tn.rotation.y = Math.PI / 4; r = 1.6 * s; }
      else if (t === 'boat') { add(new B(3, 0.5, 1.2), M('#8a5a2b'), 0, 0.25, 0); add(new C(0.06, 0.06, 2.6, 5), M('#6b4a2b'), 0, 1.6, 0); add(new B(0.05, 1.6, 1.1), M(c), 0, 1.7, 0.1); r = 1.6 * s; }
      else { add(new B(1, 1, 1), M(c), 0, 0.5, 0); }
      g.scale.setScalar(s * 0.75);
      g.position.set(num(p.x, -40, 40, 0), 0.1, num(p.z, -40, 40, 0));
      g.rotation.y = num(p.r, 0, 360, 0) * Math.PI / 180;
      scene.add(g);
      obstacles.push({ x: g.position.x, z: g.position.z, r: r });
    }
    props.forEach(function (p) { if (p && typeof p === 'object') build(p); });

    // NPCs
    var npcs = [];
    (Array.isArray(spec.npcs) ? spec.npcs : []).slice(0, 6).forEach(function (n) {
      if (!n || typeof n !== 'object') return;
      var g = new THREE.Group();
      var body = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, 1.4, 10), M(col(n.color, '#e8c45c'))); body.position.y = 0.8; g.add(body);
      var head = new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 10), M('#f1d3b0')); head.position.y = 1.8; g.add(head);
      g.position.set(num(n.x, -40, 40, 0), 0.1, num(n.z, -40, 40, 0)); scene.add(g);
      npcs.push({ g: g, name: str(n.name, 24) || 'Wanderer', line: str(n.line, 140) });
    });

    // player
    var me = new THREE.Group();
    var mb = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 1.3, 10), M('#00e5a0')); mb.position.y = 0.75; me.add(mb);
    var mh = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 10), M('#f1d3b0')); mh.position.y = 1.65; me.add(mh);
    me.position.set(spawn.x, 0.1, spawn.z); scene.add(me);
    var yaw = 0, pitch = 0.4, dist = 9;

    // input
    var keys = {};
    window.addEventListener('keydown', function (e) { keys[e.key.toLowerCase()] = true; });
    window.addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });
    var drag = null, joy = { x: 0, y: 0 };
    renderer.domElement.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, y: e.clientY }; });
    window.addEventListener('pointerup', function () { drag = null; });
    window.addEventListener('pointermove', function (e) {
      if (!drag) return;
      yaw -= (e.clientX - drag.x) * 0.006; pitch = Math.min(1.2, Math.max(0.1, pitch + (e.clientY - drag.y) * 0.004));
      drag = { x: e.clientX, y: e.clientY };
    });
    renderer.domElement.addEventListener('wheel', function (e) { dist = Math.min(14, Math.max(3, dist + e.deltaY * 0.01)); e.preventDefault(); }, { passive: false });
    var stick = document.getElementById('stick'), knob = stick.firstElementChild;
    if ('ontouchstart' in window) {
      stick.style.display = 'block';
      var sd = false;
      var mv = function (e) {
        var r = stick.getBoundingClientRect(), t = e.touches ? e.touches[0] : e;
        var dx = (t.clientX - (r.left + 48)) / 48, dy = (t.clientY - (r.top + 48)) / 48, m = Math.hypot(dx, dy) || 1, k = Math.min(1, m);
        joy.x = dx / m * k; joy.y = dy / m * k; knob.style.transform = 'translate(' + joy.x * 30 + 'px,' + joy.y * 30 + 'px)';
      };
      stick.addEventListener('touchstart', function (e) { sd = true; mv(e); e.preventDefault(); }, { passive: false });
      stick.addEventListener('touchmove', function (e) { if (sd) mv(e); e.preventDefault(); }, { passive: false });
      stick.addEventListener('touchend', function () { sd = false; joy.x = joy.y = 0; knob.style.transform = ''; });
    }

    // music (WebAudio, generated; started by a click)
    var actx = null, mTimer = null, musBtn = document.getElementById('mus');
    var SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], pentatonic: [0, 2, 4, 7, 9] };
    var MOODS = { calm: { w: 'sine', o: 0, v: 0.06 }, epic: { w: 'sawtooth', o: -12, v: 0.035 }, mystic: { w: 'triangle', o: 0, v: 0.06 }, upbeat: { w: 'square', o: 0, v: 0.03 }, dark: { w: 'triangle', o: -12, v: 0.07 } };
    function toggleMusic() {
      if (mTimer) { clearInterval(mTimer); mTimer = null; musBtn.textContent = '♪ Music off'; return; }
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      actx = actx || new AC(); if (actx.resume) actx.resume();
      var sc = SCALES[music.scale] || SCALES.pentatonic, md = MOODS[music.mood] || MOODS.calm, bpm = num(music.bpm, 50, 160, 80), step = 0, root = 57 + md.o;
      mTimer = setInterval(function () {
        var deg = sc[(step * 3 + (step >> 2)) % sc.length], f = 440 * Math.pow(2, (root + deg + (step % 8 === 0 ? -12 : 0) - 69) / 12);
        var o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
        o.type = md.w; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(md.v, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + 60 / bpm * 1.6);
        o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + 60 / bpm * 1.7); step++;
      }, 60000 / bpm / 1);
      musBtn.textContent = '♪ Music on';
    }
    musBtn.addEventListener('click', toggleMusic);

    var sayBox = document.getElementById('say'), sayN = document.getElementById('sayn'), sayT = document.getElementById('sayt');
    function resize() { renderer.setSize(window.innerWidth, window.innerHeight); camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); }
    window.addEventListener('resize', resize);

    msg.style.display = 'none';
    var last = performance.now();
    function frame(now) {
      var dt = Math.min(0.05, (now - last) / 1000); last = now;
      var f = (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0) - joy.y;
      var s2 = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0) + joy.x;
      if (keys.q) yaw += dt * 1.8; if (keys.e) yaw -= dt * 1.8;
      var len = Math.hypot(f, s2);
      if (len > 0.05) {
        var sp = 7 * dt / Math.max(1, len), dx = (-Math.sin(yaw) * f + Math.cos(yaw) * s2) * sp, dz = (-Math.cos(yaw) * f - Math.sin(yaw) * s2) * sp;
        var nx = Math.max(-40, Math.min(40, me.position.x + dx)), nz = Math.max(-40, Math.min(40, me.position.z + dz)), ok = true;
        for (var i = 0; i < obstacles.length; i++) { var o = obstacles[i]; if (Math.hypot(nx - o.x, nz - o.z) < o.r + 0.5) { ok = false; break; } }
        if (ok) { me.position.x = nx; me.position.z = nz; }
        me.rotation.y = Math.atan2(dx, dz);
      }
      camera.position.set(me.position.x + Math.sin(yaw) * Math.cos(pitch) * dist, me.position.y + 1.4 + Math.sin(pitch) * dist, me.position.z + Math.cos(yaw) * Math.cos(pitch) * dist);
      camera.lookAt(me.position.x, me.position.y + 1.3, me.position.z);
      var near = null;
      for (var j = 0; j < npcs.length; j++) if (Math.hypot(npcs[j].g.position.x - me.position.x, npcs[j].g.position.z - me.position.z) < 5) { near = npcs[j]; break; }
      if (near) { sayN.textContent = near.name; sayT.textContent = near.line; sayBox.style.display = 'block'; } else sayBox.style.display = 'none';
      renderer.render(scene, camera);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    try { parentWin.postMessage({ type: 'sw-running' }, '*'); } catch (_) {}
  }
})();
