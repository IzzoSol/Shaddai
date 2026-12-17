'use strict';
/* Shaddai Workflow Engine — slice 1 (2026-12-07).
 * Clean-room Shaddai original. Concepts learned from n8n (node registry,
 * chain execution, retries, receipts); no n8n code, no n8n dependency.
 * Vanilla JS, no bundler, Node 20+ and browser. No network, no secrets.
 *
 * Standing economics: 1 Spark = $1, 0.1 Sparks per agent/skill/tool step.
 * Triggers, logic and outputs are free. Cost is QUOTED before any run;
 * the engine never charges — charging is a host step that reads the quote.
 * Safety is always on: validation is mandatory, sensitive steps need an
 * explicit approval flag, unvalidated chains refuse to run. There is no
 * toggle and no disable path.
 */

const SPARKS_PER_USE = 0.1;
const SPARK_USD = 1;
const SAFETY_ALWAYS_ON = true;
const MAX_TRIES = 3;
const RETRY_DELAYS_MS = [100, 200, 400];
const DEFAULT_STEP_TIMEOUT_MS = 30000;

const BLOCKED_IDS = new Set([
  '__proto__', 'constructor', 'prototype',
  'hasOwnProperty', 'toString', 'valueOf', '__defineGetter__', '__defineSetter__',
]);
const ID_RE = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$/;
const KINDS = new Set(['trigger', 'agent', 'skill', 'tool', 'logic', 'output']);
const CHARGEABLE_KINDS = new Set(['agent', 'skill', 'tool']);

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
    && Object.getPrototypeOf(v) === Object.prototype;
}

function fnv1aHex(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ('0000000' + (h >>> 0).toString(16)).slice(-8);
}

function newExecutionId(now) {
  return 'shx_' + (now || Date.now()).toString(36) + '_' + fnv1aHex(String(Math.random()));
}

/* ------------------------------------------------------------------ */
/* Registry                                                            */
/* ------------------------------------------------------------------ */

function createRegistry() {
  const defs = new Map();
  return {
    register(def) {
      if (!isPlainObject(def)) return { ok: false, error: 'node-def-not-object' };
      if (typeof def.id !== 'string' || BLOCKED_IDS.has(def.id) || !ID_RE.test(def.id)) {
        return { ok: false, error: 'bad-node-id' };
      }
      if (defs.has(def.id)) return { ok: false, error: 'duplicate-node-id' };
      if (!KINDS.has(def.kind)) return { ok: false, error: 'unknown-kind' };
      if (typeof def.label !== 'string' || def.label.length === 0) {
        return { ok: false, error: 'bad-label' };
      }
      if (typeof def.execute !== 'function') return { ok: false, error: 'missing-execute' };
      if (def.costTokens !== undefined
        && (!Number.isFinite(def.costTokens) || def.costTokens < 0)) {
        return { ok: false, error: 'bad-cost' };
      }
      defs.set(def.id, Object.freeze({
        id: def.id,
        kind: def.kind,
        label: def.label,
        icon: typeof def.icon === 'string' ? def.icon : 'box',
        costTokens: def.costTokens || 0,
        sensitive: def.sensitive === true,
        execute: def.execute,
      }));
      return { ok: true };
    },
    get(id) { return defs.get(id) || null; },
    has(id) { return defs.has(id); },
    list() { return Array.from(defs.values()); },
    listByKind(kind) { return Array.from(defs.values()).filter((d) => d.kind === kind); },
  };
}

/* ------------------------------------------------------------------ */
/* Seed nodes (slice 1 — what actually works)                         */
/* ------------------------------------------------------------------ */

function seedRegistry(registry) {
  const seeds = [
    {
      id: 'trigger.manual', kind: 'trigger', label: 'Manual trigger', icon: 'play',
      costTokens: 0,
      execute: async (ctx) => ctx.input,
    },
    {
      id: 'skill.run', kind: 'skill', label: 'Run agent skill', icon: 'bot',
      costTokens: 400,
      execute: async (ctx) => {
        if (!ctx.host || typeof ctx.host.runSkill !== 'function') {
          throw new Error('no-skill-runner');
        }
        const out = await ctx.host.runSkill({
          agent: ctx.params.agent,
          skill: ctx.params.skill,
          prompt: ctx.params.prompt,
          input: ctx.input,
        });
        return out;
      },
    },
    {
      id: 'logic.validate', kind: 'logic', label: 'Validate output', icon: 'check',
      costTokens: 0,
      execute: async (ctx) => {
        const fields = Array.isArray(ctx.params.require) ? ctx.params.require : [];
        const prev = ctx.prev;
        for (const f of fields) {
          const v = isPlainObject(prev) ? prev[f] : undefined;
          if (v === undefined || v === null || v === '') {
            throw new Error('validation-failed:' + f);
          }
        }
        return prev;
      },
    },
    {
      id: 'output.gallery', kind: 'output', label: 'Save to Gallery', icon: 'image',
      costTokens: 0,
      execute: async (ctx) => {
        const item = {
          title: typeof ctx.params.title === 'string' ? ctx.params.title : 'Workflow output',
          content: ctx.prev,
          at: new Date(ctx.now).toISOString(),
        };
        ctx.sinks.gallery.push(item);
        if (ctx.host && typeof ctx.host.saveToGallery === 'function') {
          await ctx.host.saveToGallery(item);
        }
        return item;
      },
    },
  ];
  for (const s of seeds) {
    const r = registry.register(s);
    if (!r.ok) throw new Error('seed-failed:' + s.id + ':' + r.error);
  }
  return registry;
}

