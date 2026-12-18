import * as THREE from 'three';
import type { ActionState, WeaponSlotId } from '../types';
import type { ArticulatedFighter, FirstPersonRig } from '../graphics/CharacterMesh';
import {
  accumulateMocapPose,
  createEmptyMocapPose,
  sampleMocapClip,
  zeroMocapPose,
  type MocapClipId,
  type MocapPose,
} from './MocapClips';
import {
  alignWeaponInTorsoSpace,
  solveTwoBoneIK,
  weaponLocalToTorso,
} from './TwoBoneIK';

export interface PlayerAnimInput {
  action: ActionState;
  animTime: number;
  velX: number;
  velY: number;
  velZ: number;
  rotY: number;
  aimPitch: number;
  recoilAmount: number;
  isCrouching: boolean;
  isAds: boolean;
  isParachuting: boolean;
  grounded: boolean;
  reloading: boolean;
  reloadProgress: number; // 0..1
  isDryReload?: boolean;
  medkitActive: boolean;
  medkitProgress: number; // 0..1
  weaponSlot: WeaponSlotId;
  bodyLeanZ: number;
  posX: number;
  posY: number;
  posZ: number;
  aimTargetWorld?: THREE.Vector3;
  hasAimTarget?: boolean;
  isAimingActive?: boolean;
  groundSampler?: (x: number, z: number) => number;
  cameraDistSq?: number;
}

class SpringDamper {
  public value = 0;
  public velocity = 0;

  public impulse(deltaV: number) {
    this.velocity += deltaV;
  }

  public update(target: number, dt: number, stiffness: number, damping: number): number {
    const force = -stiffness * (this.value - target);
    const damp = -damping * this.velocity;
    this.velocity += (force + damp) * dt;
    this.value += this.velocity * dt;
    return this.value;
  }
}

const LEG_L1 = 0.44;
const LEG_L2 = 0.40;
const ARM_L1 = 0.27;
const R_ARM_L2 = 0.285;
const L_ARM_L2 = 0.295;
const SOLE_TO_ANKLE = 0.047;

// Pre-allocated scratch vectors/quaternions (zero GC in loop)
const _lHipPos = new THREE.Vector3(-0.125, -0.05, 0);
const _rHipPos = new THREE.Vector3(0.125, -0.05, 0);
const _lShoulderPos = new THREE.Vector3(-0.255, 0.46, 0);
const _rShoulderPos = new THREE.Vector3(0.255, 0.46, 0);

const _lFootTarget = new THREE.Vector3();
const _rFootTarget = new THREE.Vector3();
const _lKneePole = new THREE.Vector3();
const _rKneePole = new THREE.Vector3();

const _rHandTarget = new THREE.Vector3();
const _lHandTarget = new THREE.Vector3();
const _foregripLocal = new THREE.Vector3(0, 0.01, 0.29);
const _foregripInTorso = new THREE.Vector3();
const _rElbowPoleBase = new THREE.Vector3(0.75, -0.6, -0.55);
const _lElbowPoleBase = new THREE.Vector3(-0.72, -0.62, -0.52);
const _rElbowPole = new THREE.Vector3();
const _lElbowPole = new THREE.Vector3();
const _shoulderPocketHip = new THREE.Vector3(0.095, 0.355, 0.035);
const _shoulderPocketAds = new THREE.Vector3(0.068, 0.384, 0.028);
const _shoulderPocket = new THREE.Vector3(0.095, 0.355, 0.035);
const _aimTargetLocal = new THREE.Vector3();
const _aimTargetInTorso = new THREE.Vector3();
const _exactGunFwd = new THREE.Vector3();
const _hipsInv = new THREE.Quaternion();
const _torsoInv = new THREE.Quaternion();

const _gunFwd = new THREE.Vector3();
const _gunUp = new THREE.Vector3();
const _qTilt = new THREE.Quaternion();
const _qYaw = new THREE.Quaternion();
const _qRoll = new THREE.Quaternion();
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);
const _axisX = new THREE.Vector3(1, 0, 0);
const _eulerScratch = new THREE.Euler(0, 0, 0, 'YXZ');

const _magGrabLocal = new THREE.Vector3(0, -0.095, 0.008);
const _magGrabInWeapon = new THREE.Vector3();
const _magGrabInTorso = new THREE.Vector3();
const _chargeGrabLocal = new THREE.Vector3(-0.016, 0, -0.006);
const _chargeGrabInWeapon = new THREE.Vector3();
const _chargeGrabInTorso = new THREE.Vector3();
const _pouchInTorso = new THREE.Vector3(-0.095, 0.11, 0.21);
const _reloadHandTarget = new THREE.Vector3();

const _fpShoulder = new THREE.Vector3(-0.26, -0.21, 0.09);
const _fpRestHand = new THREE.Vector3(-0.02, -0.015, -0.27);
const _fpPouchHand = new THREE.Vector3(-0.18, -0.34, 0.06);
const _fpMagHand = new THREE.Vector3();
const _fpChargeHand = new THREE.Vector3();
const _fpHandTarget = new THREE.Vector3();
const _fpArmDir = new THREE.Vector3();
const _fpArmPos = new THREE.Vector3();
const _fpArmX = new THREE.Vector3();
const _fpArmY = new THREE.Vector3();
const _fpArmZ = new THREE.Vector3();
const _fpArmQuat = new THREE.Quaternion();
const _fpRestQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.38, -0.45, 0.25));
const _fpRestPos = new THREE.Vector3(-0.22, -0.1, -0.14);
const _fpMat4 = new THREE.Matrix4();
const _worldUp = new THREE.Vector3(0, 1, 0);

