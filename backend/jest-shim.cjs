/* backend/jest-shim.cjs — minimal Jest-compat shim so Jest-style suites run under node:test.
 * Covers what workflow-security.test.js uses (2026-11-20 audit) PLUS what the 22
 * backend/tests Jest-style files need (2026-11-20 conversion): expect with toBe /
 * toBeDefined / toBeTruthy / toBeFalsy / toBeNull / toBeUndefined / toEqual /
 * toStrictEqual / toHaveLength / toHaveProperty / toContain / toMatch / toThrow /
 * toBeGreaterThan / toBeGreaterThanOrEqual / toBeLessThan / toBeLessThanOrEqual /
 * toBeCloseTo / toHaveBeenCalled / toHaveBeenCalledTimes (+ .not, + .rejects.toThrow
 * with string | RegExp | constructor), asymmetric expect.arrayContaining /
 * expect.stringMatching / expect.objectContaining, and jest.fn() / jest.spyOn() /
 * jest.resetModules() / jest.useFakeTimers() + advanceTimersByTime() + useRealTimers().
 * Fake timers cover setTimeout/setInterval only (what turtle-music-session needs).
 * No jest dependency. If a suite needs a matcher not listed here, add it here —
 * do not re-add jest. */
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');

/* ---------- asymmetric matchers ---------- */
const ARRAY_CONTAINING = Symbol('arrayContaining');
const STRING_MATCHING = Symbol('stringMatching');
const OBJECT_CONTAINING = Symbol('objectContaining');

function arrayContaining(items) {
  return { [ARRAY_CONTAINING]: true, items };
}
function stringMatching(pattern) {
  return { [STRING_MATCHING]: true, pattern };
}
function objectContaining(props) {
  return { [OBJECT_CONTAINING]: true, props };
}

function deepEquals(actual, expected) {
  if (expected && typeof expected === 'object') {
    if (expected[ARRAY_CONTAINING]) {
      if (!Array.isArray(actual)) return false;
      return expected.items.every((item) =>
        actual.some((candidate) => deepEquals(candidate, item)));
    }
    if (expected[STRING_MATCHING]) {
      if (typeof actual !== 'string') return false;
      const p = expected.pattern;
      return p instanceof RegExp ? p.test(actual) : actual.includes(String(p));
    }
    if (expected[OBJECT_CONTAINING]) {
      if (actual === null || typeof actual !== 'object') return false;
      return Object.entries(expected.props).every(
        ([k, v]) => k in Object(actual) && deepEquals(actual[k], v));
    }
  }
  if (Array.isArray(expected) && Array.isArray(actual)) {
    if (expected.length !== actual.length) return false;
    return expected.every((item, i) => deepEquals(actual[i], item));
  }
  if (expected && actual && typeof expected === 'object' && typeof actual === 'object'
      && !Array.isArray(expected) && !Array.isArray(actual)) {
    const ek = Object.keys(expected);
    const ak = Object.keys(actual);
    if (ek.length !== ak.length) return false;
    return ek.every((k) => k in actual && deepEquals(actual[k], expected[k]));
  }
  try {
    assert.deepStrictEqual(actual, expected);
    return true;
  } catch {
    return false;
  }
}

/* ---------- expect matchers ---------- */
function messageIncludes(msg) {
  return (err) => {
    assert.ok(
      err && String(err.message).includes(msg),
      `expected error message to include ${JSON.stringify(msg)}, got ${err && err.message}`
    );
    return true;
  };
}

function mockCalls(actual) {
  assert.ok(
    actual && actual.mock && Array.isArray(actual.mock.calls),
    'toHaveBeenCalled* expects a jest.fn()/jest.spyOn() mock'
  );
  return actual.mock.calls;
}

