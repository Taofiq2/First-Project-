import test from 'node:test';
import assert from 'node:assert/strict';
import { getBiomeAt, getTerrainHeight } from './noise';
import {
  addItemToInventory,
  advanceQuestProgress,
  calculateCombatDamage,
  computeAmbientTemperature,
  countItem,
  craftRecipe,
  tickPlayerVitals,
  validateStructurePlacement,
} from './survival';
import { calculateItemPrice, evaluateTrade, tickMarketEconomy } from './economy';
import {
  ENEMY_ARCHETYPES,
  computeEnemySteering,
  evaluateFriendlyRoutine,
  updateAttackTokens,
  MAX_ATTACK_TOKENS,
} from './ai';
import { createInitialMarkets, createInitialQuests } from './data';
import { parseSave, serializeSave } from './storage';
import { BiomeId, NpcEntityState } from './types';

test('terrain heightfield is deterministic and covers all 9 biomes', () => {
  assert.equal(getTerrainHeight(0, 8), getTerrainHeight(0, 8));
  assert.ok(getTerrainHeight(0, 8) >= 2.0, 'Haven Village spawn is dry land');

  const seen = new Set<BiomeId>();
  const probes: Array<[number, number]> = [
    [-48, 18], // forest
    [-18, -98], // mountains
    [0, 44], // river
    [52, -16], // city
    [0, -56], // facility
    [-56, -48], // military
    [0, 8], // village
    [78, 18], // cave
    [50, 48], // industrial
  ];
  for (const [x, z] of probes) {
    seen.add(getBiomeAt(x, z));
  }
  assert.equal(seen.size, 9, `Expected 9 distinct biomes, got ${[...seen].join(', ')}`);
});

test('survival vitals decay on sprint, regenerate when idle, and respond to cold/bleed', () => {
  const start = {
    health: 100,
    maxHealth: 100,
    stamina: 100,
    maxStamina: 100,
    hunger: 90,
    thirst: 90,
    temperature: 37,
    bleeding: false,
    injured: false,
    radiation: 0,
  };

  const afterSprint = tickPlayerVitals(start, {
    dt: 2.5,
    sprinting: true,
    swimming: false,
    crouching: false,
    moving: true,
    ambientTemp: 16,
    armorWarmth: 4,
    inShelter: false,
    nearCampfire: false,
  });
  assert.ok(afterSprint.stamina < start.stamina, 'Stamina drains while sprinting');
  assert.ok(afterSprint.hunger < start.hunger, 'Hunger decays over time');
  assert.ok(afterSprint.thirst < start.thirst, 'Thirst decays over time');

  const afterBleed = tickPlayerVitals(
    { ...start, bleeding: true },
    {
      dt: 4,
      sprinting: false,
      swimming: false,
      crouching: false,
      moving: false,
      ambientTemp: 18,
      armorWarmth: 2,
      inShelter: true,
      nearCampfire: false,
    }
  );
  assert.ok(afterBleed.health < 100, 'Bleeding reduces health');

  const coldTemp = computeAmbientTemperature('mountains', 'cold_snap', 3.0, 14, false);
  const shelteredTemp = computeAmbientTemperature('village', 'clear', 14.0, 2, true);
  assert.ok(coldTemp < shelteredTemp - 18, 'Mountains at night during cold snap are much colder than shelter');
});

test('combat damage applies armor mitigation, stealth bonus, and durability penalty', () => {
  const normal = calculateCombatDamage({
    baseDamage: 40,
    targetArmor: 20,
    isStealth: false,
    weaponDurability: 100,
    combatSkill: 1,
  });
  const stealth = calculateCombatDamage({
    baseDamage: 40,
    targetArmor: 20,
    isStealth: true,
    weaponDurability: 100,
    combatSkill: 1,
  });
  const broken = calculateCombatDamage({
    baseDamage: 40,
    targetArmor: 20,
    isStealth: false,
    weaponDurability: 0,
    combatSkill: 1,
  });
  assert.ok(stealth.damage > normal.damage * 1.6, 'Stealth attack deals heavy bonus damage');
  assert.ok(broken.damage < normal.damage, 'Zero durability reduces weapon damage');
  assert.ok(normal.blocked > 0, 'Armor mitigates incoming damage');
});

test('crafting consumes inputs and adds output items', () => {
  let inv = addItemToInventory([], 'cloth', 4);
  const res = craftRecipe('r_bandage', inv, false);
  assert.equal(res.ok, true);
  assert.equal(countItem(res.inventory, 'cloth'), 2);
  assert.equal(countItem(res.inventory, 'bandage'), 1);

  const locked = craftRecipe('r_rifle', inv, false);
  assert.equal(locked.ok, false, 'Workbench recipe fails away from workbench');
});

