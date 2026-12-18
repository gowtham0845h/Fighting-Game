import { useState } from 'react';
import { Lock, Check, Trophy, Shield, Medal, X } from 'lucide-react';
import type { ArmorSkinId, ProgressData, SettingsData } from '../game/types';
import { ACHIEVEMENTS, ARMOR_SKINS } from '../game/storage';

interface ArmoryAchievementsModalProps {
  progress: ProgressData;
  settings: SettingsData;
  onSelectSkin: (skinId: ArmorSkinId) => void;
  onClose: () => void;
}

export function ArmoryAchievementsModal({
  progress,
  settings,
  onSelectSkin,
  onClose,
}: ArmoryAchievementsModalProps) {
  const [tab, setTab] = useState<'skins' | 'achievements' | 'leaderboard'>('skins');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6">
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-stone-800 bg-stone-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-800 px-6 py-4">
          <div className="flex items-center gap-4">
            <h2 className="font-display text-2xl font-bold tracking-wide text-stone-100">
              Armory & Chronicle
            </h2>
            <div className="flex items-center gap-1 rounded-lg bg-stone-900 p-1">
              <button
                onClick={() => setTab('skins')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                  tab === 'skins' ? 'bg-amber-600 text-stone-950' : 'text-stone-400 hover:text-stone-100'
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                Armor Skins
              </button>
              <button
                onClick={() => setTab('achievements')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                  tab === 'achievements' ? 'bg-amber-600 text-stone-950' : 'text-stone-400 hover:text-stone-100'
                }`}
              >
                <Trophy className="h-3.5 w-3.5" />
                Achievements ({progress.achievements.length}/{ACHIEVEMENTS.length})
              </button>
              <button
                onClick={() => setTab('leaderboard')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                  tab === 'leaderboard' ? 'bg-amber-600 text-stone-950' : 'text-stone-400 hover:text-stone-100'
                }`}
              >
                <Medal className="h-3.5 w-3.5" />
                Leaderboard
              </button>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Close Armory"
            className="rounded-lg border border-stone-800 bg-stone-900 p-2 text-stone-400 hover:text-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="iron-scroll flex-1 overflow-y-auto p-6">
          {tab === 'skins' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {ARMOR_SKINS.map((skin) => {
                const unlocked = progress.unlockedSkins.includes(skin.id);
                const equipped = settings.selectedSkin === skin.id;
                const swatch = `#${skin.accentColor.toString(16).padStart(6, '0')}`;
                const baseSwatch = `#${skin.primaryColor.toString(16).padStart(6, '0')}`;

                return (
                  <button
                    key={skin.id}
                    disabled={!unlocked}
                    onClick={() => unlocked && onSelectSkin(skin.id)}
                    className={`flex items-center justify-between rounded-xl border p-4 text-left transition-colors ${
                      equipped
                        ? 'border-amber-500 bg-stone-900'
                        : unlocked
                          ? 'border-stone-800 bg-stone-900/50 hover:border-stone-700'
                          : 'cursor-not-allowed border-stone-900 bg-stone-950 opacity-55'
                    }`}
                  >
                    <div className="flex items-center gap-3.5">
                      <div
                        className="h-11 w-11 rounded-lg border border-stone-700"
                        style={{
                          background: `linear-gradient(135deg, ${baseSwatch} 55%, ${swatch} 100%)`,
                        }}
                      />
                      <div>
                        <div className="font-display text-lg font-bold text-stone-100">
                          {skin.name}
                        </div>
                        <div className="text-xs text-stone-400">
                          {skin.unlockMap === 0
                            ? 'Standard Vanguard Plate'
                            : `Unlocked by clearing Map ${skin.unlockMap}`}
                        </div>
                      </div>
                    </div>
                    {equipped ? (
                      <Check className="h-5 w-5 text-amber-400" />
                    ) : !unlocked ? (
                      <Lock className="h-4 w-4 text-stone-600" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}

          {tab === 'achievements' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {ACHIEVEMENTS.map((ach) => {
                const unlocked = progress.achievements.includes(ach.id);
                return (
                  <div
                    key={ach.id}
                    className={`flex items-start gap-3 rounded-xl border p-4 ${
                      unlocked
                        ? 'border-amber-600/40 bg-stone-900/70'
                        : 'border-stone-800/80 bg-stone-950 opacity-60'
                    }`}
                  >
                    <Trophy
                      className={`mt-0.5 h-5 w-5 shrink-0 ${
                        unlocked ? 'text-amber-400' : 'text-stone-600'
                      }`}
                    />
                    <div>
                      <div className="font-semibold text-stone-100">{ach.title}</div>
                      <div className="mt-0.5 text-xs text-stone-400">{ach.description}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'leaderboard' && (
            <div className="overflow-x-auto">
              {progress.leaderboard.length === 0 ? (
                <p className="py-12 text-center text-sm text-stone-500">
                  Complete any map to record your first score on the local leaderboard.
                </p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-stone-800 text-stone-400">
                      <th className="py-2.5 pr-4">#</th>
                      <th className="py-2.5 pr-4">Fighter</th>
                      <th className="py-2.5 pr-4">Map</th>
                      <th className="py-2.5 pr-4">Difficulty</th>
                      <th className="py-2.5 pr-4">Time</th>
                      <th className="py-2.5 pr-4 text-right">Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {progress.leaderboard.map((entry, idx) => (
                      <tr key={idx} className="border-b border-stone-900 text-stone-200">
                        <td className="font-mono-tabular py-2.5 pr-4 text-stone-500">{idx + 1}</td>
                        <td className="py-2.5 pr-4 font-semibold">{entry.playerName}</td>
                        <td className="font-mono-tabular py-2.5 pr-4">Map {entry.mapId}</td>
                        <td className="py-2.5 pr-4 capitalize text-stone-400">{entry.difficulty}</td>
                        <td className="font-mono-tabular py-2.5 pr-4">{entry.timeSeconds}s</td>
                        <td className="font-mono-tabular py-2.5 pr-4 text-right font-bold text-amber-400">
                          {entry.score.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
