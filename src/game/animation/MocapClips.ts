export interface MocapPose {
  // Pelvis / Hips offsets (in character root space)
  pelvisY: number;
  pelvisOffsetX: number;
  pelvisOffsetZ: number;
  pelvisPitch: number;
  pelvisRoll: number;
  pelvisYaw: number;

  // Spine / Torso angles (additive on pelvis)
  spinePitch: number;
  spineYaw: number;
  spineRoll: number;

  // Head / Neck compensation & cheek weld
  headPitch: number;
  headYaw: number;
  headRoll: number;

  // Left Foot target in Hips space (standing rest: x=-0.125, y=-0.89, z=0)
  lFootX: number;
  lFootY: number;
  lFootZ: number;
  lFootPitch: number;
  lFootPlant: number; // 1 = firmly planted on ground (IK locks to surface), 0 = airborne swing

  // Right Foot target in Hips space (standing rest: x=+0.125, y=-0.89, z=0)
  rFootX: number;
  rFootY: number;
  rFootZ: number;
  rFootPitch: number;
  rFootPlant: number;

  // Dominant Right Hand grip target in Torso space (shoulder is at +0.255, +0.46, 0)
  rHandX: number;
  rHandY: number;
  rHandZ: number;

  // Desired Rifle Forward direction & Cant roll in Torso space
  gunDirX: number;
  gunDirY: number;
  gunDirZ: number;
  gunRoll: number;

  // Support (Left) Hand IK weight onto weapon foregrip (0..1)
  // When < 1, blends toward manual reload/melee target (lHandFreeX/Y/Z)
  supportIkWeight: number;
  lHandFreeX: number;
  lHandFreeY: number;
  lHandFreeZ: number;
}

export type MocapClipId =
  | 'idle_rifle'
  | 'idle_knife'
  | 'walk_combat'
  | 'sprint_tactical'
  | 'crouch_idle'
  | 'crouch_walk'
  | 'ads_overlay'
  | 'slide'
  | 'jump'
  | 'reload'
  | 'medkit'
  | 'dodge'
  | 'block'
  | 'melee'
  | 'hurt'
  | 'dead';

type KeyframeEntry = { t: number } & MocapPose;

const NEUTRAL: MocapPose = {
  pelvisY: 0.93,
  pelvisOffsetX: 0,
  pelvisOffsetZ: 0,
  pelvisPitch: 0,
  pelvisRoll: 0,
  pelvisYaw: 0,
  spinePitch: 0.04,
  spineYaw: 0.14,
  spineRoll: 0,
  headPitch: -0.02,
  headYaw: -0.14,
  headRoll: 0,
  lFootX: -0.135,
  lFootY: -0.89,
  lFootZ: 0.09,
  lFootPitch: 0,
  lFootPlant: 1,
  rFootX: 0.135,
  rFootY: -0.89,
  rFootZ: -0.09,
  rFootPitch: 0,
  rFootPlant: 1,
  rHandX: 0.085,
  rHandY: 0.29,
  rHandZ: 0.195,
  gunDirX: -0.16,
  gunDirY: -0.08,
  gunDirZ: 0.98,
  gunRoll: -0.05,
  supportIkWeight: 1,
  lHandFreeX: -0.16,
  lHandFreeY: 0.22,
  lHandFreeZ: 0.34,
};

function makeFrame(t: number, overrides: Partial<MocapPose>): KeyframeEntry {
  return { t, ...NEUTRAL, ...overrides };
}

/**
 * Authoritative biomechanical motion-capture keyframe tracks (normalized t in [0, 1]).
 * Values emulate optical mocap traits: pelvic double-bounce, counter-rotated thorax,
 * heel-strike -> mid-stance -> toe-off foot arcs, and tactical firearm ergonomics.
 */
