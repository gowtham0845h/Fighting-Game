import { OPEN_WORLD_POIS } from '../game/maps/OpenWorldBuilder';
import type { FloatingDamageUI, HUDState, WeaponSlotId } from '../game/types';

interface GameHUDProps {
  hud: HUDState;
  floatingDamages: FloatingDamageUI[];
  isMultiplayer: boolean;
  onSendEmote: (emote: string, text: string) => void;
}

const EMOTES = [
  { emote: 'rally', label: 'Rally!' },
  { emote: 'heal', label: 'Need Heal' },
  { emote: 'focus', label: 'Focus Boss' },
  { emote: 'gg', label: 'Well Fought!' },
];

const WEAPON_SLOTS: Array<{ id: WeaponSlotId; key: string; name: string; tag: string }> = [
  { id: 'rifle', key: '1', name: 'M416 CARBINE', tag: '5.56' },
  { id: 'sniper', key: '2', name: 'AWM SNIPER', tag: '4X' },
  { id: 'knife', key: '3', name: 'COMBAT KNIFE', tag: 'MELEE' },
];

const COMPASS_MARKS: Array<{ deg: number; label: string; major?: boolean }> = [
  { deg: 0, label: 'N', major: true },
  { deg: 45, label: 'NE' },
  { deg: 90, label: 'E', major: true },
  { deg: 135, label: 'SE' },
  { deg: 180, label: 'S', major: true },
  { deg: 225, label: 'SW' },
  { deg: 270, label: 'W', major: true },
  { deg: 315, label: 'NW' },
];

