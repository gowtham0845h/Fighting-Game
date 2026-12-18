import * as THREE from 'three';
import type { ActionState, ArmorSkinId, HeroCostumeId, HeroId, TrickArrowType, WeaponSlotId } from '../types';
import type { ProceduralTexturePack } from '../graphics/Textures';
import {
  createArticulatedFighter,
  setFighterArmorTier,
  setFighterWeapon,
  type ArticulatedFighter,
} from '../graphics/CharacterMesh';
import { getHeroDef } from '../heroes';
import { MocapIKController } from '../animation/AnimationPipeline';

export class PlayerEntity {
  public id: string;
  public name: string;
  public isLocal: boolean;
  public skinId: ArmorSkinId;
  public heroId: HeroId;
  public costumeVariant: HeroCostumeId;
  public visual: ArticulatedFighter;
  public ikController = new MocapIKController();
  public externalMixer: THREE.AnimationMixer | null = null;
  public externalActions: Record<string, THREE.AnimationAction> = {};
  private activeExternalKey: string | null = null;

  public pos = new THREE.Vector3(0, 0, 6);
  public vel = new THREE.Vector3(0, 0, 0);
  public rotY = Math.PI;
  public bodyLeanZ = 0;

  public targetPos = new THREE.Vector3(0, 0, 6);
  public targetRotY = Math.PI;

  public hp = 200;
  public maxHp = 200;
  public stamina = 100;
  public maxStamina = 100;
  public energy = 35;
  public maxEnergy = 100;

  // Armor & Survival Inventory (Battle Royale + Tactical Shooter)
  public armorLevel = 1;
  public armorHp = 50;
  public maxArmorHp = 50;
  public medkits = 2;
  public medkitTimer = 0;
  public kills = 0;

  // Switchable Weapons
  public activeWeapon: WeaponSlotId = 'rifle';
  public rifleAmmo = 30;
  public rifleMaxAmmo = 30;
  public sniperAmmo = 5;
  public sniperMaxAmmo = 5;
  public ammo = 30;
  public maxAmmo = 30;
  public reloading = false;
  public reloadTimer = 0;
  public reloadDuration = 1.05;
  public isDryReload = false;
  public fireCooldown = 0;
  public recoilAmount = 0;
  public muzzleFlashTimer = 0;
  public aimPitch = 0;
  public aimTargetWorld = new THREE.Vector3(0, 1.4, 0);
  public hasAimTarget = false;

  // Tactical Movement & Camera Flags
  public isCrouching = false;
  public isAds = false;
  public isParachuting = false;

  public action: ActionState = 'idle';
  public animTime = 0;
  public actionTimer = 0;
  public actionDuration = 0;
  public hasDealtHitThisSwing = false;
  public queuedLightCombo = false;
  public comboWindowTimer = 0;
  public lastLightComboStep: 0 | 1 | 2 | 3 = 0;
  public iFrameTimer = 0;
  public hitStunTimer = 0;
  public grounded = true;
  public coyoteTimer = 0;
  public jumpBufferTimer = 0;
  public airJumpsLeft = 1;
  public airDashCooldown = 0;
  public wallRunTimer = 0;
  public wallRunSide = 0;
  public wallRunCooldown = 0;
  public mantleCooldown = 0;
  public parryWindowTimer = 0;
  public perfectDodgeTriggeredThisRoll = false;
  public ringOutCooldown = 0;

  public dead = false;
  public revivesLeft = 99;
  public lastStandUsed = false;
  public lastStandTimer = 0;

  // Stage B Hero Mechanics
  public specialCooldown = 0;
  public specialMaxCooldown = 5.5;
  public ultimateActiveTimer = 0;
  public rallyBuffTimer = 0;
  public unstoppableTimer = 0;
  public flightFuel = 3.0;
  public flightMaxFuel = 3.0;
  public isFlying = false;
  public trickArrowType: TrickArrowType = 'explosive';

  public footstepTimer = 0;
  public damageFlashTimer = 0;

