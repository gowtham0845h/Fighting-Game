import * as THREE from 'three';
import type { BuiltMap } from '../maps/MapBuilder';
import type { BoxCollider, OpenWorldData } from '../maps/OpenWorldBuilder';
import type { DamageType } from '../types';

export interface BloodSurfaceContext {
  openWorld: OpenWorldData | null;
  builtMap: BuiltMap | null;
  hasArenaWalls: boolean;
  getTerrainHeight: (x: number, z: number) => number;
}

export interface BloodImpactParams {
  impactX: number;
  impactY: number;
  impactZ: number;
  dirX: number;
  dirY: number;
  dirZ: number;
  damage: number;
  isHeavy?: boolean;
  isKill?: boolean;
  damageType?: DamageType;
  ctx: BloodSurfaceContext;
}

interface WallHit {
  dist: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  maxSize: number;
}

interface DecalSlot {
  active: boolean;
  life: number;
  maxLife: number;
  baseAlpha: number;
}

const MAX_BLOOD_DECALS = 128;

// Pre-allocated math helpers (zero GC in combat/render loop)
const _pos = new THREE.Vector3();
const _norm = new THREE.Vector3();
const _tangent = new THREE.Vector3();
const _bitangent = new THREE.Vector3();
const _spray = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _basisMat = new THREE.Matrix4();
const _color = new THREE.Color();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _fallbackAxis = new THREE.Vector3(1, 0, 0);

const TILE_UVS: ReadonlyArray<[number, number, number, number]> = [
  [0.0, 0.5, 0.5, 0.5], // 0: Directional spray
  [0.5, 0.5, 0.5, 0.5], // 1: Organic floor pool
  [0.0, 0.0, 0.5, 0.5], // 2: Heavy impact burst
  [0.5, 0.0, 0.5, 0.5], // 3: Wall drip streak
];

export class BloodDecalSystem {
  private group = new THREE.Group();
  private mesh: THREE.InstancedMesh;
  private geometry: THREE.PlaneGeometry;
  private material: THREE.MeshStandardMaterial;
  private uvAttr: THREE.InstancedBufferAttribute;
  private alphaAttr: THREE.InstancedBufferAttribute;
  private slots: DecalSlot[] = [];
  private writeCursor = 0;

  constructor(scene: THREE.Scene, bloodAtlas: THREE.Texture) {
    this.geometry = new THREE.PlaneGeometry(1, 1);

    const uvArray = new Float32Array(MAX_BLOOD_DECALS * 4);
    const alphaArray = new Float32Array(MAX_BLOOD_DECALS);
    this.uvAttr = new THREE.InstancedBufferAttribute(uvArray, 4);
    this.uvAttr.setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.InstancedBufferAttribute(alphaArray, 1);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);

    this.geometry.setAttribute('aDecalUv', this.uvAttr);
    this.geometry.setAttribute('aDecalAlpha', this.alphaAttr);

