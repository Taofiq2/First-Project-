# Haven Village — 3D Asset Directory

Place production `.glb` (preferred) or `.gltf` assets and companion PBR textures into the matching subfolder:

- `characters/` — Rigged humanoid characters (`*_LOD0.glb`, `*_LOD1.glb`) with Y-up meters scale and bottom-center feet origin.
- `vegetation/` — Instancing-friendly trees, grass clumps, ferns, and shrubs.
- `environment/` — Terrain rocks, cliffs, ground clutter, and biome set dressing.
- `structures/` — Buildings, huts, shelters, watchtowers, industrial bays, and modular walls.
- `props/` — Furniture, crates, tools, lanterns, camp props, weapons, equipment, and vehicles.
- `animations/` — Shared humanoid skeletal animation GLBs (`idle`, `walk`, `run`, `sprint`, `crouch`, `jump`, `swim`, `melee`, `ranged`, `reload`, `hurt`, `death`).
- `textures/` — PBR texture maps (`*_albedo.png`, `*_normal.png`, `*_roughness.png`, `*_metalness.png`, `*_ao.png`). Color maps use sRGB; data maps remain linear.
- `materials/` — Shared material preset JSON definitions.

Register every added file in `manifest.json`. Stage 1 ships with an intentionally empty manifest so the app loads zero missing files and falls back cleanly to the procedural assets until real GLB/GLTF files are added in Stage 2.
