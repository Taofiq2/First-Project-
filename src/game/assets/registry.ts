import type { EnemyArchetype, FactionId, NpcEntityState } from '../types';
import type {
  AssetEntry,
  AssetLoadProgress,
  AssetManifest,
  LodLevelSpec,
  NpcModelVariation,
} from './types';

export const VALID_MODEL_EXTENSIONS = ['.glb', '.gltf'] as const;
export const VALID_TEXTURE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.ktx2', '.hdr', '.exr'] as const;

export const DEFAULT_BASE_PATH = '/assets';

export function createEmptyManifest(basePath = DEFAULT_BASE_PATH): AssetManifest {
  return {
    version: 1,
    basePath,
    assets: [],
    materials: [],
    characterAppearances: [],
    animationSets: [],
    npcVariations: [],
    environmentSpecs: [],
  };
}

/** Rejects remote URLs and path traversal attempts when resolving local asset paths. */
export function isRemoteUrl(url: string): boolean {
  return /^(?:https?:|data:|blob:|\/\/)/i.test(url.trim());
}

export function hasValidModelExtension(url: string): boolean {
  const clean = url.split('?')[0].split('#')[0].toLowerCase();
  return VALID_MODEL_EXTENSIONS.some((ext) => clean.endsWith(ext));
}

export function hasValidTextureExtension(url: string): boolean {
  const clean = url.split('?')[0].split('#')[0].toLowerCase();
  return VALID_TEXTURE_EXTENSIONS.some((ext) => clean.endsWith(ext));
}

/**
 * Normalizes a local asset path relative to `basePath` (default `/assets`).
 * Throws if path traversal (`..`) or a disallowed remote URL is supplied.
 */
export function normalizeAssetUrl(rawUrl: string, basePath = DEFAULT_BASE_PATH): string {
  const trimmed = rawUrl.trim().replace(/\\/g, '/');
  if (!trimmed) {
    throw new Error('Asset URL cannot be empty.');
  }
  if (isRemoteUrl(trimmed)) {
    throw new Error(`Remote asset URLs are not allowed in Stage 1 local pipeline: "${trimmed}"`);
  }
  if (trimmed.includes('..')) {
    throw new Error(`Asset URL must not contain path traversal segments: "${trimmed}"`);
  }

  const normalizedBase = '/' + basePath.replace(/^\/+|\/+$/g, '');
  if (trimmed.startsWith('/')) {
    return trimmed.replace(/\/{2,}/g, '/');
  }
  return `${normalizedBase}/${trimmed.replace(/^\/+/, '')}`.replace(/\/{2,}/g, '/');
}

