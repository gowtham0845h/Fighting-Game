import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { MapDef } from '../types';
import type { ProceduralTexturePack } from '../graphics/Textures';

export interface DestructibleProp {
  id: number;
  mesh: THREE.Group;
  x: number;
  z: number;
  radius: number;
  hp: number;
  destroyed: boolean;
}

export interface PickupItem {
  id: number;
  kind: 'health' | 'energy';
  mesh: THREE.Group;
  x: number;
  z: number;
  active: boolean;
  respawnTimer: number;
}

export interface HazardZone {
  kind: 'lava' | 'poison' | 'spike' | 'blade' | 'rock' | 'lightning' | 'wave';
  x: number;
  z: number;
  radius: number;
  timer: number;
  duration: number;
  active: boolean;
  mesh: THREE.Object3D;
  warningMesh?: THREE.Mesh;
  extra?: number;
}

export interface PillarObstacle {
  x: number;
  z: number;
  radius: number;
  mesh: THREE.Object3D;
}

export interface BuiltMap {
  root: THREE.Group;
  deckGroup: THREE.Group; // tilts on battleship
  arenaRadius: number;
  currentSafeRadius: number;
  destructibles: DestructibleProp[];
  pickups: PickupItem[];
  hazards: HazardZone[];
  pillars: PillarObstacle[];
  elevatedSpots: Array<{ x: number; y: number; z: number }>;
  outerRings: THREE.Mesh[];
  windVector: THREE.Vector2;
  windTimer: number;
  deckTiltX: number;
  deckTiltZ: number;
  crumbleStage: number; // 0, 1, 2 for Map 10 Phase 3
  dispose: () => void;
}

