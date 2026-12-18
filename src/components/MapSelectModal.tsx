import { useState } from 'react';
import { Lock, Star, X, Play } from 'lucide-react';
import { MAPS } from '../game/maps/MapDefinitions';
import type { DifficultyMode, ProgressData } from '../game/types';

interface MapSelectModalProps {
  progress: ProgressData;
  onClose: () => void;
  onSelectMap: (mapId: number, difficulty: DifficultyMode) => void;
}

export function MapSelectModal({ progress, onClose, onSelectMap }: MapSelectModalProps) {
  const [selectedId, setSelectedId] = useState<number>(progress.unlockedMap);
  const [difficulty, setDifficulty] = useState<DifficultyMode>('normal');

  const selectedMap = MAPS.find((m) => m.id === selectedId) || MAPS[0];
  const isUnlocked = selectedMap.id <= progress.unlockedMap;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-6">
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-stone-800 bg-stone-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-800 px-6 py-4">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-wide text-stone-100">
              Select Battleground
            </h2>
            <p className="text-xs text-stone-400">
              Clear each map to unlock the next realm and forge new armor skins.
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Map Select"
            className="rounded-lg border border-stone-800 bg-stone-900 p-2 text-stone-400 hover:text-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 overflow-hidden md:grid-cols-12">
          {/* Map List */}
          <div className="iron-scroll col-span-7 grid grid-cols-1 gap-2.5 overflow-y-auto border-r border-stone-800 p-5 sm:grid-cols-2">
            {MAPS.map((m) => {
              const unlocked = m.id <= progress.unlockedMap;
              const stars = progress.mapStars[m.id] || 0;
              const active = m.id === selectedId;

              return (
                <button
                  key={m.id}
                  onClick={() => setSelectedId(m.id)}
                  className={`flex flex-col gap-1.5 rounded-lg border p-3.5 text-left transition-colors ${
                    active
                      ? 'border-amber-500 bg-stone-900'
                      : unlocked
                        ? 'border-stone-800 bg-stone-900/50 hover:border-stone-700'
                        : 'border-stone-900 bg-stone-950 opacity-55'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono-tabular text-xs font-bold text-amber-500">
                      MAP {m.id} · DIFF {m.difficulty}
                    </span>
                    {unlocked ? (
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3].map((s) => (
                          <Star
                            key={s}
                            className={`h-3.5 w-3.5 ${
                              s <= stars ? 'fill-amber-400 text-amber-400' : 'text-stone-700'
                            }`}
                          />
                        ))}
                      </div>
                    ) : (
                      <Lock className="h-3.5 w-3.5 text-stone-600" />
                    )}
                  </div>
                  <div className="font-display text-lg font-bold text-stone-100 truncate">
                    {m.name}
                  </div>
                  <div className="text-xs text-stone-400 truncate">{m.subtitle}</div>
                </button>
              );
            })}
          </div>

          {/* Selected Map Briefing */}
          <div className="col-span-5 flex flex-col justify-between bg-stone-900/40 p-6">
            <div className="flex flex-col gap-4">
              <div>
                <div className="font-mono-tabular text-xs font-semibold text-amber-500">
                  Map {selectedMap.id} · Difficulty {selectedMap.difficulty}/10
                </div>
                <h3 className="font-display mt-1 text-3xl font-extrabold text-stone-50">
                  {selectedMap.name}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-stone-300">
                  {selectedMap.description}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 border-y border-stone-800 py-3.5 text-xs">
                <div>
                  <span className="text-stone-500">Waves</span>
                  <div className="font-mono-tabular font-semibold text-stone-200">
                    {selectedMap.waves.length} Encounters
                  </div>
                </div>
                <div>
                  <span className="text-stone-500">Checkpoints</span>
                  <div className="font-mono-tabular font-semibold text-stone-200">
                    {selectedMap.checkpoints}
                  </div>
                </div>
                <div>
                  <span className="text-stone-500">Pickups</span>
                  <div className="font-semibold capitalize text-stone-200">
                    {selectedMap.pickupFrequency.replace('_', ' ')}
                  </div>
                </div>
                <div>
                  <span className="text-stone-500">Best Score</span>
                  <div className="font-mono-tabular font-semibold text-amber-400">
                    {(progress.bestScores[selectedMap.id] || 0).toLocaleString()}
                  </div>
                </div>
              </div>

              {/* Difficulty Mode Selector */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold text-stone-400">Difficulty Mode</span>
                <div className="grid grid-cols-3 gap-2">
                  {(['normal', 'hard', 'nightmare'] as DifficultyMode[]).map((d) => (
                    <button
                      key={d}
                      onClick={() => setDifficulty(d)}
                      className={`rounded-md border px-3 py-2 text-xs font-semibold capitalize transition-colors ${
                        difficulty === d
                          ? 'border-amber-500 bg-amber-600/20 text-amber-300'
                          : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <button
              disabled={!isUnlocked}
              onClick={() => onSelectMap(selectedMap.id, difficulty)}
              className={`mt-6 flex items-center justify-center gap-2 rounded-lg px-5 py-3.5 font-semibold transition-colors ${
                isUnlocked
                  ? 'bg-amber-600 text-stone-950 hover:bg-amber-500'
                  : 'cursor-not-allowed bg-stone-800 text-stone-500'
              }`}
            >
              {isUnlocked ? (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  Deploy to {selectedMap.name}
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" />
                  Clear Map {selectedMap.id - 1} to Unlock
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