export function GameHUD({ hud, floatingDamages, isMultiplayer, onSendEmote }: GameHUDProps) {
  const hpPct = Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100));
  const stamPct = Math.max(0, Math.min(100, (hud.stamina / hud.maxStamina) * 100));
  const energyPct = Math.max(0, Math.min(100, (hud.energy / hud.maxEnergy) * 100));
  const specialPct =
    hud.specialMaxCooldown > 0
      ? Math.max(0, Math.min(100, ((hud.specialMaxCooldown - hud.specialCooldown) / hud.specialMaxCooldown) * 100))
      : 100;
  const flightPct =
    hud.flightMaxFuel > 0 ? Math.max(0, Math.min(100, (hud.flightFuel / hud.flightMaxFuel) * 100)) : 0;
  const maxArmor = hud.armorLevel === 3 ? 120 : hud.armorLevel === 2 ? 85 : hud.armorLevel === 1 ? 50 : 100;
  const armorPct = hud.armorLevel > 0 ? Math.max(0, Math.min(100, (hud.armorHp / maxArmor) * 100)) : 0;

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  // Compass heading: camYaw=0 looks North (-Z), negative camYaw turns clockwise toward East (+X)
  const headingDeg = (((-hud.camYaw * 180) / Math.PI) % 360 + 360) % 360;

  // Cutscene Letterbox View
  if (hud.cutsceneText) {
    return (
      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between">
        <div className="h-20 bg-black" />
        <div className="flex flex-col items-center justify-end pb-10">
          <div className="rounded-lg border border-amber-500/30 bg-black/80 px-8 py-4 text-center">
            <h2 className="font-display text-3xl font-extrabold tracking-widest text-amber-400">
              {hud.cutsceneText}
            </h2>
          </div>
        </div>
        <div className="h-20 bg-black" />
      </div>
    );
  }

  const sniperScoped = hud.isAds && hud.activeWeapon === 'sniper';
  const crosshairGap = hud.isAds ? 4 : hud.isCrouching ? 7 : 12;

  // Minimap coordinate converter & clamping helpers
  const mapHalf = hud.isOpenWorld ? 185 : Math.max(12, hud.arenaRadius * 1.08);
  const miniSize = hud.isOpenWorld ? 168 : 144;
  const miniHalf = miniSize / 2;
  const miniScale = miniHalf / mapHalf;

  const toMini = (wx: number, wz: number) => ({
    x: miniHalf + wx * miniScale,
    y: miniHalf + wz * miniScale,
  });

  const toMiniClamped = (wx: number, wz: number, pad = 8) => {
    const rawX = miniHalf + wx * miniScale;
    const rawY = miniHalf + wz * miniScale;
    if (hud.isOpenWorld) {
      const x = Math.max(pad, Math.min(miniSize - pad, rawX));
      const y = Math.max(pad, Math.min(miniSize - pad, rawY));
      return { x, y, clamped: x !== rawX || y !== rawY };
    }
    const dx = rawX - miniHalf;
    const dy = rawY - miniHalf;
    const maxR = miniHalf - pad;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR && dist > 0.001) {
      const k = maxR / dist;
      return { x: miniHalf + dx * k, y: miniHalf + dy * k, clamped: true };
    }
    return { x: rawX, y: rawY, clamped: false };
  };

  const getBossPhaseMeta = (phase?: number) => {
    const p = phase ?? 1;
    if (p >= 3) {
      return {
        phase: 3,
        label: 'P3',
        fill: '#ef4444',
        stroke: '#fecaca',
        ring: '#f87171',
        textClass: 'text-red-400',
      };
    }
    if (p === 2) {
      return {
        phase: 2,
        label: 'P2',
        fill: '#f97316',
        stroke: '#fed7aa',
        ring: '#fb923c',
        textClass: 'text-orange-400',
      };
    }
    return {
      phase: 1,
      label: 'P1',
      fill: '#fbbf24',
      stroke: '#fef08a',
      ring: '#fde047',
      textClass: 'text-amber-300',
    };
  };

  const playerMini = toMiniClamped(hud.playerPos[0], hud.playerPos[1], 7);
  const zoneMini = toMini(hud.zoneCenter[0], hud.zoneCenter[1]);
  const nextZoneMini = toMini(hud.nextZoneCenter[0], hud.nextZoneCenter[1]);
  const bossDots = hud.enemyDots.filter((ed) => ed.isBoss);
  const regularEnemyDots = hud.enemyDots.filter((ed) => !ed.isBoss);
  const activeBossPhase = hud.boss?.phase ?? bossDots[0]?.bossPhase;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden">
      {/* Blue Zone Outside Warning Vignette */}
      {hud.isOpenWorld && !hud.inSafeZone && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-10 border-[10px] border-sky-500/55 shadow-[inset_0_0_90px_rgba(14,165,233,0.45)]"
        />
      )}

      {/* 4x AWM Sniper Scope Optic Overlay */}
      {sniperScoped && (
        <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center bg-black/75">
          <div className="relative h-[min(74vw,74vh)] w-[min(74vw,74vh)] overflow-hidden rounded-full border-4 border-stone-900 bg-transparent shadow-[0_0_0_9999px_rgba(0,0,0,0.92)]">
            {/* Horizontal & Vertical Mil-Dot Lines */}
            <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-stone-900/90" />
            <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-stone-900/90" />
            {/* Rangefinder stadia ticks */}
            {[-120, -80, -40, 40, 80, 120].map((offset) => (
              <div
                key={`hx-${offset}`}
                style={{ transform: `translate(calc(-50% + ${offset}px), -50%)` }}
                className="absolute left-1/2 top-1/2 h-2.5 w-px bg-stone-950"
              />
            ))}
            {[-120, -80, -40, 40, 80, 120].map((offset) => (
              <div
                key={`vy-${offset}`}
                style={{ transform: `translate(-50%, calc(-50% + ${offset}px))` }}
                className="absolute left-1/2 top-1/2 h-px w-2.5 bg-stone-950"
              />
            ))}
            <div className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500" />
            {hud.hitMarkerActive && (
              <>
                <div className="absolute left-1/2 top-1/2 h-6 w-0.5 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-red-500" />
                <div className="absolute left-1/2 top-1/2 h-6 w-0.5 -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-red-500" />
              </>
            )}
            <div className="font-mono-tabular absolute bottom-7 left-1/2 -translate-x-1/2 rounded bg-black/70 px-3 py-0.5 text-[11px] font-bold tracking-widest text-amber-400">
              4X OPTIC · AWM .300 MAG
            </div>
          </div>
        </div>
      )}

      {/* Center Dynamic Tactical Crosshair + Hit Marker (TPS & Rifle/Knife FPS) */}
      {!sniperScoped && !hud.showFullMap && (
        <div className="pointer-events-none fixed left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2">
          <div className="relative h-12 w-12">
            <div
              style={{ top: `calc(50% - ${crosshairGap}px)` }}
              className="absolute left-1/2 h-2 w-0.5 -translate-x-1/2 -translate-y-full bg-stone-100/90 shadow-[0_0_2px_rgba(0,0,0,0.95)]"
            />
            <div
              style={{ top: `calc(50% + ${crosshairGap}px)` }}
              className="absolute left-1/2 h-2 w-0.5 -translate-x-1/2 bg-stone-100/90 shadow-[0_0_2px_rgba(0,0,0,0.95)]"
            />
            <div
              style={{ left: `calc(50% - ${crosshairGap}px)` }}
              className="absolute top-1/2 h-0.5 w-2 -translate-x-full -translate-y-1/2 bg-stone-100/90 shadow-[0_0_2px_rgba(0,0,0,0.95)]"
            />
            <div
              style={{ left: `calc(50% + ${crosshairGap}px)` }}
              className="absolute top-1/2 h-0.5 w-2 -translate-y-1/2 bg-stone-100/90 shadow-[0_0_2px_rgba(0,0,0,0.95)]"
            />
            <div
              className={`absolute left-1/2 top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full ${
                hud.isAds ? 'bg-red-400' : 'bg-amber-400'
              }`}
            />
            {hud.hitMarkerActive && (
              <>
                <div className="absolute left-1/2 top-1/2 h-5 w-0.5 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-red-500" />
                <div className="absolute left-1/2 top-1/2 h-5 w-0.5 -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-red-500" />
              </>
            )}
          </div>
        </div>
      )}

      {/* Floating Damage Numbers (Color-coded by DamageType: Fire / Ice / Shock / Physical) */}
      {floatingDamages.map((d) => {
        const el = d.damageType || 'physical';
        const colorClass = d.isHeal
          ? 'text-lg text-emerald-400'
          : d.isBlocked
            ? 'text-sm text-sky-300'
            : el === 'fire'
              ? d.isCrit
                ? 'text-2xl text-red-400 drop-shadow-[0_0_8px_rgba(249,115,22,0.95)]'
                : 'text-base text-orange-400'
              : el === 'ice'
                ? d.isCrit
                  ? 'text-2xl text-sky-100 drop-shadow-[0_0_8px_rgba(56,189,248,0.95)]'
                  : 'text-base text-cyan-300'
                : el === 'shock'
                  ? d.isCrit
                    ? 'text-2xl text-yellow-200 drop-shadow-[0_0_8px_rgba(250,204,21,0.95)]'
                    : 'text-base text-yellow-300'
                  : d.isCrit
                    ? 'text-2xl text-amber-300'
                    : 'text-base text-stone-100';
        const tag =
          !d.isHeal && !d.isBlocked && el !== 'physical'
            ? el === 'fire'
              ? 'FIRE'
              : el === 'ice'
                ? 'ICE'
                : 'SHOCK'
            : null;
        return (
          <div
            key={d.id}
            style={{ left: d.x, top: d.y }}
            className={`animate-float-damage font-mono-tabular fixed z-30 flex items-baseline gap-1 font-extrabold drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] ${colorClass}`}
          >
            <span>
              {d.isHeal ? `+${d.amount}` : d.isBlocked ? `${d.amount} BLOCKED` : d.amount}
            </span>
            {tag && <span className="text-[10px] tracking-wider opacity-90">{tag}</span>}
          </div>
        );
      })}

      {/* Top Row: Info & Teammates (Left), Compass + Alive/Boss (Center), Minimap (Right) */}
      <div className="flex items-start justify-between p-4 sm:p-5">
        {/* Top-Left: Mode Info / Zone Timer / Teammates */}
        <div className="flex flex-col gap-2">
          {hud.isOpenWorld ? (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-2 rounded-lg border border-stone-800 bg-stone-950/90 px-3.5 py-2 text-xs shadow-lg">
                  <span className="font-mono-tabular text-lg font-extrabold leading-none text-amber-400">
                    {hud.aliveCount}
                  </span>
                  <span className="font-semibold tracking-wider text-stone-300">ALIVE</span>
                </div>
                <div className="flex items-center gap-2 rounded-lg border border-stone-800 bg-stone-950/90 px-3.5 py-2 text-xs shadow-lg">
                  <span className="font-mono-tabular text-lg font-extrabold leading-none text-red-400">
                    {hud.kills}
                  </span>
                  <span className="font-semibold tracking-wider text-stone-300">KILLS</span>
                </div>
              </div>

              <div
                className={`flex items-center gap-2.5 rounded-lg border px-3.5 py-1.5 text-xs ${
                  hud.inSafeZone
                    ? 'border-stone-800 bg-stone-950/88 text-stone-200'
                    : 'border-sky-500/70 bg-sky-950/90 text-sky-200'
                }`}
              >
                <span className="font-semibold text-sky-400">ZONE {hud.zonePhase}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular font-bold">{formatTime(hud.zoneTimer)}</span>
                <span aria-hidden="true">·</span>
                <span className={hud.inSafeZone ? 'text-emerald-400' : 'font-bold text-red-400'}>
                  {hud.inSafeZone ? 'SAFE' : 'OUTSIDE ZONE'}
                </span>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-stone-800 bg-stone-950/88 px-4 py-2.5 text-xs">
              <div className="flex items-center gap-3 text-stone-300">
                <span className="font-display text-base font-bold text-amber-400">
                  Wave {hud.wave}/{hud.totalWaves}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">Foes: {hud.enemiesRemaining}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">{formatTime(hud.elapsedTime)}</span>
                {isMultiplayer && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular text-emerald-400">{hud.pingMs}ms</span>
                  </>
                )}
              </div>
              <div className="mt-1 flex items-center gap-3 text-stone-400">
                <span className="font-mono-tabular">Score: {hud.score.toLocaleString()}</span>
                {hud.lockedTargetName && (
                  <span className="text-amber-300">Locked: {hud.lockedTargetName}</span>
                )}
              </div>
            </div>
          )}

          {/* Stage E: F3 Performance & Telemetry Overlay */}
          {hud.perfOverlayVisible && (
            <div className="font-mono-tabular flex flex-col gap-1 rounded-lg border border-emerald-500/40 bg-stone-950/92 px-3.5 py-2 text-[11px] text-stone-200 shadow-lg">
              <div className="flex items-center justify-between gap-4 border-b border-stone-800 pb-1">
                <span className="font-bold tracking-wider text-emerald-400">PERF [F3]</span>
                <span className="uppercase text-stone-400">
                  {hud.qualityPreset} · {hud.fpsTarget}FPS
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span>
                  FPS:{' '}
                  <strong
                    className={
                      hud.fps >= hud.fpsTarget - 3
                        ? 'text-emerald-400'
                        : hud.fps >= Math.round(hud.fpsTarget * 0.7)
                          ? 'text-amber-400'
                          : 'text-red-400'
                    }
                  >
                    {hud.fps}
                  </strong>
                </span>
                <span>Frame: {hud.frameTimeMs.toFixed(1)}ms</span>
                <span>Ping: {hud.pingMs}ms</span>
              </div>
              <div className="flex items-center justify-between gap-3 text-[10px] text-stone-400">
                <span>
                  LOD 0/1/2: {hud.lodCounts[0]}/{hud.lodCounts[1]}/{hud.lodCounts[2]}
                </span>
                <span>Res: {Math.round(hud.resolutionScale * 100)}%</span>
                <span className={hud.workerAiActive ? 'text-sky-400' : 'text-stone-500'}>
                  Worker: {hud.workerAiActive ? 'ON' : 'OFF'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 text-[10px] text-stone-500">
                <span>Draws: {hud.drawCalls}</span>
                <span>Tris: {(hud.triangles / 1000).toFixed(1)}k</span>
                <span>Foes: {hud.enemiesRemaining}</span>
              </div>
            </div>
          )}

          {hud.teammates.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {hud.teammates.map((tm) => (
                <div
                  key={tm.id}
                  className="w-52 rounded-md border border-stone-800 bg-stone-950/85 px-3 py-1.5 text-xs"
                >
                  <div className="flex justify-between text-stone-200">
                    <span className="truncate font-semibold">{tm.name}</span>
                    <span className="font-mono-tabular text-stone-400">
                      {tm.dead ? 'DOWN' : `${Math.round(tm.hp)}/${tm.maxHp}`}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-sm bg-stone-800">
                    <div
                      className="h-full origin-left bg-emerald-500 transition-transform duration-100"
                      style={{ transform: `scaleX(${Math.max(0, tm.hp / tm.maxHp)})` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Top-Center: Tactical Compass + Boss Health Bar */}
        <div className="flex flex-col items-center gap-2">
          <div className="relative flex h-8 w-64 items-center justify-center overflow-hidden rounded-md border border-stone-800 bg-stone-950/88 shadow-md">
            <div className="absolute top-0 h-1.5 w-0.5 bg-amber-400" />
            {COMPASS_MARKS.map((mark) => {
              let diff = mark.deg - headingDeg;
              while (diff > 180) diff -= 360;
              while (diff < -180) diff += 360;
              if (Math.abs(diff) > 78) return null;
              return (
                <span
                  key={mark.label}
                  style={{ transform: `translateX(${diff * 1.45}px)` }}
                  className={`font-mono-tabular absolute text-[11px] font-bold ${
                    mark.major ? 'text-stone-100' : 'text-stone-500'
                  }`}
                >
                  {mark.label}
                </span>
              );
            })}
            <span className="font-mono-tabular absolute bottom-0.5 text-[9px] text-amber-400/90">
              {Math.round(headingDeg)}°
            </span>
          </div>

          {hud.boss && (
            <div className="flex w-full min-w-[340px] max-w-xl flex-col gap-1.5 rounded-lg border border-stone-800 bg-stone-950/92 px-5 py-3 shadow-xl">
              <div className="flex items-baseline justify-between">
                <span className="font-display text-xl font-extrabold tracking-wide text-stone-100">
                  {hud.boss.name}
                </span>
                <span className={`font-mono-tabular text-xs font-semibold ${getBossPhaseMeta(hud.boss.phase).textClass}`}>
                  {hud.boss.subtitle} · {Math.round(hud.boss.hp)}/{hud.boss.maxHp}
                </span>
              </div>
              <div className="relative h-3 w-full overflow-hidden rounded-sm border border-stone-800 bg-stone-900">
                <div
                  className="h-full origin-left bg-red-600 transition-transform duration-100"
                  style={{ transform: `scaleX(${Math.max(0, hud.boss.hp / hud.boss.maxHp)})` }}
                />
                {hud.boss.subtitle.includes('Phase') && (
                  <>
                    <div
                      title="Phase 3 Threshold (30%)"
                      style={{ left: '30%' }}
                      className="absolute inset-y-0 w-px bg-red-200/75"
                    />
                    <div
                      title="Phase 2 Threshold (65%)"
                      style={{ left: '65%' }}
                      className="absolute inset-y-0 w-px bg-orange-200/75"
                    />
                  </>
                )}
              </div>
              {hud.boss.unblockableWarning && (
                <div className="text-center text-xs font-bold tracking-wider text-red-400">
                  UNBLOCKABLE ATTACK — DODGE!
                </div>
              )}
              {hud.boss.ultimateCharge !== undefined && hud.boss.ultimateCharge > 0 && (
                <div className="mt-1 flex items-center gap-2 text-xs text-orange-400">
                  <span>Cataclysm Charge:</span>
                  <div className="h-1.5 flex-1 bg-stone-800">
                    <div
                      className="h-full origin-left bg-orange-500"
                      style={{ transform: `scaleX(${hud.boss.ultimateCharge})` }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Top-Right: Real-Time Tactical Minimap (Island Radar in BR / Circular Radar in Arena) */}
        <div className="flex flex-col items-end gap-1">
          <div
            style={{ width: miniSize, height: miniSize }}
            className={`relative overflow-hidden border border-stone-700/90 bg-stone-950/92 shadow-xl ${
              hud.isOpenWorld ? 'rounded-lg' : 'rounded-full'
            }`}
          >
            {/* Unified SVG Tactical Layer */}
            <svg
              viewBox={`0 0 ${miniSize} ${miniSize}`}
              className="absolute inset-0 h-full w-full"
            >
              <defs>
                <radialGradient id="playerFovGrad" cx="50%" cy="100%" r="100%">
                  <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="#fbbf24" stopOpacity="0.02" />
                </radialGradient>
              </defs>

              {hud.isOpenWorld ? (
                <>
                  {/* Ocean / Island / Highlands / Road Network */}
                  <rect width={miniSize} height={miniSize} fill="#082f49" fillOpacity="0.45" />
                  <circle
                    cx={miniHalf}
                    cy={miniHalf}
                    r={168 * miniScale}
                    fill="#14532d"
                    fillOpacity="0.55"
                    stroke="#a16207"
                    strokeOpacity="0.65"
                    strokeWidth="1.5"
                  />
                  <ellipse
                    cx={miniHalf - 25 * miniScale}
                    cy={miniHalf - 10 * miniScale}
                    rx={110 * miniScale}
                    ry={85 * miniScale}
                    fill="#166534"
                    fillOpacity="0.4"
                  />
                  <g stroke="#78716c" strokeOpacity="0.45" strokeWidth="1.2">
                    <line
                      x1={miniHalf - 54 * miniScale}
                      y1={miniHalf - 14 * miniScale}
                      x2={miniHalf + 10 * miniScale}
                      y2={miniHalf - 70 * miniScale}
                    />
                    <line
                      x1={miniHalf + 10 * miniScale}
                      y1={miniHalf - 70 * miniScale}
                      x2={miniHalf + 64 * miniScale}
                      y2={miniHalf + 14 * miniScale}
                    />
                    <line
                      x1={miniHalf + 64 * miniScale}
                      y1={miniHalf + 14 * miniScale}
                      x2={miniHalf - 12 * miniScale}
                      y2={miniHalf + 88 * miniScale}
                    />
                    <line
                      x1={miniHalf - 12 * miniScale}
                      y1={miniHalf + 88 * miniScale}
                      x2={miniHalf - 54 * miniScale}
                      y2={miniHalf - 14 * miniScale}
                    />
                    <line
                      x1={miniHalf - 54 * miniScale}
                      y1={miniHalf - 14 * miniScale}
                      x2={miniHalf + 64 * miniScale}
                      y2={miniHalf + 14 * miniScale}
                    />
                  </g>

                  {/* Active Blue Zone */}
                  <circle
                    cx={zoneMini.x}
                    cy={zoneMini.y}
                    r={Math.max(2, hud.zoneRadius * miniScale)}
                    fill="rgba(14,165,233,0.12)"
                    stroke="#38bdf8"
                    strokeWidth="1.5"
                  />
                  {/* Next Safe Zone */}
                  <circle
                    cx={nextZoneMini.x}
                    cy={nextZoneMini.y}
                    r={Math.max(2, hud.nextZoneRadius * miniScale)}
                    fill="none"
                    stroke="#ffffff"
                    strokeOpacity="0.8"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                </>
              ) : (
                <>
                  {/* Arena Safe Perimeter & Range Rings */}
                  <circle
                    cx={miniHalf}
                    cy={miniHalf}
                    r={hud.arenaRadius * miniScale}
                    fill="#1c1917"
                    fillOpacity="0.55"
                    stroke="#57534e"
                    strokeOpacity="0.7"
                    strokeWidth="1.2"
                  />
                  <circle
                    cx={miniHalf}
                    cy={miniHalf}
                    r={hud.arenaRadius * miniScale * 0.65}
                    fill="none"
                    stroke="#44403c"
                    strokeOpacity="0.65"
                    strokeWidth="0.8"
                    strokeDasharray="2 3"
                  />
                  <circle
                    cx={miniHalf}
                    cy={miniHalf}
                    r={hud.arenaRadius * miniScale * 0.33}
                    fill="none"
                    stroke="#44403c"
                    strokeOpacity="0.55"
                    strokeWidth="0.8"
                  />
                </>
              )}

              {/* Subtle Tactical Crosshairs */}
              <line
                x1={miniHalf}
                y1={6}
                x2={miniHalf}
                y2={miniSize - 6}
                stroke="#57534e"
                strokeOpacity="0.32"
                strokeWidth="0.75"
              />
              <line
                x1={6}
                y1={miniHalf}
                x2={miniSize - 6}
                y2={miniHalf}
                stroke="#57534e"
                strokeOpacity="0.32"
                strokeWidth="0.75"
              />

              {/* Player FOV Sight Cone */}
              <g transform={`translate(${playerMini.x}, ${playerMini.y}) rotate(${headingDeg})`}>
                <path
                  d="M 0 0 L -15 -26 A 30 30 0 0 1 15 -26 Z"
                  fill="url(#playerFovGrad)"
                />
              </g>

              {/* Pickups */}
              {hud.pickupDots.map((pk, idx) => {
                const pt = toMiniClamped(pk.x, pk.z, 5);
                const fill =
                  pk.kind === 'health' || pk.kind === 'medkit'
                    ? '#34d399'
                    : pk.kind.startsWith('armor')
                      ? '#fcd34d'
                      : '#38bdf8';
                return (
                  <circle
                    key={`pk-${idx}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={1.7}
                    fill={fill}
                    fillOpacity={0.9}
                  />
                );
              })}

              {/* Airdrop Marker */}
              {hud.isOpenWorld && hud.airdropPos && (() => {
                const pt = toMiniClamped(hud.airdropPos[0], hud.airdropPos[1], 7);
                return (
                  <g transform={`translate(${pt.x}, ${pt.y})`}>
                    <rect
                      x="-3"
                      y="-3"
                      width="6"
                      height="6"
                      transform="rotate(45)"
                      fill="#ef4444"
                      stroke="#fef08a"
                      strokeWidth="1"
                    />
                  </g>
                );
              })()}

              {/* Co-op Teammate Markers */}
              {hud.teammates.map((tm) => {
                const pt = toMiniClamped(tm.pos[0], tm.pos[1], 7);
                return (
                  <g key={`tm-${tm.id}`} transform={`translate(${pt.x}, ${pt.y})`}>
                    {tm.dead ? (
                      <path
                        d="M-2.5,-2.5 L2.5,2.5 M2.5,-2.5 L-2.5,2.5"
                        stroke="#a8a29e"
                        strokeWidth="1.4"
                      />
                    ) : (
                      <rect
                        x="-2.6"
                        y="-2.6"
                        width="5.2"
                        height="5.2"
                        rx="1"
                        fill="#34d399"
                        stroke="#0c0a09"
                        strokeWidth="1"
                      />
                    )}
                  </g>
                );
              })}

              {/* Standard & Elite Enemy Locations */}
              {regularEnemyDots.map((ed, idx) => {
                const pt = toMiniClamped(ed.x, ed.z, 6);
                return (
                  <g
                    key={`en-${idx}`}
                    transform={`translate(${pt.x}, ${pt.y})`}
                    opacity={pt.clamped ? 0.68 : 0.95}
                  >
                    {ed.isWindup && (
                      <circle
                        r={ed.isElite ? 6 : 4.8}
                        fill="none"
                        stroke={ed.isUnblockable ? '#ef4444' : '#fb923c'}
                        strokeWidth="1.1"
                      />
                    )}
                    {ed.isElite ? (
                      <rect
                        x="-2.8"
                        y="-2.8"
                        width="5.6"
                        height="5.6"
                        transform="rotate(45)"
                        fill="#f97316"
                        stroke="#0c0a09"
                        strokeWidth="0.9"
                      />
                    ) : (
                      <circle
                        r={2.3}
                        fill="#ef4444"
                        stroke="#0c0a09"
                        strokeWidth="0.8"
                      />
                    )}
                  </g>
                );
              })}

              {/* Boss Phase Markers (Rendered above regular enemies) */}
              {bossDots.map((bd, idx) => {
                const pt = toMiniClamped(bd.x, bd.z, 10);
                const meta = getBossPhaseMeta(bd.bossPhase ?? hud.boss?.phase);
                const alertActive = Boolean(bd.isUnblockable || (hud.boss?.ultimateCharge ?? 0) > 0);
                const labelOffsetX = pt.x > miniSize - 24 ? -13 : 9;
                const labelOffsetY = pt.y < 18 ? 10 : -7;
                return (
                  <g key={`boss-${idx}`} transform={`translate(${pt.x}, ${pt.y})`}>
                    {/* Phase aura / unblockable ring */}
                    <circle
                      r={alertActive ? 8.5 : 7}
                      fill={meta.fill}
                      fillOpacity={alertActive ? 0.24 : 0.14}
                      stroke={alertActive ? '#ef4444' : meta.ring}
                      strokeWidth={alertActive ? 1.4 : 0.9}
                      strokeDasharray={pt.clamped ? '2 2' : undefined}
                    />
                    {/* Boss Phase Diamond */}
                    <polygon
                      points="0,-5.5 5.5,0 0,5.5 -5.5,0"
                      fill={meta.fill}
                      stroke="#0c0a09"
                      strokeWidth="1.2"
                    />
                    {/* Phase Label (P1 / P2 / P3) */}
                    <text
                      x={labelOffsetX}
                      y={labelOffsetY}
                      textAnchor="middle"
                      fill={meta.stroke}
                      stroke="#0c0a09"
                      strokeWidth="2.4"
                      paintOrder="stroke"
                      fontSize="8.5"
                      fontWeight="800"
                      fontFamily="monospace"
                    >
                      {meta.label}
                    </text>
                  </g>
                );
              })}

              {/* Local Player Directional Chevron */}
              <g transform={`translate(${playerMini.x}, ${playerMini.y}) rotate(${headingDeg})`}>
                <polygon
                  points="0,-5.5 4.5,4.5 0,2.5 -4.5,4.5"
                  fill="#fbbf24"
                  stroke="#0c0a09"
                  strokeWidth="1.1"
                />
              </g>
            </svg>

            {/* Open World POI Micro Labels */}
            {hud.isOpenWorld &&
              OPEN_WORLD_POIS.map((poi) => {
                const pt = toMini(poi.x, poi.z);
                return (
                  <span
                    key={poi.name}
                    style={{ left: pt.x, top: pt.y }}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 text-[7px] font-bold tracking-tight text-stone-200/75 whitespace-nowrap"
                  >
                    {poi.name.split(' ')[0]}
                  </span>
                );
              })}

            {/* Cardinal Rim Labels */}
            <span className="font-mono-tabular pointer-events-none absolute left-1/2 top-0.5 -translate-x-1/2 text-[8px] font-extrabold text-amber-400">
              N
            </span>
            <span className="font-mono-tabular pointer-events-none absolute bottom-0.5 left-1/2 -translate-x-1/2 text-[8px] font-bold text-stone-400">
              S
            </span>
            <span className="font-mono-tabular pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 text-[8px] font-bold text-stone-400">
              W
            </span>
            <span className="font-mono-tabular pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-[8px] font-bold text-stone-400">
              E
            </span>
          </div>

          {/* Unboxed Situational Coordinates & Phase Readout */}
          <div className="font-mono-tabular flex items-center gap-1.5 text-[10px] text-stone-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
            <span>
              {Math.round(hud.playerPos[0])},{Math.round(hud.playerPos[1])}
            </span>
            <span aria-hidden="true" className="text-stone-600">·</span>
            <span className="text-red-400">{hud.enemiesRemaining} FOES</span>
            <span aria-hidden="true" className="text-stone-600">·</span>
            {hud.isOpenWorld ? (
              <span className="text-stone-300">[M] MAP</span>
            ) : (
              <span className="text-stone-400">R {Math.round(hud.arenaRadius)}m</span>
            )}
          </div>

          {(hud.boss || bossDots.length > 0) && (
            <div className="font-mono-tabular flex items-center gap-2 text-[10px] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
              <span className={activeBossPhase === 1 ? 'font-extrabold text-amber-300' : 'text-stone-500'}>
                ◆P1
              </span>
              <span className={activeBossPhase === 2 ? 'font-extrabold text-orange-400' : 'text-stone-500'}>
                ◆P2
              </span>
              <span className={activeBossPhase === 3 ? 'font-extrabold text-red-400' : 'text-stone-500'}>
                ◆P3
              </span>
              {hud.boss?.unblockableWarning && (
                <span className="font-bold text-red-400">UNBLOCKABLE</span>
              )}
            </div>
          )}

          {/* Live Autonomous Kill Feed */}
          {hud.killFeed.length > 0 && (
            <div className="mt-1 flex flex-col items-end gap-1">
              {hud.killFeed.map((kf) => (
                <div
                  key={kf.id}
                  className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] shadow ${
                    kf.killerIsPlayer
                      ? 'border-amber-500/60 bg-amber-950/85 text-amber-200'
                      : 'border-stone-800 bg-stone-950/85 text-stone-300'
                  }`}
                >
                  <span className={kf.killerIsPlayer ? 'font-bold text-amber-300' : 'font-semibold text-stone-100'}>
                    {kf.killer}
                  </span>
                  <span className="rounded bg-stone-800 px-1 text-[9px] text-stone-400">
                    {kf.weapon}
                  </span>
                  <span className="text-red-400">{kf.victim}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Center Prompt Banner (Parachute Altitude / Zone / Loot / Revive / Lock Aim Hint) */}
      <div className="pointer-events-none fixed inset-x-0 top-24 flex flex-col items-center gap-2">
        {hud.isParachuting && (
          <div className="rounded-lg border border-amber-500/60 bg-stone-950/92 px-5 py-2 text-center text-xs font-bold tracking-wider text-amber-300 shadow-xl">
            PARACHUTE DROP · ALTITUDE <span className="font-mono-tabular text-sm text-white">{hud.altitude}m</span> · WASD TO STEER LANDING
          </div>
        )}
        {hud.activePrompt && (
          <div className="rounded-lg border border-amber-500/40 bg-stone-950/90 px-5 py-2 text-sm font-semibold text-amber-300 shadow-lg">
            {hud.activePrompt}
          </div>
        )}
        {hud.canReviveTeammateName && (
          <div className="rounded-lg border border-emerald-500/50 bg-stone-950/90 px-4 py-1.5 text-xs font-semibold text-emerald-300">
            Press F to revive {hud.canReviveTeammateName}
          </div>
        )}
        {hud.emoteBanner && (
          <div className="rounded-lg border border-stone-700 bg-stone-950/90 px-4 py-1.5 text-xs font-medium text-stone-200">
            {hud.emoteBanner}
          </div>
        )}
        {hud.synergyBanner && (
          <div className="rounded-lg border border-sky-400/70 bg-sky-950/92 px-5 py-1.5 text-xs font-extrabold tracking-wider text-sky-200 shadow-lg">
            {hud.synergyBanner}
          </div>
        )}
        {!hud.pointerLocked && !hud.showFullMap && (
          <div className="rounded border border-stone-700/80 bg-stone-950/85 px-3 py-1 text-[11px] text-stone-300">
            Click anywhere on viewport to lock mouse aim · Esc to Pause
          </div>
        )}
      </div>

      {/* Full Island Tactical Map Overlay ([M]) */}
      {hud.showFullMap && hud.isOpenWorld && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-6">
          <div className="flex flex-col items-center gap-3 rounded-xl border border-stone-700 bg-stone-950 p-5 shadow-2xl">
            <div className="flex w-full items-center justify-between text-xs">
              <span className="font-display text-lg font-bold tracking-wide text-amber-400">
                IRON BERMUDA — TACTICAL MAP
              </span>
              <span className="font-mono-tabular text-stone-400">
                Zone Phase {hud.zonePhase} · Press [M] to Close
              </span>
            </div>

            <div className="relative h-[min(68vw,500px)] w-[min(68vw,500px)] overflow-hidden rounded-lg border border-stone-800 bg-sky-950">
              <svg viewBox="-200 -200 400 400" className="h-full w-full">
                {/* Island Mass */}
                <circle cx="0" cy="0" r="168" fill="#1e3a29" stroke="#d9b980" strokeWidth="5" />
                <ellipse cx="-25" cy="-10" rx="110" ry="85" fill="#274b34" />
                {/* Island Road Network */}
                <line x1="-54" y1="-14" x2="10" y2="-70" stroke="#78716c" strokeWidth="4.5" strokeOpacity="0.7" />
                <line x1="10" y1="-70" x2="64" y2="14" stroke="#78716c" strokeWidth="4.5" strokeOpacity="0.7" />
                <line x1="64" y1="14" x2="-12" y2="88" stroke="#78716c" strokeWidth="4.5" strokeOpacity="0.7" />
                <line x1="-12" y1="88" x2="-54" y2="-14" stroke="#78716c" strokeWidth="4.5" strokeOpacity="0.7" />
                <line x1="-54" y1="-14" x2="64" y2="14" stroke="#78716c" strokeWidth="4.5" strokeOpacity="0.7" />

                {/* Active Shrinking Blue Zone */}
                <circle
                  cx={hud.zoneCenter[0]}
                  cy={hud.zoneCenter[1]}
                  r={hud.zoneRadius}
                  fill="rgba(14,165,233,0.12)"
                  stroke="#38bdf8"
                  strokeWidth="2.5"
                />
                {/* Next Safe Zone */}
                <circle
                  cx={hud.nextZoneCenter[0]}
                  cy={hud.nextZoneCenter[1]}
                  r={hud.nextZoneRadius}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth="2"
                  strokeDasharray="6 4"
                />

                {/* POIs */}
                {OPEN_WORLD_POIS.map((poi) => (
                  <g key={poi.name} transform={`translate(${poi.x}, ${poi.z})`}>
                    <circle r="5" fill="#f59e0b" fillOpacity="0.35" stroke="#fbbf24" strokeWidth="1" />
                    <text
                      y="-9"
                      textAnchor="middle"
                      fill="#f5f5f4"
                      fontSize="12"
                      fontWeight="bold"
                      style={{ textShadow: '0 1px 3px #000' }}
                    >
                      {poi.name}
                    </text>
                  </g>
                ))}

                {/* Airdrop */}
                {hud.airdropPos && (
                  <g transform={`translate(${hud.airdropPos[0]}, ${hud.airdropPos[1]})`}>
                    <rect x="-5" y="-5" width="10" height="10" fill="#ef4444" stroke="#fef08a" strokeWidth="1.5" />
                    <text y="16" textAnchor="middle" fill="#fca5a5" fontSize="9" fontWeight="bold">
                      AIRDROP
                    </text>
                  </g>
                )}

                {/* Enemies & Boss Phase Markers on Full Map */}
                {regularEnemyDots.map((ed, idx) => (
                  <g key={`full-en-${idx}`} transform={`translate(${ed.x}, ${ed.z})`}>
                    {ed.isElite ? (
                      <rect
                        x="-4"
                        y="-4"
                        width="8"
                        height="8"
                        transform="rotate(45)"
                        fill="#f97316"
                        stroke="#0c0a09"
                        strokeWidth="1.5"
                      />
                    ) : (
                      <circle r="3.2" fill="#ef4444" stroke="#0c0a09" strokeWidth="1" />
                    )}
                  </g>
                ))}

                {bossDots.map((bd, idx) => {
                  const meta = getBossPhaseMeta(bd.bossPhase ?? hud.boss?.phase);
                  return (
                    <g key={`full-boss-${idx}`} transform={`translate(${bd.x}, ${bd.z})`}>
                      <circle r="11" fill={meta.fill} fillOpacity="0.2" stroke={meta.ring} strokeWidth="1.5" />
                      <polygon
                        points="0,-7 7,0 0,7 -7,0"
                        fill={meta.fill}
                        stroke="#0c0a09"
                        strokeWidth="1.5"
                      />
                      <text
                        y="-12"
                        textAnchor="middle"
                        fill={meta.stroke}
                        fontSize="11"
                        fontWeight="bold"
                        style={{ textShadow: '0 1px 3px #000' }}
                      >
                        {meta.label}
                      </text>
                    </g>
                  );
                })}

                {/* Teammates on Full Map */}
                {hud.teammates.map((tm) => (
                  <g key={`full-tm-${tm.id}`} transform={`translate(${tm.pos[0]}, ${tm.pos[1]})`}>
                    <rect
                      x="-4.5"
                      y="-4.5"
                      width="9"
                      height="9"
                      rx="2"
                      fill={tm.dead ? '#78716c' : '#34d399'}
                      stroke="#0c0a09"
                      strokeWidth="1.5"
                    />
                  </g>
                ))}

                {/* Player Marker + Sight Cone */}
                <g
                  transform={`translate(${hud.playerPos[0]}, ${hud.playerPos[1]}) rotate(${headingDeg})`}
                >
                  <path d="M 0 0 L -22 -40 A 45 45 0 0 1 22 -40 Z" fill="#fbbf24" fillOpacity="0.18" />
                  <polygon points="0,-10 7,8 0,4 -7,8" fill="#fbbf24" stroke="#0c0a09" strokeWidth="1.5" />
                </g>
              </svg>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Row: Vitals + Armor + Medkit (Left) & 3-Slot Weapons + Combo + Emotes (Right) */}
      <div className="fixed inset-x-0 bottom-0 flex items-end justify-between p-4 sm:p-5">
        {/* Player Vitals + Hero Kit + Armor + Medkit */}
        <div className="flex w-88 flex-col gap-2 rounded-xl border border-stone-800 bg-stone-950/92 p-3.5 shadow-xl">
          <div className="flex items-center justify-between border-b border-stone-800/80 pb-1.5 text-xs">
            <span className="font-display text-sm font-extrabold tracking-wide text-amber-400">
              {hud.heroName}
            </span>
            <div className="flex items-center gap-1.5">
              {hud.heroId === 'titan_rage' && hud.ragePct > 0 && (
                <span className="font-mono-tabular rounded border border-lime-500/50 bg-lime-950/60 px-1.5 py-0.5 text-[10px] font-bold text-lime-300">
                  RAGE +{Math.round(hud.ragePct)}%
                </span>
              )}
              {hud.heroId === 'hawkshot' && (
                <span className="font-mono-tabular rounded border border-purple-500/60 bg-purple-950/60 px-1.5 py-0.5 text-[10px] font-bold uppercase text-purple-300">
                  ARROW: {hud.trickArrowType}
                </span>
              )}
              {hud.ultimateActiveTimer > 0 && (
                <span className="font-mono-tabular rounded border border-amber-400 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-300">
                  ULT {hud.ultimateActiveTimer.toFixed(1)}s
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <span
                className={`rounded border px-2 py-0.5 text-[11px] font-bold ${
                  hud.armorLevel > 0
                    ? 'border-sky-500/60 bg-sky-950/80 text-sky-300'
                    : 'border-stone-800 bg-stone-900 text-stone-400'
                }`}
              >
                {hud.armorLevel > 0 ? `LV.${hud.armorLevel} VEST` : 'NO VEST'}
              </span>
              {hud.isCrouching && (
                <span className="rounded border border-amber-500/50 bg-amber-950/60 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                  CROUCH
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 rounded border border-emerald-600/50 bg-emerald-950/60 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
              <span>[G] MEDKIT</span>
              <span className="font-mono-tabular font-bold text-white">x{hud.medkits}</span>
            </div>
          </div>

          {hud.armorLevel > 0 && (
            <div className="h-1.5 w-full overflow-hidden rounded-sm bg-stone-900">
              <div
                className="h-full origin-left bg-sky-400 transition-transform duration-100"
                style={{ transform: `scaleX(${armorPct / 100})` }}
              />
            </div>
          )}

          {hud.flightMaxFuel > 0 && (
            <div className="flex items-center gap-2 text-[10px] text-sky-300">
              <span className="w-16 shrink-0 font-semibold">THRUSTERS</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-sm bg-stone-900">
                <div
                  className="h-full origin-left bg-cyan-400 transition-transform duration-75"
                  style={{ transform: `scaleX(${flightPct / 100})` }}
                />
              </div>
              <span className="font-mono-tabular w-8 text-right">{hud.flightFuel.toFixed(1)}s</span>
            </div>
          )}

          {hud.lastStandActive && (
            <div className="text-xs font-bold tracking-wider text-amber-400">
              LAST STAND ACTIVE · +35% DMG
            </div>
          )}

          {/* Health */}
          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-xs font-semibold">
              <span className="text-stone-300">Health</span>
              <span className="font-mono-tabular text-stone-100">
                {Math.round(hud.hp)} / {hud.maxHp}
              </span>
            </div>
            <div className="h-3 w-full overflow-hidden rounded-sm border border-stone-800 bg-stone-900">
              <div
                className="h-full origin-left bg-red-500 transition-transform duration-100"
                style={{ transform: `scaleX(${hpPct / 100})` }}
              />
            </div>
          </div>

          {/* Stamina, Hero Special [E], and Ultimate [U] */}
          <div className="grid grid-cols-3 gap-2">
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-stone-400">Stamina</span>
                <span className="font-mono-tabular text-stone-300">{Math.round(hud.stamina)}</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-sm bg-stone-900">
                <div
                  className="h-full origin-left bg-emerald-500 transition-transform duration-75"
                  style={{ transform: `scaleX(${stamPct / 100})` }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-stone-400">Spec [E]</span>
                <span className={`font-mono-tabular ${hud.specialCooldown <= 0 ? 'font-bold text-cyan-300' : 'text-stone-400'}`}>
                  {hud.specialCooldown <= 0 ? 'READY' : `${hud.specialCooldown.toFixed(1)}s`}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-sm bg-stone-900">
                <div
                  className={`h-full origin-left transition-transform duration-75 ${
                    hud.specialCooldown <= 0 ? 'bg-cyan-400' : 'bg-cyan-700'
                  }`}
                  style={{ transform: `scaleX(${specialPct / 100})` }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-stone-400">Ult [U]</span>
                <span className={`font-mono-tabular ${energyPct >= 100 ? 'font-bold text-amber-300' : 'text-sky-400'}`}>
                  {energyPct >= 100 ? 'READY' : `${Math.round(energyPct)}%`}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-sm bg-stone-900">
                <div
                  className={`h-full origin-left transition-transform duration-75 ${
                    energyPct >= 100 ? 'bg-amber-400' : 'bg-sky-500'
                  }`}
                  style={{ transform: `scaleX(${energyPct / 100})` }}
                />
              </div>
            </div>
          </div>

          {isMultiplayer && hud.revivesLeft < 90 && (
            <div className="text-xs text-stone-400">
              Co-op Revives Remaining:{' '}
              <strong className="font-mono-tabular text-stone-200">{hud.revivesLeft}</strong>
            </div>
          )}
        </div>

        {/* Right: 3-Weapon Tactical Loadout + Ammo + Combo + Emotes */}
        <div className="flex flex-col items-end gap-2.5">
          {hud.comboCount > 1 && (
            <div className="rounded-xl border border-amber-500/40 bg-stone-950/90 px-5 py-2.5 text-right">
              <div className="font-display font-mono-tabular text-3xl font-extrabold leading-none text-amber-400">
                {hud.comboCount}x
              </div>
              <div className="text-[11px] font-semibold tracking-wider text-stone-300">
                COMBO CHAIN
              </div>
            </div>
          )}

          {/* 3-Slot Weapon Switcher Bar */}
          <div className="flex items-center gap-1.5">
            {WEAPON_SLOTS.map((slot) => {
              const active = hud.activeWeapon === slot.id;
              return (
                <div
                  key={slot.id}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors ${
                    active
                      ? 'border-amber-500 bg-amber-500/18 text-amber-300 shadow-lg'
                      : 'border-stone-800 bg-stone-950/85 text-stone-400'
                  }`}
                >
                  <span className="font-mono-tabular font-extrabold text-stone-200">[{slot.key}]</span>
                  <span className="font-semibold tracking-wide">{slot.name}</span>
                  <span className="rounded bg-stone-900 px-1 text-[9px] text-stone-400">{slot.tag}</span>
                </div>
              );
            })}
          </div>

          {/* Active Ammo / Controls Panel */}
          <div className="flex flex-col items-end gap-1 rounded-xl border border-stone-800 bg-stone-950/92 px-4 py-2.5 shadow-xl">
            <div className="flex items-baseline gap-3">
              <span className="text-xs font-semibold tracking-wider text-stone-400">
                {hud.activeWeapon === 'rifle'
                  ? 'M416'
                  : hud.activeWeapon === 'sniper'
                    ? 'AWM'
                    : 'COMBAT KNIFE'}
              </span>
              {hud.activeWeapon === 'knife' ? (
                <span className="font-display text-xl font-extrabold tracking-wide text-emerald-400">
                  MELEE READY
                </span>
              ) : hud.reloading ? (
                <span className="font-display text-xl font-extrabold tracking-wide text-amber-400">
                  RELOADING...
                </span>
              ) : (
                <span
                  className={`font-display font-mono-tabular text-2xl font-extrabold leading-none ${
                    hud.ammo <= 3 ? 'text-red-400' : 'text-stone-100'
                  }`}
                >
                  {hud.ammo}{' '}
                  <span className="text-sm font-normal text-stone-500">/ {hud.maxAmmo}</span>
                </span>
              )}
            </div>
            <div className="flex items-center gap-2.5 text-[11px] text-stone-400">
              <span className="text-stone-400">[RMB] {hud.activeWeapon === 'sniper' ? '4x Scope' : 'Aim'}</span>
              <span aria-hidden="true">·</span>
              <span>[R] Reload</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  hud.elementalAmmo === 'fire'
                    ? 'font-bold text-orange-400'
                    : hud.elementalAmmo === 'ice'
                      ? 'font-bold text-cyan-300'
                      : hud.elementalAmmo === 'shock'
                        ? 'font-bold text-yellow-300'
                        : 'text-stone-300'
                }
              >
                [T] {hud.elementalAmmo.toUpperCase()}
              </span>
              <span aria-hidden="true">·</span>
              <span>[E] Special</span>
              <span aria-hidden="true">·</span>
              <span>[U] Ult</span>
              <span aria-hidden="true">·</span>
              <span>[X] Shoulder</span>
              <span aria-hidden="true">·</span>
              <span className="text-amber-400/90">
                [V] {hud.cameraMode === 'fps' ? '1st-Person' : 'Over-Shoulder'}
              </span>
            </div>
          </div>

          {isMultiplayer && (
            <div className="pointer-events-auto flex items-center gap-1.5 rounded-lg border border-stone-800 bg-stone-950/90 p-1.5">
              {EMOTES.map((em) => (
                <button
                  key={em.emote}
                  onClick={() => onSendEmote(em.emote, em.label)}
                  className="rounded px-2.5 py-1 text-xs font-medium text-stone-300 transition-colors hover:bg-stone-800 hover:text-amber-400 whitespace-nowrap"
                >
                  {em.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
