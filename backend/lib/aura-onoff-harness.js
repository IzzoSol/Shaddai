'use strict';
/**
 * Aura ON/OFF same-prompt measurement harness (Lane 6, 2026-11-27) — SIM/local.
 * Runs ONE identical prompt through OFF (raw to SIM provider) and ON (Aura route
 * first, then extractive compression on miss). Emits a JSON receipt: input/output/
 * total tokens, latency, estimated cost, budget-guard state. The provider is a
 * deterministic local stand-in — NO live provider is called; token counts use
 * Aura's chars/4 estimator, not billed counts. Label: SIM.
 * Usage: node aura-onoff-harness.js [promptIndex]
 */
const path = require('path');
const { performance } = require('perf_hooks');
const LIB = process.env.AURA_LIB_DIR || __dirname;
const aura = require(path.join(LIB, 'aura.js'));
const { compressExtractive, canonicalPrefix, budgetGuard, estTokens, costUsd } = require(path.join(LIB, 'aura-extractive.js'));

function simProvider(promptText) {
  const inTok = estTokens(promptText);
  const outTok = Math.min(400, Math.max(20, Math.round(inTok * 0.35)));
  return { answer: '[SIM provider answer]', inputTokens: inTok, outputTokens: outTok };
}

const SYSTEM = 'You are Shaddai, a helpful assistant. Answer concisely. Never invent prices.';
const TOOLS = [
  { name: 'search_web', description: 'Search the web', schema: { q: 'string' } },
  { name: 'read_file', description: 'Read a file', schema: { path: 'string' } },
  { name: 'send_email', description: 'Send email', schema: { to: 'string', body: 'string' } },
];

const PROMPTS = [
  { id: 'compute-short', text: 'What is 15% of 240?', note: 'Locally computable — Aura ON should answer with zero provider tokens.' },
  { id: 'long-context', text: [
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
    ].join(' '), note: 'Long prompt — extractive compression should cut input tokens while keeping facts.' },
  { id: 'repeat-fetch', text: 'The capital of Shaddai is the Nexus Hub', note: 'Cached answer — Aura ON should fetch locally after one recordAnswer.' },
];

function measure(label, fn) {
  const t0 = performance.now();
  const r = fn();
  return { label, ...r, latencyMs: Math.round((performance.now() - t0) * 1000) / 1000 };
}

function runCase(p) {
  const off = measure('OFF', () => {
    const r = simProvider(p.text);
    return { path: 'provider', inputTokens: r.inputTokens, outputTokens: r.outputTokens };
  });
  const on = measure('ON', () => {
    const routed = aura.route(p.text);
    if (routed.hit) {
      return { path: 'aura-' + routed.method, inputTokens: 0, outputTokens: 0, localAnswerTokens: estTokens(routed.answer), answer: String(routed.answer).slice(0, 80) };
    }
    const c = compressExtractive(p.text);
    const r = simProvider(c.compressed);
    return { path: 'provider-compressed', inputTokens: r.inputTokens, outputTokens: r.outputTokens, compression: { applied: c.applied, kept: c.kept, dropped: c.dropped, savedTokens: c.savedTokens } };
  });
  const total = (m) => m.inputTokens + m.outputTokens;
  return {
    id: p.id, note: p.note, promptChars: p.text.length,
    off: { ...off, totalTokens: total(off), costUsd: costUsd(total(off)) },
    on: { ...on, totalTokens: total(on), costUsd: costUsd(total(on)) },
    savedTokens: total(off) - total(on),
    savedPct: total(off) > 0 ? Math.round(((total(off) - total(on)) / total(off)) * 1000) / 10 : 0,
  };
}

function main() {
  aura.recordAnswer('The capital of Shaddai is the Nexus Hub', 'Nexus Hub');
  const idx = Number(process.argv[2]);
  const cases = Number.isFinite(idx) && PROMPTS[idx] ? [PROMPTS[idx]] : PROMPTS;
  const results = cases.map(runCase);
  const p1 = canonicalPrefix({ system: SYSTEM, tools: TOOLS });
  const p2 = canonicalPrefix({ system: SYSTEM, tools: [TOOLS[2], TOOLS[0], TOOLS[1]] });
  const offTotal = results.reduce((a, r) => a + r.off.totalTokens, 0);
  const onTotal = results.reduce((a, r) => a + r.on.totalTokens, 0);
  const receipt = {
    label: 'SIM',
    date: new Date().toISOString(),
    harness: 'aura-onoff-harness.js (Lane 6, 2026-11-27)',
    tokenMethod: 'Aura estimator chars/4 — NOT provider-billed counts',
    provider: 'deterministic local stand-in; no live provider called',
    cases: results,
    totals: {
      offTokens: offTotal, onTokens: onTotal,
      savedTokens: offTotal - onTotal,
      savedPct: offTotal > 0 ? Math.round(((offTotal - onTotal) / offTotal) * 1000) / 10 : 0,
      offCostUsd: costUsd(offTotal), onCostUsd: costUsd(onTotal),
    },
    canonicalPrefix: { prefixTokens: p1.prefixTokens, toolCount: p1.toolCount, hashStableUnderReorder: p1.prefixHash === p2.prefixHash, hash: p1.prefixHash.slice(0, 16) },
    budgetGuard: {
      cap1000_spent0: budgetGuard({ spentTokens: 0, capTokens: 1000 }).state,
      cap1000_spent850: budgetGuard({ spentTokens: 850, capTokens: 1000 }).state,
      cap1000_spent1000: budgetGuard({ spentTokens: 1000, capTokens: 1000 }).state,
    },
  };
  console.log(JSON.stringify(receipt, null, 2));
}
main();
