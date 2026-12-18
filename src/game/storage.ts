import type {
  AchievementDef,
  AchievementId,
  ArmorSkinDef,
  ArmorSkinId,
  DifficultyMode,
  HeroId,
  LeaderboardEntry,
  ProgressData,
  SettingsData,
} from './types';
import { HERO_ROSTER } from './heroes';

const SETTINGS_KEY = 'iron_realm_settings_v2';
const PROGRESS_KEY = 'iron_realm_progress_v1';

export const ARMOR_SKINS: ArmorSkinDef[] = [
  {
    id: 'iron_vanguard',
    name: 'Iron Vanguard',
    unlockMap: 0,
    primaryColor: 0x4b5563,
    secondaryColor: 0x1f2937,
    accentColor: 0xd97706,
    emissiveColor: 0xf59e0b,
    metalness: 0.85,
    roughness: 0.32,
  },
  {
    id: 'ember_knight',
    name: 'Ember Knight',
    unlockMap: 2,
    primaryColor: 0x7c2d12,
    secondaryColor: 0x1c1917,
    accentColor: 0xf97316,
    emissiveColor: 0xff5500,
    metalness: 0.82,
    roughness: 0.28,
  },
  {
    id: 'frost_warden',
    name: 'Frost Warden',
    unlockMap: 4,
    primaryColor: 0x334155,
    secondaryColor: 0x0f172a,
    accentColor: 0x38bdf8,
    emissiveColor: 0x0ea5e9,
    metalness: 0.88,
    roughness: 0.22,
  },
  {
    id: 'shadow_stalker',
    name: 'Shadow Stalker',
    unlockMap: 6,
    primaryColor: 0x18181b,
    secondaryColor: 0x09090b,
    accentColor: 0xa3e635,
    emissiveColor: 0x84cc16,
    metalness: 0.72,
    roughness: 0.4,
  },
  {
    id: 'warlord_gold',
    name: 'Warlord Sovereign',
    unlockMap: 10,
    primaryColor: 0xb45309,
    secondaryColor: 0x1c1917,
    accentColor: 0xfef08a,
    emissiveColor: 0xf59e0b,
    metalness: 0.94,
    roughness: 0.16,
  },
];

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'first_blood',
    title: 'First Blood',
    description: 'Clear Map 1: Training Grounds.',
  },
  {
    id: 'flawless_map',
    title: 'Flawless Map',
    description: 'Complete any map taking less than 50 total damage.',
  },
  {
    id: 'combo_master',
    title: 'Blade Tempest',
    description: 'Reach a 20-hit combo chain in combat.',
  },
  {
    id: 'boss_slayer',
    title: 'Boss Slayer',
    description: 'Defeat The Warlord on The Throne of Ashes.',
  },
  {
    id: 'team_player',
    title: 'Team Player',
    description: 'Complete a map in Online Co-op mode.',
  },
  {
    id: 'nightmare_survivor',
    title: 'Iron Will',
    description: 'Clear any map on Hard or Nightmare difficulty.',
  },
  {
    id: 'arsenal_master',
    title: 'Arsenal Master',
    description: 'Unlock 3 or more armor skins.',
  },
];

export const DEFAULT_SETTINGS: SettingsData = {
  quality: 'high',
  fpsTarget: 30,
  autoQuality: false,
  motionBlurEnabled: true,
  hitStopEnabled: true,
  masterVolume: 0.75,
  musicVolume: 0.55,
  sfxVolume: 0.85,
  mouseSensitivity: 1.0,
  sensitivityCurve: 'linear',
  fov: 64,
  invertY: false,
  cameraShakeScale: 1.0,
  aimAssistStrength: 0.35,
  autoSprint: false,
  toggleBlock: false,
  gamepadDeadzone: 0.16,
  playerName: 'Vanguard',
  selectedSkin: 'iron_vanguard',
  selectedHero: 'bulwark',
  heroCostumes: {},
  keyBindings: {
    moveForward: 'KeyW',
    moveBack: 'KeyS',
    moveLeft: 'KeyA',
    moveRight: 'KeyD',
    jump: 'Space',
    crouch: 'KeyC',
    sprint: 'ShiftLeft',
    block: 'KeyB',
    dodge: 'KeyQ',
    special: 'KeyE',
    ultimate: 'KeyU',
    grab: 'KeyF',
    medkit: 'KeyG',
    reload: 'KeyR',
    cameraToggle: 'KeyV',
    shoulderSwap: 'KeyX',
    lockOn: 'Tab',
    pause: 'Escape',
    debugMenu: 'F1',
    perfOverlay: 'F3',
  },
};

export const DEFAULT_PROGRESS: ProgressData = {
  unlockedMap: 1,
  mapStars: {},
  bestScores: {},
  unlockedSkins: ['iron_vanguard'],
  unlockedHeroCostumes: [],
  achievements: [],
  tutorialSeen: false,
  leaderboard: [],
};

