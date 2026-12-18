import * as THREE from 'three';
import type { DamageType, EnemyType, MapDef } from '../types';
import { audioEngine } from './AudioEngine';

export type WeaponImpactKind =
  | 'rifle'
  | 'sniper'
  | 'knife'
  | 'heavy_melee'
  | 'explosion'
  | 'shield'
  | 'arrow'
  | 'beam'
  | 'lightning';

export type ImpactSurface =
  | 'flesh'
  | 'armor'
  | 'stone'
  | 'wood'
  | 'metal'
  | 'dirt'
  | 'water';

export type EnemyGruntKind = 'aggro' | 'attack' | 'hurt' | 'death' | 'boss_roar';

export type AmbientEnvironmentId = 'menu' | 'open_world' | MapDef['theme'];

export type FootstepSurface =
  | 'stone'
  | 'ice'
  | 'wood'
  | 'grass'
  | 'sand'
  | 'water'
  | 'metal';

export interface SpatialUpdateContext {
  dt: number;
  inMatch: boolean;
  paused: boolean;
  camera: THREE.Camera;
  playerPos?: THREE.Vector3;
  playerHpRatio?: number;
  playerAltitude?: number;
  isParachuting?: boolean;
  terrainHeight?: number;
  distFromCenter?: number;
  zoneRadius?: number;
  distFromZone?: number;
  zonePhase?: number;
  windStrength?: number;
  deckTiltStrength?: number;
  nearbyEnemyCount: number;
  bossActive: boolean;
  bossPhase: number;
}

const _camFwd = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();

export class DynamicAudioManager {
  private env: AmbientEnvironmentId = 'menu';
  private paused = false;

  // Continuous ambient Web Audio bed nodes
  private ambientActive = false;
  private ambientSources: AudioScheduledSourceNode[] = [];
  private ambientNodes: AudioNode[] = [];
  private primaryWindGain: GainNode | null = null;
  private primaryWindFilter: BiquadFilterNode | null = null;
  private secondaryBedGain: GainNode | null = null;
  private secondaryBedFilter: BiquadFilterNode | null = null;
  private stormZoneGain: GainNode | null = null;

  // Situational scheduling & polyphony caps
  private ambientOneShotTimer = 1.4;
  private musicUpdateAccum = 0;
  private lastMusicIntensity = -1;
  private lastImpactTimes = new Map<string, number>();
  private enemyGruntCooldowns = new Map<number, number>();
  private activeGruntVoices = 0;
  private activeImpactVoices = 0;

  public setEnvironment(env: AmbientEnvironmentId) {
    if (this.env === env && this.ambientActive) return;
    this.env = env;
    this.teardownAmbientBed();
    if (env !== 'menu') {
      this.ensureAmbientBed();
    }
    this.ambientOneShotTimer = 0.8 + Math.random() * 1.4;
  }

  public setPaused(paused: boolean) {
    this.paused = paused;
    audioEngine.setPausedDuck(paused);
  }

  public stopAll() {
    this.teardownAmbientBed();
    this.lastImpactTimes.clear();
    this.enemyGruntCooldowns.clear();
    this.activeGruntVoices = 0;
    this.activeImpactVoices = 0;
    this.lastMusicIntensity = -1;
  }

  public dispose() {
    this.stopAll();
  }

