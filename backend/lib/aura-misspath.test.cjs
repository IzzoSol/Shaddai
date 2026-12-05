'use strict';
/**
 * aura-misspath.test.cjs — miss-path wire application proof (2026-11-27).
 * SIM/local only: token counts are a chars/4 estimator over the payload
 * strings a provider WOULD receive, not provider-billed counts.
 * Run: node backend/lib/aura-misspath.test.cjs
 */
const os = require('os');
const path = require('path');
const fs = require('fs');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-misspath-'));
process.env.AURA_HOME = TMP;

const aura = require('./aura.js');

let passed = 0, failed = 0;
function check(label, cond) {
  if (cond) { console.log('  PASS  ' + label); passed++; }
  else { console.error('  FAIL  ' + label); failed++; }
}
const est = (s) => Math.ceil(String(s || '').length / 4);
const payloadTokens = (system, messages) => est(JSON.stringify([{ role: 'system', content: system }, ...messages]));

console.log('\n=== MISS-PATH WIRE APPLICATION ===');
{
  const system = 'You are   Shaddai.\n\n\n\nAnswer   concisely.   Never invent prices.';
  const history = [];
  for (let i = 0; i < 11; i++) {
    history.push({ role: i % 2 ? 'assistant' : 'user', content: `turn ${i} filler text that pads the conversation history out a little` });
  }
  history[0].content = 'early turn with a long lead-in sentence that runs past forty characters and then the codeword ORCHID-4821 appears';
  const prompt = 'Please   explain\n\n\n\nwhy   the   ORCHID-4821   budget   matters???';
  const messages = [...history, { role: 'user', content: prompt }];

  const fc = aura.forCall({ prompt, system, ownTools: [], selectedTools: [], history: messages });
  check('forCall is a miss (open-ended prompt)', fc.hit === false);
  check('history compaction NOT counted as saved', fc.saved.history === 0);
  check('history compaction kept as diagnostic', (fc.saved.historyDiagnostic || 0) > 0);
  check('counted total excludes history diagnostic', fc.saved.total === fc.saved.compress + fc.saved.tools);

  const offTokens = payloadTokens(system, messages);
  const wire = aura.applyMissCompression({ system, messages, fc });
  const onTokens = payloadTokens(wire.system, wire.messages);
  check('same-prompt ON payload sends fewer tokens than OFF', onTokens < offTokens);
  check('applied compression reported > 0', wire.applied.promptSaved + wire.applied.systemSaved > 0);
  check('needle ORCHID-4821 survives in prompt', wire.messages[wire.messages.length - 1].content.includes('ORCHID-4821'));
  check('needle ORCHID-4821 survives in history (history untouched)', wire.messages[0].content.includes('ORCHID-4821'));
  check('history length unchanged (no compaction on wire)', wire.messages.length === messages.length);
  check('historyApplied is false', wire.applied.historyApplied === false);
  check('input messages not mutated', messages[messages.length - 1].content === prompt);
  console.log(`  INFO  OFF=${offTokens} ON=${onTokens} delta=${offTokens - onTokens} (estimator tokens, SIM)`);
}

console.log('\n=== SAFETY GATES ===');
{
  // Tool-bearing system: byte-exact tool syntax outranks whitespace savings.
  const toolSystem = 'Use tools.\n\n\n\n[TOOL:fetch_price:{"symbol":"string"}] — price';
  const fc = aura.forCall({ prompt: 'what is the plan for tomorrow morning please', system: toolSystem, ownTools: [], selectedTools: [], history: [] });
  const wire = aura.applyMissCompression({ system: toolSystem, messages: [{ role: 'user', content: 'what is the plan for tomorrow morning please' }], fc });
  check('tool-bearing system sent byte-identical', wire.system === toolSystem && wire.applied.system === false);
}
{
  // Code fence: punctuation can be syntax — never compressed.
  const codePrompt = 'Explain this:\n```js\nconst ok = a!!!b;\n```';
  const wire = aura.applyMissCompression({ system: '', messages: [{ role: 'user', content: codePrompt }], fc: { prompt: codePrompt.replace('!!!', '!!'), system: '' } });
  check('code-fence prompt sent unchanged', wire.messages[0].content === codePrompt && wire.applied.prompt === false);
}
{
  // Repeated phrase carries meaning — word-sequence gate rejects dedup.
  const phrase = 'the budget is fixed the budget is fixed and that is final';
  const wire = aura.applyMissCompression({ system: '', messages: [{ role: 'user', content: phrase }], fc: { prompt: 'the budget is fixed and that is final', system: '' } });
  check('repeated phrase preserved (word-sequence gate)', wire.messages[0].content === phrase);
}
{
  // Clean prompt: nothing to save, nothing changed.
  const clean = 'What should we plant first this spring?';
  const fc = aura.forCall({ prompt: clean, system: 'You are Shaddai.', ownTools: [], selectedTools: [], history: [] });
  const wire = aura.applyMissCompression({ system: 'You are Shaddai.', messages: [{ role: 'user', content: clean }], fc });
  check('clean prompt unchanged, zero applied saving', wire.messages[0].content === clean && wire.applied.promptSaved === 0);
}
{
  // Garbage inputs never throw.
  const wire = aura.applyMissCompression({ system: null, messages: null, fc: null });
  check('null inputs safe', wire.system === '' && Array.isArray(wire.messages) && wire.applied.historyApplied === false);
}

console.log('\n' + '='.repeat(50));
console.log('Results: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed > 0 ? 1 : 0);
