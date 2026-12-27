import * as THREE from 'three';
import type { AssetManager } from './AssetManager';
import { sortLodLevels } from './registry';
import type { EnvironmentAssetCategory, EnvironmentAssetSpec } from './types';

export interface EnvironmentTransform {
  position: [number, number, number];
  rotationY?: number;
  rotation?: [number, number, number];
  scale?: number | [number, number, number];
  tint?: number | string;
}

export interface InstancingSource {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  meshName: string;
  ownsGeometry: boolean;
}

export interface InstancedMeshOptions {
  name?: string;
  castShadow?: boolean;
  receiveShadow?: boolean;
  frustumCulled?: boolean;
}

export interface ResolvedEnvironmentAsset {
  id: string;
  category: EnvironmentAssetCategory;
  object: THREE.Object3D;
  source: 'gltf' | 'procedural_fallback';
  isFallback: boolean;
  hasLod: boolean;
}

/** Recursively toggles frustum culling on every Mesh / InstancedMesh / SkinnedMesh in a subtree. */
export function applyFrustumCullingRecursive(root: THREE.Object3D, enabled = true): void {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.frustumCulled = enabled;
    }
  });
}

/**
 * Extracts a geometry/material pair from a loaded model or procedural group
 * suitable for THREE.InstancedMesh batching (trees, grass, bushes, rocks, props).
 * Clones the geometry only when a non-identity local transform must be baked in.
 */
export function extractInstancingSource(root: THREE.Object3D): InstancingSource | null {
  root.updateMatrixWorld(true);
  let targetMesh: THREE.Mesh | null = null;
  root.traverse((obj) => {
    if (!targetMesh && (obj as THREE.Mesh).isMesh && (obj as THREE.Mesh).geometry) {
      targetMesh = obj as THREE.Mesh;
    }
  });

  if (!targetMesh) return null;
  const mesh = targetMesh as THREE.Mesh;

  const rootInverse = root.matrixWorld.clone().invert();
  const relMatrix = mesh.matrixWorld.clone().premultiply(rootInverse);
  const isIdentity = relMatrix.equals(new THREE.Matrix4());

  const geometry = isIdentity ? mesh.geometry : mesh.geometry.clone();
  if (!isIdentity) {
    geometry.applyMatrix4(relMatrix);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }

  return {
    geometry,
    material: mesh.material,
    meshName: mesh.name || 'instanced_mesh',
    ownsGeometry: !isIdentity,
  };
}

/**
 * Builds a frustum-culled THREE.InstancedMesh from a shared geometry/material source
 * and an array of world transforms (with optional sRGB-correct per-instance color tint).
 */
export function buildInstancedEnvironmentMesh(
  source: InstancingSource,
  transforms: readonly EnvironmentTransform[],
  options: InstancedMeshOptions = {}
): THREE.InstancedMesh {
  const count = transforms.length;
  const instanced = new THREE.InstancedMesh(source.geometry, source.material, count);
  instanced.name = options.name ?? `${source.meshName}_instanced`;
  instanced.castShadow = options.castShadow ?? true;
  instanced.receiveShadow = options.receiveShadow ?? true;
  instanced.frustumCulled = options.frustumCulled ?? true;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let hasTint = false;

  for (let i = 0; i < count; i++) {
    const t = transforms[i];
    dummy.position.set(t.position[0], t.position[1], t.position[2]);
    if (t.rotation) {
      dummy.rotation.set(t.rotation[0], t.rotation[1], t.rotation[2]);
    } else {
      dummy.rotation.set(0, t.rotationY ?? 0, 0);
    }
    if (t.scale !== undefined) {
      if (typeof t.scale === 'number') {
        dummy.scale.setScalar(t.scale);
      } else {
        dummy.scale.set(t.scale[0], t.scale[1], t.scale[2]);
      }
    } else {
      dummy.scale.set(1, 1, 1);
    }
    dummy.updateMatrix();
    instanced.setMatrixAt(i, dummy.matrix);

    if (t.tint !== undefined) {
      color.set(t.tint);
      instanced.setColorAt(i, color);
      hasTint = true;
    }
  }

  instanced.instanceMatrix.needsUpdate = true;
  if (hasTint && instanced.instanceColor) {
    instanced.instanceColor.needsUpdate = true;
  }
  instanced.computeBoundingSphere();

  return instanced;
}

