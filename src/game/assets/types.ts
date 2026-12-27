import type * as THREE from 'three';
import type { EnemyArchetype, FactionId, NpcEntityState } from '../types';

export type AssetCategory =
  | 'characters'
  | 'vegetation'
  | 'environment'
  | 'structures'
  | 'props'
  | 'animations'
  | 'textures'
  | 'materials';

export type AssetFormat = 'glb' | 'gltf' | 'texture' | 'material';

export type AssetLoadStatus = 'unloaded' | 'loading' | 'loaded' | 'error';

export type TextureColorRole = 'color' | 'data';

export interface LodLevelSpec {
  /** Maximum distance (meters) from camera before switching to the next LOD. */
  distance: number;
  /** Asset ID registered in the manifest for this LOD level. */
  assetId?: string;
  /** Optional relative triangle detail hint (0..1) for procedural fallbacks. */
  detailRatio?: number;
}

export interface AssetEntry {
  id: string;
  category: AssetCategory;
  format: AssetFormat;
  /** Path relative to basePath (e.g. "characters/survivor.glb") or root-relative "/assets/...". */
  url: string;
  /** Optional alternate URL to try if the primary asset fails to load. */
  fallbackUrl?: string;
  /** Optional scale multiplier applied uniformly when instantiating clones. */
  defaultScale?: number;
  /** Optional Y-offset (meters) to seat the asset flush on terrain. */
  groundOffset?: number;
  /** Default shadow flags applied to meshes inside this asset. */
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Whether textures in this entry carry sRGB color or linear data. */
  colorRole?: TextureColorRole;
  /** If true, this asset is queued for lazy on-demand loading rather than eager preload. */
  lazy?: boolean;
  /** Optional LOD definitions for this asset. */
  lodLevels?: LodLevelSpec[];
  /** Optional tags for filtering or batch preload. */
  tags?: string[];
}

export interface MaterialPresetDef {
  id: string;
  color?: string | number;
  roughness?: number;
  metalness?: number;
  envMapIntensity?: number;
  alphaTest?: number;
  transparent?: boolean;
  opacity?: number;
  doubleSided?: boolean;
  emissive?: string | number;
  emissiveIntensity?: number;
  /** Optional texture asset IDs registered in the manifest. */
  mapAssetId?: string;
  normalMapAssetId?: string;
  roughnessMapAssetId?: string;
  metalnessMapAssetId?: string;
  aoMapAssetId?: string;
  emissiveMapAssetId?: string;
  /** Upgrade to MeshPhysicalMaterial when clearcoat/ior/transmission are needed. */
  physical?: boolean;
  clearcoat?: number;
  clearcoatRoughness?: number;
}

export type CharacterAnimationState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sprint'
  | 'crouch'
  | 'jump'
  | 'fall'
  | 'swim'
  | 'climb'
  | 'melee'
  | 'ranged'
  | 'reload'
  | 'hurt'
  | 'death';

export type CharacterAttachmentSlot =
  | 'right_hand'
  | 'left_hand'
  | 'back'
  | 'head'
  | 'chest'
  | 'belt'
  | 'hip_left'
  | 'hip_right';

export interface CharacterAnimationSet {
  id: string;
  /** Optional standalone GLB/GLTF animation pack asset ID. */
  sourceAssetId?: string;
  /** Maps canonical gameplay animation states to ordered clip name aliases. */
  clipAliases: Partial<Record<CharacterAnimationState, string[]>>;
  /** Optional playback speed multipliers per canonical state. */
  speedScales?: Partial<Record<CharacterAnimationState, number>>;
  /** States that play once and clamp on finish instead of looping. */
  oneShotStates?: CharacterAnimationState[];
}

export interface CharacterAppearanceDef {
  id: string;
  label: string;
  /** Keep 'procedural' until verified GLB character rigs are added in Stage 2. */
  source: 'procedural' | 'gltf';
  /** Registered asset ID for source: 'gltf'. */
  modelAssetId?: string;
  /** Shared animation set ID to bind when using a GLTF skeletal character. */
  animationSetId?: string;
  /** Optional primary/accent hex tint colors (used by procedural rigs or tintable meshes). */
  primaryColor: number;
  accentColor: number;
  /** Optional material preset overrides keyed by mesh or material name. */
  materialOverrides?: Record<string, string>;
  /** Target standing height in meters (defaults to 1.82m adult human). */
  targetHeightMeters?: number;
  scale?: number;
  /** Optional custom bone name overrides per attachment slot. */
  boneSlotOverrides?: Partial<Record<CharacterAttachmentSlot, string[]>>;
}