const CLIPS: Record<MocapClipId, KeyframeEntry[]> = {
  // Subtle combat-ready breathing & weight shift
  idle_rifle: [
    makeFrame(0.0, {
      pelvisY: 0.925,
      pelvisOffsetX: -0.012,
      spinePitch: 0.05,
      spineYaw: 0.22,
      headYaw: -0.2,
      rHandX: 0.085,
      rHandY: 0.29,
      rHandZ: 0.19,
      gunDirX: -0.16,
      gunDirY: -0.12,
      gunDirZ: 0.98,
    }),
    makeFrame(0.5, {
      pelvisY: 0.935,
      pelvisOffsetX: 0.012,
      spinePitch: 0.035,
      spineYaw: 0.24,
      headYaw: -0.22,
      rHandX: 0.085,
      rHandY: 0.302,
      rHandZ: 0.198,
      gunDirX: -0.15,
      gunDirY: -0.1,
      gunDirZ: 0.98,
    }),
    makeFrame(1.0, {
      pelvisY: 0.925,
      pelvisOffsetX: -0.012,
      spinePitch: 0.05,
      spineYaw: 0.22,
      headYaw: -0.2,
      rHandX: 0.085,
      rHandY: 0.29,
      rHandZ: 0.19,
      gunDirX: -0.16,
      gunDirY: -0.12,
      gunDirZ: 0.98,
    }),
  ],

  idle_knife: [
    makeFrame(0.0, {
      pelvisY: 0.9,
      pelvisYaw: -0.22,
      spinePitch: 0.1,
      spineYaw: -0.18,
      headYaw: 0.32,
      lFootX: -0.15,
      lFootZ: 0.17,
      rFootX: 0.16,
      rFootZ: -0.17,
      rHandX: 0.22,
      rHandY: 0.2,
      rHandZ: 0.28,
      gunDirX: -0.2,
      gunDirY: 0.45,
      gunDirZ: 0.85,
      supportIkWeight: 0,
      lHandFreeX: -0.22,
      lHandFreeY: 0.28,
      lHandFreeZ: 0.34,
    }),
    makeFrame(0.5, {
      pelvisY: 0.915,
      pelvisYaw: -0.2,
      spinePitch: 0.08,
      spineYaw: -0.15,
      headYaw: 0.29,
      lFootX: -0.15,
      lFootZ: 0.17,
      rFootX: 0.16,
      rFootZ: -0.17,
      rHandX: 0.23,
      rHandY: 0.22,
      rHandZ: 0.29,
      gunDirX: -0.2,
      gunDirY: 0.48,
      gunDirZ: 0.85,
      supportIkWeight: 0,
      lHandFreeX: -0.21,
      lHandFreeY: 0.3,
      lHandFreeZ: 0.35,
    }),
    makeFrame(1.0, {
      pelvisY: 0.9,
      pelvisYaw: -0.22,
      spinePitch: 0.1,
      spineYaw: -0.18,
      headYaw: 0.32,
      lFootX: -0.15,
      lFootZ: 0.17,
      rFootX: 0.16,
      rFootZ: -0.17,
      rHandX: 0.22,
      rHandY: 0.2,
      rHandZ: 0.28,
      gunDirX: -0.2,
      gunDirY: 0.45,
      gunDirZ: 0.85,
      supportIkWeight: 0,
      lHandFreeX: -0.22,
      lHandFreeY: 0.28,
      lHandFreeZ: 0.34,
    }),
  ],

  // 8-phase human combat walk cycle (0=L heel strike, 0.25=L midstance, 0.5=R heel strike, 0.75=R midstance)
  walk_combat: [
    makeFrame(0.0, {
      pelvisY: 0.885,
      pelvisOffsetX: -0.015,
      pelvisYaw: 0.08,
      spineYaw: 0.08,
      spinePitch: 0.08,
      headYaw: -0.14,
      lFootX: -0.125,
      lFootY: -0.85,
      lFootZ: 0.28,
      lFootPitch: -0.26,
      lFootPlant: 0.9,
      rFootX: 0.125,
      rFootY: -0.84,
      rFootZ: -0.25,
      rFootPitch: 0.36,
      rFootPlant: 0.75,
      rHandX: 0.085,
      rHandY: 0.3,
      rHandZ: 0.2,
      gunDirX: -0.14,
      gunDirY: -0.03,
      gunDirZ: 0.99,
    }),
    makeFrame(0.125, {
      pelvisY: 0.875,
      pelvisOffsetX: -0.028,
      pelvisYaw: 0.05,
      spineYaw: 0.1,
      spinePitch: 0.09,
      headYaw: -0.13,
      lFootX: -0.125,
      lFootY: -0.875,
      lFootZ: 0.15,
      lFootPitch: 0.02,
      lFootPlant: 1.0,
      rFootX: 0.135,
      rFootY: -0.78,
      rFootZ: -0.24,
      rFootPitch: 0.48,
      rFootPlant: 0.05,
      rHandX: 0.085,
      rHandY: 0.295,
      rHandZ: 0.2,
      gunDirX: -0.14,
      gunDirY: -0.04,
      gunDirZ: 0.99,
    }),
    makeFrame(0.25, {
      pelvisY: 0.925,
      pelvisOffsetX: -0.024,
      pelvisYaw: 0.0,
      spineYaw: 0.12,
      spinePitch: 0.07,
      headYaw: -0.12,
      lFootX: -0.125,
      lFootY: -0.895,
      lFootZ: 0.0,
      lFootPitch: 0.0,
      lFootPlant: 1.0,
      rFootX: 0.135,
      rFootY: -0.68,
      rFootZ: -0.01,
      rFootPitch: 0.18,
      rFootPlant: 0.0,
      rHandX: 0.085,
      rHandY: 0.308,
      rHandZ: 0.205,
      gunDirX: -0.14,
      gunDirY: -0.02,
      gunDirZ: 0.99,
    }),
    makeFrame(0.375, {
      pelvisY: 0.91,
      pelvisOffsetX: -0.005,
      pelvisYaw: -0.05,
      spineYaw: 0.14,
      spinePitch: 0.08,
      headYaw: -0.1,
      lFootX: -0.125,
      lFootY: -0.88,
      lFootZ: -0.16,
      lFootPitch: 0.18,
      lFootPlant: 0.95,
      rFootX: 0.125,
      rFootY: -0.75,
      rFootZ: 0.22,
      rFootPitch: -0.28,
      rFootPlant: 0.0,
      rHandX: 0.085,
      rHandY: 0.304,
      rHandZ: 0.205,
      gunDirX: -0.14,
      gunDirY: -0.03,
      gunDirZ: 0.99,
    }),
    makeFrame(0.5, {
      pelvisY: 0.885,
      pelvisOffsetX: 0.015,
      pelvisYaw: -0.08,
      spineYaw: 0.16,
      spinePitch: 0.08,
      headYaw: -0.08,
      lFootX: -0.125,
      lFootY: -0.84,
      lFootZ: -0.25,
      lFootPitch: 0.36,
      lFootPlant: 0.75,
      rFootX: 0.125,
      rFootY: -0.85,
      rFootZ: 0.28,
      rFootPitch: -0.26,
      rFootPlant: 0.9,
      rHandX: 0.085,
      rHandY: 0.3,
      rHandZ: 0.2,
      gunDirX: -0.14,
      gunDirY: -0.03,
      gunDirZ: 0.99,
    }),
    makeFrame(0.625, {
      pelvisY: 0.875,
      pelvisOffsetX: 0.028,
      pelvisYaw: -0.05,
      spineYaw: 0.14,
      spinePitch: 0.09,
      headYaw: -0.1,
      lFootX: -0.135,
      lFootY: -0.78,
      lFootZ: -0.24,
      lFootPitch: 0.48,
      lFootPlant: 0.05,
      rFootX: 0.125,
      rFootY: -0.875,
      rFootZ: 0.15,
      rFootPitch: 0.02,
      rFootPlant: 1.0,
      rHandX: 0.085,
      rHandY: 0.295,
      rHandZ: 0.2,
      gunDirX: -0.14,
      gunDirY: -0.04,
      gunDirZ: 0.99,
    }),
    makeFrame(0.75, {
      pelvisY: 0.925,
      pelvisOffsetX: 0.024,
      pelvisYaw: 0.0,
      spineYaw: 0.12,
      spinePitch: 0.07,
      headYaw: -0.12,
      lFootX: -0.135,
      lFootY: -0.68,
      lFootZ: -0.01,
      lFootPitch: 0.18,
      lFootPlant: 0.0,
      rFootX: 0.125,
      rFootY: -0.895,
      rFootZ: 0.0,
      rFootPitch: 0.0,
      rFootPlant: 1.0,
      rHandX: 0.085,
      rHandY: 0.308,
      rHandZ: 0.205,
      gunDirX: -0.14,
      gunDirY: -0.02,
      gunDirZ: 0.99,
    }),
    makeFrame(0.875, {
      pelvisY: 0.91,
      pelvisOffsetX: 0.005,
      pelvisYaw: 0.05,
      spineYaw: 0.1,
      spinePitch: 0.08,
      headYaw: -0.13,
      lFootX: -0.125,
      lFootY: -0.75,
      lFootZ: 0.22,
      lFootPitch: -0.28,
      lFootPlant: 0.0,
      rFootX: 0.125,
      rFootY: -0.88,
      rFootZ: -0.16,
      rFootPitch: 0.18,
      rFootPlant: 0.95,
      rHandX: 0.085,
      rHandY: 0.304,
      rHandZ: 0.205,
      gunDirX: -0.14,
      gunDirY: -0.03,
      gunDirZ: 0.99,
    }),
    makeFrame(1.0, {
      pelvisY: 0.885,
      pelvisOffsetX: -0.015,
      pelvisYaw: 0.08,
      spineYaw: 0.08,
      spinePitch: 0.08,
      headYaw: -0.14,
      lFootX: -0.125,
      lFootY: -0.85,
      lFootZ: 0.28,
      lFootPitch: -0.26,
      lFootPlant: 0.9,
      rFootX: 0.125,
      rFootY: -0.84,
      rFootZ: -0.25,
      rFootPitch: 0.36,
      rFootPlant: 0.75,
      rHandX: 0.085,
      rHandY: 0.3,
      rHandZ: 0.2,
      gunDirX: -0.14,
      gunDirY: -0.03,
      gunDirZ: 0.99,
    }),
  ],

  // Athletic Tactical Sprint with diagonal low-port weapon carry & high knee drive
  sprint_tactical: [
    makeFrame(0.0, {
      pelvisY: 0.84,
      pelvisYaw: 0.14,
      spinePitch: 0.26,
      spineYaw: 0.04,
      headPitch: -0.22,
      headYaw: -0.12,
      lFootX: -0.12,
      lFootY: -0.79,
      lFootZ: 0.44,
      lFootPitch: -0.2,
      lFootPlant: 0.5,
      rFootX: 0.12,
      rFootY: -0.72,
      rFootZ: -0.44,
      rFootPitch: 0.55,
      rFootPlant: 0.0,
      rHandX: 0.14,
      rHandY: 0.22,
      rHandZ: 0.27,
      gunDirX: -0.64,
      gunDirY: 0.22,
      gunDirZ: 0.72,
      gunRoll: -0.32,
    }),
    makeFrame(0.25, {
      pelvisY: 0.885,
      pelvisYaw: 0.0,
      spinePitch: 0.24,
      spineYaw: 0.12,
      headPitch: -0.2,
      headYaw: -0.12,
      lFootX: -0.12,
      lFootY: -0.87,
      lFootZ: 0.02,
      lFootPitch: 0.05,
      lFootPlant: 1.0,
      rFootX: 0.13,
      rFootY: -0.48,
      rFootZ: 0.05,
      rFootPitch: 0.35,
      rFootPlant: 0.0,
      rHandX: 0.12,
      rHandY: 0.245,
      rHandZ: 0.28,
      gunDirX: -0.6,
      gunDirY: 0.26,
      gunDirZ: 0.74,
      gunRoll: -0.28,
    }),
    makeFrame(0.5, {
      pelvisY: 0.84,
      pelvisYaw: -0.14,
      spinePitch: 0.26,
      spineYaw: 0.2,
      headPitch: -0.22,
      headYaw: -0.1,
      lFootX: -0.12,
      lFootY: -0.72,
      lFootZ: -0.44,
      lFootPitch: 0.55,
      lFootPlant: 0.0,
      rFootX: 0.12,
      rFootY: -0.79,
      rFootZ: 0.44,
      rFootPitch: -0.2,
      rFootPlant: 0.5,
      rHandX: 0.13,
      rHandY: 0.22,
      rHandZ: 0.27,
      gunDirX: -0.64,
      gunDirY: 0.22,
      gunDirZ: 0.72,
      gunRoll: -0.32,
    }),
    makeFrame(0.75, {
      pelvisY: 0.885,
      pelvisYaw: 0.0,
      spinePitch: 0.24,
      spineYaw: 0.12,
      headPitch: -0.2,
      headYaw: -0.12,
      lFootX: -0.13,
      lFootY: -0.48,
      lFootZ: 0.05,
      lFootPitch: 0.35,
      lFootPlant: 0.0,
      rFootX: 0.12,
      rFootY: -0.87,
      rFootZ: 0.02,
      rFootPitch: 0.05,
      rFootPlant: 1.0,
      rHandX: 0.12,
      rHandY: 0.245,
      rHandZ: 0.28,
      gunDirX: -0.6,
      gunDirY: 0.26,
      gunDirZ: 0.74,
      gunRoll: -0.28,
    }),
    makeFrame(1.0, {
      pelvisY: 0.84,
      pelvisYaw: 0.14,
      spinePitch: 0.26,
      spineYaw: 0.04,
      headPitch: -0.22,
      headYaw: -0.12,
      lFootX: -0.12,
      lFootY: -0.79,
      lFootZ: 0.44,
      lFootPitch: -0.2,
      lFootPlant: 0.5,
      rFootX: 0.12,
      rFootY: -0.72,
      rFootZ: -0.44,
      rFootPitch: 0.55,
      rFootPlant: 0.0,
      rHandX: 0.14,
      rHandY: 0.22,
      rHandZ: 0.27,
      gunDirX: -0.64,
      gunDirY: 0.22,
      gunDirZ: 0.72,
      gunRoll: -0.32,
    }),
  ],

  crouch_idle: [
    makeFrame(0.0, {
      pelvisY: 0.58,
      spinePitch: 0.22,
      spineYaw: 0.2,
      headPitch: -0.18,
      headYaw: -0.18,
      lFootX: -0.15,
      lFootY: -0.54,
      lFootZ: 0.22,
      lFootPitch: 0.05,
      lFootPlant: 1,
      rFootX: 0.17,
      rFootY: -0.54,
      rFootZ: -0.16,
      rFootPitch: 0.48,
      rFootPlant: 1,
      rHandX: 0.08,
      rHandY: 0.31,
      rHandZ: 0.2,
      gunDirX: -0.14,
      gunDirY: -0.03,
      gunDirZ: 1.0,
    }),
    makeFrame(0.5, {
      pelvisY: 0.592,
      spinePitch: 0.2,
      spineYaw: 0.2,
      headPitch: -0.16,
      headYaw: -0.18,
      lFootX: -0.15,
      lFootY: -0.55,
      lFootZ: 0.22,
      lFootPitch: 0.05,
      lFootPlant: 1,
      rFootX: 0.17,
      rFootY: -0.55,
      rFootZ: -0.16,
      rFootPitch: 0.48,
      rFootPlant: 1,
      rHandX: 0.08,
      rHandY: 0.315,
      rHandZ: 0.205,
      gunDirX: -0.14,
      gunDirY: -0.02,
      gunDirZ: 1.0,
    }),
    makeFrame(1.0, {
      pelvisY: 0.58,
      spinePitch: 0.22,
      spineYaw: 0.2,
      headPitch: -0.18,
      headYaw: -0.18,
      lFootX: -0.15,
      lFootY: -0.54,
      lFootZ: 0.22,
      lFootPitch: 0.05,
      lFootPlant: 1,
      rFootX: 0.17,
      rFootY: -0.54,
      rFootZ: -0.16,
      rFootPitch: 0.48,
      rFootPlant: 1,
      rHandX: 0.08,
      rHandY: 0.31,
      rHandZ: 0.2,
      gunDirX: -0.14,
      gunDirY: -0.03,
      gunDirZ: 1.0,
    }),
  ],

  crouch_walk: [
    makeFrame(0.0, {
      pelvisY: 0.56,
      spinePitch: 0.26,
      spineYaw: 0.15,
      headPitch: -0.22,
      headYaw: -0.14,
      lFootX: -0.15,
      lFootY: -0.52,
      lFootZ: 0.28,
      lFootPitch: -0.1,
      lFootPlant: 0.9,
      rFootX: 0.16,
      rFootY: -0.51,
      rFootZ: -0.18,
      rFootPitch: 0.48,
      rFootPlant: 0.7,
      rHandX: 0.08,
      rHandY: 0.315,
      rHandZ: 0.2,
      gunDirX: -0.14,
      gunDirY: -0.02,
      gunDirZ: 1.0,
    }),
    makeFrame(0.25, {
      pelvisY: 0.585,
      spinePitch: 0.24,
      spineYaw: 0.18,
      headPitch: -0.2,
      headYaw: -0.16,
      lFootX: -0.15,
      lFootY: -0.55,
      lFootZ: 0.06,
      lFootPitch: 0.02,
      lFootPlant: 1.0,
      rFootX: 0.16,
      rFootY: -0.42,
      rFootZ: 0.02,
      rFootPitch: 0.3,
      rFootPlant: 0.0,
      rHandX: 0.08,
      rHandY: 0.32,
      rHandZ: 0.205,
      gunDirX: -0.14,
      gunDirY: -0.01,
      gunDirZ: 1.0,
    }),
    makeFrame(0.5, {
      pelvisY: 0.56,
      spinePitch: 0.26,
      spineYaw: 0.2,
      headPitch: -0.22,
      headYaw: -0.18,
      lFootX: -0.15,
      lFootY: -0.51,
      lFootZ: -0.18,
      lFootPitch: 0.48,
      lFootPlant: 0.7,
      rFootX: 0.16,
      rFootY: -0.52,
      rFootZ: 0.28,
      rFootPitch: -0.1,
      rFootPlant: 0.9,
      rHandX: 0.08,
      rHandY: 0.315,
      rHandZ: 0.2,
      gunDirX: -0.14,
      gunDirY: -0.02,
      gunDirZ: 1.0,
    }),
    makeFrame(0.75, {
      pelvisY: 0.585,
      spinePitch: 0.24,
      spineYaw: 0.18,
      headPitch: -0.2,
      headYaw: -0.16,
      lFootX: -0.15,
      lFootY: -0.42,
      lFootZ: 0.02,
      lFootPitch: 0.3,
      lFootPlant: 0.0,
      rFootX: 0.16,
      rFootY: -0.55,
      rFootZ: 0.06,
      rFootPitch: 0.02,
      rFootPlant: 1.0,
      rHandX: 0.08,
      rHandY: 0.32,
      rHandZ: 0.205,
      gunDirX: -0.14,
      gunDirY: -0.01,
      gunDirZ: 1.0,
    }),
    makeFrame(1.0, {
      pelvisY: 0.56,
      spinePitch: 0.26,
      spineYaw: 0.15,
      headPitch: -0.22,
      headYaw: -0.14,
      lFootX: -0.15,
      lFootY: -0.52,
      lFootZ: 0.28,
      lFootPitch: -0.1,
      lFootPlant: 0.9,
      rFootX: 0.16,
      rFootY: -0.51,
      rFootZ: -0.18,
      rFootPitch: 0.48,
      rFootPlant: 0.7,
      rHandX: 0.08,
      rHandY: 0.315,
      rHandZ: 0.2,
      gunDirX: -0.14,
      gunDirY: -0.02,
      gunDirZ: 1.0,
    }),
  ],

  // Squared shoulder-pocket ADS posture (applied as additive/weighted aim stance)
  ads_overlay: [
    makeFrame(0.0, {
      spinePitch: 0.08,
      spineYaw: 0.34,
      headPitch: 0.03,
      headYaw: -0.28,
      headRoll: -0.14, // natural cheek weld tilt onto stock
      rHandX: 0.056,
      rHandY: 0.378,
      rHandZ: 0.172,
      gunDirX: -0.11,
      gunDirY: 0.01,
      gunDirZ: 0.994,
      gunRoll: 0.0,
    }),
  ],

  // Dynamic tactical power slide
  slide: [
    makeFrame(0.0, {
      pelvisY: 0.42,
      pelvisPitch: -0.45,
      spinePitch: -0.18,
      spineYaw: 0.2,
      headPitch: 0.42,
      lFootX: -0.14,
      lFootY: -0.26,
      lFootZ: 0.72,
      lFootPitch: -0.35,
      lFootPlant: 0,
      rFootX: 0.2,
      rFootY: -0.3,
      rFootZ: -0.34,
      rFootPitch: 0.4,
      rFootPlant: 0,
      rHandX: 0.08,
      rHandY: 0.32,
      rHandZ: 0.21,
      gunDirX: -0.14,
      gunDirY: 0.05,
      gunDirZ: 0.99,
      gunRoll: -0.18,
    }),
  ],

  // Airborne / jump / parachute pose
  jump: [
    makeFrame(0.0, {
      pelvisY: 0.9,
      spinePitch: 0.12,
      headPitch: -0.08,
      lFootX: -0.14,
      lFootY: -0.58,
      lFootZ: 0.32,
      lFootPitch: 0.3,
      lFootPlant: 0,
      rFootX: 0.15,
      rFootY: -0.72,
      rFootZ: -0.24,
      rFootPitch: 0.38,
      rFootPlant: 0,
      rHandX: 0.14,
      rHandY: 0.26,
      rHandZ: 0.29,
      gunDirX: -0.08,
      gunDirY: -0.1,
      gunDirZ: 0.99,
      gunRoll: -0.12,
    }),
  ],

  // Multi-phase Tactical Reload Choreography (cant -> mag pull -> pouch fetch -> magwell slam -> bolt rack -> level)
  reload: [
    makeFrame(0.0, {
      spineRoll: -0.02,
      headPitch: 0.04,
      rHandX: 0.1,
      rHandY: 0.3,
      rHandZ: 0.25,
      gunDirX: -0.22,
      gunDirY: 0.18,
      gunDirZ: 0.96,
      gunRoll: 0.36,
      supportIkWeight: 1.0,
    }),
    makeFrame(0.18, {
      spineRoll: -0.07,
      headPitch: 0.14,
      headYaw: -0.1,
      rHandX: 0.095,
      rHandY: 0.325,
      rHandZ: 0.26,
      gunDirX: -0.34,
      gunDirY: 0.34,
      gunDirZ: 0.88,
      gunRoll: 0.64,
      supportIkWeight: 0.0,
    }),
    makeFrame(0.42, {
      spineRoll: -0.09,
      headPitch: 0.16,
      headYaw: -0.06,
      rHandX: 0.095,
      rHandY: 0.315,
      rHandZ: 0.255,
      gunDirX: -0.36,
      gunDirY: 0.38,
      gunDirZ: 0.85,
      gunRoll: 0.68,
      supportIkWeight: 0.0,
      lHandFreeX: -0.09,
      lHandFreeY: 0.11,
      lHandFreeZ: 0.21,
    }),
    makeFrame(0.66, {
      spineRoll: -0.04,
      headPitch: 0.1,
      rHandX: 0.095,
      rHandY: 0.345,
      rHandZ: 0.265,
      gunDirX: -0.26,
      gunDirY: 0.3,
      gunDirZ: 0.91,
      gunRoll: 0.52,
      supportIkWeight: 0.0,
    }),
    makeFrame(0.84, {
      spineRoll: 0.03,
      headPitch: 0.04,
      rHandX: 0.11,
      rHandY: 0.325,
      rHandZ: 0.245,
      gunDirX: -0.15,
      gunDirY: 0.18,
      gunDirZ: 0.97,
      gunRoll: 0.26,
      supportIkWeight: 0.0,
    }),
    makeFrame(1.0, {
      spineRoll: 0.0,
      headPitch: -0.02,
      rHandX: 0.09,
      rHandY: 0.29,
      rHandZ: 0.21,
      gunDirX: -0.14,
      gunDirY: -0.04,
      gunDirZ: 0.99,
      gunRoll: -0.02,
      supportIkWeight: 1.0,
    }),
  ],

  medkit: [
    makeFrame(0.0, {
      spinePitch: 0.24,
      headPitch: 0.3,
      rHandX: 0.04,
      rHandY: 0.22,
      rHandZ: 0.24,
      gunDirX: -0.75,
      gunDirY: -0.45,
      gunDirZ: 0.48,
      supportIkWeight: 0.0,
      lHandFreeX: 0.02,
      lHandFreeY: 0.25,
      lHandFreeZ: 0.26,
    }),
    makeFrame(0.5, {
      spinePitch: 0.28,
      headPitch: 0.34,
      rHandX: -0.02,
      rHandY: 0.25,
      rHandZ: 0.25,
      gunDirX: -0.75,
      gunDirY: -0.45,
      gunDirZ: 0.48,
      supportIkWeight: 0.0,
      lHandFreeX: 0.05,
      lHandFreeY: 0.21,
      lHandFreeZ: 0.27,
    }),
    makeFrame(1.0, {
      spinePitch: 0.24,
      headPitch: 0.3,
      rHandX: 0.04,
      rHandY: 0.22,
      rHandZ: 0.24,
      gunDirX: -0.75,
      gunDirY: -0.45,
      gunDirZ: 0.48,
      supportIkWeight: 0.0,
      lHandFreeX: 0.02,
      lHandFreeY: 0.25,
      lHandFreeZ: 0.26,
    }),
  ],

  dodge: [
    makeFrame(0.0, {
      pelvisY: 0.62,
      pelvisPitch: 0.55,
      spinePitch: 0.42,
      lFootX: -0.14,
      lFootY: -0.45,
      lFootZ: 0.25,
      lFootPlant: 0,
      rFootX: 0.14,
      rFootY: -0.45,
      rFootZ: 0.25,
      rFootPlant: 0,
      supportIkWeight: 0.7,
    }),
  ],

  block: [
    makeFrame(0.0, {
      pelvisY: 0.85,
      spinePitch: 0.1,
      spineYaw: -0.28,
      headYaw: 0.28,
      lFootX: -0.16,
      lFootY: -0.81,
      lFootZ: 0.2,
      lFootPlant: 1,
      rFootX: 0.16,
      rFootY: -0.81,
      rFootZ: -0.18,
      rFootPlant: 1,
      rHandX: 0.06,
      rHandY: 0.34,
      rHandZ: 0.3,
      gunDirX: -0.78,
      gunDirY: 0.35,
      gunDirZ: 0.5,
      supportIkWeight: 1.0,
    }),
  ],

  melee: [
    makeFrame(0.0, {
      spineYaw: -0.65,
      spinePitch: 0.1,
      rHandX: 0.34,
      rHandY: 0.46,
      rHandZ: 0.04,
      gunDirX: 0.25,
      gunDirY: 0.75,
      gunDirZ: 0.6,
      supportIkWeight: 0.0,
      lHandFreeX: -0.25,
      lHandFreeY: 0.28,
      lHandFreeZ: 0.3,
    }),
    makeFrame(0.45, {
      spineYaw: 0.78,
      spinePitch: 0.26,
      rHandX: -0.05,
      rHandY: 0.28,
      rHandZ: 0.46,
      gunDirX: -0.45,
      gunDirY: -0.15,
      gunDirZ: 0.88,
      supportIkWeight: 0.0,
      lHandFreeX: -0.32,
      lHandFreeY: 0.18,
      lHandFreeZ: 0.08,
    }),
    makeFrame(1.0, {
      spineYaw: 0.18,
      spinePitch: 0.08,
      rHandX: 0.16,
      rHandY: 0.25,
      rHandZ: 0.28,
      gunDirX: -0.15,
      gunDirY: 0.15,
      gunDirZ: 0.96,
      supportIkWeight: 0.0,
      lHandFreeX: -0.22,
      lHandFreeY: 0.25,
      lHandFreeZ: 0.28,
    }),
  ],

  hurt: [
    makeFrame(0.0, {
      spinePitch: -0.28,
      headPitch: -0.22,
      rHandX: 0.2,
      rHandY: 0.22,
      rHandZ: 0.22,
      gunDirX: -0.1,
      gunDirY: 0.35,
      gunDirZ: 0.92,
      supportIkWeight: 0.4,
      lHandFreeX: -0.28,
      lHandFreeY: 0.24,
      lHandFreeZ: 0.2,
    }),
  ],

  dead: [
    makeFrame(0.0, {
      pelvisY: 0.25,
      pelvisPitch: -1.55,
      spinePitch: 0,
      lFootPlant: 0,
      rFootPlant: 0,
      rHandX: 0.32,
      rHandY: 0.05,
      rHandZ: 0.15,
      supportIkWeight: 0.0,
      lHandFreeX: -0.34,
      lHandFreeY: 0.05,
      lHandFreeZ: 0.18,
    }),
  ],
};