export function sortLodLevels(levels: LodLevelSpec[]): LodLevelSpec[] {
  return [...levels]
    .filter((l) => Number.isFinite(l.distance) && l.distance >= 0)
    .sort((a, b) => a.distance - b.distance);
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateAssetEntry(entry: AssetEntry, basePath = DEFAULT_BASE_PATH): ValidationResult {
  const errors: string[] = [];

  if (!entry.id || !/^[a-zA-Z0-9._-]+$/.test(entry.id)) {
    errors.push(`Invalid asset id "${entry.id}". Use alphanumeric, '.', '_', or '-'.`);
  }

  try {
    const resolved = normalizeAssetUrl(entry.url, basePath);
    if ((entry.format === 'glb' || entry.format === 'gltf') && !hasValidModelExtension(resolved)) {
      errors.push(`Model asset "${entry.id}" must reference a .glb or .gltf file (got "${entry.url}").`);
    }
    if (entry.format === 'texture' && !hasValidTextureExtension(resolved)) {
      errors.push(`Texture asset "${entry.id}" has unsupported extension "${entry.url}".`);
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  if (entry.fallbackUrl) {
    try {
      normalizeAssetUrl(entry.fallbackUrl, basePath);
    } catch (err) {
      errors.push(`Invalid fallbackUrl for "${entry.id}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (entry.defaultScale !== undefined && (!Number.isFinite(entry.defaultScale) || entry.defaultScale <= 0)) {
    errors.push(`Asset "${entry.id}" defaultScale must be a positive finite number.`);
  }

  if (entry.lodLevels && entry.lodLevels.length > 0) {
    for (const lod of entry.lodLevels) {
      if (!Number.isFinite(lod.distance) || lod.distance < 0) {
        errors.push(`Asset "${entry.id}" contains invalid LOD distance: ${lod.distance}`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export function validateManifest(manifest: AssetManifest): ValidationResult {
  const errors: string[] = [];
  const seenIds = new Set<string>();

  if (!manifest || typeof manifest !== 'object') {
    return { valid: false, errors: ['Manifest must be an object.'] };
  }
  if (!Array.isArray(manifest.assets)) {
    errors.push('Manifest assets must be an array.');
    return { valid: false, errors };
  }

  for (const entry of manifest.assets) {
    if (seenIds.has(entry.id)) {
      errors.push(`Duplicate asset id in manifest: "${entry.id}".`);
    }
    seenIds.add(entry.id);
    const res = validateAssetEntry(entry, manifest.basePath || DEFAULT_BASE_PATH);
    errors.push(...res.errors);
  }

  return { valid: errors.length === 0, errors };
}

function normalizeClipKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Matches available GLTF AnimationClip names against preferred alias lists
 * (case- and separator-insensitive, exact match preferred before substring match).
 */
export function resolveCanonicalClipName(
  availableNames: readonly string[],
  aliases: readonly string[]
): string | null {
  if (availableNames.length === 0 || aliases.length === 0) return null;

  const normalized = availableNames.map((raw) => ({ raw, key: normalizeClipKey(raw) }));

  for (const alias of aliases) {
    const target = normalizeClipKey(alias);
    const exact = normalized.find((c) => c.key === target);
    if (exact) return exact.raw;
  }

  for (const alias of aliases) {
    const target = normalizeClipKey(alias);
    if (target.length < 3) continue;
    const partial = normalized.find((c) => c.key.includes(target));
    if (partial) return partial.raw;
  }

  return null;
}

function stableHash(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

/**
 * Deterministically chooses a matching NpcModelVariation and appearance ID
 * for a given NPC without randomness jitter across reloads.
 */
export function selectNpcVariation(
  variations: readonly NpcModelVariation[],
  npcId: string,
  faction: FactionId,
  role: NpcEntityState['role'],
  archetype?: EnemyArchetype
): { variation: NpcModelVariation; appearanceId: string } | null {
  const candidates = variations.filter(
    (v) =>
      v.appearancePool.length > 0 &&
      v.role === role &&
      v.faction === faction &&
      (v.archetype === undefined || v.archetype === archetype)
  );
  const fallbackCandidates =
    candidates.length > 0
      ? candidates
      : variations.filter((v) => v.appearancePool.length > 0 && v.role === role);

  if (fallbackCandidates.length === 0) return null;

  const h = stableHash(npcId);
  const variation = fallbackCandidates[h % fallbackCandidates.length];
  const appearanceId = variation.appearancePool[Math.floor(h / 7) % variation.appearancePool.length];
  return { variation, appearanceId };
}

/** Pure progress tracker decoupled from Three.js for predictable UI & unit testing. */
export class AssetProgressTracker {
  private total = 0;
  private loaded = 0;
  private failed = 0;
  private inFlight = 0;
  private activeUrl: string | null = null;
  private listeners = new Set<(progress: AssetLoadProgress) => void>();

  onChange(listener: (progress: AssetLoadProgress) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  begin(url: string): void {
    this.total += 1;
    this.inFlight += 1;
    this.activeUrl = url;
    this.emit();
  }

  succeed(url: string): void {
    this.loaded += 1;
    this.inFlight = Math.max(0, this.inFlight - 1);
    if (this.activeUrl === url) this.activeUrl = null;
    this.emit();
  }

  fail(url: string): void {
    this.failed += 1;
    this.inFlight = Math.max(0, this.inFlight - 1);
    if (this.activeUrl === url) this.activeUrl = null;
    this.emit();
  }

  reset(): void {
    this.total = 0;
    this.loaded = 0;
    this.failed = 0;
    this.inFlight = 0;
    this.activeUrl = null;
    this.emit();
  }

  snapshot(): AssetLoadProgress {
    const done = this.loaded + this.failed;
    const ratio = this.total === 0 ? 1 : Math.min(1, done / this.total);
    let phase: AssetLoadProgress['phase'] = 'idle';
    if (this.inFlight > 0) phase = 'loading';
    else if (this.total > 0 && this.failed === this.total) phase = 'error';
    else if (this.total > 0 && done >= this.total) phase = 'complete';

    return {
      loaded: this.loaded,
      total: this.total,
      failed: this.failed,
      inFlight: this.inFlight,
      ratio,
      activeUrl: this.activeUrl,
      phase,
    };
  }

  private emit(): void {
    const snap = this.snapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}
