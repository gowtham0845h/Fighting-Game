import { useEffect, useState } from 'react';
import { X, RotateCcw, Gamepad2 } from 'lucide-react';
import type { FpsTarget, KeyBindings, QualityPreset, SensitivityCurve, SettingsData } from '../game/types';
import { DEFAULT_SETTINGS, formatKeyCode } from '../game/storage';

interface SettingsModalProps {
  settings: SettingsData;
  onChange: (next: SettingsData) => void;
  onClose: () => void;
}

const KEY_LABELS: Array<{ key: keyof KeyBindings; label: string }> = [
  { key: 'moveForward', label: 'Move Forward' },
  { key: 'moveBack', label: 'Move Backward' },
  { key: 'moveLeft', label: 'Move Left' },
  { key: 'moveRight', label: 'Move Right' },
  { key: 'sprint', label: 'Sprint' },
  { key: 'jump', label: 'Jump / Double Jump' },
  { key: 'crouch', label: 'Crouch / Slide' },
  { key: 'dodge', label: 'Dodge / Air Dash' },
  { key: 'block', label: 'Block / Parry' },
  { key: 'special', label: 'Hero Special' },
  { key: 'ultimate', label: 'Hero Ultimate' },
  { key: 'grab', label: 'Loot / Grab / Revive' },
  { key: 'medkit', label: 'Use Medkit' },
  { key: 'reload', label: 'Reload Weapon' },
  { key: 'cameraToggle', label: 'TPS / FPS Camera' },
  { key: 'shoulderSwap', label: 'Swap Shoulder' },
  { key: 'lockOn', label: 'Lock-On Target' },
  { key: 'debugMenu', label: 'Debug Spawn Menu' },
  { key: 'perfOverlay', label: 'FPS / Perf Overlay' },
];

