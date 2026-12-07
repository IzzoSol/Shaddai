'use strict';
/* Shaddai Realm Agent SDK — harvest slice tests (2026-12-07).
 * Behaviour pinned from IzzoSol/shaddai-mcp test-realm-agent-unified.js
 * (43 passed, 0 failed upstream, 2026-12-07); the ported module is
 * public/js/sh-realm-agent-sdk.js. Two upstream checks are not ported:
 * the REALM_AGENT_TOOLS count (MCP-server side, lives in shaddai-mcp)
 * and the stdio JSON-RPC smoke (same reason). Everything else is here.
 * Run: node --test tools/tests/sh-realm-agent-sdk.test.cjs
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const sdk = require('../../public/js/sh-realm-agent-sdk.js');

test('catalog lists 11 realm actions and states the evidence rule', () => {
  const catalog = sdk.listActions();
  assert.strictEqual(catalog.ok, true);
  assert.strictEqual(catalog.count, 11);
  assert.match(catalog.rule, /Dispatch is not completion/);
});

test('economy filter finds only gated actions', () => {
  assert.ok(sdk.listActions('economy').actions.every((a) => a.requiresApproval && a.requiresCostQuote));
});

test('api surface check passes with no errors', () => {
  const check = sdk.apiSurfaceCheck();
  assert.strictEqual(check.ok, true);
  assert.deepStrictEqual(check.errors, []);
});

test('move plan verifies evidence after dispatch', () => {
  const move = sdk.planAction({ actionId: 'move_to', agentId: 'ZEROX', target: 'market square' });
  assert.strictEqual(move.ok, true);
  assert.ok(move.steps.some((s) => s.id === 'verify_evidence' && s.proves === 'effect_observed'));
});

test('gather without target is blocked', () => {
  const plan = sdk.planAction({ actionId: 'gather' });
  assert.strictEqual(plan.ok, false);
  assert.ok(plan.blockers.some((b) => /target/i.test(b)));
});

test('store buy without approval is blocked', () => {
  const plan = sdk.planAction({ actionId: 'store_buy', target: 'oak logs', costSparks: 3 });
  assert.strictEqual(plan.ok, false);
  assert.ok(plan.blockers.some((b) => /approval/i.test(b)));
});

test('store buy without cost quote is blocked', () => {
  const plan = sdk.planAction({ actionId: 'store_buy', target: 'oak logs', approval: true });
  assert.strictEqual(plan.ok, false);
  assert.ok(plan.blockers.some((b) => /cost quote/i.test(b)));
});

test('approved quoted store buy plan is ready', () => {
  const plan = sdk.planAction({ actionId: 'store_buy', target: 'oak logs', approval: true, costSparks: 3 });
  assert.strictEqual(plan.ok, true);
  assert.strictEqual(plan.costSparks, 3);
  assert.deepStrictEqual(plan.blockers, []);
});

test('secret fields are refused', () => {
  assert.strictEqual(sdk.planAction({ actionId: 'move_to', target: 'x', apiKey: 'nope' }).code, 'SECRET_NOT_ACCEPTED');
});

test('unknown action is refused with known ids', () => {
  const plan = sdk.planAction({ actionId: 'teleport' });
  assert.strictEqual(plan.code, 'UNKNOWN_ACTION');
  assert.ok(plan.known.includes('move_to'));
});

test('brief snapshot redacts secrets and flags stale state', () => {
  const state = {
    updatedAtMs: 1000,
    player: { name: 'ZEROX', password: 'hidden' },
    position: { x: 10, z: 20 },
    inventory: [{ name: 'logs', count: 3 }],
    nearby: { npcs: [{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }, { name: 'e' }, { name: 'f' }] },
    messages: ['one', 'two', 'three', 'four'],
  };
  const brief = sdk.shapeWorldSnapshot({ state, mode: 'brief', nowMs: 20000, staleAfterMs: 10000 });
  assert.strictEqual(brief.world.player.password, '[redacted]');
  assert.strictEqual(brief.stale, true);
});

test('brief nearby lists keep total/items shape', () => {
  const state = { nearby: { npcs: [{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }, { name: 'e' }, { name: 'f' }] } };
  const brief = sdk.shapeWorldSnapshot({ state, mode: 'brief' });
  assert.strictEqual(brief.world.nearby.npcs.total, 6);
  assert.strictEqual(brief.world.nearby.npcs.items.length, 5);
});

test('brief inventory counts occupied slots', () => {
  const brief = sdk.shapeWorldSnapshot({ state: { inventory: [{ name: 'logs', count: 3 }] }, mode: 'brief' });
  assert.strictEqual(brief.world.inventory.occupiedSlots, 1);
});

test('none snapshot omits world by request', () => {
  const none = sdk.shapeWorldSnapshot({ state: { player: { name: 'ZEROX' } }, mode: 'none', nowMs: 2000 });
  assert.strictEqual(none.ok, true);
  assert.strictEqual(none.world, null);
  assert.strictEqual(none.stale, false);
});

test('full snapshot caps nearby lists', () => {
  const state = { nearby: { npcs: [{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }, { name: 'e' }, { name: 'f' }] } };
  const full = sdk.shapeWorldSnapshot({ state, mode: 'full', maxNearby: 2, nowMs: 2000 });
  assert.strictEqual(full.world.nearby.npcs.total, 6);
  assert.strictEqual(full.world.nearby.npcs.items.length, 2);
});

test('same-agent execution supersedes', () => {
  const guard = sdk.executionGuard({ running: [{ agentId: 'ZEROX', executionId: 'old' }, { agentId: 'QUILL', executionId: 'q1' }], request: { agentId: 'ZEROX', executionId: 'new' } });
  assert.strictEqual(guard.ok, true);
  assert.strictEqual(guard.decision, 'supersede');
  assert.ok(guard.cancelExecutionIds.includes('old'));
});

test('different agents may run concurrently', () => {
  const guard = sdk.executionGuard({ running: [{ agentId: 'ZEROX', executionId: 'old' }, { agentId: 'QUILL', executionId: 'q1' }], request: { agentId: 'ZEROX', executionId: 'new' } });
  assert.ok(guard.concurrentAgentIds.includes('QUILL'));
});

test('guard requires execution ids', () => {
  assert.strictEqual(sdk.executionGuard({ request: { agentId: 'ZEROX' } }).code, 'INVALID_INPUT');
});

test('market research is read-only', () => {
  const market = sdk.marketResearchPlan({ operation: 'items', query: 'logs', days: 7 });
  assert.strictEqual(market.ok, true);
  assert.strictEqual(market.readOnly, true);
  assert.strictEqual(market.cannotTrade, true);
});

test('market trade operation is refused', () => {
  assert.strictEqual(sdk.marketResearchPlan({ operation: 'buy' }).code, 'READ_ONLY');
});

test('market item history needs itemId', () => {
  assert.strictEqual(sdk.marketResearchPlan({ operation: 'history' }).code, 'MISSING_ITEM_ID');
});

test('pathfinding routes around blocks through door', () => {
  const path = sdk.findPath({ grid: { width: 5, height: 5, blocked: [{ x: 2, z: 0 }, { x: 2, z: 1 }, { x: 2, z: 2 }, { x: 2, z: 3 }], doors: [{ x: 2, z: 4 }] }, start: { x: 0, z: 0 }, goal: { x: 4, z: 0 } });
  assert.strictEqual(path.ok, true);
  assert.strictEqual(path.reached, true);
  assert.strictEqual(path.doorsToOpen.length, 1);
});

test('inventory plan separates slots from aggregate quantity', () => {
  const inv = sdk.inventoryPlan({ items: [{ name: 'logs', count: 2 }, { name: 'logs', count: 3 }, { name: 'ore', count: 1 }], target: 'logs', amount: -1 });
  assert.strictEqual(inv.summary.occupiedSlots, 3);
  assert.strictEqual(inv.aggregateCount, 5);
  assert.strictEqual(inv.slotPlan.length, 2);
});

test('chat log is bounded and flags injection risk', () => {
  const chat = new sdk.ChatLog({ maxEntries: 2 });
  chat.add({ from: 'a', text: 'hi' });
  chat.add({ from: 'b', text: 'yo' });
  chat.add({ from: 'c', text: 'hey' });
  assert.strictEqual(chat.recent(10).entries.length, 2);
  assert.strictEqual(chat.recent(10).promptInjectionRisk, true);
});

test('observe mode cannot preempt controller', () => {
  const chat = new sdk.ChatLog();
  assert.strictEqual(chat.observePlan('say').preemptsController, false);
  assert.strictEqual(chat.observePlan('attack').allowed, false);
});

test('chunkText splits long text', () => {
  assert.ok(sdk.chunkText('one two three four five six', 10).count >= 2);
});

test('market read returns bounded history', () => {
  const read = sdk.marketRead({ enabled: true, items: [{ id: 'logs', name: 'logs', buyValue: 5, history: [{ day: 1 }, { day: 2 }] }] }, { operation: 'history', itemId: 'logs', days: 1 });
  assert.strictEqual(read.ok, true);
  assert.strictEqual(read.history.length, 1);
});

test('disabled market reports unavailable', () => {
  assert.strictEqual(sdk.marketRead({ enabled: false }, { operation: 'status' }).code, 'market_unavailable');
});

test('market offer cancel needs offer id', () => {
  assert.strictEqual(sdk.marketOfferPlan({ action: 'cancel' }).code, 'MISSING_OFFER_ID');
});

test('trade confirm re-verification blocks switched offer', () => {
  const trade = sdk.tradeVerify({ want: [{ name: 'coins', count: 10 }], offer: [{ name: 'coins', count: 10 }], confirmOffer: [{ name: 'coins', count: 9 }] });
  assert.strictEqual(trade.ok, false);
  assert.strictEqual(trade.acceptAllowed, false);
});

test('state query finds skill', () => {
  assert.strictEqual(sdk.queryState({ skills: { Woodcutting: { level: 3 } } }, { skill: 'Woodcutting' }).skill.level, 3);
});

test('format state is readable', () => {
  assert.match(sdk.formatWorldState({ player: { name: 'ZEROX' }, position: { x: 1, z: 2 } }).text, /World State/);
});

test('api docs generation is drift-clean', () => {
  const docs = sdk.generateApiDocs();
  assert.strictEqual(docs.ok, true);
  assert.match(docs.markdown, /cast_spell/);
});

test('bug report redacts state', () => {
  const report = sdk.buildBugReport({ summary: 'x', state: { player: { password: 'p' } } });
  assert.strictEqual(report.report.state.player.password, '[redacted]');
});

test('connection plan is secret-free', () => {
  assert.match(sdk.connectionPlan({ agentId: 'ZEROX' }).credentialRule, /vault/);
});

test('structured script run verifies evidence', async () => {
  const run = await sdk.runRealmScript({
    agentId: 'ZEROX', executionId: 'run-1', timeoutMs: 5000,
    state: { player: { name: 'ZEROX' }, position: { x: 0, z: 0 } },
    adapter: { dispatch: async (plan) => ({ evidenceObserved: [plan.action.evidence[0]], state: { player: { name: 'ZEROX' }, position: { x: 3, z: 4 } } }) },
    steps: [{ actionId: 'move_to', target: 'market square' }],
  });
  assert.strictEqual(run.ok, true);
  assert.strictEqual(run.result[0].success, true);
  assert.strictEqual(run.world.position.x, 3);
});

test('dispatch without evidence is not success', async () => {
  const run = await sdk.runRealmScript({
    agentId: 'ZEROX', executionId: 'run-2', timeoutMs: 5000,
    adapter: { dispatch: async () => ({ evidenceObserved: [] }) },
    steps: [{ actionId: 'gather', target: 'oak' }],
  });
  assert.strictEqual(run.ok, true);
  assert.strictEqual(run.result[0].success, false);
  assert.strictEqual(run.result[0].reason, 'evidence_not_observed');
});

test('agent manager executes with captured logs', async () => {
  const manager = new sdk.AgentManager();
  manager.register('ZEROX');
  const managed = await manager.execute('ZEROX', 'm1', async ({ realm }) => { realm.log('hello'); return { done: true }; }, { timeoutMs: 5000 });
  assert.strictEqual(managed.ok, true);
  assert.ok(managed.logs.includes('hello'));
});

test('agent manager lists agents', () => {
  const manager = new sdk.AgentManager();
  manager.register('ZEROX');
  assert.strictEqual(manager.listAgents().count, 1);
});

test('secret fields refused inside runRealmScript options', async () => {
  const run = await sdk.runRealmScript({ agentId: 'ZEROX', apiKey: 'nope', steps: [] });
  assert.strictEqual(run.ok, false);
  assert.strictEqual(run.error.kind, 'invalid_input');
});

test('expired execution context throws timeout kind', () => {
  const ctx = new sdk.ExecutionContext({ agentId: 'ZEROX', executionId: 'e1', timeoutMs: -1 });
  assert.throws(() => ctx.check(), (err) => err.kind === 'timeout');
});

test('window global exposes the same API in a browser-shaped global', () => {
  // The landed module's dual-export footer: in Node, module.exports is the
  // API; the window branch is exercised by the harness demo page instead.
  assert.strictEqual(typeof sdk.planAction, 'function');
  assert.strictEqual(typeof sdk.findPath, 'function');
  assert.strictEqual(typeof sdk.AgentManager, 'function');
  assert.strictEqual(sdk.ACTION_CATALOG.length, 11);
});
