import * as THREE from 'three';
import { EnemyArchetype, FactionId, StructureType } from './types';
import { ProceduralTextureSet } from './textures';

export interface CharacterRig {
  group: THREE.Group;
  upperBody?: THREE.Group;
  hips?: THREE.Group;
  spine?: THREE.Group;
  headGroup?: THREE.Group;
  leftThigh?: THREE.Group;
  leftKnee?: THREE.Group;
  rightThigh?: THREE.Group;
  rightKnee?: THREE.Group;
  leftUpperArm?: THREE.Group;
  leftElbow?: THREE.Group;
  rightUpperArm?: THREE.Group;
  rightElbow?: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  weaponPivot: THREE.Group;
  telegraphRing?: THREE.Mesh;
  contactShadow: THREE.Mesh;
  bodyMaterials: THREE.MeshStandardMaterial[];
}

export function makeContactShadow(tex: THREE.CanvasTexture, radius: number, opacity = 0.52): THREE.Mesh {
  const geo = new THREE.CircleGeometry(radius, 20);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.035;
  return mesh;
}

/**
 * Adds a grounded directional shadow cast decal extending opposite the sun angle
 * so every hero structure, hut, tree, and character has dramatic shadows on every GPU/device.
 */
export function makeDirectionalCastShadow(
  tex: THREE.CanvasTexture,
  width: number,
  length: number,
  sunAngleRad = -0.78,
  opacity = 0.62
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(width, length);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, length * 0.42);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.03;
  mesh.rotation.y = sunAngleRad;
  return mesh;
}

/**
 * Helper to create tapered anatomical LatheGeometry profiles pivoted at top joint (y = 0 -> -length).
 */
function makeLimbLathe(profile: Array<[number, number]>, segs = 12): THREE.LatheGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.002, r), y));
  const geo = new THREE.LatheGeometry(pts, segs);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Anatomically proportioned articulated human survivor (~1.82m adult height, ~7.6 head-heights).
 * Hierarchical bone groups (hips -> spine -> headGroup, thighs -> knees, upperArms -> elbows)
 * enable natural walk/sprint/crouch/jump/swim/combat skeletal blending without squashing mesh proportions.
 */
