# Serie + Leadr — realm character intake (2026-11-27)

Status labels: Leadr served set = **LIVE-ready locally** (validated, not yet pushed).
Serie 3D body = **PROPOSAL / awaiting source asset** — wiring is in place, no Serie GLB exists yet.

## Realm character standard (measured from served set)

- 24 joints, exact names: `Hips, LeftUpLeg, LeftLeg, LeftFoot, LeftToeBase, RightUpLeg, RightLeg,
  RightFoot, RightToeBase, Spine02, Spine01, Spine, LeftShoulder, LeftArm, LeftForeArm, LeftHand,
  RightShoulder, RightArm, RightForeArm, RightHand, neck, Head, head_end, headfront`
- Served files per hero in `public/assets/models/chars/`:
  `<id>.glb` (body + walking clip), `<id>-walk.glb` (armature + walking clip),
  `<id>-run.glb` (armature + running clip), `<id>-action.glb` (optional, body + action clip)
- Budgets: body ≤ 35,000 tris (served set sits at 29,420–30,952), file ≤ 5 MB, textures ≤ 2048px
- Clips are own-body (world3d applies walk/run clips to the body by bone name; `Hips.position` track required)
- Gate: `node tools/anim/validate-char-glb.mjs <id>` must print `RESULT: ALL PASS`

## Leadr — DONE locally (2026-11-27)

Source: `fal-assets/characters/leadr/leadr-{rigged,walking,running,action}.fbx` (Meshy, FBX 7400,
39,985 tris, 24 bones) + `leadr-walking_armature.glb`. No served body GLB existed; world3d listed
Leadr as a hero but `loadG` failed silently, so no Leadr button ever appeared.

Conversion: `tools/anim/fbx-to-char-glb.mjs` (three FBXLoader → gltf-transform; no Blender/assimp
on this machine). Pipeline was proven first on Gaeli, where FBX and Meshy GLB ground truth both
exist: rebuilt GLB matched Meshy bone worlds ≤ 5.4 cm and skinned bounds ≤ ~3 cm.

Outputs (in `public/assets/models/chars/`):

| File | Tris | Size | Clip |
|---|---|---|---|
| `leadr.glb` | 29,999 | 608 KB | `Armature\|walking_man\|baselayer` 1.033 s |
| `leadr-walk.glb` | 288 | 35 KB | walking 1.033 s |
| `leadr-run.glb` | 288 | 32 KB | `Armature\|running\|baselayer` 0.633 s |
| `leadr-action.glb` | 39,985 | 716 KB | `Armature\|Left_Slash\|baselayer` 3.167 s |

Texture: source 2048px PNG → 2048px WebP (no resolution downgrade). Body simplified 39,985 → 29,999
tris to match the served set; FBX sources untouched. `validate-char-glb.mjs leadr` = ALL PASS.
Visual check: walk + slash renders match `fal-assets/characters/leadr/sprites/` (orange drape,
white tee, red harem pants, red sneakers).

Rebuild: `NAME=leadr node tools/anim/fbx-to-char-glb.mjs` (writes to `public/assets/models/chars/`).

Deploy note: `.gitignore` ignores `*.glb`, but the existing `chars/*.glb` set is tracked in git.
New character GLBs must be force-added (`git add -f public/assets/models/chars/leadr*.glb`) or a
GitHub-based deploy (r383) will not receive them.

## Serie — intake spec (drop-in, no code archaeology)

Evidence (2026-11-27 search): no Serie GLB/FBX anywhere in the repo (799 GLB/FBX census, filename
search, word grep, git history). Serie exists only as a Forge archetype in
`backend/forge/forge-core.js` (`serie`: android body, neural-crown, plate-armor, neon aura,
cyber-katana, silver hair, glowing eyes, void background, azure accent).

Wiring already landed (safe while files are absent — `loadG` fails silently, no button renders):

- `public/world3d.html` HEROES: `{ id: 'serie', name: 'Serie', role: 'Citizen', accent: '#38a8ff' }`
  (role/accent are cosmetic; change in that one line if desired)
- `public/ual-lab.html` AGENTS includes `'serie'`

To make Serie live, supply ONE of:

1. **FBX set** (preferred, mirrors Leadr): place `serie-rigged.fbx`, `serie-walking.fbx`,
   `serie-running.fbx`, `serie-action.fbx` (Meshy 24-joint rig, embedded texture) in
   `fal-assets/characters/serie/`, then run:
   `NAME=serie node tools/anim/fbx-to-char-glb.mjs`
2. **Ready GLBs**: place `serie.glb`, `serie-walk.glb`, `serie-run.glb` (optional `serie-action.glb`)
   in `public/assets/models/chars/` meeting the standard above.

Then run `node tools/anim/validate-char-glb.mjs serie` — it must print ALL PASS (today it correctly
reports the 3 missing files). No other code change is needed for world3d/ual-lab.

Separate operative-body path (only when a Serie body exists — do not wire before then, or the
SHADDAI fallback in `backend/lib/operatives.js` is bypassed for a missing file):

- `NAMES=serie node tools/anim/build-agent-glbs.mjs` (needs `fal-assets/characters/serie/serie-rigged.glb`)
  → `public/assets/agents/SERIE.glb`
- Add `'SERIE'` to `VALID_MODELS` in `backend/lib/operatives.js`

## Adjacent finding (not fixed in this lane)

Gaeli has the same missing-body pattern in world3d: `chars/gaeli.glb`, `gaeli-walk.glb`,
`gaeli-run.glb` do not exist (only `gaeli-action.glb`), so Gaeli also never appears as a hero.
`NAME=gaeli node tools/anim/fbx-to-char-glb.mjs` builds the set (proven in the gold test above);
left for the coordinator to approve as its own change.
