export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra';
export type FpsTarget = 30 | 60;
export type DifficultyMode = 'normal' | 'hard' | 'nightmare';
export type GameMode = 'open_world' | 'coop' | 'versus' | 'training';
export type WeaponSlotId = 'rifle' | 'sniper' | 'knife';

export type HeroId =
  | 'bulwark'
  | 'forge_x'
  | 'thunderborn'
  | 'titan_rage'
  | 'widow_7'
  | 'hawkshot';

export type HeroCostumeId = 'standard' | 'alternate';
export type TrickArrowType = 'explosive' | 'shock' | 'net' | 'grapple';

export type ArmorSkinId =
  | 'iron_vanguard'
  | 'ember_knight'
  | 'frost_warden'
  | 'shadow_stalker'
  | 'warlord_gold';

export interface ArmorSkinDef {
  id: ArmorSkinId;
  name: string;
  unlockMap: number; // 0 = unlocked by default, else clearing that map unlocks it
  primaryColor: number;
  secondaryColor: number;
  accentColor: number;
  emissiveColor: number;
  metalness: number;
  roughness: number;
}

export interface KeyBindings {
  moveForward: string;
  moveBack: string;
  moveLeft: string;
  moveRight: string;
  jump: string;
  crouch: string;
  sprint: string;
  block: string;
  dodge: string;
  special: string;
  ultimate: string;
  grab: string;
  medkit: string;
  reload: string;
  cameraToggle: string;
  shoulderSwap: string;
  lockOn: string;
  pause: string;
  debugMenu: string;
  perfOverlay: string;
}

export type SensitivityCurve = 'linear' | 'exponential' | 's_curve';

export interface SettingsData {
  quality: QualityPreset;
  fpsTarget: FpsTarget;
  autoQuality: boolean;
  motionBlurEnabled: boolean;
  hitStopEnabled: boolean;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  mouseSensitivity: number;
  sensitivityCurve: SensitivityCurve;
  fov: number;
  invertY: boolean;
  cameraShakeScale: number;
  aimAssistStrength: number;
  autoSprint: boolean;
  toggleBlock: boolean;
  gamepadDeadzone: number;
  keyBindings: KeyBindings;
  playerName: string;
  selectedSkin: ArmorSkinId;
  selectedHero: HeroId;
  heroCostumes: Partial<Record<HeroId, HeroCostumeId>>;
}

export type AchievementId =
  | 'first_blood'
  | 'flawless_map'
  | 'combo_master'
  | 'boss_slayer'
  | 'team_player'
  | 'nightmare_survivor'
  | 'arsenal_master';

export interface AchievementDef {
  id: AchievementId;
  title: string;
  description: string;
}

export interface LeaderboardEntry {
  mapId: number;
  playerName: string;
  score: number;
  timeSeconds: number;
  stars: number;
  difficulty: DifficultyMode;
  date: string;
}

export interface ProgressData {
  unlockedMap: number;
  mapStars: Record<number, number>;
  bestScores: Record<number, number>;
  unlockedSkins: ArmorSkinId[];
  unlockedHeroCostumes: HeroId[];
  achievements: AchievementId[];
  tutorialSeen: boolean;
  leaderboard: LeaderboardEntry[];
}

export type ActionState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'crouch'
  | 'slide'
  | 'jump'
  | 'light1'
  | 'light2'
  | 'light3'
  | 'heavy'
  | 'block'
  | 'dodge'
  | 'special'
  | 'grab'
  | 'throw'
  | 'hurt'
  | 'dead';

export type EnemyType =
  | 'grunt'
  | 'brawler'
  | 'shield_guard'
  | 'archer'
  | 'heavy_brute'
  | 'assassin'
  | 'mini_boss'
  | 'warlord'
  | 'dummy';

export type AIState =
  | 'idle'
  | 'patrol'
  | 'chase'
  | 'circle'
  | 'windup'
  | 'attack'
  | 'block'
  | 'retreat'
  | 'stunned'
  | 'dead';

export interface MapWaveEnemy {
  type: EnemyType;
  count: number;
  elite?: boolean;
  ambushSide?: boolean;
  elevated?: boolean;
}

export interface MapWaveDef {
  enemies: MapWaveEnemy[];
  isMiniBoss?: boolean;
  miniBossName?: string;
}

export interface MapDef {
  id: number;
  name: string;
  subtitle: string;
  difficulty: number; // 1..10
  description: string;
  theme:
    | 'courtyard'
    | 'village'
    | 'forest'
    | 'fortress'
    | 'lava'
    | 'sky'
    | 'catacombs'
    | 'battleship'
    | 'citadel'
    | 'throne';
  arenaRadius: number;
  hasWalls: boolean;
  checkpoints: number;
  pickupFrequency: 'high' | 'medium' | 'low' | 'kill_only';
  coOpRevives: number; // -1 = unlimited, else e.g. 2
  hasIceTraction?: boolean;
  hasWindGusts?: boolean;
  hasLavaFloor?: boolean;
  hasFallingRocks?: boolean;
  hasLightning?: boolean;
  hasPoisonGas?: boolean;
  hasSpikeTraps?: boolean;
  hasSwingingBlades?: boolean;
  hasRockingDeck?: boolean;
  hasSweepingWaves?: boolean;
  hasCrumblingArena?: boolean;
  hasDestructibles?: boolean;
  hasTrainingDummy?: boolean;
  waves: MapWaveDef[];
  skyColor: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  tutorialHints?: string[];
}

