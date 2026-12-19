'use strict';
/* Shaddai Realm Agent SDK — harvest slice (2026-12-07).
 *
 * Source: IzzoSol/shaddai-mcp, lib/realm-agent-sdk.js (686 lines, untracked
 * local work in that checkout; source checkout HEAD 3bd027a, 2026-12-02).
 * The source file is original Shaddai code under that repo's MIT licence
 * for software code (Copyright (c) 2026 SHADDAI Empire) — copied with the
 * notice preserved below, per the MIT terms. The repo's knowledge
 * restriction covers only data/rag/ corpora, not this lib/ file.
 * Only the header above and the export footer below are adapted to the
 * Shaddai dashboard dual-export pattern (CommonJS + window global);
 * the planner logic between them is verbatim from the source.
 *
 * MIT License (for the software code):
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 *
 * What it is: the evidence-first planner for agent-controlled realm actions.
 * Dispatch is not completion — a high-level action completes only when its
 * named evidence is observed in world state. This module plans and shapes
 * that work; it does not connect to a game server, move Sparks, or accept
 * credential values. Economy actions (store_buy / store_sell) need explicit
 * approval and a Sparks cost quote before execution; no price is invented.
 * Module code is LIVE; production wiring into the realm host is PROPOSAL
 * (not yet connected to a live dispatch path).
 */
const SECRET_KEY = /(password|passwd|secret|token|api[_-]?key|credential|private[_-]?key|session|cookie)/i;

const ACTION_CATALOG = [
  {
    id: 'move_to',
    label: 'Move to a place',
    kind: 'movement',
    dispatch: 'sendMove',
    evidence: ['position_within_tolerance'],
    timeoutMs: 120000,
    targetRequired: true,
    changesEconomy: false,
    requiresApproval: false,
    requiresCostQuote: false,
  },
  {
    id: 'interact',
    label: 'Interact with a person, object, or station',
    kind: 'interaction',
    dispatch: 'sendInteract',
    evidence: ['animation_started', 'dialog_opened', 'interface_opened', 'state_changed'],
    timeoutMs: 15000,
    targetRequired: true,
    changesEconomy: false,
    requiresApproval: false,
    requiresCostQuote: false,
  },
  {
    id: 'gather',
    label: 'Gather a resource',
    kind: 'gathering',
    dispatch: 'sendInteract',
    evidence: ['inventory_increased', 'xp_increased', 'resource_depleted'],
    timeoutMs: 30000,
    targetRequired: true,
    changesEconomy: false,
    requiresApproval: false,
    requiresCostQuote: false,
  },
  {
    id: 'craft',
    label: 'Craft or process an item',
    kind: 'crafting',
    dispatch: 'sendCraft',
    evidence: ['inventory_changed', 'xp_increased', 'interface_result'],
    timeoutMs: 30000,
    targetRequired: true,
    changesEconomy: false,
    requiresApproval: false,
    requiresCostQuote: false,
  },
  {
    id: 'dialog_navigate',
    label: 'Navigate a dialog',
    kind: 'dialog',
    dispatch: 'sendDialogChoice',
    evidence: ['dialog_advanced', 'dialog_closed', 'quest_state_changed'],
    timeoutMs: 30000,
    targetRequired: false,
    changesEconomy: false,
    requiresApproval: false,
    requiresCostQuote: false,
  },
  {
    id: 'combat_engage',
    label: 'Engage a combat target',
    kind: 'combat',
    dispatch: 'sendAttack',
    evidence: ['target_health_changed', 'combat_started', 'xp_increased', 'target_defeated'],
    timeoutMs: 30000,
    targetRequired: true,
    changesEconomy: false,
    requiresApproval: false,
    requiresCostQuote: false,
  },
  {
    id: 'store_buy',
    label: 'Buy from a store',
    kind: 'economy',
    dispatch: 'sendStoreBuy',
    evidence: ['inventory_increased', 'sparks_debited', 'receipt_recorded'],
    timeoutMs: 30000,
    targetRequired: true,
    changesEconomy: true,
    requiresApproval: true,
    requiresCostQuote: true,
  },
  {
    id: 'store_sell',
    label: 'Sell to a store',
    kind: 'economy',
    dispatch: 'sendStoreSell',
    evidence: ['inventory_decreased', 'sparks_credited', 'receipt_recorded'],
    timeoutMs: 30000,
    targetRequired: true,
    changesEconomy: true,
    requiresApproval: true,
    requiresCostQuote: true,
  },
  {
    id: 'market_research',
    label: 'Research market data (read-only)',
    kind: 'market',
    dispatch: 'readMarket',
    evidence: ['market_snapshot_returned'],
    timeoutMs: 15000,
    targetRequired: false,
    changesEconomy: false,
    requiresApproval: false,
    requiresCostQuote: false,
  },
  {
    id: 'cast_spell',
    label: 'Cast a combat spell',
    kind: 'combat',
    dispatch: 'sendCastSpell',
    evidence: ['xp_increased', 'target_health_changed', 'cast_splashed'],
    timeoutMs: 15000,
    targetRequired: true,
    changesEconomy: false,
    requiresApproval: false,
    requiresCostQuote: false,
  },
  {
    id: 'wait_for_state',
    label: 'Wait for a world-state condition',
    kind: 'observation',
    dispatch: 'observeState',
    evidence: ['condition_met'],
    timeoutMs: 60000,
    targetRequired: false,
    changesEconomy: false,
    requiresApproval: false,
    requiresCostQuote: false,
  },
];

