import * as THREE from 'three';
import type { CharacterRig } from '../models';
import type { AssetManager } from './AssetManager';
import type {
  AttachmentSpec,
  CharacterAnimationSet,
  CharacterAnimationState,
  CharacterAppearanceDef,
  CharacterAttachmentSlot,
  LoadedModelAsset,
} from './types';

/**
 * Standard skeletal socket aliases spanning Mixamo, Blender/Unreal, Unity/VRM,
 * and Haven Village procedural CharacterRig joint names.
 */
export const DEFAULT_BONE_SLOT_ALIASES: Record<CharacterAttachmentSlot, string[]> = {
  right_hand: [
    'mixamorigRightHand',
    'RightHand',
    'hand_r',
    'hand.R',
    'Hand_R',
    'J_Bip_R_Hand',
    'wrist_r',
    'WeaponSocket',
    'weaponPivot',
  ],
  left_hand: [
    'mixamorigLeftHand',
    'LeftHand',
    'hand_l',
    'hand.L',
    'Hand_L',
    'J_Bip_L_Hand',
    'wrist_l',
    'ShieldSocket',
  ],
  back: [
    'mixamorigSpine2',
    'Spine2',
    'spine_03',
    'upper_chest',
    'chest',
    'J_Bip_C_UpperChest',
    'BackpackSocket',
    'spine',
  ],
  head: [
    'mixamorigHead',
    'Head',
    'head',
    'J_Bip_C_Head',
    'HeadSocket',
    'headGroup',
  ],
  chest: [
    'mixamorigSpine2',
    'Spine2',
    'spine_02',
    'chest',
    'J_Bip_C_Chest',
    'spine',
  ],
  belt: [
    'mixamorigHips',
    'Hips',
    'pelvis',
    'hips',
    'J_Bip_C_Hips',
    'Waist',
  ],
  hip_left: [
    'mixamorigLeftUpLeg',
    'LeftUpLeg',
    'thigh_l',
    'thigh.L',
    'J_Bip_L_UpperLeg',
    'leftThigh',
  ],
  hip_right: [
    'mixamorigRightUpLeg',
    'RightUpLeg',
    'thigh_r',
    'thigh.R',
    'J_Bip_R_UpperLeg',
    'rightThigh',
  ],
};

/** Default GLTF clip alias table when a character model has embedded clips without a custom set. */
export const DEFAULT_ANIMATION_ALIASES: Record<CharacterAnimationState, string[]> = {
  idle: ['idle', 'breathing', 'stand', 'Idle_Neutral'],
  walk: ['walk', 'walking', 'Walk_Forward'],
  run: ['run', 'running', 'jog', 'Run_Forward'],
  sprint: ['sprint', 'sprinting', 'fast_run', 'run'],
  crouch: ['crouch', 'crouching', 'sneak', 'Crouch_Idle'],
  jump: ['jump', 'jumping', 'Jump_Start'],
  fall: ['fall', 'falling', 'air', 'InAir'],
  swim: ['swim', 'swimming', 'tread'],
  climb: ['climb', 'climbing', 'ladder'],
  melee: ['melee', 'attack', 'slash', 'swing', 'punch', 'hit_melee'],
  ranged: ['shoot', 'fire', 'aim', 'ranged', 'rifle_fire'],
  reload: ['reload', 'reloading'],
  hurt: ['hurt', 'hit', 'damage', 'impact', 'stagger'],
  death: ['death', 'die', 'dead', 'collapse'],
};

const DEFAULT_ONE_SHOT_STATES: ReadonlySet<CharacterAnimationState> = new Set([
  'jump',
  'melee',
  'ranged',
  'reload',
  'hurt',
  'death',
]);

export interface AttachedEquipmentRecord {
  id: string;
  slot: CharacterAttachmentSlot;
  object: THREE.Object3D;
  managedByAssetManager: boolean;
}

export interface UnifiedCharacterInstance {
  id: string;
  source: 'procedural' | 'gltf';
  root: THREE.Group;
  appearance: CharacterAppearanceDef;
  proceduralRig?: CharacterRig;
  mixer?: THREE.AnimationMixer;
  actions: Partial<Record<CharacterAnimationState, THREE.AnimationAction>>;
  bones: Map<CharacterAttachmentSlot, THREE.Object3D>;
  activeState: CharacterAnimationState | null;
  playAnimation(state: CharacterAnimationState, fadeSec?: number): boolean;
  update(dt: number): void;
  attach(spec: AttachmentSpec, assetManager?: AssetManager): Promise<AttachedEquipmentRecord | null>;
  detach(slot: CharacterAttachmentSlot, assetManager?: AssetManager): void;
  getAttachments(): AttachedEquipmentRecord[];
  dispose(assetManager?: AssetManager): void;
}

