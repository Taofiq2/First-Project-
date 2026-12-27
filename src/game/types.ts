export type GameModeState = 'title' | 'playing' | 'paused' | 'gameover';

export type ActivePanel =
  | 'none'
  | 'inventory'
  | 'map'
  | 'quests'
  | 'stats'
  | 'build'
  | 'dialogue'
  | 'trade'
  | 'saves'
  | 'settings'
  | 'gdscript';

export type BiomeId =
  | 'forest'
  | 'mountains'
  | 'river'
  | 'city'
  | 'facility'
  | 'military'
  | 'village'
  | 'cave'
  | 'industrial';

export type WeatherId =
  | 'clear'
  | 'overcast'
  | 'rain'
  | 'storm'
  | 'dust'
  | 'cold_snap';

export type FactionId = 'haven' | 'iron_syndicate' | 'scav_pack' | 'remnant';

export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';

export type ItemCategory =
  | 'resource'
  | 'weapon_melee'
  | 'weapon_ranged'
  | 'ammo'
  | 'armor'
  | 'consumable'
  | 'quest'
  | 'tool';

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  description: string;
  baseValue: number;
  weight: number;
  maxStack: number;
  maxDurability?: number;
  damage?: number;
  range?: number;
  attackCooldown?: number;
  reloadTime?: number;
  magSize?: number;
  ammoType?: string;
  recoil?: number;
  armor?: number;
  warmth?: number;
  hungerRestore?: number;
  thirstRestore?: number;
  healthRestore?: number;
  staminaRestore?: number;
  cureBleed?: boolean;
  scarcityFactor?: number;
  color: string;
}

export interface InventoryItem {
  itemId: string;
  qty: number;
  durability?: number;
  ammoInMag?: number;
}

export interface CraftingRecipe {
  id: string;
  name: string;
  category: 'survival' | 'weapons' | 'food' | 'gear' | 'materials';
  inputs: Array<{ itemId: string; qty: number }>;
  output: { itemId: string; qty: number };
  requiresWorkbench: boolean;
  description: string;
}

export type StructureType =
  | 'shelter'
  | 'wall'
  | 'storage'
  | 'workbench'
  | 'farm'
  | 'watchtower';

export interface StructureBlueprint {
  id: StructureType;
  name: string;
  description: string;
  costs: Array<{ itemId: string; qty: number }>;
  footprintRadius: number;
  height: number;
  maxHp: number;
  warmthBonus: number;
  allowsSleep?: boolean;
  allowsCraft?: boolean;
  allowsStorage?: boolean;
  yieldItemId?: string;
  yieldIntervalSec?: number;
}

export interface BuiltStructure {
  id: string;
  type: StructureType;
  x: number;
  y: number;
  z: number;
  rotY: number;
  hp: number;
  maxHp: number;
  placedAtTime: number;
  lastHarvestTime: number;
}

export interface PlayerVitals {
  health: number;
  maxHealth: number;
  stamina: number;
  maxStamina: number;
  hunger: number; // 0..100
  thirst: number; // 0..100
  temperature: number; // Celsius body temp ~37.0 normal
  bleeding: boolean;
  injured: boolean;
  radiation: number; // 0..100 hazard exposure
}

export interface PlayerStats {
  level: number;
  xp: number;
  nextLevelXp: number;
  kills: number;
  gathered: number;
  crafted: number;
  built: number;
  distanceTraveled: number;
  daysSurvived: number;
  scrapCoins: number;
  stealthSkill: number;
  survivalSkill: number;
  combatSkill: number;
  barterSkill: number;
}

export interface FactionState {
  id: FactionId;
  name: string;
  reputation: number; // -100..100
  hostile: boolean;
  territoryCenter: { x: number; z: number };
  territoryRadius: number;
  color: string;
  description: string;
}

export type NpcRoutineState =
  | 'idle'
  | 'patrol'
  | 'gather'
  | 'trade'
  | 'rest'
  | 'shelter'
  | 'combat'
  | 'flee';

