'use strict';

/**
 * Task marketplace create-time tools contract (G1
 * money/trust, 2026-11-27).
 *
 * Create stored any `tools` value verbatim, so a task naming
 * tools the engine cannot run — unknown names, an empty
 * list, duplicates, non-string entries — was recorded behind
 * 200, collected bids, was accepted, and recorded an escrow
 * note for work that could never execute. The refusal only
 * surfaced at execute, after money was committed.
 *
 * Law: a task is recorded only when it names at least one
 * tool the engine registry can run. Planning fails closed
 * exactly as execution does: no engine registry is a 503, a
 * malformed list (not an array, empty, a non-string or empty
 * entry, a repeated tool) is a 400, and a tool the registry
 * cannot run is a 422 — all before anything is recorded.
 * Pure validation; the route owns recording.
 */

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function validateTaskTools(tools, toolsRegistry) {
  if (!isPlainObject(toolsRegistry)) {
    return { ok: false, status: 503, message: 'Task execution engine is unavailable' };
  }
  if (!Array.isArray(tools) || tools.length === 0) {
    return { ok: false, status: 400, message: 'Task must name at least one tool to execute' };
  }
  const seen = new Set();
  for (const name of tools) {
    if (typeof name !== 'string' || !name) {
      return { ok: false, status: 400, message: 'Task tool list is malformed' };
    }
    if (seen.has(name)) {
      return { ok: false, status: 400, message: `Task tool list names '${name}' more than once` };
    }
    seen.add(name);
    const tool = toolsRegistry[name];
    if (!tool || typeof tool.execute !== 'function') {
      return { ok: false, status: 422, message: `Task tool '${name}' is not available` };
    }
  }
  return { ok: true, tools: [...tools] };
}

module.exports = { validateTaskTools };
