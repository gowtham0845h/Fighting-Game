import * as THREE from 'three';
import type { ActionState, ArmorSkinId, EnemyType, HeroCostumeId, HeroId, WeaponSlotId } from '../types';
import { getSkinDef } from '../storage';
import { getHeroPalette } from '../heroes';
import type { ProceduralTexturePack } from './Textures';

export interface ArticulatedFighter {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  leftForearm: THREE.Group;
  rightArm: THREE.Group;
  rightForearm: THREE.Group;
  leftLeg: THREE.Group;
  leftKnee: THREE.Group;
  leftFoot?: THREE.Group;
  rightLeg: THREE.Group;
  rightKnee: THREE.Group;
  rightFoot?: THREE.Group;
  weaponPivot: THREE.Group;
  weaponMeshes?: Record<WeaponSlotId, THREE.Group>;
  magazines?: Partial<Record<WeaponSlotId, THREE.Group>>;
  chargingHandles?: Partial<Record<WeaponSlotId, THREE.Object3D>>;
  muzzleFlashes?: Partial<Record<WeaponSlotId, THREE.Group>>;
  muzzleTips?: Partial<Record<WeaponSlotId, THREE.Vector3>>;
  muzzleFlash?: THREE.Group;
  muzzleTipLocal?: THREE.Vector3;
  backpackMesh?: THREE.Group;
  armorUpgradeMeshes?: {
    lv2: THREE.Group;
    lv3: THREE.Group;
  };
  shieldMesh?: THREE.Group;
  slashTrail: THREE.Mesh;
  contactShadow: THREE.Mesh;
  telegraphMesh?: THREE.Mesh;
  eyelids?: [THREE.Mesh, THREE.Mesh];
  armorMaterials: THREE.MeshStandardMaterial[];
  emissiveMaterial: THREE.MeshStandardMaterial;
  baseScale: number;
}

export interface FirstPersonRig {
  root: THREE.Group;
  gunPivot: THREE.Group;
  weaponGroups: Record<WeaponSlotId, THREE.Group>;
  magazines: Partial<Record<WeaponSlotId, THREE.Group>>;
  chargingHandles: Partial<Record<WeaponSlotId, THREE.Object3D>>;
  muzzleFlashes: Partial<Record<WeaponSlotId, THREE.Group>>;
  muzzleFlash: THREE.Group;
  lArmGroup: THREE.Group;
  rArmGroup: THREE.Group;
  activeSlot: WeaponSlotId;
  recoilOffset: number;
  recoilRot: number;
  reloadTilt: number;
  knifeSwingTimer: number;
  swayX: number;
  swayY: number;
}

export interface FighterVisualOptions {
  isPlayer: boolean;
  skinId?: ArmorSkinId;
  heroId?: HeroId;
  costumeVariant?: HeroCostumeId;
  enemyType?: EnemyType;
  isElite?: boolean;
  textures?: ProceduralTexturePack;
}

function createLatheLimb(
  rTop: number,
  rMid: number,
  rBot: number,
  height: number,
  seg = 16
): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.001, -height),
    new THREE.Vector2(rBot, -height + 0.015),
    new THREE.Vector2(rBot * 1.08, -height * 0.72),
    new THREE.Vector2(rMid, -height * 0.42),
    new THREE.Vector2((rTop + rMid) * 0.52, -height * 0.2),
    new THREE.Vector2(rTop, -0.015),
    new THREE.Vector2(0.001, 0),
  ];
  return new THREE.LatheGeometry(pts, seg);
}

function createBeveledPlateGeo(w: number, h: number, depth: number, chamfer = 0.03): THREE.ExtrudeGeometry {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + chamfer, -hh);
  shape.lineTo(hw - chamfer, -hh);
  shape.lineTo(hw, -hh + chamfer);
  shape.lineTo(hw * 0.92, hh - chamfer * 1.4);
  shape.lineTo(hw * 0.58, hh);
  shape.lineTo(-hw * 0.58, hh);
  shape.lineTo(-hw * 0.92, hh - chamfer * 1.4);
  shape.lineTo(-hw, -hh + chamfer);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

function createSculptedHand(
  skinMat: THREE.Material,
  gloveMat: THREE.Material,
  side: 'left' | 'right',
  grippingGun: boolean
): THREE.Group {
  const hand = new THREE.Group();
  const s = side === 'right' ? 1 : -1;

  // Anatomical tapered wrist transition
  const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.044, 12), skinMat);
  wrist.position.y = 0.01;
  hand.add(wrist);

  // Smooth anatomical palm + thenar thumb muscle mound
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 12), skinMat);
  palm.scale.set(0.92, 1.18, 0.54);
  palm.position.set(0, -0.046, 0);
  palm.castShadow = true;
  hand.add(palm);

  const thenar = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 10), skinMat);
  thenar.scale.set(0.85, 1.25, 0.78);
  thenar.position.set(-0.024 * s, -0.046, 0.014);
  hand.add(thenar);

  // Slim tactical fingerless knuckle strap + wrist wrap (leaves realistic human fingers & skin exposed)
  const knuckleWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.04, 0.042, 12), gloveMat);
  knuckleWrap.scale.set(0.95, 1, 0.58);
  knuckleWrap.position.set(0, -0.056, 0);
  hand.add(knuckleWrap);

  const knuckleRidge = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.058, 4, 8), gloveMat);
  knuckleRidge.rotation.x = Math.PI / 2;
  knuckleRidge.position.set(0.018 * s, -0.078, 0);
  hand.add(knuckleRidge);

  const nailMat = new THREE.MeshPhysicalMaterial({
    color: 0xe8c7b8,
    roughness: 0.25,
    clearcoat: 0.7,
    clearcoatRoughness: 0.2,
  });

  // 4 Articulated 3-Joint Fingers (proximal + middle + distal phalanges + fingernails)
  for (let i = 0; i < 4; i++) {
    const fGroup = new THREE.Group();
    const zOff = (i - 1.5) * 0.0185;
    const lenScale = i === 1 ? 1.08 : i === 3 ? 0.84 : 1.0;
    fGroup.position.set(0, -0.088, zOff);

    const prox = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, 0.024 * lenScale, 5, 8), skinMat);
    prox.position.y = -0.016 * lenScale;

    const midGroup = new THREE.Group();
    midGroup.position.y = -0.032 * lenScale;
    midGroup.rotation.z = grippingGun ? 0.92 * s : 0.3 * s;

    const mid = new THREE.Mesh(new THREE.CapsuleGeometry(0.0078, 0.018 * lenScale, 5, 8), skinMat);
    mid.position.y = -0.012 * lenScale;

    const distGroup = new THREE.Group();
    distGroup.position.y = -0.024 * lenScale;
    distGroup.rotation.z = grippingGun ? 0.78 * s : 0.24 * s;

    const dist = new THREE.Mesh(new THREE.CapsuleGeometry(0.0072, 0.014 * lenScale, 5, 8), skinMat);
    dist.position.y = -0.01 * lenScale;

    const nail = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.01, 0.009), nailMat);
    nail.position.set(0.0065 * s, -0.012 * lenScale, 0);

    distGroup.add(dist, nail);
    midGroup.add(mid, distGroup);
    fGroup.rotation.z = grippingGun ? 0.58 * s : 0.22 * s;
    fGroup.add(prox, midGroup);
    hand.add(fGroup);
  }

  // 2-Joint Opposable Thumb wrapping cleanly over grip
  const thumbGroup = new THREE.Group();
  thumbGroup.position.set(-0.034 * s, -0.044, 0.026);
  thumbGroup.rotation.set(0.55, 0, grippingGun ? -0.45 * s : 0.3 * s);
  const thumbProx = new THREE.Mesh(new THREE.CapsuleGeometry(0.0105, 0.024, 5, 8), skinMat);
  thumbProx.position.y = -0.014;
  const thumbDist = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.018, 5, 8), skinMat);
  thumbDist.position.set(0.006 * s, -0.034, 0);
  thumbDist.rotation.z = grippingGun ? 0.55 * s : 0.2 * s;
  thumbGroup.add(thumbProx, thumbDist);
  hand.add(thumbGroup);

  return hand;
}

function createMuzzleFlashMesh(): THREE.Group {
  const flash = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffd166,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const core = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), coreMat);
  core.scale.set(1, 1, 2.4);
  flash.add(core);

  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.28, 5), mat);
    fin.rotation.x = Math.PI / 2;
    fin.rotation.z = (i * Math.PI) / 2;
    fin.position.z = 0.14;
    flash.add(fin);
  }
  flash.visible = false;
  return flash;
}

export function createTacticalKnife(
  gunmetalMat: THREE.Material,
  polymerMat: THREE.Material,
  accentMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.14, 8), polymerMat);
  handle.position.set(0, -0.02, 0);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.016, 0.068), accentMat);
  guard.position.set(0, 0.055, 0.008);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.23, 0.044), gunmetalMat);
  blade.position.set(0, 0.175, 0.012);
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.19, 0.01), accentMat);
  spine.position.set(0, 0.16, -0.009);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.08, 4), gunmetalMat);
  tip.scale.set(0.32, 1, 1);
  tip.position.set(0, 0.325, 0.012);
  g.add(handle, guard, blade, spine, tip);
  return g;
}

