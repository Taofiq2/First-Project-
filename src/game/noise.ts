import { BiomeId, LandmarkDef } from './types';

export const WORLD_RADIUS = 135;
export const WATER_LEVEL = 0.0;

/**
 * Deterministic seeded PRNG (Mulberry32).
 */
export function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix: number, iz: number): number {
  let n = ix * 374761393 + iz * 668265263;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

export function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fz = smoothstep(z - iz);

  const v00 = hash2D(ix, iz);
  const v10 = hash2D(ix + 1, iz);
  const v01 = hash2D(ix, iz + 1);
  const v11 = hash2D(ix + 1, iz + 1);

  const i1 = v00 + (v10 - v00) * fx;
  const i2 = v01 + (v11 - v01) * fx;
  return i1 + (i2 - i1) * fz;
}

export function fbm2D(x: number, z: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amp * (valueNoise2D(x * freq, z * freq) * 2 - 1);
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return value / norm;
}

/**
 * Major handcrafted landmark hubs arranged across the 135m radius valley
 * so players see the Eclipse Relay Tower immediately from spawn and can reach
 * all 9 biomes within rewarding exploration loops.
 */
export const WORLD_LANDMARKS: LandmarkDef[] = [
  {
    id: 'haven_village',
    name: 'Haven Village',
    biome: 'village',
    x: 0,
    z: 8,
    radius: 20,
    description: 'A fortified survivor settlement clustered around geothermal pipes and a central hearth.',
    faction: 'haven',
  },
  {
    id: 'eclipse_tower',
    name: 'Eclipse Relay Tower',
    biome: 'facility',
    x: 0,
    z: -56,
    radius: 20,
    description: 'The towering pre-collapse orbital relay rising above the subterranean Sector-04 facility.',
    faction: 'remnant',
  },
  {
    id: 'whisper_forest',
    name: 'Ashpine Forest',
    biome: 'forest',
    x: -48,
    z: 18,
    radius: 28,
    description: 'Dense evergreens reclaimed by wildlife, firewood, and berry thickets.',
  },
  {
    id: 'dead_city',
    name: 'Kestrel Ruins',
    biome: 'city',
    x: 52,
    z: -16,
    radius: 26,
    description: 'Shattered concrete towers packed with pre-collapse scrap and Scav Pack raiders.',
    faction: 'scav_pack',
  },
  {
    id: 'iron_bastion',
    name: 'Outpost Bastion',
    biome: 'military',
    x: -56,
    z: -48,
    radius: 22,
    description: 'An armored military installation now garrisoned by the Iron Syndicate.',
    faction: 'iron_syndicate',
  },
  {
    id: 'rust_yard',
    name: 'Foundry Yard',
    biome: 'industrial',
    x: 50,
    z: 48,
    radius: 24,
    description: 'Abandoned refineries, fuel silos, and salvageable alloys.',
  },
  {
    id: 'north_ridge',
    name: 'Glasspeak Ridge',
    biome: 'mountains',
    x: -18,
    z: -98,
    radius: 26,
    description: 'High-altitude basalt peaks exposed to freezing winds.',
  },
  {
    id: 'echo_cave',
    name: 'Basalt Hollows',
    biome: 'cave',
    x: 78,
    z: 18,
    radius: 16,
    description: 'A deep cavern mouth sheltering rare ore veins and hostile stalkers.',
  },
  {
    id: 'river_crossing',
    name: 'Silt River Crossing',
    biome: 'river',
    x: -24,
    z: 44,
    radius: 18,
    description: 'Shallow ford across the glacial river carving through the southern valley.',
  },
];

/**
 * Curved river centerline X coordinate as a function of Z.
 */
export function getRiverCenterZ(x: number): number {
  return 44 + Math.sin(x * 0.032) * 16 + Math.cos(x * 0.015) * 8;
}

export function getRiverDistance(x: number, z: number): number {
  const rz = getRiverCenterZ(x);
  return Math.abs(z - rz);
}

/**
 * Procedural terrain heightfield shared by the Three.js terrain generator,
 * physics grounding, structure placement, and AI navigation.
 */