export function SettingsModal({ settings, onChange, onClose }: SettingsModalProps) {
  const [listeningKey, setListeningKey] = useState<keyof KeyBindings | null>(null);
  const [activeKeys, setActiveKeys] = useState<string[]>([]);
  const [activeMouse, setActiveMouse] = useState<string[]>([]);
  const [gamepadInfo, setGamepadInfo] = useState<{
    name: string;
    lx: number;
    ly: number;
    rx: number;
    ry: number;
    buttons: number[];
  } | null>(null);

  useEffect(() => {
    if (!listeningKey) return;
    const handler = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onChange({
        ...settings,
        keyBindings: {
          ...settings.keyBindings,
          [listeningKey]: e.code,
        },
      });
      setListeningKey(null);
    };
    window.addEventListener('keydown', handler, { capture: true });
    return () => window.removeEventListener('keydown', handler, { capture: true });
  }, [listeningKey, settings, onChange]);

  // Live Input Tester listener (keyboard + mouse + gamepad)
  useEffect(() => {
    const downKeys = new Set<string>();
    const downMouse = new Set<string>();
    const btnName = (b: number) => (b === 0 ? 'LMB' : b === 1 ? 'MMB' : b === 2 ? 'RMB' : `M${b}`);

    const onKD = (e: KeyboardEvent) => {
      downKeys.add(e.code);
      setActiveKeys(Array.from(downKeys));
    };
    const onKU = (e: KeyboardEvent) => {
      downKeys.delete(e.code);
      setActiveKeys(Array.from(downKeys));
    };
    const onMD = (e: MouseEvent) => {
      downMouse.add(btnName(e.button));
      setActiveMouse(Array.from(downMouse));
    };
    const onMU = (e: MouseEvent) => {
      downMouse.delete(btnName(e.button));
      setActiveMouse(Array.from(downMouse));
    };

    window.addEventListener('keydown', onKD);
    window.addEventListener('keyup', onKU);
    window.addEventListener('mousedown', onMD);
    window.addEventListener('mouseup', onMU);

    let rafId = 0;
    const pollPad = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = pads[0];
      if (gp) {
        const pressedIdx: number[] = [];
        gp.buttons.forEach((b, idx) => {
          if (b.pressed) pressedIdx.push(idx);
        });
        setGamepadInfo({
          name: gp.id.slice(0, 32),
          lx: Number((gp.axes[0] ?? 0).toFixed(2)),
          ly: Number((gp.axes[1] ?? 0).toFixed(2)),
          rx: Number((gp.axes[2] ?? 0).toFixed(2)),
          ry: Number((gp.axes[3] ?? 0).toFixed(2)),
          buttons: pressedIdx,
        });
      } else {
        setGamepadInfo(null);
      }
      rafId = requestAnimationFrame(pollPad);
    };
    rafId = requestAnimationFrame(pollPad);

    return () => {
      window.removeEventListener('keydown', onKD);
      window.removeEventListener('keyup', onKU);
      window.removeEventListener('mousedown', onMD);
      window.removeEventListener('mouseup', onMU);
      cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-stone-800 bg-stone-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-800 px-6 py-4">
          <h2 className="font-display text-2xl font-bold tracking-wide text-stone-100">
            Settings
          </h2>
          <button
            onClick={onClose}
            aria-label="Close Settings"
            className="rounded-lg border border-stone-800 bg-stone-900 p-2 text-stone-400 hover:text-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="iron-scroll flex flex-1 flex-col gap-6 overflow-y-auto p-6">
          {/* Player Name & Graphics Quality */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-xs font-medium text-stone-300">
              Fighter Name
              <input
                value={settings.playerName}
                onChange={(e) => onChange({ ...settings, playerName: e.target.value.slice(0, 18) })}
                className="rounded-lg border border-stone-800 bg-stone-900 px-3 py-2 text-sm text-stone-100 focus:border-amber-500 focus:outline-none"
              />
            </label>

            <div className="flex flex-col gap-1.5 text-xs font-medium text-stone-300">
              <span>Graphics Quality</span>
              <div className="grid grid-cols-4 gap-2">
                {(['low', 'medium', 'high', 'ultra'] as QualityPreset[]).map((q) => (
                  <button
                    key={q}
                    onClick={() => onChange({ ...settings, quality: q })}
                    className={`rounded-lg border py-2 text-xs font-semibold capitalize transition-colors ${
                      settings.quality === q
                        ? 'border-amber-500 bg-amber-600/20 text-amber-300'
                        : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* FPS Visual Target */}
          <div className="flex flex-col gap-1.5 text-xs font-medium text-stone-300">
            <div className="flex items-center justify-between">
              <span>Render Target Mode</span>
              <span className="text-[11px] text-stone-500">Controls dynamic resolution & quality scaling floor</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {([
                { fps: 30 as FpsTarget, title: '30 FPS • Max Visuals', sub: 'Prioritizes crisp lighting, shadows & post-FX' },
                { fps: 60 as FpsTarget, title: '60 FPS • Competitive', sub: 'Aggressively scales resolution for high frame rate' },
              ]).map((opt) => (
                <button
                  key={opt.fps}
                  onClick={() => onChange({ ...settings, fpsTarget: opt.fps })}
                  className={`flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors ${
                    (settings.fpsTarget ?? 30) === opt.fps
                      ? 'border-amber-500 bg-amber-600/20 text-amber-200'
                      : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
                  }`}
                >
                  <span className="text-xs font-semibold">{opt.title}</span>
                  <span className="text-[11px] text-stone-400">{opt.sub}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Graphics & Feel Toggles */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {[
              { key: 'autoQuality' as const, label: 'Auto-FPS Quality' },
              { key: 'motionBlurEnabled' as const, label: 'Dash Motion Blur' },
              { key: 'hitStopEnabled' as const, label: 'Impact Hit-Stop' },
              { key: 'invertY' as const, label: 'Invert Look Y' },
              { key: 'autoSprint' as const, label: 'Auto-Sprint' },
              { key: 'toggleBlock' as const, label: 'Toggle Block (vs Hold)' },
            ].map((item) => {
              const enabled = settings[item.key];
              return (
                <button
                  key={item.key}
                  onClick={() => onChange({ ...settings, [item.key]: !enabled })}
                  className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                    enabled
                      ? 'border-amber-500/60 bg-amber-600/15 text-amber-200'
                      : 'border-stone-800 bg-stone-900/60 text-stone-400 hover:text-stone-200'
                  }`}
                >
                  <span>{item.label}</span>
                  <span className={`font-mono-tabular text-[11px] font-bold ${enabled ? 'text-amber-400' : 'text-stone-500'}`}>
                    {enabled ? 'ON' : 'OFF'}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Audio, Camera & Control Sliders */}
          <div className="grid grid-cols-1 gap-4 border-y border-stone-800 py-5 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-xs text-stone-300">
              <div className="flex justify-between">
                <span>Master Volume</span>
                <span className="font-mono-tabular text-amber-400">{Math.round(settings.masterVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.masterVolume}
                onChange={(e) => onChange({ ...settings, masterVolume: Number(e.target.value) })}
                className="accent-amber-500"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs text-stone-300">
              <div className="flex justify-between">
                <span>Music Volume</span>
                <span className="font-mono-tabular text-amber-400">{Math.round(settings.musicVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.musicVolume}
                onChange={(e) => onChange({ ...settings, musicVolume: Number(e.target.value) })}
                className="accent-amber-500"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs text-stone-300">
              <div className="flex justify-between">
                <span>SFX Volume</span>
                <span className="font-mono-tabular text-amber-400">{Math.round(settings.sfxVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.sfxVolume}
                onChange={(e) => onChange({ ...settings, sfxVolume: Number(e.target.value) })}
                className="accent-amber-500"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs text-stone-300">
              <div className="flex justify-between">
                <span>Camera Sensitivity</span>
                <span className="font-mono-tabular text-amber-400">{settings.mouseSensitivity.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.3}
                max={2.5}
                step={0.05}
                value={settings.mouseSensitivity}
                onChange={(e) => onChange({ ...settings, mouseSensitivity: Number(e.target.value) })}
                className="accent-amber-500"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs text-stone-300">
              <div className="flex justify-between">
                <span>Field of View (FOV)</span>
                <span className="font-mono-tabular text-amber-400">{settings.fov}°</span>
              </div>
              <input
                type="range"
                min={55}
                max={90}
                step={1}
                value={settings.fov}
                onChange={(e) => onChange({ ...settings, fov: Number(e.target.value) })}
                className="accent-amber-500"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs text-stone-300">
              <div className="flex justify-between">
                <span>Screen Shake Intensity</span>
                <span className="font-mono-tabular text-amber-400">{Math.round(settings.cameraShakeScale * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={2.0}
                step={0.05}
                value={settings.cameraShakeScale}
                onChange={(e) => onChange({ ...settings, cameraShakeScale: Number(e.target.value) })}
                className="accent-amber-500"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs text-stone-300">
              <div className="flex justify-between">
                <span>Ranged Aim Assist</span>
                <span className="font-mono-tabular text-amber-400">{Math.round(settings.aimAssistStrength * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.aimAssistStrength}
                onChange={(e) => onChange({ ...settings, aimAssistStrength: Number(e.target.value) })}
                className="accent-amber-500"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs text-stone-300">
              <div className="flex justify-between">
                <span>Gamepad Stick Deadzone</span>
                <span className="font-mono-tabular text-amber-400">{Math.round(settings.gamepadDeadzone * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.35}
                step={0.01}
                value={settings.gamepadDeadzone}
                onChange={(e) => onChange({ ...settings, gamepadDeadzone: Number(e.target.value) })}
                className="accent-amber-500"
              />
            </label>

            <div className="flex flex-col gap-1.5 text-xs text-stone-300 sm:col-span-2">
              <div className="flex justify-between">
                <span>Aim Sensitivity Curve</span>
                <span className="font-mono-tabular uppercase text-amber-400">
                  {(settings.sensitivityCurve || 'linear').replace('_', '-')}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'linear', label: 'Linear (1:1)' },
                    { id: 'exponential', label: 'Exponential' },
                    { id: 's_curve', label: 'Dynamic S-Curve' },
                  ] as Array<{ id: SensitivityCurve; label: string }>
                ).map((curve) => {
                  const active = (settings.sensitivityCurve || 'linear') === curve.id;
                  return (
                    <button
                      key={curve.id}
                      type="button"
                      onClick={() => onChange({ ...settings, sensitivityCurve: curve.id })}
                      className={`rounded-lg border py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-amber-500 bg-amber-600/20 text-amber-300'
                          : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
                      }`}
                    >
                      {curve.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Key Bindings */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-stone-200">Key Bindings</span>
              <button
                onClick={() =>
                  onChange({
                    ...settings,
                    keyBindings: { ...DEFAULT_SETTINGS.keyBindings },
                  })
                }
                className="flex items-center gap-1.5 text-xs text-stone-400 hover:text-amber-400"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Defaults
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {KEY_LABELS.map(({ key, label }) => {
                const isListening = listeningKey === key;
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between rounded-lg border border-stone-800 bg-stone-900/50 px-3.5 py-2 text-xs"
                  >
                    <span className="text-stone-300">{label}</span>
                    <button
                      onClick={() => setListeningKey(isListening ? null : key)}
                      className={`font-mono-tabular min-w-[76px] rounded border px-2.5 py-1 text-center font-semibold ${
                        isListening
                          ? 'border-amber-500 bg-amber-600/20 text-amber-300'
                          : 'border-stone-700 bg-stone-950 text-stone-200 hover:border-stone-600'
                      }`}
                    >
                      {isListening ? 'Press Key' : formatKeyCode(settings.keyBindings[key])}
                    </button>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-stone-400">
              Controls: LMB = Fire / Slash · RMB (Hold) = ADS / 4x Scope · E = Hero Special · U = Ultimate (or RB+LB) · F3 = Perf Overlay · Block within 150ms = Parry Stun · Dodge during hit = Focus Slow-Mo · Jump again mid-air = Double Jump / Hero Flight · Wheel (Locked-On) = Switch Target · 1/2/3 = Rifle/Sniper/Knife · M = Map.
            </p>
          </div>

          {/* Live Input Tester */}
          <div className="flex flex-col gap-2 rounded-lg border border-stone-800 bg-stone-900/60 p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-stone-200">
                <Gamepad2 className="h-4 w-4 text-amber-400" />
                Live Input Tester
              </span>
              <span className="text-[11px] text-stone-400">
                {gamepadInfo ? gamepadInfo.name : 'No Gamepad Detected'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-stone-400">Active Inputs:</span>
              {activeKeys.length === 0 && activeMouse.length === 0 && (!gamepadInfo || gamepadInfo.buttons.length === 0) ? (
                <span className="font-mono-tabular text-stone-500">Press any key, mouse button, or gamepad control...</span>
              ) : (
                <>
                  {activeMouse.map((m) => (
                    <span key={m} className="font-mono-tabular rounded border border-amber-500/60 bg-amber-600/20 px-2 py-0.5 text-[11px] font-bold text-amber-300">
                      {m}
                    </span>
                  ))}
                  {activeKeys.map((k) => (
                    <span key={k} className="font-mono-tabular rounded border border-sky-500/60 bg-sky-600/20 px-2 py-0.5 text-[11px] font-bold text-sky-300">
                      {formatKeyCode(k)}
                    </span>
                  ))}
                  {gamepadInfo?.buttons.map((b) => (
                    <span key={b} className="font-mono-tabular rounded border border-emerald-500/60 bg-emerald-600/20 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                      GP#{b}
                    </span>
                  ))}
                </>
              )}
            </div>
            {gamepadInfo && (
              <div className="font-mono-tabular text-[11px] text-stone-400">
                LS: ({gamepadInfo.lx}, {gamepadInfo.ly}) · RS: ({gamepadInfo.rx}, {gamepadInfo.ry})
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