  constructor(opts: {
    id: string;
    name: string;
    isLocal: boolean;
    skinId: ArmorSkinId;
    heroId?: HeroId;
    costumeVariant?: HeroCostumeId;
    textures?: ProceduralTexturePack;
    revivesLeft: number;
  }) {
    this.id = opts.id;
    this.name = opts.name;
    this.isLocal = opts.isLocal;
    this.skinId = opts.skinId;
    this.heroId = opts.heroId || 'bulwark';
    this.costumeVariant = opts.costumeVariant || 'standard';
    this.revivesLeft = opts.revivesLeft;

    const hero = getHeroDef(this.heroId);
    this.maxHp = hero.gameplay.maxHp;
    this.hp = this.maxHp;
    this.maxStamina = hero.gameplay.maxStamina;
    this.stamina = this.maxStamina;
    this.maxEnergy = hero.gameplay.maxEnergy;
    this.energy = Math.round(this.maxEnergy * 0.35);
    this.specialMaxCooldown = hero.gameplay.specialCooldown;
    this.flightMaxFuel = hero.canFly ? 3.0 : 0;
    this.flightFuel = this.flightMaxFuel;

    this.visual = createArticulatedFighter({
      isPlayer: true,
      skinId: opts.skinId,
      heroId: this.heroId,
      costumeVariant: this.costumeVariant,
      textures: opts.textures,
    });
    this.visual.root.position.copy(this.pos);
    this.visual.root.rotation.y = this.rotY;
  }

  public attachExternalMixer(
    mixer: THREE.AnimationMixer,
    actions: Record<string, THREE.AnimationAction>
  ) {
    this.externalMixer = mixer;
    this.externalActions = actions;
    this.activeExternalKey = null;
  }

  public applyHero(heroId: HeroId, costumeVariant: HeroCostumeId, textures?: ProceduralTexturePack): THREE.Group {
    const oldRoot = this.visual.root;
    this.externalMixer = null;
    this.externalActions = {};
    this.activeExternalKey = null;
    this.heroId = heroId;
    this.costumeVariant = costumeVariant;
    const hero = getHeroDef(heroId);
    const hpRatio = this.maxHp > 0 ? this.hp / this.maxHp : 1;
    this.maxHp = hero.gameplay.maxHp;
    this.hp = Math.max(1, Math.round(this.maxHp * hpRatio));
    this.maxStamina = hero.gameplay.maxStamina;
    this.stamina = Math.min(this.maxStamina, this.stamina);
    this.maxEnergy = hero.gameplay.maxEnergy;
    this.energy = Math.min(this.maxEnergy, this.energy);
    this.specialMaxCooldown = hero.gameplay.specialCooldown;
    this.specialCooldown = 0;
    this.flightMaxFuel = hero.canFly ? 3.0 : 0;
    this.flightFuel = this.flightMaxFuel;
    this.isFlying = false;

    this.visual = createArticulatedFighter({
      isPlayer: true,
      skinId: this.skinId,
      heroId: this.heroId,
      costumeVariant: this.costumeVariant,
      textures,
    });
    setFighterWeapon(this.visual, this.activeWeapon);
    this.visual.root.position.copy(this.pos);
    this.visual.root.rotation.y = this.rotY;
    return oldRoot;
  }

  public syncWeaponAmmo() {
    if (this.activeWeapon === 'sniper') {
      this.ammo = this.sniperAmmo;
      this.maxAmmo = this.sniperMaxAmmo;
    } else if (this.activeWeapon === 'rifle') {
      this.ammo = this.rifleAmmo;
      this.maxAmmo = this.rifleMaxAmmo;
    } else {
      this.ammo = 0;
      this.maxAmmo = 0;
    }
  }

  public switchWeapon(slot: WeaponSlotId): boolean {
    if (this.dead || this.activeWeapon === slot) return false;
    this.activeWeapon = slot;
    this.reloading = false;
    this.reloadTimer = 0;
    this.isDryReload = false;
    this.fireCooldown = 0.14;
    if (slot === 'knife') this.isAds = false;
    this.syncWeaponAmmo();
    setFighterWeapon(this.visual, slot);
    return true;
  }

