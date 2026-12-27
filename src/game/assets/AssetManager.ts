import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  AssetProgressTracker,
  DEFAULT_BASE_PATH,
  createEmptyManifest,
  normalizeAssetUrl,
  resolveCanonicalClipName,
  validateAssetEntry,
  validateManifest,
} from './registry';
import type {
  AssetCategory,
  AssetEntry,
  AssetLoadError,
  AssetLoadProgress,
  AssetLoadStatus,
  AssetManifest,
  AssetStats,
  CloneModelOptions,
  EnvironmentAssetCategory,
  LoadedModelAsset,
  MaterialPresetDef,
  ModelLoadOptions,
  TextureLoadOptions,
} from './types';

export interface AssetManagerOptions {
  basePath?: string;
  maxAnisotropy?: number;
  manifest?: AssetManifest;
  onProgress?: (progress: AssetLoadProgress) => void;
  onError?: (error: AssetLoadError) => void;
}

const SHARED_TEXTURE_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'bumpMap',
  'alphaMap',
  'displacementMap',
  'lightMap',
  'envMap',
] as const;

function countSceneStats(root: THREE.Object3D): {
  hasSkinnedMesh: boolean;
  meshCount: number;
  triangleCount: number;
} {
  let hasSkinnedMesh = false;
  let meshCount = 0;
  let triangleCount = 0;

  root.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      hasSkinnedMesh = true;
    }
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      meshCount += 1;
      const geo = mesh.geometry;
      if (geo) {
        if (geo.index) {
          triangleCount += geo.index.count / 3;
        } else if (geo.attributes.position) {
          triangleCount += geo.attributes.position.count / 3;
        }
      }
    }
  });

  return {
    hasSkinnedMesh,
    meshCount,
    triangleCount: Math.round(triangleCount),
  };
}

function disposeObjectSubtree(
  root: THREE.Object3D,
  disposeGeometry: boolean,
  disposeMaterials: boolean,
  disposeTextures: boolean
): void {
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  const seenTexs = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;

    if (disposeGeometry && mesh.geometry && !seenGeos.has(mesh.geometry)) {
      seenGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }

    if (disposeMaterials && mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (seenMats.has(mat)) continue;
        seenMats.add(mat);
        if (disposeTextures) {
          for (const key of SHARED_TEXTURE_KEYS) {
            const tex = (mat as unknown as Record<string, unknown>)[key];
            if (tex instanceof THREE.Texture && !seenTexs.has(tex)) {
              seenTexs.add(tex);
              tex.dispose();
            }
          }
        }
        mat.dispose();
      }
    }
  });
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  if (timeoutMs <= 0) return promise;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out loading ${label} after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Central Three.js 0.188 GLB/GLTF, animation, texture, and material manager.
 * Guarantees deduplicated inflight loading, strict fallback separation, SkeletonUtils cloning
 * for rigged characters, and safe shared-vs-owned disposal.
 */
export class AssetManager {
  private readonly basePath: string;
  private readonly maxAnisotropy: number;
  private readonly loadingManager: THREE.LoadingManager;
  private readonly gltfLoader: GLTFLoader;
  private readonly textureLoader: THREE.TextureLoader;
  private readonly progress = new AssetProgressTracker();

  private manifest: AssetManifest;
  private readonly registry = new Map<string, AssetEntry>();

  private readonly modelCache = new Map<string, LoadedModelAsset>();
  private readonly urlToModelId = new Map<string, string>();
  private readonly textureCache = new Map<string, THREE.Texture>();
  private readonly urlToTextureId = new Map<string, string>();
  private readonly materialCache = new Map<string, THREE.Material>();
  private readonly animationCache = new Map<string, THREE.AnimationClip[]>();

  private readonly inflightModels = new Map<string, Promise<LoadedModelAsset>>();
  private readonly inflightTextures = new Map<string, Promise<THREE.Texture>>();

  private readonly statusById = new Map<string, AssetLoadStatus>();
  private readonly errors = new Map<string, AssetLoadError>();
  private readonly errorListeners = new Set<(err: AssetLoadError) => void>();

  private deduplicatedRequests = 0;
  private activeClones = 0;
  private fallbackCount = 0;
  private disposed = false;

