/* AI Influencer — UGC creator flow + B2B done-for-you intake.
   Honest rails: persona, content plan and Ad Forge clip-pack planning run
   here today (SIM plans). Photoreal still/video generation is a BYOK
   provider step (PROPOSAL) — nothing here claims a rendered presenter.
   Original fictional adults only; every export carries AI disclosure.
   Nothing posts or charges without approval. Prices stay unpriced. */
(function () {
  'use strict';
  var KEY = 'shaddai_ai_influencer';
  var HOOKS = [
    { id: 'demo', label: 'Demo first', text: 'Watch this do in seconds what took all day.' },
    { id: 'result', label: 'Result first', text: 'This is the result. Here is the one step that made it happen.' },
    { id: 'myth', label: 'Myth bust', text: 'You do not need a big budget. Here is what actually works.' },
    { id: 'pov', label: 'POV', text: 'POV: you finally found the simple way to do this.' },
    { id: 'number', label: 'Number', text: 'Three steps. Under a minute. That is the whole routine.' },
    { id: 'confession', label: 'Confession', text: 'I almost skipped this. It is the one that held.' }
  ];
  var BODIES = [
    { id: 'demo', label: 'Product demo', timeline: '0-1s product already in hand; 1-4s show the one move; 4-6s result close-up; loop last frame to first' },
    { id: 'routine', label: 'Routine', timeline: '0-1s mid-routine; 1-4s three quick steps; 4-6s finished look, smile to camera' },
    { id: 'review', label: 'Honest review', timeline: '0-1s verdict first; 1-4s show the proof; 4-6s who it is for, who should skip' },
    { id: 'before-after', label: 'Before / after', timeline: '0-1s after shot; 1-3s before; 3-6s the change, same angle' }
  ];
  function el(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function val(id) { var e = el(id); return e ? String(e.value || '').trim() : ''; }
  function db() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } }
  function saveDb(d) { localStorage.setItem(KEY, JSON.stringify(d)); }
  function hash(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(16); }
  function receipt(kind, detail) {
    var d = db(); d.receipts = d.receipts || [];
    var r = { id: 'RCPT-INF-' + Date.now().toString(36).toUpperCase(), kind: kind, detail: detail, at: new Date().toISOString(), mode: 'SIM' };
    d.receipts.unshift(r); d.receipts = d.receipts.slice(0, 50); saveDb(d); renderReceipts(); return r;
  }
  function refuse(why) { var r = receipt('REFUSED', why); note(why + ' Receipt ' + r.id); return r; }
  /* Lane 8: real error state — refused fields carry aria-invalid until fixed. */
  function markInvalid(ids) {
    ['infName','infNiche','infAudience','infOffer','infAttest'].forEach(function (id) {
      var e = el(id); if (!e) return;
      var bad = ids.indexOf(id) >= 0;
      if (e.setAttribute && e.removeAttribute) { if (bad) e.setAttribute('aria-invalid', 'true'); else e.removeAttribute('aria-invalid'); }
    });
  }
  function note(t) { var n = el('infNote'); if (n) n.textContent = t; if (typeof notify === 'function') notify(t); }
  function unsafe(text) {
    var t = String(text || '').toLowerCase();
    return /(real person|celebrity|likeness of|underage|minor|child|teen|explicit|nude|sexual)/.test(t);
  }
  function current() { var d = db(); return (d.profiles || [])[0] || null; }

  function renderReceipts() {
    var w = el('infReceipts'); if (!w) return;
    var rs = (db().receipts || []).slice(0, 8);
    w.innerHTML = rs.length ? rs.map(function (r) {
      return '<div class="inf-row"><span>' + esc(r.kind) + ' — ' + esc(r.detail) + '</span><span class="inf-dim">' + esc(r.id) + ' · SIM</span></div>';
    }).join('') : '<div class="inf-dim">No receipts yet — create a persona to start.</div>';
  }
  function renderProfile() {
    var p = current(); var w = el('infPreview'); if (!w) return;
    var useBtn = el('infUseVtuber'); if (useBtn) { useBtn.disabled = !p; useBtn.title = p ? '' : 'Create a persona first'; }
    if (!p) { w.innerHTML = '<div class="inf-dim">Your influencer preview appears here.</div>'; return; }
    var initials = p.name.split(/\s+/).map(function (x) { return x[0] || ''; }).join('').slice(0, 2).toUpperCase();
    w.innerHTML = '<div class="inf-avatar">' + esc(initials) + '</div>' +
      '<div class="inf-pname">' + esc(p.name) + '</div>' +
      '<div class="inf-dim">' + esc(p.niche) + ' · for ' + esc(p.audience) + '</div>' +
      '<div class="inf-tags"><span>' + esc(p.body) + '</span><span>' + esc(p.voice) + '</span><span>AI-generated · disclosed</span></div>' +
      (p.persona ? '<div class="inf-dim">' + esc(p.persona) + '</div>' : '') +
      '<div class="inf-dim">Signature: ' + esc(p.signature || 'one signature accessory') + ' · Look locked once approved; only outfit/hook/body change.</div>';
  }
  function renderPlan() {
    var w = el('infPlanOut'); if (!w) return;
    var d = db(); var plan = (d.plans || [])[0];
    if (!plan) { w.innerHTML = '<div class="inf-dim">Create a persona, then build the content plan.</div>'; return; }
    w.innerHTML = plan.clips.map(function (c, i) {
      return '<div class="inf-clip"><b>Clip ' + (i + 1) + ' · ' + esc(c.hookLabel) + '</b>' +
        '<div>' + esc(c.onScreen) + '</div><div class="inf-dim">' + esc(c.timeline) + '</div>' +
        '<div class="inf-dim">Caption: ' + esc(c.caption) + '</div></div>';
    }).join('') + '<div class="inf-dim">SIM clip pack · 9:16 · captions burned after render · turn on the AI label at upload on every post (TikTok and YouTube both require it for realistic AI people)' + (plan.paid ? ' · #ad required (paid)' : '') + '.</div>';
  }
  function fillVoices() {
    var sel = el('infVoice'); if (!sel || sel._filled) return;
    if (!window.speechSynthesis) { sel.innerHTML = '<option>Browser voice unavailable</option>'; sel._filled = true; if (sel.removeAttribute) sel.removeAttribute('aria-busy'); return; }
    var vs = speechSynthesis.getVoices(); if (!vs.length) return; /* stays aria-busy: still loading */
    sel.innerHTML = vs.slice(0, 16).map(function (v, i) { return '<option value="' + i + '">' + esc(v.name) + '</option>'; }).join('');
    sel._filled = true; if (sel.removeAttribute) sel.removeAttribute('aria-busy');
  }

  window.influencerLoad = function () {
    fillVoices(); renderProfile(); renderPlan(); renderReceipts();
    ['infName','infNiche','infAudience','infOffer','infAttest'].forEach(function (id) {
      var e = el(id); if (e && e.addEventListener && !e._vtClear) { e._vtClear = true; e.addEventListener('input', function () { if (e.removeAttribute) e.removeAttribute('aria-invalid'); }); e.addEventListener('change', function () { if (e.removeAttribute) e.removeAttribute('aria-invalid'); }); }
    });
  };
  window.infPickPath = function (which) {
    var c = el('infCreate'); var b = el('infB2B');
    if (c) c.style.display = which === 'create' ? '' : 'none';
    if (b) b.style.display = which === 'b2b' ? '' : 'none';
    ['create', 'b2b'].forEach(function (k) { var btn = el('infPath-' + k); if (btn) btn.classList.toggle('on', k === which); });
  };
  window.infCreate = function () {
    var name = val('infName'), niche = val('infNiche'), audience = val('infAudience'), offer = val('infOffer');
    if (!name || !niche || !audience) { markInvalid([!name && 'infName', !niche && 'infNiche', !audience && 'infAudience'].filter(Boolean)); refuse('Persona refused — name, niche and audience are required.'); return; }
    if (unsafe(name + ' ' + niche + ' ' + audience + ' ' + offer)) { markInvalid(['infName','infNiche','infAudience','infOffer']); refuse('Persona refused — original fictional adults only; no real-person likeness, minors, or explicit content.'); return; }
    var attest = el('infAttest'); if (!attest || !attest.checked) { markInvalid(['infAttest']); refuse('Persona refused — tick the original fictional adult attestation first.'); return; }
    markInvalid([]);
    var p = { id: 'INF-' + hash(name + niche).toUpperCase(), name: name, niche: niche, audience: audience, offer: offer || niche,
      tone: val('infTone') || 'playful', body: val('infBody') || 'Glow bot body', voice: (el('infVoice') && el('infVoice').selectedOptions[0] ? el('infVoice').selectedOptions[0].textContent : 'Browser voice'),
      signature: val('infSignature'), paid: !!(el('infPaid') && el('infPaid').checked), at: new Date().toISOString(), disclosure: 'AI-generated synthetic influencer content' };
    var d = db(); d.profiles = d.profiles || []; d.profiles.unshift(p); saveDb(d);
    var r = receipt('PERSONA', p.name + ' created (' + p.id + ') — look locks on approval; generation stays BYOK/PROPOSAL');
    renderProfile(); note('Persona created ✓ receipt ' + r.id);
  };
  window.infSpeak = function () {
    var p = current(); if (!p) { refuse('Voice preview refused — create a persona first.'); return; }
    var line = 'Hi, I am ' + p.name + '. I share ' + p.niche + ' for ' + p.audience + '.';
    var n = el('infVoiceNote');
    if (window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined') {
      try { speechSynthesis.cancel(); var u = new SpeechSynthesisUtterance(line); var vs = speechSynthesis.getVoices(); var sel = el('infVoice'); if (sel && vs[+sel.value]) u.voice = vs[+sel.value]; speechSynthesis.speak(u); if (n) n.textContent = 'Speaking with your browser voice (preview).'; }
      catch (e) { if (n) n.textContent = 'Voice engine unavailable here — the plan still works.'; }
    } else if (n) n.textContent = 'No TTS in this browser — the plan still works.';
    receipt('VOICE', 'Voice preview for ' + p.name);
  };
  window.infMakeVtuber = function () {
    var p = current(); if (!p) { refuse('VTuber refused — create a persona first.'); return; }
    var persona = p.persona || (p.name + ' shares ' + p.niche + ' for ' + p.audience + '. Tone: ' + p.tone + '. Signature: ' + (p.signature || 'one signature accessory') + '.');
    var bridge = { influencerId: p.id, name: p.name, persona: persona, line: 'Hi, I am ' + p.name + '. I share ' + p.niche + ' for ' + p.audience + '.', body: p.body, voice: p.voice, scene: p.scene || 'starting', at: new Date().toISOString() };
    try { localStorage.setItem('shaddai_vtuber_persona', JSON.stringify(bridge)); } catch (e) {}
    var r = receipt('VTUBER', p.name + ' carried into VTuber Studio — persona, body and voice editable there');
    if (typeof window.vtUseInfluencerProfile === 'function') window.vtUseInfluencerProfile(p);
    if (typeof showView === 'function') showView('vtuber');
    note('VTuber ready ✓ receipt ' + r.id);
  };
  window.infPlan = function () {
    var p = current(); if (!p) { refuse('Plan refused — create a persona first.'); return; }
    var clips = HOOKS.slice(0, 4).map(function (h, i) {
      var b = BODIES[i % BODIES.length];
      var onScreen = h.text;
      var caption = onScreen + ' ' + p.name + ' · ' + p.offer + '. Follow for more ' + p.niche + '. #AIgenerated' + (p.paid ? ' #ad' : '');
      return { hook: h.id, hookLabel: h.label, body: b.id, onScreen: onScreen, timeline: b.timeline, caption: caption,
        beats: [ { startSec: 0, endSec: 3, role: 'hook', text: onScreen }, { startSec: 3, endSec: 8, role: 'demo', text: p.offer }, { startSec: 8, endSec: 12, role: 'cta', text: 'Follow for more' } ],
        renderSpec: { width: 1080, height: 1920, fps: 30, voiceOver: 'BYOK_PROVIDER' } };
    });
    var plan = { id: 'PLAN-' + hash(p.id + Date.now()).toUpperCase(), persona: p.id, clips: clips, paid: p.paid, at: new Date().toISOString(), mode: 'SIM' };
    var d = db(); d.plans = d.plans || []; d.plans.unshift(plan); saveDb(d);
    var r = receipt('CLIP-PACK', 'Content plan + 4 SIM clip plans for ' + p.name + ' — render is BYOK/PROPOSAL, nothing posted');
    renderPlan(); note('Clip pack ready ✓ receipt ' + r.id);
  };
  window.infQueueClips = function () {
    var d = db(); var plan = (d.plans || [])[0]; if (!plan) { refuse('Queue refused — build the clip pack first.'); return; }
    var q = []; try { q = JSON.parse(localStorage.getItem('shaddai_post_queue') || '[]'); } catch (e) {}
    plan.clips.forEach(function (c) {
      q.push({ id: Date.now() + Math.floor(Math.random() * 100000), text: c.caption, content: c.caption, platform: 'instagram', format: 'Instagram caption', date: new Date().toISOString().slice(0, 10), time: '', status: 'draft', hash: hash('instagram|' + c.caption), added: new Date().toLocaleTimeString(), source: 'ai-influencer', aiLabel: true, disclosure: 'AI-generated — turn on the platform AI label at upload' });
    });
    localStorage.setItem('shaddai_post_queue', JSON.stringify(q));
    var r = receipt('QUEUE-DRAFTS', plan.clips.length + ' caption draft(s) sent to Social/Reels queue — drafts only, approval still required');
    note('Drafts queued ✓ receipt ' + r.id);
  };
  window.infSaveGallery = function () {
    var p = current(); var d = db(); var plan = (d.plans || [])[0];
    if (!p || !plan) { refuse('Gallery save refused — create a persona and clip pack first.'); return; }
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#06231a"/><stop offset="1" stop-color="#0b1020"/></linearGradient></defs><rect width="1080" height="1920" fill="url(#g)"/><text x="540" y="900" font-family="Arial" font-size="92" fill="#00e5a0" text-anchor="middle">' + esc(p.name) + '</text><text x="540" y="1010" font-family="Arial" font-size="44" fill="#ffffff" text-anchor="middle">' + esc(plan.clips[0].onScreen.slice(0, 42)) + '</text><text x="540" y="1800" font-family="Arial" font-size="34" fill="#9fb8ad" text-anchor="middle">AI-generated · SIM clip pack</text></svg>';
    try {
      window.S = window.S || {}; S.media = S.media || [];
      S.media.unshift({ id: Date.now(), type: 'image', content: 'data:image/svg+xml;utf8,' + encodeURIComponent(svg), prompt: p.name + ' clip pack poster (SIM)', time: new Date().toISOString() });
      if (typeof save === 'function') save(); if (typeof renderMedia === 'function') renderMedia();
    } catch (e) {}
    var r = receipt('GALLERY', 'Clip-pack poster saved to Gallery for ' + p.name + ' (SIM poster, not a rendered video)');
    note('Saved to Gallery ✓ receipt ' + r.id);
  };
  window.infB2BSubmit = function () {
    var business = val('b2bBusiness'), contact = val('b2bContact'), email = val('b2bEmail'), phone = val('b2bPhone');
    if (!business || !contact || (!email && !phone)) { refuse('B2B request refused — business, contact, and an email or phone are required.'); return; }
    var rec = { id: 'B2B-' + hash(business + contact + Date.now()).toUpperCase(), businessName: business, contactName: contact, email: email, phone: phone,
      service: val('b2bService') || 'ai-influencer', details: val('b2bGoal'), at: new Date().toISOString(), price: 'unpriced — settled on a call' };
    var d = db(); d.b2b = d.b2b || []; d.b2b.unshift(rec); saveDb(d);
    var r = receipt('B2B-INTAKE', 'Done-for-you request saved for ' + business + ' (' + rec.service + ') — unpriced, settled on a call');
    var status = el('b2bStatus'); if (status) status.textContent = 'Saved locally ✓ receipt ' + r.id + '. Sending to the B2B intake…';
    var svcMap = { 'ai-influencer': 'custom-agents', 'ai-setup': 'custom-agents', 'vtuber-setup': 'custom-agents', 'clipper-ugc': 'content-autopilot' };
    var svcLabel = { 'ai-influencer': 'AI influencer done-for-you', 'ai-setup': 'AI setup', 'vtuber-setup': 'VTuber setup', 'clipper-ugc': 'Clipper / UGC services' }[rec.service] || rec.service;
    try {
      fetch('/api/consultancy/intake', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ businessName: business, contactName: contact, email: email, phone: phone, services: [svcMap[rec.service] || 'custom-agents'], details: '[B2B service: ' + svcLabel + '] ' + rec.details }), signal: AbortSignal.timeout(8000) })
        .then(function (res) { return res.json().catch(function () { return {}; }).then(function (j) { if (status) status.textContent = (res.ok && j.ok) ? 'B2B request received ✓ receipt ' + r.id : 'Saved locally ✓ receipt ' + r.id + ' — intake endpoint did not confirm here.'; }); })
        .catch(function () { if (status) status.textContent = 'Saved locally ✓ receipt ' + r.id + ' — intake endpoint unreachable here.'; });
    } catch (e) { if (status) status.textContent = 'Saved locally ✓ receipt ' + r.id; }
  };
  window.infImportMcp = function () {
    var t = val('infMcpImport'); if (!t) { refuse('Import refused — paste an MCP influencer export first.'); return; }
    try {
      var j = JSON.parse(t); var d = db();
      if (Array.isArray(j.profiles)) d.profiles = j.profiles.concat(d.profiles || []);
      if (Array.isArray(j.plans)) d.plans = j.plans.concat(d.plans || []);
      if (Array.isArray(j.receipts)) d.receipts = j.receipts.concat(d.receipts || []);
      if (j.vtuberPersona) { try { localStorage.setItem('shaddai_vtuber_persona', JSON.stringify(j.vtuberPersona)); } catch (e) {} }
      saveDb(d); renderProfile(); renderPlan(); renderReceipts(); note('MCP export imported ✓');
    } catch (e) { refuse('Import refused — that was not valid JSON.'); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', influencerLoad); else influencerLoad();
})();