  public update(ctxState: SpatialUpdateContext) {
    // Sync 3D AudioListener to active camera orientation
    ctxState.camera.getWorldDirection(_camFwd);
    _camUp.set(0, 1, 0).applyQuaternion(ctxState.camera.quaternion).normalize();
    audioEngine.updateListener(ctxState.camera.position, _camFwd, _camUp);

    if (this.paused || ctxState.paused) return;

    const ctx = audioEngine.getContext();
    if (!ctx || ctx.state !== 'running') return;

    if (ctxState.inMatch && this.env !== 'menu' && !this.ambientActive) {
      this.ensureAmbientBed();
    }

    const now = ctx.currentTime;
    const pPos = ctxState.playerPos ?? ctxState.camera.position;

    // 1. Modulate continuous ambient layers smoothly with situational world telemetry
    if (this.ambientActive && this.primaryWindGain && this.primaryWindFilter) {
      const alt = Math.max(0, ctxState.playerAltitude ?? 0);
      const skyRush = ctxState.isParachuting ? 1.0 : Math.min(0.65, alt * 0.025);
      const windExtra = Math.min(1.0, ctxState.windStrength ?? 0);

      let baseWindGain = 0.14;
      let baseWindFreq = 460;
      if (this.env === 'fortress' || this.env === 'sky') {
        baseWindGain = 0.24 + windExtra * 0.22;
        baseWindFreq = 620 + windExtra * 540;
      } else if (this.env === 'battleship') {
        const tilt = Math.min(1, (ctxState.deckTiltStrength ?? 0) * 6.5);
        baseWindGain = 0.22 + tilt * 0.16;
        baseWindFreq = 540 + tilt * 360;
      } else if (this.env === 'catacombs') {
        baseWindGain = 0.12;
        baseWindFreq = 260;
      } else if (this.env === 'lava' || this.env === 'throne' || this.env === 'citadel') {
        baseWindGain = 0.18;
        baseWindFreq = 320;
      }

      const targetWindGain = baseWindGain + skyRush * 0.34;
      const targetWindFreq = baseWindFreq + skyRush * 950;
      this.primaryWindGain.gain.setTargetAtTime(targetWindGain, now, 0.18);
      this.primaryWindFilter.frequency.setTargetAtTime(targetWindFreq, now, 0.18);

      // Secondary environment bed (ocean surf / magma rumble / crypt drone)
      if (this.secondaryBedGain && this.secondaryBedFilter) {
        if (this.env === 'open_world') {
          const distCenter = ctxState.distFromCenter ?? 0;
          const terrainY = ctxState.terrainHeight ?? 3;
          const coastProx = THREE.MathUtils.clamp((distCenter - 108) / 42, 0, 1);
          const shoreProx = THREE.MathUtils.clamp((2.6 - terrainY) / 2.8, 0, 1);
          const surfLevel = Math.max(coastProx, shoreProx);
          const altFade = Math.max(0.15, 1 - Math.min(0.85, alt * 0.018));
          this.secondaryBedGain.gain.setTargetAtTime((0.05 + surfLevel * 0.32) * altFade, now, 0.22);
          this.secondaryBedFilter.frequency.setTargetAtTime(240 + surfLevel * 560, now, 0.25);
        } else if (this.env === 'battleship') {
          const tilt = Math.min(1, (ctxState.deckTiltStrength ?? 0) * 7.0);
          this.secondaryBedGain.gain.setTargetAtTime(0.18 + tilt * 0.2, now, 0.2);
        }
      }

      // Open World Blue Zone storm barrier hum
      if (this.stormZoneGain && this.env === 'open_world') {
        const zR = ctxState.zoneRadius ?? 150;
        const dZ = ctxState.distFromZone ?? 0;
        const edgeDist = zR - dZ;
        let zoneHum = 0.001;
        if (edgeDist < 0) {
          zoneHum = Math.min(0.45, 0.22 + (ctxState.zonePhase ?? 1) * 0.05);
        } else if (edgeDist < 22) {
          zoneHum = (1 - edgeDist / 22) * 0.16;
        }
        this.stormZoneGain.gain.setTargetAtTime(zoneHum, now, 0.16);
      }
    }

    // 2. Spatialized ambient one-shots (birdsong, lava bubbles, crypt drips, thunder, storm crackles)
    if (ctxState.inMatch && this.env !== 'menu') {
      this.ambientOneShotTimer -= ctxState.dt;
      if (this.ambientOneShotTimer <= 0) {
        this.ambientOneShotTimer = this.triggerEnvironmentOneShot(pPos, ctxState);
      }
    }

    // 3. Situational music intensity adaptation
    if (ctxState.inMatch) {
      this.musicUpdateAccum += ctxState.dt;
      if (this.musicUpdateAccum >= 0.45) {
        this.musicUpdateAccum = 0;
        let intensity = 0;
        if (ctxState.bossActive) {
          intensity = ctxState.bossPhase >= 3 ? 3 : 2;
        } else if (
          ctxState.nearbyEnemyCount >= 4 ||
          (ctxState.playerHpRatio !== undefined && ctxState.playerHpRatio < 0.28 && ctxState.nearbyEnemyCount >= 1)
        ) {
          intensity = 3;
        } else if (ctxState.nearbyEnemyCount >= 2) {
          intensity = 2;
        } else if (
          ctxState.nearbyEnemyCount >= 1 ||
          (this.env === 'open_world' && (ctxState.distFromZone ?? 0) > (ctxState.zoneRadius ?? 160))
        ) {
          intensity = 1;
        }
        if (intensity !== this.lastMusicIntensity) {
          this.lastMusicIntensity = intensity;
          const musicTheme = this.env === 'open_world' ? 'courtyard' : this.env;
          audioEngine.setMusicContext(musicTheme, intensity);
        }
      }
    }
  }

  private ensureAmbientBed() {
    const ctx = audioEngine.getContext();
    const noise = audioEngine.getNoiseBuffer();
    const ambBus = audioEngine.getAmbientBus();
    if (!ctx || !noise || !ambBus || this.ambientActive) return;

    const now = ctx.currentTime;
    this.ambientActive = true;

    // Layer 1: Filtered Wind / Air bed modulated by slow organic LFO
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noise;
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 460;
    windFilter.Q.value = this.env === 'fortress' || this.env === 'sky' ? 2.4 : 0.9;

    const windLfo = ctx.createOscillator();
    windLfo.type = 'sine';
    windLfo.frequency.value = this.env === 'fortress' || this.env === 'battleship' ? 0.26 : 0.14;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 180;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windFilter.frequency);