export function buildSurvivorRig(
  textures: ProceduralTextureSet,
  primaryHex: number,
  accentHex: number,
  isEnemy = false,
  archetype?: EnemyArchetype
): CharacterRig {
  const group = new THREE.Group();
  const scale = archetype === 'brute' ? 1.24 : archetype === 'stalker' ? 0.98 : 1.0;

  const clothMat = new THREE.MeshStandardMaterial({
    color: primaryHex,
    map: textures.fabricAlbedo,
    bumpMap: textures.fabricBump,
    bumpScale: 0.018,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.34,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(primaryHex).multiplyScalar(0.76),
    map: textures.fabricAlbedo,
    bumpMap: textures.fabricBump,
    bumpScale: 0.02,
    roughness: 0.94,
    metalness: 0.02,
    envMapIntensity: 0.28,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.leatherAlbedo,
    bumpMap: textures.leatherBump,
    bumpScale: 0.024,
    roughness: 0.68,
    metalness: 0.06,
    envMapIntensity: 0.42,
  });
  const darkRubberMat = new THREE.MeshStandardMaterial({
    color: 0x1b1d1f,
    roughness: 0.84,
    metalness: 0.08,
  });
  const armorMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    map: textures.metalAlbedo,
    roughnessMap: textures.metalRoughness,
    roughness: 0.48,
    metalness: 0.66,
    envMapIntensity: 0.82,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: archetype === 'stalker' ? 0x7d6d62 : 0xffffff,
    map: textures.skinAlbedo,
    bumpMap: textures.skinBump,
    bumpScale: 0.009,
    roughness: 0.66,
    metalness: 0.01,
    envMapIntensity: 0.28,
  });
  const lipMat = new THREE.MeshStandardMaterial({
    color: 0x9b6659,
    roughness: 0.56,
    metalness: 0.01,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x261c15,
    roughness: 0.92,
    metalness: 0.04,
  });
  const packMat = new THREE.MeshStandardMaterial({
    color: 0x5c5140,
    map: textures.fabricAlbedo,
    bumpMap: textures.fabricBump,
    bumpScale: 0.022,
    roughness: 0.95,
    metalness: 0.02,
    envMapIntensity: 0.26,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: isEnemy ? 0xe0583a : 0x232d34,
    emissive: isEnemy ? 0xc43a24 : 0x3b2714,
    emissiveIntensity: isEnemy ? 1.1 : 0.2,
    roughness: 0.14,
    metalness: 0.9,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x292e32,
    roughness: 0.34,
    metalness: 0.88,
  });

  // Hips root pivot (y = 0.94m above soles -> true adult leg length ~51% of height!)
  const hips = new THREE.Group();
  hips.position.y = 0.94;
  group.add(hips);

  // Sculpted pelvis / trouser seat
  const pelvis = new THREE.Mesh(
    makeLimbLathe([
      [0.01, -0.09],
      [0.14, -0.08],
      [0.175, -0.02],
      [0.165, 0.06],
      [0.145, 0.11],
      [0.01, 0.12],
    ], 14),
    pantsMat
  );
  pelvis.scale.set(1.06, 1.0, 0.72);
  pelvis.castShadow = true;
  hips.add(pelvis);

  // Leather gun belt + brass buckle + utility pouches + hip holster
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.18, 0.068, 16), leatherMat);
  belt.scale.set(1.06, 1.0, 0.76);
  belt.position.y = 0.085;
  hips.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.056, 0.025), steelMat);
  buckle.position.set(0, 0.085, 0.14);
  hips.add(buckle);
  for (const px of [-0.15, 0.15]) {
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.095, 0.055), packMat);
    pouch.position.set(px, 0.055, 0.11);
    pouch.rotation.y = px < 0 ? -0.32 : 0.32;
    hips.add(pouch);
  }

  // Sculpted thighs & calves with knee joints (left & right)
  const thighGeo = makeLimbLathe([
    [0.008, -0.45],
    [0.062, -0.43],
    [0.072, -0.3],
    [0.092, -0.14],
    [0.099, -0.03],
    [0.01, 0.02],
  ], 12);
  const calfGeo = makeLimbLathe([
    [0.008, -0.41],
    [0.044, -0.39],
    [0.05, -0.29],
    [0.068, -0.15],
    [0.064, -0.04],
    [0.01, 0.015],
  ], 12);
  const kneePadGeo = new THREE.SphereGeometry(0.056, 10, 8);
  const bootShaftGeo = new THREE.CylinderGeometry(0.054, 0.058, 0.17, 12);
  const bootSoleGeo = new THREE.CapsuleGeometry(0.052, 0.14, 5, 8);
  bootSoleGeo.rotateX(Math.PI / 2);

  const buildLeg = (side: number): { thighGroup: THREE.Group; kneeGroup: THREE.Group; thighMesh: THREE.Mesh } => {
    const thighGroup = new THREE.Group();
    thighGroup.position.set(side * 0.102, -0.01, 0);
    hips.add(thighGroup);

    const thighMesh = new THREE.Mesh(thighGeo, pantsMat);
    thighMesh.scale.set(0.95, 1.0, 1.02);
    thighMesh.castShadow = true;
    thighGroup.add(thighMesh);

    if (side > 0) {
      // Right thigh tactical holster strap
      const holster = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.16, 0.09), leatherMat);
      holster.position.set(0.088, -0.18, 0.01);
      thighGroup.add(holster);
    }

    const kneeGroup = new THREE.Group();
    kneeGroup.position.set(0, -0.44, 0);
    thighGroup.add(kneeGroup);

    const calfMesh = new THREE.Mesh(calfGeo, pantsMat);
    calfMesh.castShadow = true;
    kneeGroup.add(calfMesh);

    const kneePad = new THREE.Mesh(kneePadGeo, armorMat);
    kneePad.position.set(0, 0.01, 0.056);
    kneePad.scale.set(1.0, 1.15, 0.56);
    kneeGroup.add(kneePad);

    // Laced combat boot with tread sole
    const bootShaft = new THREE.Mesh(bootShaftGeo, leatherMat);
    bootShaft.position.set(0, -0.33, 0);
    bootShaft.castShadow = true;
    kneeGroup.add(bootShaft);

    const bootToe = new THREE.Mesh(bootSoleGeo, leatherMat);
    bootToe.position.set(0, -0.435, 0.068);
    bootToe.scale.set(0.98, 0.64, 0.98);
    bootToe.castShadow = true;
    kneeGroup.add(bootToe);

    const tread = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.024, 0.24), darkRubberMat);
    tread.position.set(0, -0.478, 0.058);
    kneeGroup.add(tread);

    return { thighGroup, kneeGroup, thighMesh };
  };

  const leftLegData = buildLeg(-1);
  const rightLegData = buildLeg(1);

  // Spine / upper torso pivot anchored at waist (hips + 0.11 = 1.05m)
  const spine = new THREE.Group();
  spine.position.y = 0.11;
  hips.add(spine);

  // Anatomically contoured torso jacket (waist taper -> ribcage -> broad shoulders -> trapezius)
  const torsoGeo = makeLimbLathe([
    [0.01, -0.02],
    [0.145, 0.02],
    [0.14, 0.14],
    [0.168, 0.28],
    [0.188, 0.4],
    [0.165, 0.47],
    [0.078, 0.51],
    [0.01, 0.515],
  ], 16);
  const torso = new THREE.Mesh(torsoGeo, clothMat);
  torso.scale.set(1.16, 1.0, 0.7);
  torso.castShadow = true;
  spine.add(torso);

  // Tactical plate carrier vest with chest pouches & shoulder webbing
  const vest = new THREE.Mesh(
    makeLimbLathe([
      [0.01, 0.11],
      [0.154, 0.13],
      [0.172, 0.27],
      [0.184, 0.39],
      [0.15, 0.43],
      [0.01, 0.435],
    ], 14),
    armorMat
  );
  vest.scale.set(1.06, 1.0, 0.72);
  vest.castShadow = true;
  spine.add(vest);

  for (let i = -1; i <= 1; i++) {
    const magPouch = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.115, 0.042), packMat);
    magPouch.position.set(i * 0.082, 0.23, 0.132);
    magPouch.rotation.y = i * 0.12;
    spine.add(magPouch);
  }

  // Draped scarf / jacket collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.036, 8, 18), leatherMat);
  collar.rotation.x = Math.PI / 2 + 0.12;
  collar.position.set(0, 0.485, 0.005);
  collar.scale.set(1.12, 0.96, 1.0);
  spine.add(collar);

  // Contoured field rucksack with sleeping mat, leather straps & canteen
  const pack = new THREE.Mesh(new THREE.CapsuleGeometry(0.125, 0.2, 6, 12), packMat);
  pack.scale.set(1.25, 1.0, 0.62);
  pack.position.set(0, 0.28, -0.175);
  pack.castShadow = true;
  spine.add(pack);
  const packFlap = new THREE.Mesh(new THREE.SphereGeometry(0.125, 10, 8), leatherMat);
  packFlap.scale.set(1.22, 0.44, 0.68);
  packFlap.position.set(0, 0.415, -0.175);
  spine.add(packFlap);
  for (const sx of [-0.11, 0.11]) {
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.015, 6, 16, Math.PI), leatherMat);
    strap.rotation.y = Math.PI / 2;
    strap.position.set(sx, 0.3, -0.02);
    strap.scale.set(0.95, 1.38, 1.0);
    spine.add(strap);
  }
  const bedroll = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.34, 12).rotateZ(Math.PI / 2), clothMat);
  bedroll.position.set(0, 0.47, -0.19);
  spine.add(bedroll);
  const canteen = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.115, 10), armorMat);
  canteen.position.set(0.175, 0.16, -0.16);
  spine.add(canteen);

  // Head & Neck group (~1.50 -> 1.80m) with sculpted realistic adult facial anatomy
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.505, 0);
  spine.add(headGroup);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.062, 0.095, 12), skinMat);
  neck.position.y = 0.04;
  neck.castShadow = true;
  headGroup.add(neck);

  // Ovoid cranium + defined jaw/chin
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.106, 18, 14), skinMat);
  skull.scale.set(0.86, 1.08, 0.98);
  skull.position.set(0, 0.165, 0.005);
  skull.castShadow = true;
  headGroup.add(skull);

  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), skinMat);
  jaw.scale.set(0.92, 0.85, 0.98);
  jaw.position.set(0, 0.108, 0.038);
  headGroup.add(jaw);

  // Sculpted ears
  for (const ex of [-0.088, 0.088]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), skinMat);
    ear.scale.set(0.45, 1.25, 0.82);
    ear.position.set(ex, 0.155, -0.005);
    headGroup.add(ear);
  }

  // Brow ridge, nose bridge & tip, eyes (sclera + iris), lips, hairline
  const brow = new THREE.Mesh(new THREE.BoxGeometry(0.108, 0.016, 0.03), skinMat);
  brow.position.set(0, 0.184, 0.088);
  headGroup.add(brow);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.017, 0.052, 6), skinMat);
  nose.rotation.x = Math.PI * 0.38;
  nose.position.set(0, 0.154, 0.108);
  headGroup.add(nose);

  const scleraMat = new THREE.MeshStandardMaterial({ color: 0xeae6de, roughness: 0.25, metalness: 0.0 });
  const irisMat = new THREE.MeshStandardMaterial({ color: isEnemy ? 0x6e2518 : 0x35473c, roughness: 0.15, metalness: 0.1 });
  for (const ex of [-0.033, 0.033]) {
    const eyeW = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), scleraMat);
    eyeW.position.set(ex, 0.169, 0.09);
    headGroup.add(eyeW);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 6), irisMat);
    iris.position.set(ex, 0.169, 0.101);
    headGroup.add(iris);
  }

  const lips = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.032, 4, 6).rotateZ(Math.PI / 2), lipMat);
  lips.position.set(0, 0.122, 0.097);
  headGroup.add(lips);

  const hairBack = new THREE.Mesh(
    new THREE.SphereGeometry(0.102, 12, 8, 0, Math.PI * 2, Math.PI * 0.22, Math.PI * 0.44),
    hairMat
  );
  hairBack.position.set(0, 0.165, -0.012);
  hairBack.scale.set(0.88, 1.0, 0.96);
  headGroup.add(hairBack);

  // Contoured tactical helmet with brim, ear rails & mounted goggles/visor
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.118, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
    armorMat
  );
  helmet.position.set(0, 0.184, -0.004);
  helmet.scale.set(0.95, 1.04, 1.06);
  helmet.castShadow = true;
  headGroup.add(helmet);

  const helmetRim = new THREE.Mesh(new THREE.TorusGeometry(0.114, 0.013, 6, 20), leatherMat);
  helmetRim.rotation.x = Math.PI / 2 + 0.07;
  helmetRim.position.set(0, 0.184, -0.002);
  helmetRim.scale.set(0.95, 1.06, 1.0);
  headGroup.add(helmetRim);

  const nvgMount = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.036, 0.028), steelMat);
  nvgMount.position.set(0, 0.236, 0.106);
  headGroup.add(nvgMount);

  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.116, 12, 8, -Math.PI * 0.34, Math.PI * 0.68, Math.PI * 0.36, Math.PI * 0.16),
    visorMat
  );
  visor.rotation.y = Math.PI * 0.5;
  visor.position.set(0, 0.214, 0.014);
  headGroup.add(visor);

  // Articulated arms with upper arm + elbow joint + forearm + sculpted hand (palm, thumb, fingers)
  const upperArmGeo = makeLimbLathe([
    [0.008, -0.29],
    [0.044, -0.27],
    [0.052, -0.15],
    [0.058, -0.04],
    [0.01, 0.02],
  ], 12);
  const forearmGeo = makeLimbLathe([
    [0.006, -0.255],
    [0.031, -0.24],
    [0.038, -0.14],
    [0.045, -0.04],
    [0.01, 0.015],
  ], 12);
  const pauldronGeo = new THREE.SphereGeometry(0.076, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62);

  const buildHand = (side: number, gripping: boolean): THREE.Group => {
    const hand = new THREE.Group();
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.074, 0.028), leatherMat);
    palm.position.y = -0.036;
    hand.add(palm);

    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.01, 0.034, 3, 6), leatherMat);
    thumb.position.set(-side * 0.032, -0.036, 0.016);
    thumb.rotation.z = side * 0.52;
    thumb.rotation.x = 0.35;
    hand.add(thumb);

    for (let f = 0; f < 4; f++) {
      const fx = -0.019 + f * 0.013;
      const fl = f === 1 || f === 2 ? 0.048 : 0.04;
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.0072, fl, 3, 5), leatherMat);
      finger.position.set(fx, -0.076 - (gripping ? -0.01 : 0.01), gripping ? 0.022 : 0.006);
      finger.rotation.x = gripping ? 1.15 : 0.25;
      hand.add(finger);
    }
    return hand;
  };

  const buildArm = (side: number): { upperGroup: THREE.Group; elbowGroup: THREE.Group; upperMesh: THREE.Mesh; hand: THREE.Group } => {
    const upperGroup = new THREE.Group();
    upperGroup.position.set(side * 0.2, 0.405, 0);
    spine.add(upperGroup);

    const upperMesh = new THREE.Mesh(upperArmGeo, clothMat);
    upperMesh.castShadow = true;
    upperGroup.add(upperMesh);

    const pauldron = new THREE.Mesh(pauldronGeo, armorMat);
    pauldron.position.set(-side * 0.008, -0.025, 0);
    pauldron.scale.set(0.95, 0.72, 0.92);
    pauldron.rotation.z = -side * 0.34;
    upperGroup.add(pauldron);

    const elbowGroup = new THREE.Group();
    elbowGroup.position.set(0, -0.285, 0);
    upperGroup.add(elbowGroup);

    const forearm = new THREE.Mesh(forearmGeo, clothMat);
    forearm.castShadow = true;
    elbowGroup.add(forearm);

    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.033, 0.045, 10), leatherMat);
    cuff.position.y = -0.23;
    elbowGroup.add(cuff);

    const hand = buildHand(side, side > 0);
    hand.position.y = -0.25;
    elbowGroup.add(hand);

    return { upperGroup, elbowGroup, upperMesh, hand };
  };

  const leftArmData = buildArm(-1);
  const rightArmData = buildArm(1);

  // Detailed post-collapse carbine rifle anchored in right hand (low-ready forward carry)
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0.015, -0.28, 0.045);
  weaponPivot.rotation.set(0.46, 0.06, 0);
  rightArmData.elbowGroup.add(weaponPivot);

  const gunLen = archetype === 'raider' ? 0.88 : 0.62;
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.078, gunLen * 0.6), steelMat);
  receiver.position.set(0, 0.02, 0.22);
  weaponPivot.add(receiver);

  const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, gunLen * 0.44, 8).rotateX(Math.PI / 2), armorMat);
  shroud.position.set(0, 0.032, 0.22 + gunLen * 0.34);
  weaponPivot.add(shroud);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.36, 8).rotateX(Math.PI / 2), steelMat);
  barrel.position.set(0, 0.032, 0.22 + gunLen * 0.62);
  weaponPivot.add(barrel);

  const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.14, 10).rotateX(Math.PI / 2), darkRubberMat);
  suppressor.position.set(0, 0.032, 0.22 + gunLen * 0.84);
  weaponPivot.add(suppressor);

  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.14, 0.056), darkRubberMat);
  mag.position.set(0, -0.06, 0.29);
  mag.rotation.x = 0.18;
  weaponPivot.add(mag);

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.105, 0.044), leatherMat);
  grip.position.set(0, -0.045, 0.11);
  grip.rotation.x = -0.25;
  weaponPivot.add(grip);

  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.098, 0.24), leatherMat);
  stock.position.set(0, -0.005, -0.04);
  weaponPivot.add(stock);

  const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.017, 0.17, 10).rotateX(Math.PI / 2), steelMat);
  scopeTube.position.set(0, 0.082, 0.21);
  weaponPivot.add(scopeTube);

  let telegraphRing: THREE.Mesh | undefined;
  if (isEnemy) {
    const tGeo = new THREE.RingGeometry(0.82, 1.18, 28);
    tGeo.rotateX(-Math.PI / 2);
    const tMat = new THREE.MeshBasicMaterial({
      color: 0xe64d36,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    telegraphRing = new THREE.Mesh(tGeo, tMat);
    telegraphRing.position.y = 0.08;
    group.add(telegraphRing);
  }

  const contactShadow = makeContactShadow(textures.contactShadow, 0.85, 0.65);
  group.add(contactShadow);
  group.add(makeDirectionalCastShadow(textures.longShadow, 1.05, 2.75, -0.78, 0.56));
  group.scale.setScalar(scale);

  return {
    group,
    upperBody: spine,
    hips,
    spine,
    headGroup,
    leftThigh: leftLegData.thighGroup,
    leftKnee: leftLegData.kneeGroup,
    rightThigh: rightLegData.thighGroup,
    rightKnee: rightLegData.kneeGroup,
    leftUpperArm: leftArmData.upperGroup,
    leftElbow: leftArmData.elbowGroup,
    rightUpperArm: rightArmData.upperGroup,
    rightElbow: rightArmData.elbowGroup,
    leftLeg: leftLegData.thighMesh,
    rightLeg: rightLegData.thighMesh,
    leftArm: leftArmData.upperMesh,
    rightArm: rightArmData.upperMesh,
    weaponPivot,
    telegraphRing,
    contactShadow,
    bodyMaterials: [clothMat, pantsMat, armorMat, skinMat],
  };
}

/**
 * Hovering composite sentinel drone (orbiter archetype).
 */
export function buildSentinelDrone(textures: ProceduralTextureSet): CharacterRig {
  const group = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({
    map: textures.metalAlbedo,
    roughnessMap: textures.metalRoughness,
    color: 0x3b4349,
    roughness: 0.42,
    metalness: 0.84,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xd9822b,
    roughness: 0.4,
    metalness: 0.56,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0xff623b,
    emissive: 0xe03d1f,
    emissiveIntensity: 2.0,
    roughness: 0.14,
    metalness: 0.3,
  });

  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.56, 2), hullMat);
  core.position.y = 1.95;
  core.castShadow = true;
  group.add(core);

  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.075, 10, 26), trimMat);
  halo.rotation.x = Math.PI / 2;
  halo.position.y = 1.95;
  group.add(halo);

  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 14), eyeMat);
  eye.position.set(0, 1.95, 0.52);
  group.add(eye);

  const fins: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.58, 0.36), hullMat);
    const a = (i / 4) * Math.PI * 2;
    fin.position.set(Math.cos(a) * 0.82, 1.95, Math.sin(a) * 0.82);
    fin.rotation.y = -a;
    group.add(fin);
    fins.push(fin);
  }

  const tGeo = new THREE.RingGeometry(0.9, 1.25, 24);
  tGeo.rotateX(-Math.PI / 2);
  const tMat = new THREE.MeshBasicMaterial({
    color: 0xff6836,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const telegraphRing = new THREE.Mesh(tGeo, tMat);
  telegraphRing.position.y = 0.08;
  group.add(telegraphRing);

  const contactShadow = makeContactShadow(textures.contactShadow, 0.9, 0.52);
  group.add(contactShadow);

  const dummyPivot = new THREE.Group();
  group.add(dummyPivot);

  return {
    group,
    leftLeg: fins[0],
    rightLeg: fins[1],
    leftArm: fins[2],
    rightArm: fins[3],
    weaponPivot: dummyPivot,
    telegraphRing,
    contactShadow,
    bodyMaterials: [hullMat, trimMat],
  };
}

/**
 * Hero landmark: Eclipse Relay Tower with heavy concrete bunker, braced lattice struts,
 * radar dishes, hazard trim, glowing orbital beacon, and directional ground shadow.
 */
export function buildEclipseRelayTower(textures: ProceduralTextureSet): THREE.Group {
  const group = new THREE.Group();

  const concreteMat = new THREE.MeshStandardMaterial({
    map: textures.concreteAlbedo,
    bumpMap: textures.concreteBump,
    bumpScale: 0.22,
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.05,
    envMapIntensity: 0.4,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    map: textures.metalAlbedo,
    roughnessMap: textures.metalRoughness,
    color: 0xffffff,
    roughness: 0.55,
    metalness: 0.78,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x252a2e,
    roughness: 0.44,
    metalness: 0.85,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xffc066,
    emissive: 0xe68220,
    emissiveIntensity: 2.2,
    roughness: 0.2,
    metalness: 0.2,
  });

  // Stepped bunker foundation
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(17.6, 1.4, 17.6), darkSteelMat);
  plinth.position.y = 0.7;
  group.add(plinth);
  const base = new THREE.Mesh(new THREE.BoxGeometry(16, 4.4, 16), concreteMat);
  base.position.y = 2.4;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // Corner concrete armor piers
  for (const cx of [-7.8, 7.8]) {
    for (const cz of [-7.8, 7.8]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(1.8, 5.2, 1.8), darkSteelMat);
      pier.position.set(cx, 2.6, cz);
      pier.castShadow = true;
      group.add(pier);
    }
  }

  // Tapered main steel shaft with collars
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 3.8, 26, 12), steelMat);
  shaft.position.y = 17.4;
  shaft.castShadow = true;
  group.add(shaft);
  for (const cy of [10, 17, 24]) {
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(3.8 - (cy - 10) * 0.08, 4.0 - (cy - 10) * 0.08, 0.8, 12), darkSteelMat);
    collar.position.y = cy;
    group.add(collar);
  }

  // 4 slanted buttress legs + cross-braces
  for (let i = 0; i < 4; i++) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(1.15, 19, 1.45), steelMat);
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    leg.position.set(Math.cos(angle) * 5.4, 10.8, Math.sin(angle) * 5.4);
    leg.lookAt(0, 21.5, 0);
    leg.rotateX(Math.PI / 2);
    leg.castShadow = true;
    group.add(leg);
  }

  // Summit Eclipse orbital ring & emitter spire
  const ring = new THREE.Mesh(new THREE.TorusGeometry(5.8, 0.62, 14, 34), steelMat);
  ring.position.y = 32.2;
  ring.rotation.x = 0.28;
  ring.castShadow = true;
  group.add(ring);

  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.62, 13, 10), darkSteelMat);
  spire.position.y = 36.2;
  group.add(spire);

  const beacon = new THREE.Mesh(new THREE.SphereGeometry(1.05, 16, 16), beaconMat);
  beacon.position.y = 32.2;
  group.add(beacon);

  // Underground bunker doorway with jambs & warning lamp
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(5.0, 3.6, 1.4), darkSteelMat);
  doorFrame.position.set(0, 1.8, 8.2);
  group.add(doorFrame);
  const doorRecess = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 2.8, 1.45),
    new THREE.MeshStandardMaterial({ color: 0x0e1113, roughness: 0.9, metalness: 0.1 })
  );
  doorRecess.position.set(0, 1.4, 8.26);
  group.add(doorRecess);
  const doorLamp = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.18, 0.22), beaconMat);
  doorLamp.position.set(0, 3.2, 8.95);
  group.add(doorLamp);

  // Dramatic ground cast shadow
  group.add(makeDirectionalCastShadow(textures.longShadow, 22, 34, -0.78, 0.5));
  return group;
}

