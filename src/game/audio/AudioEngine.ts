import type { SettingsData } from '../types';

export interface SpatialAudioOptions {
  maxDistance?: number;
  refDistance?: number;
  rolloffFactor?: number;
  bus?: 'sfx' | 'ambient';
  volume?: number;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicTimer: number | null = null;
  private step = 0;
  private currentTheme = 'menu';
  private combatIntensity = 0;
  private noiseBuffer: AudioBuffer | null = null;
  private customClips = new Map<string, AudioBuffer>();

  private masterVol = 0.75;
  private musicVol = 0.55;
  private sfxVol = 0.85;
  private pausedDuck = false;
  private listenerPos = { x: 0, y: 1.6, z: 0 };

  public applySettings(settings: SettingsData) {
    this.masterVol = settings.masterVolume;
    this.musicVol = settings.musicVolume;
    this.sfxVol = settings.sfxVolume;
    this.syncGainLevels();
  }

  public setPausedDuck(paused: boolean) {
    this.pausedDuck = paused;
    this.syncGainLevels();
  }

  private syncGainLevels() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const duckMult = this.pausedDuck ? 0.25 : 1.0;
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.masterVol, t, 0.05);
    }
    if (this.musicGain) {
      this.musicGain.gain.setTargetAtTime(this.musicVol * 0.42 * (this.pausedDuck ? 0.45 : 1.0), t, 0.08);
    }
    if (this.sfxGain) {
      this.sfxGain.gain.setTargetAtTime(this.sfxVol, t, 0.05);
    }
    if (this.ambientGain) {
      this.ambientGain.gain.setTargetAtTime(this.sfxVol * 0.55 * duckMult, t, 0.12);
    }
  }

  public unlock() {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 5;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.16;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVol;
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVol;
      this.sfxGain.connect(this.compressor);

      this.ambientGain = this.ctx.createGain();
      this.ambientGain.gain.value = this.sfxVol * 0.55;
      this.ambientGain.connect(this.compressor);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicVol * 0.42;
      this.musicGain.connect(this.masterGain);

      const length = Math.floor(this.ctx.sampleRate * 2.0);
      const buf = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public getContext(): AudioContext | null {
    return this.ctx;
  }

  public getNoiseBuffer(): AudioBuffer | null {
    return this.noiseBuffer;
  }

  public getSfxBus(): GainNode | null {
    return this.sfxGain;
  }

  public getAmbientBus(): GainNode | null {
    return this.ambientGain;
  }

  public isRunning(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  public updateListener(
    pos: { x: number; y: number; z: number },
    forward: { x: number; y: number; z: number },
    up: { x: number; y: number; z: number }
  ) {
    this.listenerPos.x = pos.x;
    this.listenerPos.y = pos.y;
    this.listenerPos.z = pos.z;
    if (!this.ctx || this.ctx.state !== 'running') return;
    const listener = this.ctx.listener;
    const t = this.ctx.currentTime;
    if (listener.positionX && listener.forwardX && listener.upX) {
      listener.positionX.setValueAtTime(pos.x, t);
      listener.positionY.setValueAtTime(pos.y, t);
      listener.positionZ.setValueAtTime(pos.z, t);
      listener.forwardX.setValueAtTime(forward.x, t);
      listener.forwardY.setValueAtTime(forward.y, t);
      listener.forwardZ.setValueAtTime(forward.z, t);
      listener.upX.setValueAtTime(up.x, t);
      listener.upY.setValueAtTime(up.y, t);
      listener.upZ.setValueAtTime(up.z, t);
    } else {
      const legacy = listener as AudioListener & {
        setPosition?: (x: number, y: number, z: number) => void;
        setOrientation?: (fx: number, fy: number, fz: number, ux: number, uy: number, uz: number) => void;
      };
      legacy.setPosition?.(pos.x, pos.y, pos.z);
      legacy.setOrientation?.(forward.x, forward.y, forward.z, up.x, up.y, up.z);
    }
  }

  public getDistanceToListener(pos: { x: number; y: number; z: number }): number {
    return Math.hypot(
      pos.x - this.listenerPos.x,
      pos.y - this.listenerPos.y,
      pos.z - this.listenerPos.z
    );
  }

  public createSpatialOutput(
    pos: { x: number; y: number; z: number },
    opts: SpatialAudioOptions = {}
  ): { input: GainNode; panner: PannerNode; distance: number } | null {
    if (!this.ctx || this.ctx.state !== 'running') return null;
    const busNode = opts.bus === 'ambient' ? this.ambientGain : this.sfxGain;
    if (!busNode) return null;

    const maxDistance = opts.maxDistance ?? 78;
    const distance = this.getDistanceToListener(pos);
    if (distance > maxDistance) return null;

    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = opts.refDistance ?? 3.2;
    panner.maxDistance = maxDistance;
    panner.rolloffFactor = opts.rolloffFactor ?? 1.15;

    const t = this.ctx.currentTime;
    if (panner.positionX) {
      panner.positionX.setValueAtTime(pos.x, t);
      panner.positionY.setValueAtTime(pos.y, t);
      panner.positionZ.setValueAtTime(pos.z, t);
    } else {
      (panner as PannerNode & { setPosition?: (x: number, y: number, z: number) => void }).setPosition?.(
        pos.x,
        pos.y,
        pos.z
      );
    }

    const input = this.ctx.createGain();
    input.gain.value = opts.volume ?? 1.0;
    input.connect(panner);
    panner.connect(busNode);
    return { input, panner, distance };
  }

  public async loadCustomManifestAudio(audioMap: Record<string, string>) {
    const entries = Object.entries(audioMap || {});
    if (entries.length === 0) return;
    this.unlock();
    if (!this.ctx) return;
    for (const [key, url] of entries) {
      if (!url || this.customClips.has(key)) continue;
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const arr = await res.arrayBuffer();
        const decoded = await this.ctx.decodeAudioData(arr);
        this.customClips.set(key, decoded);
      } catch {
        // Fallback to synthesized SFX automatically
      }
    }
  }

  private tryPlayCustom(key: string, vol = 0.75): boolean {
    const buf = this.customClips.get(key);
    if (!buf || !this.ctx || !this.sfxGain) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(g);
    g.connect(this.sfxGain);
    src.start(this.ctx.currentTime);
    return true;
  }

  public setMusicContext(theme: string, intensity: number) {
    this.currentTheme = theme;
    this.combatIntensity = intensity;
  }

  public startMusic() {
    this.unlock();
    if (this.musicTimer !== null) return;
    this.step = 0;
    const tick = () => {
      if (this.ctx && this.ctx.state === 'running' && this.musicGain && this.musicVol > 0.01) {
        this.playMusicStep();
      }
      const bpm =
        this.combatIntensity >= 3
          ? 148
          : this.combatIntensity === 2
            ? 132
            : this.combatIntensity === 1
              ? 118
              : 86;
      const intervalMs = (60 / bpm / 2) * 1000;
      this.musicTimer = window.setTimeout(tick, intervalMs);
    };
    this.musicTimer = window.setTimeout(tick, 100);
  }

  public stopMusic() {
    if (this.musicTimer !== null) {
      clearTimeout(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private playMusicStep() {
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const s = this.step % 16;
    this.step++;

    const baseFreq =
      this.currentTheme === 'throne' || this.currentTheme === 'citadel'
        ? 55
        : this.currentTheme === 'lava' || this.currentTheme === 'catacombs'
          ? 61.74
          : this.currentTheme === 'fortress' || this.currentTheme === 'sky'
            ? 65.41
            : 73.42;

    const minorIntervals = [0, 2, 3, 5, 7, 8, 10, 12];
    const phrygianIntervals = [0, 1, 3, 5, 7, 8, 10, 12];
    const scale =
      this.currentTheme === 'throne' || this.currentTheme === 'lava' || this.currentTheme === 'citadel'
        ? phrygianIntervals
        : minorIntervals;

    if (s % 4 === 0 || (this.combatIntensity >= 2 && s % 2 === 0 && s % 4 !== 2)) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.16);
      gain.gain.setValueAtTime(this.combatIntensity > 0 ? 0.3 : 0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain);
      gain.connect(this.musicGain);
      osc.start(now);
      osc.stop(now + 0.24);
    }

    if (this.combatIntensity >= 1 && (s === 4 || s === 12) && this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1600;
      filter.Q.value = 1.4;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicGain);
      src.start(now);
      src.stop(now + 0.15);
    }

    if (s % 2 === 0) {
      const degree = s < 8 ? 0 : s < 12 ? 3 : 4;
      const semi = scale[degree % scale.length];
      const freq = baseFreq * Math.pow(2, semi / 12);
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc.type = this.combatIntensity >= 2 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      filter.type = 'lowpass';
      filter.frequency.value = 260 + this.combatIntensity * 180;

      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicGain);
      osc.start(now);
      osc.stop(now + 0.26);
    }

    const motifSteps = [0, 3, 6, 8, 10, 14];
    const motifNotes = [7, 8, 5, 7, 3, 1];
    const idx = motifSteps.indexOf(s);
    if (idx !== -1 && (this.combatIntensity >= 1 || s === 0 || s === 8)) {
      const semi = scale[motifNotes[idx] % scale.length];
      const freq = baseFreq * 4 * Math.pow(2, semi / 12);
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(900 + this.combatIntensity * 600, now);
      filter.frequency.exponentialRampToValueAtTime(350, now + 0.35);

      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicGain);
      osc.start(now);
      osc.stop(now + 0.38);
    }
  }

  public playGunshot(kind: 'rifle' | 'heavy' | 'sniper' = 'rifle') {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    if (this.tryPlayCustom(`gunshot_${kind}`, 0.85) || this.tryPlayCustom('gunshot', 0.85)) return;
    const now = this.ctx.currentTime;

    // 1. Supersonic crack (high-impact filtered noise burst)
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const startFreq = kind === 'sniper' ? 5200 : kind === 'heavy' ? 3200 : 4400;
    const dur = kind === 'sniper' ? 0.34 : kind === 'heavy' ? 0.28 : 0.17;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(180, now + dur);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(kind === 'sniper' ? 0.55 : 0.42, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + dur + 0.02);

    // 2. Chamber punch (low-end transient)
    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(kind === 'heavy' ? 140 : 195, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.11);
    oGain.gain.setValueAtTime(0.45, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(oGain);
    oGain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.13);

    // 3. Subtle brass shell clink 120ms later
    const clink = this.ctx.createOscillator();
    const cGain = this.ctx.createGain();
    clink.type = 'sine';
    clink.frequency.setValueAtTime(3600 + Math.random() * 600, now + 0.12);
    cGain.gain.setValueAtTime(0.0001, now);
    cGain.gain.setValueAtTime(0.05, now + 0.12);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    clink.connect(cGain);
    cGain.connect(this.sfxGain);
    clink.start(now + 0.12);
    clink.stop(now + 0.2);
  }

  public playReload(isSniper = false, isDryReload = true) {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const totalDur = isSniper
      ? isDryReload ? 1.68 : 1.28
      : isDryReload ? 1.28 : 0.96;

    // 1. Mag release latch click
    const clickTime = now + (isDryReload ? 0.08 : 0.1) * totalDur;
    const clickOsc = this.ctx.createOscillator();
    const clickGain = this.ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(1180, clickTime);
    clickOsc.frequency.exponentialRampToValueAtTime(340, clickTime + 0.035);
    clickGain.gain.setValueAtTime(0.0001, now);
    clickGain.gain.setValueAtTime(0.14, clickTime);
    clickGain.gain.exponentialRampToValueAtTime(0.001, clickTime + 0.045);
    clickOsc.connect(clickGain);
    clickGain.connect(this.sfxGain);
    clickOsc.start(clickTime);
    clickOsc.stop(clickTime + 0.055);

    // 2. Empty mag slide-out friction
    if (this.noiseBuffer) {
      const slideTime = now + (isDryReload ? 0.18 : 0.22) * totalDur;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1600, slideTime);
      filter.frequency.exponentialRampToValueAtTime(750, slideTime + 0.12);
      filter.Q.value = 2.4;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.setValueAtTime(0.1, slideTime);
      g.gain.exponentialRampToValueAtTime(0.001, slideTime + 0.13);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.sfxGain);
      src.start(slideTime);
      src.stop(slideTime + 0.14);
    }

    // 3. Heavy fresh magwell seat slam
    const slamTime = now + (isDryReload ? 0.61 : 0.72) * totalDur;
    const slamOsc = this.ctx.createOscillator();
    const slamGain = this.ctx.createGain();
    slamOsc.type = 'sine';
    slamOsc.frequency.setValueAtTime(isSniper ? 165 : 210, slamTime);
    slamOsc.frequency.exponentialRampToValueAtTime(48, slamTime + 0.09);
    slamGain.gain.setValueAtTime(0.0001, now);
    slamGain.gain.setValueAtTime(0.32, slamTime);
    slamGain.gain.exponentialRampToValueAtTime(0.001, slamTime + 0.1);
    slamOsc.connect(slamGain);
    slamGain.connect(this.sfxGain);
    slamOsc.start(slamTime);
    slamOsc.stop(slamTime + 0.11);

    const latchOsc = this.ctx.createOscillator();
    const latchGain = this.ctx.createGain();
    latchOsc.type = 'square';
    latchOsc.frequency.setValueAtTime(640, slamTime);
    latchOsc.frequency.exponentialRampToValueAtTime(260, slamTime + 0.04);
    latchGain.gain.setValueAtTime(0.0001, now);
    latchGain.gain.setValueAtTime(0.09, slamTime);
    latchGain.gain.exponentialRampToValueAtTime(0.001, slamTime + 0.045);
    latchOsc.connect(latchGain);
    latchGain.connect(this.sfxGain);
    latchOsc.start(slamTime);
    latchOsc.stop(slamTime + 0.055);

    // 4. Charging handle pull + crisp metallic bolt release snap (only on 0-round dry reload!)
    if (isDryReload) {
      [0.74, 0.845].forEach((normT, idx) => {
        if (!this.ctx || !this.sfxGain) return;
        const bt = now + normT * totalDur;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = idx === 0 ? 'sawtooth' : 'square';
        osc.frequency.setValueAtTime(idx === 0 ? 540 : 1020, bt);
        osc.frequency.exponentialRampToValueAtTime(idx === 0 ? 310 : 420, bt + 0.055);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.setValueAtTime(idx === 0 ? 0.09 : 0.14, bt);
        g.gain.exponentialRampToValueAtTime(0.001, bt + 0.065);
        osc.connect(g);
        g.connect(this.sfxGain);
        osc.start(bt);
        osc.stop(bt + 0.075);
      });
    }
  }

  public playParry() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [980, 1480, 2120].forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 1.15, now + 0.18);
      gain.gain.setValueAtTime(0.2 / (idx + 1), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.3);
    });
  }

  public playSwing(heavy = false) {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(heavy ? 480 : 950, now);
    filter.frequency.exponentialRampToValueAtTime(heavy ? 180 : 340, now + (heavy ? 0.26 : 0.14));
    filter.Q.value = 1.8;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(heavy ? 0.32 : 0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.28 : 0.15));

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.3);
  }

  public playHit(heavy = false, blocked = false) {
    if (!this.ctx || !this.sfxGain) return;
    if (!blocked && this.tryPlayCustom(heavy ? 'hit_heavy' : 'hit', 0.8)) return;
    const now = this.ctx.currentTime;

    if (blocked) {
      [620, 930, 1420].forEach((f, i) => {
        if (!this.ctx || !this.sfxGain) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, now);
        osc.frequency.exponentialRampToValueAtTime(f * 0.85, now + 0.18);
        gain.gain.setValueAtTime(0.16 / (i + 1), now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.connect(gain);
        gain.connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 0.24);
      });
      return;
    }

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(heavy ? 190 : 145, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + (heavy ? 0.24 : 0.12));
    gain.gain.setValueAtTime(heavy ? 0.55 : 0.35, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.26 : 0.14));
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.27);

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = heavy ? 2400 : 1800;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(heavy ? 0.32 : 0.2, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      src.connect(filter);
      filter.connect(ng);
      ng.connect(this.sfxGain);
      src.start(now);
      src.stop(now + 0.12);
    }
  }

  public playDodge() {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(600, now);
    filter.frequency.exponentialRampToValueAtTime(1400, now + 0.15);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.2);
  }

  public playSpecial() {
    if (!this.ctx || !this.sfxGain) return;
    if (this.tryPlayCustom('special', 0.85)) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc2.type = 'sine';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(660, now + 0.25);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.55);
    osc2.frequency.setValueAtTime(90, now);
    osc2.frequency.exponentialRampToValueAtTime(45, now + 0.55);
    gain.gain.setValueAtTime(0.35, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    osc.connect(gain);
    osc2.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.62);
    osc2.stop(now + 0.62);
  }

  public playGrab() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(85, now + 0.18);
    gain.gain.setValueAtTime(0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playFootstep(surface: 'stone' | 'ice' | 'wood' = 'stone') {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const base = surface === 'ice' ? 280 : surface === 'wood' ? 120 : 165;
    osc.frequency.setValueAtTime(base + Math.random() * 25, now);
    osc.frequency.exponentialRampToValueAtTime(45, now + 0.05);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playJump() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.12);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playPickup() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.14, now + i * 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.05 + 0.18);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now + i * 0.05);
      osc.stop(now + i * 0.05 + 0.2);
    });
  }

  public playBossRoar() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.linearRampToValueAtTime(52, now + 0.85);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 1.0);
  }

  public playLightning() {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2800, now);
    filter.frequency.exponentialRampToValueAtTime(160, now + 0.5);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.38, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.56);
  }

  public playUIClick() {
    this.unlock();
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.06);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playVictory() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [293.66, 369.99, 440, 587.33].forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.18, now + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.65);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 0.7);
    });
  }

  public playDefeat() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [220, 196, 174.61, 146.83].forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 500;
      gain.gain.setValueAtTime(0.16, now + i * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.18 + 0.5);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now + i * 0.18);
      osc.stop(now + i * 0.18 + 0.55);
    });
  }
}

export const audioEngine = new AudioEngine();