export interface AttachmentSpec {
  id: string;
  slot: CharacterAttachmentSlot;
  /** Registered GLB/GLTF prop/weapon asset ID, or supply `object` directly. */
  assetId?: string;
  object?: THREE.Object3D;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number | [number, number, number];
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Optional bone name override if this rig uses non-standard socket naming. */
  boneNames?: string[];
}

export interface NpcModelVariation {
  id: string;
  role: NpcEntityState['role'];
  faction: FactionId;
  archetype?: EnemyArchetype;
  /** Pool of CharacterAppearanceDef IDs chosen deterministically per NPC ID. */
  appearancePool: string[];
  /** Optional default equipment/weapon attachments for this variation. */
  defaultAttachments?: Array<{
    slot: CharacterAttachmentSlot;
    assetId: string;
  }>;
}

export type EnvironmentAssetCategory =
  | 'tree'
  | 'grass'
  | 'bush'
  | 'rock'
  | 'building'
  | 'furniture'
  | 'industrial'
  | 'vehicle'
  | 'prop';

export interface EnvironmentAssetSpec {
  id: string;
  category: EnvironmentAssetCategory;
  /** Optional manifest asset ID; when missing or unavailable, falls back to procedural builder. */
  assetId?: string;
  /** Enable InstancedMesh batching for repeated foliage/rocks/props. */
  instanced?: boolean;
  maxInstances?: number;
  lodLevels?: LodLevelSpec[];
  collisionRadius?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  frustumCulled?: boolean;
  groundOffset?: number;
  /** Subtle random scale variation (+/- fraction, e.g. 0.15 = +/-15%). */
  scaleJitter?: number;
}

export interface AssetManifest {
  version: number;
  basePath: string;
  assets: AssetEntry[];
  materials: MaterialPresetDef[];
  characterAppearances: CharacterAppearanceDef[];
  animationSets: CharacterAnimationSet[];
  npcVariations: NpcModelVariation[];
  environmentSpecs: EnvironmentAssetSpec[];
}

export interface AssetLoadError {
  id: string;
  url: string;
  message: string;
  timestamp: number;
  retried: number;
}

export interface AssetLoadProgress {
  loaded: number;
  total: number;
  failed: number;
  inFlight: number;
  /** Normalized 0..1 completion ratio. */
  ratio: number;
  activeUrl: string | null;
  phase: 'idle' | 'loading' | 'complete' | 'error';
}

export interface ModelLoadOptions {
  /** Override manifest URL. */
  url?: string;
  /** Optional category tag for stats and batch management. */
  category?: AssetCategory;
  /** Request timeout in milliseconds (default 15000). */
  timeoutMs?: number;
  /** Retry count for transient failures (default 1). */
  retries?: number;
  /** Call clip.optimize() on extracted AnimationClips (default true). */
  optimizeAnimations?: boolean;
  /** Apply shadow defaults on every mesh inside the loaded model. */
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Apply frustum culling flag across meshes (default true). */
  frustumCulled?: boolean;
}

export interface TextureLoadOptions {
  colorRole?: TextureColorRole;
  wrapS?: THREE.Wrapping;
  wrapT?: THREE.Wrapping;
  repeat?: [number, number];
  anisotropy?: number;
  flipY?: boolean;
  generateMipmaps?: boolean;
  timeoutMs?: number;
}

export interface CloneModelOptions {
  /** Clone materials per instance so tint/hit-flash changes stay isolated. */
  cloneMaterials?: boolean;
  /** Clone geometries per instance (usually false so GPU buffers are reused). */
  cloneGeometry?: boolean;
  /** Uniform scale multiplier applied to the cloned root. */
  scale?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  frustumCulled?: boolean;
}

export interface LoadedModelAsset {
  id: string;
  url: string;
  category: AssetCategory;
  /** Template root kept inside cache; never mount directly—use AssetManager.cloneModel(). */
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  /** True if the scene contains at least one THREE.SkinnedMesh (uses SkeletonUtils cloning). */
  hasSkinnedMesh: boolean;
  meshCount: number;
  triangleCount: number;
  loadedAt: number;
  /** Ownership metadata for safe reference-aware disposal. */
  refCount: number;
  isFallback: false;
}

export interface AssetStats {
  manifestAssetCount: number;
  cachedModels: number;
  cachedTextures: number;
  cachedMaterials: number;
  cachedAnimations: number;
  inFlightModels: number;
  inFlightTextures: number;
  deduplicatedRequests: number;
  errorCount: number;
  activeClones: number;
  fallbackCount: number;
}
