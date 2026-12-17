/*
 * Shaddai Voice Studio core — original browser-safe planning helpers.
 *
 * This module plans voice work and checks takes. It does not bundle or
 * download speech-model weights, does not accept credential values, and
 * does not pretend to generate cloned or transcribed audio. Browser
 * speech output is handled by the dashboard UI through the browser's own
 * speech voice when that seam is available; other generation needs a
 * user-controlled local runtime or the user's own provider key.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.SHDVoiceStudioCore = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  var LANES = [
    {
      id: 'browser-voice-lab',
      name: 'Browser voice lab',
      readiness: 'Ready now',
      runtime: 'This browser',
      capabilities: ['take-quality', 'pitch-check', 'chunk-plan', 'recipe-plan', 'narrate'],
      codeLicense: 'Shaddai original code',
      weightsLicense: 'No speech weights bundled',
      commercialUse: 'allowed',
      commercialLabel: 'Allowed for planning and browser speech',
      requiresKey: false,
      requiresConsent: false,
      defaultLane: true,
      costLabel: '0 Sparks',
      costNote: 'Runs on this device. Browser speech uses system voices already on the device.',
      notes: 'Checks takes, plans chunks and recipes, and can speak narration with the browser voice. It does not clone, dub, or transcribe.'
    },
    {
      id: 'local-asr',
      name: 'Local speech recognition',
      readiness: 'Needs your local runtime',
      runtime: 'Your computer',
      capabilities: ['transcribe', 'dictate', 'align'],
      codeLicense: 'Runtime supplied by you',
      weightsLicense: 'Review required',
      commercialUse: 'unknown',
      commercialLabel: 'Not cleared until your runtime and model terms are reviewed',
      requiresKey: false,
      requiresConsent: false,
      defaultLane: false,
      costLabel: '0 Sparks',
      costNote: 'Shaddai does not charge for planning. Your local runtime runs on your computer.',
      notes: 'Plan-only in Shaddai until you point it at a local speech-recognition runtime you control. No weights are bundled or downloaded here.'
    },
    {
      id: 'local-tts',
      name: 'Local speech synthesis',
      readiness: 'Needs your local runtime',
      runtime: 'Your computer',
      capabilities: ['narrate', 'design', 'clone'],
      codeLicense: 'Runtime supplied by you',
      weightsLicense: 'Review required',
      commercialUse: 'unknown',
      commercialLabel: 'Not cleared until your runtime and model terms are reviewed',
      requiresKey: false,
      requiresConsent: true,
      defaultLane: false,
      costLabel: '0 Sparks',
      costNote: 'Shaddai does not charge for planning. Your local runtime runs on your computer.',
      notes: 'Plan-only in Shaddai until you point it at a local synthesis runtime you control. Cloning always needs recorded voice-owner permission first.'
    },
    {
      id: 'byok-cloud-voice',
      name: 'Your-key cloud voice',
      readiness: 'Your key only',
      runtime: 'Provider you choose',
      capabilities: ['transcribe', 'narrate', 'design', 'clone', 'dub'],
      codeLicense: 'Provider terms',
      weightsLicense: 'Provider terms',
      commercialUse: 'provider-terms',
      commercialLabel: 'Set by the provider terms for your account',
      requiresKey: true,
      requiresConsent: true,
      defaultLane: false,
      costLabel: '0 Sparks from Shaddai',
      costNote: 'Never the default. If you choose this lane, the provider bills your own account under its terms; Shaddai shows no invented provider price.',
      notes: 'Choose this only on purpose. Keys belong in the secure key vault, never in a recipe field.'
    }
  ];

  var GOALS = {
    clone: { label: 'Clone a voice', capabilities: ['clone'], needsReference: true, needsConsent: true },
    design: { label: 'Design a voice', capabilities: ['design'], needsReference: false, needsConsent: false },
    dub: { label: 'Dub a voice track', capabilities: ['dub', 'narrate', 'align'], needsReference: false, needsConsent: true },
    transcribe: { label: 'Transcribe speech', capabilities: ['transcribe', 'dictate'], needsReference: false, needsConsent: false },
    narrate: { label: 'Narrate text', capabilities: ['narrate'], needsReference: false, needsConsent: false }
  };

  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
  function round(n, places) {
    var f = Math.pow(10, places == null ? 3 : places);
    return Math.round(n * f) / f;
  }
  function median(values) {
    if (!values.length) return null;
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }
  function hasSecretField(value, depth) {
    depth = depth || 0;
    if (!value || typeof value !== 'object' || depth > 4) return false;
    return Object.keys(value).some(function (key) {
      if (/^(api[_-]?key|access[_-]?token|token|secret|password|credential)$/i.test(key)) return true;
      return hasSecretField(value[key], depth + 1);
    });
  }
  function listLanes(capability) {
    var cap = typeof capability === 'string' && capability ? capability : null;
    var lanes = cap ? LANES.filter(function (lane) { return lane.capabilities.indexOf(cap) >= 0; }) : LANES;
    return { ok: true, count: lanes.length, lanes: lanes.map(function (lane) { return Object.assign({}, lane); }) };
  }
  function laneById(id) {
    for (var i = 0; i < LANES.length; i++) if (LANES[i].id === id) return LANES[i];
    return null;
  }
  function sampleStats(samples, sampleRate) {
    var list = [];
    if (samples && typeof samples.length === 'number') {
      for (var i = 0; i < samples.length; i++) if (Number.isFinite(samples[i])) list.push(samples[i]);
    }
    var rate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 48000;
    if (!list.length) return null;
    var stride = list.length > 250000 ? Math.ceil(list.length / 250000) : 1;
    var peak = 0, sum = 0, sumSq = 0, clipped = 0, silent = 0, counted = 0;
    for (var j = 0; j < list.length; j += stride) {
      var x = clamp(list[j], -1.5, 1.5);
      var ax = Math.abs(x);
      peak = Math.max(peak, ax);
      sum += x;
      sumSq += x * x;
      if (ax >= 0.999) clipped++;
      if (ax < 0.01) silent++;
      counted++;
    }
    var rms = Math.sqrt(sumSq / Math.max(1, counted));
    return {
      durationSec: round(list.length / rate, 3),
      sampleRate: rate,
      peak: round(peak, 4),
      rms: round(rms, 4),
      dcOffset: round(sum / Math.max(1, counted), 5),
      clippingRatio: round(clipped / Math.max(1, counted), 5),
      silenceRatio: round(silent / Math.max(1, counted), 5),
      crestDb: rms > 0 ? round(20 * Math.log10(Math.max(peak, 1e-9) / rms), 2) : null
    };
  }
  function pitchStats(pitchFrames) {
    var frames = Array.isArray(pitchFrames) ? pitchFrames : [];
    var voiced = frames.filter(function (f) { return f && Number.isFinite(f.midiFloat) && (f.confidence == null || f.confidence >= 0.5); });
    if (!frames.length) return { frames: 0, voicedRatio: null, pitchMadSemitones: null };
    var midis = voiced.map(function (f) { return f.midiFloat; });
    var med = median(midis);
    var mad = med == null ? null : median(midis.map(function (m) { return Math.abs(m - med); }));
    return { frames: frames.length, voicedRatio: round(voiced.length / frames.length, 3), pitchMadSemitones: mad == null ? null : round(mad, 3) };
  }
  function estimatePitchFrames(samples, sampleRate) {
    var sourceRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 48000;
    if (!samples || !samples.length) return [];
    // Pitch only needs a low-rate copy. Downsampling keeps phone checks fast
    // while preserving the voiced-coverage and steadiness signals we score.
    var factor = sourceRate > 12000 ? Math.max(1, Math.round(sourceRate / 8000)) : 1;
    var rate = sourceRate / factor;
    var data = samples;
    if (factor > 1) {
      data = new Float32Array(Math.floor(samples.length / factor));
      for (var d = 0; d < data.length; d++) {
        var sum = 0;
        for (var f = 0; f < factor; f++) sum += samples[d * factor + f] || 0;
        data[d] = sum / factor;
      }
    }
    var frameSize = Math.max(256, Math.round(rate * 0.046));
    var hop = Math.max(128, Math.round(rate * 0.023));
    var maxFrames = 600;
    var estimatedFrames = Math.max(1, Math.floor((data.length - frameSize) / hop) + 1);
    if (estimatedFrames > maxFrames) hop = Math.ceil((data.length - frameSize) / maxFrames);
    var minPeriod = Math.max(2, Math.floor(rate / 500));
    var maxPeriod = Math.min(frameSize - 1, Math.ceil(rate / 65));
    var frames = [];
    for (var start = 0; start + frameSize <= data.length; start += hop) {
      var energy = 0;
      for (var i = 0; i < frameSize; i++) { var v = data[start + i] || 0; energy += v * v; }
      var rms = Math.sqrt(energy / frameSize);
      if (rms < 0.015) { frames.push({ midiFloat: null, confidence: 0 }); continue; }
      var bestPeriod = null, bestScore = -Infinity, zeroScore = 0;
      for (var z = 0; z < frameSize; z++) { var zv = data[start + z] || 0; zeroScore += zv * zv; }
      for (var p = minPeriod; p <= maxPeriod; p++) {
        var score = 0;
        for (var k = 0; k + p < frameSize; k++) score += (data[start + k] || 0) * (data[start + k + p] || 0);
        if (score > bestScore) { bestScore = score; bestPeriod = p; }
      }
      var confidence = zeroScore > 0 ? clamp(bestScore / zeroScore, 0, 1) : 0;
      if (!bestPeriod || confidence < 0.45) { frames.push({ midiFloat: null, confidence: round(confidence, 3) }); continue; }
      var hz = rate / bestPeriod;
      frames.push({ midiFloat: round(69 + 12 * Math.log2(hz / 440), 3), confidence: round(confidence, 3) });
    }
    return frames;
  }
  function analyzeReference(input) {
    input = input || {};
    if (hasSecretField(input)) return { ok: false, code: 'SECRET_NOT_ACCEPTED', message: 'Do not put keys or passwords in Voice Studio fields.' };
    var purpose = typeof input.purpose === 'string' ? input.purpose : 'clone';
    var stats = sampleStats(input.samples, input.sampleRate);
    if (!stats && input.stats && typeof input.stats === 'object') {
      stats = {
        durationSec: Number.isFinite(input.stats.durationSec) ? input.stats.durationSec : (Number.isFinite(input.durationSec) ? input.durationSec : 0),
        sampleRate: Number.isFinite(input.sampleRate) ? input.sampleRate : null,
        peak: Number.isFinite(input.stats.peak) ? input.stats.peak : null,
        rms: Number.isFinite(input.stats.rms) ? input.stats.rms : null,
        dcOffset: Number.isFinite(input.stats.dcOffset) ? input.stats.dcOffset : null,
        clippingRatio: Number.isFinite(input.stats.clippingRatio) ? input.stats.clippingRatio : null,
        silenceRatio: Number.isFinite(input.stats.silenceRatio) ? input.stats.silenceRatio : null,
        crestDb: Number.isFinite(input.stats.crestDb) ? input.stats.crestDb : null
      };
    }
    if (!stats) return { ok: false, code: 'MISSING_AUDIO', message: 'Drop an audio file or record a take first.' };
    var pitch = pitchStats(input.pitchFrames);
    var fixes = [];
    var score = 100;
    var minDuration = purpose === 'clone' || purpose === 'reference' ? 5 : 1.5;
    if (stats.durationSec < minDuration) { score -= 30; fixes.push('Record a longer clean take.'); }
    if (stats.peak != null && stats.peak < 0.08) { score -= 18; fixes.push('Move closer to the microphone or raise the input level.'); }
    if (stats.clippingRatio != null && stats.clippingRatio > 0.002) { score -= 28; fixes.push('Lower the input level; clipped peaks cannot be repaired cleanly.'); }
    if (stats.silenceRatio != null && stats.silenceRatio > 0.55) { score -= 16; fixes.push('Trim long silence or record closer in a quieter setup.'); }
    if (stats.dcOffset != null && Math.abs(stats.dcOffset) > 0.02) { score -= 8; fixes.push('Remove DC offset before using the take.'); }
    if (pitch.voicedRatio != null && pitch.voicedRatio < 0.45) { score -= 18; fixes.push('Use a steadier voiced take; too few frames carry a confident pitch.'); }
    if (pitch.pitchMadSemitones != null && pitch.pitchMadSemitones > 1.2) { score -= 8; fixes.push('For a reference voice, use a steadier phrase with fewer large pitch swings.'); }
    score = clamp(Math.round(score), 0, 100);
    var verdict = score >= 80 ? 'ready' : score >= 55 ? 'review' : 'reject';
    return { ok: true, purpose: purpose, score: score, verdict: verdict, verdictLabel: verdict === 'ready' ? 'Ready to use' : verdict === 'review' ? 'Usable — review first' : 'Needs another take', stats: stats, pitch: pitch, fixes: fixes };
  }
  function splitSentences(text) {
    var matches = String(text || '').replace(/\s+/g, ' ').match(/[^.!?。！？]+[.!?。！？]?/g) || [];
    return matches.map(function (s) { return s.trim(); }).filter(Boolean);
  }
  function words(text) { return String(text || '').trim().split(/\s+/).filter(Boolean); }
  function chunkNarration(input) {
    input = input || {};
    if (hasSecretField(input)) return { ok: false, code: 'SECRET_NOT_ACCEPTED', message: 'Do not put keys or passwords in Voice Studio fields.' };
    var wpm = clamp(Number.isFinite(input.wordsPerMinute) ? input.wordsPerMinute : 150, 60, 260);
    var maxChunkSec = clamp(Number.isFinite(input.maxChunkSec) ? input.maxChunkSec : 18, 4, 60);
    var segments = Array.isArray(input.segments) ? input.segments : [];
    if (segments.length) {
      var chunks = segments.map(function (seg, i) {
        var text = typeof seg.text === 'string' ? seg.text : '';
        var startSec = Number.isFinite(seg.startSec) ? seg.startSec : null;
        var endSec = Number.isFinite(seg.endSec) ? seg.endSec : null;
        var windowSec = startSec != null && endSec != null ? Math.max(0, endSec - startSec) : null;
        var speechSec = round((words(text).length / wpm) * 60, 2);
        var overrunSec = windowSec == null ? null : round(Math.max(0, speechSec - windowSec), 2);
        return {
          id: typeof seg.id === 'string' && seg.id ? seg.id : 'chunk-' + String(i + 1).padStart(3, '0'),
          receipt: 'voice-chunk-' + String(i + 1).padStart(3, '0'),
          text: text,
          startSec: startSec,
          endSec: endSec,
          windowSec: windowSec == null ? null : round(windowSec, 2),
          speechSec: speechSec,
          overrunSec: overrunSec,
          fit: overrunSec == null ? 'unknown' : overrunSec > 0 ? 'overrun' : speechSec > windowSec * 0.9 ? 'tight' : 'fits'
        };
      });
      return { ok: true, mode: 'segments', wordsPerMinute: wpm, chunks: chunks, overruns: chunks.filter(function (c) { return c.fit === 'overrun'; }).length };
    }
    var sentences = splitSentences(input.text);
    if (!sentences.length) return { ok: false, code: 'MISSING_TEXT', message: 'Add narration text or timed lines first.' };
    var maxWords = Math.max(6, Math.floor((wpm * maxChunkSec) / 60));
    var grouped = [], current = [], count = 0;
    sentences.forEach(function (sentence) {
      var n = words(sentence).length;
      if (count && count + n > maxWords) { grouped.push(current.join(' ')); current = []; count = 0; }
      current.push(sentence); count += n;
    });
    if (current.length) grouped.push(current.join(' '));
    var cursor = 0;
    var planned = grouped.map(function (text, i) {
      var speechSec = round((words(text).length / wpm) * 60, 2);
      var pauseAfterSec = i === grouped.length - 1 ? 0 : 0.35;
      var item = { id: 'chunk-' + String(i + 1).padStart(3, '0'), text: text, startSec: round(cursor, 2), speechSec: speechSec, pauseAfterSec: pauseAfterSec, receipt: 'voice-chunk-' + String(i + 1).padStart(3, '0'), fit: 'fits' };
      cursor += speechSec + pauseAfterSec;
      return item;
    });
    return { ok: true, mode: 'text', wordsPerMinute: wpm, maxChunkSec: maxChunkSec, totalSec: round(cursor, 2), chunks: planned, overruns: 0 };
  }
  function parseTimedSegments(text) {
    return String(text || '').split(/\n+/).map(function (line, i) {
      var m = line.match(/^\s*(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*[|:]\s*(.+)$/);
      if (!m) return null;
      return { id: 'chunk-' + String(i + 1).padStart(3, '0'), startSec: Number(m[1]), endSec: Number(m[2]), text: m[3].trim() };
    }).filter(Boolean);
  }
  function generationSeam(goal, lane) {
    if (goal === 'narrate' && lane && lane.id === 'browser-voice-lab') {
      return { state: 'browser-ready', label: 'Browser speech can speak this narration on this device.', canGenerateHere: true };
    }
    if (lane && lane.readiness === 'Needs your local runtime') {
      return { state: 'needs-local-runtime', label: 'Generation needs a local runtime you control. This plan is ready to hand to that runtime; Shaddai bundles no speech weights.', canGenerateHere: false };
    }
    if (lane && lane.requiresKey) {
      return { state: 'needs-your-key', label: 'Generation needs your provider key in the secure key vault and your explicit BYOK choice. No key is accepted in this form.', canGenerateHere: false };
    }
    return { state: 'plan-only', label: 'This lane can plan and check the job here. Generation needs a local runtime or your own provider key.', canGenerateHere: false };
  }
  function recipePlan(input) {
    input = input || {};
    if (hasSecretField(input)) return { ok: false, code: 'SECRET_NOT_ACCEPTED', message: 'Do not put keys or passwords in Voice Studio fields.' };
    var goal = typeof input.goal === 'string' ? input.goal : '';
    var spec = GOALS[goal];
    if (!spec) return { ok: false, code: 'UNKNOWN_GOAL', message: 'Choose clone, design, dub, transcribe, or narrate.', goals: Object.keys(GOALS) };
    var lane = laneById(input.laneId) || LANES.filter(function (l) { return l.defaultLane && spec.capabilities.some(function (c) { return l.capabilities.indexOf(c) >= 0; }); })[0] || LANES.filter(function (l) { return spec.capabilities.some(function (c) { return l.capabilities.indexOf(c) >= 0; }); })[0];
    if (!lane) return { ok: false, code: 'NO_LANE', message: 'No voice lane covers that goal.' };
    var blockers = [], warnings = [];
    if (!spec.capabilities.some(function (c) { return lane.capabilities.indexOf(c) >= 0; })) blockers.push('Selected lane does not cover this goal.');
    if ((spec.needsConsent || lane.requiresConsent) && input.consent !== true && (goal === 'clone' || goal === 'dub')) blockers.push('Voice-owner permission must be recorded before cloning or dubbing a person’s voice.');
    if (input.commercialUse === true && lane.commercialUse !== 'allowed') blockers.push('Commercial use is not cleared for this lane until its model/runtime terms are reviewed.');
    if (lane.requiresKey && input.byok !== true) blockers.push('Cloud voice is BYOK-only and never the default; choose it explicitly and keep the key in the secure vault.');
    var reference = null;
    if (spec.needsReference) {
      var refInput = Object.assign({}, input.reference || {}, { purpose: goal === 'clone' ? 'clone' : 'hum' });
      reference = analyzeReference(refInput);
      if (!reference.ok) blockers.push('A clean reference take is required.');
      else if (reference.verdict === 'reject') blockers.push('Reference take failed the quality gate.');
      else if (reference.verdict === 'review') warnings.push('Reference take is usable but should be reviewed before generation.');
    }
    var chunks = null;
    if (input.text || Array.isArray(input.segments)) {
      chunks = chunkNarration({ text: input.text, segments: input.segments, wordsPerMinute: input.wordsPerMinute, maxChunkSec: input.maxChunkSec });
      if (!chunks.ok) blockers.push(chunks.message);
      else if (chunks.overruns) blockers.push('Some timed segments overrun their windows; shorten the text or retime the segments.');
    }
    var seam = generationSeam(goal, lane);
    var steps = [
      { id: 'pick-lane', label: 'Use ' + lane.name, state: lane.readiness },
      { id: 'cost', label: 'Cost shown before any charge: ' + lane.costLabel, state: 'ready' },
      { id: 'license-gate', label: 'Record code, weights, output, and consent terms before generation', state: blockers.length ? 'blocked' : 'ready' }
    ];
    if (lane.readiness === 'Needs your local runtime') steps.push({ id: 'local-runtime', label: 'Point the lane at a local runtime you control; no weights are bundled here', state: 'your step' });
    if (lane.requiresKey) steps.push({ id: 'byok-key', label: 'Supply the provider key only through the secure key vault', state: input.byok === true ? 'your step' : 'blocked' });
    if (reference) steps.push({ id: 'reference-check', label: 'Reference take verdict: ' + reference.verdictLabel, state: reference.verdict });
    if (chunks && chunks.ok) steps.push({ id: 'chunk-plan', label: chunks.chunks.length + ' timed chunk(s) planned', state: 'ready' });
    steps.push({ id: 'generation', label: seam.label, state: seam.state });
    steps.push({ id: 'receipt', label: 'Save lane, consent, license, chunk, and output receipts with the job', state: 'ready' });
    return { ok: blockers.length === 0, goal: goal, goalLabel: spec.label, lane: Object.assign({}, lane), cost: { label: lane.costLabel, note: lane.costNote, sparks: 0 }, blockers: blockers, warnings: warnings, steps: steps, reference: reference, chunks: chunks, generation: seam };
  }

  return { LANES: LANES, GOALS: GOALS, listLanes: listLanes, laneById: laneById, analyzeReference: analyzeReference, estimatePitchFrames: estimatePitchFrames, chunkNarration: chunkNarration, parseTimedSegments: parseTimedSegments, recipePlan: recipePlan, hasSecretField: hasSecretField };
});
