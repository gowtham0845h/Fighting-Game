import * as THREE from 'three';
import type { AIState, ActionState, DamageType, DifficultyMode, EnemyType } from '../types';
import type { ProceduralTexturePack } from '../graphics/Textures';
import { createArticulatedFighter, updateFighterPose, type ArticulatedFighter } from '../graphics/CharacterMesh';

export interface EnemyProjectile {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  life: number;
  isPlayerBullet?: boolean;
  ownerEnemyId?: number;
  ownerName?: string;
  damageType?: DamageType;
  mesh: THREE.Mesh;
}

let nextEnemyUid = 1;

export class EnemyEntity {
  public id: number;
  public type: EnemyType;
  public name: string;
  public isElite: boolean;
  public isBoss: boolean;
  public visual: ArticulatedFighter;

  public pos = new THREE.Vector3();
  public vel = new THREE.Vector3();
  public rotY = 0;

  public hp: number;
  public maxHp: number;
  public damage: number;
  public moveSpeed: number;
  public attackRange: number;
  public attackCooldown = 0;
  public baseReactionTime: number;
  public blockChance: number;
  public superArmor = false;
  public hitRadius: number;

  public aiState: AIState = 'chase';
  public action: ActionState = 'idle';
  public animTime = 0;
  public stateTimer = 0;
  public windupDuration = 0.55;
  public attackDuration = 0.38;
  public hasDealtHit = false;
  public stunTimer = 0;
  public hitFlashTimer = 0;
  public muzzleFlashTimer = 0;
  public strafeDir = 1;

  public bossPhase = 1;
  public bossAttackKind: 'combo' | 'slam' | 'charge' | 'fire_aoe' | 'grab' | 'unblockable' | 'ultimate' = 'combo';
  public bossUltimateCharge = 0;
  public isUnblockable = false;
  public aggroTargetId: string | null = null;
  public aggroTimer = 0;

  public specialCooldown = 3.5;
  public isElevated = false;
  public juggleCount = 0;
  public wallBounceCooldown = 0;

  // Elemental damage reaction & status timers
  public hitElement: DamageType = 'physical';
  public burnTimer = 0;
  public burnTickAccum = 0;
  public chillTimer = 0;
  public shockTimer = 0;

  constructor(opts: {
    type: EnemyType;
    difficultyLevel: number;
    difficultyMode: DifficultyMode;
    isElite?: boolean;
    customName?: string;
    coopPlayerCount?: number;
    x: number;
    y?: number;
    z: number;
    textures?: ProceduralTexturePack;
    idOverride?: number;
  }) {
    this.id = opts.idOverride ?? nextEnemyUid++;
    this.type = opts.type;
    this.isElite = Boolean(opts.isElite);
    this.isBoss = opts.type === 'mini_boss' || opts.type === 'warlord';
    this.pos.set(opts.x, opts.y ?? 0, opts.z);
    this.isElevated = (opts.y ?? 0) > 1.0;

    const lvlScale = 1 + (opts.difficultyLevel - 1) * 0.14;
    const modeHpMult = opts.difficultyMode === 'nightmare' ? 1.45 : opts.difficultyMode === 'hard' ? 1.2 : 1.0;
    const modeDmgMult = opts.difficultyMode === 'nightmare' ? 1.45 : opts.difficultyMode === 'hard' ? 1.22 : 1.0;
    const highTierDmgBonus = opts.difficultyLevel >= 7 && opts.difficultyLevel <= 9 ? 1.5 : 1.0;
    const coopScale = 1 + Math.max(0, (opts.coopPlayerCount ?? 1) - 1) * 0.45;

    let baseHp = 80;
    let baseDmg = 14;
    let speed = 3.8;
    let range = 2.1;
    let block = 0.08;
    let radius = 0.9;
    let label = 'Iron Trooper';

    switch (opts.type) {
      case 'dummy':
        baseHp = 99999;
        baseDmg = 0;
        speed = 0;
        range = 0;
        block = 0;
        radius = 0.95;
        label = 'Training Dummy';
        break;
      case 'grunt':
        baseHp = 75;
        baseDmg = 12;
        speed = 3.6;
        range = 6.5; // Fires compact SMG at mid-range!
        block = 0.05;
        label = 'Iron Trooper';
        break;
      case 'brawler':
        baseHp = 105;
        baseDmg = 15;
        speed = 5.1;
        range = 2.2;
        block = 0.12;
        label = 'Shock Breacher';
        break;
      case 'shield_guard':
        baseHp = 145;
        baseDmg = 16;
        speed = 3.2;
        range = 2.3;
        block = 0.72;
        radius = 1.05;
        label = 'Ballistic Guard';
        break;
      case 'archer':
        baseHp = 70;
        baseDmg = 16;
        speed = 3.4;
        range = 16.5;
        block = 0.05;
        label = 'Marksman Sniper';
        break;
      case 'heavy_brute':
        baseHp = 230;
        baseDmg = 28;
        speed = 2.85;
        range = 7.5; // Minigun suppression + heavy slam
        block = 0.15;
        this.superArmor = true;
        radius = 1.3;
        label = 'Heavy Gunner';
        break;
      case 'assassin':
        baseHp = 90;
        baseDmg = 24;
        speed = 6.2;
        range = 2.2;
        block = 0.18;
        label = 'Phantom Spec-Ops';
        break;
      case 'mini_boss':
        baseHp = 480;
        baseDmg = 28;
        speed = 4.3;
        range = 3.1;
        block = 0.32;
        this.superArmor = true;
        radius = 1.45;
        label = opts.customName || 'Realm Commander';
        break;
      case 'warlord':
        baseHp = 1450;
        baseDmg = 34;
        speed = 4.7;
        range = 3.6;
        block = 0.25;
        this.superArmor = true;
        radius = 1.75;
        label = 'The Warlord';
        break;
    }

    const eliteMult = this.isElite && !this.isBoss ? 1.35 : 1.0;
    this.name = opts.customName || (this.isElite && !this.isBoss ? `Elite ${label}` : label);
    this.maxHp =
      opts.type === 'dummy'
        ? 99999
        : Math.round(baseHp * lvlScale * modeHpMult * eliteMult * (this.isBoss ? coopScale : 1));
    this.hp = this.maxHp;
    this.damage =
      opts.type === 'dummy'
        ? 0
        : Math.round(baseDmg * (1 + (opts.difficultyLevel - 1) * 0.08) * modeDmgMult * highTierDmgBonus * (this.isBoss ? 1 + ((opts.coopPlayerCount ?? 1) - 1) * 0.15 : 1));
    this.moveSpeed = speed * (1 + (opts.difficultyLevel - 1) * 0.035);
    this.attackRange = range;
    this.blockChance = Math.min(0.85, block + (opts.difficultyLevel - 1) * 0.025);
    this.baseReactionTime = Math.max(0.28, 0.72 - opts.difficultyLevel * 0.04);
    this.hitRadius = radius;
    this.strafeDir = Math.random() > 0.5 ? 1 : -1;

    this.visual = createArticulatedFighter({
      isPlayer: false,
      enemyType: opts.type,
      isElite: this.isElite,
      textures: opts.textures,
    });
    this.visual.root.position.copy(this.pos);
    this.visual.root.rotation.y = this.rotY;
    if (opts.type === 'dummy') {
      this.aiState = 'idle';
    }
  }