function catmullRom(p0: number, p1: number, p2: number, p3: number, u: number): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * u +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * u3)
  );
}

const POSE_KEYS = Object.keys(NEUTRAL) as (keyof MocapPose)[];

/**
 * Samples a motion-capture keyframe track at normalized time `t ∈ [0, 1)`
 * using Catmull-Rom cubic spline interpolation into `out` (zero GC).
 */
export function sampleMocapClip(
  clipId: MocapClipId,
  normalizedTime: number,
  looping: boolean,
  out: MocapPose
): MocapPose {
  const frames = CLIPS[clipId];
  const n = frames.length;
  if (n === 1) {
    Object.assign(out, frames[0]);
    return out;
  }

  const t = looping
    ? ((normalizedTime % 1) + 1) % 1
    : Math.max(0, Math.min(1, normalizedTime));

  let i1 = 0;
  for (let i = 0; i < n - 1; i++) {
    if (t >= frames[i].t && t <= frames[i + 1].t) {
      i1 = i;
      break;
    }
    if (i === n - 2) i1 = i;
  }

  const i2 = Math.min(n - 1, i1 + 1);
  const f1 = frames[i1];
  const f2 = frames[i2];
  const span = Math.max(1e-5, f2.t - f1.t);
  const u = Math.max(0, Math.min(1, (t - f1.t) / span));

  const i0 = i1 > 0 ? i1 - 1 : looping ? Math.max(0, n - 2) : 0;
  const i3 = i2 < n - 1 ? i2 + 1 : looping ? Math.min(n - 1, 1) : n - 1;
  const f0 = frames[i0];
  const f3 = frames[i3];

  for (let k = 0; k < POSE_KEYS.length; k++) {
    const key = POSE_KEYS[k];
    out[key] = catmullRom(f0[key], f1[key], f2[key], f3[key], u);
  }
  return out;
}

export function createEmptyMocapPose(): MocapPose {
  return { ...NEUTRAL };
}

export function accumulateMocapPose(
  acc: MocapPose,
  sample: MocapPose,
  weight: number
): void {
  if (weight <= 0.0001) return;
  for (let k = 0; k < POSE_KEYS.length; k++) {
    const key = POSE_KEYS[k];
    acc[key] += sample[key] * weight;
  }
}

export function zeroMocapPose(pose: MocapPose): void {
  for (let k = 0; k < POSE_KEYS.length; k++) {
    pose[POSE_KEYS[k]] = 0;
  }
}
