# Sprite stacking — house skill

Turns four orthographic pixel-art views (TOP, SIDE, FRONT, BACK) into a
fake-3D volumetric sprite: the views are carved into a voxel volume
(visual hull), the volume is cut into flat top-down slices, ground slice
first, and the slices are baked into 16-direction sprites. In game, one
baked image per character per frame gives volume that rotates to any
facing — the answer to flat procedural figures.

This is our in-repo copy of the pipeline. Paths are relative to the
repo root unless stated. Read `README.md` in this folder for the exact
commands and asset locations.

## 0. Pick the path

```
What do you have?
├── Slice strip PNG ──────────────▶ Step 3 (bake / render)
├── 4-view sheet ─────────────────▶ Step 1 gate ─▶ Step 2 (carve)
└── A character idea / cast art ──▶ Step 1 (draw views) ─▶ 2 ─▶ 3
```

In a game, read its renderer first: how sprites are drawn and sorted,
what a player's facing means, where feet anchor. Fit the stack into
that renderer. Never add a second canvas or pipeline.

## 1. Get a 4-view sheet

One 1×4 row in the order TOP, SIDE, FRONT, BACK, on flat white, clear
gaps between views. TOP looks straight down, front pointing DOWN.
SIDE has the front pointing LEFT. Same scale in all four views.

Our cast tier: **detailed hi-bit** — 36 wide × 48 tall native for
front/back, sliced at native height (48 slices).

Take the first source that applies:

**a. Code-drawn views (preferred here).** `scripts/draw_views.py`
draws the council cast with PIL at native resolution, one pixel per
art pixel. Alignment across views is exact by construction, which is
what makes carving work. Give each view a 1px dark outline, keep
length, width and height identical across views, upscale 8× with
NEAREST, paste in one row on flat white with ≥40px gaps.

**b. Generated art.** Only after re-gridding: generated sheets almost
always misalign views by a few pixels, and a voxel survives only where
ALL four views cover it — misalignment carves to mush. Pixelise,
snap to the native grid, align silhouettes band by band, then gate.

**c. Hand-drawn sheet.** Same gate.

Carving facts that shape how you draw:

- A voxel survives only where every view covers it. Round parts need
  a pixel circle in TOP or they carve square; narrower-than-base
  round parts also want `--round`.
- Fins, tails, wings need their real outline in TOP or they carve
  as blocks.
- SIDE and FRONT silhouettes set the profile: round them for balls
  and heads.
- Anything sticking out of a wall carves a ledge along that whole
  wall — paint small protrusions flat.
- Every background gap (between legs, under arms) must reach the
  outside of its view or it carves solid.
- Shade with a 3–4 tone hue-shifted ramp: cool deep shadow,
  saturated mid, warm highlight. No gradients, no anti-aliasing.
- Centre the object: the stack spins about the middle of its
  bounding box.
- Thin parts (crown spikes, horns, antennas) at least 2px wide or
  they blink in and out while turning.

### Gate: look at the sheet before slicing

1. **Orientation:** TOP front points down. SIDE front points left
   (if right, pass `--side-nose right` to the slicer).
2. **Proportions:** TOP length = SIDE length, TOP width =
   FRONT/BACK width, SIDE height = FRONT/BACK height.
3. **Hard edges:** flat fills, crisp outlines. Soft edges smear
   once slices rotate. Redraw rather than salvage.
4. **Holes:** overhangs that show daylight in SIDE survive;
   cavities hidden from all four silhouettes fill in.

## 2. Carve and inspect

```bash
python3 tools/sprite-stacking/scripts/views_to_slices.py views.png slices.png \
  --slices 48 --top-nose down --preview check.png --html viewer.html
```

Needs Python 3 + Pillow + NumPy. It removes the background, strips
the 1px view outlines, quantizes to one shared palette, carves the
slices, writes a check sheet and a standalone viewer.

Useful flags: `--slices N` (32–48 detailed; native height for drawn
sheets), `--order reading` (force TOP, SIDE, FRONT, BACK),
`--round` (towers, domes, pots), `--shade 0.2` (0.12–0.15 richly
shaded views, 0.25 flat, 0 none), `--colours N` (32–48 detailed
liveries, 0 keeps every colour), `--top-nose down` (anything that
is not a vehicle).

**Open `check.png` and look at it right after carving** — all four
extracted views, four turntable angles, exploded view. Do this
before writing any integration code. Never ship a stack you have
not rendered and looked at.

## 3. Bake and render

Bake 16 directions headlessly:

```bash
python3 tools/sprite-stacking/scripts/bake_directions.py slices.png baked-dir16.png
```

The bake follows the same loop as every renderer, bottom to top:
rotate each slice around its centre by the direction angle, squash
y by the camera pitch, lift by `spacing` per slice. Our numbers:
`squash = 0.85` (the games' broadcast elevation), `spacing = 1.0`
screen px at art scale, symmetric rotation centres
`(w − 1) * 0.5`, nearest-neighbour everywhere
(`imageSmoothingEnabled = false`).

The baked sheet meta (JSON beside the PNG) records frame size and
the ground anchor. Direction 0 faces the viewer (front); indices
increase clockwise seen from above. The game maps its facing angle
with the offset recorded in the meta — verify against the rotation
strip in the check shots before trusting it.

Renderer rules in game:

- Validate `sheet.width % 16 === 0` at load; a bad strip must fall
  back to the procedural rig, never slice mid-frame.
- One `drawImage` per character per frame from the pre-baked sheet.
  No per-frame slice drawing for characters.
- Feet anchored to the projected ground point; Y-sort whole
  characters by ground point; ground shadow is the game's own
  ellipse under the anchor (the bake carries no shadow).
- Motion on a rigid stack: bob + slight rock while running, lean /
  scale pop on kicks. There are no limb poses — judge honestly
  whether volume + rotation beats the rig's limb animation.
- Keep motion continuous in screen pixels; snap once at the final
  blit.

## 4. Done when

- [ ] At squash 1, turn 0, the render is one slice wide and
      `sliceHeight + count − 1` px tall.
- [ ] At 90° the width equals the slice height.
- [ ] Spacing 0 draws flat; 2.5 separates every layer cleanly.
- [ ] No horizontal stripes or dark speckle inside the body at 45°.
- [ ] A full turn watched at every angle — a part that appears and
      disappears is a drawing bug in the views, fixed in the views.
- [ ] The vendored self-check still prints `ok`:
      `python3 tools/sprite-stacking/tests/check.py`.
