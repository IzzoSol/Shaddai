'use strict';
/**
 * aura-extractive.test.cjs — Lane 6 tests (2026-11-27). Plain node, exits non-zero on failure.
 * Run: node aura-extractive.test.cjs
 */
const path = require('path');
const { compressExtractive, canonicalPrefix, budgetGuard, estTokens } = require(path.join(__dirname, 'aura-extractive.js'));

let passed = 0, failed = 0;
function check(label, cond) {
  if (cond) { console.log('  PASS  ' + label); passed++; }
  else { console.error('  FAIL  ' + label); failed++; }
}

console.log('\n=== EXTRACTIVE COMPRESSION ===');
{
  const short = compressExtractive('What is 15% of 240?');
  check('short prompt untouched', short.applied === false && short.savedTokens === 0 && short.compressed === 'What is 15% of 240?');
}
{
  const long = [
    'You are helping plan a community garden project for the spring season.',
    'The garden sits on a plot of land near the river that has been unused for years.',
    'Neighbors have mentioned many times that they would love fresh vegetables nearby.',
    'The soil was tested last autumn and it is slightly acidic but workable for most crops.',
    'We must never use chemical pesticides anywhere on the plot.',
    'Water access comes from a shared tap at the edge of the property.',
    'The budget for the first season is $450 and it must cover seeds, tools, and soil amendments.',
    'Volunteers meet on Saturday mornings and usually bring coffee for everyone.',
    'Last year a similar project in the next town grew tomatoes, peppers, and herbs successfully.',
    'The council requires that at least 20% of the beds stay open for public picking.',
    'Children from the local school may visit on Fridays with their teachers.',
    'Rain barrels were donated by a hardware store and they hold 200 liters each.',
    'Some residents worry about noise, but the garden is quiet work.',
    'A small shed already stands on the site and it can store tools securely.',
    'We should think carefully about which crops give the best yield per bed.',
    'The plan must include exactly 12 raised beds.',
    'Sunlight reaches the plot for about 8 hours a day in spring.',
    'Fences keep rabbits out, and a low fence is already installed on two sides.',
    'Compost bins will sit in the shaded corner near the shed.',
    'Based on all of this, what should we plant first and how should the $450 budget be split?',
  ].join(' ');
  const c = compressExtractive(long);
  check('long prompt compresses', c.applied === true && c.savedTokens > 0);
  check('compressed smaller than original', c.compressedTokens < c.originalTokens);
  check('keeps instruction sentence', c.compressed.includes('community garden project'));
  check('keeps constraint (never pesticides)', c.compressed.includes('never use chemical pesticides'));
  check('keeps budget fact $450', c.compressed.includes('$450'));
  check('keeps exact beds constraint', c.compressed.includes('exactly 12 raised beds'));
  check('keeps 20% rule', c.compressed.includes('20%'));
  check('keeps closing question', c.compressed.includes('what should we plant first'));
  check('dropped at least one filler sentence', c.dropped >= 1);
  check('kept + dropped = 20', c.kept + c.dropped === 20);
}
{
  const withCode = 'Intro sentence here. ' + 'Filler words to pad the prompt out well beyond the threshold for compression testing purposes only. '.repeat(10) + '```js\nconst x = 42;\n```\nWhat does the code do?';
  const c = compressExtractive(withCode);
  check('code fence preserved verbatim', c.compressed.includes('const x = 42;'));
}
{
  const empty = compressExtractive('');
  check('empty input safe', empty.compressed === '' && empty.savedTokens === 0);
  const nul = compressExtractive(null);
  check('null input safe', nul.savedTokens === 0);
}

console.log('\n=== CANONICAL PREFIX ===');
{
  const tools = [
    { name: 'search_web', description: 'Search the web', schema: { q: 'string' } },
    { name: 'read_file', description: 'Read a file', schema: { path: 'string' } },
  ];
  const a = canonicalPrefix({ system: 'You are Shaddai.', tools });
  const b = canonicalPrefix({ system: 'You are Shaddai.', tools: [tools[1], tools[0]] });
  check('hash stable under tool reorder', a.prefixHash === b.prefixHash && a.prefix === b.prefix);
  check('hash is sha256 hex', /^[0-9a-f]{64}$/.test(a.prefixHash));
  check('prefix tokens positive', a.prefixTokens > 0);
  const c = canonicalPrefix({ system: 'Different system.', tools });
  check('different system => different hash', c.prefixHash !== a.prefixHash);
  const d = canonicalPrefix({});
  check('empty prefix safe', typeof d.prefix === 'string' && d.toolCount === 0);
}

console.log('\n=== BUDGET GUARD ===');
check('0% => ok', budgetGuard({ spentTokens: 0, capTokens: 1000 }).state === 'ok');
check('79% => ok', budgetGuard({ spentTokens: 790, capTokens: 1000 }).state === 'ok');
check('80% => warn', budgetGuard({ spentTokens: 800, capTokens: 1000 }).state === 'warn');
check('85% => warn', budgetGuard({ spentTokens: 850, capTokens: 1000 }).state === 'warn');
check('100% => pause', budgetGuard({ spentTokens: 1000, capTokens: 1000 }).state === 'pause');
check('over cap => pause', budgetGuard({ spentTokens: 1500, capTokens: 1000 }).state === 'pause');
check('no cap => ok', budgetGuard({ spentTokens: 999999, capTokens: 0 }).state === 'ok');
check('remaining math', budgetGuard({ spentTokens: 250, capTokens: 1000 }).remainingTokens === 750);
check('estTokens chars/4', estTokens('abcdefgh') === 2);

console.log('\n' + '='.repeat(50));
console.log('Results: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed > 0 ? 1 : 0);