    this.material = new THREE.MeshStandardMaterial({
      map: bloodAtlas,
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.04,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    this.material.customProgramCacheKey = () => 'blood_decal_instanced_v1';
    this.material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <uv_pars_vertex>',
          `#include <uv_pars_vertex>
attribute vec4 aDecalUv;
attribute float aDecalAlpha;
varying float vDecalAlpha;`
        )
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
vDecalAlpha = aDecalAlpha;
#ifdef USE_MAP
  vMapUv = aDecalUv.xy + uv * aDecalUv.zw;
#endif`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <uv_pars_fragment>',
          `#include <uv_pars_fragment>
varying float vDecalAlpha;`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
diffuseColor.a *= vDecalAlpha;`
        );
    };

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, MAX_BLOOD_DECALS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;

    for (let i = 0; i < MAX_BLOOD_DECALS; i++) {
      this.slots.push({ active: false, life: 0, maxLife: 18, baseAlpha: 0 });
      _pos.set(0, -200, 0);
      _quat.identity();
      _scale.set(0, 0, 0);
      _mat4.compose(_pos, _quat, _scale);
      this.mesh.setMatrixAt(i, _mat4);
      this.mesh.setColorAt(i, _color.setRGB(1, 1, 1));
      this.uvAttr.setXYZW(i, 0, 0.5, 0.5, 0.5);
      this.alphaAttr.setX(i, 0);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.uvAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;

    this.group.add(this.mesh);
    scene.add(this.group);
  }

  public attachTo(parent: THREE.Object3D) {
    if (this.group.parent !== parent) {
      parent.add(this.group);
    }
  }

  public projectEnemyImpact(params: BloodImpactParams) {
    const {
      impactX,
      impactY,
      impactZ,
      dirX,
      dirY,
      dirZ,
      damage,
      isHeavy = false,
      isKill = false,
      damageType = 'physical',
      ctx,
    } = params;

    // Normalize horizontal spray direction
    let hx = dirX;
    let hz = dirZ;
    let hLen = Math.hypot(hx, hz);
    if (hLen < 0.001) {
      const randA = Math.random() * Math.PI * 2;
      hx = Math.cos(randA);
      hz = Math.sin(randA);
    } else {
      hx /= hLen;
      hz /= hLen;
    }

    const dmgScale = Math.min(1.55, Math.max(0.62, 0.58 + damage / 75));
    const intensity = dmgScale * (isHeavy ? 1.18 : 1.0) * (isKill ? 1.24 : 1.0);
    const maxLife = isKill ? 24.0 : isHeavy ? 20.0 : 16.0;

    // Crimson tint variation (slightly deeper/charred on fire hits, rich arterial crimson otherwise)
    const tintR = damageType === 'fire' ? 0.72 : 0.85 + Math.random() * 0.15;
    const tintG = damageType === 'fire' ? 0.52 : 0.68 + Math.random() * 0.2;
    const tintB = damageType === 'ice' ? 0.88 : 0.68 + Math.random() * 0.16;

    // 1. Project blood splatter onto floor / terrain / elevated walkway
    const floorCount = isKill ? 2 : isHeavy && Math.random() < 0.55 ? 2 : 1;
    for (let i = 0; i < floorCount; i++) {
      const fwdDist = i === 0 ? 0.35 + Math.random() * 0.85 : 1.05 + Math.random() * 1.15;
      const sideJitter = (Math.random() - 0.5) * 0.55;
      const fx = impactX + hx * fwdDist - hz * sideJitter;
      const fz = impactZ + hz * fwdDist + hx * sideJitter;

      const floorSample = this.sampleFloorSurface(fx, fz, impactY, ctx);
      if (!floorSample) continue;

      const tile: 0 | 1 | 2 =
        i === 0 && isKill
          ? 2
          : i === 0 && !isHeavy && Math.random() < 0.45
            ? 1
            : 0;
      const baseSize = (0.72 + Math.random() * 0.55) * intensity * (tile === 1 ? 1.12 : 1.0);
      const sx = tile === 0 ? baseSize * 0.88 : baseSize;
      const sy = tile === 0 ? baseSize * 1.38 : baseSize * (0.92 + Math.random() * 0.18);

      // Rotate slightly around hit vector
      const angJitter = (Math.random() - 0.5) * 0.42;
      const cs = Math.cos(angJitter);
      const sn = Math.sin(angJitter);
      _spray.set(hx * cs - hz * sn, 0, hx * sn + hz * cs).normalize();
      _norm.set(floorSample.nx, floorSample.ny, floorSample.nz);

      this.spawnDecal(
        fx,
        floorSample.y + 0.025 + i * 0.004,
        fz,
        _norm,
        _spray,
        sx,
        sy,
        tile,
        isKill ? 0.92 : 0.84,
        maxLife,
        tintR,
        tintG,
        tintB
      );
    }

    // 2. Project blood splatter onto nearby walls, pillars, barricades, and arena battlements
    const wallRayCount = isKill || isHeavy ? 2 : 1;
    const maxWallDist = isKill ? 6.2 : isHeavy ? 5.2 : 4.2;
    const originY = Math.max(0.45, impactY);

    for (let r = 0; r < wallRayCount; r++) {
      const fanAngle = r === 0 ? (Math.random() - 0.5) * 0.18 : (Math.random() > 0.5 ? 1 : -1) * (0.24 + Math.random() * 0.22);
      const cs = Math.cos(fanAngle);
      const sn = Math.sin(fanAngle);
      let rdx = hx * cs - hz * sn;
      let rdz = hx * sn + hz * cs;
      let rdy = THREE.MathUtils.clamp(dirY * 0.35 + (Math.random() - 0.55) * 0.16, -0.35, 0.28);
      const rLen = Math.hypot(rdx, rdy, rdz) || 1;
      rdx /= rLen;
      rdy /= rLen;
      rdz /= rLen;

      const hit = this.raycastNearestWall(impactX, originY, impactZ, rdx, rdy, rdz, maxWallDist, ctx);
      if (!hit) continue;

      const isVerticalWall = Math.abs(hit.ny) < 0.35;
      const distFactor = Math.max(0.65, 1.15 - hit.dist / (maxWallDist * 1.4));
      const tile: 0 | 2 | 3 = isVerticalWall
        ? Math.random() < 0.68
          ? 3 // Wall drip streak
          : 2
        : 2;

      const rawWidth = (0.72 + Math.random() * 0.48) * intensity * (0.85 + hit.dist * 0.12);
      const clampedW = Math.min(rawWidth, hit.maxSize);
      const clampedH = Math.min(
        tile === 3 ? rawWidth * 1.45 : rawWidth * (0.95 + Math.random() * 0.25),
        hit.maxSize * 1.35
      );

      _norm.set(hit.nx, hit.ny, hit.nz);
      if (isVerticalWall) {
        // Orient local +Y to World Up so gravity drips run cleanly downward
        _spray.set(0, 1, 0);
      } else {
        _spray.set(rdx, 0, rdz);
      }

      this.spawnDecal(
        hit.x + hit.nx * 0.028,
        hit.y + hit.ny * 0.028,
        hit.z + hit.nz * 0.028,
        _norm,
        _spray,
        clampedW,
        clampedH,
        tile,
        THREE.MathUtils.clamp(0.88 * distFactor, 0.45, 0.94),
        maxLife + 4,
        tintR,
        tintG,
        tintB
      );
    }
  }

  private sampleFloorSurface(
    x: number,
    z: number,
    refY: number,
    ctx: BloodSurfaceContext
  ): { y: number; nx: number; ny: number; nz: number } | null {
    if (ctx.openWorld) {
      const surfaceY = ctx.openWorld.getSurfaceHeightAt(x, z, refY + 0.6);
      if (surfaceY < 0.06) return null; // Skip ocean water
      const terrainY = ctx.getTerrainHeight(x, z);
      if (Math.abs(surfaceY - terrainY) < 0.14) {
        // Finite-difference terrain normal so decals hug hills and slopes cleanly
        const eps = 0.45;
        const hL = ctx.getTerrainHeight(x - eps, z);
        const hR = ctx.getTerrainHeight(x + eps, z);
        const hD = ctx.getTerrainHeight(x, z - eps);
        const hU = ctx.getTerrainHeight(x, z + eps);
        const nx = hL - hR;
        const ny = 2 * eps;
        const nz = hD - hU;
        const len = Math.hypot(nx, ny, nz) || 1;
        return { y: surfaceY, nx: nx / len, ny: ny / len, nz: nz / len };
      }
      return { y: surfaceY, nx: 0, ny: 1, nz: 0 };
    }

    if (ctx.builtMap) {
      const safeR = Math.max(2, ctx.builtMap.currentSafeRadius - 0.35);
      if (Math.hypot(x, z) > safeR) return null;
      return { y: 0, nx: 0, ny: 1, nz: 0 };
    }

    return null;
  }

  private raycastNearestWall(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    ctx: BloodSurfaceContext
  ): WallHit | null {
    let best: WallHit | null = null;

    if (ctx.openWorld) {
      const colliders = ctx.openWorld.colliders;
      for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        if (c.isRamp) continue;
        const hit = this.intersectBoxCollider(c, ox, oy, oz, dx, dy, dz, best ? best.dist : maxDist);
        if (hit) best = hit;
      }
      return best;
    }

    if (ctx.builtMap) {
      // 1. Arena pillars & tactical cover
      const pillars = ctx.builtMap.pillars;
      for (let i = 0; i < pillars.length; i++) {
        const p = pillars[i];
        const hit = this.intersectCylinder(
          p.x,
          p.z,
          p.radius + 0.04,
          0.1,
          3.8,
          ox,
          oy,
          oz,
          dx,
          dy,
          dz,
          best ? best.dist : maxDist
        );
        if (hit) best = hit;
      }

      // 2. Intact destructible crates & barrels
      const destructibles = ctx.builtMap.destructibles;
      for (let i = 0; i < destructibles.length; i++) {
        const d = destructibles[i];
        if (d.destroyed) continue;
        const hit = this.intersectCylinder(
          d.x,
          d.z,
          d.radius + 0.04,
          0.08,
          1.22,
          ox,
          oy,
          oz,
          dx,
          dy,
          dz,
          best ? best.dist : maxDist
        );
        if (hit) best = hit;
      }

      // 3. Arena perimeter battlements (28 instanced stone blocks around perimeter)
      if (ctx.hasArenaWalls) {
        const wallR = ctx.builtMap.arenaRadius - 0.18;
        const limit = best ? best.dist : maxDist;
        const a = dx * dx + dz * dz;
        if (a > 1e-6) {
          const b = 2 * (ox * dx + oz * dz);
          const c = ox * ox + oz * oz - wallR * wallR;
          const disc = b * b - 4 * a * c;
          if (disc >= 0) {
            const t = (-b + Math.sqrt(disc)) / (2 * a);
            if (t > 0.08 && t < limit) {
              const hx = ox + dx * t;
              const hy = oy + dy * t;
              const hz = oz + dz * t;
              if (hy >= 0.18 && hy <= 2.65) {
                const hitAng = Math.atan2(hz, hx);
                const step = (Math.PI * 2) / 28;
                const nearestIdx = Math.round(hitAng / step);
                const angDiff = Math.abs(hitAng - nearestIdx * step);
                const chordOffset = angDiff * (ctx.builtMap.arenaRadius + 0.6);
                if (chordOffset <= 1.35) {
                  const len = Math.hypot(hx, hz) || 1;
                  best = {
                    dist: t,
                    x: hx,
                    y: hy,
                    z: hz,
                    nx: -hx / len,
                    ny: 0,
                    nz: -hz / len,
                    maxSize: 1.5,
                  };
                }
              }
            }
          }
        }
      }
    }

    return best;
  }

  private intersectBoxCollider(
    c: BoxCollider,
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number
  ): WallHit | null {
    let tmin = 0.05;
    let tmax = maxDist;
    let hitNx = 0;
    let hitNy = 0;
    let hitNz = 0;

    // X slab
    if (Math.abs(dx) < 1e-6) {
      if (ox < c.minX || ox > c.maxX) return null;
    } else {
      const inv = 1 / dx;
      let t1 = (c.minX - ox) * inv;
      let t2 = (c.maxX - ox) * inv;
      let nx = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        nx = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        hitNx = nx;
        hitNy = 0;
        hitNz = 0;
      }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }

    // Y slab
    if (Math.abs(dy) < 1e-6) {
      if (oy < c.minY || oy > c.maxY) return null;
    } else {
      const inv = 1 / dy;
      let t1 = (c.minY - oy) * inv;
      let t2 = (c.maxY - oy) * inv;
      let ny = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        ny = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        hitNx = 0;
        hitNy = ny;
        hitNz = 0;
      }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }

    // Z slab
    if (Math.abs(dz) < 1e-6) {
      if (oz < c.minZ || oz > c.maxZ) return null;
    } else {
      const inv = 1 / dz;
      let t1 = (c.minZ - oz) * inv;
      let t2 = (c.maxZ - oz) * inv;
      let nz = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        nz = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        hitNx = 0;
        hitNy = 0;
        hitNz = nz;
      }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }

    if (hitNx === 0 && hitNy === 0 && hitNz === 0) return null;
    if (tmin <= 0.05 || tmin >= maxDist) return null;

    const hx = ox + dx * tmin;
    const hy = oy + dy * tmin;
    const hz = oz + dz * tmin;

    // Keep decal sized inside the hit wall/box face edges
    const spanX = c.maxX - c.minX;
    const spanY = c.maxY - c.minY;
    const spanZ = c.maxZ - c.minZ;
    let maxSize = 1.6;
    if (hitNx !== 0) {
      const marginZ = Math.min(hz - c.minZ, c.maxZ - hz);
      const marginY = Math.min(hy - c.minY, c.maxY - hy);
      maxSize = Math.max(0.45, Math.min(spanZ, spanY, marginZ * 2 + 0.15, marginY * 2 + 0.15));
    } else if (hitNz !== 0) {
      const marginX = Math.min(hx - c.minX, c.maxX - hx);
      const marginY = Math.min(hy - c.minY, c.maxY - hy);
      maxSize = Math.max(0.45, Math.min(spanX, spanY, marginX * 2 + 0.15, marginY * 2 + 0.15));
    } else {
      maxSize = Math.max(0.45, Math.min(spanX, spanZ));
    }

    return { dist: tmin, x: hx, y: hy, z: hz, nx: hitNx, ny: hitNy, nz: hitNz, maxSize };
  }

  private intersectCylinder(
    cx: number,
    cz: number,
    radius: number,
    minY: number,
    maxY: number,
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number
  ): WallHit | null {
    const rx = ox - cx;
    const rz = oz - cz;
    const a = dx * dx + dz * dz;
    if (a < 1e-6) return null;
    const b = 2 * (rx * dx + rz * dz);
    const c = rx * rx + rz * rz - radius * radius;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    if (t <= 0.05 || t >= maxDist) return null;
    const hx = ox + dx * t;
    const hy = oy + dy * t;
    const hz = oz + dz * t;
    if (hy < minY || hy > maxY) return null;
    const nx = (hx - cx) / radius;
    const nz = (hz - cz) / radius;
    return {
      dist: t,
      x: hx,
      y: hy,
      z: hz,
      nx,
      ny: 0,
      nz,
      maxSize: Math.min(1.35, radius * 1.35),
    };
  }

  private spawnDecal(
    x: number,
    y: number,
    z: number,
    normal: THREE.Vector3,
    sprayDir: THREE.Vector3,
    scaleX: number,
    scaleY: number,
    tile: 0 | 1 | 2 | 3,
    alpha: number,
    maxLife: number,
    r: number,
    g: number,
    b: number
  ) {
    // Pick first inactive slot, or recycle oldest ring-buffer slot
    let idx = -1;
    for (let i = 0; i < MAX_BLOOD_DECALS; i++) {
      const probe = (this.writeCursor + i) % MAX_BLOOD_DECALS;
      if (!this.slots[probe].active) {
        idx = probe;
        break;
      }
    }
    if (idx === -1) {
      idx = this.writeCursor;
    }
    this.writeCursor = (idx + 1) % MAX_BLOOD_DECALS;

    const slot = this.slots[idx];
    slot.active = true;
    slot.life = 0;
    slot.maxLife = maxLife;
    slot.baseAlpha = alpha;

    // Build orthonormal tangent basis: bitangent (+Y of quad) aligns with projected sprayDir
    _norm.copy(normal).normalize();
    _bitangent.copy(sprayDir).addScaledVector(_norm, -sprayDir.dot(_norm));
    if (_bitangent.lengthSq() < 1e-4) {
      const ref = Math.abs(_norm.y) < 0.9 ? _worldUp : _fallbackAxis;
      _bitangent.copy(ref).addScaledVector(_norm, -ref.dot(_norm));
    }
    _bitangent.normalize();
    _tangent.crossVectors(_bitangent, _norm).normalize();

    _basisMat.makeBasis(_tangent, _bitangent, _norm);
    _quat.setFromRotationMatrix(_basisMat);
    _pos.set(x, y, z);
    _scale.set(scaleX, scaleY, 1);
    _mat4.compose(_pos, _quat, _scale);

    this.mesh.setMatrixAt(idx, _mat4);
    this.mesh.setColorAt(idx, _color.setRGB(r, g, b));

    const uv = TILE_UVS[tile];
    this.uvAttr.setXYZW(idx, uv[0], uv[1], uv[2], uv[3]);
    this.alphaAttr.setX(idx, alpha);

    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.uvAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
  }

  public update(dt: number) {
    let alphaDirty = false;
    let matrixDirty = false;

    for (let i = 0; i < MAX_BLOOD_DECALS; i++) {
      const slot = this.slots[i];
      if (!slot.active) continue;

      slot.life += dt;
      if (slot.life >= slot.maxLife) {
        slot.active = false;
        this.alphaAttr.setX(i, 0);
        _pos.set(0, -200, 0);
        _quat.identity();
        _scale.set(0, 0, 0);
        _mat4.compose(_pos, _quat, _scale);
        this.mesh.setMatrixAt(i, _mat4);
        alphaDirty = true;
        matrixDirty = true;
        continue;
      }

      const progress = slot.life / slot.maxLife;
      if (progress > 0.65) {
        const fade = 1 - (progress - 0.65) / 0.35;
        this.alphaAttr.setX(i, slot.baseAlpha * Math.max(0, fade));
        alphaDirty = true;
      }
    }

    if (alphaDirty) this.alphaAttr.needsUpdate = true;
    if (matrixDirty) this.mesh.instanceMatrix.needsUpdate = true;
  }

  public clear() {
    for (let i = 0; i < MAX_BLOOD_DECALS; i++) {
      this.slots[i].active = false;
      this.slots[i].life = 0;
      this.alphaAttr.setX(i, 0);
      _pos.set(0, -200, 0);
      _quat.identity();
      _scale.set(0, 0, 0);
      _mat4.compose(_pos, _quat, _scale);
      this.mesh.setMatrixAt(i, _mat4);
    }
    this.writeCursor = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
  }

  public dispose() {
    this.group.parent?.remove(this.group);
    this.geometry.dispose();
    this.material.dispose();
  }
}