/**
 * Wraps distance-sorted object representations into a THREE.LOD node
 * for scalable draw distances across trees, rocks, buildings, vehicles, and props.
 */
export function buildLodObject(
  levels: ReadonlyArray<{ distance: number; object: THREE.Object3D }>,
  name = 'environment_lod'
): THREE.LOD {
  const lod = new THREE.LOD();
  lod.name = name;
  lod.autoUpdate = true;

  const sorted = [...levels]
    .filter((l) => Number.isFinite(l.distance) && l.distance >= 0)
    .sort((a, b) => a.distance - b.distance);

  for (const level of sorted) {
    lod.addLevel(level.object, level.distance);
  }
  return lod;
}

/**
 * Resolves an environment asset spec (tree, grass, bush, rock, building, furniture,
 * industrial structure, vehicle, or prop). Attempts lazy GLB/GLTF + LOD loading when
 * registered in the manifest; otherwise cleanly returns the procedural fallback without
 * falsely reporting a GLTF asset as loaded.
 */
export async function resolveEnvironmentAsset(
  spec: EnvironmentAssetSpec,
  assetManager: AssetManager,
  fallbackFactory: () => THREE.Object3D
): Promise<ResolvedEnvironmentAsset> {
  const castShadow = spec.castShadow ?? true;
  const receiveShadow = spec.receiveShadow ?? true;
  const frustumCulled = spec.frustumCulled ?? true;

  // Attempt LOD stack if multiple GLTF LOD assetIds are registered
  if (spec.lodLevels && spec.lodLevels.length > 0) {
    const sorted = sortLodLevels(spec.lodLevels);
    const loadedLevels: Array<{ distance: number; object: THREE.Object3D }> = [];

    for (const level of sorted) {
      if (!level.assetId || !assetManager.getEntry(level.assetId)) continue;
      const loaded = await assetManager.loadLazy(level.assetId);
      if (!loaded) continue;
      const clone = assetManager.cloneModel(level.assetId, {
        cloneMaterials: false,
        castShadow,
        receiveShadow,
        frustumCulled,
      });
      if (spec.groundOffset) clone.position.y += spec.groundOffset;
      loadedLevels.push({ distance: level.distance, object: clone });
    }

    if (loadedLevels.length > 0) {
      const lod = buildLodObject(loadedLevels, `lod_${spec.id}`);
      lod.userData.assetId = spec.assetId ?? spec.id;
      lod.userData.isFallback = false;
      applyFrustumCullingRecursive(lod, frustumCulled);
      return {
        id: spec.id,
        category: spec.category,
        object: lod,
        source: 'gltf',
        isFallback: false,
        hasLod: loadedLevels.length > 1,
      };
    }
  }

  // Attempt single GLTF asset load
  if (spec.assetId && assetManager.getEntry(spec.assetId)) {
    const result = await assetManager.loadModelWithFallback(spec.assetId, fallbackFactory, {
      cloneMaterials: false,
      castShadow,
      receiveShadow,
      frustumCulled,
    });
    if (spec.groundOffset) result.object.position.y += spec.groundOffset;
    applyFrustumCullingRecursive(result.object, frustumCulled);
    return {
      id: spec.id,
      category: spec.category,
      object: result.object,
      source: result.isFallback ? 'procedural_fallback' : 'gltf',
      isFallback: result.isFallback,
      hasLod: false,
    };
  }

  // Clean procedural fallback when no Stage 2 asset is registered yet
  const fallback = fallbackFactory();
  fallback.userData.assetId = spec.assetId ?? spec.id;
  fallback.userData.isFallback = true;
  if (spec.groundOffset) fallback.position.y += spec.groundOffset;
  applyFrustumCullingRecursive(fallback, frustumCulled);

  return {
    id: spec.id,
    category: spec.category,
    object: fallback,
    source: 'procedural_fallback',
    isFallback: true,
    hasLod: false,
  };
}