function animateReloadHardware(
  mag: THREE.Group | undefined,
  chargingHandle: THREE.Object3D | undefined,
  reloading: boolean,
  t: number,
  isDryReload: boolean,
  outImpulses: { magSlam: number; boltSlam: number }
): void {
  if (!reloading) {
    if (mag) {
      mag.visible = true;
      mag.position.set(0, 0.02, 0.12);
      mag.rotation.set(0, 0, 0);
    }
    if (chargingHandle) {
      chargingHandle.position.set(-0.028, 0.088, -0.03);
    }
    outImpulses.magSlam = 0;
    outImpulses.boltSlam = 0;
    return;
  }

  if (isDryReload) {
    // Empty-mag dry reload: faster mag swap (0..0.64) + tactile bolt-release/charging handle pull (0.66..0.88)
    if (mag) {
      if (t < 0.36) {
        const uExtract = THREE.MathUtils.smoothstep(t, 0.12, 0.28);
        const uDrop = THREE.MathUtils.smoothstep(t, 0.28, 0.35);
        mag.visible = t < 0.33;
        mag.position.set(
          -0.022 * uExtract - 0.024 * uDrop,
          0.02 - 0.185 * uExtract - 0.14 * uDrop,
          0.12 + 0.024 * uExtract + 0.014 * uDrop
        );
        mag.rotation.set(0.22 * uExtract, 0, -0.14 * uExtract);
      } else if (t < 0.41) {
        mag.visible = false;
        mag.position.set(-0.046, -0.29, 0.155);
        mag.rotation.set(0.22, 0, -0.14);
      } else {
        const uRise = THREE.MathUtils.smoothstep(t, 0.41, 0.59);
        const uSlam = THREE.MathUtils.smoothstep(t, 0.59, 0.635);
        mag.visible = true;
        mag.position.set(
          THREE.MathUtils.lerp(-0.044, 0, uRise),
          THREE.MathUtils.lerp(-0.26, -0.022, uRise) + 0.042 * uSlam,
          THREE.MathUtils.lerp(0.15, 0.124, uRise) - 0.004 * uSlam
        );
        mag.rotation.set(
          THREE.MathUtils.lerp(0.2, 0, uRise),
          0,
          THREE.MathUtils.lerp(-0.12, 0, uRise)
        );
      }
    }

    if (chargingHandle) {
      const uPull = THREE.MathUtils.smoothstep(t, 0.72, 0.81);
      const uRelease = THREE.MathUtils.smoothstep(t, 0.81, 0.86);
      const pullBack = uPull * (1 - uRelease);
      chargingHandle.position.set(-0.028, 0.088, -0.03 - 0.084 * pullBack);
    }

    outImpulses.magSlam = Math.exp(-Math.pow((t - 0.62) / 0.025, 2));
    outImpulses.boltSlam = Math.exp(-Math.pow((t - 0.845) / 0.022, 2));
  } else {
    // Tactical reload (round already chambered): swap magazine only, bolt remains forward
    if (mag) {
      if (t < 0.46) {
        const uExtract = THREE.MathUtils.smoothstep(t, 0.15, 0.36);
        const uDrop = THREE.MathUtils.smoothstep(t, 0.36, 0.45);
        mag.visible = t < 0.43;
        mag.position.set(
          -0.022 * uExtract - 0.024 * uDrop,
          0.02 - 0.185 * uExtract - 0.14 * uDrop,
          0.12 + 0.024 * uExtract + 0.014 * uDrop
        );
        mag.rotation.set(0.22 * uExtract, 0, -0.14 * uExtract);
      } else if (t < 0.51) {
        mag.visible = false;
        mag.position.set(-0.046, -0.29, 0.155);
        mag.rotation.set(0.22, 0, -0.14);
      } else {
        const uRise = THREE.MathUtils.smoothstep(t, 0.51, 0.71);
        const uSlam = THREE.MathUtils.smoothstep(t, 0.71, 0.76);
        mag.visible = true;
        mag.position.set(
          THREE.MathUtils.lerp(-0.044, 0, uRise),
          THREE.MathUtils.lerp(-0.26, -0.022, uRise) + 0.042 * uSlam,
          THREE.MathUtils.lerp(0.15, 0.124, uRise) - 0.004 * uSlam
        );
        mag.rotation.set(
          THREE.MathUtils.lerp(0.2, 0, uRise),
          0,
          THREE.MathUtils.lerp(-0.12, 0, uRise)
        );
      }
    }

    if (chargingHandle) {
      chargingHandle.position.set(-0.028, 0.088, -0.03);
    }

    outImpulses.magSlam = Math.exp(-Math.pow((t - 0.74) / 0.028, 2));
    outImpulses.boltSlam = 0;
  }
}

export class MocapIKController {
  private stridePhase = 0;
  private idleTime = 0;
  private prevGrounded = true;
  private prevRotY = 0;
  private initialized = false;

  // Cross-fade clip weights
  private wIdle = 1;
  private wWalk = 0;
  private wRun = 0;
  private wCrouchIdle = 0;
  private wCrouchWalk = 0;
  private wJump = 0;
  private wSlide = 0;
  private wDodge = 0;
  private wBlock = 0;
  private wMelee = 0;
  private wHurt = 0;
  private wDead = 0;

  // Upper-body / tactical overlay weights
  private wAds = 0;
  private wReload = 0;
  private wMedkit = 0;

  // Smooth ground IK height filters
  private smoothPelvisGroundOffset = 0;
  private smoothLFootSlope = 0;
  private smoothRFootSlope = 0;
  private smoothAimPitch = 0;
  private smoothAimYaw = 0;
  private wAimIK = 0;

  // Second-order physical springs
  private landSpring = new SpringDamper();
  private recoilSpring = new SpringDamper();
  private turnBankSpring = new SpringDamper();

  // Reusable mocap accumulators
  private blendedPose: MocapPose = createEmptyMocapPose();
  private tempPose: MocapPose = createEmptyMocapPose();
  private overlayPose: MocapPose = createEmptyMocapPose();
  private reloadImpulses = { magSlam: 0, boltSlam: 0 };

  public update(fig: ArticulatedFighter, input: PlayerAnimInput, dt: number): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const distSq = input.cameraDistSq ?? 0;
    // 3-tier Bone/IK LOD: 0 (<18m full IK), 1 (18..42m skip slope/micro-IK), 2 (>=42m fast direct pose, zero 2-bone IK)
    const lodLevel = distSq >= 1764 ? 2 : distSq >= 324 ? 1 : 0;

    if (!this.initialized) {
      this.prevRotY = input.rotY;
      this.prevGrounded = input.grounded;
      this.initialized = true;
    }

    this.idleTime += safeDt;
    const horizSpeed = Math.hypot(input.velX, input.velZ);
    const isKnife = input.weaponSlot === 'knife';

    // 1. Velocity-coupled stride clock (eliminates foot skating on accel/decel)
    const isRun = input.action === 'run' && horizSpeed > 4.8 && !input.isCrouching && !input.isAds;
    const strideLength = isRun ? 2.65 : input.isCrouching ? 1.45 : 1.95;
    if (horizSpeed > 0.25 && input.grounded && input.action !== 'slide' && input.action !== 'dodge') {
      this.stridePhase = (this.stridePhase + (horizSpeed / strideLength) * safeDt * 0.5) % 1;
    }

    // 2. Landing impact spring & angular turn banking spring
    if (input.grounded && !this.prevGrounded) {
      const impact = THREE.MathUtils.clamp(-input.velY * 0.095, 0.2, 1.5);
      this.landSpring.impulse(-impact * 2.4);
    }
    this.prevGrounded = input.grounded;
    const landComp = this.landSpring.update(0, safeDt, 165, 18);

    let dRotY = input.rotY - this.prevRotY;
    while (dRotY > Math.PI) dRotY -= Math.PI * 2;
    while (dRotY < -Math.PI) dRotY += Math.PI * 2;
    this.prevRotY = input.rotY;
    const angVel = THREE.MathUtils.clamp(dRotY / safeDt, -8, 8);
    const turnBank = this.turnBankSpring.update(angVel * 0.028 + input.bodyLeanZ, safeDt, 140, 17);
    const recoilVal = this.recoilSpring.update(input.recoilAmount, safeDt, 260, 22);

    // 2b. Compute Crosshair Local Yaw & Pitch in Character Root Space
    let rawAimPitch = THREE.MathUtils.clamp(input.aimPitch, -0.95, 0.95);
    let rawAimYaw = 0;
    if (input.hasAimTarget && input.aimTargetWorld) {
      const dxW = input.aimTargetWorld.x - input.posX;
      const dyW = input.aimTargetWorld.y - input.posY;
      const dzW = input.aimTargetWorld.z - input.posZ;
      const cosR = Math.cos(input.rotY);
      const sinR = Math.sin(input.rotY);
      const localX = dxW * cosR - dzW * sinR;
      const localZ = dxW * sinR + dzW * cosR;
      _aimTargetLocal.set(localX, dyW, localZ);
      if (localZ > 0.2) {
        const chestPivotY = (input.isCrouching ? 0.96 : 1.35) * fig.baseScale;
        const dy = dyW - chestPivotY;
        const dzEff = Math.max(0.65, localZ - 0.14);
        const horizDist = Math.hypot(localX, dzEff);
        rawAimYaw = THREE.MathUtils.clamp(Math.atan2(localX, dzEff), -0.95, 0.95);
        rawAimPitch = THREE.MathUtils.clamp(-Math.atan2(dy, horizDist), -0.95, 0.95);
      } else {
        rawAimYaw = THREE.MathUtils.clamp(localX >= 0 ? 0.85 : -0.85, -0.85, 0.85);
        rawAimPitch = 0;
      }
    }
    const aimTrackRate = input.isAds ? 28 : 19;
    this.smoothAimPitch = THREE.MathUtils.damp(this.smoothAimPitch, rawAimPitch, aimTrackRate, safeDt);
    this.smoothAimYaw = THREE.MathUtils.damp(this.smoothAimYaw, rawAimYaw, aimTrackRate, safeDt);

