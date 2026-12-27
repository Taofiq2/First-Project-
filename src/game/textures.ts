import * as THREE from 'three';

export interface ProceduralTextureSet {
  terrainAlbedo: THREE.CanvasTexture;
  terrainBump: THREE.CanvasTexture;
  terrainRoughness: THREE.CanvasTexture;
  concreteAlbedo: THREE.CanvasTexture;
  concreteBump: THREE.CanvasTexture;
  woodAlbedo: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  metalAlbedo: THREE.CanvasTexture;
  metalRoughness: THREE.CanvasTexture;
  barkAlbedo: THREE.CanvasTexture;
  barkBump: THREE.CanvasTexture;
  waterBump: THREE.CanvasTexture;
  pineBranch: THREE.CanvasTexture;
  grassTuft: THREE.CanvasTexture;
  leafCluster: THREE.CanvasTexture;
  skinAlbedo: THREE.CanvasTexture;
  skinBump: THREE.CanvasTexture;
  fabricAlbedo: THREE.CanvasTexture;
  fabricBump: THREE.CanvasTexture;
  leatherAlbedo: THREE.CanvasTexture;
  leatherBump: THREE.CanvasTexture;
  rockAlbedo: THREE.CanvasTexture;
  rockBump: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  longShadow: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(size = 512): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

// Fast deterministic pseudo-random for rich repeatable textures
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function fillGrain(
  ctx: CanvasRenderingContext2D,
  size: number,
  rand: () => number,
  base: string,
  count: number,
  minSize: number,
  maxSize: number,
  alpha: number
): void {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < count; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = minSize + rand() * (maxSize - minSize);
    const h = minSize + rand() * (maxSize - minSize);
    const bright = rand() > 0.48;
    const shade = bright ? 245 : 14;
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${alpha * (0.35 + rand() * 0.65)})`;
    ctx.fillRect(x, y, w, h);
  }
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const r = seeded(802026);

  // 1. High-detail neutral terrain albedo (multiplied by rich biome vertex colors)
  const [taC, taCtx] = makeCanvas(512);
  fillGrain(taCtx, 512, r, '#d6d2c8', 11000, 1, 3.5, 0.16);
  // Subtle soil clumps & organic moss dappling
  for (let i = 0; i < 220; i++) {
    const x = r() * 512;
    const y = r() * 512;
    const rad = 8 + r() * 28;
    const g = taCtx.createRadialGradient(x, y, 0, x, y, rad);
    const dark = r() > 0.4;
    g.addColorStop(0, dark ? 'rgba(92,86,74,0.22)' : 'rgba(220,216,204,0.18)');
    g.addColorStop(1, 'rgba(180,180,180,0)');
    taCtx.fillStyle = g;
    taCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // Scattered tiny pebbles & blade streaks
  for (let i = 0; i < 1600; i++) {
    const x = r() * 512;
    const y = r() * 512;
    const ang = r() * Math.PI;
    taCtx.strokeStyle = r() > 0.5 ? 'rgba(58,52,44,0.28)' : 'rgba(232,226,210,0.24)';
    taCtx.lineWidth = 0.8 + r() * 1.1;
    taCtx.beginPath();
    taCtx.moveTo(x, y);
    taCtx.lineTo(x + Math.cos(ang) * (2 + r() * 5), y + Math.sin(ang) * (2 + r() * 5));
    taCtx.stroke();
  }
  const terrainAlbedo = new THREE.CanvasTexture(taC);
  terrainAlbedo.colorSpace = THREE.SRGBColorSpace;
  terrainAlbedo.wrapS = THREE.RepeatWrapping;
  terrainAlbedo.wrapT = THREE.RepeatWrapping;
  terrainAlbedo.repeat.set(9, 9);
  terrainAlbedo.anisotropy = maxAnisotropy;

  // Terrain bump map (sharp micro-relief + stones)
  const [tbC, tbCtx] = makeCanvas(512);
  fillGrain(tbCtx, 512, r, '#808080', 12000, 1, 3.8, 0.3);
  for (let i = 0; i < 240; i++) {
    const x = r() * 512;
    const y = r() * 512;
    const rad = 6 + r() * 22;
    const g = tbCtx.createRadialGradient(x, y, 0, x, y, rad);
    const v = r() > 0.5 ? 210 : 45;
    g.addColorStop(0, `rgba(${v},${v},${v},0.4)`);
    g.addColorStop(1, 'rgba(128,128,128,0)');
    tbCtx.fillStyle = g;
    tbCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const terrainBump = new THREE.CanvasTexture(tbC);
  terrainBump.wrapS = THREE.RepeatWrapping;
  terrainBump.wrapT = THREE.RepeatWrapping;
  terrainBump.repeat.set(9, 9);
  terrainBump.anisotropy = maxAnisotropy;

  // Terrain roughness map (damp soil pockets vs matte dry dust)
  const [trC, trCtx] = makeCanvas(256);
  fillGrain(trCtx, 256, r, '#dcdcdc', 4200, 2, 6, 0.14);
  for (let i = 0; i < 45; i++) {
    const x = r() * 256;
    const y = r() * 256;
    const rad = 10 + r() * 28;
    const g = trCtx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(150,150,150,0.45)');
    g.addColorStop(1, 'rgba(235,235,235,0)');
    trCtx.fillStyle = g;
    trCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const terrainRoughness = new THREE.CanvasTexture(trC);
  terrainRoughness.wrapS = THREE.RepeatWrapping;
  terrainRoughness.wrapT = THREE.RepeatWrapping;
  terrainRoughness.repeat.set(9, 9);
  terrainRoughness.anisotropy = maxAnisotropy;

  // 2. Weathered architectural concrete (panel seams, tie holes, vertical rain streaks, moss base)
  const [cC, cCtx] = makeCanvas(512);
  fillGrain(cCtx, 512, r, '#7d7a72', 8500, 1, 4, 0.18);
  // Horizontal & vertical precast seams
  cCtx.strokeStyle = 'rgba(24,23,21,0.58)';
  cCtx.lineWidth = 3;
  for (let y = 0; y < 512; y += 64) {
    cCtx.beginPath();
    cCtx.moveTo(0, y);
    cCtx.lineTo(512, y);
    cCtx.stroke();
  }
  for (let x = 0; x < 512; x += 128) {
    cCtx.beginPath();
    cCtx.moveTo(x, 0);
    cCtx.lineTo(x, 512);
    cCtx.stroke();
  }
  // Rain runoff streaks
  for (let i = 0; i < 42; i++) {
    const x = r() * 512;
    const w = 4 + r() * 20;
    const len = 140 + r() * 340;
    const g = cCtx.createLinearGradient(0, 0, 0, len);
    g.addColorStop(0, 'rgba(32,34,26,0.34)');
    g.addColorStop(1, 'rgba(32,34,26,0)');
    cCtx.fillStyle = g;
    cCtx.fillRect(x, 0, w, len);
  }
  // Tie-rod holes
  cCtx.fillStyle = 'rgba(22,20,18,0.68)';
  for (let y = 32; y < 512; y += 64) {
    for (let x = 32; x < 512; x += 64) {
      cCtx.beginPath();
      cCtx.arc(x, y, 3, 0, Math.PI * 2);
      cCtx.fill();
    }
  }
  // Moss stain along lower band
  const mossG = cCtx.createLinearGradient(0, 380, 0, 512);
  mossG.addColorStop(0, 'rgba(42,56,34,0)');
  mossG.addColorStop(1, 'rgba(42,56,34,0.42)');
  cCtx.fillStyle = mossG;
  cCtx.fillRect(0, 380, 512, 132);
  const concreteAlbedo = new THREE.CanvasTexture(cC);
  concreteAlbedo.colorSpace = THREE.SRGBColorSpace;
  concreteAlbedo.wrapS = THREE.RepeatWrapping;
  concreteAlbedo.wrapT = THREE.RepeatWrapping;
  concreteAlbedo.repeat.set(2, 2);
  concreteAlbedo.anisotropy = maxAnisotropy;

  const [cbC, cbCtx] = makeCanvas(512);
  fillGrain(cbCtx, 512, r, '#808080', 8500, 1, 3.5, 0.32);
  cbCtx.strokeStyle = '#242424';
  cbCtx.lineWidth = 4;
  for (let y = 0; y < 512; y += 64) {
    cbCtx.beginPath();
    cbCtx.moveTo(0, y);
    cbCtx.lineTo(512, y);
    cbCtx.stroke();
  }
  for (let x = 0; x < 512; x += 128) {
    cbCtx.beginPath();
    cbCtx.moveTo(x, 0);
    cbCtx.lineTo(x, 512);
    cbCtx.stroke();
  }
  const concreteBump = new THREE.CanvasTexture(cbC);
  concreteBump.wrapS = THREE.RepeatWrapping;
  concreteBump.wrapT = THREE.RepeatWrapping;
  concreteBump.repeat.set(2, 2);
  concreteBump.anisotropy = maxAnisotropy;

  // 3. Aged weathered timber planks with knots, deep grain, and nail heads
  const [wC, wCtx] = makeCanvas(512);
  wCtx.fillStyle = '#4e3722';
  wCtx.fillRect(0, 0, 512, 512);
  for (let p = 0; p < 8; p++) {
    const y0 = p * 64;
    const tone = 74 + Math.floor(r() * 28);
    wCtx.fillStyle = `rgb(${tone + 26}, ${tone + 2}, ${tone - 22})`;
    wCtx.fillRect(0, y0 + 2, 512, 60);
    // Fine grain lines
    for (let g = 0; g < 36; g++) {
      wCtx.fillStyle = r() > 0.3 ? `rgba(28,16,8,${0.08 + r() * 0.16})` : 'rgba(180,145,105,0.08)';
      wCtx.fillRect(0, y0 + 2 + r() * 58, 512, 1 + r() * 2);
    }
    // Knot
    if (r() > 0.35) {
      const kx = 60 + r() * 390;
      const ky = y0 + 18 + r() * 28;
      wCtx.fillStyle = 'rgba(28,16,8,0.45)';
      wCtx.beginPath();
      wCtx.ellipse(kx, ky, 14, 6, 0, 0, Math.PI * 2);
      wCtx.fill();
    }
    // Plank gap shadow & iron nails
    wCtx.fillStyle = '#1b120a';
    wCtx.fillRect(0, y0, 512, 4);
    for (const nx of [24, 488]) {
      wCtx.fillStyle = '#252626';
      wCtx.beginPath();
      wCtx.arc(nx, y0 + 16, 3.2, 0, Math.PI * 2);
      wCtx.arc(nx, y0 + 48, 3.2, 0, Math.PI * 2);
      wCtx.fill();
    }
  }
  const woodAlbedo = new THREE.CanvasTexture(wC);
  woodAlbedo.colorSpace = THREE.SRGBColorSpace;
  woodAlbedo.wrapS = THREE.RepeatWrapping;
  woodAlbedo.wrapT = THREE.RepeatWrapping;
  woodAlbedo.anisotropy = maxAnisotropy;

  const [wbC, wbCtx] = makeCanvas(512);
  wbCtx.fillStyle = '#808080';
  wbCtx.fillRect(0, 0, 512, 512);
  for (let p = 0; p < 8; p++) {
    const y0 = p * 64;
    for (let g = 0; g < 44; g++) {
      const v = 70 + Math.floor(r() * 110);
      wbCtx.fillStyle = `rgb(${v},${v},${v})`;
      wbCtx.fillRect(0, y0 + r() * 60, 512, 1.5);
    }
    wbCtx.fillStyle = '#181818';
    wbCtx.fillRect(0, y0, 512, 5);
  }
  const woodBump = new THREE.CanvasTexture(wbC);
  woodBump.wrapS = THREE.RepeatWrapping;
  woodBump.wrapT = THREE.RepeatWrapping;
  woodBump.anisotropy = maxAnisotropy;

  // 4. Rusted riveted industrial steel + matching roughness map
  const [mC, mCtx] = makeCanvas(512);
  fillGrain(mCtx, 512, r, '#4d5459', 8000, 1, 4, 0.2);
  const [mrC, mrCtx] = makeCanvas(512);
  mrCtx.fillStyle = '#5c5c5c'; // polished bare steel zones
  mrCtx.fillRect(0, 0, 512, 512);

  // Heavy rust oxidation blooming & drip trails
  for (let i = 0; i < 85; i++) {
    const x = r() * 512;
    const y = r() * 512;
    const rad = 10 + r() * 44;
    const g = mCtx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, r() > 0.35 ? 'rgba(128,58,28,0.68)' : 'rgba(84,42,22,0.58)');
    g.addColorStop(1, 'rgba(110,50,25,0)');
    mCtx.fillStyle = g;
    mCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);

    // Rust is much rougher than bare steel
    const rg = mrCtx.createRadialGradient(x, y, 0, x, y, rad);
    rg.addColorStop(0, 'rgba(232,232,232,0.85)');
    rg.addColorStop(1, 'rgba(92,92,92,0)');
    mrCtx.fillStyle = rg;
    mrCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // Panel rivets
  mCtx.strokeStyle = 'rgba(20,22,24,0.55)';
  mCtx.lineWidth = 2;
  mCtx.strokeRect(2, 2, 508, 252);
  mCtx.strokeRect(2, 258, 508, 252);
  for (let x = 24; x < 512; x += 48) {
    for (const ry of [16, 242, 272, 496]) {
      mCtx.fillStyle = 'rgba(28,30,32,0.75)';
      mCtx.beginPath();
      mCtx.arc(x, ry, 3.2, 0, Math.PI * 2);
      mCtx.fill();
      mCtx.fillStyle = 'rgba(190,198,204,0.35)';
      mCtx.beginPath();
      mCtx.arc(x - 1, ry - 1, 1.2, 0, Math.PI * 2);
      mCtx.fill();
    }
  }
  const metalAlbedo = new THREE.CanvasTexture(mC);
  metalAlbedo.colorSpace = THREE.SRGBColorSpace;
  metalAlbedo.wrapS = THREE.RepeatWrapping;
  metalAlbedo.wrapT = THREE.RepeatWrapping;
  metalAlbedo.anisotropy = maxAnisotropy;

  const metalRoughness = new THREE.CanvasTexture(mrC);
  metalRoughness.wrapS = THREE.RepeatWrapping;
  metalRoughness.wrapT = THREE.RepeatWrapping;
  metalRoughness.anisotropy = maxAnisotropy;

  // 5. Pine tree bark
  const [bkC, bkCtx] = makeCanvas(256);
  bkCtx.fillStyle = '#3b2b1f';
  bkCtx.fillRect(0, 0, 256, 256);
  const [bkbC, bkbCtx] = makeCanvas(256);
  bkbCtx.fillStyle = '#707070';
  bkbCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) {
    const x = r() * 256;
    const w = 4 + r() * 11;
    bkCtx.fillStyle = r() > 0.4 ? 'rgba(30,20,14,0.55)' : 'rgba(84,64,46,0.45)';
    bkCtx.fillRect(x, 0, w, 256);
    bkbCtx.fillStyle = r() > 0.4 ? '#3a3a3a' : '#b2b2b2';
    bkbCtx.fillRect(x, 0, w * 0.75, 256);
  }
  const barkAlbedo = new THREE.CanvasTexture(bkC);
  barkAlbedo.colorSpace = THREE.SRGBColorSpace;
  barkAlbedo.wrapS = THREE.RepeatWrapping;
  barkAlbedo.wrapT = THREE.RepeatWrapping;
  const barkBump = new THREE.CanvasTexture(bkbC);
  barkBump.wrapS = THREE.RepeatWrapping;
  barkBump.wrapT = THREE.RepeatWrapping;

  // 6. Animated river water ripple bump map
  const [wtC, wtCtx] = makeCanvas(256);
  wtCtx.fillStyle = '#808080';
  wtCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 260; i++) {
    const x = r() * 256;
    const y = r() * 256;
    const w = 16 + r() * 48;
    const h = 4 + r() * 12;
    const v = r() > 0.5 ? 180 : 80;
    const g = wtCtx.createRadialGradient(x, y, 0, x, y, w * 0.5);
    g.addColorStop(0, `rgba(${v},${v},${v},0.35)`);
    g.addColorStop(1, 'rgba(128,128,128,0)');
    wtCtx.fillStyle = g;
    wtCtx.fillRect(x - w, y - h, w * 2, h * 2);
  }
  const waterBump = new THREE.CanvasTexture(wtC);
  waterBump.wrapS = THREE.RepeatWrapping;
  waterBump.wrapT = THREE.RepeatWrapping;
  waterBump.repeat.set(16, 16);

  // 7. Soft radial contact shadow decal
  const [sC, sCtx] = makeCanvas(128);
  const sGrad = sCtx.createRadialGradient(64, 64, 4, 64, 64, 60);
  sGrad.addColorStop(0, 'rgba(0,0,0,0.72)');
  sGrad.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  sGrad.addColorStop(1, 'rgba(0,0,0,0)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(sC);

  // 8. Elongated directional ground shadow decal (for crisp cast shadows on ALL devices)
  const [lsC, lsCtx] = makeCanvas(128);
  const lsGrad = lsCtx.createRadialGradient(64, 40, 4, 64, 60, 56);
  lsGrad.addColorStop(0, 'rgba(8,12,18,0.58)');
  lsGrad.addColorStop(0.5, 'rgba(8,12,18,0.28)');
  lsGrad.addColorStop(1, 'rgba(8,12,18,0)');
  lsCtx.fillStyle = lsGrad;
  lsCtx.save();
  lsCtx.scale(1.0, 1.35);
  lsCtx.fillRect(0, 0, 128, 128);
  lsCtx.restore();
  const longShadow = new THREE.CanvasTexture(lsC);

  // 9. Procedural alpha-cutout spruce/pine bough card (feathery drooping needles)
  const [pbC, pbCtx] = makeCanvas(512);
  pbCtx.clearRect(0, 0, 512, 512);
  // Subtle dark woody central stem running upward from bottom base
  const drawNeedleFan = (
    cx: number,
    cy: number,
    angle: number,
    len: number,
    spread: number,
    count: number,
    darkness: number
  ) => {
    for (let k = 0; k < count; k++) {
      const f = k / Math.max(1, count - 1) - 0.5;
      const a = angle + f * spread + (r() - 0.5) * 0.14;
      const nl = len * (0.62 + (1 - Math.abs(f) * 1.4) * 0.45 + r() * 0.16);
      const ex = cx + Math.cos(a) * nl;
      const ey = cy + Math.sin(a) * nl;
      const gShade = Math.round((56 + r() * 44) * darkness);
      const rShade = Math.round((32 + r() * 26) * darkness);
      const bShade = Math.round((28 + r() * 20) * darkness);
      pbCtx.strokeStyle = `rgb(${rShade},${gShade},${bShade})`;
      pbCtx.lineWidth = 3.2 + r() * 3.4;
      pbCtx.lineCap = 'round';
      pbCtx.beginPath();
      pbCtx.moveTo(cx, cy);
      pbCtx.lineTo(ex, ey);
      pbCtx.stroke();
    }
  };
  // Radial starburst pine bough disc (mapped onto tiered drooping ruffled skirt planes!)
  const numArms = 11;
  for (let arm = 0; arm < numArms; arm++) {
    const baseAngle = (arm / numArms) * Math.PI * 2 + (r() - 0.5) * 0.22;
    const armLen = 195 + r() * 45;
    // Inner shadowed stem
    pbCtx.strokeStyle = 'rgb(38,29,22)';
    pbCtx.lineWidth = 9;
    pbCtx.beginPath();
    pbCtx.moveTo(256, 256);
    pbCtx.lineTo(256 + Math.cos(baseAngle) * armLen * 0.85, 256 + Math.sin(baseAngle) * armLen * 0.85);
    pbCtx.stroke();
    // Layered needle fans moving outward from shadowed trunk core to sunlit tips
    for (let step = 0.18; step <= 0.94; step += 0.16) {
      const px = 256 + Math.cos(baseAngle) * armLen * step;
      const py = 256 + Math.sin(baseAngle) * armLen * step;
      const lightness = 0.58 + step * 0.68;
      drawNeedleFan(px, py, baseAngle + Math.PI * 0.36, 48 + (1 - step) * 38, 1.35, 11, lightness);
      drawNeedleFan(px, py, baseAngle - Math.PI * 0.36, 48 + (1 - step) * 38, 1.35, 11, lightness);
      if (step > 0.72) {
        drawNeedleFan(px, py, baseAngle, 52 + r() * 18, 1.15, 12, lightness * 1.1);
      }
    }
  }
  // Dense inner crown core so trunk never shows awkward empty holes
  for (let i = 0; i < 65; i++) {
    const a = r() * Math.PI * 2;
    const rad = r() * 82;
    drawNeedleFan(256 + Math.cos(a) * rad, 256 + Math.sin(a) * rad, a, 38 + r() * 24, 1.5, 6, 0.55 + r() * 0.28);
  }
  const pineBranch = new THREE.CanvasTexture(pbC);
  pineBranch.colorSpace = THREE.SRGBColorSpace;
  pineBranch.anisotropy = maxAnisotropy;

  // 10. Procedural alpha-cutout wild grass & fern clump card
  const [gtC, gtCtx] = makeCanvas(256);
  gtCtx.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 34; i++) {
    const bx = 26 + r() * 204;
    const bh = 95 + r() * 145;
    const bend = (r() - 0.5) * 78;
    const dry = r();
    const gr = Math.round(78 + dry * 52);
    const gg = Math.round(108 + dry * 32);
    const gb = Math.round(46 + dry * 16);
    const g = gtCtx.createLinearGradient(bx, 256, bx + bend, 256 - bh);
    g.addColorStop(0, `rgb(${Math.round(gr * 0.42)},${Math.round(gg * 0.42)},${Math.round(gb * 0.42)})`);
    g.addColorStop(0.55, `rgb(${gr},${gg},${gb})`);
    g.addColorStop(1, `rgb(${Math.min(255, gr + 38)},${Math.min(255, gg + 32)},${Math.min(255, gb + 14)})`);
    gtCtx.fillStyle = g;
    const w = 5 + r() * 7;
    gtCtx.beginPath();
    gtCtx.moveTo(bx - w, 256);
    gtCtx.quadraticCurveTo(bx - w * 0.35 + bend * 0.45, 256 - bh * 0.58, bx + bend, 256 - bh);
    gtCtx.quadraticCurveTo(bx + w * 0.35 + bend * 0.45, 256 - bh * 0.58, bx + w, 256);
    gtCtx.closePath();
    gtCtx.fill();
  }
  const grassTuft = new THREE.CanvasTexture(gtC);
  grassTuft.colorSpace = THREE.SRGBColorSpace;
  grassTuft.anisotropy = maxAnisotropy;

  // 11. Alpha-cutout broadleaf twig/shrub cluster (replaces faceted dodecahedron berry bushes)
  const [lcC, lcCtx] = makeCanvas(256);
  lcCtx.clearRect(0, 0, 256, 256);
  lcCtx.strokeStyle = 'rgb(52,38,26)';
  lcCtx.lineWidth = 4.5;
  lcCtx.lineCap = 'round';
  for (let b = 0; b < 5; b++) {
    const ba = -Math.PI * 0.85 + (b / 4) * Math.PI * 0.7;
    const len = 105 + r() * 55;
    lcCtx.beginPath();
    lcCtx.moveTo(128, 244);
    lcCtx.quadraticCurveTo(128 + Math.cos(ba) * len * 0.45, 190, 128 + Math.cos(ba) * len, 210 + Math.sin(ba) * len);
    lcCtx.stroke();
  }
  for (let i = 0; i < 68; i++) {
    const ang = r() * Math.PI * 2;
    const rad = Math.pow(r(), 0.72) * 98;
    const lx = 128 + Math.cos(ang) * rad;
    const ly = 122 + Math.sin(ang) * rad * 0.88;
    const lw = 11 + r() * 11;
    const lh = 22 + r() * 16;
    const rot = ang + (r() - 0.5) * 0.9;
    const shade = 0.62 + (1 - ly / 256) * 0.58 + (r() - 0.5) * 0.18;
    const lr = Math.min(255, Math.round(46 * shade + r() * 16));
    const lg = Math.min(255, Math.round(86 * shade + r() * 20));
    const lb = Math.min(255, Math.round(38 * shade + r() * 12));
    lcCtx.save();
    lcCtx.translate(lx, ly);
    lcCtx.rotate(rot);
    lcCtx.fillStyle = `rgb(${lr},${lg},${lb})`;
    lcCtx.beginPath();
    lcCtx.moveTo(0, -lh * 0.5);
    lcCtx.quadraticCurveTo(lw, 0, 0, lh * 0.5);
    lcCtx.quadraticCurveTo(-lw, 0, 0, -lh * 0.5);
    lcCtx.closePath();
    lcCtx.fill();
    lcCtx.strokeStyle = `rgba(${Math.round(lr * 0.65)},${Math.round(lg * 0.7)},${Math.round(lb * 0.6)},0.65)`;
    lcCtx.lineWidth = 1.2;
    lcCtx.beginPath();
    lcCtx.moveTo(0, -lh * 0.44);
    lcCtx.lineTo(0, lh * 0.44);
    lcCtx.stroke();
    lcCtx.restore();
  }
  const leafCluster = new THREE.CanvasTexture(lcC);
  leafCluster.colorSpace = THREE.SRGBColorSpace;
  leafCluster.anisotropy = maxAnisotropy;

  // 12. Physically plausible weathered human skin albedo + micro-pore bump
  const [skC, skCtx] = makeCanvas(256);
  skCtx.fillStyle = '#c8a388';
  skCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 65; i++) {
    const x = r() * 256;
    const y = r() * 256;
    const rad = 14 + r() * 34;
    const g = skCtx.createRadialGradient(x, y, 0, x, y, rad);
    const tone = i % 3 === 0 ? 'rgba(176,112,92,0.10)' : i % 3 === 1 ? 'rgba(220,188,162,0.11)' : 'rgba(148,110,86,0.09)';
    g.addColorStop(0, tone);
    g.addColorStop(1, 'rgba(200,163,136,0)');
    skCtx.fillStyle = g;
    skCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  for (let i = 0; i < 1800; i++) {
    const x = r() * 256;
    const y = r() * 256;
    skCtx.fillStyle = r() > 0.5 ? 'rgba(110,72,56,0.09)' : 'rgba(235,210,192,0.08)';
    skCtx.fillRect(x, y, 1.4, 1.4);
  }
  const skinAlbedo = new THREE.CanvasTexture(skC);
  skinAlbedo.colorSpace = THREE.SRGBColorSpace;
  skinAlbedo.wrapS = THREE.RepeatWrapping;
  skinAlbedo.wrapT = THREE.RepeatWrapping;

  const [skbC, skbCtx] = makeCanvas(256);
  fillGrain(skbCtx, 256, r, '#808080', 3600, 1, 2.2, 0.22);
  const skinBump = new THREE.CanvasTexture(skbC);
  skinBump.wrapS = THREE.RepeatWrapping;
  skinBump.wrapT = THREE.RepeatWrapping;

  // 13. Neutral ripstop canvas / tactical twill fabric albedo & woven bump
  const [fbC, fbCtx] = makeCanvas(512);
  fbCtx.fillStyle = '#cfccc4';
  fbCtx.fillRect(0, 0, 512, 512);
  const [fbbC, fbbCtx] = makeCanvas(512);
  fbbCtx.fillStyle = '#7f7f7f';
  fbbCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 4) {
    fbCtx.fillStyle = y % 16 === 0 ? 'rgba(40,38,34,0.16)' : 'rgba(30,28,26,0.07)';
    fbCtx.fillRect(0, y, 512, y % 16 === 0 ? 1.6 : 1);
    fbbCtx.fillStyle = y % 16 === 0 ? '#a8a8a8' : '#6c6c6c';
    fbbCtx.fillRect(0, y, 512, 1.4);
  }
  for (let x = 0; x < 512; x += 4) {
    fbCtx.fillStyle = x % 16 === 0 ? 'rgba(255,252,245,0.12)' : 'rgba(255,255,255,0.05)';
    fbCtx.fillRect(x, 0, x % 16 === 0 ? 1.6 : 1, 512);
    fbbCtx.fillStyle = x % 16 === 0 ? '#bcbcbc' : '#8e8e8e';
    fbbCtx.fillRect(x, 0, 1.4, 512);
  }
  // Subtle cloth folds, seam lines & field grime AO
  for (let i = 0; i < 42; i++) {
    const x = r() * 512;
    const y = r() * 512;
    const rad = 22 + r() * 64;
    const g = fbCtx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, r() > 0.5 ? 'rgba(65,58,48,0.14)' : 'rgba(245,242,235,0.09)');
    g.addColorStop(1, 'rgba(200,196,188,0)');
    fbCtx.fillStyle = g;
    fbCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  fbCtx.strokeStyle = 'rgba(32,28,24,0.34)';
  fbCtx.setLineDash([7, 4]);
  fbCtx.lineWidth = 1.6;
  fbCtx.strokeRect(10, 10, 492, 492);
  fbCtx.beginPath();
  fbCtx.moveTo(256, 0);
  fbCtx.lineTo(256, 512);
  fbCtx.stroke();
  fbCtx.setLineDash([]);
  const fabricAlbedo = new THREE.CanvasTexture(fbC);
  fabricAlbedo.colorSpace = THREE.SRGBColorSpace;
  fabricAlbedo.wrapS = THREE.RepeatWrapping;
  fabricAlbedo.wrapT = THREE.RepeatWrapping;
  fabricAlbedo.anisotropy = maxAnisotropy;

  const fabricBump = new THREE.CanvasTexture(fbbC);
  fabricBump.wrapS = THREE.RepeatWrapping;
  fabricBump.wrapT = THREE.RepeatWrapping;
  fabricBump.anisotropy = maxAnisotropy;

  // 14. Full-grain weathered leather albedo & crease bump
  const [ltC, ltCtx] = makeCanvas(256);
  fillGrain(ltCtx, 256, r, '#473323', 4200, 1, 3, 0.14);
  const [ltbC, ltbCtx] = makeCanvas(256);
  fillGrain(ltbCtx, 256, r, '#808080', 3800, 1, 2.5, 0.22);
  for (let i = 0; i < 65; i++) {
    const x = r() * 256;
    const y = r() * 256;
    const ang = r() * Math.PI;
    const len = 18 + r() * 48;
    ltCtx.strokeStyle = r() > 0.35 ? 'rgba(26,16,10,0.32)' : 'rgba(130,96,66,0.22)';
    ltCtx.lineWidth = 1 + r() * 1.4;
    ltCtx.beginPath();
    ltCtx.moveTo(x, y);
    ltCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ltCtx.stroke();
    ltbCtx.strokeStyle = r() > 0.5 ? '#555555' : '#9c9c9c';
    ltbCtx.lineWidth = 1.2;
    ltbCtx.beginPath();
    ltbCtx.moveTo(x, y);
    ltbCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ltbCtx.stroke();
  }
  const leatherAlbedo = new THREE.CanvasTexture(ltC);
  leatherAlbedo.colorSpace = THREE.SRGBColorSpace;
  leatherAlbedo.wrapS = THREE.RepeatWrapping;
  leatherAlbedo.wrapT = THREE.RepeatWrapping;

  const leatherBump = new THREE.CanvasTexture(ltbC);
  leatherBump.wrapS = THREE.RepeatWrapping;
  leatherBump.wrapT = THREE.RepeatWrapping;

  // 15. Stratified basalt/granite rock albedo & bump with lichen flecks
  const [rkC, rkCtx] = makeCanvas(512);
  fillGrain(rkCtx, 512, r, '#6d6b66', 9200, 1, 4.5, 0.22);
  const [rkbC, rkbCtx] = makeCanvas(512);
  fillGrain(rkbCtx, 512, r, '#808080', 9200, 1, 4, 0.32);
  // Horizontal geological strata bands & fracture lines
  for (let y = 0; y < 512; y += 22) {
    const h = 8 + r() * 18;
    const tone = 72 + Math.floor(r() * 58);
    rkCtx.fillStyle = `rgba(${tone},${tone - 2},${tone - 6},0.28)`;
    rkCtx.fillRect(0, y, 512, h);
    const bv = 64 + Math.floor(r() * 110);
    rkbCtx.fillStyle = `rgba(${bv},${bv},${bv},0.35)`;
    rkbCtx.fillRect(0, y, 512, h);
  }
  for (let i = 0; i < 42; i++) {
    const x = r() * 512;
    const y = r() * 512;
    const len = 35 + r() * 110;
    const ang = (r() - 0.5) * 1.4;
    rkCtx.strokeStyle = 'rgba(22,20,18,0.48)';
    rkCtx.lineWidth = 1.6 + r() * 2.4;
    rkCtx.beginPath();
    rkCtx.moveTo(x, y);
    rkCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    rkCtx.stroke();
    rkbCtx.strokeStyle = '#1d1d1d';
    rkbCtx.lineWidth = 2.6;
    rkbCtx.beginPath();
    rkbCtx.moveTo(x, y);
    rkbCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    rkbCtx.stroke();
  }
  // Subtle olive-grey lichen patches
  for (let i = 0; i < 48; i++) {
    const x = r() * 512;
    const y = r() * 512;
    const rad = 8 + r() * 22;
    const g = rkCtx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, r() > 0.4 ? 'rgba(92,102,68,0.34)' : 'rgba(136,138,118,0.22)');
    g.addColorStop(1, 'rgba(92,102,68,0)');
    rkCtx.fillStyle = g;
    rkCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const rockAlbedo = new THREE.CanvasTexture(rkC);
  rockAlbedo.colorSpace = THREE.SRGBColorSpace;
  rockAlbedo.wrapS = THREE.RepeatWrapping;
  rockAlbedo.wrapT = THREE.RepeatWrapping;
  rockAlbedo.anisotropy = maxAnisotropy;

  const rockBump = new THREE.CanvasTexture(rkbC);
  rockBump.wrapS = THREE.RepeatWrapping;
  rockBump.wrapT = THREE.RepeatWrapping;
  rockBump.anisotropy = maxAnisotropy;

  return {
    terrainAlbedo,
    terrainBump,
    terrainRoughness,
    concreteAlbedo,
    concreteBump,
    woodAlbedo,
    woodBump,
    metalAlbedo,
    metalRoughness,
    barkAlbedo,
    barkBump,
    waterBump,
    pineBranch,
    grassTuft,
    leafCluster,
    skinAlbedo,
    skinBump,
    fabricAlbedo,
    fabricBump,
    leatherAlbedo,
    leatherBump,
    rockAlbedo,
    rockBump,
    contactShadow,
    longShadow,
    dispose: () => {
      terrainAlbedo.dispose();
      terrainBump.dispose();
      terrainRoughness.dispose();
      concreteAlbedo.dispose();
      concreteBump.dispose();
      woodAlbedo.dispose();
      woodBump.dispose();
      metalAlbedo.dispose();
      metalRoughness.dispose();
      barkAlbedo.dispose();
      barkBump.dispose();
      waterBump.dispose();
      pineBranch.dispose();
      grassTuft.dispose();
      leafCluster.dispose();
      skinAlbedo.dispose();
      skinBump.dispose();
      fabricAlbedo.dispose();
      fabricBump.dispose();
      leatherAlbedo.dispose();
      leatherBump.dispose();
      rockAlbedo.dispose();
      rockBump.dispose();
      contactShadow.dispose();
      longShadow.dispose();
    },
  };
}
