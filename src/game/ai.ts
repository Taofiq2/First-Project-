import { EnemyArchetype, NpcEntityState, NpcRoutineState, WeatherId } from './types';

export interface EnemyArchetypeConfig {
  id: EnemyArchetype;
  label: string;
  maxHp: number;
  moveSpeed: number;
  aggroRange: number;
  preferredRange: number;
  damage: number;
  attackCooldown: number;
  windupDuration: number;
  armor: number;
  behavior: 'chaser' | 'kiter' | 'charger' | 'orbiter';
}

export const ENEMY_ARCHETYPES: Record<EnemyArchetype, EnemyArchetypeConfig> = {
  stalker: {
    id: 'stalker',
    label: 'Ash Stalker',
    maxHp: 68,
    moveSpeed: 6.2,
    aggroRange: 24,
    preferredRange: 2.3,
    damage: 14,
    attackCooldown: 1.45,
    windupDuration: 0.42,
    armor: 6,
    behavior: 'chaser',
  },
  raider: {
    id: 'raider',
    label: 'Scav Marksman',
    maxHp: 82,
    moveSpeed: 4.5,
    aggroRange: 34,
    preferredRange: 14.0,
    damage: 16,
    attackCooldown: 2.1,
    windupDuration: 0.58,
    armor: 14,
    behavior: 'kiter',
  },
  brute: {
    id: 'brute',
    label: 'Iron Brute',
    maxHp: 145,
    moveSpeed: 4.0,
    aggroRange: 22,
    preferredRange: 2.9,
    damage: 26,
    attackCooldown: 2.4,
    windupDuration: 0.72,
    armor: 28,
    behavior: 'charger',
  },
  drone: {
    id: 'drone',
    label: 'Eclipse Sentinel',
    maxHp: 90,
    moveSpeed: 5.5,
    aggroRange: 32,
    preferredRange: 11.0,
    damage: 18,
    attackCooldown: 1.9,
    windupDuration: 0.52,
    armor: 20,
    behavior: 'orbiter',
  },
};

export const MAX_ATTACK_TOKENS = 3;

/**
 * Selects a friendly NPC's daily routine based on time of day, weather, and needs.
 */
export function evaluateFriendlyRoutine(
  npc: NpcEntityState,
  timeOfDay: number,
  weather: WeatherId
): NpcRoutineState {
  if (weather === 'storm' || weather === 'cold_snap') {
    return 'shelter';
  }
  if (timeOfDay >= 21 || timeOfDay < 5.5) {
    return npc.role === 'scout' ? 'patrol' : 'rest';
  }
  if (npc.role === 'trader') {
    return 'trade';
  }
  if (npc.role === 'settler') {
    if (npc.hungerNeed > 55 || (timeOfDay >= 7 && timeOfDay < 12)) return 'gather';
    if (timeOfDay >= 12 && timeOfDay < 17) return 'patrol';
    return 'idle';
  }
  return 'patrol';
}

/**
 * Allocates simultaneous melee/ranged attack tokens so large enemy crowds stay fair and readable.
 */
export function updateAttackTokens(npcs: NpcEntityState[], playerX: number, playerZ: number): void {
  const candidates = npcs
    .filter((n) => n.alive && n.role === 'enemy' && n.awareness >= 65)
    .sort((a, b) => Math.hypot(a.x - playerX, a.z - playerZ) - Math.hypot(b.x - playerX, b.z - playerZ));

  let activeTokens = 0;
  for (const n of candidates) {
    if (activeTokens < MAX_ATTACK_TOKENS) {
      n.hasAttackToken = true;
      activeTokens++;
    } else {
      n.hasAttackToken = false;
    }
  }
}

/**
 * Computes steering direction for one of the 4 distinct hostile movement policies.
 */
export function computeEnemySteering(
  npc: NpcEntityState,
  playerX: number,
  playerZ: number,
  timeSec: number
): { moveX: number; moveZ: number; speedMult: number; wantsAttack: boolean } {
  const arch = npc.archetype ? ENEMY_ARCHETYPES[npc.archetype] : ENEMY_ARCHETYPES.stalker;
  const dx = playerX - npc.x;
  const dz = playerZ - npc.z;
  const dist = Math.hypot(dx, dz) || 0.001;
  const nx = dx / dist;
  const nz = dz / dist;

  // Perpendicular vector for flanking/orbiting
  const sign = npc.id.length % 2 === 0 ? 1 : -1;
  const px = -nz * sign;
  const pz = nx * sign;

  if (npc.windupTimer > 0) {
    // Telegraphed attack commitment
    if (arch.behavior === 'charger') {
      return { moveX: nx, moveZ: nz, speedMult: 1.45, wantsAttack: false };
    }
    return { moveX: px * 0.2, moveZ: pz * 0.2, speedMult: 0.35, wantsAttack: false };
  }

  switch (arch.behavior) {
    case 'chaser': {
      // Aggressive flank-chaser closing straight in
      const wantAtk = dist <= arch.preferredRange + 0.6;
      return {
        moveX: nx + px * 0.18,
        moveZ: nz + pz * 0.18,
        speedMult: dist > 4 ? 1.0 : 0.65,
        wantsAttack: wantAtk,
      };
    }
    case 'kiter': {
      // Ranged marksman keeping 10-16m spacing
      if (dist < 8.5) {
        return { moveX: -nx + px * 0.35, moveZ: -nz + pz * 0.35, speedMult: 0.9, wantsAttack: true };
      }
      if (dist > 18) {
        return { moveX: nx, moveZ: nz, speedMult: 0.95, wantsAttack: dist < 26 };
      }
      return { moveX: px, moveZ: pz, speedMult: 0.55, wantsAttack: true };
    }
    case 'charger': {
      // Heavy brute marching steadily and surging inside charge distance
      const wantAtk = dist <= 8.5 && dist >= 1.5;
      return { moveX: nx, moveZ: nz, speedMult: dist > 3 ? 0.85 : 0.35, wantsAttack: wantAtk };
    }
    case 'orbiter': {
      // Sentinel drone circling player while firing amber bursts
      const wave = Math.sin(timeSec * 1.4 + npc.homeX) * 0.35;
      const radial = dist > arch.preferredRange + 2.5 ? 0.65 : dist < arch.preferredRange - 3 ? -0.6 : wave;
      return {
        moveX: nx * radial + px * 0.9,
        moveZ: nz * radial + pz * 0.9,
        speedMult: 0.95,
        wantsAttack: dist < 24,
      };
    }
  }
}

export function createMemoryImpact(
  npc: NpcEntityState,
  event: 'help' | 'attack' | 'trade'
): NpcEntityState['memory'] {
  const m = { ...npc.memory };
  if (event === 'help') {
    m.helpedCount++;
    m.trust = Math.min(100, m.trust + 14);
    m.lastInteraction = 'Assisted you in need';
  } else if (event === 'attack') {
    m.attackedCount++;
    m.trust = Math.max(-100, m.trust - 30);
    m.lastInteraction = 'Struck without provocation';
  } else {
    m.tradedCount++;
    m.trust = Math.min(100, m.trust + 6);
    m.lastInteraction = 'Fair trade completed';
  }
  return m;
}
