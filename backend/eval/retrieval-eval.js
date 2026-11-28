#!/usr/bin/env node
//
// backend/eval/retrieval-eval.js
// ─────────────────────────────────────────────────────────────────────────────
// Retrieval-quality eval harness for the SHADDAI RAG brain.
//
// WHAT IT MEASURES
//   The labeled set is derived from `backend/knowledge/routes.json` (15 routes
//   across the 7 agents). Each route's `sources` array is the ground truth for
//   "which documents should answer this goal".
//
//   TWO VARIANTS — because the full path is dominated by a hand-curated layer:
//
//   A) "context"   → `knowledge.contextFor(agent, query)`: the exact 5-layer
//      grounding block every agent actually receives (dashboard HTTP API, MCP
//      `rag_ask`, agent tool runner). Measures END-TO-END GROUNDING
//      AVAILABILITY plus PER-LAYER ATTRIBUTION (which of the 5 layers actually
//      contributed the expected source). It is NOT a pure retrieval metric:
//      layer 1 (`routeContext`) prints the route's source ids verbatim, so a
//      query that matches a route's keywords short-circuits the score.
//
//   B) "retrieval" → `knowledge.retrievalHits(agent, query, 10)`: the ranked
//      chunk list the retrieval stack produces, with layer 1 BYPASSED. This
//      isolates TRUE retrieval quality — recall@1/3/5/10, set coverage, MRR.
//      Reported in BOTH `strict` matching (exact doc-name equality) and
//      `normalized` matching (DIGEST_/MASTERY_ prefix stripped), because the
//      corpus stores several agents' digests un-prefixed.
//
// METRICS (see backend/eval/metrics.js for full definitions)
//   recall@1/3/5/10, setCoverage@1/3/5/10, MRR — per agent and overall,
//   per query variant (title / template / keywords) and pooled.
//
// USAGE
//   node backend/eval/retrieval-eval.js                     # full run + report
//   node backend/eval/retrieval-eval.js --agent NEXUS       # scope to one agent
//   node backend/eval/retrieval-eval.js --json              # JSON to stdout only
//   node backend/eval/retrieval-eval.js --label baseline    # output file label
//   node backend/eval/retrieval-eval.js --hybrid --expand --alias
//                                                        # run with retrieval flags ON
//   node backend/eval/retrieval-eval.js --no-alias        # legacy prefix-only
//                                                        # digest classification
//                                                        # (A/B against the fix)
//   node backend/eval/retrieval-eval.js --no-write         # don't touch results/
//
// EXIT CODES
//   0  harness ran (a LOW SCORE IS A VALID RESULT, not an error)
//   1  harness itself failed
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const fs = require('fs');
const path = require('path');

const { buildLabeledSet, normalizeSourceId } = require('./labeled-set');
const { scoreCase, aggregate, roundMetrics, CUTOFFS } = require('./metrics');

const RESULTS_DIR = path.join(__dirname, 'results');
const knowledge = require('../lib/knowledge');

let _retrieval = null;
function retrieval() {
  if (_retrieval === null) {
    try { _retrieval = require('../lib/retrieval'); } catch (_) { _retrieval = false; }
  }
  return _retrieval;
}

// ── CLI parsing ──────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const out = {
    agent: null, json: false, label: null, write: true, quiet: false,
    variants: ['title', 'template', 'keywords'],
    flags: {},
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--agent') out.agent = String(argv[++i] || '').toUpperCase().trim() || null;
    else if (a === '--json') out.json = true;
    else if (a === '--label') out.label = String(argv[++i] || 'current').replace(/[^a-z0-9_-]/gi, '');
    else if (a === '--no-write') out.write = false;
    else if (a === '--quiet') out.quiet = true;
    else if (a === '--variant') out.variants = [String(argv[++i] || '')];
    else if (a === '--hybrid') out.flags.SHADDAI_RAG_HYBRID = '1';
    else if (a === '--expand') out.flags.SHADDAI_RAG_EXPAND = '1';
    else if (a === '--rewrite') out.flags.SHADDAI_RAG_QUERY_REWRITE = '1';
    else if (a === '--rerank') out.flags.SHADDAI_RAG_RERANK = '1';
    else if (a === '--alias') out.flags.SHADDAI_RAG_SOURCE_ALIAS = '1';
    else if (a === '--no-alias') out.flags.SHADDAI_RAG_SOURCE_ALIAS = '0';
    else if (a === '--all') {
      out.flags.SHADDAI_RAG_HYBRID = '1';
      out.flags.SHADDAI_RAG_EXPAND = '1';
      out.flags.SHADDAI_RAG_SOURCE_ALIAS = '1';
    }
  }
  if (!out.label) out.label = 'current';
  return out;
}

