'use strict';
/* Workflow run receipt binding (2026-11-27).
 *
 * Pure helpers shared by the foreground and background workflow routes.
 * The receipt is the money record: it names the exact charge/refund state,
 * timing, delivery, and any output truncation. Token usage is explicit:
 * measured numbers when a step reports them, null when it does not. This
 * module never estimates tokens or cost.
 */
const crypto = require('node:crypto');

const OUTPUT_CAP = 4000;
const INPUT_CAP = 200;

function makeRunId(prefix = 'wf', now = Date.now(), random = crypto.randomUUID) {
  const suffix = String(random()).replace(/[^a-zA-Z0-9]/g, '').slice(-12) || 'run';
  return `${prefix}_${now}_${suffix}`;
}

function isDelivered(step) {
  if (!step || step.status !== 'completed') return false;
  const output = typeof step.output === 'string' ? step.output.trim() : '';
  const tools = Array.isArray(step.tools) ? step.tools : [];
  return output.length > 0 || tools.length > 0;
}

function countDelivered(results) {
  return (Array.isArray(results) ? results : []).filter(isDelivered).length;
}

function capText(value, max = OUTPUT_CAP) {
  const text = typeof value === 'string' ? value : value == null ? '' : String(value);
  const limit = Number.isFinite(Number(max)) && Number(max) >= 0 ? Number(max) : OUTPUT_CAP;
  return {
    text: text.slice(0, limit),
    chars: text.length,
    truncated: text.length > limit,
  };
}

function _num(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function normalizeUsage(step) {
  const usage = (step && (step.usage || step.tokens)) || {};
  const tokensIn = _num(
    step && (step.tokensIn ?? step.inputTokens ?? usage.prompt_tokens ?? usage.input_tokens ?? usage.prompt_eval_count ?? usage.input)
  );
  const tokensOut = _num(
    step && (step.tokensOut ?? step.outputTokens ?? usage.completion_tokens ?? usage.output_tokens ?? usage.eval_count ?? usage.output)
  );
  const explicitTotal = _num(step && (step.totalTokens ?? usage.total_tokens ?? usage.total));
  const totalTokens = explicitTotal != null
    ? explicitTotal
    : tokensIn != null && tokensOut != null ? tokensIn + tokensOut : null;
  return { tokensIn, tokensOut, totalTokens };
}

function summarizeStep(step, index = 0) {
  const capped = capText(step && step.output, OUTPUT_CAP);
  const usage = normalizeUsage(step || {});
  return {
    step: Number(step && step.step) || index + 1,
    agent: step && step.agent ? String(step.agent) : null,
    status: step && step.status ? String(step.status) : 'unknown',
    delivered: isDelivered(step),
    output: capped.text,
    outputChars: capped.chars,
    outputTruncated: capped.truncated,
    tools: Array.isArray(step && step.tools) ? step.tools.slice(0, 20) : [],
    error: step && step.error ? String(step.error).slice(0, 500) : null,
    provider: step && step.provider ? String(step.provider) : null,
    model: step && step.model ? String(step.model) : null,
    durationMs: _num(step && step.durationMs),
    tokensIn: usage.tokensIn,
    tokensOut: usage.tokensOut,
    totalTokens: usage.totalTokens,
  };
}

function buildWorkflowReceipt(input = {}) {
  const results = Array.isArray(input.results) ? input.results : [];
  const stepResults = results.map(summarizeStep);
  const deliveredSteps = countDelivered(results);
  const failedSteps = Number.isFinite(Number(input.failedSteps))
    ? Number(input.failedSteps)
    : results.filter((r) => r && r.status === 'failed').length;
  const usageComplete = stepResults.length > 0 && stepResults.every((s) => s.totalTokens != null);
  const sumUsage = (key) => usageComplete ? stepResults.reduce((sum, s) => sum + s[key], 0) : null;
  const cappedInput = capText(input.input, INPUT_CAP);
  const cappedOutput = capText(input.output, OUTPUT_CAP);
  const startedAt = input.startedAt || null;
  const completedAt = input.completedAt || null;
  const durationMs = _num(input.durationMs);
  return {
    runId: input.runId || null,
    workflowId: input.workflowId || null,
    workflow: input.workflow || null,
    input: cappedInput.text,
    inputChars: cappedInput.chars,
    inputTruncated: cappedInput.truncated,
    steps: results.length,
    failedSteps,
    deliveredSteps,
    status: input.status || 'unknown',
    interrupted: Boolean(input.interrupted),
    charged: _num(input.charged) || 0,
    refunded: _num(input.refunded) || 0,
    refund_failed: Boolean(input.refundFailed),
    refundError: input.refundError ? String(input.refundError).slice(0, 500) : null,
    startedAt,
    completedAt,
    durationMs,
    output: cappedOutput.text,
    outputChars: cappedOutput.chars,
    outputTruncated: cappedOutput.truncated,
    tools: stepResults.reduce((acc, s) => acc.concat(s.tools || []), []).slice(0, 20),
    stepResults,
    tokensIn: sumUsage('tokensIn'),
    tokensOut: sumUsage('tokensOut'),
    totalTokens: sumUsage('totalTokens'),
    usageComplete,
    label: input.label || 'SIM',
  };
}

function getIdempotencyKey(req) {
  const headers = (req && req.headers) || {};
  const body = (req && req.body) || {};
  const raw = headers['idempotency-key'] || headers['Idempotency-Key'] || body.idempotencyKey || body.clientRunId;
  if (typeof raw !== 'string') return null;
  const key = raw.trim();
  return /^[A-Za-z0-9._:-]{8,128}$/.test(key) ? key : null;
}

function reserveWorkflowRun(map, key, runId) {
  if (!map || !key) return null;
  if (map.has(key)) return map.get(key);
  map.set(key, runId);
  return null;
}

function releaseWorkflowRun(map, key, runId) {
  if (!map || !key) return;
  if (!runId || map.get(key) === runId) map.delete(key);
}

module.exports = {
  OUTPUT_CAP,
  INPUT_CAP,
  makeRunId,
  isDelivered,
  countDelivered,
  capText,
  normalizeUsage,
  summarizeStep,
  buildWorkflowReceipt,
  getIdempotencyKey,
  reserveWorkflowRun,
  releaseWorkflowRun,
};
