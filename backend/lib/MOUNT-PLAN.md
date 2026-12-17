# PIKADON audit gate — mount plan

Label: PROPOSAL / SIM only. Status: `SIM_NOT_MOUNTED` stays. Date: 2026-11-27.
This file specifies how the landed SIM slices would be mounted later. It
mounts nothing: no route file, mount, or server file is changed by this plan,
and no surface may be labelled LIVE until the proof in the last section runs
on the deployed build.

## Slices this plan mounts (already landed, SIM)

- `lib/pikadon-audit-gate.js` — `auditUpload`, `gateDecision`,
  `receiptIntact`, `createReceiptStore`, `pikadonAuditGate`,
  `contentHashOf`. Only an intact PASS receipt opens a surface, only for its
  owner, only over the exact audited content hash.
- `lib/pikadon-audit-gate-route-binding.js` — `ROUTE_BINDINGS`,
  `createAsyncReceiptStore`, `auditUploadHook`, `createGateMiddleware`,
  `sessionOwnerId`, `canonicalContentForBinding`, `DURABLE_RECEIPT_STORE_SHAPE`.
- `lib/pikadon-scanurl.js` — `auditUrlFields`, `auditUrlFieldsHook`,
  `URL_FIELDS_BY_BINDING`, `SCANURL_COVERAGE`. Composite scan: `scanText`
  over the canonical content plus `scanUrl` over each URL field, one receipt
  through `auditUpload`.

Re-run evidence for this plan (2026-11-27 02:25 EST, America/New_York):
`node --check` passed all three modules; `node --test` — gate 7/7,
route-binding 7/7, scanUrl 10/10, combined 24 tests / 24 pass / 0 fail.
Mount grep on 2026-11-27 over `server-production.js`, `district-routes.js`,
`gallery-routes.js`, `bazaar-routes.js` for `pikadon-audit-gate`,
`pikadon-scanurl`, `createGateMiddleware`, `auditUploadHook`,
`auditUrlFields`, `MOUNT_STATUS`: no matches.

## Gate points and exact insertion points

Line numbers are the 2026-11-27 state of each file, recorded so the mount
step can find the same anchors; re-verify them at mount time.

### 1. Upload hook — audit before any create/list mutation

- Binding: `upload.audit`, `POST /api/pikadon/audit-upload`
  (`lib/pikadon-audit-gate-route-binding.js`).
- Insertion point: a new softAuth-protected route, or the same hook mounted
  inline at the head of each create/list handler below, after `softAuth` and
  before the handler builds or persists the asset. The hook to mount is
  `auditUrlFieldsHook` from `lib/pikadon-scanurl.js` (the composite
  text+URL scan), not the text-only `auditUploadHook`, so URL fields are
  covered by the same receipt.
- Behaviour: runs the audit over `canonicalContentForBinding(bindingId, …)`,
  persists the receipt, stamps `req.pikadonReceiptId`,
  `req.pikadonContentHash`, `req.pikadonVerdict`, then `next()` only on PASS.
- Prerequisites: `softAuth` before the hook; owner from `sessionOwnerId(req)`
  only (`req.userId` + `req.tokenVerified`/`req.isAuthenticated`), never a
  body field; durable receipt store behind the hook (below); asset id present
  before audit, so receipts bind to `ownerId + assetId + contentHash`.

### 2. Library — `district-routes.js` (already mounted with softAuth)

Current state, verified 2026-11-27: `server-production.js` mounts
`app.use(softAuth, require('./district-routes'))`, so the softAuth
prerequisite is already met for this router; the remaining work is owner
replacement, gate middleware, and stamping.

- `library.note.create` — `POST /api/library/note`
  (`district-routes.js`, handler at line 92). Insertion point: gate
  middleware before `writeLib(db)` (line 97), i.e. after the note object is
  built and before `db.notes.unshift(note)` persists. Canonical content:
  stable `{title, body}`. No URL fields (`URL_FIELDS_BY_BINDING` is empty).
  Owner replacement: the stored note owner comes from `sessionOwnerId(req)`;
  any caller-named owner field is ignored.
- `library.book.create` — `POST /api/library/books`
  (`district-routes.js`, handler at line 144). Insertion point: gate
  middleware after the existing ORACLE tier check (line 149) and before
  `writeLib(db)` (line 153), so tier refusal (402) still precedes the audit
  gate. Canonical content: stable `{title, author, section, body, url,
  cover}`; URL fields `url` and `cover` go through `scanUrl`. Owner
  replacement: `addedBy` (line 145/152, currently body-supplied with a
  `'guest'` fallback) is replaced by `sessionOwnerId(req)`; an unverified
  requester gets 401 from the gate, never a guest-owned book.