    // 3. Determine active target state & smoothly damp state machine weights
    const isDead = input.action === 'dead';
    const isHurt = input.action === 'hurt';
    const isSlide = input.action === 'slide';
    const isDodge = input.action === 'dodge';
    const isBlock = input.action === 'block';
    const isMelee =
      input.action === 'light3' ||
      input.action === 'heavy' ||
      input.action === 'special' ||
      input.action === 'grab' ||
      (isKnife && (input.action === 'light1' || input.action === 'light2'));
    const isAir = !input.grounded || input.isParachuting || input.action === 'jump';
    const moving = horizSpeed > 0.38;

    const dampRate = isDead || isHurt || isSlide || isDodge ? 22 : 13;
    const dampW = (curr: number, active: boolean, rate = dampRate) =>
      THREE.MathUtils.damp(curr, active ? 1 : 0, rate, safeDt);

    this.wDead = dampW(this.wDead, isDead, 16);
    this.wHurt = dampW(this.wHurt, !isDead && isHurt, 22);
    this.wSlide = dampW(this.wSlide, !isDead && !isHurt && isSlide, 20);
    this.wDodge = dampW(this.wDodge, !isDead && !isHurt && isDodge, 22);
    this.wJump = dampW(this.wJump, !isDead && !isHurt && !isSlide && !isDodge && isAir, 14);
    this.wBlock = dampW(this.wBlock, !isDead && !isHurt && !isSlide && !isDodge && !isAir && isBlock, 16);
    this.wMelee = dampW(this.wMelee, !isDead && !isHurt && !isSlide && !isDodge && isMelee, 22);

    const locoFree = !isDead && !isHurt && !isSlide && !isDodge && !isAir && !isBlock;
    this.wCrouchWalk = dampW(this.wCrouchWalk, locoFree && input.isCrouching && moving, 13);
    this.wCrouchIdle = dampW(this.wCrouchIdle, locoFree && input.isCrouching && !moving, 13);
    this.wRun = dampW(this.wRun, locoFree && !input.isCrouching && isRun, 11);
    this.wWalk = dampW(this.wWalk, locoFree && !input.isCrouching && moving && !isRun, 14);
    this.wIdle = dampW(this.wIdle, locoFree && !input.isCrouching && !moving, 12);

    // Upper-body tactical overlays
    this.wAds = dampW(
      this.wAds,
      !isDead &&
        !isSlide &&
        !isDodge &&
        !isKnife &&
        !input.isParachuting &&
        !input.reloading &&
        !input.medkitActive &&
        (input.isAds || input.action === 'light1' || input.action === 'light2'),
      input.isAds ? 18 : 14
    );
    this.wReload = dampW(this.wReload, !isDead && input.reloading && !isKnife, 16);
    this.wMedkit = dampW(this.wMedkit, !isDead && input.medkitActive, 14);
    const canAimWeapon = !isDead && !isDodge && !isSlide && !isKnife && !input.isParachuting;
    const targetAimIk = !canAimWeapon
      ? 0
      : input.isAds
        ? 1.0
        : input.isAimingActive || input.action === 'light1' || input.action === 'light2'
          ? 1.0
          : isRun || input.reloading || input.medkitActive
            ? 0.18
            : 0.9;
    this.wAimIK = THREE.MathUtils.damp(this.wAimIK, targetAimIk, input.isAds ? 20 : 15, safeDt);

    // 4. Sample & blend motion-capture keyframe tracks
    zeroMocapPose(this.blendedPose);
    let totalW = 0;
    const addLayer = (clip: MocapClipId, t: number, looping: boolean, w: number) => {
      if (w <= 0.002) return;
      sampleMocapClip(clip, t, looping, this.tempPose);
      accumulateMocapPose(this.blendedPose, this.tempPose, w);
      totalW += w;
    };

    const breathT = (this.idleTime * 0.42) % 1;
    addLayer(isKnife ? 'idle_knife' : 'idle_rifle', breathT, true, this.wIdle);
    addLayer('walk_combat', this.stridePhase, true, this.wWalk);
    addLayer('sprint_tactical', this.stridePhase, true, this.wRun);
    addLayer('crouch_idle', breathT, true, this.wCrouchIdle);
    addLayer('crouch_walk', this.stridePhase, true, this.wCrouchWalk);
    addLayer('jump', 0, false, this.wJump);
    addLayer('slide', 0, false, this.wSlide);
    addLayer('dodge', 0, false, this.wDodge);
    addLayer('block', 0, false, this.wBlock);
    addLayer('hurt', 0, false, this.wHurt);
    addLayer('dead', 0, false, this.wDead);

    if (totalW > 0.001) {
      const inv = 1 / totalW;
      for (const key of Object.keys(this.blendedPose) as (keyof MocapPose)[]) {
        this.blendedPose[key] *= inv;
      }
    } else {
      sampleMocapClip(isKnife ? 'idle_knife' : 'idle_rifle', breathT, true, this.blendedPose);
    }

    const p = this.blendedPose;

    // 5. Directional Strafe & Backpedal Gait Projection (prevents moonwalking when strafing!)
    if (horizSpeed > 0.35 && (this.wWalk + this.wRun + this.wCrouchWalk) > 0.05) {
      const sinR = Math.sin(input.rotY);
      const cosR = Math.cos(input.rotY);
      // Character forward = (sinR, cosR), Character right/left = (cosR, -sinR)
      const fwdVel = (input.velX * sinR + input.velZ * cosR) / Math.max(0.5, horizSpeed);
      const sideVel = (input.velX * cosR - input.velZ * sinR) / Math.max(0.5, horizSpeed);
      const moveWeight = Math.min(1, this.wWalk + this.wRun + this.wCrouchWalk);
      const lZOrig = p.lFootZ;
      const rZOrig = p.rFootZ;
      p.lFootZ = THREE.MathUtils.lerp(lZOrig, lZOrig * fwdVel, moveWeight);
      p.rFootZ = THREE.MathUtils.lerp(rZOrig, rZOrig * fwdVel, moveWeight);
      p.lFootX += lZOrig * sideVel * 0.72 * moveWeight;
      p.rFootX += rZOrig * sideVel * 0.72 * moveWeight;
    }