// ── layer attribution ────────────────────────────────────────────────────────
// "named"   = the layer's output contains the expected source id EXACTLY.
// "mentions"= the layer's output references the source semantically (its
//             normalized name, or a distinctive word from it).
function distinctiveWords(sourceId) {
  return normalizeSourceId(sourceId)
    .split(/[^a-z0-9]+/i)
    .filter(w => w.length >= 5)
    .map(w => w.toLowerCase());
}

function attribute(trace, expectedSources, amplify) {
  const named = { route: false, digest: false, static: false, tools: false, learned: false };
  const mentioned = { route: false, digest: false, static: false, tools: false, learned: false };
  let toolsAmplified = false;

  const layers = (trace && trace.layers) || [];
  const byKey = {};
  for (const l of layers) byKey[l.key] = l;

  for (const src of expectedSources) {
    const words = distinctiveWords(src);
    for (const key of Object.keys(named)) {
      const layer = byKey[key];
      if (!layer) continue;
      const text = String(layer.text || '');
      const hits = Array.isArray(layer.hits) ? layer.hits : [];

      // exact name present in the layer's rendered text?
      if (text.includes(src)) named[key] = true;

      // a hit whose document IS the expected source (layers 2 and 5)
      if (hits.some(h => h && (h.docName === src || normalizeSourceId(h.docName) === normalizeSourceId(src)))) {
        named[key] = true;
      }

      // loose semantic mention
      if (!mentioned[key]) {
        const lower = text.toLowerCase();
        if (words.some(w => lower.includes(w))) mentioned[key] = true;
      }
    }
  }

  // tools layer: did it surface the route's amplify tools?
  const toolsText = String((byKey.tools && byKey.tools.text) || '').toLowerCase();
  if (amplify && amplify.length && amplify.some(t => toolsText.includes(String(t).toLowerCase()))) {
    toolsAmplified = true;
  }

  return { named, mentioned, toolsAmplified };
}

// ── self-consistency check ───────────────────────────────────────────────────
// If the harness cannot retrieve a document when queried with that document's
// OWN name, then the corpus/index is broken and NO metric here is trustworthy.
async function selfCheck(agent, sourceIds) {
  const results = [];
  for (const src of sourceIds) {
    const norm = normalizeSourceId(src);
    const probe = norm.replace(/_/g, ' ');
    let hits = [];
    try { hits = knowledge.retrievalHits(agent, probe, 10) || []; } catch (_) { hits = []; }
    const rank = hits.findIndex(h => h && (h.docName === src || normalizeSourceId(h.docName) === norm)) + 1;
    results.push({ source: src, probe, rank: rank || null, ok: rank === 1 });
  }
  return results;
}