  public startReload(): boolean {
    if (this.dead || this.reloading || this.activeWeapon === 'knife') return false;
    this.syncWeaponAmmo();
    if (this.ammo >= this.maxAmmo) return false;
    this.isDryReload = this.ammo <= 0;
    this.reloadDuration =
      this.activeWeapon === 'sniper'
        ? this.isDryReload ? 1.68 : 1.28
        : this.isDryReload ? 1.28 : 0.96;
    this.reloading = true;
    this.reloadTimer = this.reloadDuration;
    this.isAds = false;
    this.medkitTimer = 0;
    return true;
  }

  public finishReload() {
    this.reloading = false;
    this.isDryReload = false;
    if (this.activeWeapon === 'sniper') {
      this.sniperAmmo = this.sniperMaxAmmo;
    } else if (this.activeWeapon === 'rifle') {
      this.rifleAmmo = this.rifleMaxAmmo;
    }
    this.syncWeaponAmmo();
  }

  public startMedkit(): boolean {
    if (this.dead || this.medkits <= 0 || this.medkitTimer > 0 || this.hp >= this.maxHp) return false;
    this.medkitTimer = 1.65;
    this.isAds = false;
    return true;
  }

  public absorbArmorDamage(rawDamage: number): number {
    if (this.armorHp <= 0 || rawDamage <= 0) return rawDamage;
    const absorbRatio = this.armorLevel >= 3 ? 0.52 : this.armorLevel === 2 ? 0.42 : 0.3;
    const absorbed = Math.min(this.armorHp, rawDamage * absorbRatio);
    this.armorHp = Math.max(0, this.armorHp - absorbed);
    return Math.max(1, Math.round(rawDamage - absorbed));
  }

  public tryFireGun(): boolean {
    if (this.dead || this.hitStunTimer > 0 || this.reloading || this.isParachuting) return false;
    if (this.activeWeapon === 'knife') return false;
    if (this.action === 'dodge' || this.action === 'heavy' || this.action === 'special' || this.action === 'grab') {
      return false;
    }
    if (this.fireCooldown > 0) return false;
    this.syncWeaponAmmo();
    if (this.ammo <= 0) {
      this.startReload();
      return false;
    }

    if (this.activeWeapon === 'sniper') {
      this.sniperAmmo--;
      this.fireCooldown = 0.92;
      this.recoilAmount = 1.65;
      this.muzzleFlashTimer = 0.095;
    } else {
      this.rifleAmmo--;
      this.fireCooldown = 0.115;
      this.recoilAmount = this.isAds ? 0.68 : 0.95;
      this.muzzleFlashTimer = 0.06;
    }
    this.syncWeaponAmmo();
    this.medkitTimer = 0;
    this.action = this.action === 'light1' ? 'light2' : 'light1';
    this.animTime = 0;
    this.actionTimer = 0;
    this.actionDuration = 0.18;
    return true;
  }

  public tryStartSlide(faceYaw: number): boolean {
    if (this.dead || this.hitStunTimer > 0 || this.isParachuting || !this.grounded) return false;
    if (this.action === 'slide' || this.action === 'dodge' || this.stamina < 12) return false;
    this.stamina -= 12;
    this.isAds = false;
    this.isCrouching = true;
    this.medkitTimer = 0;
    this.action = 'slide';
    this.animTime = 0;
    this.actionTimer = 0;
    this.actionDuration = 0.42;
    this.iFrameTimer = Math.max(this.iFrameTimer, 0.2);
    this.rotY = faceYaw;
    return true;
  }