  private lodFrameCounter = 0;

  public updateVisual(dt: number, groundY = 0, cameraDistSq = 0) {
    this.animTime += dt;
    this.lodFrameCounter++;
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.visual.muzzleFlash) {
        this.visual.muzzleFlash.visible = this.muzzleFlashTimer > 0;
      }
    } else if (this.visual.muzzleFlash) {
      this.visual.muzzleFlash.visible = false;
    }

    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      const flashHex =
        this.hitElement === 'fire'
          ? 0xf97316
          : this.hitElement === 'ice'
            ? 0x7dd3fc
            : this.hitElement === 'shock'
              ? 0xfef08a
              : 0xffffff;
      this.visual.armorMaterials.forEach((m) => {
        m.emissive.setHex(this.hitFlashTimer > 0 ? flashHex : 0x000000);
        m.emissiveIntensity = this.hitFlashTimer > 0 ? 0.85 : 0;
      });
    } else if (this.aiState === 'windup') {
      const pulse = Math.sin(this.animTime * 28) * 0.5 + 0.5;
      const col = this.isUnblockable ? 0xff0000 : 0xf97316;
      this.visual.armorMaterials.forEach((m) => {
        m.emissive.setHex(col);
        m.emissiveIntensity = 0.35 + pulse * 0.7;
      });
    } else if (this.burnTimer > 0 || this.chillTimer > 0 || this.shockTimer > 0) {
      const statusCol =
        this.burnTimer > 0 ? 0xea580c : this.chillTimer > 0 ? 0x38bdf8 : 0xfacc15;
      const pulse = 0.25 + (Math.sin(this.animTime * 14) * 0.5 + 0.5) * 0.25;
      this.visual.armorMaterials.forEach((m) => {
        m.emissive.setHex(statusCol);
        m.emissiveIntensity = pulse;
      });
    } else {
      this.visual.armorMaterials.forEach((m) => {
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 0;
      });
    }

    if (this.visual.telegraphMesh) {
      const showTelegraph = this.aiState === 'windup';
      this.visual.telegraphMesh.visible = showTelegraph;
      if (showTelegraph) {
        const mat = this.visual.telegraphMesh.material as THREE.MeshBasicMaterial;
        mat.color.setHex(this.isUnblockable ? 0xff1e1e : 0xf59e0b);
        mat.opacity = 0.78;
        const tScale = this.isBoss ? 1.8 : 1.0;
        this.visual.telegraphMesh.scale.setScalar(tScale * (1 + Math.sin(this.animTime * 20) * 0.12));
      }
    }

    const skipUltraFarPose = cameraDistSq > 6400 && (this.lodFrameCounter & 3) !== 0 && this.aiState !== 'dead';
    if (!skipUltraFarPose) {
      const speedRatio = Math.min(1, Math.hypot(this.vel.x, this.vel.z) / Math.max(1, this.moveSpeed));
      updateFighterPose(
        this.visual,
        this.action,
        this.animTime,
        speedRatio,
        dt,
        this.aiState === 'windup',
        0,
        0,
        false,
        'rifle',
        0,
        cameraDistSq
      );
    }
    this.visual.root.position.copy(this.pos);
    this.visual.root.rotation.y = this.rotY;

    const clearance = Math.max(0, this.pos.y - groundY);
    this.visual.contactShadow.position.y = Math.max(0.02, -clearance + 0.02);
  }
}
