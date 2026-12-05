'use strict';
/* Workflow receipt + paid-meter fail-closed pins (2026-11-27).
 * Covers the pure receipt helper behaviorally and the route wiring by
 * source pins (the full router needs express + provider stubs).
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const receiptLib = require('../lib/workflow-run-receipt');
const src = fs.readFileSync(path.join(__dirname, '..', 'api-proxy-routes.js'), 'utf8');
const mainStart = src.indexOf('const runWorkflowStreaming');
const mainEnd = src.indexOf("router.post('/workflows/run', runWorkflowStreaming)", mainStart);
const main = src.slice(mainStart, mainEnd);
const bgStart = src.indexOf("router.post('/workflow/:id/run'");
const bgEnd = src.indexOf("router.delete('/workflow/:id'", bgStart);
const bg = src.slice(bgStart, bgEnd);
const dashboard = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');

test('run ids stay unique inside the same millisecond', () => {
  let n = 0;
  const random = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  const a = receiptLib.makeRunId('wf', 123, random);
  const b = receiptLib.makeRunId('wf', 123, random);
  assert.notStrictEqual(a, b);
  assert.match(a, /^wf_123_/);
});

test('delivery requires substance, not just completed status', () => {
  assert.strictEqual(receiptLib.isDelivered({ status: 'completed', output: '', tools: [] }), false);
  assert.strictEqual(receiptLib.isDelivered({ status: 'completed', output: '  ', tools: [] }), false);
  assert.strictEqual(receiptLib.isDelivered({ status: 'completed', output: 'done', tools: [] }), true);
  assert.strictEqual(receiptLib.isDelivered({ status: 'completed', output: '', tools: ['search'] }), true);
  assert.strictEqual(receiptLib.isDelivered({ status: 'failed', output: 'error text', tools: [] }), false);
});

test('receipt records money, timing, truncation, and measured usage', () => {
  const long = 'x'.repeat(4500);
  const receipt = receiptLib.buildWorkflowReceipt({
    runId: 'wf_test',
    workflow: 'Test',
    input: 'hello',
    results: [
      { step: 1, agent: 'NEXUS', status: 'completed', output: long, tools: [], durationMs: 12, provider: 'groq', model: 'm', usage: { prompt_tokens: 10, completion_tokens: 5 } },
      { step: 2, agent: 'QUILL', status: 'completed', output: 'ok', tools: [], durationMs: 8, provider: 'ollama', model: 'local', usage: { prompt_eval_count: 3, eval_count: 2 } },
    ],
    failedSteps: 0,
    status: 'completed',
    charged: 25,
    refunded: 0,
    startedAt: '2026-11-27T00:00:00.000Z',
    completedAt: '2026-11-27T00:00:01.000Z',
    durationMs: 1000,
    output: long,
  });
  assert.strictEqual(receipt.charged, 25);
  assert.strictEqual(receipt.durationMs, 1000);
  assert.strictEqual(receipt.deliveredSteps, 2);
  assert.strictEqual(receipt.outputChars, 4500);
  assert.strictEqual(receipt.outputTruncated, true);
  assert.strictEqual(receipt.stepResults[0].output.length, 4000);
  assert.strictEqual(receipt.tokensIn, 13);
  assert.strictEqual(receipt.tokensOut, 7);
  assert.strictEqual(receipt.totalTokens, 20);
  assert.strictEqual(receipt.usageComplete, true);
});

test('receipt leaves token totals null when usage was not measured', () => {
  const receipt = receiptLib.buildWorkflowReceipt({
    runId: 'wf_test2',
    results: [{ step: 1, agent: 'NEXUS', status: 'completed', output: 'ok', tools: [] }],
    status: 'completed',
    charged: 25,
    output: 'ok',
  });
  assert.strictEqual(receipt.tokensIn, null);
  assert.strictEqual(receipt.tokensOut, null);
  assert.strictEqual(receipt.totalTokens, null);
  assert.strictEqual(receipt.usageComplete, false);
});

test('idempotency reserve returns the existing run and release frees it', () => {
  const map = new Map();
  assert.strictEqual(receiptLib.reserveWorkflowRun(map, 'u:key-123', 'wf_a'), null);
  assert.strictEqual(receiptLib.reserveWorkflowRun(map, 'u:key-123', 'wf_b'), 'wf_a');
  receiptLib.releaseWorkflowRun(map, 'u:key-123', 'wf_b');
  assert.strictEqual(map.get('u:key-123'), 'wf_a');
  receiptLib.releaseWorkflowRun(map, 'u:key-123', 'wf_a');
  assert.strictEqual(map.has('u:key-123'), false);
  assert.strictEqual(receiptLib.getIdempotencyKey({ headers: { 'idempotency-key': 'abc-12345' }, body: {} }), 'abc-12345');
  assert.strictEqual(receiptLib.getIdempotencyKey({ headers: {}, body: { clientRunId: 'bad key!' } }), null);
});

test('paid meter failures fail closed instead of degrading to free work', () => {
  assert.match(src, /METER_UNAVAILABLE/);
  assert.doesNotMatch(src, /degrade → allow/);
  assert.match(src, /if \(byok\) return false;\s*\n\s*return _meterUnavailable\(res, actionId\);/);
});

test('main workflow charges exactly, refunds zero delivery, and saves a receipt', () => {
  const chargeAt = main.indexOf("await _chargeForAction(req, res, 'workflow_run')");
  const loopAt = main.indexOf('for (let i = 0; i < workflowDef.steps.length; i++)');
  assert.ok(chargeAt > 0 && loopAt > chargeAt, 'charge before steps');
  assert.match(main, /const deliveredCount = countDelivered\(results\)/);
  assert.match(main, /deliveredCount === 0 \? await _refundWorkflowCharge\(_wfCharge\)/);
  assert.match(main, /buildWorkflowReceipt\(\{ runId, workflowId:/);
  assert.match(main, /_saveWorkflowReceipt\(receipt\)/);
  assert.match(src, /refundForAction\(charge\.userId, 'workflow_run', charge\.charged\)/);
});

test('background workflow refuses duplicate running runs before charging', () => {
  const runningAt = bg.indexOf("wf.status === 'running'");
  const chargeAt = bg.indexOf("await _chargeForAction(req, res, 'workflow_run')");
  assert.ok(runningAt > 0 && chargeAt > runningAt, 'running guard before charge');
  assert.match(bg, /const deliveredCount = countDelivered\(stepResults\)/);
  assert.match(bg, /deliveredCount === 0 \? await _refundWorkflowCharge\(_wfCharge\)/);
  assert.match(bg, /_saveWorkflowReceipt\(receipt\)/);
  assert.match(bg, /wf\.refund_failed = _refund\.refundFailed/);
});

test('dashboard uses the paid workflow contract without duplicate fallback', () => {
  assert.match(dashboard, /'Accept': 'text\/event-stream'/);
  assert.match(dashboard, /'Idempotency-Key': idempotencyKey/);
  assert.match(dashboard, /contentType\.includes\('application\/json'\)/);
  assert.match(dashboard, /const canFallback = !serverReceipt && !r\.runId/);
  assert.match(dashboard, /no duplicate fallback/);
  assert.match(dashboard, /window\._wfChainRunning/);
});
