/* world-inventory.js — tiny shared INVENTORY + PERKS store used by the offices, farm, arcade and vendors (localStorage 'shd_inv_v1'; production = economy-service inventory).
 *   ShdInv.get(item) · add(item, n) · take(item, n) -> bool · all() · perk(name) / setPerk(name, value) · onChange(fn)
 *   Storage receipts: every mutation records a bounded receipt (action, item, before/after, saveOk) so
 *   pickup/shop/forge flows can prove ownership landed instead of assuming a silent localStorage write worked.
 * Perks are small flags other systems read: boostBonus (race turbo +%), insured:{mountId:true}, dye:'#hex', rebuildDiscount (bots).
 */
(function (root) {
  'use strict';
  var KEY = 'shd_inv_v1', MAX_RECEIPTS = 80;
  function cleanItems(items) {
    var out = {};
    if (!items || typeof items !== 'object') return out;
    Object.keys(items).forEach(function (k) {
      var n = Math.floor(+items[k] || 0);
      if (n > 0) out[k] = n;
    });
    return out;
  }
  function cleanReceipts(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(function (r) { return r && typeof r === 'object'; }).slice(-MAX_RECEIPTS);
  }
  function normalize(j) {
    if (!j || typeof j !== 'object') return { items: {}, perks: {}, receipts: [], seq: 0 };
    return {
      items: cleanItems(j.items),
      perks: (j.perks && typeof j.perks === 'object') ? j.perks : {},
      receipts: cleanReceipts(j.receipts),
      seq: Math.max(0, Math.floor(+j.seq || 0))
    };
  }
  function loadStored() {
    try {
      var raw = root.localStorage.getItem(KEY);
      if (raw === null || raw === undefined) return { found: false, state: normalize(null) };
      return { found: true, state: normalize(JSON.parse(raw || 'null')) };
    } catch (e) { return { found: false, state: normalize(null), error: e }; }
  }
  var initial = loadStored(), S = initial.state, cbs = [], lastSaveOk = true, lastSaveError = null;
  function save() {
    try { root.localStorage.setItem(KEY, JSON.stringify(S)); lastSaveOk = true; lastSaveError = null; }
    catch (e) { lastSaveOk = false; lastSaveError = e; }
    cbs.forEach(function (f) { try { f(); } catch (e) { } });
    return lastSaveOk;
  }
  function receipt(action, item, before, after, ok, extra) {
    S.seq = (S.seq || 0) + 1;
    var r = { seq: S.seq, action: action, item: item || null, before: before, after: after, ok: !!ok, saveOk: lastSaveOk, at: Date.now() };
    if (extra) Object.keys(extra).forEach(function (k) { r[k] = extra[k]; });
    S.receipts = cleanReceipts((S.receipts || []).concat([r]));
    return r;
  }
  function mutate(action, item, fn, extra) {
    var before = item ? (S.items[item] || 0) : null;
    var beforeItems = JSON.parse(JSON.stringify(S.items)), beforePerks = JSON.parse(JSON.stringify(S.perks));
    var out = fn();
    var after = item ? (S.items[item] || 0) : null;
    var r = receipt(action, item, before, after, out.ok, extra);
    r.saveOk = true;
    var saved = save();
    r.saveOk = saved;
    if (!saved) { S.items = beforeItems; S.perks = beforePerks; r.ok = false; r.after = before; }
    return { out: out, receipt: r, saveOk: saved };
  }
  root.ShdInv = {
    get: function (k) { return S.items[k] || 0; },
    add: function (k, n) {
      n = Math.round(n) || 0;
      if (!k || n <= 0) { var bad = receipt('add', k || null, k ? (S.items[k] || 0) : null, k ? (S.items[k] || 0) : null, false, { reason: 'invalid-add' }); bad.saveOk = lastSaveOk; return k ? (S.items[k] || 0) : 0; }
      return mutate('add', k, function () { S.items[k] = Math.max(0, (S.items[k] || 0) + n); if (!S.items[k]) delete S.items[k]; return { ok: true }; }).out.ok ? (S.items[k] || 0) : (S.items[k] || 0);
    },
    take: function (k, n) {
      n = Math.round(n == null ? 1 : n) || 0;
      if (!k || n <= 0 || (S.items[k] || 0) < n) { receipt('take', k || null, k ? (S.items[k] || 0) : null, k ? (S.items[k] || 0) : null, false, { reason: 'insufficient' }); return false; }
      return mutate('take', k, function () { S.items[k] -= n; if (!S.items[k]) delete S.items[k]; return { ok: true }; }).receipt.ok;
    },
    exchange: function (spec) {
      spec = spec || {};
      var take = spec.take || {}, add = spec.add || {}, perks = spec.perks || {};
      var beforeItems = JSON.parse(JSON.stringify(S.items)), beforePerks = JSON.parse(JSON.stringify(S.perks));
      var ok = true, reason = null;
      Object.keys(take).forEach(function (k) {
        var n = Math.round(+take[k]) || 0;
        if (!k || n <= 0 || (S.items[k] || 0) < n) { ok = false; reason = 'insufficient'; }
      });
      Object.keys(add).forEach(function (k) {
        var n = Math.round(+add[k]) || 0;
        if (!k || n <= 0) { ok = false; reason = 'invalid-add'; }
      });
      if (!ok) {
        var bad = receipt(spec.action || 'exchange', null, null, null, false, { reason: reason, take: take, add: add, perks: Object.keys(perks), beforeItems: beforeItems, afterItems: beforeItems, beforePerks: beforePerks, afterPerks: beforePerks });
        bad.saveOk = lastSaveOk;
        return { ok: false, receipt: bad, saveOk: lastSaveOk, reason: reason };
      }
      Object.keys(take).forEach(function (k) { S.items[k] -= Math.round(+take[k]); if (!S.items[k]) delete S.items[k]; });
      Object.keys(add).forEach(function (k) { S.items[k] = Math.max(0, (S.items[k] || 0) + Math.round(+add[k])); if (!S.items[k]) delete S.items[k]; });
      Object.keys(perks).forEach(function (k) { S.perks[k] = perks[k]; });
      var r = receipt(spec.action || 'exchange', null, null, null, true, { take: take, add: add, perks: perks, beforeItems: beforeItems, afterItems: JSON.parse(JSON.stringify(S.items)), beforePerks: beforePerks, afterPerks: JSON.parse(JSON.stringify(S.perks)) });
      r.saveOk = true;
      var saved = save();
      r.saveOk = saved;
      if (!saved) { S.items = beforeItems; S.perks = beforePerks; r.ok = false; r.afterItems = beforeItems; r.afterPerks = beforePerks; }
      return { ok: saved, receipt: r, saveOk: saved };
    },
    all: function () { return JSON.parse(JSON.stringify(S.items)); },
    perk: function (k) { return S.perks[k]; },
    setPerk: function (k, v) {
      if (!k) return false;
      var before = S.perks[k];
      return mutate('perk', null, function () { S.perks[k] = v; return { ok: true }; }, { perk: k, before: before, after: v }).saveOk;
    },
    onChange: function (f) { cbs.push(f); },
    saveOk: function () { return lastSaveOk; },
    lastSaveError: function () { return lastSaveError; },
    receipts: function () { return JSON.parse(JSON.stringify(S.receipts || [])); },
    lastReceipt: function () { var r = (S.receipts || [])[(S.receipts || []).length - 1]; return r ? JSON.parse(JSON.stringify(r)) : null; },
    _reload: function (opts) {
      opts = opts || {};
      var loaded = loadStored();
      if (loaded.found) S = loaded.state;
      else if (opts.resetIfAbsent) S = normalize(null);
      receipt('reload', null, null, null, loaded.found || !!opts.resetIfAbsent, { found: loaded.found });
      cbs.forEach(function (f) { try { f(); } catch (e) { } });
      return S.items;
    },
    _reset: function () { S = normalize(null); receipt('reset', null, null, null, true); save(); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