- Stamping: persist `pikadonReceiptId` and `pikadonContentHash` on the note
  and book records at creation. Any later edit to title/body/url/cover
  changes the canonical hash and re-closes the gate until a fresh audit
  issues a new PASS receipt for the new hash.

### 3. Gallery — `gallery-routes.js` (mounted with softAuth; actor still body-fed)

Current state, verified 2026-11-27: `server-production.js` mounts
`app.use(softAuth, require('./gallery-routes'))`, so softAuth is present at
the mount. The gap is inside the handlers: they resolve the actor via
`resolveGalleryWriteActor(req, req.body && req.body.user)`, i.e. a
caller-named `user` still reaches the write path. The mount step must make
the verified session the only owner source at these points.

- `gallery.save` — `POST /api/gallery/save` (`gallery-routes.js`, handler at
  line 41). Insertion point: gate middleware before `writeGal(db)` (line 68),
  after the item object is built. Surface: `library`. Canonical content:
  stable `{agent, type, title, url, meta}`; URL field `url` through
  `scanUrl`. Owner replacement: stored `item.user` = `sessionOwnerId(req)`;
  `body.user` ignored. Stamping: `item.pikadonReceiptId` +
  `item.pikadonContentHash` written with the item.
- `gallery.list` — `POST /api/gallery/:id/list` (`gallery-routes.js`,
  handler at line 114). Insertion point: after the stored item is loaded,
  before `item.listed = true` (line 124) and `writeGal(db)` (line 126).
  Surface: `bazaar`. Receipt source: the stored `item.pikadonReceiptId`
  (via `loadAsset` into `createGateMiddleware`); content hash recomputed
  from the stored `{agent, type, title, url, meta}`, so an item edited after
  its PASS audit cannot be listed until re-audited. Requester must equal the
  stored item owner; a foreign requester is 403.
- `gallery.mint` — `POST /api/gallery/:id/mint` (`gallery-routes.js`,
  handler at line 144). Insertion point: after the stored item is loaded,
  before `item.minted = true` (line 151) and `writeGal(db)` (line 152).
  Surface: `bazaar`; same stored-receipt and stored-hash rule as
  `gallery.list`.

### 4. Bazaar — `bazaar-routes.js` (softAuth NOT yet at the mount)

Current state, verified 2026-11-27: `server-production.js` mounts
`app.use(require('./bazaar-routes'))` with no `softAuth`. Adding `softAuth`
to that mount is a mount-step change (spec only here).

- `bazaar.listItem` — `POST /api/bazaar/list-item` (`bazaar-routes.js`,
  handler at line 158). Insertion point: gate middleware before
  `db.listings.unshift(item)` (line 164), after the listing object is built.
  Surface: `bazaar`. Canonical content: stable `{name, kind, desc, image}`;
  URL field `image` through `scanUrl` only when URL-like (scheme or `//`
  prefix) — a bare asset ref such as `cover.png` is not a URL claim.
  Owner replacement: `seller` (currently body-supplied per the route header
  at line 4) is replaced by `sessionOwnerId(req)`. Stamping:
  `listing.pikadonReceiptId` + `listing.pikadonContentHash` written with the
  listing.
- Scope honesty: the gate controls asset entry/listing only. Buy/purchase
  settlement for an already-listed asset is not gated by the seller's
  receipt and stays on its existing path.

## Shared prerequisites (all gate points)

1. **softAuth first.** Every gate point runs after `softAuth`. District and
   Gallery mounts already have it (verified above); the Bazaar mount and any
   new `POST /api/pikadon/audit-upload` route must gain it at mount time.
2. **Verified-session owner replacement.** Owner identity is
   `sessionOwnerId(req)` only: `req.userId` counts solely when
   `req.tokenVerified` or `req.isAuthenticated` is set, and `local`, `anon`,
   `guest`, and `guest:`/`guest-` ids are unusable. Caller-named
   `owner`/`user`/`seller`/`addedBy` fields are never read for ownership.
3. **Durable storage backing.** `createAsyncReceiptStore` must be backed by
   durable storage (Postgres, Firestore, or atomic JSON) behind the same
   `put` / `getForOwner` / `getForGate` / `getLatestForAsset` / `size`
   shape, collection `pikadon_audit_receipts`, primary key `receiptId`,
   indexes `(ownerId, assetId, issuedAt desc)` and
   `(ownerId, issuedAt desc)`. `put` rejects any receipt failing
   `receiptIntact`; reads return clones and drop tampered rows; load/save
   failure fails closed (`put` false, reads null). FAIL and UNKNOWN receipts
   are stored as evidence; only PASS opens a gate. Receipt contents are
   never returned to clients — `getForGate` is server-side only.