    const windGain = ctx.createGain();
    windGain.gain.setValueAtTime(0.001, now);
    windGain.gain.setTargetAtTime(0.14, now, 0.4);

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(ambBus);

    windSrc.start(now);
    windLfo.start(now);

    this.primaryWindFilter = windFilter;
    this.primaryWindGain = windGain;
    this.ambientSources.push(windSrc, windLfo);
    this.ambientNodes.push(windFilter, windLfoGain, windGain);

    // Layer 2: Environment-specific bed (Ocean surf / Magma rumble / Crypt drone / Timber creak)
    if (
      this.env === 'open_world' ||
      this.env === 'battleship' ||
      this.env === 'lava' ||
      this.env === 'catacombs' ||
      this.env === 'citadel' ||
      this.env === 'throne'
    ) {
      const bedSrc = ctx.createBufferSource();
      bedSrc.buffer = noise;
      bedSrc.loop = true;

      const bedFilter = ctx.createBiquadFilter();
      bedFilter.type = 'lowpass';
      bedFilter.frequency.value =
        this.env === 'lava' || this.env === 'throne' || this.env === 'citadel'
          ? 165
          : this.env === 'catacombs'
            ? 140
            : 320;
      bedFilter.Q.value = 1.1;

      const bedLfo = ctx.createOscillator();
      bedLfo.type = 'sine';
      bedLfo.frequency.value = this.env === 'open_world' || this.env === 'battleship' ? 0.16 : 0.22;
      const bedLfoGain = ctx.createGain();
      bedLfoGain.gain.value = this.env === 'open_world' || this.env === 'battleship' ? 140 : 45;
      bedLfo.connect(bedLfoGain);
      bedLfoGain.connect(bedFilter.frequency);

      const bedGain = ctx.createGain();
      bedGain.gain.setValueAtTime(0.001, now);
      bedGain.gain.setTargetAtTime(this.env === 'open_world' ? 0.08 : 0.16, now, 0.45);

      bedSrc.connect(bedFilter);
      bedFilter.connect(bedGain);
      bedGain.connect(ambBus);

      bedSrc.start(now);
      bedLfo.start(now);

      this.secondaryBedFilter = bedFilter;
      this.secondaryBedGain = bedGain;
      this.ambientSources.push(bedSrc, bedLfo);
      this.ambientNodes.push(bedFilter, bedLfoGain, bedGain);
    }