  public tryStartAttack(
    kind: 'light1' | 'light2' | 'light3' | 'heavy' | 'special' | 'grab' | 'dodge',
    faceYaw?: number
  ): boolean {
    if (this.dead || this.hitStunTimer > 0 || this.isParachuting) return false;

    if (kind === 'dodge') {
      const dodgeCost = getHeroDef(this.heroId).gameplay.dodgeStaminaCost;
      if (this.action === 'dodge' || this.stamina < dodgeCost) return false;
      this.stamina -= dodgeCost;
      this.isCrouching = false;
      this.isAds = false;
      this.medkitTimer = 0;
      this.action = 'dodge';
      this.animTime = 0;
      this.actionTimer = 0;
      this.actionDuration = 0.36;
      this.iFrameTimer = 0.32;
      this.perfectDodgeTriggeredThisRoll = false;
      this.hasDealtHitThisSwing = false;
      if (faceYaw !== undefined) this.rotY = faceYaw;
      return true;
    }

    if (kind === 'special') {
      if (this.specialCooldown > 0 || this.action === 'dodge') return false;
      this.specialCooldown = this.specialMaxCooldown;
      this.isCrouching = false;
      this.medkitTimer = 0;
      this.action = 'special';
      this.animTime = 0;
      this.actionTimer = 0;
      this.actionDuration = 0.52;
      this.iFrameTimer = Math.max(this.iFrameTimer, 0.32);
      this.hasDealtHitThisSwing = false;
      if (faceYaw !== undefined) this.rotY = faceYaw;
      return true;
    }

    if (kind === 'grab') {
      if (this.action !== 'idle' && this.action !== 'walk' && this.action !== 'run' && this.action !== 'crouch' && this.action !== 'light1' && this.action !== 'light2') {
        return false;
      }
      if (this.stamina < 15) return false;
      this.stamina -= 15;
      this.action = 'grab';
      this.animTime = 0;
      this.actionTimer = 0;
      this.actionDuration = 0.38;
      this.hasDealtHitThisSwing = false;
      if (faceYaw !== undefined) this.rotY = faceYaw;
      return true;
    }

    if (kind === 'light1' || kind === 'light2' || kind === 'light3') {
      if (this.action === 'dodge' || this.action === 'heavy' || this.action === 'special' || this.action === 'grab') {
        return false;
      }
      const prevStep =
        this.action === 'light1'
          ? 1
          : this.action === 'light2'
            ? 2
            : this.action === 'light3'
              ? 3
              : this.comboWindowTimer > 0
                ? this.lastLightComboStep
                : 0;
      const nextStep: 'light1' | 'light2' | 'light3' =
        prevStep === 1 ? 'light2' : prevStep === 2 ? 'light3' : 'light1';
      this.medkitTimer = 0;
      this.isAds = false;
      this.action = nextStep;
      this.lastLightComboStep = nextStep === 'light1' ? 1 : nextStep === 'light2' ? 2 : 3;
      this.animTime = 0;
      this.actionTimer = 0;
      this.actionDuration = nextStep === 'light3' ? 0.34 : 0.25;
      this.hasDealtHitThisSwing = false;
      this.comboWindowTimer = 0.58;
      if (faceYaw !== undefined) this.rotY = faceYaw;
      return true;
    }

    if (kind === 'heavy') {
      if (this.action === 'dodge' || this.action === 'heavy' || this.action === 'special') return false;
      if (this.stamina < 14) return false;
      this.stamina -= 14;
      this.medkitTimer = 0;
      this.action = 'heavy';
      this.animTime = 0;
      this.actionTimer = 0;
      this.actionDuration = 0.42;
      this.hasDealtHitThisSwing = false;
      this.queuedLightCombo = false;
      if (faceYaw !== undefined) this.rotY = faceYaw;
      return true;
    }

    return false;
  }

