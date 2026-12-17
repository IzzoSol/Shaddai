/*
 * Shaddai Voice Studio dashboard UI.
 * Original dashboard code. It uses the pure planner in voice-studio-core.js,
 * decodes user audio locally in the browser for take checks, and only uses
 * browser speech output for narration when the browser provides it.
 */
(function () {
  'use strict';

  var state = {
    ready: false,
    reference: null,
    referenceInput: null,
    chunks: null,
    recipe: null,
    recorder: null,
    recordChunks: [],
    recordStream: null,
    goal: 'narrate'
  };

  var GOAL_COPY = {
    narrate: {
      hint: 'Add the words to say. Browser narration can speak here when your browser has system voices.',
      wordsLabel: 'Words to say',
      wordsHint: 'Paste the words. Timing checks stay in Details unless a line needs fixing.',
      voiceHint: 'A voice take is optional for narration.',
      needsConsent: false
    },
    dub: {
      hint: 'Add the lines and a voice take. Timed lines live in Details if you need exact windows.',
      wordsLabel: 'Lines to dub',
      wordsHint: 'Paste the lines. Open Details only if each line must fit a time window.',
      voiceHint: 'Add the voice take for the track. Permission is required.',
      needsConsent: true
    },
    transcribe: {
      hint: 'Add speech audio. Shaddai will plan the transcription job and say what runtime it needs.',
      wordsLabel: 'Notes (optional)',
      wordsHint: 'Words are optional here. The voice take is the main input.',
      voiceHint: 'Record or choose the speech to transcribe.',
      needsConsent: false
    },
    design: {
      hint: 'Describe the voice style in plain words. Generation still needs a local runtime or your key.',
      wordsLabel: 'Voice style',
      wordsHint: 'Describe the voice you want, for example warm, clear, and calm.',
      voiceHint: 'A voice take is optional for design planning.',
      needsConsent: false
    },
    clone: {
      hint: 'Add a clean voice take and confirm permission. Clone jobs stay blocked without permission.',
      wordsLabel: 'Words for the cloned voice',
      wordsHint: 'Add the words the cloned voice should say.',
      voiceHint: 'Record or choose a clean take from the voice owner.',
      needsConsent: true
    }
  };

  function core() { return window.SHDVoiceStudioCore; }
  function el(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmt(value, suffix) {
    if (value == null || value === '') return '—';
    return String(value) + (suffix || '');
  }
  function setStatus(text) {
    var node = el('vsStatus');
    if (node) node.textContent = text || '';
  }
  function setGoal(goal) {
    if (!GOAL_COPY[goal]) goal = 'narrate';
    state.goal = goal;
    var copy = GOAL_COPY[goal];
    var select = el('vsRecipeGoal');
    if (select) select.value = goal;
    Array.prototype.forEach.call(document.querySelectorAll('[data-vs-goal]'), function (card) {
      var active = card.getAttribute('data-vs-goal') === goal;
      card.classList.toggle('active', active);
      card.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    var hint = el('vsGoalHint'); if (hint) hint.textContent = copy.hint;
    var wordsLabel = el('vsWordsLabel'); if (wordsLabel) wordsLabel.textContent = copy.wordsLabel;
    var wordsHint = el('vsWordsHint'); if (wordsHint) wordsHint.textContent = copy.wordsHint;
    var voiceHint = el('vsVoiceHint'); if (voiceHint) voiceHint.textContent = copy.voiceHint;
    var gate = el('vsConsentGate'); if (gate) gate.hidden = !copy.needsConsent;
    setStatus('Ready. Add what this job needs, then press Check & build my plan.');
  }
  function openDetails(id) {
    var node = el(id);
    if (node) node.open = true;
    return node;
  }
  function focusNext(kind) {
    if (kind === 'consent') {
      var gate = el('vsConsentGate'); if (gate) gate.hidden = false;
      var box = el('vsConsent'); if (box) { box.focus(); box.scrollIntoView({ block: 'center' }); }
      return;
    }
    if (kind === 'voice') {
      var rec = el('vsRecordBtn'); if (rec) { rec.focus(); rec.scrollIntoView({ block: 'center' }); }
      return;
    }
    if (kind === 'timing') {
      openDetails('vsTimingDetails');
      var timed = el('vsTimedText'); if (timed) { timed.focus(); timed.scrollIntoView({ block: 'center' }); }
      return;
    }
    if (kind === 'details') {
      var details = openDetails('vsRecipeDetails'); if (details) details.scrollIntoView({ block: 'center' });
      return;
    }
    var words = el('vsChunkText'); if (words) { words.focus(); words.scrollIntoView({ block: 'center' }); }
  }
  function laneBadge(lane) {
    if (lane.defaultLane) return '<span class="vs-badge">Start here</span>';
    if (lane.requiresKey) return '<span class="vs-badge gold">Your key only</span>';
    return '<span class="vs-badge soft">Your runtime</span>';
  }
  function renderLanes() {
    var host = el('vsLanes');
    if (!host || !core()) return;
    host.innerHTML = core().listLanes().lanes.map(function (lane) {
      return '<article class="vs-lane' + (lane.defaultLane ? ' default' : '') + '">' +
        '<div class="vs-lane-top"><h3>' + esc(lane.name) + '</h3>' + laneBadge(lane) + '</div>' +
        '<div class="vs-meta">' +
          '<div><b>Ready?</b>' + esc(lane.readiness) + '</div>' +
          '<div><b>Cost</b>' + esc(lane.costLabel) + '</div>' +
          '<div><b>Can do</b>' + esc(lane.capabilities.join(', ')) + '</div>' +
          '<div><b>Commercial use</b>' + esc(lane.commercialLabel) + '</div>' +
          '<div><b>Weights</b>' + esc(lane.weightsLicense) + '</div>' +
          '<div><b>Consent / key</b>' + esc((lane.requiresConsent ? 'Consent needed' : 'No voice consent gate') + ' · ' + (lane.requiresKey ? 'Key in secure vault' : 'No key')) + '</div>' +
        '</div>' +
        '<div class="vs-lane-note">' + esc(lane.notes) + '</div>' +
      '</article>';
    }).join('');
    var summary = el('vsLaneSummary');
    if (summary) {
      var start = core().listLanes().lanes.filter(function (lane) { return lane.defaultLane; })[0];
      summary.textContent = (start ? start.name + ' starts by default. ' : '') + 'Browser and local planning cost 0 Sparks. Cloud voice is your key only, never the default.';
    }
    var select = el('vsRecipeLane');
    if (select) {
      select.innerHTML = core().listLanes().lanes.map(function (lane) {
        return '<option value="' + esc(lane.id) + '"' + (lane.defaultLane ? ' selected' : '') + '>' + esc(lane.name) + ' — ' + esc(lane.costLabel) + '</option>';
      }).join('');
    }
  }
  function renderReference(result) {
    var out = el('vsTakeOut');
    if (!out) return;
    if (!result || !result.ok) {
      out.className = 'vs-out on';
      out.innerHTML = '<div class="vs-simple-verdict blocked">Add a voice take</div><p class="vs-simple-next">' + esc(result && result.message ? result.message : 'Record a short clean take or choose an audio file.') + '</p>';
      return;
    }
    var stats = result.stats || {};
    var pitch = result.pitch || {};
    var plain = result.verdict === 'ready'
      ? 'This take is ready to use.'
      : result.verdict === 'review'
        ? 'This take can work, but review it first.'
        : 'Record another take before using this voice.';
    var next = result.fixes && result.fixes.length ? result.fixes[0] : 'Next: press Check & build my plan.';
    var fixes = result.fixes && result.fixes.length
      ? '<ul class="vs-list">' + result.fixes.map(function (fix) { return '<li>' + esc(fix) + '</li>'; }).join('') + '</ul>'
      : '<p class="vs-note">No fixes needed from the checks that ran.</p>';
    out.className = 'vs-out on';
    out.innerHTML =
      '<div class="vs-simple-verdict ' + esc(result.verdict) + '">' + esc(plain) + '</div>' +
      '<p class="vs-simple-next">' + esc(next) + '</p>' +
      '<details class="vs-details"><summary>Details</summary><div class="vs-details-body">' +
        '<div class="vs-score"><span class="vs-score-num">' + esc(result.score) + '</span><span class="vs-verdict ' + esc(result.verdict) + '">' + esc(result.verdictLabel) + '</span></div>' +
        '<div class="vs-stats">' +
          '<div class="vs-stat"><b>' + fmt(stats.durationSec, 's') + '</b><span>Length</span></div>' +
          '<div class="vs-stat"><b>' + fmt(stats.peak) + '</b><span>Peak level</span></div>' +
          '<div class="vs-stat"><b>' + fmt(stats.clippingRatio) + '</b><span>Clipping</span></div>' +
          '<div class="vs-stat"><b>' + fmt(stats.silenceRatio) + '</b><span>Silence</span></div>' +
          '<div class="vs-stat"><b>' + fmt(pitch.voicedRatio) + '</b><span>Pitch coverage</span></div>' +
          '<div class="vs-stat"><b>' + fmt(pitch.pitchMadSemitones) + '</b><span>Pitch steadiness</span></div>' +
        '</div>' + fixes +
      '</div></details>';
  }
  function analyzeSamples(samples, sampleRate, purpose) {
    if (!core()) return null;
    var pitchFrames = core().estimatePitchFrames(samples, sampleRate);
    var input = { samples: samples, sampleRate: sampleRate, pitchFrames: pitchFrames, purpose: purpose || 'reference' };
    var result = core().analyzeReference(input);
    state.reference = result;
    state.referenceInput = { stats: result && result.stats ? result.stats : null, pitchFrames: pitchFrames, sampleRate: sampleRate };
    renderReference(result);
    setStatus(result && result.ok ? 'Take checked on this device. Nothing was uploaded.' : 'Take check needs audio first.');
    return result;
  }
  function monoFromBuffer(buffer) {
    var length = buffer.length;
    var mono = new Float32Array(length);
    for (var c = 0; c < buffer.numberOfChannels; c++) {
      var data = buffer.getChannelData(c);
      for (var i = 0; i < length; i++) mono[i] += data[i] / buffer.numberOfChannels;
    }
    return { samples: mono, sampleRate: buffer.sampleRate };
  }
  async function decodeAudio(arrayBuffer) {
    var AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) throw new Error('This browser cannot decode audio here. Try a current browser or use the planner tools.');
    var ctx = new AudioCtor();
    try {
      var buffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
      return monoFromBuffer(buffer);
    } finally {
      if (ctx.close) ctx.close().catch(function () {});
    }
  }
  async function handleFile(file) {
    if (!file) return;
    setStatus('Reading take on this device…');
    try {
      var decoded = await decodeAudio(await file.arrayBuffer());
      analyzeSamples(decoded.samples, decoded.sampleRate, 'reference');
    } catch (err) {
      renderReference({ ok: false, message: 'That file could not be decoded in this browser. Try WAV, MP3, M4A, or record a take here.' });
      setStatus('Audio decode stopped before any upload.');
    }
  }
  async function startRecording() {
    var btn = el('vsRecordBtn');
    if (state.recorder && state.recorder.state === 'recording') {
      state.recorder.stop();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      renderReference({ ok: false, message: 'Recording is not available in this browser. Drop an audio file instead.' });
      return;
    }
    try {
      state.recordStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      state.recordChunks = [];
      state.recorder = new MediaRecorder(state.recordStream);
      state.recorder.ondataavailable = function (event) { if (event.data && event.data.size) state.recordChunks.push(event.data); };
      state.recorder.onstop = async function () {
        if (btn) btn.textContent = 'Record take';
        if (state.recordStream) state.recordStream.getTracks().forEach(function (track) { track.stop(); });
        try {
          var blob = new Blob(state.recordChunks, { type: state.recorder.mimeType || 'audio/webm' });
          var decoded = await decodeAudio(await blob.arrayBuffer());
          analyzeSamples(decoded.samples, decoded.sampleRate, 'reference');
        } catch (err) {
          renderReference({ ok: false, message: 'The recording could not be decoded here. Drop an audio file instead.' });
        }
      };
      state.recorder.start();
      if (btn) btn.textContent = 'Stop recording';
      setStatus('Recording on this device. Press Stop when the take is done.');
    } catch (err) {
      renderReference({ ok: false, message: 'Microphone access was not granted. Drop an audio file instead.' });
    }
  }
  function renderChunks(result) {
    var out = el('vsChunkOut');
    if (!out) return;
    if (!result || !result.ok) {
      out.className = 'vs-out on';
      out.innerHTML = '<div class="vs-simple-verdict blocked">Add your words</div><p class="vs-simple-next">' + esc(result && result.message ? result.message : 'Paste the words, then press Check & build my plan.') + '</p>';
      return;
    }
    var plain = result.overruns
      ? 'Some lines are too long for their time.'
      : 'Timing looks good.';
    var next = result.overruns
      ? 'Next: shorten the marked lines in Details, or give them more time.'
      : 'Next: press Check & build my plan.';
    var summary = result.mode === 'segments'
      ? result.chunks.length + ' timed segment(s) · ' + result.overruns + ' overrun(s)'
      : result.chunks.length + ' chunk(s) · about ' + result.totalSec + 's at ' + result.wordsPerMinute + ' words/min';
    out.className = 'vs-out on';
    out.innerHTML = '<div class="vs-simple-verdict ' + (result.overruns ? 'blocked' : 'ready') + '">' + esc(plain) + '</div>' +
      '<p class="vs-simple-next">' + esc(next) + '</p>' +
      '<details class="vs-details"><summary>Details</summary><div class="vs-details-body">' +
      '<div class="vs-score"><span class="vs-verdict ' + (result.overruns ? 'blocked' : 'ready') + '">' + esc(summary) + '</span></div>' +
      result.chunks.map(function (chunk) {
        var timing = chunk.windowSec != null
          ? 'Window ' + chunk.windowSec + 's · speech ' + chunk.speechSec + 's' + (chunk.overrunSec ? ' · over by ' + chunk.overrunSec + 's' : '')
          : 'Starts ' + chunk.startSec + 's · speech ' + chunk.speechSec + 's · pause ' + chunk.pauseAfterSec + 's';
        return '<div class="vs-chunk"><div class="vs-chunk-top"><span>' + esc(chunk.receipt || chunk.id) + '</span><span>' + esc(timing) + '</span><span class="vs-fit ' + esc(chunk.fit || 'fits') + '">' + esc(chunk.fit || 'fits') + '</span></div><p>' + esc(chunk.text) + '</p></div>';
      }).join('') + '</div></details>';
  }
  function planChunksFromForm() {
    if (!core()) return null;
    var timed = el('vsTimedText') ? el('vsTimedText').value.trim() : '';
    var segments = timed ? core().parseTimedSegments(timed) : [];
    var result = core().chunkNarration({
      text: el('vsChunkText') ? el('vsChunkText').value : '',
      segments: segments,
      wordsPerMinute: Number(el('vsWpm') && el('vsWpm').value),
      maxChunkSec: Number(el('vsMaxChunk') && el('vsMaxChunk').value)
    });
    state.chunks = result;
    renderChunks(result);
    setStatus(result && result.ok ? 'Chunk plan ready. Receipt ids are shown with each chunk.' : 'Chunk plan needs text or timed lines.');
    return result;
  }
  function nextActionFor(result) {
    if (!result) return { label: 'Add what this job needs', kind: 'words' };
    if (result.ok && result.generation && result.generation.canGenerateHere) return { label: 'Speak it now', kind: 'speak' };
    if (result.ok) return { label: 'See the plan details', kind: 'details' };
    var text = (result.blockers || []).join(' ').toLowerCase();
    if (text.indexOf('permission') >= 0) return { label: 'Confirm permission', kind: 'consent' };
    if (text.indexOf('reference take') >= 0 || text.indexOf('quality gate') >= 0) return { label: 'Record a better take', kind: 'voice' };
    if (text.indexOf('overrun') >= 0 || text.indexOf('shorten') >= 0) return { label: 'Fix the timing', kind: 'timing' };
    if (text.indexOf('byok') >= 0 || text.indexOf('commercial') >= 0 || text.indexOf('lane') >= 0) return { label: 'Open voice choices', kind: 'details' };
    return { label: 'Fix this', kind: 'words' };
  }
  function renderRecipe(result) {
    var out = el('vsRecipeOut');
    if (!out) return;
    if (!result || (!result.ok && !result.blockers)) {
      out.className = 'vs-out on';
      out.innerHTML = '<div class="vs-simple-verdict blocked">Not checked yet</div><p class="vs-simple-next">' + esc(result && result.message ? result.message : 'Pick a job, add what it needs, then press Check & build my plan.') + '</p>';
      return;
    }
    var blockers = result.blockers && result.blockers.length
      ? '<ul class="vs-list blockers">' + result.blockers.map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul>'
      : '<p class="vs-note">No blockers from the checks that ran.</p>';
    var warnings = result.warnings && result.warnings.length
      ? '<ul class="vs-list">' + result.warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>' : '';
    var steps = (result.steps || []).map(function (step, i) {
      return '<div class="vs-step-row"><span class="vs-step-dot">' + (i + 1) + '</span><span>' + esc(step.label) + '</span><em>' + esc(step.state) + '</em></div>';
    }).join('');
    var action = nextActionFor(result);
    var plain = result.ok ? 'Ready.' : 'Needs one thing first.';
    var nextText = result.ok
      ? (result.generation && result.generation.canGenerateHere ? 'Your plan is ready and can speak here.' : 'Your plan is ready. Generation still needs the runtime or key named in Details.')
      : (result.blockers && result.blockers[0] ? result.blockers[0] : 'Fix the item below, then check again.');
    var stop = result.generation && result.generation.canGenerateHere && result.ok
      ? '<button type="button" class="vs-btn" id="vsStopSpeakBtn">Stop speech</button>' : '';
    out.className = 'vs-out on';
    out.innerHTML =
      '<div class="vs-simple-verdict ' + (result.ok ? 'ready' : 'blocked') + '">' + esc(plain) + '</div>' +
      '<p class="vs-simple-next">' + esc(nextText) + '</p>' +
      '<div class="vs-cost"><b>Cost before any charge: ' + esc(result.cost.label) + '.</b></div>' +
      '<div class="vs-actions" style="margin-top:12px"><button type="button" class="vs-btn primary vs-next-main" id="vsNextBtn">' + esc(action.label) + '</button>' + stop + '</div>' +
      '<details class="vs-details"><summary>Details</summary><div class="vs-details-body">' +
        '<div class="vs-score"><span class="vs-verdict ' + (result.ok ? 'ready' : 'blocked') + '">' + (result.ok ? 'Recipe ready' : 'Recipe blocked') + '</span><span class="vs-verdict soft">' + esc(result.goalLabel || result.goal) + '</span></div>' +
        blockers + warnings +
        '<div class="vs-cost"><b>Cost before any charge: ' + esc(result.cost.label) + '.</b> ' + esc(result.cost.note) + '</div>' +
        '<div class="vs-steps">' + steps + '</div>' +
      '</div></details>';
    var nextBtn = el('vsNextBtn');
    if (nextBtn) nextBtn.addEventListener('click', function () {
      if (action.kind === 'speak') speakFirstChunk();
      else focusNext(action.kind);
    });
    var stopBtn = el('vsStopSpeakBtn');
    if (stopBtn) stopBtn.addEventListener('click', function () { if (window.speechSynthesis) window.speechSynthesis.cancel(); });
  }
  function buildRecipeFromForm() {
    if (!core()) return null;
    var timed = el('vsTimedText') ? el('vsTimedText').value.trim() : '';
    var segments = timed ? core().parseTimedSegments(timed) : [];
    var result = core().recipePlan({
      goal: el('vsRecipeGoal') ? el('vsRecipeGoal').value : state.goal,
      laneId: el('vsRecipeLane') ? el('vsRecipeLane').value : 'browser-voice-lab',
      consent: !!(el('vsConsent') && el('vsConsent').checked),
      commercialUse: !!(el('vsCommercial') && el('vsCommercial').checked),
      byok: !!(el('vsByok') && el('vsByok').checked),
      reference: state.referenceInput || undefined,
      text: el('vsChunkText') ? el('vsChunkText').value : '',
      segments: segments,
      wordsPerMinute: Number(el('vsWpm') && el('vsWpm').value),
      maxChunkSec: Number(el('vsMaxChunk') && el('vsMaxChunk').value)
    });
    state.recipe = result;
    if (result && result.chunks) { state.chunks = result.chunks; renderChunks(result.chunks); }
    renderRecipe(result);
    setStatus(result && result.ok ? 'Ready. Cost is shown before any charge.' : 'Needs one thing first. The next step is shown below.');
    return result;
  }
  function speakFirstChunk() {
    var text = '';
    if (state.chunks && state.chunks.ok && state.chunks.chunks.length) text = state.chunks.chunks[0].text;
    if (!text && el('vsChunkText')) text = el('vsChunkText').value.trim();
    if (!text) { setStatus('Add narration text before speaking.'); return; }
    if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
      setStatus('Browser speech is not available in this browser. The plan is still ready for a local runtime or your key.');
      return;
    }
    window.speechSynthesis.cancel();
    var utter = new SpeechSynthesisUtterance(text);
    window.speechSynthesis.speak(utter);
    setStatus('Speaking with the browser voice on this device. Cost: 0 Sparks.');
  }
  function bind() {
    var file = el('vsTakeFile');
    if (file) file.addEventListener('change', function () { handleFile(file.files && file.files[0]); });
    var record = el('vsRecordBtn');
    if (record) record.addEventListener('click', startRecording);
    var chunkBtn = el('vsChunkBtn');
    if (chunkBtn) chunkBtn.addEventListener('click', planChunksFromForm);
    var recipeBtn = el('vsRecipeBtn');
    if (recipeBtn) recipeBtn.addEventListener('click', buildRecipeFromForm);
    Array.prototype.forEach.call(document.querySelectorAll('[data-vs-goal]'), function (card) {
      card.addEventListener('click', function () { setGoal(card.getAttribute('data-vs-goal')); });
    });
    var goalSelect = el('vsRecipeGoal');
    if (goalSelect) goalSelect.addEventListener('change', function () { setGoal(goalSelect.value); });
    var drop = el('vsDrop');
    if (drop) {
      drop.addEventListener('dragover', function (event) { event.preventDefault(); drop.style.borderColor = '#00e5a0'; });
      drop.addEventListener('dragleave', function () { drop.style.borderColor = ''; });
      drop.addEventListener('drop', function (event) {
        event.preventDefault(); drop.style.borderColor = '';
        var dropped = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
        handleFile(dropped);
      });
    }
  }
  function initVoiceStudio() {
    if (!el('voiceView')) return;
    renderLanes();
    if (!state.ready) { bind(); state.ready = true; }
    setGoal(el('vsRecipeGoal') ? el('vsRecipeGoal').value : state.goal);
  }

  window.initVoiceStudio = initVoiceStudio;
  window.SHDVoiceStudio = {
    init: initVoiceStudio,
    analyzeSamples: analyzeSamples,
    planChunksFromForm: planChunksFromForm,
    buildRecipeFromForm: buildRecipeFromForm,
    setGoal: setGoal,
    state: state
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initVoiceStudio);
  else initVoiceStudio();
})();
