# Sprite stacking — in-house character/prop pipeline

Turns four flat pixel-art views of a character or prop into a **fake-3D
volumetric sprite** that can face any direction in our 2.5D canvas games.
The four views are carved into a volume, the volume is cut into flat
layers (slices), and at load time the game bakes the layers into
16-direction sprites. One baked draw per player per frame — cheaper than
drawing a procedural figure, and the result has real volume: it pops off
the pitch the way the Room Mode standees do.

Everything needed lives in this repo. Nobody needs to fetch anything to
make a new character.

## Layout

```
tools/sprite-stacking/
  SKILL.md                  house rules + full method (read before drawing views)
  scripts/views_to_slices.py  the slicer / carver CLI
  scripts/viewer.html         standalone viewer + 16-direction sheet baker
  scripts/bake_directions.py  headless 16-direction bake (PNG sheet + JSON meta)
  scripts/draw_views.py       code-drawn 4-view sheets for the council cast
  tests/check.py              self-check — must print "ok"
  references/engines.md       renderer notes per engine
```

Game assets produced with it (source → shipped chain, all in-repo):

```
public/assets/games/<game>/sprites-stacked/
  views/<AGENT>-views.png     source 4-view sheet (the art — edit this, re-slice)
  slices/<AGENT>-slices.png   carved slice strip (ground layer first)
  baked/<AGENT>-dir16.png     baked 16-direction sheet the game loads
  baked/<AGENT>-dir16.json    frame geometry for the baked sheet
```

## Commands

Self-check (run after any change to the tooling):

```bash
python3 tools/sprite-stacking/tests/check.py        # prints: ok
```

Draw / redraw the council cast's view sheets:

```bash
python3 tools/sprite-stacking/scripts/draw_views.py            # all agents
python3 tools/sprite-stacking/scripts/draw_views.py SHADDAI    # one agent
```

Slice one agent (Soccer shown; same pattern for other games):

```bash
python3 tools/sprite-stacking/scripts/views_to_slices.py \
  public/assets/games/soccer/sprites-stacked/views/SHADDAI-views.png \
  public/assets/games/soccer/sprites-stacked/slices/SHADDAI-slices.png \
  --slices 48 --top-nose down --preview check.png
```

Always open the `--preview` check sheet and look at it before baking.
A stack you have not looked at does not ship.

Bake the 16-direction sheet the game loads:

```bash
python3 tools/sprite-stacking/scripts/bake_directions.py \
  public/assets/games/soccer/sprites-stacked/slices/SHADDAI-slices.png \
  public/assets/games/soccer/sprites-stacked/baked/SHADDAI-dir16.png
```

Or open `scripts/viewer.html` in a browser for the interactive
turntable / scene / exploded views and the same 16-direction export.

## House rules for new characters

- **Views:** one row, order TOP, SIDE, FRONT, BACK, flat white
  background, clear gaps. TOP front points DOWN. SIDE front points LEFT.
  Identical scale in all four: TOP length = SIDE length, TOP width =
  FRONT/BACK width, SIDE height = FRONT/BACK height.
- **Alignment is everything.** The carver keeps a voxel only where all
  four views cover it. Misaligned views carve to mush. Code-drawn views
  (draw_views.py) align by construction — prefer them; generated art
  must be re-gridded until the gate in SKILL.md passes.
- **Detail tier:** 32–48 slices. Our cast is drawn at 36 wide × 48 tall
  native, sliced at native height (48).
- **Palette:** one shared palette per character, ≤48 colours, 3-tone
  hue-shifted shading (cool shadow, saturated mid, warm highlight).
  No gradients, no anti-aliasing, 1px dark outline, thin parts ≥2px.
- **Centre the character** in its views — the stack spins about the
  middle of its bounding box; an off-centre base orbits.
- **In game:** the renderer (see `shaddai-soccer.html`, stacked-sprite
  block) validates `sheet.width % 16 === 0` at load, bakes nothing at
  runtime (sheets are pre-baked), draws ONE image per player per frame,
  feet anchored to the projected ground point, Y-sorted with the other
  players. If a sheet fails to load the procedural rig draws instead —
  never ship a character whose fallback looks broken.
- **No credits or third-party names** in shipped games, asset
  filenames beyond what's here, or code comments in game files. This
  folder is internal tooling documentation; the games are ours.