  constructor(options: AssetManagerOptions = {}) {
    this.basePath = options.basePath ?? options.manifest?.basePath ?? DEFAULT_BASE_PATH;
    this.maxAnisotropy = Math.max(1, options.maxAnisotropy ?? 1);
    this.manifest = createEmptyManifest(this.basePath);

    THREE.Cache.enabled = true;

    this.loadingManager = new THREE.LoadingManager();
    this.gltfLoader = new GLTFLoader(this.loadingManager);
    this.textureLoader = new THREE.TextureLoader(this.loadingManager);

    if (options.onProgress) {
      this.progress.onChange(options.onProgress);
    }
    if (options.onError) {
      this.errorListeners.add(options.onError);
    }
    if (options.manifest) {
      this.setManifest(options.manifest);
    }
  }

  // ===== Manifest & Registry =====

  getManifest(): AssetManifest {
    return this.manifest;
  }

  setManifest(manifest: AssetManifest): { valid: boolean; errors: string[] } {
    const validation = validateManifest(manifest);
    this.manifest = manifest;
    this.registry.clear();
    for (const entry of manifest.assets) {
      this.registry.set(entry.id, entry);
      if (!this.statusById.has(entry.id)) {
        this.statusById.set(entry.id, 'unloaded');
      }
    }
    return validation;
  }

  registerAsset(entry: AssetEntry): { valid: boolean; errors: string[] } {
    const res = validateAssetEntry(entry, this.basePath);
    if (res.valid) {
      this.registry.set(entry.id, entry);
      if (!this.statusById.has(entry.id)) {
        this.statusById.set(entry.id, 'unloaded');
      }
    }
    return res;
  }

  getEntry(id: string): AssetEntry | undefined {
    return this.registry.get(id);
  }

  async loadManifest(url = `${this.basePath}/manifest.json`): Promise<AssetManifest> {
    const normalized = normalizeAssetUrl(url, this.basePath);
    const response = await fetch(normalized);
    if (!response.ok) {
      throw new Error(`Failed to fetch manifest (${response.status}): ${normalized}`);
    }
    const parsed = (await response.json()) as AssetManifest;
    const validation = this.setManifest(parsed);
    if (!validation.valid) {
      console.warn('[AssetManager] Manifest validation warnings:', validation.errors);
    }
    return parsed;
  }

  // ===== Progress & Diagnostics =====

  onProgress(listener: (progress: AssetLoadProgress) => void): () => void {
    return this.progress.onChange(listener);
  }

  onError(listener: (error: AssetLoadError) => void): () => void {
    this.errorListeners.add(listener);
    return () => {
      this.errorListeners.delete(listener);
    };
  }

  getProgress(): AssetLoadProgress {
    return this.progress.snapshot();
  }

  getAssetStatus(id: string): AssetLoadStatus {
    return this.statusById.get(id) ?? 'unloaded';
  }

  /** Strictly returns true only when a real GLB/GLTF/texture asset loaded and is cached. */
  isLoaded(id: string): boolean {
    const model = this.modelCache.get(id);
    if (model && !model.isFallback) return true;
    return this.textureCache.has(id);
  }

  getErrors(): AssetLoadError[] {
    return Array.from(this.errors.values());
  }

  getStats(): AssetStats {
    return {
      manifestAssetCount: this.registry.size,
      cachedModels: this.modelCache.size,
      cachedTextures: this.textureCache.size,
      cachedMaterials: this.materialCache.size,
      cachedAnimations: this.animationCache.size,
      inFlightModels: this.inflightModels.size,
      inFlightTextures: this.inflightTextures.size,
      deduplicatedRequests: this.deduplicatedRequests,
      errorCount: this.errors.size,
      activeClones: this.activeClones,
      fallbackCount: this.fallbackCount,
    };
  }

  // ===== GLB / GLTF Loading with Caching & Deduplication =====

