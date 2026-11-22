'use strict';
const vm = require('vm');

const MAX_CODE_LENGTH = 10000;

/**
 * Run untrusted JavaScript and capture console output.
 *
 * SECURITY (2026-11-05, PIKADON audit C1) — the previous implementation
 * injected HOST-REALM intrinsics into the vm context:
 *
 *     sandbox.Math = Math;  sandbox.parseInt = parseInt;  ...
 *
 * A host-realm function carries the host realm's `Function` constructor, so
 * guest code could do `parseInt.constructor('return process')()` and reach the
 * REAL host `process` object — a full sandbox escape (arbitrary file read +
 * child-process spawn) reachable from the unauthenticated
 * `POST /api/agent/skill/:agentName/:skillId` route. The same trick also
 * worked through `output.push.constructor` and `console.log.constructor`,
 * because the injected `output` array and the injected `console` object were
 * host-realm values too.
 *
 * The fix has two parts, and BOTH are required:
 *
 *   1. REALM CORRECTNESS — nothing host-realm is handed to the guest. The
 *      output array and the `console` shim are created INSIDE the vm context,
 *      so every callable the guest can reach is a context-realm callable whose
 *      `.constructor` is the CONTEXT's `Function`, whose realm has no
 *      `process`. The context supplies its own `Math`, `JSON`, `parseInt`,
 *      `parseFloat`, `isNaN` and `isFinite` — injecting the host ones bought
 *      nothing and cost the isolation.
 *
 *   2. CODE GENERATION DISABLED — `codeGeneration: { strings: false }` turns
 *      off `eval()` and the `Function` constructor inside the context, which
 *      closes the generic "rebuild a function from a string" escape that a
 *      realm-correct vm still permits.
 *
 * `vm` is still NOT a hard security boundary (no memory cap, no syscall
 * isolation). It is a capability-limited evaluator: no `process`, no `require`,
 * no `fetch`, no timers, no filesystem, no network, a 10k-char source cap and
 * a hard wall-clock timeout. A real isolate (isolated-vm / a container runner)
 * is still the intended long-term backend — see SHADDAI_REMAINING_WORK.md.
 * Callers should additionally gate code execution behind an admin check.
 *
 * @param {string} code
 * @param {{timeoutMs?:number}} [opts]
 * @returns {Promise<{success:boolean, output:string[], error:string|null, value?:any}>}
 */
async function runSandboxedJs(code, { timeoutMs = 3000 } = {}) {
  if (typeof code !== 'string' || code.length > MAX_CODE_LENGTH) {
    return { success: false, output: [], error: `code must be a string ≤ ${MAX_CODE_LENGTH} characters` };
  }

  // Context-realm globals. Nothing host-realm crosses the boundary.
  const context = vm.createContext(Object.create(null), {
    codeGeneration: { strings: false, wasm: false },
  });

  // Bootstrap inside the context so `output` and `console` are context-realm
  // objects. If these were built on the host side, `output.push.constructor`
  // would hand the guest the host `Function` and the escape returns.
  vm.runInContext(`
    globalThis.output = [];
    globalThis.__emit = function (line) { globalThis.output.push(line); };
    globalThis.__join = function (a) { return Array.prototype.map.call(a, String).join(' '); };
    globalThis.console = Object.freeze({
      log:   function () { globalThis.__emit(globalThis.__join(arguments)); },
      error: function () { globalThis.__emit('ERR: '  + globalThis.__join(arguments)); },
      warn:  function () { globalThis.__emit('WARN: ' + globalThis.__join(arguments)); },
    });
  `, context);

  const collect = () => {
    try {
      const out = vm.runInContext('globalThis.output', context);
      return Array.from(out || []);
    } catch (_) {
      return [];
    }
  };

  try {
    const value = vm.runInContext(code, context, { timeout: timeoutMs });
    return { success: true, output: collect(), error: null, value: value === undefined ? null : value };
  } catch (e) {
    return { success: false, output: collect(), error: e.message, value: null };
  }
}

module.exports = { runSandboxedJs, MAX_CODE_LENGTH, IS_HARD_ISOLATE: false };
