'use strict';
/* Shaddai signup list core (2026-11-30). SIM/local: entries live in the
   visitor's browser storage until a deployed backend collects them.
   No prices, no scarcity, no founder urgency anywhere in this flow. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ShdSignup = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  var STORAGE_KEY = 'shaddai-signup-list-v1';
  var INTERESTS = ['agent-office', 'trading', 'worlds', 'building'];
  var INTEREST_LABELS = {
    'agent-office': 'Agent office',
    'trading': 'Trading',
    'worlds': 'Worlds',
    'building': 'Building'
  };

  function normalizeEmail(email) {
    return String(email == null ? '' : email).trim().toLowerCase();
  }
  function isValidEmail(email) {
    var e = normalizeEmail(email);
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 254;
  }
  function cleanName(name) {
    return String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, 80);
  }

  function validate(input) {
    input = input || {};
    var errors = [];
    var name = cleanName(input.name);
    var email = normalizeEmail(input.email);
    var interest = String(input.interest || '');
    if (!name) errors.push('Add your name.');
    if (!isValidEmail(email)) errors.push('Add a valid email.');
    if (INTERESTS.indexOf(interest) < 0) errors.push('Pick what you want first.');
    if (input.consent !== true) errors.push('Tick the consent box so we can email you.');
    return { ok: errors.length === 0, errors: errors, name: name, email: email, interest: interest };
  }

  function createStore(storage, nowFn) {
    var now = typeof nowFn === 'function' ? nowFn : function () { return new Date().toISOString(); };
    function readAll() {
      try {
        var raw = storage.getItem(STORAGE_KEY);
        var list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list : [];
      } catch (e) { return []; }
    }
    function writeAll(list) { storage.setItem(STORAGE_KEY, JSON.stringify(list)); }

    function add(input) {
      var v = validate(input);
      if (!v.ok) return { ok: false, status: 'invalid', errors: v.errors };
      var list = readAll();
      var at = now();
      for (var i = 0; i < list.length; i++) {
        if (list[i].email === v.email) {
          list[i].name = v.name;
          list[i].interest = v.interest;
          list[i].updatedAt = at;
          writeAll(list);
          return { ok: true, status: 'duplicate-updated', count: list.length, entry: list[i] };
        }
      }
      var entry = { name: v.name, email: v.email, interest: v.interest, consent: true, createdAt: at, updatedAt: at };
      list.push(entry);
      writeAll(list);
      return { ok: true, status: 'added', count: list.length, entry: entry };
    }

    function count() { return readAll().length; }
    function list() { return readAll().slice(); }

    function csvCell(value) {
      var s = String(value == null ? '' : value);
      if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
      return s;
    }
    function toCsv() {
      var rows = [['name', 'email', 'interest', 'consent', 'created_at', 'updated_at']];
      readAll().forEach(function (e) {
        rows.push([e.name, e.email, INTEREST_LABELS[e.interest] || e.interest, e.consent ? 'yes' : 'no', e.createdAt, e.updatedAt]);
      });
      return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\n') + '\n';
    }

    return { add: add, count: count, list: list, toCsv: toCsv };
  }

  function memoryStorage() {
    var data = {};
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
      setItem: function (k, v) { data[k] = String(v); },
      removeItem: function (k) { delete data[k]; }
    };
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    INTERESTS: INTERESTS,
    INTEREST_LABELS: INTEREST_LABELS,
    normalizeEmail: normalizeEmail,
    isValidEmail: isValidEmail,
    validate: validate,
    createStore: createStore,
    memoryStorage: memoryStorage
  };
});