function normalizeBoneName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Resolves a skeletal bone or attachment socket inside a character hierarchy.
 * Checks explicit overrides first, then standard cross-rig aliases.
 */
export function resolveCharacterBone(
  root: THREE.Object3D,
  slot: CharacterAttachmentSlot,
  overrides?: readonly string[]
): THREE.Object3D | null {
  const candidates = [...(overrides ?? []), ...DEFAULT_BONE_SLOT_ALIASES[slot]];
  const normalizedCandidates = candidates.map((c) => normalizeBoneName(c));

  const namedNodes: Array<{ obj: THREE.Object3D; key: string; isBone: boolean }> = [];
  root.traverse((obj) => {
    if (!obj.name) return;
    namedNodes.push({
      obj,
      key: normalizeBoneName(obj.name),
      isBone: (obj as THREE.Bone).isBone === true,
    });
  });

  // Pass 1: exact match, preferring true THREE.Bone nodes
  for (const target of normalizedCandidates) {
    const exactBone = namedNodes.find((n) => n.isBone && n.key === target);
    if (exactBone) return exactBone.obj;
    const exactAny = namedNodes.find((n) => n.key === target);
    if (exactAny) return exactAny.obj;
  }

  // Pass 2: suffix match (handles namespaces like "Armature|mixamorig:RightHand")
  for (const target of normalizedCandidates) {
    if (target.length < 4) continue;
    const suffixBone = namedNodes.find((n) => n.isBone && n.key.endsWith(target));
    if (suffixBone) return suffixBone.obj;
    const suffixAny = namedNodes.find((n) => n.key.endsWith(target));
    if (suffixAny) return suffixAny.obj;
  }

  return null;
}

function resolveAllBones(
  root: THREE.Object3D,
  overrides?: Partial<Record<CharacterAttachmentSlot, string[]>>
): Map<CharacterAttachmentSlot, THREE.Object3D> {
  const map = new Map<CharacterAttachmentSlot, THREE.Object3D>();
  (Object.keys(DEFAULT_BONE_SLOT_ALIASES) as CharacterAttachmentSlot[]).forEach((slot) => {
    const bone = resolveCharacterBone(root, slot, overrides?.[slot]);
    if (bone) map.set(slot, bone);
  });
  return map;
}

function resolveProceduralSlotObject(rig: CharacterRig, slot: CharacterAttachmentSlot): THREE.Object3D {
  switch (slot) {
    case 'right_hand':
      return rig.weaponPivot;
    case 'left_hand':
      return rig.leftElbow ?? rig.leftArm;
    case 'back':
    case 'chest':
      return rig.spine ?? rig.upperBody ?? rig.group;
    case 'head':
      return rig.headGroup ?? rig.upperBody ?? rig.group;
    case 'belt':
      return rig.hips ?? rig.group;
    case 'hip_left':
      return rig.leftThigh ?? rig.group;
    case 'hip_right':
      return rig.rightThigh ?? rig.group;
  }
}

function applyAttachmentTransform(obj: THREE.Object3D, spec: AttachmentSpec): void {
  if (spec.position) {
    obj.position.set(spec.position[0], spec.position[1], spec.position[2]);
  }
  if (spec.rotation) {
    obj.rotation.set(spec.rotation[0], spec.rotation[1], spec.rotation[2]);
  }
  if (spec.scale !== undefined) {
    if (typeof spec.scale === 'number') {
      obj.scale.setScalar(spec.scale);
    } else {
      obj.scale.set(spec.scale[0], spec.scale[1], spec.scale[2]);
    }
  }
  if (spec.castShadow !== undefined || spec.receiveShadow !== undefined) {
    obj.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        if (spec.castShadow !== undefined) child.castShadow = spec.castShadow;
        if (spec.receiveShadow !== undefined) child.receiveShadow = spec.receiveShadow;
      }
    });
  }
}

/**
 * Attaches a weapon, tool, backpack, or prop to a character slot (bone or procedural socket).
 * Safe to call on both procedural CharacterRig wrappers and GLTF skeletal characters.
 */