    // 6. Upper-Body Tactical Overlays (ADS Shoulder Lock, Reload Choreography, Medkit, Melee)
    if (this.wAds > 0.01 && !isRun) {
      sampleMocapClip('ads_overlay', 0, false, this.overlayPose);
      const w = this.wAds * (1 - this.wReload * 0.7) * (1 - this.wMelee);
      p.spinePitch = THREE.MathUtils.lerp(p.spinePitch, this.overlayPose.spinePitch, w);
      p.spineYaw = THREE.MathUtils.lerp(p.spineYaw, this.overlayPose.spineYaw, w);
      p.headPitch = THREE.MathUtils.lerp(p.headPitch, this.overlayPose.headPitch, w);
      p.headYaw = THREE.MathUtils.lerp(p.headYaw, this.overlayPose.headYaw, w);
      p.headRoll = THREE.MathUtils.lerp(p.headRoll, this.overlayPose.headRoll, w);
      p.rHandX = THREE.MathUtils.lerp(p.rHandX, this.overlayPose.rHandX, w);
      p.rHandY = THREE.MathUtils.lerp(p.rHandY, this.overlayPose.rHandY, w);
      p.rHandZ = THREE.MathUtils.lerp(p.rHandZ, this.overlayPose.rHandZ, w);
      p.gunDirX = THREE.MathUtils.lerp(p.gunDirX, this.overlayPose.gunDirX, w);
      p.gunDirY = THREE.MathUtils.lerp(p.gunDirY, this.overlayPose.gunDirY, w);
      p.gunDirZ = THREE.MathUtils.lerp(p.gunDirZ, this.overlayPose.gunDirZ, w);
      p.gunRoll = THREE.MathUtils.lerp(p.gunRoll, this.overlayPose.gunRoll, w);
    }

    if (this.wReload > 0.01) {
      sampleMocapClip('reload', input.reloadProgress, false, this.overlayPose);
      const w = this.wReload;
      p.spineRoll = THREE.MathUtils.lerp(p.spineRoll, this.overlayPose.spineRoll, w);
      p.rHandX = THREE.MathUtils.lerp(p.rHandX, this.overlayPose.rHandX, w);
      p.rHandY = THREE.MathUtils.lerp(p.rHandY, this.overlayPose.rHandY, w);
      p.rHandZ = THREE.MathUtils.lerp(p.rHandZ, this.overlayPose.rHandZ, w);
      p.gunDirX = THREE.MathUtils.lerp(p.gunDirX, this.overlayPose.gunDirX, w);
      p.gunDirY = THREE.MathUtils.lerp(p.gunDirY, this.overlayPose.gunDirY, w);
      p.gunDirZ = THREE.MathUtils.lerp(p.gunDirZ, this.overlayPose.gunDirZ, w);
      p.gunRoll = THREE.MathUtils.lerp(p.gunRoll, this.overlayPose.gunRoll, w);
      p.supportIkWeight = THREE.MathUtils.lerp(p.supportIkWeight, this.overlayPose.supportIkWeight, w);
      p.lHandFreeX = THREE.MathUtils.lerp(p.lHandFreeX, this.overlayPose.lHandFreeX, w);
      p.lHandFreeY = THREE.MathUtils.lerp(p.lHandFreeY, this.overlayPose.lHandFreeY, w);
      p.lHandFreeZ = THREE.MathUtils.lerp(p.lHandFreeZ, this.overlayPose.lHandFreeZ, w);
    }

    if (this.wMedkit > 0.01) {
      sampleMocapClip('medkit', (input.medkitProgress * 2) % 1, true, this.overlayPose);
      const w = this.wMedkit;
      p.spinePitch = THREE.MathUtils.lerp(p.spinePitch, this.overlayPose.spinePitch, w);
      p.headPitch = THREE.MathUtils.lerp(p.headPitch, this.overlayPose.headPitch, w);
      p.rHandX = THREE.MathUtils.lerp(p.rHandX, this.overlayPose.rHandX, w);
      p.rHandY = THREE.MathUtils.lerp(p.rHandY, this.overlayPose.rHandY, w);
      p.rHandZ = THREE.MathUtils.lerp(p.rHandZ, this.overlayPose.rHandZ, w);
      p.gunDirX = THREE.MathUtils.lerp(p.gunDirX, this.overlayPose.gunDirX, w);
      p.gunDirY = THREE.MathUtils.lerp(p.gunDirY, this.overlayPose.gunDirY, w);
      p.gunDirZ = THREE.MathUtils.lerp(p.gunDirZ, this.overlayPose.gunDirZ, w);
      p.supportIkWeight = THREE.MathUtils.lerp(p.supportIkWeight, 0, w);
      p.lHandFreeX = THREE.MathUtils.lerp(p.lHandFreeX, this.overlayPose.lHandFreeX, w);
      p.lHandFreeY = THREE.MathUtils.lerp(p.lHandFreeY, this.overlayPose.lHandFreeY, w);
      p.lHandFreeZ = THREE.MathUtils.lerp(p.lHandFreeZ, this.overlayPose.lHandFreeZ, w);
    }

    if (this.wMelee > 0.01) {
      const dur = input.action === 'heavy' ? 0.42 : input.action === 'special' ? 0.65 : 0.28;
      const mp = Math.min(1, input.animTime / dur);
      sampleMocapClip('melee', mp, false, this.overlayPose);
      const w = this.wMelee;
      p.spineYaw = THREE.MathUtils.lerp(p.spineYaw, this.overlayPose.spineYaw, w);
      p.spinePitch = THREE.MathUtils.lerp(p.spinePitch, this.overlayPose.spinePitch, w);
      p.rHandX = THREE.MathUtils.lerp(p.rHandX, this.overlayPose.rHandX, w);
      p.rHandY = THREE.MathUtils.lerp(p.rHandY, this.overlayPose.rHandY, w);
      p.rHandZ = THREE.MathUtils.lerp(p.rHandZ, this.overlayPose.rHandZ, w);
      p.gunDirX = THREE.MathUtils.lerp(p.gunDirX, this.overlayPose.gunDirX, w);
      p.gunDirY = THREE.MathUtils.lerp(p.gunDirY, this.overlayPose.gunDirY, w);
      p.gunDirZ = THREE.MathUtils.lerp(p.gunDirZ, this.overlayPose.gunDirZ, w);
      p.supportIkWeight = THREE.MathUtils.lerp(p.supportIkWeight, 0, w);
      p.lHandFreeX = THREE.MathUtils.lerp(p.lHandFreeX, this.overlayPose.lHandFreeX, w);
      p.lHandFreeY = THREE.MathUtils.lerp(p.lHandFreeY, this.overlayPose.lHandFreeY, w);
      p.lHandFreeZ = THREE.MathUtils.lerp(p.lHandFreeZ, this.overlayPose.lHandFreeZ, w);
    }

    // 7. Lower-Body Terrain Grounding & Slope Foot IK (LOD 0 only)
    let pelvisGroundAdjust = 0;
    let lFootWorldOffsetY = 0;
    let rFootWorldOffsetY = 0;
    let lSlopePitch = 0;
    let rSlopePitch = 0;

