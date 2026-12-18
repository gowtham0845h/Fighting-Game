import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { AssetLoader } from '../graphics/AssetLoader';
import { TacticalPostFXShader } from '../graphics/TacticalPostFX';

import type {
  ArmorSkinId,
  DamageType,
  DifficultyMode,
  EnemyType,
  FloatingDamageUI,
  GameMode,
  HeroCostumeId,
  HeroId,
  HUDState,
  KillFeedEntry,
  MapCompleteStats,
  MapDef,
  RoomState,
  SettingsData,
  WeaponSlotId,
} from '../types';
import { getHeroDef } from '../heroes';
import type { WorkerSpatialRequest, WorkerSpatialResult } from '../workers/aiSpatialWorker';
import { createTexturePack, type ProceduralTexturePack } from '../graphics/Textures';
import { ParticleSystem } from '../graphics/Particles';
import { BloodDecalSystem, type BloodSurfaceContext } from '../graphics/BloodDecalSystem';
import {
  createArticulatedFighter,
  createFirstPersonViewModel,
  setFirstPersonWeapon,
  type ArticulatedFighter,
  type FirstPersonRig,
} from '../graphics/CharacterMesh';
import {
  MocapIKController,
  updateFirstPersonRigIK,
} from '../animation/AnimationPipeline';
import { buildMapEnvironment, type BuiltMap } from '../maps/MapBuilder';
import {
  buildOpenWorldIsland,
  getOpenWorldTerrainHeight,
  OPEN_WORLD_POIS,
  type OpenWorldData,
} from '../maps/OpenWorldBuilder';
import { getMapDef } from '../maps/MapDefinitions';
import { PlayerEntity } from '../entities/Player';
import { EnemyEntity, type EnemyProjectile } from '../entities/Enemy';
import { audioEngine } from '../audio/AudioEngine';
import {
  DynamicAudioManager,
  type FootstepSurface,
  type ImpactSurface,
  type WeaponImpactKind,
} from '../audio/DynamicAudioManager';
import { recordMapCompletion } from '../storage';
import { networkManager, type HostWorldSync } from '../network/NetworkManager';

const _vec3 = new THREE.Vector3();
const _vec3B = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export interface EngineCallbacks {
  onHudUpdate: (hud: HUDState) => void;
  onFloatingDamage: (dmg: FloatingDamageUI) => void;
  onMapComplete: (stats: MapCompleteStats) => void;
  onPauseToggle: () => void;
  onDebugMenuToggle: () => void;
}

