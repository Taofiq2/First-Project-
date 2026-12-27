import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  ActivePanel,
  BiomeId,
  BuiltStructure,
  EndingId,
  EndingSummary,
  FactionState,
  GameModeState,
  GameSettings,
  HudSnapshot,
  InteractPrompt,
  InventoryItem,
  NpcEntityState,
  PlayerStats,
  PlayerVitals,
  QuestDef,
  ResourceNodeState,
  SavePayload,
  SettlementMarket,
  StructureType,
  WeatherId,
  WorldEventLog,
} from './types';
import {
  BIOME_META,
  WATER_LEVEL,
  WORLD_LANDMARKS,
  WORLD_RADIUS,
  createSeededRandom,
  getBiomeAt,
  getTerrainHeight,
} from './noise';
import {
  DIALOGUE_TREES,
  ENDINGS,
  ITEMS,
  STRUCTURE_BLUEPRINTS,
  WEATHER_PROFILES,
  createInitialFactions,
  createInitialMarkets,
  createInitialQuests,
} from './data';
import {
  addItemToInventory,
  advanceQuestProgress,
  calculateCombatDamage,
  computeAmbientTemperature,
  countItem,
  craftRecipe,
  removeItemFromInventory,
  tickPlayerVitals,
  validateStructurePlacement,
} from './survival';
import {
  ENEMY_ARCHETYPES,
  computeEnemySteering,
  createMemoryImpact,
  evaluateFriendlyRoutine,
  updateAttackTokens,
} from './ai';
import { evaluateTrade, tickMarketEconomy } from './economy';
import { listSaveSlotMetas, readSaveSlot, writeSaveSlot } from './storage';
import { EclipseAudio } from './audio';
import { ProceduralTextureSet, createProceduralTextures } from './textures';
import { AssetManager, type AssetStats } from './assets';
import {
  CharacterRig,
  buildAbandonedVehicle,
  buildCampfire,
  buildEclipseRelayTower,
  buildLanternPost,
  buildResourceProp,
  buildRuinedBuilding,
  buildSentinelDrone,
  buildStructureMesh,
  buildSurvivorRig,
  getFactionColors,
} from './models';

interface ParticleEntry {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
  color: number;
  gravity?: number;
}

interface TracerEntry {
  mesh: THREE.Mesh;
  life: number;
}

interface WorldChunk {
  cx: number;
  cz: number;
  mesh: THREE.Mesh;
}

// Pre-allocated scratch math helpers (zero GC inside animation loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _skyDay = new THREE.Color(0x3f71a1);
const _skyDayHorizon = new THREE.Color(0xd9c2a3);
const _skyDusk = new THREE.Color(0x3a2d47);
const _skyDuskHorizon = new THREE.Color(0xd9874c);
const _skyNight = new THREE.Color(0x09101a);
const _skyNightHorizon = new THREE.Color(0x1b2838);
const _skyStorm = new THREE.Color(0x333e47);
const _skyStormHorizon = new THREE.Color(0x5e6970);
const _sunColorDay = new THREE.Color(0xffdba8);
const _sunColorDusk = new THREE.Color(0xff9447);
const _sunColorNight = new THREE.Color(0x88a8d1);
const _groundTintDay = new THREE.Color(0x3b3529);
const _groundTintNight = new THREE.Color(0x0b0e12);
const _colorB = new THREE.Color();
const _sunDirScratch = new THREE.Vector3();

export const HOTBAR_CAPACITY = 6;
const SETTINGS_KEY = 'project_eclipse_settings_v1';
const CHUNK_SIZE = 54;
const PARTICLE_POOL_SIZE = 220;
const RAIN_COUNT = 260;

export class EclipseWorldEngine {
  private container: HTMLElement;
  private onSnapshot: (snap: HudSnapshot) => void;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTextureSet;
  private assetManager: AssetManager;
  private audio = new EclipseAudio();
  private isSoftwareGl: boolean;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private fog: THREE.FogExp2;
  private waterMesh: THREE.Mesh;
  private campfireFlame!: THREE.Mesh;
  private campfireLight!: THREE.PointLight;
  private campfirePos = new THREE.Vector3(0, 2.2, 3);
  private starsPoints!: THREE.Points;
  private skyDome!: THREE.Mesh;
  private skyUniforms!: {
    uZenith: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uGround: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uSunIntensity: { value: number };
    uCloudAlpha: { value: number };
    uTime: { value: number };
  };
  private waterUniforms!: {
    uTime: { value: number };
    uZenith: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uFogColor: { value: THREE.Color };
    uFogDensity: { value: number };
  };

  private terrainChunks: WorldChunk[] = [];
  private treeInstanced!: THREE.InstancedMesh;
  private treeMidInstanced!: THREE.InstancedMesh;
  private treeTopInstanced!: THREE.InstancedMesh;
  private treeCrownInstanced!: THREE.InstancedMesh;
  private treeTrunkInstanced!: THREE.InstancedMesh;
  private treeShadowInstanced!: THREE.InstancedMesh;
  private rockInstanced!: THREE.InstancedMesh;
  private rockShadowInstanced!: THREE.InstancedMesh;
  private grassInstanced!: THREE.InstancedMesh;
  private windTimeUniform = { value: 0 };
  private composer: EffectComposer | null = null;
  private particleMesh!: THREE.InstancedMesh;
  private particlePool: ParticleEntry[] = [];
  private smokePoints!: THREE.Points;
  private smokePositions!: Float32Array;
  private smokePhases!: Float32Array;
  private smokeTex!: THREE.CanvasTexture;
  private emberPoints!: THREE.Points;
  private emberPositions!: Float32Array;
  private emberPhases!: Float32Array;
  private shadowSunAngle = -0.78;
  private rainMesh!: THREE.InstancedMesh;
  private rainOffsets: Float32Array;
  private tracers: TracerEntry[] = [];

  private playerRig!: CharacterRig;
  private npcRigs = new Map<string, CharacterRig>();
  private nodeMeshes = new Map<string, THREE.Group>();
  private structureMeshes = new Map<string, THREE.Group>();
  private ghostMesh: THREE.Group | null = null;
  private ghostType: StructureType = 'shelter';
  private windmillBlades: THREE.Group | null = null;

  private mode: GameModeState = 'title';
  private activePanel: ActivePanel = 'none';
  private settings: GameSettings;

  // Player state
  private playerX = 0;
  private playerY = 3.2;
  private playerZ = 14;
  private playerVy = 0;
  private playerYaw = Math.PI; // Model front faces +Z local, so Math.PI faces North (-Z)
  private camYaw = 0; // Forward (-sin(0), -cos(0)) = (0, -1) North toward Haven & Eclipse Tower
  private camPitch = 0.2;
  private camCurrentPos = new THREE.Vector3(0, 9.5, 24);
  private camCurrentLook = new THREE.Vector3(0, 5.2, 2);
  private grounded = true;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private crouching = false;
  private sprinting = false;
  private swimming = false;
  private climbing = false;
  private walkPhase = 0;
  private footstepAccum = 0;
  private attackCooldown = 0;
  private swingAnimTimer = 0;
  private reloadTimer = 0;
  private reloadTotal = 1.4;
  private trauma = 0;
  private hitstopTimer = 0;
  private hitMarkerTimer = 0;
  private damageFlash = 0;
  private autosaveTimer = 90;
  private squashX = 1;
  private squashY = 1;

  private vitals: PlayerVitals;
  private stats: PlayerStats;
  private inventory: InventoryItem[] = [];
  private storage: InventoryItem[] = [];
  private equippedSlot = 0;
  private armorItemId: string | null = 'scav_coat';

  // World simulation
  private timeOfDay = 8.4; // Low golden-morning light for dramatic long shadows
  private dayCount = 1;
  private weather: WeatherId = 'clear';
  private weatherTimer = 110;
  private simTime = 0;
  private structures: BuiltStructure[] = [];
  private resourceNodes: ResourceNodeState[] = [];
  private npcs: NpcEntityState[] = [];
  private factions: FactionState[] = [];
  private quests: QuestDef[] = [];
  private markets: SettlementMarket[] = [];
  private events: WorldEventLog[] = [];
  private nextEventId = 1;
  private ending: EndingSummary | null = null;

  // Interaction & UI state
  private buildModeActive = false;
  private buildType: StructureType = 'shelter';
  private buildValid = false;
  private buildReason = '';
  private buildTargetPos = new THREE.Vector3();
  private interactPrompt: InteractPrompt | null = null;
  private activeDialogue: HudSnapshot['activeDialogue'] = null;
  private activeMarketId: string | null = null;
  private economyTickAccum = 0;

  // Input state
  private keys = new Set<string>();
  private touchMoveX = 0;
  private touchMoveY = 0;
  private pointerDown = false;
  private rightMouseDown = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private isTouchDragging = false;
  private touchLookId: number | null = null;
  private touchLookX = 0;
  private touchLookY = 0;

  // Loop & lifecycle
  private frameId = 0;
  private lastFrameTime = 0;
  private snapshotAccum = 0;
  private fpsSamples = 0;
  private fpsTimer = 0;
  private fpsEstimate = 60;
  private disposed = false;
  private resizeObserver: ResizeObserver;
  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundBlur: () => void;
  private boundVisChange: () => void;
  private boundMouseDown: (e: MouseEvent) => void;
  private boundMouseUp: () => void;
  private boundMouseMove: (e: MouseEvent) => void;
  private boundWheel: (e: WheelEvent) => void;
  private boundContextMenu: (e: MouseEvent) => void;

  constructor(container: HTMLElement, onSnapshot: (snap: HudSnapshot) => void) {
    this.container = container;
    this.onSnapshot = onSnapshot;
    this.settings = this.loadSettings();

    // Detect software WebGL (SwiftShader / llvmpipe / WARP) strictly for rendering cost
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    // Renderer setup
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, this.getPixelRatioCap())
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && this.settings.graphicsPreset !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    // Scene & Fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xcab69b);
    this.fog = new THREE.FogExp2(0xcab69b, 0.0044);
    this.scene.fog = this.fog;

    // Camera
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(320, rect.width || window.innerWidth);
    const h = Math.max(240, rect.height || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(60, w / h, 0.15, 290);
    this.camera.position.set(17, 11.4, 29.5);
    this.camera.lookAt(-2, 10.6, -24);
    this.renderer.setSize(w, h, false);

    // Procedural Environment Reflection (restrained so matte foliage & earth keep rich shadows)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.56;
    pmrem.dispose();

    // Lighting Rig: dramatic warm low-angle key sun + restrained cool slate Hemisphere fill
    this.hemiLight = new THREE.HemisphereLight(0x7c9cb8, 0x3b3024, 0.52);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffd39b, 2.75);
    this.sunLight.position.set(68, 32, -72);
    this.sunLight.castShadow = !this.isSoftwareGl && this.settings.graphicsPreset !== 'low';
    const maxTex = this.renderer.capabilities.maxTextureSize || 2048;
    const shadowRes =
      this.settings.graphicsPreset === 'ultra'
        ? Math.min(4096, maxTex)
        : this.settings.graphicsPreset === 'high'
          ? 2048
          : 1024;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.near = 6;
    this.sunLight.shadow.camera.far = 210;
    const d = this.settings.graphicsPreset === 'ultra' ? 42 : 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00032;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Textures & Stage 1 3D Asset Pipeline (lazy-only; zero eager fetches until Stage 2 assets exist)
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.assetManager = new AssetManager({ maxAnisotropy: maxAniso });

    // Atmospheric Rayleigh/Mie Sky Dome with clouds & glowing sun disc
    this.initSkyDome();