    // Layer 3: Open World Blue Zone electromagnetic hum
    if (this.env === 'open_world') {
      const zoneOsc = ctx.createOscillator();
      zoneOsc.type = 'sawtooth';
      zoneOsc.frequency.value = 68;
      const zoneFilter = ctx.createBiquadFilter();
      zoneFilter.type = 'lowpass';
      zoneFilter.frequency.value = 210;
      const zoneGain = ctx.createGain();
      zoneGain.gain.value = 0.001;

      zoneOsc.connect(zoneFilter);
      zoneFilter.connect(zoneGain);
      zoneGain.connect(ambBus);
      zoneOsc.start(now);

      this.stormZoneGain = zoneGain;
      this.ambientSources.push(zoneOsc);
      this.ambientNodes.push(zoneFilter, zoneGain);
    }
  }

  private teardownAmbientBed() {
    this.ambientActive = false;
    for (const s of this.ambientSources) {
      try {
        s.stop();
      } catch {
        // ignore if already stopped
      }
      try {
        s.disconnect();
      } catch {
        // ignore
      }
    }
    for (const n of this.ambientNodes) {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
    this.ambientSources = [];
    this.ambientNodes = [];
    this.primaryWindGain = null;
    this.primaryWindFilter = null;
    this.secondaryBedGain = null;
    this.secondaryBedFilter = null;
    this.stormZoneGain = null;
  }

  private triggerEnvironmentOneShot(pPos: THREE.Vector3, ctxState: SpatialUpdateContext): number {
    const ctx = audioEngine.getContext();
    const noise = audioEngine.getNoiseBuffer();
    if (!ctx || !noise) return 2.5;

    const angle = Math.random() * Math.PI * 2;
    const radius = 8 + Math.random() * 18;
    _tmpVec.set(
      pPos.x + Math.cos(angle) * radius,
      pPos.y + 1.5 + Math.random() * 4.5,
      pPos.z + Math.sin(angle) * radius
    );

    const now = ctx.currentTime;

    if (this.env === 'open_world') {
      const nearZone =
        (ctxState.distFromZone ?? 0) > (ctxState.zoneRadius ?? 160) - 18;
      if (nearZone && Math.random() < 0.55) {
        // Electric storm arc crackle toward the storm edge
        const out = audioEngine.createSpatialOutput(_tmpVec, { bus: 'ambient', maxDistance: 50, volume: 0.36 });
        if (out) {
          const src = ctx.createBufferSource();
          src.buffer = noise;
          const hp = ctx.createBiquadFilter();
          hp.type = 'bandpass';
          hp.frequency.setValueAtTime(2400 + Math.random() * 1400, now);
          hp.Q.value = 3.2;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.24, now);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
          src.connect(hp);
          hp.connect(g);
          g.connect(out.input);
          src.start(now);
          src.stop(now + 0.16);
        }
        return 0.7 + Math.random() * 1.1;
      }

      // Near Radar Outpost (-6, -6) or Steel Factory (64, 14) -> subtle radar/machinery ping
      const distRadar = Math.hypot(pPos.x + 6, pPos.z + 6);
      const distFactory = Math.hypot(pPos.x - 64, pPos.z - 14);
      if ((distRadar < 34 || distFactory < 34) && Math.random() < 0.45) {
        const poiPos = distRadar < distFactory ? { x: -6, y: 12, z: -6 } : { x: 64, y: 6, z: 14 };
        const out = audioEngine.createSpatialOutput(poiPos, { bus: 'ambient', maxDistance: 45, volume: 0.22 });
        if (out) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = distRadar < distFactory ? 'sine' : 'triangle';
          osc.frequency.setValueAtTime(distRadar < distFactory ? 1280 : 145, now);
          osc.frequency.exponentialRampToValueAtTime(distRadar < distFactory ? 980 : 88, now + 0.25);
          g.gain.setValueAtTime(0.16, now);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
          osc.connect(g);
          g.connect(out.input);
          osc.start(now);
          osc.stop(now + 0.3);
        }
        return 1.8 + Math.random() * 1.6;
      }

      // Tropical island birdsong chirp in trees/hills
      if ((ctxState.terrainHeight ?? 3) > 1.2 && !(ctxState.isParachuting)) {
        const out = audioEngine.createSpatialOutput(_tmpVec, { bus: 'ambient', maxDistance: 42, volume: 0.22 });
        if (out) {
          const baseF = 2100 + Math.random() * 1100;
          [0, 0.09].forEach((offset, idx) => {
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(baseF + idx * 380, now + offset);
            osc.frequency.exponentialRampToValueAtTime(baseF * 1.32, now + offset + 0.065);
            g.gain.setValueAtTime(0.0001, now);
            g.gain.setValueAtTime(0.14, now + offset + 0.01);
            g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.08);
            osc.connect(g);
            g.connect(out.input);
            osc.start(now + offset);
            osc.stop(now + offset + 0.09);
          });
        }
      }
      return 2.2 + Math.random() * 2.8;
    }

    if (this.env === 'forest') {
      const out = audioEngine.createSpatialOutput(_tmpVec, { bus: 'ambient', maxDistance: 45, volume: 0.28 });
      if (out) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        const f = 380 + Math.random() * 110;
        osc.frequency.setValueAtTime(f, now);
        osc.frequency.exponentialRampToValueAtTime(f * 0.78, now + 0.32);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.18, now + 0.06);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
        osc.connect(g);
        g.connect(out.input);
        osc.start(now);
        osc.stop(now + 0.38);
      }
      return 2.6 + Math.random() * 3.0;
    }

    if (this.env === 'lava' || this.env === 'throne' || this.env === 'citadel') {
      _tmpVec.y = 0.3;
      const out = audioEngine.createSpatialOutput(_tmpVec, { bus: 'ambient', maxDistance: 46, volume: 0.38 });
      if (out) {
        // Magma bubble pop or ember crackle
        if (Math.random() < 0.55) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(95 + Math.random() * 60, now);
          osc.frequency.exponentialRampToValueAtTime(240 + Math.random() * 90, now + 0.14);
          g.gain.setValueAtTime(0.24, now);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
          osc.connect(g);
          g.connect(out.input);
          osc.start(now);
          osc.stop(now + 0.2);
        } else {
          const src = ctx.createBufferSource();
          src.buffer = noise;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 1800 + Math.random() * 1400;
          bp.Q.value = 2.6;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.18, now);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
          src.connect(bp);
          bp.connect(g);
          g.connect(out.input);
          src.start(now);
          src.stop(now + 0.18);
        }
      }
      return 1.1 + Math.random() * 1.9;
    }

    if (this.env === 'catacombs') {
      const out = audioEngine.createSpatialOutput(_tmpVec, { bus: 'ambient', maxDistance: 42, volume: 0.35 });
      if (out) {
        if (Math.random() < 0.65) {
          // Resonant crypt water drip
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          const base = 780 + Math.random() * 520;
          osc.frequency.setValueAtTime(base, now);
          osc.frequency.exponentialRampToValueAtTime(base * 1.48, now + 0.075);
          g.gain.setValueAtTime(0.18, now);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
          osc.connect(g);
          g.connect(out.input);
          osc.start(now);
          osc.stop(now + 0.18);
        } else {
          // Poison gas vent hiss
          const src = ctx.createBufferSource();
          src.buffer = noise;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 2900;
          bp.Q.value = 1.8;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(0.15, now + 0.08);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
          src.connect(bp);
          bp.connect(g);
          g.connect(out.input);
          src.start(now);
          src.stop(now + 0.48);
        }
      }
      return 1.3 + Math.random() * 2.1;
    }

    if (this.env === 'fortress') {
      const out = audioEngine.createSpatialOutput(_tmpVec, { bus: 'ambient', maxDistance: 46, volume: 0.3 });
      if (out) {
        // Glacial ice groan / fracture
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(340 + Math.random() * 180, now);
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.35);
        g.gain.setValueAtTime(0.16, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        osc.connect(g);
        g.connect(out.input);
        osc.start(now);
        osc.stop(now + 0.4);
      }
      return 2.0 + Math.random() * 2.4;
    }

    if (this.env === 'sky' || this.env === 'battleship') {
      const out = audioEngine.createSpatialOutput(_tmpVec, { bus: 'ambient', maxDistance: 55, volume: 0.36 });
      if (out) {
        if (this.env === 'battleship' && Math.random() < 0.55) {
          // Timber hull creak
          const osc = ctx.createOscillator();
          const f = ctx.createBiquadFilter();
          f.type = 'bandpass';
          f.frequency.value = 210;
          f.Q.value = 4.5;
          const g = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(92, now);
          osc.frequency.linearRampToValueAtTime(68, now + 0.52);
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(0.18, now + 0.14);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
          osc.connect(f);
          f.connect(g);
          g.connect(out.input);
          osc.start(now);
          osc.stop(now + 0.58);
        } else {
          // Distant rolling thunder
          const src = ctx.createBufferSource();
          src.buffer = noise;
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(340, now);
          lp.frequency.exponentialRampToValueAtTime(75, now + 1.1);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(0.28, now + 0.12);
          g.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
          src.connect(lp);
          lp.connect(g);
          g.connect(out.input);
          src.start(now);
          src.stop(now + 1.3);
        }
      }
      return 2.2 + Math.random() * 3.0;
    }

    // Courtyard / Village subtle ember crackle or breeze
    if (this.env === 'village') {
      const out = audioEngine.createSpatialOutput(_tmpVec, { bus: 'ambient', maxDistance: 38, volume: 0.25 });
      if (out) {
        const src = ctx.createBufferSource();
        src.buffer = noise;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2200 + Math.random() * 1100;
        bp.Q.value = 3.0;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.16, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        src.connect(bp);
        bp.connect(g);
        g.connect(out.input);
        src.start(now);
        src.stop(now + 0.11);
      }
      return 1.4 + Math.random() * 2.2;
    }

    return 3.0;
  }

  public playWeaponImpact(opts: {
    pos: { x: number; y: number; z: number };
    weapon: WeaponImpactKind;
    surface?: ImpactSurface;
    damageType?: DamageType;
    isCrit?: boolean;
    blocked?: boolean;
    volume?: number;
  }) {
    const ctx = audioEngine.getContext();
    const noise = audioEngine.getNoiseBuffer();
    if (!ctx || ctx.state !== 'running' || !noise) return;

    const nowMs = performance.now();
    const debounceKey = `${opts.weapon}:${opts.surface ?? 'flesh'}:${opts.damageType ?? 'physical'}`;
    const lastT = this.lastImpactTimes.get(debounceKey) ?? 0;
    if (nowMs - lastT < 34) return;
    if (this.activeImpactVoices >= 12) return;
    this.lastImpactTimes.set(debounceKey, nowMs);

    const out = audioEngine.createSpatialOutput(opts.pos, {
      bus: 'sfx',
      maxDistance: opts.weapon === 'explosion' || opts.weapon === 'lightning' ? 92 : 68,
      refDistance: opts.weapon === 'explosion' ? 6.0 : 3.5,
      volume: opts.volume ?? 1.0,
    });
    if (!out) return;

    this.activeImpactVoices++;
    window.setTimeout(() => {
      this.activeImpactVoices = Math.max(0, this.activeImpactVoices - 1);
    }, 360);

    const now = ctx.currentTime;
    const surface = opts.blocked ? 'armor' : (opts.surface ?? 'flesh');
    const elem = opts.blocked ? 'physical' : (opts.damageType ?? 'physical');

    // 1. Primary Weapon + Surface Acoustic Layer
    if (surface === 'armor' || opts.weapon === 'shield') {
      const freqs = opts.weapon === 'shield' ? [680, 1220, 1980] : [590, 940, 1460];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f * (0.96 + Math.random() * 0.08), now);
        osc.frequency.exponentialRampToValueAtTime(f * 0.84, now + 0.22);
        g.gain.setValueAtTime(0.22 / (idx + 1), now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.connect(g);
        g.connect(out.input);
        osc.start(now);
        osc.stop(now + 0.26);
      });
    } else if (surface === 'water') {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1400, now);
      bp.frequency.exponentialRampToValueAtTime(420, now + 0.26);
      bp.Q.value = 1.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.34, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      src.connect(bp);
      bp.connect(g);
      g.connect(out.input);
      src.start(now);
      src.stop(now + 0.3);
    } else if (surface === 'stone' || surface === 'metal' || surface === 'dirt' || surface === 'wood') {
      // Environmental ricochet / bullet strike
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const filt = ctx.createBiquadFilter();
      filt.type = surface === 'wood' || surface === 'dirt' ? 'lowpass' : 'bandpass';
      filt.frequency.setValueAtTime(
        surface === 'metal' ? 2800 : surface === 'stone' ? 1900 : surface === 'wood' ? 1150 : 780,
        now
      );
      filt.frequency.exponentialRampToValueAtTime(220, now + 0.14);
      const g = ctx.createGain();
      g.gain.setValueAtTime(opts.weapon === 'sniper' ? 0.38 : 0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      src.connect(filt);
      filt.connect(g);
      g.connect(out.input);
      src.start(now);
      src.stop(now + 0.16);

      if (surface === 'metal' || surface === 'stone') {
        const ric = ctx.createOscillator();
        const rg = ctx.createGain();
        ric.type = 'sine';
        const base = surface === 'metal' ? 2400 : 1650;
        ric.frequency.setValueAtTime(base + Math.random() * 500, now);
        ric.frequency.exponentialRampToValueAtTime(base * 0.55, now + 0.16);
        rg.gain.setValueAtTime(0.11, now);
        rg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        ric.connect(rg);
        rg.connect(out.input);
        ric.start(now);
        ric.stop(now + 0.19);
      }
    } else {
      // Flesh / Combatant impact differentiated by weapon type
      if (opts.weapon === 'knife') {
        // Sharp blade slash + wet impact
        const src = ctx.createBufferSource();
        src.buffer = noise;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(2600, now);
        bp.frequency.exponentialRampToValueAtTime(620, now + 0.11);
        bp.Q.value = 1.6;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.32, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        src.connect(bp);
        bp.connect(g);
        g.connect(out.input);
        src.start(now);
        src.stop(now + 0.13);
      } else if (opts.weapon === 'heavy_melee' || opts.weapon === 'explosion') {
        const isExpl = opts.weapon === 'explosion';
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(isExpl ? 135 : 175, now);
        osc.frequency.exponentialRampToValueAtTime(28, now + (isExpl ? 0.42 : 0.25));
        og.gain.setValueAtTime(isExpl ? 0.65 : 0.52, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + (isExpl ? 0.46 : 0.27));
        osc.connect(og);
        og.connect(out.input);
        osc.start(now);
        osc.stop(now + (isExpl ? 0.48 : 0.28));

        const src = ctx.createBufferSource();
        src.buffer = noise;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(isExpl ? 2600 : 1800, now);
        lp.frequency.exponentialRampToValueAtTime(160, now + (isExpl ? 0.42 : 0.16));
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(isExpl ? 0.48 : 0.3, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + (isExpl ? 0.44 : 0.17));
        src.connect(lp);
        lp.connect(ng);
        ng.connect(out.input);
        src.start(now);
        src.stop(now + (isExpl ? 0.46 : 0.19));
      } else if (opts.weapon === 'arrow') {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(340, now);
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.09);
        g.gain.setValueAtTime(0.28, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        osc.connect(g);
        g.connect(out.input);
        osc.start(now);
        osc.stop(now + 0.11);
      } else if (opts.weapon === 'beam' || opts.weapon === 'lightning') {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(860, now);
        osc.frequency.exponentialRampToValueAtTime(140, now + 0.15);
        g.gain.setValueAtTime(0.26, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
        osc.connect(g);
        g.connect(out.input);
        osc.start(now);
        osc.stop(now + 0.18);
      } else {
        // Rifle / Sniper kinetic flesh thud
        const isSniper = opts.weapon === 'sniper';
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(isSniper ? 210 : 150, now);
        osc.frequency.exponentialRampToValueAtTime(38, now + (isSniper ? 0.18 : 0.1));
        g.gain.setValueAtTime(isSniper ? 0.46 : 0.3, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + (isSniper ? 0.2 : 0.11));
        osc.connect(g);
        g.connect(out.input);
        osc.start(now);
        osc.stop(now + (isSniper ? 0.21 : 0.12));
      }
    }

    // 2. Headshot / Critical Strike confirmation ping
    if (opts.isCrit && !opts.blocked) {
      const critOsc = ctx.createOscillator();
      const cg = ctx.createGain();
      critOsc.type = 'sine';
      critOsc.frequency.setValueAtTime(1580, now);
      critOsc.frequency.exponentialRampToValueAtTime(2240, now + 0.08);
      cg.gain.setValueAtTime(0.18, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      critOsc.connect(cg);
      cg.connect(out.input);
      critOsc.start(now);
      critOsc.stop(now + 0.12);
    }

    // 3. Elemental Impact Signature (Fire, Ice, Shock)
    if (elem === 'fire') {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(980, now);
      bp.frequency.exponentialRampToValueAtTime(360, now + 0.26);
      bp.Q.value = 1.3;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      src.connect(bp);
      bp.connect(g);
      g.connect(out.input);
      src.start(now);
      src.stop(now + 0.3);
    } else if (elem === 'ice') {
      [2150, 3240].forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f + Math.random() * 240, now + idx * 0.025);
        osc.frequency.exponentialRampToValueAtTime(f * 0.72, now + 0.18);
        g.gain.setValueAtTime(0.16, now + idx * 0.025);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        osc.connect(g);
        g.connect(out.input);
        osc.start(now + idx * 0.025);
        osc.stop(now + 0.22);
      });
    } else if (elem === 'shock') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1120, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.14);
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(g);
      g.connect(out.input);
      osc.start(now);
      osc.stop(now + 0.16);
    }
  }

  public playEnemyGrunt(opts: {
    enemyId: number;
    enemyType: EnemyType;
    pos: { x: number; y: number; z: number };
    kind: EnemyGruntKind;
  }) {
    if (opts.enemyType === 'dummy') return;
    const ctx = audioEngine.getContext();
    if (!ctx || ctx.state !== 'running') return;

    const nowMs = performance.now();
    const minGapMs =
      opts.kind === 'death' || opts.kind === 'boss_roar'
        ? 0
        : opts.kind === 'hurt'
          ? 380
          : opts.kind === 'attack'
            ? 850
            : 2600;
    const lastGrunt = this.enemyGruntCooldowns.get(opts.enemyId) ?? 0;
    if (nowMs - lastGrunt < minGapMs) return;
    if (this.activeGruntVoices >= 5 && opts.kind !== 'boss_roar' && opts.kind !== 'death') return;

    const maxDist = opts.kind === 'boss_roar' ? 90 : 48;
    const out = audioEngine.createSpatialOutput(
      { x: opts.pos.x, y: opts.pos.y + 1.45, z: opts.pos.z },
      { bus: 'sfx', maxDistance: maxDist, refDistance: 4.0, rolloffFactor: 1.25 }
    );
    if (!out) return;

    this.enemyGruntCooldowns.set(opts.enemyId, nowMs);
    this.activeGruntVoices++;
    window.setTimeout(() => {
      this.activeGruntVoices = Math.max(0, this.activeGruntVoices - 1);
    }, 340);

    // Archetype vocal base pitch (Hz)
    let basePitch = 135;
    if (opts.enemyType === 'warlord') basePitch = 72;
    else if (opts.enemyType === 'mini_boss') basePitch = 84;
    else if (opts.enemyType === 'heavy_brute') basePitch = 92;
    else if (opts.enemyType === 'shield_guard') basePitch = 118;
    else if (opts.enemyType === 'brawler') basePitch = 148;
    else if (opts.enemyType === 'archer') basePitch = 178;
    else if (opts.enemyType === 'assassin') basePitch = 215;

    const jitter = 0.92 + Math.random() * 0.16;
    const f0 = basePitch * jitter;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const subOsc = ctx.createOscillator();
    const formant = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    subOsc.type = 'triangle';
    formant.type = 'bandpass';
    formant.Q.value = opts.enemyType === 'assassin' ? 3.8 : 2.6;

    let dur = 0.22;
    if (opts.kind === 'boss_roar') {
      dur = 0.92;
      osc.frequency.setValueAtTime(f0 * 1.18, now);
      osc.frequency.linearRampToValueAtTime(f0 * 0.62, now + dur);
      subOsc.frequency.setValueAtTime(f0 * 0.59, now);
      subOsc.frequency.linearRampToValueAtTime(f0 * 0.32, now + dur);
      formant.frequency.setValueAtTime(480, now);
      formant.frequency.linearRampToValueAtTime(240, now + dur);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.45, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    } else if (opts.kind === 'death') {
      dur = 0.44;
      osc.frequency.setValueAtTime(f0 * 1.1, now);
      osc.frequency.exponentialRampToValueAtTime(f0 * 0.42, now + dur);
      subOsc.frequency.setValueAtTime(f0 * 0.55, now);
      subOsc.frequency.exponentialRampToValueAtTime(f0 * 0.26, now + dur);
      formant.frequency.setValueAtTime(620, now);
      formant.frequency.exponentialRampToValueAtTime(210, now + dur);
      gain.gain.setValueAtTime(0.32, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    } else if (opts.kind === 'hurt') {
      dur = 0.18;
      osc.frequency.setValueAtTime(f0 * 1.38, now);
      osc.frequency.exponentialRampToValueAtTime(f0 * 0.72, now + dur);
      subOsc.frequency.setValueAtTime(f0 * 0.69, now);
      subOsc.frequency.exponentialRampToValueAtTime(f0 * 0.45, now + dur);
      formant.frequency.setValueAtTime(860, now);
      formant.frequency.exponentialRampToValueAtTime(340, now + dur);
      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    } else if (opts.kind === 'attack') {
      dur = 0.24;
      osc.frequency.setValueAtTime(f0 * 0.92, now);
      osc.frequency.linearRampToValueAtTime(f0 * 1.28, now + 0.09);
      osc.frequency.exponentialRampToValueAtTime(f0 * 0.75, now + dur);
      subOsc.frequency.setValueAtTime(f0 * 0.5, now);
      subOsc.frequency.linearRampToValueAtTime(f0 * 0.65, now + 0.09);
      formant.frequency.setValueAtTime(520, now);
      formant.frequency.linearRampToValueAtTime(760, now + 0.12);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.26, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    } else {
      // 'aggro' bark / alert grunt
      dur = 0.2;
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.linearRampToValueAtTime(f0 * 1.2, now + 0.08);
      osc.frequency.exponentialRampToValueAtTime(f0 * 0.85, now + dur);
      subOsc.frequency.setValueAtTime(f0 * 0.5, now);
      formant.frequency.setValueAtTime(640, now);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    }

    osc.connect(formant);
    subOsc.connect(formant);
    formant.connect(gain);
    gain.connect(out.input);

    osc.start(now);
    subOsc.start(now);
    osc.stop(now + dur + 0.02);
    subOsc.stop(now + dur + 0.02);
  }

  public playSpatialGunshot(
    pos: { x: number; y: number; z: number },
    kind: 'rifle' | 'heavy' | 'sniper' = 'rifle'
  ) {
    const ctx = audioEngine.getContext();
    const noise = audioEngine.getNoiseBuffer();
    if (!ctx || !noise || ctx.state !== 'running') return;

    const out = audioEngine.createSpatialOutput(pos, {
      bus: 'sfx',
      maxDistance: kind === 'sniper' ? 110 : 82,
      refDistance: 5.5,
      rolloffFactor: 1.05,
    });
    if (!out) return;

    const now = ctx.currentTime;
    const distAttenFreq = Math.max(700, (kind === 'sniper' ? 5000 : 3800) - out.distance * 42);
    const dur = kind === 'sniper' ? 0.3 : kind === 'heavy' ? 0.24 : 0.16;

    const src = ctx.createBufferSource();
    src.buffer = noise;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(distAttenFreq, now);
    lp.frequency.exponentialRampToValueAtTime(160, now + dur);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(kind === 'sniper' ? 0.45 : 0.34, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(out.input);
    src.start(now);
    src.stop(now + dur + 0.02);

    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(kind === 'heavy' ? 135 : 185, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.1);
    og.gain.setValueAtTime(0.32, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(og);
    og.connect(out.input);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playSpatialSwing(pos: { x: number; y: number; z: number }, heavy = false) {
    const ctx = audioEngine.getContext();
    const noise = audioEngine.getNoiseBuffer();
    if (!ctx || !noise || ctx.state !== 'running') return;

    const out = audioEngine.createSpatialOutput(pos, {
      bus: 'sfx',
      maxDistance: 44,
      refDistance: 3.0,
    });
    if (!out) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(heavy ? 460 : 920, now);
    bp.frequency.exponentialRampToValueAtTime(heavy ? 170 : 320, now + (heavy ? 0.24 : 0.14));
    bp.Q.value = 1.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(heavy ? 0.28 : 0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.26 : 0.15));
    src.connect(bp);
    bp.connect(g);
    g.connect(out.input);
    src.start(now);
    src.stop(now + 0.28);
  }

  public playFootstepSurface(
    pos: { x: number; y: number; z: number },
    surface: FootstepSurface
  ) {
    const ctx = audioEngine.getContext();
    const noise = audioEngine.getNoiseBuffer();
    const sfxBus = audioEngine.getSfxBus();
    if (!ctx || !sfxBus || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    if (surface === 'water' && noise) {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1250 + Math.random() * 300, now);
      bp.frequency.exponentialRampToValueAtTime(420, now + 0.13);
      bp.Q.value = 1.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      src.connect(bp);
      bp.connect(g);
      g.connect(sfxBus);
      src.start(now);
      src.stop(now + 0.15);
      return;
    }

    if ((surface === 'grass' || surface === 'sand') && noise) {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(surface === 'sand' ? 1850 : 1350, now);
      bp.Q.value = 1.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.065, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      src.connect(bp);
      bp.connect(g);
      g.connect(sfxBus);
      src.start(now);
      src.stop(now + 0.09);
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = surface === 'metal' ? 'triangle' : 'sine';
    const base =
      surface === 'ice'
        ? 280
        : surface === 'metal'
          ? 240
          : surface === 'wood'
            ? 122
            : surface === 'grass' || surface === 'sand'
              ? 105
              : 165;
    osc.frequency.setValueAtTime(base + Math.random() * 24, now);
    osc.frequency.exponentialRampToValueAtTime(45, now + 0.055);
    gain.gain.setValueAtTime(surface === 'metal' ? 0.08 : 0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    gain.connect(sfxBus);
    osc.start(now);
    osc.stop(now + 0.075);

    // Keep unused spatial parameter compatible if needed for remote footsteps later
    void pos;
  }
}
