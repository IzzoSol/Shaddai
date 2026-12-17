# PIKADON audit gate route-binding mount plan

Label: SIM / local prep only. Status: SIM_NOT_MOUNTED. Date: 2026-11-27.

## Prep artifacts
- Gate module: `backend/lib/pikadon-audit-gate.js`
- Route-binding prep module: `backend/lib/pikadon-audit-gate-route-binding.js`
- Gate tests: `backend/tests/pikadon-audit-gate.test.js`
- Stubbed route tests: `backend/tests/pikadon-audit-gate-route-binding.test.js`
- Receipt: `backend/tests/pikadon-gate-slice-RECEIPT.md`

## Wiring points
- `upload.audit` — proposed `POST /api/pikadon/audit-upload`; run `auditUploadHook` after `softAuth`, persist receipt, stamp `req.pikadonReceiptId` before create/list mutation.
- `library.note.create` — `POST /api/library/note` in `district-routes.js`; gate before `writeLib(note)`; replace `body.owner` with verified session owner.
- `library.book.create` — `POST /api/library/books` in `district-routes.js`; gate before `writeLib(book)` after the existing ORACLE tier check; replace `body.addedBy` with verified session owner.
- `gallery.save` — `POST /api/gallery/save` in `gallery-routes.js`; gate before `writeGal(item)`; stamp `item.pikadonReceiptId` and `item.pikadonContentHash`; replace `body.user` with verified session owner.
- `gallery.list` — `POST /api/gallery/:id/list` in `gallery-routes.js`; load item first, gate before `item.listed = true`; use stored receipt/content hash.
- `gallery.mint` — `POST /api/gallery/:id/mint` in `gallery-routes.js`; load item first, gate before `item.minted = true`; use stored receipt/content hash.
- `bazaar.listItem` — `POST /api/bazaar/list-item` in `bazaar-routes.js`; gate before `db.listings.unshift(item)`; stamp listing receipt/hash; replace `body.seller` with verified session owner.

## Integration prerequisites
- Add `softAuth` before `gallery-routes` and `bazaar-routes` mounts; `district-routes` already mounts with `softAuth`.
- Back `createAsyncReceiptStore` with durable storage behind `put/getForOwner/getForGate/getLatestForAsset/size`; store only intact receipts and fail closed on load/save errors.
- Re-audit on any content edit; content-hash mismatch re-closes the gate.
- Before live mount, add URL-field `scanUrl` coverage for `url`/`image` fields or extend `auditUpload` to composite text+URL content. This prep hashes canonical payloads and does not claim SSRF coverage for embedded URLs.
- Keep buy/purchase settlement ungated by seller receipts; the gate controls asset entry/listing, not payment for an already-listed asset.

## Verification
- Command: `node --check lib/pikadon-audit-gate.js && node --check lib/pikadon-audit-gate-route-binding.js && node --test tests/pikadon-audit-gate.test.js tests/pikadon-audit-gate-route-binding.test.js`
- Result on 2026-11-27: 14 tests, 14 pass, 0 fail.

## Not done
- Not mounted in `server-production.js` or any live router.
- No deploy, push, merge, post, send, pay, or account change.
