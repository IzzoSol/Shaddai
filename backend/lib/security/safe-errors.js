'use strict';
// SECURITY (sweep M8): many handlers answer 5xx with the raw exception text (stack-ish details, file
// paths, upstream bodies, SQL). In production every 5xx JSON body is reduced to a generic message with a
// correlation id; the original text goes to the server log only. 4xx bodies are left alone (they carry
// validation messages the UI shows). Off-prod behaviour is unchanged unless SAFE_ERRORS=1.
const crypto = require('crypto');

const FIELDS = ['error', 'detail', 'details', 'message', 'stack', 'reason'];

function scrub(body, status, log) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  let leaked = null;
  const out = { ...body };
  for (const k of FIELDS) {
    if (k in out && typeof out[k] !== 'boolean') { if (!leaked) leaked = out[k]; delete out[k]; }
  }
  if (leaked == null) return body;
  const id = crypto.randomBytes(6).toString('hex');
  log(id, status, leaked);
  out.error = status === 502 || status === 504 ? 'upstream_error' : status === 503 ? 'unavailable' : 'internal_error';
  out.errorId = id;
  return out;
}

function safeErrors({ enabled = process.env.NODE_ENV === 'production' || process.env.SAFE_ERRORS === '1', log } = {}) {
  const logger = log || ((id, status, msg) => console.error(`[error ${id}] ${status} ${String(msg && msg.stack || msg).slice(0, 500)}`));
  return function safeErrorsMw(req, res, next) {
    if (!enabled) return next();
    const json = res.json.bind(res);
    res.json = function (body) { return json(res.statusCode >= 500 ? scrub(body, res.statusCode, logger) : body); };
    next();
  };
}

module.exports = { safeErrors, scrub };
