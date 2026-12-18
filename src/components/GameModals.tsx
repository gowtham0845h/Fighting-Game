import { useState } from 'react';
import { Star, Play, RotateCcw, Home, Settings, Bug, Award, Zap, Activity } from 'lucide-react';
import type { EnemyType, HeroId, MapCompleteStats, QualityPreset } from '../game/types';
import { ACHIEVEMENTS, ARMOR_SKINS } from '../game/storage';
import { HERO_ROSTER, getHeroDef } from '../game/heroes';

interface PauseModalProps {
  onResume: () => void;
  onRestart: () => void;
  onOpenSettings: () => void;
  onQuitToMenu: () => void;
}

export function PauseModal({
  onResume,
  onRestart,
  onOpenSettings,
  onQuitToMenu,
}: PauseModalProps) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-6">
      <div className="flex w-full max-w-sm flex-col gap-3 rounded-xl border border-stone-800 bg-stone-950 p-6 shadow-2xl">
        <h2 className="font-display text-3xl font-extrabold tracking-wide text-stone-100">
          Match Paused
        </h2>
        <p className="mb-2 text-xs text-stone-400">
          Press Esc to resume combat.
        </p>

        <button
          onClick={onResume}
          className="flex items-center justify-center gap-2 rounded-lg bg-amber-600 px-4 py-3 text-sm font-semibold text-stone-950 hover:bg-amber-500"
        >
          <Play className="h-4 w-4 fill-current" />
          Resume
        </button>

        <button
          onClick={onRestart}
          className="flex items-center justify-center gap-2 rounded-lg border border-stone-800 bg-stone-900 px-4 py-2.5 text-sm font-medium text-stone-200 hover:bg-stone-800"
        >
          <RotateCcw className="h-4 w-4" />
          Restart Map
        </button>

        <button
          onClick={onOpenSettings}
          className="flex items-center justify-center gap-2 rounded-lg border border-stone-800 bg-stone-900 px-4 py-2.5 text-sm font-medium text-stone-200 hover:bg-stone-800"
        >
          <Settings className="h-4 w-4" />
          Settings
        </button>

        <button
          onClick={onQuitToMenu}
          className="flex items-center justify-center gap-2 rounded-lg border border-stone-800 bg-stone-950 px-4 py-2.5 text-sm font-medium text-red-400 hover:bg-stone-900"
        >
          <Home className="h-4 w-4" />
          Return to Main Menu
        </button>
      </div>
    </div>
  );
}

interface DebugSpawnModalProps {
  currentHero: HeroId;
  currentQuality: QualityPreset;
  freeForAllBots: boolean;
  onSpawn: (type: EnemyType, difficultyLevel: number, isElite: boolean) => void;
  onSwitchHero: (heroId: HeroId) => void;
  onFillUltimate: () => void;
  onChangeQuality: (quality: QualityPreset) => void;
  onTogglePerfOverlay: () => void;
  onToggleFreeForAll: () => void;
  onClose: () => void;
}

const ENEMY_TYPES: Array<{ type: EnemyType; label: string }> = [
  { type: 'grunt', label: 'Grunt' },
  { type: 'brawler', label: 'Brawler' },
  { type: 'shield_guard', label: 'Shielded Guard' },
  { type: 'archer', label: 'Archer / Thrower' },
  { type: 'heavy_brute', label: 'Heavy Brute' },
  { type: 'assassin', label: 'Assassin' },
  { type: 'mini_boss', label: 'Mini-Boss' },
  { type: 'warlord', label: 'The Warlord (Boss)' },
  { type: 'dummy', label: 'Training Dummy' },
];