export function createSkyDomeMesh(opts: {
  topColor: number;
  horizonColor: number;
  bottomColor?: number;
  sunColor?: number;
  sunDir?: THREE.Vector3;
  radius?: number;
}): { mesh: THREE.Mesh; dispose: () => void } {
  const geo = new THREE.SphereGeometry(opts.radius ?? 360, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTopColor: { value: new THREE.Color(opts.topColor) },
      uHorizonColor: { value: new THREE.Color(opts.horizonColor) },
      uBottomColor: { value: new THREE.Color(opts.bottomColor ?? opts.horizonColor) },
      uSunColor: { value: new THREE.Color(opts.sunColor ?? 0xfff3c4) },
      uSunDir: { value: (opts.sunDir ?? new THREE.Vector3(0.45, 0.52, -0.72)).clone().normalize() },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uBottomColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = dir.y;
        vec3 sky = mix(uHorizonColor, uTopColor, pow(clamp(h, 0.0, 1.0), 0.58));
        if (h < 0.0) {
          sky = mix(uHorizonColor, uBottomColor, clamp(-h * 3.0, 0.0, 1.0));
        }
        float sunDot = max(dot(dir, uSunDir), 0.0);
        sky += uSunColor * pow(sunDot, 22.0) * 0.45;
        sky += uSunColor * smoothstep(0.996, 0.9992, sunDot) * 1.4;
        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return {
    mesh,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

export function buildMapEnvironment(
  scene: THREE.Scene,
  map: MapDef,
  tex: ProceduralTexturePack,
  enableRealReflections = false
): BuiltMap {
  const root = new THREE.Group();
  const deckGroup = new THREE.Group();
  root.add(deckGroup);
  scene.add(root);

  const disposables: Array<{ dispose: () => void }> = [];
  const destructibles: DestructibleProp[] = [];
  const pickups: PickupItem[] = [];
  const hazards: HazardZone[] = [];
  const pillars: PillarObstacle[] = [];
  const elevatedSpots: Array<{ x: number; y: number; z: number }> = [];
  const outerRings: THREE.Mesh[] = [];

  // Atmosphere, Sky Dome & Fog
  scene.background = new THREE.Color(map.skyColor);
  scene.fog = new THREE.FogExp2(map.fogColor, map.fogDensity);
  if (
    map.theme === 'courtyard' ||
    map.theme === 'village' ||
    map.theme === 'forest' ||
    map.theme === 'fortress' ||
    map.theme === 'sky' ||
    map.theme === 'battleship'
  ) {
    const dome = createSkyDomeMesh({
      topColor: map.skyColor,
      horizonColor: map.fogColor,
      sunColor: map.sunColor,
    });
    root.add(dome.mesh);
    disposables.push(dome);
  }

  // Choose floor material per theme
  let floorMap: THREE.Texture = tex.stoneMap;
  let floorRoughness = 0.78;
  let floorMetalness = 0.1;
  let floorColor = 0xffffff;

  if (map.theme === 'fortress') {
    floorMap = tex.iceMap;
    floorRoughness = 0.14;
    floorMetalness = 0.25;
  } else if (map.theme === 'battleship') {
    floorMap = tex.woodMap;
    floorRoughness = 0.68;
  } else if (map.theme === 'lava' || map.theme === 'citadel' || map.theme === 'throne' || map.theme === 'catacombs') {
    floorMap = tex.darkStoneMap;
    floorRoughness = 0.62;
    floorMetalness = 0.22;
  } else if (map.theme === 'forest') {
    floorColor = 0x3b4d36;
  } else if (map.theme === 'sky') {
    floorColor = 0xd6d3d1;
    floorRoughness = 0.45;
  }

  const useReflectiveSurface =
    enableRealReflections && (map.theme === 'fortress' || map.theme === 'sky');

  const floorMat =
    map.theme === 'fortress' || map.theme === 'sky'
      ? new THREE.MeshPhysicalMaterial({
          map: floorMap,
          normalMap: tex.stoneNormal,
          color: floorColor,
          roughness: map.theme === 'fortress' ? 0.12 : 0.34,
          metalness: map.theme === 'fortress' ? 0.25 : 0.15,
          clearcoat: 0.72,
          clearcoatRoughness: 0.14,
          reflectivity: 0.9,
          transparent: useReflectiveSurface,
          opacity: useReflectiveSurface ? 0.72 : 1.0,
        })
      : new THREE.MeshStandardMaterial({
          map: floorMap,
          normalMap: tex.stoneNormal,
          color: floorColor,
          roughness: floorRoughness,
          metalness: floorMetalness,
        });
  disposables.push(floorMat);

  if (useReflectiveSurface) {
    const refGeo = new THREE.CircleGeometry(map.arenaRadius * 0.96, 48);
    const reflector = new Reflector(refGeo, {
      clipBias: 0.003,
      textureWidth: 512,
      textureHeight: 512,
      color: map.theme === 'fortress' ? 0x93c5fd : 0xd6d3d1,
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.y = 0.002;
    deckGroup.add(reflector);
    disposables.push(refGeo, reflector);
  }

  // Main arena floor or concentric crumbling rings for Map 10
  if (map.hasCrumblingArena) {
    // Inner core (0..13) + Middle ring (13..18.5) + Outer ring (18.5..24)
    const coreGeo = new THREE.CylinderGeometry(13, 13.4, 1.4, 48);
    const coreMesh = new THREE.Mesh(coreGeo, floorMat);
    coreMesh.position.y = -0.7;
    coreMesh.receiveShadow = true;
    deckGroup.add(coreMesh);
    disposables.push(coreGeo);

    const ring1Geo = new THREE.RingGeometry(13, 18.6, 48);
    ring1Geo.rotateX(-Math.PI / 2);
    const ring1Mesh = new THREE.Mesh(ring1Geo, floorMat);
    ring1Mesh.position.y = 0.01;
    ring1Mesh.receiveShadow = true;
    deckGroup.add(ring1Mesh);
    outerRings.push(ring1Mesh);
    disposables.push(ring1Geo);

    const ring2Geo = new THREE.RingGeometry(18.6, 24.2, 48);
    ring2Geo.rotateX(-Math.PI / 2);
    const ring2Mesh = new THREE.Mesh(ring2Geo, floorMat);
    ring2Mesh.position.y = 0.005;
    ring2Mesh.receiveShadow = true;
    deckGroup.add(ring2Mesh);
    outerRings.push(ring2Mesh);
    disposables.push(ring2Geo);
  } else if (map.theme === 'battleship') {
    // Ship hull platform
    const hullGeo = new THREE.BoxGeometry(map.arenaRadius * 1.45, 2.2, map.arenaRadius * 2.1);
    const hull = new THREE.Mesh(hullGeo, floorMat);
    hull.position.y = -1.1;
    hull.receiveShadow = true;
    deckGroup.add(hull);
    disposables.push(hullGeo);

    // Bow wedge
    const bowGeo = new THREE.ConeGeometry(map.arenaRadius * 0.72, 9, 4);
    bowGeo.rotateY(Math.PI / 4);
    bowGeo.rotateX(-Math.PI / 2);
    const bow = new THREE.Mesh(bowGeo, floorMat);
    bow.position.set(0, -0.5, -map.arenaRadius * 1.15);
    deckGroup.add(bow);
    disposables.push(bowGeo);

    // 3 Masts with elevated sniper platforms
    const mastMat = new THREE.MeshStandardMaterial({ map: tex.woodMap, roughness: 0.75 });
    disposables.push(mastMat);
    const mastZ = [-10, 0, 10];
    mastZ.forEach((mz, idx) => {
      const mastGeo = new THREE.CylinderGeometry(0.45, 0.55, 13, 10);
      const mast = new THREE.Mesh(mastGeo, mastMat);
      mast.position.set(idx === 1 ? 0 : idx === 0 ? -5.5 : 5.5, 6.5, mz);
      mast.castShadow = true;
      deckGroup.add(mast);
      disposables.push(mastGeo);

      const nestGeo = new THREE.CylinderGeometry(2.1, 1.8, 0.4, 12);
      const nest = new THREE.Mesh(nestGeo, mastMat);
      nest.position.set(mast.position.x, 4.2, mz);
      deckGroup.add(nest);
      disposables.push(nestGeo);
      elevatedSpots.push({ x: mast.position.x, y: 4.4, z: mz });
      pillars.push({ x: mast.position.x, z: mz, radius: 0.7, mesh: mast });
    });

    // Stormy Ocean plane underneath
    const seaGeo = new THREE.PlaneGeometry(240, 240);
    seaGeo.rotateX(-Math.PI / 2);
    const seaMat = new THREE.MeshStandardMaterial({
      color: 0x0c2438,
      roughness: 0.25,
      metalness: 0.65,
    });
    const sea = new THREE.Mesh(seaGeo, seaMat);
    sea.position.y = -3.2;
    root.add(sea);
    disposables.push(seaGeo, seaMat);
  } else {
    // Circular stone/ice/obsidian arena platform
    const arenaGeo = new THREE.CylinderGeometry(map.arenaRadius, map.arenaRadius + 1.2, 2.0, 48);
    const arena = new THREE.Mesh(arenaGeo, floorMat);
    arena.position.y = -1.0;
    arena.receiveShadow = true;
    deckGroup.add(arena);
    disposables.push(arenaGeo);

    // Extended surrounding terrain for natural outdoor horizon (no floating void box!)
    if (map.theme === 'courtyard' || map.theme === 'village' || map.theme === 'forest' || map.theme === 'fortress') {
      const outerGeo = new THREE.PlaneGeometry(220, 220);
      outerGeo.rotateX(-Math.PI / 2);
      const outerMat = new THREE.MeshStandardMaterial({
        color:
          map.theme === 'fortress'
            ? 0x94a3b8
            : map.theme === 'forest'
              ? 0x162417
              : map.theme === 'village'
                ? 0x2b221e
                : 0x4b533b,
        roughness: 0.92,
      });
      const outerTerrain = new THREE.Mesh(outerGeo, outerMat);
      outerTerrain.position.y = -0.35;
      outerTerrain.receiveShadow = true;
      root.add(outerTerrain);
      disposables.push(outerGeo, outerMat);
    }
  }

  // Stage A Volumetric-style God Rays (sunbeams) for outdoor/sky maps & low ground mist
  if (map.theme === 'courtyard' || map.theme === 'village' || map.theme === 'forest' || map.theme === 'sky') {
    const rayGeo = new THREE.ConeGeometry(4.8, 22, 16, 1, true);
    const rayMat = new THREE.MeshBasicMaterial({
      color: map.sunColor,
      transparent: true,
      opacity: map.theme === 'forest' ? 0.045 : 0.055,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    disposables.push(rayGeo, rayMat);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const ray = new THREE.Mesh(rayGeo, rayMat);
      ray.position.set(Math.cos(a) * (map.arenaRadius * 0.45), 9.5, Math.sin(a) * (map.arenaRadius * 0.45));
      ray.rotation.z = -0.32;
      ray.rotation.x = 0.22;
      root.add(ray);
    }
  }

  if (map.theme === 'forest' || map.theme === 'catacombs' || map.theme === 'fortress' || map.theme === 'throne') {
    const mistGeo = new THREE.CircleGeometry(map.arenaRadius * 1.15, 36);
    mistGeo.rotateX(-Math.PI / 2);
    const mistMat = new THREE.MeshBasicMaterial({
      color: map.fogColor,
      transparent: true,
      opacity: map.theme === 'catacombs' ? 0.16 : 0.11,
      depthWrite: false,
    });
    const mist = new THREE.Mesh(mistGeo, mistMat);
    mist.position.y = 0.18;
    root.add(mist);
    disposables.push(mistGeo, mistMat);
  }

  // Lava Sea under Map 5 & Map 10
  if (map.hasLavaFloor || map.theme === 'throne' || map.theme === 'citadel') {
    const lavaGeo = new THREE.PlaneGeometry(180, 180);
    lavaGeo.rotateX(-Math.PI / 2);
    const lavaMat = new THREE.MeshStandardMaterial({
      map: tex.lavaMap,
      emissive: 0xea580c,
      emissiveMap: tex.lavaMap,
      emissiveIntensity: 1.5,
      roughness: 0.35,
    });
    const lavaSea = new THREE.Mesh(lavaGeo, lavaMat);
    lavaSea.position.y = map.hasLavaFloor ? -0.45 : -2.2;
    root.add(lavaSea);
    disposables.push(lavaGeo, lavaMat);

    // On Map 5, add glowing lava hazard pools on the arena edges/channels!
    if (map.hasLavaFloor) {
      const poolSpots = [
        [8, 8],
        [-8, -8],
        [9, -7],
        [-9, 7],
      ];
      const poolGeo = new THREE.CylinderGeometry(3.2, 3.2, 0.08, 24);
      disposables.push(poolGeo);
      for (const [px, pz] of poolSpots) {
        const pool = new THREE.Mesh(poolGeo, lavaMat);
        pool.position.set(px, 0.03, pz);
        deckGroup.add(pool);
        hazards.push({
          kind: 'lava',
          x: px,
          z: pz,
          radius: 3.1,
          timer: 0,
          duration: 999,
          active: true,
          mesh: pool,
        });
      }
    }
  }

  // Natural / Architectural Perimeters
  const wallMat = new THREE.MeshStandardMaterial({
    map: map.theme === 'citadel' || map.theme === 'throne' || map.theme === 'catacombs' ? tex.darkStoneMap : tex.stoneMap,
    normalMap: tex.stoneNormal,
    roughness: 0.72,
    metalness: 0.18,
  });
  disposables.push(wallMat);

  if (map.hasWalls) {
    // Instanced battlements / rock outcrops around perimeter
    const count = 28;
    const blockGeo = new THREE.BoxGeometry(3.2, 3.2, 1.6);
    const inst = new THREE.InstancedMesh(blockGeo, wallMat, count);
    inst.castShadow = true;
    inst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const r = map.arenaRadius + 0.6;
      dummy.position.set(Math.cos(a) * r, 1.3 + (i % 2) * 0.4, Math.sin(a) * r);
      dummy.rotation.set(0, -a + Math.PI / 2, 0);
      dummy.scale.set(1, 0.85 + (i % 3) * 0.25, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.computeBoundingSphere();
    root.add(inst);
    disposables.push(blockGeo);
  }

  // Realistic Tactical Cover: Sandbag Barricades & Steel Drums on Courtyard/Village/Fortress
  if (map.theme === 'courtyard' || map.theme === 'village' || map.theme === 'fortress') {
    const sandbagMat = new THREE.MeshStandardMaterial({
      map: tex.fabricMap,
      normalMap: tex.fabricNormal,
      color: 0x786b54,
      roughness: 0.9,
      metalness: 0.05,
    });
    const drumMat = new THREE.MeshStandardMaterial({
      map: tex.gunmetalMap,
      normalMap: tex.metalNormal,
      color: 0x991b1b,
      roughness: 0.45,
      metalness: 0.65,
    });
    disposables.push(sandbagMat, drumMat);

    const coverAngles = [0.6, 2.2, 3.8, 5.4];
    coverAngles.forEach((a, idx) => {
      const dist = map.arenaRadius * 0.46;
      const cx = Math.cos(a) * dist;
      const cz = Math.sin(a) * dist;
      const cov = new THREE.Group();
      for (let row = 0; row < 2; row++) {
        for (let b = -1; b <= 1; b++) {
          const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.42, 4, 8), sandbagMat);
          bag.rotation.z = Math.PI / 2;
          bag.position.set(b * 0.56 + (row % 2) * 0.12, 0.18 + row * 0.28, 0);
          bag.castShadow = true;
          bag.receiveShadow = true;
          cov.add(bag);
        }
      }
      if (idx % 2 === 0) {
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.96, 14), drumMat);
        drum.position.set(1.25, 0.48, -0.15);
        drum.castShadow = true;
        drum.receiveShadow = true;
        cov.add(drum);
      }
      cov.position.set(cx, 0, cz);
      cov.lookAt(0, 0, 0);
      deckGroup.add(cov);
      pillars.push({ x: cx, z: cz, radius: 1.05, mesh: cov });
    });
  }

  // Theme-specific props (Instanced trees, cottages, burning pillars, catacomb arches)
  if (map.theme === 'forest') {
    const treeCount = 48;
    const trunkGeo = new THREE.CylinderGeometry(0.32, 0.48, 4.5, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x2c1d13, roughness: 0.92 });
    const canopyGeo = new THREE.ConeGeometry(2.1, 6.2, 7);
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x122618, roughness: 0.88 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCount);
    trunks.castShadow = true;
    canopies.castShadow = true;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < treeCount; i++) {
      const a = (i / treeCount) * Math.PI * 2 + (i % 3) * 0.08;
      const dist = map.arenaRadius + 2.5 + (i % 5) * 3.8;
      const s = 0.85 + (i % 4) * 0.16;
      dummy.position.set(Math.cos(a) * dist, 2.1 * s, Math.sin(a) * dist);
      dummy.scale.set(s, s, s);
      dummy.rotation.y = i * 1.1;
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.y = 5.4 * s;
      dummy.updateMatrix();
      canopies.setMatrixAt(i, dummy.matrix);
    }
    trunks.computeBoundingSphere();
    canopies.computeBoundingSphere();
    root.add(trunks, canopies);
    disposables.push(trunkGeo, trunkMat, canopyGeo, canopyMat);

    // Warm lanterns inside forest perimeter
    const lanternMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.2,
    });
    disposables.push(lanternMat);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const lx = Math.cos(a) * (map.arenaRadius - 3.5);
      const lz = Math.sin(a) * (map.arenaRadius - 3.5);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 2.8, 6), wallMat);
      post.position.set(lx, 1.4, lz);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), lanternMat);
      orb.position.set(lx, 2.9, lz);
      const pt = new THREE.PointLight(0xf59e0b, 4.5, 15, 1.6);
      pt.position.set(lx, 3.0, lz);
      root.add(post, orb, pt);
      pillars.push({ x: lx, z: lz, radius: 0.4, mesh: post });
    }
  }

  if (map.theme === 'village') {
    // Burned houses around perimeter
    const woodDarkMat = new THREE.MeshStandardMaterial({ color: 0x261a14, roughness: 0.9 });
    const emberMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 2.0,
    });
    disposables.push(woodDarkMat, emberMat);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const hx = Math.cos(a) * (map.arenaRadius + 4.5);
      const hz = Math.sin(a) * (map.arenaRadius + 4.5);
      const house = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(5.5, 3.6, 4.5), woodDarkMat);
      body.position.y = 1.8;
      body.castShadow = true;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.2, 2.4, 4), woodDarkMat);
      roof.position.y = 4.8;
      roof.rotation.y = Math.PI / 4;
      const fireCore = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 8), emberMat);
      fireCore.position.y = 2.0;
      house.add(body, roof, fireCore);
      house.position.set(hx, 0, hz);
      house.lookAt(0, 0, 0);
      root.add(house);
    }
  }

  if (map.theme === 'throne' || map.theme === 'citadel' || map.theme === 'catacombs' || map.theme === 'sky') {
    // Arena Pillars (provide tactical cover & visual depth)
    const pCount = map.theme === 'catacombs' ? 8 : 6;
    const pDist = map.arenaRadius * 0.56;
    const pGeo = new THREE.CylinderGeometry(0.75, 0.95, 6.2, 10);
    const capGeo = new THREE.BoxGeometry(2.1, 0.55, 2.1);
    const fireMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: map.theme === 'catacombs' ? 0x84cc16 : map.theme === 'sky' ? 0x38bdf8 : 0xf97316,
      emissiveIntensity: 2.4,
    });
    disposables.push(pGeo, capGeo, fireMat);

    for (let i = 0; i < pCount; i++) {
      const a = (i / pCount) * Math.PI * 2 + 0.25;
      const px = Math.cos(a) * pDist;
      const pz = Math.sin(a) * pDist;
      const pGroup = new THREE.Group();
      const shaft = new THREE.Mesh(pGeo, wallMat);
      shaft.position.y = 3.1;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      const cap = new THREE.Mesh(capGeo, wallMat);
      cap.position.y = 6.2;
      const brazier = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 8), fireMat);
      brazier.position.y = 6.75;
      pGroup.add(shaft, cap, brazier);
      pGroup.position.set(px, 0, pz);
      deckGroup.add(pGroup);
      pillars.push({ x: px, z: pz, radius: 1.0, mesh: pGroup });
    }
  }

  // Destructible Crates & Barrels (Maps 2, 3)
  if (map.hasDestructibles) {
    const crateGeo = new THREE.BoxGeometry(1.15, 1.15, 1.15);
    const barrelGeo = new THREE.CylinderGeometry(0.48, 0.52, 1.25, 10);
    const crateMat = new THREE.MeshStandardMaterial({ map: tex.woodMap, roughness: 0.78 });
    const bandMat = new THREE.MeshStandardMaterial({ color: 0x3f3f46, metalness: 0.8, roughness: 0.35 });
    disposables.push(crateGeo, barrelGeo, crateMat, bandMat);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.15;
      const r = 7 + (i % 3) * 3.8;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const g = new THREE.Group();
      if (i % 2 === 0) {
        const m = new THREE.Mesh(crateGeo, crateMat);
        m.position.y = 0.58;
        m.castShadow = true;
        g.add(m);
      } else {
        const m = new THREE.Mesh(barrelGeo, crateMat);
        m.position.y = 0.62;
        m.castShadow = true;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.51, 0.04, 6, 12), bandMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.65;
        g.add(m, ring);
      }
      g.position.set(x, 0, z);
      deckGroup.add(g);
      destructibles.push({
        id: i + 1,
        mesh: g,
        x,
        z,
        radius: 0.85,
        hp: 25,
        destroyed: false,
      });
    }
  }

  // Map 7 Catacomb Hazards: Poison clouds, Spike traps, Swinging blades
  if (map.hasPoisonGas) {
    const gasGeo = new THREE.CylinderGeometry(3.4, 3.4, 1.6, 18);
    const gasMat = new THREE.MeshBasicMaterial({
      color: 0x65a30d,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    disposables.push(gasGeo, gasMat);
    const spots = [
      [6.5, 0],
      [-6.5, 0],
      [0, 7.5],
      [0, -7.5],
    ];
    spots.forEach(([gx, gz]) => {
      const m = new THREE.Mesh(gasGeo, gasMat);
      m.position.set(gx, 0.8, gz);
      deckGroup.add(m);
      hazards.push({
        kind: 'poison',
        x: gx,
        z: gz,
        radius: 3.4,
        timer: 0,
        duration: 999,
        active: true,
        mesh: m,
      });
    });
  }

  if (map.hasSpikeTraps) {
    const plateGeo = new THREE.BoxGeometry(2.6, 0.08, 2.6);
    const plateMat = new THREE.MeshStandardMaterial({ color: 0x44403c, metalness: 0.6, roughness: 0.4 });
    const spikeGeo = new THREE.ConeGeometry(0.14, 1.1, 5);
    const spikeMat = new THREE.MeshStandardMaterial({ color: 0xd4d4d8, metalness: 0.9, roughness: 0.2 });
    disposables.push(plateGeo, plateMat, spikeGeo, spikeMat);

    const spikeSpots = [
      [4.5, 4.5],
      [-4.5, 4.5],
      [4.5, -4.5],
      [-4.5, -4.5],
    ];
    spikeSpots.forEach(([sx, sz], idx) => {
      const grp = new THREE.Group();
      const plate = new THREE.Mesh(plateGeo, plateMat);
      plate.position.y = 0.04;
      grp.add(plate);
      for (let ox = -0.7; ox <= 0.71; ox += 0.7) {
        for (let oz = -0.7; oz <= 0.71; oz += 0.7) {
          const sp = new THREE.Mesh(spikeGeo, spikeMat);
          sp.position.set(ox, -0.5, oz);
          grp.add(sp);
        }
      }
      grp.position.set(sx, 0, sz);
      deckGroup.add(grp);
      hazards.push({
        kind: 'spike',
        x: sx,
        z: sz,
        radius: 1.5,
        timer: idx * 1.1,
        duration: 4.0,
        active: false,
        mesh: grp,
      });
    });
  }

  if (map.hasSwingingBlades) {
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0xe4e4e7, metalness: 0.95, roughness: 0.15 });
    const barGeo = new THREE.CylinderGeometry(0.08, 0.08, 6.5, 8);
    const axeGeo = new THREE.BoxGeometry(2.2, 1.2, 0.14);
    disposables.push(bladeMat, barGeo, axeGeo);

    [
      [0, 4.2],
      [0, -4.2],
    ].forEach(([bx, bz], idx) => {
      const pivot = new THREE.Group();
      pivot.position.set(bx, 6.8, bz);
      const rod = new THREE.Mesh(barGeo, bladeMat);
      rod.position.y = -3.2;
      const axe = new THREE.Mesh(axeGeo, bladeMat);
      axe.position.y = -5.6;
      pivot.add(rod, axe);
      deckGroup.add(pivot);
      hazards.push({
        kind: 'blade',
        x: bx,
        z: bz,
        radius: 1.6,
        timer: idx * Math.PI,
        duration: 999,
        active: true,
        mesh: pivot,
      });
    });
  }

  // Pickups (Health & Energy)
  if (map.pickupFrequency !== 'kill_only') {
    const count = map.pickupFrequency === 'high' ? 5 : map.pickupFrequency === 'medium' ? 3 : 2;
    const orbGeo = new THREE.OctahedronGeometry(0.38, 0);
    const ringGeo = new THREE.RingGeometry(0.45, 0.62, 16);
    ringGeo.rotateX(-Math.PI / 2);
    disposables.push(orbGeo, ringGeo);

    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.5;
      const r = map.arenaRadius * 0.62;
      const px = Math.cos(a) * r;
      const pz = Math.sin(a) * r;
      const kind: 'health' | 'energy' = i === count - 1 && count > 2 ? 'energy' : 'health';
      const col = kind === 'health' ? 0x22c55e : 0x38bdf8;
      const mat = new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 1.5,
        roughness: 0.2,
      });
      const rMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
      disposables.push(mat, rMat);

      const g = new THREE.Group();
      const orb = new THREE.Mesh(orbGeo, mat);
      orb.position.y = 0.85;
      const ring = new THREE.Mesh(ringGeo, rMat);
      ring.position.y = 0.04;
      g.add(orb, ring);
      g.position.set(px, 0, pz);
      deckGroup.add(g);
      pickups.push({
        id: i + 1,
        kind,
        mesh: g,
        x: px,
        z: pz,
        active: true,
        respawnTimer: 0,
      });
    }
  }

  // Stage A: Volumetric-Style Sun God Rays & Low Ground Fog Layers
  if (
    map.theme === 'courtyard' ||
    map.theme === 'forest' ||
    map.theme === 'sky' ||
    map.theme === 'citadel'
  ) {
    const rayGeo = new THREE.ConeGeometry(4.2, 24, 16, 1, true);
    const rayMat = new THREE.MeshBasicMaterial({
      color: map.sunColor,
      transparent: true,
      opacity: map.theme === 'forest' ? 0.055 : 0.042,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    disposables.push(rayGeo, rayMat);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const r = map.arenaRadius * 0.45;
      const ray = new THREE.Mesh(rayGeo, rayMat);
      ray.position.set(Math.cos(a) * r, 9.5, Math.sin(a) * r);
      ray.rotation.z = -0.34;
      ray.rotation.x = 0.22;
      root.add(ray);
    }
  }

  if (map.theme === 'forest' || map.theme === 'catacombs' || map.theme === 'courtyard') {
    const fogGeo = new THREE.RingGeometry(2.5, map.arenaRadius * 0.92, 32);
    fogGeo.rotateX(-Math.PI / 2);
    const fogMat = new THREE.MeshBasicMaterial({
      color: map.fogColor,
      transparent: true,
      opacity: map.theme === 'catacombs' ? 0.24 : 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    disposables.push(fogGeo, fogMat);
    const groundFog = new THREE.Mesh(fogGeo, fogMat);
    groundFog.position.y = 0.16;
    deckGroup.add(groundFog);
  }

  return {
    root,
    deckGroup,
    arenaRadius: map.arenaRadius,
    currentSafeRadius: map.arenaRadius,
    destructibles,
    pickups,
    hazards,
    pillars,
    elevatedSpots,
    outerRings,
    windVector: new THREE.Vector2(0, 0),
    windTimer: 4,
    deckTiltX: 0,
    deckTiltZ: 0,
    crumbleStage: 0,
    dispose: () => {
      scene.remove(root);
      disposables.forEach((d) => d.dispose());
    },
  };
}