const ERROR_KINDS = ['exception', 'timeout', 'superseded', 'cancelled', 'not_connected', 'invalid_input', 'unserializable_result'];

function hasSecretField(value, seen = new Set()) {
  if (!value || typeof value !== 'object') return false;
  if (seen.has(value)) return false;
  seen.add(value);
  for (const [key, child] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) return true;
    if (hasSecretField(child, seen)) return true;
  }
  return false;
}

function secretRefusal() {
  return { ok: false, code: 'SECRET_NOT_ACCEPTED', message: 'Credential fields are not accepted here. Pass names or readiness flags only, never secret values.' };
}

function actionById(id) {
  return ACTION_CATALOG.find((a) => a.id === id) || null;
}

function listActions(kind) {
  const actions = kind ? ACTION_CATALOG.filter((a) => a.kind === kind) : ACTION_CATALOG.slice();
  return {
    ok: true,
    count: actions.length,
    rule: 'Dispatch is not completion. A high-level action completes only when its named evidence is observed.',
    actions,
  };
}

function planAction(args = {}) {
  if (hasSecretField(args)) return secretRefusal();
  const action = actionById(args.actionId);
  if (!action) {
    return { ok: false, code: 'UNKNOWN_ACTION', message: 'Unknown actionId. Use realm_agent_action_catalog first.', known: ACTION_CATALOG.map((a) => a.id) };
  }
  const blockers = [];
  if (action.targetRequired && !args.target) blockers.push('A target is required for ' + action.id + '.');
  if (action.requiresApproval && args.approval !== true) blockers.push('Economy-changing actions need explicit approval before execution.');
  if (action.requiresCostQuote && !(typeof args.costSparks === 'number' && Number.isFinite(args.costSparks) && args.costSparks >= 0)) {
    blockers.push('A Sparks cost quote is required before execution; no price is invented here.');
  }
  const timeoutMs = typeof args.timeoutMs === 'number' && args.timeoutMs > 0 ? Math.min(args.timeoutMs, 300000) : action.timeoutMs;
  const steps = [
    { id: 'observe_before', label: 'Read fresh world state and confirm the target still exists.' },
    { id: 'dispatch', label: 'Send the low-level command: ' + action.dispatch + '.', proves: 'dispatch_only' },
    { id: 'verify_evidence', label: 'Wait for observed evidence: ' + action.evidence.join(', ') + '.', proves: 'effect_observed' },
    { id: 'receipt', label: 'Record the action result with evidence, elapsed time, and any partial effect.' },
  ];
  return {
    ok: blockers.length === 0,
    action,
    agentId: typeof args.agentId === 'string' ? args.agentId : null,
    target: args.target || null,
    timeoutMs,
    costSparks: typeof args.costSparks === 'number' ? args.costSparks : null,
    blockers,
    steps,
    completionRule: 'success=true only when verify_evidence observes at least one listed evidence signal before timeout.',
  };
}