  async loadModel(id: string, options: ModelLoadOptions = {}): Promise<LoadedModelAsset> {
    if (this.disposed) {
      throw new Error(`AssetManager has been disposed; cannot load "${id}".`);
    }

    const cached = this.modelCache.get(id);
    if (cached) {
      this.deduplicatedRequests += 1;
      return cached;
    }

    const entry = this.registry.get(id);
    const rawUrl = options.url ?? entry?.url;
    if (!rawUrl) {
      throw new Error(`Asset "${id}" is not registered in manifest and no URL was provided.`);
    }

    const normalizedUrl = normalizeAssetUrl(rawUrl, this.basePath);

    // Check URL-level cache so aliases pointing to the same file never reload twice
    const existingIdForUrl = this.urlToModelId.get(normalizedUrl);
    if (existingIdForUrl && this.modelCache.has(existingIdForUrl)) {
      const shared = this.modelCache.get(existingIdForUrl)!;
      this.modelCache.set(id, shared);
      this.statusById.set(id, 'loaded');
      this.deduplicatedRequests += 1;
      return shared;
    }

    // Deduplicate concurrent in-flight loads by normalized URL
    const existingPromise = this.inflightModels.get(normalizedUrl);
    if (existingPromise) {
      this.deduplicatedRequests += 1;
      const result = await existingPromise;
      this.modelCache.set(id, result);
      this.statusById.set(id, 'loaded');
      return result;
    }

    const category = options.category ?? entry?.category ?? 'props';
    const timeoutMs = options.timeoutMs ?? 15000;
    const retries = Math.max(0, options.retries ?? 1);
    const optimizeAnims = options.optimizeAnimations ?? true;
    const castShadow = options.castShadow ?? entry?.castShadow ?? true;
    const receiveShadow = options.receiveShadow ?? entry?.receiveShadow ?? true;
    const frustumCulled = options.frustumCulled ?? true;

    this.statusById.set(id, 'loading');
    this.progress.begin(normalizedUrl);

    const loadTask = (async (): Promise<LoadedModelAsset> => {
      let lastErr: unknown;
      let attempt = 0;

      const candidateUrls = [normalizedUrl];
      if (entry?.fallbackUrl) {
        candidateUrls.push(normalizeAssetUrl(entry.fallbackUrl, this.basePath));
      }

      for (const candidateUrl of candidateUrls) {
        for (let r = 0; r <= retries; r++) {
          attempt += 1;
          try {
            const gltf = await withTimeout(
              this.fetchGltf(candidateUrl),
              timeoutMs,
              candidateUrl
            );
            const asset = this.ingestGltf(
              id,
              candidateUrl,
              category,
              gltf,
              optimizeAnims,
              castShadow,
              receiveShadow,
              frustumCulled
            );
            this.modelCache.set(id, asset);
            this.urlToModelId.set(normalizedUrl, id);
            if (asset.animations.length > 0) {
              this.animationCache.set(id, asset.animations);
            }
            this.errors.delete(id);
            this.statusById.set(id, 'loaded');
            this.progress.succeed(normalizedUrl);
            return asset;
          } catch (err) {
            lastErr = err;
          }
        }
      }

      const loadError: AssetLoadError = {
        id,
        url: normalizedUrl,
        message: lastErr instanceof Error ? lastErr.message : String(lastErr),
        timestamp: Date.now(),
        retried: Math.max(0, attempt - 1),
      };
      this.errors.set(id, loadError);
      this.statusById.set(id, 'error');
      this.progress.fail(normalizedUrl);
      for (const listener of this.errorListeners) {
        listener(loadError);
      }
      throw new Error(`Failed to load model "${id}" (${normalizedUrl}): ${loadError.message}`);
    })();

    this.inflightModels.set(normalizedUrl, loadTask);
    try {
      return await loadTask;
    } finally {
      this.inflightModels.delete(normalizedUrl);
    }
  }

  /**
   * Loads a model if available; otherwise returns a clearly flagged procedural fallback
   * (`isFallback: true`) without falsely marking the asset as loaded.
   */
  async loadModelWithFallback<T extends THREE.Object3D>(
    id: string,
    fallbackFactory: () => T,
    options: ModelLoadOptions & CloneModelOptions = {}
  ): Promise<{ object: THREE.Object3D; isFallback: boolean; asset?: LoadedModelAsset }> {
    const entry = this.registry.get(id);
    if (!entry && !options.url) {
      this.fallbackCount += 1;
      const fallback = fallbackFactory();
      fallback.userData.assetId = id;
      fallback.userData.isFallback = true;
      return { object: fallback, isFallback: true };
    }

    try {
      const asset = await this.loadModel(id, options);
      const clone = this.cloneModel(id, options);
      return { object: clone, isFallback: false, asset };
    } catch {
      this.fallbackCount += 1;
      const fallback = fallbackFactory();
      fallback.userData.assetId = id;
      fallback.userData.isFallback = true;
      return { object: fallback, isFallback: true };
    }
  }

