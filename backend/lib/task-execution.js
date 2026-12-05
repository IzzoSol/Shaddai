'use strict';

/**
 * Task marketplace execution law (G1 money/trust, 2026-11-27).
 *
 * Execute recorded `success: true` with the output string
 * "Executed tools: ..." without invoking any tool — the
 * agent-engine call was a commented-out TODO — and completion
 * then charged the creator and credited the agent for work
 * that never ran.
 *
 * Law: a successful result exists only when every tool the
 * task names actually ran through the engine registry and
 * returned. Planning fails closed: no engine registry is a
 * 503, an empty or malformed tool list and any tool the
 * registry cannot run are a 422, and malformed per-tool
 * params are a 400 — all before anything runs or is
 * recorded. Running is sequential; the first tool that
 * throws ends the run as a failure naming that tool, so no
 * later tool runs on a broken result and completion can
 * never pay for it. Pure planning/validation; the runner
 * only calls the execute functions the plan resolved.
 */

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function planTaskExecution(task, toolsRegistry) {
  if (!isPlainObject(toolsRegistry)) {
    return { ok: false, status: 503, message: 'Task execution engine is unavailable' };
  }
  const tools = task && typeof task === 'object' ? task.tools : null;
  if (!Array.isArray(tools) || tools.length === 0) {
    return { ok: false, status: 422, message: 'Task names no tools to execute' };
  }
  const steps = [];
  for (const name of tools) {
    if (typeof name !== 'string' || !name) {
      return { ok: false, status: 422, message: 'Task tool list is malformed' };
    }
    const tool = toolsRegistry[name];
    if (!tool || typeof tool.execute !== 'function') {
      return { ok: false, status: 422, message: `Task tool '${name}' is not available` };
    }
    steps.push({ name, execute: tool.execute });
  }
  return { ok: true, steps };
}

function validateToolParams(toolParams, toolNames) {
  if (toolParams === undefined || toolParams === null) {
    return { ok: true, params: {} };
  }
  if (!isPlainObject(toolParams)) {
    return { ok: false, status: 400, message: 'toolParams must be an object keyed by tool name' };
  }
  const params = {};
  for (const name of toolNames || []) {
    const entry = toolParams[name];
    if (entry === undefined) {
      params[name] = {};
    } else if (!isPlainObject(entry)) {
      return { ok: false, status: 400, message: `toolParams for '${name}' must be an object` };
    } else {
      params[name] = entry;
    }
  }
  return { ok: true, params };
}

async function runTaskExecution(plan, params) {
  const toolOutputs = {};
  for (const step of plan.steps) {
    try {
      toolOutputs[step.name] = await step.execute((params && params[step.name]) || {});
    } catch (e) {
      return {
        ok: false,
        failedTool: step.name,
        error: e && e.message ? e.message : 'tool execution failed',
        toolOutputs,
      };
    }
  }
  return { ok: true, toolOutputs };
}

module.exports = { planTaskExecution, validateToolParams, runTaskExecution };