export type EnemyArchetype = 'stalker' | 'raider' | 'brute' | 'drone';

export interface NpcMemory {
  helpedCount: number;
  attackedCount: number;
  tradedCount: number;
  lastInteraction: string;
  trust: number; // -100..100
}

export interface NpcEntityState {
  id: string;
  name: string;
  role: 'leader' | 'trader' | 'scout' | 'settler' | 'enemy';
  faction: FactionId;
  archetype?: EnemyArchetype;
  personality: 'cautious' | 'stoic' | 'greedy' | 'protective' | 'aggressive';
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeZ: number;
  rotY: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  routine: NpcRoutineState;
  awareness: number; // 0..100
  stateTimer: number;
  targetX: number;
  targetZ: number;
  attackCooldown: number;
  windupTimer: number;
  windupTotal: number;
  hasAttackToken: boolean;
  hitFlashTimer: number;
  koTimer: number;
  hungerNeed: number;
  fatigueNeed: number;
  memory: NpcMemory;
  dialogueId?: string;
  traderId?: string;
  respawnTimer: number;
  patrolRadius: number;
}

export interface DialogueChoice {
  label: string;
  nextNodeId?: string;
  action?: {
    type:
      | 'accept_quest'
      | 'advance_quest'
      | 'give_item'
      | 'rep'
      | 'trade'
      | 'heal'
      | 'trigger_ending';
    questId?: string;
    objectiveId?: string;
    itemId?: string;
    qty?: number;
    faction?: FactionId;
    amount?: number;
    endingId?: EndingId;
  };
  condition?: {
    questId?: string;
    questStatus?: QuestStatus;
    hasItem?: { itemId: string; qty: number };
    minRep?: { faction: FactionId; value: number };
  };
}

export interface DialogueNode {
  id: string;
  speaker: string;
  text: string;
  choices: DialogueChoice[];
}

export interface DialogueTree {
  id: string;
  startNodeId: string;
  nodes: Record<string, DialogueNode>;
}

export type QuestStatus = 'available' | 'active' | 'completed' | 'failed';

export interface QuestObjective {
  id: string;
  text: string;
  kind: 'talk' | 'gather' | 'kill' | 'craft' | 'build' | 'reach';
  targetId?: string;
  targetPos?: { x: number; z: number; radius: number };
  required: number;
  progress: number;
  done: boolean;
}

export interface QuestDef {
  id: string;
  title: string;
  type: 'main' | 'side' | 'faction' | 'encounter';
  faction: FactionId;
  giver: string;
  summary: string;
  objectives: QuestObjective[];
  rewards: {
    xp: number;
    coins: number;
    rep: Partial<Record<FactionId, number>>;
    items: Array<{ itemId: string; qty: number }>;
  };
  status: QuestStatus;
}

export type EndingId = 'dawn_signal' | 'iron_accord' | 'lone_ghost' | 'collapsed';

export interface EndingSummary {
  id: EndingId;
  title: string;
  subtitle: string;
  outcome: 'victory' | 'defeat';
}

export interface SettlementMarket {
  id: string;
  name: string;
  faction: FactionId;
  coins: number;
  stock: Record<string, number>;
  demand: Record<string, number>; // 0.5 low demand .. 2.0 high scarcity
  priceHistory: Record<string, number>;
}

export interface ResourceNodeState {
  id: string;
  kind: 'tree' | 'scrap' | 'ore' | 'berries' | 'water' | 'crate' | 'relic';
  x: number;
  y: number;
  z: number;
  remaining: number;
  maxRemaining: number;
  respawnTimer: number;
}

export interface LandmarkDef {
  id: string;
  name: string;
  biome: BiomeId;
  x: number;
  z: number;
  radius: number;
  description: string;
  faction?: FactionId;
}

