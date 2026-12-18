import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Lock, RotateCw, Shield, Sparkles, Swords, X, Check } from 'lucide-react';
import { HERO_ROSTER, getHeroDef } from '../game/heroes';
import { createArticulatedFighter, updateFighterPose, type ArticulatedFighter } from '../game/graphics/CharacterMesh';
import type { ActionState, HeroCostumeId, HeroId, ProgressData, SettingsData } from '../game/types';

interface HeroSelectModalProps {
  settings: SettingsData;
  progress: ProgressData;
  onSelectHero: (heroId: HeroId, costumeVariant: HeroCostumeId) => void;
  onClose: () => void;
}

const STAT_META: Array<{ key: keyof ReturnType<typeof getHeroDef>['stats']; label: string; color: string }> = [
  { key: 'health', label: 'Health', color: 'bg-red-500' },
  { key: 'stamina', label: 'Stamina', color: 'bg-emerald-500' },
  { key: 'energy', label: 'Energy', color: 'bg-sky-400' },
  { key: 'speed', label: 'Speed', color: 'bg-amber-400' },
  { key: 'power', label: 'Power', color: 'bg-orange-500' },
  { key: 'defense', label: 'Defense', color: 'bg-indigo-400' },
];

export function HeroSelectModal({ settings, progress, onSelectHero, onClose }: HeroSelectModalProps) {
  const [selectedId, setSelectedId] = useState<HeroId>(settings.selectedHero);
  const [costumes, setCostumes] = useState<Partial<Record<HeroId, HeroCostumeId>>>(settings.heroCostumes || {});
  const [previewPose, setPreviewPose] = useState<'idle' | 'special' | 'heavy'>('idle');
  const [autoRotate, setAutoRotate] = useState(true);

  const previewMountRef = useRef<HTMLDivElement | null>(null);
  const previewYawRef = useRef(0.35);
  const dragActiveRef = useRef(false);
  const dragLastXRef = useRef(0);
  const autoRotateRef = useRef(true);
  const poseRef = useRef<ActionState>('idle');

  const activeHero = getHeroDef(selectedId);
  const activeCostume: HeroCostumeId = costumes[selectedId] || 'standard';
  const altUnlocked = progress.unlockedHeroCostumes.includes(selectedId);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    poseRef.current = previewPose;
  }, [previewPose]);

  // 3D Rotating Preview Canvas
  useEffect(() => {
    const mount = previewMountRef.current;
    if (!mount) return;

    const width = Math.max(240, mount.clientWidth || 320);
    const height = Math.max(260, mount.clientHeight || 340);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 30);
    camera.position.set(0, 1.48, 3.25);
    camera.lookAt(0, 1.0, 0);

    const hemi = new THREE.HemisphereLight(0xfef3c7, 0x1c1917, 1.1);
    const keyLight = new THREE.DirectionalLight(0xfffbeb, 2.2);
    keyLight.position.set(2.5, 4.2, 3.2);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.4);
    rimLight.position.set(-2.5, 2.4, -2.5);
    scene.add(hemi, keyLight, rimLight);

    const pedestalGeo = new THREE.CylinderGeometry(0.86, 0.96, 0.12, 36);
    const pedestalMat = new THREE.MeshStandardMaterial({
      color: 0x1c1917,
      metalness: 0.72,
      roughness: 0.34,
    });
    const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
    pedestal.position.y = -0.06;
    scene.add(pedestal);

    const ringGeo = new THREE.TorusGeometry(0.86, 0.015, 8, 48);
    const ringMat = new THREE.MeshBasicMaterial({ color: activeHero.palette.emissiveColor });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.01;
    scene.add(ring);

    const fighter: ArticulatedFighter = createArticulatedFighter({
      isPlayer: true,
      heroId: selectedId,
      skinId: settings.selectedSkin,
      costumeVariant: activeCostume,
    });
    scene.add(fighter.root);

    let animTime = 0;
    let lastTs = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      animTime += dt;

      if (autoRotateRef.current && !dragActiveRef.current) {
        previewYawRef.current += dt * 0.58;
      }
      fighter.root.rotation.y = previewYawRef.current;

      updateFighterPose(
        fighter,
        poseRef.current,
        animTime,
        0,
        dt,
        false,
        0,
        0,
        false,
        'rifle',
        0,
        0
      );

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    const onResize = () => {
      if (!mount) return;
      const w = Math.max(240, mount.clientWidth);
      const h = Math.max(260, mount.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material?.dispose();
          }
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [selectedId, activeCostume, settings.selectedSkin, activeHero.palette.emissiveColor]);

  const handleConfirm = () => {
    const chosenVariant = altUnlocked ? activeCostume : 'standard';
    onSelectHero(selectedId, chosenVariant);
    onClose();
  };

  const skillEntries = [
    { label: 'Light Combo I', info: activeHero.skills.light1 },
    { label: 'Light Combo II', info: activeHero.skills.light2 },
    { label: 'Heavy Attack', info: activeHero.skills.heavy },
    { label: 'Hero Special', info: activeHero.skills.special },
    { label: 'Ultimate', info: activeHero.skills.ultimate },
    { label: 'Passive', info: activeHero.skills.passive },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 sm:p-6">
      <div className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-stone-800 bg-stone-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-800 px-6 py-4">
          <div className="flex items-center gap-3">
            <Swords className="h-5 w-5 text-amber-500" />
            <div>
              <h2 className="font-display text-2xl font-bold tracking-wide text-stone-100">
                Hero Roster — Last Fighters
              </h2>
              <p className="text-xs text-stone-400">
                Select an original hero archetype, inspect combat stats & skills, and equip unlocked costumes.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Hero Roster"
            className="rounded-lg border border-stone-800 bg-stone-900 p-2 text-stone-400 hover:text-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Main Split Body */}
        <div className="iron-scroll grid flex-1 grid-cols-1 gap-6 overflow-y-auto p-6 lg:grid-cols-12">
          {/* Left Column: 3D Rotating Preview + Costume Selector */}
          <div className="flex flex-col gap-3 lg:col-span-5">
            <div className="relative flex flex-col overflow-hidden rounded-xl border border-stone-800 bg-gradient-to-b from-stone-900 to-stone-950">
              <div className="flex items-center justify-between border-b border-stone-800/80 px-4 py-2.5 text-xs">
                <span className="font-semibold tracking-wider text-amber-400 uppercase">
                  {activeHero.title} · {activeHero.role}
                </span>
                <span className="font-mono-tabular text-stone-400">Drag to Rotate</span>
              </div>

              <div
                ref={previewMountRef}
                onMouseDown={(e) => {
                  dragActiveRef.current = true;
                  dragLastXRef.current = e.clientX;
                }}
                onMouseMove={(e) => {
                  if (!dragActiveRef.current) return;
                  const dx = e.clientX - dragLastXRef.current;
                  dragLastXRef.current = e.clientX;
                  previewYawRef.current += dx * 0.014;
                }}
                onMouseUp={() => {
                  dragActiveRef.current = false;
                }}
                onMouseLeave={() => {
                  dragActiveRef.current = false;
                }}
                className="h-80 w-full cursor-grab active:cursor-grabbing"
              />

              {/* Preview Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-800/80 bg-stone-950/90 px-4 py-2.5">
                <div className="flex items-center gap-1.5">
                  {(['idle', 'special', 'heavy'] as const).map((pose) => (
                    <button
                      key={pose}
                      onClick={() => setPreviewPose(pose)}
                      className={`rounded border px-2.5 py-1 text-[11px] font-semibold capitalize whitespace-nowrap shrink-0 ${
                        previewPose === pose
                          ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                          : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
                      }`}
                    >
                      {pose === 'idle' ? 'Stance' : pose === 'special' ? 'Special Pose' : 'Heavy Pose'}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => setAutoRotate((v) => !v)}
                  className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                    autoRotate
                      ? 'border-sky-500/60 bg-sky-950/50 text-sky-300'
                      : 'border-stone-800 bg-stone-900 text-stone-400'
                  }`}
                >
                  <RotateCw className="h-3 w-3" />
                  Auto-Spin
                </button>
              </div>
            </div>

            {/* Costume Switcher */}
            <div className="flex flex-col gap-2 rounded-xl border border-stone-800 bg-stone-900/50 p-4">
              <span className="text-xs font-semibold tracking-wider text-stone-300 uppercase">
                Hero Costume
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setCostumes((prev) => ({ ...prev, [selectedId]: 'standard' }))}
                  className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold ${
                    activeCostume === 'standard'
                      ? 'border-amber-500 bg-amber-500/15 text-amber-300'
                      : 'border-stone-800 bg-stone-950 text-stone-300 hover:bg-stone-900'
                  }`}
                >
                  <span className="truncate">Standard Issue</span>
                  {activeCostume === 'standard' && <Check className="h-3.5 w-3.5 shrink-0" />}
                </button>

                <button
                  disabled={!altUnlocked}
                  onClick={() => {
                    if (!altUnlocked) return;
                    setCostumes((prev) => ({ ...prev, [selectedId]: 'alternate' }));
                  }}
                  className={`flex items-center justify-between gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold ${
                    !altUnlocked
                      ? 'cursor-not-allowed border-stone-800/70 bg-stone-950/60 text-stone-500'
                      : activeCostume === 'alternate'
                        ? 'border-amber-500 bg-amber-500/15 text-amber-300'
                        : 'border-stone-800 bg-stone-950 text-stone-200 hover:bg-stone-900'
                  }`}
                >
                  <span className="truncate">{activeHero.alternateCostumeName}</span>
                  {!altUnlocked ? (
                    <span className="flex items-center gap-1 text-[10px] whitespace-nowrap shrink-0 text-stone-500">
                      <Lock className="h-3 w-3" /> Map {activeHero.unlockCostumeMap}
                    </span>
                  ) : (
                    activeCostume === 'alternate' && <Check className="h-3.5 w-3.5 shrink-0" />
                  )}
                </button>
              </div>
            </div>

            {/* Co-op Synergy Note */}
            <div className="flex items-start gap-2.5 rounded-xl border border-sky-900/50 bg-sky-950/20 p-3.5 text-xs">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
              <div>
                <div className="font-bold tracking-wide text-sky-300">
                  SYNERGY · {activeHero.synergyTag}
                </div>
                <p className="mt-0.5 text-stone-300 leading-relaxed">{activeHero.synergyNote}</p>
              </div>
            </div>
          </div>

          {/* Right Column: 6 Hero Selector + Stats + Skills */}
          <div className="flex flex-col gap-5 lg:col-span-7">
            {/* Hero Roster Grid */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {HERO_ROSTER.map((hero) => {
                const isSelected = hero.id === selectedId;
                const isEquipped = hero.id === settings.selectedHero;
                return (
                  <button
                    key={hero.id}
                    onClick={() => setSelectedId(hero.id)}
                    className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors ${
                      isSelected
                        ? 'border-amber-500 bg-amber-500/15'
                        : 'border-stone-800 bg-stone-900/60 hover:border-stone-700 hover:bg-stone-900'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="font-display text-base font-bold text-stone-100 truncate">
                        {hero.name}
                      </span>
                      {isEquipped && (
                        <span className="text-[10px] font-bold tracking-wide text-emerald-400 whitespace-nowrap shrink-0">
                          ACTIVE
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-medium text-amber-400/90">{hero.title}</span>
                    <span className="text-[10px] text-stone-400">{hero.role}</span>
                  </button>
                );
              })}
            </div>

            {/* Bio & 6 Core Stats */}
            <div className="flex flex-col gap-4 rounded-xl border border-stone-800 bg-stone-900/40 p-4">
              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-display text-2xl font-extrabold text-stone-50">
                    {activeHero.name}
                  </h3>
                  <span className="font-mono-tabular text-xs text-stone-400">
                    Base HP {activeHero.gameplay.maxHp} · Stamina {activeHero.gameplay.maxStamina} · Energy {activeHero.gameplay.maxEnergy}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-stone-300">
                  {activeHero.archetypeSummary}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-x-6 gap-y-2.5 sm:grid-cols-3">
                {STAT_META.map((st) => {
                  const val = activeHero.stats[st.key];
                  return (
                    <div key={st.key} className="flex flex-col gap-1 text-xs">
                      <div className="flex justify-between">
                        <span className="text-stone-400">{st.label}</span>
                        <span className="font-mono-tabular font-bold text-stone-200">{val}</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-sm bg-stone-800">
                        <div className={`h-full ${st.color}`} style={{ width: `${val}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 6 Skill Kit Breakdown */}
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-stone-300 uppercase">
                <Shield className="h-3.5 w-3.5 text-amber-400" />
                Combat Kit & Abilities
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {skillEntries.map((entry) => (
                  <div
                    key={entry.label}
                    className="flex flex-col gap-1 rounded-lg border border-stone-800 bg-stone-900/50 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-stone-100">{entry.info.name}</span>
                      <span className="font-mono-tabular rounded border border-stone-700 bg-stone-950 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400 whitespace-nowrap shrink-0">
                        {entry.info.keyHint}
                      </span>
                    </div>
                    <span className="text-[10px] font-semibold tracking-wider text-stone-500 uppercase">
                      {entry.label}
                    </span>
                    <p className="text-[11px] leading-snug text-stone-300">{entry.info.description}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-stone-800 px-6 py-4">
          <div className="text-xs text-stone-400">
            Selected:{' '}
            <strong className="text-stone-100">{activeHero.name}</strong> ·{' '}
            <span className="text-amber-400">
              {activeCostume === 'alternate' && altUnlocked
                ? activeHero.alternateCostumeName
                : 'Standard Issue'}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={onClose}
              className="rounded-lg border border-stone-800 bg-stone-900 px-4 py-2 text-xs font-semibold text-stone-300 hover:bg-stone-800 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              onClick={handleConfirm}
              className="rounded-lg bg-amber-500 px-5 py-2 text-xs font-extrabold tracking-wide text-stone-950 hover:bg-amber-400 whitespace-nowrap shrink-0"
            >
              Deploy as {activeHero.name}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
