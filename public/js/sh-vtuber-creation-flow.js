'use strict';
/* Shaddai VTuber creation flow — clean-room rebuild (2026-12-08).
   Nothing copied from Charakuru (custom source-available v2.0; kit never
   downloaded/cloned). 7 steps in Shaddai's own words. Honest states:
   REAL = runs here today · SIM = labelled preview · BLOCKED/PROPOSAL =
   exact unbuilt piece named, fail-closed, never a fake mesh/export.
   No network calls, no charges, no key entry. Key status is read-only
   booleans from window.__SH_KEY_STATUS__ (connect-once panel owns keys).
   WIRING FLAG: mount into Media VTuber tab needs one script include +
   <div id="shVtuberCreation"> in public/index.html — flagged, not done. */
(function (root) {
  var PROPORTIONS = [
    { key: 'head', label: 'Head', min: 0.7, max: 1.4 },
    { key: 'torso', label: 'Torso', min: 0.8, max: 1.25 },
    { key: 'arms', label: 'Arms', min: 0.75, max: 1.3 },
    { key: 'legs', label: 'Legs', min: 0.75, max: 1.3 },
    { key: 'shoulders', label: 'Shoulders', min: 0.75, max: 1.35 }
  ];
  var VIEWS = ['head front','head left','head right','head back',
               'body front','body left','body right','body back'];
  var EXPRESSIONS = ['aa','ee','ih','oh','ou','happy','angry','sad',
                     'surprised','relaxed','blink','blinkLeft','blinkRight','neutral'];

  function keyStatus() {
    var s = (root && root.__SH_KEY_STATUS__) || {};
    if (!s || typeof s !== 'object') s = {};
    function one(k) {
      var v = (s[k] && typeof s[k] === 'object') ? s[k] : {};
      return { connected: v.connected === true,
               credits: (typeof v.credits === 'number' && isFinite(v.credits)) ? v.credits : null };
    }
    return { tripo: one('tripo'), meshy: one('meshy') };
  }
  /* A mesh counts as real ONLY when a backend verified it. Mock/sample/
     placeholder results (e.g. meshy-service mock URL, mock:true) and any
     unverified link are blocked — never surfaced as a real model. */
  function verifiedMesh(mesh) {
    if (!mesh || typeof mesh !== 'object' || mesh.verified !== true) return false;
    if (mesh.mock === true || mesh.sample === true) return false;
    var probe = [mesh.url, mesh.glbUrl, mesh.jobId, mesh.status, mesh.message]
      .filter(function (x) { return typeof x === 'string'; }).join(' ');
    if (/mock|sample|placeholder|fake/i.test(probe)) return false;
    var url = mesh.url || mesh.glbUrl;
    return typeof url === 'string' && url.length > 0;
  }
  function meshGate(ks) {
    if (!ks || typeof ks !== 'object' || !ks.tripo || !ks.meshy) ks = keyStatus();
    var any = ks.tripo.connected || ks.meshy.connected;
    if (!any) return { ok: false, state: 'NOT CONNECTED',
      reason: 'Connect a Tripo or Meshy key once in Connectors — it then works across dashboard tools. No key is entered here.' };
    var funded = [ks.tripo, ks.meshy].some(function (p) { return p.connected && p.credits !== null && p.credits > 0; });
    if (!funded) return { ok: false, state: 'NO CREDITS',
      reason: 'A key is connected but no provider balance above zero is reported. Generation stays off — nothing is charged or faked.' };
    return { ok: true, state: 'READY', reason: 'Connected with credits. Mesh generation still needs the backend route + your quote approval before any spend.' };
  }
  function createDraft() {
    return { kind: 'vtuber-draft', version: 1, createdAt: null,
      imageName: '', featureList: '', viewPrompts: [], mesh: null,
      proportions: { head: 1, torso: 1, arms: 1, legs: 1, shoulders: 1 },
      modelInfo: { name: '', author: '', licence: 'VRM Public License 1.0' },
      steps: { source: 'not-started', views: 'not-started', mesh: 'blocked',
        proportions: 'not-started', rigging: 'blocked', expressions: 'blocked',
        'test-export': 'not-started' } };
  }
  function viewPrompts(featureList) {
    var f = String(featureList || '').trim();
    if (!f) return [];
    return VIEWS.map(function (v) {
      return v + ' view, same character, neutral pose, plain background — keep: ' + f;
    });
  }
  function validateProportions(p) {
    var errors = [];
    if (!p || typeof p !== 'object') return { ok: false, errors: ['proportions missing'] };
    PROPORTIONS.forEach(function (d) {
      var v = p[d.key];
      if (typeof v !== 'number' || !isFinite(v) || v < d.min || v > d.max)
        errors.push(d.key + ' must be ' + d.min + '–' + d.max);
    });
    return { ok: errors.length === 0, errors: errors };
  }
  function validateModelInfo(info) {
    var errors = [];
    if (!info || !String(info.name || '').trim()) errors.push('model name required');
    if (!info || !String(info.author || '').trim()) errors.push('author required');
    return { ok: errors.length === 0, errors: errors };
  }
  /* Step catalogue with honest state, recomputed from live gates. */
  function steps(draft, ks, vrm) {
    var mg = meshGate(ks);
    var loaded = !!(vrm && vrm.state && vrm.state.status === 'loaded');
    return [
      { id: 1, key: 'source', title: 'Source image', label: 'REAL',
        note: 'Pick an image + write the features to keep. Stays on this device.' },
      { id: 2, key: 'views', title: 'Eight views', label: 'BLOCKED',
        note: 'View prompts are written for you here (real). Drawing the 8 images needs an image provider — none is picked yet, so no images are faked.' },
      { id: 3, key: 'mesh', title: 'Build the mesh', label: mg.ok ? 'PROPOSAL' : 'BLOCKED',
        note: mg.state + ' — ' + mg.reason + ' Sample or mock mesh links are blocked here and never shown as a real model.' },
      { id: 4, key: 'proportions', title: 'Proportions', label: loaded ? 'REAL' : 'SIM',
        note: loaded ? 'Sliders drive the loaded VRM live.'
                    : 'Sliders drive the labelled sample preview and save to your draft. Load a VRM and they drive the real model.' },
      { id: 5, key: 'rigging', title: 'Rigging', label: loaded ? 'REAL' : 'BLOCKED',
        note: loaded ? ('Loaded model rig: ' + (vrm.state.boneCount || '?') + ' humanoid bones, spring bones run in the stage. Rig authoring is PROPOSAL (needs the VRM writer).')
                    : 'No model loaded, so there is no rig to inspect. Rig authoring is PROPOSAL (needs the VRM writer).' },
      { id: 6, key: 'expressions', title: 'Expressions', label: loaded ? 'REAL' : 'BLOCKED',
        note: loaded ? 'Test every expression preset live on the loaded model.'
                    : 'Expression testing needs a loaded VRM. Custom expression authoring is PROPOSAL (needs the VRM writer).' },
      { id: 7, key: 'test-export', title: 'Test, export, send', label: 'PROPOSAL',
        note: 'Draft + preset export and Save to Gallery are REAL. VRM export is PROPOSAL — no VRM writer exists yet, so no fake .vrm is made. Marketplace send is gated below.' }
    ];
  }
  function marketplaceGate(draft, env) {
    env = env || {};
    if (!validateModelInfo(draft && draft.modelInfo).ok)
      return { ok: false, reason: 'Add model name + author first.' };
    if (!verifiedMesh(draft && draft.mesh) && env.hasModelFile !== true)
      return { ok: false, reason: 'No verified model file yet — a listing needs the actual model, not a draft or a sample/mock link.' };
    if (!(typeof env.price === 'number' && env.price > 0))
      return { ok: false, reason: 'Set a listing price — pricing is your call, never assumed.' };
    if (env.signedIn !== true) return { ok: false, reason: 'Sign in first.' };
    if (env.hasMarket !== true) return { ok: false, reason: 'Marketplace module not loaded on this surface.' };
    return { ok: true, reason: 'Ready to list.' };
  }
  function saveToGallery(draft, storage) {
    var info = validateModelInfo(draft && draft.modelInfo);
    if (!info.ok) return { ok: false, errors: info.errors };
    if (!validateProportions(draft.proportions).ok)
      return { ok: false, errors: ['proportions out of range'] };
    var store = storage || (root && root.localStorage);
    if (!store) return { ok: false, errors: ['no local storage on this surface'] };
    var gallery = [];
    try { gallery = JSON.parse(store.getItem('shaddai.gallery') || '[]'); } catch (e) { gallery = []; }
    if (!Array.isArray(gallery)) gallery = [];
    var entry = { name: draft.modelInfo.name.trim(), role: 'VTuber model draft',
      label: verifiedMesh(draft.mesh) ? 'Verified model draft' : 'SIM draft — no verified model file',
      mesh: verifiedMesh(draft.mesh) ? draft.mesh : null,
      emoji: '◆', kind: 'vtuber-draft', proportions: draft.proportions,
      modelInfo: draft.modelInfo, featureList: draft.featureList || '',
      createdAt: new Date().toISOString() };
    gallery.unshift(entry);
    store.setItem('shaddai.gallery', JSON.stringify(gallery));
    return { ok: true, entry: entry, count: gallery.length };
  }
  function exportDraft(draft) { /* REAL: the draft itself, honestly named.
       Unverified/mock mesh links are stripped, never exported as real. */
    var clean = JSON.parse(JSON.stringify(draft || {}));
    if (!verifiedMesh(clean.mesh)) { clean.mesh = null;
      clean.meshNote = 'No verified model file — sample/mock links are blocked, not exported.'; }
    return { filename: (String((draft.modelInfo || {}).name || 'vtuber').trim() || 'vtuber')
        .replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() + '-draft.json',
      mime: 'application/json',
      text: JSON.stringify(clean, null, 2) };
  }

  /* ---------- UI (gold/emerald medallion treatment, ship gate) ---------- */
  var CSS = '.shvc{--gold:#c9a227;--gold-hi:#ffe9a8;--emerald:var(--shui-accent,#00e5a0);--silver:#e8edf2;color-scheme:dark;font-family:Georgia,serif;color:#f3e9cf;background:radial-gradient(120% 140% at 50% 0%,#123528 0%,#08130d 60%);border:1px solid #c9a227;border-radius:18px;padding:18px;box-shadow:0 0 0 1px #0d2b1d,0 18px 50px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,215,130,.35)}'
    + '.shvc h2{margin:0 0 4px;font-size:22px;letter-spacing:.04em;color:#ffe9a8}'
    + '.shvc .sub{color:#b9d8c4;font-size:13px;margin-bottom:14px}'
    + '.shvc .keys{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px}'
    + '.shvc .key{flex:1;min-width:180px;border:1px solid #2e7d5b;border-radius:12px;padding:10px 12px;background:linear-gradient(160deg,rgba(20,60,42,.9),rgba(6,20,13,.9))}'
    + '.shvc .key b{color:#ffe9a8}.shvc .st{font-size:11px;letter-spacing:.12em}'
    + '.shvc .step{border:1px solid rgba(201,162,39,.45);border-radius:14px;padding:12px 14px;margin:10px 0;background:linear-gradient(165deg,rgba(16,44,31,.85),rgba(5,16,10,.92))}'
    + '.shvc .step h3{margin:0;font-size:16px;color:#ffe9a8;display:flex;gap:10px;align-items:center}'
    + '.shvc .medal{width:30px;height:30px;flex:0 0 30px;border-radius:50%;display:grid;place-items:center;color:#08130d;font-weight:bold;background:radial-gradient(circle at 35% 30%,#fff3c4,#c9a227 55%,#7a5c10);border:2px solid var(--silver);box-shadow:0 0 0 1px #7a5c10,0 0 12px rgba(0,229,160,.5),inset 0 0 0 2px rgba(8,19,13,.35)}'
    + '.shvc .tag{margin-left:auto;font-size:10px;letter-spacing:.14em;padding:3px 9px;border-radius:4px;border:1px solid #2e7d5b;color:#7dffc4}'
    + '.shvc .tag.bad{border-color:#8a6d1f;color:#ffd76a}.shvc .note{color:#cfe6d6;font-size:13px;margin:8px 0}'
    + '.shvc button{background:linear-gradient(180deg,#1d5c3e,#0d3524);color:#ffe9a8;border:1px solid #c9a227;border-radius:10px;padding:8px 14px;cursor:pointer;font-family:inherit}'
    + '.shvc button:disabled{opacity:.45;cursor:not-allowed}'
    + '.shvc input[type=text],.shvc textarea{width:100%;box-sizing:border-box;background:#06120b;color:#f3e9cf;border:1px solid #2e7d5b;border-radius:10px;padding:8px;margin:4px 0}'
    + '.shvc .views{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}'
    + '.shvc .view{aspect-ratio:3/4;border:1px dashed rgba(201,162,39,.6);border-radius:10px;display:grid;place-items:center;text-align:center;font-size:11px;color:#b9d8c4;padding:6px}'
    + '.shvc .stage{position:relative;border:1px solid #2e7d5b;border-radius:14px;min-height:190px;padding-top:36px;display:grid;place-items:center;background:radial-gradient(80% 90% at 50% 20%,#17402c,#050f09)}'
    + '.shvc .sample{position:absolute;z-index:2;top:8px;left:8px;font-size:10px;letter-spacing:.14em;color:#08130d;background:#ffd76a;border-radius:4px;padding:3px 9px;font-weight:bold}'
    + '.shvc .sil{width:110px;height:170px;background:linear-gradient(180deg,#eafff2,#7dffc4 34%,#2e7d5b 72%,#0d3524);clip-path:polygon(38% 0,62% 0,66% 14%,88% 24%,96% 58%,84% 60%,78% 40%,74% 100%,58% 100%,50% 62%,42% 100%,26% 100%,22% 40%,16% 60%,4% 58%,12% 24%,34% 14%);filter:drop-shadow(0 0 18px rgba(46,255,170,.55));transition:transform .15s}'+'.shvc input[type=file]::file-selector-button{background:linear-gradient(180deg,#1d5c3e,#0d3524);color:#ffe9a8;border:1px solid #c9a227;border-radius:8px;padding:6px 12px;font-family:inherit;cursor:pointer}'
    + '.shvc label.sl{display:flex;align-items:center;gap:10px;font-size:13px;margin:6px 0}'
    + '.shvc label.sl span{width:86px;color:#ffe9a8}.shvc input[type=range]{flex:1;accent-color:#c9a227}'
    + '.shvc button:focus-visible,.shvc input:focus-visible,.shvc textarea:focus-visible{outline:2px solid var(--emerald);outline-offset:2px}'
    + '.shvc .row{display:flex;gap:10px;flex-wrap:wrap;margin-top:10px}.shvc .msg{font-size:13px;color:#7dffc4;margin-top:8px;min-height:18px}';

  function mount(container, opts) {
    opts = opts || {};
    var doc = container && container.ownerDocument;
    if (!doc) return null;
    var draft = opts.draft || createDraft();
    var vrm = opts.vrm || root.ShVtuberVRM || null;
    var ks = keyStatus();
    if (!doc.getElementById('shvc-css')) {
      var st = doc.createElement('style'); st.id = 'shvc-css'; st.textContent = CSS;
      doc.head.appendChild(st);
    }
    container.className = 'shvc';
    container.replaceChildren(); /* DOM only — user text always via textContent */
    function el(tag, cls, text) {
      var e = doc.createElement(tag); if (cls) e.className = cls;
      if (text != null) e.textContent = text; return e;
    }
    container.appendChild(el('h2', null, 'Create your VTuber'));
    container.appendChild(el('div', 'sub',
      'Seven easy steps, in the dashboard. Every step says plainly what runs today — nothing is faked.'));
    var keys = el('div', 'keys');
    [['Tripo', ks.tripo], ['Meshy', ks.meshy]].forEach(function (pair) {
      var k = el('div', 'key');
      k.appendChild(el('b', null, pair[0] + ' key '));
      k.appendChild(el('span', 'st', pair[1].connected
        ? ('CONNECTED' + (pair[1].credits === null ? ' · balance unknown' : ' · credits ' + pair[1].credits))
        : 'NOT CONNECTED'));
      k.appendChild(el('div', 'note', 'Connect once in Connectors; usable across dashboard tools. Keys are never entered here.'));
      keys.appendChild(k);
    });
    container.appendChild(keys);

    var msg = el('div', 'msg'); msg.setAttribute('role', 'status');
    var catalog = steps(draft, ks, vrm);
    var bodies = {};
    catalog.forEach(function (s) {
      var box = el('section', 'step'); box.dataset.step = s.key;
      var h = el('h3');
      h.appendChild(el('span', 'medal', String(s.id)));
      h.appendChild(el('span', null, s.title));
      h.appendChild(el('span', 'tag' + (s.label === 'REAL' ? '' : ' bad'), s.label));
      box.appendChild(h);
      box.appendChild(el('p', 'note', s.note));
      var body = el('div'); box.appendChild(body); bodies[s.key] = body;
      container.appendChild(box);
    });
    container.appendChild(msg);
    function say(t) { msg.textContent = t; }

    /* 1 source */
    var file = el('input'); file.type = 'file'; file.accept = 'image/*';
    file.setAttribute('aria-label', 'Source image');
    var img = el('img'); img.alt = 'Your source image preview';
    img.style.cssText = 'max-width:180px;border-radius:12px;display:none;margin-top:8px';
    var feats = el('textarea'); feats.rows = 2;
    feats.placeholder = 'Features to keep — hair, outfit, colours, proportions, face…';
    feats.setAttribute('aria-label', 'Features to keep');
    file.addEventListener('change', function () {
      var f = file.files && file.files[0]; if (!f) return;
      if (!/^image\//.test(f.type || '') || f.size > 15 * 1024 * 1024) {
        file.value = ''; say('Not picked: choose an image under 15 MB.'); return; }
      draft.imageName = f.name; draft.steps.source = 'done';
      var r = new root.FileReader();
      r.onload = function () { img.src = r.result; img.style.display = 'block'; };
      r.readAsDataURL(f); say('Image picked — it stays on this device.');
    });
    feats.addEventListener('input', function () { draft.featureList = feats.value; });
    bodies.source.append(file, img, feats);

    /* 2 views */
    var grid = el('div', 'views');
    VIEWS.forEach(function (v) { grid.appendChild(el('div', 'view', v + ' — not drawn yet')); });
    var promptsBtn = el('button', null, 'Write my 8 view prompts');
    var promptOut = el('textarea'); promptOut.rows = 8; promptOut.readOnly = true;
    promptOut.setAttribute('aria-label', 'Eight view prompts');
    promptsBtn.addEventListener('click', function () {
      draft.viewPrompts = viewPrompts(draft.featureList);
      promptOut.value = draft.viewPrompts.join('\n');
      say(draft.viewPrompts.length
        ? '8 prompts written. Drawing them needs an image provider — BLOCKED, not faked.'
        : 'Write the features to keep in step 1 first.');
    });
    bodies.views.append(grid, promptsBtn, promptOut);

    /* 3 mesh */
    var mg = meshGate(ks);
    var meshBtn = el('button', null, 'Build mesh (' + mg.state + ')');
    meshBtn.disabled = true; /* backend route unbuilt — always fail-closed here */
    meshBtn.title = mg.reason;
    bodies.mesh.appendChild(meshBtn);
    bodies.mesh.appendChild(el('div', 'note',
      verifiedMesh(draft.mesh) ? 'Verified model file on this draft.'
        : 'No verified model file. Any sample/mock mesh link is BLOCKED and will not be shown, saved, exported, or listed as real.'));

    /* 4 proportions + sample stage */
    var stage = el('div', 'stage');
    var loaded = !!(vrm && vrm.state && vrm.state.status === 'loaded');
    stage.appendChild(el('span', 'sample', loaded ? 'YOUR MODEL' : 'SAMPLE MODEL · SIM PREVIEW'));
    var sil = el('div', 'sil'); sil.setAttribute('aria-hidden', 'true');
    stage.appendChild(sil);
    bodies.proportions.appendChild(stage);
    function paintSil() {
      var p = draft.proportions;
      sil.style.transform = 'scale(' + (p.shoulders * 0.6 + p.head * 0.4).toFixed(3) + ','
        + ((p.torso + p.legs) / 2).toFixed(3) + ')';
    }
    PROPORTIONS.forEach(function (d) {
      var lab = el('label', 'sl');
      lab.appendChild(el('span', null, d.label));
      var s = el('input'); s.type = 'range'; s.min = d.min; s.max = d.max;
      s.step = 0.01; s.value = draft.proportions[d.key]; s.dataset.prop = d.key;
      s.setAttribute('aria-label', d.label + ' proportion');
      s.addEventListener('input', function () {
        draft.proportions[d.key] = parseFloat(s.value);
        draft.steps.proportions = 'done'; paintSil();
        if (loaded && typeof vrm.setProportion === 'function')
          vrm.setProportion(d.key, draft.proportions[d.key]);
      });
      lab.appendChild(s); bodies.proportions.appendChild(lab);
    });
    var reset = el('button', null, 'Reset proportions');
    reset.addEventListener('click', function () {
      draft.proportions = { head: 1, torso: 1, arms: 1, legs: 1, shoulders: 1 };
      draft.steps.proportions = 'not-started'; paintSil();
      bodies.proportions.querySelectorAll('input[type=range]').forEach(function (s) { s.value = 1; });
      if (loaded && typeof vrm.resetProportions === 'function') vrm.resetProportions();
    });
    bodies.proportions.appendChild(reset); paintSil();

    /* 5 rigging / 6 expressions */
    bodies.rigging.appendChild(el('div', 'note', loaded
      ? 'Bones: ' + (vrm.state.boneCount || '?') + ' · spring-bone sway runs in the stage.'
      : 'Load a VRM in the stage to inspect its rig.'));
    EXPRESSIONS.forEach(function (name) {
      var b = el('button', null, name); b.disabled = !loaded;
      b.addEventListener('click', function () {
        if (vrm && typeof vrm.setExpression === 'function') vrm.setExpression(name, 0.85);
      });
      bodies.expressions.appendChild(b);
    });

    /* 7 test/export/send */
    ['name', 'author'].forEach(function (k) {
      var inp = el('input'); inp.type = 'text'; inp.dataset.info = k;
      inp.placeholder = k === 'name' ? 'Model name' : 'Author';
      inp.setAttribute('aria-label', inp.placeholder);
      inp.addEventListener('input', function () { draft.modelInfo[k] = inp.value; });
      bodies['test-export'].appendChild(inp);
    });
    var row = el('div', 'row');
    var saveBtn = el('button', null, 'Save to Gallery');
    saveBtn.addEventListener('click', function () {
      var r = saveToGallery(draft);
      say(r.ok ? ('Saved to Gallery — “' + r.entry.name + '” (' + r.count + ' in Gallery).')
               : ('Not saved: ' + r.errors.join('; ')));
    });
    var expBtn = el('button', null, 'Export draft + preset');
    expBtn.addEventListener('click', function () {
      var out = exportDraft(draft);
      var a = doc.createElement('a');
      a.href = root.URL.createObjectURL(new root.Blob([out.text], { type: out.mime }));
      a.download = out.filename; a.click(); setTimeout(function () { root.URL.revokeObjectURL(a.href); }, 1000);
      say('Draft exported as ' + out.filename + '. VRM export is PROPOSAL — no writer yet.');
    });
    var vrmBtn = el('button', null, 'Export VRM (PROPOSAL)');
    vrmBtn.disabled = true; vrmBtn.title = 'No VRM writer exists yet — never a fake .vrm.';
    var mktBtn = el('button', null, 'Send to Marketplace');
    mktBtn.addEventListener('click', function () {
      var g = marketplaceGate(draft, { hasModelFile: false, price: null,
        signedIn: !!(root.localStorage && root.localStorage.getItem('shd_signed_in')),
        hasMarket: !!(root.market && root.market.createListing) });
      say(g.ok ? 'Ready to list.' : ('Not sent: ' + g.reason));
    });
    row.append(saveBtn, expBtn, vrmBtn, mktBtn);
    bodies['test-export'].appendChild(row);

    return { draft: draft, steps: catalog, meshGate: mg, say: say };
  }

  root.ShVtuberCreationFlow = { PROPORTIONS: PROPORTIONS, VIEWS: VIEWS,
    EXPRESSIONS: EXPRESSIONS, keyStatus: keyStatus, meshGate: meshGate,
    createDraft: createDraft, viewPrompts: viewPrompts,
    validateProportions: validateProportions, validateModelInfo: validateModelInfo,
    steps: steps, verifiedMesh: verifiedMesh, marketplaceGate: marketplaceGate, saveToGallery: saveToGallery,
    exportDraft: exportDraft, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ShVtuberCreationFlow;
})(typeof window !== 'undefined' ? window : globalThis);