/**
 * Campfire hearth prop with dark charred logs, glowing ember bed, and dual flame tongues.
 */
export function buildCampfire(textures: ProceduralTextureSet): { group: THREE.Group; flame: THREE.Mesh; light: THREE.PointLight } {
  const group = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x45433f,
    bumpMap: textures.concreteBump,
    bumpScale: 0.14,
    roughness: 0.96,
    metalness: 0.04,
  });
  const logMat = new THREE.MeshStandardMaterial({
    map: textures.barkAlbedo,
    bumpMap: textures.barkBump,
    bumpScale: 0.12,
    color: 0x5c422c,
    roughness: 0.96,
    metalness: 0.02,
  });

  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), stoneMat);
    s.position.set(Math.cos(a) * 0.98, 0.14, Math.sin(a) * 0.98);
    s.scale.set(1.15, 0.72, 1.0);
    s.castShadow = true;
    group.add(s);
  }
  const emberBed = new THREE.Mesh(
    new THREE.CircleGeometry(0.75, 14).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x7c290c })
  );
  emberBed.position.y = 0.06;
  group.add(emberBed);

  for (let i = 0; i < 4; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 1.25, 8), logMat);
    log.position.y = 0.22;
    log.rotation.z = Math.PI / 2;
    log.rotation.y = (i / 4) * Math.PI;
    group.add(log);
  }

  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.38, 1.18, 8),
    new THREE.MeshBasicMaterial({ color: 0xffa63d })
  );
  flame.position.y = 0.68;
  group.add(flame);
  const innerFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.2, 0.72, 6),
    new THREE.MeshBasicMaterial({ color: 0xffe4a1 })
  );
  innerFlame.position.y = -0.18;
  flame.add(innerFlame);

  const light = new THREE.PointLight(0xff8e2e, 18, 26, 1.6);
  light.position.set(0, 1.8, 0);
  group.add(light);

  group.add(makeContactShadow(textures.contactShadow, 1.45, 0.62));
  return { group, flame, light };
}