// ── main evaluation ──────────────────────────────────────────────────────────
async function runEval(opts) {
  const set = buildLabeledSet();
  let cases = set.cases;
  if (opts.agent) cases = cases.filter(c => c.agent === opts.agent);
  if (!cases.length) throw new Error(`no labeled cases for agent "${opts.agent}"`);

  // Apply retrieval flags for this run (before any retrieval call happens).
  const appliedFlags = {};
  for (const [k, v] of Object.entries(opts.flags || {})) {
    appliedFlags[k] = process.env[k];
    process.env[k] = v;
  }

  const started = Date.now();
  const rows = [];

  try {
    for (const c of cases) {
      for (const q of c.queries) {
        if (opts.variants.length && !opts.variants.includes(q.kind)) continue;

        // ── VARIANT A: full grounding context (what the agent receives) ──
        const trace = {};
        let context = '';
        try { context = knowledge.contextFor(c.agent, q.text, { trace }); }
        catch (e) { context = ''; }

        // Strict = the exact source id appears in the rendered context.
        // Normalized = the prefix-stripped id appears (DIGEST_/MASTERY_ removed),
        // which is the achievable ceiling for agents whose digests were never
        // prefixed (QUILL). This is a CONTEXT-string check, not a retrieval check.
        const ctxLower = context.toLowerCase();
        const ctxStrict = c.expectedSources.filter(s => context.includes(s));
        const ctxNorm = c.expectedSources.filter(s => {
          if (context.includes(s)) return true;
          const norm = normalizeSourceId(s).toLowerCase();
          return norm.length > 0 && ctxLower.includes(norm);
        });

        // ── VARIANT B: retrieval stack, layer 1 BYPASSED ──
        // If the async LLM tiers are enabled, prime them first (they are
        // cache-warming; the sync search path then picks the prepared list up).
        const ret = retrieval();
        if (ret && ret.prepare && (opts.flags.SHADDAI_RAG_QUERY_REWRITE || opts.flags.SHADDAI_RAG_RERANK)) {
          try {
            await ret.prepare(c.agent, knowledge.nsFor(c.agent), q.text, { agent: c.agent });
          } catch (_) { /* degrade gracefully — the harness keeps the sync path */ }
        }
        let hits = [];
        try { hits = knowledge.retrievalHits(c.agent, q.text, 10) || []; } catch (_) { hits = []; }

        const strict = scoreCase(c.expectedSources, hits, 'strict');
        const normalized = scoreCase(c.expectedSources, hits, 'normalized');

        const attrib = attribute(trace, c.expectedSources, c.amplify);

        rows.push({
          id: c.id, agent: c.agent, routeId: c.routeId, title: c.title,
          queryKind: q.kind, query: q.text,
          expectedSources: c.expectedSources,
          expectedResolvable: c.expectedSources.filter(s => c.sourceMeta[s].existsInKB || c.sourceMeta[s].reachableByAlias),
          contextLen: context.length,
          contextHitStrict: ctxStrict.length / Math.max(1, c.expectedSources.length),
          contextHitNormalized: ctxNorm.length / Math.max(1, c.expectedSources.length),
          contextHitCount: ctxStrict.length,
          contextHitNormalizedCount: ctxNorm.length,
          retrieval: {
            strict: roundMetrics(strict),
            normalized: roundMetrics(normalized),
            hitDocs: hits.map(h => h && h.docName),
            hitScores: hits.map(h => h && h.score),
          },
          attribution: attrib,
          layersPresent: (trace.layers || []).filter(l => l && l.present).map(l => l.key),
        });
      }
    }
  } finally {
    // restore env
    for (const [k, v] of Object.entries(appliedFlags)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }

  // ── self-consistency ──
  const checks = [];
  const seenAgent = new Set();
  for (const c of cases) {
    if (seenAgent.has(c.agent)) continue;
    seenAgent.add(c.agent);
    const srcs = c.expectedSources.filter(s => c.sourceMeta[s].existsInKB);
    checks.push(...(await selfCheck(c.agent, srcs)));
  }

  return {
    label: opts.label,
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    agentScope: opts.agent || 'ALL',
    flags: { ...opts.flags },
    labeledSet: { version: set.version, source: set.source, agents: set.agents, routes: set.cases.length },
    cutoffs: CUTOFFS,
    selfCheck: {
      total: checks.length,
      passed: checks.filter(c => c.ok).length,
      failed: checks.filter(c => !c.ok),
    },
    rows,
  };
}

// ── aggregation + reporting ──────────────────────────────────────────────────
function aggregateRows(rows) {
  const byAgent = {};
  const byVariant = {};
  for (const r of rows) {
    (byAgent[r.agent] = byAgent[r.agent] || []).push(r);
    (byVariant[r.queryKind] = byVariant[r.queryKind] || []).push(r);
  }
  const aggOf = (list) => ({
    n: list.length,
    strict: roundMetrics(aggregate(list.map(r => r.retrieval.strict))),
    normalized: roundMetrics(aggregate(list.map(r => r.retrieval.normalized))),
    contextHitStrict: list.reduce((n, r) => n + r.contextHitStrict, 0) / Math.max(1, list.length),
    contextHitNormalized: list.reduce((n, r) => n + r.contextHitNormalized, 0) / Math.max(1, list.length),
  });
  const out = {
    overall: aggOf(rows),
    perAgent: {},
    perQueryVariant: {},
  };
  for (const [a, list] of Object.entries(byAgent)) out.perAgent[a] = aggOf(list);
  for (const [v, list] of Object.entries(byVariant)) out.perQueryVariant[v] = aggOf(list);
  return out;
}

function attributeSummary(rows) {
  const layers = ['route', 'digest', 'static', 'tools', 'learned'];
  const named = {}, mentioned = {};
  for (const l of layers) { named[l] = 0; mentioned[l] = 0; }
  let toolsAmplified = 0, anyNamed = 0;
  for (const r of rows) {
    let hit = false;
    for (const l of layers) {
      if (r.attribution.named[l]) { named[l]++; hit = true; }
      if (r.attribution.mentioned[l]) mentioned[l]++;
    }
    if (hit) anyNamed++;
    if (r.attribution.toolsAmplified) toolsAmplified++;
  }
  return { rows: rows.length, named, mentioned, toolsAmplified, rowsWithAnyNamed: anyNamed };
}

function fmtPct(x) { return (Math.round((x || 0) * 1000) / 10).toFixed(1) + '%'; }
function fmtMetric(m) {
  return [
    `r@1 ${fmtPct(m.recallAtK[1])}`,
    `r@3 ${fmtPct(m.recallAtK[3])}`,
    `r@5 ${fmtPct(m.recallAtK[5])}`,
    `r@10 ${fmtPct(m.recallAtK[10])}`,
    `cov@10 ${fmtPct(m.setCoverageAtK[10])}`,
    `MRR ${(Math.round((m.mrr || 0) * 1000) / 1000).toFixed(3)}`,
  ].join('  ');
}

function buildMarkdown(result) {
  const agg = aggregateRows(result.rows);
  const attr = attributeSummary(result.rows);
  const L = [];
  L.push(`# SHADDAI RAG retrieval eval — \`${result.label}\``);
  L.push('');
  L.push(`Generated: ${result.generatedAt} · duration ${result.durationMs} ms · scope: **${result.agentScope}**`);
  L.push('');
  L.push(`Retrieval flags in effect: \`${JSON.stringify(result.flags)}\` (empty = legacy behavior)`);
  L.push('');
  L.push('## Self-consistency check');
  L.push('');
  L.push(`A document must be retrievable at rank 1 when queried with its own name. ` +
         `**${result.selfCheck.passed}/${result.selfCheck.total} passed.**`);
  if (result.selfCheck.failed.length) {
    L.push('');
    L.push('| source | probe | rank |');
    L.push('|---|---|---|');
    for (const f of result.selfCheck.failed) L.push(`| \`${f.source}\` | "${f.probe}" | ${f.rank || 'not found'} |`);
  }
  L.push('');
  L.push('## Headline — retrieval stack, layer 1 BYPASSED');
  L.push('');
  L.push('| scope | matching | n | ' + CUTOFFS.map(k => `recall@${k}`).join(' | ') + ' | setCover@10 | MRR |');
  L.push('|---|---|---|---|---|---|---|---|---|');
  const rowFor = (label, a) => L.push(`| ${label} | strict | ${a.n} | ` +
    CUTOFFS.map(k => fmtPct(a.strict.recallAtK[k])).join(' | ') + ` | ${fmtPct(a.strict.setCoverageAtK[10])} | ${(a.strict.mrr || 0).toFixed(3)} |`);
  rowFor('**OVERALL**', agg.overall);
  for (const [a, v] of Object.entries(agg.perAgent)) rowFor(a, v);
  L.push('');
  L.push('| scope | matching | n | ' + CUTOFFS.map(k => `recall@${k}`).join(' | ') + ' | setCover@10 | MRR |');
  L.push('|---|---|---|---|---|---|---|---|---|');
  const rowForN = (label, a) => L.push(`| ${label} | normalized | ${a.n} | ` +
    CUTOFFS.map(k => fmtPct(a.normalized.recallAtK[k])).join(' | ') + ` | ${fmtPct(a.normalized.setCoverageAtK[10])} | ${(a.normalized.mrr || 0).toFixed(3)} |`);
  rowForN('**OVERALL**', agg.overall);
  for (const [a, v] of Object.entries(agg.perAgent)) rowForN(a, v);
  L.push('');
  L.push('## Headline — full grounding context (what the agent receives)');
  L.push('');
  L.push('| scope | n | expected sources named in context | (normalized) |');
  L.push('|---|---|---|---|');
  L.push(`| **OVERALL** | ${agg.overall.n} | ${fmtPct(agg.overall.contextHitStrict)} | ${fmtPct(agg.overall.contextHitNormalized)} |`);
  for (const [a, v] of Object.entries(agg.perAgent)) {
    L.push(`| ${a} | ${v.n} | ${fmtPct(v.contextHitStrict)} | ${fmtPct(v.contextHitNormalized)} |`);
  }
  L.push('');
  L.push('> The context number is an END-TO-END GROUNDING number, not a retrieval number:');
  L.push('> layer 1 (`routeContext`) prints the route\'s source ids verbatim, so any query');
  L.push('> matching a route keyword scores full marks without the retrieval stack doing');
  L.push('> anything. The bypassed-retrieval table above is the real signal.');
  L.push('');
  L.push('## Layer attribution (which layer actually contributed the expected source)');
  L.push('');
  L.push(`Across ${attr.rows} evaluated queries:`);
  L.push('');
  L.push('| layer | named the expected source | mentioned it (loose) |');
  L.push('|---|---|---|');
  for (const l of ['route', 'digest', 'static', 'tools', 'learned']) {
    L.push(`| ${l} | ${attr.named[l]} (${fmtPct(attr.named[l] / Math.max(1, attr.rows))}) | ${attr.mentioned[l]} (${fmtPct(attr.mentioned[l] / Math.max(1, attr.rows))}) |`);
  }
  L.push('');
  L.push(`Rows where at least one layer named the expected source: **${attr.rowsWithAnyNamed}/${attr.rows}**`);
  L.push(`Rows where the tools layer surfaced the route's amplify tools: **${attr.toolsAmplified}/${attr.rows}**`);
  L.push('');
  L.push('## Per query variant (retrieval stack, normalized matching)');
  L.push('');
  L.push('| variant | n | ' + CUTOFFS.map(k => `recall@${k}`).join(' | ') + ' | setCover@10 | MRR |');
  L.push('|---|---|---|---|---|---|---|');
  for (const [v, a] of Object.entries(agg.perQueryVariant)) {
    L.push(`| ${v} | ${a.n} | ` + CUTOFFS.map(k => fmtPct(a.normalized.recallAtK[k])).join(' | ') +
      ` | ${fmtPct(a.normalized.setCoverageAtK[10])} | ${(a.normalized.mrr || 0).toFixed(3)} |`);
  }
  L.push('');
  L.push('## Per-route detail (retrieval stack, normalized matching)');
  L.push('');
  L.push('| route | query kind | expected | found @10 | first rank | MRR |');
  L.push('|---|---|---|---|---|---|');
  for (const r of result.rows) {
    const n = r.retrieval.normalized;
    const found = Object.entries(n.perSource).filter(([, v]) => v.rank && v.rank <= 10).map(([s, v]) => `${s}@${v.rank}`);
    const ranks = Object.values(n.perSource).map(v => v.rank).filter(Boolean);
    L.push(`| ${r.id} | ${r.queryKind} | ${n.expected} | ${found.length ? found.join(', ') : '—'} | ${ranks.length ? Math.min(...ranks) : '—'} | ${(n.mrr || 0).toFixed(3)} |`);
  }
  L.push('');
  return L.join('\n');
}

// ── entrypoint ───────────────────────────────────────────────────────────────
async function main() {
  const opts = parseArgs(process.argv.slice(2));

  let result;
  try {
    result = await runEval(opts);
  } catch (e) {
    process.stderr.write('retrieval-eval FAILED: ' + (e && e.stack ? e.stack : String(e)) + '\n');
    process.exit(1);
  }

  result.aggregate = aggregateRows(result.rows);
  result.attribution = attributeSummary(result.rows);
  const md = buildMarkdown(result);

  if (opts.json) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else if (!opts.quiet) {
    process.stdout.write(md + '\n');
  }

  if (opts.write) {
    try {
      fs.mkdirSync(RESULTS_DIR, { recursive: true });
      fs.writeFileSync(path.join(RESULTS_DIR, `retrieval-eval-${opts.label}.json`), JSON.stringify(result, null, 2), 'utf8');
      fs.writeFileSync(path.join(RESULTS_DIR, `retrieval-eval-${opts.label}.md`), md, 'utf8');
      fs.writeFileSync(path.join(RESULTS_DIR, 'latest.json'), JSON.stringify(result, null, 2), 'utf8');
      fs.writeFileSync(path.join(RESULTS_DIR, 'latest.md'), md, 'utf8');
      if (!opts.json && !opts.quiet) {
        process.stdout.write(`\nWrote backend/eval/results/retrieval-eval-${opts.label}.{json,md} (+ latest.*)\n`);
      }
    } catch (e) {
      process.stderr.write('could not write results: ' + (e && e.message) + '\n');
      process.exit(1);
    }
  }

  // A low score is a VALID result. Only a harness failure is an error (above).
  process.exit(0);
}

if (require.main === module) {
  main();
}

module.exports = { runEval, aggregateRows, attributeSummary, buildMarkdown, parseArgs };