  /** Lazy loader convenience wrapper for on-demand zone/prop loading. */
  async loadLazy(id: string): Promise<LoadedModelAsset | null> {
    if (!this.registry.has(id)) return null;
    try {
      return await this.loadModel(id);
    } catch {
      return null;
    }
  }

  /** Preload all non-lazy models/textures in the manifest or filter by category. */
  async preloadCategory(category: AssetCategory): Promise<{ loaded: string[]; failed: string[] }> {
    const loaded: string[] = [];
    const failed: string[] = [];
    const entries = Array.from(this.registry.values()).filter(
      (e) => e.category === category && !e.lazy
    );
    await Promise.all(
      entries.map(async (entry) => {
        try {
          if (entry.format === 'texture') {
            await this.loadTexture(entry.id);
          } else if (entry.format === 'glb' || entry.format === 'gltf') {
            await this.loadModel(entry.id);
          }
          loaded.push(entry.id);
        } catch {
          failed.push(entry.id);
        }
      })
    );
    return { loaded, failed };
  }

  async preloadManifest(includeLazy = false): Promise<{ loaded: string[]; failed: string[] }> {
    const loaded: string[] = [];
    const failed: string[] = [];
    const entries = Array.from(this.registry.values()).filter((e) => includeLazy || !e.lazy);
    await Promise.all(
      entries.map(async (entry) => {
        try {
          if (entry.format === 'texture') {
            await this.loadTexture(entry.id);
          } else if (entry.format === 'glb' || entry.format === 'gltf') {
            await this.loadModel(entry.id);
          }
          loaded.push(entry.id);
        } catch {
          failed.push(entry.id);
        }
      })
    );
    return { loaded, failed };
  }

  private fetchGltf(url: string): Promise<GLTF> {
    return new Promise((resolve, reject) => {
      this.gltfLoader.load(url, resolve, undefined, reject);
    });
  }

