import { useCallback, useEffect, useRef, useState } from 'react';
import { GameEngine } from './game/engine/GameEngine';
import { getMapDef } from './game/maps/MapDefinitions';
import { audioEngine } from './game/audio/AudioEngine';
import { networkManager } from './game/network/NetworkManager';
import { loadProgress, loadSettings, saveSettings } from './game/storage';
import type {
  ArmorSkinId,
  DifficultyMode,
  EnemyType,
  FloatingDamageUI,
  GameMode,
  HeroCostumeId,
  HeroId,
  HUDState,
  MapCompleteStats,
  ProgressData,
  RoomState,
  SettingsData,
} from './game/types';

import { MainMenu } from './components/MainMenu';
import { LoadingScreen } from './components/LoadingScreen';
import { MapSelectModal } from './components/MapSelectModal';
import { LobbyModal } from './components/LobbyModal';
import { SettingsModal } from './components/SettingsModal';
import { ArmoryAchievementsModal } from './components/ArmoryAchievementsModal';
import { HeroSelectModal } from './components/HeroSelectModal';
import { GameHUD } from './components/GameHUD';
import { DebugSpawnModal, MapCompleteModal, PauseModal } from './components/GameModals';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [settings, setSettings] = useState<SettingsData>(() => loadSettings());
  const [progress, setProgress] = useState<ProgressData>(() => loadProgress());

  const [screen, setScreen] = useState<'menu' | 'loading' | 'playing'>('menu');
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [loadingMapId, setLoadingMapId] = useState(1);

  const [showMapSelect, setShowMapSelect] = useState(false);
  const [lobbyMode, setLobbyMode] = useState<'coop' | 'versus' | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showArmory, setShowArmory] = useState(false);
  const [showHeroSelect, setShowHeroSelect] = useState(false);
  const [quitNotice, setQuitNotice] = useState(false);

  const [paused, setPaused] = useState(false);
  const [showDebugMenu, setShowDebugMenu] = useState(false);
  const [mapResult, setMapResult] = useState<MapCompleteStats | null>(null);

  const [hud, setHud] = useState<HUDState | null>(null);
  const [floatingDamages, setFloatingDamages] = useState<FloatingDamageUI[]>([]);

  const [room, setRoom] = useState<RoomState | null>(null);
  const activeRunRef = useRef<{
    mapId: number;
    mode: GameMode;
    difficulty: DifficultyMode;
    room: RoomState | null;
  }>({
    mapId: 1,
    mode: 'coop',
    difficulty: 'normal',
    room: null,
  });

  const launchMatch = useCallback(
    (params: { mapId: number; mode: GameMode; difficulty: DifficultyMode; room?: RoomState | null }) => {
      audioEngine.unlock();
      audioEngine.playUIClick();

      activeRunRef.current = {
        mapId: params.mapId,
        mode: params.mode,
        difficulty: params.difficulty,
        room: params.room || null,
      };

      setShowMapSelect(false);
      setLobbyMode(null);
      setShowSettings(false);
      setShowArmory(false);
      setShowHeroSelect(false);
      setPaused(false);
      setShowDebugMenu(false);
      setMapResult(null);
      setQuitNotice(false);

      setLoadingMapId(params.mapId);
      setLoadingProgress(15);
      setScreen('loading');

      let p = 15;
      const timer = window.setInterval(() => {
        p = Math.min(92, p + 22);
        setLoadingProgress(p);
      }, 85);

      window.setTimeout(() => {
        clearInterval(timer);
        setLoadingProgress(100);
        engineRef.current?.startMatch({
          mapId: params.mapId,
          mode: params.mode,
          difficultyMode: params.difficulty,
          room: params.room || null,
        });
        setScreen('playing');
      }, 420);
    },
    []
  );

  // Mount Three.js WebGL Engine once
  useEffect(() => {
    if (!canvasMountRef.current) return;
    const engine = new GameEngine(canvasMountRef.current, settings, {
      onHudUpdate: (nextHud) => setHud(nextHud),
      onFloatingDamage: (dmg) => {
        setFloatingDamages((prev) => [...prev.slice(-18), dmg]);
        window.setTimeout(() => {
          setFloatingDamages((prev) => prev.filter((item) => item.id !== dmg.id));
        }, 850);
      },
      onMapComplete: (stats) => {
        setMapResult(stats);
        setProgress(loadProgress());
      },
      onPauseToggle: () => {
        setPaused((prev) => {
          const next = !prev;
          engineRef.current?.setPaused(next);
          return next;
        });
      },
      onDebugMenuToggle: () => {
        setShowDebugMenu((prev) => {
          const next = !prev;
          engineRef.current?.setPaused(next);
          return next;
        });
      },
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Wire room events
  useEffect(() => {
    networkManager.onRoomUpdated = (nextRoom) => setRoom(nextRoom ? { ...nextRoom } : null);
    networkManager.onGameStarted = (startedRoom) => {
      setRoom(startedRoom);
      launchMatch({
        mapId: startedRoom.mapId,
        mode: startedRoom.mode,
        difficulty: startedRoom.difficultyMode,
        room: startedRoom,
      });
    };
    networkManager.onReturnedToLobby = (lobbyRoom) => {
      setRoom(lobbyRoom);
      engineRef.current?.returnToMenu();
      setScreen('menu');
      setLobbyMode(lobbyRoom.mode);
    };
  }, [launchMatch]);

  const handleSettingsChange = (next: SettingsData) => {
    setSettings(next);
    saveSettings(next);
    engineRef.current?.applySettings(next);
  };

  const handleSelectSkin = (skinId: ArmorSkinId) => {
    const next = { ...settings, selectedSkin: skinId };
    handleSettingsChange(next);
  };

  const handleSelectHero = (heroId: HeroId, costumeVariant?: HeroCostumeId) => {
    const next: SettingsData = {
      ...settings,
      selectedHero: heroId,
      heroCostumes: {
        ...settings.heroCostumes,
        [heroId]: costumeVariant || settings.heroCostumes[heroId] || 'standard',
      },
    };
    handleSettingsChange(next);
    if (networkManager.room) {
      networkManager.changeHero(heroId, next.heroCostumes[heroId] || 'standard');
    }
  };

  const handleReturnToMenu = () => {
    audioEngine.playUIClick();
    if (networkManager.room) {
      networkManager.leaveRoom();
      setRoom(null);
    }
    engineRef.current?.returnToMenu();
    setPaused(false);
    setShowDebugMenu(false);
    setMapResult(null);
    setHud(null);
    setScreen('menu');
  };

  const handleResume = () => {
    audioEngine.playUIClick();
    setPaused(false);
    engineRef.current?.setPaused(false);
  };

  const handleRestart = () => {
    const run = activeRunRef.current;
    launchMatch({
      mapId: run.mapId,
      mode: run.mode,
      difficulty: run.difficulty,
      room: run.room,
    });
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-stone-950">
      {/* Isolated WebGL Canvas Mount Container */}
      <div ref={canvasMountRef} className="absolute inset-0 h-full w-full" />

      {/* Main Menu */}
      {screen === 'menu' && (
        <MainMenu
          progress={progress}
          settings={settings}
          quitNotice={quitNotice}
          onStartOpenWorld={() => {
            launchMatch({
              mapId: 1,
              mode: 'open_world',
              difficulty: 'normal',
            });
          }}
          onPlaySolo={() => {
            audioEngine.unlock();
            audioEngine.playUIClick();
            setShowMapSelect(true);
          }}
          onPlayTraining={() => {
            launchMatch({
              mapId: 1,
              mode: 'training',
              difficulty: 'normal',
            });
          }}
          onOpenMultiplayer={(mode) => {
            audioEngine.unlock();
            audioEngine.playUIClick();
            setLobbyMode(mode);
          }}
          onOpenHeroSelect={() => {
            audioEngine.unlock();
            audioEngine.playUIClick();
            setShowHeroSelect(true);
          }}
          onOpenArmory={() => {
            audioEngine.unlock();
            audioEngine.playUIClick();
            setShowArmory(true);
          }}
          onOpenSettings={() => {
            audioEngine.unlock();
            audioEngine.playUIClick();
            setShowSettings(true);
          }}
          onQuit={() => {
            audioEngine.playUIClick();
            setQuitNotice(true);
          }}
        />
      )}

      {/* Loading Screen */}
      {screen === 'loading' && (
        <LoadingScreen
          map={getMapDef(loadingMapId)}
          progress={loadingProgress}
          isOpenWorld={activeRunRef.current.mode === 'open_world'}
        />
      )}

      {/* In-Game HUD */}
      {screen === 'playing' && hud && (
        <GameHUD
          hud={hud}
          floatingDamages={floatingDamages}
          isMultiplayer={Boolean(room)}
          onSendEmote={(emote, text) => engineRef.current?.sendEmote(emote, text)}
        />
      )}

      {/* Map Selection */}
      {showMapSelect && (
        <MapSelectModal
          progress={progress}
          onClose={() => setShowMapSelect(false)}
          onSelectMap={(mapId, difficulty) =>
            launchMatch({ mapId, mode: 'coop', difficulty })
          }
        />
      )}

      {/* Multiplayer Room Lobby */}
      {lobbyMode && (
        <LobbyModal
          initialMode={lobbyMode}
          room={room}
          progress={progress}
          settings={settings}
          onClose={() => setLobbyMode(null)}
          onUpdateSkin={handleSelectSkin}
          onUpdateHero={(heroId) => handleSelectHero(heroId)}
        />
      )}

      {/* Hero Roster & Costumes */}
      {showHeroSelect && (
        <HeroSelectModal
          settings={settings}
          progress={progress}
          onSelectHero={handleSelectHero}
          onClose={() => setShowHeroSelect(false)}
        />
      )}

      {/* Armory, Skins, Achievements & Leaderboard */}
      {showArmory && (
        <ArmoryAchievementsModal
          progress={progress}
          settings={settings}
          onSelectSkin={handleSelectSkin}
          onClose={() => setShowArmory(false)}
        />
      )}

      {/* Settings */}
      {showSettings && (
        <SettingsModal
          settings={settings}
          onChange={handleSettingsChange}
          onClose={() => setShowSettings(false)}
        />
      )}

      {/* Pause Menu */}
      {screen === 'playing' && paused && !mapResult && !showSettings && !showDebugMenu && (
        <PauseModal
          onResume={handleResume}
          onRestart={handleRestart}
          onOpenSettings={() => setShowSettings(true)}
          onQuitToMenu={handleReturnToMenu}
        />
      )}

      {/* Debug Spawn Menu (F1) */}
      {screen === 'playing' && showDebugMenu && (
        <DebugSpawnModal
          currentHero={hud?.heroId || settings.selectedHero}
          currentQuality={settings.quality}
          freeForAllBots={hud?.freeForAllBots ?? false}
          onSpawn={(type: EnemyType, level: number, isElite: boolean) => {
            engineRef.current?.debugSpawnEnemy(type, level, isElite);
            engineRef.current?.setPaused(false);
          }}
          onSwitchHero={(heroId) => {
            engineRef.current?.debugSwitchHero(heroId);
          }}
          onFillUltimate={() => {
            engineRef.current?.debugFillUltimate();
          }}
          onChangeQuality={(q) => {
            handleSettingsChange({ ...settings, quality: q, autoQuality: false });
          }}
          onTogglePerfOverlay={() => {
            engineRef.current?.togglePerfOverlay();
          }}
          onToggleFreeForAll={() => {
            engineRef.current?.toggleFreeForAllBots();
          }}
          onClose={() => {
            setShowDebugMenu(false);
            engineRef.current?.setPaused(false);
          }}
        />
      )}

      {/* Map Complete / Game Complete Credits */}
      {screen === 'playing' && mapResult && (
        <MapCompleteModal
          stats={mapResult}
          isOpenWorld={activeRunRef.current.mode === 'open_world'}
          onRetry={handleRestart}
          onNextMap={(nextId) =>
            launchMatch({
              mapId: nextId,
              mode: activeRunRef.current.mode,
              difficulty: activeRunRef.current.difficulty,
              room: activeRunRef.current.room,
            })
          }
          onReturnMenu={handleReturnToMenu}
        />
      )}
    </div>
  );
}