export function DebugSpawnModal({
  currentHero,
  currentQuality,
  freeForAllBots,
  onSpawn,
  onSwitchHero,
  onFillUltimate,
  onChangeQuality,
  onTogglePerfOverlay,
  onToggleFreeForAll,
  onClose,
}: DebugSpawnModalProps) {
  const [selectedType, setSelectedType] = useState<EnemyType>('grunt');
  const [diffLevel, setDiffLevel] = useState(5);
  const [isElite, setIsElite] = useState(false);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-6">
      <div className="iron-scroll flex max-h-[88vh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-xl border border-stone-800 bg-stone-950 p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-800 pb-3">
          <div className="flex items-center gap-2">
            <Bug className="h-5 w-5 text-amber-400" />
            <h2 className="font-display text-xl font-bold text-stone-100">
              Developer Console (F1)
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded px-2 py-1 text-xs text-stone-400 hover:text-stone-100"
          >
            Close
          </button>
        </div>

        {/* Live Hero Switcher */}
        <div className="flex flex-col gap-2 rounded-lg border border-stone-800 bg-stone-900/50 p-3">
          <span className="text-xs font-semibold tracking-wider text-stone-300 uppercase">
            Switch Hero Live
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {HERO_ROSTER.map((h) => (
              <button
                key={h.id}
                onClick={() => onSwitchHero(h.id)}
                className={`rounded-md border px-2 py-1.5 text-[11px] font-semibold truncate ${
                  currentHero === h.id
                    ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                    : 'border-stone-800 bg-stone-950 text-stone-300 hover:bg-stone-800'
                }`}
              >
                {h.name}
              </button>
            ))}
          </div>
        </div>

        {/* Live Graphics Quality & Utility Controls */}
        <div className="flex flex-col gap-2.5 rounded-lg border border-stone-800 bg-stone-900/50 p-3">
          <span className="text-xs font-semibold tracking-wider text-stone-300 uppercase">
            Graphics &amp; Ability Testing
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {(['low', 'medium', 'high', 'ultra'] as QualityPreset[]).map((q) => (
              <button
                key={q}
                onClick={() => onChangeQuality(q)}
                className={`rounded-md border py-1.5 text-xs font-semibold capitalize ${
                  currentQuality === q
                    ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                    : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              onClick={onFillUltimate}
              className="flex items-center justify-center gap-1.5 rounded-md border border-amber-500/50 bg-amber-950/40 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-900/50 whitespace-nowrap"
            >
              <Zap className="h-3.5 w-3.5" />
              Fill Ultimate &amp; Special
            </button>
            <button
              onClick={onTogglePerfOverlay}
              className="flex items-center justify-center gap-1.5 rounded-md border border-stone-700 bg-stone-950 px-3 py-2 text-xs font-semibold text-stone-200 hover:bg-stone-800 whitespace-nowrap"
            >
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              Toggle F3 Perf HUD
            </button>
          </div>
          <button
            onClick={onToggleFreeForAll}
            className={`flex items-center justify-between rounded-md border px-3 py-2 text-xs font-semibold transition-colors ${
              freeForAllBots
                ? 'border-red-500/60 bg-red-950/40 text-red-200'
                : 'border-stone-700 bg-stone-950 text-stone-300 hover:bg-stone-800'
            }`}
          >
            <span>AI Free-For-All (All Enemies Fight Each Other)</span>
            <span className={freeForAllBots ? 'text-red-400' : 'text-stone-500'}>
              {freeForAllBots ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>

        {/* Enemy Spawner */}
        <label className="flex flex-col gap-1.5 text-xs text-stone-300">
          Enemy Archetype
          <select
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value as EnemyType)}
            className="rounded-lg border border-stone-800 bg-stone-900 px-3 py-2 text-sm text-stone-100"
          >
            {ENEMY_TYPES.map((et) => (
              <option key={et.type} value={et.type}>
                {et.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5 text-xs text-stone-300">
          <div className="flex justify-between">
            <span>Difficulty Scaling Level</span>
            <span className="font-mono-tabular text-amber-400">Level {diffLevel} / 10</span>
          </div>
          <input
            type="range"
            min={1}
            max={10}
            value={diffLevel}
            onChange={(e) => setDiffLevel(Number(e.target.value))}
            className="accent-amber-500"
          />
        </label>

        <label className="flex items-center gap-2.5 text-xs text-stone-200">
          <input
            type="checkbox"
            checked={isElite}
            onChange={(e) => setIsElite(e.target.checked)}
            className="h-4 w-4 accent-amber-500"
          />
          Spawn as Elite Variant (+35% Health)
        </label>

        <div className="flex gap-2.5 pt-2">
          <button
            onClick={() => {
              onSpawn(selectedType, diffLevel, isElite);
              onClose();
            }}
            className="flex-1 rounded-lg bg-amber-600 py-2.5 text-sm font-semibold text-stone-950 hover:bg-amber-500"
          >
            Spawn Ahead of Player
          </button>
          <button
            onClick={onClose}
            className="rounded-lg border border-stone-800 bg-stone-900 px-4 py-2.5 text-sm text-stone-300 hover:bg-stone-800"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

interface MapCompleteModalProps {
  stats: MapCompleteStats;
  isOpenWorld?: boolean;
  onRetry: () => void;
  onNextMap: (nextMapId: number) => void;
  onReturnMenu: () => void;
}

export function MapCompleteModal({
  stats,
  isOpenWorld,
  onRetry,
  onNextMap,
  onReturnMenu,
}: MapCompleteModalProps) {
  const skinObj = stats.newlyUnlockedSkin
    ? ARMOR_SKINS.find((s) => s.id === stats.newlyUnlockedSkin)
    : null;
  const heroCostumeObj = stats.newlyUnlockedHeroCostume
    ? getHeroDef(stats.newlyUnlockedHeroCostume)
    : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-6">
      <div className="flex w-full max-w-xl flex-col gap-5 rounded-xl border border-stone-800 bg-stone-950 p-7 shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-800 pb-4">
          <div>
            <span className="text-xs font-semibold tracking-wider text-amber-500">
              {isOpenWorld
                ? stats.victory
                  ? 'BATTLE ROYALE VICTORY · LAST SURVIVOR'
                  : 'ELIMINATED IN THE ZONE'
                : stats.isFinalVictory
                  ? 'CAMPAIGN COMPLETE · CREDITS'
                  : stats.victory
                    ? 'BATTLEGROUND CLEARED'
                    : 'DEFEAT IN THE REALM'}
            </span>
            <h2 className="font-display text-4xl font-extrabold text-stone-50">
              {isOpenWorld
                ? stats.victory
                  ? 'BOOYAH! ISLAND CHAMPION'
                  : `${stats.mapName} — Eliminated`
                : stats.isFinalVictory
                  ? 'Legend of the Iron Realm'
                  : stats.victory
                    ? `${stats.mapName} Complete`
                    : `${stats.mapName} Failed`}
            </h2>
          </div>

          {stats.victory && (
            <div className="flex items-center gap-1">
              {[1, 2, 3].map((s) => (
                <Star
                  key={s}
                  className={`h-6 w-6 ${
                    s <= stats.stars ? 'fill-amber-400 text-amber-400' : 'text-stone-700'
                  }`}
                />
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-stone-800 bg-stone-900/60 p-3">
            <span className="text-xs text-stone-400">Survival Time</span>
            <div className="font-mono-tabular text-lg font-bold text-stone-100">
              {Math.round(stats.timeSeconds)}s
            </div>
          </div>
          <div className="rounded-lg border border-stone-800 bg-stone-900/60 p-3">
            <span className="text-xs text-stone-400">Max Combo</span>
            <div className="font-mono-tabular text-lg font-bold text-amber-400">
              {stats.maxCombo}x
            </div>
          </div>
          <div className="rounded-lg border border-stone-800 bg-stone-900/60 p-3">
            <span className="text-xs text-stone-400">Damage Taken</span>
            <div className="font-mono-tabular text-lg font-bold text-red-400">
              {stats.damageTaken}
            </div>
          </div>
          <div className="rounded-lg border border-stone-800 bg-stone-900/60 p-3">
            <span className="text-xs text-stone-400">Total Score</span>
            <div className="font-mono-tabular text-lg font-bold text-emerald-400">
              {stats.score.toLocaleString()}
            </div>
          </div>
        </div>

        {(stats.newlyUnlockedMap || skinObj || heroCostumeObj || stats.newlyUnlockedAchievements.length > 0) && (
          <div className="flex flex-col gap-2 rounded-lg border border-amber-600/30 bg-amber-950/20 p-4 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-amber-400">
              <Award className="h-4 w-4" />
              Rewards Unlocked
            </div>
            {stats.newlyUnlockedMap && (
              <div className="text-stone-200">
                Unlocked Map {stats.newlyUnlockedMap}
              </div>
            )}
            {skinObj && (
              <div className="text-stone-200">
                Unlocked Armor Skin: <strong>{skinObj.name}</strong>
              </div>
            )}
            {heroCostumeObj && (
              <div className="text-stone-200">
                Unlocked Hero Costume: <strong>{heroCostumeObj.name} — {heroCostumeObj.alternateCostumeName}</strong>
              </div>
            )}
            {stats.newlyUnlockedAchievements.map((aid) => {
              const ach = ACHIEVEMENTS.find((a) => a.id === aid);
              return ach ? (
                <div key={aid} className="text-stone-200">
                  Achievement: <strong>{ach.title}</strong> — {ach.description}
                </div>
              ) : null;
            })}
          </div>
        )}

        {stats.isFinalVictory && (
          <div className="rounded-lg border border-stone-800 bg-stone-900/50 p-4 text-xs leading-relaxed text-stone-300">
            <strong className="text-stone-100">Credits — IRON REALM: Last Fighters</strong>
            <p className="mt-1">
              The Warlord&apos;s ember crown lies shattered across the Throne of Ashes. Thank you for conquering all 10 realms of IRON REALM: Last Fighters!
            </p>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <button
            onClick={onReturnMenu}
            className="rounded-lg border border-stone-800 bg-stone-900 px-4 py-2.5 text-sm font-medium text-stone-300 hover:bg-stone-800"
          >
            Main Menu
          </button>
          <button
            onClick={onRetry}
            className="rounded-lg bg-amber-600 px-5 py-2.5 text-sm font-semibold text-stone-950 hover:bg-amber-500"
          >
            {isOpenWorld ? 'Drop Again' : 'Replay Map'}
          </button>
          {!isOpenWorld && stats.victory && stats.mapId < 10 && (
            <button
              onClick={() => onNextMap(stats.mapId + 1)}
              className="rounded-lg bg-amber-600 px-5 py-2.5 text-sm font-semibold text-stone-950 hover:bg-amber-500"
            >
              Next Map ({stats.mapId + 1}/10)
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