/* ------------------------------------------------------------------ */
/* Chain validation (fail closed)                                      */
/* ------------------------------------------------------------------ */

function orderChain(chain) {
  // Linear order from the trigger, following connections[source][0].
  const byId = new Map(chain.nodes.map((n) => [n.id, n]));
  const start = chain.nodes[0];
  const order = [];
  const seen = new Set();
  let cur = start;
  while (cur) {
    if (seen.has(cur.id)) return { ok: false, error: 'cycle', order: [] };
    seen.add(cur.id);
    order.push(cur);
    const next = (chain.connections[cur.id] || [])[0];
    cur = next ? byId.get(next.node) || null : null;
  }
  return { ok: true, order };
}

function validateChain(chain, registry) {
  const errors = [];
  if (!isPlainObject(chain)) return { ok: false, errors: ['chain-not-object'] };
  if (!Array.isArray(chain.nodes) || chain.nodes.length === 0) {
    return { ok: false, errors: ['no-nodes'] };
  }
  if (!isPlainObject(chain.connections)) return { ok: false, errors: ['bad-connections'] };
  const ids = new Set();
  for (const n of chain.nodes) {
    if (!isPlainObject(n) || typeof n.id !== 'string' || BLOCKED_IDS.has(n.id) || !ID_RE.test(n.id)) {
      errors.push('bad-node-id:' + String(n && n.id));
      continue;
    }
    if (ids.has(n.id)) errors.push('duplicate-node-id:' + n.id);
    ids.add(n.id);
    if (!registry.has(n.type)) { errors.push('unknown-node-type:' + n.type); continue; }
    if (n.params !== undefined && !isPlainObject(n.params)) {
      errors.push('bad-params:' + n.id);
    }
  }
  if (errors.length) return { ok: false, errors };
  const firstDef = registry.get(chain.nodes[0].type);
  if (!firstDef || firstDef.kind !== 'trigger') errors.push('first-node-must-be-trigger');
  const triggers = chain.nodes.filter((n) => registry.get(n.type).kind === 'trigger');
  if (triggers.length !== 1) errors.push('exactly-one-trigger');
  for (const [src, outs] of Object.entries(chain.connections)) {
    if (!ids.has(src)) errors.push('dangling-source:' + src);
    if (!Array.isArray(outs)) { errors.push('bad-connection-list:' + src); continue; }
    for (const o of outs) {
      if (!isPlainObject(o) || !ids.has(o.node)) errors.push('dangling-target:' + src + '->' + String(o && o.node));
    }
  }
  const ordered = orderChain(chain);
  if (!ordered.ok) errors.push(ordered.error);
  else if (ordered.order.length !== chain.nodes.length) errors.push('unreachable-node');
  return { ok: errors.length === 0, errors };
}

/* ------------------------------------------------------------------ */
/* Cost quote — shown BEFORE any run                                   */
/* ------------------------------------------------------------------ */

function quoteCost(chain, registry) {
  const validation = validateChain(chain, registry);
  if (!validation.ok) {
    return { ok: false, errors: validation.errors, tokens: 0, sparks: 0, usd: 0, perStep: [] };
  }
  const perStep = chain.nodes.map((n) => {
    const def = registry.get(n.type);
    const tokens = def.costTokens || 0;
    const sparks = CHARGEABLE_KINDS.has(def.kind) ? SPARKS_PER_USE : 0;
    return { nodeId: n.id, type: n.type, kind: def.kind, tokens, sparks };
  });
  const tokens = perStep.reduce((a, s) => a + s.tokens, 0);
  const sparks = Math.round(perStep.reduce((a, s) => a + s.sparks, 0) * 100) / 100;
  return { ok: true, errors: [], tokens, sparks, usd: sparks * SPARK_USD, perStep };
}

/* ------------------------------------------------------------------ */
/* Placeholders + output validation                                    */
/* ------------------------------------------------------------------ */

