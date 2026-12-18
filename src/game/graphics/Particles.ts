import * as THREE from 'three';
import type { DamageType } from '../types';

interface ParticleItem {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  gravity: number;
  r: number;
  g: number;
  b: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  active: boolean;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
}

interface ImpactDecal {
  mesh: THREE.Mesh;
  active: boolean;
  life: number;
  maxLife: number;
}

interface LightningArc {
  line: THREE.Line;
  active: boolean;
  life: number;
  maxLife: number;
}

interface DebrisChunk {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  life: number;
  maxLife: number;
  size: number;
  r: number;
  g: number;
  b: number;
}

const MAX_PARTICLES = 600;
const MAX_RINGS = 24;
const MAX_DECALS = 32;
const MAX_ARCS = 18;
const MAX_DEBRIS = 140;

export class ParticleSystem {
  private pool: ParticleItem[] = [];
  private debrisPool: DebrisChunk[] = [];
  private instanced: THREE.InstancedMesh;
  private debrisInstanced: THREE.InstancedMesh;
  private rings: ShockwaveRing[] = [];
  private decals: ImpactDecal[] = [];
  private arcs: LightningArc[] = [];
  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();
  private group = new THREE.Group();

  constructor(scene: THREE.Scene, decalAtlas?: THREE.Texture) {
    const geo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.instanced = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.instanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.instanced.frustumCulled = false;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        size: 1,
        gravity: 0,
        r: 1,
        g: 1,
        b: 1,
      });
      this.dummy.position.set(0, -100, 0);
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.instanced.setMatrixAt(i, this.dummy.matrix);
      this.instanced.setColorAt(i, this.tmpColor.setRGB(1, 1, 1));
    }
    this.group.add(this.instanced);

    const ringGeo = new THREE.RingGeometry(0.65, 1.0, 28);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_RINGS; i++) {
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, ringMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({
        mesh,
        active: false,
        life: 0,
        maxLife: 0.4,
        startScale: 0.5,
        endScale: 3.5,
      });
    }

    // 3D Physics Debris Chunks Pool (Destructible crates/barrels & wall bounces)
    const debrisGeo = new THREE.DodecahedronGeometry(0.12, 0);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.18,
    });
    this.debrisInstanced = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS);
    this.debrisInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.debrisInstanced.frustumCulled = false;
    for (let i = 0; i < MAX_DEBRIS; i++) {
      this.debrisPool.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        life: 0,
        maxLife: 1.5,
        size: 1,
        r: 0.7,
        g: 0.5,
        b: 0.3,
      });
      this.dummy.position.set(0, -100, 0);
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.debrisInstanced.setMatrixAt(i, this.dummy.matrix);
      this.debrisInstanced.setColorAt(i, this.tmpColor.setRGB(0.7, 0.5, 0.3));
    }
    this.group.add(this.debrisInstanced);

    // Persistent Scorch/Crack Impact Decals Pool (sampled from 2x2 decal atlas)
    for (let i = 0; i < MAX_DECALS; i++) {
      const decalGeo = new THREE.PlaneGeometry(2.0, 2.0);
      decalGeo.rotateX(-Math.PI / 2);
      const decalMat = new THREE.MeshBasicMaterial({
        map: decalAtlas ?? null,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const mesh = new THREE.Mesh(decalGeo, decalMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.decals.push({ mesh, active: false, life: 0, maxLife: 6.0 });
    }

    // 3D Electricity Arc Lines Pool
    for (let i = 0; i < MAX_ARCS; i++) {
      const pts = new Float32Array(9 * 3);
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      const lineMat = new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
      });
      const line = new THREE.Line(lineGeo, lineMat);
      line.visible = false;
      line.frustumCulled = false;
      this.group.add(line);
      this.arcs.push({ line, active: false, life: 0, maxLife: 0.22 });
    }

    scene.add(this.group);
  }

  private spawnOne(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    size: number,
    gravity: number,
    colorHex: number
  ) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i];
      if (!p.active) {
        p.active = true;
        p.x = x;
        p.y = y;
        p.z = z;
        p.vx = vx;
        p.vy = vy;
        p.vz = vz;
        p.life = 0;
        p.maxLife = maxLife;
        p.size = size;
        p.gravity = gravity;
        this.tmpColor.setHex(colorHex);
        p.r = this.tmpColor.r;
        p.g = this.tmpColor.g;
        p.b = this.tmpColor.b;
        return;
      }
    }
  }

  public emitHitSparks(x: number, y: number, z: number, colorHex = 0xfbbf24, count = 14) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2.5 + Math.random() * 5.5;
      this.spawnOne(
        x,
        y,
        z,
        Math.cos(a) * sp,
        1.5 + Math.random() * 4.5,
        Math.sin(a) * sp,
        0.25 + Math.random() * 0.25,
        0.7 + Math.random() * 0.9,
        12,
        colorHex
      );
    }
  }

  public emitDust(x: number, y: number, z: number, count = 8, colorHex = 0xa8a29e) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.8 + Math.random() * 2.4;
      this.spawnOne(
        x + (Math.random() - 0.5) * 0.4,
        y + 0.1,
        z + (Math.random() - 0.5) * 0.4,
        Math.cos(a) * sp,
        0.6 + Math.random() * 1.4,
        Math.sin(a) * sp,
        0.35 + Math.random() * 0.3,
        1.1 + Math.random() * 0.9,
        1.5,
        colorHex
      );
    }
  }

  public emitSpecialBurst(x: number, y: number, z: number, colorHex = 0x38bdf8) {
    this.emitShockwave(x, y + 0.15, z, colorHex, 0.5, 5.2, 0.42);
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      const sp = 4 + Math.random() * 5;
      this.spawnOne(
        x,
        y + 0.9,
        z,
        Math.cos(a) * sp,
        1.0 + Math.random() * 3.5,
        Math.sin(a) * sp,
        0.4 + Math.random() * 0.3,
        1.3,
        4,
        colorHex
      );
    }
  }

  public emitAmbient(theme: string, radius: number, playerX: number, playerZ: number) {
    if (Math.random() > 0.45) return;
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.random() * Math.min(radius, 22);
    const x = playerX + Math.cos(angle) * dist;
    const z = playerZ + Math.sin(angle) * dist;

    if (theme === 'fortress') {
      // Snow
      this.spawnOne(x, 9 + Math.random() * 4, z, -2.5, -3.5, 0.8, 2.2, 0.85, 0, 0xe0f2fe);
    } else if (theme === 'lava' || theme === 'throne' || theme === 'village' || theme === 'citadel') {
      // Rising embers
      this.spawnOne(x, 0.2, z, (Math.random() - 0.5) * 1.2, 1.8 + Math.random() * 2.2, (Math.random() - 0.5) * 1.2, 1.8, 0.75, -0.4, 0xf97316);
    } else if (theme === 'catacombs') {
      // Toxic spores
      this.spawnOne(x, 0.3, z, (Math.random() - 0.5) * 0.6, 0.5 + Math.random() * 0.8, (Math.random() - 0.5) * 0.6, 2.0, 0.9, 0, 0x84cc16);
    } else if (theme === 'battleship' || theme === 'sky') {
      // Rain / mist streaks
      this.spawnOne(x, 10, z, -1.5, -11, 0, 0.9, 0.65, 0, 0x93c5fd);
    } else {
      // Subtle dust motes
      this.spawnOne(x, 0.4 + Math.random() * 3, z, (Math.random() - 0.5) * 0.4, 0.3, (Math.random() - 0.5) * 0.4, 2.2, 0.55, 0, 0xd6d3d1);
    }
  }

  public emitShockwave(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    startScale = 0.4,
    endScale = 3.5,
    maxLife = 0.35
  ) {
    for (const r of this.rings) {
      if (!r.active) {
        r.active = true;
        r.life = 0;
        r.maxLife = maxLife;
        r.startScale = startScale;
        r.endScale = endScale;
        r.mesh.position.set(x, y, z);
        r.mesh.scale.setScalar(startScale);
        (r.mesh.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9;
        r.mesh.visible = true;
        return;
      }
    }
  }

  public emitParryBurst(x: number, y: number, z: number) {
    this.emitShockwave(x, y + 0.85, z, 0x38bdf8, 0.25, 2.8, 0.28);
    this.emitHitSparks(x, y + 1.05, z, 0x38bdf8, 18);
    this.emitHitSparks(x, y + 1.05, z, 0xfef08a, 10);
  }

  public emitElementalBurst(
    x: number,
    y: number,
    z: number,
    damageType: DamageType,
    heavy = false,
    groundY = 0
  ) {
    const count = heavy ? 18 : 11;
    if (damageType === 'fire') {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 1.6 + Math.random() * (heavy ? 5.2 : 3.2);
        const col = i % 3 === 0 ? 0xfacc15 : i % 2 === 0 ? 0xf97316 : 0xef4444;
        this.spawnOne(
          x + (Math.random() - 0.5) * 0.35,
          y + (Math.random() - 0.3) * 0.3,
          z + (Math.random() - 0.5) * 0.35,
          Math.cos(a) * sp,
          2.2 + Math.random() * 3.8,
          Math.sin(a) * sp,
          0.35 + Math.random() * 0.35,
          heavy ? 1.35 : 0.95,
          -3.2,
          col
        );
      }
      if (heavy) {
        this.emitShockwave(x, groundY + 0.15, z, 0xf97316, 0.3, 3.2, 0.3);
        this.emitImpactDecal(x, groundY, z, 0x1c1917, 1.35, 5.5, 0);
      }
    } else if (damageType === 'ice') {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 2.0 + Math.random() * (heavy ? 5.8 : 3.6);
        const col = i % 3 === 0 ? 0xe0f2fe : i % 2 === 0 ? 0xbae6fd : 0x38bdf8;
        this.spawnOne(
          x + (Math.random() - 0.5) * 0.35,
          y + (Math.random() - 0.5) * 0.35,
          z + (Math.random() - 0.5) * 0.35,
          Math.cos(a) * sp,
          1.0 + Math.random() * 2.8,
          Math.sin(a) * sp,
          0.42 + Math.random() * 0.35,
          heavy ? 1.25 : 0.85,
          2.5,
          col
        );
      }
      if (heavy) {
        this.emitShockwave(x, groundY + 0.15, z, 0x7dd3fc, 0.3, 3.2, 0.32);
        this.emitImpactDecal(x, groundY, z, 0xbae6fd, 1.35, 5.5, 3);
      }
    } else if (damageType === 'shock') {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 3.5 + Math.random() * (heavy ? 8.2 : 5.4);
        const col = i % 2 === 0 ? 0xfef08a : 0x38bdf8;
        this.spawnOne(
          x,
          y,
          z,
          Math.cos(a) * sp,
          (Math.random() - 0.2) * 5.0,
          Math.sin(a) * sp,
          0.18 + Math.random() * 0.22,
          heavy ? 1.1 : 0.8,
          8,
          col
        );
      }
      this.emitLightningArc(
        x + (Math.random() - 0.5) * 0.6,
        y + (heavy ? 1.1 : 0.55),
        z + (Math.random() - 0.5) * 0.6,
        x + (Math.random() - 0.5) * 1.1,
        Math.max(groundY + 0.1, y - 0.9),
        z + (Math.random() - 0.5) * 1.1,
        0x38bdf8
      );
      if (heavy) {
        this.emitShockwave(x, groundY + 0.15, z, 0x38bdf8, 0.25, 3.1, 0.28);
        this.emitImpactDecal(x, groundY, z, 0x0c4a6e, 1.3, 5.0, 2);
      }
    } else {
      this.emitHitSparks(x, y, z, heavy ? 0xf97316 : 0xfbbf24, heavy ? 16 : 11);
      if (heavy) {
        this.emitDust(x, groundY + 0.08, z, 7);
        this.emitImpactDecal(x, groundY, z, 0x1c1917, 1.15, 4.5, 1);
      }
    }
  }

  public emitGroundCrack(x: number, y: number, z: number, colorHex = 0xf97316, radius = 2.6) {
    this.emitShockwave(x, y + 0.06, z, colorHex, 0.3, radius, 0.55);
    this.emitImpactDecal(x, y + 0.02, z, 0x1c1917, radius * 0.65, 6.5, 1);
    this.emitDust(x, y + 0.08, z, 14, 0x78716c);
    this.emitHitSparks(x, y + 0.2, z, colorHex, 16);
  }

  public emitImpactDecal(
    x: number,
    y: number,
    z: number,
    colorHex = 0x1c1917,
    radius = 1.4,
    maxLife = 6.5,
    atlasTile?: 0 | 1 | 2 | 3
  ) {
    let slot = this.decals.find((d) => !d.active);
    if (!slot) slot = this.decals[0];
    slot.active = true;
    slot.life = 0;
    slot.maxLife = maxLife;
    slot.mesh.position.set(x, y + 0.025, z);
    slot.mesh.rotation.y = Math.random() * Math.PI * 2;
    slot.mesh.scale.setScalar(radius);
    const tile: 0 | 1 | 2 | 3 =
      atlasTile ??
      (colorHex === 0x0c4a6e || colorHex === 0x38bdf8
        ? 2
        : colorHex === 0xbae6fd || colorHex === 0x7dd3fc
          ? 3
          : 0);
    const uvAttr = slot.mesh.geometry.getAttribute('uv') as THREE.BufferAttribute;
    const u0 = (tile % 2) * 0.5;
    const v0 = tile < 2 ? 0.5 : 0.0;
    uvAttr.setXY(0, u0, v0 + 0.5);
    uvAttr.setXY(1, u0 + 0.5, v0 + 0.5);
    uvAttr.setXY(2, u0, v0);
    uvAttr.setXY(3, u0 + 0.5, v0);
    uvAttr.needsUpdate = true;

    const mat = slot.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(mat.map ? 0xffffff : colorHex);
    mat.opacity = 0.78;
    slot.mesh.visible = true;
  }

  public emitLightningArc(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    colorHex = 0x38bdf8
  ) {
    let slot = this.arcs.find((a) => !a.active);
    if (!slot) slot = this.arcs[0];
    slot.active = true;
    slot.life = 0;
    slot.maxLife = 0.22;
    const attr = slot.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    const segments = 8;
    const span = Math.max(0.5, Math.hypot(bx - ax, by - ay, bz - az));
    const jitter = Math.min(1.4, span * 0.14);
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const j = i === 0 || i === segments ? 0 : jitter;
      attr.setXYZ(
        i,
        THREE.MathUtils.lerp(ax, bx, t) + (Math.random() - 0.5) * j,
        THREE.MathUtils.lerp(ay, by, t) + (Math.random() - 0.5) * j * 0.6,
        THREE.MathUtils.lerp(az, bz, t) + (Math.random() - 0.5) * j
      );
    }
    attr.needsUpdate = true;
    const mat = slot.line.material as THREE.LineBasicMaterial;
    mat.color.setHex(colorHex);
    mat.opacity = 0.95;
    slot.line.visible = true;
  }

  public emitDebrisBurst(x: number, y: number, z: number, colorHex = 0x92400e, count = 14) {
    this.tmpColor.setHex(colorHex);
    let spawned = 0;
    for (let i = 0; i < MAX_DEBRIS && spawned < count; i++) {
      const d = this.debrisPool[i];
      if (!d.active) {
        d.active = true;
        d.x = x + (Math.random() - 0.5) * 0.5;
        d.y = y + 0.25 + Math.random() * 0.6;
        d.z = z + (Math.random() - 0.5) * 0.5;
        const a = Math.random() * Math.PI * 2;
        const sp = 2.0 + Math.random() * 5.2;
        d.vx = Math.cos(a) * sp;
        d.vy = 3.2 + Math.random() * 5.0;
        d.vz = Math.sin(a) * sp;
        d.rx = (Math.random() - 0.5) * 14;
        d.ry = (Math.random() - 0.5) * 14;
        d.life = 0;
        d.maxLife = 1.1 + Math.random() * 0.8;
        d.size = 0.75 + Math.random() * 1.1;
        d.r = this.tmpColor.r;
        d.g = this.tmpColor.g;
        d.b = this.tmpColor.b;
        spawned++;
      }
    }
  }

  public update(dt: number) {
    let anyChanged = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      anyChanged = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.dummy.position.set(0, -100, 0);
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.instanced.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.05 && p.gravity > 0) {
        p.y = 0.05;
        p.vy *= -0.3;
        p.vx *= 0.7;
        p.vz *= 0.7;
      }
      const t = 1 - p.life / p.maxLife;
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.life * 6, p.life * 4, 0);
      this.dummy.scale.setScalar(p.size * t);
      this.dummy.updateMatrix();
      this.instanced.setMatrixAt(i, this.dummy.matrix);
      this.instanced.setColorAt(i, this.tmpColor.setRGB(p.r * t, p.g * t, p.b * t));
    }

    if (anyChanged) {
      this.instanced.instanceMatrix.needsUpdate = true;
      if (this.instanced.instanceColor) this.instanced.instanceColor.needsUpdate = true;
    }

    for (const r of this.rings) {
      if (!r.active) continue;
      r.life += dt;
      if (r.life >= r.maxLife) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const t = r.life / r.maxLife;
      const scale = THREE.MathUtils.lerp(r.startScale, r.endScale, 1 - Math.pow(1 - t, 2));
      r.mesh.scale.setScalar(scale);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
    }

    // Update 3D Physics Debris Chunks
    let debrisChanged = false;
    for (let i = 0; i < MAX_DEBRIS; i++) {
      const d = this.debrisPool[i];
      if (!d.active) continue;
      debrisChanged = true;
      d.life += dt;
      if (d.life >= d.maxLife) {
        d.active = false;
        this.dummy.position.set(0, -100, 0);
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.debrisInstanced.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      d.vy -= 18 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.y < 0.08) {
        d.y = 0.08;
        d.vy = Math.abs(d.vy) * 0.38;
        d.vx *= 0.65;
        d.vz *= 0.65;
      }
      const fade = d.life > d.maxLife * 0.7 ? 1 - (d.life - d.maxLife * 0.7) / (d.maxLife * 0.3) : 1;
      this.dummy.position.set(d.x, d.y, d.z);
      this.dummy.rotation.set(d.life * d.rx, d.life * d.ry, 0);
      this.dummy.scale.setScalar(d.size * Math.max(0, fade));
      this.dummy.updateMatrix();
      this.debrisInstanced.setMatrixAt(i, this.dummy.matrix);
      this.debrisInstanced.setColorAt(i, this.tmpColor.setRGB(d.r, d.g, d.b));
    }
    if (debrisChanged) {
      this.debrisInstanced.instanceMatrix.needsUpdate = true;
      if (this.debrisInstanced.instanceColor) this.debrisInstanced.instanceColor.needsUpdate = true;
    }

    // Update Ground Impact Decals
    for (const dec of this.decals) {
      if (!dec.active) continue;
      dec.life += dt;
      if (dec.life >= dec.maxLife) {
        dec.active = false;
        dec.mesh.visible = false;
        continue;
      }
      const t = dec.life / dec.maxLife;
      (dec.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.62;
    }

    // Update 3D Lightning Arcs
    for (const arc of this.arcs) {
      if (!arc.active) continue;
      arc.life += dt;
      if (arc.life >= arc.maxLife) {
        arc.active = false;
        arc.line.visible = false;
        continue;
      }
      const t = arc.life / arc.maxLife;
      (arc.line.material as THREE.LineBasicMaterial).opacity = (1 - t) * 0.95;
    }
  }

  public dispose() {
    this.instanced.geometry.dispose();
    (this.instanced.material as THREE.Material).dispose();
    this.debrisInstanced.geometry.dispose();
    (this.debrisInstanced.material as THREE.Material).dispose();
    for (const r of this.rings) {
      r.mesh.geometry.dispose();
      (r.mesh.material as THREE.Material).dispose();
    }
    for (const dec of this.decals) {
      dec.mesh.geometry.dispose();
      (dec.mesh.material as THREE.Material).dispose();
    }
    for (const arc of this.arcs) {
      arc.line.geometry.dispose();
      (arc.line.material as THREE.Material).dispose();
    }
  }
}