function redact(value, seen = new WeakMap()) {
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) return '[circular]';
  seen.set(value, true);
  if (Array.isArray(value)) return value.map((v) => redact(v, seen));
  const out = {};
  for (const [key, child] of Object.entries(value)) {
    out[key] = SECRET_KEY.test(key) ? '[redacted]' : redact(child, seen);
  }
  return out;
}

function capList(list, cap) {
  const arr = Array.isArray(list) ? list : [];
  const limit = typeof cap === 'number' && cap >= 0 ? Math.floor(cap) : 25;
  return { total: arr.length, items: arr.slice(0, limit) };
}

function shapeWorldSnapshot(args = {}) {
  const mode = ['brief', 'full', 'none'].includes(args.mode) ? args.mode : 'brief';
  const state = args.state && typeof args.state === 'object' ? args.state : {};
  const nowMs = typeof args.nowMs === 'number' ? args.nowMs : Date.now();
  const staleAfterMs = typeof args.staleAfterMs === 'number' ? args.staleAfterMs : 10000;
  const updatedAtMs = typeof state.updatedAtMs === 'number' ? state.updatedAtMs : null;
  const stale = updatedAtMs !== null && nowMs - updatedAtMs > staleAfterMs;
  if (mode === 'none') {
    return { ok: true, mode, stale, world: null, note: 'World state omitted by request; use brief or full when the next step needs observation.' };
  }
  const clean = redact(state);
  const maxNearby = mode === 'brief' ? 5 : (typeof args.maxNearby === 'number' ? args.maxNearby : 25);
  const nearby = {};
  if (clean.nearby && typeof clean.nearby === 'object') {
    for (const [key, list] of Object.entries(clean.nearby)) nearby[key] = capList(list, maxNearby);
  }
  if (mode === 'full') {
    return { ok: true, mode, stale, world: { ...clean, nearby } };
  }
  const inventory = Array.isArray(clean.inventory) ? clean.inventory : [];
  return {
    ok: true,
    mode,
    stale,
    world: {
      player: clean.player || null,
      position: clean.position || null,
      health: clean.health || null,
      skills: clean.skills || null,
      inventory: { occupiedSlots: inventory.length, items: capList(inventory, 10) },
      equipment: clean.equipment || null,
      dialog: clean.dialog || null,
      modal: clean.modal || null,
      nearby,
      messages: capList(clean.messages, 3),
    },
  };
}

function executionGuard(args = {}) {
  if (hasSecretField(args)) return secretRefusal();
  const request = args.request && typeof args.request === 'object' ? args.request : {};
  const agentId = typeof request.agentId === 'string' ? request.agentId : '';
  const executionId = typeof request.executionId === 'string' ? request.executionId : '';
  if (!agentId || !executionId) {
    return { ok: false, code: 'INVALID_INPUT', message: 'request.agentId and request.executionId are required.', errorKinds: ERROR_KINDS };
  }
  const running = Array.isArray(args.running) ? args.running.filter((r) => r && typeof r.agentId === 'string') : [];
  const sameAgent = running.filter((r) => r.agentId === agentId && r.executionId !== executionId);
  return {
    ok: true,
    decision: sameAgent.length ? 'supersede' : 'start',
    agentId,
    executionId,
    cancelExecutionIds: sameAgent.map((r) => r.executionId).filter(Boolean),
    concurrentAgentIds: [...new Set(running.filter((r) => r.agentId !== agentId).map((r) => r.agentId))],
    rule: 'One execution per agent. A newer call for the same agent supersedes the older one; different agents may run concurrently. Packets already sent may still take effect, so verify evidence after cancellation.',
    errorKinds: ERROR_KINDS,
  };
}