/**
 * Weathered wooden path lantern post with round pole, curved iron brace, and hexagonal cage lantern.
 */
export function buildLanternPost(textures: ProceduralTextureSet): THREE.Group {
  const group = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.woodAlbedo,
    bumpMap: textures.woodBump,
    bumpScale: 0.1,
    roughness: 0.92,
    metalness: 0.04,
  });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x24282b, roughness: 0.46, metalness: 0.84 });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffc66e });

  const baseCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.36, 10), ironMat);
  baseCollar.position.y = 0.18;
  group.add(baseCollar);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.115, 3.65, 10), woodMat);
  post.position.y = 1.85;
  post.castShadow = true;
  group.add(post);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.95, 8).rotateX(Math.PI / 2), ironMat);
  arm.position.set(0, 3.45, 0.36);
  group.add(arm);
  const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.72, 8), ironMat);
  brace.position.set(0, 3.16, 0.26);
  brace.rotation.x = Math.PI * 0.24;
  group.add(brace);
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.18, 6), ironMat);
  chain.position.set(0, 3.36, 0.72);
  group.add(chain);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.16, 6), ironMat);
  cap.position.set(0, 3.22, 0.72);
  group.add(cap);
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.1, 0.28, 6), glowMat);
  glass.position.set(0, 3.04, 0.72);
  group.add(glass);
  const lanternBase = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.08, 0.08, 6), ironMat);
  lanternBase.position.set(0, 2.88, 0.72);
  group.add(lanternBase);

  group.add(makeDirectionalCastShadow(textures.longShadow, 0.55, 3.5, -0.78, 0.4));
  return group;
}