  private ingestGltf(
    id: string,
    url: string,
    category: AssetCategory,
    gltf: GLTF,
    optimizeAnimations: boolean,
    castShadow: boolean,
    receiveShadow: boolean,
    frustumCulled: boolean
  ): LoadedModelAsset {
    const scene = gltf.scene;
    scene.userData.assetId = id;
    scene.userData.isAssetTemplate = true;

    scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = castShadow;
        mesh.receiveShadow = receiveShadow;
        mesh.frustumCulled = frustumCulled;

        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (mat instanceof THREE.MeshStandardMaterial) {
            // Keep matte surfaces grounded and avoid overly shiny ambient blowouts
            if (mat.envMapIntensity === 1) {
              mat.envMapIntensity = mat.metalness > 0.45 ? 0.85 : 0.42;
            }
            if (mat.map) {
              mat.map.anisotropy = Math.min(this.maxAnisotropy, 8);
            }
          }
        }
      }
    });

    const animations = gltf.animations.map((clip) => {
      const c = clip.clone();
      if (optimizeAnimations) c.optimize();
      return c;
    });

    const { hasSkinnedMesh, meshCount, triangleCount } = countSceneStats(scene);

    return {
      id,
      url,
      category,
      scene,
      animations,
      hasSkinnedMesh,
      meshCount,
      triangleCount,
      loadedAt: Date.now(),
      refCount: 0,
      isFallback: false,
    };
  }

  // ===== Cloning (SkinnedMesh-safe via SkeletonUtils) =====

  getCachedModel(id: string): LoadedModelAsset | undefined {
    return this.modelCache.get(id);
  }

  cloneModel(id: string, options: CloneModelOptions = {}): THREE.Group {
    const asset = this.modelCache.get(id);
    if (!asset) {
      throw new Error(`Model "${id}" is not cached. Load it first via loadModel("${id}").`);
    }

    const cloned = asset.hasSkinnedMesh
      ? (SkeletonUtils.clone(asset.scene) as THREE.Group)
      : asset.scene.clone(true);

    const clonedMaterials = new Set<THREE.Material>();
    const clonedGeometries = new Set<THREE.BufferGeometry>();

    cloned.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;

      if (options.castShadow !== undefined) mesh.castShadow = options.castShadow;
      if (options.receiveShadow !== undefined) mesh.receiveShadow = options.receiveShadow;
      if (options.frustumCulled !== undefined) mesh.frustumCulled = options.frustumCulled;

      if (options.cloneGeometry && mesh.geometry) {
        const g = mesh.geometry.clone();
        mesh.geometry = g;
        clonedGeometries.add(g);
      }

      if (options.cloneMaterials && mesh.material) {
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => {
            const cm = m.clone();
            clonedMaterials.add(cm);
            return cm;
          });
        } else {
          const cm = mesh.material.clone();
          mesh.material = cm;
          clonedMaterials.add(cm);
        }
      }
    });

    const scale = options.scale ?? this.registry.get(id)?.defaultScale;
    if (scale !== undefined) {
      cloned.scale.multiplyScalar(scale);
    }

    cloned.userData.assetId = id;
    cloned.userData.isFallback = false;
    cloned.userData.isAssetTemplate = false;
    cloned.userData.ownsMaterials = options.cloneMaterials === true;
    cloned.userData.ownsGeometries = options.cloneGeometry === true;

    asset.refCount += 1;
    this.activeClones += 1;

    return cloned;
  }

  /** Creates a clearly tagged wireframe/matte procedural stand-in when an asset is missing. */
  createFallbackMesh(category: EnvironmentAssetCategory | 'character' = 'prop'): THREE.Group {
    const group = new THREE.Group();
    let geo: THREE.BufferGeometry;
    let color = 0x6f7378;

    switch (category) {
      case 'character':
        geo = new THREE.CapsuleGeometry(0.28, 1.24, 6, 10);
        color = 0x6c7a6e;
        break;
      case 'tree':
        geo = new THREE.ConeGeometry(1.1, 4.4, 7);
        color = 0x3b593c;
        break;
      case 'grass':
      case 'bush':
        geo = new THREE.DodecahedronGeometry(0.55, 0);
        color = 0x4b6a41;
        break;
      case 'rock':
        geo = new THREE.DodecahedronGeometry(0.85, 1);
        color = 0x5c5b59;
        break;
      case 'building':
      case 'industrial':
        geo = new THREE.BoxGeometry(5, 4, 4);
        color = 0x666460;
        break;
      case 'vehicle':
        geo = new THREE.BoxGeometry(1.9, 1.5, 4.4);
        color = 0x6e5c50;
        break;
      case 'furniture':
        geo = new THREE.BoxGeometry(1.4, 0.9, 0.9);
        color = 0x6e553c;
        break;
      default:
        geo = new THREE.BoxGeometry(0.9, 0.9, 0.9);
    }

    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.92,
      metalness: 0.05,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Align bottom flush to y = 0
    geo.computeBoundingBox();
    if (geo.boundingBox) {
      mesh.position.y = -geo.boundingBox.min.y;
    }
    group.add(mesh);
    group.userData.isFallback = true;
    group.userData.ownsMaterials = true;
    group.userData.ownsGeometries = true;
    return group;
  }

  // ===== Animation Access =====

  getAnimations(assetId: string): THREE.AnimationClip[] {
    return this.animationCache.get(assetId) ?? [];
  }

  getAnimationClip(assetId: string, name: string): THREE.AnimationClip | null {
    const clips = this.animationCache.get(assetId);
    if (!clips) return null;
    return THREE.AnimationClip.findByName(clips, name) ?? null;
  }

  findAnimationClipByAliases(assetId: string, aliases: readonly string[]): THREE.AnimationClip | null {
    const clips = this.animationCache.get(assetId);
    if (!clips || clips.length === 0) return null;
    const match = resolveCanonicalClipName(
      clips.map((c) => c.name),
      aliases
    );
    return match ? THREE.AnimationClip.findByName(clips, match) ?? null : null;
  }

  // ===== Texture Loading & Caching =====

  async loadTexture(id: string, options: TextureLoadOptions = {}): Promise<THREE.Texture> {
    if (this.disposed) {
      throw new Error(`AssetManager has been disposed; cannot load texture "${id}".`);
    }

    const cached = this.textureCache.get(id);
    if (cached) {
      this.deduplicatedRequests += 1;
      return cached;
    }

    const entry = this.registry.get(id);
    const rawUrl = entry?.url;
    if (!rawUrl) {
      throw new Error(`Texture "${id}" is not registered in manifest.`);
    }
    const normalizedUrl = normalizeAssetUrl(rawUrl, this.basePath);

    const existingIdForUrl = this.urlToTextureId.get(normalizedUrl);
    if (existingIdForUrl && this.textureCache.has(existingIdForUrl)) {
      const shared = this.textureCache.get(existingIdForUrl)!;
      this.textureCache.set(id, shared);
      this.statusById.set(id, 'loaded');
      this.deduplicatedRequests += 1;
      return shared;
    }

    const existingPromise = this.inflightTextures.get(normalizedUrl);
    if (existingPromise) {
      this.deduplicatedRequests += 1;
      const tex = await existingPromise;
      this.textureCache.set(id, tex);
      this.statusById.set(id, 'loaded');
      return tex;
    }

    this.statusById.set(id, 'loading');
    this.progress.begin(normalizedUrl);

    const role = options.colorRole ?? entry?.colorRole ?? 'color';
    const task = withTimeout(
      new Promise<THREE.Texture>((resolve, reject) => {
        this.textureLoader.load(normalizedUrl, resolve, undefined, reject);
      }),
      options.timeoutMs ?? 15000,
      normalizedUrl
    )
      .then((tex) => {
        tex.colorSpace = role === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.wrapS = options.wrapS ?? THREE.RepeatWrapping;
        tex.wrapT = options.wrapT ?? THREE.RepeatWrapping;
        if (options.repeat) tex.repeat.set(options.repeat[0], options.repeat[1]);
        tex.anisotropy = Math.min(options.anisotropy ?? this.maxAnisotropy, this.maxAnisotropy);
        if (options.flipY !== undefined) tex.flipY = options.flipY;
        if (options.generateMipmaps !== undefined) tex.generateMipmaps = options.generateMipmaps;
        tex.needsUpdate = true;

        this.textureCache.set(id, tex);
        this.urlToTextureId.set(normalizedUrl, id);
        this.statusById.set(id, 'loaded');
        this.progress.succeed(normalizedUrl);
        return tex;
      })
      .catch((err) => {
        const loadError: AssetLoadError = {
          id,
          url: normalizedUrl,
          message: err instanceof Error ? err.message : String(err),
          timestamp: Date.now(),
          retried: 0,
        };
        this.errors.set(id, loadError);
        this.statusById.set(id, 'error');
        this.progress.fail(normalizedUrl);
        for (const listener of this.errorListeners) {
          listener(loadError);
        }
        throw err;
      });

    this.inflightTextures.set(normalizedUrl, task);
    try {
      return await task;
    } finally {
      this.inflightTextures.delete(normalizedUrl);
    }
  }

  getTexture(id: string): THREE.Texture | undefined {
    return this.textureCache.get(id);
  }

  // ===== Material Registry & Reuse =====

  registerMaterial(id: string, material: THREE.Material): void {
    this.materialCache.set(id, material);
  }

  getMaterial(id: string): THREE.Material | undefined {
    return this.materialCache.get(id);
  }

  async getOrCreateMaterial(preset: MaterialPresetDef): Promise<THREE.Material> {
    const cached = this.materialCache.get(preset.id);
    if (cached) return cached;

    const loadOptTex = async (texId: string | undefined, role: 'color' | 'data') => {
      if (!texId || !this.registry.has(texId)) return undefined;
      try {
        return await this.loadTexture(texId, { colorRole: role });
      } catch {
        return undefined;
      }
    };

    const [map, normalMap, roughnessMap, metalnessMap, aoMap, emissiveMap] = await Promise.all([
      loadOptTex(preset.mapAssetId, 'color'),
      loadOptTex(preset.normalMapAssetId, 'data'),
      loadOptTex(preset.roughnessMapAssetId, 'data'),
      loadOptTex(preset.metalnessMapAssetId, 'data'),
      loadOptTex(preset.aoMapAssetId, 'data'),
      loadOptTex(preset.emissiveMapAssetId, 'color'),
    ]);

    const params: THREE.MeshStandardMaterialParameters = {
      color: preset.color !== undefined ? new THREE.Color(preset.color) : 0xffffff,
      roughness: preset.roughness ?? 0.85,
      metalness: preset.metalness ?? 0.05,
      envMapIntensity: preset.envMapIntensity ?? 0.45,
      ...(preset.alphaTest !== undefined ? { alphaTest: preset.alphaTest } : {}),
      ...(preset.transparent !== undefined ? { transparent: preset.transparent } : {}),
      ...(preset.opacity !== undefined ? { opacity: preset.opacity } : {}),
      ...(preset.doubleSided ? { side: THREE.DoubleSide } : {}),
      ...(preset.emissive !== undefined ? { emissive: new THREE.Color(preset.emissive) } : {}),
      ...(preset.emissiveIntensity !== undefined ? { emissiveIntensity: preset.emissiveIntensity } : {}),
      ...(map ? { map } : {}),
      ...(normalMap ? { normalMap } : {}),
      ...(roughnessMap ? { roughnessMap } : {}),
      ...(metalnessMap ? { metalnessMap } : {}),
      ...(aoMap ? { aoMap } : {}),
      ...(emissiveMap ? { emissiveMap } : {}),
    };

    const material = preset.physical
      ? new THREE.MeshPhysicalMaterial({
          ...params,
          ...(preset.clearcoat !== undefined ? { clearcoat: preset.clearcoat } : {}),
          ...(preset.clearcoatRoughness !== undefined
            ? { clearcoatRoughness: preset.clearcoatRoughness }
            : {}),
        })
      : new THREE.MeshStandardMaterial(params);

    material.name = preset.id;
    this.materialCache.set(preset.id, material);
    return material;
  }

  // ===== Safe Ownership-Aware Resource Disposal =====

  /**
   * Disposes a cloned instance (or fallback mesh) without tearing down shared template
   * geometries or cached textures used by other instances.
   */
  disposeClone(obj: THREE.Object3D): void {
    const ownsGeo = obj.userData.ownsGeometries === true;
    const ownsMat = obj.userData.ownsMaterials === true;
    const isFallback = obj.userData.isFallback === true;
    const assetId = typeof obj.userData.assetId === 'string' ? obj.userData.assetId : null;

    if (ownsGeo || ownsMat) {
      disposeObjectSubtree(obj, ownsGeo, ownsMat, false);
    }

    if (!isFallback && assetId) {
      const asset = this.modelCache.get(assetId);
      if (asset) {
        asset.refCount = Math.max(0, asset.refCount - 1);
      }
      this.activeClones = Math.max(0, this.activeClones - 1);
    }

    obj.removeFromParent();
  }

  disposeAsset(id: string): boolean {
    const model = this.modelCache.get(id);
    if (model) {
      disposeObjectSubtree(model.scene, true, true, true);
      this.modelCache.delete(id);
      this.animationCache.delete(id);
      this.statusById.set(id, 'unloaded');
      for (const [url, owner] of this.urlToModelId.entries()) {
        if (owner === id) this.urlToModelId.delete(url);
      }
      return true;
    }

    const tex = this.textureCache.get(id);
    if (tex) {
      tex.dispose();
      this.textureCache.delete(id);
      this.statusById.set(id, 'unloaded');
      for (const [url, owner] of this.urlToTextureId.entries()) {
        if (owner === id) this.urlToTextureId.delete(url);
      }
      return true;
    }

    return false;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    const disposedTemplates = new Set<LoadedModelAsset>();
    for (const asset of this.modelCache.values()) {
      if (!disposedTemplates.has(asset)) {
        disposedTemplates.add(asset);
        disposeObjectSubtree(asset.scene, true, true, true);
      }
    }
    this.modelCache.clear();
    this.urlToModelId.clear();

    const disposedTex = new Set<THREE.Texture>();
    for (const tex of this.textureCache.values()) {
      if (!disposedTex.has(tex)) {
        disposedTex.add(tex);
        tex.dispose();
      }
    }
    this.textureCache.clear();
    this.urlToTextureId.clear();

    for (const mat of this.materialCache.values()) {
      mat.dispose();
    }
    this.materialCache.clear();
    this.animationCache.clear();
    this.inflightModels.clear();
    this.inflightTextures.clear();
    this.errorListeners.clear();
    this.errors.clear();
    this.progress.reset();
    THREE.Cache.clear();
  }
}