test('building placement validates materials, water, and structure overlap', () => {
  const inv = addItemToInventory(addItemToInventory([], 'wood', 10), 'cloth', 5);
  const valid = validateStructurePlacement('shelter', 0, 8, inv, []);
  assert.equal(valid.valid, true, valid.reason);

  const inWater = validateStructurePlacement('shelter', 0, 44, inv, []);
  assert.equal(inWater.valid, false, 'Cannot build in river channel');

  const poor = validateStructurePlacement('shelter', 0, 8, [], []);
  assert.equal(poor.valid, false, 'Cannot build without materials');
});

test('economy supply/demand reacts to stock scarcity and reputation', () => {
  const market = createInitialMarkets()[0];
  const lowRepBuy = calculateItemPrice('scrap', market, 'buy', -30, 1);
  const highRepBuy = calculateItemPrice('scrap', market, 'buy', 50, 1);
  assert.ok(highRepBuy < lowRepBuy, 'Higher faction reputation lowers buy price');

  const trade = evaluateTrade(market, 'wood', 2, 'buy', 500, 10, 1);
  assert.equal(trade.ok, true);
  const ticked = tickMarketEconomy(market, 1);
  assert.ok(ticked.stock.wood !== undefined);
});

test('NPC routines, enemy archetypes, and attack token cap behave accurately', () => {
  const dummyNpc: NpcEntityState = {
    id: 'n1',
    name: 'Test',
    role: 'settler',
    faction: 'haven',
    personality: 'stoic',
    x: 0,
    y: 0,
    z: 0,
    homeX: 0,
    homeZ: 0,
    rotY: 0,
    hp: 100,
    maxHp: 100,
    alive: true,
    routine: 'idle',
    awareness: 0,
    stateTimer: 1,
    targetX: 0,
    targetZ: 0,
    attackCooldown: 0,
    windupTimer: 0,
    windupTotal: 0.5,
    hasAttackToken: false,
    hitFlashTimer: 0,
    koTimer: 0,
    hungerNeed: 20,
    fatigueNeed: 20,
    memory: { helpedCount: 0, attackedCount: 0, tradedCount: 0, lastInteraction: '', trust: 0 },
    respawnTimer: 0,
    patrolRadius: 5,
  };

  assert.equal(evaluateFriendlyRoutine(dummyNpc, 12, 'storm'), 'shelter');
  assert.equal(evaluateFriendlyRoutine(dummyNpc, 23, 'clear'), 'rest');
  assert.equal(Object.keys(ENEMY_ARCHETYPES).length, 4);

  const enemies: NpcEntityState[] = Array.from({ length: 6 }, (_, i) => ({
    ...dummyNpc,
    id: `e${i}`,
    role: 'enemy',
    archetype: i % 2 === 0 ? 'stalker' : 'raider',
    awareness: 90,
    x: i * 2,
  }));
  updateAttackTokens(enemies, 0, 0);
  const tokens = enemies.filter((e) => e.hasAttackToken).length;
  assert.equal(tokens, MAX_ATTACK_TOKENS, 'Simultaneous attackers are capped by token pool');

  const kiterSteer = computeEnemySteering({ ...dummyNpc, archetype: 'raider' }, 2, 0, 1);
  assert.ok(kiterSteer.moveX < 0, 'Kiter retreats when player closes in');
});

test('quest progression advances and completes objectives', () => {
  const qs = createInitialQuests();
  const r1 = advanceQuestProgress(qs, 'gather', 'wood', 5);
  const r2 = advanceQuestProgress(r1.quests, 'gather', 'scrap', 4);
  assert.ok(r2.completedIds.includes('q_side_supply'));
});

test('save serialization verifies checksum and rejects corrupted payloads', () => {
  const raw = serializeSave({
    meta: { slotId: 'slot_1', label: 'Test', timestamp: 1, day: 2, biome: 'village', level: 3, health: 88 },
    player: {
      x: 1,
      y: 2,
      z: 3,
      yaw: 0,
      pitch: 0,
      vitals: {
        health: 88,
        maxHealth: 100,
        stamina: 90,
        maxStamina: 100,
        hunger: 80,
        thirst: 70,
        temperature: 37,
        bleeding: false,
        injured: false,
        radiation: 0,
      },
      stats: {
        level: 3,
        xp: 10,
        nextLevelXp: 150,
        kills: 2,
        gathered: 5,
        crafted: 1,
        built: 1,
        distanceTraveled: 40,
        daysSurvived: 2,
        scrapCoins: 99,
        stealthSkill: 1,
        survivalSkill: 1,
        combatSkill: 1,
        barterSkill: 1,
      },
      equippedSlot: 0,
      armorItemId: 'scav_coat',
      inventory: [],
      storage: [],
    },
    world: {
      timeOfDay: 10,
      dayCount: 2,
      weather: 'clear',
      weatherTimer: 50,
      structures: [],
      depletedNodes: [],
    },
    factions: [],
    quests: [],
    markets: [],
    npcs: [],
  });
  const ok = parseSave(raw);
  assert.ok(ok !== null);
  assert.equal(ok?.meta.level, 3);
  assert.equal(parseSave(raw.replace('\\"level\\":3', '\\"level\\":99')), null, 'Tampered save fails checksum');
});