  public updateVisual(
    dt: number,
    groundY = 0,
    groundSampler?: (x: number, z: number) => number,
    cameraDistSq = 0
  ) {
    this.animTime += dt;
    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    if (this.recoilAmount > 0) this.recoilAmount = Math.max(0, this.recoilAmount - dt * 8.5);
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.visual.muzzleFlash) {
        this.visual.muzzleFlash.visible = this.muzzleFlashTimer > 0;
        this.visual.muzzleFlash.rotation.z += dt * 40;
      }
    } else if (this.visual.muzzleFlash) {
      this.visual.muzzleFlash.visible = false;
    }

    setFighterArmorTier(this.visual, this.armorHp > 0 ? this.armorLevel : 1);

    if (this.damageFlashTimer > 0) {
      this.damageFlashTimer -= dt;
      const flash = this.damageFlashTimer > 0 ? 0.8 : 0;
      this.visual.armorMaterials.forEach((m) => {
        m.emissive.setHex(flash > 0 ? 0xef4444 : 0x000000);
        m.emissiveIntensity = flash;
      });
    } else if (this.unstoppableTimer > 0) {
      this.visual.armorMaterials[0].emissive.setHex(0x4ade80);
      this.visual.armorMaterials[0].emissiveIntensity = 0.55;
    } else if (this.rallyBuffTimer > 0) {
      this.visual.armorMaterials[0].emissive.setHex(0x38bdf8);
      this.visual.armorMaterials[0].emissiveIntensity = 0.4;
    } else if (this.lastStandTimer > 0) {
      this.visual.armorMaterials[0].emissive.setHex(0xf59e0b);
      this.visual.armorMaterials[0].emissiveIntensity = 0.45;
    } else {
      this.visual.armorMaterials[0].emissive.setHex(0x000000);
      this.visual.armorMaterials[0].emissiveIntensity = 0;
    }

    const reloadDur = Math.max(0.1, this.reloadDuration);
    const reloadProgress = this.reloading ? 1 - Math.max(0, this.reloadTimer / reloadDur) : 0;
    const medkitProgress = this.medkitTimer > 0 ? 1 - Math.max(0, this.medkitTimer / 1.65) : 0;

    if (this.externalMixer) {
      const targetKey =
        this.externalActions[this.action]
          ? this.action
          : this.action === 'run' && this.externalActions['walk']
            ? 'walk'
            : this.externalActions['idle']
              ? 'idle'
              : Object.keys(this.externalActions)[0];
      if (targetKey && targetKey !== this.activeExternalKey) {
        const prevAct = this.activeExternalKey ? this.externalActions[this.activeExternalKey] : null;
        const nextAct = this.externalActions[targetKey];
        nextAct.reset().setEffectiveWeight(1).play();
        if (prevAct && prevAct !== nextAct) {
          prevAct.crossFadeTo(nextAct, 0.16, true);
        }
        this.activeExternalKey = targetKey;
      }
      this.externalMixer.update(dt);
    }

    this.ikController.update(
      this.visual,
      {
        action: this.action,
        animTime: this.animTime,
        velX: this.vel.x,
        velY: this.vel.y,
        velZ: this.vel.z,
        rotY: this.rotY,
        aimPitch: this.aimPitch,
        recoilAmount: this.recoilAmount,
        isCrouching: this.isCrouching,
        isAds: this.isAds,
        isParachuting: this.isParachuting,
        grounded: this.grounded,
        reloading: this.reloading,
        reloadProgress,
        isDryReload: this.isDryReload,
        medkitActive: this.medkitTimer > 0,
        medkitProgress,
        weaponSlot: this.activeWeapon,
        bodyLeanZ: this.bodyLeanZ,
        posX: this.pos.x,
        posY: this.pos.y,
        posZ: this.pos.z,
        aimTargetWorld: this.aimTargetWorld,
        hasAimTarget: this.hasAimTarget,
        isAimingActive: this.isAds || (this.activeWeapon !== 'knife' && (this.action === 'light1' || this.action === 'light2')),
        groundSampler,
        cameraDistSq,
      },
      dt
    );
    this.visual.root.position.copy(this.pos);
    this.visual.root.rotation.y = this.rotY;

    const clearance = Math.max(0, this.pos.y - groundY);
    this.visual.contactShadow.position.y = Math.max(0.02, -clearance + 0.02);
    const shadowScale = Math.max(0.35, 1 - clearance * 0.1);
    this.visual.contactShadow.scale.setScalar(shadowScale);
  }
}

