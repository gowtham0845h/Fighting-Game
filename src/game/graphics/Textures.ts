import * as THREE from 'three';

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeColorTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  maxAniso: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function heightCanvasToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  strength = 3.0
): THREE.DataTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const ctx = heightCanvas.getContext('2d')!;
  const src = ctx.getImageData(0, 0, w, h).data;
  const dst = new Uint8Array(w * h * 4);

  const sample = (x: number, y: number) => {
    const cx = ((x % w) + w) % w;
    const cy = ((y % h) + h) % h;
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hU = sample(x, y - 1);
      const hD = sample(x, y + 1);
      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const dz = 1.0;
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const idx = (y * w + x) * 4;
      dst[idx] = Math.round(((dx / len) * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round(((dz / len) * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(dst, w, h, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralTexturePack {
  stoneMap: THREE.CanvasTexture;
  stoneNormal: THREE.DataTexture;
  darkStoneMap: THREE.CanvasTexture;
  iceMap: THREE.CanvasTexture;
  woodMap: THREE.CanvasTexture;
  lavaMap: THREE.CanvasTexture;
  metalNormal: THREE.DataTexture;
  gunmetalMap: THREE.CanvasTexture;
  fabricMap: THREE.CanvasTexture;
  fabricNormal: THREE.DataTexture;
  camoMap: THREE.CanvasTexture;
  skinMap: THREE.CanvasTexture;
  skinNormal: THREE.DataTexture;
  faceMap: THREE.CanvasTexture;
  eyeMap: THREE.CanvasTexture;
  grassTerrainMap: THREE.CanvasTexture;
  terrainNormal: THREE.DataTexture;
  barkMap: THREE.CanvasTexture;
  corrugatedMap: THREE.CanvasTexture;
  corrugatedNormal: THREE.DataTexture;
  stuccoMap: THREE.CanvasTexture;
  waterNormal: THREE.DataTexture;
  radialShadow: THREE.CanvasTexture;
  particleSprite: THREE.CanvasTexture;
  decalAtlasMap: THREE.CanvasTexture;
  bloodSplatterAtlasMap: THREE.CanvasTexture;
}

export function createTexturePack(maxAniso: number): ProceduralTexturePack {
  // 1. Realistic weathered concrete / stone pavers (512x512)
  const [stoneC, stoneCtx] = createCanvas(512);
  const [heightC, heightCtx] = createCanvas(512);
  stoneCtx.fillStyle = '#4f4c47';
  stoneCtx.fillRect(0, 0, 512, 512);
  heightCtx.fillStyle = '#787878';
  heightCtx.fillRect(0, 0, 512, 512);

  const rows = 8;
  const cols = 8;
  const cw = 512 / cols;
  const ch = 512 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ox = r % 2 === 0 ? 0 : cw * 0.5;
      const x = (c * cw + ox) % 512;
      const y = r * ch;
      const shade = 70 + ((r * 17 + c * 29) % 26);
      stoneCtx.fillStyle = `rgb(${shade}, ${shade - 2}, ${shade - 6})`;
      stoneCtx.fillRect(x + 2, y + 2, cw - 4, ch - 4);
      heightCtx.fillStyle = `rgb(${155 + ((r + c) % 4) * 12}, ${155}, ${155})`;
      heightCtx.fillRect(x + 3, y + 3, cw - 6, ch - 6);
    }
  }
  // Fine grit, cracks, and weathering
  for (let i = 0; i < 4200; i++) {
    const x = (i * 97 + (i % 13) * 19) % 512;
    const y = (i * 151 + (i % 7) * 31) % 512;
    const v = 35 + (i % 80);
    stoneCtx.fillStyle = `rgba(${v},${v},${v},0.22)`;
    stoneCtx.fillRect(x, y, 2 + (i % 3), 2 + (i % 2));
    heightCtx.fillStyle = `rgba(${v + 45},${v + 45},${v + 45},0.3)`;
    heightCtx.fillRect(x, y, 2, 2);
  }
  const stoneMap = finalizeColorTexture(stoneC, 8, 8, maxAniso);
  const stoneNormal = heightCanvasToNormalTexture(heightC, 8, 8, 2.8);

  // 2. Dark obsidian/asphalt tactical floor
  const [darkC, darkCtx] = createCanvas(512);
  darkCtx.fillStyle = '#1b1a1e';
  darkCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 5000; i++) {
    const x = (i * 83) % 512;
    const y = (i * 193) % 512;
    const s = 18 + (i % 28);
    darkCtx.fillStyle = `rgba(${s},${s},${s + 4},0.45)`;
    darkCtx.fillRect(x, y, 3, 3);
  }
  for (let i = 0; i < 28; i++) {
    darkCtx.strokeStyle = 'rgba(220, 70, 35, 0.2)';
    darkCtx.lineWidth = 1.5;
    darkCtx.beginPath();
    const sx = (i * 73) % 512;
    const sy = (i * 127) % 512;
    darkCtx.moveTo(sx, sy);
    darkCtx.lineTo(sx + 48, sy + 28);
    darkCtx.stroke();
  }
  const darkStoneMap = finalizeColorTexture(darkC, 8, 8, maxAniso);

  // 3. Realistic Glacial Ice
  const [iceC, iceCtx] = createCanvas(256);
  const iceGrad = iceCtx.createLinearGradient(0, 0, 256, 256);
  iceGrad.addColorStop(0, '#93c5fd');
  iceGrad.addColorStop(0.5, '#cbd5e1');
  iceGrad.addColorStop(1, '#7dd3fc');
  iceCtx.fillStyle = iceGrad;
  iceCtx.fillRect(0, 0, 256, 256);
  iceCtx.strokeStyle = 'rgba(255,255,255,0.48)';
  for (let i = 0; i < 40; i++) {
    iceCtx.lineWidth = 1 + (i % 2);
    iceCtx.beginPath();
    const x = (i * 41) % 256;
    const y = (i * 83) % 256;
    iceCtx.moveTo(x, y);
    iceCtx.lineTo(x + 42, y + 18);
    iceCtx.stroke();
  }
  const iceMap = finalizeColorTexture(iceC, 6, 6, maxAniso);

  // 4. Wood planks
  const [woodC, woodCtx] = createCanvas(256);
  woodCtx.fillStyle = '#473021';
  woodCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8; i++) {
    const shade = 58 + (i % 3) * 10;
    woodCtx.fillStyle = `rgb(${shade + 12}, ${shade - 8}, ${shade - 22})`;
    woodCtx.fillRect(0, i * 32 + 1, 256, 30);
    for (let g = 0; g < 18; g++) {
      woodCtx.fillStyle = 'rgba(20,10,5,0.14)';
      woodCtx.fillRect((g * 31) % 256, i * 32 + ((g * 7) % 28), 38, 1);
    }
  }
  const woodMap = finalizeColorTexture(woodC, 6, 6, maxAniso);

  // 5. Molten Lava
  const [lavaC, lavaCtx] = createCanvas(256);
  lavaCtx.fillStyle = '#6b210e';
  lavaCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 48; i++) {
    const x = (i * 61) % 256;
    const y = (i * 97) % 256;
    const rad = 18 + (i % 24);
    const g = lavaCtx.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, '#fef08a');
    g.addColorStop(0.45, '#f97316');
    g.addColorStop(1, 'rgba(107, 33, 14, 0)');
    lavaCtx.fillStyle = g;
    lavaCtx.beginPath();
    lavaCtx.arc(x, y, rad, 0, Math.PI * 2);
    lavaCtx.fill();
  }
  const lavaMap = finalizeColorTexture(lavaC, 4, 4, maxAniso);

  // 6. Brushed & Machined Gunmetal + Normal
  const [gunC, gunCtx] = createCanvas(256);
  const [metalH, metalHCtx] = createCanvas(256);
  gunCtx.fillStyle = '#27272a';
  gunCtx.fillRect(0, 0, 256, 256);
  metalHCtx.fillStyle = '#808080';
  metalHCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const v = 34 + ((y * 13) % 16);
    gunCtx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    gunCtx.fillRect(0, y, 256, 1);
    const hv = 116 + ((y * 17) % 24);
    metalHCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    metalHCtx.fillRect(0, y, 256, 1);
  }
  // Micro scratches on metal
  for (let i = 0; i < 90; i++) {
    gunCtx.strokeStyle = 'rgba(200,210,220,0.09)';
    gunCtx.beginPath();
    const x = (i * 37) % 256;
    const y = (i * 89) % 256;
    gunCtx.moveTo(x, y);
    gunCtx.lineTo(x + 22, y + ((i % 5) - 2));
    gunCtx.stroke();
  }
  const gunmetalMap = finalizeColorTexture(gunC, 1, 1, maxAniso);
  const metalNormal = heightCanvasToNormalTexture(metalH, 2, 2, 1.8);

  // 7. Tactical Ripstop Kevlar Fabric + Normal
  const [fabC, fabCtx] = createCanvas(256);
  const [fabH, fabHCtx] = createCanvas(256);
  fabCtx.fillStyle = '#333834';
  fabCtx.fillRect(0, 0, 256, 256);
  fabHCtx.fillStyle = '#808080';
  fabHCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 4) {
    for (let x = 0; x < 256; x += 4) {
      const check = ((x + y) / 4) % 2 === 0;
      fabCtx.fillStyle = check ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.08)';
      fabCtx.fillRect(x, y, 4, 4);
      fabHCtx.fillStyle = check ? '#969696' : '#6c6c6c';
      fabHCtx.fillRect(x, y, 4, 4);
    }
  }
  const fabricMap = finalizeColorTexture(fabC, 3, 3, maxAniso);
  const fabricNormal = heightCanvasToNormalTexture(fabH, 3, 3, 1.6);

  // 7b. Tactical Multicam Ripstop Combat Uniform (512x512)
  const [camoC, camoCtx] = createCanvas(512);
  camoCtx.fillStyle = '#5c614c';
  camoCtx.fillRect(0, 0, 512, 512);
  const camoColors = ['#434937', '#6d6b52', '#33362a', '#867e63', '#4f5742'];
  for (let i = 0; i < 65; i++) {
    camoCtx.fillStyle = camoColors[i % camoColors.length];
    const cx = (i * 97) % 512;
    const cy = (i * 151) % 512;
    camoCtx.beginPath();
    camoCtx.ellipse(
      cx,
      cy,
      26 + (i % 34),
      14 + ((i * 7) % 24),
      (i * 0.7) % Math.PI,
      0,
      Math.PI * 2
    );
    camoCtx.fill();
  }
  for (let y = 0; y < 512; y += 6) {
    camoCtx.fillStyle = 'rgba(0,0,0,0.06)';
    camoCtx.fillRect(0, y, 512, 1);
    camoCtx.fillRect(y, 0, 1, 512);
  }
  const camoMap = finalizeColorTexture(camoC, 2, 2, maxAniso);

  // 8. High-Resolution Realistic Human Skin Tone + Pore/Crease Normal Map (512x512)
  const [skinC, skinCtx] = createCanvas(512);
  const [skinH, skinHCtx] = createCanvas(512);
  const skinGrad = skinCtx.createLinearGradient(0, 0, 0, 512);
  skinGrad.addColorStop(0, '#d8a484');
  skinGrad.addColorStop(0.5, '#cf9877');
  skinGrad.addColorStop(1, '#c38867');
  skinCtx.fillStyle = skinGrad;
  skinCtx.fillRect(0, 0, 512, 512);
  skinHCtx.fillStyle = '#808080';
  skinHCtx.fillRect(0, 0, 512, 512);

  // Subtle subsurface capillary warmth & natural skin variation
  for (let i = 0; i < 42; i++) {
    const x = (i * 79) % 512;
    const y = (i * 113) % 512;
    const r = 32 + (i % 36);
    const rg = skinCtx.createRadialGradient(x, y, 4, x, y, r);
    rg.addColorStop(0, i % 2 === 0 ? 'rgba(196, 112, 92, 0.14)' : 'rgba(242, 206, 182, 0.12)');
    rg.addColorStop(1, 'rgba(200, 150, 120, 0)');
    skinCtx.fillStyle = rg;
    skinCtx.beginPath();
    skinCtx.arc(x, y, r, 0, Math.PI * 2);
    skinCtx.fill();
  }
  // Micro dermal pores & fine skin creases
  for (let i = 0; i < 6000; i++) {
    const x = (i * 97 + (i % 17) * 19) % 512;
    const y = (i * 151 + (i % 13) * 29) % 512;
    skinCtx.fillStyle = i % 3 === 0 ? 'rgba(145, 88, 66, 0.12)' : 'rgba(245, 212, 188, 0.1)';
    skinCtx.fillRect(x, y, 2, 2);
    const hv = i % 2 === 0 ? 114 : 142;
    skinHCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    skinHCtx.fillRect(x, y, 2, 2);
  }
  const skinMap = finalizeColorTexture(skinC, 1, 1, maxAniso);
  const skinNormal = heightCanvasToNormalTexture(skinH, 2, 2, 1.45);

  // 8b. UV-Mapped Realistic Human Face Albedo (Sphere UV centered on +Z or +X front)
  // Three.js SphereGeometry theta=0 starts at +X, so +Z front is u=0.25 (x=128) or rotated -PI/2 so +Z is u=0.5 (x=256)!
  const [faceC, faceCtx] = createCanvas(512);
  faceCtx.drawImage(skinC, 0, 0);
  // Forehead & T-zone warm highlight
  const tZone = faceCtx.createRadialGradient(256, 210, 12, 256, 230, 130);
  tZone.addColorStop(0, 'rgba(246, 214, 190, 0.34)');
  tZone.addColorStop(1, 'rgba(216, 164, 132, 0)');
  faceCtx.fillStyle = tZone;
  faceCtx.fillRect(100, 80, 312, 310);

  // Natural cheek flush & nose warmth
  for (const cx of [205, 307]) {
    const blush = faceCtx.createRadialGradient(cx, 280, 5, cx, 280, 42);
    blush.addColorStop(0, 'rgba(198, 98, 88, 0.25)');
    blush.addColorStop(1, 'rgba(198, 98, 88, 0)');
    faceCtx.fillStyle = blush;
    faceCtx.beginPath();
    faceCtx.arc(cx, 280, 42, 0, Math.PI * 2);
    faceCtx.fill();
  }

  // Subtle eye socket depth shading & brow shadow
  for (const ex of [214, 298]) {
    const sock = faceCtx.createRadialGradient(ex, 240, 4, ex, 240, 28);
    sock.addColorStop(0, 'rgba(98, 62, 50, 0.38)');
    sock.addColorStop(1, 'rgba(98, 62, 50, 0)');
    faceCtx.fillStyle = sock;
    faceCtx.beginPath();
    faceCtx.arc(ex, 240, 28, 0, Math.PI * 2);
    faceCtx.fill();
  }

  // Subtle 5-o'clock jaw/chin stubble & natural lip tint
  const stubble = faceCtx.createRadialGradient(256, 365, 10, 256, 355, 88);
  stubble.addColorStop(0, 'rgba(42, 34, 30, 0.32)');
  stubble.addColorStop(0.65, 'rgba(48, 38, 32, 0.18)');
  stubble.addColorStop(1, 'rgba(48, 38, 32, 0)');
  faceCtx.fillStyle = stubble;
  faceCtx.fillRect(140, 280, 232, 160);
  for (let i = 0; i < 1400; i++) {
    const sx = 175 + ((i * 53) % 162);
    const sy = 315 + ((i * 71) % 95);
    if (Math.hypot(sx - 256, (sy - 350) * 1.1) < 76) {
      faceCtx.fillStyle = 'rgba(30, 24, 22, 0.26)';
      faceCtx.fillRect(sx, sy, 1.5, 2);
    }
  }
  // Natural lips (subtle rose/terracotta tone at u=0.5, v=0.65)
  const lipGrad = faceCtx.createRadialGradient(256, 325, 4, 256, 325, 28);
  lipGrad.addColorStop(0, 'rgba(164, 86, 78, 0.58)');
  lipGrad.addColorStop(1, 'rgba(164, 86, 78, 0)');
  faceCtx.fillStyle = lipGrad;
  faceCtx.beginPath();
  faceCtx.ellipse(256, 326, 26, 10, 0, 0, Math.PI * 2);
  faceCtx.fill();
  const faceMap = finalizeColorTexture(faceC, 1, 1, maxAniso);
  faceMap.wrapS = THREE.ClampToEdgeWrapping;
  faceMap.wrapT = THREE.ClampToEdgeWrapping;

  // 8c. Realistic Human Eye Texture (Sclera + Radial Hazel/Brown Iris + Pupil)
  const [eyeC, eyeCtx] = createCanvas(256);
  const scleraGrad = eyeCtx.createRadialGradient(128, 128, 28, 128, 128, 128);
  scleraGrad.addColorStop(0, '#fcfaf7');
  scleraGrad.addColorStop(0.72, '#e6dcd6');
  scleraGrad.addColorStop(1, '#c8aba4');
  eyeCtx.fillStyle = scleraGrad;
  eyeCtx.fillRect(0, 0, 256, 256);
  // Subtle sclera veins
  eyeCtx.strokeStyle = 'rgba(195, 70, 70, 0.22)';
  eyeCtx.lineWidth = 1;
  for (let v = 0; v < 10; v++) {
    const a = (v / 10) * Math.PI * 2;
    eyeCtx.beginPath();
    eyeCtx.moveTo(128 + Math.cos(a) * 112, 128 + Math.sin(a) * 112);
    eyeCtx.lineTo(128 + Math.cos(a + 0.15) * 62, 128 + Math.sin(a + 0.15) * 62);
    eyeCtx.stroke();
  }
  // Limbal ring + rich hazel-amber iris fibers
  eyeCtx.fillStyle = '#1f2421';
  eyeCtx.beginPath();
  eyeCtx.arc(128, 128, 46, 0, Math.PI * 2);
  eyeCtx.fill();
  const irisGrad = eyeCtx.createRadialGradient(128, 128, 14, 128, 128, 42);
  irisGrad.addColorStop(0, '#9a6838');
  irisGrad.addColorStop(0.55, '#594a32');
  irisGrad.addColorStop(1, '#2a332a');
  eyeCtx.fillStyle = irisGrad;
  eyeCtx.beginPath();
  eyeCtx.arc(128, 128, 42, 0, Math.PI * 2);
  eyeCtx.fill();
  for (let r = 0; r < 48; r++) {
    const a = (r / 48) * Math.PI * 2;
    eyeCtx.strokeStyle = r % 2 === 0 ? 'rgba(185, 138, 72, 0.35)' : 'rgba(28, 22, 16, 0.35)';
    eyeCtx.beginPath();
    eyeCtx.moveTo(128 + Math.cos(a) * 17, 128 + Math.sin(a) * 17);
    eyeCtx.lineTo(128 + Math.cos(a) * 40, 128 + Math.sin(a) * 40);
    eyeCtx.stroke();
  }
  // Crisp pupil + specular catchlight
  eyeCtx.fillStyle = '#070709';
  eyeCtx.beginPath();
  eyeCtx.arc(128, 128, 17, 0, Math.PI * 2);
  eyeCtx.fill();
  eyeCtx.fillStyle = 'rgba(255,255,255,0.88)';
  eyeCtx.beginPath();
  eyeCtx.arc(118, 118, 5, 0, Math.PI * 2);
  eyeCtx.fill();
  const eyeMap = finalizeColorTexture(eyeC, 1, 1, maxAniso);
  eyeMap.wrapS = THREE.ClampToEdgeWrapping;
  eyeMap.wrapT = THREE.ClampToEdgeWrapping;

  // 9. Open-World Grass / Soil / Micro-Detail Terrain Texture + Normal (512x512)
  const [grassC, grassCtx] = createCanvas(512);
  const [grassH, grassHCtx] = createCanvas(512);
  grassCtx.fillStyle = '#b4c2a8'; // light neutral so vertexColors drive biome tint cleanly!
  grassCtx.fillRect(0, 0, 512, 512);
  grassHCtx.fillStyle = '#808080';
  grassHCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9500; i++) {
    const x = (i * 97 + (i % 19) * 23) % 512;
    const y = (i * 157 + (i % 11) * 37) % 512;
    const bright = 148 + (i % 68);
    grassCtx.fillStyle = `rgba(${bright - 10},${bright + 6},${bright - 18},0.32)`;
    grassCtx.fillRect(x, y, 2 + (i % 4), 2 + (i % 3));
    const hv = 105 + (i % 60);
    grassHCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    grassHCtx.fillRect(x, y, 3, 3);
  }
  const grassTerrainMap = finalizeColorTexture(grassC, 24, 24, maxAniso);
  const terrainNormal = heightCanvasToNormalTexture(grassH, 24, 24, 2.2);

  // 10. Deep Ridged Tree Bark (256x256)
  const [barkC, barkCtx] = createCanvas(256);
  barkCtx.fillStyle = '#3b2b20';
  barkCtx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 4) {
    const shade = 38 + ((x * 13) % 34);
    barkCtx.fillStyle = `rgb(${shade + 16},${shade + 2},${shade - 10})`;
    barkCtx.fillRect(x, 0, 3, 256);
  }
  for (let i = 0; i < 650; i++) {
    barkCtx.fillStyle = 'rgba(18,10,6,0.28)';
    barkCtx.fillRect((i * 43) % 256, (i * 89) % 256, 3, 18 + (i % 24));
  }
  const barkMap = finalizeColorTexture(barkC, 2, 3, maxAniso);

  // 11. Corrugated Shipping Container / Hangar Steel + Normal (256x256)
  const [corrC, corrCtx] = createCanvas(256);
  const [corrH, corrHCtx] = createCanvas(256);
  for (let x = 0; x < 256; x++) {
    const rib = Math.sin((x / 256) * Math.PI * 16) * 0.5 + 0.5;
    const v = Math.round(145 + rib * 85);
    corrCtx.fillStyle = `rgb(${v},${v},${v})`;
    corrCtx.fillRect(x, 0, 1, 256);
    const hv = Math.round(70 + rib * 150);
    corrHCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    corrHCtx.fillRect(x, 0, 1, 256);
  }
  for (let i = 0; i < 700; i++) {
    corrCtx.fillStyle = 'rgba(35,30,25,0.12)';
    corrCtx.fillRect((i * 73) % 256, (i * 137) % 256, 4, 2);
  }
  const corrugatedMap = finalizeColorTexture(corrC, 2, 1, maxAniso);
  const corrugatedNormal = heightCanvasToNormalTexture(corrH, 2, 1, 3.2);

  // 12. Weathered Concrete / Stucco Building Walls (256x256)
  const [stuccoC, stuccoCtx] = createCanvas(256);
  stuccoCtx.fillStyle = '#c8c2b6';
  stuccoCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2800; i++) {
    const v = 165 + (i % 55);
    stuccoCtx.fillStyle = `rgba(${v},${v - 5},${v - 12},0.22)`;
    stuccoCtx.fillRect((i * 61) % 256, (i * 113) % 256, 3, 3);
  }
  // Subtle grime at base
  const grime = stuccoCtx.createLinearGradient(0, 180, 0, 256);
  grime.addColorStop(0, 'rgba(40,36,30,0)');
  grime.addColorStop(1, 'rgba(40,36,30,0.34)');
  stuccoCtx.fillStyle = grime;
  stuccoCtx.fillRect(0, 180, 256, 76);
  const stuccoMap = finalizeColorTexture(stuccoC, 2, 1, maxAniso);

  // 13. Ocean Water Ripple Normal Map (256x256)
  const [watH, watHCtx] = createCanvas(256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const n =
        Math.sin((x / 256) * Math.PI * 8 + Math.cos((y / 256) * Math.PI * 6)) * 0.5 +
        Math.cos((y / 256) * Math.PI * 10 - (x / 256) * Math.PI * 4) * 0.5;
      const v = Math.round(128 + n * 58);
      watHCtx.fillStyle = `rgb(${v},${v},${v})`;
      watHCtx.fillRect(x, y, 1, 1);
    }
  }
  const waterNormal = heightCanvasToNormalTexture(watH, 24, 24, 2.0);

  // 14. Radial contact shadow
  const [shadC, shadCtx] = createCanvas(128);
  const sg = shadCtx.createRadialGradient(64, 64, 4, 64, 64, 60);
  sg.addColorStop(0, 'rgba(0,0,0,0.75)');
  sg.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  shadCtx.fillStyle = sg;
  shadCtx.fillRect(0, 0, 128, 128);
  const radialShadow = new THREE.CanvasTexture(shadC);
  radialShadow.colorSpace = THREE.SRGBColorSpace;

  // 15. Soft particle sprite
  const [partC, partCtx] = createCanvas(64);
  const pg = partCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  pg.addColorStop(0, 'rgba(255,255,255,1)');
  pg.addColorStop(0.45, 'rgba(255,255,255,0.65)');
  pg.addColorStop(1, 'rgba(255,255,255,0)');
  partCtx.fillStyle = pg;
  partCtx.fillRect(0, 0, 64, 64);
  const particleSprite = new THREE.CanvasTexture(partC);
  particleSprite.colorSpace = THREE.SRGBColorSpace;

  // 16. 2x2 Combat Impact Decal Texture Atlas (0: Scorch Crater, 1: Stone Fracture, 2: Arc/Plasma Ring, 3: Frost Shatter)
  const [atlasC, atlasCtx] = createCanvas(512);
  atlasCtx.clearRect(0, 0, 512, 512);

  // Tile 0 (Top-Left): Blast Scorch Crater
  const q0 = atlasCtx.createRadialGradient(128, 128, 8, 128, 128, 118);
  q0.addColorStop(0, 'rgba(20, 18, 16, 0.96)');
  q0.addColorStop(0.55, 'rgba(32, 26, 22, 0.72)');
  q0.addColorStop(0.85, 'rgba(20, 18, 16, 0.25)');
  q0.addColorStop(1, 'rgba(0, 0, 0, 0)');
  atlasCtx.fillStyle = q0;
  atlasCtx.fillRect(0, 0, 256, 256);
  atlasCtx.strokeStyle = 'rgba(15, 13, 12, 0.85)';
  atlasCtx.lineWidth = 2.5;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.15;
    atlasCtx.beginPath();
    atlasCtx.moveTo(128 + Math.cos(a) * 18, 128 + Math.sin(a) * 18);
    atlasCtx.lineTo(128 + Math.cos(a + 0.12) * 58, 128 + Math.sin(a + 0.12) * 58);
    atlasCtx.lineTo(128 + Math.cos(a - 0.08) * 102, 128 + Math.sin(a - 0.08) * 102);
    atlasCtx.stroke();
  }

  // Tile 1 (Top-Right, center 384,128): Ground Fissure Cracks
  const q1 = atlasCtx.createRadialGradient(384, 128, 6, 384, 128, 115);
  q1.addColorStop(0, 'rgba(18, 16, 15, 0.92)');
  q1.addColorStop(0.7, 'rgba(38, 34, 30, 0.42)');
  q1.addColorStop(1, 'rgba(0, 0, 0, 0)');
  atlasCtx.fillStyle = q1;
  atlasCtx.fillRect(256, 0, 256, 256);
  atlasCtx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
  atlasCtx.lineWidth = 3;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    atlasCtx.beginPath();
    atlasCtx.moveTo(384, 128);
    atlasCtx.lineTo(384 + Math.cos(a) * 44, 128 + Math.sin(a) * 44);
    atlasCtx.lineTo(384 + Math.cos(a + 0.22) * 86, 128 + Math.sin(a + 0.22) * 86);
    atlasCtx.lineTo(384 + Math.cos(a + 0.05) * 116, 128 + Math.sin(a + 0.05) * 116);
    atlasCtx.stroke();
  }

  // Tile 2 (Bottom-Left, center 128,384): Plasma / Electric Shock Scorch
  const q2 = atlasCtx.createRadialGradient(128, 384, 10, 128, 384, 118);
  q2.addColorStop(0, 'rgba(12, 74, 110, 0.9)');
  q2.addColorStop(0.55, 'rgba(56, 189, 248, 0.65)');
  q2.addColorStop(0.85, 'rgba(14, 165, 233, 0.22)');
  q2.addColorStop(1, 'rgba(0, 0, 0, 0)');
  atlasCtx.fillStyle = q2;
  atlasCtx.fillRect(0, 256, 256, 256);
  atlasCtx.strokeStyle = 'rgba(186, 230, 253, 0.85)';
  atlasCtx.lineWidth = 2.2;
  atlasCtx.beginPath();
  atlasCtx.arc(128, 384, 64, 0, Math.PI * 2);
  atlasCtx.stroke();

  // Tile 3 (Bottom-Right, center 384,384): Frost / Ice Shatter Web
  const q3 = atlasCtx.createRadialGradient(384, 384, 8, 384, 384, 118);
  q3.addColorStop(0, 'rgba(224, 242, 254, 0.9)');
  q3.addColorStop(0.6, 'rgba(125, 211, 252, 0.5)');
  q3.addColorStop(1, 'rgba(0, 0, 0, 0)');
  atlasCtx.fillStyle = q3;
  atlasCtx.fillRect(256, 256, 256, 256);
  atlasCtx.strokeStyle = 'rgba(240, 249, 255, 0.85)';
  atlasCtx.lineWidth = 2.4;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    atlasCtx.beginPath();
    atlasCtx.moveTo(384, 384);
    atlasCtx.lineTo(384 + Math.cos(a) * 105, 384 + Math.sin(a) * 105);
    atlasCtx.stroke();
  }

  const decalAtlasMap = new THREE.CanvasTexture(atlasC);
  decalAtlasMap.colorSpace = THREE.SRGBColorSpace;
  decalAtlasMap.anisotropy = maxAniso;
  decalAtlasMap.needsUpdate = true;

  // 17. 2x2 Procedural Blood Splatter Decal Atlas (0: Directional Spray, 1: Organic Pool, 2: Heavy Burst, 3: Wall Drip Streak)
  const [bloodC, bloodCtx] = createCanvas(512);
  bloodCtx.clearRect(0, 0, 512, 512);

  const drawSplatterBlob = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    alpha: number,
    darkCenter = true
  ) => {
    const g = bloodCtx.createRadialGradient(cx, cy, Math.min(rx, ry) * 0.1, cx, cy, Math.max(rx, ry));
    g.addColorStop(0, darkCenter ? `rgba(54, 4, 6, ${alpha})` : `rgba(128, 12, 14, ${alpha})`);
    g.addColorStop(0.45, `rgba(116, 10, 12, ${alpha * 0.94})`);
    g.addColorStop(0.82, `rgba(154, 18, 18, ${alpha * 0.78})`);
    g.addColorStop(1, 'rgba(90, 6, 6, 0)');
    bloodCtx.fillStyle = g;
    bloodCtx.beginPath();
    bloodCtx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    bloodCtx.fill();
  };

  const drawBloodStreak = (
    sx: number,
    sy: number,
    angle: number,
    length: number,
    baseW: number,
    alpha: number
  ) => {
    const ex = sx + Math.cos(angle) * length;
    const ey = sy + Math.sin(angle) * length;
    const nx = -Math.sin(angle);
    const ny = Math.cos(angle);
    const grad = bloodCtx.createLinearGradient(sx, sy, ex, ey);
    grad.addColorStop(0, `rgba(98, 8, 10, ${alpha})`);
    grad.addColorStop(0.65, `rgba(142, 16, 16, ${alpha * 0.85})`);
    grad.addColorStop(1, 'rgba(130, 14, 14, 0)');
    bloodCtx.fillStyle = grad;
    bloodCtx.beginPath();
    bloodCtx.moveTo(sx + nx * baseW, sy + ny * baseW);
    bloodCtx.lineTo(ex + nx * (baseW * 0.16), ey + ny * (baseW * 0.16));
    bloodCtx.lineTo(ex - nx * (baseW * 0.16), ey - ny * (baseW * 0.16));
    bloodCtx.lineTo(sx - nx * baseW, sy - ny * baseW);
    bloodCtx.closePath();
    bloodCtx.fill();

    // Terminal droplet bulb
    drawSplatterBlob(ex, ey, baseW * 0.65, baseW * 0.65, alpha * 0.72, false);
  };

  // Tile 0 (Top-Left, 0..256, 0..256): Directional Spray (origin near bottom (128,184), sprays upward -Y)
  drawSplatterBlob(128, 182, 42, 34, 0.94, true);
  drawSplatterBlob(124, 152, 32, 44, 0.88, true);
  for (let i = 0; i < 16; i++) {
    const spread = ((i / 15) - 0.5) * 1.55;
    const ang = -Math.PI / 2 + spread + Math.sin(i * 3.1) * 0.08;
    const len = 46 + ((i * 29) % 86);
    const w = 3.5 + ((i * 7) % 8);
    drawBloodStreak(128 + Math.sin(i * 2.3) * 18, 174, ang, len, w, 0.88);
  }
  for (let i = 0; i < 24; i++) {
    const ang = -Math.PI / 2 + (((i * 19) % 100) / 100 - 0.5) * 1.9;
    const dist = 54 + ((i * 37) % 72);
    const dx = 128 + Math.cos(ang) * dist;
    const dy = 180 + Math.sin(ang) * dist;
    if (dx > 14 && dx < 242 && dy > 14 && dy < 242) {
      drawSplatterBlob(dx, dy, 2.5 + (i % 5), 3 + ((i * 3) % 6), 0.76, false);
    }
  }

  // Tile 1 (Top-Right, 256..512, 0..256): Organic Blood Pool + Droplets
  drawSplatterBlob(384, 128, 62, 54, 0.95, true);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.25;
    const dist = 26 + ((i * 17) % 30);
    drawSplatterBlob(
      384 + Math.cos(a) * dist,
      128 + Math.sin(a) * dist,
      20 + ((i * 11) % 24),
      16 + ((i * 7) % 20),
      0.86,
      i % 2 === 0
    );
  }
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + (i % 3) * 0.14;
    const dist = 58 + ((i * 23) % 44);
    const r = 3 + (i % 6);
    drawSplatterBlob(384 + Math.cos(a) * dist, 128 + Math.sin(a) * dist, r, r * 1.15, 0.8, false);
  }

  // Tile 2 (Bottom-Left, 0..256, 256..512): Heavy Impact Burst (center 128, 384)
  drawSplatterBlob(128, 384, 46, 46, 0.96, true);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + ((i % 4) - 1.5) * 0.08;
    const len = 42 + ((i * 31) % 64);
    const w = 4 + (i % 7);
    drawBloodStreak(128 + Math.cos(a) * 14, 384 + Math.sin(a) * 14, a, len, w, 0.9);
  }
  for (let i = 0; i < 28; i++) {
    const a = ((i * 47) % 360) * (Math.PI / 180);
    const dist = 48 + ((i * 29) % 60);
    const dx = 128 + Math.cos(a) * dist;
    const dy = 384 + Math.sin(a) * dist;
    if (dx > 12 && dx < 244 && dy > 268 && dy < 500) {
      drawSplatterBlob(dx, dy, 2.2 + (i % 4), 2.2 + ((i * 2) % 5), 0.78, false);
    }
  }

  // Tile 3 (Bottom-Right, 256..512, 256..512): Wall Impact & Gravity Drips (top impact 384,328 dripping +Y down)
  drawSplatterBlob(384, 332, 48, 36, 0.95, true);
  for (let i = 0; i < 12; i++) {
    const a = -Math.PI + (i / 11) * Math.PI * 2;
    const len = 24 + ((i * 19) % 42);
    drawBloodStreak(384 + Math.cos(a) * 12, 332 + Math.sin(a) * 10, a, len, 3.2 + (i % 4), 0.84);
  }
  // Vertical gravity drips running down (+Y in canvas)
  const dripXs = [346, 362, 375, 388, 401, 417];
  dripXs.forEach((dx, idx) => {
    const dripLen = 58 + ((idx * 37) % 86);
    drawBloodStreak(dx, 338 + (idx % 3) * 6, Math.PI / 2, dripLen, 3.2 + (idx % 3) * 1.1, 0.9);
  });

  const bloodSplatterAtlasMap = new THREE.CanvasTexture(bloodC);
  bloodSplatterAtlasMap.colorSpace = THREE.SRGBColorSpace;
  bloodSplatterAtlasMap.anisotropy = maxAniso;
  bloodSplatterAtlasMap.needsUpdate = true;

  return {
    stoneMap,
    stoneNormal,
    darkStoneMap,
    iceMap,
    woodMap,
    lavaMap,
    metalNormal,
    gunmetalMap,
    fabricMap,
    fabricNormal,
    camoMap,
    skinMap,
    skinNormal,
    faceMap,
    eyeMap,
    grassTerrainMap,
    terrainNormal,
    barkMap,
    corrugatedMap,
    corrugatedNormal,
    stuccoMap,
    waterNormal,
    radialShadow,
    particleSprite,
    decalAtlasMap,
    bloodSplatterAtlasMap,
  };
}