    const footIkActive = lodLevel === 0 && input.grounded && !isDead && !isSlide && !isDodge && input.groundSampler;
    if (footIkActive && input.groundSampler) {
      const sinR = Math.sin(input.rotY);
      const cosR = Math.cos(input.rotY);
      const s = fig.baseScale;

      const lWx = input.posX + (p.lFootX * cosR + p.lFootZ * sinR) * s;
      const lWz = input.posZ + (-p.lFootX * sinR + p.lFootZ * cosR) * s;
      const rWx = input.posX + (p.rFootX * cosR + p.rFootZ * sinR) * s;
      const rWz = input.posZ + (-p.rFootX * sinR + p.rFootZ * cosR) * s;

      const gLeft = input.groundSampler(lWx, lWz);
      const gRight = input.groundSampler(rWx, rWz);

      const dLeft = THREE.MathUtils.clamp(gLeft - input.posY, -0.32, 0.24);
      const dRight = THREE.MathUtils.clamp(gRight - input.posY, -0.32, 0.24);

      // Lower pelvis toward the lowest planted foot so the leg reaches without hovering
      const lowerDrop = Math.min(dLeft * p.lFootPlant, dRight * p.rFootPlant);
      const targetPelvisOffset = THREE.MathUtils.clamp(lowerDrop, -0.28, 0.12);
      this.smoothPelvisGroundOffset = THREE.MathUtils.damp(
        this.smoothPelvisGroundOffset,
        targetPelvisOffset,
        16,
        safeDt
      );
      pelvisGroundAdjust = this.smoothPelvisGroundOffset;
      lFootWorldOffsetY = dLeft * p.lFootPlant;
      rFootWorldOffsetY = dRight * p.rFootPlant;

      // Sample toe vs heel height to align boot soles flush with slopes
      const probe = 0.12;
      const lSlope = Math.atan2(
        input.groundSampler(lWx + sinR * probe, lWz + cosR * probe) -
          input.groundSampler(lWx - sinR * probe, lWz - cosR * probe),
        probe * 2
      );
      const rSlope = Math.atan2(
        input.groundSampler(rWx + sinR * probe, rWz + cosR * probe) -
          input.groundSampler(rWx - sinR * probe, rWz - cosR * probe),
        probe * 2
      );
      this.smoothLFootSlope = THREE.MathUtils.damp(
        this.smoothLFootSlope,
        THREE.MathUtils.clamp(-lSlope, -0.45, 0.45) * p.lFootPlant,
        14,
        safeDt
      );
      this.smoothRFootSlope = THREE.MathUtils.damp(
        this.smoothRFootSlope,
        THREE.MathUtils.clamp(-rSlope, -0.45, 0.45) * p.rFootPlant,
        14,
        safeDt
      );
      lSlopePitch = this.smoothLFootSlope;
      rSlopePitch = this.smoothRFootSlope;
    } else {
      this.smoothPelvisGroundOffset = THREE.MathUtils.damp(this.smoothPelvisGroundOffset, 0, 12, safeDt);
      this.smoothLFootSlope = THREE.MathUtils.damp(this.smoothLFootSlope, 0, 12, safeDt);
      this.smoothRFootSlope = THREE.MathUtils.damp(this.smoothRFootSlope, 0, 12, safeDt);
    }

    // 8. Apply Pelvis, Spine, and Head Transforms (cohesive upper-body aim IK)
    const pelvisLookDrop = Math.max(0, this.smoothAimPitch) * 0.032 * this.wAimIK;
    const pelvisY =
      Math.max(0.22, p.pelvisY + pelvisGroundAdjust - pelvisLookDrop + landComp * 0.14) * fig.baseScale;
    fig.hips.position.set(p.pelvisOffsetX * fig.baseScale, pelvisY, p.pelvisOffsetZ * fig.baseScale);

    const dodgeSpin = isDodge ? input.animTime * 16 : 0;
    const pelvisAimPitch = this.smoothAimPitch * 0.08 * this.wAimIK;
    fig.hips.rotation.set(
      p.pelvisPitch + pelvisAimPitch + dodgeSpin,
      p.pelvisYaw,
      p.pelvisRoll + turnBank * 0.25,
      'YXZ'
    );

    // Distribute camera aimPitch & aimYaw cohesively across spine (52% pitch, 62% yaw) & head (44% pitch, 38% yaw)
    // Positive X rotation tilts +Z downward; negative X tilts +Z upward.
    const adsStability = 1 - this.wAds * 0.45;
    const aimSpinePitch = this.smoothAimPitch * 0.52 * this.wAimIK * (1 - this.wDead);
    const aimSpineYaw = THREE.MathUtils.clamp(this.smoothAimYaw, -0.65, 0.65) * 0.62 * this.wAimIK * (1 - this.wDead);
    const aimHeadPitch = this.smoothAimPitch * 0.44 * (1 - this.wDead);
    const aimHeadYaw =
      THREE.MathUtils.clamp(this.smoothAimYaw - aimSpineYaw, -0.78, 0.78) * (1 - this.wDead);

    fig.torso.rotation.set(
      p.spinePitch + aimSpinePitch + landComp * 0.24 * adsStability - recoilVal * (0.055 * adsStability),
      p.spineYaw + aimSpineYaw,
      p.spineRoll + turnBank * 0.75 * adsStability,
      'YXZ'
    );
    fig.head.rotation.set(
      p.headPitch + aimHeadPitch,
      p.headYaw + aimHeadYaw,
      p.headRoll - turnBank * 0.3 * adsStability,
      'YXZ'
    );

    const s = fig.baseScale;
    const hipsBaseY = fig.hips.position.y / s;

    // LOD 2 (>= 42m): Bypass all expensive 2-bone IK solvers & reload hardware sync; apply fast direct Euler pose
    if (lodLevel >= 2) {
      if (this.wDead >= 0.85) {
        fig.leftLeg.rotation.set(0, 0, 0);
        fig.rightLeg.rotation.set(0, 0, 0);
        fig.leftKnee.rotation.set(0.22, 0, 0);
        fig.rightKnee.rotation.set(0.34, 0, 0);
      } else {
        const lSwing = THREE.MathUtils.clamp(-p.lFootZ * 1.35, -1.05, 1.05);
        const rSwing = THREE.MathUtils.clamp(-p.rFootZ * 1.35, -1.05, 1.05);
        fig.leftLeg.rotation.set(lSwing, 0, 0);
        fig.rightLeg.rotation.set(rSwing, 0, 0);
        fig.leftKnee.rotation.set(Math.max(0.08, -lSwing * 0.65 + (input.isCrouching ? 0.95 : 0.14)), 0, 0);
        fig.rightKnee.rotation.set(Math.max(0.08, -rSwing * 0.65 + (input.isCrouching ? 0.95 : 0.14)), 0, 0);
        if (fig.leftFoot) fig.leftFoot.rotation.set(0, 0, 0);
        if (fig.rightFoot) fig.rightFoot.rotation.set(0, 0, 0);
      }
      fig.rightArm.rotation.set(-1.12 + this.smoothAimPitch * 0.45, 0, 0.14);
      fig.rightForearm.rotation.set(-0.55, 0, 0);
      fig.leftArm.rotation.set(-0.98 + this.smoothAimPitch * 0.45, 0, isKnife ? 0.24 : -0.32);
      fig.leftForearm.rotation.set(-0.82, 0, isKnife ? 0 : -0.24);
      fig.weaponPivot.rotation.set(isKnife ? 0.35 : 1.54, 0, 0);
      fig.slashTrail.visible = false;
      return;
    }

    // 9. Solve Lower-Body 2-Bone Leg IK + Ankle Articulation
    _lFootTarget.set(
      p.lFootX,
      Math.min(-0.3, p.lFootY + (lFootWorldOffsetY - (hipsBaseY - p.pelvisY)) + SOLE_TO_ANKLE),
      p.lFootZ
    );
    _rFootTarget.set(
      p.rFootX,
      Math.min(-0.3, p.rFootY + (rFootWorldOffsetY - (hipsBaseY - p.pelvisY)) + SOLE_TO_ANKLE),
      p.rFootZ
    );