/**
 * Abandoned weathered post-collapse 4x4 pickup truck for road storytelling (~4.6m long).
 */
export function buildAbandonedVehicle(textures: ProceduralTextureSet): THREE.Group {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    map: textures.metalAlbedo,
    roughnessMap: textures.metalRoughness,
    color: 0x7b6352,
    roughness: 0.62,
    metalness: 0.66,
    envMapIntensity: 0.68,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x25282b,
    roughness: 0.52,
    metalness: 0.8,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x1a1c1e,
    roughness: 0.9,
    metalness: 0.05,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    map: textures.metalAlbedo,
    color: 0x867d70,
    roughness: 0.48,
    metalness: 0.78,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x3f545c,
    roughness: 0.14,
    metalness: 0.3,
    transparent: true,
    opacity: 0.56,
  });
  const tarpMat = new THREE.MeshStandardMaterial({
    map: textures.fabricAlbedo,
    bumpMap: textures.fabricBump,
    bumpScale: 0.03,
    color: 0x4e5242,
    roughness: 0.95,
    metalness: 0.02,
  });

  // Lower chassis frame
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.3, 4.42), trimMat);
  chassis.position.y = 0.48;
  chassis.castShadow = true;
  group.add(chassis);

  // Hood & front grille
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.52, 1.48), bodyMat);
  hood.position.set(0, 0.88, 1.45);
  hood.castShadow = true;
  group.add(hood);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.34, 0.12), trimMat);
  grille.position.set(0, 0.88, 2.2);
  group.add(grille);
  const headlightMat = new THREE.MeshStandardMaterial({ color: 0xbcb5a2, roughness: 0.25, metalness: 0.3 });
  for (const hx of [-0.68, 0.68]) {
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.1, 10).rotateX(Math.PI / 2), headlightMat);
    hl.position.set(hx, 0.92, 2.18);
    group.add(hl);
  }
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.18, 0.24), trimMat);
  frontBumper.position.set(0, 0.56, 2.26);
  group.add(frontBumper);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.18, 0.22), trimMat);
  rearBumper.position.set(0, 0.56, -2.26);
  group.add(rearBumper);

  // Cab enclosure, pillars & sloped cracked windshield
  const cabBase = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.54, 1.54), bodyMat);
  cabBase.position.set(0, 0.88, 0.02);
  cabBase.castShadow = true;
  group.add(cabBase);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.12, 1.38), bodyMat);
  roof.position.set(0, 1.66, -0.04);
  roof.castShadow = true;
  group.add(roof);
  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 0.62), glassMat);
  windshield.position.set(0, 1.38, 0.72);
  windshield.rotation.x = -0.44;
  group.add(windshield);
  for (const px of [-0.82, 0.82]) {
    const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.66, 0.1), trimMat);
    aPillar.position.set(px, 1.38, 0.72);
    aPillar.rotation.x = -0.44;
    group.add(aPillar);
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.62, 0.12), trimMat);
    bPillar.position.set(px, 1.38, -0.68);
    group.add(bPillar);
    // Side mirror
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.08), trimMat);
    mirror.position.set(px + (px < 0 ? -0.14 : 0.14), 1.24, 0.55);
    group.add(mirror);
  }
  const rearWindow = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 0.46), glassMat);
  rearWindow.position.set(0, 1.39, -0.73);
  rearWindow.rotation.y = Math.PI;
  group.add(rearWindow);

  // Rear pickup bed with cargo tarp & spare tire
  for (const bx of [-0.84, 0.84]) {
    const bedSide = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.56, 1.54), bodyMat);
    bedSide.position.set(bx, 0.9, -1.48);
    bedSide.castShadow = true;
    group.add(bedSide);
  }
  const tailgate = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.56, 0.14), bodyMat);
  tailgate.position.set(0, 0.9, -2.2);
  tailgate.rotation.x = -0.18;
  tailgate.castShadow = true;
  group.add(tailgate);
  const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.12, 1.48), trimMat);
  bedFloor.position.set(0, 0.66, -1.48);
  group.add(bedFloor);
  const cargoTarp = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.72, 6, 10).rotateZ(Math.PI / 2), tarpMat);
  cargoTarp.position.set(-0.08, 0.96, -1.32);
  cargoTarp.scale.set(1.0, 0.65, 1.0);
  group.add(cargoTarp);

  // Roof utility rack
  for (const rx of [-0.62, 0.62]) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.18, 8).rotateX(Math.PI / 2), trimMat);
    bar.position.set(rx, 1.78, -0.05);
    group.add(bar);
  }

  // 4 rounded rubber tires with steel rims & hubcaps
  const tireGeo = new THREE.TorusGeometry(0.32, 0.125, 10, 18);
  tireGeo.rotateY(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.2, 12);
  rimGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz] of [[-0.92, 1.4], [0.92, 1.4], [-0.92, -1.35], [0.92, -1.35]]) {
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.position.set(wx, 0.44, wz);
    tire.castShadow = true;
    group.add(tire);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.set(wx, 0.44, wz);
    group.add(rim);
  }

  group.add(makeDirectionalCastShadow(textures.longShadow, 2.7, 6.2, -0.78, 0.56));
  return group;
}

