import * as THREE from 'three';
import type { ProceduralTexturePack } from '../graphics/Textures';
import { createSkyDomeMesh } from './MapBuilder';

export interface BoxCollider {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  walkableTop?: boolean;
  isRamp?: {
    axis: 'x' | 'z';
    dir: 1 | -1;
    lowY: number;
    highY: number;
  };
}

export interface WorldLootItem {
  id: number;
  kind: 'medkit' | 'armor2' | 'armor3' | 'ammo' | 'sniper_ammo' | 'energy';
  x: number;
  y: number;
  z: number;
  active: boolean;
  respawnTimer: number;
  mesh: THREE.Group;
}

export interface OpenWorldPOI {
  name: string;
  x: number;
  z: number;
  radius: number;
  flatHeight: number;
}

export const OPEN_WORLD_POIS: OpenWorldPOI[] = [
  { name: 'Clocktower', x: -54, z: -14, radius: 22, flatHeight: 4.5 },
  { name: 'Military Base', x: 10, z: -70, radius: 26, flatHeight: 3.2 },
  { name: 'Steel Factory', x: 64, z: 14, radius: 24, flatHeight: 3.0 },
  { name: 'Coastal Docks', x: -12, z: 88, radius: 22, flatHeight: 1.4 },
  { name: 'Radar Outpost', x: -6, z: -6, radius: 16, flatHeight: 8.4 },
];

export interface OpenWorldData {
  root: THREE.Group;
  islandRadius: number;
  colliders: BoxCollider[];
  lootItems: WorldLootItem[];
  airdropGroup: THREE.Group;
  airdropParachute: THREE.Group;
  airdropPos: THREE.Vector3;
  airdropActive: boolean;
  airdropLanded: boolean;
  airdropLooted: boolean;
  zoneMesh: THREE.Mesh;
  nextZoneRing: THREE.Mesh;
  waterMaterial: THREE.MeshStandardMaterial;
  getSurfaceHeightAt: (x: number, z: number, footY: number) => number;
  resolveXZCollision: (x: number, y: number, z: number, radius: number) => [number, number];
  raycastColliders: (
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number
  ) => number | null;
  findClimbableLedge: (x: number, y: number, z: number, radius: number) => { topY: number } | null;
  spawnDeathLoot: (x: number, z: number, kind?: WorldLootItem['kind']) => void;
  updateAtmosphere: (time: number, zoneCenterX: number, zoneCenterZ: number, zoneRadius: number, nextX: number, nextZ: number, nextRadius: number) => void;
  dispose: () => void;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const c1 = vx * wx + vz * wz;
  if (c1 <= 0) return Math.hypot(px - ax, pz - az);
  const c2 = vx * vx + vz * vz;
  if (c2 <= c1) return Math.hypot(px - bx, pz - bz);
  const b = c1 / c2;
  return Math.hypot(px - (ax + b * vx), pz - (az + b * vz));
}

const ROAD_SEGMENTS: Array<[number, number, number, number]> = [
  [-54, -14, 10, -70],
  [10, -70, 64, 14],
  [64, 14, -12, 88],
  [-12, 88, -54, -14],
  [-54, -14, 64, 14],
];

export function getRoadProximity(x: number, z: number): number {
  let minD = 999;
  for (let i = 0; i < ROAD_SEGMENTS.length; i++) {
    const s = ROAD_SEGMENTS[i];
    const d = distToSegment(x, z, s[0], s[1], s[2], s[3]);
    if (d < minD) minD = d;
  }
  return minD;
}

export function getOpenWorldTerrainHeight(x: number, z: number): number {
  const distFromCenter = Math.hypot(x * 0.94, z * 0.98);
  // Coastal shelf drop into sea beyond r = 148
  const islandMask = 1 - smoothstep(138, 178, distFromCenter);

  // Rolling hills + central ridge
  const hill1 = Math.sin(x * 0.024) * Math.cos(z * 0.022) * 5.2;
  const hill2 = Math.sin(x * 0.055 + 1.2) * Math.sin(z * 0.048 - 0.5) * 2.2;
  const centerPeak = Math.exp(-((x + 6) * (x + 6) + (z + 6) * (z + 6)) / (34 * 34)) * 7.5;
  let rawH = 2.6 + hill1 + hill2 + centerPeak;

  // Flatten around POIs so buildings sit cleanly without floating corners
  for (let i = 0; i < OPEN_WORLD_POIS.length; i++) {
    const poi = OPEN_WORLD_POIS[i];
    const d = Math.hypot(x - poi.x, z - poi.z);
    if (d < poi.radius + 14) {
      const blend = 1 - smoothstep(poi.radius - 2, poi.radius + 14, d);
      rawH = rawH * (1 - blend) + poi.flatHeight * blend;
    }
  }

  // Smooth road grading
  const roadD = getRoadProximity(x, z);
  if (roadD < 9 && distFromCenter < 142) {
    const rBlend = 1 - smoothstep(2.8, 9, roadD);
    rawH = rawH * (1 - rBlend * 0.35) + 3.0 * (rBlend * 0.35);
  }

  const seaFloor = -3.8;
  return seaFloor + (rawH - seaFloor) * islandMask;
}