    // Knee forward poles slightly angled outward for athletic tactical stance
    _lKneePole.set(-0.18, 0.12, 1.0);
    _rKneePole.set(0.18, 0.12, 1.0);

    if (this.wDead < 0.85) {
      solveTwoBoneIK(fig.leftLeg, fig.leftKnee, _lHipPos, _lFootTarget, _lKneePole, LEG_L1, LEG_L2, 'leg');
      solveTwoBoneIK(fig.rightLeg, fig.rightKnee, _rHipPos, _rFootTarget, _rKneePole, LEG_L1, LEG_L2, 'leg');

      // Compensate foot world pitch so boot sole sits flat on ground/slope or follows stride heel-toe arc
      if (fig.leftFoot) {
        _eulerScratch.setFromQuaternion(fig.leftLeg.quaternion, 'YXZ');
        const legCumPitch = _eulerScratch.x;
        _eulerScratch.setFromQuaternion(fig.leftKnee.quaternion, 'YXZ');
        const kneePitch = _eulerScratch.x;
        fig.leftFoot.rotation.x = -(legCumPitch + kneePitch + p.pelvisPitch) + p.lFootPitch + lSlopePitch;
      }
      if (fig.rightFoot) {
        _eulerScratch.setFromQuaternion(fig.rightLeg.quaternion, 'YXZ');
        const legCumPitch = _eulerScratch.x;
        _eulerScratch.setFromQuaternion(fig.rightKnee.quaternion, 'YXZ');
        const kneePitch = _eulerScratch.x;
        fig.rightFoot.rotation.x = -(legCumPitch + kneePitch + p.pelvisPitch) + p.rFootPitch + rSlopePitch;
      }
    } else {
      fig.leftLeg.rotation.set(0, 0, 0);
      fig.rightLeg.rotation.set(0, 0, 0);
      fig.leftKnee.rotation.set(0.22, 0, 0);
      fig.rightKnee.rotation.set(0.34, 0, 0);
    }

    // 9b. Animate physical weapon magazine & charging handle during reload
    const activeMag = !isKnife ? fig.magazines?.[input.weaponSlot] : undefined;
    const activeCharge = !isKnife ? fig.chargingHandles?.[input.weaponSlot] : undefined;
    const isDry = input.isDryReload ?? true;
    animateReloadHardware(
      activeMag,
      activeCharge,
      input.reloading && !isKnife && !isDead,
      input.reloadProgress,
      isDry,
      this.reloadImpulses
    );
    const magSlam = this.reloadImpulses.magSlam * this.wReload;
    const boltSlam = this.reloadImpulses.boltSlam * this.wReload;
    if (magSlam > 0.01) {
      fig.hips.position.y -= magSlam * 0.014 * s;
    }

    // 10. Upper-Body Dominant Arm IK + Shoulder-Pocket Stock Anchor + Crosshair Barrel Alignment + Support-Hand IK
    const recoilBackZ = recoilVal * (0.048 + this.wAds * 0.012);
    const recoilLiftY = recoilVal * (0.022 * (1 - this.wAds * 0.55));
    _rHandTarget.set(
      p.rHandX,
      p.rHandY + recoilLiftY - landComp * 0.03 * (1 - this.wAds * 0.65) + magSlam * 0.026,
      p.rHandZ - recoilBackZ + boltSlam * 0.018
    );

    // Tighten shoulder-pocket pivot toward eye-line cheek-weld when ADS is engaged
    _shoulderPocket.copy(_shoulderPocketHip).lerp(_shoulderPocketAds, this.wAds);

    // Pivot trigger hand around shoulder pocket by residual pitch/yaw so rifle stock never floats away from chest
    const remPitch = this.smoothAimPitch * 0.44 * this.wAimIK;
    const remYaw = (this.smoothAimYaw - aimSpineYaw) * 0.42 * this.wAimIK;
    if (!isKnife && this.wAimIK > 0.02) {
      _rHandTarget.sub(_shoulderPocket);
      _qTilt.setFromAxisAngle(_axisX, remPitch * 0.78);
      _qYaw.setFromAxisAngle(_axisY, remYaw);
      _rHandTarget.applyQuaternion(_qTilt).applyQuaternion(_qYaw).add(_shoulderPocket);
    }

    // Rotate elbow poles with residual elevation so elbows tuck naturally when aiming steeply up or down
    _qTilt.setFromAxisAngle(_axisX, remPitch * 0.72);
    _rElbowPole.copy(_rElbowPoleBase).applyQuaternion(_qTilt);
    _lElbowPole.copy(_lElbowPoleBase).applyQuaternion(_qTilt);

    solveTwoBoneIK(fig.rightArm, fig.rightForearm, _rShoulderPos, _rHandTarget, _rElbowPole, ARM_L1, R_ARM_L2, 'arm');

    // Align weapon barrel accurately onto 3D crosshair target in torso space (LOD 0 only)
    _gunFwd.set(p.gunDirX, p.gunDirY, p.gunDirZ).normalize();
    if (
      lodLevel === 0 &&
      input.hasAimTarget &&
      input.aimTargetWorld &&
      _aimTargetLocal.z > 0.6 &&
      !isKnife &&
      this.wAimIK > 0.02 &&
      this.wReload < 0.8 &&
      this.wMedkit < 0.8
    ) {
      _hipsInv.copy(fig.hips.quaternion).invert();
      _torsoInv.copy(fig.torso.quaternion).invert();
      _aimTargetInTorso
        .copy(_aimTargetLocal)
        .sub(fig.hips.position)
        .divideScalar(s)
        .applyQuaternion(_hipsInv)
        .sub(fig.torso.position)
        .applyQuaternion(_torsoInv);

      _exactGunFwd.subVectors(_aimTargetInTorso, _rHandTarget);
      if (_exactGunFwd.lengthSq() > 0.09) {
        _exactGunFwd.normalize();
        const alignW = Math.min(
          1,
          this.wAimIK * (1 - this.wRun * (0.78 * (1 - this.wAds))) * (1 - this.wReload) * (1 - this.wMedkit)
        );
        _gunFwd.lerp(_exactGunFwd, alignW).normalize();
      }
      _qTilt.setFromAxisAngle(_axisX, -recoilVal * (0.12 - this.wAds * 0.045));
      _gunFwd.applyQuaternion(_qTilt);
      _qRoll.setFromAxisAngle(_axisZ, p.gunRoll);
      _gunUp.set(0, 1, 0).applyQuaternion(_qTilt).applyQuaternion(_qRoll);
    } else if (!isKnife) {
      const gunPitch = remPitch * (1 - this.wRun * 0.85) - recoilVal * 0.12 - magSlam * 0.07 + boltSlam * 0.045;
      _qTilt.setFromAxisAngle(_axisX, gunPitch);
      _gunFwd.applyQuaternion(_qTilt);
      _qRoll.setFromAxisAngle(_axisZ, p.gunRoll + magSlam * 0.06);
      _gunUp.set(0, 1, 0).applyQuaternion(_qTilt).applyQuaternion(_qRoll);
    } else {
      _gunFwd.set(p.gunDirX, p.gunDirY, p.gunDirZ).normalize();
      _gunUp.set(0, 1, 0);
    }

    alignWeaponInTorsoSpace(fig.rightArm, fig.rightForearm, fig.weaponPivot, _gunFwd, _gunUp);