export async function attachToCharacterSlot(
  target: UnifiedCharacterInstance,
  spec: AttachmentSpec,
  assetManager?: AssetManager
): Promise<AttachedEquipmentRecord | null> {
  const socket =
    resolveCharacterBone(target.root, spec.slot, spec.boneNames) ??
    target.bones.get(spec.slot) ??
    target.root;

  let object: THREE.Object3D | undefined = spec.object;
  let managedByAssetManager = false;

  if (!object && spec.assetId && assetManager) {
    if (!assetManager.isLoaded(spec.assetId)) {
      const loaded = await assetManager.loadLazy(spec.assetId);
      if (!loaded) return null;
    }
    object = assetManager.cloneModel(spec.assetId, {
      cloneMaterials: false,
      castShadow: spec.castShadow ?? true,
      receiveShadow: spec.receiveShadow ?? true,
    });
    managedByAssetManager = true;
  }

  if (!object) return null;

  object.name = `attachment_${spec.slot}_${spec.id}`;
  applyAttachmentTransform(object, spec);
  socket.add(object);

  return {
    id: spec.id,
    slot: spec.slot,
    object,
    managedByAssetManager,
  };
}

/**
 * Wraps an existing procedural CharacterRig in the unified character interface
 * without modifying any existing geometry, materials, or animation logic.
 */
export function createCharacterFromRig(
  id: string,
  rig: CharacterRig,
  appearance: CharacterAppearanceDef
): UnifiedCharacterInstance {
  const bones = new Map<CharacterAttachmentSlot, THREE.Object3D>();
  (Object.keys(DEFAULT_BONE_SLOT_ALIASES) as CharacterAttachmentSlot[]).forEach((slot) => {
    bones.set(slot, resolveProceduralSlotObject(rig, slot));
  });

  const attachments = new Map<CharacterAttachmentSlot, AttachedEquipmentRecord>();

  const instance: UnifiedCharacterInstance = {
    id,
    source: 'procedural',
    root: rig.group,
    appearance,
    proceduralRig: rig,
    actions: {},
    bones,
    activeState: 'idle',
    playAnimation(state: CharacterAnimationState): boolean {
      instance.activeState = state;
      return true;
    },
    update(): void {
      // Procedural rigs continue to be driven by EclipseWorldEngine's existing animator.
    },
    async attach(spec: AttachmentSpec, assetManager?: AssetManager) {
      instance.detach(spec.slot, assetManager);
      const record = await attachToCharacterSlot(instance, spec, assetManager);
      if (record) attachments.set(spec.slot, record);
      return record;
    },
    detach(slot: CharacterAttachmentSlot, assetManager?: AssetManager): void {
      const existing = attachments.get(slot);
      if (!existing) return;
      if (existing.managedByAssetManager && assetManager) {
        assetManager.disposeClone(existing.object);
      } else {
        existing.object.removeFromParent();
      }
      attachments.delete(slot);
    },
    getAttachments(): AttachedEquipmentRecord[] {
      return Array.from(attachments.values());
    },
    dispose(assetManager?: AssetManager): void {
      for (const slot of Array.from(attachments.keys())) {
        instance.detach(slot, assetManager);
      }
    },
  };

  return instance;
}

/**
 * Instantiates a skeletal GLB/GLTF character using SkeletonUtils cloning,
 * binds AnimationMixer clip aliases (embedded or from a separate animation pack),
 * normalizes standing height, and exposes bone attachment sockets.
 */