/**
 * Composite procedural building generator for player-constructed & village structures.
 */
export function buildStructureMesh(
  type: StructureType,
  textures: ProceduralTextureSet,
  ghost = false
): THREE.Group {
  const group = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({
    map: ghost ? null : textures.woodAlbedo,
    bumpMap: ghost ? null : textures.woodBump,
    bumpScale: 0.12,
    color: ghost ? 0x67d188 : 0xffffff,
    roughness: 0.88,
    metalness: 0.04,
    envMapIntensity: 0.36,
    transparent: ghost,
    opacity: ghost ? 0.52 : 1,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    map: ghost ? null : textures.metalAlbedo,
    roughnessMap: ghost ? null : textures.metalRoughness,
    color: ghost ? 0x67d188 : 0xffffff,
    roughness: 0.52,
    metalness: 0.72,
    transparent: ghost,
    opacity: ghost ? 0.52 : 1,
  });
  const tarpMat = new THREE.MeshStandardMaterial({
    map: ghost ? null : textures.fabricAlbedo,
    bumpMap: ghost ? null : textures.fabricBump,
    bumpScale: 0.04,
    color: ghost ? 0x67d188 : 0x5c5340,
    roughness: 0.96,
    metalness: 0.02,
    envMapIntensity: 0.28,
    side: THREE.DoubleSide,
    transparent: ghost,
    opacity: ghost ? 0.52 : 1,
  });

  if (type === 'shelter') {
    // Raised planked porch deck + entry step
    const deck = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.28, 4.3), woodMat);
    deck.position.y = 0.14;
    deck.receiveShadow = !ghost;
    group.add(deck);
    const step = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.14, 0.65), woodMat);
    step.position.set(0, 0.07, 2.38);
    group.add(step);

    // 4 round timber posts with diagonal knee-braces
    for (const px of [-2.12, 2.12]) {
      for (const pz of [-1.85, 1.85]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.145, 2.55, 8), woodMat);
        post.position.set(px, 1.38, pz);
        post.castShadow = !ghost;
        group.add(post);
      }
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.85, 0.12), woodMat);
      brace.position.set(px, 2.3, 1.48);
      brace.rotation.x = 0.72;
      group.add(brace);
    }

    // Back planked wall + half side walls for windbreak realism
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(4.45, 2.35, 0.18), woodMat);
    backWall.position.set(0, 1.35, -1.86);
    backWall.castShadow = !ghost;
    group.add(backWall);
    for (const sx of [-2.16, 2.16]) {
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.45, 2.8), woodMat);
      sideWall.position.set(sx, 0.92, -0.45);
      sideWall.castShadow = !ghost;
      group.add(sideWall);
    }

    // Pitched gable corrugated-metal/tarp roof with exposed ridge beam & overhanging eaves
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 5.25), woodMat);
    ridge.position.set(0, 3.38, 0);
    group.add(ridge);
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(3.08, 0.12, 5.25), side < 0 ? metalMat : tarpMat);
      panel.position.set(side * 1.32, 2.9, 0);
      panel.rotation.z = -side * 0.36;
      panel.castShadow = !ghost;
      group.add(panel);
      // Exposed rafters
      for (const rz of [-2.1, -0.7, 0.7, 2.1]) {
        const rafter = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.12, 0.12), woodMat);
        rafter.position.set(side * 1.3, 2.8, rz);
        rafter.rotation.z = -side * 0.36;
        group.add(rafter);
      }
    }

    // Interior sleeping cot with folded blanket + ammo crate
    if (!ghost) {
      const cot = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.38, 2.05), woodMat);
      cot.position.set(-1.15, 0.45, -0.55);
      group.add(cot);
      const blanket = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.16, 1.4), tarpMat);
      blanket.position.set(-1.15, 0.68, -0.75);
      group.add(blanket);
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.56, 0.62), metalMat);
      crate.position.set(1.25, 0.54, -1.1);
      group.add(crate);
      group.add(makeDirectionalCastShadow(textures.longShadow, 5.8, 6.8, -0.78, 0.48));
    }
  } else if (type === 'wall') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.55, 0.58), metalMat);
    base.position.y = 0.28;
    group.add(base);
    for (let i = -3; i <= 3; i++) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 2.8 + (i % 2) * 0.22, 8), woodMat);
      post.position.set(i * 0.56, 1.5, 0);
      post.castShadow = !ghost;
      group.add(post);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.22, 0.68), metalMat);
    rail.position.y = 1.9;
    group.add(rail);
    if (!ghost) group.add(makeDirectionalCastShadow(textures.longShadow, 4.6, 3.8, -0.78, 0.4));
  } else if (type === 'storage') {
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.15, 1.25), woodMat);
    crate.position.y = 0.58;
    crate.castShadow = !ghost;
    group.add(crate);
    const band1 = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.1, 1.3), metalMat);
    band1.position.y = 0.92;
    group.add(band1);
    const latch = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.12), metalMat);
    latch.position.set(0, 0.85, 0.65);
    group.add(latch);
    if (!ghost) group.add(makeContactShadow(textures.contactShadow, 1.4, 0.55));
  } else if (type === 'workbench') {
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.18, 1.28), woodMat);
    top.position.y = 1.02;
    top.castShadow = !ghost;
    group.add(top);
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.1, 1.04), woodMat);
    shelf.position.y = 0.34;
    group.add(shelf);
    for (const sx of [-1.14, 1.14]) {
      for (const sz of [-0.48, 0.48]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.0, 0.12), metalMat);
        leg.position.set(sx, 0.5, sz);
        group.add(leg);
      }
    }
    const vise = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.26), metalMat);
    vise.position.set(-0.9, 1.24, 0.28);
    group.add(vise);
    const rack = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.78, 0.1), metalMat);
    rack.position.set(0, 1.52, -0.56);
    group.add(rack);
    // Hanging shop tools silhouette on pegboard
    for (let t = 0; t < 3; t++) {
      const tool = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34 + t * 0.05, 0.04), woodMat);
      tool.position.set(-0.65 + t * 0.55, 1.52, -0.49);
      tool.rotation.z = t === 1 ? 0.12 : -0.08;
      group.add(tool);
    }
    if (!ghost) group.add(makeDirectionalCastShadow(textures.longShadow, 2.9, 3.0, -0.78, 0.42));
  } else if (type === 'farm') {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.28, 3.4), woodMat);
    frame.position.y = 0.14;
    group.add(frame);
    const soil = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 0.2, 3.0),
      new THREE.MeshStandardMaterial({ color: ghost ? 0x67d188 : 0x2f2116, roughness: 0.98, transparent: ghost, opacity: ghost ? 0.52 : 1 })
    );
    soil.position.y = 0.22;
    group.add(soil);
    const bushMat = new THREE.MeshStandardMaterial({
      color: ghost ? 0x67d188 : 0xffffff,
      map: ghost ? null : textures.leafCluster,
      alphaTest: ghost ? 0 : 0.34,
      side: THREE.DoubleSide,
      roughness: 0.94,
      envMapIntensity: 0.22,
      transparent: ghost,
      opacity: ghost ? 0.52 : 1,
    });
    for (const bx of [-0.8, 0.8]) {
      for (const bz of [-0.8, 0.8]) {
        const cardA = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.85), bushMat);
        cardA.position.set(bx, 0.65, bz);
        group.add(cardA);
        const cardB = cardA.clone();
        cardB.rotation.y = Math.PI * 0.5;
        group.add(cardB);
      }
    }
  } else if (type === 'watchtower') {
    for (const sx of [-1.42, 1.42]) {
      for (const sz of [-1.42, 1.42]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 6.2, 8), woodMat);
        post.position.set(sx, 3.1, sz);
        post.castShadow = !ghost;
        group.add(post);
      }
    }
    // Cross-braces & rear ladder rungs
    for (const braceY of [1.6, 3.2]) {
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.12, 0.12), woodMat);
      b1.position.set(0, braceY, 1.42);
      b1.rotation.z = 0.45;
      group.add(b1);
      const b2 = b1.clone();
      b2.position.z = -1.42;
      b2.rotation.z = -0.45;
      group.add(b2);
    }
    for (let r = 0; r < 9; r++) {
      const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.72, 6).rotateZ(Math.PI / 2), woodMat);
      rung.position.set(0, 0.5 + r * 0.48, -1.52);
      group.add(rung);
    }
    const deck = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.26, 3.8), woodMat);
    deck.position.y = 4.6;
    deck.castShadow = !ghost;
    group.add(deck);
    for (const side of [-1.78, 1.78]) {
      const r1 = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.9, 0.14), metalMat);
      r1.position.set(0, 5.15, side);
      group.add(r1);
    }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.05, 1.65, 4), tarpMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 6.95;
    roof.castShadow = !ghost;
    group.add(roof);
    if (!ghost) group.add(makeDirectionalCastShadow(textures.longShadow, 4.4, 8.8, -0.78, 0.45));
  }

  return group;
}