    // Solve Left Support Hand IK: lock onto weapon foregrip, sync dynamically to live magazine/bolt during reload, or free pose
    const foregripZ = input.weaponSlot === 'sniper' ? 0.25 : 0.23;
    _foregripLocal.set(0, 0.01, foregripZ);
    weaponLocalToTorso(_foregripLocal, fig.weaponPivot, fig.rightForearm, fig.rightArm, _foregripInTorso);

    if (p.supportIkWeight > 0.01) {
      _lHandTarget.set(p.lHandFreeX, p.lHandFreeY, p.lHandFreeZ).lerp(_foregripInTorso, p.supportIkWeight);
    } else {
      _lHandTarget.set(p.lHandFreeX, p.lHandFreeY, p.lHandFreeZ);
    }

    if (this.wReload > 0.01 && !isKnife && activeMag) {
      _magGrabInWeapon
        .copy(_magGrabLocal)
        .applyQuaternion(activeMag.quaternion)
        .add(activeMag.position);
      weaponLocalToTorso(_magGrabInWeapon, fig.weaponPivot, fig.rightForearm, fig.rightArm, _magGrabInTorso);

      if (activeCharge) {
        _chargeGrabInWeapon.copy(_chargeGrabLocal).add(activeCharge.position);
      } else {
        _chargeGrabInWeapon.set(-0.04, 0.088, -0.036);
      }
      weaponLocalToTorso(_chargeGrabInWeapon, fig.weaponPivot, fig.rightForearm, fig.rightArm, _chargeGrabInTorso);

      const rt = input.reloadProgress;
      if (isDry) {
        if (rt < 0.12) {
          _reloadHandTarget.copy(_foregripInTorso).lerp(_magGrabInTorso, THREE.MathUtils.smoothstep(rt, 0.02, 0.12));
        } else if (rt < 0.28) {
          _reloadHandTarget.copy(_magGrabInTorso);
        } else if (rt < 0.36) {
          _reloadHandTarget.copy(_magGrabInTorso).lerp(_pouchInTorso, THREE.MathUtils.smoothstep(rt, 0.28, 0.35));
        } else if (rt < 0.44) {
          _reloadHandTarget.copy(_pouchInTorso).lerp(_magGrabInTorso, THREE.MathUtils.smoothstep(rt, 0.36, 0.44));
        } else if (rt < 0.64) {
          _reloadHandTarget.copy(_magGrabInTorso);
        } else if (rt < 0.72) {
          _reloadHandTarget.copy(_magGrabInTorso).lerp(_chargeGrabInTorso, THREE.MathUtils.smoothstep(rt, 0.64, 0.72));
        } else if (rt < 0.87) {
          _reloadHandTarget.copy(_chargeGrabInTorso);
        } else {
          _reloadHandTarget.copy(_chargeGrabInTorso).lerp(_foregripInTorso, THREE.MathUtils.smoothstep(rt, 0.87, 0.99));
        }
      } else {
        if (rt < 0.15) {
          _reloadHandTarget.copy(_foregripInTorso).lerp(_magGrabInTorso, THREE.MathUtils.smoothstep(rt, 0.02, 0.15));
        } else if (rt < 0.36) {
          _reloadHandTarget.copy(_magGrabInTorso);
        } else if (rt < 0.46) {
          _reloadHandTarget.copy(_magGrabInTorso).lerp(_pouchInTorso, THREE.MathUtils.smoothstep(rt, 0.36, 0.45));
        } else if (rt < 0.54) {
          _reloadHandTarget.copy(_pouchInTorso).lerp(_magGrabInTorso, THREE.MathUtils.smoothstep(rt, 0.46, 0.54));
        } else if (rt < 0.78) {
          _reloadHandTarget.copy(_magGrabInTorso);
        } else {
          _reloadHandTarget.copy(_magGrabInTorso).lerp(_foregripInTorso, THREE.MathUtils.smoothstep(rt, 0.78, 0.98));
        }
      }
      _lHandTarget.lerp(_reloadHandTarget, this.wReload);
    }

    solveTwoBoneIK(fig.leftArm, fig.leftForearm, _lShoulderPos, _lHandTarget, _lElbowPole, ARM_L1, L_ARM_L2, 'arm');

    // 11. Slash Arc VFX & Living Human Micro-Motion (LOD 0 only for facial/breathing detail)
    const showSlash =
      this.wMelee > 0.25 &&
      (input.action === 'light3' || input.action === 'heavy' || input.action === 'special') &&
      input.animTime > 0.08 &&
      input.animTime < 0.34;
    fig.slashTrail.visible = showSlash;
    if (showSlash) {
      fig.slashTrail.rotation.z = 0.25;
      fig.slashTrail.rotation.y = input.action === 'special' ? input.animTime * 8 : 0;
      (fig.slashTrail.material as THREE.MeshBasicMaterial).opacity = 0.78;
    }

    if (!isDead && lodLevel === 0) {
      const breath = 1 + Math.sin(this.idleTime * 2.3) * 0.016;
      fig.torso.scale.z = THREE.MathUtils.lerp(fig.torso.scale.z, breath, Math.min(1, safeDt * 14));
      if (fig.eyelids) {
        const cycle = this.idleTime % 3.8;
        const targetLidX = cycle > 3.68 ? 0.18 : -0.58;
        fig.eyelids[0].rotation.x = THREE.MathUtils.lerp(fig.eyelids[0].rotation.x, targetLidX, Math.min(1, safeDt * 32));
        fig.eyelids[1].rotation.x = fig.eyelids[0].rotation.x;
      }
    }
  }
}

const _fpReloadImpulses = { magSlam: 0, boltSlam: 0 };

/**
 * First-person viewmodel IK & motion-capture spring controller for fluid ADS,
 * sprint-to-fire transitions, hand-to-magazine reload choreography, and landing compression.
 */