function marketResearchPlan(args = {}) {
  if (hasSecretField(args)) return secretRefusal();
  const operation = typeof args.operation === 'string' ? args.operation : 'status';
  const allowed = ['status', 'items', 'item', 'history'];
  if (!allowed.includes(operation)) {
    return { ok: false, code: 'READ_ONLY', message: 'Market research is read-only. Trading needs an economy action plan with approval and a cost quote.', allowed };
  }
  if ((operation === 'item' || operation === 'history') && !args.itemId) {
    return { ok: false, code: 'MISSING_ITEM_ID', message: 'itemId is required for item and history operations.' };
  }
  return {
    ok: true,
    readOnly: true,
    cannotTrade: true,
    cannotReadPrivateOffers: true,
    operation,
    query: typeof args.query === 'string' ? args.query.slice(0, 120) : null,
    itemId: args.itemId || null,
    days: typeof args.days === 'number' ? Math.max(1, Math.min(90, Math.floor(args.days))) : 7,
    steps: [
      { id: 'check_status', label: 'Confirm the market surface is enabled; report unavailable plainly when it is not.' },
      { id: 'read_snapshot', label: 'Read public market data only.' },
      { id: 'receipt', label: 'Return the snapshot with its date and source surface.' },
    ],
  };
}

function apiSurfaceCheck(catalog = ACTION_CATALOG) {
  const errors = [];
  const seen = new Set();
  for (const action of catalog) {
    if (!action.id || seen.has(action.id)) errors.push('Duplicate or missing action id: ' + (action.id || '(missing)'));
    seen.add(action.id);
    if (!action.dispatch) errors.push(action.id + ' is missing a low-level dispatch name.');
    if (!Array.isArray(action.evidence) || action.evidence.length === 0) errors.push(action.id + ' is missing completion evidence.');
    if (!(typeof action.timeoutMs === 'number' && action.timeoutMs > 0)) errors.push(action.id + ' needs a positive timeoutMs.');
    if (action.changesEconomy && !action.requiresApproval) errors.push(action.id + ' changes economy without an approval gate.');
  }
  return { ok: errors.length === 0, count: catalog.length, errors };
}

class ExecutionContext {
  constructor(options = {}) {
    this.agentId = options.agentId || null;
    this.executionId = options.executionId || null;
    this.deadlineMs = typeof options.timeoutMs === 'number' ? Date.now() + options.timeoutMs : null;
    this.controller = new AbortController();
    this.cancelReason = null;
  }
  get signal() { return this.controller.signal; }
  cancel(reason = 'cancelled') {
    if (!this.controller.signal.aborted) {
      this.cancelReason = reason;
      this.controller.abort();
    }
  }
  check() {
    if (this.controller.signal.aborted) {
      const err = new Error('Execution ' + (this.cancelReason || 'cancelled'));
      err.kind = this.cancelReason === 'superseded' ? 'superseded' : 'cancelled';
      throw err;
    }
    if (this.deadlineMs !== null && Date.now() > this.deadlineMs) {
      const err = new Error('Execution timed out');
      err.kind = 'timeout';
      throw err;
    }
  }
}

class ConsoleCapture {
  constructor(options = {}) {
    this.maxEntries = typeof options.maxEntries === 'number' ? options.maxEntries : 100;
    this.maxChars = typeof options.maxChars === 'number' ? options.maxChars : 4000;
    this.entries = [];
    this.truncated = false;
  }
  log(value) {
    let text = typeof value === 'string' ? value : JSON.stringify(redact(value));
    if (text.length > this.maxChars) { text = text.slice(0, this.maxChars) + '…'; this.truncated = true; }
    this.entries.push(text);
    if (this.entries.length > this.maxEntries) { this.entries.shift(); this.truncated = true; }
  }
  list() { return this.entries.slice(); }
}

function errorShape(err) {
  const kind = err && ERROR_KINDS.includes(err.kind) ? err.kind : 'exception';
  return { kind, message: String((err && err.message) || err || 'Unknown error') };
}