export function createRealisticFirearm(
  variant: 'rifle' | 'smg' | 'sniper' | 'pistol' | 'minigun' | 'warlord_cannon',
  gunmetalMat: THREE.Material,
  polymerMat: THREE.Material,
  accentMat: THREE.Material
): {
  group: THREE.Group;
  muzzleFlash: THREE.Group;
  muzzleTip: THREE.Vector3;
  magazine?: THREE.Group;
  chargingHandle?: THREE.Object3D;
} {
  const g = new THREE.Group();

  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.2,
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.78,
  });

  if (variant === 'pistol') {
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.055, 0.26), gunmetalMat);
    slide.position.set(0, 0.05, 0.06);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.035, 0.22), polymerMat);
    frame.position.set(0, 0.015, 0.05);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.12, 0.055), polymerMat);
    grip.position.set(0, -0.05, -0.02);
    grip.rotation.x = 0.22;
    const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 10), gunmetalMat);
    suppressor.rotation.x = Math.PI / 2;
    suppressor.position.set(0, 0.048, 0.26);
    g.add(slide, frame, grip, suppressor);
    const muzzleFlash = createMuzzleFlashMesh();
    muzzleFlash.position.set(0, 0.048, 0.35);
    g.add(muzzleFlash);
    return { group: g, muzzleFlash, muzzleTip: new THREE.Vector3(0, 0.048, 0.35) };
  }

  if (variant === 'minigun' || variant === 'warlord_cannon') {
    const isBoss = variant === 'warlord_cannon';
    const scale = isBoss ? 1.45 : 1.1;
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.38, 12), gunmetalMat);
    drum.rotation.x = Math.PI / 2;
    drum.position.set(0, 0.04, 0.12);
    const ammoBox = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.22), accentMat);
    ammoBox.position.set(0.12, -0.08, 0.05);
    g.add(drum, ammoBox);

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.65, 8), gunmetalMat);
      b.rotation.x = Math.PI / 2;
      b.position.set(Math.cos(a) * 0.065, 0.04 + Math.sin(a) * 0.065, 0.56);
      g.add(b);
    }
    const clamp = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.05, 12), accentMat);
    clamp.rotation.x = Math.PI / 2;
    clamp.position.set(0, 0.04, 0.78);
    g.add(clamp);

    if (isBoss) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.72), accentMat);
      blade.position.set(0, -0.09, 0.62);
      g.add(blade);
    }

    g.scale.setScalar(scale);
    const muzzleFlash = createMuzzleFlashMesh();
    muzzleFlash.scale.setScalar(1.6);
    muzzleFlash.position.set(0, 0.04, 0.92);
    g.add(muzzleFlash);
    return { group: g, muzzleFlash, muzzleTip: new THREE.Vector3(0, 0.04, 0.92 * scale) };
  }

  // Tactical Assault Rifle / SMG / Sniper
  const isSniper = variant === 'sniper';
  const isSmg = variant === 'smg';
  const barrelLen = isSniper ? 0.58 : isSmg ? 0.2 : 0.36;

  // Upper & lower receiver
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.085, 0.32), gunmetalMat);
  receiver.position.set(0, 0.055, 0.06);
  receiver.castShadow = true;

  // Pistol grip
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.055), polymerMat);
  grip.position.set(0, -0.02, -0.01);
  grip.rotation.x = 0.28;

  // Trigger guard
  const tGuard = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.03, 0.06), polymerMat);
  tGuard.position.set(0, 0.005, 0.045);

  // Curved Tactical Magazine Assembly (pivoted at top magwell lip for physical extraction/insertion IK)
  const magazine = new THREE.Group();
  magazine.position.set(0, 0.02, 0.12);
  const magHeight = isSniper ? 0.13 : 0.165;
  const magBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.034, magHeight, isSniper ? 0.072 : 0.058),
    polymerMat
  );
  magBody.position.set(0, -magHeight * 0.5, 0);
  magBody.rotation.x = isSniper ? -0.06 : -0.18;
  const magBaseplate = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.022, isSniper ? 0.078 : 0.066),
    accentMat
  );
  magBaseplate.position.set(0, -magHeight + 0.004, isSniper ? 0.004 : 0.014);
  magBaseplate.rotation.x = isSniper ? -0.06 : -0.18;
  const magCartridgeLip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.008, isSniper ? 0.054 : 0.044, 8),
    accentMat
  );
  magCartridgeLip.rotation.x = Math.PI / 2;
  magCartridgeLip.position.set(0, 0.004, 0);
  magazine.add(magBody, magBaseplate, magCartridgeLip);

  // Reciprocating Charging Handle / Bolt Latch on left side of upper receiver
  const chargingHandle = new THREE.Group();
  chargingHandle.position.set(-0.028, 0.088, -0.03);
  const boltStem = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.014, 0.036), gunmetalMat);
  const boltLatch = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.016, 0.018), accentMat);
  boltLatch.position.set(-0.014, 0, -0.006);
  chargingHandle.add(boltStem, boltLatch);

  // M-LOK / RIS Handguard + Vertical Angled Foregrip
  const handguard = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.034, isSmg ? 0.16 : 0.26, 8),
    polymerMat
  );
  handguard.rotation.x = Math.PI / 2;
  handguard.position.set(0, 0.062, isSmg ? 0.25 : 0.32);

  const foregrip = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.085, 8), polymerMat);
  foregrip.position.set(0, 0.01, isSmg ? 0.24 : 0.3);
  foregrip.rotation.x = 0.12;

  // Precision Steel Barrel + Muzzle Brake
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.014, barrelLen, 10), gunmetalMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.064, 0.24 + barrelLen * 0.5);

  const muzzleBrake = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.018, 0.065, 8), gunmetalMat);
  muzzleBrake.rotation.x = Math.PI / 2;
  const tipZ = 0.24 + barrelLen + 0.03;
  muzzleBrake.position.set(0, 0.064, tipZ);

  // Adjustable Buttstock
  const stockTube = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 8), gunmetalMat);
  stockTube.rotation.x = Math.PI / 2;
  stockTube.position.set(0, 0.06, -0.18);
  const stockPad = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.12, 0.08), polymerMat);
  stockPad.position.set(0, 0.04, -0.27);

  // Holographic / Sniper Optic Scope on top rail
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.014, 0.26), gunmetalMat);
  rail.position.set(0, 0.102, 0.08);
  const opticBody = new THREE.Mesh(
    new THREE.CylinderGeometry(isSniper ? 0.028 : 0.022, isSniper ? 0.026 : 0.022, isSniper ? 0.18 : 0.08, 10),
    gunmetalMat
  );
  opticBody.rotation.x = Math.PI / 2;
  opticBody.position.set(0, 0.128, 0.07);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(isSniper ? 0.024 : 0.018, 10), lensMat);
  lens.position.set(0, 0.128, isSniper ? 0.162 : 0.112);

  // Glowing holographic red-dot center reticle on rear face for FPS ADS clarity
  const reticle = new THREE.Mesh(
    new THREE.CircleGeometry(0.004, 8),
    new THREE.MeshBasicMaterial({ color: 0xff3b30, side: THREE.DoubleSide })
  );
  reticle.position.set(0, 0.128, isSniper ? -0.022 : 0.028);

  // Under-rail tactical laser accent
  const laser = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.024, 0.075), accentMat);
  laser.position.set(0.028, 0.06, 0.34);

  g.add(
    receiver,
    grip,
    tGuard,
    magazine,
    chargingHandle,
    handguard,
    foregrip,
    barrel,
    muzzleBrake,
    stockTube,
    stockPad,
    rail,
    opticBody,
    lens,
    reticle,
    laser
  );

  const muzzleFlash = createMuzzleFlashMesh();
  muzzleFlash.position.set(0, 0.064, tipZ + 0.04);
  g.add(muzzleFlash);

  return {
    group: g,
    muzzleFlash,
    muzzleTip: new THREE.Vector3(0, 0.064, tipZ + 0.04),
    magazine,
    chargingHandle,
  };
}

