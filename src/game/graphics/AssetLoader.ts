import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const ASSET_FOLDERS = {
  heroes: '/assets/models/heroes',
  enemies: '/assets/models/enemies',
  props: '/assets/models/props',
  environments: '/assets/models/environments',
  animations: '/assets/animations',
  textures: '/assets/textures',
  hdr: '/assets/hdr',
  audio: '/assets/audio',
} as const;

export interface AssetManifest {
  models: {
    heroes: Record<string, string>;
    enemies: Record<string, string>;
    props: Record<string, string>;
    environments: Record<string, string>;
  };
  animations: Record<string, string>;
  textures: Record<string, string>;
  hdr: Record<string, string>;
  audio: Record<string, string>;
}

const EMPTY_MANIFEST: AssetManifest = {
  models: { heroes: {}, enemies: {}, props: {}, environments: {} },
  animations: {},
  textures: {},
  hdr: {},
  audio: {},
};

const MIXAMO_BONE_MAP: Record<string, string> = {
  Hips: 'hips',
  Spine: 'torso',
  Spine1: 'torso',
  Spine2: 'torso',
  Head: 'head',
  LeftArm: 'leftArm',
  LeftForeArm: 'leftForearm',
  RightArm: 'rightArm',
  RightForeArm: 'rightForearm',
  LeftUpLeg: 'leftLeg',
  LeftLeg: 'leftKnee',
  LeftFoot: 'leftFoot',
  RightUpLeg: 'rightLeg',
  RightLeg: 'rightKnee',
  RightFoot: 'rightFoot',
};

/**
 * Stage A + D Asset, KTX2 Texture, FBX/GLB Mixamo Animation & IBL Loader.
 * Reads /assets/manifest.json first so zero 404 requests occur until external assets are registered,
 * while retaining full procedural PBR & PMREM fallbacks.
 */
export class AssetLoader {
  private gltfLoader: GLTFLoader;
  private dracoLoader: DRACOLoader;
  private fbxLoader: FBXLoader;
  private ktx2Loader: KTX2Loader | null = null;
  private rgbeLoader: RGBELoader;
  private textureLoader: THREE.TextureLoader;
  private envCache = new Map<string, THREE.Texture>();
  private clipCache = new Map<string, THREE.AnimationClip>();
  private texCache = new Map<string, THREE.Texture>();
  private manifestPromise: Promise<AssetManifest> | null = null;
  private manifest: AssetManifest | null = null;

  constructor() {
    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
    this.fbxLoader = new FBXLoader();
    this.rgbeLoader = new RGBELoader();
    this.textureLoader = new THREE.TextureLoader();
  }

  public initKtx2(renderer: THREE.WebGLRenderer) {
    if (this.ktx2Loader) return;
    const loader = new KTX2Loader();
    loader.setTranscoderPath('https://unpkg.com/three@0.187.0/examples/jsm/libs/basis/');
    loader.detectSupport(renderer);
    this.ktx2Loader = loader;
    this.gltfLoader.setKTX2Loader(loader);
  }

  public async loadManifest(): Promise<AssetManifest> {
    if (this.manifest) return this.manifest;
    if (!this.manifestPromise) {
      this.manifestPromise = fetch('/assets/manifest.json')
        .then((r) => (r.ok ? r.json() : EMPTY_MANIFEST))
        .then((data) => {
          this.manifest = {
            models: {
              heroes: data?.models?.heroes || {},
              enemies: data?.models?.enemies || {},
              props: data?.models?.props || {},
              environments: data?.models?.environments || {},
            },
            animations: data?.animations || {},
            textures: data?.textures || {},
            hdr: data?.hdr || {},
            audio: data?.audio || {},
          };
          return this.manifest;
        })
        .catch(() => {
          this.manifest = EMPTY_MANIFEST;
          return EMPTY_MANIFEST;
        });
    }
    return this.manifestPromise;
  }

