import * as THREE from 'three';

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export function createBuildingFacadeTexture(
  anisotropy: number,
  variant: 'glass' | 'pastel' | 'concrete',
  nightMode = false,
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 512);

  // Base architectural material gradient (subtle bottom-to-top atmospheric shading)
  const bgGrad = ctx.createLinearGradient(0, 0, 0, 512);
  if (variant === 'glass') {
    bgGrad.addColorStop(0, nightMode ? '#14213d' : '#3d6e96');
    bgGrad.addColorStop(0.55, nightMode ? '#0f172a' : '#2a5275');
    bgGrad.addColorStop(1, nightMode ? '#0a0f1d' : '#1b354f');
  } else if (variant === 'pastel') {
    // Iconic Miami / Vice City Art-Deco stucco warmth
    bgGrad.addColorStop(0, nightMode ? '#2f213d' : '#ffe6d9');
    bgGrad.addColorStop(0.5, nightMode ? '#251a30' : '#f7d2be');
    bgGrad.addColorStop(1, nightMode ? '#1a1424' : '#e6b8a2');
  } else {
    bgGrad.addColorStop(0, nightMode ? '#202736' : '#ddd7cd');
    bgGrad.addColorStop(1, nightMode ? '#141923' : '#b8b1a5');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 512, 512);

  // Vertical Art-Deco pilasters / steel curtain-wall mullions
  const rows = 16;
  const cols = 8;
  const cellW = 512 / cols;
  const cellH = 512 / rows;

  for (let c = 0; c <= cols; c++) {
    ctx.fillStyle =
      variant === 'glass'
        ? nightMode
          ? 'rgba(148, 184, 230, 0.14)'
          : 'rgba(224, 242, 254, 0.24)'
        : nightMode
          ? 'rgba(0, 0, 0, 0.35)'
          : 'rgba(255, 255, 255, 0.32)';
    ctx.fillRect(c * cellW - 2, 0, 4, 512);
  }

  // Deterministic pseudo-random for rich GTA skyline window lighting
  let seed = variant === 'glass' ? 17 : variant === 'pastel' ? 43 : 91;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let r = 0; r < rows; r++) {
    // Architectural floor slab & Art-Deco balcony trim
    ctx.fillStyle = nightMode ? 'rgba(6, 10, 18, 0.72)' : 'rgba(20, 28, 42, 0.2)';
    ctx.fillRect(0, r * cellH, 512, 6);

    if (variant === 'pastel' && r % 2 === 0) {
      ctx.fillStyle = nightMode ? 'rgba(255, 94, 148, 0.28)' : 'rgba(255, 255, 255, 0.45)';
      ctx.fillRect(0, r * cellH + 6, 512, 3);
    }

    for (let c = 0; c < cols; c++) {
      const lit = rand();
      const padX = variant === 'glass' ? 5 : 9;
      const padY = 8;
      const wx = c * cellW + padX;
      const wy = r * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 2 + 2;

      if (nightMode) {
        if (lit > 0.52) {
          // Warm penthouse gold, Miami neon cyan, soft sunset coral
          ctx.fillStyle =
            lit > 0.84 ? '#ffe08a' : lit > 0.7 ? '#7ce8ff' : lit > 0.6 ? '#ff9f70' : '#ff7ab6';
        } else {
          ctx.fillStyle = '#0b1220';
        }
      } else {
        if (variant === 'glass') {
          // Sun-catching reflective glass panes (sky blue + warm golden horizon reflection)
          const paneGrad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
          if (lit > 0.72) {
            paneGrad.addColorStop(0, '#bae6fd');
            paneGrad.addColorStop(1, '#fcd9b6');
          } else if (lit > 0.36) {
            paneGrad.addColorStop(0, '#6ba8d4');
            paneGrad.addColorStop(1, '#3b6d96');
          } else {
            paneGrad.addColorStop(0, '#3a6285');
            paneGrad.addColorStop(1, '#243f5c');
          }
          ctx.fillStyle = paneGrad;
        } else {
          ctx.fillStyle = lit > 0.74 ? '#a3d5f5' : lit > 0.34 ? '#3e5975' : '#243547';
        }
      }
      ctx.fillRect(wx, wy, ww, wh);

      // Subtle glass specular highlight diagonal
      if (!nightMode && variant === 'glass' && lit > 0.45) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.fillRect(wx, wy, ww, 3);
      }
    }
  }

  // Ground-floor lobby / storefront glow band
  ctx.fillStyle = nightMode ? '#ffd88a' : '#1e293b';
  ctx.fillRect(0, 488, 512, 24);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createBillboardTexture(
  anisotropy: number,
  title: string,
  subtitle: string,
  bgTop: string,
  bgBottom: string,
  accent: string,
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 256);

  const grad = ctx.createLinearGradient(0, 0, 512, 256);
  grad.addColorStop(0, bgTop);
  grad.addColorStop(1, bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Diagonal Vice-style retro graphic stripe
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(0, 206);
  ctx.lineTo(512, 170);
  ctx.lineTo(512, 256);
  ctx.lineTo(0, 256);
  ctx.closePath();
  ctx.fill();

  // Heavy black comic frame
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 498, 242);

  // Bold GTA-style billboard typography
  ctx.font = '900 84px Impact, "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#000000';
  ctx.strokeText(title, 256, 108);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(title, 256, 108);

  ctx.font = '800 30px "Barlow Condensed", sans-serif';
  ctx.fillStyle = '#000000';
  ctx.fillText(subtitle, 256, 214);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createRunwayTexture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 1024);

  // Darker worn runway asphalt
  ctx.fillStyle = '#1f232b';
  ctx.fillRect(0, 0, 256, 1024);

  // Tire skid rubber marks near touchdown zones
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.fillRect(92, 160, 18, 170);
  ctx.fillRect(146, 160, 18, 170);
  ctx.fillRect(92, 690, 18, 170);
  ctx.fillRect(146, 690, 18, 170);

  // Asphalt grain
  for (let i = 0; i < 3600; i++) {
    const x = (i * 73) % 256;
    const y = (i * 197) % 1024;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Side solid edge lines
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(14, 0, 6, 1024);
  ctx.fillRect(236, 0, 6, 1024);

  // Center dashed line
  ctx.fillStyle = '#ffffff';
  for (let y = 120; y < 904; y += 64) {
    ctx.fillRect(123, y, 10, 36);
  }

  // Threshold piano-key bars at both ends
  for (const baseY of [20, 940]) {
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(36 + i * 32, baseY, 16, 62);
    }
  }

  // Runway numbers "27" & "09"
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 44px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('27', 128, 125);
  ctx.save();
  ctx.translate(128, 900);
  ctx.rotate(Math.PI);
  ctx.fillText('09', 0, 0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createRoadGridTexture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 512);

  // Sun-baked concrete city block
  ctx.fillStyle = '#6c737f';
  ctx.fillRect(0, 0, 512, 512);

  // Light coastal sidewalks
  ctx.fillStyle = '#a4abb5';
  ctx.fillRect(36, 36, 440, 440);

  // Inner courtyard / palm-park plaza tint
  ctx.fillStyle = '#858e96';
  ctx.fillRect(58, 58, 396, 396);

  // Crisp dark GTA asphalt avenues
  ctx.fillStyle = '#252932';
  ctx.fillRect(0, 0, 512, 36);
  ctx.fillRect(0, 476, 512, 36);
  ctx.fillRect(0, 0, 36, 512);
  ctx.fillRect(476, 0, 36, 512);

  // Double yellow GTA centerlines
  ctx.fillStyle = '#facc15';
  for (let i = 40; i < 472; i += 28) {
    ctx.fillRect(i, 15, 16, 2.5);
    ctx.fillRect(i, 19, 16, 2.5);
    ctx.fillRect(i, 491, 16, 2.5);
    ctx.fillRect(i, 495, 16, 2.5);
    ctx.fillRect(15, i, 2.5, 16);
    ctx.fillRect(19, i, 2.5, 16);
    ctx.fillRect(491, i, 2.5, 16);
    ctx.fillRect(495, i, 2.5, 16);
  }

  // Crisp white intersection crosswalk stripes
  ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
  for (let s = 5; s < 32; s += 7) {
    ctx.fillRect(38, s, 10, 4);
    ctx.fillRect(464, s, 10, 4);
    ctx.fillRect(s, 38, 4, 10);
    ctx.fillRect(s, 464, 4, 10);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createHelipadTexture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#2b3445';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(82, 66, 22, 124);
  ctx.fillRect(152, 66, 22, 124);
  ctx.fillRect(82, 117, 92, 22);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.25)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createBuildingBumpTexture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#c8c8c8';
  ctx.fillRect(0, 0, 256, 256);

  const rows = 16;
  const cols = 8;
  const cellW = 256 / cols;
  const cellH = 256 / rows;

  // Raised concrete spandrel ledges & recessed window bays
  for (let r = 0; r < rows; r++) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, r * cellH, 256, 4);
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = '#383838';
      ctx.fillRect(c * cellW + 4, r * cellH + 5, cellW - 8, cellH - 7);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createTerrainDetailTexture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#dcdcdc';
  ctx.fillRect(0, 0, 256, 256);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Multi-scale coastal sand/grass/rock grain so terrain never looks plastic
  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(rand() * 256);
    const y = Math.floor(rand() * 256);
    const sz = 1 + Math.floor(rand() * 4);
    const v = Math.floor(188 + (rand() - 0.5) * 68);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, sz, sz);
  }

  // Subtle organic ground patches
  for (let i = 0; i < 90; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 8 + rand() * 20;
    const v = rand() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.09)';
    ctx.fillStyle = v;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(34, 34);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

let cachedAircraftHullTex: THREE.CanvasTexture | null = null;
export function createAircraftHullTexture(): THREE.CanvasTexture {
  if (cachedAircraftHullTex) return cachedAircraftHullTex;
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#f2f4f7';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle brushed aluminum grain
  for (let y = 0; y < 256; y += 2) {
    ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.045)';
    ctx.fillRect(0, y, 256, 1);
  }

  // Crisp riveted aircraft fuselage panel seams
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
  ctx.lineWidth = 1.5;
  for (let i = 32; i < 256; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }

  // Fine rivets along panel edges
  ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
  for (let i = 32; i < 256; i += 64) {
    for (let j = 8; j < 256; j += 16) {
      ctx.fillRect(i + 3, j, 2, 2);
      ctx.fillRect(j, i + 3, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  cachedAircraftHullTex = tex;
  return tex;
}
