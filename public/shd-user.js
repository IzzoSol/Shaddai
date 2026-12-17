/* SHADDAI V119 — PER-USER BROWSER DATA. Some things the dashboard remembers in the browser belong to ONE person: office decor and
   posters, the wallet address typed into the office, chat history with the council, the Sparks display, the agent draft in the Forge,
   and whether the setup wizard has been completed (so a brand-new account on a used device still gets its own wizard).
   On a shared device the next person to sign in must not inherit them. This stores those keys under "<key>::<user id>" so signing in
   as someone else switches the data and signing out leaves nothing of theirs behind for the next visitor.
   It loads first (before anything reads storage). Account data itself lives on the server and is always scoped to the signed-in session.
   Lane 15R8 (2026-11-29, option U mechanics): the realm progression/economy stores join PER_USER and SHADDAI-WORLD-3D.html now loads
   this shim first, so in-realm gadgets/dragons/missions/etc. are per-user like inventory already was on the dashboard.
   ADOPTION PENDING (Israel's call, lane 15R7): pre-upgrade PLAIN keys (e.g. a bare shd_gadgets_v1 written before this shim reached the
   realm) are left byte-identical and untouched — scoped reads simply do not see them. Policy (a) first-reader-claims vs (b) rebuild
   from inventory/cloud, and guest (::anon) -> signup handling, are NOT decided here; do not add a legacy fallback until Israel picks.
   Deliberately NOT scoped: shd_shop_v1:* daily shop stock (world state), shd_furniture_placements_v1 (per-home; world-saves guard
   covers account switches), shd_saves_meta_v1 / shd_saves_quarantine_v1 (device reconciliation), auth/session keys, device prefs. */
(function () {
  'use strict';
  if (window.__shdUserShim) return; window.__shdUserShim = true;
  var PER_USER = /^(shd_o3_room|shd_o3_sol|shd_o3_hl|shd_o3_screens|shd_chat2_|shd_lead_agent|shd_world_snapshot_v1|shd_inv_v1|shd_forge_demo_agent_v1|shd_sparks|shaddai\.sparks|shaddai\.econ|shaddai_onboarded|shd_onboarded|shd_holo_seen|shd_name|shd_displayName|shd_focus|shd_gadgets_v1|shd_missions_v1|shd_quests_v1|shd_mounts_v1|shd_ships_v1|shd_tame_v1|shd_gear_v1|shd_bots_v1|shd_camp_v1|shd_farm_v1|shd_showcase_v1|shd_buffs_v1|shd_arcade_v1|shd_naval_day_v1|shd_jam_|w3d_dragon|shd_navi_v1|shd\.hero3d|shd_mobkills_v1|shd_checkin|shd_ops_v1|shd_pb_v1|shd_dock_v1|shd_dist_)/;
  var proto = Storage.prototype, get = proto.getItem, set = proto.setItem, del = proto.removeItem, ls;
  try { ls = window.localStorage; } catch (e) { return; }
  function who() { try { return get.call(ls, 'shd_userid') || 'anon'; } catch (e) { return 'anon'; } }
  function scoped(store, key) { return (store === ls && typeof key === 'string' && PER_USER.test(key) && key.indexOf('::') < 0) ? key + '::' + who() : key; }
  proto.getItem = function (key) { return get.call(this, scoped(this, key)); };
  proto.setItem = function (key, value) { return set.call(this, scoped(this, key), value); };
  proto.removeItem = function (key) { return del.call(this, scoped(this, key)); };
  window.shdUserKeyPattern = PER_USER;
})();
