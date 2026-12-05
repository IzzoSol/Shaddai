'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const core = require(path.join(root, 'public', 'voice-studio-core.js'));
const index = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'public', 'voice-studio.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'public', 'voice-studio.css'), 'utf8');

function sineSamples(seconds = 6, sampleRate = 48000, hz = 220, amp = 0.35) {
  const out = new Float32Array(Math.floor(seconds * sampleRate));
  for (let i = 0; i < out.length; i++) out[i] = Math.sin((2 * Math.PI * hz * i) / sampleRate) * amp;
  return out;
}

test('dashboard exposes Voice Studio from in-page surfaces', () => {
  assert.match(index, /id="voiceView"/);
  assert.match(index, /showView\('voice'\)/);
  assert.match(index, /VOICE STUDIO/);
  assert.match(index, /voice-studio-core\.js/);
  assert.match(index, /voice-studio\.js/);
  assert.match(index, /voice-studio\.css/);
  assert.match(index, /initVoiceStudio/);
  assert.doesNotMatch(index.match(/<div id="voiceView"[\s\S]*?<!-- ═══════════ AURA TOKEN SAVER VIEW/)?.[0] || '', /api[_-]?key|password/i);
});

test('Voice Studio is simple-first with technical details behind expanders', () => {
  assert.match(index, /What do you want to do\?/);
  assert.match(index, /data-vs-goal="narrate"/);
  assert.match(index, /data-vs-goal="dub"/);
  assert.match(index, /data-vs-goal="transcribe"/);
  assert.match(index, /data-vs-goal="design"/);
  assert.match(index, /Check &amp; build my plan/);
  assert.match(index, /<details class="vs-details" id="vsTimingDetails">/);
  assert.match(index, /<details class="vs-details" id="vsRecipeDetails">/);
  assert.match(ui, /function setGoal/);
  assert.match(ui, /vs-simple-verdict/);
  assert.match(ui, /<details class="vs-details"><summary>Details<\/summary>/);
  assert.match(css, /\.vs-goal-card\{[^}]*min-height:82px/);
  assert.match(css, /\.vs-details summary\{[^}]*min-height:52px/);
  assert.match(css, /\.vs-next-main\{[^}]*min-height:56px/);
});

test('voice lanes keep cloud BYOK-only and show zero-Spark planning cost', () => {
  const lanes = core.listLanes().lanes;
  assert.equal(lanes.find((lane) => lane.defaultLane).id, 'browser-voice-lab');
  const cloud = lanes.find((lane) => lane.id === 'byok-cloud-voice');
  assert.equal(cloud.defaultLane, false);
  assert.equal(cloud.requiresKey, true);
  assert.match(cloud.costLabel, /0 Sparks/);
  for (const lane of lanes) assert.match(lane.costLabel, /0 Sparks/);
});

test('reference check scores a clean take and rejects secret fields', () => {
  const samples = sineSamples();
  const pitchFrames = core.estimatePitchFrames(samples, 48000);
  const result = core.analyzeReference({ samples, sampleRate: 48000, pitchFrames, purpose: 'reference' });
  assert.equal(result.ok, true);
  assert.equal(result.verdict, 'ready');
  assert.ok(result.pitch.voicedRatio > 0.8);
  assert.equal(core.analyzeReference({ apiKey: 'do-not-accept' }).code, 'SECRET_NOT_ACCEPTED');
});

test('chunk planner creates receipt ids and flags timed overruns', () => {
  const plan = core.chunkNarration({ text: 'One short line. Another line follows for the listener.', wordsPerMinute: 150, maxChunkSec: 18 });
  assert.equal(plan.ok, true);
  assert.equal(plan.chunks[0].receipt, 'voice-chunk-001');
  const timed = core.chunkNarration({ segments: core.parseTimedSegments('0-1 | This line has far too many words to fit inside one second'), wordsPerMinute: 150 });
  assert.equal(timed.overruns, 1);
  assert.equal(timed.chunks[0].fit, 'overrun');
});

test('recipe builder blocks clone without consent and allows browser narration', () => {
  const samples = sineSamples();
  const reference = { samples, sampleRate: 48000, pitchFrames: core.estimatePitchFrames(samples, 48000) };
  const blocked = core.recipePlan({ goal: 'clone', laneId: 'local-tts', consent: false, reference });
  assert.equal(blocked.ok, false);
  assert.match(blocked.blockers.join(' '), /permission/);
  const narrate = core.recipePlan({ goal: 'narrate', laneId: 'browser-voice-lab', text: 'Welcome to Shaddai Voice Studio.' });
  assert.equal(narrate.ok, true);
  assert.equal(narrate.cost.sparks, 0);
  assert.equal(narrate.generation.canGenerateHere, true);
  const cloud = core.recipePlan({ goal: 'narrate', laneId: 'byok-cloud-voice', text: 'Hello.', byok: false });
  assert.equal(cloud.ok, false);
  assert.match(cloud.blockers.join(' '), /BYOK-only/);
});

test('UI decodes locally, records locally, and does not accept keys', () => {
  assert.match(ui, /decodeAudioData/);
  assert.match(ui, /getUserMedia/);
  assert.match(ui, /MediaRecorder/);
  assert.match(ui, /speechSynthesis/);
  assert.doesNotMatch(ui, /apiKey|password|localStorage\.setItem\([^)]*key/i);
  assert.match(css, /#voiceView/);
  assert.match(css, /@media \(max-width:860px\)/);
});
