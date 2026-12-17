'use strict';
/**
 * Task marketplace charge-provider law (2026-11-27).
 *
 * The provider that charged is recorded on the task under
 * the 'completing' claim, and a resume settles only through
 * that recorded provider — a provider named by a later call
 * never refreshes, settles, or is ledgered for a charge it
 * did not make. A fresh charge resolves the call's provider,
 * then the task's recorded provider, then the default; the
 * route validates the resolved name against the payment
 * registry before taking the claim, so an unknown provider
 * records nothing and charges nothing.
 *
 * Currency law: providers charge USD (one defaults to it,
 * one hardcodes it), so a task is USD-only until every
 * provider honors a currency end to end. Create refuses a
 * non-USD currency, and a legacy non-USD task refuses
 * completion before any charge — its amount is never
 * silently charged as USD.
 */

const DEFAULT_PROVIDER = 'stripe';
const TASK_CURRENCY = 'USD';

function normalizeProviderName(name) {
  return typeof name === 'string' ? name.trim().toLowerCase() : '';
}

function resolveFreshChargeProvider(requested, taskProvider) {
  return normalizeProviderName(requested) || normalizeProviderName(taskProvider) || DEFAULT_PROVIDER;
}

function resolveResumeChargeProvider(task) {
  if (!task || typeof task !== 'object') return DEFAULT_PROVIDER;
  return normalizeProviderName(task.chargeProvider) || normalizeProviderName(task.provider) || DEFAULT_PROVIDER;
}

function validateTaskCurrency(currency) {
  if (currency === undefined || currency === null || currency === '') {
    return { ok: true, currency: TASK_CURRENCY };
  }
  if (typeof currency === 'string' && currency.trim().toUpperCase() === TASK_CURRENCY) {
    return { ok: true, currency: TASK_CURRENCY };
  }
  return { ok: false, status: 400, message: `Task currency must be ${TASK_CURRENCY}` };
}

function resolveTaskCurrency(task) {
  const currency = task && typeof task.currency === 'string' ? task.currency.trim().toUpperCase() : '';
  if (currency === '' || currency === TASK_CURRENCY) return { ok: true, currency: TASK_CURRENCY };
  return { ok: false, status: 409, message: `Task currency ${currency} cannot be charged as ${TASK_CURRENCY}` };
}

module.exports = {
  DEFAULT_PROVIDER,
  TASK_CURRENCY,
  normalizeProviderName,
  resolveFreshChargeProvider,
  resolveResumeChargeProvider,
  validateTaskCurrency,
  resolveTaskCurrency,
};