4. **Asset receipt/hash stamping + re-audit on edits.** Each Library,
   Gallery, and Bazaar asset is stamped with `pikadonReceiptId` and
   `pikadonContentHash` at creation. The gate recomputes the canonical hash
   at every gated action; any content edit changes the hash, the old PASS
   stops opening the gate (403, re-audit required), and a fresh audit must
   issue a new receipt for the new content.
5. **Composite scan mounted.** The upload hook mounted is the scanUrl
   composite (`auditUrlFieldsHook`), so the receipt's `contentHash` is the
   same hash the gate checks and URL fields cannot PASS on text alone.

## Resolver-policy decision (required before any SSRF claim)

The SIM performs no network access: `scanUrl` is lexical/pure and hostname
resolution is an injected stub resolver only. Before mount, one policy must
be chosen and recorded:

- **Lexical-only:** keep `scanUrl` as-is with no resolver. Scope honesty:
  this catches literal private/metadata hosts, bad schemes, shorteners, and
  risky patterns in the URL string. It does **not** catch a public hostname
  that resolves to a private address, DNS rebinding, or a redirect chain
  into an internal target, and no copy may claim SSRF coverage beyond
  literal hosts.
- **Real DNS:** inject a production resolver behind the same
  `(hostname) => { addresses: [...] }` shape, with timeouts, and treat a
  private/internal/metadata result as blocked (FAIL) and any resolver
  error, timeout, or malformed result as UNKNOWN (503, fail closed).
  Redirect chasing and fetched-content scanning remain out of scope unless
  separately built and tested; the gate audits the URL as supplied, it does
  not fetch it.

Either way: URLs embedded inside free-text `body`/`desc` fields are
text-scanned only and are not claimed covered; null/empty URL fields mean
"no URL supplied" and are skipped; a non-string URL field is UNKNOWN.

## Fail-closed behaviour per verdict

Only an intact PASS opens a gate. Everything else blocks before any
persistence or `listed`/`minted` mutation:

- **401** — no verified session owner (unverified, missing, or
  guest/local/anon identity): `sign in to use an audited asset`.
- **403** — intact receipt with verdict FAIL (`PIKADON audit failed`);
  receipt owned by another owner; receipt bound to another asset; content
  hash differs from the audited hash (content changed since audit,
  re-audit required).
- **503** — verdict UNKNOWN (scanner failure, unknown kind, malformed
  input, resolver down/malformed); missing, tampered, or non-intact
  receipt; receipt store unavailable or shape-invalid; unknown gate
  surface; asset load failure on `gallery.list`/`gallery.mint`.
- **404** — `gallery.list`/`gallery.mint` only: the stored gallery item
  does not exist (gate cannot evaluate a stored receipt).

A failed audit call is UNKNOWN, never SAFE. No error path writes the asset,
lists it, or mints it.

## Proof required before any LIVE label

SIM test counts (24/24 above) prove the wiring unit only. Before any
surface is called LIVE, the mounted build must pass a signed-in two-user
proof on the deployed surface, recorded with date and build identity:

1. User A signs in, uploads/creates a clean Library note, book, Gallery
   item, and Bazaar listing; each opens its gate on an intact PASS receipt
   and the asset carries the stamped receipt id and hash.
2. User B (a different signed-in account) cannot open User A's gate with
   User A's receipt id (403), cannot list or mint User A's gallery item
   (403), and cannot read User A's receipts.
3. User A edits audited content after PASS; the gate re-closes (403) until
   a fresh audit passes the new hash.
4. A blocked URL (e.g. a metadata-IP gallery URL) FAILs at audit (403) and
   creates no asset; with the receipt store forced down, creates fail 503
   and persist nothing; signed-out creates fail 401.
5. Receipts survive a server restart (durable backing) and still open the
   gate for the owner only.

Until that proof exists, every label stays SIM / PROPOSAL and
`MOUNT_STATUS` stays `SIM_NOT_MOUNTED`.

## Rollback (if a future mount must be undone)

Remove the gate middleware/hook mounts and the Bazaar softAuth addition.
Receipts remain inert evidence rows; no asset mutation depends on them
until mounted, and stamped fields are additive.