export function getFactionColors(faction: FactionId, role: string, archetype?: EnemyArchetype): [number, number] {
  if (role === 'enemy') {
    if (archetype === 'brute') return [0x3d3b37, 0x6e2b20];
    if (archetype === 'raider') return [0x542c24, 0x333536];
    if (archetype === 'stalker') return [0x2e332f, 0x5c392e];
    return [0x394147, 0xd9822b];
  }
  switch (faction) {
    case 'haven':
      return [0x364d36, 0x5e5342];
    case 'iron_syndicate':
      return [0x30424d, 0x515b61];
    case 'scav_pack':
      return [0x613227, 0x3f3932];
    case 'remnant':
      return [0x3a3f42, 0xb88138];
  }
}

export function buildRuinedBuilding(
  textures: ProceduralTextureSet,
  width: number,
  height: number,
  depth: number,
  accent: 'concrete' | 'military' | 'industrial'
): THREE.Group {
  const group = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({
    map: accent === 'industrial' ? textures.metalAlbedo : textures.concreteAlbedo,
    bumpMap: textures.concreteBump,
    bumpScale: 0.24,
    ...(accent === 'industrial' ? { roughnessMap: textures.metalRoughness } : {}),
    color: accent === 'military' ? 0x807e6c : 0xd9d6ce,
    roughness: accent === 'industrial' ? 0.56 : 0.92,
    metalness: accent === 'industrial' ? 0.62 : 0.05,
    envMapIntensity: 0.45,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x2e3235,
    roughness: 0.48,
    metalness: 0.72,
  });

  const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), wallMat);
  body.position.y = height / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Roof parapet, rooftop AC unit, rusted exhaust vent & antenna mast
  const ledge = new THREE.Mesh(new THREE.BoxGeometry(width + 0.6, 0.6, depth + 0.6), trimMat);
  ledge.position.y = height - 0.12;
  group.add(ledge);
  const hvac = new THREE.Mesh(new THREE.BoxGeometry(Math.min(2.6, width * 0.34), 1.15, Math.min(2.0, depth * 0.28)), trimMat);
  hvac.position.set(-width * 0.18, height + 0.65, 0.2);
  group.add(hvac);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 4.2, 6), trimMat);
  antenna.position.set(width * 0.25, height + 2.1, -depth * 0.2);
  group.add(antenna);

  // Corner concrete pilasters + mullioned recessed windows
  for (const cx of [-width * 0.48, width * 0.48]) {
    for (const cz of [-depth * 0.48, depth * 0.48]) {
      const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.65, height + 0.1, 0.65), trimMat);
      pilaster.position.set(cx, height / 2, cz);
      group.add(pilaster);
    }
  }
  const winMat = new THREE.MeshStandardMaterial({ color: 0x0e1316, roughness: 0.14, metalness: 0.88 });
  const cols = Math.max(2, Math.floor(width / 3.2));
  const rows = Math.max(1, Math.floor(height / 3.4));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = -width * 0.34 + (c / Math.max(1, cols - 1)) * width * 0.68;
      const wy = 2.2 + r * 3.1;
      if (wy > height - 1.4) continue;
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.42, depth + 0.12), winMat);
      win.position.set(wx, wy, 0);
      group.add(win);
      // Window frame & cross mullions
      const sill = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.14, depth + 0.26), trimMat);
      sill.position.set(wx, wy - 0.72, 0);
      group.add(sill);
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.42, depth + 0.18), trimMat);
      mullion.position.set(wx, wy, 0);
      group.add(mullion);
    }
  }

  // Grounded debris rubble clusters along building base
  const rubbleMat = new THREE.MeshStandardMaterial({
    map: textures.rockAlbedo,
    bumpMap: textures.rockBump,
    bumpScale: 0.16,
    roughness: 0.96,
  });
  for (let i = 0; i < 4; i++) {
    const rb = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55 + (i % 2) * 0.35, 1), rubbleMat);
    rb.position.set((i % 2 === 0 ? -1 : 1) * (width * 0.48 + 0.45), 0.24, (i < 2 ? -1 : 1) * (depth * 0.35));
    rb.scale.set(1.2, 0.55, 1.0);
    group.add(rb);
  }

  group.add(makeDirectionalCastShadow(textures.longShadow, width * 1.32, height * 1.05 + depth * 0.85, -0.78, 0.64));
  return group;
}