function resolvePlaceholders(value, input, prev) {
  if (typeof value === 'string') {
    return value
      .replace(/\{input\}/g, () => (typeof input === 'string' ? input : JSON.stringify(input)))
      .replace(/\{prev\}/g, () => (typeof prev === 'string' ? prev : JSON.stringify(prev)));
  }
  if (Array.isArray(value)) return value.map((v) => resolvePlaceholders(v, input, prev));
  if (isPlainObject(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = resolvePlaceholders(v, input, prev);
    return out;
  }
  return value;
}

function isEmptyOutput(v) {
  return v === undefined || v === null || v === ''
    || (Array.isArray(v) && v.length === 0)
    || (isPlainObject(v) && Object.keys(v).length === 0);
}

/* ------------------------------------------------------------------ */
/* Executor                                                            */
/* ------------------------------------------------------------------ */

async function runChain(chain, opts) {
  const registry = opts && opts.registry;
  if (!registry) throw new Error('registry-required');
  const host = (opts && opts.host) || {};
  const sleep = (opts && opts.sleep) || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = (opts && opts.now) || Date.now;
  const timeoutMs = (opts && opts.timeoutMs) || DEFAULT_STEP_TIMEOUT_MS;
  const sinks = (opts && opts.sinks) || { gallery: [], projects: [], marketplace: [], wallet: [] };
  const executionId = newExecutionId(now());
  const quote = quoteCost(chain, registry);
  const base = {
    executionId,
    status: 'blocked',
    quote,
    tokensSpent: 0,
    sparksSpent: 0,
    sparksLabel: 'SIM — no charge (engine never charges; host reads the quote)',
    receipts: [],
    outputs: sinks,
    errors: quote.errors,
  };
  if (!quote.ok) return base;

  const ordered = orderChain(chain);
  let prev = chain.input;
  let prevHash = 'genesis';
  let tokensSpent = 0;
  for (let i = 0; i < ordered.order.length; i++) {
    const node = ordered.order[i];
    const def = registry.get(node.type);
    const startedAt = now();
    const params = resolvePlaceholders(node.params || {}, chain.input, prev);
    let status = 'ok';
    let output = null;
    let error = null;
    let tries = 0;
    // Safety: sensitive steps need an explicit approval flag. No toggle.
    if (def.sensitive && params.approval !== true) {
      status = 'failed';
      error = 'approval-required:' + node.id;
    } else {
      for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
        tries = attempt;
        try {
          const ctx = {
            input: chain.input, prev, params, host, sinks, now: startedAt,
            executionId, nodeId: node.id,
          };
          // Timeout uses a real timer, never the injected retry sleep.
          let timer = null;
          const timed = Promise.race([
            Promise.resolve().then(() => def.execute(ctx)),
            new Promise((_res, rej) => {
              timer = setTimeout(() => rej(new Error('step-timeout:' + node.id)), timeoutMs);
            }),
          ]);
          try {
            output = await timed;
          } finally {
            if (timer) clearTimeout(timer);
          }
          if ((def.kind === 'agent' || def.kind === 'skill' || def.kind === 'tool')
            && isEmptyOutput(output)) {
            throw new Error('empty-output:' + node.id);
          }
          break;
        } catch (e) {
          error = e && e.message ? e.message : String(e);
          if (attempt < MAX_TRIES) await sleep(RETRY_DELAYS_MS[attempt - 1]);
        }
      }
      if (error && tries === MAX_TRIES) status = 'failed';
      if (error && params.continueOnError === true) {
        status = 'failed-continued';
        output = prev;
        error = null;
      }
    }
    const endedAt = now();
    const receiptBody = {
      executionId, stepIndex: i, nodeId: node.id, type: node.type, kind: def.kind,
      status, tries, startedAt, endedAt, ms: endedAt - startedAt,
      tokensUsed: status === 'ok' ? (def.costTokens || 0) : 0,
      sparksCharged: 0, prevHash,
    };
    const hash = fnv1aHex(JSON.stringify(receiptBody));
    base.receipts.push(Object.assign({}, receiptBody, { hash }));
    prevHash = hash;
    if (status === 'ok') {
      tokensSpent += def.costTokens || 0;
      prev = output;
    } else if (status === 'failed-continued') {
      tokensSpent += def.costTokens || 0;
      prev = output;
    } else {
      // Fail closed: nothing downstream runs, nothing downstream writes.
      base.status = 'failed';
      base.tokensSpent = tokensSpent;
      base.errors = [error || 'step-failed:' + node.id];
      return base;
    }
  }
  base.status = 'complete';
  base.tokensSpent = tokensSpent;
  return base;
}

/* ------------------------------------------------------------------ */
/* Example chain (slice 1 proof): manual trigger -> QUILL post -> Gallery */
/* ------------------------------------------------------------------ */

const EXAMPLE_CHAIN_GALLERY_POST = {
  id: 'gallery-post',
  name: 'Gallery post',
  input: 'ShaddaiAI realm',
  nodes: [
    { id: 'start', type: 'trigger.manual', params: {} },
    {
      id: 'write', type: 'skill.run',
      params: { agent: 'QUILL', skill: 'social-writer', prompt: 'Write a post about {input}' },
    },
    { id: 'save', type: 'output.gallery', params: { title: 'Gallery post' } },
  ],
  connections: {
    start: [{ node: 'write', type: 'main' }],
    write: [{ node: 'save', type: 'main' }],
  },
};

const api = {
  SPARKS_PER_USE,
  SPARK_USD,
  SAFETY_ALWAYS_ON,
  MAX_TRIES,
  createRegistry,
  seedRegistry,
  validateChain,
  quoteCost,
  runChain,
  EXAMPLE_CHAIN_GALLERY_POST,
};

if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.ShadadaiWorkflow = api;
