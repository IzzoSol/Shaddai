# Asset sources (internal)

Rule: free assets only complement the existing realm (fill gaps); the realm's own models and art direction stay.
Budgets: 1K textures (2K only for hero agents), meshopt geometry, lazy loading.

Only CC0 / public-domain or MIT-compatible assets go into the realm. No CC-BY, NC or editorial assets,
no Quixel Megascans (its free license is Unreal-only). Credit is not required for CC0 and is not shown.

| File | Source | License | Notes |
|---|---|---|---|
| public/assets/realm-fx/env-day-1k.hdr (opt-in `?fx_env=1`) | Poly Haven — "Kloofendal 48d Partly Cloudy (Pure Sky)" | CC0 | 1k HDR, day image-based light |
| public/assets/realm-fx/env-night-1k.hdr (opt-in `?fx_env=1`) | Poly Haven — "Shanghai Bund" | CC0 | 1k HDR, night image-based light |
| public/assets/realm-fx/facade-detail-512.webp | ambientCG — Concrete034 (NormalGL + Roughness, packed) | CC0 | `tools/realm-assets/pack-detail-texture.mjs` |
| public/assets/kits/shaddai_furniture_cc0_v01.glb | Poly Haven model: wooden_crate_02 | CC0 | gap-filler only (`crate` kind for the physics crates); 512 px WebP + meshopt, 0.22 MB |
| public/assets/_opt/** | Optimized copies of our own GLBs | ours | `tools/realm-assets/optimize.mjs` |

Allowed sources for future assets: Poly Haven, ambientCG, Kenney, Quaternius (CC0); Freesound **CC0 only**;
Mixamo animations (free, commercial use allowed under Adobe's terms; do not redistribute the raw FBX library).
Pipeline: meshopt via gltfpack for geometry; WebP today for textures (the KTX2 loader is wired behind `?ktx2=1`,
switch textures to KTX2/Basis once a basisu encoder is added to tools/realm-assets).
