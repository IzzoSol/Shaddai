/* world-forged-agents.js — FORGED AGENTS IN THE REALM (2026-12-06).
 *
 * Dashboard-first: agents are forged in the dashboard Forge; the realm only
 * reflects them. Each forged agent appears in-world with its glow body and
 * colour, a readable nameplate, and a calm idle/wander presence around its
 * home anchor on the centre plaza ring. Forged agents are friendly — their
 * targets() feed carries friendly:true, so enemy lock-on never acquires
 * them (world-lockon fails closed on friendly targets), while presence
 * readers still see them. No generation spend: bodies reuse WorldBotBodies.
 *
 *   WorldForgedAgents.create({ THREE, scene, heightAt, getAgents?, bodies? })
 *     → { group, update(dt), targets(), refresh(), stats(), dispose() }
 *   getAgents() returns dashboard forged-agent records (any of the shapes
 *   the Forge writes); the default reads window.S.forgedAgents /
 *   window._officeOperatives best-effort and never throws.
 */
(function (root) {
  'use strict';

  var MAX_AGENTS = 12;
  var HOME_R0 = 130, HOME_R1 = 250; // centre plaza ring, game units
  var WANDER_R = 26, SPEED = 7;     // game units / second, gentle presence pace
  var TURN_RATE = 3.2;              // rad/s — facing eases, never snaps
  var ALERT_R = 90;                 // game units — hostile this close reads as alert
  var KINDS = ['scrap', 'lanky', 'unicycle', 'analyst', 'casino'];
  // Forge body-slot / archetype → glow rig kind (mirrors world-bot-bodies maps)
  var BODY_KIND = { humanoid: 'scrap', android: 'analyst', cyborg: 'unicycle', 'sylvan-form': 'lanky' };
  var ARCHETYPE_KIND = { 'high-roller': 'casino' };

  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function hash(s) { var h = 0; s = String(s == null ? '' : s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }

  function parseColor(c, fallback) {
    if (fin(c)) return c & 0xffffff;
    if (typeof c === 'string') { var n = parseInt(c.replace('#', ''), 16); if (isFinite(n)) return n & 0xffffff; }
    return fallback;
  }

  /* Resolve the agent's in-world rig kind from its Forge body pick, in
     precedence order: operative slots (setBody map) → archetype override →
     a direct glow-kind name on kind/model/body → hash fallback. The pick
     the user made in the Forge is the pick that stands in the realm. */
  function resolveKind(a, slots, id) {
    var arch = typeof a.archetype === 'string' ? a.archetype.toLowerCase() : '';
    if (ARCHETYPE_KIND[arch]) return ARCHETYPE_KIND[arch];
    if (slots && BODY_KIND[slots.body]) return BODY_KIND[slots.body];
    var direct = [a.kind, a.model, a.body, a.look && a.look.model];
    for (var i = 0; i < direct.length; i++) {
      var k = typeof direct[i] === 'string' ? direct[i].toLowerCase() : '';
      if (KINDS.indexOf(k) >= 0) return k;
      if (BODY_KIND[k]) return BODY_KIND[k];
    }
    return KINDS[hash(id) % KINDS.length];
  }

  /* Normalize any dashboard forged-agent record shape into a presence record.
     Records without a usable name/id are dropped; the list is deduped + capped.
     Identity carried through: body pick (slots/archetype/kind), orb colours
     (look.orb c1/c2), bodyType (full/glow), buildHash. */
  function normalizeAgents(raw) {
    var out = [], seen = {};
    if (!Array.isArray(raw)) return out;
    for (var i = 0; i < raw.length && out.length < MAX_AGENTS; i++) {
      var a = raw[i]; if (!a || typeof a !== 'object') continue;
      var rawName = typeof a.name === 'string' ? a.name : (typeof a.codename === 'string' ? a.codename : '');
      var id = a.id != null ? String(a.id) : (rawName ? 'name:' + rawName : '');
      var name = rawName.trim() ? rawName.trim().slice(0, 28) : '';
      if (!id || !name || seen[id]) continue;
      seen[id] = 1;
      var pix = a.pixel && typeof a.pixel === 'object' ? a.pixel : {};
      var look = a.look && typeof a.look === 'object' ? a.look : {};
      var orb = look.orb && typeof look.orb === 'object' ? look.orb : {};
      var slots = a.slots && typeof a.slots === 'object' ? a.slots : null;
      var color = parseColor(orb.c1 != null ? orb.c1 : (a.color != null ? a.color : pix.color), 0x00e5a0);
      var bodyType = look.bodyType === 'full' || a.body === 'full-body' ? 'full' : 'glow';
      out.push({
        id: id, name: name,
        role: typeof a.role === 'string' && a.role.trim() ? a.role.slice(0, 32) : 'Forged agent',
        color: color,
        color2: parseColor(orb.c2 != null ? orb.c2 : color, color),
        kind: resolveKind(a, slots, id),
        bodyType: bodyType,
        slots: slots,
        archetype: typeof a.archetype === 'string' ? a.archetype : null,
        buildHash: a.buildHash != null ? String(a.buildHash) : null,
        scale: 0.94 + (hash(id + 's') % 13) / 100 // 0.94–1.06, per-agent stature
      });
    }
    return out;
  }

  function homeAnchor(i, n) {
    var a = (i / Math.max(1, n)) * Math.PI * 2 + 0.35;
    var r = HOME_R0 + (hash('home' + i) % 100) / 100 * (HOME_R1 - HOME_R0);
    return { x: Math.cos(a) * r, z: Math.sin(a) * r };
  }

  function defaultAgents() {
    try {
      if (root.S && Array.isArray(root.S.forgedAgents)) return root.S.forgedAgents;
      if (Array.isArray(root._officeOperatives)) return root._officeOperatives;
    } catch (e) { /* dashboard state is best-effort; empty realm presence is honest */ }
    return [];
  }

  /* Holo nameplate: high-resolution dark glass plate, agent-colour rim,
     name over a gold role line. Sized to the body (about 1.5 m wide) so it
     stays crisp and proportionate at close zoom instead of dominating it. */
  function nameSprite(THREE, rec) {
    if (typeof document === 'undefined' || !document.createElement) return null;
    try {
      var cv = document.createElement('canvas'); cv.width = 640; cv.height = 176;
      var g = cv.getContext('2d'); if (!g) return null;
      var rim = '#' + rec.color.toString(16).padStart(6, '0');
      var rim2 = '#' + rec.color2.toString(16).padStart(6, '0');
      var r = 26, x0 = 8, y0 = 10, w = 624, h = 156;
      function platePath() {
        g.beginPath();
        g.moveTo(x0 + r, y0); g.lineTo(x0 + w - r, y0); g.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + r);
        g.lineTo(x0 + w, y0 + h - r); g.quadraticCurveTo(x0 + w, y0 + h, x0 + w - r, y0 + h);
        g.lineTo(x0 + r, y0 + h); g.quadraticCurveTo(x0, y0 + h, x0, y0 + h - r);
        g.lineTo(x0, y0 + r); g.quadraticCurveTo(x0, y0, x0 + r, y0); g.closePath();
      }
      var grad = g.createLinearGradient(0, y0, 0, y0 + h);
      grad.addColorStop(0, 'rgba(10,24,20,0.88)');
      grad.addColorStop(0.55, 'rgba(5,14,12,0.82)');
      grad.addColorStop(1, 'rgba(8,10,22,0.88)');
      platePath(); g.fillStyle = grad; g.fill();
      g.strokeStyle = rim; g.lineWidth = 4; g.stroke();
      g.strokeStyle = 'rgba(231,185,88,0.55)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x0 + 22, y0 + 6); g.lineTo(x0 + w - 22, y0 + 6); g.stroke();
      var line = g.createLinearGradient(x0 + 28, 0, x0 + w - 28, 0);
      line.addColorStop(0, rim); line.addColorStop(0.5, '#e7b958'); line.addColorStop(1, rim2);
      g.fillStyle = line; g.fillRect(x0 + 28, y0 + 82, w - 56, 3);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 5; g.shadowOffsetY = 2;
      g.fillStyle = '#f4fff9'; g.font = '800 52px system-ui, sans-serif';
      g.fillText(rec.name, 320, y0 + 46);
      g.shadowBlur = 3;
      g.fillStyle = '#e7b958'; g.font = '700 31px system-ui, sans-serif';
      g.fillText(rec.role.toUpperCase(), 320, y0 + 116);
      g.shadowBlur = 0; g.shadowOffsetY = 0;
      g.fillStyle = rim;
      g.beginPath(); g.arc(x0 + 30, y0 + h - 24, 6, 0, Math.PI * 2); g.fill();
      g.fillStyle = rim2;
      g.beginPath(); g.arc(x0 + w - 30, y0 + h - 24, 6, 0, Math.PI * 2); g.fill();
      var tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
      sp.scale.set(1.5 * (7 / 1.8), 0.41 * (7 / 1.8), 1);
      return sp;
    } catch (e) { return null; }
  }

  function radialTexture(THREE, rgb, peak) {
    if (typeof document === 'undefined' || !document.createElement) return null;
    try {
      var cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
      var g = cv.getContext('2d'); if (!g) return null;
      var grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
      grad.addColorStop(0, 'rgba(' + rgb + ',' + peak + ')');
      grad.addColorStop(0.45, 'rgba(' + rgb + ',' + (peak * 0.4) + ')');
      grad.addColorStop(1, 'rgba(' + rgb + ',0)');
      g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
      var tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    } catch (e) { return null; }
  }

  function create(o) {
    o = o || {};
    var THREE = o.THREE, scene = o.scene, heightAt = o.heightAt;
    if (!THREE || !scene || typeof heightAt !== 'function') return null;
    var bodies = o.bodies || root.WorldBotBodies || null;
    var getAgents = typeof o.getAgents === 'function' ? o.getAgents : defaultAgents;

    var group = new THREE.Group(); group.name = 'forged-agents';
    scene.add(group);
    var agents = []; // {rec, g, home, x, z, tx, tz, yaw, phase, wait}

    function groundY(x, z) { var y = heightAt(x, z); return fin(y) ? y : 0; }

    var shadowTex = radialTexture(THREE, '0,0,0', 0.66);
    var poolTex = radialTexture(THREE, '255,255,255', 0.85);

    function enhanceBuiltMaterials(builtRoot, rec) {
      if (!builtRoot || typeof builtRoot.traverse !== 'function') return;
      builtRoot.traverse(function (m) {
        if (!m.isMesh || !m.material) return;
        var mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach(function (mat) {
          if (mat.isMeshStandardMaterial) {
            mat.envMapIntensity = 1.25;
            if (mat.emissive && mat.emissiveIntensity > 0) mat.emissiveIntensity = Math.min(2.4, mat.emissiveIntensity * 1.12);
          }
          if (m.isPoints && mat.transparent) { mat.opacity = Math.min(mat.opacity == null ? 0.18 : mat.opacity, 0.18); if (mat.size) mat.size *= 0.4; }
        });
      });
    }

    /* Presence regalia in the body's local metre space: chest sigil,
       shoulder fins, collar, waist sash and a back halo. It rides the real
       rig (torso/head nodes when present) so close zoom reads finished
       identity, not a thin glow shell. */
    function addRegalia(built, builtRoot, rec) {
      var detail = { core: null, halo: null, fins: [], sash: null };
      if (!builtRoot) return detail;
      var nodes = (built && built.nodes) || {};
      var torso = nodes.torso || builtRoot;
      var head = nodes.head || null;
      var h = built && fin(built.height) ? built.height : 1.8;
      var metal = new THREE.MeshStandardMaterial({ color: 0x1a2028, emissive: rec.color, emissiveIntensity: 0.22, roughness: 0.32, metalness: 0.78 });
      var glow = new THREE.MeshBasicMaterial({ color: rec.color, toneMapped: false });
      var glow2 = new THREE.MeshBasicMaterial({ color: rec.color2, toneMapped: false });
      var gold = new THREE.MeshStandardMaterial({ color: 0xe7b958, emissive: 0xe7b958, emissiveIntensity: 0.28, roughness: 0.3, metalness: 0.85 });
      function mesh(parent, geo, mat, x, y, z, rx, ry, rz) {
        var m = new THREE.Mesh(geo, mat); m.position.set(x || 0, y || 0, z || 0);
        if (rx || ry || rz) m.rotation.set(rx || 0, ry || 0, rz || 0);
        parent.add(m); return m;
      }
      // chest sigil: gold ring + agent-colour core on the torso front
      var chestY = torso === builtRoot ? h * 0.62 : 0.3;
      var chestZ = torso === builtRoot ? 0.3 : 0.29;
      mesh(torso, new THREE.TorusGeometry(0.085, 0.014, 8, 24), gold, 0, chestY, chestZ);
      detail.core = mesh(torso, new THREE.OctahedronGeometry(0.045, 0), glow, 0, chestY, chestZ + 0.018);
      detail.core.scale.set(1, 1.35, 0.7);
      // shoulder fins + light strips
      [-1, 1].forEach(function (side) {
        var finM = mesh(torso, new THREE.ConeGeometry(0.055, 0.22, 4), metal, side * 0.31, chestY + 0.16, -0.02, 0, 0, side * -0.5);
        detail.fins.push(finM);
        mesh(torso, new THREE.BoxGeometry(0.018, 0.16, 0.018), side < 0 ? glow : glow2, side * 0.345, chestY + 0.16, 0.035, 0, 0, side * -0.5);
      });
      // collar + waist sash
      mesh(torso, new THREE.TorusGeometry(0.17, 0.018, 8, 24), gold, 0, chestY + 0.24, 0.01, Math.PI / 2.25);
      detail.sash = mesh(torso, new THREE.TorusGeometry(0.24, 0.022, 8, 24), metal, 0, chestY - 0.24, 0, Math.PI / 2);
      // back halo behind the head/shoulders
      var haloParent = head || torso;
      detail.halo = mesh(haloParent, new THREE.TorusGeometry(0.24, 0.012, 8, 32), glow2, 0, head ? 0.18 : chestY + 0.22, -0.16);
      detail.halo.material = new THREE.MeshBasicMaterial({ color: rec.color2, transparent: true, opacity: 0.72, toneMapped: false });
      return detail;
    }

    function fallbackBody(rec) {
      var g = new THREE.Group(); g.name = 'forged-fallback';
      var dark = new THREE.MeshStandardMaterial({ color: 0x141a22, emissive: rec.color, emissiveIntensity: 0.18, roughness: 0.42, metalness: 0.65 });
      var glow = new THREE.MeshBasicMaterial({ color: rec.color, toneMapped: false });
      var glow2 = new THREE.MeshBasicMaterial({ color: rec.color2, toneMapped: false });
      var gold = new THREE.MeshStandardMaterial({ color: 0xe7b958, emissive: 0xe7b958, emissiveIntensity: 0.25, roughness: 0.3, metalness: 0.85 });
      function mesh(geo, mat, x, y, z, rx, ry, rz) { var m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); if (rx || ry || rz) m.rotation.set(rx || 0, ry || 0, rz || 0); g.add(m); return m; }
      mesh(new THREE.CylinderGeometry(0.3, 0.38, 0.72, 12), dark, 0, 0.92, 0);
      mesh(new THREE.SphereGeometry(0.24, 18, 12), dark, 0, 1.48, 0);
      mesh(new THREE.TorusGeometry(0.09, 0.015, 8, 24), gold, 0, 1.02, 0.34);
      mesh(new THREE.OctahedronGeometry(0.05, 0), glow, 0, 1.02, 0.36);
      [-1, 1].forEach(function (side) {
        mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.025, 14), glow, side * 0.085, 1.5, 0.22, Math.PI / 2);
        mesh(new THREE.ConeGeometry(0.055, 0.24, 4), dark, side * 0.32, 1.18, -0.02, 0, 0, side * -0.5);
        mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.62, 8), dark, side * 0.12, 0.32, 0);
        mesh(new THREE.BoxGeometry(0.16, 0.07, 0.28), gold, side * 0.12, 0.035, 0.05);
      });
      mesh(new THREE.TorusGeometry(0.26, 0.012, 8, 32), glow2, 0, 1.56, -0.18);
      return g;
    }

    function buildBody(rec) {
      var g = new THREE.Group(); g.name = 'forged:' + rec.id;
      var built = null;
      // Per-agent identity first: operative slots go through setBody (body
      // kind, outfit, aura, eyes, accent, handheld, headwear all honored);
      // orb-pick records build their kind with the agent's own two colours.
      if (bodies && rec.slots && typeof bodies.setBody === 'function') {
        try { built = bodies.setBody(THREE, rec.id, { slots: rec.slots, archetype: rec.archetype, buildHash: rec.buildHash }); } catch (e) { built = null; }
      }
      if (!built && bodies && typeof bodies.build === 'function') {
        try { built = bodies.build(THREE, rec.kind, { eye: rec.color, accent: rec.color2 }); } catch (e) { built = null; }
      }
      var builtRoot = built && (built.root || built.group);
      var rootScale = (7 / 1.8) * 0.92 * rec.scale;
      var detail = { core: null, halo: null, fins: [], sash: null };
      var bodyH = 1.8;
      if (builtRoot) {
        builtRoot.scale.setScalar(rootScale); // bot bodies are authored in metres; realm runs game units
        g.add(builtRoot);
        enhanceBuiltMaterials(builtRoot, rec);
        detail = addRegalia(built, builtRoot, rec);
        bodyH = built && fin(built.height) ? built.height : 1.8;
        if (built.glowCore && built.glowCore.material && built.glowCore.material.color) built.glowCore.material.color.setHex(rec.color);
      } else {
        var fb = fallbackBody(rec);
        fb.scale.setScalar(rootScale);
        g.add(fb);
        builtRoot = fb;
      }
      // Layered ground presence: soft shadow, colour light pool, two thin
      // rings and rotating tick marks — grounded identity, not a flat disc.
      var shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: shadowTex ? 0.78 : 0.34, depthWrite: false });
      if (shadowTex) shadowMat.map = shadowTex;
      var shadow = new THREE.Mesh(new THREE.CircleGeometry(2.6, 28), shadowMat);
      shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.1; shadow.scale.setScalar((7 / 1.8) * 0.58); g.add(shadow);
      var poolMat = new THREE.MeshBasicMaterial({ color: rec.color, transparent: true, opacity: poolTex ? 0.34 : 0.16, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
      if (poolTex) poolMat.map = poolTex;
      var pool = new THREE.Mesh(new THREE.CircleGeometry(3.1, 32), poolMat);
      pool.rotation.x = -Math.PI / 2; pool.position.y = 0.16; pool.scale.setScalar((7 / 1.8) * 0.58); g.add(pool);
      var ring = new THREE.Group(); ring.name = 'forged-presence-ring'; ring.position.y = 0.24; g.add(ring);
      var ringMat = new THREE.MeshBasicMaterial({ color: rec.color, transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false });
      var ringMat2 = new THREE.MeshBasicMaterial({ color: rec.color2, transparent: true, opacity: 0.4, depthWrite: false, toneMapped: false });
      var outer = new THREE.Mesh(new THREE.RingGeometry(2.52, 2.66, 48), ringMat); outer.rotation.x = -Math.PI / 2; ring.add(outer);
      var inner = new THREE.Mesh(new THREE.RingGeometry(1.72, 1.8, 40), ringMat2); inner.rotation.x = -Math.PI / 2; ring.add(inner);
      var ticks = new THREE.Group(); ticks.name = 'forged-ring-ticks'; ring.add(ticks);
      for (var ti = 0; ti < 12; ti++) {
        var ta = (ti / 12) * Math.PI * 2;
        var tick = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.34), ti % 3 === 0 ? ringMat2 : ringMat);
        tick.position.set(Math.cos(ta) * 2.2, 0.02, Math.sin(ta) * 2.2);
        tick.rotation.y = -ta;
        ticks.add(tick);
      }
      ring.scale.setScalar((7 / 1.8) * 0.58);
      var plate = nameSprite(THREE, rec);
      var plateY = bodyH * rootScale + 1.05;
      if (plate) { plate.position.y = plateY; g.add(plate); }
      return { g: g, built: built, builtRoot: builtRoot, ring: ring, ringMats: [ringMat, ringMat2], ticks: ticks, poolMat: poolMat, detail: detail, plate: plate, plateY: plateY };
    }

    function refresh() {
      var recs = normalizeAgents(getAgents());
      var keep = {};
      agents.forEach(function (a) { keep[a.rec.id] = a; });
      var next = [];
      recs.forEach(function (rec, i) {
        var a = keep[rec.id];
        if (!a) {
          var home = homeAnchor(i, recs.length);
          var b = buildBody(rec);
          a = { rec: rec, g: b.g, built: b.built, builtRoot: b.builtRoot, ring: b.ring, ringMats: b.ringMats, ticks: b.ticks, poolMat: b.poolMat, detail: b.detail, plate: b.plate, plateY: b.plateY, home: home, x: home.x, z: home.z, tx: home.x, tz: home.z, yaw: 0, vel: 0, stance: 'idle', expr: 'neutral', phase: hash(rec.id) % 628 / 100, wait: 1 + (hash(rec.id + 'w') % 300) / 100 };
          group.add(a.g);
        } else { a.rec = rec; } // identity refresh (colour/body pick) without a rebuild pop
        next.push(a);
      });
      agents.forEach(function (a) { if (next.indexOf(a) < 0 && a.g.parent) a.g.parent.remove(a.g); });
      agents = next;
      return agents.length;
    }

    // shortest-path eased turn — facing glides to its target, never snaps
    function turnToward(cur, target, maxStep) {
      var d = target - cur;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return cur + clamp(d, -maxStep, maxStep);
    }

    function setExpr(a, name) {
      if (a.expr === name) return;
      a.expr = name;
      if (a.built && typeof a.built.setExpression === 'function') { try { a.built.setExpression(name); } catch (e) { /* expression is dressing */ } }
    }

    function update(dt) {
      if (!fin(dt) || dt <= 0) return; // bad dt reads as the frozen frame
      var step = Math.min(dt, 0.25);
      var threats = [];
      if (typeof o.getThreats === 'function') { try { threats = o.getThreats() || []; } catch (e) { threats = []; } }
      for (var i = 0; i < agents.length; i++) {
        var a = agents[i];
        a.phase += step;
        a.wait -= step;
        // alert read: a hostile inside ALERT_R — face it, focused, ring hot.
        // Presence only: no damage dealt, lock-on still fails closed on us.
        var threat = null, td = ALERT_R;
        for (var ti = 0; ti < threats.length; ti++) {
          var th = threats[ti]; if (!th || !fin(th.x) || !fin(th.z)) continue;
          var dd = Math.hypot(th.x - a.x, th.z - a.z);
          if (dd < td) { td = dd; threat = th; }
        }
        a.stance = threat ? 'alert' : 'idle';
        var dx = a.tx - a.x, dz = a.tz - a.z, d = Math.hypot(dx, dz);
        if (!threat && d < 1.2 && a.wait <= 0) {
          var ang = (hash(a.rec.id + Math.floor(a.phase)) % 628) / 100;
          var rr = (hash(a.rec.id + 'r' + Math.floor(a.phase)) % 100) / 100 * WANDER_R;
          a.tx = a.home.x + Math.cos(ang) * rr; a.tz = a.home.z + Math.sin(ang) * rr;
          a.wait = 2 + (hash(a.rec.id + 'w' + Math.floor(a.phase)) % 400) / 100;
          dx = a.tx - a.x; dz = a.tz - a.z; d = Math.hypot(dx, dz);
        }
        // speed eases in/out; alert holds position
        var wantVel = (!threat && d > 0.05) ? SPEED : 0;
        a.vel += clamp(wantVel - a.vel, -SPEED * 2.2 * step, SPEED * 2.2 * step);
        if (d > 0.05 && a.vel > 0.01) {
          var move = Math.min(d, a.vel * step);
          a.x += (dx / d) * move; a.z += (dz / d) * move;
        }
        // facing: threat first, then travel direction, then greet the nearest
        // fellow forged agent while waiting (social idle, not statue idle)
        var faceYaw = null;
        if (threat) faceYaw = Math.atan2(threat.x - a.x, threat.z - a.z);
        else if (d > 0.05 && a.vel > 0.3) faceYaw = Math.atan2(dx, dz);
        else {
          var near = null, nd = 70;
          for (var j = 0; j < agents.length; j++) { if (j === i) continue; var od = Math.hypot(agents[j].x - a.x, agents[j].z - a.z); if (od < nd) { nd = od; near = agents[j]; } }
          if (near) faceYaw = Math.atan2(near.x - a.x, near.z - a.z);
        }
        if (faceYaw !== null && fin(faceYaw)) a.yaw = turnToward(a.yaw, faceYaw, TURN_RATE * step);
        if (!fin(a.x) || !fin(a.z)) { a.x = a.home.x; a.z = a.home.z; a.tx = a.x; a.tz = a.z; a.vel = 0; }
        a.g.position.set(a.x, groundY(a.x, a.z) + Math.sin(a.phase * 1.6) * 0.22, a.z);
        a.g.rotation.y = a.yaw;
        if (a.builtRoot) {
          // living micro-motion: breath sway + alert brace, kept small so the
          // rig never reads as sliding or snapping
          a.builtRoot.rotation.z = Math.sin(a.phase * 1.25) * 0.018;
          a.builtRoot.rotation.x = threat ? 0.035 : Math.sin(a.phase * 0.9) * 0.012;
        }
        setExpr(a, threat ? 'focused' : (a.vel > 0.3 ? 'neutral' : ((Math.floor(a.phase / 7) + hash(a.rec.id)) % 3 === 0 ? 'curious' : 'happy')));
        if (a.ringMats) {
          a.ringMats[0].opacity = threat ? 0.82 + 0.18 * Math.sin(a.phase * 6) : 0.58 + 0.08 * Math.sin(a.phase * 1.8);
          a.ringMats[1].opacity = threat ? 0.62 : 0.38 + 0.06 * Math.sin(a.phase * 1.4 + 1);
        }
        if (a.ticks) a.ticks.rotation.y = a.phase * (threat ? 0.85 : 0.22);
        if (a.poolMat) a.poolMat.opacity = threat ? 0.44 : 0.3 + 0.05 * Math.sin(a.phase * 1.5);
        if (a.detail) {
          if (a.detail.core) { var cs = 1 + 0.12 * Math.sin(a.phase * 2.6); a.detail.core.scale.set(cs, cs * 1.35, cs * 0.7); }
          if (a.detail.halo) { a.detail.halo.rotation.z = a.phase * 0.35; if (a.detail.halo.material) a.detail.halo.material.opacity = threat ? 0.9 : 0.66 + 0.1 * Math.sin(a.phase * 1.7); }
          if (a.detail.sash) a.detail.sash.rotation.z = Math.sin(a.phase * 1.1) * 0.03;
        }
        if (a.plate) a.plate.position.y = a.plateY + Math.sin(a.phase * 1.6 + 0.4) * 0.08;
        if (a.built && typeof a.built.updateGlow === 'function') { try { a.built.updateGlow(a.phase, step); } catch (e) { /* glow is dressing */ } }
        if (a.built && typeof a.built.updateAura === 'function') { try { a.built.updateAura(a.phase); } catch (e) { /* aura is dressing */ } }
        if (a.built && a.built.auraShell && typeof a.built.auraShell.traverse === 'function') {
          a.built.auraShell.traverse(function (m) { if (m.isPoints && m.material && m.material.transparent) m.material.opacity = Math.min(m.material.opacity, 0.18); });
        }
        if (a.built && typeof a.built.blink === 'function') { try { a.built.blink(a.phase); } catch (e) { /* blink is dressing */ } }
      }
    }

    /* Presence feed: friendly by design — enemy lock-on fails closed on
       friendly targets, so forged agents are seen but never locked as foes. */
    function targets() {
      return agents.map(function (a) {
        return { id: 'forged:' + a.rec.id, kind: 'forged-agent', name: a.rec.name, x: a.x, y: groundY(a.x, a.z) + 6, z: a.z, hp: 100, maxHp: 100, alive: true, friendly: true, enemy: false, stance: a.stance, bodyKind: a.rec.kind, bodyType: a.rec.bodyType };
      });
    }

    function stats() {
      return {
        agents: agents.length,
        names: agents.map(function (a) { return a.rec.name; }),
        kinds: agents.map(function (a) { return a.rec.kind; }),
        alert: agents.filter(function (a) { return a.stance === 'alert'; }).length,
        detail: {
          plates: agents.filter(function (a) { return !!a.plate; }).length,
          regalia: agents.filter(function (a) { return a.detail && a.detail.core; }).length,
          rings: agents.filter(function (a) { return !!a.ring; }).length
        }
      };
    }
    function dispose() { if (group.parent) group.parent.remove(group); agents = []; }

    refresh();
    return { group: group, update: update, targets: targets, refresh: refresh, stats: stats, dispose: dispose, _agents: function () { return agents; } };
  }

  root.WorldForgedAgents = { create: create, normalizeAgents: normalizeAgents, homeAnchor: homeAnchor, MAX_AGENTS: MAX_AGENTS };
})(typeof window !== 'undefined' ? window : globalThis);
