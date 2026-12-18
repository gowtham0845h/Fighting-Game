import { Swords, Users, Shield, Settings, Trophy, Power, Dumbbell, Crosshair, Sparkles } from 'lucide-react';
import type { ProgressData, SettingsData } from '../game/types';
import { getSkinDef } from '../game/storage';
import { getHeroDef } from '../game/heroes';

interface MainMenuProps {
  progress: ProgressData;
  settings: SettingsData;
  quitNotice: boolean;
  onStartOpenWorld: () => void;
  onPlaySolo: () => void;
  onPlayTraining: () => void;
  onOpenMultiplayer: (initialMode: 'coop' | 'versus') => void;
  onOpenHeroSelect: () => void;
  onOpenArmory: () => void;
  onOpenSettings: () => void;
  onQuit: () => void;
}

export function MainMenu({
  progress,
  settings,
  quitNotice,
  onStartOpenWorld,
  onPlaySolo,
  onPlayTraining,
  onOpenMultiplayer,
  onOpenHeroSelect,
  onOpenArmory,
  onOpenSettings,
  onQuit,
}: MainMenuProps) {
  const skin = getSkinDef(settings.selectedSkin);
  const hero = getHeroDef(settings.selectedHero);

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-8 md:p-12">
      {/* Top minimal header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3 text-xs text-stone-400">
          <span className="font-semibold text-stone-200">{settings.playerName}</span>
          <span aria-hidden="true">·</span>
          <span className="font-semibold text-amber-400">{hero.name}</span>
          <span aria-hidden="true">·</span>
          <span>{skin.name}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">Maps Unlocked: {progress.unlockedMap}/10</span>
        </div>
        <div className="text-xs text-stone-400">
          Achievements: {progress.achievements.length}/7
        </div>
      </div>

      {/* Left-anchored Menu Column so right/center 3D warrior stays 100% unobstructed */}
      <div className="pointer-events-auto flex max-w-md flex-col gap-5 rounded-xl border border-stone-800/90 bg-stone-950/92 p-7 shadow-2xl">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold tracking-widest text-amber-500">
            OPEN-WORLD TACTICAL BATTLE ROYALE
          </span>
          <h1 className="font-display text-5xl font-extrabold tracking-tight text-stone-50 leading-none">
            IRON REALM
          </h1>
          <p className="font-display text-xl font-semibold tracking-wider text-stone-400">
            LAST FIGHTERS
          </p>
        </div>

        <nav className="flex flex-col gap-2.5" aria-label="Main Menu">
          <button
            onClick={onStartOpenWorld}
            className="flex items-center justify-between rounded-lg bg-amber-500 px-5 py-3.5 text-left font-bold text-stone-950 transition-colors hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-amber-300"
          >
            <span className="flex items-center gap-3 whitespace-nowrap">
              <Crosshair className="h-5 w-5" />
              BATTLE ROYALE — OPEN WORLD ISLAND
            </span>
            <span className="text-xs font-extrabold uppercase tracking-wide">29 Drop</span>
          </button>

          <button
            onClick={onPlaySolo}
            className="flex items-center justify-between rounded-lg border border-amber-500/40 bg-stone-900 px-5 py-3 text-left text-sm font-semibold text-stone-100 transition-colors hover:border-amber-500 hover:bg-stone-800"
          >
            <span className="flex items-center gap-3 whitespace-nowrap">
              <Swords className="h-4 w-4 text-amber-400" />
              Play Campaign (Co-op / Solo)
            </span>
            <span className="text-xs text-stone-400">10 Maps</span>
          </button>

          <button
            onClick={() => onOpenMultiplayer('coop')}
            className="flex items-center justify-between rounded-lg border border-stone-800 bg-stone-900 px-5 py-3 text-left text-sm font-semibold text-stone-100 transition-colors hover:border-amber-600/60 hover:bg-stone-800"
          >
            <span className="flex items-center gap-3 whitespace-nowrap">
              <Users className="h-4 w-4 text-amber-500" />
              Create / Join Room (Online)
            </span>
            <span className="text-xs text-stone-400">1–4 Players</span>
          </button>

          <button
            onClick={() => onOpenMultiplayer('versus')}
            className="flex items-center justify-between rounded-lg border border-stone-800 bg-stone-900 px-5 py-3 text-left text-sm font-semibold text-stone-100 transition-colors hover:border-amber-600/60 hover:bg-stone-800"
          >
            <span className="flex items-center gap-3 whitespace-nowrap">
              <Shield className="h-4 w-4 text-red-400" />
              Versus Arena
            </span>
            <span className="text-xs text-stone-400">2–4 PvP</span>
          </button>

          <button
            onClick={onPlayTraining}
            className="flex items-center justify-between rounded-lg border border-stone-800 bg-stone-900 px-5 py-3 text-left text-sm font-semibold text-stone-100 transition-colors hover:border-amber-600/60 hover:bg-stone-800"
          >
            <span className="flex items-center gap-3 whitespace-nowrap">
              <Dumbbell className="h-4 w-4 text-sky-400" />
              Training Arena
            </span>
            <span className="text-xs text-stone-400">Dummy & F1 Spawn</span>
          </button>

          <button
            onClick={onOpenHeroSelect}
            className="flex items-center justify-between rounded-lg border border-sky-500/40 bg-stone-900 px-5 py-2.5 text-left text-sm font-semibold text-stone-100 transition-colors hover:border-sky-400 hover:bg-stone-800"
          >
            <span className="flex items-center gap-3 whitespace-nowrap">
              <Sparkles className="h-4 w-4 text-sky-400" />
              Hero Roster &amp; Costumes
            </span>
            <span className="text-xs font-semibold text-sky-300 whitespace-nowrap">{hero.name}</span>
          </button>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              onClick={onOpenArmory}
              className="flex items-center justify-center gap-2 rounded-lg border border-stone-800 bg-stone-900/90 px-4 py-2.5 text-sm font-medium text-stone-200 transition-colors hover:bg-stone-800 whitespace-nowrap"
            >
              <Trophy className="h-4 w-4 text-amber-500" />
              Armory &amp; Stats
            </button>
            <button
              onClick={onOpenSettings}
              className="flex items-center justify-center gap-2 rounded-lg border border-stone-800 bg-stone-900/90 px-4 py-2.5 text-sm font-medium text-stone-200 transition-colors hover:bg-stone-800 whitespace-nowrap"
            >
              <Settings className="h-4 w-4 text-stone-400" />
              Settings
            </button>
          </div>

          <button
            onClick={onQuit}
            className="mt-1 flex items-center justify-center gap-2 rounded-lg border border-stone-800/80 bg-stone-950 px-4 py-2 text-xs font-medium text-stone-400 transition-colors hover:border-red-900/60 hover:text-red-300"
          >
            <Power className="h-3.5 w-3.5" />
            Quit Session
          </button>
        </nav>

        {quitNotice && (
          <p className="rounded-md border border-stone-800 bg-stone-900 px-3 py-2 text-xs text-stone-300">
            Session saved to local storage. You may close this browser tab safely or click any mode to resume.
          </p>
        )}
      </div>

      {/* Bottom quiet controls summary */}
      <div className="flex items-center justify-between text-xs text-stone-300">
        <span>
          Controls: WASD Move · LMB Fire · RMB Aim / 4x Scope · 1/2/3 Weapons · R Reload · E Special · U Ultimate · F3 Perf Overlay · Q Dodge · V TPS/FPS · M Map
        </span>
      </div>
    </div>
  );
}