export function createFirstPersonViewModel(
  skinId: ArmorSkinId,
  textures: ProceduralTexturePack
): FirstPersonRig {
  const skin = getSkinDef(skinId);
  const root = new THREE.Group();
  const gunPivot = new THREE.Group();
  gunPivot.position.set(0.24, -0.24, -0.44);
  root.add(gunPivot);

  const skinMat = new THREE.MeshPhysicalMaterial({
    map: textures.skinMap,
    normalMap: textures.skinNormal,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.56,
    metalness: 0.02,
    sheen: 0.35,
    sheenColor: new THREE.Color(0xffa894),
    sheenRoughness: 0.6,
    clearcoat: 0.08,
    clearcoatRoughness: 0.55,
  });
  const sleeveMat = new THREE.MeshPhysicalMaterial({
    map: textures.camoMap,
    normalMap: textures.fabricNormal,
    color: new THREE.Color(skin.secondaryColor).lerp(new THREE.Color(0xd6d3c9), 0.52),
    roughness: 0.84,
    metalness: 0.05,
    sheen: 0.45,
    sheenRoughness: 0.75,
  });
  const gloveMat = new THREE.MeshStandardMaterial({
    map: textures.fabricMap,
    normalMap: textures.fabricNormal,
    color: 0x262422,
    roughness: 0.72,
    metalness: 0.1,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    map: textures.gunmetalMap,
    normalMap: textures.metalNormal,
    color: 0x3f3f46,
    metalness: 0.9,
    roughness: 0.25,
  });
  const polymerMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    roughness: 0.6,
    metalness: 0.15,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: skin.accentColor,
    metalness: 0.85,
    roughness: 0.22,
  });

  const rifle = createRealisticFirearm('rifle', gunmetalMat, polymerMat, accentMat);
  rifle.group.rotation.y = Math.PI;
  gunPivot.add(rifle.group);

  const sniper = createRealisticFirearm('sniper', gunmetalMat, polymerMat, accentMat);
  sniper.group.rotation.y = Math.PI;
  sniper.group.visible = false;
  gunPivot.add(sniper.group);

  const knife = createTacticalKnife(gunmetalMat, polymerMat, accentMat);
  knife.rotation.set(-1.1, 0.15, 0.2);
  knife.position.set(0.02, 0.04, 0.02);
  knife.visible = false;
  gunPivot.add(knife);

  // Right Forearm (muscular anatomical contour) + Sculpted Human Hand gripping pistol grip
  const rArmGroup = new THREE.Group();
  rArmGroup.position.set(0.06, -0.05, 0.18);
  rArmGroup.rotation.set(1.22, 0.12, -0.1);
  const rForearm = new THREE.Mesh(createLatheLimb(0.048, 0.044, 0.031, 0.34, 16), skinMat);
  const rSleeve = new THREE.Mesh(createLatheLimb(0.054, 0.052, 0.048, 0.17, 16), sleeveMat);
  rSleeve.position.y = 0.02;
  const rCuff = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.008, 8, 16), sleeveMat);
  rCuff.rotation.x = Math.PI / 2;
  rCuff.position.y = -0.15;
  const rHand = createSculptedHand(skinMat, gloveMat, 'right', true);
  rHand.position.y = -0.34;
  rHand.rotation.x = -0.25;
  rArmGroup.add(rForearm, rSleeve, rCuff, rHand);
  gunPivot.add(rArmGroup);

  // Left Forearm + Tactical Watch + Sculpted Human Hand cradling front handguard
  const lArmGroup = new THREE.Group();
  lArmGroup.position.set(-0.22, -0.1, -0.14);
  lArmGroup.rotation.set(1.38, -0.45, 0.25);
  const lForearm = new THREE.Mesh(createLatheLimb(0.047, 0.043, 0.03, 0.38, 16), skinMat);
  const lSleeve = new THREE.Mesh(createLatheLimb(0.053, 0.051, 0.047, 0.19, 16), sleeveMat);
  lSleeve.position.y = 0.02;
  const lCuff = new THREE.Mesh(new THREE.TorusGeometry(0.047, 0.008, 8, 16), sleeveMat);
  lCuff.rotation.x = Math.PI / 2;
  lCuff.position.y = -0.17;
  const watchBand = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.024, 14), polymerMat);
  watchBand.position.y = -0.29;
  const watchDial = new THREE.Mesh(
    new THREE.CylinderGeometry(0.017, 0.017, 0.012, 12),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  );
  watchDial.rotation.z = Math.PI / 2;
  watchDial.position.set(0.033, -0.29, 0);
  const lHand = createSculptedHand(skinMat, gloveMat, 'left', true);
  lHand.position.y = -0.38;
  lArmGroup.add(lForearm, lSleeve, lCuff, watchBand, watchDial, lHand);
  gunPivot.add(lArmGroup);

  return {
    root,
    gunPivot,
    weaponGroups: {
      rifle: rifle.group,
      sniper: sniper.group,
      knife,
    },
    magazines: {
      rifle: rifle.magazine,
      sniper: sniper.magazine,
    },
    chargingHandles: {
      rifle: rifle.chargingHandle,
      sniper: sniper.chargingHandle,
    },
    muzzleFlashes: {
      rifle: rifle.muzzleFlash,
      sniper: sniper.muzzleFlash,
    },
    muzzleFlash: rifle.muzzleFlash,
    lArmGroup,
    rArmGroup,
    activeSlot: 'rifle',
    recoilOffset: 0,
    recoilRot: 0,
    reloadTilt: 0,
    knifeSwingTimer: 0,
    swayX: 0,
    swayY: 0,
  };
}

export function setFirstPersonWeapon(rig: FirstPersonRig, slot: WeaponSlotId) {
  if (rig.activeSlot === slot) return;
  rig.activeSlot = slot;
  rig.weaponGroups.rifle.visible = slot === 'rifle';
  rig.weaponGroups.sniper.visible = slot === 'sniper';
  rig.weaponGroups.knife.visible = slot === 'knife';
  rig.lArmGroup.visible = slot !== 'knife';
  (['rifle', 'sniper'] as const).forEach((k) => {
    const mag = rig.magazines[k];
    if (mag) {
      mag.visible = true;
      mag.position.set(0, 0.02, 0.12);
      mag.rotation.set(0, 0, 0);
    }
    const ch = rig.chargingHandles[k];
    if (ch) ch.position.set(-0.028, 0.088, -0.03);
  });
  if (rig.muzzleFlashes.rifle) rig.muzzleFlashes.rifle.visible = false;
  if (rig.muzzleFlashes.sniper) rig.muzzleFlashes.sniper.visible = false;
  if (slot === 'sniper' && rig.muzzleFlashes.sniper) {
    rig.muzzleFlash = rig.muzzleFlashes.sniper;
  } else if (rig.muzzleFlashes.rifle) {
    rig.muzzleFlash = rig.muzzleFlashes.rifle;
  }
}