export function getTerrainHeight(x: number, z: number): number {
  const distFromCenter = Math.hypot(x, z);

  // Base rolling valley relief (elevated above WATER_LEVEL so only the carved river floods)
  let h = 4.2 + fbm2D(x * 0.014, z * 0.014, 4) * 3.8 + fbm2D(x * 0.048, z * 0.048, 2) * 0.9;

  // Rise steadily into natural alpine mountains on the north & perimeter rim (18-32m silhouette)
  const northBias = Math.min(10.5, Math.max(0, -z - 48) * 0.14);
  h += northBias * (0.65 + 0.55 * valueNoise2D(x * 0.03 + 7, z * 0.03 - 3));

  const rimFactor = Math.min(1.25, Math.max(0, (distFromCenter - (WORLD_RADIUS - 28)) / 32));
  h += rimFactor * rimFactor * (9.5 + 7.5 * valueNoise2D(x * 0.045, z * 0.045));

  // Gently flatten major settlement / facility pads so structures sit flush
  for (const lm of WORLD_LANDMARKS) {
    if (lm.biome === 'river' || lm.biome === 'mountains') continue;
    const d = Math.hypot(x - lm.x, z - lm.z);
    if (d < lm.radius + 10) {
      const target =
        lm.id === 'haven_village'
          ? 3.2
          : lm.id === 'eclipse_tower'
          ? 5.4
          : lm.id === 'iron_bastion'
          ? 5.6
          : lm.id === 'dead_city'
          ? 3.8
          : lm.id === 'rust_yard'
          ? 3.4
          : lm.id === 'echo_cave'
          ? 4.0
          : 3.4;
      const blend = smoothstep(Math.max(0, Math.min(1, 1 - (d - lm.radius * 0.45) / 14)));
      h = h * (1 - blend) + target * blend;
    }
  }

  // Smooth open spawn corridor from Haven Village facing North toward Eclipse Tower
  const spawnPathD = Math.abs(x);
  if (z > -44 && z < 20 && spawnPathD < 9) {
    const t = smoothstep(Math.max(0, 1 - spawnPathD / 9));
    const pathTarget = 3.2 + Math.max(0, -z) * 0.04;
    h = h * (1 - t * 0.78) + pathTarget * (t * 0.78);
  }

  // Carve the Silt River channel across the southern valley (leaving a gentle ford at x ~ -24)
  const riverDist = getRiverDistance(x, z);
  const riverHalfWidth = 8.5;
  if (riverDist < riverHalfWidth + 6.5) {
    const t = smoothstep(Math.max(0, Math.min(1, 1 - riverDist / (riverHalfWidth + 6.5))));
    const depth = Math.abs(x + 24) < 6 ? -0.7 : -1.85;
    h = h * (1 - t) + depth * t;
  }

  // Guarantee dry floor at Haven Village spawn center
  const havenDist = Math.hypot(x - 0, z - 8);
  if (havenDist < 13) {
    h = Math.max(h, 3.2);
  }

  return h;
}

export function getTerrainSlope(x: number, z: number): number {
  const e = 1.0;
  const hx = getTerrainHeight(x + e, z) - getTerrainHeight(x - e, z);
  const hz = getTerrainHeight(x, z + e) - getTerrainHeight(x, z - e);
  return Math.hypot(hx, hz) / (2 * e);
}

export function getBiomeAt(x: number, z: number): BiomeId {
  const riverDist = getRiverDistance(x, z);
  const h = getTerrainHeight(x, z);
  if (riverDist < 9.5 && h < 0.7) {
    return 'river';
  }

  // Check proximity to authored biome zones first
  let nearest: LandmarkDef | null = null;
  let bestDist = Infinity;
  for (const lm of WORLD_LANDMARKS) {
    if (lm.biome === 'river') continue;
    const d = Math.hypot(x - lm.x, z - lm.z);
    if (d < lm.radius && d < bestDist) {
      bestDist = d;
      nearest = lm;
    }
  }
  if (nearest) return nearest.biome;

  if (h > 9.5 || z < -78) return 'mountains';
  if (x > 28 && z < 8) return 'city';
  if (x > 26 && z >= 8) return 'industrial';
  if (x < -28 && z < -22) return 'military';
  return 'forest';
}

export const BIOME_META: Record<
  BiomeId,
  { name: string; tempOffset: number; color: string; fogTint: string }
> = {
  forest: { name: 'Ashpine Forest', tempOffset: 0, color: '#455c3f', fogTint: '#8da19f' },
  mountains: { name: 'Glasspeak Mountains', tempOffset: -9, color: '#6b7075', fogTint: '#9fb0ba' },
  river: { name: 'Silt River', tempOffset: -3, color: '#3b6a7a', fogTint: '#8aa8b0' },
  city: { name: 'Kestrel Ruins', tempOffset: 1, color: '#6e6a63', fogTint: '#9e978b' },
  facility: { name: 'Eclipse Relay Sector', tempOffset: -2, color: '#4a5459', fogTint: '#7a8a91' },
  military: { name: 'Outpost Bastion', tempOffset: 0, color: '#59584a', fogTint: '#8e8c7f' },
  village: { name: 'Haven Village', tempOffset: 3, color: '#6c5f48', fogTint: '#a69a87' },
  cave: { name: 'Basalt Hollows', tempOffset: -4, color: '#47454a', fogTint: '#5c5960' },
  industrial: { name: 'Foundry Yard', tempOffset: 2, color: '#6b5342', fogTint: '#a18c7b' },
};