function buildMatchers(actual, negated) {
  const wrap = (fn) => (...args) => {
    if (!negated) return fn(...args);
    assert.throws(() => fn(...args), /./, 'expected matcher NOT to pass, but it did');
  };
  const m = {
    toBe: wrap((expected) => assert.strictEqual(actual, expected)),
    toBeDefined: wrap(() => assert.notStrictEqual(actual, undefined)),
    toBeTruthy: wrap(() => assert.ok(actual, `expected ${actual} to be truthy`)),
    toBeFalsy: wrap(() => assert.ok(!actual, `expected ${actual} to be falsy`)),
    toBeNull: wrap(() => assert.strictEqual(actual, null)),
    toBeUndefined: wrap(() => assert.strictEqual(actual, undefined)),
    toEqual: wrap((expected) => assert.ok(
      deepEquals(actual, expected),
      `expected ${JSON.stringify(actual)} to equal ${JSON.stringify(expected)}`)),
    toStrictEqual: wrap((expected) => assert.ok(
      deepEquals(actual, expected),
      `expected ${JSON.stringify(actual)} to strictly equal ${JSON.stringify(expected)}`)),
    toHaveLength: wrap((n) => assert.strictEqual(
      actual != null && actual.length, n,
      `expected length ${actual != null && actual.length} to be ${n}`)),
    toBeGreaterThan: wrap((n) => assert.ok(actual > n, `expected ${actual} > ${n}`)),
    toBeGreaterThanOrEqual: wrap((n) => assert.ok(actual >= n, `expected ${actual} >= ${n}`)),
    toBeLessThan: wrap((n) => assert.ok(actual < n, `expected ${actual} < ${n}`)),
    toBeLessThanOrEqual: wrap((n) => assert.ok(actual <= n, `expected ${actual} <= ${n}`)),
    toBeCloseTo: wrap((expected, precision = 2) => {
      const diff = Math.abs(actual - expected);
      assert.ok(diff < 0.5 * Math.pow(10, -precision),
        `expected ${actual} to be close to ${expected} (precision ${precision})`);
    }),
    toHaveProperty: wrap((prop) => assert.ok(
      actual !== null && actual !== undefined && prop in Object(actual),
      `expected object to have property ${JSON.stringify(prop)}`
    )),
    toContain: wrap((item) => {
      if (typeof actual === 'string') assert.ok(actual.includes(item), `expected string to contain ${JSON.stringify(item)}`);
      else assert.ok(Array.isArray(actual) && actual.includes(item), 'expected array to contain item');
    }),
    toMatch: wrap((expected) => {
      assert.strictEqual(typeof actual, 'string', 'toMatch expects a string');
      if (expected instanceof RegExp) assert.ok(expected.test(actual), `expected ${JSON.stringify(actual)} to match ${expected}`);
      else assert.ok(actual.includes(String(expected)), `expected ${JSON.stringify(actual)} to contain ${JSON.stringify(expected)}`);
    }),
    toThrow: wrap((msg) => {
      assert.strictEqual(typeof actual, 'function', 'toThrow expects a function');
      if (msg === undefined) assert.throws(actual);
      else if (msg instanceof RegExp) assert.throws(actual, msg);
      else if (typeof msg === 'function') {
        assert.throws(actual, (err) => {
          assert.ok(err instanceof msg, `expected error to be instance of ${msg.name}, got ${err && err.constructor && err.constructor.name}`);
          return true;
        });
      } else assert.throws(actual, messageIncludes(msg));
    }),
    toHaveBeenCalled: wrap(() => assert.ok(
      mockCalls(actual).length > 0, 'expected mock to have been called')),
    toHaveBeenCalledTimes: wrap((n) => assert.strictEqual(
      mockCalls(actual).length, n,
      `expected mock to have been called ${n} times, got ${mockCalls(actual).length}`)),
  };
  m.not = negated ? m : buildMatchers(actual, true);
  m.rejects = {
    async toThrow(msg) {
      assert.ok(actual && typeof actual.then === 'function', 'rejects.toThrow expects a promise');
      if (msg === undefined) await assert.rejects(actual);
      else if (msg instanceof RegExp) await assert.rejects(actual, msg);
      else if (typeof msg === 'function') {
        await assert.rejects(actual, (err) => {
          assert.ok(err instanceof msg, `expected rejection to be instance of ${msg.name}, got ${err && err.constructor && err.constructor.name}`);
          return true;
        });
      } else await assert.rejects(actual, messageIncludes(msg));
    },
  };
  return m;
}

