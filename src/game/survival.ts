import { BIOME_META, WATER_LEVEL, WORLD_RADIUS, getTerrainHeight, getTerrainSlope } from './noise';
import { CRAFTING_RECIPES, ITEMS, STRUCTURE_BLUEPRINTS, WEATHER_PROFILES } from './data';
import {
  BiomeId,
  BuiltStructure,
  InventoryItem,
  PlayerVitals,
  QuestDef,
  StructureType,
  WeatherId,
} from './types';

export function countItem(inventory: InventoryItem[], itemId: string): number {
  let total = 0;
  for (const slot of inventory) {
    if (slot.itemId === itemId) total += slot.qty;
  }
  return total;
}

export function addItemToInventory(
  inventory: InventoryItem[],
  itemId: string,
  qty: number
): InventoryItem[] {
  const def = ITEMS[itemId];
  if (!def || qty <= 0) return inventory;
  const next = inventory.map((s) => ({ ...s }));
  let left = qty;

  if (def.maxStack > 1) {
    for (const slot of next) {
      if (slot.itemId === itemId && slot.qty < def.maxStack) {
        const room = def.maxStack - slot.qty;
        const add = Math.min(room, left);
        slot.qty += add;
        left -= add;
        if (left <= 0) break;
      }
    }
  }

  while (left > 0) {
    const add = Math.min(def.maxStack, left);
    next.push({
      itemId,
      qty: add,
      durability: def.maxDurability,
      ammoInMag: def.magSize,
    });
    left -= add;
  }

  return next;
}

export function removeItemFromInventory(
  inventory: InventoryItem[],
  itemId: string,
  qty: number
): InventoryItem[] {
  let left = qty;
  const next: InventoryItem[] = [];
  for (const slot of inventory) {
    if (slot.itemId !== itemId || left <= 0) {
      next.push({ ...slot });
      continue;
    }
    if (slot.qty > left) {
      next.push({ ...slot, qty: slot.qty - left });
      left = 0;
    } else {
      left -= slot.qty;
    }
  }
  return next;
}

export function computeAmbientTemperature(
  biome: BiomeId,
  weather: WeatherId,
  timeOfDay: number,
  altitude: number,
  inShelter: boolean
): number {
  // Warmest around 14:00, coldest around 04:00
  const diurnal = Math.sin(((timeOfDay - 8) / 24) * Math.PI * 2) * 7.5;
  const base = 15 + diurnal;
  const biomeMod = BIOME_META[biome]?.tempOffset ?? 0;
  const weatherMod = WEATHER_PROFILES[weather]?.tempMod ?? 0;
  const altMod = Math.max(0, altitude - 4) * -0.45;
  const shelterBonus = inShelter ? 8.5 : 0;
  return Math.round((base + biomeMod + weatherMod + altMod + shelterBonus) * 10) / 10;
}

export function tickPlayerVitals(
  vitals: PlayerVitals,
  params: {
    dt: number;
    sprinting: boolean;
    swimming: boolean;
    crouching: boolean;
    moving: boolean;
    ambientTemp: number;
    armorWarmth: number;
    inShelter: boolean;
    nearCampfire: boolean;
  }
): PlayerVitals {
  const { dt, sprinting, swimming, crouching, moving, ambientTemp, armorWarmth, inShelter, nearCampfire } = params;
  const next: PlayerVitals = { ...vitals };

  // Stamina drain / regen
  if (sprinting && moving && next.hunger > 8) {
    next.stamina = Math.max(0, next.stamina - 16 * dt);
  } else if (swimming && moving) {
    next.stamina = Math.max(0, next.stamina - 12 * dt);
  } else {
    const regenRate = crouching ? 18 : moving ? 11 : 22;
    next.stamina = Math.min(next.maxStamina, next.stamina + regenRate * dt);
  }

  // Hunger & thirst gentle survival decay (survives opening several minutes calmly)
  const activity = sprinting ? 1.5 : swimming ? 1.65 : moving ? 1.15 : 0.7;
  next.hunger = Math.max(0, next.hunger - 0.14 * activity * dt);
  next.thirst = Math.max(0, next.thirst - 0.2 * activity * dt);

  // Body temperature converges toward comfort range or drifts in cold/heat
  const effectiveEnv =
    ambientTemp + armorWarmth + (inShelter ? 6 : 0) + (nearCampfire ? 16 : 0) - (swimming ? 10 : 0);
  const targetBodyTemp =
    effectiveEnv < 10
      ? 37 - Math.min(6.5, (10 - effectiveEnv) * 0.25)
      : effectiveEnv > 34
      ? 37 + Math.min(3.0, (effectiveEnv - 34) * 0.16)
      : 37.0;
  next.temperature += (targetBodyTemp - next.temperature) * Math.min(1, dt * 0.045);

  // Hazard damage (bleeding, starvation, dehydration, hypothermia)
  if (next.bleeding) {
    next.health = Math.max(0, next.health - 1.4 * dt);
  }
  if (next.hunger <= 0.1) {
    next.health = Math.max(0, next.health - 0.9 * dt);
  }
  if (next.thirst <= 0.1) {
    next.health = Math.max(0, next.health - 1.2 * dt);
  }
  if (next.temperature < 34.0) {
    next.health = Math.max(0, next.health - 1.1 * dt);
  }

  // Natural slow recovery when well-fed, hydrated, warm, and not bleeding
  if (
    !next.bleeding &&
    !next.injured &&
    next.hunger > 65 &&
    next.thirst > 65 &&
    next.temperature >= 35.8 &&
    next.temperature <= 38.2
  ) {
    next.health = Math.min(next.maxHealth, next.health + 0.65 * dt);
  }

  next.injured = next.health < next.maxHealth * 0.35;
  return next;
}