export async function createCharacterFromGltf(
  id: string,
  asset: LoadedModelAsset,
  assetManager: AssetManager,
  appearance: CharacterAppearanceDef,
  animationSet?: CharacterAnimationSet
): Promise<UnifiedCharacterInstance> {
  const root = assetManager.cloneModel(asset.id, {
    cloneMaterials: true,
    castShadow: true,
    receiveShadow: true,
    frustumCulled: true,
  });

  // Normalize height to adult human target (default 1.82m) when requested
  if (appearance.targetHeightMeters !== undefined && appearance.targetHeightMeters > 0) {
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(root);
    const height = bounds.max.y - bounds.min.y;
    if (Number.isFinite(height) && height > 0.05) {
      const ratio = appearance.targetHeightMeters / height;
      root.scale.multiplyScalar(ratio);
      root.updateMatrixWorld(true);
    }
  }
  if (appearance.scale !== undefined && appearance.scale > 0) {
    root.scale.multiplyScalar(appearance.scale);
  }

  // Apply optional material preset overrides from appearance definition
  if (appearance.materialOverrides) {
    const entries = Object.entries(appearance.materialOverrides);
    const resolvedMats = new Map<string, THREE.Material>();
    for (const [key, matId] of entries) {
      const mat = assetManager.getMaterial(matId);
      if (mat) resolvedMats.set(key.toLowerCase(), mat);
    }
    if (resolvedMats.size > 0) {
      root.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        const byMesh = resolvedMats.get(mesh.name.toLowerCase());
        if (byMesh) {
          mesh.material = byMesh;
          return;
        }
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => resolvedMats.get(m.name.toLowerCase()) ?? m);
        } else {
          const byMat = resolvedMats.get(mesh.material.name.toLowerCase());
          if (byMat) mesh.material = byMat;
        }
      });
    }
  }

  const bones = resolveAllBones(root, appearance.boneSlotOverrides);
  const mixer = new THREE.AnimationMixer(root);
  const actions: Partial<Record<CharacterAnimationState, THREE.AnimationAction>> = {};
  const oneShotSet = new Set<CharacterAnimationState>(
    animationSet?.oneShotStates ?? Array.from(DEFAULT_ONE_SHOT_STATES)
  );

  // Gather clips from either a shared standalone animation GLB or the character's own clips
  let sourceAssetId = asset.id;
  if (animationSet?.sourceAssetId) {
    const pack = await assetManager.loadLazy(animationSet.sourceAssetId);
    if (pack && pack.animations.length > 0) {
      sourceAssetId = pack.id;
    }
  }

  const allStates = Object.keys(DEFAULT_ANIMATION_ALIASES) as CharacterAnimationState[];
  for (const state of allStates) {
    const aliases = animationSet?.clipAliases[state] ?? DEFAULT_ANIMATION_ALIASES[state];
    let clip = assetManager.findAnimationClipByAliases(sourceAssetId, aliases);
    if (!clip && sourceAssetId !== asset.id) {
      clip = assetManager.findAnimationClipByAliases(asset.id, aliases);
    }
    if (!clip) continue;

    const action = mixer.clipAction(clip);
    const speed = animationSet?.speedScales?.[state];
    if (speed !== undefined && speed > 0) {
      action.timeScale = speed;
    }
    if (oneShotSet.has(state)) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    } else {
      action.setLoop(THREE.LoopRepeat, Infinity);
    }
    actions[state] = action;
  }

  const attachments = new Map<CharacterAttachmentSlot, AttachedEquipmentRecord>();
  let currentState: CharacterAnimationState | null = null;

  const instance: UnifiedCharacterInstance = {
    id,
    source: 'gltf',
    root,
    appearance,
    mixer,
    actions,
    bones,
    get activeState() {
      return currentState;
    },
    playAnimation(state: CharacterAnimationState, fadeSec = 0.2): boolean {
      const next = actions[state];
      if (!next) return false;
      if (currentState === state && next.isRunning() && !oneShotSet.has(state)) {
        return true;
      }

      const prev = currentState ? actions[currentState] : undefined;
      next.reset();
      if (prev && prev !== next && fadeSec > 0) {
        next.play();
        prev.crossFadeTo(next, fadeSec, false);
      } else {
        next.fadeIn(Math.max(0, fadeSec)).play();
      }
      currentState = state;
      return true;
    },
    update(dt: number): void {
      if (dt > 0) mixer.update(dt);
    },
    async attach(spec: AttachmentSpec, manager: AssetManager = assetManager) {
      instance.detach(spec.slot, manager);
      const record = await attachToCharacterSlot(instance, spec, manager);
      if (record) attachments.set(spec.slot, record);
      return record;
    },
    detach(slot: CharacterAttachmentSlot, manager: AssetManager = assetManager): void {
      const existing = attachments.get(slot);
      if (!existing) return;
      if (existing.managedByAssetManager) {
        manager.disposeClone(existing.object);
      } else {
        existing.object.removeFromParent();
      }
      attachments.delete(slot);
    },
    getAttachments(): AttachedEquipmentRecord[] {
      return Array.from(attachments.values());
    },
    dispose(manager: AssetManager = assetManager): void {
      for (const slot of Array.from(attachments.keys())) {
        instance.detach(slot, manager);
      }
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      manager.disposeClone(root);
    },
  };

  if (actions.idle) {
    instance.playAnimation('idle', 0);
  }

  return instance;
}
