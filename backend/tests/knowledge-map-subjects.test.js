'use strict';
/* Every RAG digest must sit on a subject shelf: either its own
   synthesized `topics`, or a rag-subjects.js entry. Fails when a new
   topic-less digest lands without a shelf, so /rag never silently
   regresses to "No organised subjects yet". Run:
     node --test backend/tests/knowledge-map-subjects.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { AGENTS, forAgent, all, route } = require('../lib/knowledge-map');
const { SUBJECTS, topicsFor } = require('../lib/rag-subjects');
const { TOPICS } = require('../lib/digest-llm');

const RAG = path.join(__dirname, '..', 'data', 'rag');
const digestsOf = (agent) => JSON.parse(fs.readFileSync(
  path.join(RAG, 'kb_' + agent.toLowerCase(), 'digests.json'), 'utf8')).digests;

test('every digest of every agent maps to at least one subject', () => {
  for (const agent of AGENTS) {
    for (const d of digestsOf(agent)) {
      const topics = (Array.isArray(d.topics) && d.topics.length)
        ? d.topics : topicsFor(agent, d.name);
      assert.ok(topics.length > 0, `${agent}/${d.name} has no subject shelf`);
    }
  }
});

test('rag-subjects only uses the controlled TOPICS vocabulary', () => {
  for (const [agent, byName] of Object.entries(SUBJECTS)) {
    assert.ok(AGENTS.includes(agent), `unknown agent ${agent}`);
    for (const [name, topics] of Object.entries(byName)) {
      assert.ok(topics.length > 0, `${agent}/${name} maps to no topics`);
      for (const t of topics) {
        assert.ok(TOPICS.includes(t), `${agent}/${name}: '${t}' not in TOPICS`);
      }
    }
  }
});

test('rag-subjects entries name real digests (no stale shelves)', () => {
  for (const [agent, byName] of Object.entries(SUBJECTS)) {
    const names = new Set(digestsOf(agent).map((d) => d.name));
    for (const name of Object.keys(byName)) {
      assert.ok(names.has(name), `${agent}/${name} is not a digest in kb_${agent.toLowerCase()}`);
    }
  }
});

test('previously unorganised agents now report subjects', () => {
  for (const agent of ['TURTLE', 'QUILL', 'PIKADON']) {
    const idx = forAgent(agent);
    assert.ok(idx.subjects.length > 0, `${agent} still has no subjects`);
    assert.equal(idx.organized, idx.sources, `${agent} not fully organised`);
  }
  const totals = all().totals;
  assert.equal(totals.organized, totals.sources, 'corpus not fully organised');
});

test('synthesized topics still win over the fallback map', () => {
  const zerox = forAgent('ZEROX');
  assert.ok(zerox.subjects.length > 0);
  assert.equal(topicsFor('ZEROX', 'buffett_investing').length, 0);
  assert.deepEqual(topicsFor('NOPE', 'x'), []);
  assert.equal(forAgent('NOPE'), null);
});

test('routing still resolves owned subjects', () => {
  assert.equal(route('design a logo and cover').ranked[0].agent, 'TURTLE');
  assert.equal(route('write a thread').ranked[0].agent, 'QUILL');
  assert.equal(route('is this token a scam, audit it').ranked[0].agent, 'PIKADON');
});