async function runRealmScript(options = {}) {
  if (hasSecretField(options)) return { ok: false, result: null, logs: [], error: { kind: 'invalid_input', message: secretRefusal().message }, elapsedMs: 0, world: null };
  const started = Date.now();
  const capture = new ConsoleCapture(options.logLimits || {});
  const context = new ExecutionContext({ agentId: options.agentId, executionId: options.executionId, timeoutMs: options.timeoutMs || 60000 });
  const adapter = options.adapter && typeof options.adapter === 'object' ? options.adapter : {};
  let state = options.state && typeof options.state === 'object' ? options.state : {};
  const realm = {
    getState: () => state,
    log: (v) => capture.log(v),
    async dispatch(actionId, target, dispatchOptions = {}) {
      context.check();
      const plan = planAction({ actionId, agentId: options.agentId, target, approval: dispatchOptions.approval, costSparks: dispatchOptions.costSparks, timeoutMs: dispatchOptions.timeoutMs });
      if (!plan.ok) return { success: false, dispatched: false, evidenceObserved: [], blockers: plan.blockers, plan };
      if (typeof adapter.dispatch !== 'function') {
        return { success: false, dispatched: false, evidenceObserved: [], reason: 'not_connected', plan };
      }
      const dispatched = await adapter.dispatch(plan, context);
      context.check();
      if (dispatched && dispatched.state) state = dispatched.state;
      const evidence = dispatched && Array.isArray(dispatched.evidenceObserved) ? dispatched.evidenceObserved : [];
      const success = evidence.some((e) => plan.action.evidence.includes(e));
      return { success, dispatched: true, evidenceObserved: evidence, reason: success ? null : 'evidence_not_observed', plan };
    },
  };
  try {
    let result;
    if (typeof options.main === 'function') {
      result = await options.main({ agent: { id: options.agentId || null }, realm, args: options.args || {}, signal: context.signal, log: realm.log });
    } else {
      const steps = Array.isArray(options.steps) ? options.steps : [];
      result = [];
      for (const step of steps) {
        context.check();
        const stepResult = await realm.dispatch(step.actionId, step.target, step);
        result.push(stepResult);
        if (!stepResult.success && step.stopOnFailure !== false) break;
      }
    }
    context.check();
    let safeResult;
    try { safeResult = JSON.parse(JSON.stringify(redact(result === undefined ? null : result))); }
    catch (e) { throw Object.assign(new Error('Result is not JSON-serializable'), { kind: 'unserializable_result' }); }
    return { ok: true, result: safeResult, logs: capture.list(), error: null, elapsedMs: Date.now() - started, world: shapeWorldSnapshot({ state, mode: options.worldMode || 'brief' }).world };
  } catch (err) {
    return { ok: false, result: null, logs: capture.list(), error: errorShape(err), elapsedMs: Date.now() - started, world: shapeWorldSnapshot({ state, mode: options.worldMode || 'brief' }).world };
  }
}

class AgentManager {
  constructor() { this.agents = new Map(); this.subscribers = new Set(); }
  register(agentId) {
    if (!agentId) return { ok: false, code: 'INVALID_INPUT', message: 'agentId required.' };
    if (!this.agents.has(agentId)) this.agents.set(agentId, { agentId, connected: true, execution: null, state: null });
    return { ok: true, agent: { agentId, connected: true } };
  }
  listAgents() { return { ok: true, count: this.agents.size, agents: [...this.agents.values()].map((a) => ({ agentId: a.agentId, connected: a.connected, running: !!a.execution })) }; }
  disconnect(agentId) {
    const agent = this.agents.get(agentId);
    if (agent && agent.execution) agent.execution.cancel('cancelled');
    this.agents.delete(agentId);
    return { ok: true, disconnected: agentId };
  }
  onState(agentId, fn) { const sub = { agentId, fn }; this.subscribers.add(sub); return () => this.subscribers.delete(sub); }
  publishState(agentId, state) {
    const agent = this.agents.get(agentId);
    if (agent) agent.state = state;
    for (const sub of this.subscribers) if (!sub.agentId || sub.agentId === agentId) sub.fn(state);
    return { ok: true, subscribers: this.subscribers.size };
  }
  async execute(agentId, executionId, main, options = {}) {
    this.register(agentId);
    const agent = this.agents.get(agentId);
    if (agent.execution) agent.execution.cancel('superseded');
    const context = new ExecutionContext({ agentId, executionId, timeoutMs: options.timeoutMs || 60000 });
    agent.execution = context;
    const result = await runRealmScript({ ...options, agentId, executionId, main, state: agent.state || options.state || {} });
    if (agent.execution === context) agent.execution = null;
    return result;
  }
}

