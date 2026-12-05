'use strict';
/**
 * Academy lesson/pay-lab binding pins (G1(iii), 2026-11-27).
 * Caller-named lesson sessions and unverified payment flags must not
 * create badge/receipt state or unlock the merchant lesson.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  newLessonSessionId,
  resolveLessonSession,
  payLabPaymentState,
  lessonBadgeAllowed,
} = require('../lib/academy-lesson-binding');

test('lesson session ids are server-generated and unique', () => {
  const a = newLessonSessionId();
  const b = newLessonSessionId();
  assert.match(a, /^lesson_[0-9a-f]{24}$/);
  assert.match(b, /^lesson_[0-9a-f]{24}$/);
  assert.notEqual(a, b);
});

test('resolveLessonSession never reads a caller-named sessionId', () => {
  const id = resolveLessonSession({ body: { sessionId: 'victim-session' } });
  assert.match(id, /^lesson_[0-9a-f]{24}$/);
  assert.notEqual(id, 'victim-session');
  assert.match(resolveLessonSession(null), /^lesson_[0-9a-f]{24}$/);
});

test('sandbox mockPaid unlocks only as sandbox-mock', () => {
  assert.deepEqual(
    payLabPaymentState({ body: { mockPaid: true } }, { sandbox: true }),
    { paid: true, rail: 'sandbox-mock', sandbox: true }
  );
  assert.equal(payLabPaymentState({ body: { mockPaid: 'true' } }, { sandbox: true }).paid, false);
  assert.equal(payLabPaymentState({ body: { mockPaid: 1 } }, { sandbox: true }).paid, false);
});

test('body paid flags and bare payment headers are not proof', () => {
  assert.equal(payLabPaymentState({ body: { paid: true } }, { sandbox: true }).paid, false);
  assert.equal(payLabPaymentState({ headers: { 'x-payment': 'anything' } }, { sandbox: true }).paid, false);
  assert.equal(payLabPaymentState({ headers: { 'x-paybox': 'anything' } }, { sandbox: false }).paid, false);
});

test('mockPaid fails closed outside sandbox and omission fails closed', () => {
  const state = payLabPaymentState({ body: { mockPaid: true } }, { sandbox: false });
  assert.equal(state.paid, false);
  assert.equal(state.reason, 'mockPaid is sandbox-only');
  assert.equal(payLabPaymentState({ body: { mockPaid: true } }).paid, false);
});

test('an injected verifier can prove payment; verifier failure stays unpaid', () => {
  assert.deepEqual(
    payLabPaymentState({ headers: { 'x-payment': 'proof' } }, { sandbox: false, verifyPaymentProof: () => ({ paid: true, rail: 'x402' }) }),
    { paid: true, rail: 'x402', sandbox: false }
  );
  assert.equal(
    payLabPaymentState({ headers: { 'x-payment': 'proof' } }, { sandbox: false, verifyPaymentProof: () => { throw new Error('bad proof'); } }).paid,
    false
  );
});

test('badge requires successful spend and a settled receipt', () => {
  assert.equal(lessonBadgeAllowed({ spend: { success: true }, closed: { receipt: { tabId: 'tab_1' } } }), true);
  assert.equal(lessonBadgeAllowed({ spend: { success: false, error: 'refused' }, closed: { receipt: { tabId: 'tab_1' } } }), false);
  assert.equal(lessonBadgeAllowed({ spend: { error: 'blocked' }, closed: { receipt: { tabId: 'tab_1' } } }), false);
  assert.equal(lessonBadgeAllowed({ spend: { success: true }, closed: { error: 'unknown tab' } }), false);
  assert.equal(lessonBadgeAllowed(null), false);
});