export function updateFirstPersonRigIK(
  rig: FirstPersonRig,
  input: {
    dt: number;
    animTime: number;
    horizSpeed: number;
    grounded: boolean;
    isAds: boolean;
    isSprinting: boolean;
    isCrouching: boolean;
    reloading: boolean;
    reloadProgress: number;
    isDryReload?: boolean;
    weaponSlot: WeaponSlotId;
  }
): void {
  const dt = Math.min(0.05, Math.max(0.001, input.dt));
  const isKnife = input.weaponSlot === 'knife';

  rig.recoilOffset = Math.max(0, rig.recoilOffset - dt * 0.45);
  rig.recoilRot = Math.max(0, rig.recoilRot - dt * 0.9);
  rig.swayX = THREE.MathUtils.damp(rig.swayX, 0, 12, dt);
  rig.swayY = THREE.MathUtils.damp(rig.swayY, 0, 12, dt);
  if (rig.knifeSwingTimer > 0) {
    rig.knifeSwingTimer = Math.max(0, rig.knifeSwingTimer - dt);
  }

  const isDry = input.isDryReload ?? true;
  const activeMag = !isKnife ? rig.magazines[input.weaponSlot] : undefined;
  const activeCharge = !isKnife ? rig.chargingHandles[input.weaponSlot] : undefined;
  animateReloadHardware(activeMag, activeCharge, input.reloading && !isKnife, input.reloadProgress, isDry, _fpReloadImpulses);

  const magSlam = input.reloading ? _fpReloadImpulses.magSlam : 0;
  const boltSlam = input.reloading ? _fpReloadImpulses.boltSlam : 0;
  const targetReloadTilt = input.reloading ? Math.sin(input.reloadProgress * Math.PI) * 0.72 : 0;
  rig.reloadTilt = THREE.MathUtils.damp(rig.reloadTilt, targetReloadTilt, 16, dt);

  const strideFreq = input.isSprinting ? 13.0 : 9.0;
  const bobAmp =
    input.horizSpeed > 0.5 && input.grounded
      ? (input.isAds ? 0.003 : input.isSprinting ? 0.018 : 0.011)
      : 0.0025;
  const bobY = Math.sin(input.animTime * strideFreq * 2) * bobAmp;
  const bobX = Math.cos(input.animTime * strideFreq) * bobAmp * 0.7;

  const targetX = (input.isAds ? 0.0 : input.isSprinting ? 0.14 : input.isCrouching ? 0.2 : 0.23) - rig.reloadTilt * 0.04;
  const targetY =
    (input.isAds ? -0.132 : input.isSprinting ? -0.25 : input.isCrouching ? -0.215 : -0.23) +
    bobY -
    rig.reloadTilt * 0.11 +
    magSlam * 0.022;
  const targetZ = (input.isAds ? -0.34 : -0.44) + rig.recoilOffset - boltSlam * 0.02;

  rig.gunPivot.position.x = THREE.MathUtils.damp(rig.gunPivot.position.x, targetX + bobX + rig.swayX, 18, dt);
  rig.gunPivot.position.y = THREE.MathUtils.damp(rig.gunPivot.position.y, targetY + rig.swayY, 18, dt);
  rig.gunPivot.position.z = THREE.MathUtils.damp(rig.gunPivot.position.z, targetZ, 22, dt);

  // Knife slash arc or firearm recoil + tactical sprint diagonal cant + reload mag-slap
  if (isKnife && rig.knifeSwingTimer > 0) {
    const kProg = 1 - rig.knifeSwingTimer / 0.28;
    const swing = Math.sin(kProg * Math.PI);
    rig.gunPivot.rotation.set(-swing * 1.15, swing * 0.85, -swing * 0.55);
    rig.gunPivot.position.z -= swing * 0.22;
  } else {
    const targetRotX =
      rig.recoilRot + rig.reloadTilt * 0.22 + magSlam * 0.08 - boltSlam * 0.055 - (input.isSprinting ? 0.18 : 0);
    const targetRotY = (input.isSprinting ? 0.58 : input.isAds ? 0 : 0.04) - rig.reloadTilt * 0.26;
    const targetRotZ = (input.isSprinting ? 0.44 : 0) + rig.reloadTilt * 0.72 + magSlam * 0.07 - rig.swayX * 0.6;
    rig.gunPivot.rotation.x = THREE.MathUtils.damp(rig.gunPivot.rotation.x, targetRotX, 18, dt);
    rig.gunPivot.rotation.y = THREE.MathUtils.damp(rig.gunPivot.rotation.y, targetRotY, 15, dt);
    rig.gunPivot.rotation.z = THREE.MathUtils.damp(rig.gunPivot.rotation.z, targetRotZ, 16, dt);
  }

  // First-Person Support Hand IK synced directly onto animated magazine, chest pouch, and bolt-release / charging handle
  if (rig.lArmGroup.visible) {
    if (input.reloading && activeMag) {
      const rt = input.reloadProgress;
      // Convert firearm-local (+X,+Y,+Z) into gunPivot-space (-X,+Y,-Z) because firearm group is rotated Y=PI
      _fpMagHand.set(-activeMag.position.x, activeMag.position.y - 0.085, -activeMag.position.z - 0.008);
      if (activeCharge) {
        _fpChargeHand.set(-activeCharge.position.x - 0.015, activeCharge.position.y, -activeCharge.position.z + 0.006);
      } else {
        _fpChargeHand.set(0.04, 0.088, 0.036);
      }

      if (isDry) {
        if (rt < 0.12) {
          _fpHandTarget.copy(_fpRestHand).lerp(_fpMagHand, THREE.MathUtils.smoothstep(rt, 0.02, 0.12));
        } else if (rt < 0.28) {
          _fpHandTarget.copy(_fpMagHand);
        } else if (rt < 0.36) {
          _fpHandTarget.copy(_fpMagHand).lerp(_fpPouchHand, THREE.MathUtils.smoothstep(rt, 0.28, 0.35));
        } else if (rt < 0.44) {
          _fpHandTarget.copy(_fpPouchHand).lerp(_fpMagHand, THREE.MathUtils.smoothstep(rt, 0.36, 0.44));
        } else if (rt < 0.64) {
          _fpHandTarget.copy(_fpMagHand);
        } else if (rt < 0.72) {
          _fpHandTarget.copy(_fpMagHand).lerp(_fpChargeHand, THREE.MathUtils.smoothstep(rt, 0.64, 0.72));
        } else if (rt < 0.87) {
          _fpHandTarget.copy(_fpChargeHand);
        } else {
          _fpHandTarget.copy(_fpChargeHand).lerp(_fpRestHand, THREE.MathUtils.smoothstep(rt, 0.87, 0.99));
        }
      } else {
        if (rt < 0.15) {
          _fpHandTarget.copy(_fpRestHand).lerp(_fpMagHand, THREE.MathUtils.smoothstep(rt, 0.02, 0.15));
        } else if (rt < 0.36) {
          _fpHandTarget.copy(_fpMagHand);
        } else if (rt < 0.46) {
          _fpHandTarget.copy(_fpMagHand).lerp(_fpPouchHand, THREE.MathUtils.smoothstep(rt, 0.36, 0.45));
        } else if (rt < 0.54) {
          _fpHandTarget.copy(_fpPouchHand).lerp(_fpMagHand, THREE.MathUtils.smoothstep(rt, 0.46, 0.54));
        } else if (rt < 0.78) {
          _fpHandTarget.copy(_fpMagHand);
        } else {
          _fpHandTarget.copy(_fpMagHand).lerp(_fpRestHand, THREE.MathUtils.smoothstep(rt, 0.78, 0.98));
        }
      }

      _fpArmDir.subVectors(_fpHandTarget, _fpShoulder).normalize();
      // Align lArmGroup -Y axis along _fpArmDir so lHand at (0, -0.38, 0) lands exactly at _fpHandTarget
      _fpArmY.copy(_fpArmDir).negate();
      _fpArmX.crossVectors(_worldUp, _fpArmY);
      if (_fpArmX.lengthSq() < 1e-5) _fpArmX.set(1, 0, 0);
      else _fpArmX.normalize();
      _fpArmZ.crossVectors(_fpArmX, _fpArmY).normalize();
      _fpMat4.makeBasis(_fpArmX, _fpArmY, _fpArmZ);
      _fpArmQuat.setFromRotationMatrix(_fpMat4);
      _fpArmPos.copy(_fpHandTarget).addScaledVector(_fpArmDir, -0.38);

      const blendK = 1 - Math.exp(-26 * dt);
      rig.lArmGroup.position.lerp(_fpArmPos, blendK);
      rig.lArmGroup.quaternion.slerp(_fpArmQuat, blendK);
    } else {
      const restK = 1 - Math.exp(-16 * dt);
      rig.lArmGroup.position.lerp(_fpRestPos, restK);
      rig.lArmGroup.quaternion.slerp(_fpRestQuat, restK);
    }
  }
}
