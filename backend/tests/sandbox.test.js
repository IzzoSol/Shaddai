// Sweep C1/C2/M2: user code never runs in node:vm (not a security boundary).
// Execution is OFF unless CODE_EXECUTION_ENABLED=true, and even then it needs a
// real V8 isolate (isolated-vm) — there is no in-process fallback.
const { runSandboxedJs, codeExecutionEnabled, IS_HARD_ISOLATE } = require('../lib/sandbox');

let hasIvm = false; try { require.resolve('isolated-vm'); hasIvm = true; } catch (_) {}

describe('runSandboxedJs (fail-closed)', () => {
  const saved = process.env.CODE_EXECUTION_ENABLED;
  afterEach(() => { if (saved === undefined) delete process.env.CODE_EXECUTION_ENABLED; else process.env.CODE_EXECUTION_ENABLED = saved; });

  test('disabled by default', async () => {
    delete process.env.CODE_EXECUTION_ENABLED;
    expect(codeExecutionEnabled()).toBe(false);
    const r = await runSandboxedJs('console.log(1)');
    expect(r.success).toBe(false);
    expect(r.disabled).toBe(true);
  });

  test('the classic vm escape cannot run (no vm fallback)', async () => {
    delete process.env.CODE_EXECUTION_ENABLED;
    const r = await runSandboxedJs("this.constructor.constructor('return process')().exit(1)");
    expect(r.success).toBe(false);
  });

  test('enabled without isolated-vm still refuses', async () => {
    process.env.CODE_EXECUTION_ENABLED = 'true';
    if (hasIvm) return; // covered by the isolate tests below
    const r = await runSandboxedJs('console.log(1)');
    expect(r.success).toBe(false);
    expect(r.error).toMatch(/isolated-vm/);
  });

  (hasIvm ? test : test.skip)('with isolated-vm: output captured, no host objects, timeout', async () => {
    process.env.CODE_EXECUTION_ENABLED = 'true';
    const a = await runSandboxedJs('console.log("hi", 2 + 2, typeof require, typeof process)');
    expect(a.success).toBe(true);
    expect(a.output.join(' ')).toContain('hi 4 undefined undefined');
    const b = await runSandboxedJs('while(true){}', { timeoutMs: 300 });
    expect(b.success).toBe(false);
  });

  test('rejects oversized code', async () => {
    const r = await runSandboxedJs('x'.repeat(10001));
    expect(r.success).toBe(false);
    expect(r.error).toMatch(/10000/);
  });

  test('reports a hard isolate', () => { expect(IS_HARD_ISOLATE).toBe(true); });
});
