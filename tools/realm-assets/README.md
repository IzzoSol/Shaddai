# Realm asset pipeline

Dev-only tools (not deployed). `npm ci` here, then:

| Script | What it does |
|---|---|
| `node optimize.mjs` | Meshopt-compresses + WebP-converts the GLBs the realm loads (`realm-glbs.txt`) into `public/assets/_opt/` + `manifest.json`. The realm swaps URLs at load time (`public/world-asset-opt.js`, `?opt=0` = originals). Names/materials/extras kept, no quantization. |
| `node build-furniture-kit.mjs` | Builds the small CC0 gap-filler kit (`shaddai_furniture_cc0_v01.glb`, Poly Haven) with the `furn_<kind>` contract; it never replaces the realm kit. |
| `node pack-detail-texture.mjs` | Packs a PBR set (normal + roughness) into one small WebP detail map for realm shaders. |
| `node import-heightmap.mjs` | Imports a 16-bit heightmap into `public/assets/terrain/` (optionally adds FastNoiseLite micro-relief). |

## Offline authoring tools (nothing from them ships; only their exports)

- **Material Maker** (MIT): build a material, *Export → PNG* (albedo/normal/roughness) → `pack-detail-texture.mjs`, or bake into a GLB's textures before `optimize.mjs`.
- **Terrain3D** (MIT, Godot): sculpt/paint, export the height layer as 16-bit R16/RAW → `import-heightmap.mjs --in x.r16 --size 2048 --min .. --max ..`.
- **Voxel Tools** (MIT, Godot): build caves/voxel chunks, bake to mesh, export glTF → add to `realm-glbs.txt` → `optimize.mjs`.
- **Effekseer** (MIT): author particle effects; when the first effect ships, vendor the Effekseer WebGL runtime (MIT) next to it and lazy-load it like Jolt.
- **FastNoise2 NoiseTool** (MIT): design noise graphs; reproduce the chosen graph with FastNoiseLite settings (runtime) or in `import-heightmap.mjs`.

## Techniques adopted

- **The Forge**: mesh data ordered for vertex cache + overdraw (gltfpack/meshoptimizer), MSAA on the post chain, budgeted/lazy streaming of heavy systems (WASM only when needed).
- **ozz-animation**: animation sampling-rate LOD by distance (`world-townsfolk.js`).

Licenses: `/THIRD_PARTY_LICENSES.md`. Asset provenance: `/ASSET_SOURCES.md`.
