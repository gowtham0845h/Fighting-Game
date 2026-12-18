import { useState } from 'react';
import { Copy, Check, Users, X, Play, BookOpen } from 'lucide-react';
import type { ArmorSkinId, DifficultyMode, HeroId, ProgressData, RoomState, SettingsData } from '../game/types';
import { MAPS } from '../game/maps/MapDefinitions';
import { ARMOR_SKINS } from '../game/storage';
import { HERO_ROSTER, getHeroDef } from '../game/heroes';
import { networkManager } from '../game/network/NetworkManager';

interface LobbyModalProps {
  initialMode: 'coop' | 'versus';
  room: RoomState | null;
  progress: ProgressData;
  settings: SettingsData;
  onClose: () => void;
  onUpdateSkin: (skinId: ArmorSkinId) => void;
  onUpdateHero: (heroId: HeroId) => void;
}

export function LobbyModal({
  initialMode,
  room,
  progress,
  settings,
  onClose,
  onUpdateSkin,
  onUpdateHero,
}: LobbyModalProps) {
  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [busy, setBusy] = useState(false);

  const isHost = room ? room.hostId === networkManager.myId : false;

  const handleCreate = async (mode: 'coop' | 'versus') => {
    setError('');
    setBusy(true);
    const res = await networkManager.createRoom({
      name: settings.playerName,
      mode,
      mapId: Math.min(progress.unlockedMap, 1),
      difficultyMode: 'normal',
      skinId: settings.selectedSkin,
      heroId: settings.selectedHero,
      costumeVariant: settings.heroCostumes[settings.selectedHero] || 'standard',
      unlockedMaxMap: progress.unlockedMap,
    });
    setBusy(false);
    if (!res.ok && res.error) setError(res.error);
  };

  const handleJoin = async () => {
    const clean = joinCode.trim().toUpperCase();
    if (clean.length !== 6) {
      setError('Enter a valid 6-character room code.');
      return;
    }
    setError('');
    setBusy(true);
    const res = await networkManager.joinRoom({
      code: clean,
      name: settings.playerName,
      skinId: settings.selectedSkin,
      heroId: settings.selectedHero,
      costumeVariant: settings.heroCostumes[settings.selectedHero] || 'standard',
      unlockedMaxMap: progress.unlockedMap,
    });
    setBusy(false);
    if (!res.ok && res.error) setError(res.error);
  };

  const handleStart = async () => {
    setError('');
    const res = await networkManager.startGame();
    if (!res.ok && res.error) setError(res.error);
  };

  const handleCopyCode = () => {
    if (!room) return;
    navigator.clipboard?.writeText(room.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-6">
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-stone-800 bg-stone-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-800 px-6 py-4">
          <div className="flex items-center gap-3">
            <Users className="h-5 w-5 text-amber-500" />
            <h2 className="font-display text-2xl font-bold tracking-wide text-stone-100">
              Online Multiplayer Lobby
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowGuide((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg border border-stone-800 bg-stone-900 px-3 py-1.5 text-xs font-medium text-stone-300 hover:text-stone-100"
            >
              <BookOpen className="h-3.5 w-3.5 text-amber-500" />
              {showGuide ? 'Back to Lobby' : 'How to Test with Friends'}
            </button>
            <button
              onClick={() => {
                if (room) networkManager.leaveRoom();
                onClose();
              }}
              aria-label="Close Lobby"
              className="rounded-lg border border-stone-800 bg-stone-900 p-2 text-stone-400 hover:text-stone-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="iron-scroll flex-1 overflow-y-auto p-6">
          {showGuide ? (
            <div className="flex flex-col gap-4 text-sm text-stone-300">
              <h3 className="font-display text-xl font-bold text-stone-100">
                Step-by-Step: Running & Testing Multiplayer with a Friend
              </h3>
              <ol className="list-decimal space-y-2.5 pl-5 leading-relaxed">
                <li>
                  Ensure the server is running via <code className="font-mono-tabular rounded bg-stone-900 px-1.5 py-0.5 text-amber-400">npm run dev</code> (or <code className="font-mono-tabular rounded bg-stone-900 px-1.5 py-0.5 text-amber-400">npm start</code> after build) on port 3000. Socket.io runs alongside Express on the same port.
                </li>
                <li>
                  Share your app URL (or test locally in two separate Chrome tabs / an incognito window).
                </li>
                <li>
                  <strong>Host:</strong> Click <em>Create Co-op Room</em> or <em>Create Versus Room</em>. A unique 6-character code appears at the top of the lobby.
                </li>
                <li>
                  <strong>Friends:</strong> Open the same URL, click <em>Create / Join Room</em>, enter the 6-character code, and click <em>Join Room</em>.
                </li>
                <li>
                  Everyone selects their armor skin and clicks <em>Ready</em>. The Host picks an unlocked Map and Difficulty, then clicks <em>Start Match</em>.
                </li>
                <li>
                  The Host runs authoritative enemy/boss AI and damage validation, while all players use client-side prediction & smooth interpolation. If someone disconnects, their character is cleanly removed and the match continues!
                </li>
              </ol>
            </div>
          ) : !room ? (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div className="flex flex-col justify-between gap-4 rounded-xl border border-stone-800 bg-stone-900/50 p-6">
                <div>
                  <h3 className="font-display text-xl font-bold text-stone-100">Create a Room</h3>
                  <p className="mt-1.5 text-sm text-stone-400">
                    Host a 1–4 player Co-op campaign run or a 2–4 player Versus arena duel.
                  </p>
                </div>
                <div className="flex flex-col gap-2.5">
                  <button
                    disabled={busy}
                    onClick={() => handleCreate('coop')}
                    className={`rounded-lg px-4 py-3 text-sm font-semibold transition-colors ${
                      initialMode === 'coop'
                        ? 'bg-amber-600 text-stone-950 hover:bg-amber-500'
                        : 'border border-stone-700 bg-stone-800 text-stone-100 hover:bg-stone-700'
                    }`}
                  >
                    Create Co-op Room (1–4 Players)
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => handleCreate('versus')}
                    className={`rounded-lg px-4 py-3 text-sm font-semibold transition-colors ${
                      initialMode === 'versus'
                        ? 'bg-amber-600 text-stone-950 hover:bg-amber-500'
                        : 'border border-stone-700 bg-stone-800 text-stone-100 hover:bg-stone-700'
                    }`}
                  >
                    Create Versus Room (2–4 Players)
                  </button>
                </div>
              </div>

              <div className="flex flex-col justify-between gap-4 rounded-xl border border-stone-800 bg-stone-900/50 p-6">
                <div>
                  <h3 className="font-display text-xl font-bold text-stone-100">Join by Room Code</h3>
                  <p className="mt-1.5 text-sm text-stone-400">
                    Enter the 6-character code shared by your friend to join their lobby.
                  </p>
                </div>
                <div className="flex flex-col gap-3">
                  <input
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 6))}
                    placeholder="ABC123"
                    className="font-mono-tabular rounded-lg border border-stone-700 bg-stone-950 px-4 py-3 text-center text-xl font-bold tracking-[0.25em] text-amber-400 uppercase focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    disabled={busy}
                    onClick={handleJoin}
                    className="rounded-lg bg-stone-100 px-4 py-3 text-sm font-semibold text-stone-950 transition-colors hover:bg-white"
                  >
                    Join Room
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-6">
              {/* Room Code & Controls */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-stone-800 bg-stone-900/60 p-4">
                <div className="flex items-center gap-4">
                  <div>
                    <span className="text-xs text-stone-400">Room Code</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tabular text-2xl font-bold tracking-widest text-amber-400">
                        {room.code}
                      </span>
                      <button
                        onClick={handleCopyCode}
                        className="rounded border border-stone-700 bg-stone-800 p-1.5 text-stone-300 hover:text-white"
                        title="Copy Room Code"
                      >
                        {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <div className="h-8 w-px bg-stone-800" />
                  <div className="text-xs text-stone-300">
                    Mode: <strong className="uppercase text-stone-100">{room.mode}</strong> ·{' '}
                    Players: <strong className="font-mono-tabular">{room.players.length}/4</strong>
                  </div>
                </div>

                {isHost && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={room.mode}
                      onChange={(e) =>
                        networkManager.updateRoomConfig({ mode: e.target.value as 'coop' | 'versus' })
                      }
                      className="rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-xs text-stone-200"
                    >
                      <option value="coop">Co-op Campaign</option>
                      <option value="versus">Versus Arena</option>
                    </select>

                    <select
                      value={room.mapId}
                      onChange={(e) =>
                        networkManager.updateRoomConfig({ mapId: Number(e.target.value) })
                      }
                      className="rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-xs text-stone-200"
                    >
                      {MAPS.filter((m) => m.id <= (room.players.find((p) => p.isHost)?.unlockedMaxMap || 1)).map(
                        (m) => (
                          <option key={m.id} value={m.id}>
                            Map {m.id}: {m.name}
                          </option>
                        )
                      )}
                    </select>

                    <select
                      value={room.difficultyMode}
                      onChange={(e) =>
                        networkManager.updateRoomConfig({ difficultyMode: e.target.value as DifficultyMode })
                      }
                      className="rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-xs text-stone-200"
                    >
                      <option value="normal">Normal</option>
                      <option value="hard">Hard</option>
                      <option value="nightmare">Nightmare</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Players List */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {room.players.map((pl) => {
                  const isMe = pl.id === networkManager.myId;
                  return (
                    <div
                      key={pl.id}
                      className="flex items-center justify-between rounded-lg border border-stone-800 bg-stone-900/50 px-4 py-3"
                    >
                      <div>
                        <div className="flex items-center gap-2 text-sm font-semibold text-stone-100">
                          <span>{pl.name}</span>
                          {pl.isHost && <span className="text-xs text-amber-400">· Host</span>}
                          {isMe && <span className="text-xs text-stone-400">(You)</span>}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-stone-400">
                          <span className="font-medium text-amber-400">{getHeroDef(pl.heroId).name}</span>
                          <span aria-hidden="true">·</span>
                          <span>{ARMOR_SKINS.find((s) => s.id === pl.skinId)?.name || 'Iron Vanguard'}</span>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-semibold ${
                          pl.ready || pl.isHost ? 'text-emerald-400' : 'text-stone-500'
                        }`}
                      >
                        {pl.isHost ? 'Host' : pl.ready ? 'Ready' : 'Not Ready'}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Local Hero & Skin Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-stone-800 pt-4">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-stone-400">Hero:</span>
                    <select
                      value={settings.selectedHero}
                      onChange={(e) => {
                        const h = e.target.value as HeroId;
                        onUpdateHero(h);
                        networkManager.changeHero(h, settings.heroCostumes[h] || 'standard');
                      }}
                      className="rounded-lg border border-stone-700 bg-stone-900 px-3 py-2 text-xs text-amber-300"
                    >
                      {HERO_ROSTER.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name} ({h.title})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs text-stone-400">Armor:</span>
                    <select
                      value={settings.selectedSkin}
                      onChange={(e) => {
                        const s = e.target.value as ArmorSkinId;
                        onUpdateSkin(s);
                        networkManager.changeSkin(s);
                      }}
                      className="rounded-lg border border-stone-700 bg-stone-900 px-3 py-2 text-xs text-stone-200"
                    >
                      {ARMOR_SKINS.filter((s) => progress.unlockedSkins.includes(s.id)).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {!isHost && (
                    <button
                      onClick={() => networkManager.toggleReady()}
                      className="rounded-lg border border-amber-500 bg-stone-900 px-5 py-2.5 text-sm font-semibold text-amber-400 hover:bg-stone-800"
                    >
                      Toggle Ready
                    </button>
                  )}
                  {isHost && (
                    <button
                      onClick={handleStart}
                      className="flex items-center gap-2 rounded-lg bg-amber-600 px-6 py-2.5 text-sm font-semibold text-stone-950 hover:bg-amber-500"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      Start Match
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="mt-4 rounded-lg border border-red-900/60 bg-red-950/50 px-4 py-2.5 text-xs text-red-300">
              {error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