function findPath(args = {}) {
  const grid = args.grid && typeof args.grid === 'object' ? args.grid : {};
  const width = grid.width, height = grid.height;
  const start = args.start, goal = args.goal;
  if (!(width > 0 && height > 0 && start && goal)) return { ok: false, code: 'INVALID_INPUT', message: 'grid.width, grid.height, start, and goal are required.' };
  const blocked = new Set((grid.blocked || []).map((c) => c.x + ',' + c.z));
  const doors = new Set((grid.doors || []).map((c) => c.x + ',' + c.z));
  const tolerance = typeof args.tolerance === 'number' ? args.tolerance : 0;
  const key = (x, z) => x + ',' + z;
  const heuristic = (x, z) => Math.abs(x - goal.x) + Math.abs(z - goal.z);
  const open = [{ x: start.x, z: start.z, g: 0, f: heuristic(start.x, start.z), parent: null }];
  const seen = new Map([[key(start.x, start.z), open[0]]]);
  const closed = new Set();
  let best = open[0];
  while (open.length) {
    open.sort((a, b) => a.f - b.f || a.g - b.g);
    const cur = open.shift();
    if (heuristic(cur.x, cur.z) < heuristic(best.x, best.z)) best = cur;
    if (heuristic(cur.x, cur.z) <= tolerance) { best = cur; break; }
    closed.add(key(cur.x, cur.z));
    for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = cur.x + dx, nz = cur.z + dz, nk = key(nx, nz);
      if (nx < 0 || nz < 0 || nx >= width || nz >= height || blocked.has(nk) || closed.has(nk)) continue;
      const g = cur.g + 1 + (doors.has(nk) ? 2 : 0);
      const existing = seen.get(nk);
      if (!existing || g < existing.g) {
        const node = { x: nx, z: nz, g, f: g + heuristic(nx, nz), parent: cur };
        seen.set(nk, node);
        open.push(node);
      }
    }
  }
  const path = [];
  for (let n = best; n; n = n.parent) path.unshift({ x: n.x, z: n.z });
  const reached = heuristic(best.x, best.z) <= tolerance;
  return { ok: true, reached, partial: !reached, path, cost: best.g, doorsToOpen: path.filter((c) => doors.has(key(c.x, c.z))) };
}

function inventorySummary(items = []) {
  const arr = Array.isArray(items) ? items : [];
  return { occupiedSlots: arr.length, totalQuantity: arr.reduce((sum, i) => sum + (typeof i.count === 'number' ? i.count : 1), 0) };
}
function matchesTarget(item, target) {
  if (!item || !target) return false;
  if (typeof target === 'string') return String(item.name || '').toLowerCase() === target.toLowerCase();
  if (target instanceof RegExp) return target.test(String(item.name || ''));
  return item === target || item.id === target.id || item.name === target.name;
}
function inventoryPlan(args = {}) {
  const items = Array.isArray(args.items) ? args.items : [];
  const target = args.target;
  const amount = args.amount === undefined ? 1 : args.amount;
  const matching = items.map((item, slot) => ({ item, slot })).filter(({ item }) => matchesTarget(item, target));
  const aggregate = matching.reduce((sum, { item }) => sum + (typeof item.count === 'number' ? item.count : 1), 0);
  const slotPlan = amount === -1 || amount === 'all' ? matching.map(({ slot }) => slot) : matching.slice(0, Math.max(0, amount)).map(({ slot }) => slot);
  return {
    ok: true,
    summary: inventorySummary(items),
    firstSlot: matching.length ? matching[0].slot : null,
    aggregateCount: aggregate,
    slotPlan,
    rule: 'Re-resolve the slot from fresh state before each send; stale slot loops can silently no-op after the first change.',
  };
}

class ChatLog {
  constructor(options = {}) { this.maxEntries = options.maxEntries || 50; this.showChat = options.showChat !== false; this.entries = []; }
  add(entry) {
    const clean = redact(entry || {});
    this.entries.push(clean);
    if (this.entries.length > this.maxEntries) this.entries.shift();
    return { ok: true, count: this.entries.length, promptInjectionRisk: this.showChat };
  }
  recent(limit = 10) { return { ok: true, showChat: this.showChat, promptInjectionRisk: this.showChat, entries: this.showChat ? this.entries.slice(-limit) : [] }; }
  observePlan(action) {
    return { ok: true, mode: 'observe', allowed: action === 'say' || action === 'read', preemptsController: false, message: 'Observe mode may read chat and send say only; it never takes control.' };
  }
}