  private async loadGltfFromUrl(url: string): Promise<GLTF | null> {
    try {
      const gltf = await this.gltfLoader.loadAsync(url);
      gltf.scene.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });
      return gltf;
    } catch {
      return null;
    }
  }

  public async tryLoadHeroModel(heroId: string): Promise<GLTF | null> {
    const manifest = await this.loadManifest();
    const url = manifest.models.heroes[heroId];
    return url ? this.loadGltfFromUrl(url) : null;
  }

  public async tryLoadEnemyModel(enemyType: string): Promise<GLTF | null> {
    const manifest = await this.loadManifest();
    const url = manifest.models.enemies[enemyType];
    return url ? this.loadGltfFromUrl(url) : null;
  }

  public async tryLoadPropModel(propKey: string): Promise<GLTF | null> {
    const manifest = await this.loadManifest();
    const url = manifest.models.props[propKey];
    return url ? this.loadGltfFromUrl(url) : null;
  }

  public async tryLoadEnvironmentModel(envKey: string): Promise<GLTF | null> {
    const manifest = await this.loadManifest();
    const url = manifest.models.environments[envKey];
    return url ? this.loadGltfFromUrl(url) : null;
  }

  public async tryLoadAnimationClip(animKey: string): Promise<THREE.AnimationClip | null> {
    const cached = this.clipCache.get(animKey);
    if (cached) return cached;
    const manifest = await this.loadManifest();
    const url = manifest.animations[animKey];
    if (!url) return null;
    try {
      let clip: THREE.AnimationClip | null = null;
      if (/\.fbx(\?|$)/i.test(url)) {
        const fbx = await this.fbxLoader.loadAsync(url);
        clip = fbx.animations[0] || null;
      } else {
        const gltf = await this.gltfLoader.loadAsync(url);
        clip = gltf.animations[0] || null;
      }
      if (clip) {
        clip.name = animKey;
        this.clipCache.set(animKey, clip);
      }
      return clip;
    } catch {
      return null;
    }
  }

  public async tryLoadTexture(
    texKey: string,
    renderer?: THREE.WebGLRenderer
  ): Promise<THREE.Texture | null> {
    const cached = this.texCache.get(texKey);
    if (cached) return cached;
    const manifest = await this.loadManifest();
    const url = manifest.textures[texKey];
    if (!url) return null;
    try {
      let tex: THREE.Texture;
      if (/\.ktx2(\?|$)/i.test(url)) {
        if (!this.ktx2Loader && renderer) {
          this.initKtx2(renderer);
        }
        if (!this.ktx2Loader) return null;
        tex = await this.ktx2Loader.loadAsync(url);
      } else {
        tex = await this.textureLoader.loadAsync(url);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        if (!/normal|roughness|metalness|ao/i.test(texKey)) {
          tex.colorSpace = THREE.SRGBColorSpace;
        }
      }
      this.texCache.set(texKey, tex);
      return tex;
    } catch {
      return null;
    }
  }

  public async loadModelWithFallback(
    url: string,
    createFallback: () => THREE.Object3D
  ): Promise<{ object: THREE.Object3D; gltf: GLTF | null }> {
    try {
      const res = await fetch(url, { method: 'HEAD' });
      if (!res.ok) {
        return { object: createFallback(), gltf: null };
      }
      const gltf = await this.gltfLoader.loadAsync(url);
      gltf.scene.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });
      return { object: gltf.scene, gltf };
    } catch {
      return { object: createFallback(), gltf: null };
    }
  }

  /**
   * Retargets Mixamo-named AnimationClips (`mixamorig:LeftArm.quaternion` -> `leftArm.quaternion`)
   * into a THREE.AnimationMixer bound to a fighter hierarchy.
   */
  public createMixerWithRetarget(
    root: THREE.Object3D,
    clips: THREE.AnimationClip[]
  ): { mixer: THREE.AnimationMixer; actions: Record<string, THREE.AnimationAction> } {
    const mixer = new THREE.AnimationMixer(root);
    const actions: Record<string, THREE.AnimationAction> = {};

    for (const srcClip of clips) {
      const retargetedTracks: THREE.KeyframeTrack[] = [];
      for (const track of srcClip.tracks) {
        const dotIdx = track.name.indexOf('.');
        if (dotIdx === -1) continue;
        const rawBone = track.name.slice(0, dotIdx).replace(/^mixamorig:?/i, '');
        const prop = track.name.slice(dotIdx + 1);
        const mappedBone = MIXAMO_BONE_MAP[rawBone] || rawBone;
        const cloned = track.clone();
        cloned.name = `${mappedBone}.${prop}`;
        retargetedTracks.push(cloned);
      }
      const retargeted = new THREE.AnimationClip(
        srcClip.name,
        srcClip.duration,
        retargetedTracks.length > 0 ? retargetedTracks : srcClip.tracks
      );
      actions[srcClip.name] = mixer.clipAction(retargeted);
    }

    return { mixer, actions };
  }

  public getThemeEnvironment(
    renderer: THREE.WebGLRenderer,
    themeKey: string,
    skyHex: number,
    accentHex: number,
    groundHex: number
  ): THREE.Texture {
    const cached = this.envCache.get(themeKey);
    if (cached) return cached;

    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new RoomEnvironment();
    envScene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = (obj as THREE.Mesh).material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
        if (m && 'color' in m) {
          if (obj.position.y > 2) {
            m.color.lerp(new THREE.Color(skyHex), 0.45);
          } else if (obj.position.y < -0.5) {
            m.color.lerp(new THREE.Color(groundHex), 0.65);
          } else {
            m.color.lerp(new THREE.Color(accentHex), 0.3);
          }
        }
      }
    });

    const tex = pmrem.fromScene(envScene, 0.045).texture;
    envScene.dispose();
    pmrem.dispose();
    this.envCache.set(themeKey, tex);
    return tex;
  }

  public async tryLoadMapHdr(
    renderer: THREE.WebGLRenderer,
    themeKey: string
  ): Promise<THREE.Texture | null> {
    const manifest = await this.loadManifest();
    const url = manifest.hdr[themeKey];
    if (!url) return null;
    return this.tryLoadHdrEnvironment(renderer, url);
  }

  public async tryLoadHdrEnvironment(
    renderer: THREE.WebGLRenderer,
    url: string
  ): Promise<THREE.Texture | null> {
    try {
      const res = await fetch(url, { method: 'HEAD' });
      if (!res.ok) return null;
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      const hdr = await this.rgbeLoader.loadAsync(url);
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      const env = pmrem.fromEquirectangular(hdr).texture;
      hdr.dispose();
      pmrem.dispose();
      return env;
    } catch {
      return null;
    }
  }

  public dispose() {
    this.dracoLoader.dispose();
    this.ktx2Loader?.dispose();
    this.ktx2Loader = null;
    this.envCache.forEach((t) => t.dispose());
    this.envCache.clear();
    this.texCache.forEach((t) => t.dispose());
    this.texCache.clear();
    this.clipCache.clear();
  }
}