export function buildResourceProp(
  kind: 'tree' | 'scrap' | 'ore' | 'berries' | 'water' | 'crate' | 'relic',
  textures: ProceduralTextureSet
): THREE.Group {
  const group = new THREE.Group();

  if (kind === 'scrap') {
    const mat = new THREE.MeshStandardMaterial({
      map: textures.metalAlbedo,
      roughnessMap: textures.metalRoughness,
      color: 0xffffff,
      roughness: 0.56,
      metalness: 0.72,
    });
    const rubberMat = new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.9, metalness: 0.05 });
    // Bent sheet plate + rusted pipes + old spare tire + engine drum
    const plate = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.08, 0.95), mat);
    plate.position.set(-0.08, 0.14, 0.05);
    plate.rotation.set(0.14, 0.35, -0.18);
    plate.castShadow = true;
    group.add(plate);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.68, 12), mat);
    drum.position.set(0.32, 0.3, -0.18);
    drum.rotation.z = 1.28;
    drum.rotation.y = 0.4;
    drum.castShadow = true;
    group.add(drum);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1.48, 8).rotateZ(Math.PI / 2), mat);
    pipe.position.set(0.05, 0.24, 0.28);
    pipe.rotation.y = -0.52;
    pipe.rotation.z = 0.16;
    group.add(pipe);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.1, 8, 16), rubberMat);
    wheel.rotation.x = Math.PI / 2 - 0.38;
    wheel.position.set(-0.46, 0.24, -0.22);
    wheel.castShadow = true;
    group.add(wheel);
    group.add(makeContactShadow(textures.contactShadow, 1.15, 0.58));
  } else if (kind === 'ore') {
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.95, 2),
      new THREE.MeshStandardMaterial({
        map: textures.rockAlbedo,
        bumpMap: textures.rockBump,
        bumpScale: 0.2,
        color: 0x8f8e8c,
        roughness: 0.94,
        metalness: 0.08,
      })
    );
    rock.position.y = 0.52;
    rock.scale.set(1.18, 0.78, 1.0);
    rock.castShadow = true;
    group.add(rock);
    const veinMat = new THREE.MeshStandardMaterial({ color: 0xb97c4c, roughness: 0.3, metalness: 0.82 });
    const vein = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), veinMat);
    vein.position.set(0.45, 0.82, 0.35);
    group.add(vein);
    const vein2 = vein.clone();
    vein2.position.set(-0.35, 0.9, -0.2);
    vein2.scale.setScalar(0.8);
    group.add(vein2);
    group.add(makeContactShadow(textures.contactShadow, 1.35, 0.58));
  } else if (kind === 'berries') {
    // Organic broadleaf shrub built from intersecting alpha-cutout twig cards (zero dodecahedron blobs)
    const leafMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.leafCluster,
      alphaTest: 0.34,
      side: THREE.DoubleSide,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.18,
    });
    const depthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: textures.leafCluster,
      alphaTest: 0.34,
    });
    const twigMat = new THREE.MeshStandardMaterial({
      map: textures.barkAlbedo,
      roughness: 0.95,
    });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.3;
      const twig = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.036, 0.65, 5), twigMat);
      twig.position.set(Math.cos(a) * 0.12, 0.28, Math.sin(a) * 0.12);
      twig.rotation.z = Math.cos(a) * 0.38;
      twig.rotation.x = Math.sin(a) * 0.38;
      group.add(twig);
    }
    const cardGeo = new THREE.PlaneGeometry(1.22, 1.12);
    for (let c = 0; c < 4; c++) {
      const card = new THREE.Mesh(cardGeo, leafMat);
      card.customDepthMaterial = depthMat;
      card.position.set((c % 2 === 0 ? -0.14 : 0.14), 0.52 + (c === 2 ? 0.08 : 0), c < 2 ? 0.08 : -0.1);
      card.rotation.y = (c / 4) * Math.PI + 0.25;
      card.rotation.x = (c % 2 === 0 ? 0.14 : -0.12);
      card.castShadow = true;
      group.add(card);
    }
    const berryMat = new THREE.MeshStandardMaterial({
      color: 0xb83546,
      emissive: 0x3b0c12,
      emissiveIntensity: 0.28,
      roughness: 0.24,
      metalness: 0.08,
    });
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const r = 0.26 + (i % 3) * 0.11;
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.056, 8, 8), berryMat);
      b.position.set(Math.cos(a) * r, 0.5 + (i % 2) * 0.2, Math.sin(a) * r);
      group.add(b);
    }
    group.add(makeContactShadow(textures.contactShadow, 0.96, 0.54));
  } else if (kind === 'crate') {
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 0.8, 0.88),
      new THREE.MeshStandardMaterial({
        map: textures.woodAlbedo,
        bumpMap: textures.woodBump,
        bumpScale: 0.1,
        roughness: 0.86,
        metalness: 0.08,
      })
    );
    box.position.y = 0.4;
    box.castShadow = true;
    group.add(box);
    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(1.22, 0.12, 0.92),
      new THREE.MeshStandardMaterial({ color: 0xd9822b, roughness: 0.42, metalness: 0.6 })
    );
    trim.position.y = 0.68;
    group.add(trim);
    group.add(makeContactShadow(textures.contactShadow, 0.98, 0.58));
  } else if (kind === 'relic') {
    const ped = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.92, 0.58, 10),
      new THREE.MeshStandardMaterial({ color: 0x31363b, roughness: 0.42, metalness: 0.78 })
    );
    ped.position.y = 0.29;
    group.add(ped);
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.46, 0),
      new THREE.MeshStandardMaterial({
        color: 0xffc668,
        emissive: 0xe68c24,
        emissiveIntensity: 2.1,
        roughness: 0.14,
        metalness: 0.65,
      })
    );
    core.position.y = 1.3;
    group.add(core);
    const light = new THREE.PointLight(0xf0a449, 10, 14, 1.8);
    light.position.y = 1.4;
    group.add(light);
    group.add(makeContactShadow(textures.contactShadow, 1.15, 0.6));
  }

  return group;
}