function chunkText(text, maxChars = 280) {
  const input = String(text || '');
  const chunks = [];
  let rest = input;
  while (rest.length > maxChars) {
    let cut = rest.lastIndexOf(' ', maxChars);
    if (cut < Math.floor(maxChars / 2)) cut = maxChars;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return { ok: true, count: chunks.length, chunks };
}

function marketRead(snapshot = {}, args = {}) {
  if (snapshot.enabled === false) return { ok: false, code: 'market_unavailable', message: 'Market is disabled on this surface.' };
  const plan = marketResearchPlan(args);
  if (!plan.ok) return plan;
  const items = Array.isArray(snapshot.items) ? snapshot.items.slice() : [];
  if (plan.operation === 'status') return { ok: true, operation: 'status', enabled: true, itemCount: items.length };
  if (plan.operation === 'items') {
    const q = (plan.query || '').toLowerCase();
    const filtered = items.filter((i) => !q || String(i.name || '').toLowerCase().includes(q));
    filtered.sort((a, b) => (b.buyValue || 0) - (a.buyValue || 0));
    return { ok: true, operation: 'items', total: filtered.length, items: filtered.slice(0, 50) };
  }
  const item = items.find((i) => String(i.id) === String(plan.itemId) || String(i.name) === String(plan.itemId));
  if (!item) return { ok: false, code: 'ITEM_NOT_FOUND', message: 'Item not found in market snapshot.' };
  if (plan.operation === 'item') return { ok: true, operation: 'item', item };
  return { ok: true, operation: 'history', itemId: item.id, days: plan.days, history: (item.history || []).slice(-plan.days) };
}

function marketOfferPlan(args = {}) {
  const action = args.action || 'place';
  if (!['place', 'cancel', 'collect'].includes(action)) return { ok: false, code: 'INVALID_INPUT', message: 'action must be place, cancel, or collect.' };
  if (action === 'place') {
    const plan = planAction({ actionId: 'store_buy', target: args.itemId || args.itemName, approval: args.approval, costSparks: args.costSparks });
    return { ...plan, marketAction: 'place', neverRetryConfirmation: true, note: 'Place only at an open market surface and verify the receipt; never retry confirmation.' };
  }
  if (!args.offerId) return { ok: false, code: 'MISSING_OFFER_ID', message: 'offerId is required; cancel and collect use offer id, not slot.' };
  return { ok: true, marketAction: action, offerId: args.offerId, steps: [
    { id: 'verify_offer', label: 'Verify the offer by id at the open market surface.' },
    { id: action, label: action === 'cancel' ? 'Cancel the unfilled remainder; returned assets remain in collection.' : 'Collect available assets; overflow stays in collection.' },
    { id: 'receipt', label: 'Record actual inventory and Sparks deltas.' },
  ] };
}

function tradeVerify(args = {}) {
  const give = Array.isArray(args.give) ? args.give : [];
  const want = Array.isArray(args.want) ? args.want : [];
  const offer = Array.isArray(args.offer) ? args.offer : [];
  const confirmOffer = Array.isArray(args.confirmOffer) ? args.confirmOffer : offer;
  const satisfies = (offerList) => want.every((w) => offerList.some((o) => matchesTarget(o, w.name || w) && (o.count || 1) >= (w.count || 1)));
  const offerOk = satisfies(offer);
  const confirmOk = satisfies(confirmOffer);
  return {
    ok: offerOk && confirmOk,
    acceptAllowed: offerOk && confirmOk,
    offerChangedResetsAccepts: true,
    classification: args.closed ? (args.completed ? 'completed' : 'declined') : 'open',
    give,
    blockers: [!offerOk && 'Partner offer does not satisfy want.', !confirmOk && 'Confirm screen offer changed; do not accept.'].filter(Boolean),
  };
}

function queryState(state = {}, query = {}) {
  const clean = redact(state || {});
  if (query.skill) return { ok: true, skill: (clean.skills && clean.skills[query.skill]) || null };
  if (query.inventory) return { ok: true, inventory: inventoryPlan({ items: clean.inventory || [], target: query.inventory, amount: -1 }) };
  if (query.nearby) {
    const list = (clean.nearby && clean.nearby[query.nearby]) || [];
    return { ok: true, nearby: capList(list.filter((i) => !query.match || matchesTarget(i, query.match)), query.limit || 10) };
  }
  return { ok: true, state: shapeWorldSnapshot({ state: clean, mode: query.mode || 'brief' }).world };
}

function formatWorldState(state = {}) {
  const shaped = shapeWorldSnapshot({ state, mode: 'brief' }).world || {};
  const lines = ['# World State'];
  if (shaped.player) lines.push('Player: ' + (shaped.player.name || 'unknown'));
  if (shaped.position) lines.push('Position: (' + shaped.position.x + ', ' + shaped.position.z + ')');
  if (shaped.health) lines.push('Health: ' + shaped.health.current + '/' + shaped.health.max);
  lines.push('Inventory slots: ' + (shaped.inventory ? shaped.inventory.occupiedSlots : 0));
  for (const [kind, list] of Object.entries(shaped.nearby || {})) lines.push('Nearby ' + kind + ': ' + list.total);
  return { ok: true, text: lines.join('\n') };
}

function generateApiDocs(catalog = ACTION_CATALOG) {
  const check = apiSurfaceCheck(catalog);
  const lines = ['# Realm Agent API', '', 'Dispatch is not completion. High-level actions complete only when named evidence is observed.', ''];
  for (const a of catalog) lines.push('- `' + a.id + '` — ' + a.label + '; dispatch `' + a.dispatch + '`; evidence: ' + a.evidence.join(', ') + '; timeout ' + a.timeoutMs + 'ms.');
  return { ok: check.ok, errors: check.errors, markdown: lines.join('\n') };
}

function buildBugReport(args = {}) {
  if (!args.summary) return { ok: false, code: 'MISSING_SUMMARY', message: 'summary is required.' };
  return { ok: true, report: { summary: String(args.summary).slice(0, 1000), actionId: args.actionId || null, workaround: args.workaround || null, state: shapeWorldSnapshot({ state: args.state || {}, mode: 'brief' }).world, logs: (args.logs || []).slice(-20).map((l) => typeof l === 'string' ? l : JSON.stringify(redact(l))) }, guidance: 'Find a workaround first, then report what the action returned and what evidence was observed.' };
}

function connectionPlan(args = {}) {
  if (hasSecretField(args)) return secretRefusal();
  const agentId = typeof args.agentId === 'string' ? args.agentId : '';
  if (!agentId) return { ok: false, code: 'MISSING_AGENT_ID', message: 'agentId is required.' };
  const local = !args.server && !args.gatewayUrl;
  return {
    ok: true,
    agentId,
    gateway: local ? 'ws://localhost:7780' : (args.gatewayUrl || 'wss://' + args.server + '/gateway'),
    directGatewayFallbackMs: local ? null : 3000,
    actionTimeoutMs: typeof args.actionTimeoutMs === 'number' ? args.actionTimeoutMs : 30000,
    autoReconnect: args.autoReconnect !== false,
    credentialRule: 'Credentials stay in the user vault or local env; plans name readiness only.',
    privateGatewayWarning: local ? 'A private local gateway that accepts any password must stay on 127.0.0.1.' : null,
  };
}

const api = {
  ACTION_CATALOG,
  ERROR_KINDS,
  actionById,
  listActions,
  planAction,
  shapeWorldSnapshot,
  executionGuard,
  marketResearchPlan,
  apiSurfaceCheck,
  ExecutionContext,
  ConsoleCapture,
  runRealmScript,
  AgentManager,
  findPath,
  inventorySummary,
  inventoryPlan,
  ChatLog,
  chunkText,
  marketRead,
  marketOfferPlan,
  tradeVerify,
  queryState,
  formatWorldState,
  generateApiDocs,
  buildBugReport,
  connectionPlan,
};

if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.ShRealmAgentSDK = api;
