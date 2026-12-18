import type { HeroCostumeId, HeroId } from './types';

export interface HeroSkillInfo {
  name: string;
  keyHint: string;
  description: string;
}

export interface HeroPalette {
  primaryColor: number;
  secondaryColor: number;
  accentColor: number;
  emissiveColor: number;
  metalness: number;
  roughness: number;
}

export interface HeroDef {
  id: HeroId;
  name: string;
  title: string;
  role: string;
  archetypeSummary: string;
  canFly: boolean;
  stats: {
    health: number;     // 0..100 UI rating
    stamina: number;    // 0..100
    energy: number;     // 0..100
    speed: number;      // 0..100
    power: number;      // 0..100
    defense: number;    // 0..100
  };
  gameplay: {
    maxHp: number;
    maxStamina: number;
    maxEnergy: number;
    moveSpeedMult: number;
    powerMult: number;
    defenseMult: number;
    dodgeStaminaCost: number;
    specialCooldown: number;
  };
  skills: {
    light1: HeroSkillInfo;
    light2: HeroSkillInfo;
    heavy: HeroSkillInfo;
    special: HeroSkillInfo;
    ultimate: HeroSkillInfo;
    passive: HeroSkillInfo;
  };
  synergyTag: string;
  synergyNote: string;
  alternateCostumeName: string;
  unlockCostumeMap: number; // map completion threshold to unlock alternate costume
  palette: HeroPalette;
  alternatePalette: HeroPalette;
}

