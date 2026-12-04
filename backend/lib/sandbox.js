'use strict';
/**
 * lib/sandbox.js — the ONLY way ShaddaiAI runs user/agent-supplied code.
 *
 * SECURITY (2026-12 sweep C1/C2/M2): the previous runner used node:vm with
 * host-realm objects (console, Object, Function, setTimeout) in the context.
 * `console.log.constructor('return process')()` escaped it — unauthenticated
 * RCE through /api/skills/run (js-eval), /api/terminal/tg and Telegram /code.
 *
 * Now:
 *   - Code execution is DISABLED unless CODE_EXECUTION_ENABLED=true.
 *   - When enabled it runs ONLY in isolated-vm (a separate V8 isolate with no
 *     host objects, no require/process/fs/network, a memory cap and a CPU
 *     timeout). isolated-vm is an optional dependency: if it is not installed
 *     the runner refuses rather than falling back to node:vm.
 *   - node:vm is never used for untrusted code again.
 */
const MAX_CODE_LENGTH = 10000;

function codeExecutionEnabled() {
  return String(process.env.CODE_EXECUTION_ENABLED || '').toLowerCase() === 'true';
}

function _loadIvm() {
  try { return require('isolated-vm'); } catch (_) { return null; }
}

/**
 * @param {string} code
 * @param {{timeoutMs?:number, memoryMb?:number}} [opts]
 * @returns {Promise<{success:boolean, output:string[], error:string|null, result?:string}>}
 */
async function runSandboxedJs(code, { timeoutMs = 3000, memoryMb = 32 } = {}) {
  if (typeof code !== 'string' || code.length > MAX_CODE_LENGTH) {
    return { success: false, output: [], error: `code must be a string ≤ ${MAX_CODE_LENGTH} characters` };
  }
  if (!codeExecutionEnabled()) {
    return { success: false, output: [], error: 'code execution is disabled on this server (CODE_EXECUTION_ENABLED is off)', disabled: true };
  }
  const ivm = _loadIvm();
  if (!ivm) {
    return { success: false, output: [], error: 'code execution needs the isolated-vm package; refusing to run without a real isolate', disabled: true };
  }
  const output = [];
  const isolate = new ivm.Isolate({ memoryLimit: Math.max(8, Math.min(memoryMb, 128)) });
  try {
    const context = await isolate.createContext();
    const jail = context.global;
    await jail.set('globalThis', jail.derefInto());
    // Only primitives cross the boundary: the callback receives copied strings.
    await jail.set('__emit', new ivm.Callback((level, text) => {
      if (output.length < 200) output.push((level ? level + ': ' : '') + String(text).slice(0, 2000));
    }));
    await context.eval(`
      const __fmt = (a) => a.map((x) => { try { return typeof x === 'string' ? x : JSON.stringify(x); } catch (_) { return String(x); } }).join(' ');
      globalThis.console = Object.freeze({
        log: (...a) => __emit('', __fmt(a)),
        warn: (...a) => __emit('WARN', __fmt(a)),
        error: (...a) => __emit('ERR', __fmt(a)),
      });
      globalThis.output = { push: (v) => __emit('', __fmt([v])) };
    `);
    const value = await context.eval(code, { timeout: Math.max(50, Math.min(timeoutMs, 10000)), copy: true });
    return { success: true, output, error: null, result: value === undefined ? '' : String(typeof value === 'object' ? JSON.stringify(value) : value).slice(0, 4000) };
  } catch (e) {
    return { success: false, output, error: String((e && e.message) || e).slice(0, 500) };
  } finally {
    try { isolate.dispose(); } catch (_) { /* already disposed */ }
  }
}

module.exports = { runSandboxedJs, codeExecutionEnabled, MAX_CODE_LENGTH, IS_HARD_ISOLATE: true };