export interface GameSettings {
  graphicsPreset: GraphicsPreset;
  renderDistance: number; // 1..3
  mouseSensitivity: number; // 0.3..2.0
  muted: boolean;
  volume: number; // 0..1
  invertY: boolean;
  showTouchControls: boolean;
}

export interface WorldEventLog {
  id: number;
  text: string;
  kind: 'info' | 'warn' | 'loot' | 'quest' | 'combat';
  time: number;
}

export interface SaveSlotMeta {
  slotId: string;
  label: string;
  timestamp: number;
  day: number;
  biome: BiomeId;
  level: number;
  health: number;
  recoveredFromBackup?: boolean;
}

export interface SavePayload {
  version: number;
  checksum: number;
  meta: SaveSlotMeta;
  player: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    vitals: PlayerVitals;
    stats: PlayerStats;
    equippedSlot: number;
    armorItemId: string | null;
    inventory: InventoryItem[];
    storage: InventoryItem[];
  };
  world: {
    timeOfDay: number; // 0..24
    dayCount: number;
    weather: WeatherId;
    weatherTimer: number;
    structures: BuiltStructure[];
    depletedNodes: Array<{ id: string; remaining: number; respawnTimer: number }>;
  };
  factions: FactionState[];
  quests: QuestDef[];
  markets: SettlementMarket[];
  npcs: Array<{
    id: string;
    x: number;
    z: number;
    hp: number;
    alive: boolean;
    memory: NpcMemory;
  }>;
  ending?: EndingSummary | null;
}

export interface InteractPrompt {
  label: string;
  sublabel?: string;
  kind: 'gather' | 'npc' | 'structure' | 'landmark' | 'crate';
  targetId: string;
}

export interface HudSnapshot {
  mode: GameModeState;
  activePanel: ActivePanel;
  player: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    crouching: boolean;
    sprinting: boolean;
    swimming: boolean;
    climbing: boolean;
    grounded: boolean;
    inShelter: boolean;
    vitals: PlayerVitals;
    stats: PlayerStats;
    equippedSlot: number;
    armorItemId: string | null;
    reloading: boolean;
    reloadProgress: number;
    inventory: InventoryItem[];
    storage: InventoryItem[];
    hotbar: Array<InventoryItem | null>;
    nearWorkbench: boolean;
    nearStorage: boolean;
  };
  world: {
    biome: BiomeId;
    biomeName: string;
    weather: WeatherId;
    ambientTemp: number;
    timeOfDay: number;
    dayCount: number;
    isNight: boolean;
    structures: BuiltStructure[];
    landmarks: LandmarkDef[];
    worldRadius: number;
    waterLevel: number;
  };
  buildMode: {
    active: boolean;
    selectedType: StructureType;
    valid: boolean;
    reason: string;
  };
  combat: {
    stealthDetected: boolean;
    nearestEnemyName: string | null;
    nearestEnemyHp: number;
    nearestEnemyMaxHp: number;
    hitMarkerTimer: number;
    damageFlash: number;
    activeTargetId: string | null;
  };
  interactPrompt: InteractPrompt | null;
  activeDialogue: {
    npcId: string;
    npcName: string;
    treeId: string;
    nodeId: string;
  } | null;
  activeMarketId: string | null;
  factions: FactionState[];
  quests: QuestDef[];
  markets: SettlementMarket[];
  npcs: Array<{
    id: string;
    name: string;
    role: NpcEntityState['role'];
    faction: FactionId;
    archetype?: EnemyArchetype;
    x: number;
    z: number;
    alive: boolean;
    routine: NpcRoutineState;
    hp: number;
    maxHp: number;
    awareness: number;
  }>;
  events: WorldEventLog[];
  settings: GameSettings;
  ending: EndingSummary | null;
  activeQuestTitle: string | null;
  activeQuestObjective: string | null;
  activeQuestTarget: { x: number; z: number } | null;
  fpsEstimate: number;
}