export function buildOpenWorldIsland(
  scene: THREE.Scene,
  tex: ProceduralTexturePack
): OpenWorldData {
  const root = new THREE.Group();
  scene.add(root);

  const disposables: Array<{ dispose: () => void }> = [];
  const colliders: BoxCollider[] = [];
  const lootItems: WorldLootItem[] = [];

  // Atmospheric Sky Dome + Golden Afternoon Tropical Sun Mist
  scene.background = new THREE.Color(0x7cc4f5);
  scene.fog = new THREE.FogExp2(0x9bd2f2, 0.0042);
  const skyDome = createSkyDomeMesh({
    topColor: 0x2563eb,
    horizonColor: 0xaedcf7,
    bottomColor: 0x1e4e79,
    sunColor: 0xfff5d6,
    sunDir: new THREE.Vector3(0.55, 0.48, -0.68),
    radius: 480,
  });
  root.add(skyDome.mesh);
  disposables.push(skyDome);

  // 1. High-Resolution 192x192 Vertex-Colored Heightmap Island Terrain (420x420m)
  const terrainSize = 420;
  const segs = 192;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const cGrass = new THREE.Color(0x4b7d3b);
  const cLush = new THREE.Color(0x335d2a);
  const cRoad = new THREE.Color(0x887054);
  const cSand = new THREE.Color(0xdcc696);
  const cWetSand = new THREE.Color(0xb19a6e);
  const cRock = new THREE.Color(0x69655f);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const vy = getOpenWorldTerrainHeight(vx, vz);
    posAttr.setY(i, vy);

    // Compute approximate slope from nearby height samples
    const hR = getOpenWorldTerrainHeight(vx + 2, vz);
    const hF = getOpenWorldTerrainHeight(vx, vz + 2);
    const slope = Math.hypot(hR - vy, hF - vy) * 0.5;
    const roadD = getRoadProximity(vx, vz);

    if (vy < 0.35) {
      tmpCol.copy(cWetSand);
    } else if (vy < 1.25) {
      tmpCol.copy(cSand);
    } else if (roadD < 3.4) {
      tmpCol.copy(cRoad);
    } else if (slope > 0.34 || vy > 11.2) {
      tmpCol.copy(cRock);
    } else {
      const n = Math.sin(vx * 0.08) * Math.cos(vz * 0.08) * 0.5 + 0.5;
      tmpCol.copy(cGrass).lerp(cLush, n);
      if (roadD < 6.0) {
        tmpCol.lerp(cRoad, 1 - smoothstep(3.4, 6.0, roadD));
      }
    }
    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    map: tex.grassTerrainMap,
    normalMap: tex.terrainNormal,
    normalScale: new THREE.Vector2(1.05, 1.05),
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.04,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  root.add(terrainMesh);
  disposables.push(terrainGeo, terrainMat);

  // 2. Animated Tropical Ocean Surrounding the Island
  const waterGeo = new THREE.PlaneGeometry(920, 920, 72, 72);
  waterGeo.rotateX(-Math.PI / 2);
  const waterUniforms = { uTime: { value: 0 } };
  const waterMaterial = new THREE.MeshStandardMaterial({
    color: 0x0a6c8e,
    normalMap: tex.waterNormal,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.11,
    metalness: 0.68,
    envMapIntensity: 1.45,
  });
  waterMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed.y += sin(transformed.x * 0.09 + uTime * 1.6) * 0.2 + cos(transformed.z * 0.11 + uTime * 1.3) * 0.16;`
      );
  };
  const waterMesh = new THREE.Mesh(waterGeo, waterMaterial);
  waterMesh.position.y = -0.35;
  waterMesh.receiveShadow = true;
  root.add(waterMesh);
  disposables.push(waterGeo, waterMaterial);

  // Shared Building & Prop Materials
  const stuccoMat = new THREE.MeshStandardMaterial({
    map: tex.stuccoMap,
    color: 0xe7e1d5,
    roughness: 0.85,
  });
  const oliveBrickMat = new THREE.MeshStandardMaterial({
    map: tex.stuccoMap,
    color: 0x727864,
    roughness: 0.86,
  });
  const terracottaMat = new THREE.MeshStandardMaterial({
    map: tex.woodMap,
    color: 0x9a3412,
    roughness: 0.72,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    map: tex.gunmetalMap,
    normalMap: tex.metalNormal,
    color: 0x475569,
    metalness: 0.82,
    roughness: 0.34,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: tex.stoneMap,
    normalMap: tex.stoneNormal,
    color: 0x94a3b8,
    roughness: 0.8,
  });
  const containerRedMat = new THREE.MeshStandardMaterial({
    map: tex.corrugatedMap,
    normalMap: tex.corrugatedNormal,
    color: 0xb91c1c,
    roughness: 0.48,
    metalness: 0.5,
  });
  const containerBlueMat = new THREE.MeshStandardMaterial({
    map: tex.corrugatedMap,
    normalMap: tex.corrugatedNormal,
    color: 0x1d4ed8,
    roughness: 0.48,
    metalness: 0.5,
  });
  const containerAmberMat = new THREE.MeshStandardMaterial({
    map: tex.corrugatedMap,
    normalMap: tex.corrugatedNormal,
    color: 0xb45309,
    roughness: 0.48,
    metalness: 0.5,
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({
    map: tex.woodMap,
    color: 0x6b4b34,
    roughness: 0.82,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.88 });
  const jeepMat = new THREE.MeshStandardMaterial({ color: 0x4b5320, roughness: 0.62, metalness: 0.25 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x7dd3fc,
    roughness: 0.12,
    metalness: 0.1,
    transparent: true,
    opacity: 0.45,
  });
  disposables.push(
    stuccoMat,
    oliveBrickMat,
    terracottaMat,
    steelMat,
    concreteMat,
    containerRedMat,
    containerBlueMat,
    containerAmberMat,
    darkWoodMat,
    tireMat,
    jeepMat,
    glassMat
  );

  const registerBoxCollider = (
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    walkableTop = true
  ) => {
    colliders.push({
      minX: cx - sx * 0.5,
      maxX: cx + sx * 0.5,
      minY: cy - sy * 0.5,
      maxY: cy + sy * 0.5,
      minZ: cz - sz * 0.5,
      maxZ: cz + sz * 0.5,
      walkableTop,
    });
  };

  // Helper: Enterable Tactical House with doorway openings + concrete pad + pitched roof
  const addEnterableHouse = (
    cx: number,
    cz: number,
    w: number,
    d: number,
    h: number,
    wallMat: THREE.Material,
    roofMat: THREE.Material,
    hasRoofAccess = false
  ) => {
    const baseY = getOpenWorldTerrainHeight(cx, cz);
    const grp = new THREE.Group();
    grp.position.set(cx, baseY, cz);
    root.add(grp);

    // Concrete foundation slab
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.4, d + 0.6), concreteMat);
    slab.position.y = 0.05;
    slab.receiveShadow = true;
    grp.add(slab);

    const wallThick = 0.35;
    const doorHalf = 1.25;
    // Front & Back walls with center doorway gap
    const sideSegW = (w - doorHalf * 2) * 0.5;
    if (sideSegW > 0.3) {
      [-1, 1].forEach((zSign) => {
        [-1, 1].forEach((xSign) => {
          const seg = new THREE.Mesh(new THREE.BoxGeometry(sideSegW, h, wallThick), wallMat);
          const ox = xSign * (doorHalf + sideSegW * 0.5);
          const oz = zSign * (d * 0.5 - wallThick * 0.5);
          seg.position.set(ox, h * 0.5 + 0.2, oz);
          seg.castShadow = true;
          seg.receiveShadow = true;
          grp.add(seg);
          registerBoxCollider(cx + ox, baseY + h * 0.5 + 0.2, cz + oz, sideSegW, h, wallThick, false);
        });
        // Header lintel above doorway
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(doorHalf * 2, 0.85, wallThick), wallMat);
        lintel.position.set(0, h - 0.22, zSign * (d * 0.5 - wallThick * 0.5));
        grp.add(lintel);
      });
    }

    // Left & Right solid walls with framed windows
    [-1, 1].forEach((xSign) => {
      const side = new THREE.Mesh(new THREE.BoxGeometry(wallThick, h, d), wallMat);
      const ox = xSign * (w * 0.5 - wallThick * 0.5);
      side.position.set(ox, h * 0.5 + 0.2, 0);
      side.castShadow = true;
      side.receiveShadow = true;
      grp.add(side);
      registerBoxCollider(cx + ox, baseY + h * 0.5 + 0.2, cz, wallThick, h, d, false);

      const win = new THREE.Mesh(new THREE.BoxGeometry(wallThick + 0.06, 1.0, 2.0), glassMat);
      win.position.set(ox, h * 0.58, 0);
      grp.add(win);
    });

    // Roof slab (flat parapet if roof access, else pitched gable roof)
    const roofSlab = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.32, d + 0.5), concreteMat);
    roofSlab.position.y = h + 0.22;
    roofSlab.castShadow = true;
    roofSlab.receiveShadow = true;
    grp.add(roofSlab);
    registerBoxCollider(cx, baseY + h + 0.22, cz, w + 0.4, 0.32, d + 0.4, true);

    if (!hasRoofAccess) {
      const gable = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.72, 2.2, 4), roofMat);
      gable.position.y = h + 1.45;
      gable.rotation.y = Math.PI / 4;
      gable.castShadow = true;
      grp.add(gable);
    } else {
      // Parapet railing + exterior ramp to rooftop sniper nest!
      const railF = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.75, 0.2), concreteMat);
      railF.position.set(0, h + 0.7, d * 0.5 + 0.1);
      grp.add(railF);

      const rampLen = 7.4;
      const rampW = 2.0;
      const rampH = h + 0.35;
      const rampAngle = Math.atan2(rampH, rampLen);
      const hyp = Math.hypot(rampLen, rampH);
      const ramp = new THREE.Mesh(new THREE.BoxGeometry(rampW, 0.24, hyp), concreteMat);
      const rx = cx + w * 0.5 + rampW * 0.55;
      const rz = cz;
      ramp.position.set(w * 0.5 + rampW * 0.55, rampH * 0.5, 0);
      ramp.rotation.x = -rampAngle;
      ramp.castShadow = true;
      ramp.receiveShadow = true;
      grp.add(ramp);
      colliders.push({
        minX: rx - rampW * 0.5,
        maxX: rx + rampW * 0.5,
        minY: baseY,
        maxY: baseY + rampH,
        minZ: rz - rampLen * 0.5,
        maxZ: rz + rampLen * 0.5,
        walkableTop: true,
        isRamp: {
          axis: 'z',
          dir: -1,
          lowY: baseY,
          highY: baseY + rampH,
        },
      });
    }
  };

  // Helper: Shipping Container
  const addContainer = (cx: number, cz: number, rot90: boolean, mat: THREE.Material, stackY = 0) => {
    const baseY = getOpenWorldTerrainHeight(cx, cz) + stackY;
    const sx = rot90 ? 2.6 : 6.4;
    const sz = rot90 ? 6.4 : 2.6;
    const sy = 2.7;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    mesh.position.set(cx, baseY + sy * 0.5, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    registerBoxCollider(cx, baseY + sy * 0.5, cz, sx, sy, sz, true);
  };

  // Helper: Military Watchtower with climbable ramp
  const addWatchtower = (cx: number, cz: number) => {
    const baseY = getOpenWorldTerrainHeight(cx, cz);
    const grp = new THREE.Group();
    grp.position.set(cx, baseY, cz);
    root.add(grp);

    const deckY = 4.2;
    [
      [-1.4, -1.4],
      [1.4, -1.4],
      [-1.4, 1.4],
      [1.4, 1.4],
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, deckY, 8), steelMat);
      leg.position.set(lx, deckY * 0.5, lz);
      leg.castShadow = true;
      grp.add(leg);
    });

    const deck = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.28, 3.6), darkWoodMat);
    deck.position.y = deckY;
    deck.castShadow = true;
    deck.receiveShadow = true;
    grp.add(deck);
    registerBoxCollider(cx, baseY + deckY, cz, 3.6, 0.3, 3.6, true);

    const canopy = new THREE.Mesh(new THREE.ConeGeometry(2.9, 1.4, 4), corrugatedMatHelper(steelMat));
    canopy.position.y = deckY + 3.0;
    canopy.rotation.y = Math.PI / 4;
    grp.add(canopy);

    // Climbable wooden ramp on +Z side
    const rampLen = 6.2;
    const hyp = Math.hypot(rampLen, deckY);
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.22, hyp), darkWoodMat);
    const rz = cz + 1.8 + rampLen * 0.5;
    ramp.position.set(0, deckY * 0.5, 1.8 + rampLen * 0.5);
    ramp.rotation.x = Math.atan2(deckY, rampLen);
    ramp.castShadow = true;
    ramp.receiveShadow = true;
    grp.add(ramp);
    colliders.push({
      minX: cx - 0.85,
      maxX: cx + 0.85,
      minY: baseY,
      maxY: baseY + deckY,
      minZ: rz - rampLen * 0.5,
      maxZ: rz + rampLen * 0.5,
      walkableTop: true,
      isRamp: { axis: 'z', dir: -1, lowY: baseY, highY: baseY + deckY },
    });
  };

  function corrugatedMatHelper(m: THREE.Material) {
    return m;
  }

  // Helper: Military 4x4 Jeep
  const addMilitaryJeep = (cx: number, cz: number, yaw: number) => {
    const baseY = getOpenWorldTerrainHeight(cx, cz);
    const jeep = new THREE.Group();
    jeep.position.set(cx, baseY, cz);
    jeep.rotation.y = yaw;
    root.add(jeep);

    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.82, 4.3), jeepMat);
    hull.position.y = 0.78;
    hull.castShadow = true;
    hull.receiveShadow = true;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.78, 2.0), jeepMat);
    cab.position.set(0, 1.54, -0.2);
    cab.castShadow = true;
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.56, 0.1), glassMat);
    windshield.position.set(0, 1.56, 0.82);
    jeep.add(hull, cab, windshield);

    const wheelGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.32, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    disposables.push(wheelGeo);
    [
      [-1.05, 0.46, 1.35],
      [1.05, 0.46, 1.35],
      [-1.05, 0.46, -1.35],
      [1.05, 0.46, -1.35],
    ].forEach(([wx, wy, wz]) => {
      const w = new THREE.Mesh(wheelGeo, tireMat);
      w.position.set(wx, wy, wz);
      w.castShadow = true;
      jeep.add(w);
    });

    const rot90 = Math.abs(Math.sin(yaw)) > 0.7;
    registerBoxCollider(cx, baseY + 1.0, cz, rot90 ? 4.3 : 2.3, 2.0, rot90 ? 2.3 : 4.3, true);
  };

  // === BUILD THE 4 ICONIC POIs ===
  // 1. CLOCKTOWER VILLAGE (-54, -14)
  {
    const cx = -54;
    const cz = -14;
    const baseY = getOpenWorldTerrainHeight(cx, cz);
    // Iconic Clocktower Spire
    const spire = new THREE.Group();
    spire.position.set(cx, baseY, cz);
    const towerBase = new THREE.Mesh(new THREE.BoxGeometry(4.8, 12.5, 4.8), stuccoMat);
    towerBase.position.y = 6.25;
    towerBase.castShadow = true;
    towerBase.receiveShadow = true;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.8, 4.5, 4), terracottaMat);
    roof.position.y = 14.6;
    roof.rotation.y = Math.PI / 4;
    const clockFaceMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
    disposables.push(clockFaceMat);
    [-1, 1].forEach((s) => {
      const dial = new THREE.Mesh(new THREE.CircleGeometry(1.1, 16), clockFaceMat);
      dial.position.set(0, 9.8, s * 2.44);
      if (s < 0) dial.rotation.y = Math.PI;
      spire.add(dial);
    });
    spire.add(towerBase, roof);
    root.add(spire);
    registerBoxCollider(cx, baseY + 6.25, cz, 4.8, 12.5, 4.8, false);

    addEnterableHouse(-67, -20, 7.6, 6.2, 3.6, stuccoMat, terracottaMat, true);
    addEnterableHouse(-42, -24, 6.8, 6.0, 3.4, oliveBrickMat, terracottaMat, false);
    addEnterableHouse(-52, 2, 7.4, 6.2, 3.5, stuccoMat, terracottaMat, false);
  }

  // 2. MILITARY BASE (10, -70)
  {
    const cx = 10;
    const cz = -70;
    const baseY = getOpenWorldTerrainHeight(cx, cz);
    // Helipad concrete pad + H marking
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 9.0, 0.24, 24), concreteMat);
    pad.position.set(cx, baseY + 0.12, cz);
    pad.receiveShadow = true;
    root.add(pad);

    addEnterableHouse(cx - 14, cz - 8, 9.2, 7.0, 3.8, oliveBrickMat, steelMat, true);
    addEnterableHouse(cx + 14, cz + 6, 8.6, 6.6, 3.6, oliveBrickMat, steelMat, false);
    addWatchtower(cx + 15, cz - 14);
    addWatchtower(cx - 15, cz + 14);
    addContainer(cx + 2, cz - 15, false, containerAmberMat);
    addContainer(cx - 4, cz + 15, true, containerBlueMat);
  }

  // 3. STEEL FACTORY (64, 14)
  {
    addEnterableHouse(64, 14, 12.0, 9.5, 4.6, concreteMat, steelMat, true);
    addEnterableHouse(52, 28, 7.2, 6.2, 3.6, oliveBrickMat, steelMat, false);
    addContainer(76, 4, true, containerRedMat);
    addContainer(76, 4, true, containerAmberMat, 2.7);
    addContainer(54, -2, false, containerBlueMat);
    addContainer(70, 26, false, containerRedMat);
    addWatchtower(78, 22);
  }

  // 4. COASTAL DOCKS (-12, 88)
  {
    const baseY = getOpenWorldTerrainHeight(-12, 88);
    addEnterableHouse(-22, 84, 7.5, 6.2, 3.5, stuccoMat, terracottaMat, true);
    addContainer(-2, 86, true, containerBlueMat);
    addContainer(4, 92, false, containerRedMat);

    // Wooden Pier stretching out over water
    const pier = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.45, 22), darkWoodMat);
    pier.position.set(-12, 1.1, 108);
    pier.castShadow = true;
    pier.receiveShadow = true;
    root.add(pier);
    registerBoxCollider(-12, 1.1, 108, 5.2, 0.45, 22, true);

    // Coastal Lighthouse
    const lh = new THREE.Group();
    lh.position.set(-28, baseY, 102);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.3, 15, 14), stuccoMat);
    tower.position.y = 7.5;
    tower.castShadow = true;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 2.0, 12), containerRedMat);
    cap.position.y = 15.8;
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.95, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    beacon.position.y = 17.2;
    lh.add(tower, cap, beacon);
    root.add(lh);
    registerBoxCollider(-28, baseY + 7.5, 102, 3.8, 15, 3.8, false);
  }

  // 5. CENTRAL RADAR OUTPOST (-6, -6) + ROAD CHECKPOINTS + MILITARY VEHICLES
  const sandbagMat = new THREE.MeshStandardMaterial({ color: 0xa38b65, roughness: 0.92 });
  const barrelMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45, metalness: 0.4 });
  disposables.push(sandbagMat, barrelMat);

  let radarDishGroup: THREE.Group | null = null;
  {
    const cx = -6;
    const cz = -6;
    const baseY = getOpenWorldTerrainHeight(cx, cz);
    addEnterableHouse(cx - 5, cz - 4, 8.2, 6.4, 3.6, concreteMat, steelMat, true);
    addContainer(cx + 8, cz + 4, false, containerAmberMat);
    addWatchtower(cx + 9, cz - 8);

    // Radar Tower & Rotating Dish
    const towerBase = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 6.5, 8), steelMat);
    towerBase.position.set(cx - 5, baseY + 7.2, cz - 4);
    towerBase.castShadow = true;
    root.add(towerBase);

    radarDishGroup = new THREE.Group();
    radarDishGroup.position.set(cx - 5, baseY + 10.6, cz - 4);
    const dish = new THREE.Mesh(
      new THREE.SphereGeometry(2.1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.42),
      concreteMat
    );
    dish.rotation.x = Math.PI * 0.65;
    const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 1.6, 6), containerRedMat);
    feed.rotation.x = Math.PI * 0.2;
    feed.position.set(0, 0.6, 0.9);
    radarDishGroup.add(dish, feed);
    root.add(radarDishGroup);
  }

  const addRoadCheckpoint = (cx: number, cz: number, yaw: number) => {
    const baseY = getOpenWorldTerrainHeight(cx, cz);
    const cp = new THREE.Group();
    cp.position.set(cx, baseY, cz);
    cp.rotation.y = yaw;
    root.add(cp);

    const barrier1 = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.05, 0.65), concreteMat);
    barrier1.position.set(-2.3, 0.52, 0);
    barrier1.castShadow = true;
    barrier1.receiveShadow = true;
    const barrier2 = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.05, 0.65), concreteMat);
    barrier2.position.set(2.3, 0.52, 0.9);
    barrier2.castShadow = true;
    barrier2.receiveShadow = true;
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.0, 1.1), darkWoodMat);
    crate.position.set(-3.1, 0.5, 1.2);
    crate.castShadow = true;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 1.05, 10), barrelMat);
    barrel.position.set(3.4, 0.52, -0.5);
    barrel.castShadow = true;
    cp.add(barrier1, barrier2, crate, barrel);

    registerBoxCollider(cx - 2.3 * Math.cos(yaw), baseY + 0.52, cz + 2.3 * Math.sin(yaw), 2.4, 1.05, 1.4, true);
    registerBoxCollider(cx + 2.3 * Math.cos(yaw), baseY + 0.52, cz - 2.3 * Math.sin(yaw), 2.4, 1.05, 1.4, true);
  };

  addRoadCheckpoint(-24, -40, 0.72);
  addRoadCheckpoint(36, -26, -0.85);
  addRoadCheckpoint(24, 52, 0.62);
  addRoadCheckpoint(-36, 34, -0.74);

  addMilitaryJeep(-32, -38, 0.65);
  addMilitaryJeep(34, -36, -0.5);
  addMilitaryJeep(36, 48, 0.9);
  addMilitaryJeep(-34, 42, -0.7);
  addMilitaryJeep(2, 6, 0.15);

  // 6. INSTANCED NATURE: 240 MULTI-TIER TREES + 115 BOULDERS + 340 WIND-SWAYING GRASS CLUSTERS
  const treeCoords: Array<{ x: number; z: number; scale: number; isPine: boolean }> = [];
  const dummy = new THREE.Object3D();

  for (let i = 0; i < 460 && treeCoords.length < 240; i++) {
    const a = i * 2.39996;
    const r = 14 + Math.sqrt((i + 1) / 460) * 126;
    const tx = Math.cos(a) * r;
    const tz = Math.sin(a) * r;
    const ty = getOpenWorldTerrainHeight(tx, tz);
    if (ty < 1.3 || getRoadProximity(tx, tz) < 5.5) continue;

    let nearPoi = false;
    for (const p of OPEN_WORLD_POIS) {
      if (Math.hypot(tx - p.x, tz - p.z) < p.radius + 3) {
        nearPoi = true;
        break;
      }
    }
    if (nearPoi) continue;

    treeCoords.push({
      x: tx,
      z: tz,
      scale: 0.84 + (i % 5) * 0.15,
      isPine: i % 2 === 0,
    });
  }

  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.44, 4.0, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ map: tex.barkMap, roughness: 0.94 });
  const pineCanopyGeo = new THREE.ConeGeometry(2.25, 4.4, 8);
  const pineTopGeo = new THREE.ConeGeometry(1.5, 3.6, 8);
  const leafCanopyGeo = new THREE.DodecahedronGeometry(2.15, 1);
  const foliageMat = new THREE.MeshStandardMaterial({ roughness: 0.84, metalness: 0.02 });
  disposables.push(trunkGeo, trunkMat, pineCanopyGeo, pineTopGeo, leafCanopyGeo, foliageMat);

  const treeCount = treeCoords.length;
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const pineCount = treeCoords.filter((t) => t.isPine).length;
  const leafCount = treeCount - pineCount;
  const pineInst = new THREE.InstancedMesh(pineCanopyGeo, foliageMat, Math.max(1, pineCount));
  const pineTopInst = new THREE.InstancedMesh(pineTopGeo, foliageMat, Math.max(1, pineCount));
  const leafInst = new THREE.InstancedMesh(leafCanopyGeo, foliageMat, Math.max(1, leafCount));
  trunkInst.castShadow = true;
  pineInst.castShadow = true;
  pineTopInst.castShadow = true;
  leafInst.castShadow = true;

  let pIdx = 0;
  let lIdx = 0;
  const fCol = new THREE.Color();
  treeCoords.forEach((t, idx) => {
    const ty = getOpenWorldTerrainHeight(t.x, t.z);
    dummy.position.set(t.x, ty + 1.9 * t.scale, t.z);
    dummy.rotation.set(0, idx * 1.37, 0);
    dummy.scale.setScalar(t.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(idx, dummy.matrix);

    fCol.setHex(t.isPine ? (idx % 4 === 0 ? 0x1b4d29 : 0x266235) : idx % 3 === 0 ? 0x3b7a38 : 0x528f3b);
    if (t.isPine && pIdx < pineCount) {
      dummy.position.set(t.x, ty + 4.1 * t.scale, t.z);
      dummy.scale.set(t.scale, t.scale * 1.1, t.scale);
      dummy.updateMatrix();
      pineInst.setMatrixAt(pIdx, dummy.matrix);
      pineInst.setColorAt(pIdx, fCol);

      dummy.position.set(t.x, ty + 6.4 * t.scale, t.z);
      dummy.scale.set(t.scale * 0.95, t.scale * 1.05, t.scale * 0.95);
      dummy.updateMatrix();
      pineTopInst.setMatrixAt(pIdx, dummy.matrix);
      pineTopInst.setColorAt(pIdx, fCol.clone().offsetHSL(0, 0.04, 0.03));
      pIdx++;
    } else if (lIdx < leafCount) {
      dummy.position.set(t.x, ty + 4.5 * t.scale, t.z);
      dummy.scale.set(t.scale * 1.14, t.scale * 0.92, t.scale * 1.14);
      dummy.updateMatrix();
      leafInst.setMatrixAt(lIdx, dummy.matrix);
      leafInst.setColorAt(lIdx, fCol);
      lIdx++;
    }

    registerBoxCollider(t.x, ty + 1.8, t.z, 0.72 * t.scale, 3.6, 0.72 * t.scale, false);
  });
  trunkInst.computeBoundingSphere();
  pineInst.computeBoundingSphere();
  pineTopInst.computeBoundingSphere();
  leafInst.computeBoundingSphere();
  root.add(trunkInst, pineInst, pineTopInst, leafInst);

  // 115 Granite Boulders (solid tactical cover across hills & shoreline)
  const rockGeo = new THREE.DodecahedronGeometry(1.4, 1);
  const rockMat = new THREE.MeshStandardMaterial({
    map: tex.stoneMap,
    normalMap: tex.stoneNormal,
    color: 0x7c7a74,
    roughness: 0.86,
  });
  disposables.push(rockGeo, rockMat);
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, 115);
  rockInst.castShadow = true;
  rockInst.receiveShadow = true;
  let rockCount = 0;
  for (let i = 0; i < 240 && rockCount < 115; i++) {
    const a = i * 1.73 + 0.5;
    const r = i % 5 === 0 ? 132 + (i % 18) : 10 + ((i * 29) % 128);
    const rx = Math.cos(a) * r;
    const rz = Math.sin(a) * r;
    const ry = getOpenWorldTerrainHeight(rx, rz);
    if (ry < 0.25 || getRoadProximity(rx, rz) < 4.5) continue;
    const sc = (i % 5 === 0 ? 1.1 : 0.75) + (i % 4) * 0.35;
    dummy.position.set(rx, ry + 0.48 * sc, rz);
    dummy.rotation.set(i * 0.4, i * 0.9, 0);
    dummy.scale.set(sc * 1.25, sc * 0.85, sc);
    dummy.updateMatrix();
    rockInst.setMatrixAt(rockCount, dummy.matrix);
    registerBoxCollider(rx, ry + 0.6 * sc, rz, 2.2 * sc, 1.8 * sc, 2.0 * sc, true);
    rockCount++;
  }
  rockInst.count = rockCount;
  rockInst.computeBoundingSphere();
  root.add(rockInst);

  // 340 Wind-Swaying Grass / Shrub Clusters
  const bushGeo = new THREE.ConeGeometry(0.68, 0.95, 5);
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x488236, roughness: 0.9 });
  bushMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float sway = max(0.0, position.y + 0.3);
        transformed.x += sin(uTime * 2.1 + instanceMatrix[3][0] * 0.35) * 0.14 * sway;
        transformed.z += cos(uTime * 1.7 + instanceMatrix[3][2] * 0.35) * 0.11 * sway;`
      );
  };
  disposables.push(bushGeo, bushMat);
  const bushInst = new THREE.InstancedMesh(bushGeo, bushMat, 340);
  let bCount = 0;
  for (let i = 0; i < 480 && bCount < 340; i++) {
    const a = i * 2.11;
    const r = 8 + ((i * 37) % 130);
    const bx = Math.cos(a) * r;
    const bz = Math.sin(a) * r;
    const by = getOpenWorldTerrainHeight(bx, bz);
    if (by < 1.2 || getRoadProximity(bx, bz) < 4.0) continue;
    dummy.position.set(bx, by + 0.36, bz);
    dummy.rotation.set(0, i * 0.7, 0);
    dummy.scale.setScalar(0.8 + (i % 3) * 0.32);
    dummy.updateMatrix();
    bushInst.setMatrixAt(bCount, dummy.matrix);
    bCount++;
  }
  bushInst.count = bCount;
  bushInst.computeBoundingSphere();
  root.add(bushInst);

  // Drifting High-Altitude Cumulus Cloud Deck
  const cloudGroup = new THREE.Group();
  const cloudGeo = new THREE.SphereGeometry(1, 10, 8);
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.95,
    metalness: 0.0,
    transparent: true,
    opacity: 0.78,
  });
  disposables.push(cloudGeo, cloudMat);
  for (let i = 0; i < 16; i++) {
    const cCluster = new THREE.Group();
    const ang = (i / 16) * Math.PI * 2;
    const rad = 75 + (i % 3) * 65;
    cCluster.position.set(Math.cos(ang) * rad, 88 + (i % 4) * 5, Math.sin(ang) * rad);
    for (let p = 0; p < 3; p++) {
      const puff = new THREE.Mesh(cloudGeo, cloudMat);
      puff.position.set((p - 1) * 9, (p === 1 ? 2 : 0), (p % 2) * 3);
      puff.scale.set(11 - p * 1.4, 4.2, 8 - p);
      cCluster.add(puff);
    }
    cloudGroup.add(cCluster);
  }
  root.add(cloudGroup);

  // 7. Ground Loot Pickups across Compounds & Roads
  const lootDefs: Array<{ kind: WorldLootItem['kind']; x: number; z: number }> = [
    { kind: 'medkit', x: -67, z: -20 },
    { kind: 'armor2', x: -54, z: -14 + 3.6 },
    { kind: 'sniper_ammo', x: -42, z: -24 },
    { kind: 'ammo', x: -52, z: 2 },
    { kind: 'armor3', x: 10, z: -70 },
    { kind: 'medkit', x: -4, z: -78 },
    { kind: 'sniper_ammo', x: 25, z: -84 },
    { kind: 'ammo', x: 24, z: -64 },
    { kind: 'medkit', x: 64, z: 14 },
    { kind: 'armor2', x: 52, z: 28 },
    { kind: 'energy', x: 78, z: 22 },
    { kind: 'ammo', x: 60, z: 2 },
    { kind: 'medkit', x: -22, z: 84 },
    { kind: 'armor2', x: -12, z: 104 },
    { kind: 'sniper_ammo', x: -25, z: 100 },
    { kind: 'energy', x: 0, z: 0 },
    { kind: 'medkit', x: -28, z: -38 },
    { kind: 'ammo', x: 30, z: -34 },
    { kind: 'armor2', x: 32, z: 46 },
    { kind: 'medkit', x: -30, z: 42 },
  ];

  const lootBoxGeo = new THREE.BoxGeometry(0.55, 0.38, 0.42);
  const lootRingGeo = new THREE.RingGeometry(0.45, 0.62, 16);
  lootRingGeo.rotateX(-Math.PI / 2);
  disposables.push(lootBoxGeo, lootRingGeo);

  lootDefs.forEach((ld, idx) => {
    const col =
      ld.kind === 'medkit'
        ? 0x22c55e
        : ld.kind === 'armor3'
          ? 0xf59e0b
          : ld.kind === 'armor2'
            ? 0x38bdf8
            : ld.kind === 'sniper_ammo'
              ? 0xa855f7
              : ld.kind === 'energy'
                ? 0x06b6d4
                : 0xeab308;

    const lMat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: 0.8,
      roughness: 0.35,
    });
    const rMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
    });
    disposables.push(lMat, rMat);

    const g = new THREE.Group();
    const box = new THREE.Mesh(lootBoxGeo, lMat);
    box.position.y = 0.42;
    const ring = new THREE.Mesh(lootRingGeo, rMat);
    ring.position.y = 0.05;
    g.add(box, ring);

    const ly = getOpenWorldTerrainHeight(ld.x, ld.z) + 0.12;
    g.position.set(ld.x, ly, ld.z);
    root.add(g);
    lootItems.push({
      id: idx + 1,
      kind: ld.kind,
      x: ld.x,
      y: ly,
      z: ld.z,
      active: true,
      respawnTimer: 0,
      mesh: g,
    });
  });

  // 8. Airdrop Supply Crate + Parachute + Red Smoke Beacon
  const airdropGroup = new THREE.Group();
  const crateMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.4, metalness: 0.5 });
  const lidMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 });
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const crateMesh = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.35, 1.5), crateMat);
  crateMesh.position.y = 0.68;
  crateMesh.castShadow = true;
  const crateLid = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.25, 1.62), lidMat);
  crateLid.position.y = 1.42;
  const beaconBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.5, 42, 10, 1, true), smokeMat);
  beaconBeam.position.y = 22;
  airdropGroup.add(crateMesh, crateLid, beaconBeam);

  const airdropParachute = new THREE.Group();
  const chuteCanopy = new THREE.Mesh(
    new THREE.SphereGeometry(2.2, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, side: THREE.DoubleSide, roughness: 0.7 })
  );
  chuteCanopy.position.y = 4.2;
  airdropParachute.add(chuteCanopy);
  airdropGroup.add(airdropParachute);
  airdropGroup.visible = false;
  root.add(airdropGroup);
  disposables.push(crateMat, lidMat, smokeMat);

  // 9. Shrinking Blue Zone Storm Wall + Next White Zone Ring
  const zoneGeo = new THREE.CylinderGeometry(1, 1, 90, 64, 1, true);
  const zoneMat = new THREE.MeshBasicMaterial({
    color: 0x2563eb,
    transparent: true,
    opacity: 0.26,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const zoneMesh = new THREE.Mesh(zoneGeo, zoneMat);
  zoneMesh.position.y = 32;
  root.add(zoneMesh);

  const nextRingGeo = new THREE.RingGeometry(0.992, 1.0, 64);
  nextRingGeo.rotateX(-Math.PI / 2);
  const nextRingMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const nextZoneRing = new THREE.Mesh(nextRingGeo, nextRingMat);
  nextZoneRing.position.y = 1.6;
  root.add(nextZoneRing);
  disposables.push(zoneGeo, zoneMat, nextRingGeo, nextRingMat);

  const getSurfaceHeightAt = (x: number, z: number, footY: number): number => {
    let bestY = getOpenWorldTerrainHeight(x, z);
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (!c.walkableTop) continue;
      if (x >= c.minX - 0.15 && x <= c.maxX + 0.15 && z >= c.minZ - 0.15 && z <= c.maxZ + 0.15) {
        if (c.isRamp) {
          const t =
            c.isRamp.axis === 'z'
              ? c.isRamp.dir === -1
                ? (c.maxZ - z) / (c.maxZ - c.minZ)
                : (z - c.minZ) / (c.maxZ - c.minZ)
              : c.isRamp.dir === -1
                ? (c.maxX - x) / (c.maxX - c.minX)
                : (x - c.minX) / (c.maxX - c.minX);
          const rampY = THREE.MathUtils.lerp(c.isRamp.lowY, c.isRamp.highY, Math.max(0, Math.min(1, t)));
          if (footY >= rampY - 1.3 && rampY > bestY) {
            bestY = rampY;
          }
        } else if (footY >= c.maxY - 0.85 && c.maxY > bestY) {
          bestY = c.maxY;
        }
      }
    }
    return bestY;
  };

  const resolveXZCollision = (x: number, y: number, z: number, radius: number): [number, number] => {
    let rx = x;
    let rz = z;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.isRamp) continue;
      if (y + 1.6 <= c.minY || y >= c.maxY - 0.35) continue;
      const nearX = Math.max(c.minX, Math.min(rx, c.maxX));
      const nearZ = Math.max(c.minZ, Math.min(rz, c.maxZ));
      const dx = rx - nearX;
      const dz = rz - nearZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        if (distSq > 0.00001) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          rx += (dx / dist) * push;
          rz += (dz / dist) * push;
        } else {
          // Inside box center — push out along shallowest axis
          const dLeft = Math.abs(rx - c.minX);
          const dRight = Math.abs(c.maxX - rx);
          const dFront = Math.abs(rz - c.minZ);
          const dBack = Math.abs(c.maxZ - rz);
          const m = Math.min(dLeft, dRight, dFront, dBack);
          if (m === dLeft) rx = c.minX - radius;
          else if (m === dRight) rx = c.maxX + radius;
          else if (m === dFront) rz = c.minZ - radius;
          else rz = c.maxZ + radius;
        }
      }
    }
    return [rx, rz];
  };

  const raycastColliders = (
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number
  ): number | null => {
    let closest: number | null = null;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.isRamp) continue;
      let tmin = 0;
      let tmax = maxDist;

      if (Math.abs(dx) < 1e-6) {
        if (ox < c.minX || ox > c.maxX) continue;
      } else {
        const inv = 1 / dx;
        let t1 = (c.minX - ox) * inv;
        let t2 = (c.maxX - ox) * inv;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue;
      }

      if (Math.abs(dy) < 1e-6) {
        if (oy < c.minY || oy > c.maxY) continue;
      } else {
        const inv = 1 / dy;
        let t1 = (c.minY - oy) * inv;
        let t2 = (c.maxY - oy) * inv;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue;
      }

      if (Math.abs(dz) < 1e-6) {
        if (oz < c.minZ || oz > c.maxZ) continue;
      } else {
        const inv = 1 / dz;
        let t1 = (c.minZ - oz) * inv;
        let t2 = (c.maxZ - oz) * inv;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue;
      }

      if (tmin > 0 && (closest === null || tmin < closest)) {
        closest = tmin;
      }
    }
    return closest;
  };

  const findClimbableLedge = (x: number, y: number, z: number, radius: number): { topY: number } | null => {
    let bestTop: number | null = null;
    const pad = radius + 0.35;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (!c.walkableTop || c.isRamp) continue;
      if (c.maxY < y + 0.42 || c.maxY > y + 2.05) continue;
      if (x >= c.minX - pad && x <= c.maxX + pad && z >= c.minZ - pad && z <= c.maxZ + pad) {
        if (bestTop === null || c.maxY > bestTop) {
          bestTop = c.maxY;
        }
      }
    }
    return bestTop !== null ? { topY: bestTop } : null;
  };

  const spawnDeathLoot = (x: number, z: number, kind?: WorldLootItem['kind']) => {
    const pickedKind: WorldLootItem['kind'] =
      kind ||
      (['medkit', 'ammo', 'armor2', 'sniper_ammo', 'energy'] as WorldLootItem['kind'][])[
        Math.floor(Math.random() * 5)
      ];

    if (lootItems.length > 56) {
      const oldestInactive = lootItems.find((it) => !it.active && it.id > 20);
      if (oldestInactive) {
        const ly = getOpenWorldTerrainHeight(x, z) + 0.14;
        oldestInactive.kind = pickedKind;
        oldestInactive.x = x;
        oldestInactive.y = ly;
        oldestInactive.z = z;
        oldestInactive.active = true;
        oldestInactive.respawnTimer = 0;
        oldestInactive.mesh.position.set(x, ly, z);
        oldestInactive.mesh.visible = true;
      }
      return;
    }

    const col =
      pickedKind === 'medkit'
        ? 0x22c55e
        : pickedKind === 'armor3'
          ? 0xf59e0b
          : pickedKind === 'armor2'
            ? 0x38bdf8
            : pickedKind === 'sniper_ammo'
              ? 0xa855f7
              : pickedKind === 'energy'
                ? 0x06b6d4
                : 0xeab308;

    const lMat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: 0.9,
      roughness: 0.35,
    });
    const rMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    });
    disposables.push(lMat, rMat);

    const g = new THREE.Group();
    const box = new THREE.Mesh(lootBoxGeo, lMat);
    box.position.y = 0.42;
    const ring = new THREE.Mesh(lootRingGeo, rMat);
    ring.position.y = 0.05;
    g.add(box, ring);

    const ly = getOpenWorldTerrainHeight(x, z) + 0.14;
    g.position.set(x, ly, z);
    root.add(g);
    lootItems.push({
      id: lootItems.length + 1,
      kind: pickedKind,
      x,
      y: ly,
      z,
      active: true,
      respawnTimer: 0,
      mesh: g,
    });
  };

  return {
    root,
    islandRadius: 158,
    colliders,
    lootItems,
    airdropGroup,
    airdropParachute,
    airdropPos: new THREE.Vector3(0, 80, 0),
    airdropActive: false,
    airdropLanded: false,
    airdropLooted: false,
    zoneMesh,
    nextZoneRing,
    waterMaterial,
    getSurfaceHeightAt,
    resolveXZCollision,
    raycastColliders,
    findClimbableLedge,
    spawnDeathLoot,
    updateAtmosphere: (time, zx, zz, zr, nx, nz, nr) => {
      waterUniforms.uTime.value = time;
      if (radarDishGroup) {
        radarDishGroup.rotation.y = time * 0.85;
      }
      cloudGroup.rotation.y = time * 0.008;
      zoneMesh.position.set(zx, 32, zz);
      zoneMesh.scale.set(zr, 1, zr);
      nextZoneRing.position.set(nx, getOpenWorldTerrainHeight(nx, nz) + 1.5, nz);
      nextZoneRing.scale.set(nr, 1, nr);
      lootItems.forEach((l) => {
        if (l.active) {
          l.mesh.rotation.y = time * 1.8;
          l.mesh.position.y = l.y + Math.sin(time * 3 + l.id) * 0.08;
        }
      });
    },
    dispose: () => {
      scene.remove(root);
      disposables.forEach((d) => d.dispose());
    },
  };
}