    // Animated River Water Shader (dual-wave normals, Fresnel sky tint, sun sparkle, fog & shore shimmer)
    const waterGeo = new THREE.PlaneGeometry(WORLD_RADIUS * 2.5, WORLD_RADIUS * 2.5, 48, 48);
    waterGeo.rotateX(-Math.PI / 2);
    this.waterUniforms = {
      uTime: { value: 0 },
      uZenith: { value: _skyDay.clone() },
      uHorizon: { value: _skyDayHorizon.clone() },
      uSunDir: { value: new THREE.Vector3(0.55, 0.35, -0.75).normalize() },
      uSunColor: { value: _sunColorDay.clone() },
      uFogColor: { value: _skyDayHorizon.clone() },
      uFogDensity: { value: 0.0055 },
    };
    const waterMat = new THREE.ShaderMaterial({
      uniforms: this.waterUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          float swell = sin(wp.x * 0.22 + uTime * 0.9) * cos(wp.z * 0.18 + uTime * 0.7) * 0.045;
          wp.y += swell;
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        varying vec3 vWorldPos;

        float waveH(vec2 p, float t) {
          float w = 0.0;
          w += sin(p.x * 1.15 + t * 1.35 + sin(p.y * 0.65 - t * 0.7)) * 0.42;
          w += cos(p.y * 1.6 - t * 1.15 + sin(p.x * 0.85 + t * 0.5)) * 0.34;
          w += sin((p.x + p.y) * 2.8 + t * 2.1) * 0.14;
          return w;
        }

        void main() {
          vec2 uv = vWorldPos.xz * 0.42;
          float e = 0.12;
          float h0 = waveH(uv, uTime);
          float hx = waveH(uv + vec2(e, 0.0), uTime);
          float hz = waveH(uv + vec2(0.0, e), uTime);
          vec3 N = normalize(vec3((h0 - hx) * 0.32, 1.0, (h0 - hz) * 0.32));

          vec3 V = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(clamp(1.0 - max(dot(N, V), 0.0), 0.0, 1.0), 3.6);
          fresnel = mix(0.09, 0.92, fresnel);

          // Sky reflection gradient matched to live sky dome
          vec3 R = reflect(-V, N);
          float rElev = clamp(R.y, 0.0, 1.0);
          vec3 skyRefl = mix(uHorizon, uZenith, pow(rElev, 0.45));

          // Deep teal-slate water absorption tinted by ripples
          vec3 deepCol = vec3(0.055, 0.145, 0.175);
          vec3 shallowCol = vec3(0.11, 0.24, 0.26);
          vec3 waterCol = mix(deepCol, shallowCol, clamp(h0 * 0.35 + 0.5, 0.0, 1.0));
          vec3 col = mix(waterCol, skyRefl, fresnel);

          // Specular sun glint sparkle
          vec3 H = normalize(V + normalize(uSunDir));
          float spec = pow(max(dot(N, H), 0.0), 120.0);
          col += uSunColor * spec * 1.45;

          // Subtle river crest foam shimmer
          float crest = smoothstep(0.68, 0.92, h0);
          col = mix(col, mix(uHorizon, vec3(0.82, 0.88, 0.9), 0.45), crest * 0.2);

          // Match scene exponential fog seamlessly
          float dist = length(cameraPosition - vWorldPos);
          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

          float alpha = mix(0.8, 0.95, fresnel);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.waterMesh.position.y = WATER_LEVEL;
    this.scene.add(this.waterMesh);

    // Rain particle array
    this.rainOffsets = new Float32Array(RAIN_COUNT * 3);
    for (let i = 0; i < RAIN_COUNT; i++) {
      this.rainOffsets[i * 3] = (Math.random() - 0.5) * 44;
      this.rainOffsets[i * 3 + 1] = Math.random() * 22;
      this.rainOffsets[i * 3 + 2] = (Math.random() - 0.5) * 44;
    }

    // Initialize default survival state
    this.vitals = this.makeInitialVitals();
    this.stats = this.makeInitialStats();
    this.initWorldGeometry();
    this.initPlayer();
    this.resetWorldData();
    this.rebuildParticles();
    this.seedInitialCampfireSmoke();
    this.syncStarfield();

    // Check ?autostart=1
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        this.startNewOrResume(false);
      }
    }

    document.body.dataset.state = this.mode;
    this.audio.setSettings(this.settings.muted, this.settings.volume);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Resize Observer
    this.resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nw = Math.max(200, Math.floor(entry.contentRect.width));
        const nh = Math.max(200, Math.floor(entry.contentRect.height));
        this.camera.aspect = nw / nh;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(nw, nh, false);
        if (this.composer) {
          this.composer.setSize(nw, nh);
        }
      }
    });
    this.resizeObserver.observe(this.container);
    this.rebuildPostProcessing();

    // Bind global window input handlers
    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyUp = this.handleKeyUp.bind(this);
    this.boundBlur = () => this.clearInputs();
    this.boundVisChange = () => {
      if (document.hidden) this.clearInputs();
    };
    this.boundMouseDown = this.handleMouseDown.bind(this);
    this.boundMouseUp = () => {
      this.pointerDown = false;
      this.rightMouseDown = false;
    };
    this.boundMouseMove = this.handleMouseMove.bind(this);
    this.boundWheel = this.handleWheel.bind(this);
    this.boundContextMenu = (e: MouseEvent) => {
      if (this.mode === 'playing' && this.activePanel === 'none') {
        e.preventDefault();
      }
    };

    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundBlur);
    document.addEventListener('visibilitychange', this.boundVisChange);
    this.renderer.domElement.addEventListener('mousedown', this.boundMouseDown);
    window.addEventListener('mouseup', this.boundMouseUp);
    window.addEventListener('mousemove', this.boundMouseMove);
    this.renderer.domElement.addEventListener('wheel', this.boundWheel, { passive: true });
    this.renderer.domElement.addEventListener('contextmenu', this.boundContextMenu);

    // WebGL context loss guard
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });

    this.lastFrameTime = performance.now();
    this.emitSnapshot(true);
    this.scheduleNextFrame();
  }

  private getPixelRatioCap(): number {
    if (this.settings.graphicsPreset === 'low') return 1.0;
    if (this.settings.graphicsPreset === 'medium') return 1.5;
    return 2.0;
  }

  private loadSettings(): GameSettings {
    const defaults: GameSettings = {
      graphicsPreset: 'medium',
      renderDistance: 2,
      mouseSensitivity: 1.0,
      muted: false,
      volume: 0.65,
      invertY: false,
      showTouchControls:
        typeof window !== 'undefined' &&
        (window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 768),
    };
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return defaults;
      return { ...defaults, ...JSON.parse(raw) };
    } catch {
      return defaults;
    }
  }

  private makeInitialVitals(): PlayerVitals {
    return {
      health: 100,
      maxHealth: 100,
      stamina: 100,
      maxStamina: 100,
      hunger: 94,
      thirst: 92,
      temperature: 37.0,
      bleeding: false,
      injured: false,
      radiation: 0,
    };
  }

  private makeInitialStats(): PlayerStats {
    return {
      level: 1,
      xp: 0,
      nextLevelXp: 120,
      kills: 0,
      gathered: 0,
      crafted: 0,
      built: 0,
      distanceTraveled: 0,
      daysSurvived: 1,
      scrapCoins: 75,
      stealthSkill: 1,
      survivalSkill: 1,
      combatSkill: 1,
      barterSkill: 1,
    };
  }

  private initSkyDome(): void {
    this.skyUniforms = {
      uZenith: { value: _skyDay.clone() },
      uHorizon: { value: _skyDayHorizon.clone() },
      uGround: { value: _groundTintDay.clone() },
      uSunDir: { value: new THREE.Vector3(68, 32, -72).normalize() },
      uSunColor: { value: _sunColorDay.clone() },
      uSunIntensity: { value: 1.0 },
      uCloudAlpha: { value: 0.55 },
      uTime: { value: 0 },
    };

    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunIntensity;
        uniform float uCloudAlpha;
        uniform float uTime;
        varying vec3 vWorldDir;

        // Smooth analytical multi-octave cloud waves (zero hash stippling or precision aliasing)
        float cloudWave(vec2 p) {
          float v = 0.0;
          v += sin(p.x * 1.15 + p.y * 0.45 + 0.7) * 0.34;
          v += cos(p.y * 1.38 - p.x * 0.62 + 1.9) * 0.28;
          v += sin((p.x + p.y) * 2.15 + 2.4) * 0.20;
          v += cos(p.x * 3.12 - p.y * 2.45 + 0.3) * 0.12;
          v += sin(p.y * 4.35 + p.x * 2.85 + 3.1) * 0.06;
          return v * 0.5 + 0.5;
        }

        void main() {
          vec3 d = normalize(vWorldDir);
          float h = clamp(d.y, 0.0, 1.0);
          // Steeper gradient so crisp cerulean blue sky shows clearly behind the tower silhouette
          vec3 col = mix(uHorizon, uZenith, pow(h, 0.36));
          if (d.y < 0.0) {
            col = mix(uHorizon, uGround, clamp(-d.y * 5.0, 0.0, 1.0));
          }

          // Restrained warm atmospheric scattering band right along the mountain line
          float haze = pow(1.0 - abs(d.y), 12.0);
          col = mix(col, uHorizon * 1.04, haze * 0.36);

          // Mie forward-scattering golden glow + crisp sun disc
          float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
          col += uSunColor * pow(sunDot, 7.0) * 0.28 * uSunIntensity;
          col += uSunColor * pow(sunDot, 42.0) * 0.48 * uSunIntensity;
          float disc = smoothstep(0.9968, 0.9990, sunDot);
          col += uSunColor * disc * 2.2 * uSunIntensity;

          // Silky layered sunlit cumulus / cirrus streaks
          if (d.y > 0.015) {
            vec2 uv = d.xz / (d.y + 0.24) * 1.05 + vec2(uTime * 0.008, uTime * 0.003);
            float n = cloudWave(uv);
            float detail = cloudWave(uv * 2.1 + vec2(3.7, -1.9));
            float density = n * 0.7 + detail * 0.3;
            float cloud = smoothstep(0.49, 0.78, density) * smoothstep(0.015, 0.16, d.y);
            vec3 cLit = mix(uHorizon, uSunColor, 0.48 * uSunIntensity + 0.16);
            vec3 cShadow = mix(uZenith, vec3(0.28, 0.33, 0.40), 0.5);
            vec3 cCol = mix(cShadow, cLit, smoothstep(0.42, 0.85, detail * 0.55 + sunDot * 0.45));
            col = mix(col, cCol, cloud * uCloudAlpha);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(250, 32, 20), skyMat);
    this.skyDome.frustumCulled = false;
    this.scene.add(this.skyDome);
  }

  private initWorldGeometry(): void {
    // 1. Chunked terrain streaming grid (-162..162, 6x6 chunks of 54m)
    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: this.textures.terrainAlbedo,
      bumpMap: this.textures.terrainBump,
      bumpScale: 0.36,
      roughnessMap: this.textures.terrainRoughness,
      roughness: 0.96,
      metalness: 0.01,
      envMapIntensity: 0.22,
    });

    const halfGrid = 3;
    const segs = 28;
    for (let cz = -halfGrid; cz < halfGrid; cz++) {
      for (let cx = -halfGrid; cx < halfGrid; cx++) {
        const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, segs, segs);
        geo.rotateX(-Math.PI / 2);
        const pos = geo.attributes.position;
        const colors = new Float32Array(pos.count * 3);

        const ox = (cx + 0.5) * CHUNK_SIZE;
        const oz = (cz + 0.5) * CHUNK_SIZE;

        for (let i = 0; i < pos.count; i++) {
          const wx = pos.getX(i) + ox;
          const wz = pos.getZ(i) + oz;
          const wy = getTerrainHeight(wx, wz);
          pos.setY(i, wy);

          const biome = getBiomeAt(wx, wz);
          const detail = Math.sin(wx * 0.11 + wz * 0.07) * 0.035 + Math.cos(wx * 0.05 - wz * 0.13) * 0.03;
          // Estimate local slope so steep mountain faces stay dark basalt rock & only flatter crests gather snow
          const hx = getTerrainHeight(wx + 2.0, wz) - getTerrainHeight(wx - 2.0, wz);
          const hz = getTerrainHeight(wx, wz + 2.0) - getTerrainHeight(wx, wz - 2.0);
          const slope = Math.hypot(hx, hz) * 0.25;
          const snowNoise = Math.sin(wx * 0.06 + wz * 0.04) * Math.cos(wx * 0.03 - wz * 0.08);
          if (wy < WATER_LEVEL + 0.42) {
            _color.setHex(0x4b4336); // damp darkened riverbank silt
          } else if (biome === 'mountains' || wy > 11.2) {
            const snowAmt = THREE.MathUtils.clamp((wy - 14.5 + snowNoise * 3.5) / 6.5 - slope * 1.15, 0, 1);
            _color.setHex(slope > 0.34 ? 0x3b3e42 : 0x4c4f53);
            if (snowAmt > 0.15) {
              _colorB.setHex(0xcbd1d6);
              _color.lerp(_colorB, snowAmt * 0.85);
            }
          } else if (biome === 'city') {
            _color.setHex(0x5c5850); // weathered asphalt & rubble
          } else if (biome === 'industrial') {
            _color.setHex(0x594435);
          } else if (biome === 'military') {
            _color.setHex(0x4a4c3d);
          } else if (biome === 'facility') {
            _color.setHex(0x465056);
          } else if (biome === 'village') {
            _color.setHex(0x6b5a40); // trampled earth clearing
          } else if (biome === 'cave') {
            _color.setHex(0x3f3c41);
          } else {
            // Rich Pacific-Northwest boreal moss & forest floor (explicit SRGBColorSpace!)
            _color.setRGB(
              Math.max(0.08, 0.25 + detail * 0.6),
              Math.max(0.12, 0.34 + detail * 0.6),
              Math.max(0.06, 0.17 + detail * 0.35),
              THREE.SRGBColorSpace
            );
            if (slope > 0.38) {
              _colorB.setHex(0x484643);
              _color.lerp(_colorB, Math.min(0.8, (slope - 0.38) * 1.8));
            }
          }
          // Subtle packed-dirt road from Haven Village north to Eclipse Relay Tower
          if (Math.abs(wx) < 3.5 && wz < 17 && wz > -49 && wy > WATER_LEVEL + 0.45) {
            const roadWear = 1 - Math.abs(wx) / 3.5;
            _colorB.setHex(0x745f43);
            _color.lerp(_colorB, 0.65 * Math.min(1, roadWear * 1.4));
          }
          // Subtle warm meadow rim along forest transitions
          if (wy > WATER_LEVEL + 1.0 && wy < 8.5 && biome === 'forest' && detail > 0.025) {
            _colorB.setHex(0x564e2e);
            _color.lerp(_colorB, 0.42);
          }
          colors[i * 3] = _color.r;
          colors[i * 3 + 1] = _color.g;
          colors[i * 3 + 2] = _color.b;
        }

        geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geo.computeVertexNormals();

        const mesh = new THREE.Mesh(geo, terrainMat);
        mesh.position.set(ox, 0, oz);
        mesh.receiveShadow = true;
        this.scene.add(mesh);
        this.terrainChunks.push({ cx, cz, mesh });
      }
    }

    // 2. Handcrafted Major Landmark Hubs
    // Eclipse Relay Tower (tall dramatic landmark straight north of spawn!)
    const tower = buildEclipseRelayTower(this.textures);
    tower.position.set(0, getTerrainHeight(0, -56), -56);
    this.scene.add(tower);

    // Haven Village central campfire, wind turbine & canopies
    const fire = buildCampfire(this.textures);
    this.campfirePos.set(0, getTerrainHeight(0, 3), 3);
    fire.group.position.copy(this.campfirePos);
    this.scene.add(fire.group);
    this.campfireFlame = fire.flame;
    this.campfireLight = fire.light;

    // Road lantern posts lining the Haven path toward Eclipse Tower
    const lanternSpecs = [
      { x: -4.2, z: 9.2, ry: Math.PI * 0.5 },
      { x: 4.2, z: 1.5, ry: -Math.PI * 0.5 },
      { x: -4.4, z: -10.5, ry: Math.PI * 0.5 },
      { x: 4.4, z: -22.5, ry: -Math.PI * 0.5 },
    ];
    lanternSpecs.forEach((ls, idx) => {
      const post = buildLanternPost(this.textures);
      post.position.set(ls.x, getTerrainHeight(ls.x, ls.z), ls.z);
      post.rotation.y = ls.ry;
      // Add warm local glow light on the closest foreground road lantern only (light budget!)
      if (idx === 0) {
        const lgt = new THREE.PointLight(0xffa94d, 7.5, 16, 1.8);
        lgt.position.set(0, 3.0, 0.65);
        post.add(lgt);
      }
      this.scene.add(post);
    });

    // Haven village huts flanking the spawn road (never blocking spawn!)
    const hutLeft = buildStructureMesh('shelter', this.textures);
    hutLeft.position.set(-10.5, getTerrainHeight(-10.5, 6), 6);
    hutLeft.rotation.y = Math.PI * 0.42;
    this.scene.add(hutLeft);

    const hutRight = buildStructureMesh('shelter', this.textures);
    hutRight.position.set(10.5, getTerrainHeight(10.5, 6), 6);
    hutRight.rotation.y = -Math.PI * 0.42;
    this.scene.add(hutRight);

    const havenBench = buildStructureMesh('workbench', this.textures);
    havenBench.position.set(-6.5, getTerrainHeight(-6.5, -1.5), -1.5);
    havenBench.rotation.y = 0.5;
    this.scene.add(havenBench);

    const havenTower = buildStructureMesh('watchtower', this.textures);
    havenTower.position.set(-12.5, getTerrainHeight(-12.5, -4), -4);
    this.scene.add(havenTower);

    // Abandoned weathered 4x4 pickups for grounded post-collapse environmental storytelling
    const roadTruck = buildAbandonedVehicle(this.textures);
    roadTruck.position.set(6.8, getTerrainHeight(6.8, -10.5), -10.5);
    roadTruck.rotation.y = -0.45;
    this.scene.add(roadTruck);

    const ruinTruck = buildAbandonedVehicle(this.textures);
    ruinTruck.position.set(42, getTerrainHeight(42, -12), -12);
    ruinTruck.rotation.y = 0.72;
    this.scene.add(ruinTruck);

    // Spinning Wind Turbine landmark near Haven
    const turbine = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x5c6366, roughness: 0.45, metalness: 0.72 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.36, 11.5, 8), poleMat);
    pole.position.y = 5.75;
    pole.castShadow = true;
    turbine.add(pole);
    this.windmillBlades = new THREE.Group();
    this.windmillBlades.position.set(0, 11.2, 0.42);
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.35, 3.8, 0.08),
        new THREE.MeshStandardMaterial({ color: 0xb9b09f, roughness: 0.65, metalness: 0.25 })
      );
      blade.position.set(0, 1.9, 0);
      const arm = new THREE.Group();
      arm.rotation.z = (i / 3) * Math.PI * 2;
      arm.add(blade);
      this.windmillBlades.add(arm);
    }
    turbine.add(this.windmillBlades);
    turbine.position.set(13, getTerrainHeight(13, -6), -6);
    turbine.rotation.y = -0.35;
    this.scene.add(turbine);

    // Ruined City (Kestrel Ruins)
    const citySpecs = [
      { x: 46, z: -22, w: 9, h: 16, d: 8, ry: 0.15 },
      { x: 60, z: -14, w: 8, h: 12, d: 9, ry: -0.22 },
      { x: 52, z: -6, w: 10, h: 9, d: 7, ry: 0.08 },
      { x: 64, z: -26, w: 7, h: 19, d: 7, ry: 0.4 },
    ];
    for (const c of citySpecs) {
      const b = buildRuinedBuilding(this.textures, c.w, c.h, c.d, 'concrete');
      b.position.set(c.x, getTerrainHeight(c.x, c.z) - 0.5, c.z);
      b.rotation.y = c.ry;
      this.scene.add(b);
    }

    // Military Installation (Outpost Bastion)
    const milSpecs = [
      { x: -62, z: -50, w: 12, h: 6.5, d: 8, ry: 0.3 },
      { x: -48, z: -56, w: 8, h: 5.5, d: 8, ry: -0.1 },
    ];
    for (const m of milSpecs) {
      const b = buildRuinedBuilding(this.textures, m.w, m.h, m.d, 'military');
      b.position.set(m.x, getTerrainHeight(m.x, m.z) - 0.4, m.z);
      b.rotation.y = m.ry;
      this.scene.add(b);
    }
    const milTower = buildStructureMesh('watchtower', this.textures);
    milTower.position.set(-46, getTerrainHeight(-46, -42), -42);
    this.scene.add(milTower);

    // Industrial Zone (Foundry Yard)
    const indBldg = buildRuinedBuilding(this.textures, 14, 9, 10, 'industrial');
    indBldg.position.set(52, getTerrainHeight(52, 50) - 0.4, 50);
    indBldg.rotation.y = -0.3;
    this.scene.add(indBldg);

    const siloMat = new THREE.MeshStandardMaterial({
      map: this.textures.metalAlbedo,
      roughnessMap: this.textures.metalRoughness,
      color: 0xffffff,
      roughness: 0.46,
      metalness: 0.72,
    });
    for (let i = 0; i < 3; i++) {
      const silo = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 11 + i * 2, 14), siloMat);
      const sx = 39 + i * 5.2;
      const sz = 44 + (i % 2) * 3;
      silo.position.set(sx, getTerrainHeight(sx, sz) + 5, sz);
      silo.castShadow = true;
      this.scene.add(silo);
    }

    // Cave entrance arch (Basalt Hollows)
    const caveGroup = new THREE.Group();
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x424045,
      bumpMap: this.textures.concreteBump,
      bumpScale: 0.2,
      roughness: 0.96,
      metalness: 0.05,
    });
    const arch = new THREE.Mesh(new THREE.TorusGeometry(6.2, 2.4, 8, 12, Math.PI), rockMat);
    arch.castShadow = true;
    caveGroup.add(arch);
    const backing = new THREE.Mesh(
      new THREE.CircleGeometry(5.2, 12, 0, Math.PI),
      new THREE.MeshBasicMaterial({ color: 0x0b0c0e })
    );
    backing.position.z = -1.2;
    caveGroup.add(backing);
    caveGroup.position.set(78, getTerrainHeight(78, 18), 18);
    caveGroup.rotation.y = -Math.PI * 0.62;
    this.scene.add(caveGroup);

    // 3. Instanced multi-tiered conifers, grounded directional shadows, basalt boulders & grass tufts
    const rng = createSeededRandom(42080);
    const treePositions: Array<{ x: number; y: number; z: number; s: number; rot: number; tint: number }> = [];
    for (let i = 0; i < 300; i++) {
      const angle = rng() * Math.PI * 2;
      const rad = 16 + rng() * (WORLD_RADIUS - 24);
      const tx = Math.cos(angle) * rad;
      const tz = Math.sin(angle) * rad;
      const ty = getTerrainHeight(tx, tz);
      if (ty < WATER_LEVEL + 0.55 || ty > 15.5) continue;
      // Keep spawn corridor and landmark hubs clear
      if (Math.abs(tx) < 7.2 && tz > -52 && tz < 23) continue;
      if (WORLD_LANDMARKS.some((lm) => lm.biome !== 'forest' && lm.biome !== 'mountains' && Math.hypot(tx - lm.x, tz - lm.z) < lm.radius * 0.78)) {
        continue;
      }
      treePositions.push({
        x: tx,
        y: ty,
        z: tz,
        s: 0.86 + rng() * 0.62,
        rot: rng() * Math.PI * 2,
        tint: rng(),
      });
    }

    // Taller tapered bark trunk extending naturally inside feathery drooping spruce boughs
    const trunkGeo = new THREE.CylinderGeometry(0.11, 0.42, 7.1, 8);
    trunkGeo.translate(0, 3.55, 0);
    const trunkMat = new THREE.MeshStandardMaterial({
      map: this.textures.barkAlbedo,
      bumpMap: this.textures.barkBump,
      bumpScale: 0.18,
      color: 0xffffff,
      roughness: 0.96,
      metalness: 0.02,
      envMapIntensity: 0.18,
    });
    this.treeTrunkInstanced = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
    this.treeTrunkInstanced.castShadow = !this.isSoftwareGl;
    this.treeTrunkInstanced.receiveShadow = true;

    // Build feathery drooping radial spruce bough skirt geometry with top-down starburst UVs
    const makeBoughSkirt = (radius: number, droop: number, yCenter: number, rotTwist: number) => {
      const geo = new THREE.ConeGeometry(radius, droop, 14, 2, true);
      geo.rotateY(rotTwist);
      const pos = geo.attributes.position;
      const uvs = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i);
        let py = pos.getY(i);
        const pz = pos.getZ(i);
        const dist = Math.hypot(px, pz);
        const ang = Math.atan2(pz, px);
        if (dist > radius * 0.25) {
          py += Math.sin(ang * 5.0 + yCenter * 1.7) * 0.18 + Math.cos(ang * 3.0 + rotTwist) * 0.11;
        }
        pos.setY(i, py + yCenter);
        uvs[i * 2] = 0.5 + px / (radius * 2.04);
        uvs[i * 2 + 1] = 0.5 + pz / (radius * 2.04);
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geo.computeVertexNormals();
      return geo;
    };

    const canopyLowGeo = makeBoughSkirt(3.25, 2.05, 2.75, 0.0);
    const canopyMidGeo = makeBoughSkirt(2.75, 1.95, 4.05, 0.62);
    const canopyTopGeo = makeBoughSkirt(2.15, 1.85, 5.28, 1.18);
    const canopyCrownGeo = makeBoughSkirt(1.42, 1.95, 6.48, 1.85);

    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.pineBranch,
      alphaTest: 0.34,
      side: THREE.DoubleSide,
      roughness: 0.94,
      metalness: 0.01,
      envMapIntensity: 0.16,
    });
    const canopyDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: this.textures.pineBranch,
      alphaTest: 0.34,
    });

    this.treeInstanced = new THREE.InstancedMesh(canopyLowGeo, canopyMat, treePositions.length);
    this.treeMidInstanced = new THREE.InstancedMesh(canopyMidGeo, canopyMat, treePositions.length);
    this.treeTopInstanced = new THREE.InstancedMesh(canopyTopGeo, canopyMat, treePositions.length);
    this.treeCrownInstanced = new THREE.InstancedMesh(canopyCrownGeo, canopyMat, treePositions.length);
    for (const tm of [this.treeInstanced, this.treeMidInstanced, this.treeTopInstanced, this.treeCrownInstanced]) {
      tm.castShadow = !this.isSoftwareGl;
      tm.receiveShadow = true;
      tm.customDepthMaterial = canopyDepthMat;
    }

    // Grounded directional shadow decal under every conifer (visible on software WebGL & Low preset too!)
    const treeShadGeo = new THREE.PlaneGeometry(5.6, 11.4);
    treeShadGeo.rotateX(-Math.PI / 2);
    treeShadGeo.translate(0, 0, 4.4);
    const treeShadMat = new THREE.MeshBasicMaterial({
      map: this.textures.longShadow,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.treeShadowInstanced = new THREE.InstancedMesh(treeShadGeo, treeShadMat, treePositions.length);

    treePositions.forEach((p, idx) => {
      _vecA.set(p.x, p.y - 0.18, p.z);
      _quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.rot);
      _scale.set(p.s, p.s * (0.94 + p.tint * 0.28), p.s);
      _mat4.compose(_vecA, _quat, _scale);
      this.treeTrunkInstanced.setMatrixAt(idx, _mat4);
      this.treeInstanced.setMatrixAt(idx, _mat4);
      this.treeMidInstanced.setMatrixAt(idx, _mat4);
      this.treeTopInstanced.setMatrixAt(idx, _mat4);
      this.treeCrownInstanced.setMatrixAt(idx, _mat4);

      // Subtle vertical ambient occlusion gradient across interlocking pine boughs (paired with pineBranch albedo!)
      const b = 0.72 + p.tint * 0.3;
      _color.setRGB(b * 0.62, b * 0.68, b * 0.62, THREE.SRGBColorSpace);
      this.treeInstanced.setColorAt(idx, _color);
      _color.setRGB(b * 0.76, b * 0.82, b * 0.74, THREE.SRGBColorSpace);
      this.treeMidInstanced.setColorAt(idx, _color);
      _color.setRGB(b * 0.9, b * 0.96, b * 0.86, THREE.SRGBColorSpace);
      this.treeTopInstanced.setColorAt(idx, _color);
      _color.setRGB(b * 1.0, b * 1.05, b * 0.95, THREE.SRGBColorSpace);
      this.treeCrownInstanced.setColorAt(idx, _color);

      _vecA.set(p.x, p.y + 0.14, p.z);
      _quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.shadowSunAngle);
      _scale.set(p.s, 1, p.s * (0.95 + p.tint * 0.25));
      _mat4.compose(_vecA, _quat, _scale);
      this.treeShadowInstanced.setMatrixAt(idx, _mat4);
    });
    for (const tm of [
      this.treeTrunkInstanced,
      this.treeInstanced,
      this.treeMidInstanced,
      this.treeTopInstanced,
      this.treeCrownInstanced,
      this.treeShadowInstanced,
    ]) {
      tm.instanceMatrix.needsUpdate = true;
      if (tm.instanceColor) tm.instanceColor.needsUpdate = true;
      tm.computeBoundingSphere();
      this.scene.add(tm);
    }

    // Scattered mossy fallen pine logs around Haven Village clearing outskirts
    const logMat = new THREE.MeshStandardMaterial({
      map: this.textures.barkAlbedo,
      bumpMap: this.textures.barkBump,
      bumpScale: 0.18,
      color: 0x8f7a65,
      roughness: 0.96,
      metalness: 0.02,
      envMapIntensity: 0.2,
    });
    const logSpecs = [
      { x: -8.6, z: 12.2, ry: 0.48, len: 3.4 },
      { x: 9.2, z: 11.4, ry: -0.62, len: 2.8 },
      { x: -13.5, z: -10.2, ry: 1.15, len: 4.1 },
      { x: 11.5, z: -16.4, ry: -0.22, len: 3.6 },
    ];
    for (const ls of logSpecs) {
      const lGeo = new THREE.CylinderGeometry(0.22, 0.28, ls.len, 8);
      lGeo.rotateZ(Math.PI / 2);
      const lMesh = new THREE.Mesh(lGeo, logMat);
      lMesh.position.set(ls.x, getTerrainHeight(ls.x, ls.z) + 0.16, ls.z);
      lMesh.rotation.y = ls.ry;
      lMesh.castShadow = !this.isSoftwareGl;
      lMesh.receiveShadow = true;
      this.scene.add(lMesh);
    }

    // Instanced stratified basalt boulders with rockAlbedo + rockBump & grounded directional shadows
    const rockGeo = new THREE.DodecahedronGeometry(1.15, 2);
    const rockInstMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.rockAlbedo,
      bumpMap: this.textures.rockBump,
      bumpScale: 0.24,
      roughness: 0.94,
      metalness: 0.04,
      envMapIntensity: 0.24,
    });
    const rockCount = 120;
    this.rockInstanced = new THREE.InstancedMesh(rockGeo, rockInstMat, rockCount);
    this.rockInstanced.castShadow = !this.isSoftwareGl;
    this.rockInstanced.receiveShadow = true;

    const rockShadGeo = new THREE.PlaneGeometry(3.2, 4.6);
    rockShadGeo.rotateX(-Math.PI / 2);
    rockShadGeo.translate(0, 0, 1.35);
    const rockShadMat = new THREE.MeshBasicMaterial({
      map: this.textures.longShadow,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.rockShadowInstanced = new THREE.InstancedMesh(rockShadGeo, rockShadMat, rockCount);

    for (let i = 0; i < rockCount; i++) {
      const angle = rng() * Math.PI * 2;
      const rad = 25 + rng() * (WORLD_RADIUS - 30);
      const rx = Math.cos(angle) * rad;
      const rz = Math.sin(angle) * rad;
      const ry = getTerrainHeight(rx, rz);
      const s = 0.6 + rng() * 1.45;
      _vecA.set(rx, ry + s * 0.2, rz);
      _quat.setFromEuler(new THREE.Euler(rng(), rng() * 6, rng()));
      _scale.set(s * (0.9 + rng() * 0.4), s * (0.52 + rng() * 0.34), s * (0.9 + rng() * 0.4));
      _mat4.compose(_vecA, _quat, _scale);
      this.rockInstanced.setMatrixAt(i, _mat4);
      const g = 0.28 + rng() * 0.14;
      _color.setRGB(g, g * 0.96, g * 0.9, THREE.SRGBColorSpace);
      this.rockInstanced.setColorAt(i, _color);

      _vecA.set(rx, ry + 0.08, rz);
      _quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.shadowSunAngle);
      _scale.set(s, 1, s);
      _mat4.compose(_vecA, _quat, _scale);
      this.rockShadowInstanced.setMatrixAt(i, _mat4);
    }
    this.rockInstanced.instanceMatrix.needsUpdate = true;
    this.rockShadowInstanced.instanceMatrix.needsUpdate = true;
    if (this.rockInstanced.instanceColor) this.rockInstanced.instanceColor.needsUpdate = true;
    this.rockInstanced.computeBoundingSphere();
    this.rockShadowInstanced.computeBoundingSphere();
    this.scene.add(this.rockInstanced);
    this.scene.add(this.rockShadowInstanced);

    // Instanced small ground pebbles & cobbles along roads, banks & camp clearings
    const pebbleGeo = new THREE.DodecahedronGeometry(0.18, 1);
    const pebbleCount = 260;
    const pebbleMesh = new THREE.InstancedMesh(pebbleGeo, rockInstMat, pebbleCount);
    pebbleMesh.receiveShadow = true;
    for (let i = 0; i < pebbleCount; i++) {
      const px = (rng() - 0.5) * 116;
      const pz = (rng() - 0.5) * 116;
      const py = getTerrainHeight(px, pz);
      if (py < WATER_LEVEL - 0.1 || py > 13.5) {
        _scale.set(0, 0, 0);
        _vecA.set(0, -999, 0);
      } else {
        const ps = 0.28 + rng() * 0.48;
        _vecA.set(px, py + ps * 0.03, pz);
        _quat.setFromEuler(new THREE.Euler(rng(), rng() * 6, rng()));
        _scale.set(ps * (0.9 + rng() * 0.6), ps * (0.34 + rng() * 0.2), ps * (0.9 + rng() * 0.5));
      }
      _mat4.compose(_vecA, _quat, _scale);
      pebbleMesh.setMatrixAt(i, _mat4);
      const pv = 0.34 + rng() * 0.2;
      _color.setRGB(pv, pv * 0.96, pv * 0.9, THREE.SRGBColorSpace);
      pebbleMesh.setColorAt(i, _color);
    }
    pebbleMesh.instanceMatrix.needsUpdate = true;
    if (pebbleMesh.instanceColor) pebbleMesh.instanceColor.needsUpdate = true;
    pebbleMesh.computeBoundingSphere();
    this.scene.add(pebbleMesh);

    // Dense crossed alpha-cutout wild grass & fern clump cards with vertex wind sway!
    const grassGeo = new THREE.BufferGeometry();
    const gPos = new Float32Array([
      // Quad A
      -0.62, 0, 0,  0.62, 0, 0,  0.62, 0.92, 0,
      -0.62, 0, 0,  0.62, 0.92, 0,  -0.62, 0.92, 0,
      // Quad B (rotated 90°)
      0, 0, -0.62,  0, 0, 0.62,  0, 0.92, 0.62,
      0, 0, -0.62,  0, 0.92, 0.62,  0, 0.92, -0.62,
    ]);
    const gUv = new Float32Array([
      0, 0, 1, 0, 1, 1,  0, 0, 1, 1, 0, 1,
      0, 0, 1, 0, 1, 1,  0, 0, 1, 1, 0, 1,
    ]);
    grassGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
    grassGeo.setAttribute('uv', new THREE.BufferAttribute(gUv, 2));
    grassGeo.computeVertexNormals();
    const grassMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.grassTuft,
      alphaTest: 0.34,
      roughness: 0.96,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.16,
    });
    grassMat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = this.windTimeUniform;
      shader.vertexShader =
        'uniform float uWindTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          /* glsl */ `
          #include <begin_vertex>
          float tipFactor = max(position.y, 0.0);
          #ifdef USE_INSTANCING
            float swayPhase = instanceMatrix[3][0] * 0.35 + instanceMatrix[3][2] * 0.25;
          #else
            float swayPhase = 0.0;
          #endif
          transformed.x += sin(uWindTime * 1.85 + swayPhase) * 0.12 * tipFactor;
          transformed.z += cos(uWindTime * 1.35 + swayPhase * 1.2) * 0.07 * tipFactor;
          `
        );
    };
    const grassPositions: Array<{ x: number; y: number; z: number; s: number; rot: number; dry: number }> = [];
    for (let i = 0; i < 920; i++) {
      const gx = (rng() - 0.5) * 142;
      const gz = (rng() - 0.5) * 142;
      const gy = getTerrainHeight(gx, gz);
      if (gy < WATER_LEVEL + 0.52 || gy > 12.2) continue;
      if (Math.abs(gx) < 2.6 && gz > -46 && gz < 16) continue; // keep center dirt track worn bare
      if (Math.hypot(gx, gz - 3) < 2.4) continue; // keep stone campfire ring clear
      grassPositions.push({ x: gx, y: gy, z: gz, s: 0.7 + rng() * 0.85, rot: rng() * Math.PI * 2, dry: rng() });
    }
    this.grassInstanced = new THREE.InstancedMesh(grassGeo, grassMat, grassPositions.length);
    grassPositions.forEach((gp, idx) => {
      _vecA.set(gp.x, gp.y - 0.06, gp.z);
      _quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), gp.rot);
      _scale.set(gp.s, gp.s * (0.78 + gp.dry * 0.45), gp.s);
      _mat4.compose(_vecA, _quat, _scale);
      this.grassInstanced.setMatrixAt(idx, _mat4);
      const t = 0.75 + gp.dry * 0.3;
      _color.setRGB(t * (0.85 + gp.dry * 0.2), t * 0.94, t * 0.78, THREE.SRGBColorSpace);
      this.grassInstanced.setColorAt(idx, _color);
    });
    this.grassInstanced.instanceMatrix.needsUpdate = true;
    if (this.grassInstanced.instanceColor) this.grassInstanced.instanceColor.needsUpdate = true;
    this.grassInstanced.computeBoundingSphere();
    this.scene.add(this.grassInstanced);

    // Rain instanced mesh
    const dropGeo = new THREE.BoxGeometry(0.035, 0.85, 0.035);
    const dropMat = new THREE.MeshBasicMaterial({
      color: 0xaad0de,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.rainMesh = new THREE.InstancedMesh(dropGeo, dropMat, RAIN_COUNT);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;
    this.scene.add(this.rainMesh);
  }

  private syncStarfield(): void {
    const count = 420;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.46;
      const r = 210;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi) + 12;
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xeae6dc,
      size: 1.15,
      transparent: true,
      opacity: 0,
      fog: false,
    });
    this.starsPoints = new THREE.Points(geo, mat);
    this.scene.add(this.starsPoints);
  }

  private rebuildParticles(): void {
    const pGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, PARTICLE_POOL_SIZE);
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);
    this.particlePool = Array.from({ length: PARTICLE_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 1,
      scale: 0,
      color: 0xffffff,
    }));
  }

  private spawnBurst(x: number, y: number, z: number, count: number, color: number, speed = 5.5): void {
    let spawned = 0;
    for (let i = 0; i < this.particlePool.length && spawned < count; i++) {
      const p = this.particlePool[i];
      if (!p.active) {
        p.active = true;
        p.x = x;
        p.y = y;
        p.z = z;
        const a = Math.random() * Math.PI * 2;
        const sp = speed * (0.35 + Math.random() * 0.75);
        p.vx = Math.cos(a) * sp;
        p.vy = 1.6 + Math.random() * speed * 0.85;
        p.vz = Math.sin(a) * sp;
        p.life = 0;
        p.maxLife = 0.28 + Math.random() * 0.34;
        p.scale = 0.7 + Math.random() * 0.9;
        p.color = color;
        p.gravity = 14;
        spawned++;
      }
    }
  }

  private seedInitialCampfireSmoke(): void {
    // Dedicated soft radial smoke puff canvas texture (zero blocky cube artifacts!)
    const sc = document.createElement('canvas');
    sc.width = 64;
    sc.height = 64;
    const sctx = sc.getContext('2d')!;
    const grad = sctx.createRadialGradient(32, 32, 3, 32, 32, 30);
    grad.addColorStop(0, 'rgba(205,198,190,0.46)');
    grad.addColorStop(0.55, 'rgba(130,126,122,0.22)');
    grad.addColorStop(1, 'rgba(90,88,85,0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 64, 64);
    this.smokeTex = new THREE.CanvasTexture(sc);

    const smokeCount = 24;
    this.smokePositions = new Float32Array(smokeCount * 3);
    this.smokePhases = new Float32Array(smokeCount);
    for (let i = 0; i < smokeCount; i++) {
      this.smokePhases[i] = i / smokeCount;
      this.smokePositions[i * 3] = this.campfirePos.x;
      this.smokePositions[i * 3 + 1] = this.campfirePos.y + 1;
      this.smokePositions[i * 3 + 2] = this.campfirePos.z;
    }
    const smokeGeo = new THREE.BufferGeometry();
    smokeGeo.setAttribute('position', new THREE.BufferAttribute(this.smokePositions, 3));
    const smokeMat = new THREE.PointsMaterial({
      map: this.smokeTex,
      size: 2.35,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      color: 0xbab4ac,
    });
    this.smokePoints = new THREE.Points(smokeGeo, smokeMat);
    this.smokePoints.frustumCulled = false;
    this.scene.add(this.smokePoints);

    // Subtle rising warm embers
    const emberCount = 14;
    this.emberPositions = new Float32Array(emberCount * 3);
    this.emberPhases = new Float32Array(emberCount);
    for (let i = 0; i < emberCount; i++) {
      this.emberPhases[i] = i / emberCount;
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(this.emberPositions, 3));
    const emberMat = new THREE.PointsMaterial({
      map: this.smokeTex,
      size: 0.36,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: 0xffb347,
    });
    this.emberPoints = new THREE.Points(emberGeo, emberMat);
    this.emberPoints.frustumCulled = false;
    this.scene.add(this.emberPoints);
    this.updateHearthSmoke(0);
  }

  private updateHearthSmoke(dt: number): void {
    if (!this.smokePoints || !this.emberPoints) return;
    const smokeCount = this.smokePhases.length;
    for (let i = 0; i < smokeCount; i++) {
      this.smokePhases[i] = (this.smokePhases[i] + dt * 0.22) % 1;
      const t = this.smokePhases[i];
      const sway = Math.sin(t * 7.0 + i * 1.9 + this.simTime * 0.8) * (0.2 + t * 0.75);
      this.smokePositions[i * 3] = this.campfirePos.x - t * 2.1 + sway;
      this.smokePositions[i * 3 + 1] = this.campfirePos.y + 0.85 + t * 7.8;
      this.smokePositions[i * 3 + 2] = this.campfirePos.z + t * 1.2 + Math.cos(t * 5.0 + i) * 0.35;
    }
    this.smokePoints.geometry.attributes.position.needsUpdate = true;

    const emberCount = this.emberPhases.length;
    for (let i = 0; i < emberCount; i++) {
      this.emberPhases[i] = (this.emberPhases[i] + dt * 0.55) % 1;
      const t = this.emberPhases[i];
      this.emberPositions[i * 3] = this.campfirePos.x + Math.sin(t * 14 + i * 2.7) * (0.22 + t * 0.6) - t * 0.7;
      this.emberPositions[i * 3 + 1] = this.campfirePos.y + 0.75 + t * 3.8;
      this.emberPositions[i * 3 + 2] = this.campfirePos.z + Math.cos(t * 11 + i * 1.7) * (0.22 + t * 0.5);
    }
    this.emberPoints.geometry.attributes.position.needsUpdate = true;
  }

  private initPlayer(): void {
    this.playerRig = buildSurvivorRig(this.textures, 0x3f544f, 0xd9822b, false);
    this.scene.add(this.playerRig.group);
    this.syncPlayerTransform();
  }

  private resetWorldData(): void {
    this.vitals = this.makeInitialVitals();
    this.stats = this.makeInitialStats();
    this.inventory = [
      { itemId: 'wrench', qty: 1, durability: 100 },
      { itemId: 'rifle', qty: 1, durability: 140, ammoInMag: 6 },
      { itemId: 'bandage', qty: 3 },
      { itemId: 'water_flask', qty: 2 },
      { itemId: 'stew', qty: 2 },
      { itemId: 'berries', qty: 4 },
      { itemId: 'ammo_rifle', qty: 30 },
      { itemId: 'wood', qty: 8 },
      { itemId: 'scrap', qty: 6 },
      { itemId: 'cloth', qty: 4 },
      { itemId: 'scav_coat', qty: 1, durability: 100 },
    ];
    this.storage = [
      { itemId: 'wood', qty: 6 },
      { itemId: 'scrap', qty: 4 },
    ];
    this.equippedSlot = 0;
    this.armorItemId = 'scav_coat';
    this.playerX = 0;
    this.playerZ = 14;
    this.playerY = getTerrainHeight(0, 14);
    this.playerVy = 0;
    this.playerYaw = Math.PI;
    this.camYaw = 0;
    this.camPitch = 0.2;
    this.camCurrentPos.set(0, this.playerY + 4.8, 22.8);
    this.camCurrentLook.set(0, this.playerY + 2.0, -4);
    this.ending = null;
    this.buildModeActive = false;
    this.activePanel = 'none';
    this.activeDialogue = null;
    this.activeMarketId = null;
    this.timeOfDay = 8.4;
    this.dayCount = 1;
    this.weather = 'clear';
    this.weatherTimer = 110;
    this.events = [];
    this.pushEvent('Awoke in Haven Village. Speak with Warden Mara or explore north toward the Eclipse Relay Tower.', 'quest');

    this.factions = createInitialFactions();
    this.quests = createInitialQuests();
    this.markets = createInitialMarkets();

    // Clear old structures
    this.structureMeshes.forEach((m) => this.scene.remove(m));
    this.structureMeshes.clear();
    this.structures = [];

    this.spawnResourceNodes();
    this.spawnNpcs();
    this.syncPlayerTransform();
  }

  private spawnResourceNodes(): void {
    this.nodeMeshes.forEach((m) => this.scene.remove(m));
    this.nodeMeshes.clear();
    this.resourceNodes = [];

    const specs: Array<{ id: string; kind: ResourceNodeState['kind']; x: number; z: number; qty: number }> = [
      // Easy immediate pickups near Haven Village spawn
      { id: 'n_scrap_1', kind: 'scrap', x: 5.5, z: 10.5, qty: 3 },
      { id: 'n_berries_1', kind: 'berries', x: -5.5, z: 11.2, qty: 3 },
      { id: 'n_crate_1', kind: 'crate', x: 7.2, z: -2.0, qty: 2 },
      { id: 'n_ore_1', kind: 'ore', x: -16, z: 14, qty: 3 },
      { id: 'n_scrap_2', kind: 'scrap', x: 4, z: -18, qty: 3 },
      { id: 'n_berries_2', kind: 'berries', x: -24, z: 18, qty: 3 },
      { id: 'n_berries_3', kind: 'berries', x: -38, z: 22, qty: 3 },
      { id: 'n_ore_2', kind: 'ore', x: 72, z: 16, qty: 4 },
      { id: 'n_ore_3', kind: 'ore', x: -16, z: -84, qty: 4 },
      { id: 'n_scrap_3', kind: 'scrap', x: 46, z: -14, qty: 4 },
      { id: 'n_scrap_4', kind: 'scrap', x: 46, z: 42, qty: 4 },
      { id: 'n_crate_2', kind: 'crate', x: -52, z: -42, qty: 2 },
      { id: 'n_crate_3', kind: 'crate', x: 56, z: -20, qty: 2 },
      // Key quest relic at the base of the Eclipse Relay Tower
      { id: 'n_data_core', kind: 'relic', x: 0, z: -46, qty: 1 },
    ];

    for (const s of specs) {
      const y = getTerrainHeight(s.x, s.z);
      const node: ResourceNodeState = {
        id: s.id,
        kind: s.kind,
        x: s.x,
        y,
        z: s.z,
        remaining: s.qty,
        maxRemaining: s.qty,
        respawnTimer: 0,
      };
      this.resourceNodes.push(node);
      const mesh = buildResourceProp(s.kind, this.textures);
      mesh.position.set(s.x, y, s.z);
      this.scene.add(mesh);
      this.nodeMeshes.set(s.id, mesh);
    }
  }

  private spawnNpcs(): void {
    this.npcRigs.forEach((r) => this.scene.remove(r.group));
    this.npcRigs.clear();

    const makeNpc = (
      partial: Partial<NpcEntityState> &
        Pick<NpcEntityState, 'id' | 'name' | 'role' | 'faction' | 'x' | 'z' | 'personality'>
    ): NpcEntityState => {
      const arch = partial.archetype ? ENEMY_ARCHETYPES[partial.archetype] : undefined;
      const y = getTerrainHeight(partial.x, partial.z);
      const maxHp = arch ? arch.maxHp : 120;
      return {
        id: partial.id,
        name: partial.name,
        role: partial.role,
        faction: partial.faction,
        archetype: partial.archetype,
        personality: partial.personality,
        x: partial.x,
        y,
        z: partial.z,
        homeX: partial.x,
        homeZ: partial.z,
        rotY: partial.rotY ?? 0,
        hp: maxHp,
        maxHp,
        alive: true,
        routine: partial.role === 'trader' ? 'trade' : 'patrol',
        awareness: 0,
        stateTimer: 2 + Math.random() * 4,
        targetX: partial.x,
        targetZ: partial.z,
        attackCooldown: 0,
        windupTimer: 0,
        windupTotal: arch ? arch.windupDuration : 0.5,
        hasAttackToken: false,
        hitFlashTimer: 0,
        koTimer: 0,
        hungerNeed: 30,
        fatigueNeed: 20,
        memory: {
          helpedCount: 0,
          attackedCount: 0,
          tradedCount: 0,
          lastInteraction: 'No prior history',
          trust: partial.faction === 'haven' ? 25 : partial.faction === 'scav_pack' ? -55 : 0,
        },
        dialogueId: partial.dialogueId,
        traderId: partial.traderId,
        respawnTimer: 0,
        patrolRadius: partial.patrolRadius ?? 10,
      };
    };

    this.npcs = [
      // Friendly autonomous Haven Village residents
      makeNpc({
        id: 'npc_mara',
        name: 'Warden Mara',
        role: 'leader',
        faction: 'haven',
        personality: 'protective',
        x: -2.8,
        z: 5.5,
        rotY: 0.5,
        dialogueId: 'mara',
        patrolRadius: 3.5,
      }),
      makeNpc({
        id: 'npc_corin',
        name: 'Trader Corin',
        role: 'trader',
        faction: 'haven',
        personality: 'greedy',
        x: 3.6,
        z: 4.5,
        rotY: -0.6,
        dialogueId: 'corin',
        traderId: 'haven_market',
        patrolRadius: 1.5,
      }),
      makeNpc({
        id: 'npc_sable',
        name: 'Scout Sable',
        role: 'scout',
        faction: 'haven',
        personality: 'cautious',
        x: -10,
        z: -12,
        patrolRadius: 14,
      }),
      makeNpc({
        id: 'npc_jori',
        name: 'Forager Jori',
        role: 'settler',
        faction: 'haven',
        personality: 'stoic',
        x: -18,
        z: 14,
        patrolRadius: 12,
      }),
      // Iron Syndicate leader & quartermaster at Outpost Bastion
      makeNpc({
        id: 'npc_kaelen',
        name: 'Commander Kaelen',
        role: 'leader',
        faction: 'iron_syndicate',
        personality: 'stoic',
        x: -49,
        z: -46,
        dialogueId: 'kaelen',
        traderId: 'bastion_market',
        patrolRadius: 3.5,
      }),
      // 4 Distinct Hostile Archetypes patrolling territories & guarding the Relay Tower
      makeNpc({
        id: 'en_raider_1',
        name: 'Scav Marksman',
        role: 'enemy',
        faction: 'scav_pack',
        archetype: 'raider',
        personality: 'aggressive',
        x: 24,
        z: -12,
        patrolRadius: 11,
      }),
      makeNpc({
        id: 'en_raider_2',
        name: 'Scav Marksman',
        role: 'enemy',
        faction: 'scav_pack',
        archetype: 'raider',
        personality: 'aggressive',
        x: 48,
        z: -16,
        patrolRadius: 14,
      }),
      makeNpc({
        id: 'en_stalker_1',
        name: 'Ash Stalker',
        role: 'enemy',
        faction: 'scav_pack',
        archetype: 'stalker',
        personality: 'aggressive',
        x: -34,
        z: 22,
        patrolRadius: 13,
      }),
      makeNpc({
        id: 'en_stalker_2',
        name: 'Ash Stalker',
        role: 'enemy',
        faction: 'scav_pack',
        archetype: 'stalker',
        personality: 'aggressive',
        x: 68,
        z: 14,
        patrolRadius: 10,
      }),
      makeNpc({
        id: 'en_brute_1',
        name: 'Iron Brute',
        role: 'enemy',
        faction: 'scav_pack',
        archetype: 'brute',
        personality: 'aggressive',
        x: 42,
        z: 36,
        patrolRadius: 10,
      }),
      makeNpc({
        id: 'en_drone_1',
        name: 'Eclipse Sentinel',
        role: 'enemy',
        faction: 'remnant',
        archetype: 'drone',
        personality: 'stoic',
        x: -6,
        z: -39,
        patrolRadius: 10,
      }),
      makeNpc({
        id: 'en_drone_2',
        name: 'Eclipse Sentinel',
        role: 'enemy',
        faction: 'remnant',
        archetype: 'drone',
        personality: 'stoic',
        x: 8,
        z: -50,
        patrolRadius: 11,
      }),
    ];

    for (const n of this.npcs) {
      let rig: CharacterRig;
      if (n.archetype === 'drone') {
        rig = buildSentinelDrone(this.textures);
      } else {
        const [pri, acc] = getFactionColors(n.faction, n.role, n.archetype);
        rig = buildSurvivorRig(this.textures, pri, acc, n.role === 'enemy', n.archetype);
      }
      rig.group.position.set(n.x, n.y, n.z);
      rig.group.rotation.y = n.rotY;
      this.scene.add(rig.group);
      this.npcRigs.set(n.id, rig);
    }
  }

  private pushEvent(text: string, kind: WorldEventLog['kind'] = 'info'): void {
    this.events.unshift({
      id: this.nextEventId++,
      text,
      kind,
      time: this.simTime,
    });
    if (this.events.length > 6) this.events.length = 6;
  }

  private syncPlayerTransform(): void {
    this.playerRig.group.position.set(this.playerX, this.playerY, this.playerZ);
    this.playerRig.group.rotation.y = this.playerYaw;
    // Keep adult human proportions un-squashed; crouching lowers hips & bends knees in updatePlayer
    const sx = THREE.MathUtils.clamp(this.squashX, 0.95, 1.05);
    const sy = THREE.MathUtils.clamp(this.squashY, 0.94, 1.06);
    this.playerRig.group.scale.set(sx, sy, sx);
  }

  // ===== Public Control API called by React UI =====

  startNewOrResume(fresh = false): void {
    this.audio.unlock();
    if (fresh) {
      this.resetWorldData();
    }
    this.mode = 'playing';
    this.activePanel = 'none';
    document.body.dataset.state = 'playing';
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.clearInputs();
    this.emitSnapshot(true);
  }

  togglePause(): void {
    if (this.mode === 'title' || this.mode === 'gameover') return;
    if (this.activePanel !== 'none') {
      this.closePanel();
      return;
    }
    if (this.buildModeActive) {
      this.buildModeActive = false;
      this.updateGhostVisibility();
      this.emitSnapshot(true);
      return;
    }
    this.mode = this.mode === 'paused' ? 'playing' : 'paused';
    document.body.dataset.state = this.mode;
    this.clearInputs();
    this.emitSnapshot(true);
  }

  returnToTitle(): void {
    this.mode = 'title';
    this.activePanel = 'none';
    this.buildModeActive = false;
    this.updateGhostVisibility();
    document.body.dataset.state = 'title';
    this.clearInputs();
    this.emitSnapshot(true);
  }

  openPanel(panel: ActivePanel): void {
    if (this.mode === 'gameover') return;
    this.activePanel = this.activePanel === panel ? 'none' : panel;
    if (this.activePanel !== 'none') {
      this.clearInputs();
    }
    this.emitSnapshot(true);
  }

  closePanel(): void {
    this.activePanel = 'none';
    this.activeDialogue = null;
    this.activeMarketId = null;
    this.clearInputs();
    this.emitSnapshot(true);
  }

  selectHotbarSlot(index: number): void {
    if (index < 0 || index >= HOTBAR_CAPACITY) return;
    this.equippedSlot = index;
    this.reloadTimer = 0;
    const item = this.inventory[index];
    if (item) {
      const def = ITEMS[item.itemId];
      if (def?.category === 'consumable') {
        this.useInventoryItem(item.itemId);
        return;
      }
    }
    this.emitSnapshot(true);
  }

  useInventoryItem(itemId: string): void {
    const def = ITEMS[itemId];
    if (!def) return;
    if (def.category === 'armor') {
      this.armorItemId = itemId;
      this.pushEvent(`Equipped ${def.name} (Armor ${def.armor ?? 0}, Warmth +${def.warmth ?? 0}°C).`, 'info');
      this.emitSnapshot(true);
      return;
    }
    if (def.category !== 'consumable') return;
    if (countItem(this.inventory, itemId) <= 0) return;

    this.inventory = removeItemFromInventory(this.inventory, itemId, 1);
    if (def.healthRestore) this.vitals.health = Math.min(this.vitals.maxHealth, this.vitals.health + def.healthRestore);
    if (def.hungerRestore) this.vitals.hunger = Math.min(100, this.vitals.hunger + def.hungerRestore);
    if (def.thirstRestore) this.vitals.thirst = Math.min(100, this.vitals.thirst + def.thirstRestore);
    if (def.staminaRestore) this.vitals.stamina = Math.min(this.vitals.maxStamina, this.vitals.stamina + def.staminaRestore);
    if (def.warmth) this.vitals.temperature = Math.min(39.0, this.vitals.temperature + def.warmth * 0.45);
    if (def.cureBleed) {
      this.vitals.bleeding = false;
      this.vitals.injured = false;
    }
    this.audio.playGather();
    this.pushEvent(`Used ${def.name}.`, 'info');
    this.emitSnapshot(true);
  }

  transferStorage(itemId: string, dir: 'to_storage' | 'to_inv'): void {
    if (dir === 'to_storage') {
      if (countItem(this.inventory, itemId) <= 0) return;
      this.inventory = removeItemFromInventory(this.inventory, itemId, 1);
      this.storage = addItemToInventory(this.storage, itemId, 1);
    } else {
      if (countItem(this.storage, itemId) <= 0) return;
      this.storage = removeItemFromInventory(this.storage, itemId, 1);
      this.inventory = addItemToInventory(this.inventory, itemId, 1);
    }
    this.emitSnapshot(true);
  }

  craftItem(recipeId: string): void {
    const res = craftRecipe(recipeId, this.inventory, this.isNearWorkbench());
    if (!res.ok) {
      this.pushEvent(res.reason, 'warn');
      this.emitSnapshot(true);
      return;
    }
    this.inventory = res.inventory;
    this.stats.crafted++;
    this.gainXp(20);
    this.audio.playCraftOrBuild();
    this.pushEvent(res.reason, 'loot');
    const qr = advanceQuestProgress(this.quests, 'craft');
    this.applyQuestResult(qr);
    this.emitSnapshot(true);
  }

  toggleBuildMode(type?: StructureType): void {
    if (type) {
      this.buildType = type;
      this.buildModeActive = true;
      this.activePanel = 'none';
    } else {
      this.buildModeActive = !this.buildModeActive;
    }
    this.updateGhostVisibility();
    this.emitSnapshot(true);
  }

  placeCurrentStructure(): void {
    if (!this.buildModeActive) return;
    const check = validateStructurePlacement(
      this.buildType,
      this.buildTargetPos.x,
      this.buildTargetPos.z,
      this.inventory,
      this.structures
    );
    if (!check.valid) {
      this.pushEvent(check.reason, 'warn');
      this.emitSnapshot(true);
      return;
    }
    const bp = STRUCTURE_BLUEPRINTS[this.buildType];
    for (const c of bp.costs) {
      this.inventory = removeItemFromInventory(this.inventory, c.itemId, c.qty);
    }
    const y = getTerrainHeight(this.buildTargetPos.x, this.buildTargetPos.z);
    const st: BuiltStructure = {
      id: `st_${Date.now()}_${Math.floor(Math.random() * 999)}`,
      type: this.buildType,
      x: this.buildTargetPos.x,
      y,
      z: this.buildTargetPos.z,
      rotY: this.playerYaw,
      hp: bp.maxHp,
      maxHp: bp.maxHp,
      placedAtTime: this.simTime,
      lastHarvestTime: this.simTime,
    };
    this.structures.push(st);
    const mesh = buildStructureMesh(st.type, this.textures);
    mesh.position.set(st.x, st.y, st.z);
    mesh.rotation.y = st.rotY;
    this.scene.add(mesh);
    this.structureMeshes.set(st.id, mesh);

    this.stats.built++;
    this.gainXp(30);
    this.audio.playCraftOrBuild();
    this.spawnBurst(st.x, st.y + 1.2, st.z, 12, 0xd9822b, 4.5);
    this.pushEvent(`Constructed ${bp.name}.`, 'loot');
    const qr = advanceQuestProgress(this.quests, 'build');
    this.applyQuestResult(qr);
    this.buildModeActive = false;
    this.updateGhostVisibility();
    this.emitSnapshot(true);
  }

  selectDialogueChoice(choiceIndex: number): void {
    if (!this.activeDialogue) return;
    const tree = DIALOGUE_TREES[this.activeDialogue.treeId];
    const node = tree?.nodes[this.activeDialogue.nodeId];
    const choice = node?.choices[choiceIndex];
    if (!choice) return;

    const npc = this.npcs.find((n) => n.id === this.activeDialogue?.npcId);
    if (choice.action) {
      const a = choice.action;
      if (a.type === 'accept_quest' && a.questId) {
        this.quests = this.quests.map((q) => (q.id === a.questId ? { ...q, status: 'active' } : q));
        this.pushEvent('Accepted new mission.', 'quest');
      } else if (a.type === 'advance_quest' && a.questId) {
        const qr = advanceQuestProgress(this.quests, 'talk', npc?.id);
        this.applyQuestResult(qr);
      } else if (a.type === 'rep' && a.faction && a.amount) {
        this.adjustFactionRep(a.faction, a.amount);
        if (npc) npc.memory = createMemoryImpact(npc, 'help');
      } else if (a.type === 'heal' && a.amount) {
        this.vitals.health = Math.min(this.vitals.maxHealth, this.vitals.health + a.amount);
        this.vitals.bleeding = false;
        this.audio.playGather();
        this.pushEvent('Wounds patched.', 'info');
      } else if (a.type === 'trade' && npc?.traderId) {
        this.activeMarketId = npc.traderId;
        this.activePanel = 'trade';
        this.activeDialogue = null;
        this.emitSnapshot(true);
        return;
      } else if (a.type === 'trigger_ending' && a.endingId) {
        this.triggerEnding(a.endingId);
        return;
      }
    }

    if (choice.nextNodeId && tree.nodes[choice.nextNodeId]) {
      this.activeDialogue = { ...this.activeDialogue, nodeId: choice.nextNodeId };
    } else {
      this.closePanel();
      return;
    }
    this.emitSnapshot(true);
  }

  executeTrade(itemId: string, qty: number, mode: 'buy' | 'sell'): void {
    if (!this.activeMarketId) return;
    const market = this.markets.find((m) => m.id === this.activeMarketId);
    if (!market) return;
    const faction = this.factions.find((f) => f.id === market.faction);
    const rep = faction?.reputation ?? 0;

    if (mode === 'sell' && countItem(this.inventory, itemId) < qty) {
      this.pushEvent('Not enough items to sell.', 'warn');
      this.emitSnapshot(true);
      return;
    }

    const res = evaluateTrade(market, itemId, qty, mode, this.stats.scrapCoins, rep, this.stats.barterSkill);
    if (!res.ok) {
      this.pushEvent(res.reason ?? 'Trade failed.', 'warn');
      this.emitSnapshot(true);
      return;
    }

    if (mode === 'buy') {
      this.stats.scrapCoins -= res.totalCost;
      market.coins += res.totalCost;
      market.stock[itemId] = Math.max(0, (market.stock[itemId] ?? 0) - qty);
      market.demand[itemId] = Math.min(2.0, (market.demand[itemId] ?? 1.0) + 0.05 * qty);
      this.inventory = addItemToInventory(this.inventory, itemId, qty);
      this.pushEvent(`Bought ${qty}x ${ITEMS[itemId]?.name ?? itemId} for ${res.totalCost}c.`, 'loot');
    } else {
      this.stats.scrapCoins += res.totalCost;
      market.coins -= res.totalCost;
      market.stock[itemId] = (market.stock[itemId] ?? 0) + qty;
      market.demand[itemId] = Math.max(0.55, (market.demand[itemId] ?? 1.0) - 0.04 * qty);
      this.inventory = removeItemFromInventory(this.inventory, itemId, qty);
      this.pushEvent(`Sold ${qty}x ${ITEMS[itemId]?.name ?? itemId} for ${res.totalCost}c.`, 'loot');
    }
    this.audio.playGather();
    this.adjustFactionRep(market.faction, 2);
    this.emitSnapshot(true);
  }

  saveToSlot(slotId: string, label?: string): boolean {
    const payload: Omit<SavePayload, 'checksum' | 'version'> = {
      meta: {
        slotId,
        label: label ?? (slotId === 'autosave' ? 'Autosave' : `Manual Save`),
        timestamp: Date.now(),
        day: this.dayCount,
        biome: getBiomeAt(this.playerX, this.playerZ),
        level: this.stats.level,
        health: Math.round(this.vitals.health),
      },
      player: {
        x: this.playerX,
        y: this.playerY,
        z: this.playerZ,
        yaw: this.playerYaw,
        pitch: this.camPitch,
        vitals: { ...this.vitals },
        stats: { ...this.stats },
        equippedSlot: this.equippedSlot,
        armorItemId: this.armorItemId,
        inventory: this.inventory.map((i) => ({ ...i })),
        storage: this.storage.map((i) => ({ ...i })),
      },
      world: {
        timeOfDay: this.timeOfDay,
        dayCount: this.dayCount,
        weather: this.weather,
        weatherTimer: this.weatherTimer,
        structures: this.structures.map((s) => ({ ...s })),
        depletedNodes: this.resourceNodes
          .filter((n) => n.remaining < n.maxRemaining)
          .map((n) => ({ id: n.id, remaining: n.remaining, respawnTimer: n.respawnTimer })),
      },
      factions: this.factions.map((f) => ({ ...f })),
      quests: this.quests.map((q) => ({ ...q, objectives: q.objectives.map((o) => ({ ...o })) })),
      markets: this.markets.map((m) => ({
        ...m,
        stock: { ...m.stock },
        demand: { ...m.demand },
        priceHistory: { ...m.priceHistory },
      })),
      npcs: this.npcs.map((n) => ({
        id: n.id,
        x: n.x,
        z: n.z,
        hp: n.hp,
        alive: n.alive,
        memory: { ...n.memory },
      })),
      ending: this.ending,
    };
    const ok = writeSaveSlot(slotId, payload);
    if (ok && slotId !== 'autosave') {
      this.pushEvent(`Saved progress to ${slotId.replace('_', ' ')}.`, 'info');
      this.emitSnapshot(true);
    }
    return ok;
  }

  loadFromSlot(slotId: string): boolean {
    const data = readSaveSlot(slotId);
    if (!data) return false;

    this.playerX = data.player.x;
    this.playerY = data.player.y;
    this.playerZ = data.player.z;
    this.playerYaw = data.player.yaw;
    this.camYaw = data.player.yaw;
    this.camPitch = data.player.pitch;
    this.vitals = { ...data.player.vitals };
    this.stats = { ...data.player.stats };
    this.equippedSlot = data.player.equippedSlot;
    this.armorItemId = data.player.armorItemId;
    this.inventory = data.player.inventory.map((i) => ({ ...i }));
    this.storage = data.player.storage.map((i) => ({ ...i }));
    this.timeOfDay = data.world.timeOfDay;
    this.dayCount = data.world.dayCount;
    this.weather = data.world.weather;
    this.weatherTimer = data.world.weatherTimer;
    this.factions = data.factions;
    this.quests = data.quests;
    this.markets = data.markets;
    this.ending = data.ending ?? null;

    // Rebuild built structures
    this.structureMeshes.forEach((m) => this.scene.remove(m));
    this.structureMeshes.clear();
    this.structures = data.world.structures;
    for (const st of this.structures) {
      const mesh = buildStructureMesh(st.type, this.textures);
      mesh.position.set(st.x, st.y, st.z);
      mesh.rotation.y = st.rotY;
      this.scene.add(mesh);
      this.structureMeshes.set(st.id, mesh);
    }

    // Restore nodes
    for (const dep of data.world.depletedNodes) {
      const node = this.resourceNodes.find((n) => n.id === dep.id);
      if (node) {
        node.remaining = dep.remaining;
        node.respawnTimer = dep.respawnTimer;
        const m = this.nodeMeshes.get(node.id);
        if (m) m.visible = node.remaining > 0;
      }
    }

    // Restore NPC states
    for (const savedNpc of data.npcs) {
      const n = this.npcs.find((x) => x.id === savedNpc.id);
      if (n) {
        n.x = savedNpc.x;
        n.z = savedNpc.z;
        n.y = getTerrainHeight(n.x, n.z);
        n.hp = savedNpc.hp;
        n.alive = savedNpc.alive;
        n.memory = savedNpc.memory;
        const rig = this.npcRigs.get(n.id);
        if (rig) {
          rig.group.visible = n.alive;
          rig.group.position.set(n.x, n.y, n.z);
        }
      }
    }

    this.mode = 'playing';
    this.activePanel = 'none';
    document.body.dataset.state = 'playing';
    this.syncPlayerTransform();
    this.pushEvent(
      data.meta.recoveredFromBackup
        ? 'Recovered save from verified backup.'
        : `Loaded ${data.meta.label}.`,
      'info'
    );
    this.emitSnapshot(true);
    return true;
  }

  hasAnySave(): boolean {
    return listSaveSlotMetas().some((m) => m !== null);
  }

  updateSettings(partial: Partial<GameSettings>): void {
    this.settings = { ...this.settings, ...partial };
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      // ignore
    }
    this.audio.setSettings(this.settings.muted, this.settings.volume);
    if (!this.isSoftwareGl) {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.getPixelRatioCap()));
      const enableShadows = this.settings.graphicsPreset !== 'low';
      this.renderer.shadowMap.enabled = enableShadows;
      this.sunLight.castShadow = enableShadows;
      const maxTex = this.renderer.capabilities.maxTextureSize || 2048;
      const shadowRes =
        this.settings.graphicsPreset === 'ultra'
          ? Math.min(4096, maxTex)
          : this.settings.graphicsPreset === 'high'
            ? 2048
            : 1024;
      if (this.sunLight.shadow.mapSize.x !== shadowRes) {
        this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
        this.sunLight.shadow.map?.dispose();
        this.sunLight.shadow.map = null;
      }
      const d = this.settings.graphicsPreset === 'ultra' ? 42 : 48;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.camera.updateProjectionMatrix();
      this.renderer.toneMappingExposure = this.settings.graphicsPreset === 'ultra' ? 1.04 : 1.0;
      this.rebuildPostProcessing();
    }
    this.emitSnapshot(true);
  }

  private rebuildPostProcessing(): void {
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    if (
      this.isSoftwareGl ||
      (this.settings.graphicsPreset !== 'high' && this.settings.graphicsPreset !== 'ultra')
    ) {
      return;
    }
    const size = new THREE.Vector2();
    this.renderer.getSize(size);
    const w = Math.max(200, Math.floor(size.x));
    const h = Math.max(200, Math.floor(size.y));
    const composer = new EffectComposer(this.renderer);
    composer.addPass(new RenderPass(this.scene, this.camera));
    const isUltra = this.settings.graphicsPreset === 'ultra';
    composer.addPass(
      new UnrealBloomPass(
        new THREE.Vector2(w, h),
        isUltra ? 0.24 : 0.2,
        isUltra ? 0.45 : 0.4,
        isUltra ? 0.88 : 0.92
      )
    );
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  triggerAction(action: 'attack' | 'interact' | 'jump' | 'crouch' | 'reload' | 'sprint'): void {
    this.audio.unlock();
    if (this.mode !== 'playing' || this.activePanel !== 'none') return;
    if (action === 'attack') {
      if (this.buildModeActive) this.placeCurrentStructure();
      else this.performAttack();
    } else if (action === 'interact') {
      this.performInteract();
    } else if (action === 'jump') {
      this.jumpBufferTimer = 0.14;
    } else if (action === 'crouch') {
      this.crouching = !this.crouching;
      this.emitSnapshot(true);
    } else if (action === 'reload') {
      this.startReload();
    } else if (action === 'sprint') {
      this.sprinting = !this.sprinting;
    }
  }

  setTouchMove(x: number, y: number): void {
    this.touchMoveX = Math.max(-1, Math.min(1, x));
    this.touchMoveY = Math.max(-1, Math.min(1, y));
  }

  triggerEnding(endingId: EndingId): void {
    const def = ENDINGS[endingId] ?? ENDINGS.dawn_signal;
    this.ending = {
      id: endingId,
      title: def.title,
      subtitle: def.subtitle,
      outcome: def.outcome,
    };
    this.mode = 'gameover';
    this.activePanel = 'none';
    document.body.dataset.state = 'gameover';
    this.clearInputs();
    this.emitSnapshot(true);
  }

  // ===== Input Handling =====

  private clearInputs(): void {
    this.keys.clear();
    this.pointerDown = false;
    this.rightMouseDown = false;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    if (this.mode === 'title') {
      if (code === 'Enter' || code === 'Space') {
        e.preventDefault();
        this.startNewOrResume(false);
      }
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      e.preventDefault();
      this.togglePause();
      return;
    }

    if (code === 'KeyM' && !e.repeat) {
      e.preventDefault();
      this.openPanel('map');
      return;
    }

    if (this.mode !== 'playing') return;

    if (!e.repeat) {
      if (code === 'KeyI' || code === 'Tab') {
        e.preventDefault();
        this.openPanel('inventory');
        return;
      }
      if (code === 'KeyJ') {
        this.openPanel('quests');
        return;
      }
      if (code === 'KeyB') {
        this.openPanel('build');
        return;
      }
      if (code === 'KeyK') {
        this.openPanel('stats');
        return;
      }
      if (code === 'KeyE') {
        if (this.activePanel === 'none') this.performInteract();
        return;
      }
      if (code === 'KeyR') {
        if (this.activePanel === 'none') this.startReload();
        return;
      }
      if (code === 'KeyC') {
        if (this.activePanel === 'none') {
          this.crouching = !this.crouching;
          this.emitSnapshot(true);
        }
        return;
      }
      if (code === 'Space' && this.activePanel === 'none') {
        e.preventDefault();
        this.jumpBufferTimer = 0.14;
      }
      if (code.startsWith('Digit') && this.activePanel === 'none') {
        const idx = Number(code.replace('Digit', '')) - 1;
        if (idx >= 0 && idx < HOTBAR_CAPACITY) this.selectHotbarSlot(idx);
      }
    }

    this.keys.add(code);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private handleMouseDown(e: MouseEvent): void {
    this.audio.unlock();
    if (this.mode !== 'playing' || this.activePanel !== 'none') return;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    if (e.button === 2) {
      this.rightMouseDown = true;
      return;
    }
    this.pointerDown = true;
    if (this.buildModeActive) {
      this.placeCurrentStructure();
    } else {
      this.performAttack();
    }
  }

  private handleMouseMove(e: MouseEvent): void {
    if (this.mode !== 'playing' || this.activePanel !== 'none') return;
    if (!this.rightMouseDown && !document.pointerLockElement && !this.isTouchDragging) return;
    const dx = document.pointerLockElement ? e.movementX : e.clientX - this.lastPointerX;
    const dy = document.pointerLockElement ? e.movementY : e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    const sens = 0.0045 * this.settings.mouseSensitivity;
    this.camYaw -= dx * sens;
    const yDir = this.settings.invertY ? -1 : 1;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * sens * yDir, 0.08, 0.92);
  }

  private handleWheel(e: WheelEvent): void {
    if (this.mode !== 'playing' || this.activePanel !== 'none') return;
    if (e.deltaY > 0) this.equippedSlot = (this.equippedSlot + 1) % HOTBAR_CAPACITY;
    else this.equippedSlot = (this.equippedSlot + HOTBAR_CAPACITY - 1) % HOTBAR_CAPACITY;
    this.emitSnapshot(true);
  }

  // ===== Gameplay Actions =====

  private isNearWorkbench(): boolean {
    if (Math.hypot(this.playerX - -6.5, this.playerZ - -1.5) < 5.5) return true;
    return this.structures.some(
      (s) => s.type === 'workbench' && Math.hypot(this.playerX - s.x, this.playerZ - s.z) < 5.2
    );
  }

  private isNearStorage(): boolean {
    return this.structures.some(
      (s) => s.type === 'storage' && Math.hypot(this.playerX - s.x, this.playerZ - s.z) < 4.5
    );
  }

  private isInShelter(): boolean {
    if (Math.hypot(this.playerX - -10.5, this.playerZ - 6) < 4.2) return true;
    if (Math.hypot(this.playerX - 10.5, this.playerZ - 6) < 4.2) return true;
    return this.structures.some(
      (s) => s.type === 'shelter' && Math.hypot(this.playerX - s.x, this.playerZ - s.z) < 4.0
    );
  }

  private gainXp(amount: number): void {
    this.stats.xp += amount;
    while (this.stats.xp >= this.stats.nextLevelXp) {
      this.stats.xp -= this.stats.nextLevelXp;
      this.stats.level++;
      this.stats.nextLevelXp = Math.round(this.stats.nextLevelXp * 1.4);
      this.stats.combatSkill++;
      this.stats.survivalSkill++;
      this.vitals.maxHealth += 8;
      this.vitals.health = this.vitals.maxHealth;
      this.pushEvent(`Level ${this.stats.level} reached. Max HP increased.`, 'quest');
    }
  }

  private adjustFactionRep(factionId: FactionState['id'], delta: number): void {
    const f = this.factions.find((x) => x.id === factionId);
    if (!f) return;
    f.reputation = Math.max(-100, Math.min(100, f.reputation + delta));
    f.hostile = f.reputation < -35;
  }

  private applyQuestResult(res: { quests: QuestDef[]; completedIds: string[] }): void {
    this.quests = res.quests;
    for (const qid of res.completedIds) {
      const q = this.quests.find((x) => x.id === qid);
      if (!q) continue;
      this.gainXp(q.rewards.xp);
      this.stats.scrapCoins += q.rewards.coins;
      for (const it of q.rewards.items) {
        this.inventory = addItemToInventory(this.inventory, it.itemId, it.qty);
      }
      for (const [fid, val] of Object.entries(q.rewards.rep)) {
        if (val) this.adjustFactionRep(fid as FactionState['id'], val);
      }
      this.audio.playCraftOrBuild();
      this.pushEvent(`Completed: ${q.title} (+${q.rewards.coins}c)`, 'quest');
    }
  }

  private startReload(): void {
    const slot = this.inventory[this.equippedSlot];
    if (!slot) return;
    const def = ITEMS[slot.itemId];
    if (!def || def.category !== 'weapon_ranged' || !def.ammoType || !def.magSize) return;
    if (this.reloadTimer > 0) return;
    const inMag = slot.ammoInMag ?? 0;
    if (inMag >= def.magSize) return;
    if (countItem(this.inventory, def.ammoType) <= 0) {
      this.pushEvent('Out of 7.62mm ammunition.', 'warn');
      this.emitSnapshot(true);
      return;
    }
    this.reloadTotal = def.reloadTime ?? 1.4;
    this.reloadTimer = this.reloadTotal;
    this.audio.playReload();
    this.emitSnapshot(true);
  }

  private finishReload(): void {
    const slot = this.inventory[this.equippedSlot];
    if (!slot) return;
    const def = ITEMS[slot.itemId];
    if (!def || !def.ammoType || !def.magSize) return;
    const need = def.magSize - (slot.ammoInMag ?? 0);
    const avail = countItem(this.inventory, def.ammoType);
    const take = Math.min(need, avail);
    if (take > 0) {
      this.inventory = removeItemFromInventory(this.inventory, def.ammoType, take);
      slot.ammoInMag = (slot.ammoInMag ?? 0) + take;
    }
    this.emitSnapshot(true);
  }

  private performAttack(): void {
    if (this.attackCooldown > 0 || this.reloadTimer > 0) return;
    const slot = this.inventory[this.equippedSlot];
    const def = slot ? ITEMS[slot.itemId] : ITEMS.wrench;
    const isRanged = def?.category === 'weapon_ranged';
    const range = def?.range ?? 3.1;
    this.attackCooldown = def?.attackCooldown ?? 0.55;
    this.swingAnimTimer = 0.24;

    if (isRanged && slot && def) {
      if ((slot.ammoInMag ?? 0) <= 0) {
        this.startReload();
        return;
      }
      slot.ammoInMag = Math.max(0, (slot.ammoInMag ?? 1) - 1);
      if (slot.durability !== undefined) slot.durability = Math.max(0, slot.durability - 1);
      this.audio.playGunshot(def.id === 'pulse_rifle');
      this.camPitch = Math.min(0.95, this.camPitch + (def.recoil ?? 0.025));
      this.trauma = Math.min(1, this.trauma + 0.16);
    } else {
      this.audio.playMeleeSwing();
      if (slot && slot.durability !== undefined) {
        slot.durability = Math.max(0, slot.durability - 1);
      }
    }

    // Face camera forward direction when attacking
    this.playerYaw = this.camYaw + Math.PI;
    const dirX = Math.sin(this.playerYaw);
    const dirZ = Math.cos(this.playerYaw);

    // Hit detection against enemies inside forward cone / range
    let hitNpc: NpcEntityState | null = null;
    let bestScore = Infinity;
    for (const n of this.npcs) {
      if (!n.alive || n.role === 'trader' || n.role === 'leader') continue;
      const dx = n.x - this.playerX;
      const dz = n.z - this.playerZ;
      const dist = Math.hypot(dx, dz);
      if (dist > range || dist < 0.01) continue;
      const dot = (dx / dist) * dirX + (dz / dist) * dirZ;
      if (dot < (isRanged ? 0.86 : 0.42)) continue;
      const score = dist * (2 - dot);
      if (score < bestScore) {
        bestScore = score;
        hitNpc = n;
      }
    }

    if (isRanged) {
      this.spawnTracer(
        this.playerX,
        this.playerY + 1.35,
        this.playerZ,
        hitNpc ? hitNpc.x : this.playerX + dirX * Math.min(range, 36),
        hitNpc ? hitNpc.y + 1.25 : this.playerY + 1.35,
        hitNpc ? hitNpc.z : this.playerZ + dirZ * Math.min(range, 36)
      );
    }

    if (hitNpc) {
      const arch = hitNpc.archetype ? ENEMY_ARCHETYPES[hitNpc.archetype] : undefined;
      const isStealth = this.crouching && hitNpc.awareness < 45;
      const calc = calculateCombatDamage({
        baseDamage: def?.damage ?? 16,
        targetArmor: arch?.armor ?? 8,
        isStealth,
        weaponDurability: slot?.durability,
        combatSkill: this.stats.combatSkill,
      });
      hitNpc.hp = Math.max(0, hitNpc.hp - calc.damage);
      hitNpc.hitFlashTimer = 0.08;
      hitNpc.awareness = 100;
      hitNpc.memory = createMemoryImpact(hitNpc, 'attack');
      this.hitMarkerTimer = 0.16;
      this.hitstopTimer = isStealth || hitNpc.hp <= 0 ? 0.055 : 0.032;
      this.trauma = Math.min(1, this.trauma + (hitNpc.hp <= 0 ? 0.36 : 0.18));
      this.audio.playImpact(hitNpc.hp <= 0 || isStealth);
      this.spawnBurst(hitNpc.x, hitNpc.y + 1.2, hitNpc.z, hitNpc.hp <= 0 ? 20 : 9, 0xd94c38, 6.0);

      // Directional knockback impulse
      const kx = (hitNpc.x - this.playerX) / (Math.hypot(hitNpc.x - this.playerX, hitNpc.z - this.playerZ) || 1);
      const kz = (hitNpc.z - this.playerZ) / (Math.hypot(hitNpc.x - this.playerX, hitNpc.z - this.playerZ) || 1);
      hitNpc.x += kx * 0.65;
      hitNpc.z += kz * 0.65;

      if (hitNpc.hp <= 0) {
        hitNpc.alive = false;
        hitNpc.koTimer = 0.45;
        hitNpc.respawnTimer = 95;
        this.stats.kills++;
        this.stats.scrapCoins += 18;
        this.inventory = addItemToInventory(this.inventory, 'scrap', 2);
        this.inventory = addItemToInventory(this.inventory, 'raw_ration', 1);
        this.gainXp(45);
        this.pushEvent(`Defeated ${hitNpc.name}${isStealth ? ' (Stealth)' : ''} · +18c`, 'combat');
        const qr = advanceQuestProgress(this.quests, 'kill');
        this.applyQuestResult(qr);
      } else if (isStealth) {
        this.pushEvent(`Stealth strike: ${calc.damage} dmg`, 'combat');
      }
      this.emitSnapshot(true);
    }
  }

  private spawnTracer(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.2) return;
    const geo = new THREE.BoxGeometry(0.06, 0.06, len);
    const mat = new THREE.MeshBasicMaterial({ color: 0xf7be63, transparent: true, opacity: 0.9 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    mesh.lookAt(x2, y2, z2);
    this.scene.add(mesh);
    this.tracers.push({ mesh, life: 0.09 });
  }

  private performInteract(): void {
    if (!this.interactPrompt) return;
    const p = this.interactPrompt;

    if (p.kind === 'npc') {
      const npc = this.npcs.find((n) => n.id === p.targetId);
      if (!npc) return;
      if (npc.dialogueId && DIALOGUE_TREES[npc.dialogueId]) {
        this.activeDialogue = {
          npcId: npc.id,
          npcName: npc.name,
          treeId: npc.dialogueId,
          nodeId: DIALOGUE_TREES[npc.dialogueId].startNodeId,
        };
        this.activePanel = 'dialogue';
        this.clearInputs();
        this.emitSnapshot(true);
      } else if (npc.traderId) {
        this.activeMarketId = npc.traderId;
        this.activePanel = 'trade';
        this.clearInputs();
        this.emitSnapshot(true);
      }
      return;
    }

    if (p.kind === 'structure') {
      const st = this.structures.find((s) => s.id === p.targetId);
      if (!st) return;
      if (st.type === 'storage') {
        this.openPanel('inventory');
      } else if (st.type === 'workbench') {
        this.openPanel('inventory');
      } else if (st.type === 'shelter') {
        this.timeOfDay = (this.timeOfDay + 6) % 24;
        if (this.timeOfDay < 6) this.dayCount++;
        this.vitals.stamina = this.vitals.maxStamina;
        this.vitals.health = Math.min(this.vitals.maxHealth, this.vitals.health + 24);
        this.vitals.temperature = 37.0;
        this.pushEvent('Rested inside shelter (+6h).', 'info');
        this.emitSnapshot(true);
      } else if (st.type === 'farm') {
        if (this.simTime - st.lastHarvestTime >= 35) {
          st.lastHarvestTime = this.simTime;
          this.inventory = addItemToInventory(this.inventory, 'berries', 3);
          this.audio.playGather();
          this.pushEvent('Harvested 3 Ash Berries.', 'loot');
        } else {
          this.pushEvent('Crops are still growing.', 'info');
        }
        this.emitSnapshot(true);
      }
      return;
    }

    if (p.kind === 'gather' || p.kind === 'crate') {
      const node = this.resourceNodes.find((n) => n.id === p.targetId);
      if (!node || node.remaining <= 0) return;
      node.remaining--;
      this.stats.gathered++;
      this.audio.playGather();
      this.spawnBurst(node.x, node.y + 0.8, node.z, 8, 0xd9a857, 4.0);

      let gainedId = 'scrap';
      let qty = 2;
      if (node.kind === 'berries') {
        gainedId = 'berries';
        qty = 2;
      } else if (node.kind === 'ore') {
        gainedId = 'ore';
        qty = 2;
      } else if (node.kind === 'scrap') {
        gainedId = 'scrap';
        qty = 2;
      } else if (node.kind === 'crate') {
        gainedId = Math.random() > 0.5 ? 'cloth' : 'ammo_rifle';
        qty = gainedId === 'ammo_rifle' ? 8 : 3;
        this.inventory = addItemToInventory(this.inventory, 'wood', 2);
      } else if (node.kind === 'relic') {
        gainedId = 'data_core';
        qty = 1;
        this.gainXp(90);
        this.pushEvent('Recovered the Eclipse Data Core. Return to Warden Mara or Commander Kaelen.', 'quest');
      }

      this.inventory = addItemToInventory(this.inventory, gainedId, qty);
      if (node.kind !== 'relic') {
        this.pushEvent(`Gathered +${qty} ${ITEMS[gainedId]?.name ?? gainedId}.`, 'loot');
      }
      const qr = advanceQuestProgress(this.quests, 'gather', gainedId, qty);
      this.applyQuestResult(qr);

      if (node.remaining <= 0) {
        node.respawnTimer = node.kind === 'relic' ? 99999 : 65;
        const m = this.nodeMeshes.get(node.id);
        if (m) m.visible = false;
      }
      this.emitSnapshot(true);
    }
  }

  private updateGhostVisibility(): void {
    if (!this.buildModeActive) {
      if (this.ghostMesh) this.ghostMesh.visible = false;
      return;
    }
    if (!this.ghostMesh || this.ghostType !== this.buildType) {
      if (this.ghostMesh) this.scene.remove(this.ghostMesh);
      this.ghostMesh = buildStructureMesh(this.buildType, this.textures, true);
      this.ghostType = this.buildType;
      this.scene.add(this.ghostMesh);
    }
    this.ghostMesh.visible = true;
  }

  // ===== Main Loop =====

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl?.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    if (sync) gl.flush();
    const poll = () => {
      if (this.disposed) return;
      if (!sync) {
        this.frameId = window.setTimeout(cb, 80);
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick(): void {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = Math.max(0, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;
    const dt = Math.min(rawDt, 0.05);

    this.fpsSamples++;
    this.fpsTimer += rawDt;
    if (this.fpsTimer >= 0.8) {
      this.fpsEstimate = Math.round(this.fpsSamples / this.fpsTimer);
      this.fpsSamples = 0;
      this.fpsTimer = 0;
    }

    // Decay screen FX & hitstop in real time
    this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - dt);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.2);
    this.trauma = Math.max(0, this.trauma - dt * 1.9);

    if (this.mode === 'title') {
      this.simTime += dt;
      this.updateAtmosphere(dt);
      this.updateAmbientProps(dt);
      this.updateParticlesAndTracers(dt);
      // Sweeping aerial vista overlooking Haven Village, abandoned truck, campfire, lanterns, conifers & Eclipse Relay Tower
      const a = Math.sin(this.simTime * 0.14) * 0.24;
      const targetPos = _vecA.set(11.5 + Math.sin(a) * 8, 9.6 + Math.sin(this.simTime * 0.22) * 0.7, 25.5 + Math.cos(a) * 3.0);
      const lookPos = _vecB.set(0.5, 8.8, -22);
      this.camera.position.lerp(targetPos, 1 - Math.exp(-3.5 * dt));
      this.camera.lookAt(lookPos);
    } else if (this.mode === 'playing' && this.activePanel === 'none') {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer -= dt;
      } else {
        this.simTime += dt;
        this.updateAtmosphere(dt);
        this.updateAmbientProps(dt);
        this.updatePlayer(dt);
        this.updateNpcs(dt);
        this.updateResourceRespawns(dt);
        this.updateBuildGhost();
        this.updateInteractPrompt();
        this.updateEconomy(dt);
        this.updateChunkVisibility();
        this.autosaveTimer -= dt;
        if (this.autosaveTimer <= 0) {
          this.autosaveTimer = 90;
          this.saveToSlot('autosave', 'Autosave');
        }
      }
      this.updateParticlesAndTracers(dt);
      this.updateFollowCamera(dt);
    } else {
      this.audio.updateAmbience(this.weather, true);
    }

    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.snapshotAccum += dt;
    if (this.snapshotAccum >= 0.14) {
      this.snapshotAccum = 0;
      this.emitSnapshot(false);
    }

    this.scheduleNextFrame();
  }

  private updateAtmosphere(dt: number): void {
    // Full day cycle ~12 minutes
    if (this.mode === 'playing') {
      this.timeOfDay += dt * 0.032;
      if (this.timeOfDay >= 24) {
        this.timeOfDay -= 24;
        this.dayCount++;
        this.stats.daysSurvived = this.dayCount;
        this.pushEvent(`Day ${this.dayCount} dawned.`, 'info');
      }
      this.weatherTimer -= dt;
      if (this.weatherTimer <= 0) {
        const pool: WeatherId[] = ['clear', 'clear', 'overcast', 'rain', 'dust', 'cold_snap', 'storm'];
        this.weather = pool[Math.floor(Math.random() * pool.length)];
        this.weatherTimer = 65 + Math.random() * 75;
        this.pushEvent(`Weather shifting: ${WEATHER_PROFILES[this.weather].name}.`, 'info');
      }
    }

    const wp = WEATHER_PROFILES[this.weather];
    const sunAngle = ((this.timeOfDay - 6) / 12) * Math.PI;
    const sunElev = Math.sin(sunAngle);
    const sunX = Math.cos(sunAngle) * 85;
    const sunY = Math.max(-18, sunElev * 54);
    const sunZ = -72;
    this.sunLight.position.set(this.playerX + sunX, Math.max(10, sunY), this.playerZ + sunZ);
    this.sunLight.target.position.set(this.playerX, this.playerY, this.playerZ);

    const dayMix = THREE.MathUtils.clamp((sunElev + 0.16) / 0.62, 0, 1);
    const duskMix = Math.max(0, 1 - Math.abs(sunElev - 0.12) * 3.8);
    const stormMix = this.weather === 'storm' || this.weather === 'rain' ? 0.58 : this.weather === 'overcast' ? 0.4 : this.weather === 'dust' ? 0.25 : 0;

    // Zenith sky color
    _color.copy(_skyNight).lerp(_skyDay, dayMix).lerp(_skyDusk, duskMix * 0.62);
    if (stormMix > 0) _color.lerp(_skyStorm, stormMix);
    this.skyUniforms.uZenith.value.copy(_color);

    // Horizon & fog color (perfect atmospheric blend with terrain & distant peaks)
    _colorB.copy(_skyNightHorizon).lerp(_skyDayHorizon, dayMix).lerp(_skyDuskHorizon, duskMix * 0.68);
    if (stormMix > 0) _colorB.lerp(_skyStormHorizon, stormMix);
    this.skyUniforms.uHorizon.value.copy(_colorB);
    this.skyUniforms.uGround.value.copy(_groundTintNight).lerp(_groundTintDay, dayMix);
    _sunDirScratch.set(sunX, Math.max(4, sunY), sunZ).normalize();
    this.skyUniforms.uSunDir.value.copy(_sunDirScratch);
    this.skyUniforms.uSunColor.value.copy(_sunColorNight).lerp(_sunColorDay, dayMix).lerp(_sunColorDusk, duskMix * 0.72);
    this.skyUniforms.uSunIntensity.value = Math.max(0.18, dayMix * 1.15) * wp.sunDim;
    this.skyUniforms.uCloudAlpha.value = stormMix > 0 ? 0.85 : 0.48;
    this.skyUniforms.uTime.value = this.simTime;
    this.windTimeUniform.value = this.simTime;
    this.skyDome.position.set(this.playerX, 0, this.playerZ);

    this.scene.background = _colorB;
    this.fog.color.copy(_colorB);
    this.fog.density = wp.fogDensity * 0.78 * (this.settings.renderDistance === 1 ? 1.3 : this.settings.renderDistance === 3 ? 0.78 : 1.0);

    if (this.waterUniforms) {
      this.waterUniforms.uTime.value = this.simTime;
      this.waterUniforms.uZenith.value.copy(_color);
      this.waterUniforms.uHorizon.value.copy(_colorB);
      this.waterUniforms.uSunDir.value.copy(_sunDirScratch);
      this.waterUniforms.uSunColor.value.copy(this.skyUniforms.uSunColor.value);
      this.waterUniforms.uFogColor.value.copy(_colorB);
      this.waterUniforms.uFogDensity.value = this.fog.density;
    }

    this.sunLight.color.copy(this.skyUniforms.uSunColor.value);
    this.sunLight.intensity = Math.max(0.32, dayMix * 2.95) * wp.sunDim;
    this.hemiLight.intensity = Math.max(0.24, 0.26 + dayMix * 0.3) * (0.78 + wp.sunDim * 0.22);

    if (this.starsPoints.material instanceof THREE.PointsMaterial) {
      this.starsPoints.material.opacity = THREE.MathUtils.clamp(1 - dayMix * 1.45, 0, 0.88);
    }

    // Rain visual update
    if (wp.rainStrength > 0) {
      this.rainMesh.visible = true;
      const count = Math.floor(RAIN_COUNT * wp.rainStrength);
      this.rainMesh.count = count;
      for (let i = 0; i < count; i++) {
        this.rainOffsets[i * 3 + 1] -= 28 * dt;
        if (this.rainOffsets[i * 3 + 1] < 0) {
          this.rainOffsets[i * 3 + 1] = 20 + Math.random() * 4;
          this.rainOffsets[i * 3] = (Math.random() - 0.5) * 42;
          this.rainOffsets[i * 3 + 2] = (Math.random() - 0.5) * 42;
        }
        _vecA.set(
          this.playerX + this.rainOffsets[i * 3],
          this.playerY + this.rainOffsets[i * 3 + 1],
          this.playerZ + this.rainOffsets[i * 3 + 2]
        );
        _quat.identity();
        _scale.set(1, 1, 1);
        _mat4.compose(_vecA, _quat, _scale);
        this.rainMesh.setMatrixAt(i, _mat4);
      }
      this.rainMesh.instanceMatrix.needsUpdate = true;
    } else {
      this.rainMesh.visible = false;
    }

    this.audio.updateAmbience(this.weather, false);
  }

  private updateAmbientProps(dt: number): void {
    const f = 0.88 + Math.sin(this.simTime * 12) * 0.14 + Math.cos(this.simTime * 19) * 0.08;
    this.campfireFlame.scale.set(f, f * 1.15, f);
    this.campfireLight.intensity = 14 + f * 4.5;
    if (this.windmillBlades) {
      const wp = WEATHER_PROFILES[this.weather];
      this.windmillBlades.rotation.z -= dt * (0.9 + wp.windStrength * 2.2);
    }
    const relicMesh = this.nodeMeshes.get('n_data_core');
    if (relicMesh && relicMesh.visible) {
      relicMesh.children[1].rotation.y += dt * 1.4;
    }
    // Animated Silt River current ripples & soft hearth smoke plume
    this.textures.waterBump.offset.x = (this.textures.waterBump.offset.x + dt * 0.085) % 1;
    this.textures.waterBump.offset.y = (this.textures.waterBump.offset.y + dt * 0.042) % 1;
    this.updateHearthSmoke(dt);
  }

  private updatePlayer(dt: number): void {
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (this.swingAnimTimer > 0) this.swingAnimTimer = Math.max(0, this.swingAnimTimer - dt);
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloadTimer = 0;
        this.finishReload();
      }
    }

    // Gather movement input relative to camera yaw
    let inX = this.touchMoveX;
    let inZ = -this.touchMoveY;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) inX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) inX += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) inZ += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) inZ -= 1;

    const mag = Math.hypot(inX, inZ);
    const moving = mag > 0.05;
    if (mag > 1) {
      inX /= mag;
      inZ /= mag;
    }

    const forwardX = -Math.sin(this.camYaw);
    const forwardZ = -Math.cos(this.camYaw);
    const rightX = Math.cos(this.camYaw);
    const rightZ = -Math.sin(this.camYaw);
    const moveWorldX = forwardX * inZ + rightX * inX;
    const moveWorldZ = forwardZ * inZ + rightZ * inX;

    this.sprinting =
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) &&
      moving &&
      !this.crouching &&
      this.vitals.stamina > 5 &&
      this.vitals.hunger > 8;

    const groundH = getTerrainHeight(this.playerX, this.playerZ);
    this.swimming = groundH < WATER_LEVEL - 0.55;
    this.climbing = this.structures.some(
      (s) => s.type === 'watchtower' && Math.hypot(this.playerX - s.x, this.playerZ - s.z) < 2.2
    );

    const speed = this.swimming ? 4.4 : this.crouching ? 4.1 : this.sprinting ? 10.6 : 6.8;
    const nextX = this.playerX + moveWorldX * speed * dt;
    const nextZ = this.playerZ + moveWorldZ * speed * dt;

    // World perimeter natural barrier + structure collision
    const nextDist = Math.hypot(nextX, nextZ);
    if (nextDist < WORLD_RADIUS - 12 && !this.collidesWithSolidStructure(nextX, nextZ)) {
      this.stats.distanceTraveled += Math.hypot(nextX - this.playerX, nextZ - this.playerZ);
      this.playerX = nextX;
      this.playerZ = nextZ;
    }

    if (moving) {
      const targetYaw = Math.atan2(moveWorldX, moveWorldZ);
      let diff = targetYaw - this.playerYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerYaw += diff * (1 - Math.exp(-12 * dt));
      this.walkPhase += dt * speed * 1.45;
      this.footstepAccum += dt * speed;
      if (this.footstepAccum > 3.6 && (this.grounded || this.swimming)) {
        this.footstepAccum = 0;
        this.audio.playFootstep(getBiomeAt(this.playerX, this.playerZ), this.swimming);
      }
    }

    // Jump buffering & coyote time
    if (this.grounded) this.coyoteTimer = 0.1;
    else this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    if (this.jumpBufferTimer > 0) this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);

    if (this.climbing && inZ > 0.2) {
      this.playerY = Math.min(groundH + 4.8, this.playerY + 4.5 * dt);
      this.playerVy = 0;
    } else if (this.swimming) {
      const swimY = WATER_LEVEL - 0.85;
      this.playerY += (swimY - this.playerY) * (1 - Math.exp(-8 * dt));
      this.playerVy = 0;
      this.grounded = false;
    } else {
      if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0 && this.vitals.stamina >= 10) {
        this.playerVy = 9.2;
        this.grounded = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.vitals.stamina = Math.max(0, this.vitals.stamina - 10);
        this.squashX = 0.85;
        this.squashY = 1.18;
      }

      const targetFloor = getTerrainHeight(this.playerX, this.playerZ);
      this.playerVy -= 24 * dt;
      this.playerY += this.playerVy * dt;
      if (this.playerY <= targetFloor) {
        if (!this.grounded && this.playerVy < -6) {
          this.squashX = 1.22;
          this.squashY = 0.78;
        }
        this.playerY = targetFloor;
        this.playerVy = 0;
        this.grounded = true;
      } else {
        this.grounded = false;
      }
    }

    this.squashX = THREE.MathUtils.damp(this.squashX, 1, 12, dt);
    this.squashY = THREE.MathUtils.damp(this.squashY, 1, 12, dt);

    // Smooth hierarchical skeletal animation blending (idle breath, walk/sprint lean, crouch drop, jump/swim, melee swing)
    const rig = this.playerRig;
    const isMoving = moving && !this.swimming;
    const strideAmp = this.sprinting ? 0.72 : this.crouching ? 0.36 : 0.48;
    const stride = isMoving ? Math.sin(this.walkPhase) * strideAmp : 0;
    const damp = 1 - Math.exp(-12 * dt);

    if (rig.hips && rig.spine && rig.leftThigh && rig.leftKnee && rig.rightThigh && rig.rightKnee && rig.leftUpperArm && rig.leftElbow && rig.rightUpperArm && rig.rightElbow) {
      const targetHipY = this.crouching
        ? 0.72
        : this.swimming
          ? 0.88 + Math.sin(this.simTime * 3.5) * 0.04
          : 0.94 + (isMoving ? Math.abs(Math.sin(this.walkPhase)) * (this.sprinting ? 0.055 : 0.032) : 0);
      rig.hips.position.y = THREE.MathUtils.lerp(rig.hips.position.y, targetHipY, damp);
      rig.hips.rotation.y = THREE.MathUtils.lerp(rig.hips.rotation.y, isMoving ? -Math.sin(this.walkPhase) * 0.08 : 0, damp);

      const airborne = !this.grounded && !this.swimming;
      const targetLeftThigh = this.swimming
        ? Math.sin(this.simTime * 5.2) * 0.35
        : airborne
          ? -0.36
          : this.crouching
            ? -0.52 + stride
            : stride;
      const targetRightThigh = this.swimming
        ? -Math.sin(this.simTime * 5.2) * 0.35
        : airborne
          ? 0.14
          : this.crouching
            ? -0.52 - stride
            : -stride;
      rig.leftThigh.rotation.x = THREE.MathUtils.lerp(rig.leftThigh.rotation.x, targetLeftThigh, damp);
      rig.rightThigh.rotation.x = THREE.MathUtils.lerp(rig.rightThigh.rotation.x, targetRightThigh, damp);

      // Anatomically valid backward-only knee flexion
      const targetLeftKnee = this.swimming
        ? 0.25 + Math.max(0, -Math.sin(this.simTime * 5.2)) * 0.45
        : airborne
          ? 0.68
          : this.crouching
            ? 0.88 + Math.max(0, -stride) * 0.35
            : Math.max(0.06, -Math.cos(this.walkPhase) * (isMoving ? (this.sprinting ? 0.82 : 0.52) : 0.06));
      const targetRightKnee = this.swimming
        ? 0.25 + Math.max(0, Math.sin(this.simTime * 5.2)) * 0.45
        : airborne
          ? 0.32
          : this.crouching
            ? 0.88 + Math.max(0, stride) * 0.35
            : Math.max(0.06, Math.cos(this.walkPhase) * (isMoving ? (this.sprinting ? 0.82 : 0.52) : 0.06));
      rig.leftKnee.rotation.x = THREE.MathUtils.lerp(rig.leftKnee.rotation.x, targetLeftKnee, damp);
      rig.rightKnee.rotation.x = THREE.MathUtils.lerp(rig.rightKnee.rotation.x, targetRightKnee, damp);

      // Spine lean + natural idle chest breathing
      const spineLean = this.swimming
        ? 0.92
        : this.crouching
          ? 0.34
          : this.sprinting
            ? 0.22
            : isMoving
              ? 0.08
              : 0.0;
      rig.spine.rotation.x = THREE.MathUtils.lerp(rig.spine.rotation.x, spineLean + Math.sin(this.simTime * 2.1) * 0.014, damp);
      rig.spine.rotation.y = THREE.MathUtils.lerp(rig.spine.rotation.y, isMoving ? Math.sin(this.walkPhase) * 0.1 : 0, damp);
      if (rig.headGroup) {
        rig.headGroup.rotation.x = THREE.MathUtils.lerp(rig.headGroup.rotation.x, this.swimming ? -0.78 : -spineLean * 0.65, damp);
        rig.headGroup.rotation.y = THREE.MathUtils.lerp(rig.headGroup.rotation.y, moving ? 0 : Math.sin(this.simTime * 0.65) * 0.08, damp);
      }

      // Arms with natural bent-elbow low-ready carry & combat swing
      const swingAmt = this.swingAnimTimer > 0 ? Math.sin((this.swingAnimTimer / 0.24) * Math.PI) * -1.4 : 0;
      const targetLArm = this.swimming ? -1.1 + Math.sin(this.simTime * 4.5) * 0.85 : -stride * 0.7;
      const targetRArm = this.swingAnimTimer > 0 ? swingAmt : this.swimming ? -1.1 - Math.sin(this.simTime * 4.5) * 0.85 : -0.1 + stride * 0.45;
      rig.leftUpperArm.rotation.x = THREE.MathUtils.lerp(rig.leftUpperArm.rotation.x, targetLArm, damp);
      rig.rightUpperArm.rotation.x = THREE.MathUtils.lerp(rig.rightUpperArm.rotation.x, targetRArm, damp);
      rig.leftElbow.rotation.x = THREE.MathUtils.lerp(rig.leftElbow.rotation.x, isMoving ? -0.46 : -0.2, damp);
      rig.rightElbow.rotation.x = THREE.MathUtils.lerp(rig.rightElbow.rotation.x, this.swingAnimTimer > 0 ? -0.35 : -0.32, damp);
    } else {
      rig.leftLeg.rotation.x = stride;
      rig.rightLeg.rotation.x = -stride;
      rig.leftArm.rotation.x = -stride * 0.65;
      rig.rightArm.rotation.x = this.swingAnimTimer > 0 ? Math.sin((this.swingAnimTimer / 0.24) * Math.PI) * -1.45 : stride * 0.65;
    }
    this.syncPlayerTransform();

    // Survival vitals tick
    const biome = getBiomeAt(this.playerX, this.playerZ);
    const inShelter = this.isInShelter();
    const nearFire = Math.hypot(this.playerX - this.campfirePos.x, this.playerZ - this.campfirePos.z) < 7.5;
    const ambient = computeAmbientTemperature(biome, this.weather, this.timeOfDay, this.playerY, inShelter);
    const armorDef = this.armorItemId ? ITEMS[this.armorItemId] : null;
    this.vitals = tickPlayerVitals(this.vitals, {
      dt,
      sprinting: this.sprinting,
      swimming: this.swimming,
      crouching: this.crouching,
      moving,
      ambientTemp: ambient,
      armorWarmth: armorDef?.warmth ?? 0,
      inShelter,
      nearCampfire: nearFire,
    });

    // Check reach quest objectives
    const reachRes = advanceQuestProgress(this.quests, 'reach', undefined, 1, { x: this.playerX, z: this.playerZ });
    if (reachRes.completedIds.length > 0 || reachRes.quests !== this.quests) {
      this.applyQuestResult(reachRes);
    }

    if (this.vitals.health <= 0) {
      this.triggerEnding('collapsed');
    }
  }

  private collidesWithSolidStructure(x: number, z: number): boolean {
    for (const st of this.structures) {
      if (st.type === 'wall' && Math.hypot(x - st.x, z - st.z) < 2.1) return true;
    }
    // Eclipse tower base plinth collision
    if (Math.abs(x) < 8.4 && Math.abs(z + 56) < 8.4) return true;
    return false;
  }

  private updateNpcs(dt: number): void {
    updateAttackTokens(this.npcs, this.playerX, this.playerZ);

    for (const n of this.npcs) {
      const rig = this.npcRigs.get(n.id);
      if (!rig) continue;

      if (!n.alive) {
        if (n.koTimer > 0) {
          n.koTimer -= dt;
          rig.group.rotation.x = THREE.MathUtils.lerp(rig.group.rotation.x, Math.PI * 0.48, 1 - Math.exp(-10 * dt));
          if (n.koTimer <= 0) rig.group.visible = false;
        } else {
          n.respawnTimer -= dt;
          if (n.respawnTimer <= 0) {
            n.alive = true;
            n.hp = n.maxHp;
            n.x = n.homeX;
            n.z = n.homeZ;
            n.y = getTerrainHeight(n.x, n.z);
            n.awareness = 0;
            rig.group.visible = true;
            rig.group.rotation.x = 0;
          }
        }
        continue;
      }

      n.hitFlashTimer = Math.max(0, n.hitFlashTimer - dt);
      n.attackCooldown = Math.max(0, n.attackCooldown - dt);
      for (const mat of rig.bodyMaterials) {
        if (n.hitFlashTimer > 0) mat.emissive.setHex(0xffffff);
        else mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = n.hitFlashTimer > 0 ? 0.85 : 0;
      }

      const distPlayer = Math.hypot(this.playerX - n.x, this.playerZ - n.z);

      if (n.role === 'enemy') {
        const arch = n.archetype ? ENEMY_ARCHETYPES[n.archetype] : ENEMY_ARCHETYPES.stalker;
        const detectRange = this.crouching ? arch.aggroRange * 0.56 : arch.aggroRange;
        if (distPlayer < detectRange) {
          n.awareness = Math.min(100, n.awareness + dt * (110 - distPlayer * 2.2));
        } else {
          n.awareness = Math.max(0, n.awareness - dt * 16);
        }

        if (n.awareness >= 65) {
          n.routine = 'combat';
          const steer = computeEnemySteering(n, this.playerX, this.playerZ, this.simTime);
          const norm = Math.hypot(steer.moveX, steer.moveZ) || 1;
          n.x += (steer.moveX / norm) * arch.moveSpeed * steer.speedMult * dt;
          n.z += (steer.moveZ / norm) * arch.moveSpeed * steer.speedMult * dt;
          n.rotY = Math.atan2(this.playerX - n.x, this.playerZ - n.z);

          // Telegraphed attack windup + attack token gate
          if (n.windupTimer > 0) {
            n.windupTimer -= dt;
            if (rig.telegraphRing && rig.telegraphRing.material instanceof THREE.MeshBasicMaterial) {
              rig.telegraphRing.material.opacity = 0.55 + Math.sin(this.simTime * 28) * 0.3;
              const s = 0.85 + (1 - n.windupTimer / n.windupTotal) * 0.55;
              rig.telegraphRing.scale.setScalar(s);
            }
            if (n.windupTimer <= 0) {
              if (rig.telegraphRing && rig.telegraphRing.material instanceof THREE.MeshBasicMaterial) {
                rig.telegraphRing.material.opacity = 0;
              }
              this.executeEnemyAttack(n, arch);
              n.attackCooldown = arch.attackCooldown;
            }
          } else if (steer.wantsAttack && n.attackCooldown <= 0 && n.hasAttackToken) {
            n.windupTimer = arch.windupDuration;
            n.windupTotal = arch.windupDuration;
            this.audio.playTelegraph();
          }
        } else {
          n.routine = 'patrol';
          this.stepPatrol(n, dt, 2.0);
        }
      } else {
        // Autonomous friendly NPCs follow routines, weather shelter, and patrol paths
        n.routine = evaluateFriendlyRoutine(n, this.timeOfDay, this.weather);
        if (n.routine === 'patrol' || n.routine === 'gather') {
          this.stepPatrol(n, dt, 1.8);
        } else if (n.routine === 'shelter') {
          const tx = -10;
          const tz = 6;
          const d = Math.hypot(tx - n.x, tz - n.z);
          if (d > 2.5) {
            n.x += ((tx - n.x) / d) * 2.5 * dt;
            n.z += ((tz - n.z) / d) * 2.5 * dt;
            n.rotY = Math.atan2(tx - n.x, tz - n.z);
          }
        } else {
          n.rotY += Math.sin(this.simTime * 0.6 + n.homeX) * dt * 0.15;
        }
      }

      n.y = getTerrainHeight(n.x, n.z);
      rig.group.position.set(n.x, n.y, n.z);
      rig.group.rotation.y = n.rotY;

      if (n.archetype === 'drone') {
        rig.group.position.y += Math.sin(this.simTime * 3.2 + n.homeX) * 0.28;
      } else {
        const walking = n.routine === 'combat' || n.routine === 'patrol' || n.routine === 'gather';
        const phase = this.simTime * 7.2 + n.homeX;
        const swing = walking ? Math.sin(phase) * 0.44 : 0;
        if (rig.hips && rig.spine && rig.leftThigh && rig.leftKnee && rig.rightThigh && rig.rightKnee && rig.leftUpperArm && rig.leftElbow && rig.rightUpperArm && rig.rightElbow) {
          rig.hips.position.y = 0.94 + (walking ? Math.abs(Math.sin(phase)) * 0.025 : 0);
          rig.leftThigh.rotation.x = swing;
          rig.rightThigh.rotation.x = -swing;
          rig.leftKnee.rotation.x = walking ? Math.max(0.05, -Math.cos(phase) * 0.48) : 0.05;
          rig.rightKnee.rotation.x = walking ? Math.max(0.05, Math.cos(phase) * 0.48) : 0.05;
          rig.leftUpperArm.rotation.x = -swing * 0.65;
          rig.leftElbow.rotation.x = walking ? -0.35 : -0.18;
          rig.rightUpperArm.rotation.x = n.routine === 'combat' ? -0.42 : -0.1 + swing * 0.3;
          rig.rightElbow.rotation.x = n.routine === 'combat' ? -0.46 : -0.3;
          rig.spine.rotation.x = (walking ? 0.06 : 0) + Math.sin(this.simTime * 1.9 + n.homeX) * 0.016;
          if (rig.headGroup) {
            rig.headGroup.rotation.y = walking ? 0 : Math.sin(this.simTime * 0.7 + n.homeZ) * 0.14;
          }
        } else {
          rig.leftLeg.rotation.x = swing;
          rig.rightLeg.rotation.x = -swing;
          if (rig.upperBody) {
            rig.upperBody.position.y = 0.78 + Math.sin(this.simTime * 2.0 + n.homeX) * 0.015;
          }
        }
      }
    }
  }

  private stepPatrol(n: NpcEntityState, dt: number, speed: number): void {
    n.stateTimer -= dt;
    const d = Math.hypot(n.targetX - n.x, n.targetZ - n.z);
    if (d < 1.2 || n.stateTimer <= 0) {
      const a = Math.random() * Math.PI * 2;
      const r = 1.5 + Math.random() * n.patrolRadius;
      n.targetX = n.homeX + Math.cos(a) * r;
      n.targetZ = n.homeZ + Math.sin(a) * r;
      n.stateTimer = 4 + Math.random() * 5;
    } else {
      n.x += ((n.targetX - n.x) / d) * speed * dt;
      n.z += ((n.targetZ - n.z) / d) * speed * dt;
      n.rotY = Math.atan2(n.targetX - n.x, n.targetZ - n.z);
    }
  }

  private executeEnemyAttack(n: NpcEntityState, arch: (typeof ENEMY_ARCHETYPES)['stalker']): void {
    const dist = Math.hypot(this.playerX - n.x, this.playerZ - n.z);
    const ranged = arch.behavior === 'kiter' || arch.behavior === 'orbiter';
    if (ranged) {
      this.audio.playGunshot(false);
      this.spawnTracer(n.x, n.y + 1.4, n.z, this.playerX, this.playerY + 1.2, this.playerZ);
    } else {
      this.audio.playMeleeSwing();
    }

    const hitRange = ranged ? 28 : arch.preferredRange + 2.4;
    if (dist <= hitRange) {
      const armorDef = this.armorItemId ? ITEMS[this.armorItemId] : null;
      const dmg = calculateCombatDamage({
        baseDamage: arch.damage,
        targetArmor: armorDef?.armor ?? 0,
        isStealth: false,
        combatSkill: 0,
      }).damage;
      this.vitals.health = Math.max(0, this.vitals.health - dmg);
      if (Math.random() < 0.25) this.vitals.bleeding = true;
      this.damageFlash = 0.85;
      this.trauma = Math.min(1, this.trauma + 0.3);
      this.audio.playPlayerHurt();
      this.spawnBurst(this.playerX, this.playerY + 1.2, this.playerZ, 8, 0xc44a3a, 4.2);
      this.emitSnapshot(true);
    }
  }

  private updateResourceRespawns(dt: number): void {
    for (const node of this.resourceNodes) {
      if (node.remaining > 0 || node.kind === 'relic') continue;
      node.respawnTimer -= dt;
      if (node.respawnTimer <= 0) {
        node.remaining = node.maxRemaining;
        const m = this.nodeMeshes.get(node.id);
        if (m) m.visible = true;
      }
    }
  }

  private updateBuildGhost(): void {
    if (!this.buildModeActive || !this.ghostMesh) return;
    const dist = 6.2;
    this.buildTargetPos.set(
      this.playerX - Math.sin(this.camYaw) * dist,
      0,
      this.playerZ - Math.cos(this.camYaw) * dist
    );
    const y = getTerrainHeight(this.buildTargetPos.x, this.buildTargetPos.z);
    this.buildTargetPos.y = y;
    const check = validateStructurePlacement(
      this.buildType,
      this.buildTargetPos.x,
      this.buildTargetPos.z,
      this.inventory,
      this.structures
    );
    this.buildValid = check.valid;
    this.buildReason = check.reason;
    this.ghostMesh.position.set(this.buildTargetPos.x, y, this.buildTargetPos.z);
    this.ghostMesh.rotation.y = this.playerYaw;
    const tint = this.buildValid ? 0x57cc7e : 0xd94c3a;
    this.ghostMesh.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
        obj.material.color.setHex(tint);
      }
    });
  }

  private updateInteractPrompt(): void {
    let best: InteractPrompt | null = null;
    let bestDist = 4.6;

    for (const n of this.npcs) {
      if (!n.alive || n.role === 'enemy') continue;
      if (!n.dialogueId && !n.traderId) continue;
      const d = Math.hypot(n.x - this.playerX, n.z - this.playerZ);
      if (d < bestDist) {
        bestDist = d;
        best = { label: `Talk to ${n.name}`, sublabel: n.role === 'trader' ? 'Trade Ledger' : 'Dialogue', kind: 'npc', targetId: n.id };
      }
    }

    for (const st of this.structures) {
      const bp = STRUCTURE_BLUEPRINTS[st.type];
      if (!bp) continue;
      const d = Math.hypot(st.x - this.playerX, st.z - this.playerZ);
      if (d < bestDist && (bp.allowsCraft || bp.allowsSleep || bp.allowsStorage || bp.yieldItemId)) {
        bestDist = d;
        best = {
          label:
            st.type === 'shelter'
              ? 'Rest in Shelter'
              : st.type === 'farm'
              ? 'Harvest Ash Berries'
              : `Open ${bp.name}`,
          kind: 'structure',
          targetId: st.id,
        };
      }
    }

    for (const node of this.resourceNodes) {
      if (node.remaining <= 0) continue;
      const d = Math.hypot(node.x - this.playerX, node.z - this.playerZ);
      if (d < bestDist) {
        bestDist = d;
        const name =
          node.kind === 'relic'
            ? 'Recover Eclipse Data Core'
            : node.kind === 'crate'
            ? 'Search Supply Crate'
            : node.kind === 'ore'
            ? 'Mine Iron Ore'
            : node.kind === 'berries'
            ? 'Pick Ash Berries'
            : 'Salvage Scrap';
        best = {
          label: name,
          sublabel: node.kind === 'relic' ? 'Main Objective' : `${node.remaining} left`,
          kind: node.kind === 'crate' ? 'crate' : 'gather',
          targetId: node.id,
        };
      }
    }

    this.interactPrompt = best;
  }

  private updateEconomy(dt: number): void {
    this.economyTickAccum += dt;
    if (this.economyTickAccum >= 20) {
      this.economyTickAccum = 0;
      this.markets = this.markets.map((m) => tickMarketEconomy(m, 0.5));
    }
  }

  private updateChunkVisibility(): void {
    const ultraBoost = this.settings.graphicsPreset === 'ultra' ? 45 : 0;
    const maxChunkDist =
      (this.settings.renderDistance === 1 ? 155 : this.settings.renderDistance === 2 ? 210 : 280) + ultraBoost;
    for (const ch of this.terrainChunks) {
      const cx = (ch.cx + 0.5) * CHUNK_SIZE;
      const cz = (ch.cz + 0.5) * CHUNK_SIZE;
      ch.mesh.visible = Math.hypot(cx - this.playerX, cz - this.playerZ) <= maxChunkDist;
    }
  }

  private updateParticlesAndTracers(dt: number): void {
    for (let i = 0; i < this.particlePool.length; i++) {
      const p = this.particlePool[i];
      if (!p.active) {
        _scale.set(0, 0, 0);
        _vecA.set(0, -999, 0);
        _mat4.compose(_vecA, _quat.identity(), _scale);
        this.particleMesh.setMatrixAt(i, _mat4);
        continue;
      }
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      p.vy -= (p.gravity ?? 14) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = p.life / p.maxLife;
      const s = p.gravity && p.gravity < 0 ? p.scale * (0.65 + t * 0.95) * (1 - t * 0.85) : p.scale * (1 - t);
      _vecA.set(p.x, p.y, p.z);
      _scale.set(Math.max(0.01, s), Math.max(0.01, s), Math.max(0.01, s));
      _mat4.compose(_vecA, _quat.identity(), _scale);
      this.particleMesh.setMatrixAt(i, _mat4);
      _color.setHex(p.color);
      this.particleMesh.setColorAt(i, _color);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.scene.remove(tr.mesh);
        tr.mesh.geometry.dispose();
        (tr.mesh.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      }
    }
  }

  private updateFollowCamera(dt: number): void {
    const baseDist = this.buildModeActive ? 11.2 : 6.8;
    const heightOff = this.crouching ? 1.85 : 2.55;
    const sinY = Math.sin(this.camYaw);
    const cosY = Math.cos(this.camYaw);
    const cosP = Math.cos(this.camPitch);
    const sinP = Math.sin(this.camPitch);

    const targetX = this.playerX;
    const targetY = this.playerY + (this.crouching ? 1.15 : 1.58);
    const targetZ = this.playerZ;

    // Collision sweep along ray from player target to desired camera offset
    let resolvedDist = baseDist;
    const steps = 6;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const sx = targetX + sinY * cosP * baseDist * t;
      const sz = targetZ + cosY * cosP * baseDist * t;
      const sy = targetY + (heightOff - 1.4) * t + sinP * baseDist * 0.7 * t;
      const hitsTerrain = sy < getTerrainHeight(sx, sz) + 0.65;
      const hitsTower = Math.abs(sx) < 9.2 && Math.abs(sz + 56) < 9.2 && sy < getTerrainHeight(0, -56) + 6;
      const hitsLeftHut = Math.hypot(sx + 10.5, sz - 6) < 3.4 && sy < getTerrainHeight(-10.5, 6) + 3.6;
      const hitsRightHut = Math.hypot(sx - 10.5, sz - 6) < 3.4 && sy < getTerrainHeight(10.5, 6) + 3.6;
      if (hitsTerrain || hitsTower || hitsLeftHut || hitsRightHut) {
        resolvedDist = Math.max(2.35, baseDist * ((s - 0.6) / steps));
        break;
      }
    }

    const desiredX = targetX + sinY * cosP * resolvedDist;
    const desiredZ = targetZ + cosY * cosP * resolvedDist;
    const minGround = getTerrainHeight(desiredX, desiredZ) + 0.92;
    const desiredY = Math.max(minGround, this.playerY + heightOff + sinP * resolvedDist * 0.68);

    const damp = 1 - Math.exp(-12 * dt);
    this.camCurrentPos.x = THREE.MathUtils.lerp(this.camCurrentPos.x, desiredX, damp);
    this.camCurrentPos.y = THREE.MathUtils.lerp(this.camCurrentPos.y, desiredY, damp);
    this.camCurrentPos.z = THREE.MathUtils.lerp(this.camCurrentPos.z, desiredZ, damp);

    const shake = this.trauma * this.trauma * 0.42;
    this.camera.position.set(
      this.camCurrentPos.x + (Math.random() - 0.5) * shake,
      this.camCurrentPos.y + (Math.random() - 0.5) * shake,
      this.camCurrentPos.z + (Math.random() - 0.5) * shake
    );

    _vecC.set(targetX, targetY, targetZ);
    this.camCurrentLook.lerp(_vecC, damp);
    this.camera.lookAt(this.camCurrentLook);
  }

  private emitSnapshot(_force: boolean): void {
    const biome = getBiomeAt(this.playerX, this.playerZ);
    const ambientTemp = computeAmbientTemperature(
      biome,
      this.weather,
      this.timeOfDay,
      this.playerY,
      this.isInShelter()
    );

    let nearestEnemy: NpcEntityState | null = null;
    let nearestEnemyDist = 30;
    let detected = false;
    for (const n of this.npcs) {
      if (!n.alive || n.role !== 'enemy') continue;
      if (n.awareness >= 65) detected = true;
      const d = Math.hypot(n.x - this.playerX, n.z - this.playerZ);
      if (d < nearestEnemyDist) {
        nearestEnemyDist = d;
        nearestEnemy = n;
      }
    }

    const activeQuest = this.quests.find((q) => q.status === 'active');
    const nextObj = activeQuest?.objectives.find((o) => !o.done);
    let questTarget: { x: number; z: number } | null = null;
    if (nextObj?.targetPos) {
      questTarget = { x: nextObj.targetPos.x, z: nextObj.targetPos.z };
    } else if (nextObj?.targetId === 'npc_mara') {
      questTarget = { x: -2.8, z: 5.5 };
    } else if (nextObj?.targetId === 'data_core') {
      questTarget = { x: 0, z: -46 };
    }

    const hotbar: Array<InventoryItem | null> = [];
    for (let i = 0; i < HOTBAR_CAPACITY; i++) {
      hotbar.push(this.inventory[i] ? { ...this.inventory[i] } : null);
    }

    this.onSnapshot({
      mode: this.mode,
      activePanel: this.activePanel,
      player: {
        x: this.playerX,
        y: this.playerY,
        z: this.playerZ,
        yaw: this.playerYaw,
        crouching: this.crouching,
        sprinting: this.sprinting,
        swimming: this.swimming,
        climbing: this.climbing,
        grounded: this.grounded,
        inShelter: this.isInShelter(),
        vitals: { ...this.vitals },
        stats: { ...this.stats },
        equippedSlot: this.equippedSlot,
        armorItemId: this.armorItemId,
        reloading: this.reloadTimer > 0,
        reloadProgress: this.reloadTimer > 0 ? 1 - this.reloadTimer / this.reloadTotal : 0,
        inventory: this.inventory.map((i) => ({ ...i })),
        storage: this.storage.map((i) => ({ ...i })),
        hotbar,
        nearWorkbench: this.isNearWorkbench(),
        nearStorage: this.isNearStorage(),
      },
      world: {
        biome,
        biomeName: BIOME_META[biome].name,
        weather: this.weather,
        ambientTemp,
        timeOfDay: this.timeOfDay,
        dayCount: this.dayCount,
        isNight: this.timeOfDay < 5.5 || this.timeOfDay > 19.8,
        structures: this.structures,
        landmarks: WORLD_LANDMARKS,
        worldRadius: WORLD_RADIUS,
        waterLevel: WATER_LEVEL,
      },
      buildMode: {
        active: this.buildModeActive,
        selectedType: this.buildType,
        valid: this.buildValid,
        reason: this.buildReason,
      },
      combat: {
        stealthDetected: detected,
        nearestEnemyName: nearestEnemy?.name ?? null,
        nearestEnemyHp: nearestEnemy?.hp ?? 0,
        nearestEnemyMaxHp: nearestEnemy?.maxHp ?? 100,
        hitMarkerTimer: this.hitMarkerTimer,
        damageFlash: this.damageFlash,
        activeTargetId: nearestEnemy?.id ?? null,
      },
      interactPrompt: this.interactPrompt,
      activeDialogue: this.activeDialogue,
      activeMarketId: this.activeMarketId,
      factions: this.factions,
      quests: this.quests,
      markets: this.markets,
      npcs: this.npcs.map((n) => ({
        id: n.id,
        name: n.name,
        role: n.role,
        faction: n.faction,
        archetype: n.archetype,
        x: n.x,
        z: n.z,
        alive: n.alive,
        routine: n.routine,
        hp: n.hp,
        maxHp: n.maxHp,
        awareness: n.awareness,
      })),
      events: this.events,
      settings: this.settings,
      ending: this.ending,
      activeQuestTitle: activeQuest?.title ?? null,
      activeQuestObjective: nextObj?.text ?? null,
      activeQuestTarget: questTarget,
      fpsEstimate: this.fpsEstimate,
    });
  }

  getAssetManager(): AssetManager {
    return this.assetManager;
  }

  getAssetPipelineStats(): AssetStats {
    return this.assetManager.getStats();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('blur', this.boundBlur);
    document.removeEventListener('visibilitychange', this.boundVisChange);
    this.renderer.domElement.removeEventListener('mousedown', this.boundMouseDown);
    window.removeEventListener('mouseup', this.boundMouseUp);
    window.removeEventListener('mousemove', this.boundMouseMove);
    this.renderer.domElement.removeEventListener('wheel', this.boundWheel);
    this.renderer.domElement.removeEventListener('contextmenu', this.boundContextMenu);
    this.assetManager.dispose();
    this.textures.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

export { getBiomeAt, BIOME_META, getTerrainHeight };