function expect(actual) {
  return buildMatchers(actual, false);
}
expect.arrayContaining = arrayContaining;
expect.stringMatching = stringMatching;
expect.objectContaining = objectContaining;

/* ---------- jest.fn / jest.spyOn ---------- */
function fn(impl) {
  const mock = (...args) => {
    mock.mock.calls.push(args);
    if (mock._impl) return mock._impl(...args);
    return mock._returnValue;
  };
  mock.mock = { calls: [] };
  mock._impl = impl || null;
  mock._returnValue = undefined;
  mock.mockResolvedValue = (value) => { mock._impl = () => Promise.resolve(value); return mock; };
  mock.mockReturnValue = (value) => { mock._returnValue = value; mock._impl = null; return mock; };
  mock.mockImplementation = (fnImpl) => { mock._impl = fnImpl; return mock; };
  mock.mockClear = () => { mock.mock.calls = []; return mock; };
  return mock;
}

function spyOn(obj, method) {
  const orig = obj[method];
  assert.strictEqual(typeof orig, 'function', `jest.spyOn: ${String(method)} is not a function`);
  const mock = fn(function (...args) { return orig.apply(obj, args); });
  mock.mockRestore = () => { obj[method] = orig; };
  obj[method] = mock;
  return mock;
}

/* ---------- jest.resetModules ---------- */
function resetModules() {
  const root = path.resolve(__dirname, '..');
  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(root) && !key.includes('node_modules')) delete require.cache[key];
  }
}

/* ---------- jest fake timers (setTimeout/setInterval only) ---------- */
const realTimers = {
  setTimeout: global.setTimeout,
  clearTimeout: global.clearTimeout,
  setInterval: global.setInterval,
  clearInterval: global.clearInterval,
};
let fakeOn = false;
let fakeNow = 0;
let fakeNextId = 1;
const fakeTimers = new Map(); // id -> { id, time, fn, args, repeat, interval }

function useFakeTimers() {
  if (fakeOn) return;
  fakeOn = true;
  fakeNow = 0;
  fakeTimers.clear();
  global.setTimeout = (fnArg, delay = 0, ...args) => {
    const id = fakeNextId++;
    fakeTimers.set(id, { id, time: fakeNow + Number(delay || 0), fn: fnArg, args, repeat: false, interval: 0 });
    return id;
  };
  global.clearTimeout = (id) => { fakeTimers.delete(id); };
  global.setInterval = (fnArg, delay = 0, ...args) => {
    const id = fakeNextId++;
    fakeTimers.set(id, { id, time: fakeNow + Number(delay || 0), fn: fnArg, args, repeat: true, interval: Number(delay || 0) });
    return id;
  };
  global.clearInterval = (id) => { fakeTimers.delete(id); };
}

function useRealTimers() {
  if (!fakeOn) return;
  fakeOn = false;
  fakeTimers.clear();
  global.setTimeout = realTimers.setTimeout;
  global.clearTimeout = realTimers.clearTimeout;
  global.setInterval = realTimers.setInterval;
  global.clearInterval = realTimers.clearInterval;
}

function advanceTimersByTime(ms) {
  assert.ok(fakeOn, 'jest.advanceTimersByTime requires jest.useFakeTimers() first');
  const target = fakeNow + ms;
  for (;;) {
    let next = null;
    for (const t of fakeTimers.values()) {
      if (t.time <= target && (!next || t.time < next.time)) next = t;
    }
    if (!next) { fakeNow = target; return; }
    fakeNow = next.time;
    fakeTimers.delete(next.id);
    if (next.repeat) {
      next.time = fakeNow + next.interval;
      fakeTimers.set(next.id, next);
    }
    next.fn(...next.args);
  }
}

module.exports = {
  expect,
  jest: { fn, spyOn, resetModules, useFakeTimers, useRealTimers, advanceTimersByTime },
};
