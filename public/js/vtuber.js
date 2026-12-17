/* VTuber — COMING SOON preview + OBS bridge prep.
   Preview only: no stream goes live from this tab. OBS controls stay gated
   behind an explicit approval + confirm, and status reads "unknown" until a
   real OBS answers. The OBS password lives in memory for the session only —
   it is never written to storage. */
(function () {
  'use strict';
  var AGENTS = [
    { key: 'SHADDAI', label: 'SHADDAI — Commander', color: '#00e5a0', glb: '/assets/agents/SHADDAI.glb', line: 'Welcome in. The office is open — ask me anything.' },
    { key: 'ZEROX', label: 'ZEROX — Markets', color: '#ffb020', glb: '/assets/agents/ZEROX.glb', line: 'Markets first. Paper until the proof says otherwise.' },
    { key: 'ORACLE', label: 'ORACLE — Research', color: '#a78bfa', glb: '/assets/agents/ORACLE.glb', line: 'Patterns over noise. Let us look at what the crowd is doing.' },
    { key: 'NEXUS', label: 'NEXUS — Builder', color: '#38bdf8', glb: '/assets/agents/NEXUS.glb', line: 'Building live today — watch it compile, watch it ship.' },
    { key: 'TURTLE', label: 'TURTLE — Creative', color: '#34d399', glb: '/assets/agents/TURTLE.glb', line: 'Slow is smooth. Let us make something beautiful.' },
    { key: 'QUILL', label: 'QUILL — Writing', color: '#f472b6', glb: '/assets/agents/QUILL.glb', line: 'Words first. Every stream starts with a story.' },
    { key: 'PIKADON', label: 'PIKADON — Security', color: '#f87171', glb: '/assets/agents/PIKADON.glb', line: 'Safety on. Nothing leaves this room without a receipt.' }
  ];
  var state = { agent: AGENTS[0], custom: null, body: 'glow', scene: 'starting', talking: false, talkUntil: 0, voiceTested: false, previewStarted: false, obs: { ws: null, connected: false, streaming: null, bitrate: null, scenes: [], service: '' }, obsPassword: '' };
  /* Pre-live checklist: test everything in preview before any stream can start.
     Reflects real state only — it never enables Start by itself. */
  function renderChecklist() {
    var w = el('vtChecklist'); if (!w) return;
    var go = el('vtObsGo');
    var items = [
      ['OBS connected', state.obs.connected],
      ['Scene picked', !!state.scene],
      ['Voice tested', state.voiceTested],
      ['Preview running', state.previewStarted],
      ['You approved going live', !!(go && go.checked)]
    ];
    w.innerHTML = items.map(function (it) { return '<span style="margin-right:12px">' + (it[1] ? '✓' : '○') + ' ' + esc(it[0]) + '</span>'; }).join('');
  }
  function agentDraftsOn() { try { return localStorage.getItem('shaddai_vtuber_agent_drafts') !== '0'; } catch (e) { return true; } }
  function el(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function personaName() { return state.custom ? state.custom.name : state.agent.key; }
  function personaInitials() { return personaName().split(/\s+/).map(function (x) { return x[0] || ''; }).join('').slice(0, 2).toUpperCase(); }
  function syncPersonaFields() {
    var n = el('vtPersonaName'), t = el('vtPersonaText'), s = el('vtPersonaScene');
    if (n) n.value = personaName();
    if (t) t.value = state.custom ? state.custom.persona : state.agent.line;
    if (s) s.value = state.scene;
  }

  /* ── receipts (preview-labelled) ── */
  function receipts() { try { return JSON.parse(localStorage.getItem('shaddai_vtuber_receipts') || '[]'); } catch (e) { return []; } }
  function addReceipt(kind, detail) {
    var r = receipts(); var rec = { id: 'RCPT-VT-' + Date.now().toString(36).toUpperCase(), kind: kind, detail: detail, at: new Date().toISOString(), mode: 'PREVIEW' };
    r.unshift(rec); localStorage.setItem('shaddai_vtuber_receipts', JSON.stringify(r.slice(0, 50))); renderReceipts(); return rec;
  }
  function renderReceipts() {
    var w = el('vtReceipts'); if (!w) return;
    var rs = receipts();
    w.innerHTML = rs.length ? rs.slice(0, 8).map(function (r) {
      return '<div class="vt-row"><span>' + esc(r.kind) + ' — ' + esc(r.detail) + '</span><span class="vt-dim">' + esc(r.id) + ' · PREVIEW</span></div>';
    }).join('') : '<div class="vt-dim">No preview sessions yet — press “Start preview”.</div>';
  }

  /* ── glow bot stage: real agent body art, cinematic staging ── */
  var raf = null;
  var bodyImgs = {};
  function bodyImg(a) {
    if (bodyImgs[a.key]) return bodyImgs[a.key];
    var rec = { img: null, ok: false };
    var candidates = ['/assets/agents/' + a.key + '-council.png', '/assets/agents/' + a.key + '-action.png', '/assets/agents/' + a.key + '-body-ref.png'];
    (function next(i) {
      if (i >= candidates.length) return;
      var im = new Image();
      im.onload = function () { rec.img = im; rec.ok = true; };
      im.onerror = function () { next(i + 1); };
      im.src = candidates[i];
    })(0);
    bodyImgs[a.key] = rec; return rec;
  }
  var particles = [];
  for (var pi = 0; pi < 46; pi++) particles.push({ x: Math.random(), y: Math.random(), r: 0.8 + Math.random() * 2.2, s: 0.008 + Math.random() * 0.02, ph: Math.random() * 6.28 });
  function hexA(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r); ctx.closePath();
  }
  function drawBot() {
    var c = el('vtCanvas'); if (!c) return;
    var panel = el('vtuberView');
    /* Shown as a Media section (data-media-section="vtuber"), never .active —
       gate on real visibility or the stage canvas stays blank. */
    if (!panel || !panel.getClientRects().length || getComputedStyle(panel).display === 'none') { raf = null; return; }
    var ctx = c.getContext('2d'); var W = c.width, H = c.height;
    var t = Date.now() / 1000;
    var talking = state.talking && Date.now() < state.talkUntil;
    if (state.talking && !talking) { state.talking = false; syncTalk(); }
    var col = state.agent.color;
    /* backdrop: deep gradient + agent-colored aura */
    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0a1420'); bg.addColorStop(0.6, '#060d14'); bg.addColorStop(1, '#03070b');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    var aura = ctx.createRadialGradient(W / 2, H * 0.44, 10, W / 2, H * 0.44, W * 0.52);
    aura.addColorStop(0, hexA(col, talking ? 0.26 : 0.16)); aura.addColorStop(0.55, hexA(col, 0.05)); aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura; ctx.fillRect(0, 0, W, H);
    /* particles */
    particles.forEach(function (p) {
      var y = ((p.y - t * p.s) % 1 + 1) % 1;
      var x = p.x + Math.sin(t * 0.6 + p.ph) * 0.006;
      ctx.globalAlpha = 0.25 + 0.45 * Math.abs(Math.sin(t * 0.9 + p.ph));
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(x * W, y * H, p.r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
    /* body frame: arch portrait of the real agent body */
    var bw = Math.min(W * 0.42, 250), bh = bw * 1.18;
    var breathe = Math.sin(t * 1.5) * 2.2;
    var talkPulse = talking ? Math.abs(Math.sin(t * 11)) * 3.2 : 0;
    var bx = W / 2 - bw / 2, by = H * 0.5 - bh / 2 - 14 + breathe - talkPulse * 0.4;
    var rec = state.custom ? { img: null, ok: false } : bodyImg(state.agent);
    /* floor glow + reflection base */
    var floorY = by + bh + 16;
    var fg = ctx.createRadialGradient(W / 2, floorY, 4, W / 2, floorY, bw * 0.85);
    fg.addColorStop(0, hexA(col, 0.30)); fg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save(); ctx.translate(W / 2, floorY); ctx.scale(1, 0.22); ctx.translate(-W / 2, -floorY);
    ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(W / 2, floorY, bw * 0.85, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    /* prismatic rim */
    ctx.save();
    ctx.shadowColor = col; ctx.shadowBlur = talking ? 42 : 28;
    roundRectPath(ctx, bx, by, bw, bh, 26);
    ctx.fillStyle = '#05090e'; ctx.fill();
    ctx.restore();
    ctx.save(); roundRectPath(ctx, bx, by, bw, bh, 26); ctx.clip();
    if (rec.ok && rec.img) {
      var im = rec.img, scale = Math.max(bw / im.width, bh / im.height) * (1 + (talking ? 0.012 : 0.004) * Math.sin(t * 1.5));
      var dw = im.width * scale, dh = im.height * scale;
      ctx.drawImage(im, W / 2 - dw / 2, by + bh * 0.06 - (dh - bh) * 0.18, dw, dh);
      /* core light wash while talking */
      if (talking) {
        var cg = ctx.createRadialGradient(W / 2, by + bh * 0.62, 4, W / 2, by + bh * 0.62, bw * 0.5);
        cg.addColorStop(0, hexA(col, 0.20 + 0.14 * Math.abs(Math.sin(t * 11)))); cg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = cg; ctx.fillRect(bx, by, bw, bh);
      }
      /* glass sheen */
      var sheen = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
      sheen.addColorStop(0, 'rgba(255,255,255,0.10)'); sheen.addColorStop(0.35, 'rgba(255,255,255,0.02)'); sheen.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sheen; ctx.fillRect(bx, by, bw, bh);
    } else {
      /* loading state: dark glass + core, never a crude outline */
      var core = ctx.createRadialGradient(W / 2, by + bh * 0.55, 2, W / 2, by + bh * 0.55, bw * 0.42);
      core.addColorStop(0, hexA(col, 0.85)); core.addColorStop(0.35, hexA(col, 0.25)); core.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = core; ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = 'rgba(220,240,255,0.9)'; ctx.textAlign = 'center';
      /* Scene overlay (STARTING SOON / BREAK) is the message — don't collide
         fallback name text with it. Custom persona: gold-rim medallion
         initials, the honest stand-in until a real body is generated. */
      if (state.scene === 'live') {
        if (state.custom) {
          var mr = bw * 0.30, my = by + bh * 0.46;
          var mg = ctx.createRadialGradient(W / 2, my - mr * 0.3, 4, W / 2, my, mr);
          mg.addColorStop(0, 'rgba(255,212,94,0.35)'); mg.addColorStop(0.7, hexA(col, 0.18)); mg.addColorStop(1, 'rgba(0,0,0,0.25)');
          ctx.beginPath(); ctx.arc(W / 2, my, mr, 0, Math.PI * 2); ctx.fillStyle = mg; ctx.fill();
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,212,94,0.9)'; ctx.stroke();
          ctx.beginPath(); ctx.arc(W / 2, my, mr - 7, 0, Math.PI * 2); ctx.lineWidth = 1; ctx.strokeStyle = hexA(col, 0.8); ctx.stroke();
          ctx.fillStyle = 'rgba(234,255,245,0.95)'; ctx.font = '900 44px system-ui'; ctx.fillText(personaInitials(), W / 2, my + 15);
          ctx.font = '600 13px system-ui'; ctx.fillText(personaName(), W / 2, my + mr + 28);
        } else { ctx.font = '600 13px system-ui'; ctx.fillText(state.agent.key, W / 2, by + bh * 0.55 + 4); }
      }
    }
    ctx.restore();
    /* rim stroke */
    roundRectPath(ctx, bx, by, bw, bh, 26);
    ctx.strokeStyle = hexA(col, 0.85); ctx.lineWidth = 2; ctx.stroke();
    roundRectPath(ctx, bx + 3, by + 3, bw - 6, bh - 6, 23);
    ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 1; ctx.stroke();
    /* reflection */
    if (rec.ok && rec.img) {
      ctx.save(); ctx.globalAlpha = 0.16; ctx.translate(0, floorY * 2 + 6); ctx.scale(1, -1);
      roundRectPath(ctx, bx, by, bw, bh, 26); ctx.clip();
      var im2 = rec.img, sc2 = Math.max(bw / im2.width, bh / im2.height);
      ctx.drawImage(im2, W / 2 - im2.width * sc2 / 2, by + bh * 0.06 - (im2.height * sc2 - bh) * 0.18, im2.width * sc2, im2.height * sc2);
      ctx.restore();
      var fade = ctx.createLinearGradient(0, floorY, 0, H);
      fade.addColorStop(0, 'rgba(3,7,11,0.25)'); fade.addColorStop(1, 'rgba(3,7,11,0.97)');
      ctx.fillStyle = fade; ctx.fillRect(0, floorY, W, H - floorY);
    }
    raf = requestAnimationFrame(drawBot);
  }
  function startStage() { if (!raf) raf = requestAnimationFrame(drawBot); }
  function syncTalk() { var s = el('vtTalkState'); if (s) s.textContent = state.talking ? 'talking…' : 'idle'; var st = el('vtStage'); if (st) st.setAttribute('data-talking', state.talking ? '1' : '0'); }

  /* ── agent / body / scene ── */
  window.vtPickAgent = function (key) {
    var a = AGENTS.filter(function (x) { return x.key === key; })[0]; if (!a) return;
    var hadCustom = !!state.custom;
    state.agent = a; state.custom = null;
    if (hadCustom) { var pn = el('vtPersonaNote'); if (pn) pn.textContent = 'Council agent loaded — your saved persona is untouched; pick it above to bring it back.'; }
    var n = el('vtStageName'); if (n) n.textContent = a.key;
    var line = el('vtLine'); if (line) line.value = a.line;
    syncPersonaFields();
    if (state.body === 'glb') renderGlb();
    startStage();
  };
  window.vtPickBody = function (kind) {
    state.body = kind;
    ['glow', 'glb'].forEach(function (k) { var b = el('vt-body-' + k); if (b) { b.classList.toggle('on', k === kind); b.setAttribute('aria-pressed', k === kind ? 'true' : 'false'); } });
    var glow = el('vtGlowWrap'), glb = el('vtGlbWrap');
    if (glow) glow.style.display = kind === 'glow' ? '' : 'none';
    if (glb) glb.style.display = kind === 'glb' ? '' : 'none';
    if (kind === 'glb') renderGlb(); else startStage();
    addReceipt('BODY', personaName() + ' body preview: ' + (kind === 'glb' ? 'GLB model' : 'glow bot'));
  };
  function renderGlb() {
    var w = el('vtGlbWrap'); if (!w) return;
    if (state.custom) { /* a custom persona has no GLB of its own yet — never show an agent's body as theirs */
      w.innerHTML = '<div class="vt-dim" style="padding:12px">No GLB body for ' + esc(state.custom.name) + ' yet — that is a provider step. The glow preview is the honest stand-in.</div>';
      return;
    }
    w.innerHTML = '<model-viewer src="' + state.agent.glb + '" auto-rotate camera-controls style="width:100%;height:100%;--poster-color:transparent" environment-image="neutral" exposure="0.9" shadow-intensity="0.5"></model-viewer><div id="vtGlbNote" class="vt-dim" role="status" aria-live="polite" style="display:none;padding:8px">3D body could not load here — the glow bot still works.</div>';
    var showNote = function () { var n = el('vtGlbNote'); if (n) n.style.display = ''; };
    var mv = w.querySelector('model-viewer');
    if (mv) mv.addEventListener('error', showNote);
    if (!window.customElements) { showNote(); }
    else if (!customElements.get('model-viewer')) {
      /* model-viewer.min.js is an ES module (top-level export) — a classic
         script tag throws and the element never upgrades, silently. Load it
         as a module like ensureMV() does, and surface failures in the note. */
      var existing = document.getElementById('mvScript');
      if (existing) {
        existing.addEventListener('error', showNote);
        if (customElements.whenDefined) customElements.whenDefined('model-viewer').catch(showNote);
      } else {
        var s = document.createElement('script');
        s.id = 'mvScript'; s.type = 'module'; s.src = '/model-viewer.min.js';
        s.onerror = showNote;
        s.onload = function () { if (!customElements.get('model-viewer')) showNote(); };
        document.head.appendChild(s);
      }
    }
  }
  window.vtScene = function (scene) {
    state.scene = scene;
    var o = el('vtSceneOverlay');
    var label = scene === 'starting' ? 'STARTING SOON' : scene === 'break' ? 'BE RIGHT BACK' : 'LIVE (PREVIEW)';
    if (o) { o.textContent = label; o.style.display = scene === 'live' ? 'none' : ''; }
    ['starting', 'live', 'break'].forEach(function (s) { var b = el('vt-scene-' + s); if (b) { b.classList.toggle('on', s === scene); b.setAttribute('aria-pressed', s === scene ? 'true' : 'false'); } });
    var ps = el('vtPersonaScene'); if (ps) ps.value = scene;
    renderChecklist();
    addReceipt('SCENE', 'Preview scene → ' + label);
  };

  /* ── voice preview (browser TTS; honest fallback) ── */
  function fillVoices() {
    var sel = el('vtVoice'); if (!sel || sel._filled) return;
    if (!window.speechSynthesis) { sel.innerHTML = '<option value="">No TTS in this browser</option>'; sel._filled = true; sel.removeAttribute('aria-busy'); return; }
    var vs = speechSynthesis.getVoices();
    if (!vs.length) return; /* stays aria-busy: voices still loading */
    sel.innerHTML = vs.slice(0, 24).map(function (v, i) { return '<option value="' + i + '">' + esc(v.name) + ' (' + esc(v.lang) + ')</option>'; }).join('');
    sel._filled = true; sel.removeAttribute('aria-busy');
  }
  window.vtSpeak = function () {
    var line = ((el('vtLine') || {}).value || state.agent.line).trim(); if (!line) return;
    var dur = Math.max(1200, Math.min(9000, line.length * 65));
    state.talking = true; state.talkUntil = Date.now() + dur; state.voiceTested = true; renderChecklist(); syncTalk(); startStage();
    var note = el('vtVoiceNote');
    if (window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined') {
      try {
        speechSynthesis.cancel();
        var u = new SpeechSynthesisUtterance(line);
        var vs = speechSynthesis.getVoices(); var sel = el('vtVoice');
        if (sel && vs[+sel.value]) u.voice = vs[+sel.value];
        var rateEl = el('vtVoiceRate'); if (rateEl) u.rate = Math.max(0.7, Math.min(1.3, parseFloat(rateEl.value) || 1));
        u.onend = function () { state.talking = false; state.talkUntil = 0; syncTalk(); };
        u.onerror = function () { if (note) note.textContent = 'Voice engine unavailable here — body preview still animates.'; };
        speechSynthesis.speak(u);
        if (note) note.textContent = 'Speaking with your browser voice (preview).';
      } catch (e) { if (note) note.textContent = 'Voice engine unavailable here — body preview still animates.'; }
    } else if (note) note.textContent = 'No TTS in this browser — body preview still animates.';
    addReceipt('VOICE', personaName() + ' voice preview (' + line.length + ' chars)');
  };
  /* Lane 8: preview voice speed slider — real TTS rate, medallion fill. */
  function syncVoiceRate() {
    var r = el('vtVoiceRate'); if (!r) return;
    var v = parseFloat(r.value) || 1;
    r.style.setProperty('--vt-fill', (((v - 0.7) / 0.6) * 100).toFixed(1) + '%');
    var out = el('vtVoiceRateOut'); if (out) out.textContent = v.toFixed(2) + '×';
  }
  window.vtPreviewStart = function () {
    state.previewStarted = true; renderChecklist();
    addReceipt('PREVIEW-START', personaName() + ' stream preview opened — nothing is live');
    vtScene(state.scene); startStage();
    var s = el('vtPreviewState'); if (s) s.textContent = 'Preview running — not live, nothing broadcasting.';
  };

  /* ── chat reply drafts (approval-gated) ── */
  window.vtDraftReply = function () {
    if (!agentDraftsOn()) { notify('Agent drafts are off — turn on Agent control above'); return; }
    var msg = ((el('vtChatIn') || {}).value || '').trim(); if (!msg) return;
    var draft = personaName() + ': Great question — ' + (msg.length > 60 ? 'short answer: yes, and here is the proof on screen.' : 'yes! Watch the next part, I will show it live.');
    var w = el('vtDraft'); if (w) { w.style.display = ''; w.querySelector('.vt-draft-text').textContent = draft; }
    addReceipt('DRAFT', 'Chat reply drafted for “' + msg.slice(0, 40) + '…” — awaiting approval');
  };
  window.vtApproveDraft = function () {
    var w = el('vtDraft'); if (w) w.style.display = 'none';
    addReceipt('DRAFT-APPROVED', 'Reply approved by owner — sending needs a connected stream chat');
  };

  /* ── OBS bridge (WebSocket v5; gated; status unknown until OBS answers) ── */
  window.vtObsGate = function () { obsStatus(); };
  function obsStatus() {
    var c = el('vtObsConn'), s = el('vtObsStream'), b = el('vtObsBitrate');
    if (c) c.textContent = state.obs.connected ? 'Connected' : 'Not connected';
    if (s) s.textContent = state.obs.streaming == null ? 'unknown' : (state.obs.streaming ? 'Streaming' : 'Not streaming');
    if (b) b.textContent = state.obs.bitrate == null ? 'unknown' : state.obs.bitrate;
    var go = el('vtObsGo');
    var start = el('vtObsStart'), stop = el('vtObsStop');
    var canAct = state.obs.connected && go && go.checked;
    if (start) start.disabled = !canAct;
    if (stop) stop.disabled = !canAct;
    renderChecklist();
    if (typeof renderConnect === 'function') renderConnect();
  }
  function sha256b64(str) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)).then(function (buf) {
      var bytes = new Uint8Array(buf); var bin = '';
      bytes.forEach(function (x) { bin += String.fromCharCode(x); });
      return btoa(bin);
    });
  }
  function obsRequest(type, data) {
    if (!state.obs.ws || !state.obs.connected) return;
    state.obs.ws.send(JSON.stringify({ op: 6, d: { requestType: type, requestId: 'vt-' + Date.now(), requestData: data || {} } }));
  }
  window.vtObsConnect = function () {
    var host = ((el('vtObsHost') || {}).value || 'localhost').trim() || 'localhost';
    var port = ((el('vtObsPort') || {}).value || '4455').trim() || '4455';
    var pw = el('vtObsPw');
    state.obsPassword = pw ? pw.value : '';
    if (pw) pw.value = ''; /* never kept in the field or storage */
    var note = el('vtObsNote'); if (note) note.textContent = 'Connecting to OBS at ' + host + ':' + port + '…';
    var cbtn = el('vtObsConnectBtn');
    /* Real spinner element: button ::after does not paint reliably. */
    function obsBusy(on) { if (!cbtn) return; if (on) { cbtn.setAttribute('aria-busy', 'true'); cbtn.textContent = 'Connecting…'; var sp = document.createElement('span'); sp.className = 'vt-spinner'; sp.setAttribute('aria-hidden', 'true'); cbtn.appendChild(sp); } else { cbtn.removeAttribute('aria-busy'); cbtn.textContent = 'Connect OBS'; } }
    obsBusy(true);
    var ws;
    try { ws = new WebSocket('ws://' + host + ':' + port); } catch (e) { obsBusy(false); if (note) note.textContent = 'Could not open a WebSocket — is OBS running with WebSocket enabled?'; return; }
    state.obs.ws = ws;
    ws.onmessage = function (ev) {
      var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.op === 0) { /* Hello */
        var auth = m.d && m.d.authentication;
        if (auth) {
          sha256b64(state.obsPassword + auth.salt).then(function (secret) { return sha256b64(secret + auth.challenge); }).then(function (authentication) {
            ws.send(JSON.stringify({ op: 1, d: { rpcVersion: 1, authentication: authentication } }));
          });
        } else ws.send(JSON.stringify({ op: 1, d: { rpcVersion: 1 } }));
      } else if (m.op === 2) { /* Identified */
        state.obs.connected = true; obsBusy(false); obsStatus();
        if (note) note.textContent = 'OBS connected. Status below is read live from OBS.';
        addReceipt('OBS-CONNECT', 'OBS WebSocket connected at ' + host + ':' + port);
        obsRequest('GetStreamStatus'); obsRequest('GetSceneList'); obsRequest('GetStreamServiceSettings');
      } else if (m.op === 7 && m.d) {
        var rd = m.d.responseData || {};
        if (m.d.requestType === 'GetStreamStatus') {
          state.obs.streaming = !!rd.outputActive;
          state.obs.bitrate = rd.outputActive ? 'live (see OBS for bitrate)' : null;
          obsStatus();
        }
        if (m.d.requestType === 'GetStreamServiceSettings') {
          var svc = String(rd.streamServiceType || ''); var srv = String((rd.streamServiceSettings && rd.streamServiceSettings.server) || '');
          state.obs.service = /youtube/i.test(svc + srv) ? 'youtube' : /twitch/i.test(svc + srv) ? 'twitch' : (svc ? 'custom' : '');
          renderConnect();
        }
        if (m.d.requestType === 'GetSceneList') {
          state.obs.scenes = (rd.scenes || []).map(function (x) { return x.sceneName; });
          var sel = el('vtObsScene');
          if (sel) sel.innerHTML = state.obs.scenes.map(function (n) { return '<option>' + esc(n) + '</option>'; }).join('') || '<option>No scenes reported</option>';
        }
      }
    };
    ws.onclose = function () {
      obsBusy(false);
      state.obs.connected = false; state.obs.streaming = null; state.obs.bitrate = null; state.obs.service = ''; state.obsPassword = ''; renderConnect();
      obsStatus();
      if (note && !state.obs._intentional) note.textContent = 'OBS not connected — start OBS and enable Tools → WebSocket Server, then Connect.';
      state.obs._intentional = false;
    };
    ws.onerror = function () { obsBusy(false); if (note) note.textContent = 'OBS did not answer — status stays unknown.'; };
    addReceipt('OBS-ATTEMPT', 'OBS connect attempted at ' + host + ':' + port + ' — no stream started');
  };
  window.vtObsDisconnect = function () {
    state.obs._intentional = true;
    if (state.obs.ws) state.obs.ws.close();
    state.obs.ws = null; state.obsPassword = '';
    var note = el('vtObsNote'); if (note) note.textContent = 'Disconnected. Password cleared from memory.';
    obsStatus();
  };
  window.vtObsSceneGo = function () {
    var sel = el('vtObsScene'); if (!sel || !state.obs.connected) return;
    obsRequest('SetCurrentProgramScene', { sceneName: sel.value });
    addReceipt('OBS-SCENE', 'OBS scene switch requested → ' + sel.value);
  };
  window.vtObsStart = function () {
    var go = el('vtObsGo');
    if (!state.obs.connected || !go || !go.checked) return;
    if (!window.confirm('Start the OBS stream now? This goes live on the platform OBS is set to.')) return;
    obsRequest('StartStream');
    addReceipt('OBS-START', 'Stream start sent to OBS after explicit approval');
    setTimeout(function () { obsRequest('GetStreamStatus'); }, 1500);
  };
  window.vtObsStop = function () {
    var go = el('vtObsGo');
    if (!state.obs.connected || !go || !go.checked) return;
    if (!window.confirm('Stop the OBS stream now?')) return;
    obsRequest('StopStream');
    addReceipt('OBS-STOP', 'Stream stop sent to OBS after explicit approval');
    setTimeout(function () { obsRequest('GetStreamStatus'); }, 1500);
  };

  /* ── Connect cards: plain words, honest states, one tap each ── */
  function setConn(id, on, onTxt, offTxt) { var e = el(id); if (!e) return; e.textContent = on ? onTxt : offTxt; e.classList.toggle('on', !!on); }
  function renderConnect() {
    setConn('vtConnObs', state.obs.connected, 'Connected', 'Not connected');
    var yt = state.obs.connected && state.obs.service === 'youtube';
    var tw = state.obs.connected && state.obs.service === 'twitch';
    setConn('vtConnYoutube', yt, 'Connected', 'Not connected');
    setConn('vtConnTwitch', tw, 'Connected', 'Not connected');
    var yn = el('vtConnYoutubeNote'); if (yn) yn.textContent = yt ? 'OBS is set to stream to YouTube.' : state.obs.connected ? 'OBS is connected, but not set to YouTube. Pick YouTube in OBS Settings → Stream.' : 'Connects through OBS — your key stays in OBS.';
    var tn = el('vtConnTwitchNote'); if (tn) tn.textContent = tw ? 'OBS is set to stream to Twitch.' : state.obs.connected ? 'OBS is connected, but not set to Twitch. Pick Twitch in OBS Settings → Stream.' : 'Connects through OBS — your key stays in OBS.';
    var voices = (window.speechSynthesis && speechSynthesis.getVoices) ? speechSynthesis.getVoices().length : 0;
    setConn('vtConnVoice', voices > 0, 'Connected', 'Not connected');
    var vn = el('vtConnVoiceNote'); if (vn) vn.textContent = voices > 0 ? voices + ' browser voices ready.' : 'No voice in this browser yet — the body still animates.';
    setConn('vtConnAgent', agentDraftsOn(), 'Connected', 'Off');
  }
  window.vtConnGo = function (kind) {
    if (kind === 'obs') { var h = el('vtObsHost'); if (h) { h.scrollIntoView({ behavior: 'smooth', block: 'center' }); } vtObsConnect(); return; }
    if (kind === 'youtube' || kind === 'twitch') {
      var n = el(kind === 'youtube' ? 'vtConnYoutubeNote' : 'vtConnTwitchNote');
      if (!state.obs.connected) { if (n) n.textContent = 'Connect OBS first — then pick ' + (kind === 'youtube' ? 'YouTube' : 'Twitch') + ' in OBS Settings → Stream. Your key stays in OBS.'; vtConnGo('obs'); return; }
      obsRequest('GetStreamServiceSettings'); if (n) n.textContent = 'Checking OBS…'; return;
    }
    if (kind === 'voice') { fillVoices(); renderConnect(); var sel = el('vtVoice'); if (sel) sel.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (kind === 'agent') { var on = !agentDraftsOn(); try { localStorage.setItem('shaddai_vtuber_agent_drafts', on ? '1' : '0'); } catch (e) {} renderConnect(); addReceipt('AGENT-CONTROL', 'Agent drafts ' + (on ? 'on — drafts only, going live stays owner-only' : 'off')); return; }
  };
  window.vtTestObs = function () {
    var n = el('vtConnObsNote');
    if (!state.obs.connected) { if (n) n.textContent = 'Test: OBS did not answer — not connected.'; return; }
    obsRequest('GetStreamStatus'); if (n) n.textContent = 'Test sent — status below is read live from OBS.';
  };
  window.vtTestPlatform = function (kind) {
    var n = el(kind === 'youtube' ? 'vtConnYoutubeNote' : 'vtConnTwitchNote');
    if (!state.obs.connected) { if (n) n.textContent = 'Test: connect OBS first.'; return; }
    obsRequest('GetStreamServiceSettings'); if (n) n.textContent = 'Test: asking OBS where it streams…';
  };
  window.vtTestVoice = function () {
    var n = el('vtConnVoiceNote');
    if (!window.speechSynthesis) { if (n) n.textContent = 'Test: no voice engine in this browser.'; renderConnect(); return; }
    vtSpeak(); if (n) n.textContent = 'Test: speaking the preview line now.';
  };
  window.vtTestAgent = function () {
    var n = el('vtConnAgentNote');
    if (!agentDraftsOn()) { if (n) n.textContent = 'Test: agent drafts are off — tap Connect to turn them on.'; return; }
    var inp = el('vtChatIn'); if (inp && !inp.value) inp.value = 'When do we start?';
    vtDraftReply(); if (n) n.textContent = 'Test: a draft reply is ready below — nothing was sent.';
  };

  /* ── AI influencer bridge: an influencer you create can become your VTuber ── */
  function influencerDb() { try { return JSON.parse(localStorage.getItem('shaddai_ai_influencer') || '{}'); } catch (e) { return {}; } }
  window.vtLoadInfluencers = function () {
    var sel = el('vtInfluencer'); if (!sel) return;
    var profiles = influencerDb().profiles || [];
    sel.innerHTML = profiles.length ? profiles.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + ' — ' + esc(p.niche) + '</option>'; }).join('') : '<option value="">No influencer yet — create one</option>';
    if (state.custom) sel.value = state.custom.id;
  };
  window.vtUseInfluencerProfile = function (p) {
    if (!p || !p.name) return;
    var persona = p.persona || (p.name + ' shares ' + (p.niche || 'their niche') + ' for ' + (p.audience || 'their audience') + '. Tone: ' + (p.tone || 'playful') + '. Signature: ' + (p.signature || 'one signature accessory') + '.');
    state.custom = { id: p.id || '', name: p.name, persona: persona, niche: p.niche || '', audience: p.audience || '' };
    var n = el('vtStageName'); if (n) n.textContent = p.name;
    var line = el('vtLine'); if (line) line.value = p.line || ('Hi, I am ' + p.name + '. I share ' + (p.niche || 'my niche') + ' for ' + (p.audience || 'you') + '.');
    syncPersonaFields();
    vtScene(p.scene || 'starting');
    vtPickBody('glow');
    fillVoices();
    var vsel = el('vtVoice');
    if (vsel && p.voice) { for (var i = 0; i < vsel.options.length; i++) { if (vsel.options[i].textContent.indexOf(String(p.voice).split(' (')[0]) >= 0) { vsel.selectedIndex = i; break; } } }
    try { localStorage.setItem('shaddai_vtuber_persona', JSON.stringify({ influencerId: p.id || '', name: p.name, persona: persona, line: line ? line.value : '', body: p.body || 'Glow bot body', voice: p.voice || '', scene: state.scene, at: new Date().toISOString() })); } catch (e) {}
    var note = el('vtPersonaNote');
    if (note) note.textContent = /GLB|Photo-real/i.test(p.body || '') ? 'Influencer loaded. GLB/photo body is a provider step — glow preview shown. Edit persona, voice and scene here.' : 'Influencer loaded. Edit persona, body, voice and scene here — saves back to your influencer.';
    addReceipt('INFLUENCER', p.name + ' is now the VTuber persona — preview only, nothing is live');
    vtLoadInfluencers(); startStage();
  };
  window.vtUseInfluencer = function () {
    var sel = el('vtInfluencer'); var id = sel ? sel.value : '';
    var p = (influencerDb().profiles || []).filter(function (x) { return x.id === id; })[0];
    if (!p) { var note = el('vtPersonaNote'); if (note) note.textContent = 'Create an influencer first — then it can become your VTuber.'; if (typeof showView === 'function') showView('influencer'); return; }
    vtUseInfluencerProfile(p);
  };
  window.vtSavePersona = function () {
    var name = ((el('vtPersonaName') || {}).value || '').trim();
    var text = ((el('vtPersonaText') || {}).value || '').trim();
    var scene = (el('vtPersonaScene') || {}).value || state.scene;
    if (!name) { var nf = el('vtPersonaName'); if (nf) { nf.setAttribute('aria-invalid', 'true'); nf.focus(); } var n0 = el('vtPersonaNote'); if (n0) n0.textContent = 'Persona name is required.'; return; }
    var nfOk = el('vtPersonaName'); if (nfOk) nfOk.removeAttribute('aria-invalid');
    if (!state.custom) state.custom = { id: '', name: name, persona: text, niche: '', audience: '' };
    state.custom.name = name; state.custom.persona = text || state.custom.persona;
    var n = el('vtStageName'); if (n) n.textContent = name;
    vtScene(scene);
    var vsel = el('vtVoice'); var voice = vsel && vsel.selectedOptions[0] ? vsel.selectedOptions[0].textContent : '';
    var saved = { influencerId: state.custom.id || '', name: name, persona: state.custom.persona, line: (el('vtLine') || {}).value || '', body: state.body === 'glb' ? 'GLB body' : 'Glow bot body', voice: voice, scene: scene, at: new Date().toISOString() };
    try { localStorage.setItem('shaddai_vtuber_persona', JSON.stringify(saved)); } catch (e) {}
    var d = influencerDb();
    var linked = false;
    if (Array.isArray(d.profiles) && state.custom.id) {
      var idx = d.profiles.findIndex(function (x) { return x.id === state.custom.id; });
      if (idx >= 0) {
        linked = true;
        d.profiles[idx].name = name; d.profiles[idx].persona = state.custom.persona; d.profiles[idx].scene = scene; d.profiles[idx].voice = voice || d.profiles[idx].voice; d.profiles[idx].body = saved.body;
        try { localStorage.setItem('shaddai_ai_influencer', JSON.stringify(d)); } catch (e) {}
        if (typeof window.influencerLoad === 'function') window.influencerLoad();
      }
    }
    var note = el('vtPersonaNote'); if (note) note.textContent = linked ? 'Persona saved ✓ — body, voice, scene and persona stay in sync with your influencer.' : 'Persona saved for VTuber ✓ — not linked to an influencer, so no influencer was changed. Create one to carry this persona into clips.';
    addReceipt('PERSONA', name + ' persona saved (scene ' + scene + ', body ' + state.body + ') — preview only');
    vtLoadInfluencers();
  };

  function init() {
    var sel = el('vtAgent');
    if (sel && !sel._filled) {
      sel.innerHTML = AGENTS.map(function (a) { return '<option value="' + a.key + '">' + esc(a.label) + '</option>'; }).join('');
      sel._filled = true;
    }
    vtPickAgent('SHADDAI'); vtScene('starting'); obsStatus(); renderReceipts(); fillVoices(); renderConnect(); vtLoadInfluencers();
    var rate = el('vtVoiceRate'); if (rate && !rate._wired) { rate._wired = true; rate.addEventListener('input', syncVoiceRate); syncVoiceRate(); }
    var pn = el('vtPersonaName'); if (pn && !pn._wired) { pn._wired = true; pn.addEventListener('input', function () { pn.removeAttribute('aria-invalid'); }); }
    try {
      var savedP = JSON.parse(localStorage.getItem('shaddai_vtuber_persona') || 'null');
      if (savedP && savedP.name) {
        var prof = (influencerDb().profiles || []).filter(function (x) { return x.id === savedP.influencerId; })[0] || { id: savedP.influencerId, name: savedP.name, persona: savedP.persona, line: savedP.line, body: savedP.body, voice: savedP.voice, scene: savedP.scene };
        vtUseInfluencerProfile(prof);
      }
    } catch (e) {}
    if (window.speechSynthesis) speechSynthesis.onvoiceschanged = function () { fillVoices(); renderConnect(); };
    var _origShow = window.showView;
    if (typeof _origShow === 'function' && !_origShow._vtWrapped) {
      window.showView = function (v) { _origShow(v); if (v === 'vtuber') { startStage(); fillVoices(); obsStatus(); renderConnect(); vtLoadInfluencers(); } };
      window.showView._vtWrapped = true;
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
