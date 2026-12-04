const fs = require('fs');
const path = require('path');

const JOURNAL = path.join(__dirname, '..', 'data', 'tg-code-journal.json');
const STATE = path.join(__dirname, '..', 'data', 'tg-code-state.json');
const DATA_DIR = path.join(__dirname, '..', 'data');
const MAX = 300;

function load() {
  try { return JSON.parse(fs.readFileSync(JOURNAL, 'utf8')); } catch (e) { return []; }
}

function logEntry(entry) {
  try {
    const j = load();
    j.push(entry);
    if (j.length > MAX) j.splice(0, j.length - MAX);
    fs.writeFileSync(JOURNAL, JSON.stringify(j));
  } catch (e) {}
}

function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE, 'utf8')) || {}; } catch (e) { return {}; }
}
function saveState(map) {
  try { fs.writeFileSync(STATE, JSON.stringify(map)); } catch (e) {}
}

const SECRET_RE = /secret|_key|token|cred|auth|password|\.env/i;
const ALLOWED = new Set(['tg-calls.json', 'token-calls.json', 'paper-portfolios.json', 'economy.json', 'offices.json', 'work.json', 'webhooks.json', 'tg-rejected.json', 'tg-bad-mints.json', 'tg-alerted.json', 'token-snapshots.json', 'source-overlap.json', 'zerox-failures.json', 'zerox-learning.json', 'zerox-autotune.json', 'tg-code-state.json']);

// read-only handle into backend/data for the sandbox (whitelist + secret-block, JSON only)
function readDataFile(name) {
  const base = path.basename(String(name || ''));
  if (!ALLOWED.has(base)) return { err: 'not-allowed: ' + base };
  if (SECRET_RE.test(base)) return { err: 'blocked: secrets' };
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, base), 'utf8'));
  } catch (e) {
    return { err: 'unreadable: ' + (e && e.message || e) };
  }
}

function safeEnv(key) {
  const k = String(key || '').toUpperCase().trim();
  const val = process.env[k];
  if (val === undefined) return undefined;
  if (/SECRET|KEY|TOKEN|PASSWORD|AUTH/i.test(k)) return '***set***';
  return val;
}

function toStr(x, depth) {
  if (x === null) return 'null';
  if (x === undefined) return 'undefined';
  const t = typeof x;
  if (t === 'object') { try { const s = JSON.stringify(x); return s && s.length > 800 ? s.slice(0, 800) + '…' : s; } catch (e) { return String(x); } }
  return String(x);
}

/**
 * runCode — SECURITY (2026-12 sweep C1/M3): no more node:vm with host objects
 * (that escaped to `process`). Code runs only through lib/sandbox.js, which is
 * disabled unless CODE_EXECUTION_ENABLED=true and then uses isolated-vm with no
 * host objects. The old terminal.read/env helpers are gone on purpose: nothing
 * from the host process is reachable from submitted code.
 */
async function runCode(code, chatId) {
  const { runSandboxedJs } = require('./sandbox');
  const r = await runSandboxedJs(String(code || ''), { timeoutMs: 4000 });
  const text = (r.output || []).join('\n');
  const value = r.result || '';
  const entry = {
    t: Date.now(),
    chat: String(chatId || 'terminal'),
    code: String(code).slice(0, 500),
    result: (text + (text && value ? '\n' : '') + value).slice(0, 2000),
    err: r.success ? null : r.error,
    len: String(code).length
  };
  logEntry(entry);
  return entry;
}

function status() {
  return {
    host: process.env.RENDER ? 'render' : 'local',
    render: !!process.env.RENDER,
    admin: !!(process.env.SHADDAI_ADMIN_ID || '').trim(),
    token: !!process.env.TELEGRAM_BOT_TOKEN,
    states: Object.keys(loadState()).length,
    journal: load().length
  };
}

module.exports = { runCode, load, logEntry, status };