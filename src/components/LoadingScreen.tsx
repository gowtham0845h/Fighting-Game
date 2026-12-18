import type { MapDef } from '../game/types';

interface LoadingScreenProps {
  map: MapDef;
  progress: number;
  isOpenWorld?: boolean;
}

export function LoadingScreen({ map, progress, isOpenWorld }: LoadingScreenProps) {
  const title = isOpenWorld ? 'Iron Bermuda Island' : map.name;
  const description = isOpenWorld
    ? 'Drop onto a 420m tactical battleground featuring Clocktower, Military Base, Steel Factory, and Coastal Docks. Loot armor, weapon ammo, and airdrops while outrunning the shrinking Blue Zone to be the last fighter standing.'
    : map.description;

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-between bg-stone-950 p-10 text-stone-100">
      <div className="flex items-center justify-between border-b border-stone-800 pb-4">
        <span className="font-display text-xl font-bold tracking-wider text-amber-500">
          IRON REALM: LAST FIGHTERS
        </span>
        <span className="font-mono-tabular text-xs text-stone-400">
          {isOpenWorld ? 'Battle Royale · 25 Combatants' : `Map ${map.id} of 10 · Difficulty ${map.difficulty}/10`}
        </span>
      </div>

      <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
        <div className="text-xs font-medium tracking-wide text-amber-500">
          {isOpenWorld ? 'Preparing Parachute Drop' : 'Entering Battleground'}
        </div>
        <h1 className="font-display text-5xl font-extrabold tracking-tight text-stone-50">
          {title}
        </h1>
        <p className="text-base leading-relaxed text-stone-300">
          {description}
        </p>

        <div className="mt-4 flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs text-stone-400">
            <span>{isOpenWorld ? 'Generating Island Terrain, POIs & Ballistics' : 'Preparing Terrain, Shaders & Combat AI'}</span>
            <span className="font-mono-tabular text-amber-400">{Math.round(progress)}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-sm bg-stone-900 border border-stone-800">
            <div
              className="h-full bg-amber-600 transition-transform duration-150 ease-out origin-left"
              style={{ transform: `scaleX(${Math.max(0.05, progress / 100)})` }}
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-stone-800 pt-4 text-xs text-stone-400">
        <span>Tip: Hold Right Click to Aim Down Sights (4x Scope with AWM Sniper [2]). Press [G] to heal with Medkits.</span>
        <span>Press [M] for the Full Island Map and [V] to toggle TPS / FPS view.</span>
      </div>
    </div>
  );
}