export const HERO_ROSTER: HeroDef[] = [
  {
    id: 'bulwark',
    name: 'Captain Bulwark',
    title: 'Super-Soldier',
    role: 'Balanced / Shield Vanguard',
    archetypeSummary:
      'Disciplined tactical vanguard armed with a kinetic vibranium-alloy disc shield that ricochets between foes and reflects incoming fire.',
    canFly: false,
    stats: {
      health: 82,
      stamina: 84,
      energy: 78,
      speed: 78,
      power: 76,
      defense: 88,
    },
    gameplay: {
      maxHp: 220,
      maxStamina: 110,
      maxEnergy: 100,
      moveSpeedMult: 1.04,
      powerMult: 1.06,
      defenseMult: 1.15,
      dodgeStaminaCost: 18,
      specialCooldown: 5.5,
    },
    skills: {
      light1: {
        name: 'Precision Burst',
        keyHint: 'LMB',
        description: 'Crisp stabilized rifle fire or swift shield-edge strike.',
      },
      light2: {
        name: 'Tactical Cross',
        keyHint: 'LMB Chain',
        description: 'Follow-up burst with tight recoil recovery and stun build.',
      },
      heavy: {
        name: 'Shield Bash',
        keyHint: 'V / Heavy',
        description: 'Heavy forward bash that cracks enemy guards and staggers elites.',
      },
      special: {
        name: 'Ricochet Shield',
        keyHint: 'E',
        description: 'Hurls the energy shield across up to 4 targets before returning.',
      },
      ultimate: {
        name: 'Rally Charge',
        keyHint: 'U / RB+LB',
        description: 'War-cry aura buffing self and teammates (+40% DMG, +35 Armor, +20% SPD).',
      },
      passive: {
        name: 'Aegis Deflection',
        keyHint: 'Passive',
        description: 'Blocking enemy bullets reflects projectiles back toward attackers.',
      },
    },
    synergyTag: 'KINETIC PRISM',
    synergyNote: 'Ricochet Shield primes enemies so ally Specials trigger a Kinetic Detonation.',
    alternateCostumeName: 'Stealth Strike Ops',
    unlockCostumeMap: 2,
    palette: {
      primaryColor: 0x1e3a8a,
      secondaryColor: 0x1e293b,
      accentColor: 0xdc2626,
      emissiveColor: 0x38bdf8,
      metalness: 0.78,
      roughness: 0.28,
    },
    alternatePalette: {
      primaryColor: 0x0f172a,
      secondaryColor: 0x1e293b,
      accentColor: 0x94a3b8,
      emissiveColor: 0x22d3ee,
      metalness: 0.88,
      roughness: 0.22,
    },
  },
  {
    id: 'forge_x',
    name: 'Forge-X',
    title: 'Armored Inventor',
    role: 'Ranged / Tech Flight',
    archetypeSummary:
      'Exosuit tactician combining 3-second flight thrusters, shoulder micro-missiles, and an arc-core chest laser.',
    canFly: true,
    stats: {
      health: 76,
      stamina: 80,
      energy: 96,
      speed: 82,
      power: 88,
      defense: 82,
    },
    gameplay: {
      maxHp: 205,
      maxStamina: 105,
      maxEnergy: 120,
      moveSpeedMult: 1.02,
      powerMult: 1.12,
      defenseMult: 1.08,
      dodgeStaminaCost: 20,
      specialCooldown: 6.0,
    },
    skills: {
      light1: {
        name: 'Pulse Carbine',
        keyHint: 'LMB',
        description: 'High-velocity arc-assisted burst shots.',
      },
      light2: {
        name: 'Repulsor Follow-Up',
        keyHint: 'LMB Chain',
        description: 'Tight stabilizer volley tuned for aerial strafing.',
      },
      heavy: {
        name: 'Thruster Slam',
        keyHint: 'V / Heavy',
        description: 'Booster-assisted heavy strike knocking back nearby squads.',
      },
      special: {
        name: 'Repulsor & Missiles',
        keyHint: 'E',
        description: 'Fires twin palm repulsors plus a 3-missile homing micro-barrage.',
      },
      ultimate: {
        name: 'Overload Beam',
        keyHint: 'U / RB+LB',
        description: 'Unleashes a piercing chest reactor plasma beam along the crosshair.',
      },
      passive: {
        name: 'Arc Thruster Hover',
        keyHint: 'Hold Space (Air)',
        description: 'Hold Space mid-air to hover & fly for up to 3 seconds (C to descend).',
      },
    },
    synergyTag: 'ARC CONDUCTION',
    synergyNote: 'Repulsor blasts detonate Bulwark Shield & Thunder marks for bonus AoE shock.',
    alternateCostumeName: 'Orbital Mk.VII Gold',
    unlockCostumeMap: 3,
    palette: {
      primaryColor: 0x991b1b,
      secondaryColor: 0x292524,
      accentColor: 0xfacc15,
      emissiveColor: 0x38bdf8,
      metalness: 0.92,
      roughness: 0.18,
    },
    alternatePalette: {
      primaryColor: 0x18181b,
      secondaryColor: 0x27272a,
      accentColor: 0xfbbf24,
      emissiveColor: 0xf97316,
      metalness: 0.94,
      roughness: 0.16,
    },
  },
  {
    id: 'thunderborn',
    name: 'Thunderborn',
    title: 'Thunder Warrior',
    role: 'Heavy Hitter / Storm',
    archetypeSummary:
      'Storm-forged champion wielding a recallable lightning warhammer and calling arena-wide thunderbolts.',
    canFly: true,
    stats: {
      health: 90,
      stamina: 78,
      energy: 90,
      speed: 74,
      power: 94,
      defense: 86,
    },
    gameplay: {
      maxHp: 245,
      maxStamina: 105,
      maxEnergy: 110,
      moveSpeedMult: 0.98,
      powerMult: 1.22,
      defenseMult: 1.12,
      dodgeStaminaCost: 22,
      specialCooldown: 6.0,
    },
    skills: {
      light1: {
        name: 'Storm Strike',
        keyHint: 'LMB',
        description: 'Heavy-caliber impact shots / forged steel blows.',
      },
      light2: {
        name: 'Crackling Arc',
        keyHint: 'LMB Chain',
        description: 'Builds static charge into the target.',
      },
      heavy: {
        name: 'Mjolnir Cleave',
        keyHint: 'V / Heavy',
        description: 'Crushing overhead blow releasing a brief static wave.',
      },
      special: {
        name: 'Hammer Throw & Recall',
        keyHint: 'E',
        description: 'Launches the storm hammer downrange, blasting AoE lightning on impact & return.',
      },
      ultimate: {
        name: 'Storm Call',
        keyHint: 'U / RB+LB',
        description: 'Summons 7 cascading lightning strikes across surrounding enemies.',
      },
      passive: {
        name: 'Gale Spin Ascent',
        keyHint: 'Hold Space (Air)',
        description: 'Spin the hammer mid-air for brief storm-glide elevation.',
      },
    },
    synergyTag: 'SUPERCONDUCTOR',
    synergyNote: 'Storm impacts supercharge nearby armored allies and detonate marked targets.',
    alternateCostumeName: 'Runic Stormplate',
    unlockCostumeMap: 4,
    palette: {
      primaryColor: 0x334155,
      secondaryColor: 0x1e293b,
      accentColor: 0xb91c1c,
      emissiveColor: 0x60a5fa,
      metalness: 0.88,
      roughness: 0.24,
    },
    alternatePalette: {
      primaryColor: 0x09090b,
      secondaryColor: 0x1e1b4b,
      accentColor: 0x38bdf8,
      emissiveColor: 0xa5f3fc,
      metalness: 0.9,
      roughness: 0.2,
    },
  },
  {
    id: 'titan_rage',
    name: 'Titan Rage',
    title: 'Rage Giant',
    role: 'Juggernaut / Tank',
    archetypeSummary:
      'Colossal frontline brawler whose damage surges as health drops, shattering formations with seismic leaps.',
    canFly: false,
    stats: {
      health: 100,
      stamina: 82,
      energy: 70,
      speed: 70,
      power: 98,
      defense: 95,
    },
    gameplay: {
      maxHp: 310,
      maxStamina: 115,
      maxEnergy: 100,
      moveSpeedMult: 0.96,
      powerMult: 1.25,
      defenseMult: 1.28,
      dodgeStaminaCost: 20,
      specialCooldown: 6.5,
    },
    skills: {
      light1: {
        name: 'Heavy Ordnance',
        keyHint: 'LMB',
        description: 'High-impact rounds bolstered by Rage meter.',
      },
      light2: {
        name: 'Crushing Follow',
        keyHint: 'LMB Chain',
        description: 'Sustained brute suppression.',
      },
      heavy: {
        name: 'Titan Haymaker',
        keyHint: 'V / Heavy',
        description: 'Massive knockback strike that sends elites flying.',
      },
      special: {
        name: 'Seismic Leap Smash',
        keyHint: 'E',
        description: 'Vaults forward and slams the ground, fracturing earth in a wide radius.',
      },
      ultimate: {
        name: 'Unstoppable',
        keyHint: 'U / RB+LB',
        description: '6 seconds of invulnerability, +55% damage, and shockwave resistance.',
      },
      passive: {
        name: 'Fury Escalation',
        keyHint: 'Passive',
        description: 'Builds Rage as HP drops, scaling weapon & melee power up to +55%.',
      },
    },
    synergyTag: 'SEISMIC SHATTER',
    synergyNote: 'Ground Smashes launch enemies into ally beams & arrow volleys for combo damage.',
    alternateCostumeName: 'Gladiator Warsteel',
    unlockCostumeMap: 5,
    palette: {
      primaryColor: 0x166534,
      secondaryColor: 0x292524,
      accentColor: 0x84cc16,
      emissiveColor: 0x4ade80,
      metalness: 0.45,
      roughness: 0.46,
    },
    alternatePalette: {
      primaryColor: 0x3f3f46,
      secondaryColor: 0x14532d,
      accentColor: 0xf59e0b,
      emissiveColor: 0xa3e635,
      metalness: 0.8,
      roughness: 0.3,
    },
  },
  {
    id: 'widow_7',
    name: 'Widow-7',
    title: 'Spy / Assassin',
    role: 'Agile / Critical Assassin',
    archetypeSummary:
      'Hyper-mobile covert operative with electrified shock batons, grapple tethers, and chain-teleport strikes.',
    canFly: false,
    stats: {
      health: 68,
      stamina: 96,
      energy: 86,
      speed: 98,
      power: 84,
      defense: 66,
    },
    gameplay: {
      maxHp: 185,
      maxStamina: 130,
      maxEnergy: 100,
      moveSpeedMult: 1.15,
      powerMult: 1.1,
      defenseMult: 0.95,
      dodgeStaminaCost: 13,
      specialCooldown: 4.5,
    },
    skills: {
      light1: {
        name: 'Stinger Rapid Fire',
        keyHint: 'LMB',
        description: 'Ultra-responsive burst fire & quick-draw cuts.',
      },
      light2: {
        name: 'Volt Baton Snap',
        keyHint: 'LMB Chain',
        description: 'High crit-rate follow-up on staggered foes.',
      },
      heavy: {
        name: 'Acrobatic Spin Kick',
        keyHint: 'V / Heavy',
        description: 'Fast sweeping close-quarters finisher with shock discharge.',
      },
      special: {
        name: 'Grapple Shock Tether',
        keyHint: 'E',
        description: 'Grapples toward aimed enemy or forward point and releases a Taser arc.',
      },
      ultimate: {
        name: 'Shadow Strike',
        keyHint: 'U / RB+LB',
        description: 'Rapidly teleports through up to 5 nearby enemies dealing critical shock cuts.',
      },
      passive: {
        name: 'Phantom Reflex',
        keyHint: 'Passive',
        description: '-35% dodge stamina cost and +30% flank/critical strike damage.',
      },
    },
    synergyTag: 'BLACKOUT CIRCUIT',
    synergyNote: 'Electrified targets receive +25% bonus crit damage from all teammate hits.',
    alternateCostumeName: 'Arctic Snow-Ops',
    unlockCostumeMap: 6,
    palette: {
      primaryColor: 0x18181b,
      secondaryColor: 0x09090b,
      accentColor: 0xef4444,
      emissiveColor: 0x38bdf8,
      metalness: 0.65,
      roughness: 0.32,
    },
    alternatePalette: {
      primaryColor: 0xe2e8f0,
      secondaryColor: 0x334155,
      accentColor: 0x0ea5e9,
      emissiveColor: 0x38bdf8,
      metalness: 0.55,
      roughness: 0.36,
    },
  },
  {
    id: 'hawkshot',
    name: 'Hawkshot',
    title: 'Master Marksman',
    role: 'Precision / Trick Ordnance',
    archetypeSummary:
      'Long-range specialist cycling Explosive, Shock, and Net tactical arrows with focus-time ADS precision.',
    canFly: false,
    stats: {
      health: 72,
      stamina: 88,
      energy: 88,
      speed: 86,
      power: 90,
      defense: 70,
    },
    gameplay: {
      maxHp: 195,
      maxStamina: 115,
      maxEnergy: 105,
      moveSpeedMult: 1.07,
      powerMult: 1.16,
      defenseMult: 1.0,
      dodgeStaminaCost: 16,
      specialCooldown: 4.5,
    },
    skills: {
      light1: {
        name: 'Deadeye Shot',
        keyHint: 'LMB',
        description: 'Surgical high-velocity round with heightened headshot bonus.',
      },
      light2: {
        name: 'Quick-Nock Follow',
        keyHint: 'LMB Chain',
        description: 'Fast follow-up alignment while strafing.',
      },
      heavy: {
        name: 'Backflip Strike',
        keyHint: 'RMB / Heavy',
        description: 'Acrobatic close-quarters strike paired with airborne backflip dodge evasion.',
      },
      special: {
        name: 'Trick Arrow Volley',
        keyHint: 'E',
        description: 'Fires & cycles Explosive / Shock / Net / Grapple tactical arrows at your crosshair.',
      },
      ultimate: {
        name: 'Arrow Storm',
        keyHint: 'U / RB+LB',
        description: 'Bombards the targeted area with 16 explosive & shock ordnance arrows.',
      },
      passive: {
        name: 'Eagle Focus',
        keyHint: 'RMB ADS',
        description: 'Slow-motion air ADS focus & +25% weakpoint critical damage.',
      },
    },
    synergyTag: 'PRIMED ORDNANCE',
    synergyNote: 'Net/Shock arrows pin enemies for heavy team burst and +12% Ultimate gain.',
    alternateCostumeName: 'Ronin Eclipse',
    unlockCostumeMap: 8,
    palette: {
      primaryColor: 0x3b0764,
      secondaryColor: 0x18181b,
      accentColor: 0xc084fc,
      emissiveColor: 0xa855f7,
      metalness: 0.68,
      roughness: 0.35,
    },
    alternatePalette: {
      primaryColor: 0x09090b,
      secondaryColor: 0x1f2937,
      accentColor: 0xf59e0b,
      emissiveColor: 0xfbbf24,
      metalness: 0.78,
      roughness: 0.28,
    },
  },
];

export function getHeroDef(id?: HeroId): HeroDef {
  return HERO_ROSTER.find((h) => h.id === id) || HERO_ROSTER[0];
}

export function getHeroPalette(id: HeroId, variant: HeroCostumeId = 'standard'): HeroPalette {
  const hero = getHeroDef(id);
  return variant === 'alternate' ? hero.alternatePalette : hero.palette;
}