export function loadSettings(): SettingsData {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, keyBindings: { ...DEFAULT_SETTINGS.keyBindings } };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      keyBindings: {
        ...DEFAULT_SETTINGS.keyBindings,
        ...(parsed.keyBindings || {}),
      },
    };
  } catch {
    return { ...DEFAULT_SETTINGS, keyBindings: { ...DEFAULT_SETTINGS.keyBindings } };
  }
}

export function saveSettings(settings: SettingsData): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function loadProgress(): ProgressData {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return { ...DEFAULT_PROGRESS };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_PROGRESS,
      ...parsed,
      unlockedSkins: Array.isArray(parsed.unlockedSkins) && parsed.unlockedSkins.length > 0
        ? parsed.unlockedSkins
        : ['iron_vanguard'],
      unlockedHeroCostumes: Array.isArray(parsed.unlockedHeroCostumes)
        ? parsed.unlockedHeroCostumes
        : [],
      achievements: Array.isArray(parsed.achievements) ? parsed.achievements : [],
      leaderboard: Array.isArray(parsed.leaderboard) ? parsed.leaderboard : [],
    };
  } catch {
    return { ...DEFAULT_PROGRESS };
  }
}

export function saveProgress(progress: ProgressData): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // ignore
  }
}

export function recordMapCompletion(params: {
  mapId: number;
  score: number;
  timeSeconds: number;
  damageTaken: number;
  maxCombo: number;
  difficulty: DifficultyMode;
  isCoop: boolean;
  playerName: string;
}): {
  progress: ProgressData;
  stars: number;
  newlyUnlockedMap: number | null;
  newlyUnlockedSkin: ArmorSkinId | null;
  newlyUnlockedHeroCostume: HeroId | null;
  newlyUnlockedAchievements: AchievementId[];
} {
  const prog = loadProgress();
  const prevUnlocked = prog.unlockedMap;

  let stars = 1;
  if (params.damageTaken < 220 && params.timeSeconds < 240) stars = 2;
  if (params.damageTaken < 90 && params.timeSeconds < 165) stars = 3;

  prog.mapStars[params.mapId] = Math.max(prog.mapStars[params.mapId] || 0, stars);
  prog.bestScores[params.mapId] = Math.max(prog.bestScores[params.mapId] || 0, params.score);

  let newlyUnlockedMap: number | null = null;
  if (params.mapId >= prog.unlockedMap && params.mapId < 10) {
    prog.unlockedMap = params.mapId + 1;
    if (prog.unlockedMap > prevUnlocked) {
      newlyUnlockedMap = prog.unlockedMap;
    }
  }

  let newlyUnlockedSkin: ArmorSkinId | null = null;
  for (const skin of ARMOR_SKINS) {
    if (skin.unlockMap > 0 && params.mapId >= skin.unlockMap && !prog.unlockedSkins.includes(skin.id)) {
      prog.unlockedSkins.push(skin.id);
      newlyUnlockedSkin = skin.id;
    }
  }

  let newlyUnlockedHeroCostume: HeroId | null = null;
  for (const hero of HERO_ROSTER) {
    if (params.mapId >= hero.unlockCostumeMap && !prog.unlockedHeroCostumes.includes(hero.id)) {
      prog.unlockedHeroCostumes.push(hero.id);
      newlyUnlockedHeroCostume = hero.id;
    }
  }

  const newlyUnlockedAchievements: AchievementId[] = [];
  const unlockAch = (id: AchievementId) => {
    if (!prog.achievements.includes(id)) {
      prog.achievements.push(id);
      newlyUnlockedAchievements.push(id);
    }
  };

  if (params.mapId === 1) unlockAch('first_blood');
  if (params.damageTaken < 50) unlockAch('flawless_map');
  if (params.maxCombo >= 20) unlockAch('combo_master');
  if (params.mapId === 10) unlockAch('boss_slayer');
  if (params.isCoop) unlockAch('team_player');
  if (params.difficulty === 'hard' || params.difficulty === 'nightmare') unlockAch('nightmare_survivor');
  if (prog.unlockedSkins.length >= 3) unlockAch('arsenal_master');

  const entry: LeaderboardEntry = {
    mapId: params.mapId,
    playerName: params.playerName || 'Vanguard',
    score: params.score,
    timeSeconds: Math.round(params.timeSeconds),
    stars,
    difficulty: params.difficulty,
    date: new Date().toLocaleDateString(),
  };
  prog.leaderboard = [entry, ...prog.leaderboard]
    .sort((a, b) => b.score - a.score)
    .slice(0, 25);

  prog.tutorialSeen = true;
  saveProgress(prog);

  return {
    progress: prog,
    stars,
    newlyUnlockedMap,
    newlyUnlockedSkin,
    newlyUnlockedHeroCostume,
    newlyUnlockedAchievements,
  };
}

export function getSkinDef(id: ArmorSkinId): ArmorSkinDef {
  return ARMOR_SKINS.find((s) => s.id === id) || ARMOR_SKINS[0];
}

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  if (code === 'Space') return 'Space';
  if (code === 'Escape') return 'Esc';
  if (code === 'Tab') return 'Tab';
  return code;
}