export class GameEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private settings: SettingsData;

  private isSoftwareGl = detectSoftwareGl();
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private tacticalFxPass: ShaderPass | null = null;
  private smaaPass: SMAAPass | null = null;
  private bokehPass: BokehPass | null = null;
  private gtaoPass: GTAOPass | null = null;
  private assetLoader = new AssetLoader();

  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;
  private muzzleLight!: THREE.PointLight;
  private texPack!: ProceduralTexturePack;
  private particles!: ParticleSystem;
  private bloodDecals!: BloodDecalSystem;
  private audioManager = new DynamicAudioManager();

  // Menu Showcase
  private menuGroup: THREE.Group | null = null;
  private menuFighter: ArticulatedFighter | null = null;
  private menuTime = 0;

  // Active Match State
  private inMatch = false;
  private paused = false;
  private gameMode: GameMode = 'coop';
  private difficultyMode: DifficultyMode = 'normal';
  private currentMapDef: MapDef = getMapDef(1);
  private builtMap: BuiltMap | null = null;
  private openWorld: OpenWorldData | null = null;
  private playerParachuteMesh: THREE.Group | null = null;

  private localPlayer: PlayerEntity | null = null;
  private remotePlayers = new Map<string, PlayerEntity>();
  private enemies: EnemyEntity[] = [];
  private projectiles: EnemyProjectile[] = [];
  private shellCasings: Array<{
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
    rx: number;
    rz: number;
    life: number;
  }> = [];
  private nextProjectileId = 1;
  private nextDamageId = 1;

  // Camera & Viewmodel
  private cameraMode: 'tps' | 'fps' = 'tps';
  private shoulderSide: 1 | -1 = 1;
  private cameraDistSmooth = 3.55;
  private shoulderOffsetSmooth = 0.65;
  private adsBlend = 0;
  private gamepadAds = false;
  private fpRig: FirstPersonRig | null = null;
  private hitMarkerTimer = 0;
  private currentFov = 62;
  private altFreeLook = false;
  private showFullMap = false;
  private menuShowcaseYaw = -0.35;
  private menuDragging = false;
  private menuDragPrevX = 0;
  private menuIk = new MocapIKController();
  private groundSamplerFn = (x: number, z: number): number => {
    if (this.openWorld) {
      return Math.max(
        -0.25,
        this.openWorld.getSurfaceHeightAt(x, z, (this.localPlayer?.pos.y ?? 0) + 0.6)
      );
    }
    return 0;
  };

  // Battle Royale Zone & Airdrop State
  private zonePhase = 1;
  private zoneTimer = 38;
  private zoneCenter = new THREE.Vector2(0, 0);
  private zoneRadius = 156;
  private nextZoneCenter = new THREE.Vector2(0, 0);
  private nextZoneRadius = 104;
  private airdropSpawnTimer = 26;

  // Wave & Progression
  private waveIndex = 0;
  private waveBreakTimer = 0;
  private checkpointWave = 0;
  private elapsedTime = 0;
  private score = 0;
  private maxCombo = 0;
  private comboCount = 0;
  private comboTimer = 0;
  private damageTaken = 0;
  private matchEnded = false;

  // Cutscenes & Juice
  private cutsceneMode: 'none' | 'intro' | 'victory' = 'none';
  private cutsceneTimer = 0;
  private timeScale = 1.0;
  private slowMoTimer = 0;
  private hitStopTimer = 0;
  private shakeIntensity = 0;
  private shakeTime = 0;
  private cameraZoomImpulse = 0;
  private chromaticImpulse = 0;
  private motionBlurImpulse = 0;
  private camYaw = 0;
  private camPitch = 0.14;
  private lockedEnemyId: number | null = null;
  private activePrompt: string | null = null;
  private promptTimer = 0;
  private emoteBanner: string | null = null;
  private emoteTimer = 0;

  // Stage A Auto-Quality FPS monitor & Stage C Control Buffers
  private fpsAccum = 0;
  private fpsFrames = 0;
  private qualityCheckCooldown = 3.0;
  private bufferedAction: { kind: 'light1' | 'heavy' | 'dodge' | 'special' | 'grab'; expiresAt: number } | null = null;
  private toggleBlockActive = false;
  private prevGamepadRightFlick = 0;

  // Battle Royale Autonomous AI-vs-AI & Kill Feed
  private freeForAllBots = false;
  private killFeed: KillFeedEntry[] = [];
  private nextKillFeedId = 1;

  // Stage B Hero Entities, Synergy & Timed Ultimates
  private playerElement: DamageType = 'physical';
  private heroEffects: Array<{
    kind: 'shield' | 'hammer' | 'missile' | 'beam' | 'lightning_queue' | 'arrow_rain';
    mesh?: THREE.Object3D;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    life: number;
    timer: number;
    tickAccum: number;
    bouncesLeft: number;
    returning: boolean;
    hitEnemyIds: Set<number>;
    heroId: HeroId;
    damage: number;
    damageType?: DamageType;
  }> = [];
  private enemySynergyMarks = new Map<number, { sourceHero: HeroId; tagName: string; expiresAt: number }>();
  private synergyBanner: string | null = null;
  private synergyBannerTimer = 0;
  private shadowStrikeTargets: number[] = [];
  private shadowStrikeTimer = 0;

  // Stage E Performance Overlay, Dynamic Resolution Scaling, Web Worker AI & Shadow Culling
  private perfOverlayVisible = false;
  private currentFps = 60;
  private currentFrameMs = 16.6;
  private baseDpr = 1;
  private resolutionScale = 1.0;
  private drsFpsAccum = 0;
  private drsFrames = 0;
  private drsCooldown = 2.0;
  private hudFpsAccum = 0;
  private hudFpsFrames = 0;
  private lodCounts: [number, number, number] = [0, 0, 0];
  private spatialWorker: Worker | null = null;
  private workerReqId = 0;
  private workerFrameCounter = 0;
  private workerFlankOffsets = new Map<number, number>();

  // Dynamic hazard timers
  private rockSpawnTimer = 4.0;
  private lightningSpawnTimer = 4.5;
  private waveSweepTimer = 7.0;
  private hudEmitAccum = 0;
  private netSyncAccum = 0;
  private worldSyncAccum = 0;

  // Input state
  private keys = new Set<string>();
  private mouseDownLeft = false;
  private mouseDownRight = false;
  private prevMouseX: number | null = null;
  private prevMouseY: number | null = null;
  private pointerLocked = false;
  private prevGamepadButtons: boolean[] = [];

  // Loop management
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;

  constructor(container: HTMLElement, settings: SettingsData, callbacks: EngineCallbacks) {
    this.container = container;
    this.settings = settings;
    this.callbacks = callbacks;

    this.initRendererAndScene();
    this.initMenuShowcase();
    this.initSpatialWorker();
    this.bindEvents();
    this.wireNetworkCallbacks();
    this.startLoop();
  }

  private initSpatialWorker() {
    try {
      this.spatialWorker = new Worker(
        new URL('../workers/aiSpatialWorker.ts', import.meta.url),
        { type: 'module' }
      );
      this.spatialWorker.onmessage = (ev: MessageEvent<WorkerSpatialResult>) => {
        const res = ev.data;
        if (res?.lodCounts) this.lodCounts = res.lodCounts;
        if (res?.decisions) {
          for (const [idStr, dec] of Object.entries(res.decisions)) {
            this.workerFlankOffsets.set(Number(idStr), dec.flankAngleOffset);
          }
        }
      };
    } catch {
      this.spatialWorker = null;
    }
  }

  private initRendererAndScene() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.settings.quality !== 'low',
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && this.settings.quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);
    this.assetLoader.initKtx2(this.renderer);
    this.assetLoader.loadManifest().then((m) => audioEngine.loadCustomManifestAudio(m.audio));

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x110c0a);
    this.scene.fog = new THREE.FogExp2(0x110c0a, 0.024);

    // Theme-calibrated Image-Based Lighting (PMREM)
    this.scene.environment = this.assetLoader.getThemeEnvironment(
      this.renderer,
      'menu_throne',
      0x291812,
      0xf97316,
      0x140e0c
    );

    this.camera = new THREE.PerspectiveCamera(60, w / h, 0.08, 220);
    this.camera.position.set(0, 3.2, 7.5);
    this.scene.add(this.camera);

    // 3-Point Lighting Rig + Muzzle Flash Dynamic Light
    this.hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x292524, 0.72);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffedd5, 2.0);
    this.sunLight.position.set(16, 28, 14);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 90;
    const d = 26;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0xf97316, 0.9);
    this.rimLight.position.set(-14, 10, -16);
    this.scene.add(this.rimLight);

    this.muzzleLight = new THREE.PointLight(0xffb703, 0, 9, 2);
    this.scene.add(this.muzzleLight);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.texPack = createTexturePack(maxAniso);
    this.particles = new ParticleSystem(this.scene, this.texPack.decalAtlasMap);
    this.bloodDecals = new BloodDecalSystem(this.scene, this.texPack.bloodSplatterAtlasMap);

    this.applyQualityPreset();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  public applySettings(settings: SettingsData) {
    const qualityChanged = this.settings.quality !== settings.quality;
    const heroChanged =
      this.settings.selectedSkin !== settings.selectedSkin ||
      this.settings.selectedHero !== settings.selectedHero ||
      (this.settings.heroCostumes[this.settings.selectedHero] || 'standard') !==
        (settings.heroCostumes[settings.selectedHero] || 'standard');
    this.settings = settings;
    audioEngine.applySettings(settings);
    if (qualityChanged) {
      this.applyQualityPreset();
    }
    if (heroChanged && !this.inMatch) {
      this.rebuildMenuShowcaseFighter();
    }
  }

  public togglePerfOverlay() {
    this.perfOverlayVisible = !this.perfOverlayVisible;
  }

  public toggleFreeForAllBots(): boolean {
    this.freeForAllBots = !this.freeForAllBots;
    this.enemies.forEach((e) => {
      e.aggroTargetId = null;
      e.aggroTimer = 0;
    });
    this.showPrompt(
      this.freeForAllBots
        ? 'AI Free-For-All ENABLED: Bots now fight each other!'
        : 'AI Free-For-All DISABLED: Bots focus players.',
      2.6
    );
    return this.freeForAllBots;
  }

  private pushKillFeed(killer: string, victim: string, weapon: string, killerIsPlayer = false) {
    this.killFeed.unshift({
      id: this.nextKillFeedId++,
      killer,
      victim,
      weapon,
      killerIsPlayer,
      ts: performance.now(),
    });
    if (this.killFeed.length > 5) {
      this.killFeed.length = 5;
    }
  }

  public debugSwitchHero(heroId: HeroId) {
    if (!this.localPlayer) return;
    const costume = this.settings.heroCostumes[heroId] || 'standard';
    const oldRoot = this.localPlayer.applyHero(heroId, costume, this.texPack);
    this.scene.remove(oldRoot);
    this.localPlayer.visual.root.visible = this.cameraMode === 'tps';
    this.scene.add(this.localPlayer.visual.root);
    this.attachOptionalPlayerAssets(this.localPlayer, heroId);
    this.showPrompt(`Switched Hero: ${getHeroDef(heroId).name}`, 2.5);
  }

  public debugFillUltimate() {
    if (!this.localPlayer) return;
    this.localPlayer.energy = this.localPlayer.maxEnergy;
    this.localPlayer.specialCooldown = 0;
    audioEngine.playPickup();
    this.showPrompt('Ultimate & Special Charged!', 2.0);
  }

  private applyQualityPreset() {
    const q = this.settings.quality;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    const dpr = this.isSoftwareGl
      ? 1
      : q === 'ultra'
        ? Math.min(window.devicePixelRatio, 2)
        : q === 'high'
          ? Math.min(window.devicePixelRatio, 1.75)
          : q === 'medium'
            ? Math.min(window.devicePixelRatio, 1.35)
            : 0.9;
    this.baseDpr = dpr;
    this.resolutionScale = 1.0;
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && q !== 'low';
    this.renderer.toneMappingExposure = q === 'ultra' || q === 'high' ? 1.18 : 1.12;
    this.scene.environmentIntensity = q === 'ultra' ? 1.32 : q === 'high' ? 1.2 : 1.0;

    const shadowRes = q === 'ultra' ? 4096 : q === 'high' ? 2048 : 1024;
    if (this.sunLight.shadow.mapSize.width !== shadowRes) {
      this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }

    if (this.gtaoPass) {
      this.gtaoPass.dispose();
      this.gtaoPass = null;
    }

    if (this.isSoftwareGl || q === 'low') {
      this.composer = null;
      this.bloomPass = null;
      this.tacticalFxPass = null;
      this.smaaPass = null;
      this.bokehPass = null;
      return;
    }

    const composer = new EffectComposer(this.renderer);
    composer.setSize(w, h);
    composer.addPass(new RenderPass(this.scene, this.camera));

    if (q === 'ultra') {
      const gtao = new GTAOPass(this.scene, this.camera, w, h);
      gtao.output = GTAOPass.OUTPUT.Default;
      gtao.blendIntensity = 0.56;
      composer.addPass(gtao);
      this.gtaoPass = gtao;
    }

    const bloom = new UnrealBloomPass(
      new THREE.Vector2(Math.floor(w / 2), Math.floor(h / 2)),
      q === 'ultra' ? 0.48 : q === 'high' ? 0.40 : 0.24,
      0.46,
      0.84
    );
    composer.addPass(bloom);
    this.bloomPass = bloom;

    const fxPass = new ShaderPass(TacticalPostFXShader);
    fxPass.uniforms['uVignetteDarkness'].value = q === 'ultra' || q === 'high' ? 0.52 : 0.42;
    fxPass.uniforms['uFilmGrain'].value = q === 'ultra' ? 0.02 : 0.016;
    composer.addPass(fxPass);
    this.tacticalFxPass = fxPass;

    if (q === 'high' || q === 'ultra') {
      const smaa = new SMAAPass();
      smaa.setSize(w * dpr, h * dpr);
      composer.addPass(smaa);
      this.smaaPass = smaa;

      const bokeh = new BokehPass(this.scene, this.camera, {
        focus: 8.5,
        aperture: 0.00018,
        maxblur: 0.007,
      });
      bokeh.enabled = false; // enabled only during cutscenes
      composer.addPass(bokeh);
      this.bokehPass = bokeh;
    } else {
      this.smaaPass = null;
      this.bokehPass = null;
    }

    this.composer = composer;
    this.applyEffectivePixelRatio();
  }

  private applyEffectivePixelRatio() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const effectiveDpr = this.isSoftwareGl
      ? 1
      : Math.max(0.55, Math.min(2.0, this.baseDpr * this.resolutionScale));
    this.renderer.setPixelRatio(effectiveDpr);
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(effectiveDpr);
      this.composer.setSize(w, h);
    }
    if (this.smaaPass) {
      this.smaaPass.setSize(w * effectiveDpr, h * effectiveDpr);
    }
  }

  private initMenuShowcase() {
    this.clearMenuShowcase();
    this.menuGroup = new THREE.Group();
    const plinthGeo = new THREE.CylinderGeometry(2.6, 3.1, 0.5, 24);
    const plinthMat = new THREE.MeshStandardMaterial({
      map: this.texPack.darkStoneMap,
      normalMap: this.texPack.stoneNormal,
      roughness: 0.55,
      metalness: 0.3,
    });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = -0.25;
    plinth.receiveShadow = true;
    this.menuGroup.add(plinth);

    const floorGeo = new THREE.PlaneGeometry(80, 80);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      map: this.texPack.darkStoneMap,
      roughness: 0.85,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -0.5;
    floor.receiveShadow = true;
    this.menuGroup.add(floor);

    this.scene.add(this.menuGroup);
    this.rebuildMenuShowcaseFighter();
  }

  private rebuildMenuShowcaseFighter() {
    if (!this.menuGroup) return;
    if (this.menuFighter) {
      this.menuGroup.remove(this.menuFighter.root);
    }
    const heroId = this.settings.selectedHero || 'bulwark';
    const costumeVariant = this.settings.heroCostumes[heroId] || 'standard';
    this.menuFighter = createArticulatedFighter({
      isPlayer: true,
      skinId: this.settings.selectedSkin,
      heroId,
      costumeVariant,
      textures: this.texPack,
    });
    this.menuFighter.root.position.set(0.75, 0, 0);
    this.menuFighter.root.rotation.y = -0.35;
    this.menuGroup.add(this.menuFighter.root);
  }

  private clearMenuShowcase() {
    if (this.menuGroup) {
      this.scene.remove(this.menuGroup);
      this.menuGroup = null;
      this.menuFighter = null;
    }
  }

  public returnToMenu() {
    this.cleanupMatch();
    this.inMatch = false;
    this.paused = false;
    this.toggleBlockActive = false;
    this.bufferedAction = null;
    this.scene.background = new THREE.Color(0x110c0a);
    this.scene.fog = new THREE.FogExp2(0x110c0a, 0.024);
    this.scene.environment = this.assetLoader.getThemeEnvironment(
      this.renderer,
      'menu_throne',
      0x291812,
      0xf97316,
      0x140e0c
    );
    this.sunLight.color.setHex(0xffedd5);
    this.sunLight.intensity = 2.0;
    this.hemiLight.color.setHex(0x93c5fd);
    this.hemiLight.groundColor.setHex(0x292524);
    if (this.bokehPass) this.bokehPass.enabled = false;
    this.initMenuShowcase();
    this.audioManager.setEnvironment('menu');
    this.audioManager.setPaused(false);
    audioEngine.setMusicContext('menu', 0);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  public startMatch(params: {
    mapId: number;
    mode: GameMode;
    difficultyMode: DifficultyMode;
    room?: RoomState | null;
  }) {
    this.cleanupMatch();
    this.clearMenuShowcase();

    this.inMatch = true;
    this.paused = false;
    this.matchEnded = false;
    this.gameMode = params.mode;
    this.difficultyMode = params.difficultyMode;
    this.currentMapDef = getMapDef(params.mapId);

    this.waveIndex = 0;
    this.checkpointWave = 0;
    this.waveBreakTimer = 0;
    this.elapsedTime = 0;
    this.score = 0;
    this.maxCombo = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.damageTaken = 0;
    this.lockedEnemyId = null;
    this.timeScale = 1.0;
    this.slowMoTimer = 0;
    this.hitStopTimer = 0;
    this.shakeIntensity = 0;
    this.shakeTime = 0;
    this.chromaticImpulse = 0;
    this.motionBlurImpulse = 0;
    this.bufferedAction = null;
    this.toggleBlockActive = false;
    this.playerElement = 'physical';
    this.camYaw = 0;
    this.camPitch = 0.14;
    this.hitMarkerTimer = 0;
    this.currentFov = this.settings.fov || 62;
    this.camera.fov = this.currentFov;
    this.cameraDistSmooth = 3.55;
    this.shoulderOffsetSmooth = 0.65 * this.shoulderSide;
    this.adsBlend = 0;
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
    this.gamepadAds = false;
    this.showFullMap = false;
    this.altFreeLook = false;
    this.prevMouseX = null;
    this.prevMouseY = null;
    this.freeForAllBots = params.mode === 'open_world';
    this.killFeed = [];

    const revives = this.currentMapDef.coOpRevives === -1 ? 99 : this.currentMapDef.coOpRevives;
    const myRoomPlayer = params.room?.players.find((p) => p.id === networkManager.myId);
    const localIdx = params.room ? Math.max(0, params.room.players.findIndex((p) => p.id === networkManager.myId)) : 0;
    const chosenSkin = myRoomPlayer?.skinId || this.settings.selectedSkin;
    const chosenHero: HeroId = myRoomPlayer?.heroId || this.settings.selectedHero || 'bulwark';
    const chosenCostume: HeroCostumeId =
      myRoomPlayer?.costumeVariant || this.settings.heroCostumes[chosenHero] || 'standard';

    this.localPlayer = new PlayerEntity({
      id: networkManager.myId || 'local',
      name: this.settings.playerName || 'Vanguard',
      isLocal: true,
      skinId: chosenSkin,
      heroId: chosenHero,
      costumeVariant: chosenCostume,
      textures: this.texPack,
      revivesLeft: revives,
    });

    // Stage D: non-blocking optional external GLB / Mixamo Animation / HDR asset overrides from /assets/manifest.json
    this.attachOptionalPlayerAssets(this.localPlayer, chosenHero);

    const hdrKey = params.mode === 'open_world' ? 'open_world' : this.currentMapDef.theme;
    this.assetLoader.tryLoadMapHdr(this.renderer, hdrKey).then((hdrTex) => {
      if (hdrTex && this.inMatch) {
        this.scene.environment = hdrTex;
      }
    });
    this.assetLoader.tryLoadEnvironmentModel(hdrKey).then((envGltf) => {
      if (envGltf && this.inMatch) {
        this.builtMap?.root.add(envGltf.scene);
        this.openWorld?.root.add(envGltf.scene);
      }
    });

    if (params.mode === 'open_world') {
      // Battle Royale Open-World Island ("Iron Bermuda")
      this.camera.far = 650;
      this.camera.updateProjectionMatrix();

      this.sunLight.color.setHex(0xfff4d6);
      this.sunLight.intensity = 2.45;
      this.sunLight.shadow.camera.far = 140;
      this.sunLight.shadow.camera.left = -42;
      this.sunLight.shadow.camera.right = 42;
      this.sunLight.shadow.camera.top = 42;
      this.sunLight.shadow.camera.bottom = -42;
      this.sunLight.shadow.camera.updateProjectionMatrix();

      this.hemiLight.color.setHex(0x93c5fd);
      this.hemiLight.groundColor.setHex(0x3f4d34);
      this.hemiLight.intensity = 0.96;
      this.scene.environment = this.assetLoader.getThemeEnvironment(
        this.renderer,
        'open_world_island',
        0x7dd3fc,
        0xfff4d6,
        0x3f4d34
      );

      this.openWorld = buildOpenWorldIsland(this.scene, this.texPack);
      this.bloodDecals.attachTo(this.scene);
      this.zonePhase = 1;
      this.zoneTimer = 38;
      this.zoneCenter.set(0, 0);
      this.zoneRadius = 156;
      this.nextZoneCenter.set(-8, 4);
      this.nextZoneRadius = 104;
      this.airdropSpawnTimer = 24;

      // Skydiving Parachute Drop over the island!
      this.localPlayer.pos.set(-14, 62, 18);
      this.localPlayer.rotY = Math.PI;
      this.localPlayer.grounded = false;
      this.localPlayer.isParachuting = true;
      this.camYaw = 0;

      const chute = new THREE.Group();
      const canopy = new THREE.Mesh(
        new THREE.SphereGeometry(2.1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
        new THREE.MeshStandardMaterial({ color: 0xf97316, side: THREE.DoubleSide, roughness: 0.65 })
      );
      canopy.position.y = 3.2;
      chute.add(canopy);
      this.localPlayer.visual.root.add(chute);
      this.playerParachuteMesh = chute;

      this.localPlayer.visual.root.visible = this.cameraMode === 'tps';
      this.scene.add(this.localPlayer.visual.root);

      this.fpRig = createFirstPersonViewModel(chosenSkin, this.texPack);
      this.fpRig.root.visible = this.cameraMode === 'fps';
      this.camera.add(this.fpRig.root);

      // Spawn 24 AI Combatants across the 4 POIs & Wilderness
      this.spawnOpenWorldCombatants();
      audioEngine.startMusic();
      audioEngine.setMusicContext('courtyard', 1);
      this.audioManager.setPaused(false);
      this.audioManager.setEnvironment('open_world');
      this.cutsceneMode = 'none';
      if (this.bokehPass) this.bokehPass.enabled = false;
      this.showPrompt('DROP IN! Steer with WASD — Click canvas to lock mouse & aim', 5.5);
      return;
    }

    // Standard Arena / Campaign / Versus / Training Mode
    this.camera.far = 240;
    this.camera.updateProjectionMatrix();
    this.sunLight.shadow.camera.far = 90;
    this.sunLight.shadow.camera.left = -26;
    this.sunLight.shadow.camera.right = 26;
    this.sunLight.shadow.camera.top = 26;
    this.sunLight.shadow.camera.bottom = -26;
    this.sunLight.shadow.camera.updateProjectionMatrix();

    this.sunLight.color.setHex(this.currentMapDef.sunColor);
    this.sunLight.intensity = this.currentMapDef.sunIntensity;
    this.hemiLight.color.setHex(this.currentMapDef.hemiSky);
    this.hemiLight.groundColor.setHex(this.currentMapDef.hemiGround);
    this.hemiLight.intensity = this.currentMapDef.hemiIntensity;
    this.scene.environment = this.assetLoader.getThemeEnvironment(
      this.renderer,
      this.currentMapDef.theme,
      this.currentMapDef.skyColor,
      this.currentMapDef.sunColor,
      this.currentMapDef.hemiGround
    );

    const enableReflections =
      !this.isSoftwareGl && (this.settings.quality === 'high' || this.settings.quality === 'ultra');
    this.builtMap = buildMapEnvironment(this.scene, this.currentMapDef, this.texPack, enableReflections);
    this.bloodDecals.attachTo(this.builtMap.deckGroup);
    if (this.builtMap.destructibles.length > 0) {
      this.assetLoader.tryLoadPropModel('crate').then((crateGltf) => {
        if (!crateGltf || !this.inMatch || !this.builtMap) return;
        for (const d of this.builtMap.destructibles) {
          if (d.destroyed) continue;
          const clone = crateGltf.scene.clone();
          clone.position.copy(d.mesh.position);
          d.mesh.visible = false;
          this.builtMap.root.add(clone);
          d.mesh = clone;
        }
      });
    }

    const spawnAngle = (localIdx / Math.max(1, params.room?.players.length || 1)) * Math.PI * 2;
    const spawnDist = params.mode === 'versus' ? 10 : 7;
    this.localPlayer.pos.set(Math.sin(spawnAngle) * spawnDist, 0, Math.cos(spawnAngle) * spawnDist);
    this.localPlayer.rotY = Math.atan2(-this.localPlayer.pos.x, -this.localPlayer.pos.z);
    this.camYaw = this.localPlayer.rotY + Math.PI;
    this.localPlayer.visual.root.visible = this.cameraMode === 'tps';
    this.scene.add(this.localPlayer.visual.root);

    // Attach 1st-person hands + rifle rig to camera
    this.fpRig = createFirstPersonViewModel(chosenSkin, this.texPack);
    this.fpRig.root.visible = this.cameraMode === 'fps';
    this.camera.add(this.fpRig.root);

    // Spawn remote players if in multiplayer room
    if (params.room) {
      params.room.players.forEach((rp, idx) => {
        if (rp.id === networkManager.myId) return;
        const p = new PlayerEntity({
          id: rp.id,
          name: rp.name,
          isLocal: false,
          skinId: rp.skinId,
          heroId: rp.heroId || 'bulwark',
          costumeVariant: rp.costumeVariant || 'standard',
          textures: this.texPack,
          revivesLeft: revives,
        });
        const a = (idx / params.room!.players.length) * Math.PI * 2;
        p.pos.set(Math.sin(a) * spawnDist, 0, Math.cos(a) * spawnDist);
        p.targetPos.copy(p.pos);
        this.scene.add(p.visual.root);
        this.attachOptionalPlayerAssets(p, p.heroId);
        this.remotePlayers.set(rp.id, p);
      });
    }

    // Spawn Training Dummy on Map 1 or Training Mode
    if (this.currentMapDef.hasTrainingDummy || params.mode === 'training') {
      const dummy = new EnemyEntity({
        type: 'dummy',
        difficultyLevel: 1,
        difficultyMode: this.difficultyMode,
        x: -6.5,
        z: -5.5,
        textures: this.texPack,
        idOverride: 99000,
      });
      this.scene.add(dummy.visual.root);
      this.enemies.push(dummy);
    }

    // Music & Dynamic Environment Audio
    audioEngine.startMusic();
    audioEngine.setMusicContext(this.currentMapDef.theme, 1);
    this.audioManager.setPaused(false);
    this.audioManager.setEnvironment(this.currentMapDef.theme);

    // Spawn first wave (only host or solo spawns enemies!)
    if (params.mode !== 'versus' && networkManager.isHost()) {
      this.spawnWave(0);
    }

    if (params.mapId === 10) {
      this.cutsceneMode = 'intro';
      this.cutsceneTimer = 4.2;
      if (this.bokehPass) this.bokehPass.enabled = true;
      audioEngine.playBossRoar();
    } else {
      this.cutsceneMode = 'none';
      if (this.bokehPass) this.bokehPass.enabled = false;
    }

    if (this.currentMapDef.tutorialHints && this.currentMapDef.tutorialHints.length > 0) {
      this.showPrompt(this.currentMapDef.tutorialHints[0], 5.5);
    } else if (params.mode === 'versus') {
      this.showPrompt('VERSUS DUEL: Defeat rival fighters!', 4.0);
    }
  }

  private spawnOpenWorldCombatants() {
    const names = [
      'Ghost-07', 'Viper-12', 'Reaper-X', 'Nomad-99', 'Kobra-44', 'Titan-02',
      'Apex-19', 'Frost-88', 'Ranger-5', 'Shadow-31', 'Hawk-14', 'Blitz-21',
      'Siren-66', 'Jager-09', 'Delta-77', 'Cobalt-11', 'Wraith-3', 'Specter-8',
      'Maverick-4', 'Talon-55', 'Phoenix-6', 'Valkyrie-2', 'Onyx-41', 'Zero-10',
      'Kestrel-9', 'Raptor-17', 'Bastion-5', 'Cipher-88',
    ];
    const types: EnemyType[] = ['grunt', 'brawler', 'archer', 'grunt', 'heavy_brute', 'assassin'];
    for (let i = 0; i < 28; i++) {
      let sx = 0;
      let sz = 0;
      if (i < 20) {
        const poi = OPEN_WORLD_POIS[i % OPEN_WORLD_POIS.length];
        const a = (i * 1.9) % (Math.PI * 2);
        const r = 7 + (i % 4) * 5.2;
        sx = poi.x + Math.cos(a) * r;
        sz = poi.z + Math.sin(a) * r;
      } else {
        const a = i * 2.4;
        const r = 24 + (i - 19) * 11;
        sx = Math.cos(a) * r;
        sz = Math.sin(a) * r;
      }
      const sy = getOpenWorldTerrainHeight(sx, sz);
      const e = new EnemyEntity({
        type: types[i % types.length],
        difficultyLevel: this.difficultyMode === 'nightmare' ? 6 : this.difficultyMode === 'hard' ? 4 : 2,
        difficultyMode: this.difficultyMode,
        customName: names[i],
        x: sx,
        y: sy,
        z: sz,
        textures: this.texPack,
      });
      this.scene.add(e.visual.root);
      this.attachOptionalEnemyModel(e);
      this.enemies.push(e);
    }
  }

  private attachOptionalPlayerAssets(player: PlayerEntity, heroId: HeroId) {
    this.assetLoader.tryLoadHeroModel(heroId).then(async (gltf) => {
      if (!gltf || !this.inMatch || player.heroId !== heroId) return;
      gltf.scene.scale.setScalar(1.0);
      player.visual.hips.visible = false;
      player.visual.root.add(gltf.scene);
      if (gltf.animations.length > 0) {
        const { mixer, actions } = this.assetLoader.createMixerWithRetarget(gltf.scene, gltf.animations);
        player.attachExternalMixer(mixer, actions);
      }
    });
    const clipKeys = ['idle', 'walk', 'run', 'light1', 'heavy', 'dodge', 'special'] as const;
    Promise.all(clipKeys.map(async (k) => [k, await this.assetLoader.tryLoadAnimationClip(k)] as const)).then(
      (entries) => {
        if (!this.inMatch || player.heroId !== heroId) return;
        const loadedClips: THREE.AnimationClip[] = [];
        for (const [k, clip] of entries) {
          if (clip) {
            const renamed = clip.clone();
            renamed.name = k;
            loadedClips.push(renamed);
          }
        }
        if (loadedClips.length > 0) {
          const { mixer, actions } = this.assetLoader.createMixerWithRetarget(
            player.visual.root,
            loadedClips
          );
          player.attachExternalMixer(mixer, actions);
        }
      }
    );
  }

  private attachOptionalEnemyModel(e: EnemyEntity) {
    this.assetLoader.tryLoadEnemyModel(e.type).then((gltf) => {
      if (gltf && this.inMatch && e.aiState !== 'dead') {
        e.visual.hips.visible = false;
        e.visual.root.add(gltf.scene);
      }
    });
  }

  private cleanupMatch() {
    if (this.builtMap) {
      this.builtMap.dispose();
      this.builtMap = null;
    }
    if (this.openWorld) {
      this.openWorld.dispose();
      this.openWorld = null;
    }
    this.playerParachuteMesh = null;
    if (this.fpRig) {
      this.camera.remove(this.fpRig.root);
      this.fpRig = null;
    }
    if (this.localPlayer) {
      this.scene.remove(this.localPlayer.visual.root);
      this.localPlayer = null;
    }
    this.remotePlayers.forEach((rp) => this.scene.remove(rp.visual.root));
    this.remotePlayers.clear();

    this.enemies.forEach((e) => this.scene.remove(e.visual.root));
    this.enemies = [];

    this.projectiles.forEach((pr) => this.scene.remove(pr.mesh));
    this.projectiles = [];

    this.shellCasings.forEach((sc) => this.scene.remove(sc.mesh));
    this.shellCasings = [];
    this.heroEffects.forEach((fx) => {
      if (fx.mesh) this.scene.remove(fx.mesh);
    });
    this.heroEffects = [];
    this.enemySynergyMarks.clear();
    this.synergyBanner = null;
    this.synergyBannerTimer = 0;
    this.shadowStrikeTargets = [];
    this.shadowStrikeTimer = 0;
    this.muzzleLight.intensity = 0;
    this.bloodDecals.clear();
    this.bloodDecals.attachTo(this.scene);
    this.audioManager.stopAll();
  }

  public setPaused(p: boolean) {
    this.paused = p;
    this.audioManager.setPaused(p);
    if (p) {
      this.mouseDownLeft = false;
      this.mouseDownRight = false;
      this.gamepadAds = false;
      this.toggleBlockActive = false;
      this.bufferedAction = null;
      if (this.localPlayer) this.localPlayer.isAds = false;
      if (document.pointerLockElement) {
        document.exitPointerLock();
      }
    }
  }

  public showPrompt(text: string, duration = 4.0) {
    this.activePrompt = text;
    this.promptTimer = duration;
  }

  public sendEmote(emote: string, text: string) {
    this.emoteBanner = `${this.settings.playerName}: ${text}`;
    this.emoteTimer = 3.2;
    networkManager.sendChatEmote(text, this.settings.playerName, emote);
    networkManager.sendPlayerAction({ kind: 'emote', emote });
  }

  public debugSpawnEnemy(type: EnemyType, difficultyLevel: number, isElite: boolean) {
    if (!this.inMatch || !this.localPlayer) return;
    const angle = this.localPlayer.rotY;
    const x = this.localPlayer.pos.x + Math.sin(angle) * 5.5;
    const z = this.localPlayer.pos.z + Math.cos(angle) * 5.5;
    const enemy = new EnemyEntity({
      type,
      difficultyLevel,
      difficultyMode: this.difficultyMode,
      isElite,
      coopPlayerCount: 1 + this.remotePlayers.size,
      x,
      z,
      textures: this.texPack,
    });
    this.scene.add(enemy.visual.root);
    this.attachOptionalEnemyModel(enemy);
    this.enemies.push(enemy);
    this.showPrompt(`Spawned ${enemy.name} (Lv.${difficultyLevel})`, 2.5);
  }

  private spawnWave(waveIdx: number) {
    const waveDef = this.currentMapDef.waves[waveIdx];
    if (!waveDef || !this.builtMap) return;

    const coopCount = 1 + this.remotePlayers.size;
    let elevatedIdx = 0;

    waveDef.enemies.forEach((group) => {
      for (let i = 0; i < group.count; i++) {
        let sx = 0;
        let sy = 0;
        let sz = 0;

        if (group.elevated && this.builtMap!.elevatedSpots.length > 0) {
          const spot = this.builtMap!.elevatedSpots[elevatedIdx % this.builtMap!.elevatedSpots.length];
          elevatedIdx++;
          sx = spot.x;
          sy = spot.y;
          sz = spot.z;
        } else if (group.type === 'warlord') {
          sx = 0;
          sz = -8;
        } else {
          const angle = group.ambushSide
            ? (i % 2 === 0 ? Math.PI * 0.5 : -Math.PI * 0.5) + (Math.random() - 0.5) * 0.5
            : Math.random() * Math.PI * 2;
          const dist = Math.min(this.builtMap!.currentSafeRadius - 3, 9 + Math.random() * 6);
          sx = Math.cos(angle) * dist;
          sz = Math.sin(angle) * dist;
        }

        const enemy = new EnemyEntity({
          type: group.type,
          difficultyLevel: this.currentMapDef.difficulty,
          difficultyMode: this.difficultyMode,
          isElite: group.elite,
          customName: group.type === 'mini_boss' ? waveDef.miniBossName : undefined,
          coopPlayerCount: coopCount,
          x: sx,
          y: sy,
          z: sz,
          textures: this.texPack,
        });
        this.scene.add(enemy.visual.root);
        this.attachOptionalEnemyModel(enemy);
        this.enemies.push(enemy);
      }
    });

    if (waveDef.isMiniBoss && waveDef.miniBossName) {
      audioEngine.playBossRoar();
      this.showPrompt(`WARNING: ${waveDef.miniBossName} approaches!`, 4.0);
    } else {
      this.showPrompt(`Wave ${waveIdx + 1} / ${this.currentMapDef.waves.length}`, 3.0);
    }
  }

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  private unbindEvents() {
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
  }

  private onWindowBlur = () => {
    this.keys.clear();
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
    this.gamepadAds = false;
    this.altFreeLook = false;
    this.toggleBlockActive = false;
    this.bufferedAction = null;
    if (this.localPlayer) this.localPlayer.isAds = false;
  };

  private onPointerLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.prevMouseX = null;
    this.prevMouseY = null;
  };

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) this.composer.setSize(w, h);
    if (this.smaaPass) {
      const dpr = this.renderer.getPixelRatio();
      this.smaaPass.setSize(w * dpr, h * dpr);
    }
    if (this.gtaoPass) this.gtaoPass.setSize(w, h);
    if (this.bloomPass) this.bloomPass.resolution.set(Math.floor(w / 2), Math.floor(h / 2));
  };

  private onContextMenu = (e: MouseEvent) => {
    if (this.inMatch && !this.paused) e.preventDefault();
  };

  private switchPlayerWeapon(slot: WeaponSlotId) {
    if (!this.localPlayer) return;
    if (this.localPlayer.switchWeapon(slot)) {
      if (this.fpRig) setFirstPersonWeapon(this.fpRig, slot);
      audioEngine.playReload(slot === 'sniper', false);
      const label =
        slot === 'rifle' ? 'M416 Assault Rifle' : slot === 'sniper' ? 'AWM 4x Sniper' : 'Combat Blade';
      this.showPrompt(`Equipped: ${label}`, 1.5);
    }
  }

  private onWheel = (e: WheelEvent) => {
    if (!this.inMatch || this.paused || !this.localPlayer) return;
    if (this.lockedEnemyId !== null) {
      this.switchLockedTarget(e.deltaY > 0 ? 1 : -1);
      return;
    }
    const order: WeaponSlotId[] = ['rifle', 'sniper', 'knife'];
    const curIdx = order.indexOf(this.localPlayer.activeWeapon);
    const nextIdx = (curIdx + (e.deltaY > 0 ? 1 : 2)) % order.length;
    this.switchPlayerWeapon(order[nextIdx]);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.inMatch) return;
    if (e.code === this.settings.keyBindings.pause) {
      e.preventDefault();
      this.callbacks.onPauseToggle();
      return;
    }
    if (e.code === this.settings.keyBindings.debugMenu || e.code === 'F1') {
      e.preventDefault();
      this.callbacks.onDebugMenuToggle();
      return;
    }
    if (e.code === this.settings.keyBindings.perfOverlay || e.code === 'F3') {
      e.preventDefault();
      this.togglePerfOverlay();
      return;
    }
    if (this.paused || this.cutsceneMode !== 'none') return;

    this.keys.add(e.code);
    audioEngine.unlock();

    if (e.code === 'AltLeft' || e.code === 'AltRight') {
      e.preventDefault();
      this.altFreeLook = true;
      return;
    }

    if (e.code === 'KeyM') {
      this.showFullMap = !this.showFullMap;
      if (this.showFullMap && document.pointerLockElement) {
        document.exitPointerLock();
      }
    } else if (e.code === (this.settings.keyBindings.shoulderSwap || 'KeyX')) {
      this.shoulderSide = this.shoulderSide === 1 ? -1 : 1;
      this.showPrompt(
        this.shoulderSide === 1 ? 'Camera: Right Shoulder' : 'Camera: Left Shoulder',
        1.2
      );
    } else if (e.code === this.settings.keyBindings.block && this.settings.toggleBlock && !e.repeat) {
      this.toggleBlockActive = !this.toggleBlockActive;
    } else if (e.code === 'Digit1') {
      this.switchPlayerWeapon('rifle');
    } else if (e.code === 'Digit2') {
      this.switchPlayerWeapon('sniper');
    } else if (e.code === 'Digit3') {
      this.switchPlayerWeapon('knife');
    } else if (e.code === this.settings.keyBindings.crouch) {
      if (this.localPlayer && !this.localPlayer.isParachuting) {
        const horizSpeed = Math.hypot(this.localPlayer.vel.x, this.localPlayer.vel.z);
        const sprinting = this.keys.has(this.settings.keyBindings.sprint) || horizSpeed > 7.1;
        if (sprinting && this.localPlayer.grounded && !this.localPlayer.isCrouching) {
          const slideYaw = horizSpeed > 0.5
            ? Math.atan2(this.localPlayer.vel.x, this.localPlayer.vel.z)
            : this.camYaw + Math.PI;
          if (this.localPlayer.tryStartSlide(slideYaw)) {
            this.localPlayer.vel.x = Math.sin(slideYaw) * 14.2;
            this.localPlayer.vel.z = Math.cos(slideYaw) * 14.2;
            this.motionBlurImpulse = Math.max(this.motionBlurImpulse, 0.75);
            this.particles.emitDust(this.localPlayer.pos.x, this.localPlayer.pos.y, this.localPlayer.pos.z, 8);
            audioEngine.playDodge();
          }
        } else {
          this.localPlayer.isCrouching = !this.localPlayer.isCrouching;
        }
      }
    } else if (e.code === this.settings.keyBindings.medkit || e.code === 'Digit4') {
      if (this.localPlayer?.startMedkit()) {
        this.showPrompt('Applying Medkit (1.6s)...', 1.6);
      }
    } else if (e.code === this.settings.keyBindings.lockOn) {
      e.preventDefault();
      this.toggleLockOn();
    } else if (e.code === this.settings.keyBindings.cameraToggle || e.code === 'KeyV') {
      this.cameraMode = this.cameraMode === 'tps' ? 'fps' : 'tps';
      if (this.localPlayer) {
        this.localPlayer.visual.root.visible = this.cameraMode === 'tps';
      }
      if (this.fpRig) {
        this.fpRig.root.visible = this.cameraMode === 'fps';
      }
      this.showPrompt(
        this.cameraMode === 'fps' ? 'View: First-Person Hand & Gun' : 'View: Over-the-Shoulder 3rd-Person',
        1.8
      );
    } else if (e.code === 'KeyT') {
      this.cycleElementalAmmo();
    } else if (e.code === this.settings.keyBindings.reload || e.code === 'KeyR') {
      if (this.localPlayer?.startReload()) {
        audioEngine.playReload(this.localPlayer.activeWeapon === 'sniper', this.localPlayer.isDryReload);
      }
    } else if (e.code === this.settings.keyBindings.dodge) {
      e.preventDefault();
      this.triggerPlayerAction('dodge');
    } else if (e.code === this.settings.keyBindings.special) {
      this.triggerPlayerAction('special');
    } else if (e.code === this.settings.keyBindings.ultimate || e.code === 'KeyU') {
      this.triggerHeroUltimate();
    } else if (e.code === this.settings.keyBindings.grab) {
      if (!this.tryInteractWorld()) {
        this.triggerPlayerAction('grab');
      }
    } else if (e.code === this.settings.keyBindings.jump) {
      if (this.localPlayer && !this.localPlayer.isParachuting) {
        this.localPlayer.jumpBufferTimer = 0.15;
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    if (e.code === 'AltLeft' || e.code === 'AltRight') {
      this.altFreeLook = false;
    }
  };

  private shapeAimInput(raw: number, referenceMax: number): number {
    const curve = this.settings.sensitivityCurve || 'linear';
    if (curve === 'linear' || Math.abs(raw) < 1e-4) return raw;
    const sign = Math.sign(raw);
    const norm = Math.min(1, Math.abs(raw) / referenceMax);
    const shaped =
      curve === 'exponential'
        ? Math.pow(norm, 1.55)
        : norm * norm * (3 - 2 * norm); // smooth S-curve
    return sign * (shaped * referenceMax);
  }

  private onMouseMove = (e: MouseEvent) => {
    if (!this.inMatch) {
      if (this.menuDragging) {
        const dx = e.clientX - this.menuDragPrevX;
        this.menuDragPrevX = e.clientX;
        this.menuShowcaseYaw += dx * 0.01;
      }
      return;
    }
    if (this.paused || this.cutsceneMode !== 'none' || this.showFullMap) return;
    const adsScale = this.localPlayer?.isAds
      ? this.localPlayer.activeWeapon === 'sniper'
        ? 0.32
        : 0.6
      : 1.0;
    const sens = 0.0024 * this.settings.mouseSensitivity * adsScale;
    const ySign = this.settings.invertY ? -1 : 1;

    if (document.pointerLockElement === this.renderer.domElement) {
      const mx = this.shapeAimInput(e.movementX, 36);
      const my = this.shapeAimInput(e.movementY, 36);
      this.camYaw -= mx * sens;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + my * sens * ySign, -0.58, 0.85);
      if (this.fpRig) {
        this.fpRig.swayX = THREE.MathUtils.clamp(this.fpRig.swayX - mx * 0.0004, -0.025, 0.025);
        this.fpRig.swayY = THREE.MathUtils.clamp(this.fpRig.swayY + my * 0.0004 * ySign, -0.02, 0.02);
      }
      return;
    }

    // Seamless fallback when PointerLock is blocked or before lock: track smooth deltas anywhere over game window
    if (this.prevMouseX !== null && this.prevMouseY !== null) {
      const dx = e.clientX - this.prevMouseX;
      const dy = e.clientY - this.prevMouseY;
      if (Math.abs(dx) < 110 && Math.abs(dy) < 110) {
        const mx = this.shapeAimInput(dx, 36);
        const my = this.shapeAimInput(dy, 36);
        this.camYaw -= mx * sens;
        this.camPitch = THREE.MathUtils.clamp(this.camPitch + my * sens * ySign, -0.58, 0.85);
        if (this.fpRig) {
          this.fpRig.swayX = THREE.MathUtils.clamp(this.fpRig.swayX - mx * 0.00035, -0.025, 0.025);
          this.fpRig.swayY = THREE.MathUtils.clamp(this.fpRig.swayY + my * 0.00035 * ySign, -0.02, 0.02);
        }
      }
    }
    this.prevMouseX = e.clientX;
    this.prevMouseY = e.clientY;
  };

  private onMouseDown = (e: MouseEvent) => {
    if (!this.inMatch) {
      if (e.target === this.renderer.domElement) {
        this.menuDragging = true;
        this.menuDragPrevX = e.clientX;
      }
      return;
    }
    if (this.paused || this.cutsceneMode !== 'none' || this.showFullMap) return;
    if (e.target !== this.renderer.domElement) return;
    audioEngine.unlock();

    this.prevMouseX = e.clientX;
    this.prevMouseY = e.clientY;
    if (document.pointerLockElement !== this.renderer.domElement && !this.isSoftwareGl) {
      try {
        this.renderer.domElement.requestPointerLock?.();
      } catch {
        // fallback cursor-delta aim remains active
      }
    }

    if (e.button === 0) {
      this.mouseDownLeft = true;
      if (this.localPlayer?.activeWeapon === 'knife') {
        if (this.fpRig) this.fpRig.knifeSwingTimer = 0.28;
        this.triggerPlayerAction('light1');
      } else {
        this.firePlayerWeapon();
      }
    } else if (e.button === 2) {
      this.mouseDownRight = true;
      if (this.localPlayer) {
        if (this.localPlayer.activeWeapon === 'knife') {
          if (this.fpRig) this.fpRig.knifeSwingTimer = 0.36;
          this.triggerPlayerAction('heavy');
        } else if (!this.localPlayer.isParachuting) {
          this.localPlayer.isAds = true;
        }
      }
    } else if (e.button === 1) {
      e.preventDefault();
      this.toggleLockOn();
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    this.menuDragging = false;
    if (e.button === 0) this.mouseDownLeft = false;
    if (e.button === 2) {
      this.mouseDownRight = false;
      if (this.localPlayer) this.localPlayer.isAds = false;
    }
  };

  private toggleLockOn() {
    if (!this.localPlayer) return;
    if (this.lockedEnemyId !== null) {
      this.lockedEnemyId = null;
      return;
    }
    let bestId: number | null = null;
    let bestDist = 28;
    for (const e of this.enemies) {
      if (e.aiState === 'dead') continue;
      const d = e.pos.distanceTo(this.localPlayer.pos);
      if (d < bestDist) {
        bestDist = d;
        bestId = e.id;
      }
    }
    this.lockedEnemyId = bestId;
  }

  private switchLockedTarget(dir: 1 | -1) {
    if (!this.localPlayer || this.lockedEnemyId === null) return;
    const candidates = this.enemies
      .filter((e) => e.aiState !== 'dead' && e.pos.distanceTo(this.localPlayer!.pos) < 32)
      .sort((a, b) => a.pos.x - b.pos.x);
    if (candidates.length <= 1) return;
    const curIdx = candidates.findIndex((e) => e.id === this.lockedEnemyId);
    const nextIdx = curIdx === -1 ? 0 : (curIdx + dir + candidates.length) % candidates.length;
    this.lockedEnemyId = candidates[nextIdx].id;
    this.showPrompt(`Locked: ${candidates[nextIdx].name}`, 1.0);
  }

  private triggerGamepadHaptic(durationMs: number, weak: number, strong: number) {
    try {
      const gp = navigator.getGamepads?.()[0] as Gamepad & {
        vibrationActuator?: {
          playEffect?: (type: string, params: Record<string, number>) => Promise<unknown>;
        };
      };
      gp?.vibrationActuator?.playEffect?.('dual-rumble', {
        startDelay: 0,
        duration: durationMs,
        weakMagnitude: Math.min(1, weak),
        strongMagnitude: Math.min(1, strong),
      });
    } catch {
      // Haptics optional across browsers
    }
  }

  private triggerPlayerAction(kind: 'light1' | 'heavy' | 'dodge' | 'special' | 'grab') {
    const p = this.localPlayer;
    if (!p || p.dead) return;

    // Context-Sensitive Grab: 1) Revive downed ally, 2) Pick up & throw nearby barrel/crate, 3) Melee throw enemy
    if (kind === 'grab') {
      if (this.gameMode === 'coop') {
        for (const rp of this.remotePlayers.values()) {
          if (rp.dead && rp.revivesLeft > 0 && rp.pos.distanceTo(p.pos) < 3.0) {
            rp.dead = false;
            rp.hp = Math.round(rp.maxHp * 0.5);
            rp.revivesLeft--;
            networkManager.sendReviveTeammate(rp.id);
            this.particles.emitSpecialBurst(rp.pos.x, rp.pos.y, rp.pos.z, 0x22c55e);
            audioEngine.playPickup();
            this.showPrompt(`Revived ${rp.name}!`, 2.5);
            return;
          }
        }
      }

      if (this.builtMap) {
        let nearestProp: (typeof this.builtMap.destructibles)[number] | null = null;
        let bestDist = 2.75;
        for (const d of this.builtMap.destructibles) {
          if (d.destroyed) continue;
          const dist = Math.hypot(d.x - p.pos.x, d.z - p.pos.z);
          if (dist < bestDist) {
            bestDist = dist;
            nearestProp = d;
          }
        }
        if (nearestProp) {
          nearestProp.destroyed = true;
          nearestProp.mesh.visible = false;
          const { origin, dir } = this.getCrosshairAimDir(p);
          const barrelMesh = new THREE.Mesh(
            new THREE.CylinderGeometry(0.32, 0.34, 0.78, 10),
            new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.6, metalness: 0.35 })
          );
          barrelMesh.position.copy(origin).addScaledVector(dir, 0.85);
          this.scene.add(barrelMesh);
          p.tryStartAttack('grab', Math.atan2(dir.x, dir.z));
          p.hasDealtHitThisSwing = true;
          audioEngine.playGrab();
          this.particles.emitDust(nearestProp.x, 0.4, nearestProp.z, 6);
          this.heroEffects.push({
            kind: 'missile',
            mesh: barrelMesh,
            x: barrelMesh.position.x,
            y: barrelMesh.position.y,
            z: barrelMesh.position.z,
            vx: dir.x * 24,
            vy: dir.y * 24 + 2.4,
            vz: dir.z * 24,
            life: 1.6,
            timer: 0,
            tickAccum: 99,
            bouncesLeft: 0,
            returning: false,
            hitEnemyIds: new Set(),
            heroId: p.heroId,
            damage: 95,
          });
          this.showPrompt('BARREL THROW!', 1.3);
          return;
        }
      }
    }

    // Stage C: Directional Air Dash when dodging mid-air
    if (kind === 'dodge' && !p.grounded && !p.isParachuting) {
      if (p.airDashCooldown > 0 || p.stamina < 22) return;
      const { x: ix, z: iz } = this.getMovementAxes();
      const sinY = Math.sin(this.camYaw);
      const cosY = Math.cos(this.camYaw);
      let dashYaw = this.camYaw + Math.PI;
      if (Math.abs(ix) > 0.1 || Math.abs(iz) > 0.1) {
        const wx = ix * cosY + iz * sinY;
        const wz = -ix * sinY + iz * cosY;
        dashYaw = Math.atan2(wx, wz);
      }
      p.stamina -= 22;
      p.isAds = false;
      p.isCrouching = false;
      p.action = 'dodge';
      p.animTime = 0;
      p.actionTimer = 0;
      p.actionDuration = 0.28;
      p.iFrameTimer = 0.28;
      p.perfectDodgeTriggeredThisRoll = false;
      p.airDashCooldown = 0.65;
      p.rotY = dashYaw;
      p.vel.x = Math.sin(dashYaw) * 15.5;
      p.vel.z = Math.cos(dashYaw) * 15.5;
      p.vel.y = Math.max(1.4, p.vel.y * 0.25);
      this.motionBlurImpulse = Math.max(this.motionBlurImpulse, 1.0);
      this.cameraZoomImpulse = Math.max(this.cameraZoomImpulse, 0.7);
      this.particles.emitShockwave(p.pos.x, p.pos.y + 0.8, p.pos.z, 0x38bdf8, 0.3, 1.8, 0.28);
      audioEngine.playDodge();
      this.triggerGamepadHaptic(90, 0.35, 0.25);
      networkManager.sendPlayerAction({ kind: 'dodge' });
      return;
    }

    // Stage C: Recovery-frame animation canceling into dodge, or input-buffering next attack
    const isMeleeLightBusy =
      p.activeWeapon === 'knife' &&
      (p.action === 'light1' || p.action === 'light2' || p.action === 'light3');
    const inBusyAction =
      isMeleeLightBusy ||
      p.action === 'heavy' ||
      p.action === 'special' ||
      p.action === 'grab' ||
      p.action === 'dodge' ||
      p.action === 'slide';
    if (inBusyAction) {
      const inRecovery = p.action !== 'dodge' && p.actionTimer >= p.actionDuration * 0.52;
      if (kind === 'dodge' && inRecovery) {
        p.action = 'idle';
        p.actionTimer = 0;
      } else if (kind !== 'light1' || p.activeWeapon === 'knife') {
        this.bufferedAction = { kind, expiresAt: this.elapsedTime + 0.22 };
        return;
      }
    }

    // Face locked target or camera forward
    let faceYaw: number | undefined;
    if (this.lockedEnemyId !== null) {
      const target = this.enemies.find((e) => e.id === this.lockedEnemyId && e.aiState !== 'dead');
      if (target) {
        faceYaw = Math.atan2(target.pos.x - p.pos.x, target.pos.z - p.pos.z);
      }
    } else if (kind !== 'dodge') {
      // Soft auto-aim toward nearest enemy within 4.5m in front
      let nearest: EnemyEntity | null = null;
      let minDist = 4.6;
      for (const e of this.enemies) {
        if (e.aiState === 'dead') continue;
        const d = e.pos.distanceTo(p.pos);
        if (d < minDist) {
          minDist = d;
          nearest = e;
        }
      }
      if (nearest) {
        faceYaw = Math.atan2(nearest.pos.x - p.pos.x, nearest.pos.z - p.pos.z);
      }
    } else if (p.heroId === 'hawkshot') {
      // Hawkshot faces downrange while leaping backward
      faceYaw = this.camYaw + Math.PI;
    } else {
      // Directional dodge roll along WASD/stick vector
      const { x: ix, z: iz } = this.getMovementAxes();
      if (Math.abs(ix) > 0.1 || Math.abs(iz) > 0.1) {
        const sinY = Math.sin(this.camYaw);
        const cosY = Math.cos(this.camYaw);
        faceYaw = Math.atan2(ix * cosY + iz * sinY, -ix * sinY + iz * cosY);
      }
    }

    const started = p.tryStartAttack(kind, faceYaw);
    if (started) {
      if (kind === 'dodge') {
        audioEngine.playDodge();
        this.particles.emitDust(p.pos.x, p.pos.y, p.pos.z, 6);
        if (p.heroId === 'hawkshot') {
          // Stage B Hawkshot Backflip Dodge: agile backward vault with brief airtime
          p.vel.x = -Math.sin(p.rotY) * 11.5;
          p.vel.z = -Math.cos(p.rotY) * 11.5;
          p.vel.y = 4.6;
          p.grounded = false;
          this.showPrompt('BACKFLIP EVADE!', 1.0);
        } else {
          const dodgeSpeed = 12.5;
          p.vel.x = Math.sin(p.rotY) * dodgeSpeed;
          p.vel.z = Math.cos(p.rotY) * dodgeSpeed;
        }
        this.motionBlurImpulse = Math.max(this.motionBlurImpulse, 0.85);
        this.cameraZoomImpulse = Math.max(this.cameraZoomImpulse, 0.45);
      } else if (kind === 'special') {
        this.executeHeroSpecial(p);
      } else if (kind === 'grab') {
        audioEngine.playGrab();
      } else {
        audioEngine.playSwing(kind === 'heavy' || p.action === 'light3');
        p.vel.x += Math.sin(p.rotY) * (kind === 'light1' ? 1.8 : 2.5);
        p.vel.z += Math.cos(p.rotY) * (kind === 'light1' ? 1.8 : 2.5);
        // Stage C: Air Combo hang-time boost when striking mid-air
        if (!p.grounded && !p.isParachuting) {
          p.vel.y = Math.max(p.vel.y, kind === 'light1' ? 2.2 : 2.6);
        }
      }
      networkManager.sendPlayerAction({ kind: p.action, heroId: p.heroId });
    }
  }

  private getCrosshairAimDir(p: PlayerEntity): { origin: THREE.Vector3; dir: THREE.Vector3; target: THREE.Vector3 } {
    this.updateCrosshairAimTarget(p, 120);
    const origin = new THREE.Vector3(p.pos.x, p.pos.y + 1.35, p.pos.z);
    const target = p.aimTargetWorld.clone();
    const dir = target.clone().sub(origin);
    if (dir.lengthSq() < 0.001) {
      dir.set(Math.sin(p.rotY), 0, Math.cos(p.rotY));
    } else {
      dir.normalize();
    }
    return { origin, dir, target };
  }

  private cycleElementalAmmo() {
    const order: DamageType[] = ['physical', 'fire', 'ice', 'shock'];
    const next = order[(order.indexOf(this.playerElement) + 1) % order.length];
    this.playerElement = next;
    audioEngine.playPickup();
    const labelMap: Record<DamageType, string> = {
      physical: 'Standard Kinetic (Physical)',
      fire: 'Incendiary Rounds (Fire Burn)',
      ice: 'Cryo Rounds (Ice Chill)',
      shock: 'Arc Rounds (Shock Chain)',
    };
    this.showPrompt(`Elemental Infusion: ${labelMap[next]}`, 1.8);
  }

  private getActiveWeaponElement(isHeavyOrSpecialMelee = false): DamageType {
    if (this.playerElement !== 'physical') return this.playerElement;
    const p = this.localPlayer;
    if (!p) return 'physical';
    if (isHeavyOrSpecialMelee) {
      if (p.heroId === 'forge_x') return 'fire';
      if (p.heroId === 'thunderborn' || p.heroId === 'widow_7') return 'shock';
    }
    if (p.skinId === 'frost_warden') return 'ice';
    if (p.skinId === 'ember_knight') return 'fire';
    return 'physical';
  }

  private applyHeroSynergyCheck(e: EnemyEntity, sourceHero: HeroId) {
    const hero = getHeroDef(sourceHero);
    const existing = this.enemySynergyMarks.get(e.id);
    if (existing && existing.expiresAt > this.elapsedTime && existing.sourceHero !== sourceHero) {
      // Detonate Team / Cross-Skill Synergy!
      this.enemySynergyMarks.delete(e.id);
      const bonusDmg = 55;
      if (networkManager.isHost()) {
        this.applyDamageToEnemy(e, bonusDmg, true, false, 0, 0, true, 'fire');
      }
      if (this.localPlayer) {
        this.localPlayer.energy = Math.min(this.localPlayer.maxEnergy, this.localPlayer.energy + 12);
      }
      this.particles.emitSpecialBurst(e.pos.x, e.pos.y + 1.0, e.pos.z, 0xfbbf24);
      this.particles.emitShockwave(e.pos.x, e.pos.y + 0.4, e.pos.z, 0xfbbf24, 0.4, 4.2, 0.35);
      this.synergyBanner = `TEAM SYNERGY: ${existing.tagName} + ${hero.synergyTag} (+${bonusDmg} DMG)`;
      this.synergyBannerTimer = 2.6;
    } else {
      this.enemySynergyMarks.set(e.id, {
        sourceHero,
        tagName: hero.synergyTag,
        expiresAt: this.elapsedTime + 4.5,
      });
    }
  }

  private executeHeroSpecial(p: PlayerEntity) {
    const { origin, dir, target } = this.getCrosshairAimDir(p);
    p.rotY = Math.atan2(dir.x, dir.z);
    audioEngine.playSpecial();
    this.shakeIntensity = Math.max(this.shakeIntensity, 0.32);
    this.triggerGamepadHaptic(160, 0.5, 0.75);

    if (p.heroId === 'bulwark') {
      // Ricochet Energy Shield
      const shieldGrp = new THREE.Group();
      const rim = new THREE.Mesh(
        new THREE.CylinderGeometry(0.36, 0.36, 0.05, 20),
        new THREE.MeshStandardMaterial({ color: 0x1d4ed8, metalness: 0.9, roughness: 0.2, emissive: 0x38bdf8, emissiveIntensity: 0.65 })
      );
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 0),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
      );
      shieldGrp.add(rim, star);
      shieldGrp.position.copy(origin).addScaledVector(dir, 0.7);
      this.scene.add(shieldGrp);
      this.heroEffects.push({
        kind: 'shield',
        mesh: shieldGrp,
        x: shieldGrp.position.x,
        y: shieldGrp.position.y,
        z: shieldGrp.position.z,
        vx: dir.x * 26,
        vy: dir.y * 26,
        vz: dir.z * 26,
        life: 2.4,
        timer: 0,
        tickAccum: 0,
        bouncesLeft: 4,
        returning: false,
        hitEnemyIds: new Set(),
        heroId: 'bulwark',
        damage: Math.round(74 * getHeroDef('bulwark').gameplay.powerMult),
        damageType: 'physical',
      });
      this.showPrompt('RICOCHET SHIELD!', 1.4);
    } else if (p.heroId === 'forge_x') {
      // Twin Palm Repulsor + 3 Micro-Missiles
      this.particles.emitSpecialBurst(origin.x + dir.x, origin.y, origin.z + dir.z, 0x38bdf8);
      for (let m = -1; m <= 1; m++) {
        const missile = new THREE.Mesh(
          new THREE.ConeGeometry(0.08, 0.36, 8).rotateX(Math.PI / 2),
          new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xf97316, emissiveIntensity: 1.4 })
        );
        const mx = origin.x + Math.cos(p.rotY) * (m * 0.28);
        const my = origin.y + 0.3 + Math.abs(m) * 0.1;
        const mz = origin.z - Math.sin(p.rotY) * (m * 0.28);
        missile.position.set(mx, my, mz);
        missile.lookAt(target);
        this.scene.add(missile);
        this.heroEffects.push({
          kind: 'missile',
          mesh: missile,
          x: mx,
          y: my,
          z: mz,
          vx: (dir.x + m * 0.12) * 32,
          vy: (dir.y + 0.06) * 32,
          vz: (dir.z - m * 0.08) * 32,
          life: 1.8,
          timer: 0,
          tickAccum: 0,
          bouncesLeft: 0,
          returning: false,
          hitEnemyIds: new Set(),
          heroId: 'forge_x',
          damage: 44,
          damageType: 'fire',
        });
      }
      this.showPrompt('REPULSOR & MISSILE BARRAGE!', 1.4);
    } else if (p.heroId === 'thunderborn') {
      // Storm Hammer Throw & Recall
      const hammer = new THREE.Group();
      const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.22, 0.22),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.92, roughness: 0.18, emissive: 0x38bdf8, emissiveIntensity: 0.9 })
      );
      const handle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 0.45, 8),
        new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.7 })
      );
      handle.position.y = -0.25;
      hammer.add(head, handle);
      hammer.position.copy(origin).addScaledVector(dir, 0.8);
      this.scene.add(hammer);
      audioEngine.playLightning();
      this.heroEffects.push({
        kind: 'hammer',
        mesh: hammer,
        x: hammer.position.x,
        y: hammer.position.y,
        z: hammer.position.z,
        vx: dir.x * 28,
        vy: dir.y * 28,
        vz: dir.z * 28,
        life: 1.9,
        timer: 0,
        tickAccum: 0,
        bouncesLeft: 1,
        returning: false,
        hitEnemyIds: new Set(),
        heroId: 'thunderborn',
        damage: 88,
        damageType: 'shock',
      });
      this.showPrompt('THUNDER HAMMER THROWN!', 1.4);
    } else if (p.heroId === 'titan_rage') {
      // Seismic Leap Smash
      p.vel.x = Math.sin(p.rotY) * 12;
      p.vel.z = Math.cos(p.rotY) * 12;
      p.vel.y = 5.5;
      p.grounded = false;
      const slamX = p.pos.x + Math.sin(p.rotY) * 2.4;
      const slamZ = p.pos.z + Math.cos(p.rotY) * 2.4;
      this.particles.emitGroundCrack(slamX, p.pos.y + 0.08, slamZ, 0x4ade80, 5.5);
      this.particles.emitDebrisBurst(slamX, p.pos.y + 0.15, slamZ, 0x57534e, 14);
      this.particles.emitShockwave(slamX, p.pos.y + 0.3, slamZ, 0x84cc16, 0.5, 6.2, 0.4);
      const rageBonus = 1 + (1 - p.hp / Math.max(1, p.maxHp)) * 0.55;
      const dmg = Math.round(92 * rageBonus);
      this.audioManager.playWeaponImpact({
        pos: { x: slamX, y: p.pos.y + 0.1, z: slamZ },
        weapon: 'heavy_melee',
        surface: 'stone',
        damageType: 'physical',
      });
      for (const e of this.enemies) {
        if (e.aiState === 'dead') continue;
        const d = Math.hypot(e.pos.x - slamX, e.pos.z - slamZ);
        if (d <= 6.2 + e.hitRadius) {
          this.applyHeroDamageToEnemy(e, dmg, true, false, e.pos.x - slamX, e.pos.z - slamZ, 'physical', 'heavy_melee');
          this.applyHeroSynergyCheck(e, 'titan_rage');
        }
      }
      this.showPrompt('SEISMIC LEAP SMASH!', 1.4);
    } else if (p.heroId === 'widow_7') {
      // Grapple Shock Tether
      let dashTarget = target.clone();
      let snappedEnemy: EnemyEntity | null = null;
      let bestD = 16;
      for (const e of this.enemies) {
        if (e.aiState === 'dead') continue;
        const d = e.pos.distanceTo(p.pos);
        if (d < bestD) {
          bestD = d;
          snappedEnemy = e;
          dashTarget = e.pos.clone();
        }
      }
      const startX = p.pos.x;
      const startY = p.pos.y + 1.1;
      const startZ = p.pos.z;
      const dx = dashTarget.x - p.pos.x;
      const dz = dashTarget.z - p.pos.z;
      const dist = Math.max(0.5, Math.hypot(dx, dz));
      const jumpDist = Math.min(8.5, Math.max(2.5, dist - 1.3));
      p.pos.x += (dx / dist) * jumpDist;
      p.pos.z += (dz / dist) * jumpDist;
      if (this.openWorld) {
        p.pos.y = Math.max(-0.2, getOpenWorldTerrainHeight(p.pos.x, p.pos.z));
      }
      this.particles.emitLightningArc(startX, startY, startZ, p.pos.x, p.pos.y + 1.0, p.pos.z, 0x38bdf8);
      this.particles.emitShockwave(p.pos.x, p.pos.y + 0.9, p.pos.z, 0x38bdf8, 0.3, 4.0, 0.3);
      for (const e of this.enemies) {
        if (e.aiState === 'dead') continue;
        if (e.pos.distanceTo(p.pos) <= 4.4 || e === snappedEnemy) {
          e.stunTimer = Math.max(e.stunTimer, 1.4);
          e.aiState = 'stunned';
          this.particles.emitLightningArc(p.pos.x, p.pos.y + 1.1, p.pos.z, e.pos.x, e.pos.y + 1.0, e.pos.z, 0x22d3ee);
          this.applyHeroDamageToEnemy(e, 74, true, false, e.pos.x - p.pos.x, e.pos.z - p.pos.z, 'shock', 'lightning');
          this.applyHeroSynergyCheck(e, 'widow_7');
        }
      }
      this.showPrompt('GRAPPLE SHOCK TETHER!', 1.4);
    } else if (p.heroId === 'hawkshot') {
      // Trick Arrow (cycles Explosive -> Shock -> Net -> Grapple)
      const kind = p.trickArrowType;
      const nextMap = {
        explosive: 'shock',
        shock: 'net',
        net: 'grapple',
        grapple: 'explosive',
      } as const;
      const colorMap = {
        explosive: 0xf97316,
        shock: 0xfde047,
        net: 0x67e8f9,
        grapple: 0x22c55e,
      } as const;
      const arrowDamageType: DamageType =
        kind === 'explosive' ? 'fire' : kind === 'shock' ? 'shock' : kind === 'net' ? 'ice' : 'physical';
      const arrowMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6).rotateX(Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: colorMap[kind] })
      );
      arrowMesh.position.copy(origin).addScaledVector(dir, 0.6);
      arrowMesh.lookAt(target);
      this.scene.add(arrowMesh);
      this.heroEffects.push({
        kind: 'missile',
        mesh: arrowMesh,
        x: arrowMesh.position.x,
        y: arrowMesh.position.y,
        z: arrowMesh.position.z,
        vx: dir.x * 58,
        vy: dir.y * 58,
        vz: dir.z * 58,
        life: 1.4,
        timer: 0,
        tickAccum: kind === 'explosive' ? 0 : kind === 'shock' ? 1 : kind === 'net' ? 2 : 3,
        bouncesLeft: 0,
        returning: false,
        hitEnemyIds: new Set(),
        heroId: 'hawkshot',
        damage: kind === 'explosive' ? 92 : kind === 'shock' ? 76 : kind === 'grapple' ? 68 : 58,
        damageType: arrowDamageType,
      });
      p.trickArrowType = nextMap[kind];
      this.showPrompt(`FIRED ${kind.toUpperCase()} ARROW! Next: ${p.trickArrowType.toUpperCase()}`, 1.5);
    }
  }

  public triggerHeroUltimate() {
    const p = this.localPlayer;
    if (!p || p.dead || p.isParachuting) return;
    if (p.energy < p.maxEnergy) {
      this.showPrompt(`Ultimate charging (${Math.round((p.energy / p.maxEnergy) * 100)}%)`, 1.2);
      return;
    }

    p.energy = 0;
    const hero = getHeroDef(p.heroId);
    audioEngine.playBossRoar();
    this.shakeIntensity = Math.max(this.shakeIntensity, 0.42);
    this.chromaticImpulse = Math.max(this.chromaticImpulse, 0.78);
    this.triggerGamepadHaptic(220, 0.7, 0.95);
    networkManager.sendPlayerAction({ kind: 'ultimate', heroId: p.heroId });

    if (p.heroId === 'bulwark') {
      // Rally Charge
      p.rallyBuffTimer = 8.0;
      p.armorHp = Math.min(Math.max(p.maxArmorHp, 90), p.armorHp + 35);
      this.particles.emitSpecialBurst(p.pos.x, p.pos.y + 1.0, p.pos.z, 0x38bdf8);
      this.particles.emitShockwave(p.pos.x, p.pos.y + 0.2, p.pos.z, 0xfbbf24, 0.5, 9.0, 0.5);
      this.showPrompt('ULTIMATE: RALLY CHARGE! (+40% DMG, +35 Armor, +20% SPD)', 3.0);
    } else if (p.heroId === 'forge_x') {
      // Overload Beam (2.4s piercing chest laser)
      p.ultimateActiveTimer = 2.4;
      const beamMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.32, 34, 12).rotateX(Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending })
      );
      this.scene.add(beamMesh);
      this.heroEffects.push({
        kind: 'beam',
        mesh: beamMesh,
        x: p.pos.x,
        y: p.pos.y + 1.35,
        z: p.pos.z,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 2.4,
        timer: 0,
        tickAccum: 0,
        bouncesLeft: 0,
        returning: false,
        hitEnemyIds: new Set(),
        heroId: 'forge_x',
        damage: 48,
        damageType: 'shock',
      });
      this.showPrompt('ULTIMATE: OVERLOAD BEAM!', 2.6);
    } else if (p.heroId === 'thunderborn') {
      // Storm Call
      p.ultimateActiveTimer = 1.9;
      audioEngine.playLightning();
      this.heroEffects.push({
        kind: 'lightning_queue',
        x: p.pos.x,
        y: p.pos.y,
        z: p.pos.z,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 1.9,
        timer: 0,
        tickAccum: 0,
        bouncesLeft: 7,
        returning: false,
        hitEnemyIds: new Set(),
        heroId: 'thunderborn',
        damage: 85,
        damageType: 'shock',
      });
      this.showPrompt('ULTIMATE: STORM CALL!', 2.6);
    } else if (p.heroId === 'titan_rage') {
      // Unstoppable (6s invulnerable rampage)
      p.unstoppableTimer = 6.0;
      p.ultimateActiveTimer = 6.0;
      p.hp = Math.min(p.maxHp, p.hp + 45);
      this.particles.emitGroundCrack(p.pos.x, p.pos.y + 0.08, p.pos.z, 0x4ade80, 6.0);
      this.showPrompt('ULTIMATE: UNSTOPPABLE RAMPAGE (6s Invulnerable!)', 3.0);
    } else if (p.heroId === 'widow_7') {
      // Shadow Strike (teleport slashes across up to 5 enemies)
      const targets = this.enemies
        .filter((e) => e.aiState !== 'dead' && e.pos.distanceTo(p.pos) < 28)
        .sort((a, b) => a.pos.distanceToSquared(p.pos) - b.pos.distanceToSquared(p.pos))
        .slice(0, 5)
        .map((e) => e.id);
      if (targets.length === 0) {
        this.particles.emitSpecialBurst(p.pos.x, p.pos.y + 1, p.pos.z, 0x38bdf8);
      } else {
        this.shadowStrikeTargets = targets;
        this.shadowStrikeTimer = 0.01;
        p.iFrameTimer = Math.max(p.iFrameTimer, 1.4);
      }
      this.showPrompt('ULTIMATE: SHADOW STRIKE!', 2.4);
    } else if (p.heroId === 'hawkshot') {
      // Arrow Storm (bombardment at crosshair)
      const { target } = this.getCrosshairAimDir(p);
      p.ultimateActiveTimer = 2.0;
      this.heroEffects.push({
        kind: 'arrow_rain',
        x: target.x,
        y: target.y,
        z: target.z,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 2.0,
        timer: 0,
        tickAccum: 0,
        bouncesLeft: 16,
        returning: false,
        hitEnemyIds: new Set(),
        heroId: 'hawkshot',
        damage: 44,
        damageType: 'fire',
      });
      this.showPrompt(`ULTIMATE: ${hero.skills.ultimate.name.toUpperCase()}!`, 2.6);
    }
  }

  private applyHeroDamageToEnemy(
    e: EnemyEntity,
    dmg: number,
    heavy: boolean,
    isGrab: boolean,
    kxRaw: number,
    kzRaw: number,
    damageType: DamageType = 'physical',
    weaponKind?: WeaponImpactKind
  ) {
    const len = Math.max(0.01, Math.hypot(kxRaw, kzRaw));
    const kx = kxRaw / len;
    const kz = kzRaw / len;
    if (networkManager.isHost()) {
      this.applyDamageToEnemy(e, dmg, heavy, isGrab, kx, kz, true, damageType, weaponKind);
    } else {
      networkManager.sendEnemyHitRequest({
        enemyId: e.id,
        damage: dmg,
        heavy,
        isGrab,
        knockX: kx,
        knockZ: kz,
        damageType,
      });
      this.audioManager.playWeaponImpact({
        pos: { x: e.pos.x, y: e.pos.y + 1.1, z: e.pos.z },
        weapon: weaponKind ?? (heavy ? 'heavy_melee' : 'knife'),
        surface: 'flesh',
        damageType,
        isCrit: heavy,
      });
      this.particles.emitElementalBurst(e.pos.x, e.pos.y + 1.1, e.pos.z, damageType, heavy, e.pos.y);
      this.emitEnemyBloodImpact(e, kx, kz, dmg, heavy || isGrab, e.hp - dmg <= 0, damageType);
      this.registerComboHit(dmg, e.pos.x, e.pos.y + 1.8, e.pos.z, heavy, false, damageType);
    }
  }

  private tryInteractWorld(): boolean {
    const p = this.localPlayer;
    if (!p || !this.openWorld) return false;

    // 1. Check Airdrop Crate within 3.2m
    if (
      this.openWorld.airdropActive &&
      this.openWorld.airdropLanded &&
      !this.openWorld.airdropLooted &&
      Math.hypot(p.pos.x - this.openWorld.airdropPos.x, p.pos.z - this.openWorld.airdropPos.z) < 3.4
    ) {
      this.openWorld.airdropLooted = true;
      this.openWorld.airdropGroup.visible = false;
      p.armorLevel = 3;
      p.maxArmorHp = 120;
      p.armorHp = 120;
      p.medkits += 2;
      p.rifleAmmo = p.rifleMaxAmmo;
      p.sniperAmmo = p.sniperMaxAmmo;
      p.syncWeaponAmmo();
      p.energy = 100;
      audioEngine.playPickup();
      this.particles.emitSpecialBurst(p.pos.x, p.pos.y + 0.8, p.pos.z, 0xf59e0b);
      this.showPrompt('AIRDROP LOOTED! Lv.3 Armor + 2 Medkits + Full Ammo', 3.5);
      return true;
    }

    // 2. Check nearby ground loot
    for (const item of this.openWorld.lootItems) {
      if (!item.active) continue;
      if (Math.hypot(p.pos.x - item.x, p.pos.z - item.z) < 2.2) {
        this.collectWorldLoot(item);
        return true;
      }
    }
    return false;
  }

  private collectWorldLoot(item: OpenWorldData['lootItems'][number]) {
    const p = this.localPlayer;
    if (!p || !item.active) return;
    item.active = false;
    item.mesh.visible = false;
    audioEngine.playPickup();

    if (item.kind === 'medkit') {
      p.medkits++;
      this.showPrompt('Picked up Medkit [G]', 1.6);
    } else if (item.kind === 'armor2') {
      if (p.armorLevel < 2 || p.armorHp < 80) {
        p.armorLevel = Math.max(p.armorLevel, 2);
        p.maxArmorHp = Math.max(p.maxArmorHp, 85);
        p.armorHp = Math.max(p.armorHp, 85);
      }
      this.showPrompt('Equipped Lv.2 Tactical Vest', 1.8);
    } else if (item.kind === 'armor3') {
      p.armorLevel = 3;
      p.maxArmorHp = 120;
      p.armorHp = 120;
      this.showPrompt('Equipped Lv.3 Spetsnaz Vest', 1.8);
    } else if (item.kind === 'sniper_ammo') {
      p.sniperAmmo = p.sniperMaxAmmo;
      p.syncWeaponAmmo();
      this.showPrompt('AWM Magnum Rounds Refilled', 1.6);
    } else if (item.kind === 'energy') {
      p.energy = Math.min(p.maxEnergy, p.energy + 50);
      this.showPrompt('Energy Surge +50%', 1.6);
    } else {
      p.rifleAmmo = p.rifleMaxAmmo;
      p.syncWeaponAmmo();
      this.showPrompt('5.56mm Magazine Refilled', 1.6);
    }
  }

  private firePlayerWeapon() {
    const p = this.localPlayer;
    if (!p || p.dead || this.paused || this.cutsceneMode !== 'none') return;
    if (p.activeWeapon === 'knife') return;

    const wasReloading = p.reloading;
    if (!p.tryFireGun()) {
      if (!wasReloading && p.reloading) {
        audioEngine.playReload(p.activeWeapon === 'sniper', p.isDryReload);
      }
      return;
    }

    const isSniper = p.activeWeapon === 'sniper';
    // Face camera forward instantly so character aims downrange
    p.rotY = this.camYaw + Math.PI;
    audioEngine.playGunshot(isSniper ? 'sniper' : 'rifle');

    // Compute exact crosshair world target and synchronize player aim target
    this.updateCrosshairAimTarget(p, isSniper ? 185 : 115);
    const aimPoint = p.aimTargetWorld.clone();

    // Muzzle origin in world space
    const muzzleWorld = new THREE.Vector3();
    if (this.cameraMode === 'fps' && this.fpRig && !(isSniper && p.isAds)) {
      this.fpRig.muzzleFlash.getWorldPosition(muzzleWorld);
      this.fpRig.recoilOffset = isSniper ? 0.14 : 0.075;
      this.fpRig.recoilRot = isSniper ? 0.22 : 0.12;
      this.fpRig.muzzleFlash.visible = true;
      this.fpRig.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
    } else if (p.visual.muzzleFlash && !(isSniper && p.isAds)) {
      p.visual.root.updateMatrixWorld(true);
      p.visual.muzzleFlash.getWorldPosition(muzzleWorld);
    } else {
      muzzleWorld.set(
        p.pos.x + Math.sin(p.rotY) * 0.85,
        p.pos.y + (p.isCrouching ? 1.05 : 1.42),
        p.pos.z + Math.cos(p.rotY) * 0.85
      );
    }

    const damageType = this.getActiveWeaponElement();
    const elemColor =
      damageType === 'fire'
        ? 0xf97316
        : damageType === 'ice'
          ? 0x67e8f9
          : damageType === 'shock'
            ? 0xfde047
            : isSniper
              ? 0x38bdf8
              : 0xfde047;

    this.muzzleLight.color.setHex(elemColor);
    this.muzzleLight.position.copy(muzzleWorld);
    this.muzzleLight.intensity = isSniper ? 6.2 : 4.4;

    // Bullet tracer velocity + subtle hipfire spread (tighter when ADS/Crouching)
    const dir = aimPoint.sub(muzzleWorld).normalize();
    const spread = p.isAds ? (isSniper ? 0.0005 : 0.004) : p.isCrouching ? 0.012 : 0.022;
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread;
    dir.z += (Math.random() - 0.5) * spread;
    dir.normalize();

    const speed = isSniper ? 140 : 88;
    const baseDmg = isSniper ? 92 : 28;
    const bulletGeo = new THREE.CylinderGeometry(isSniper ? 0.028 : 0.02, isSniper ? 0.028 : 0.02, isSniper ? 1.4 : 0.95, 6);
    bulletGeo.rotateX(Math.PI / 2);
    const bulletMat = new THREE.MeshBasicMaterial({ color: elemColor });
    const bulletMesh = new THREE.Mesh(bulletGeo, bulletMat);
    bulletMesh.position.copy(muzzleWorld);
    bulletMesh.lookAt(muzzleWorld.x + dir.x, muzzleWorld.y + dir.y, muzzleWorld.z + dir.z);
    this.scene.add(bulletMesh);

    this.projectiles.push({
      id: this.nextProjectileId++,
      x: muzzleWorld.x,
      y: muzzleWorld.y,
      z: muzzleWorld.z,
      vx: dir.x * speed,
      vy: dir.y * speed,
      vz: dir.z * speed,
      damage: p.lastStandTimer > 0 ? Math.round(baseDmg * 1.35) : baseDmg,
      life: isSniper ? 1.8 : 1.45,
      isPlayerBullet: true,
      damageType,
      mesh: bulletMesh,
    });

    // Eject spinning brass shell casing to the right
    const rightX = Math.cos(this.camYaw);
    const rightZ = -Math.sin(this.camYaw);
    const casingMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.016, 0.016, 0.044),
      new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.9, roughness: 0.2 })
    );
    casingMesh.position.set(
      muzzleWorld.x - dir.x * 0.35 + rightX * 0.06,
      muzzleWorld.y + 0.03,
      muzzleWorld.z - dir.z * 0.35 + rightZ * 0.06
    );
    this.scene.add(casingMesh);
    this.shellCasings.push({
      mesh: casingMesh,
      vx: rightX * (2.6 + Math.random() * 1.4),
      vy: 2.2 + Math.random() * 1.1,
      vz: rightZ * (2.6 + Math.random() * 1.4),
      rx: (Math.random() - 0.5) * 24,
      rz: (Math.random() - 0.5) * 24,
      life: 0.85,
    });

    const kick = isSniper ? 0.038 : p.isAds ? 0.008 : 0.014;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch - kick, -0.55, 0.85);
    this.shakeIntensity = Math.max(this.shakeIntensity, isSniper ? 0.14 : 0.035);
    networkManager.sendPlayerAction({ kind: p.action });
  }

  private wireNetworkCallbacks() {
    networkManager.onRemotePlayerState = ({ playerId, state }) => {
      const rp = this.remotePlayers.get(playerId);
      if (!rp) return;
      rp.targetPos.set(state.pos[0], state.pos[1], state.pos[2]);
      rp.targetRotY = state.rotY;
      rp.vel.set(state.vel[0], state.vel[1], state.vel[2]);
      rp.action = state.action as PlayerEntity['action'];
      rp.hp = state.hp;
      rp.maxHp = state.maxHp;
      rp.stamina = state.stamina;
      rp.energy = state.energy;
      rp.dead = state.dead;
      rp.revivesLeft = state.revivesLeft;
      const nextHero = state.heroId || rp.heroId;
      const nextCostume = state.costumeVariant || rp.costumeVariant;
      if (nextHero !== rp.heroId || nextCostume !== rp.costumeVariant) {
        const oldRoot = rp.applyHero(nextHero, nextCostume, this.texPack);
        this.scene.remove(oldRoot);
        this.scene.add(rp.visual.root);
        this.attachOptionalPlayerAssets(rp, nextHero);
      }
    };

    networkManager.onRemotePlayerAction = ({ playerId, action }) => {
      const rp = this.remotePlayers.get(playerId);
      if (!rp) return;
      if (action.kind === 'light1' || action.kind === 'light2') {
        rp.muzzleFlashTimer = 0.065;
        rp.recoilAmount = 1.0;
      } else if (action.kind === 'special') {
        this.particles.emitSpecialBurst(rp.pos.x, rp.pos.y, rp.pos.z, 0x38bdf8);
      } else if (action.kind === 'ultimate') {
        this.particles.emitSpecialBurst(rp.pos.x, rp.pos.y + 1, rp.pos.z, 0xfbbf24);
        if (action.heroId === 'bulwark' && this.localPlayer && !this.localPlayer.dead) {
          this.localPlayer.rallyBuffTimer = Math.max(this.localPlayer.rallyBuffTimer, 8.0);
          this.showPrompt(`${rp.name} activated RALLY CHARGE! (+40% Team DMG)`, 2.5);
        }
      } else if (action.kind === 'emote' && action.emote) {
        this.emoteBanner = `${rp.name}: ${action.emote}`;
        this.emoteTimer = 3.0;
      }
    };

    networkManager.onPlayerLeft = ({ playerId, name }) => {
      const rp = this.remotePlayers.get(playerId);
      if (rp) {
        this.scene.remove(rp.visual.root);
        this.remotePlayers.delete(playerId);
      }
      this.showPrompt(`${name} disconnected`, 3.0);
    };

    networkManager.onChatMessage = (msg) => {
      this.emoteBanner = `${msg.senderName}: ${msg.text}`;
      this.emoteTimer = 3.2;
    };

    networkManager.onWorldStateSync = (world: HostWorldSync) => {
      if (networkManager.isHost() || !this.inMatch) return;
      this.waveIndex = world.wave;
      this.waveBreakTimer = world.waveBreakTimer;
      if (this.builtMap) {
        this.builtMap.currentSafeRadius = world.currentSafeRadius;
        if (world.crumbleStage > this.builtMap.crumbleStage) {
          this.setCrumbleStage(world.crumbleStage);
        }
      }

      // Sync enemies by ID
      const seen = new Set<number>();
      for (const snap of world.enemies) {
        seen.add(snap.id);
        let e = this.enemies.find((x) => x.id === snap.id);
        if (!e) {
          e = new EnemyEntity({
            type: snap.type as EnemyType,
            difficultyLevel: this.currentMapDef.difficulty,
            difficultyMode: this.difficultyMode,
            isElite: snap.isElite,
            customName: snap.name,
            x: snap.x,
            y: snap.y,
            z: snap.z,
            textures: this.texPack,
            idOverride: snap.id,
          });
          this.scene.add(e.visual.root);
          this.enemies.push(e);
        }
        e.pos.lerp(_vec3.set(snap.x, snap.y, snap.z), 0.45);
        e.rotY = snap.rotY;
        e.hp = snap.hp;
        e.maxHp = snap.maxHp;
        e.aiState = snap.aiState as EnemyEntity['aiState'];
        e.action = snap.action as EnemyEntity['action'];
        e.bossPhase = snap.bossPhase;
        e.isUnblockable = snap.isUnblockable;
        e.bossUltimateCharge = snap.bossUltimateCharge;
      }

      for (let i = this.enemies.length - 1; i >= 0; i--) {
        if (!seen.has(this.enemies[i].id)) {
          this.scene.remove(this.enemies[i].visual.root);
          this.enemies.splice(i, 1);
        }
      }

      if (world.matchResult && !this.matchEnded) {
        this.finishMatch(world.matchResult === 'victory');
      }
    };

    networkManager.onEnemyHitClaim = ({ hit }) => {
      if (!networkManager.isHost() || !this.inMatch) return;
      const e = this.enemies.find((x) => x.id === hit.enemyId && x.aiState !== 'dead');
      if (!e) return;
      this.applyDamageToEnemy(e, hit.damage, hit.heavy, hit.isGrab, hit.knockX, hit.knockZ, false, hit.damageType || 'physical');
    };

    networkManager.onPvpHitReceived = ({ damage, knockback, heavy }) => {
      if (!this.localPlayer || this.localPlayer.dead) return;
      this.applyDamageToLocalPlayer(damage, knockback[0], knockback[2], heavy);
    };

    networkManager.onTeammateRevived = ({ targetId }) => {
      if (this.localPlayer && this.localPlayer.id === targetId) {
        this.localPlayer.dead = false;
        this.localPlayer.hp = Math.round(this.localPlayer.maxHp * 0.5);
        this.localPlayer.revivesLeft = Math.max(0, this.localPlayer.revivesLeft - 1);
        this.showPrompt('You were revived by an ally!', 3.0);
      }
    };
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;
      const rawDt = Math.min(0.05, this.clock.getDelta());
      this.step(rawDt);

      if (this.composer && !this.isSoftwareGl && this.settings.quality !== 'low') {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.afterDraw(tick);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private step(rawDt: number) {
    // Stage A PostFX uniform updates & Auto-Quality FPS monitor
    if (this.chromaticImpulse > 0) {
      this.chromaticImpulse = Math.max(0, this.chromaticImpulse - rawDt * 2.4);
    }
    if (this.motionBlurImpulse > 0) {
      this.motionBlurImpulse = Math.max(0, this.motionBlurImpulse - rawDt * 3.0);
    }
    if (this.tacticalFxPass) {
      this.tacticalFxPass.uniforms['uTime'].value += rawDt;
      this.tacticalFxPass.uniforms['uChromaticAberration'].value = this.chromaticImpulse;
      this.tacticalFxPass.uniforms['uMotionBlur'].value =
        this.settings.motionBlurEnabled ? this.motionBlurImpulse : 0;
    }
    // Stage E real-time FPS & frame ms tracker (smoothed every 0.4s)
    this.hudFpsAccum += rawDt;
    this.hudFpsFrames++;
    if (this.hudFpsAccum >= 0.4) {
      this.currentFps = Math.max(1, Math.round(this.hudFpsFrames / this.hudFpsAccum));
      this.currentFrameMs = Number(((this.hudFpsAccum / this.hudFpsFrames) * 1000).toFixed(1));
      this.hudFpsAccum = 0;
      this.hudFpsFrames = 0;
    }

    // Stage E smooth Dynamic Resolution Scaling (DRS) — respects 30 FPS Quality vs 60 FPS Performance target
    const targetFps = this.settings.fpsTarget ?? 30;
    const drsMin = targetFps === 30 ? 25 : 52;
    const drsMax = targetFps === 30 ? 29 : 58;
    const autoMin = targetFps === 30 ? 21 : 42;
    const autoMax = targetFps === 30 ? 29 : 58;

    if (this.inMatch && !this.paused && !this.isSoftwareGl) {
      this.drsFpsAccum += rawDt;
      this.drsFrames++;
      this.drsCooldown -= rawDt;
      if (this.drsFpsAccum >= 1.2 && this.drsCooldown <= 0) {
        const drsFps = this.drsFrames / this.drsFpsAccum;
        this.drsFpsAccum = 0;
        this.drsFrames = 0;
        if (drsFps < drsMin && this.resolutionScale > 0.65) {
          this.resolutionScale = Math.max(0.65, Number((this.resolutionScale - 0.1).toFixed(2)));
          this.applyEffectivePixelRatio();
          this.drsCooldown = 1.6;
        } else if (drsFps > drsMax && this.resolutionScale < 1.0) {
          this.resolutionScale = Math.min(1.0, Number((this.resolutionScale + 0.05).toFixed(2)));
          this.applyEffectivePixelRatio();
          this.drsCooldown = 2.0;
        }
      }
    }

    if (this.inMatch && !this.paused && !this.isSoftwareGl && this.settings.autoQuality) {
      this.fpsAccum += rawDt;
      this.fpsFrames++;
      this.qualityCheckCooldown -= rawDt;
      if (this.fpsAccum >= 2.5 && this.qualityCheckCooldown <= 0) {
        const avgFps = this.fpsFrames / this.fpsAccum;
        this.fpsAccum = 0;
        this.fpsFrames = 0;
        const order: SettingsData['quality'][] = ['low', 'medium', 'high', 'ultra'];
        const idx = order.indexOf(this.settings.quality);
        if (avgFps < autoMin && idx > 0) {
          this.settings.quality = order[idx - 1];
          this.applyQualityPreset();
          this.qualityCheckCooldown = 6.0;
        } else if (avgFps > autoMax && this.resolutionScale >= 0.99 && idx < order.length - 1) {
          this.settings.quality = order[idx + 1];
          this.applyQualityPreset();
          this.qualityCheckCooldown = 8.0;
        }
      }
    }

    if (!this.inMatch) {
      this.menuTime += rawDt;
      if (this.menuFighter) {
        this.menuIk.update(
          this.menuFighter,
          {
            action: 'idle',
            animTime: this.menuTime,
            velX: 0,
            velY: 0,
            velZ: 0,
            rotY: this.menuShowcaseYaw,
            aimPitch: 0,
            recoilAmount: 0,
            isCrouching: false,
            isAds: false,
            isParachuting: false,
            grounded: true,
            reloading: false,
            reloadProgress: 0,
            isDryReload: false,
            medkitActive: false,
            medkitProgress: 0,
            weaponSlot: 'rifle',
            bodyLeanZ: 0,
            posX: 0,
            posY: 0,
            posZ: 0,
            cameraDistSq: 0,
          },
          rawDt
        );
        if (!this.menuDragging) {
          this.menuShowcaseYaw += rawDt * 0.14;
        }
        this.menuFighter.root.rotation.y = this.menuShowcaseYaw;
      }
      this.camera.position.set(
        Math.sin(this.menuTime * 0.12) * 0.45,
        2.05,
        4.4 + Math.cos(this.menuTime * 0.18) * 0.15
      );
      this.camera.lookAt(0.35, 1.15, 0);
      this.audioManager.update({
        dt: rawDt,
        inMatch: false,
        paused: false,
        camera: this.camera,
        nearbyEnemyCount: 0,
        bossActive: false,
        bossPhase: 1,
      });
      this.particles.emitAmbient('throne', 8, 0, 0);
      this.particles.update(rawDt);
      return;
    }

    if (this.paused) {
      this.audioManager.update({
        dt: rawDt,
        inMatch: true,
        paused: true,
        camera: this.camera,
        nearbyEnemyCount: 0,
        bossActive: false,
        bossPhase: 1,
      });
      return;
    }

    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= rawDt;
      this.updateCamera(rawDt);
      return;
    }

    if (this.slowMoTimer > 0) {
      this.slowMoTimer -= rawDt;
      if (this.slowMoTimer <= 0) this.timeScale = 1.0;
    }

    const dt = rawDt * this.timeScale;
    this.elapsedTime += dt;

    if (this.promptTimer > 0) {
      this.promptTimer -= rawDt;
      if (this.promptTimer <= 0) this.activePrompt = null;
    }
    if (this.emoteTimer > 0) {
      this.emoteTimer -= rawDt;
      if (this.emoteTimer <= 0) this.emoteBanner = null;
    }

    // Cutscene updates
    if (this.cutsceneMode !== 'none') {
      this.cutsceneTimer -= rawDt;
      if (this.fpRig) this.fpRig.root.visible = false;
      if (this.localPlayer) this.localPlayer.visual.root.visible = true;
      this.particles.emitAmbient(this.currentMapDef.theme, this.currentMapDef.arenaRadius, 0, 0);
      this.particles.update(dt);
      this.enemies.forEach((e) =>
        e.updateVisual(dt, 0, this.camera.position.distanceToSquared(e.pos))
      );
      this.localPlayer?.updateVisual(dt, 0, this.groundSamplerFn, 0);

      if (this.cutsceneMode === 'intro') {
        const t = 1 - Math.max(0, this.cutsceneTimer) / 4.2;
        const angle = t * Math.PI * 1.15;
        this.camera.position.set(Math.sin(angle) * 14, 4.5 - t * 1.2, Math.cos(angle) * 14 - 4);
        this.camera.lookAt(0, 2.2, -8);
        if (this.cutsceneTimer <= 0) {
          this.cutsceneMode = 'none';
          if (this.bokehPass) this.bokehPass.enabled = false;
        }
      } else if (this.cutsceneMode === 'victory') {
        const angle = this.elapsedTime * 0.8;
        const p = this.localPlayer?.pos || _vec3.set(0, 0, 0);
        this.camera.position.set(p.x + Math.sin(angle) * 6.5, p.y + 2.6, p.z + Math.cos(angle) * 6.5);
        this.camera.lookAt(p.x, p.y + 1.2, p.z);
        if (this.cutsceneTimer <= 0) {
          this.cutsceneMode = 'none';
          this.finishMatch(true);
        }
      }
      this.emitHud(rawDt);
      return;
    }

    if (this.synergyBannerTimer > 0) {
      this.synergyBannerTimer -= rawDt;
      if (this.synergyBannerTimer <= 0) this.synergyBanner = null;
    }

    this.pollGamepad();
    this.updateLocalPlayer(dt);
    this.updateRemotePlayers(dt);
    this.updateHeroEffects(dt);
    this.updateMapHazardsAndPickups(dt);

    if (this.gameMode !== 'versus') {
      if (networkManager.isHost()) {
        this.updateEnemiesAI(dt);
        this.checkWaveProgression(dt);
      } else {
        this.enemies.forEach((e) =>
          e.updateVisual(dt, 0, this.camera.position.distanceToSquared(e.pos))
        );
      }
    }

    // Stage E: Shadow Distance Culling (> 34m non-boss enemies skip shadow maps) & Web Worker Spatial Dispatch
    this.workerFrameCounter++;
    const canShadow = !this.isSoftwareGl && this.settings.quality !== 'low';
    let l0 = 0;
    let l1 = 0;
    let l2 = 0;
    for (const e of this.enemies) {
      if (e.aiState === 'dead') continue;
      const dSq = this.camera.position.distanceToSquared(e.pos);
      if (dSq < 324) l0++;
      else if (dSq < 1764) l1++;
      else l2++;
      const enableEnemyShadow = canShadow && (e.isBoss || dSq < 1156);
      if (e.visual.torso.castShadow !== enableEnemyShadow) {
        e.visual.root.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            obj.castShadow = enableEnemyShadow;
          }
        });
      }
    }
    if (!this.spatialWorker) {
      this.lodCounts = [l0, l1, l2];
    } else if ((this.workerFrameCounter & 3) === 0 && this.enemies.length > 0) {
      const targets = this.localPlayer && !this.localPlayer.dead
        ? [{ id: this.localPlayer.id, x: this.localPlayer.pos.x, z: this.localPlayer.pos.z }]
        : [];
      const req: WorkerSpatialRequest = {
        reqId: ++this.workerReqId,
        camX: this.camera.position.x,
        camZ: this.camera.position.z,
        enemies: this.enemies.filter((e) => e.aiState !== 'dead').map((e) => ({
          id: e.id,
          x: e.pos.x,
          z: e.pos.z,
          type: e.type,
        })),
        targets,
      };
      this.spatialWorker.postMessage(req);
    }

    this.updateProjectiles(dt);
    this.updateShellCasings(dt);

    if (this.muzzleLight.intensity > 0) {
      this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - rawDt * 65);
    }
    if (this.hitMarkerTimer > 0) {
      this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - rawDt);
    }

    // Ambient & combat particles
    if (this.localPlayer) {
      this.particles.emitAmbient(
        this.currentMapDef.theme,
        this.currentMapDef.arenaRadius,
        this.localPlayer.pos.x,
        this.localPlayer.pos.z
      );
    }
    this.particles.update(dt);
    this.bloodDecals.update(dt);
    this.updateCamera(rawDt);

    // Dynamic Spatialized Audio Manager update (3D listener, environment ambience, situational intensity)
    if (this.localPlayer) {
      const lp = this.localPlayer;
      let nearbyEnemies = 0;
      let bossActive = false;
      let bossPhase = 1;
      for (const e of this.enemies) {
        if (e.aiState === 'dead' || e.type === 'dummy') continue;
        if (e.isBoss) {
          bossActive = true;
          bossPhase = Math.max(bossPhase, e.bossPhase);
        }
        if (e.pos.distanceToSquared(lp.pos) < 529) {
          nearbyEnemies++;
        }
      }
      const owGround = this.openWorld ? getOpenWorldTerrainHeight(lp.pos.x, lp.pos.z) : 0;
      const distCenter = Math.hypot(lp.pos.x, lp.pos.z);
      const distZone = Math.hypot(lp.pos.x - this.zoneCenter.x, lp.pos.z - this.zoneCenter.y);
      this.audioManager.update({
        dt: rawDt,
        inMatch: true,
        paused: false,
        camera: this.camera,
        playerPos: lp.pos,
        playerHpRatio: lp.hp / Math.max(1, lp.maxHp),
        playerAltitude: Math.max(0, lp.pos.y - owGround),
        isParachuting: lp.isParachuting,
        terrainHeight: owGround,
        distFromCenter: distCenter,
        zoneRadius: this.zoneRadius,
        distFromZone: distZone,
        zonePhase: this.zonePhase,
        windStrength: this.builtMap ? this.builtMap.windVector.length() : 0,
        deckTiltStrength: this.builtMap
          ? Math.hypot(this.builtMap.deckTiltX, this.builtMap.deckTiltZ)
          : 0,
        nearbyEnemyCount: nearbyEnemies,
        bossActive,
        bossPhase,
      });
    }

    // Combo decay
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.comboCount = 0;
    }

    // Sync network
    this.netSyncAccum += rawDt;
    if (this.netSyncAccum >= 0.05 && this.localPlayer && networkManager.room) {
      this.netSyncAccum = 0;
      networkManager.sendPlayerState({
        pos: [this.localPlayer.pos.x, this.localPlayer.pos.y, this.localPlayer.pos.z],
        rotY: this.localPlayer.rotY,
        vel: [this.localPlayer.vel.x, this.localPlayer.vel.y, this.localPlayer.vel.z],
        action: this.localPlayer.action,
        animTime: this.localPlayer.animTime,
        hp: this.localPlayer.hp,
        maxHp: this.localPlayer.maxHp,
        stamina: this.localPlayer.stamina,
        energy: this.localPlayer.energy,
        dead: this.localPlayer.dead,
        revivesLeft: this.localPlayer.revivesLeft,
        skinId: this.localPlayer.skinId,
        heroId: this.localPlayer.heroId,
        costumeVariant: this.localPlayer.costumeVariant,
      });
    }

    this.worldSyncAccum += rawDt;
    if (this.worldSyncAccum >= 0.065 && networkManager.isHost() && networkManager.room && this.builtMap) {
      this.worldSyncAccum = 0;
      networkManager.sendHostWorldState({
        wave: this.waveIndex,
        waveBreakTimer: this.waveBreakTimer,
        crumbleStage: this.builtMap.crumbleStage,
        currentSafeRadius: this.builtMap.currentSafeRadius,
        enemies: this.enemies.map((e) => ({
          id: e.id,
          type: e.type,
          name: e.name,
          x: e.pos.x,
          y: e.pos.y,
          z: e.pos.z,
          rotY: e.rotY,
          hp: e.hp,
          maxHp: e.maxHp,
          aiState: e.aiState,
          action: e.action,
          bossPhase: e.bossPhase,
          isUnblockable: e.isUnblockable,
          bossUltimateCharge: e.bossUltimateCharge,
          isElite: e.isElite,
        })),
        pickups: this.builtMap.pickups.map((pk) => ({ id: pk.id, active: pk.active })),
      });
    }

    this.emitHud(rawDt);
  }

  private pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads[0];
    if (!gp) return;

    const dz = this.settings.gamepadDeadzone ?? 0.15;
    const rawRx = gp.axes[2] || 0;
    const rawRy = gp.axes[3] || 0;
    const rx = Math.abs(rawRx) > dz ? rawRx : 0;
    const ry = Math.abs(rawRy) > dz ? rawRy : 0;
    const ySign = this.settings.invertY ? -1 : 1;

    if (this.lockedEnemyId !== null && Math.abs(rawRx) > 0.72 && Math.abs(this.prevGamepadRightFlick) <= 0.72) {
      this.switchLockedTarget(rawRx > 0 ? 1 : -1);
    }
    this.prevGamepadRightFlick = rawRx;

    const curvedRx = this.shapeAimInput(rx, 1.0);
    const curvedRy = this.shapeAimInput(ry, 1.0);
    this.camYaw -= curvedRx * 0.045 * this.settings.mouseSensitivity;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + curvedRy * 0.03 * this.settings.mouseSensitivity * ySign, -0.52, 0.85);

    const pressed = (idx: number) => Boolean(gp.buttons[idx]?.pressed);
    const justPressed = (idx: number) => pressed(idx) && !this.prevGamepadButtons[idx];

    if (justPressed(0) && this.localPlayer && !this.localPlayer.isParachuting) {
      this.localPlayer.jumpBufferTimer = 0.15;
    }
    if (justPressed(1)) this.triggerPlayerAction('dodge'); // B / Circle
    if (this.localPlayer?.activeWeapon === 'knife') {
      if (justPressed(2)) this.triggerPlayerAction('light1'); // X / Square -> 3-hit melee combo
    } else if (pressed(2)) {
      this.firePlayerWeapon(); // X / Square -> fire gun
    }
    if (justPressed(3)) this.triggerPlayerAction('heavy'); // Y / Triangle -> heavy melee
    if (justPressed(4) && this.settings.toggleBlock) {
      this.toggleBlockActive = !this.toggleBlockActive;
    }
    if (justPressed(5)) this.triggerPlayerAction('grab'); // RB
    this.gamepadAds = pressed(6); // LT -> ADS
    if (justPressed(7)) this.triggerPlayerAction('special'); // RT
    if (pressed(4) && pressed(5) && (justPressed(4) || justPressed(5))) {
      this.triggerHeroUltimate(); // RB + LB Ultimate
    }
    if (justPressed(11)) this.toggleLockOn(); // R3
    if (justPressed(12)) this.sendEmote('rally', 'Rally!');
    if (justPressed(13)) this.sendEmote('heal', 'Need Heal');
    if (justPressed(14)) this.sendEmote('focus', 'Focus Boss');
    if (justPressed(15)) this.sendEmote('gg', 'Well Fought!');

    this.prevGamepadButtons = gp.buttons.map((b) => b.pressed);
  }

  private getMovementAxes(): { x: number; z: number; sprint: boolean; blocking: boolean } {
    const kb = this.settings.keyBindings;
    let mx = 0;
    let mz = 0;
    if (this.keys.has(kb.moveLeft)) mx -= 1;
    if (this.keys.has(kb.moveRight)) mx += 1;
    if (this.keys.has(kb.moveForward)) mz -= 1;
    if (this.keys.has(kb.moveBack)) mz += 1;

    let sprint = this.keys.has(kb.sprint) || (this.settings.autoSprint && (Math.abs(mx) > 0 || Math.abs(mz) > 0));
    let blocking = this.settings.toggleBlock ? this.toggleBlockActive : this.keys.has(kb.block);

    const gp = navigator.getGamepads ? navigator.getGamepads()[0] : null;
    if (gp) {
      const dz = this.settings.gamepadDeadzone ?? 0.15;
      if (Math.abs(gp.axes[0] || 0) > dz) mx += gp.axes[0];
      if (Math.abs(gp.axes[1] || 0) > dz) mz += gp.axes[1];
      if (!this.settings.toggleBlock && gp.buttons[4]?.pressed) blocking = true; // LB
      if (gp.buttons[10]?.pressed || (this.settings.autoSprint && Math.hypot(gp.axes[0] || 0, gp.axes[1] || 0) > 0.72)) {
        sprint = true; // L3 / full stick
      }
    }

    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    return { x: mx, z: mz, sprint, blocking };
  }

  private updateLocalPlayer(dt: number) {
    const p = this.localPlayer;
    if (!p || (!this.builtMap && !this.openWorld)) return;

    if (p.dead) {
      p.action = 'dead';
      p.visual.root.visible = true;
      if (this.fpRig) this.fpRig.root.visible = false;
      p.updateVisual(dt, this.openWorld ? getOpenWorldTerrainHeight(p.pos.x, p.pos.z) : 0);
      return;
    }

    if (p.iFrameTimer > 0) p.iFrameTimer -= dt;
    if (p.comboWindowTimer > 0) p.comboWindowTimer -= dt;
    if (p.lastStandTimer > 0) p.lastStandTimer -= dt;
    if (p.ringOutCooldown > 0) p.ringOutCooldown -= dt;
    if (p.airDashCooldown > 0) p.airDashCooldown -= dt;
    if (p.wallRunCooldown > 0) p.wallRunCooldown -= dt;
    if (p.mantleCooldown > 0) p.mantleCooldown -= dt;
    if (p.wallRunTimer > 0) p.wallRunTimer = Math.max(0, p.wallRunTimer - dt);
    if (p.parryWindowTimer > 0) p.parryWindowTimer -= dt;
    if (p.specialCooldown > 0) p.specialCooldown = Math.max(0, p.specialCooldown - dt);
    if (p.ultimateActiveTimer > 0) p.ultimateActiveTimer = Math.max(0, p.ultimateActiveTimer - dt);
    if (p.rallyBuffTimer > 0) p.rallyBuffTimer = Math.max(0, p.rallyBuffTimer - dt);
    if (p.unstoppableTimer > 0) {
      p.unstoppableTimer = Math.max(0, p.unstoppableTimer - dt);
      p.iFrameTimer = Math.max(p.iFrameTimer, 0.1);
    }

    if (p.reloading) {
      const reloadDur = p.reloadDuration || (p.activeWeapon === 'sniper' ? 1.45 : 1.05);
      const prevProg = 1 - Math.max(0, p.reloadTimer / reloadDur);
      p.reloadTimer -= dt;
      const nextProg = 1 - Math.max(0, p.reloadTimer / reloadDur);
      const magMoment = p.isDryReload ? 0.62 : 0.74;
      if (prevProg < magMoment && nextProg >= magMoment) {
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.055);
      } else if (p.isDryReload && prevProg < 0.845 && nextProg >= 0.845) {
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.048);
      }
      if (p.reloadTimer <= 0) {
        p.finishReload();
      }
    }

    if (p.medkitTimer > 0) {
      p.medkitTimer -= dt;
      if (p.medkitTimer <= 0) {
        p.medkits = Math.max(0, p.medkits - 1);
        const healAmt = Math.min(95, p.maxHp - p.hp);
        p.hp = Math.min(p.maxHp, p.hp + 95);
        audioEngine.playPickup();
        this.emitFloatingNumber(p.pos.x, p.pos.y + 1.8, p.pos.z, healAmt, false, false, true);
        this.showPrompt('Medkit Applied (+95 HP)', 1.6);
      }
    }

    if (p.hitStunTimer > 0) {
      p.hitStunTimer -= dt;
      p.action = 'hurt';
    }

    // Synchronize ADS hold state cleanly (automatically pauses during reload/dodge/slide/knife and resumes if RMB held)
    const wantsAds = (this.mouseDownRight || this.gamepadAds) && !this.paused && !this.showFullMap;
    const canAds =
      !p.dead &&
      !p.isParachuting &&
      !p.reloading &&
      p.medkitTimer <= 0 &&
      p.hitStunTimer <= 0 &&
      p.activeWeapon !== 'knife' &&
      p.action !== 'dodge' &&
      p.action !== 'slide' &&
      p.action !== 'block';
    p.isAds = wantsAds && canAds;
    if (p.heroId === 'hawkshot' && p.isAds && !p.grounded && !p.isParachuting) {
      // Hawkshot Passive: Airborne Slow-Motion Aim Focus
      this.timeScale = 0.55;
      this.slowMoTimer = Math.max(this.slowMoTimer, 0.08);
    }

    // Coyote Time (120ms), Jump Buffer (150ms) & Double Jump Execution
    if (p.grounded) {
      p.coyoteTimer = 0.12;
      p.airJumpsLeft = 1;
    } else if (p.coyoteTimer > 0) {
      p.coyoteTimer -= dt;
    }
    if (p.jumpBufferTimer > 0) {
      p.jumpBufferTimer -= dt;
      if (p.coyoteTimer > 0 && !p.isParachuting) {
        p.jumpBufferTimer = 0;
        p.coyoteTimer = 0;
        p.isCrouching = false;
        p.vel.y = 8.6;
        p.grounded = false;
        audioEngine.playJump();
      } else if (!p.grounded && !p.isParachuting && p.wallRunTimer > 0) {
        // Wall-Run Kick Jump!
        p.jumpBufferTimer = 0;
        p.wallRunTimer = 0;
        p.wallRunCooldown = 0.35;
        p.airJumpsLeft = 1;
        p.vel.y = 8.4;
        const sideKickYaw = p.rotY - p.wallRunSide * (Math.PI * 0.45);
        p.vel.x = Math.sin(sideKickYaw) * 9.5;
        p.vel.z = Math.cos(sideKickYaw) * 9.5;
        this.particles.emitDust(p.pos.x, p.pos.y + 0.4, p.pos.z, 7);
        audioEngine.playJump();
        this.showPrompt('WALL KICK!', 0.9);
      } else if (!p.grounded && !p.isParachuting && p.airJumpsLeft > 0 && p.stamina >= 10) {
        p.jumpBufferTimer = 0;
        p.airJumpsLeft = 0;
        p.stamina -= 10;
        p.isCrouching = false;
        p.vel.y = 7.9;
        this.particles.emitDust(p.pos.x, p.pos.y + 0.15, p.pos.z, 6);
        audioEngine.playJump();
      }
    }

    // Continuous rifle fire while holding Left Click
    if (this.mouseDownLeft && !this.paused && this.cutsceneMode === 'none' && p.activeWeapon !== 'knife') {
      this.firePlayerWeapon();
    }

    const { x: ix, z: iz, sprint, blocking } = this.getMovementAxes();

    // Action timers (3-hit melee combo / heavy melee / special / grab / dodge / slide / gunfire recoil pose)
    const isMeleeLight =
      p.activeWeapon === 'knife' &&
      (p.action === 'light1' || p.action === 'light2' || p.action === 'light3');
    const isMeleeOrDodge =
      isMeleeLight ||
      p.action === 'heavy' ||
      p.action === 'special' ||
      p.action === 'grab' ||
      p.action === 'dodge' ||
      p.action === 'slide';
    const isGunPose = !isMeleeLight && (p.action === 'light1' || p.action === 'light2');

    if (isMeleeOrDodge) {
      p.actionTimer += dt;

      if (!p.hasDealtHitThisSwing && p.action !== 'dodge' && p.action !== 'slide') {
        const hitMoment =
          p.action === 'heavy' ? 0.52 : p.action === 'special' ? 0.25 : 0.42;
        if (p.actionTimer >= p.actionDuration * hitMoment) {
          p.hasDealtHitThisSwing = true;
          this.performPlayerHitCheck(p.action);
        }
      }

      if (p.actionTimer >= p.actionDuration) {
        p.action = p.action === 'slide' ? 'crouch' : 'idle';
        // Flush buffered combat input cleanly on action recovery
        if (this.bufferedAction && this.bufferedAction.expiresAt >= this.elapsedTime) {
          const next = this.bufferedAction.kind;
          this.bufferedAction = null;
          this.triggerPlayerAction(next);
        } else {
          this.bufferedAction = null;
        }
      }
    } else if (isGunPose) {
      p.actionTimer += dt;
      if (p.actionTimer >= p.actionDuration) {
        p.action = 'idle';
      }
    }

    // Stamina regen, Block Recovery Cancel & 150ms Parry Window
    const canCancelIntoBlock =
      !isMeleeOrDodge ||
      (p.action !== 'dodge' && p.actionTimer >= p.actionDuration * 0.52);
    const isBlocking = blocking && canCancelIntoBlock && p.hitStunTimer <= 0 && p.stamina > 2 && !p.isParachuting;
    if (isBlocking) {
      if (p.action !== 'block') {
        p.parryWindowTimer = 0.15;
      }
      p.action = 'block';
      p.stamina = Math.max(0, p.stamina - 8 * dt);
    } else if (!isMeleeOrDodge) {
      const regen = sprint && !p.isCrouching && !p.isAds && (ix !== 0 || iz !== 0) ? -10 : 26;
      p.stamina = THREE.MathUtils.clamp(p.stamina + regen * dt, 0, p.maxStamina);
    }

    // Dual-Mode Tactical Locomotion:
    // - Combat / ADS / Firing / FPS: strafe & face camera aim downrange
    // - Free Exploration / Sprinting in TPS: smoothly turn into actual travel vector (no moonwalking!)
    const canMove = !isMeleeOrDodge && p.hitStunTimer <= 0;
    const heroDef = getHeroDef(p.heroId);
    const speedBoost =
      heroDef.gameplay.moveSpeedMult *
      (p.lastStandTimer > 0 ? 1.25 : 1.0) *
      (p.rallyBuffTimer > 0 ? 1.2 : 1.0);
    if (sprint && p.isCrouching && p.action !== 'slide') p.isCrouching = false;

    const maxMoveSpeed = p.isParachuting
      ? 14.5
      : (isBlocking
          ? 2.8
          : p.isAds
            ? 3.4
            : p.isCrouching
              ? 3.8
              : sprint && p.stamina > 5
                ? 9.4
                : 6.2) * speedBoost;

    const sinY = Math.sin(this.camYaw);
    const cosY = Math.cos(this.camYaw);
    const moveWorldX = ix * cosY + iz * sinY;
    const moveWorldZ = -ix * sinY + iz * cosY;
    const combatAimLock = p.isAds || this.mouseDownLeft || isGunPose || isBlocking || this.cameraMode === 'fps';

    const traction = this.currentMapDef.hasIceTraction ? 3.2 : p.isParachuting ? 4.5 : 20.0;
    if (canMove && (Math.abs(ix) > 0.05 || Math.abs(iz) > 0.05)) {
      const targetVx = moveWorldX * maxMoveSpeed;
      const targetVz = moveWorldZ * maxMoveSpeed;
      p.vel.x = THREE.MathUtils.lerp(p.vel.x, targetVx, Math.min(1, dt * traction));
      p.vel.z = THREE.MathUtils.lerp(p.vel.z, targetVz, Math.min(1, dt * traction));

      const desiredYaw = combatAimLock
        ? this.camYaw + Math.PI
        : Math.atan2(moveWorldX, moveWorldZ);
      if (!this.altFreeLook || combatAimLock) {
        let diff = desiredYaw - p.rotY;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        p.rotY += diff * Math.min(1, dt * (combatAimLock ? 20 : 13));
        p.bodyLeanZ = THREE.MathUtils.lerp(
          p.bodyLeanZ,
          THREE.MathUtils.clamp(-diff * 0.16, -0.18, 0.18),
          Math.min(1, dt * 10)
        );
      }

      if (!isBlocking && p.grounded && !isGunPose) {
        p.action = p.isCrouching ? 'crouch' : sprint ? 'run' : 'walk';
        p.footstepTimer -= dt;
        if (p.footstepTimer <= 0) {
          p.footstepTimer = p.isCrouching ? 0.46 : sprint ? 0.24 : 0.35;
          let stepSurface: FootstepSurface = this.currentMapDef.hasIceTraction
            ? 'ice'
            : this.currentMapDef.theme === 'battleship'
              ? 'wood'
              : 'stone';
          if (this.openWorld) {
            const terrainY = getOpenWorldTerrainHeight(p.pos.x, p.pos.z);
            const onStructure = p.pos.y > terrainY + 0.35;
            if (p.pos.y < 0.08 && !onStructure) {
              stepSurface = 'water';
            } else if (onStructure) {
              const distFactory = Math.hypot(p.pos.x - 64, p.pos.z - 14);
              const distMil = Math.hypot(p.pos.x - 10, p.pos.z + 70);
              stepSurface = distFactory < 26 || distMil < 26 ? 'metal' : 'wood';
            } else if (terrainY < 1.25) {
              stepSurface = 'sand';
            } else {
              stepSurface = 'grass';
            }
          }
          this.audioManager.playFootstepSurface(p.pos, stepSurface);
        }
      }
    } else if (!isMeleeOrDodge) {
      const decel = this.currentMapDef.hasIceTraction ? 1.8 : 16.0;
      p.vel.x = THREE.MathUtils.lerp(p.vel.x, 0, Math.min(1, dt * decel));
      p.vel.z = THREE.MathUtils.lerp(p.vel.z, 0, Math.min(1, dt * decel));
      p.bodyLeanZ = THREE.MathUtils.lerp(p.bodyLeanZ, 0, Math.min(1, dt * 12));
      if (!this.altFreeLook) {
        const desiredYaw = this.camYaw + Math.PI;
        let diff = desiredYaw - p.rotY;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        if (combatAimLock) {
          p.rotY += diff * Math.min(1, dt * 18);
        } else if (p.activeWeapon !== 'knife' && Math.abs(diff) > 0.65) {
          // Smoothly pivot lower body when camera turns past 37-deg upper-body IK deadzone
          const excess = diff - Math.sign(diff) * 0.65;
          p.rotY += excess * Math.min(1, dt * 10);
        }
      }
      if (!isBlocking && p.grounded && p.hitStunTimer <= 0 && !isGunPose) {
        p.action = p.isCrouching ? 'crouch' : 'idle';
      }
    } else if (p.action === 'slide') {
      p.vel.x *= Math.pow(0.18, dt);
      p.vel.z *= Math.pow(0.18, dt);
      p.bodyLeanZ = 0;
    } else if (p.action === 'dodge') {
      p.vel.x *= Math.pow(0.25, dt);
      p.vel.z *= Math.pow(0.25, dt);
    } else {
      p.vel.x *= Math.pow(0.05, dt);
      p.vel.z *= Math.pow(0.05, dt);
    }

    // Wind & Battleship Deck tilt forces
    if (this.builtMap) {
      if (this.currentMapDef.hasWindGusts) {
        p.vel.x += this.builtMap.windVector.x * dt * 4.5;
        p.vel.z += this.builtMap.windVector.y * dt * 4.5;
      }
      if (this.currentMapDef.hasRockingDeck) {
        p.vel.x += Math.sin(this.builtMap.deckTiltZ) * 14 * dt;
        p.vel.z -= Math.sin(this.builtMap.deckTiltX) * 14 * dt;
      }
    }

    // Gravity / Hero Thruster Flight / Parachute Glide / Terrain Surface Physics
    const heroCanFly = heroDef.canFly;
    const holdingSpace = this.keys.has(this.settings.keyBindings.jump);
    const holdingDescend = this.keys.has(this.settings.keyBindings.crouch);
    if (p.grounded) {
      p.isFlying = false;
      p.flightFuel = Math.min(p.flightMaxFuel, p.flightFuel + dt * 1.4);
    } else if (heroCanFly && !p.isParachuting && holdingSpace && p.flightFuel > 0.05) {
      p.isFlying = true;
      p.flightFuel = Math.max(0, p.flightFuel - dt);
      p.vel.y = holdingDescend ? -3.5 : 3.2;
      p.action = 'jump';
      if (Math.random() < 0.35) {
        this.particles.emitHitSparks(p.pos.x, p.pos.y + 0.4, p.pos.z, p.heroId === 'forge_x' ? 0x38bdf8 : 0x60a5fa, 2);
      }
    } else {
      p.isFlying = false;
    }

    if (p.isParachuting) {
      p.vel.y = -11.5;
      p.grounded = false;
      p.action = 'jump';
    } else if (!p.grounded && !p.isFlying) {
      if (p.wallRunTimer > 0) {
        // Reduced gravity & wall lean while wall-running
        p.vel.y = Math.max(p.vel.y - 4.2 * dt, -1.6);
        p.bodyLeanZ = THREE.MathUtils.lerp(p.bodyLeanZ, 0.24 * p.wallRunSide, Math.min(1, dt * 14));
      } else {
        p.vel.y -= 22 * dt;
      }
      if (p.action === 'idle' || p.action === 'walk' || p.action === 'run') {
        p.action = 'jump';
      }
    }

    p.pos.x += p.vel.x * dt;
    p.pos.y += p.vel.y * dt;
    p.pos.z += p.vel.z * dt;

    let groundY = 0;
    const horizSpdNow = Math.hypot(p.vel.x, p.vel.z);
    if (this.openWorld) {
      // Clamp player to island ocean perimeter
      const dIsland = Math.hypot(p.pos.x, p.pos.z);
      if (dIsland > this.openWorld.islandRadius) {
        p.pos.x = (p.pos.x / dIsland) * this.openWorld.islandRadius;
        p.pos.z = (p.pos.z / dIsland) * this.openWorld.islandRadius;
      }
      const preWx = p.pos.x;
      const preWz = p.pos.z;
      const [rx, rz] = this.openWorld.resolveXZCollision(p.pos.x, p.pos.y, p.pos.z, 0.52);
      p.pos.x = rx;
      p.pos.z = rz;

      // Wall-run detection along building walls
      const pushX = rx - preWx;
      const pushZ = rz - preWz;
      if (
        !p.grounded &&
        !p.isParachuting &&
        !p.isFlying &&
        p.wallRunCooldown <= 0 &&
        horizSpdNow > 4.6 &&
        p.vel.y > -4.8 &&
        Math.hypot(pushX, pushZ) > 0.012
      ) {
        p.wallRunTimer = 0.22;
        const cross = Math.sin(p.rotY) * pushZ - Math.cos(p.rotY) * pushX;
        p.wallRunSide = cross >= 0 ? 1 : -1;
      }

      // Ledge Grab & Vault Mantle onto Open-World roofs / containers
      if (
        !p.grounded &&
        !p.isParachuting &&
        p.mantleCooldown <= 0 &&
        p.vel.y > -6.5 &&
        (holdingSpace || p.jumpBufferTimer > 0 || Math.hypot(ix, iz) > 0.2)
      ) {
        const ledge = this.openWorld.findClimbableLedge(p.pos.x, p.pos.y, p.pos.z, 0.68);
        if (ledge) {
          p.pos.y = ledge.topY + 0.06;
          p.vel.y = 1.6;
          p.grounded = true;
          p.wallRunTimer = 0;
          p.airJumpsLeft = 1;
          p.mantleCooldown = 0.55;
          p.jumpBufferTimer = 0;
          this.particles.emitDust(p.pos.x, ledge.topY + 0.05, p.pos.z, 7);
          audioEngine.playJump();
          this.showPrompt('LEDGE MANTLE!', 1.0);
        }
      }

      // Auto step-up for smooth curbs/stairs/dock lips up to 0.55m
      const stepSurface = Math.max(-0.25, this.openWorld.getSurfaceHeightAt(p.pos.x, p.pos.z, p.pos.y + 0.55));
      if (p.grounded && stepSurface > p.pos.y && stepSurface - p.pos.y <= 0.55) {
        p.pos.y = THREE.MathUtils.lerp(p.pos.y, stepSurface, Math.min(1, dt * 22));
      }

      groundY = Math.max(-0.25, this.openWorld.getSurfaceHeightAt(p.pos.x, p.pos.z, p.pos.y));
      if (p.pos.y <= groundY + 0.06 && p.vel.y <= 0) {
        p.pos.y = groundY;
        p.vel.y = 0;
        p.grounded = true;
        p.wallRunTimer = 0;
        if (p.isParachuting) {
          p.isParachuting = false;
          if (this.playerParachuteMesh) {
            p.visual.root.remove(this.playerParachuteMesh);
            this.playerParachuteMesh = null;
          }
          this.particles.emitDust(p.pos.x, p.pos.y, p.pos.z, 10);
          this.showPrompt('Landed! Loot buildings, eliminate rivals, stay inside Safe Zone', 4.0);
        }
      } else if (p.pos.y > groundY + 0.35 && !p.isParachuting) {
        p.grounded = false;
      }
    } else if (this.builtMap) {
      if (p.pos.y <= 0 && p.ringOutCooldown <= 0) {
        const distFromCenter = Math.hypot(p.pos.x, p.pos.z);
        if (!this.currentMapDef.hasWalls && distFromCenter > this.builtMap.currentSafeRadius) {
          p.grounded = false;
          if (p.pos.y < -5.5) {
            this.handleRingOut(p);
          }
        } else {
          p.pos.y = 0;
          p.vel.y = 0;
          p.grounded = true;
          p.wallRunTimer = 0;
        }
      }
      this.constrainPositionToArena(p.pos, 0.55);
      // Wall-run along arena perimeter wall when airborne
      if (
        this.currentMapDef.hasWalls &&
        !p.grounded &&
        !p.isFlying &&
        p.wallRunCooldown <= 0 &&
        horizSpdNow > 4.6 &&
        p.vel.y > -4.8 &&
        Math.hypot(p.pos.x, p.pos.z) >= this.builtMap.arenaRadius - 0.85
      ) {
        p.wallRunTimer = 0.22;
        const cross = Math.sin(p.rotY) * (-p.pos.z) - Math.cos(p.rotY) * (-p.pos.x);
        p.wallRunSide = cross >= 0 ? 1 : -1;
      }
    }

    if (this.gameMode === 'coop') {
      for (const rp of this.remotePlayers.values()) {
        if (rp.dead && rp.revivesLeft > 0 && rp.pos.distanceTo(p.pos) < 3.0) {
          this.showPrompt(`Press F to revive ${rp.name}`, 0.25);
        }
      }
    }

    p.aimPitch = this.camPitch;
    this.updateCrosshairAimTarget(p, p.activeWeapon === 'sniper' ? 185 : 120);
    const hideForScope = p.isAds && p.activeWeapon === 'sniper';
    p.visual.root.visible = this.cameraMode === 'tps' && !hideForScope;
    p.updateVisual(dt, groundY, this.groundSamplerFn, 0);

    // Update 1st-person hands + weapon viewmodel via IK & spring kinematics
    if (this.fpRig) {
      this.fpRig.root.visible = this.cameraMode === 'fps' && !p.dead && !hideForScope;
      if (p.muzzleFlashTimer <= 0) this.fpRig.muzzleFlash.visible = false;
      const reloadDur = p.reloadDuration || (p.activeWeapon === 'sniper' ? 1.45 : 1.05);
      updateFirstPersonRigIK(this.fpRig, {
        dt,
        animTime: p.animTime,
        horizSpeed: Math.hypot(p.vel.x, p.vel.z),
        grounded: p.grounded,
        isAds: p.isAds,
        isSprinting: p.action === 'run' && !p.isAds && p.activeWeapon !== 'knife',
        isCrouching: p.isCrouching,
        reloading: p.reloading,
        reloadProgress: p.reloading ? 1 - Math.max(0, p.reloadTimer / reloadDur) : 0,
        isDryReload: p.isDryReload,
        weaponSlot: p.activeWeapon,
      });
    }
  }

  private handleRingOut(p: PlayerEntity) {
    if (this.gameMode === 'coop' && this.remotePlayers.size > 0 && p.revivesLeft > 0) {
      p.revivesLeft--;
      p.hp = Math.round(p.maxHp * 0.6);
      p.pos.set(0, 2.5, 4);
      p.vel.set(0, 0, 0);
      p.iFrameTimer = 1.5;
      p.ringOutCooldown = 0.5;
      this.showPrompt(`Ring Out! Respawned (${p.revivesLeft} revives left)`, 3.0);
    } else if (this.gameMode === 'versus') {
      p.hp = 0;
      p.dead = true;
      this.finishMatch(false);
    } else {
      // Instant fail in solo on Sky Temple / edge fall!
      p.hp = 0;
      p.dead = true;
      this.finishMatch(false);
    }
  }

  private constrainPositionToArena(pos: THREE.Vector3, entityRadius: number) {
    if (!this.builtMap) return;
    if (this.currentMapDef.hasWalls) {
      const maxR = this.builtMap.arenaRadius - entityRadius;
      const d = Math.hypot(pos.x, pos.z);
      if (d > maxR && d > 0.001) {
        pos.x = (pos.x / d) * maxR;
        pos.z = (pos.z / d) * maxR;
      }
    }

    for (const pil of this.builtMap.pillars) {
      const dx = pos.x - pil.x;
      const dz = pos.z - pil.z;
      const d = Math.hypot(dx, dz);
      const minD = pil.radius + entityRadius;
      if (d < minD && d > 0.001) {
        pos.x = pil.x + (dx / d) * minD;
        pos.z = pil.z + (dz / d) * minD;
      }
    }
  }

  private performPlayerHitCheck(action: PlayerEntity['action']) {
    const p = this.localPlayer;
    if (!p || (!this.builtMap && !this.openWorld)) return;

    const isSpecial = action === 'special';
    const isHeavy = action === 'heavy' || action === 'light3';
    const isGrab = action === 'grab';

    const reach = isSpecial ? 4.8 : isHeavy ? 3.2 : 2.65;
    const arcCos = isSpecial ? -1.0 : 0.15;
    const baseDmg =
      action === 'special'
        ? 78
        : action === 'heavy'
          ? 44
          : action === 'light3'
            ? 32
            : action === 'grab'
              ? 26
              : 18;
    const heroDef = getHeroDef(p.heroId);
    const rageBonus = p.heroId === 'titan_rage' ? 1 + (1 - p.hp / Math.max(1, p.maxHp)) * 0.55 : 1.0;
    const rallyBonus = p.rallyBuffTimer > 0 ? 1.4 : 1.0;
    const unstoppableBonus = p.unstoppableTimer > 0 ? 1.55 : 1.0;
    const dmgMult =
      heroDef.gameplay.powerMult *
      rageBonus *
      rallyBonus *
      unstoppableBonus *
      (p.lastStandTimer > 0 ? 1.35 : 1.0);
    const finalDmg = Math.round(baseDmg * dmgMult);

    const fwdX = Math.sin(p.rotY);
    const fwdZ = Math.cos(p.rotY);
    let landedAny = false;

    // 1. Check destructibles
    if (this.builtMap) {
      for (const d of this.builtMap.destructibles) {
        if (d.destroyed) continue;
        const dist = Math.hypot(d.x - p.pos.x, d.z - p.pos.z);
        if (dist <= reach + d.radius) {
          d.hp -= finalDmg;
          this.particles.emitHitSparks(d.x, 0.7, d.z, 0xd97706, 10);
          this.audioManager.playWeaponImpact({
            pos: { x: d.x, y: 0.7, z: d.z },
            weapon: isHeavy || isSpecial ? 'heavy_melee' : 'knife',
            surface: 'wood',
            damageType: this.getActiveWeaponElement(isHeavy || isSpecial),
          });
          if (d.hp <= 0) {
            d.destroyed = true;
            d.mesh.visible = false;
            this.audioManager.playWeaponImpact({
              pos: { x: d.x, y: 0.6, z: d.z },
              weapon: 'explosion',
              surface: 'wood',
              volume: 0.75,
            });
            this.particles.emitDebrisBurst(d.x, 0.35, d.z, 0x92400e, 14);
            this.particles.emitImpactDecal(d.x, 0, d.z, 0x1c1917, 0.95);
            this.spawnTemporaryPickup(d.x, d.z, Math.random() > 0.4 ? 'health' : 'energy');
          }
        }
      }
    }

    const damageType = this.getActiveWeaponElement(isHeavy || isSpecial);

    // 2. Check enemies
    for (const e of this.enemies) {
      if (e.aiState === 'dead') continue;
      const dx = e.pos.x - p.pos.x;
      const dz = e.pos.z - p.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > reach + e.hitRadius) continue;

      if (!isSpecial && dist > 0.01) {
        const dot = (dx / dist) * fwdX + (dz / dist) * fwdZ;
        if (dot < arcCos) continue;
      }

      landedAny = true;
      const knockX = dist > 0.01 ? dx / dist : fwdX;
      const knockZ = dist > 0.01 ? dz / dist : fwdZ;

      const meleeWeaponKind: WeaponImpactKind = isHeavy || isSpecial ? 'heavy_melee' : 'knife';
      if (networkManager.isHost()) {
        this.applyDamageToEnemy(e, finalDmg, isHeavy || isSpecial, isGrab, knockX, knockZ, true, damageType, meleeWeaponKind);
      } else {
        networkManager.sendEnemyHitRequest({
          enemyId: e.id,
          damage: finalDmg,
          heavy: isHeavy || isSpecial,
          isGrab,
          knockX,
          knockZ,
          damageType,
        });
        this.audioManager.playWeaponImpact({
          pos: { x: e.pos.x, y: e.pos.y + 1.1, z: e.pos.z },
          weapon: meleeWeaponKind,
          surface: 'flesh',
          damageType,
          isCrit: isHeavy || isSpecial,
        });
        this.particles.emitElementalBurst(e.pos.x, e.pos.y + 1.1, e.pos.z, damageType, isHeavy || isSpecial, e.pos.y);
        this.emitEnemyBloodImpact(
          e,
          knockX,
          knockZ,
          finalDmg,
          isHeavy || isSpecial || isGrab,
          e.hp - finalDmg <= 0,
          damageType
        );
        this.registerComboHit(finalDmg, e.pos.x, e.pos.y + 1.8, e.pos.z, isHeavy || isSpecial, false, damageType);
      }
    }

    // 3. Versus PvP hit check
    if (this.gameMode === 'versus') {
      for (const rp of this.remotePlayers.values()) {
        if (rp.dead) continue;
        const dx = rp.pos.x - p.pos.x;
        const dz = rp.pos.z - p.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= reach + 0.8) {
          const dot = dist > 0.01 ? (dx / dist) * fwdX + (dz / dist) * fwdZ : 1;
          if (isSpecial || dot >= arcCos) {
            landedAny = true;
            const kx = (dx / Math.max(0.1, dist)) * (isHeavy ? 9 : 4);
            const kz = (dz / Math.max(0.1, dist)) * (isHeavy ? 9 : 4);
            networkManager.sendPvpHit({
              targetId: rp.id,
              damage: finalDmg,
              knockback: [kx, 0, kz],
              heavy: isHeavy || isSpecial,
            });
            this.particles.emitElementalBurst(rp.pos.x, rp.pos.y + 1.1, rp.pos.z, damageType, isHeavy || isSpecial, rp.pos.y);
            this.registerComboHit(finalDmg, rp.pos.x, rp.pos.y + 1.8, rp.pos.z, isHeavy, false, damageType);
          }
        }
      }
    }

    if (landedAny && (isHeavy || isSpecial)) {
      if (this.settings.hitStopEnabled) {
        this.hitStopTimer = isSpecial ? 0.085 : 0.055;
      }
      this.cameraZoomImpulse = 0.85;
      this.chromaticImpulse = Math.max(this.chromaticImpulse, isSpecial ? 0.72 : 0.35);
      this.triggerScreenShake({
        damage: finalDmg,
        damageType,
        isHeavy: true,
      });
      this.triggerGamepadHaptic(isSpecial ? 160 : 95, 0.4, isSpecial ? 0.85 : 0.55);
    }
  }

  private bloodSurfaceCtx: BloodSurfaceContext = {
    openWorld: null,
    builtMap: null,
    hasArenaWalls: false,
    getTerrainHeight: getOpenWorldTerrainHeight,
  };

  private emitEnemyBloodImpact(
    e: EnemyEntity,
    dirX: number,
    dirZ: number,
    damage: number,
    isHeavy: boolean,
    isKill: boolean,
    damageType: DamageType = 'physical',
    hitY?: number
  ) {
    if (e.type === 'dummy') return;
    let dx = dirX;
    let dz = dirZ;
    if (Math.hypot(dx, dz) < 0.001) {
      if (this.localPlayer) {
        dx = e.pos.x - this.localPlayer.pos.x;
        dz = e.pos.z - this.localPlayer.pos.z;
      } else {
        const a = Math.random() * Math.PI * 2;
        dx = Math.cos(a);
        dz = Math.sin(a);
      }
    }
    this.bloodSurfaceCtx.openWorld = this.openWorld;
    this.bloodSurfaceCtx.builtMap = this.builtMap;
    this.bloodSurfaceCtx.hasArenaWalls = this.currentMapDef.hasWalls;

    this.bloodDecals.projectEnemyImpact({
      impactX: e.pos.x,
      impactY: hitY ?? e.pos.y + 1.05 * e.visual.baseScale,
      impactZ: e.pos.z,
      dirX: dx,
      dirY: isHeavy ? 0.14 : -0.06,
      dirZ: dz,
      damage,
      isHeavy,
      isKill,
      damageType,
      ctx: this.bloodSurfaceCtx,
    });
  }

  private applyDamageToEnemy(
    e: EnemyEntity,
    rawDmg: number,
    heavy: boolean,
    isGrab: boolean,
    knockX: number,
    knockZ: number,
    isLocalAttacker: boolean,
    damageType: DamageType = 'physical',
    weaponKind?: WeaponImpactKind
  ) {
    // Shielded Guard frontal block check
    let blocked = false;
    if (e.type === 'shield_guard' && !isGrab && e.aiState !== 'stunned' && e.aiState !== 'attack') {
      const eFwdX = Math.sin(e.rotY);
      const eFwdZ = Math.cos(e.rotY);
      const hitFromFront = eFwdX * -knockX + eFwdZ * -knockZ > 0.2;
      if (hitFromFront) blocked = true;
    }

    // Grab breaks shield guard!
    if (isGrab && e.type === 'shield_guard') {
      e.stunTimer = 1.6;
      e.aiState = 'stunned';
      blocked = false;
    }

    const isAirJuggle = !blocked && e.pos.y > 0.38 && !e.isElevated && !e.isBoss;
    let actualDmg = blocked ? Math.max(3, Math.round(rawDmg * 0.2)) : rawDmg;
    if (isAirJuggle) {
      e.juggleCount++;
      actualDmg = Math.round(actualDmg * 1.25);
      e.vel.y = Math.max(e.vel.y, 4.9);
      if (isLocalAttacker) {
        this.showPrompt(`AIR JUGGLE x${e.juggleCount}! (+25% DMG)`, 1.1);
      }
    }

    if (e.type !== 'dummy') {
      e.hp = Math.max(0, e.hp - actualDmg);
    }
    e.hitElement = blocked ? 'physical' : damageType;
    e.hitFlashTimer = 0.14;

    if (!blocked) {
      if (damageType === 'fire') {
        e.burnTimer = Math.max(e.burnTimer, 2.7);
      } else if (damageType === 'ice') {
        e.chillTimer = Math.max(e.chillTimer, 3.2);
      } else if (damageType === 'shock') {
        e.shockTimer = Math.max(e.shockTimer, 2.2);
        if (heavy || isAirJuggle) {
          let nearest: EnemyEntity | null = null;
          let bestDistSq = 20.25; // 4.5m chain arc radius
          for (const other of this.enemies) {
            if (other === e || other.aiState === 'dead') continue;
            const dSq = other.pos.distanceToSquared(e.pos);
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              nearest = other;
            }
          }
          if (nearest) {
            this.particles.emitLightningArc(
              e.pos.x,
              e.pos.y + 1.1,
              e.pos.z,
              nearest.pos.x,
              nearest.pos.y + 1.1,
              nearest.pos.z,
              0x38bdf8
            );
            const arcDmg = Math.max(8, Math.round(actualDmg * 0.35));
            if (nearest.type !== 'dummy') {
              nearest.hp = Math.max(0, nearest.hp - arcDmg);
            }
            nearest.hitElement = 'shock';
            nearest.hitFlashTimer = 0.12;
            nearest.shockTimer = Math.max(nearest.shockTimer, 1.4);
            this.particles.emitElementalBurst(nearest.pos.x, nearest.pos.y + 1.0, nearest.pos.z, 'shock', false, nearest.pos.y);
            this.emitEnemyBloodImpact(
              nearest,
              nearest.pos.x - e.pos.x,
              nearest.pos.z - e.pos.z,
              arcDmg,
              false,
              nearest.hp <= 0,
              'shock'
            );
            this.audioManager.playWeaponImpact({
              pos: { x: nearest.pos.x, y: nearest.pos.y + 1.1, z: nearest.pos.z },
              weapon: 'lightning',
              surface: 'flesh',
              damageType: 'shock',
              volume: 0.78,
            });
            if (isLocalAttacker) {
              this.emitFloatingNumber(nearest.pos.x, nearest.pos.y + 1.85, nearest.pos.z, arcDmg, false, false, false, 'shock');
            }
            if (nearest.hp <= 0 && nearest.type !== 'dummy') {
              this.handleEnemyDefeated(nearest, isLocalAttacker);
            }
          }
        }
      }
    }

    if (isLocalAttacker) {
      this.registerComboHit(
        actualDmg,
        e.pos.x,
        e.pos.y + 1.85,
        e.pos.z,
        (heavy || isAirJuggle) && !blocked,
        blocked,
        blocked ? 'physical' : damageType
      );
    }

    this.audioManager.playWeaponImpact({
      pos: { x: e.pos.x, y: e.pos.y + 1.1, z: e.pos.z },
      weapon: weaponKind ?? (heavy || isAirJuggle ? 'heavy_melee' : 'rifle'),
      surface: blocked ? 'armor' : 'flesh',
      damageType,
      isCrit: (heavy || isAirJuggle) && !blocked,
      blocked,
    });
    if (blocked) {
      this.particles.emitHitSparks(e.pos.x, e.pos.y + 1.1, e.pos.z, 0x94a3b8, 8);
    } else {
      this.particles.emitElementalBurst(e.pos.x, e.pos.y + 1.1, e.pos.z, damageType, heavy || isAirJuggle, e.pos.y);
      this.emitEnemyBloodImpact(
        e,
        knockX,
        knockZ,
        actualDmg,
        heavy || isGrab || isAirJuggle,
        e.hp <= 0,
        damageType
      );
      if (isLocalAttacker) {
        this.triggerScreenShake({
          damage: actualDmg,
          damageType,
          isHeavy: heavy || isGrab || isAirJuggle,
          sourcePos: e.pos,
        });
      }
    }

    // Knockback, Launchers, Grab Throws & hit-stun (unless superArmor against light hit)
    const kb = blocked ? 2.5 : isGrab ? 14.0 : heavy ? 8.2 : 3.2;
    if (!e.isElevated) {
      if (isGrab && !e.isBoss) {
        e.vel.x = knockX * kb;
        e.vel.z = knockZ * kb;
        e.vel.y = Math.max(e.vel.y, 4.4);
        if (isLocalAttacker) {
          this.showPrompt('GRAB THROW!', 1.1);
        }
      } else {
        e.vel.x += knockX * kb;
        e.vel.z += knockZ * kb;
        if (heavy && !blocked && !e.isBoss && e.pos.y <= 0.38) {
          e.vel.y = Math.max(e.vel.y, 6.9);
        }
      }
    }

    if ((!e.superArmor || heavy || isGrab || isAirJuggle) && !blocked && e.type !== 'dummy') {
      e.stunTimer = Math.max(e.stunTimer, isGrab ? 1.1 : heavy ? 0.52 : 0.28);
      e.aiState = 'stunned';
      e.action = 'hurt';
      if (e.hp > 0) {
        this.audioManager.playEnemyGrunt({
          enemyId: e.id,
          enemyType: e.type,
          pos: e.pos,
          kind: 'hurt',
        });
      }
    }

    // Warlord Ultimate interruption
    if (e.type === 'warlord' && e.bossAttackKind === 'ultimate' && e.bossUltimateCharge > 0 && heavy) {
      e.bossUltimateCharge = Math.max(0, e.bossUltimateCharge - 0.22);
    }

    // Check death
    if (e.hp <= 0 && e.type !== 'dummy') {
      this.handleEnemyDefeated(e, isLocalAttacker);
    }
  }

  private handleEnemyDefeated(e: EnemyEntity, isLocalAttacker: boolean) {
    if (e.aiState === 'dead') return;
    e.aiState = 'dead';
    e.action = 'dead';
    this.audioManager.playEnemyGrunt({
      enemyId: e.id,
      enemyType: e.type,
      pos: e.pos,
      kind: 'death',
    });
    this.score += e.isBoss ? 1500 : e.isElite ? 350 : 120;
    if (this.localPlayer && isLocalAttacker) {
      this.localPlayer.kills++;
      if (this.openWorld || this.freeForAllBots) {
        const weaponLabel =
          this.localPlayer.activeWeapon === 'sniper'
            ? 'AWM'
            : this.localPlayer.activeWeapon === 'knife'
              ? 'Blade'
              : 'M416';
        this.pushKillFeed(this.localPlayer.name, e.name, weaponLabel, true);
      }
    }
    if (this.openWorld && e.type !== 'dummy') {
      this.openWorld.spawnDeathLoot(e.pos.x, e.pos.z);
    }

    // Map 9/10 heal on elite kill
    if (this.currentMapDef.pickupFrequency === 'kill_only' && (e.isElite || e.isBoss) && this.localPlayer) {
      this.localPlayer.hp = Math.min(this.localPlayer.maxHp, this.localPlayer.hp + 35);
      this.emitFloatingNumber(this.localPlayer.pos.x, 2.0, this.localPlayer.pos.z, 35, false, false, true);
      audioEngine.playPickup();
    }

    // Map 10 Warlord final blow slow-motion + victory cutscene!
    if (e.type === 'warlord') {
      this.timeScale = 0.25;
      this.slowMoTimer = 1.6;
      this.particles.emitSpecialBurst(e.pos.x, e.pos.y + 1, e.pos.z, 0xf59e0b);
      audioEngine.playVictory();
      setTimeout(() => {
        if (this.inMatch && !this.matchEnded) {
          this.cutsceneMode = 'victory';
          this.cutsceneTimer = 3.5;
          if (this.bokehPass) this.bokehPass.enabled = true;
        }
      }, 1200);
    }
  }

  private updateEnemyElementalStatus(e: EnemyEntity, dt: number): boolean {
    if (e.burnTimer > 0) {
      e.burnTimer = Math.max(0, e.burnTimer - dt);
      e.burnTickAccum += dt;
      if (e.burnTickAccum >= 0.85) {
        e.burnTickAccum = 0;
        const burnDmg = Math.min(18, Math.max(4, Math.round(e.maxHp * 0.04)));
        if (e.type !== 'dummy') {
          e.hp = Math.max(0, e.hp - burnDmg);
        }
        e.hitElement = 'fire';
        e.hitFlashTimer = 0.08;
        this.particles.emitElementalBurst(e.pos.x, e.pos.y + 1.0, e.pos.z, 'fire', false, e.pos.y);
        this.emitFloatingNumber(e.pos.x, e.pos.y + 1.85, e.pos.z, burnDmg, false, false, false, 'fire');
        if (e.hp <= 0 && e.type !== 'dummy') {
          this.handleEnemyDefeated(e, true);
          return true;
        }
      }
    }
    if (e.chillTimer > 0) {
      e.chillTimer = Math.max(0, e.chillTimer - dt);
      if (Math.random() < dt * 3.5) {
        this.particles.emitHitSparks(e.pos.x, e.pos.y + 1.0, e.pos.z, 0x7dd3fc, 2);
      }
    }
    if (e.shockTimer > 0) {
      e.shockTimer = Math.max(0, e.shockTimer - dt);
      if (Math.random() < dt * 4.2) {
        this.particles.emitHitSparks(e.pos.x, e.pos.y + 1.0, e.pos.z, 0xfef08a, 2);
      }
    }
    return false;
  }

  private registerComboHit(
    amount: number,
    wx: number,
    wy: number,
    wz: number,
    isCrit: boolean,
    isBlocked: boolean,
    damageType: DamageType = 'physical'
  ) {
    this.comboCount++;
    this.comboTimer = 2.6;
    if (this.comboCount > this.maxCombo) this.maxCombo = this.comboCount;
    this.score += amount * (1 + Math.floor(this.comboCount / 5));
    if (this.localPlayer) {
      this.localPlayer.energy = Math.min(this.localPlayer.maxEnergy, this.localPlayer.energy + (isCrit ? 14 : 9));
    }
    this.emitFloatingNumber(wx, wy, wz, amount, isCrit, isBlocked, false, damageType);
  }

  private emitFloatingNumber(
    wx: number,
    wy: number,
    wz: number,
    amount: number,
    isCrit: boolean,
    isBlocked: boolean,
    isHeal: boolean,
    damageType: DamageType = 'physical'
  ) {
    _vec3.set(wx, wy, wz).project(this.camera);
    if (_vec3.z > 1) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const sx = (_vec3.x * 0.5 + 0.5) * w;
    const sy = (-_vec3.y * 0.5 + 0.5) * h;
    this.callbacks.onFloatingDamage({
      id: this.nextDamageId++,
      x: sx,
      y: sy,
      amount,
      isCrit,
      isBlocked,
      isHeal,
      damageType,
    });
  }

  public triggerScreenShake(params: {
    damage: number;
    damageType?: DamageType;
    isHeavy?: boolean;
    isIncoming?: boolean;
    sourcePos?: THREE.Vector3;
  }) {
    const isElemental = Boolean(params.damageType && params.damageType !== 'physical');
    const qualifies =
      params.isHeavy ||
      params.isIncoming ||
      params.damage >= 42 ||
      (isElemental && params.damage >= 26);
    if (!qualifies) return;

    const normDmg = THREE.MathUtils.clamp((params.damage - 14) / 140, 0, 1);
    const elemBonus =
      params.damageType === 'shock'
        ? 0.14
        : params.damageType === 'fire'
          ? 0.12
          : params.damageType === 'ice'
            ? 0.1
            : 0;
    const heavyBonus = params.isHeavy ? 0.14 : 0;

    let distAtten = 1.0;
    if (params.sourcePos) {
      const dist = this.camera.position.distanceTo(params.sourcePos);
      distAtten = 1 / (1 + Math.max(0, dist - 6) * 0.045);
    }

    const intensity = THREE.MathUtils.clamp(
      (0.09 + normDmg * 0.56 + heavyBonus + elemBonus) * distAtten,
      0.05,
      0.95
    );
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    if (intensity >= 0.42) {
      this.chromaticImpulse = Math.max(this.chromaticImpulse, Math.min(0.85, intensity * 0.82));
    }
  }

  private applyDamageToLocalPlayer(
    rawDmg: number,
    knockX: number,
    knockZ: number,
    unblockable = false,
    attacker?: EnemyEntity
  ) {
    const p = this.localPlayer;
    if (!p || p.dead) return;

    // Stage C: Perfect Dodge "Focus Time" (1.0s slow-motion if evaded mid-iFrames)
    if (p.iFrameTimer > 0) {
      if ((p.action === 'dodge' || p.action === 'slide') && !p.perfectDodgeTriggeredThisRoll) {
        p.perfectDodgeTriggeredThisRoll = true;
        p.stamina = Math.min(p.maxStamina, p.stamina + 20);
        this.timeScale = 0.42;
        this.slowMoTimer = 1.0;
        this.chromaticImpulse = Math.max(this.chromaticImpulse, 0.42);
        this.particles.emitShockwave(p.pos.x, p.pos.y + 0.9, p.pos.z, 0x38bdf8, 0.35, 2.6, 0.35);
        this.showPrompt('PERFECT DODGE! Focus Time', 1.4);
      }
      return;
    }

    const blocked = p.action === 'block' && !unblockable && p.stamina > 5;
    if (blocked && p.parryWindowTimer > 0) {
      // Stage C: Perfect Block / Parry within 150ms of impact!
      p.parryWindowTimer = 0;
      p.stamina = Math.min(p.maxStamina, p.stamina + 24);
      p.energy = Math.min(p.maxEnergy, p.energy + 18);
      audioEngine.playParry();
      this.particles.emitParryBurst(p.pos.x, p.pos.y + 1.1, p.pos.z);
      if (this.settings.hitStopEnabled) this.hitStopTimer = 0.068;
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.22);
      this.triggerGamepadHaptic(130, 0.55, 0.75);
      if (attacker && attacker.aiState !== 'dead') {
        attacker.stunTimer = Math.max(attacker.stunTimer, 1.6);
        attacker.aiState = 'stunned';
        attacker.action = 'hurt';
        attacker.vel.x -= knockX * 4.5;
        attacker.vel.z -= knockZ * 4.5;
      }
      this.emitFloatingNumber(p.pos.x, p.pos.y + 1.9, p.pos.z, 0, true, true, false);
      this.showPrompt('PERFECT PARRY! +24 Stamina & Stun', 1.4);
      return;
    }

    let dmg = rawDmg;
    if (blocked) {
      dmg = Math.max(2, Math.round(rawDmg * 0.25));
      p.stamina = Math.max(0, p.stamina - 18);
      audioEngine.playHit(false, true);
      this.particles.emitHitSparks(p.pos.x, p.pos.y + 1.1, p.pos.z, 0x38bdf8, 10);
    } else {
      const defMult = getHeroDef(p.heroId).gameplay.defenseMult;
      dmg = Math.max(1, Math.round(rawDmg / Math.max(0.7, defMult)));
      audioEngine.playHit(unblockable, false);
      p.damageFlashTimer = 0.2;
      p.hitStunTimer = unblockable ? 0.42 : 0.24;
      this.chromaticImpulse = Math.max(this.chromaticImpulse, unblockable ? 0.92 : 0.45);
      this.triggerGamepadHaptic(unblockable ? 220 : 110, 0.5, unblockable ? 0.95 : 0.45);
      this.particles.emitHitSparks(p.pos.x, p.pos.y + 1.1, p.pos.z, 0xef4444, 12);
    }

    const finalDmg = blocked ? dmg : p.absorbArmorDamage(dmg);
    if (!blocked || finalDmg >= 10) {
      this.triggerScreenShake({
        damage: finalDmg,
        isHeavy: unblockable || finalDmg >= 32,
        isIncoming: true,
      });
    }
    p.hp = Math.max(0, p.hp - finalDmg);
    this.damageTaken += finalDmg;
    p.energy = Math.min(p.maxEnergy, p.energy + 8);
    p.vel.x += knockX * (blocked ? 3.5 : 7.5);
    p.vel.z += knockZ * (blocked ? 3.5 : 7.5);

    // Last Stand Mechanic (Maps 7-10 or anytime below 25% HP once per match)
    if (p.hp > 0 && p.hp <= p.maxHp * 0.25 && !p.lastStandUsed) {
      p.lastStandUsed = true;
      p.lastStandTimer = 6.5;
      p.stamina = Math.min(p.maxStamina, p.stamina + 50);
      this.particles.emitSpecialBurst(p.pos.x, p.pos.y, p.pos.z, 0xf59e0b);
      this.showPrompt('LAST STAND! Adrenaline Surge (+35% DMG, +25% SPD)', 3.5);
    }

    if (p.hp <= 0) {
      p.dead = true;
      p.action = 'dead';
      audioEngine.playDefeat();
      const anyAllyAlive = Array.from(this.remotePlayers.values()).some((rp) => !rp.dead);
      if (!anyAllyAlive) {
        this.finishMatch(false);
      } else {
        this.showPrompt('You fell! An ally can revive you with F.', 4.0);
      }
    }
  }

  private updateRemotePlayers(dt: number) {
    for (const rp of this.remotePlayers.values()) {
      rp.pos.lerp(rp.targetPos, Math.min(1, dt * 14));
      let diff = rp.targetRotY - rp.rotY;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      rp.rotY += diff * Math.min(1, dt * 14);
      rp.updateVisual(dt, 0, undefined, this.camera.position.distanceToSquared(rp.pos));
    }
  }

  private updateEnemiesAI(dt: number) {
    const allTargets: PlayerEntity[] = [];
    if (this.localPlayer && !this.localPlayer.dead) allTargets.push(this.localPlayer);
    this.remotePlayers.forEach((rp) => {
      if (!rp.dead) allTargets.push(rp);
    });

    const aliveCombatants = this.enemies.filter((x) => x.aiState !== 'dead' && x.type !== 'dummy');

    // Count how many enemies are currently winding up / attacking a player (max 2-3 coordinate rule)
    let activePlayerAttackers = this.enemies.filter(
      (e) =>
        (e.aiState === 'windup' || e.aiState === 'attack') &&
        !(e.aggroTargetId && e.aggroTargetId.startsWith('enemy:'))
    ).length;
    const maxSimultaneousAttackers = this.currentMapDef.difficulty >= 7 ? 3 : 2;

    for (const e of this.enemies) {
      if (e.aiState === 'dead') {
        e.vel.x *= 0.85;
        e.vel.z *= 0.85;
        e.updateVisual(dt, 0, this.camera.position.distanceToSquared(e.pos));
        continue;
      }

      // Blue Zone storm damage for AI combatants in Open World
      if (this.openWorld && e.type !== 'dummy') {
        const distFromZone = Math.hypot(e.pos.x - this.zoneCenter.x, e.pos.z - this.zoneCenter.y);
        if (distFromZone > this.zoneRadius + 1.5) {
          const stormDps = this.zonePhase * 5.2;
          e.hp = Math.max(0, e.hp - stormDps * dt);
          if (e.hp <= 0) {
            e.aiState = 'dead';
            e.action = 'dead';
            this.pushKillFeed('Blue Zone', e.name, 'Storm');
            this.openWorld.spawnDeathLoot(e.pos.x, e.pos.z);
            e.updateVisual(dt, 0, this.camera.position.distanceToSquared(e.pos));
            continue;
          }
        }
      }

      if (this.updateEnemyElementalStatus(e, dt)) {
        e.updateVisual(dt, 0, this.camera.position.distanceToSquared(e.pos));
        continue;
      }

      if (e.type === 'dummy') {
        e.updateVisual(dt, 0, this.camera.position.distanceToSquared(e.pos));
        continue;
      }

      const chillMult = e.chillTimer > 0 ? 0.58 : 1.0;

      if (e.attackCooldown > 0) e.attackCooldown -= dt;
      if (e.specialCooldown > 0) e.specialCooldown -= dt;
      if (e.wallBounceCooldown > 0) e.wallBounceCooldown -= dt;

      // Resolve aggro target (Players + Rival Bots when Free-For-All is enabled)
      const allowBotVsBot = this.freeForAllBots && (!this.openWorld || this.elapsedTime > 2.5);
      e.aggroTimer -= dt;

      let targetPlayer: PlayerEntity | undefined;
      let targetEnemy: EnemyEntity | undefined;

      if (e.aggroTargetId) {
        if (e.aggroTargetId.startsWith('enemy:')) {
          const tid = Number(e.aggroTargetId.slice(6));
          targetEnemy = this.enemies.find((x) => x.id === tid && x.aiState !== 'dead');
        } else {
          targetPlayer = allTargets.find((t) => t.id === e.aggroTargetId);
        }
      }

      if ((!targetPlayer && !targetEnemy) || e.aggroTimer <= 0) {
        targetPlayer = undefined;
        targetEnemy = undefined;
        let bestDistSq = Infinity;

        if (e.type === 'warlord' && allTargets.length > 1 && !allowBotVsBot) {
          targetPlayer = allTargets[Math.floor(Math.random() * allTargets.length)];
          e.aggroTimer = 5.5;
        } else {
          for (const pTarget of allTargets) {
            // Skip parachuting player until they descend close to ground
            if (pTarget.isParachuting) continue;
            const dSq = pTarget.pos.distanceToSquared(e.pos);
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              targetPlayer = pTarget;
              targetEnemy = undefined;
            }
          }

          if (allowBotVsBot) {
            const maxScanSq = aliveCombatants.length <= 8 ? Infinity : 54 * 54;
            for (const other of aliveCombatants) {
              if (other.id === e.id) continue;
              const dSq = other.pos.distanceToSquared(e.pos);
              if (dSq <= maxScanSq && dSq < bestDistSq) {
                bestDistSq = dSq;
                targetEnemy = other;
                targetPlayer = undefined;
              }
            }
          }
          e.aggroTimer = allowBotVsBot ? 1.6 : 2.0;
        }

        const prevAggro = e.aggroTargetId;
        if (targetEnemy) {
          e.aggroTargetId = `enemy:${targetEnemy.id}`;
        } else if (targetPlayer) {
          e.aggroTargetId = targetPlayer.id;
        } else {
          e.aggroTargetId = null;
        }
        if (e.aggroTargetId && e.aggroTargetId !== prevAggro) {
          this.audioManager.playEnemyGrunt({
            enemyId: e.id,
            enemyType: e.type,
            pos: e.pos,
            kind: 'aggro',
          });
        }
      }

      const activeTarget = targetEnemy || targetPlayer;
      if (!activeTarget) {
        // Patrol toward safe zone center in Open World when waiting for drop/targets
        if (this.openWorld) {
          const zx = this.zoneCenter.x - e.pos.x;
          const zz = this.zoneCenter.y - e.pos.z;
          const zd = Math.hypot(zx, zz);
          if (zd > 12) {
            e.aiState = 'patrol';
            e.vel.x = (zx / zd) * e.moveSpeed * chillMult * 0.65;
            e.vel.z = (zz / zd) * e.moveSpeed * chillMult * 0.65;
            e.rotY = Math.atan2(e.vel.x, e.vel.z);
            e.action = 'walk';
          } else {
            e.aiState = 'idle';
            e.vel.x *= 0.85;
            e.vel.z *= 0.85;
            e.action = 'idle';
          }
        } else {
          e.aiState = 'idle';
        }
        e.updateVisual(dt, 0, this.camera.position.distanceToSquared(e.pos));
        continue;
      }

      const targetPos = activeTarget.pos;
      const targetRotY = activeTarget.rotY;
      const isTargetBot = Boolean(targetEnemy);

      const dx = targetPos.x - e.pos.x;
      const dz = targetPos.z - e.pos.z;
      const dist = Math.hypot(dx, dz);
      const dirX = dist > 0.01 ? dx / dist : 0;
      const dirZ = dist > 0.01 ? dz / dist : 1;

      if (e.aiState === 'stunned') {
        e.stunTimer -= dt;
        const dampRate = e.pos.y > 0.12 ? 0.55 : 0.05;
        e.vel.x *= Math.pow(dampRate, dt);
        e.vel.z *= Math.pow(dampRate, dt);
        if (e.stunTimer <= 0 && e.pos.y <= 0.15) {
          e.aiState = 'chase';
          e.action = 'idle';
        }
      } else if (e.aiState === 'windup') {
        e.stateTimer += dt;
        e.rotY = Math.atan2(dirX, dirZ);
        e.vel.x *= 0.85;
        e.vel.z *= 0.85;

        if (e.type === 'warlord' && e.bossAttackKind === 'ultimate') {
          e.bossUltimateCharge = Math.min(1, e.stateTimer / 3.0);
          if (e.stateTimer >= 3.0) {
            e.aiState = 'attack';
            e.stateTimer = 0;
            e.hasDealtHit = false;
            e.bossUltimateCharge = 0;
            this.particles.emitSpecialBurst(e.pos.x, e.pos.y, e.pos.z, 0xff2200);
            this.audioManager.playEnemyGrunt({
              enemyId: e.id,
              enemyType: e.type,
              pos: e.pos,
              kind: 'boss_roar',
            });
          }
        } else if (e.stateTimer >= e.windupDuration) {
          e.aiState = 'attack';
          e.stateTimer = 0;
          e.hasDealtHit = false;
          e.action = e.type === 'heavy_brute' || e.isBoss ? 'heavy' : 'light1';
          e.animTime = 0;
          this.audioManager.playSpatialSwing(e.pos, e.isBoss || e.type === 'heavy_brute');
          this.audioManager.playEnemyGrunt({
            enemyId: e.id,
            enemyType: e.type,
            pos: e.pos,
            kind: e.isBoss ? 'boss_roar' : 'attack',
          });
        }
      } else if (e.aiState === 'attack') {
        e.stateTimer += dt;
        if (e.type === 'warlord' && e.bossAttackKind === 'charge') {
          e.vel.x = Math.sin(e.rotY) * 14;
          e.vel.z = Math.cos(e.rotY) * 14;
        } else {
          e.vel.x *= 0.85;
          e.vel.z *= 0.85;
        }

        if (!e.hasDealtHit && e.stateTimer >= e.attackDuration * 0.35) {
          e.hasDealtHit = true;
          this.executeEnemyAttackHit(e, targetPos, targetEnemy);
        }

        if (e.stateTimer >= e.attackDuration) {
          e.aiState = 'circle';
          e.action = 'idle';
          e.isUnblockable = false;
          e.attackCooldown = e.isBoss ? 0.95 : Math.max(0.65, 1.65 - this.currentMapDef.difficulty * 0.08);
          e.stateTimer = 0;
        }
      } else {
        // Chase / Circle / Special behaviors
        e.rotY = Math.atan2(dirX, dirZ);

        // Warlord Phase transitions
        if (e.type === 'warlord') {
          const hpRatio = e.hp / e.maxHp;
          if (hpRatio <= 0.65 && e.bossPhase === 1) {
            e.bossPhase = 2;
            audioEngine.setMusicContext('throne', 2);
            audioEngine.playBossRoar();
            this.showPrompt('PHASE 2: The Warlord ignites the arena and calls reinforcements!', 4.0);
            this.spawnWarlordReinforcements();
          } else if (hpRatio <= 0.3 && e.bossPhase === 2) {
            e.bossPhase = 3;
            e.moveSpeed *= 1.25;
            audioEngine.setMusicContext('throne', 3);
            audioEngine.playBossRoar();
            this.showPrompt('PHASE 3: ENRAGED WARLORD! Floor crumbling — dodge red strikes!', 4.5);
            this.setCrumbleStage(1);
            setTimeout(() => {
              if (this.inMatch && !this.matchEnded) this.setCrumbleStage(2);
            }, 9000);
          }
        }

        // Assassin teleport behind target!
        if (e.type === 'assassin' && e.specialCooldown <= 0 && dist > 3.5 && dist < 15) {
          e.specialCooldown = 5.5;
          if (this.camera.position.distanceToSquared(e.pos) < 3600) {
            this.particles.emitDust(e.pos.x, e.pos.y, e.pos.z, 10, 0xa855f7);
          }
          e.pos.set(
            targetPos.x - Math.sin(targetRotY) * 2.1,
            this.openWorld ? getOpenWorldTerrainHeight(targetPos.x, targetPos.z) : 0,
            targetPos.z - Math.cos(targetRotY) * 2.1
          );
          if (this.camera.position.distanceToSquared(e.pos) < 3600) {
            this.particles.emitDust(e.pos.x, e.pos.y, e.pos.z, 10, 0xa855f7);
            this.audioManager.playSpatialSwing(e.pos, false);
            this.audioManager.playEnemyGrunt({
              enemyId: e.id,
              enemyType: e.type,
              pos: e.pos,
              kind: 'aggro',
            });
          }
        }

        const canEngageSlot = isTargetBot || e.isBoss || activePlayerAttackers < maxSimultaneousAttackers;

        if (e.isElevated) {
          // Mast snipers stay put and fire
          e.vel.set(0, 0, 0);
          if (e.attackCooldown <= 0 && canEngageSlot) {
            e.aiState = 'windup';
            e.stateTimer = 0;
            e.windupDuration = e.baseReactionTime;
            e.attackDuration = 0.35;
            if (!isTargetBot) activePlayerAttackers++;
          }
        } else if (this.openWorld && dist > 48 && Math.hypot(e.pos.x - this.zoneCenter.x, e.pos.z - this.zoneCenter.y) <= this.zoneRadius - 6) {
          // Far away inside safe zone on Open World -> drift slowly inward to find action
          e.aiState = 'patrol';
          const zx = this.zoneCenter.x - e.pos.x;
          const zz = this.zoneCenter.y - e.pos.z;
          const zd = Math.max(0.1, Math.hypot(zx, zz));
          const patAngle = this.elapsedTime * 0.4 + e.id * 1.3;
          e.vel.x = (Math.cos(patAngle) * 0.45 + (zx / zd) * 0.55) * e.moveSpeed * chillMult * 0.65;
          e.vel.z = (Math.sin(patAngle) * 0.45 + (zz / zd) * 0.55) * e.moveSpeed * chillMult * 0.65;
          e.rotY = Math.atan2(e.vel.x, e.vel.z);
          e.action = 'walk';
        } else if (this.openWorld && Math.hypot(e.pos.x - this.zoneCenter.x, e.pos.z - this.zoneCenter.y) > this.zoneRadius - 6) {
          // Migrate inside shrinking Blue Zone!
          const zx = this.zoneCenter.x - e.pos.x;
          const zz = this.zoneCenter.y - e.pos.z;
          const zd = Math.max(0.1, Math.hypot(zx, zz));
          e.aiState = 'chase';
          e.vel.x = (zx / zd) * e.moveSpeed * chillMult * 1.15;
          e.vel.z = (zz / zd) * e.moveSpeed * chillMult * 1.15;
          e.rotY = Math.atan2(zx, zz);
          e.action = 'run';
        } else if (e.type === 'archer' && dist < 6.0) {
          // Archer retreats to keep range
          e.aiState = 'retreat';
          e.vel.x = -dirX * e.moveSpeed * chillMult;
          e.vel.z = -dirZ * e.moveSpeed * chillMult;
          e.action = 'walk';
        } else if (dist > (this.openWorld && (e.type === 'grunt' || e.type === 'heavy_brute' || e.type === 'archer') ? Math.max(e.attackRange, 18) : e.attackRange * 0.92)) {
          e.aiState = 'chase';
          e.vel.x = dirX * e.moveSpeed * chillMult;
          e.vel.z = dirZ * e.moveSpeed * chillMult;
          e.action = e.moveSpeed > 4.6 ? 'run' : 'walk';
        } else {
          // In range: either windup attack if token free, or circle/strafe
          if (e.attackCooldown <= 0 && canEngageSlot) {
            e.aiState = 'windup';
            e.stateTimer = 0;
            e.windupDuration = e.baseReactionTime;
            e.attackDuration = 0.42;
            e.isUnblockable = false;

            if (e.type === 'warlord') {
              const r = Math.random();
              if (e.bossPhase === 3 && r < 0.22) {
                e.bossAttackKind = 'ultimate';
                e.isUnblockable = true;
                e.windupDuration = 3.0;
                this.showPrompt('WARLORD CHARGING CATACLYSM! Heavy-hit to stagger or get clear!', 3.0);
              } else if (e.bossPhase >= 2 && r < 0.48) {
                e.bossAttackKind = 'fire_aoe';
                e.isUnblockable = e.bossPhase === 3;
                e.windupDuration = 0.72;
              } else if (r < 0.72) {
                e.bossAttackKind = 'charge';
                e.isUnblockable = e.bossPhase === 3;
                e.windupDuration = 0.65;
                e.attackDuration = 0.58;
              } else {
                e.bossAttackKind = 'slam';
                e.windupDuration = 0.6;
              }
            }

            if (!isTargetBot) activePlayerAttackers++;
          } else {
            e.aiState = 'circle';
            const flankBias = this.workerFlankOffsets.get(e.id) ?? 0;
            const perpX = -dirZ * e.strafeDir + dirX * flankBias * 0.35;
            const perpZ = dirX * e.strafeDir + dirZ * flankBias * 0.35;
            e.vel.x = perpX * e.moveSpeed * chillMult * 0.55;
            e.vel.z = perpZ * e.moveSpeed * chillMult * 0.55;
            e.action = 'walk';
          }
        }
      }

      // Apply velocity, gravity (Air Juggle) & Wall-Bounce / obstacle clamping
      let groundY = 0;
      if (!e.isElevated) {
        const prevSpd = Math.hypot(e.vel.x, e.vel.z);
        e.pos.x += e.vel.x * dt;
        e.pos.z += e.vel.z * dt;
        e.vel.y -= 21 * dt;
        e.pos.y += e.vel.y * dt;

        if (this.openWorld) {
          const preX = e.pos.x;
          const preZ = e.pos.z;
          const [rx, rz] = this.openWorld.resolveXZCollision(e.pos.x, e.pos.y, e.pos.z, e.hitRadius * 0.55);
          e.pos.x = rx;
          e.pos.z = rz;
          if (
            prevSpd > 6.5 &&
            e.wallBounceCooldown <= 0 &&
            Math.hypot(rx - preX, rz - preZ) > 0.06
          ) {
            this.triggerEnemyWallBounce(e);
          }
          groundY = Math.max(-0.2, getOpenWorldTerrainHeight(e.pos.x, e.pos.z));
        } else if (this.builtMap) {
          const preX = e.pos.x;
          const preZ = e.pos.z;
          this.constrainPositionToArena(e.pos, e.hitRadius * 0.6);
          if (
            prevSpd > 6.5 &&
            e.wallBounceCooldown <= 0 &&
            Math.hypot(e.pos.x - preX, e.pos.z - preZ) > 0.05
          ) {
            this.triggerEnemyWallBounce(e);
          }
        }

        if (e.pos.y <= groundY) {
          if (e.vel.y < -5.5) {
            this.particles.emitDust(e.pos.x, groundY + 0.05, e.pos.z, 6);
          }
          e.pos.y = groundY;
          e.vel.y = 0;
          e.juggleCount = 0;
        }
      }

      e.updateVisual(dt, groundY, this.camera.position.distanceToSquared(e.pos));
    }
  }

  private triggerEnemyWallBounce(e: EnemyEntity) {
    e.wallBounceCooldown = 0.75;
    e.vel.x = -e.vel.x * 0.52;
    e.vel.z = -e.vel.z * 0.52;
    e.vel.y = Math.max(e.vel.y, 3.4);
    e.stunTimer = Math.max(e.stunTimer, 1.4);
    e.aiState = 'stunned';
    e.action = 'hurt';
    this.particles.emitShockwave(e.pos.x, e.pos.y + 1.0, e.pos.z, 0xf97316, 0.3, 2.8, 0.3);
    this.particles.emitDebrisBurst(e.pos.x, e.pos.y + 1.0, e.pos.z, 0x57534e, 10);
    this.shakeIntensity = Math.max(this.shakeIntensity, 0.22);
    this.audioManager.playWeaponImpact({
      pos: e.pos,
      weapon: 'heavy_melee',
      surface: 'stone',
    });
    if (networkManager.isHost()) {
      this.applyDamageToEnemy(e, 38, true, false, 0, 0, true, 'physical', 'heavy_melee');
    }
    this.showPrompt('WALL BOUNCE! (+38 DMG)', 1.2);
  }

  private spawnWarlordReinforcements() {
    if (!this.builtMap) return;
    const types: EnemyType[] = ['assassin', 'heavy_brute'];
    types.forEach((t, i) => {
      const e = new EnemyEntity({
        type: t,
        difficultyLevel: 10,
        difficultyMode: this.difficultyMode,
        x: i === 0 ? -9 : 9,
        z: -4,
        textures: this.texPack,
      });
      this.scene.add(e.visual.root);
      this.enemies.push(e);
    });
  }

  private setCrumbleStage(stage: number) {
    if (!this.builtMap || stage <= this.builtMap.crumbleStage) return;
    this.builtMap.crumbleStage = stage;
    if (stage === 1 && this.builtMap.outerRings[1]) {
      this.builtMap.outerRings[1].visible = false;
      this.builtMap.currentSafeRadius = 18.5;
      this.shakeIntensity = 0.45;
    } else if (stage === 2 && this.builtMap.outerRings[0]) {
      this.builtMap.outerRings[0].visible = false;
      this.builtMap.currentSafeRadius = 13.0;
      this.shakeIntensity = 0.55;
    }
  }

  private applyAiVsAiDamage(
    attacker: EnemyEntity | null,
    victim: EnemyEntity,
    rawDmg: number,
    kx: number,
    kz: number,
    weaponLabel: string,
    killerNameOverride?: string
  ) {
    if (victim.aiState === 'dead' || victim.type === 'dummy') return;
    const dmg = Math.max(5, Math.round(rawDmg * 1.15));
    victim.hp = Math.max(0, victim.hp - dmg);
    victim.hitFlashTimer = 0.14;
    victim.vel.x += kx * 3.4;
    victim.vel.z += kz * 3.4;
    if (attacker && attacker.aiState !== 'dead') {
      victim.aggroTargetId = `enemy:${attacker.id}`;
      victim.aggroTimer = 2.4;
    }

    const impactWeapon: WeaponImpactKind =
      weaponLabel === 'Longbow'
        ? 'arrow'
        : weaponLabel === 'Hammer'
          ? 'heavy_melee'
          : weaponLabel === 'Twin Blades' || weaponLabel === 'Melee'
            ? 'knife'
            : 'rifle';
    this.audioManager.playWeaponImpact({
      pos: { x: victim.pos.x, y: victim.pos.y + 1.1, z: victim.pos.z },
      weapon: impactWeapon,
      surface: victim.type === 'shield_guard' ? 'armor' : 'flesh',
      volume: 0.72,
    });

    if (this.camera.position.distanceToSquared(victim.pos) < 4900) {
      this.particles.emitHitSparks(victim.pos.x, victim.pos.y + 1.05, victim.pos.z, 0xf97316, 7);
      if (this.camera.position.distanceToSquared(victim.pos) < 3600) {
        this.emitEnemyBloodImpact(
          victim,
          kx,
          kz,
          dmg,
          weaponLabel === 'Hammer',
          victim.hp <= 0,
          'physical'
        );
      }
    }

    if (victim.hp <= 0) {
      victim.aiState = 'dead';
      victim.action = 'dead';
      this.audioManager.playEnemyGrunt({
        enemyId: victim.id,
        enemyType: victim.type,
        pos: victim.pos,
        kind: 'death',
      });
      const killerName = killerNameOverride || attacker?.name || 'Combatant';
      this.pushKillFeed(killerName, victim.name, weaponLabel, false);
      if (this.openWorld) {
        this.openWorld.spawnDeathLoot(victim.pos.x, victim.pos.z);
      }
    } else {
      this.audioManager.playEnemyGrunt({
        enemyId: victim.id,
        enemyType: victim.type,
        pos: victim.pos,
        kind: 'hurt',
      });
    }
  }

  private executeEnemyAttackHit(e: EnemyEntity, targetPos: THREE.Vector3, targetEnemy?: EnemyEntity) {
    const distToTarget = e.pos.distanceTo(targetPos);
    const isGunfire =
      e.type === 'archer' ||
      ((e.type === 'grunt' || e.type === 'heavy_brute') && distToTarget > 2.6);

    if (isGunfire) {
      e.muzzleFlashTimer = 0.085;
      this.audioManager.playSpatialGunshot(
        e.pos,
        e.type === 'archer' ? 'sniper' : e.type === 'heavy_brute' ? 'heavy' : 'rifle'
      );

      const muzzlePos = new THREE.Vector3();
      if (e.visual.muzzleFlash) {
        e.visual.root.updateMatrixWorld(true);
        e.visual.muzzleFlash.getWorldPosition(muzzlePos);
      } else {
        muzzlePos.set(e.pos.x, e.pos.y + 1.25 * e.visual.baseScale, e.pos.z);
      }

      const dx = targetPos.x - muzzlePos.x;
      const dy = targetPos.y + 1.05 - muzzlePos.y;
      const dz = targetPos.z - muzzlePos.z;
      const len = Math.max(0.1, Math.hypot(dx, dy, dz));
      const speed = e.type === 'archer' ? 28 : e.type === 'heavy_brute' ? 23 : 21;
      const tracerColor = e.type === 'archer' ? 0xa3e635 : 0xf97316;

      const geo = new THREE.CylinderGeometry(0.032, 0.032, 0.85, 6);
      geo.rotateX(Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({ color: tracerColor });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(muzzlePos);
      mesh.lookAt(targetPos.x, targetPos.y + 1.05, targetPos.z);
      this.scene.add(mesh);

      this.projectiles.push({
        id: this.nextProjectileId++,
        x: muzzlePos.x,
        y: muzzlePos.y,
        z: muzzlePos.z,
        vx: (dx / len) * speed,
        vy: (dy / len) * speed,
        vz: (dz / len) * speed,
        damage: e.damage,
        life: 3.0,
        isPlayerBullet: false,
        ownerEnemyId: e.id,
        ownerName: e.name,
        mesh,
      });
      return;
    }

    const aoeRadius =
      e.type === 'warlord' && e.bossAttackKind === 'ultimate'
        ? 11.5
        : e.type === 'warlord' && e.bossAttackKind === 'fire_aoe'
          ? 5.8
          : Math.min(3.4, e.attackRange + 0.6);

    if (e.type === 'warlord' && (e.bossAttackKind === 'fire_aoe' || e.bossAttackKind === 'slam' || e.bossAttackKind === 'ultimate')) {
      this.particles.emitGroundCrack(e.pos.x, 0.08, e.pos.z, 0xf97316, aoeRadius * 0.9);
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.35);
      this.chromaticImpulse = Math.max(this.chromaticImpulse, 0.65);
    }

    if (!targetEnemy && this.localPlayer && !this.localPlayer.dead) {
      const dist = this.localPlayer.pos.distanceTo(e.pos);
      if (dist <= aoeRadius) {
        const dx = this.localPlayer.pos.x - e.pos.x;
        const dz = this.localPlayer.pos.z - e.pos.z;
        const len = Math.max(0.1, Math.hypot(dx, dz));
        const dmg = e.bossAttackKind === 'ultimate' ? Math.round(e.damage * 1.9) : e.damage;
        this.applyDamageToLocalPlayer(dmg, dx / len, dz / len, e.isUnblockable, e);
      }
    }

    if (this.freeForAllBots) {
      for (const other of this.enemies) {
        if (other.id === e.id || other.aiState === 'dead' || other.type === 'dummy') continue;
        if (other.pos.distanceTo(e.pos) <= aoeRadius) {
          const dx = other.pos.x - e.pos.x;
          const dz = other.pos.z - e.pos.z;
          const len = Math.max(0.1, Math.hypot(dx, dz));
          const weaponLabel = e.type === 'heavy_brute' ? 'Hammer' : e.type === 'assassin' ? 'Twin Blades' : 'Melee';
          this.applyAiVsAiDamage(e, other, e.damage, dx / len, dz / len, weaponLabel);
        }
      }
    }
  }

  private updateProjectiles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      const prevX = pr.x;
      const prevY = pr.y;
      const prevZ = pr.z;

      pr.life -= dt;
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.z += pr.vz * dt;
      pr.mesh.position.set(pr.x, pr.y, pr.z);

      const midX = (prevX + pr.x) * 0.5;
      const midY = (prevY + pr.y) * 0.5;
      const midZ = (prevZ + pr.z) * 0.5;

      let hit = false;

      // Check world obstacle / terrain occlusion on Open World Island
      if (this.openWorld) {
        const terrainY = getOpenWorldTerrainHeight(pr.x, pr.z);
        if (pr.y <= terrainY) {
          hit = true;
          this.particles.emitDust(pr.x, terrainY + 0.1, pr.z, 5);
          const surf: ImpactSurface = terrainY < 0.08 ? 'water' : terrainY < 1.25 ? 'dirt' : 'dirt';
          this.audioManager.playWeaponImpact({
            pos: { x: pr.x, y: terrainY + 0.1, z: pr.z },
            weapon: pr.damage >= 70 ? 'sniper' : 'rifle',
            surface: surf,
            damageType: pr.damageType || 'physical',
            volume: pr.isPlayerBullet ? 0.72 : 0.48,
          });
        } else {
          const stepLen = Math.hypot(pr.x - prevX, pr.y - prevY, pr.z - prevZ);
          if (stepLen > 0.001) {
            const cHit = this.openWorld.raycastColliders(
              prevX,
              prevY,
              prevZ,
              (pr.x - prevX) / stepLen,
              (pr.y - prevY) / stepLen,
              (pr.z - prevZ) / stepLen,
              stepLen
            );
            if (cHit !== null) {
              hit = true;
              this.particles.emitHitSparks(midX, midY, midZ, 0xfbbf24, 6);
              const distFactory = Math.hypot(midX - 64, midZ - 14);
              const distMil = Math.hypot(midX - 10, midZ + 70);
              const structSurf: ImpactSurface = distFactory < 26 || distMil < 26 ? 'metal' : 'stone';
              this.audioManager.playWeaponImpact({
                pos: { x: midX, y: midY, z: midZ },
                weapon: pr.damage >= 70 ? 'sniper' : 'rifle',
                surface: structSurf,
                damageType: pr.damageType || 'physical',
                volume: pr.isPlayerBullet ? 0.8 : 0.52,
              });
            }
          }
        }
      }

      if (!hit && pr.isPlayerBullet) {
        // Destructible crates / barrels
        if (this.builtMap) {
          for (const d of this.builtMap.destructibles) {
            if (d.destroyed) continue;
            const dCur = Math.hypot(pr.x - d.x, pr.z - d.z);
            const dMid = Math.hypot(midX - d.x, midZ - d.z);
            if ((dCur < d.radius + 0.35 || dMid < d.radius + 0.35) && pr.y < 1.8) {
              d.hp -= pr.damage;
              this.particles.emitHitSparks(d.x, 0.7, d.z, 0xd97706, 8);
              this.audioManager.playWeaponImpact({
                pos: { x: d.x, y: 0.7, z: d.z },
                weapon: pr.damage >= 70 ? 'sniper' : 'rifle',
                surface: 'wood',
                damageType: pr.damageType || 'physical',
              });
              hit = true;
              if (d.hp <= 0) {
                d.destroyed = true;
                d.mesh.visible = false;
                this.audioManager.playWeaponImpact({
                  pos: { x: d.x, y: 0.6, z: d.z },
                  weapon: 'explosion',
                  surface: 'wood',
                  volume: 0.78,
                });
                this.particles.emitDebrisBurst(d.x, 0.35, d.z, 0x92400e, 14);
                this.particles.emitImpactDecal(d.x, 0, d.z, 0x1c1917, 0.95);
                this.spawnTemporaryPickup(d.x, d.z, Math.random() > 0.4 ? 'health' : 'energy');
              }
              break;
            }
          }
        }

        // Enemies
        if (!hit) {
          for (const e of this.enemies) {
            if (e.aiState === 'dead') continue;
            const dCur = Math.hypot(pr.x - e.pos.x, pr.z - e.pos.z);
            const dMid = Math.hypot(midX - e.pos.x, midZ - e.pos.z);
            const checkY = pr.y >= e.pos.y - 0.15 && pr.y <= e.pos.y + 2.15 * e.visual.baseScale;
            if ((dCur < e.hitRadius + 0.35 || dMid < e.hitRadius + 0.35) && checkY) {
              hit = true;
              this.hitMarkerTimer = 0.14;
              const isHeadshot = pr.y >= e.pos.y + 1.42 * e.visual.baseScale;
              const eagleFocusBonus =
                isHeadshot && this.localPlayer?.heroId === 'hawkshot' && this.localPlayer.isAds
                  ? 1.25
                  : 1.0;
              const dmg = isHeadshot ? Math.round(pr.damage * 1.5 * eagleFocusBonus) : pr.damage;
              const spd = Math.max(0.1, Math.hypot(pr.vx, pr.vz));
              const kx = pr.vx / spd;
              const kz = pr.vz / spd;
              const prElem: DamageType = pr.damageType || 'physical';
              const projWeapon: WeaponImpactKind = pr.damage >= 70 ? 'sniper' : 'rifle';

              if (networkManager.isHost()) {
                this.applyDamageToEnemy(e, dmg, isHeadshot, false, kx, kz, true, prElem, projWeapon);
              } else {
                networkManager.sendEnemyHitRequest({
                  enemyId: e.id,
                  damage: dmg,
                  heavy: isHeadshot,
                  isGrab: false,
                  knockX: kx,
                  knockZ: kz,
                  damageType: prElem,
                });
                this.audioManager.playWeaponImpact({
                  pos: { x: pr.x, y: pr.y, z: pr.z },
                  weapon: projWeapon,
                  surface: 'flesh',
                  damageType: prElem,
                  isCrit: isHeadshot,
                });
                this.particles.emitElementalBurst(pr.x, pr.y, pr.z, prElem, isHeadshot, e.pos.y);
                this.emitEnemyBloodImpact(e, kx, kz, dmg, isHeadshot, e.hp - dmg <= 0, prElem, pr.y);
                this.registerComboHit(dmg, pr.x, pr.y + 0.4, pr.z, isHeadshot, false, prElem);
              }
              break;
            }
          }
        }

        // Versus PvP
        if (!hit && this.gameMode === 'versus') {
          for (const rp of this.remotePlayers.values()) {
            if (rp.dead) continue;
            const dCur = Math.hypot(pr.x - rp.pos.x, pr.z - rp.pos.z);
            if (dCur < 0.75 && pr.y >= rp.pos.y && pr.y <= rp.pos.y + 2.0) {
              hit = true;
              this.hitMarkerTimer = 0.14;
              const spd = Math.max(0.1, Math.hypot(pr.vx, pr.vz));
              const prElem: DamageType = pr.damageType || 'physical';
              networkManager.sendPvpHit({
                targetId: rp.id,
                damage: pr.damage,
                knockback: [(pr.vx / spd) * 4, 0, (pr.vz / spd) * 4],
                heavy: false,
              });
              this.particles.emitElementalBurst(pr.x, pr.y, pr.z, prElem, false, rp.pos.y);
              this.registerComboHit(pr.damage, pr.x, pr.y + 0.4, pr.z, false, false, prElem);
              break;
            }
          }
        }
      } else if (!hit) {
        if (this.localPlayer && !this.localPlayer.dead) {
          const dist = Math.hypot(pr.x - this.localPlayer.pos.x, pr.z - this.localPlayer.pos.z);
          if (dist < 0.78 && Math.abs(pr.y - (this.localPlayer.pos.y + 1.0)) < 1.15) {
            // Captain Bulwark Passive: Blocking reflects enemy projectiles back downrange!
            if (this.localPlayer.heroId === 'bulwark' && this.localPlayer.action === 'block' && this.localPlayer.stamina > 6) {
              pr.isPlayerBullet = true;
              pr.vx = -pr.vx * 1.45;
              pr.vy = -pr.vy * 1.45;
              pr.vz = -pr.vz * 1.45;
              pr.damage = Math.round(pr.damage * 1.8);
              pr.life = 1.6;
              audioEngine.playParry();
              this.particles.emitParryBurst(pr.x, pr.y, pr.z);
              this.showPrompt('AEGIS REFLECT!', 1.0);
              continue;
            }
            this.applyDamageToLocalPlayer(pr.damage, pr.vx * 0.05, pr.vz * 0.05, false);
            hit = true;
          }
        }

        if (!hit && (this.freeForAllBots || this.openWorld)) {
          for (const e of this.enemies) {
            if (e.aiState === 'dead' || e.type === 'dummy' || e.id === pr.ownerEnemyId) continue;
            const dCur = Math.hypot(pr.x - e.pos.x, pr.z - e.pos.z);
            const dMid = Math.hypot(midX - e.pos.x, midZ - e.pos.z);
            const checkY = pr.y >= e.pos.y - 0.15 && pr.y <= e.pos.y + 2.15 * e.visual.baseScale;
            if ((dCur < e.hitRadius + 0.32 || dMid < e.hitRadius + 0.32) && checkY) {
              hit = true;
              const spd = Math.max(0.1, Math.hypot(pr.vx, pr.vz));
              const ownerEntity = pr.ownerEnemyId ? this.enemies.find((o) => o.id === pr.ownerEnemyId) ?? null : null;
              const weaponLabel = ownerEntity?.type === 'archer' ? 'Longbow' : ownerEntity?.type === 'heavy_brute' ? 'LMG' : 'Rifle';
              this.applyAiVsAiDamage(
                ownerEntity,
                e,
                pr.damage,
                pr.vx / spd,
                pr.vz / spd,
                weaponLabel,
                pr.ownerName
              );
              break;
            }
          }
        }
      }

      const floorLim = this.openWorld ? -3.0 : 0;
      if (hit || pr.life <= 0 || pr.y < floorLim || midY < floorLim) {
        this.scene.remove(pr.mesh);
        pr.mesh.geometry.dispose();
        (pr.mesh.material as THREE.Material).dispose();
        this.projectiles.splice(i, 1);
      }
    }
  }

  private updateHeroEffects(dt: number) {
    const p = this.localPlayer;
    if (!p) return;

    // 1. Widow-7 Shadow Strike teleport chain
    if (this.shadowStrikeTargets.length > 0) {
      this.shadowStrikeTimer -= dt;
      if (this.shadowStrikeTimer <= 0) {
        this.shadowStrikeTimer = 0.2;
        const targetId = this.shadowStrikeTargets.shift()!;
        const e = this.enemies.find((x) => x.id === targetId && x.aiState !== 'dead');
        if (e) {
          this.particles.emitDust(p.pos.x, p.pos.y + 0.8, p.pos.z, 8, 0x38bdf8);
          p.pos.set(e.pos.x - Math.sin(e.rotY) * 1.5, e.pos.y, e.pos.z - Math.cos(e.rotY) * 1.5);
          p.rotY = Math.atan2(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
          this.particles.emitSpecialBurst(e.pos.x, e.pos.y + 1.0, e.pos.z, 0x38bdf8);
          this.audioManager.playSpatialSwing(e.pos, true);
          this.applyHeroDamageToEnemy(e, 95, true, false, e.pos.x - p.pos.x, e.pos.z - p.pos.z, 'shock', 'knife');
          this.applyHeroSynergyCheck(e, 'widow_7');
        }
      }
    }

    // 2. Active flying hero entities (Shield, Hammer, Missiles, Overload Beam, Storm Call, Arrow Rain)
    for (let i = this.heroEffects.length - 1; i >= 0; i--) {
      const fx = this.heroEffects[i];
      fx.life -= dt;
      fx.timer += dt;

      if (fx.kind === 'shield' || fx.kind === 'hammer') {
        if (!fx.returning && (fx.timer > 0.72 || fx.bouncesLeft <= 0)) {
          fx.returning = true;
        }
        if (fx.returning) {
          const rx = p.pos.x - fx.x;
          const ry = p.pos.y + 1.1 - fx.y;
          const rz = p.pos.z - fx.z;
          const rd = Math.max(0.1, Math.hypot(rx, ry, rz));
          const spd = 28;
          fx.vx = (rx / rd) * spd;
          fx.vy = (ry / rd) * spd;
          fx.vz = (rz / rd) * spd;
          if (rd < 1.3) fx.life = 0;
        }
        fx.x += fx.vx * dt;
        fx.y += fx.vy * dt;
        fx.z += fx.vz * dt;
        if (fx.mesh) {
          fx.mesh.position.set(fx.x, fx.y, fx.z);
          fx.mesh.rotation.y += dt * 22;
        }

        for (const e of this.enemies) {
          if (e.aiState === 'dead' || fx.hitEnemyIds.has(e.id)) continue;
          const d = Math.hypot(e.pos.x - fx.x, e.pos.z - fx.z);
          if (d < e.hitRadius + 1.05 && Math.abs(e.pos.y + 1.0 - fx.y) < 1.8) {
            fx.hitEnemyIds.add(e.id);
            const fxElem: DamageType = fx.damageType || (fx.kind === 'hammer' ? 'shock' : 'physical');
            this.applyHeroDamageToEnemy(
              e,
              fx.damage,
              true,
              false,
              fx.vx,
              fx.vz,
              fxElem,
              fx.kind === 'shield' ? 'shield' : 'heavy_melee'
            );
            this.applyHeroSynergyCheck(e, fx.heroId);
            if (fx.kind === 'hammer') {
              this.particles.emitShockwave(e.pos.x, e.pos.y + 0.3, e.pos.z, 0x38bdf8, 0.3, 4.0, 0.3);
              this.particles.emitLightningArc(fx.x, fx.y, fx.z, e.pos.x, e.pos.y + 1.1, e.pos.z, 0x38bdf8);
            }
            if (fx.kind === 'shield' && !fx.returning && fx.bouncesLeft > 0) {
              fx.bouncesLeft--;
              const nextTarget = this.enemies.find(
                (ne) => ne.aiState !== 'dead' && !fx.hitEnemyIds.has(ne.id) && ne.pos.distanceTo(e.pos) < 14
              );
              if (nextTarget) {
                const bx = nextTarget.pos.x - fx.x;
                const by = nextTarget.pos.y + 1.0 - fx.y;
                const bz = nextTarget.pos.z - fx.z;
                const bd = Math.max(0.1, Math.hypot(bx, by, bz));
                fx.vx = (bx / bd) * 26;
                fx.vy = (by / bd) * 26;
                fx.vz = (bz / bd) * 26;
              } else {
                fx.returning = true;
              }
            }
            break;
          }
        }
      } else if (fx.kind === 'missile') {
        const isThrownProp = fx.tickAccum === 99;
        if (isThrownProp) {
          fx.vy -= 14 * dt;
        }
        fx.x += fx.vx * dt;
        fx.y += fx.vy * dt;
        fx.z += fx.vz * dt;
        if (fx.mesh) {
          fx.mesh.position.set(fx.x, fx.y, fx.z);
          if (isThrownProp) {
            fx.mesh.rotation.x += dt * 11;
            fx.mesh.rotation.z += dt * 8;
          }
        }
        let detonated = fx.life <= 0;
        const gy = this.openWorld ? getOpenWorldTerrainHeight(fx.x, fx.z) : 0;
        if (fx.y <= gy + 0.1) detonated = true;
        if (!detonated) {
          for (const e of this.enemies) {
            if (e.aiState === 'dead') continue;
            if (Math.hypot(e.pos.x - fx.x, e.pos.z - fx.z) < e.hitRadius + (isThrownProp ? 1.15 : 0.85) && Math.abs(e.pos.y + 1.0 - fx.y) < 1.6) {
              detonated = true;
              break;
            }
          }
        }
        if (detonated) {
          fx.life = 0;
          const isShock = fx.heroId === 'hawkshot' && fx.tickAccum === 1;
          const isNet = fx.heroId === 'hawkshot' && fx.tickAccum === 2;
          const isGrapple = fx.heroId === 'hawkshot' && fx.tickAccum === 3;
          const fxElem: DamageType =
            fx.damageType ||
            (isShock ? 'shock' : isNet ? 'ice' : isGrapple || isThrownProp ? 'physical' : 'fire');
          const groundY = Math.max(gy + 0.05, fx.y);
          this.particles.emitElementalBurst(fx.x, groundY + 0.25, fx.z, fxElem, true, gy);
          if (isThrownProp) {
            this.particles.emitDebrisBurst(fx.x, groundY + 0.3, fx.z, 0x92400e, 16);
          }
          if (isGrapple && p) {
            this.particles.emitLightningArc(p.pos.x, p.pos.y + 1.1, p.pos.z, fx.x, groundY + 0.5, fx.z, 0x22c55e);
            const gdx = fx.x - p.pos.x;
            const gdz = fx.z - p.pos.z;
            const gdist = Math.max(0.5, Math.hypot(gdx, gdz));
            p.vel.x = (gdx / gdist) * Math.min(20, Math.max(10, gdist * 1.4));
            p.vel.z = (gdz / gdist) * Math.min(20, Math.max(10, gdist * 1.4));
            p.vel.y = Math.max(p.vel.y, 6.2);
            p.grounded = false;
            this.showPrompt('GRAPPLE ZIP!', 1.1);
          }
          const impactWeapon: WeaponImpactKind =
            fx.heroId === 'hawkshot' && (isShock || isNet || isGrapple) ? 'arrow' : 'explosion';
          this.audioManager.playWeaponImpact({
            pos: { x: fx.x, y: groundY + 0.3, z: fx.z },
            weapon: impactWeapon,
            surface: 'stone',
            damageType: fxElem,
          });
          for (const e of this.enemies) {
            if (e.aiState === 'dead') continue;
            if (Math.hypot(e.pos.x - fx.x, e.pos.z - fx.z) <= (isThrownProp ? 4.6 : 3.8) + e.hitRadius) {
              if (isShock) {
                this.particles.emitLightningArc(fx.x, groundY + 0.4, fx.z, e.pos.x, e.pos.y + 1.1, e.pos.z, 0x38bdf8);
              }
              if (isShock || isNet || isGrapple) {
                e.stunTimer = Math.max(e.stunTimer, isNet ? 2.6 : isGrapple ? 1.5 : 1.6);
                e.aiState = 'stunned';
              }
              this.applyHeroDamageToEnemy(e, fx.damage, true, false, e.pos.x - fx.x, e.pos.z - fx.z, fxElem, impactWeapon);
              this.applyHeroSynergyCheck(e, fx.heroId);
            }
          }
        }
      } else if (fx.kind === 'beam' && fx.mesh) {
        const { origin, dir, target } = this.getCrosshairAimDir(p);
        fx.mesh.position.copy(origin).addScaledVector(dir, 17);
        fx.mesh.lookAt(target);
        fx.tickAccum += dt;
        if (fx.tickAccum >= 0.22) {
          fx.tickAccum = 0;
          const beamElem: DamageType = fx.damageType || 'shock';
          for (const e of this.enemies) {
            if (e.aiState === 'dead') continue;
            const ex = e.pos.x - origin.x;
            const ey = e.pos.y + 1.0 - origin.y;
            const ez = e.pos.z - origin.z;
            const proj = ex * dir.x + ey * dir.y + ez * dir.z;
            if (proj > 0 && proj < 34) {
              const perpSq = ex * ex + ey * ey + ez * ez - proj * proj;
              if (perpSq < (e.hitRadius + 0.85) * (e.hitRadius + 0.85)) {
                this.applyHeroDamageToEnemy(e, fx.damage, true, false, dir.x, dir.z, beamElem, 'beam');
                this.applyHeroSynergyCheck(e, 'forge_x');
              }
            }
          }
        }
      } else if (fx.kind === 'lightning_queue') {
        fx.tickAccum += dt;
        if (fx.tickAccum >= 0.24 && fx.bouncesLeft > 0) {
          fx.tickAccum = 0;
          fx.bouncesLeft--;
          const alive = this.enemies.filter((e) => e.aiState !== 'dead');
          const targetE = alive.length > 0 ? alive[Math.floor(Math.random() * alive.length)] : null;
          const sx = targetE ? targetE.pos.x : p.pos.x + (Math.random() - 0.5) * 10;
          const sz = targetE ? targetE.pos.z : p.pos.z + (Math.random() - 0.5) * 10;
          const sy = this.openWorld ? getOpenWorldTerrainHeight(sx, sz) : 0;
          this.particles.emitLightningArc(sx, sy + 18, sz, sx, sy + 0.2, sz, 0x38bdf8);
          this.particles.emitElementalBurst(sx, sy + 0.3, sz, 'shock', true, sy);
          this.audioManager.playWeaponImpact({
            pos: { x: sx, y: sy + 0.4, z: sz },
            weapon: 'lightning',
            surface: 'stone',
            damageType: 'shock',
          });
          for (const e of alive) {
            if (Math.hypot(e.pos.x - sx, e.pos.z - sz) <= 3.8 + e.hitRadius) {
              this.applyHeroDamageToEnemy(e, fx.damage, true, false, e.pos.x - sx, e.pos.z - sz, 'shock', 'lightning');
              this.applyHeroSynergyCheck(e, 'thunderborn');
            }
          }
        }
      } else if (fx.kind === 'arrow_rain') {
        fx.tickAccum += dt;
        if (fx.tickAccum >= 0.11 && fx.bouncesLeft > 0) {
          fx.tickAccum = 0;
          fx.bouncesLeft--;
          const sx = fx.x + (Math.random() - 0.5) * 8.5;
          const sz = fx.z + (Math.random() - 0.5) * 8.5;
          const sy = this.openWorld ? getOpenWorldTerrainHeight(sx, sz) : 0;
          const rainElems: DamageType[] = ['fire', 'shock', 'ice'];
          const rainElem = rainElems[fx.bouncesLeft % rainElems.length];
          this.particles.emitElementalBurst(sx, sy + 0.25, sz, rainElem, true, sy);
          this.audioManager.playWeaponImpact({
            pos: { x: sx, y: sy + 0.25, z: sz },
            weapon: 'arrow',
            surface: 'dirt',
            damageType: rainElem,
            volume: 0.65,
          });
          for (const e of this.enemies) {
            if (e.aiState === 'dead') continue;
            if (Math.hypot(e.pos.x - sx, e.pos.z - sz) <= 2.9 + e.hitRadius) {
              this.applyHeroDamageToEnemy(e, fx.damage, true, false, e.pos.x - sx, e.pos.z - sz, rainElem, 'arrow');
              this.applyHeroSynergyCheck(e, 'hawkshot');
            }
          }
        }
      }

      if (fx.life <= 0) {
        if (fx.mesh) this.scene.remove(fx.mesh);
        this.heroEffects.splice(i, 1);
      }
    }
  }

  private updateShellCasings(dt: number) {
    for (let i = this.shellCasings.length - 1; i >= 0; i--) {
      const sc = this.shellCasings[i];
      sc.life -= dt;
      sc.vy -= 14 * dt;
      sc.mesh.position.x += sc.vx * dt;
      sc.mesh.position.y += sc.vy * dt;
      sc.mesh.position.z += sc.vz * dt;
      if (sc.mesh.position.y < 0.03) {
        sc.mesh.position.y = 0.03;
        sc.vy = Math.abs(sc.vy) * 0.35;
        sc.vx *= 0.6;
        sc.vz *= 0.6;
      }
      sc.mesh.rotation.x += sc.rx * dt;
      sc.mesh.rotation.z += sc.rz * dt;

      if (sc.life <= 0) {
        this.scene.remove(sc.mesh);
        sc.mesh.geometry.dispose();
        (sc.mesh.material as THREE.Material).dispose();
        this.shellCasings.splice(i, 1);
      }
    }
  }

  private checkWaveProgression(dt: number) {
    if (this.matchEnded || this.gameMode === 'training') return;

    const aliveCount = this.enemies.filter((e) => e.aiState !== 'dead' && e.type !== 'dummy').length;
    if (this.gameMode === 'open_world') {
      if (aliveCount === 0) {
        this.finishMatch(true);
      }
      return;
    }

    if (aliveCount > 0) return;

    if (this.waveIndex >= this.currentMapDef.waves.length - 1) {
      if (this.currentMapDef.id !== 10) {
        this.finishMatch(true);
      }
      return;
    }

    if (this.waveBreakTimer <= 0) {
      this.waveBreakTimer = 3.2;
      // Checkpoint heal logic
      const cp = this.currentMapDef.checkpoints;
      if (cp > 0 && (this.waveIndex + 1) % 2 === 0) {
        this.checkpointWave = this.waveIndex + 1;
        if (this.localPlayer) {
          this.localPlayer.hp = Math.min(this.localPlayer.maxHp, this.localPlayer.hp + 65);
        }
        this.showPrompt('Checkpoint Reached! Vitality Restored.', 3.0);
      } else {
        this.showPrompt('Wave Cleared! Next wave incoming...', 2.8);
      }
    } else {
      this.waveBreakTimer -= dt;
      if (this.waveBreakTimer <= 0) {
        this.waveIndex++;
        this.spawnWave(this.waveIndex);
      }
    }
  }

  private spawnTemporaryPickup(x: number, z: number, kind: 'health' | 'energy') {
    if (!this.builtMap) return;
    const col = kind === 'health' ? 0x22c55e : 0x38bdf8;
    const g = new THREE.Group();
    const orb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.36, 0),
      new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.5 })
    );
    orb.position.y = 0.8;
    g.add(orb);
    g.position.set(x, 0, z);
    this.builtMap.deckGroup.add(g);
    this.builtMap.pickups.push({
      id: 1000 + Math.floor(Math.random() * 9000),
      kind,
      mesh: g,
      x,
      z,
      active: true,
      respawnTimer: 0,
    });
  }

  private updateOpenWorldZoneAndLoot(dt: number) {
    if (!this.openWorld || !this.localPlayer) return;
    const ow = this.openWorld;
    const p = this.localPlayer;

    // 1. Shrinking Blue Zone Storm Phases
    this.zoneTimer -= dt;
    if (this.zoneTimer <= 0) {
      if (this.zonePhase < 4) {
        this.zonePhase++;
        this.zoneTimer = 34;
        const shrinkRadii = [156, 104, 62, 28, 12];
        this.nextZoneRadius = shrinkRadii[this.zonePhase] ?? 12;
        this.nextZoneCenter.set(
          Math.max(-35, Math.min(35, this.zoneCenter.x + (Math.random() - 0.5) * 28)),
          Math.max(-35, Math.min(35, this.zoneCenter.y + (Math.random() - 0.5) * 28))
        );
        this.showPrompt(`ZONE PHASE ${this.zonePhase}: Safe Zone Shrinking!`, 3.5);
      } else {
        this.zoneTimer = 25;
      }
    }

    // Smoothly shrink active zone toward nextZone when timer <= 22s
    if (this.zoneTimer < 22) {
      this.zoneRadius = THREE.MathUtils.lerp(this.zoneRadius, this.nextZoneRadius, Math.min(1, dt * 0.32));
      this.zoneCenter.lerp(this.nextZoneCenter, Math.min(1, dt * 0.25));
    }

    // Storm Damage outside Safe Zone
    const distFromZone = Math.hypot(p.pos.x - this.zoneCenter.x, p.pos.z - this.zoneCenter.y);
    if (distFromZone > this.zoneRadius && !p.dead && !p.isParachuting) {
      const stormDps = this.zonePhase * 4.5;
      p.hp = Math.max(0, p.hp - stormDps * dt);
      if (p.hp <= 0) {
        p.dead = true;
        p.action = 'dead';
        this.finishMatch(false);
        return;
      }
    }

    // 2. Periodic Airdrop Supply Crate
    if (!ow.airdropActive) {
      this.airdropSpawnTimer -= dt;
      if (this.airdropSpawnTimer <= 0) {
        const ax = this.nextZoneCenter.x + (Math.random() - 0.5) * (this.nextZoneRadius * 0.7);
        const az = this.nextZoneCenter.y + (Math.random() - 0.5) * (this.nextZoneRadius * 0.7);
        ow.airdropActive = true;
        ow.airdropLanded = false;
        ow.airdropLooted = false;
        ow.airdropPos.set(ax, 76, az);
        ow.airdropGroup.position.copy(ow.airdropPos);
        ow.airdropGroup.visible = true;
        ow.airdropParachute.visible = true;
        this.showPrompt('AIRDROP INBOUND! Look for red smoke beacon', 4.0);
      }
    } else if (!ow.airdropLanded) {
      ow.airdropPos.y -= 9.5 * dt;
      const gY = getOpenWorldTerrainHeight(ow.airdropPos.x, ow.airdropPos.z);
      if (ow.airdropPos.y <= gY) {
        ow.airdropPos.y = gY;
        ow.airdropLanded = true;
        ow.airdropParachute.visible = false;
        this.audioManager.playWeaponImpact({
          pos: ow.airdropPos,
          weapon: 'heavy_melee',
          surface: 'dirt',
          volume: 0.9,
        });
      }
      ow.airdropGroup.position.copy(ow.airdropPos);
    }

    // Auto-prompt when near airdrop crate
    if (
      ow.airdropActive &&
      ow.airdropLanded &&
      !ow.airdropLooted &&
      Math.hypot(p.pos.x - ow.airdropPos.x, p.pos.z - ow.airdropPos.z) < 3.4
    ) {
      this.showPrompt('Press F to Loot Supply Airdrop (Lv.3 Armor + Full Ammo)', 0.25);
    }

    // 3. Ground Loot auto-pickup (within 1.5m)
    for (const item of ow.lootItems) {
      if (!item.active) continue;
      if (Math.hypot(p.pos.x - item.x, p.pos.z - item.z) < 1.55 && !p.isParachuting) {
        this.collectWorldLoot(item);
      }
    }

    ow.updateAtmosphere(
      this.elapsedTime,
      this.zoneCenter.x,
      this.zoneCenter.y,
      this.zoneRadius,
      this.nextZoneCenter.x,
      this.nextZoneCenter.y,
      this.nextZoneRadius
    );
  }

  private updateMapHazardsAndPickups(dt: number) {
    if (this.openWorld) {
      this.updateOpenWorldZoneAndLoot(dt);
      return;
    }
    if (!this.builtMap || !this.localPlayer) return;
    const p = this.localPlayer;

    // Wind Gusts (Map 4)
    if (this.currentMapDef.hasWindGusts) {
      this.builtMap.windTimer -= dt;
      if (this.builtMap.windTimer <= 0) {
        this.builtMap.windTimer = 5.5;
        const a = Math.random() * Math.PI * 2;
        this.builtMap.windVector.set(Math.cos(a) * 1.4, Math.sin(a) * 1.4);
      }
    }

    // Rocking Battleship Deck (Map 8)
    if (this.currentMapDef.hasRockingDeck) {
      this.builtMap.deckTiltX = Math.sin(this.elapsedTime * 0.9) * 0.095;
      this.builtMap.deckTiltZ = Math.cos(this.elapsedTime * 0.65) * 0.11;
      this.builtMap.deckGroup.rotation.x = this.builtMap.deckTiltX;
      this.builtMap.deckGroup.rotation.z = this.builtMap.deckTiltZ;
    }

    // Falling Rocks (Map 5 & Map 9)
    if (this.currentMapDef.hasFallingRocks) {
      this.rockSpawnTimer -= dt;
      if (this.rockSpawnTimer <= 0) {
        this.rockSpawnTimer = 3.8;
        const tx = p.pos.x + (Math.random() - 0.5) * 7;
        const tz = p.pos.z + (Math.random() - 0.5) * 7;
        const warn = new THREE.Mesh(
          new THREE.RingGeometry(0.4, 2.2, 20).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
        );
        warn.position.set(tx, 0.05, tz);
        const rock = new THREE.Mesh(
          new THREE.DodecahedronGeometry(1.1, 0),
          new THREE.MeshStandardMaterial({ color: 0x44403c, roughness: 0.85 })
        );
        rock.position.set(tx, 16, tz);
        this.scene.add(warn, rock);
        this.builtMap.hazards.push({
          kind: 'rock',
          x: tx,
          z: tz,
          radius: 2.3,
          timer: 0,
          duration: 1.4,
          active: true,
          mesh: rock,
          warningMesh: warn,
        });
      }
    }

    // Lightning Strikes (Map 6 & Map 8)
    if (this.currentMapDef.hasLightning) {
      this.lightningSpawnTimer -= dt;
      if (this.lightningSpawnTimer <= 0) {
        this.lightningSpawnTimer = 4.2;
        const tx = p.pos.x + (Math.random() - 0.5) * 6;
        const tz = p.pos.z + (Math.random() - 0.5) * 6;
        const warn = new THREE.Mesh(
          new THREE.RingGeometry(0.5, 2.5, 22).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72, side: THREE.DoubleSide })
        );
        warn.position.set(tx, 0.05, tz);
        const bolt = new THREE.Mesh(
          new THREE.CylinderGeometry(0.2, 0.3, 18, 6),
          new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
        );
        bolt.position.set(tx, 9, tz);
        bolt.visible = false;
        this.scene.add(warn, bolt);
        this.builtMap.hazards.push({
          kind: 'lightning',
          x: tx,
          z: tz,
          radius: 2.5,
          timer: 0,
          duration: 1.35,
          active: true,
          mesh: bolt,
          warningMesh: warn,
        });
      }
    }

    // Sweeping Ocean Waves (Map 8)
    if (this.currentMapDef.hasSweepingWaves) {
      this.waveSweepTimer -= dt;
      if (this.waveSweepTimer <= 0) {
        this.waveSweepTimer = 8.5;
        const waveMesh = new THREE.Mesh(
          new THREE.BoxGeometry(28, 1.4, 2.4),
          new THREE.MeshStandardMaterial({ color: 0x0284c7, transparent: true, opacity: 0.62, roughness: 0.2 })
        );
        waveMesh.position.set(0, 0.7, -22);
        this.builtMap.deckGroup.add(waveMesh);
        this.builtMap.hazards.push({
          kind: 'wave',
          x: 0,
          z: -22,
          radius: 2.0,
          timer: 0,
          duration: 3.4,
          active: true,
          mesh: waveMesh,
        });
      }
    }

    // Update all active hazards
    for (let i = this.builtMap.hazards.length - 1; i >= 0; i--) {
      const h = this.builtMap.hazards[i];
      h.timer += dt;

      if (h.kind === 'lava' || h.kind === 'poison') {
        const dist = Math.hypot(p.pos.x - h.x, p.pos.z - h.z);
        if (dist < h.radius && p.pos.y < 0.8 && Math.random() < dt * 2.4) {
          this.applyDamageToLocalPlayer(h.kind === 'lava' ? 16 : 9, 0, 0, true);
        }
      } else if (h.kind === 'spike') {
        const cycle = h.timer % 4.0;
        const isUp = cycle > 2.4 && cycle < 3.4;
        h.active = isUp;
        h.mesh.children.forEach((ch, idx) => {
          if (idx > 0) ch.position.y = THREE.MathUtils.lerp(ch.position.y, isUp ? 0.52 : -0.5, dt * 15);
        });
        if (isUp && Math.hypot(p.pos.x - h.x, p.pos.z - h.z) < h.radius && p.pos.y < 0.7) {
          this.applyDamageToLocalPlayer(18, 0, 0, true);
        }
      } else if (h.kind === 'blade') {
        const swing = Math.sin(h.timer * 2.4) * 1.15;
        h.mesh.rotation.z = swing;
        const tipX = h.x - Math.sin(swing) * 5.6;
        const tipY = 6.8 - Math.cos(swing) * 5.6;
        if (tipY < 2.2 && Math.hypot(p.pos.x - tipX, p.pos.z - h.z) < 1.5) {
          this.applyDamageToLocalPlayer(24, Math.cos(swing), 0, true);
        }
      } else if (h.kind === 'rock') {
        const prog = h.timer / h.duration;
        h.mesh.position.y = THREE.MathUtils.lerp(16, 0.8, Math.min(1, prog));
        if (prog >= 1) {
          this.particles.emitDust(h.x, 0.2, h.z, 12);
          this.audioManager.playWeaponImpact({
            pos: { x: h.x, y: 0.2, z: h.z },
            weapon: 'heavy_melee',
            surface: 'stone',
          });
          if (Math.hypot(p.pos.x - h.x, p.pos.z - h.z) < h.radius) {
            this.applyDamageToLocalPlayer(28, 0, 0, true);
          }
          this.scene.remove(h.mesh);
          if (h.warningMesh) this.scene.remove(h.warningMesh);
          this.builtMap.hazards.splice(i, 1);
        }
      } else if (h.kind === 'lightning') {
        if (h.timer >= h.duration) {
          h.mesh.visible = true;
          this.audioManager.playWeaponImpact({
            pos: { x: h.x, y: 0.2, z: h.z },
            weapon: 'lightning',
            surface: 'stone',
            damageType: 'shock',
          });
          this.particles.emitShockwave(h.x, 0.1, h.z, 0x38bdf8, 0.4, h.radius * 1.2, 0.35);
          if (Math.hypot(p.pos.x - h.x, p.pos.z - h.z) < h.radius) {
            this.applyDamageToLocalPlayer(30, 0, 0, true);
          }
          this.scene.remove(h.mesh);
          if (h.warningMesh) this.scene.remove(h.warningMesh);
          this.builtMap.hazards.splice(i, 1);
        }
      } else if (h.kind === 'wave') {
        h.z += 13 * dt;
        h.mesh.position.z = h.z;
        if (Math.abs(p.pos.z - h.z) < 1.5 && p.pos.y < 1.2) {
          p.vel.z += 28 * dt;
          this.applyDamageToLocalPlayer(12, 0, 1, true);
        }
        if (h.timer >= h.duration) {
          this.builtMap.deckGroup.remove(h.mesh);
          this.builtMap.hazards.splice(i, 1);
        }
      }
    }

    // Pickups rotation & collection
    for (const pk of this.builtMap.pickups) {
      if (!pk.active) {
        if (pk.id < 1000) {
          pk.respawnTimer -= dt;
          if (pk.respawnTimer <= 0) {
            pk.active = true;
            pk.mesh.visible = true;
          }
        }
        continue;
      }
      pk.mesh.rotation.y += dt * 2.2;
      if (Math.hypot(p.pos.x - pk.x, p.pos.z - pk.z) < 1.45 && !p.dead) {
        pk.active = false;
        pk.mesh.visible = false;
        pk.respawnTimer = 22;
        audioEngine.playPickup();
        if (pk.kind === 'health') {
          p.hp = Math.min(p.maxHp, p.hp + 55);
          this.emitFloatingNumber(p.pos.x, 2.0, p.pos.z, 55, false, false, true);
        } else {
          p.energy = Math.min(p.maxEnergy, p.energy + 45);
          this.emitFloatingNumber(p.pos.x, 2.0, p.pos.z, 45, true, false, true);
        }
      }
    }
  }

  private updateCamera(rawDt: number) {
    if (!this.localPlayer) return;
    const p = this.localPlayer;

    if (this.keys.has('ArrowLeft')) this.camYaw += 2.2 * rawDt;
    if (this.keys.has('ArrowRight')) this.camYaw -= 2.2 * rawDt;
    const ySign = this.settings.invertY ? -1 : 1;
    if (this.keys.has('ArrowUp')) this.camPitch = THREE.MathUtils.clamp(this.camPitch - 1.2 * rawDt * ySign, -0.55, 0.85);
    if (this.keys.has('ArrowDown')) this.camPitch = THREE.MathUtils.clamp(this.camPitch + 1.2 * rawDt * ySign, -0.55, 0.85);

    // Smooth ADS blend & FOV zoom for ADS / 4x Sniper Scope / Sprint / Dash kick
    const adsTarget = p.isAds && !p.dead && !p.isParachuting && p.activeWeapon !== 'knife' ? 1 : 0;
    this.adsBlend = THREE.MathUtils.damp(this.adsBlend, adsTarget, adsTarget > this.adsBlend ? 18 : 13, rawDt);

    const baseFov = this.settings.fov || 62;
    const targetFov = p.isAds
      ? p.activeWeapon === 'sniper'
        ? 19
        : Math.max(30, baseFov - 26)
      : (p.action === 'run' ? baseFov + 5 : baseFov) + this.motionBlurImpulse * 6.5;
    this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, p.isAds ? 18 : 13, rawDt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    // Lock-on camera yaw assist
    if (this.lockedEnemyId !== null) {
      const target = this.enemies.find((e) => e.id === this.lockedEnemyId && e.aiState !== 'dead');
      if (target) {
        const desiredYaw = Math.atan2(p.pos.x - target.pos.x, p.pos.z - target.pos.z);
        let diff = desiredYaw - this.camYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.camYaw += diff * Math.min(1, rawDt * 7);
      } else {
        this.lockedEnemyId = null;
      }
    }

    if (this.cameraZoomImpulse > 0) {
      this.cameraZoomImpulse = Math.max(0, this.cameraZoomImpulse - rawDt * 4.5);
    }
    if (this.shakeIntensity > 0) {
      this.shakeTime += rawDt * 46;
      this.shakeIntensity = Math.max(0, this.shakeIntensity - rawDt * 2.4);
    }

    const shakeScale = this.settings.cameraShakeScale ?? 1.0;
    const shakeTrauma = Math.pow(this.shakeIntensity, 1.35) * shakeScale;
    const sx = (Math.sin(this.shakeTime * 1.13) * 0.65 + (Math.random() - 0.5) * 0.7) * shakeTrauma * 0.52;
    const sy = (Math.cos(this.shakeTime * 1.47) * 0.65 + (Math.random() - 0.5) * 0.7) * shakeTrauma * 0.46;
    const shakeRoll = Math.sin(this.shakeTime * 0.91) * shakeTrauma * 0.042;
    const shakePitchKick = Math.cos(this.shakeTime * 1.29) * shakeTrauma * 0.028;
    const eyeHeight = p.isCrouching ? 1.05 : 1.56;

    // Shared shoulder framing parameters (synchronized between camera and crosshair raycast)
    const desiredShoulderOffset = THREE.MathUtils.lerp(0.65, 0.42, this.adsBlend) * this.shoulderSide;
    this.shoulderOffsetSmooth = THREE.MathUtils.damp(this.shoulderOffsetSmooth, desiredShoulderOffset, 18, rawDt);

    if ((this.cameraMode === 'fps' || (p.isAds && p.activeWeapon === 'sniper')) && !p.dead) {
      // First-Person View or 4x Scope Sniper Camera
      const bobY =
        Math.hypot(p.vel.x, p.vel.z) > 0.5 && p.grounded && !p.isAds
          ? Math.sin(p.animTime * 11) * 0.032
          : 0;
      this.camera.position.set(p.pos.x + sx * 0.25, p.pos.y + eyeHeight + bobY + sy * 0.25, p.pos.z);
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.set(-this.camPitch + shakePitchKick, this.camYaw, shakeRoll);
    } else {
      // Over-the-Shoulder Third-Person Tactical Camera with Tight ADS Shoulder Zoom, Crowd Pullback & Anti-Clip Wall Raycast
      const cosP = Math.cos(this.camPitch);
      const fwdX = -Math.sin(this.camYaw) * cosP;
      const fwdY = -Math.sin(this.camPitch);
      const fwdZ = -Math.cos(this.camYaw) * cosP;

      const rightX = Math.cos(this.camYaw);
      const rightZ = -Math.sin(this.camYaw);

      const shoulderX = p.pos.x + rightX * this.shoulderOffsetSmooth;
      const baseShoulderY = p.action === 'slide' ? 0.92 : p.isCrouching ? 1.15 : 1.62;
      const adsDropY = p.isCrouching ? 0.06 : 0.08;
      const shoulderY = p.pos.y + baseShoulderY - adsDropY * this.adsBlend;
      const shoulderZ = p.pos.z + rightZ * this.shoulderOffsetSmooth;

      let nearbyCount = 0;
      for (const e of this.enemies) {
        if (e.aiState !== 'dead' && e.type !== 'dummy' && e.pos.distanceToSquared(p.pos) < 81) {
          nearbyCount++;
        }
      }
      const crowdPullback = nearbyCount >= 2 ? Math.min(1.1, (nearbyCount - 1) * 0.28) : 0;

      const adsDist = p.isCrouching ? 1.32 : 1.42;
      let desiredDist = p.isParachuting
        ? 6.2
        : THREE.MathUtils.lerp(3.55 + crowdPullback - this.cameraZoomImpulse * 0.6, adsDist, this.adsBlend);
      if (this.openWorld) {
        const hitDist = this.openWorld.raycastColliders(
          shoulderX,
          shoulderY,
          shoulderZ,
          -fwdX,
          -fwdY,
          -fwdZ,
          desiredDist + 0.35
        );
        if (hitDist !== null) {
          desiredDist = Math.max(0.65, hitDist - 0.32);
        }
      }
      this.cameraDistSmooth = THREE.MathUtils.damp(
        this.cameraDistSmooth,
        desiredDist,
        desiredDist < this.cameraDistSmooth ? 26 : 13,
        rawDt
      );

      const targetX = shoulderX - fwdX * this.cameraDistSmooth;
      const rawTargetY = shoulderY - fwdY * this.cameraDistSmooth;
      const targetZ = shoulderZ - fwdZ * this.cameraDistSmooth;
      const groundCamFloor = this.openWorld ? getOpenWorldTerrainHeight(targetX, targetZ) + 0.55 : 0.45;
      const targetY = Math.max(groundCamFloor, rawTargetY);

      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, targetX, 24, rawDt) + sx;
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, targetY, 24, rawDt) + sy;
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, targetZ, 24, rawDt);

      this.camera.lookAt(shoulderX + fwdX * 32, shoulderY + fwdY * 32, shoulderZ + fwdZ * 32);
      if (shakeTrauma > 0.001) {
        this.camera.rotateX(shakePitchKick);
        this.camera.rotateZ(shakeRoll);
      }
    }

    // Keep key directional shadow bounds centered on player
    this.sunLight.position.set(p.pos.x + 22, p.pos.y + 34, p.pos.z + 18);
    this.sunLight.target.position.copy(p.pos);
  }

  private updateCrosshairAimTarget(p: PlayerEntity, maxRange = 120) {
    const cosP = Math.cos(this.camPitch);
    const fwdX = -Math.sin(this.camYaw) * cosP;
    const fwdY = -Math.sin(this.camPitch);
    const fwdZ = -Math.cos(this.camYaw) * cosP;

    let originX = p.pos.x;
    let originY = p.pos.y + (p.isCrouching ? 1.05 : 1.56);
    let originZ = p.pos.z;
    let minAimDist = 2.2;

    if (this.cameraMode === 'tps' && !(p.isAds && p.activeWeapon === 'sniper')) {
      const rightX = Math.cos(this.camYaw);
      const rightZ = -Math.sin(this.camYaw);
      const shoulderX = p.pos.x + rightX * this.shoulderOffsetSmooth;
      const baseShoulderY = p.action === 'slide' ? 0.92 : p.isCrouching ? 1.15 : 1.62;
      const adsDropY = p.isCrouching ? 0.06 : 0.08;
      const shoulderY = p.pos.y + baseShoulderY - adsDropY * this.adsBlend;
      const shoulderZ = p.pos.z + rightZ * this.shoulderOffsetSmooth;
      originX = shoulderX - fwdX * this.cameraDistSmooth;
      originY = shoulderY - fwdY * this.cameraDistSmooth;
      originZ = shoulderZ - fwdZ * this.cameraDistSmooth;
      minAimDist = this.cameraDistSmooth + 1.8;
    }

    let bestT = maxRange;

    if (this.openWorld) {
      const colT = this.openWorld.raycastColliders(
        originX + fwdX * minAimDist,
        originY + fwdY * minAimDist,
        originZ + fwdZ * minAimDist,
        fwdX,
        fwdY,
        fwdZ,
        bestT - minAimDist
      );
      if (colT !== null && colT + minAimDist < bestT) bestT = colT + minAimDist;

      // Ground height ray-march for looking down at slopes/hills
      if (fwdY < -0.04) {
        const marchLimit = Math.min(bestT, 75);
        for (let t = minAimDist + 1.5; t <= marchLimit; t += 3.5) {
          const rx = originX + fwdX * t;
          const ry = originY + fwdY * t;
          const rz = originZ + fwdZ * t;
          const gy = Math.max(-0.25, getOpenWorldTerrainHeight(rx, rz));
          if (ry <= gy) {
            bestT = Math.min(bestT, t);
            break;
          }
        }
      }
    } else if (fwdY < -0.05) {
      const tPlane = -originY / fwdY;
      if (tPlane > minAimDist && tPlane < bestT) {
        bestT = tPlane;
      }
    }

    const assistStrength = this.settings.aimAssistStrength ?? 0;
    let aimAssistPoint: THREE.Vector3 | null = null;
    let bestAssistPerp = 1.65 * assistStrength;

    for (const e of this.enemies) {
      if (e.aiState === 'dead') continue;
      const ex = e.pos.x - originX;
      const ey = e.pos.y + 1.05 * e.visual.baseScale - originY;
      const ez = e.pos.z - originZ;
      const proj = ex * fwdX + ey * fwdY + ez * fwdZ;
      if (proj > minAimDist && proj < bestT) {
        const perpSq = ex * ex + ey * ey + ez * ez - proj * proj;
        const r = e.hitRadius * 0.95;
        if (perpSq <= r * r) {
          bestT = proj;
          aimAssistPoint = null;
        } else if (assistStrength > 0.01 && perpSq < bestAssistPerp * bestAssistPerp) {
          bestAssistPerp = Math.sqrt(perpSq);
          aimAssistPoint = _vec3B.set(e.pos.x, e.pos.y + 1.05 * e.visual.baseScale, e.pos.z);
        }
      }
    }

    if (this.builtMap) {
      for (const d of this.builtMap.destructibles) {
        if (d.destroyed) continue;
        const dx = d.x - originX;
        const dy = 0.7 - originY;
        const dz = d.z - originZ;
        const proj = dx * fwdX + dy * fwdY + dz * fwdZ;
        if (proj > minAimDist && proj < bestT) {
          const perpSq = dx * dx + dy * dy + dz * dz - proj * proj;
          const r = d.radius + 0.25;
          if (perpSq <= r * r) {
            bestT = proj;
          }
        }
      }
    }

    const finalDist = Math.max(minAimDist + 3.5, bestT);
    p.aimTargetWorld.set(
      originX + fwdX * finalDist,
      originY + fwdY * finalDist,
      originZ + fwdZ * finalDist
    );
    if (aimAssistPoint && assistStrength > 0.01) {
      p.aimTargetWorld.lerp(aimAssistPoint, Math.min(0.85, assistStrength * 0.75));
    }
    p.hasAimTarget = true;
  }

  private finishMatch(victory: boolean) {
    if (this.matchEnded) return;
    this.matchEnded = true;
    this.paused = true;
    if (document.pointerLockElement) document.exitPointerLock();

    if (victory) audioEngine.playVictory();
    else audioEngine.playDefeat();

    const mapTitle = this.gameMode === 'open_world' ? 'Iron Bermuda Island' : this.currentMapDef.name;
    let result: MapCompleteStats;
    if (victory && this.gameMode !== 'versus' && this.gameMode !== 'training' && this.gameMode !== 'open_world') {
      const rec = recordMapCompletion({
        mapId: this.currentMapDef.id,
        score: this.score,
        timeSeconds: this.elapsedTime,
        damageTaken: this.damageTaken,
        maxCombo: this.maxCombo,
        difficulty: this.difficultyMode,
        isCoop: this.remotePlayers.size > 0,
        playerName: this.settings.playerName,
      });
      result = {
        mapId: this.currentMapDef.id,
        mapName: mapTitle,
        victory: true,
        timeSeconds: this.elapsedTime,
        maxCombo: this.maxCombo,
        damageTaken: this.damageTaken,
        score: this.score,
        stars: rec.stars,
        newlyUnlockedMap: rec.newlyUnlockedMap,
        newlyUnlockedSkin: rec.newlyUnlockedSkin,
        newlyUnlockedHeroCostume: rec.newlyUnlockedHeroCostume,
        newlyUnlockedAchievements: rec.newlyUnlockedAchievements,
        isFinalVictory: this.currentMapDef.id === 10,
      };
    } else {
      result = {
        mapId: this.currentMapDef.id,
        mapName: mapTitle,
        victory,
        timeSeconds: this.elapsedTime,
        maxCombo: this.maxCombo,
        damageTaken: this.damageTaken,
        score: this.score + (this.gameMode === 'open_world' && victory ? 2500 : 0),
        stars: victory ? 3 : 0,
        newlyUnlockedMap: null,
        newlyUnlockedSkin: null,
        newlyUnlockedAchievements: [],
        isFinalVictory: false,
      };
    }

    this.callbacks.onMapComplete(result);
  }

  private emitHud(rawDt: number) {
    this.hudEmitAccum += rawDt;
    if (this.hudEmitAccum < 0.05 || !this.localPlayer || (!this.builtMap && !this.openWorld)) return;
    this.hudEmitAccum = 0;

    const p = this.localPlayer;
    const bossEntity = this.enemies.find((e) => e.isBoss && e.aiState !== 'dead');
    const lockedTarget = this.lockedEnemyId
      ? this.enemies.find((e) => e.id === this.lockedEnemyId && e.aiState !== 'dead')
      : null;

    const teammates = Array.from(this.remotePlayers.values()).map((rp) => ({
      id: rp.id,
      name: rp.name,
      hp: rp.hp,
      maxHp: rp.maxHp,
      dead: rp.dead,
      revivesLeft: rp.revivesLeft,
      skinId: rp.skinId,
      pos: [rp.pos.x, rp.pos.z] as [number, number],
    }));

    let canReviveTeammateName: string | null = null;
    if (this.gameMode === 'coop') {
      for (const rp of this.remotePlayers.values()) {
        if (rp.dead && rp.revivesLeft > 0 && rp.pos.distanceTo(p.pos) < 3.0) {
          canReviveTeammateName = rp.name;
          break;
        }
      }
    }

    const aliveEnemies = this.enemies.filter((e) => e.aiState !== 'dead' && e.type !== 'dummy');
    const isOw = Boolean(this.openWorld);
    const groundY = isOw ? getOpenWorldTerrainHeight(p.pos.x, p.pos.z) : 0;
    const distFromZone = Math.hypot(p.pos.x - this.zoneCenter.x, p.pos.z - this.zoneCenter.y);

    this.callbacks.onHudUpdate({
      hp: Math.round(p.hp),
      maxHp: p.maxHp,
      stamina: Math.round(p.stamina),
      maxStamina: p.maxStamina,
      energy: Math.round(p.energy),
      maxEnergy: p.maxEnergy,
      comboCount: this.comboCount,
      comboTimer: this.comboTimer,
      score: this.score,
      wave: this.waveIndex + 1,
      totalWaves: this.currentMapDef.waves.length,
      enemiesRemaining: aliveEnemies.length,
      waveBreakTimer: this.waveBreakTimer,
      damageTaken: this.damageTaken,
      elapsedTime: this.elapsedTime,
      lastStandActive: p.lastStandTimer > 0,
      lockedTargetName: lockedTarget ? lockedTarget.name : null,
      revivesLeft: p.revivesLeft,
      canReviveTeammateName,
      activePrompt: this.activePrompt,
      boss: bossEntity
        ? {
            name: bossEntity.name,
            subtitle:
              bossEntity.type === 'warlord'
                ? `Phase ${bossEntity.bossPhase} / 3`
                : 'Map Guardian',
            hp: bossEntity.hp,
            maxHp: bossEntity.maxHp,
            phase: bossEntity.bossPhase,
            ultimateCharge: bossEntity.bossUltimateCharge,
            unblockableWarning: bossEntity.isUnblockable && bossEntity.aiState === 'windup',
          }
        : null,
      teammates,
      playerPos: [p.pos.x, p.pos.z],
      playerRotY: p.rotY,
      camYaw: this.camYaw,
      enemyDots: aliveEnemies
        .filter((e) => e.isBoss || !isOw || Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) < 95)
        .map((e) => ({
          x: e.pos.x,
          z: e.pos.z,
          isBoss: e.isBoss,
          bossPhase: e.isBoss ? e.bossPhase : undefined,
          isElite: e.isElite,
          isWindup: e.aiState === 'windup',
          isUnblockable: e.isUnblockable && e.aiState === 'windup',
          hpRatio: e.maxHp > 0 ? Math.max(0, Math.min(1, e.hp / e.maxHp)) : 1,
        })),
      pickupDots: this.openWorld
        ? this.openWorld.lootItems
            .filter((l) => l.active)
            .map((l) => ({ x: l.x, z: l.z, kind: l.kind }))
        : (this.builtMap?.pickups || [])
            .filter((pk) => pk.active)
            .map((pk) => ({ x: pk.x, z: pk.z, kind: pk.kind })),
      pingMs: networkManager.pingMs,
      arenaRadius: this.openWorld ? this.openWorld.islandRadius : this.builtMap!.currentSafeRadius,
      cutsceneText:
        this.cutsceneMode === 'intro'
          ? 'THE WARLORD — Sovereign of the Throne of Ashes'
          : this.cutsceneMode === 'victory'
            ? 'THE WARLORD HAS FALLEN'
            : null,
      emoteBanner: this.emoteBanner,
      ammo: p.ammo,
      maxAmmo: p.maxAmmo,
      reloading: p.reloading,
      cameraMode: this.cameraMode,
      hitMarkerActive: this.hitMarkerTimer > 0,
      activeWeapon: p.activeWeapon,
      isAds: p.isAds,
      isCrouching: p.isCrouching,
      armorLevel: p.armorLevel,
      armorHp: Math.round(p.armorHp),
      medkits: p.medkits,
      kills: p.kills,
      isOpenWorld: isOw,
      aliveCount: isOw ? aliveEnemies.length + (p.dead ? 0 : 1) : aliveEnemies.length,
      zonePhase: this.zonePhase,
      zoneTimer: Math.max(0, this.zoneTimer),
      inSafeZone: !isOw || distFromZone <= this.zoneRadius,
      zoneRadius: this.zoneRadius,
      zoneCenter: [this.zoneCenter.x, this.zoneCenter.y],
      nextZoneRadius: this.nextZoneRadius,
      nextZoneCenter: [this.nextZoneCenter.x, this.nextZoneCenter.y],
      airdropPos:
        this.openWorld?.airdropActive && !this.openWorld.airdropLooted
          ? [this.openWorld.airdropPos.x, this.openWorld.airdropPos.z]
          : null,
      isParachuting: p.isParachuting,
      altitude: Math.max(0, Math.round(p.pos.y - groundY)),
      pointerLocked: this.pointerLocked,
      showFullMap: this.showFullMap,
      heroId: p.heroId,
      heroName: getHeroDef(p.heroId).name,
      specialCooldown: Number(p.specialCooldown.toFixed(1)),
      specialMaxCooldown: p.specialMaxCooldown,
      ultimateActiveTimer: p.ultimateActiveTimer,
      flightFuel: Number(p.flightFuel.toFixed(1)),
      flightMaxFuel: p.flightMaxFuel,
      ragePct:
        p.heroId === 'titan_rage'
          ? Math.round((1 - p.hp / Math.max(1, p.maxHp)) * 100)
          : 0,
      trickArrowType: p.trickArrowType,
      synergyBanner: this.synergyBanner,
      fps: this.currentFps,
      frameTimeMs: this.currentFrameMs,
      resolutionScale: this.resolutionScale,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      lodCounts: this.lodCounts,
      perfOverlayVisible: this.perfOverlayVisible,
      qualityPreset: this.settings.quality,
      fpsTarget: this.settings.fpsTarget ?? 30,
      workerAiActive: Boolean(this.spatialWorker),
      elementalAmmo: this.getActiveWeaponElement(),
      killFeed: this.killFeed.filter((k) => performance.now() - k.ts < 8000),
      freeForAllBots: this.freeForAllBots,
    });
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.spatialWorker?.terminate();
    this.spatialWorker = null;
    this.unbindEvents();
    this.cleanupMatch();
    this.gtaoPass?.dispose();
    this.gtaoPass = null;
    this.particles.dispose();
    this.bloodDecals.dispose();
    this.assetLoader.dispose();
    this.audioManager.dispose();
    audioEngine.stopMusic();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