export function createArticulatedFighter(opts: FighterVisualOptions): ArticulatedFighter {
  const root = new THREE.Group();
  const armorMaterials: THREE.MeshStandardMaterial[] = [];

  let primaryColor = 0x3f4742;
  let secondaryColor = 0x1c1e1d;
  let accentColor = 0xd97706;
  let emissiveColor = 0xf59e0b;
  let metalness = 0.78;
  let roughness = 0.36;
  let scale = 1.0;

  if (opts.isPlayer) {
    if (opts.heroId) {
      const pal = getHeroPalette(opts.heroId, opts.costumeVariant || 'standard');
      primaryColor = pal.primaryColor;
      secondaryColor = pal.secondaryColor;
      accentColor = pal.accentColor;
      emissiveColor = pal.emissiveColor;
      metalness = pal.metalness;
      roughness = pal.roughness;
      if (opts.heroId === 'titan_rage') scale = 1.16;
      else if (opts.heroId === 'widow_7') scale = 0.96;
      else if (opts.heroId === 'thunderborn') scale = 1.05;
    } else {
      const skin = getSkinDef(opts.skinId || 'iron_vanguard');
      primaryColor = skin.primaryColor;
      secondaryColor = skin.secondaryColor;
      accentColor = skin.accentColor;
      emissiveColor = skin.emissiveColor;
      metalness = skin.metalness;
      roughness = skin.roughness;
    }
  } else {
    switch (opts.enemyType) {
      case 'dummy':
        primaryColor = 0x6b5344;
        secondaryColor = 0x292524;
        accentColor = 0xdc2626;
        emissiveColor = 0x000000;
        metalness = 0.2;
        roughness = 0.85;
        scale = 1.04;
        break;
      case 'grunt':
        primaryColor = 0x4b5348;
        secondaryColor = 0x262624;
        accentColor = 0x991b1b;
        emissiveColor = 0xef4444;
        metalness = 0.45;
        roughness = 0.62;
        scale = 0.98;
        break;
      case 'brawler':
        primaryColor = 0x7f1d1d;
        secondaryColor = 0x1c1917;
        accentColor = 0xf97316;
        emissiveColor = 0xf97316;
        metalness = 0.52;
        roughness = 0.5;
        scale = 1.02;
        break;
      case 'shield_guard':
        primaryColor = 0x2a3644;
        secondaryColor = 0x111827;
        accentColor = 0x94a3b8;
        emissiveColor = 0x38bdf8;
        metalness = 0.82;
        roughness = 0.34;
        scale = 1.08;
        break;
      case 'archer':
        primaryColor = 0x283829;
        secondaryColor = 0x181c18;
        accentColor = 0x84cc16;
        emissiveColor = 0xa3e635;
        metalness = 0.32;
        roughness = 0.72;
        scale = 0.96;
        break;
      case 'heavy_brute':
        primaryColor = 0x3c2718;
        secondaryColor = 0x181615;
        accentColor = 0xd97706;
        emissiveColor = 0xf59e0b;
        metalness = 0.76;
        roughness = 0.42;
        scale = 1.36;
        break;
      case 'assassin':
        primaryColor = 0x18181b;
        secondaryColor = 0x09090b;
        accentColor = 0xa855f7;
        emissiveColor = 0xc084fc;
        metalness = 0.45;
        roughness = 0.54;
        scale = 0.97;
        break;
      case 'mini_boss':
        primaryColor = 0x3b0764;
        secondaryColor = 0x1e1b4b;
        accentColor = 0xfbbf24;
        emissiveColor = 0xf43f5e;
        metalness = 0.88;
        roughness = 0.25;
        scale = 1.5;
        break;
      case 'warlord':
        primaryColor = 0x1c1917;
        secondaryColor = 0x0c0a09;
        accentColor = 0xf59e0b;
        emissiveColor = 0xff3d00;
        metalness = 0.92;
        roughness = 0.22;
        scale = 1.82;
        break;
    }
    if (opts.isElite && opts.enemyType !== 'warlord') {
      scale *= 1.12;
      accentColor = 0xfef08a;
      emissiveColor = 0xf59e0b;
    }
  }

  const primaryMat = new THREE.MeshPhysicalMaterial({
    color: primaryColor,
    metalness,
    roughness,
    normalMap: opts.textures?.metalNormal || null,
    clearcoat: opts.isPlayer || opts.enemyType === 'warlord' || opts.enemyType === 'mini_boss' ? 0.55 : 0.22,
    clearcoatRoughness: 0.24,
  });
  const fabricTint = opts.isPlayer
    ? new THREE.Color(secondaryColor).lerp(new THREE.Color(0xd6d3c9), 0.52)
    : new THREE.Color(secondaryColor).lerp(new THREE.Color(0x9ca38f), 0.32);
  const fabricMat = new THREE.MeshPhysicalMaterial({
    map: opts.textures?.camoMap || opts.textures?.fabricMap || null,
    normalMap: opts.textures?.fabricNormal || null,
    color: fabricTint,
    metalness: 0.04,
    roughness: 0.85,
    sheen: 0.45,
    sheenRoughness: 0.75,
  });
  const isDummy = opts.enemyType === 'dummy';
  const skinColorTint = isDummy
    ? 0x8b6e56
    : opts.enemyType === 'heavy_brute'
      ? 0xe8c7b8
      : opts.enemyType === 'grunt'
        ? 0xf0dcd0
        : 0xffffff;
  const skinMat = new THREE.MeshPhysicalMaterial({
    map: opts.textures?.skinMap || null,
    normalMap: opts.textures?.skinNormal || null,
    normalScale: new THREE.Vector2(0.7, 0.7),
    color: skinColorTint,
    roughness: isDummy ? 0.85 : 0.56,
    metalness: 0.02,
    sheen: isDummy ? 0 : 0.35,
    sheenColor: new THREE.Color(0xffa894),
    sheenRoughness: 0.6,
    clearcoat: isDummy ? 0 : 0.08,
    clearcoatRoughness: 0.55,
  });
  const faceMat = new THREE.MeshPhysicalMaterial({
    map: opts.textures?.faceMap || opts.textures?.skinMap || null,
    normalMap: opts.textures?.skinNormal || null,
    normalScale: new THREE.Vector2(0.65, 0.65),
    color: skinColorTint,
    roughness: isDummy ? 0.85 : 0.54,
    metalness: 0.02,
    sheen: isDummy ? 0 : 0.38,
    sheenColor: new THREE.Color(0xffa894),
    sheenRoughness: 0.58,
    clearcoat: isDummy ? 0 : 0.09,
    clearcoatRoughness: 0.5,
  });
  const eyeMat = new THREE.MeshPhysicalMaterial({
    map: opts.textures?.eyeMap || null,
    color: 0xffffff,
    roughness: 0.06,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: opts.isPlayer ? 0x261d17 : 0x1b1613,
    roughness: 0.88,
    metalness: 0.05,
  });
  const lipMat = new THREE.MeshPhysicalMaterial({
    color: 0xb66a5e,
    roughness: 0.42,
    sheen: 0.25,
    clearcoat: 0.18,
  });
  const gloveMat = new THREE.MeshStandardMaterial({
    map: opts.textures?.fabricMap || null,
    normalMap: opts.textures?.fabricNormal || null,
    color: 0x242220,
    roughness: 0.72,
    metalness: 0.1,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    map: opts.textures?.gunmetalMap || null,
    normalMap: opts.textures?.metalNormal || null,
    color: 0x3f3f46,
    metalness: 0.9,
    roughness: 0.24,
  });
  const polymerMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    roughness: 0.62,
    metalness: 0.15,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    metalness: 0.9,
    roughness: 0.2,
  });
  const emissiveMat = new THREE.MeshStandardMaterial({
    color: emissiveColor,
    emissive: emissiveColor,
    emissiveIntensity: opts.enemyType === 'dummy' ? 0 : 1.5,
    roughness: 0.2,
  });
  const goggleGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    emissive: opts.isPlayer ? 0x0ea5e9 : emissiveColor,
    emissiveIntensity: 0.35,
    roughness: 0.1,
    metalness: 0.4,
    clearcoat: 1.0,
  });

  armorMaterials.push(primaryMat, fabricMat, accentMat);

  // Contact shadow disc grounded at y = 0.02
  const shadowMat = new THREE.MeshBasicMaterial({
    map: opts.textures?.radialShadow || null,
    color: 0x000000,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.4 * scale, 1.4 * scale), shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.02;
  root.add(contactShadow);

  // Bottom-center grounded skeletal hierarchy
  const hips = new THREE.Group();
  hips.position.y = 0.93 * scale;
  root.add(hips);

  // Sculpted Pelvis, Tactical Utility Belt & Drop-Leg Holster
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.17, 0.2, 12), fabricMat);
  pelvis.scale.set(1.1, 1, 0.78);
  pelvis.castShadow = true;
  hips.add(pelvis);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.206, 0.206, 0.068, 14), polymerMat);
  belt.scale.set(1.12, 1, 0.8);
  belt.position.y = 0.07;
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.055, 0.025), accentMat);
  buckle.position.set(0, 0.07, 0.165);
  hips.add(belt, buckle);

  // Sculpted Anatomical Torso + Tactical Plate Carrier Vest
  const torso = new THREE.Group();
  torso.position.y = 0.1;
  hips.add(torso);

  const torsoPts = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.165, 0.02),
    new THREE.Vector2(0.155, 0.14),
    new THREE.Vector2(0.215, 0.36),
    new THREE.Vector2(0.225, 0.48),
    new THREE.Vector2(0.12, 0.56),
    new THREE.Vector2(0.001, 0.58),
  ];
  const chestBase = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 14), fabricMat);
  chestBase.scale.set(1.08, 1, 0.72);
  chestBase.castShadow = true;
  chestBase.receiveShadow = true;
  torso.add(chestBase);

  // Tactical Shemagh / Neck Scarf Collar
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.036, 8, 14), polymerMat);
  scarf.rotation.x = Math.PI / 2;
  scarf.position.set(0, 0.54, 0.01);
  torso.add(scarf);

  // Contoured Beveled Ballistic Chest & Back Armor Plates + Shoulder Straps + Ammo Pouches
  const frontPlate = new THREE.Mesh(createBeveledPlateGeo(0.32, 0.34, 0.055, 0.045), primaryMat);
  frontPlate.position.set(0, 0.35, 0.128);
  frontPlate.castShadow = true;
  const backPlate = new THREE.Mesh(createBeveledPlateGeo(0.3, 0.34, 0.045, 0.04), primaryMat);
  backPlate.position.set(0, 0.35, -0.125);
  backPlate.castShadow = true;
  torso.add(frontPlate, backPlate);

  for (const s of [-1, 1]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.036, 0.24), polymerMat);
    strap.position.set(s * 0.125, 0.525, 0);
    // Subtle pectoral muscle / collar bone contour beneath carrier
    const pec = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), fabricMat);
    pec.scale.set(1.1, 0.95, 0.65);
    pec.position.set(s * 0.088, 0.4, 0.072);
    torso.add(strap, pec);
  }

  for (let p = -1; p <= 1; p++) {
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.1, 0.042), polymerMat);
    pouch.position.set(p * 0.076, 0.24, 0.165);
    torso.add(pouch);
  }

  // Tiered Lv.2 / Lv.3 Armored Vest Upgrades on Player
  let armorUpgradeMeshes: ArticulatedFighter['armorUpgradeMeshes'];
  let backpackMesh: THREE.Group | undefined;
  if (opts.isPlayer) {
    const lv2Group = new THREE.Group();
    const collarArmor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.19, 0.08, 12, 1, true, Math.PI * 0.35, Math.PI * 1.3),
      primaryMat
    );
    collarArmor.position.set(0, 0.53, -0.02);
    const chestBadge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.03), accentMat);
    chestBadge.position.set(0, 0.39, 0.172);
    lv2Group.add(collarArmor, chestBadge);
    lv2Group.visible = false;
    torso.add(lv2Group);

    const lv3Group = new THREE.Group();
    for (const s of [-1, 1]) {
      const pauldron = new THREE.Mesh(
        new THREE.SphereGeometry(0.115, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
        gunmetalMat
      );
      pauldron.position.set(s * 0.275, 0.49, 0);
      pauldron.rotation.z = -s * 0.48;
      pauldron.castShadow = true;
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.022, 0.12), accentMat);
      trim.position.set(s * 0.29, 0.5, 0);
      trim.rotation.z = -s * 0.48;
      lv3Group.add(pauldron, trim);
    }
    const heavyChest = new THREE.Mesh(createBeveledPlateGeo(0.28, 0.22, 0.05, 0.035), gunmetalMat);
    heavyChest.position.set(0, 0.36, 0.155);
    lv3Group.add(heavyChest);
    lv3Group.visible = false;
    torso.add(lv3Group);

    armorUpgradeMeshes = { lv2: lv2Group, lv3: lv3Group };

    // Contoured Tactical Field Backpack
    backpackMesh = new THREE.Group();
    const packBody = new THREE.Mesh(createBeveledPlateGeo(0.28, 0.36, 0.13, 0.045), fabricMat);
    packBody.castShadow = true;
    const packTop = new THREE.Mesh(createBeveledPlateGeo(0.26, 0.11, 0.12, 0.03), primaryMat);
    packTop.position.set(0, 0.16, -0.01);
    const bedroll = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 12), polymerMat);
    bedroll.rotation.z = Math.PI / 2;
    bedroll.position.set(0, -0.17, -0.015);
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.28, 0.028), accentMat);
    strap.position.set(0, 0.01, -0.078);
    backpackMesh.add(packBody, packTop, bedroll, strap);
    backpackMesh.position.set(0, 0.34, -0.19);
    torso.add(backpackMesh);

    // Stage B Signature Hero Gear Attachments on Torso
    if (opts.heroId === 'forge_x') {
      const reactorRing = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.012, 10, 20), accentMat);
      reactorRing.position.set(0, 0.39, 0.168);
      const reactorCore = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.02, 16), emissiveMat);
      reactorCore.rotation.x = Math.PI / 2;
      reactorCore.position.set(0, 0.39, 0.166);
      torso.add(reactorRing, reactorCore);
      for (const s of [-1, 1]) {
        const pod = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.075, 0.11), primaryMat);
        pod.position.set(s * 0.21, 0.54, -0.04);
        const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.048, 0.14, 10), gunmetalMat);
        jet.rotation.x = 0.22;
        jet.position.set(s * 0.11, 0.36, -0.25);
        const jetGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.02, 10), emissiveMat);
        jetGlow.position.set(s * 0.11, 0.29, -0.265);
        torso.add(pod, jet, jetGlow);
      }
    } else if (opts.heroId === 'thunderborn') {
      const capeMat = new THREE.MeshPhysicalMaterial({
        color: opts.costumeVariant === 'alternate' ? 0x0f172a : 0x991b1b,
        roughness: 0.78,
        sheen: 0.6,
        side: THREE.DoubleSide,
      });
      const cape = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.92, 4, 4), capeMat);
      cape.position.set(0, 0.05, -0.24);
      cape.rotation.x = 0.16;
      torso.add(cape);
      for (const s of [-1, 1]) {
        const runeDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 12), emissiveMat);
        runeDisc.rotation.x = Math.PI / 2;
        runeDisc.position.set(s * 0.11, 0.42, 0.168);
        torso.add(runeDisc);
      }
    } else if (opts.heroId === 'titan_rage') {
      for (const s of [-1, 1]) {
        const megaPauldron = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), primaryMat);
        megaPauldron.position.set(s * 0.29, 0.51, 0);
        megaPauldron.rotation.z = -s * 0.52;
        torso.add(megaPauldron);
      }
      const rageCore = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.03), emissiveMat);
      rageCore.position.set(0, 0.38, 0.172);
      torso.add(rageCore);
    } else if (opts.heroId === 'hawkshot') {
      const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.042, 0.46, 10), polymerMat);
      quiver.position.set(0.13, 0.38, -0.25);
      quiver.rotation.z = -0.34;
      torso.add(quiver);
      for (let f = -1; f <= 1; f++) {
        const fletch = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.08, 6), emissiveMat);
        fletch.position.set(0.2 + f * 0.02, 0.62, -0.25);
        fletch.rotation.z = -0.34;
        torso.add(fletch);
      }
    } else if (opts.heroId === 'widow_7') {
      for (const s of [-1, 1]) {
        const baton = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.34, 8), gunmetalMat);
        baton.position.set(s * 0.1, 0.38, -0.25);
        baton.rotation.z = s * 0.22;
        const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.06, 8), emissiveMat);
        tip.position.set(s * 0.13, 0.54, -0.25);
        torso.add(baton, tip);
      }
    }
  }

  // Realistic Sculpted Human Head: Anatomical Neck, UV-Mapped Cranium, Cheekbones, Nose, Lips, Eyes, Eyelids, Ears, Hair & Open-Face Helmet
  const head = new THREE.Group();
  head.position.y = 0.56;
  torso.add(head);

  // Muscular neck + sternocleidomastoid collar contour
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.07, 0.125, 14), skinMat);
  neck.position.set(0, 0.042, -0.005);
  head.add(neck);

  // Cranium with rotation.y = -PI/2 so faceMap's u=0.5 front aligns cleanly with +Z!
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.124, 24, 18), faceMat);
  cranium.scale.set(0.98, 1.06, 0.87); // Swapped X/Z scales because rotated -PI/2 around Y!
  cranium.rotation.y = -Math.PI / 2;
  cranium.position.set(0, 0.18, 0.01);
  cranium.castShadow = true;
  head.add(cranium);

  // Smooth sculpted lower jaw + chin contour (no sharp cylinder edges)
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.09, 18, 14), faceMat);
  jaw.scale.set(0.92, 1.06, 0.82);
  jaw.rotation.y = -Math.PI / 2;
  jaw.position.set(0, 0.124, 0.022);
  head.add(jaw);

  const chin = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), faceMat);
  chin.scale.set(1.05, 0.85, 0.9);
  chin.position.set(0, 0.082, 0.086);
  head.add(chin);

  let eyelids: [THREE.Mesh, THREE.Mesh] | undefined;

  if (!isDummy) {
    // Subtle sculpted cheekbones
    for (const s of [-1, 1]) {
      const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 10), faceMat);
      cheek.scale.set(0.9, 0.82, 0.95);
      cheek.position.set(s * 0.054, 0.145, 0.078);
      head.add(cheek);
    }

    // Sculpted human nose (smooth nasal bridge + rounded nasal tip + twin nostril wings)
    const noseBridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.0105, 0.036, 6, 10), faceMat);
    noseBridge.position.set(0, 0.164, 0.118);
    noseBridge.rotation.x = -0.26;
    const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 10), faceMat);
    noseTip.scale.set(1.0, 0.88, 1.05);
    noseTip.position.set(0, 0.144, 0.129);
    const lNostril = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 8), faceMat);
    lNostril.position.set(-0.0105, 0.139, 0.12);
    const rNostril = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 8), faceMat);
    rNostril.position.set(0.0105, 0.139, 0.12);
    head.add(noseBridge, noseTip, lNostril, rNostril);

    // Sculpted upper & lower human lips
    const upperLip = new THREE.Mesh(new THREE.CapsuleGeometry(0.006, 0.026, 6, 8), lipMat);
    upperLip.rotation.z = Math.PI / 2;
    upperLip.position.set(0, 0.114, 0.113);
    const lowerLip = new THREE.Mesh(new THREE.CapsuleGeometry(0.0068, 0.022, 6, 8), lipMat);
    lowerLip.rotation.z = Math.PI / 2;
    lowerLip.position.set(0, 0.104, 0.11);
    head.add(upperLip, lowerLip);

    // Real Human Eyes (eyeMap with iris & glossy cornea + arched eyebrows + blinking upper eyelids)
    const eyePair: THREE.Mesh[] = [];
    for (const s of [-1, 1]) {
      const eyeball = new THREE.Mesh(new THREE.SphereGeometry(0.0175, 16, 14), eyeMat);
      // Rotate -PI/2 around Y so u=0.5 (iris center) points directly forward along +Z!
      eyeball.rotation.y = -Math.PI / 2;
      eyeball.position.set(s * 0.036, 0.178, 0.101);
      head.add(eyeball);

      const eyelid = new THREE.Mesh(
        new THREE.SphereGeometry(0.019, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.45),
        skinMat
      );
      eyelid.position.set(s * 0.036, 0.178, 0.101);
      eyelid.rotation.x = -0.58;
      head.add(eyelid);
      eyePair.push(eyelid);

      const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.0052, 0.032, 5, 8), hairMat);
      brow.rotation.z = Math.PI / 2 - s * 0.1;
      brow.position.set(s * 0.037, 0.201, 0.109);
      head.add(brow);

      // Sculpted outer ears
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 10), skinMat);
      ear.scale.set(0.42, 1.18, 0.72);
      ear.position.set(s * 0.106, 0.168, -0.002);
      ear.rotation.y = s * 0.22;
      head.add(ear);
    }
    eyelids = [eyePair[0], eyePair[1]];

    // Sculpted Tactical Short Hair Cap + Sideburns + Front Hairline Fringe
    const hairCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.127, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hairMat
    );
    hairCap.scale.set(0.9, 1.03, 0.99);
    hairCap.position.set(0, 0.186, 0.006);
    hairCap.rotation.x = -0.18;
    head.add(hairCap);

    const frontHair = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.024, 0.042), hairMat);
    frontHair.position.set(0, 0.246, 0.082);
    frontHair.rotation.x = 0.25;
    head.add(frontHair);

    for (const s of [-1, 1]) {
      const sideburn = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.05, 0.026), hairMat);
      sideburn.position.set(s * 0.098, 0.185, 0.034);
      head.add(sideburn);
    }

    // Open-Face Tactical Ballistic Helmet with Goggles pushed up onto Forehead (so real human face stays clearly visible!)
    const useMaskedHelm =
      opts.enemyType === 'assassin' ||
      opts.enemyType === 'warlord' ||
      opts.enemyType === 'mini_boss';

    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.136, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.5),
      primaryMat
    );
    helmet.scale.set(0.95, 0.98, 1.06);
    helmet.position.set(0, 0.214, -0.008);
    helmet.rotation.x = -0.18;
    helmet.castShadow = true;
    head.add(helmet);

    // Tactical Goggles resting on helmet forehead (or lowered tactical visor for Assassin/Bosses)
    const visorFrame = new THREE.Mesh(
      new THREE.CylinderGeometry(0.122, 0.122, 0.046, 16, 1, false, -0.92, 1.84),
      polymerMat
    );
    const visorGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.124, 0.124, 0.034, 16, 1, false, -0.82, 1.64),
      opts.isPlayer ? goggleGlassMat : useMaskedHelm ? emissiveMat : goggleGlassMat
    );
    if (useMaskedHelm) {
      visorFrame.position.set(0, 0.182, 0.022);
      visorGlass.position.set(0, 0.182, 0.023);
    } else {
      visorFrame.position.set(0, 0.252, 0.022);
      visorFrame.rotation.x = -0.22;
      visorGlass.position.set(0, 0.252, 0.023);
      visorGlass.rotation.x = -0.22;
    }
    head.add(visorFrame, visorGlass);

    if (opts.isPlayer) {
      // Tactical Comms Earcup + Mic Boom
      const earCup = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.026, 12), polymerMat);
      earCup.rotation.z = Math.PI / 2;
      earCup.position.set(-0.122, 0.17, -0.002);
      const micBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.088, 6), gunmetalMat);
      micBoom.rotation.x = Math.PI / 2;
      micBoom.rotation.z = 0.26;
      micBoom.position.set(-0.082, 0.118, 0.064);
      head.add(earCup, micBoom);
    }
  }

  if (opts.enemyType === 'warlord' || opts.enemyType === 'mini_boss') {
    const hornGeo = new THREE.ConeGeometry(0.045, 0.26, 8);
    const lHorn = new THREE.Mesh(hornGeo, accentMat);
    lHorn.position.set(-0.14, 0.3, 0);
    lHorn.rotation.z = 0.42;
    const rHorn = new THREE.Mesh(hornGeo, accentMat);
    rHorn.position.set(0.14, 0.3, 0);
    rHorn.rotation.z = -0.42;
    head.add(lHorn, rHorn);
  }

  // Left Arm (Deltoid + Rolled Multicam Bicep Sleeve + Muscular Bare Forearm + Sculpted Human Hand)
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.255, 0.46, 0);
  torso.add(leftArm);

  const lDeltoid = new THREE.Mesh(new THREE.SphereGeometry(0.076, 12, 12), fabricMat);
  lDeltoid.castShadow = true;
  const lBicep = new THREE.Mesh(createLatheLimb(0.064, 0.068, 0.056, 0.22, 14), fabricMat);
  lBicep.castShadow = true;
  const lSleeveCuff = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.009, 8, 14), fabricMat);
  lSleeveCuff.rotation.x = Math.PI / 2;
  lSleeveCuff.position.y = -0.21;
  const lLowerBicep = new THREE.Mesh(createLatheLimb(0.054, 0.052, 0.048, 0.07, 14), skinMat);
  lLowerBicep.position.y = -0.2;
  leftArm.add(lDeltoid, lBicep, lSleeveCuff, lLowerBicep);

  const leftForearm = new THREE.Group();
  leftForearm.position.y = -0.27;
  leftArm.add(leftForearm);

  const lForeMesh = new THREE.Mesh(createLatheLimb(0.052, 0.048, 0.032, 0.25, 16), skinMat);
  lForeMesh.castShadow = true;
  const lHand = createSculptedHand(skinMat, gloveMat, 'left', true);
  lHand.position.y = -0.25;
  leftForearm.add(lForeMesh, lHand);

  // Shielded Guard Riot Shield OR Captain Bulwark Kinetic Disc Shield on left forearm
  let shieldMesh: THREE.Group | undefined;
  if (opts.enemyType === 'shield_guard' || opts.enemyType === 'mini_boss') {
    shieldMesh = new THREE.Group();
    const sFrame = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.92, 0.58), primaryMat);
    sFrame.castShadow = true;
    const viewport = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.16, 0.34),
      new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45, roughness: 0.1 })
    );
    viewport.position.y = 0.22;
    const bossStrip = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.08, 0.48), accentMat);
    bossStrip.position.y = -0.15;
    shieldMesh.add(sFrame, viewport, bossStrip);
    shieldMesh.position.set(-0.12, -0.18, 0.2);
    shieldMesh.rotation.y = Math.PI / 2.2;
    leftForearm.add(shieldMesh);
  } else if (opts.isPlayer && opts.heroId === 'bulwark') {
    shieldMesh = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.036, 24), primaryMat);
    rim.rotation.z = Math.PI / 2;
    rim.castShadow = true;
    const midRing = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.022, 8, 22), accentMat);
    midRing.rotation.y = Math.PI / 2;
    midRing.position.x = -0.022;
    const starCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 0), emissiveMat);
    starCore.scale.set(0.3, 1, 1);
    starCore.position.x = -0.025;
    shieldMesh.add(rim, midRing, starCore);
    shieldMesh.position.set(-0.075, -0.14, 0.02);
    leftForearm.add(shieldMesh);
  }

  // Right Arm (Deltoid + Rolled Multicam Bicep Sleeve + Muscular Bare Forearm + Sculpted Human Hand)
  const rightArm = new THREE.Group();
  rightArm.position.set(0.255, 0.46, 0);
  torso.add(rightArm);

  const rDeltoid = new THREE.Mesh(new THREE.SphereGeometry(0.076, 12, 12), fabricMat);
  rDeltoid.castShadow = true;
  const rBicep = new THREE.Mesh(createLatheLimb(0.064, 0.068, 0.056, 0.22, 14), fabricMat);
  rBicep.castShadow = true;
  const rSleeveCuff = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.009, 8, 14), fabricMat);
  rSleeveCuff.rotation.x = Math.PI / 2;
  rSleeveCuff.position.y = -0.21;
  const rLowerBicep = new THREE.Mesh(createLatheLimb(0.054, 0.052, 0.048, 0.07, 14), skinMat);
  rLowerBicep.position.y = -0.2;
  rightArm.add(rDeltoid, rBicep, rSleeveCuff, rLowerBicep);

  const rightForearm = new THREE.Group();
  rightForearm.position.y = -0.27;
  rightArm.add(rightForearm);

  const rForeMesh = new THREE.Mesh(createLatheLimb(0.052, 0.048, 0.032, 0.25, 16), skinMat);
  rForeMesh.castShadow = true;
  const rHand = createSculptedHand(skinMat, gloveMat, 'right', true);
  rHand.position.y = -0.25;
  rightForearm.add(rForeMesh, rHand);

  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0, -0.28, 0.05);
  rightForearm.add(weaponPivot);

  let muzzleFlash: THREE.Group | undefined;
  let muzzleTipLocal: THREE.Vector3 | undefined;
  let weaponMeshes: Record<WeaponSlotId, THREE.Group> | undefined;
  let magazines: Partial<Record<WeaponSlotId, THREE.Group>> | undefined;
  let chargingHandles: Partial<Record<WeaponSlotId, THREE.Object3D>> | undefined;
  let muzzleFlashes: Partial<Record<WeaponSlotId, THREE.Group>> | undefined;
  let muzzleTips: Partial<Record<WeaponSlotId, THREE.Vector3>> | undefined;

  if (opts.enemyType === 'dummy') {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.92, 10), gunmetalMat);
    post.position.y = -0.45;
    hips.add(post);
    const targetRing = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 16), accentMat);
    targetRing.rotation.x = Math.PI / 2;
    targetRing.position.set(0, 0.34, 0.18);
    torso.add(targetRing);
  } else if (opts.isPlayer) {
    const rifleBuilt = createRealisticFirearm('rifle', gunmetalMat, polymerMat, accentMat);
    const sniperBuilt = createRealisticFirearm('sniper', gunmetalMat, polymerMat, accentMat);
    sniperBuilt.group.visible = false;
    const knifeGroup = createTacticalKnife(gunmetalMat, polymerMat, accentMat);
    knifeGroup.rotation.set(-0.2, 0, 0);
    knifeGroup.visible = false;

    weaponPivot.add(rifleBuilt.group, sniperBuilt.group, knifeGroup);
    weaponMeshes = {
      rifle: rifleBuilt.group,
      sniper: sniperBuilt.group,
      knife: knifeGroup,
    };
    magazines = {
      rifle: rifleBuilt.magazine,
      sniper: sniperBuilt.magazine,
    };
    chargingHandles = {
      rifle: rifleBuilt.chargingHandle,
      sniper: sniperBuilt.chargingHandle,
    };
    muzzleFlashes = {
      rifle: rifleBuilt.muzzleFlash,
      sniper: sniperBuilt.muzzleFlash,
    };
    muzzleTips = {
      rifle: rifleBuilt.muzzleTip,
      sniper: sniperBuilt.muzzleTip,
    };
    muzzleFlash = rifleBuilt.muzzleFlash;
    muzzleTipLocal = rifleBuilt.muzzleTip;
  } else {
    const gunVariant =
      opts.enemyType === 'archer'
        ? 'sniper'
        : opts.enemyType === 'heavy_brute'
          ? 'minigun'
          : opts.enemyType === 'warlord'
            ? 'warlord_cannon'
            : opts.enemyType === 'assassin' || opts.enemyType === 'shield_guard'
              ? 'pistol'
              : 'smg';

    const builtGun = createRealisticFirearm(gunVariant, gunmetalMat, polymerMat, accentMat);
    weaponPivot.add(builtGun.group);
    muzzleFlash = builtGun.muzzleFlash;
    muzzleTipLocal = builtGun.muzzleTip;
  }

  // Two-Segment Articulated Legs (Hip -> Thigh + Holster -> Knee Joint -> Shin + Boot)
  const buildLeg = (sideX: number, addHolster: boolean) => {
    const leg = new THREE.Group();
    leg.position.set(sideX, -0.05, 0);
    const thigh = new THREE.Mesh(createLatheLimb(0.098, 0.09, 0.068, 0.44, 12), fabricMat);
    thigh.castShadow = true;
    leg.add(thigh);

    if (addHolster) {
      const holsterStrap = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.085, 0.045, 10), polymerMat);
      holsterStrap.position.y = -0.22;
      const holsterBox = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.14, 0.085), polymerMat);
      holsterBox.position.set(0.085, -0.22, 0.01);
      leg.add(holsterStrap, holsterBox);
    }

    const knee = new THREE.Group();
    knee.position.y = -0.44;
    leg.add(knee);

    const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), polymerMat);
    kneePad.scale.set(0.92, 1.12, 0.72);
    kneePad.position.set(0, 0.01, 0.036);
    const shin = new THREE.Mesh(createLatheLimb(0.068, 0.072, 0.048, 0.42, 12), fabricMat);
    shin.castShadow = true;

    const bootShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.05, 0.14, 12), gloveMat);
    bootShaft.position.y = -0.345;
    const foot = new THREE.Group();
    foot.position.y = -0.4;
    const ankleJoint = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), gloveMat);
    const bootSole = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.024, 0.22), polymerMat);
    bootSole.position.set(0, -0.035, 0.048);
    const bootUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.115, 6, 10), gloveMat);
    bootUpper.rotation.x = Math.PI / 2;
    bootUpper.scale.set(1.04, 1.0, 0.72);
    bootUpper.position.set(0, -0.005, 0.052);
    bootUpper.castShadow = true;
    const bootToe = new THREE.Mesh(new THREE.SphereGeometry(0.044, 10, 8), polymerMat);
    bootToe.scale.set(1.06, 0.74, 1.15);
    bootToe.position.set(0, -0.008, 0.125);
    foot.add(ankleJoint, bootSole, bootUpper, bootToe);

    knee.add(kneePad, shin, bootShaft, foot);
    return { leg, knee, foot };
  };

  const lLegBuilt = buildLeg(-0.125, false);
  const rLegBuilt = buildLeg(0.125, Boolean(opts.isPlayer));
  const leftLeg = lLegBuilt.leg;
  const leftKnee = lLegBuilt.knee;
  const leftFoot = lLegBuilt.foot;
  const rightLeg = rLegBuilt.leg;
  const rightKnee = rLegBuilt.knee;
  const rightFoot = rLegBuilt.foot;
  hips.add(leftLeg, rightLeg);

  // Melee / Bayonet Slash Arc Trail
  const slashGeo = new THREE.RingGeometry(0.75, 1.55, 18, 1, -Math.PI * 0.45, Math.PI * 0.9);
  slashGeo.rotateX(-Math.PI / 2);
  const slashMat = new THREE.MeshBasicMaterial({
    color: opts.isPlayer ? emissiveColor : 0xef4444,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const slashTrail = new THREE.Mesh(slashGeo, slashMat);
  slashTrail.position.y = 1.15;
  slashTrail.visible = false;
  root.add(slashTrail);

  // Telegraph ring for enemy windups
  let telegraphMesh: THREE.Mesh | undefined;
  if (!opts.isPlayer && opts.enemyType !== 'dummy') {
    const tGeo = new THREE.RingGeometry(0.55, 0.85, 24);
    tGeo.rotateX(-Math.PI / 2);
    const tMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    telegraphMesh = new THREE.Mesh(tGeo, tMat);
    telegraphMesh.position.y = 0.04;
    telegraphMesh.visible = false;
    root.add(telegraphMesh);
  }

  hips.scale.setScalar(scale);
  slashTrail.scale.setScalar(scale);

  return {
    root,
    hips,
    torso,
    head,
    leftArm,
    leftForearm,
    rightArm,
    rightForearm,
    leftLeg,
    leftKnee,
    leftFoot,
    rightLeg,
    rightKnee,
    rightFoot,
    weaponPivot,
    weaponMeshes,
    magazines,
    chargingHandles,
    muzzleFlashes,
    muzzleTips,
    muzzleFlash,
    muzzleTipLocal,
    backpackMesh,
    armorUpgradeMeshes,
    shieldMesh,
    slashTrail,
    contactShadow,
    telegraphMesh,
    eyelids,
    armorMaterials,
    emissiveMaterial: emissiveMat,
    baseScale: scale,
  };
}

export function setFighterArmorTier(fig: ArticulatedFighter, level: number) {
  if (!fig.armorUpgradeMeshes) return;
  fig.armorUpgradeMeshes.lv2.visible = level >= 2;
  fig.armorUpgradeMeshes.lv3.visible = level >= 3;
}

export function setFighterWeapon(fig: ArticulatedFighter, slot: WeaponSlotId) {
  if (!fig.weaponMeshes) return;
  fig.weaponMeshes.rifle.visible = slot === 'rifle';
  fig.weaponMeshes.sniper.visible = slot === 'sniper';
  fig.weaponMeshes.knife.visible = slot === 'knife';
  (['rifle', 'sniper'] as const).forEach((k) => {
    const mag = fig.magazines?.[k];
    if (mag) {
      mag.visible = true;
      mag.position.set(0, 0.02, 0.12);
      mag.rotation.set(0, 0, 0);
    }
    const ch = fig.chargingHandles?.[k];
    if (ch) ch.position.set(-0.028, 0.088, -0.03);
  });
  if (fig.muzzleFlashes?.rifle) fig.muzzleFlashes.rifle.visible = false;
  if (fig.muzzleFlashes?.sniper) fig.muzzleFlashes.sniper.visible = false;
  if (slot === 'sniper') {
    fig.muzzleFlash = fig.muzzleFlashes?.sniper;
    fig.muzzleTipLocal = fig.muzzleTips?.sniper;
  } else if (slot === 'rifle') {
    fig.muzzleFlash = fig.muzzleFlashes?.rifle;
    fig.muzzleTipLocal = fig.muzzleTips?.rifle;
  } else {
    fig.muzzleFlash = undefined;
    fig.muzzleTipLocal = undefined;
  }
}

export function updateFighterPose(
  fig: ArticulatedFighter,
  action: ActionState,
  animTime: number,
  moveSpeedRatio: number,
  dt: number,
  isWindup = false,
  aimPitch = 0,
  recoilAmount = 0,
  isCrouching = false,
  weaponSlot: WeaponSlotId = 'rifle',
  leanZ = 0,
  cameraDistSq = 0
) {
  const k = Math.min(1, dt * 18);
  const isKnife = weaponSlot === 'knife';
  const farLod = cameraDistSq >= 1764;

  let hipsY = 0.93 * fig.baseScale;
  let hipsRotX = 0;
  let torsoRotX = 0;
  let torsoRotY = 0;
  let torsoRotZ = leanZ;
  let headRotX = 0;
  let lArmX = -0.82;
  let lArmZ = -0.28; // negative rotates left arm INWARD across chest toward weapon handguard
  let lForeX = -0.95;
  let lForeZ = -0.25;
  let rArmX = -1.12;
  let rArmZ = 0.14;
  let rForeX = -0.58;
  let lLegX = 0;
  let lKneeX = 0.05;
  let rLegX = 0;
  let rKneeX = 0.05;
  let weaponX = 1.56;
  let weaponZ = 0;
  let showSlash = false;
  let slashRotZ = 0;
  let slashRotY = 0;

  if (action === 'dead') {
    hipsY = 0.25 * fig.baseScale;
    hipsRotX = -Math.PI / 2;
    lArmX = -0.4;
    lArmZ = 0.35;
    rArmX = 0.3;
    lForeX = -0.2;
    rForeX = -0.2;
    lKneeX = 0.2;
    rKneeX = 0.35;
  } else if (action === 'hurt') {
    torsoRotX = -0.32;
    headRotX = -0.25;
    rArmX = -0.6;
    lArmX = -0.4;
    lArmZ = 0.2;
  } else if (action === 'slide') {
    // Fast Tactical Sprint-Slide Pose
    hipsY = 0.42 * fig.baseScale;
    torsoRotX = -0.48;
    lLegX = -1.25;
    lKneeX = 0.15;
    rLegX = 0.42;
    rKneeX = 1.35;
    rArmX = -1.1;
    rForeX = -0.55;
    lArmX = -0.85;
    lArmZ = -0.22;
    weaponX = 1.52;
  } else if (action === 'dodge') {
    hipsY = 0.62 * fig.baseScale;
    hipsRotX = animTime * 16;
    torsoRotX = 0.45;
    lLegX = -0.8;
    rLegX = -0.8;
    lKneeX = 1.45;
    rKneeX = 1.45;
  } else if (action === 'block') {
    hipsY = 0.85 * fig.baseScale;
    torsoRotY = -0.3;
    lLegX = -0.24;
    lKneeX = 0.36;
    rLegX = 0.2;
    rKneeX = 0.18;
    lArmX = -1.2;
    lArmZ = 0.35;
    lForeX = -1.0;
    rArmX = -0.95;
    rForeX = -0.8;
  } else if (action === 'jump') {
    lLegX = -0.52;
    lKneeX = 0.92;
    rLegX = 0.28;
    rKneeX = 0.42;
    rArmX = -1.15;
    lArmX = -0.95;
    lArmZ = -0.22;
  } else if (action === 'light1' || action === 'light2') {
    // Crisp Two-Handed Rifle / Sniper Aim Downrange + Recoil
    torsoRotY = 0.22;
    headRotX = aimPitch * 0.65;
    rArmX = -1.32 + aimPitch * 0.72 - recoilAmount * 0.28;
    rArmZ = 0.18;
    rForeX = -0.3 - recoilAmount * 0.22;
    lArmX = -1.22 + aimPitch * 0.72;
    lArmZ = -0.36;
    lForeX = -0.68;
    lForeZ = -0.3;
    weaponX = 1.62 + recoilAmount * 0.25;
  } else if (action === 'light3' || action === 'heavy') {
    // Heavy Knife Slash / Rifle-Butt Melee Strike
    const dur = action === 'heavy' ? 0.48 : 0.42;
    const p = Math.min(1, animTime / dur);
    torsoRotY = THREE.MathUtils.lerp(-0.75, 0.82, p);
    torsoRotX = 0.28 * Math.sin(p * Math.PI);
    rArmX = THREE.MathUtils.lerp(-1.95, -0.35, p);
    rArmZ = THREE.MathUtils.lerp(-0.2, 0.35, p);
    rForeX = -0.45;
    lArmX = -0.85;
    lArmZ = 0.28;
    weaponX = isKnife ? 0.65 : 1.25;
    weaponZ = isKnife ? 0.4 : 0;
    showSlash = p > 0.22 && p < 0.78;
    slashRotZ = 0.25;
  } else if (action === 'special') {
    const p = Math.min(1, animTime / 0.65);
    torsoRotY = p * Math.PI * 4;
    rArmX = -1.45;
    lArmX = -1.45;
    lArmZ = 0.25;
    weaponX = 1.5;
    showSlash = p > 0.15 && p < 0.85;
    slashRotY = p * 8;
  } else if (action === 'grab' || action === 'throw') {
    torsoRotX = 0.25;
    lArmX = -1.4;
    lArmZ = -0.15;
    rArmX = -1.4;
    lForeX = -0.2;
    rForeX = -0.2;
  } else if (isWindup) {
    torsoRotX = -0.15;
    rArmX = -1.55;
    rForeX = -0.3;
    lArmZ = -0.28;
    weaponX = 1.5;
  } else if (isCrouching) {
    // Realistic Kneeling / Crouched Combat Stance with Bent Knees
    const moving = moveSpeedRatio > 0.08;
    const s = moving ? Math.sin(animTime * 8.5) : 0;
    hipsY = (0.58 + Math.abs(s) * 0.025) * fig.baseScale;
    torsoRotX = 0.22;
    headRotX = aimPitch * 0.55;
    lLegX = -0.78 + s * 0.32;
    lKneeX = 1.15 - s * 0.22;
    rLegX = -0.58 - s * 0.32;
    rKneeX = 1.05 + s * 0.22;
    if (isKnife) {
      rArmX = -0.9;
      rForeX = -0.65;
      lArmX = -0.8;
      lArmZ = 0.24;
      weaponX = 0.35;
    } else {
      rArmX = -1.26 + aimPitch * 0.65 - recoilAmount * 0.25;
      rArmZ = 0.16;
      rForeX = -0.38;
      lArmX = -1.16 + aimPitch * 0.65;
      lArmZ = -0.34;
      lForeX = -0.72;
      lForeZ = -0.28;
      weaponX = 1.58;
    }
  } else if (moveSpeedRatio > 0.08) {
    const freq = action === 'run' ? 13.0 : 8.5;
    const amp = action === 'run' ? 0.86 : 0.48;
    const phase = animTime * freq;
    const s = Math.sin(phase);
    const c = Math.cos(phase);
    hipsY = (0.93 + Math.abs(c) * 0.045) * fig.baseScale;
    torsoRotX = action === 'run' ? 0.2 : 0.07;
    headRotX = aimPitch * 0.35 - torsoRotX * 0.4;

    lLegX = s * amp;
    rLegX = -s * amp;
    // Articulated knee bend on recovery swing phase!
    lKneeX = Math.max(0.08, -c * (action === 'run' ? 1.05 : 0.55) + 0.25);
    rKneeX = Math.max(0.08, c * (action === 'run' ? 1.05 : 0.55) + 0.25);

    if (isKnife) {
      rArmX = -0.55 - s * 0.48;
      rArmZ = 0.12;
      rForeX = -0.72;
      lArmX = -0.55 + s * 0.48;
      lArmZ = 0.22;
      lForeX = -0.72;
      weaponX = 0.25;
    } else {
      // Tactical Two-Handed Rifle Run / Jog Carry
      torsoRotY = 0.14;
      rArmX = -1.08 + s * 0.07;
      rArmZ = 0.16;
      rForeX = -0.52;
      lArmX = -0.98 - s * 0.06;
      lArmZ = -0.34;
      lForeX = -0.82;
      lForeZ = -0.28;
      weaponX = 1.48;
    }
  } else {
    // Combat Ready Idle
    const b = Math.sin(animTime * 2.2);
    hipsY = (0.93 + b * 0.012) * fig.baseScale;
    headRotX = aimPitch * 0.45;
    lLegX = -0.1;
    lKneeX = 0.14;
    rLegX = 0.1;
    rKneeX = 0.12;
    if (isKnife) {
      rArmX = -0.75 + b * 0.03;
      rForeX = -0.68;
      lArmX = -0.68 - b * 0.02;
      lArmZ = 0.26;
      lForeX = -0.75;
      weaponX = 0.3;
    } else {
      torsoRotY = 0.16;
      rArmX = -1.14 + b * 0.02 + aimPitch * 0.45;
      rArmZ = 0.16;
      rForeX = -0.48;
      lArmX = -1.04 + b * 0.02 + aimPitch * 0.45;
      lArmZ = -0.34;
      lForeX = -0.8;
      lForeZ = -0.28;
      weaponX = 1.54;
    }
  }

  fig.hips.position.y = THREE.MathUtils.lerp(fig.hips.position.y, hipsY, k);
  fig.hips.rotation.x = THREE.MathUtils.lerp(fig.hips.rotation.x, hipsRotX, k);
  fig.torso.rotation.x = THREE.MathUtils.lerp(fig.torso.rotation.x, torsoRotX, k);
  fig.torso.rotation.y = THREE.MathUtils.lerp(fig.torso.rotation.y, torsoRotY, k);
  fig.torso.rotation.z = THREE.MathUtils.lerp(fig.torso.rotation.z, torsoRotZ, k);
  fig.head.rotation.x = THREE.MathUtils.lerp(fig.head.rotation.x, headRotX, k);

  fig.leftArm.rotation.x = THREE.MathUtils.lerp(fig.leftArm.rotation.x, lArmX, k);
  fig.leftArm.rotation.z = THREE.MathUtils.lerp(fig.leftArm.rotation.z, lArmZ, k);
  fig.leftForearm.rotation.x = THREE.MathUtils.lerp(fig.leftForearm.rotation.x, lForeX, k);
  fig.leftForearm.rotation.z = THREE.MathUtils.lerp(fig.leftForearm.rotation.z, lForeZ, k);

  fig.rightArm.rotation.x = THREE.MathUtils.lerp(fig.rightArm.rotation.x, rArmX, k);
  fig.rightArm.rotation.z = THREE.MathUtils.lerp(fig.rightArm.rotation.z, rArmZ, k);
  fig.rightForearm.rotation.x = THREE.MathUtils.lerp(fig.rightForearm.rotation.x, rForeX, k);

  fig.leftLeg.rotation.x = THREE.MathUtils.lerp(fig.leftLeg.rotation.x, lLegX, k);
  fig.leftKnee.rotation.x = THREE.MathUtils.lerp(fig.leftKnee.rotation.x, lKneeX, k);
  fig.rightLeg.rotation.x = THREE.MathUtils.lerp(fig.rightLeg.rotation.x, rLegX, k);
  fig.rightKnee.rotation.x = THREE.MathUtils.lerp(fig.rightKnee.rotation.x, rKneeX, k);

  fig.weaponPivot.rotation.x = THREE.MathUtils.lerp(fig.weaponPivot.rotation.x, weaponX, k);
  fig.weaponPivot.rotation.z = THREE.MathUtils.lerp(fig.weaponPivot.rotation.z, weaponZ, k);

  fig.slashTrail.visible = showSlash;
  if (showSlash) {
    fig.slashTrail.rotation.z = slashRotZ;
    fig.slashTrail.rotation.y = slashRotY;
    (fig.slashTrail.material as THREE.MeshBasicMaterial).opacity = 0.78;
  }

  // Living human micro-motion: natural chest breathing & periodic eyelid blink (skip at far LOD >= 42m)
  if (action !== 'dead' && !farLod) {
    const breath = 1 + Math.sin(animTime * 2.2) * 0.016;
    fig.torso.scale.z = THREE.MathUtils.lerp(fig.torso.scale.z, breath, k);
    if (fig.eyelids) {
      const cycle = animTime % 3.8;
      const blinkClosed = cycle > 3.68 ? 1 : 0;
      const targetLidX = blinkClosed ? 0.18 : -0.58;
      fig.eyelids[0].rotation.x = THREE.MathUtils.lerp(fig.eyelids[0].rotation.x, targetLidX, Math.min(1, dt * 32));
      fig.eyelids[1].rotation.x = fig.eyelids[0].rotation.x;
    }
  }
}