export type DamageType = 'fire' | 'ice' | 'shock' | 'physical';

export interface KillFeedEntry {
  id: number;
  killer: string;
  victim: string;
  weapon: string;
  killerIsPlayer?: boolean;
  ts: number;
}

export interface FloatingDamageUI {
  id: number;
  x: number;
  y: number;
  amount: number;
  isCrit: boolean;
  isBlocked: boolean;
  isHeal?: boolean;
  damageType?: DamageType;
  text?: string;
}

export interface TeammateHUD {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  dead: boolean;
  revivesLeft: number;
  skinId: ArmorSkinId;
  heroId?: HeroId;
  pos: [number, number];
}

export interface BossHUD {
  name: string;
  subtitle: string;
  hp: number;
  maxHp: number;
  phase: number; // 1, 2, 3
  ultimateCharge?: number; // 0..1 when telegraphing ultimate
  unblockableWarning?: boolean;
}

export interface HUDState {
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  energy: number;
  maxEnergy: number;
  comboCount: number;
  comboTimer: number;
  score: number;
  wave: number;
  totalWaves: number;
  enemiesRemaining: number;
  waveBreakTimer: number;
  damageTaken: number;
  elapsedTime: number;
  lastStandActive: boolean;
  lockedTargetName: string | null;
  revivesLeft: number;
  canReviveTeammateName: string | null;
  activePrompt: string | null;
  boss: BossHUD | null;
  teammates: TeammateHUD[];
  playerPos: [number, number];
  playerRotY: number;
  camYaw: number;
  enemyDots: Array<{
    x: number;
    z: number;
    isBoss: boolean;
    bossPhase?: number;
    isElite?: boolean;
    isWindup?: boolean;
    isUnblockable?: boolean;
    hpRatio?: number;
  }>;
  pickupDots: Array<{ x: number; z: number; kind: string }>;
  pingMs: number;
  arenaRadius: number;
  cutsceneText: string | null;
  emoteBanner: string | null;
  ammo: number;
  maxAmmo: number;
  reloading: boolean;
  cameraMode: 'tps' | 'fps';
  hitMarkerActive: boolean;
  activeWeapon: WeaponSlotId;
  isAds: boolean;
  isCrouching: boolean;
  armorLevel: number;
  armorHp: number;
  medkits: number;
  kills: number;
  isOpenWorld: boolean;
  aliveCount: number;
  zonePhase: number;
  zoneTimer: number;
  inSafeZone: boolean;
  zoneRadius: number;
  zoneCenter: [number, number];
  nextZoneRadius: number;
  nextZoneCenter: [number, number];
  airdropPos: [number, number] | null;
  isParachuting: boolean;
  altitude: number;
  pointerLocked: boolean;
  showFullMap: boolean;
  heroId: HeroId;
  heroName: string;
  specialCooldown: number;
  specialMaxCooldown: number;
  ultimateActiveTimer: number;
  flightFuel: number;
  flightMaxFuel: number;
  ragePct: number;
  trickArrowType: TrickArrowType;
  synergyBanner: string | null;
  fps: number;
  frameTimeMs: number;
  resolutionScale: number;
  drawCalls: number;
  triangles: number;
  lodCounts: [number, number, number];
  perfOverlayVisible: boolean;
  qualityPreset: QualityPreset;
  fpsTarget: FpsTarget;
  workerAiActive: boolean;
  elementalAmmo: DamageType;
  killFeed: KillFeedEntry[];
  freeForAllBots: boolean;
}

export interface MapCompleteStats {
  mapId: number;
  mapName: string;
  victory: boolean;
  timeSeconds: number;
  maxCombo: number;
  damageTaken: number;
  score: number;
  stars: number;
  newlyUnlockedMap: number | null;
  newlyUnlockedSkin: ArmorSkinId | null;
  newlyUnlockedHeroCostume?: HeroId | null;
  newlyUnlockedAchievements: AchievementId[];
  isFinalVictory: boolean;
}

export interface RoomPlayer {
  id: string;
  name: string;
  ready: boolean;
  isHost: boolean;
  skinId: ArmorSkinId;
  heroId?: HeroId;
  costumeVariant?: HeroCostumeId;
  unlockedMaxMap: number;
}

export interface RoomState {
  code: string;
  mode: 'coop' | 'versus';
  mapId: number;
  difficultyMode: DifficultyMode;
  hostId: string;
  started: boolean;
  players: RoomPlayer[];
}

export interface ChatMessage {
  playerId: string;
  senderName: string;
  text: string;
  emote?: string;
  ts: number;
}