export function calculateCombatDamage(params: {
  baseDamage: number;
  targetArmor: number;
  isStealth: boolean;
  isCritical?: boolean;
  weaponDurability?: number;
  combatSkill: number;
}): { damage: number; blocked: number; stealthHit: boolean } {
  const durabilityFactor =
    params.weaponDurability === undefined
      ? 1
      : params.weaponDurability <= 0
      ? 0.4
      : params.weaponDurability < 20
      ? 0.78
      : 1.0;

  const skillBonus = 1 + params.combatSkill * 0.04;
  const stealthMult = params.isStealth ? 1.85 : 1.0;
  const critMult = params.isCritical ? 1.35 : 1.0;

  const raw = params.baseDamage * durabilityFactor * skillBonus * stealthMult * critMult;
  const mitigation = Math.min(0.68, params.targetArmor / 100);
  const damage = Math.max(2, Math.round(raw * (1 - mitigation)));
  const blocked = Math.max(0, Math.round(raw - damage));
  return { damage, blocked, stealthHit: params.isStealth };
}

export function canCraftRecipe(
  recipeId: string,
  inventory: InventoryItem[],
  nearWorkbench: boolean
): { ok: boolean; reason: string } {
  const recipe = CRAFTING_RECIPES.find((r) => r.id === recipeId);
  if (!recipe) return { ok: false, reason: 'Unknown recipe' };
  if (recipe.requiresWorkbench && !nearWorkbench) {
    return { ok: false, reason: 'Requires workbench nearby' };
  }
  for (const req of recipe.inputs) {
    if (countItem(inventory, req.itemId) < req.qty) {
      return { ok: false, reason: `Need ${req.qty} ${ITEMS[req.itemId]?.name ?? req.itemId}` };
    }
  }
  return { ok: true, reason: 'Ready to craft' };
}

export function craftRecipe(
  recipeId: string,
  inventory: InventoryItem[],
  nearWorkbench: boolean
): { ok: boolean; inventory: InventoryItem[]; reason: string } {
  const check = canCraftRecipe(recipeId, inventory, nearWorkbench);
  if (!check.ok) return { ok: false, inventory, reason: check.reason };
  const recipe = CRAFTING_RECIPES.find((r) => r.id === recipeId)!;
  let next = inventory;
  for (const req of recipe.inputs) {
    next = removeItemFromInventory(next, req.itemId, req.qty);
  }
  next = addItemToInventory(next, recipe.output.itemId, recipe.output.qty);
  return { ok: true, inventory: next, reason: `Crafted ${recipe.name}` };
}

export function validateStructurePlacement(
  type: StructureType,
  x: number,
  z: number,
  inventory: InventoryItem[],
  existing: BuiltStructure[]
): { valid: boolean; reason: string } {
  const bp = STRUCTURE_BLUEPRINTS[type];
  if (!bp) return { valid: false, reason: 'Invalid blueprint' };

  for (const cost of bp.costs) {
    if (countItem(inventory, cost.itemId) < cost.qty) {
      return {
        valid: false,
        reason: `Need ${cost.qty} ${ITEMS[cost.itemId]?.name ?? cost.itemId}`,
      };
    }
  }

  if (Math.hypot(x, z) > WORLD_RADIUS - 14) {
    return { valid: false, reason: 'Outside buildable valley' };
  }

  const h = getTerrainHeight(x, z);
  if (h < WATER_LEVEL + 0.35) {
    return { valid: false, reason: 'Cannot build in water' };
  }

  const slope = getTerrainSlope(x, z);
  if (slope > 0.62) {
    return { valid: false, reason: 'Ground too steep' };
  }

  for (const st of existing) {
    const otherBp = STRUCTURE_BLUEPRINTS[st.type];
    const minDist = bp.footprintRadius + (otherBp?.footprintRadius ?? 2) * 0.72;
    if (Math.hypot(x - st.x, z - st.z) < minDist) {
      return { valid: false, reason: 'Too close to another structure' };
    }
  }

  return { valid: true, reason: 'Valid placement' };
}

export function advanceQuestProgress(
  quests: QuestDef[],
  kind: 'talk' | 'gather' | 'kill' | 'craft' | 'build' | 'reach',
  targetId?: string,
  amount = 1,
  pos?: { x: number; z: number }
): { quests: QuestDef[]; completedIds: string[] } {
  const completedIds: string[] = [];
  const next = quests.map((q) => {
    if (q.status !== 'active') return q;
    let changed = false;
    const nextObjs = q.objectives.map((o) => {
      if (o.done || o.kind !== kind) return o;
      if (kind === 'reach' && o.targetPos && pos) {
        if (Math.hypot(pos.x - o.targetPos.x, pos.z - o.targetPos.z) <= o.targetPos.radius) {
          changed = true;
          return { ...o, progress: o.required, done: true };
        }
        return o;
      }
      if (o.targetId && o.targetId !== targetId) return o;
      changed = true;
      const p = Math.min(o.required, o.progress + amount);
      return { ...o, progress: p, done: p >= o.required };
    });

    if (!changed) return q;
    const allDone = nextObjs.every((o) => o.done);
    if (allDone) completedIds.push(q.id);
    return {
      ...q,
      objectives: nextObjs,
      status: allDone ? ('completed' as const) : q.status,
    };
  });

  return { quests: next, completedIds };
}
