// Texturas procedurais desenhadas em canvas (sem arquivos externos):
// grama, terra, pedra, madeira, telha, concreto, asfalto e metal.
// A maioria é em tons neutros para ser tingida pela cor do material.
// De cada superfície derivamos também o mapa de normais (relevo) e o
// mapa de rugosidade, para a luz reagir como material físico de verdade:
// pedra áspera, metal liso onde não enferrujou, asfalto que brilha molhado.
import * as THREE from "three";

function mulberry(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(size: number, draw: (g: CanvasRenderingContext2D, rnd: () => number) => void, seed: number): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = size;
  cv.height = size;
  const g = cv.getContext("2d");
  if (g) draw(g, mulberry(seed));
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function speckle(g: CanvasRenderingContext2D, rnd: () => number, size: number, n: number, colors: string[], min: number, max: number, alpha = 1) {
  for (let i = 0; i < n; i++) {
    g.globalAlpha = alpha * (0.35 + rnd() * 0.65);
    g.fillStyle = colors[Math.floor(rnd() * colors.length)] ?? colors[0] ?? "#888";
    const w = min + rnd() * (max - min);
    g.beginPath();
    g.ellipse(rnd() * size, rnd() * size, w, w * (0.5 + rnd() * 0.8), rnd() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
}

export type PbrKey =
  | "grass" | "dirt" | "stone" | "wood" | "roof"
  | "concrete" | "asphalt" | "metal" | "plaster";

export interface TexSet {
  grass: THREE.CanvasTexture;
  dirt: THREE.CanvasTexture;
  stone: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  roof: THREE.CanvasTexture;
  concrete: THREE.CanvasTexture;
  asphalt: THREE.CanvasTexture;
  metal: THREE.CanvasTexture;
  plaster: THREE.CanvasTexture;
  glow: THREE.CanvasTexture;
  smoke: THREE.CanvasTexture;
  /** Relevo derivado de cada superfície (mapa de normais). */
  normal: Record<PbrKey, THREE.CanvasTexture>;
  /** Rugosidade por pixel: ferrugem e sujeira ásperas, metal limpo liso. */
  rough: Record<PbrKey, THREE.CanvasTexture>;
}

/** Rugosidade base, variação por brilho e força do relevo de cada material. */
const PBR_PROFILE: Record<PbrKey, { base: number; spread: number; relief: number }> = {
  grass: { base: 0.96, spread: 0.1, relief: 0.35 },
  dirt: { base: 0.97, spread: 0.12, relief: 0.55 },
  stone: { base: 0.92, spread: 0.16, relief: 0.85 },
  wood: { base: 0.86, spread: 0.2, relief: 0.55 },
  roof: { base: 0.9, spread: 0.16, relief: 0.8 },
  concrete: { base: 0.93, spread: 0.14, relief: 0.6 },
  asphalt: { base: 0.9, spread: 0.18, relief: 0.5 },
  metal: { base: 0.38, spread: 0.22, relief: 0.4 },
  plaster: { base: 0.9, spread: 0.14, relief: 0.45 },
};

function derivePbr(source: THREE.CanvasTexture, key: PbrKey): { normal: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  const src = source.image as HTMLCanvasElement;
  const size = src.width;
  const profile = PBR_PROFILE[key];
  const g = src.getContext("2d");
  const data = g?.getImageData(0, 0, size, size).data;
  // altura = brilho suavizado (borrão 3x3 com volta nas bordas, sem costura)
  const height = new Float32Array(size * size);
  const lum = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const r = data?.[i * 4] ?? 128, gg = data?.[i * 4 + 1] ?? 128, b = data?.[i * 4 + 2] ?? 128;
    lum[i] = (0.2126 * r + 0.7152 * gg + 0.0722 * b) / 255;
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          sum += lum[((y + dy + size) % size) * size + ((x + dx + size) % size)] ?? 0.5;
        }
      }
      height[y * size + x] = sum / 9;
    }
  }
  const mkTex = (fill: (out: Uint8ClampedArray) => void): THREE.CanvasTexture => {
    const cv = document.createElement("canvas");
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext("2d");
    if (ctx) {
      const img = ctx.createImageData(size, size);
      fill(img.data);
      ctx.putImageData(img, 0, 0);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    return tex;
  };
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)] ?? 0.5;
  const normal = mkTex((out) => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (at(x + 1, y) - at(x - 1, y)) * profile.relief * 2.2;
        const dy = (at(x, y + 1) - at(x, y - 1)) * profile.relief * 2.2;
        const inv = 1 / Math.hypot(dx, dy, 1);
        const i = (y * size + x) * 4;
        out[i] = (-dx * inv * 0.5 + 0.5) * 255;
        out[i + 1] = (dy * inv * 0.5 + 0.5) * 255;
        out[i + 2] = (inv * 0.5 + 0.5) * 255;
        out[i + 3] = 255;
      }
    }
  });
  const rough = mkTex((out) => {
    for (let i = 0; i < size * size; i++) {
      const r = data?.[i * 4] ?? 128, b = data?.[i * 4 + 2] ?? 128;
      let v = profile.base + (0.5 - (lum[i] ?? 0.5)) * profile.spread;
      if (key === "metal") {
        // ferrugem (vermelho bem acima do azul) fica áspera; o resto, liso
        const rust = Math.max(0, Math.min(1, (r - b - 26) / 80));
        v = v * (1 - rust) + 0.94 * rust;
      }
      const byte = Math.max(0.05, Math.min(1, v)) * 255;
      out[i * 4] = byte;
      out[i * 4 + 1] = byte;
      out[i * 4 + 2] = byte;
      out[i * 4 + 3] = 255;
    }
  });
  return { normal, rough };
}

let cache: TexSet | null = null;

export function getTextures(): TexSet {
  if (cache) return cache;
  const S = 256;

  const grass = makeCanvas(S, (g, rnd) => {
    g.fillStyle = "#5c6e3e";
    g.fillRect(0, 0, S, S);
    speckle(g, rnd, S, 260, ["#4c5e33", "#6b7f47", "#71854c", "#55663a", "#7d8f55"], 6, 26, 0.55);
    // tufos de grama: risquinhos verticais
    for (let i = 0; i < 5200; i++) {
      const x = rnd() * S, y = rnd() * S, h = 3 + rnd() * 6;
      g.strokeStyle = ["#6f8a4a", "#81995a", "#4e6335", "#93a868"][Math.floor(rnd() * 4)] ?? "#6f8a4a";
      g.globalAlpha = 0.5 + rnd() * 0.5;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (rnd() - 0.5) * 3, y - h);
      g.stroke();
    }
    g.globalAlpha = 1;
    speckle(g, rnd, S, 90, ["#8a7a52", "#77683f"], 2, 7, 0.5); // terra aparecendo
  }, 11);

  const dirt = makeCanvas(S, (g, rnd) => {
    g.fillStyle = "#7d6447";
    g.fillRect(0, 0, S, S);
    speckle(g, rnd, S, 320, ["#6d563d", "#8d7352", "#75603f", "#99815e", "#5f4a34"], 5, 22, 0.6);
    speckle(g, rnd, S, 700, ["#a08a68", "#57452f", "#8f7a58"], 1, 3.4, 0.8); // pedrinhas
    for (let i = 0; i < 26; i++) { // rachaduras
      g.strokeStyle = "rgba(60,45,30,0.5)";
      g.lineWidth = 1;
      let x = rnd() * S, y = rnd() * S;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (rnd() - 0.5) * 34; y += (rnd() - 0.5) * 34; g.lineTo(x, y); }
      g.stroke();
    }
  }, 22);

  const stone = makeCanvas(S, (g, rnd) => {
    g.fillStyle = "#6a6e73";
    g.fillRect(0, 0, S, S);
    const rows = 5, rh = S / rows;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 ? -S / 6 : 0;
      for (let cix = 0; cix < 4; cix++) {
        const x = off + cix * (S / 3), y = r * rh, w = S / 3, h = rh;
        const tone = 0.82 + rnd() * 0.36;
        g.fillStyle = `rgb(${Math.round(138 * tone)},${Math.round(142 * tone)},${Math.round(148 * tone)})`;
        g.fillRect(x + 2, y + 2, w - 4, h - 4);
        g.fillStyle = "rgba(255,255,255,0.13)";
        g.fillRect(x + 2, y + 2, w - 4, 4);
        g.fillStyle = "rgba(0,0,0,0.22)";
        g.fillRect(x + 2, y + h - 7, w - 4, 5);
      }
    }
    speckle(g, rnd, S, 500, ["#585c61", "#9aa0a6", "#4c5054"], 1, 4, 0.55);
    speckle(g, rnd, S, 60, ["#5d6b45", "#4e5c3a"], 3, 10, 0.4); // musgo
  }, 33);

  const wood = makeCanvas(S, (g, rnd) => {
    g.fillStyle = "#8a6844";
    g.fillRect(0, 0, S, S);
    const planks = 4, pw = S / planks;
    for (let p = 0; p < planks; p++) {
      const tone = 0.85 + rnd() * 0.3;
      g.fillStyle = `rgb(${Math.round(140 * tone)},${Math.round(104 * tone)},${Math.round(66 * tone)})`;
      g.fillRect(p * pw + 1.5, 0, pw - 3, S);
      for (let i = 0; i < 22; i++) { // veios
        g.strokeStyle = `rgba(80,55,32,${0.12 + rnd() * 0.22})`;
        g.lineWidth = 1 + rnd() * 1.4;
        const x = p * pw + 4 + rnd() * (pw - 8);
        g.beginPath();
        g.moveTo(x, 0);
        g.bezierCurveTo(x + (rnd() - 0.5) * 7, S * 0.33, x + (rnd() - 0.5) * 7, S * 0.66, x + (rnd() - 0.5) * 5, S);
        g.stroke();
      }
      if (rnd() < 0.8) { // nó
        const x = p * pw + pw / 2 + (rnd() - 0.5) * 16, y = rnd() * S;
        g.strokeStyle = "rgba(70,45,26,0.65)";
        for (let rr = 2; rr < 8; rr += 2) { g.beginPath(); g.ellipse(x, y, rr, rr * 1.5, 0, 0, Math.PI * 2); g.stroke(); }
      }
      g.fillStyle = "rgba(40,26,15,0.85)";
      g.fillRect(p * pw - 1, 0, 2.5, S);
      const stain = g.createLinearGradient(0, S * 0.55, 0, S);
      stain.addColorStop(0, "rgba(46,38,26,0)");
      stain.addColorStop(1, "rgba(46,38,26,0.42)"); // umidade subindo pela tábua
      g.fillStyle = stain;
      g.fillRect(p * pw, S * 0.55, pw, S * 0.45);
    }
  }, 44);

  const roof = makeCanvas(S, (g, rnd) => {
    g.fillStyle = "#7c4a38";
    g.fillRect(0, 0, S, S);
    const rows = 6, rh = S / rows, tw = S / 5;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 ? -tw / 2 : 0;
      for (let cix = 0; cix < 7; cix++) {
        const x = off + cix * tw, y = r * rh;
        const tone = 0.8 + rnd() * 0.42;
        g.fillStyle = `rgb(${Math.round(150 * tone)},${Math.round(88 * tone)},${Math.round(64 * tone)})`;
        g.beginPath();
        g.moveTo(x + 1, y);
        g.lineTo(x + tw - 1, y);
        g.lineTo(x + tw - 1, y + rh - 5);
        g.quadraticCurveTo(x + tw / 2, y + rh + 3, x + 1, y + rh - 5);
        g.closePath();
        g.fill();
        g.fillStyle = "rgba(255,220,190,0.16)";
        g.fillRect(x + 3, y + 2, tw - 6, 4);
        g.fillStyle = "rgba(30,15,10,0.35)";
        g.fillRect(x + 1, y + rh - 6, tw - 2, 5);
      }
    }
    speckle(g, rnd, S, 160, ["#5d6b45", "#3f3226"], 2, 7, 0.35);
  }, 55);

  const concrete = makeCanvas(S, (g, rnd) => {
    g.fillStyle = "#8d9094";
    g.fillRect(0, 0, S, S);
    speckle(g, rnd, S, 420, ["#7c7f84", "#9c9fa3", "#6e7176", "#a8abae"], 4, 20, 0.5);
    speckle(g, rnd, S, 900, ["#5f6266", "#b2b5b9"], 0.8, 2.6, 0.6);
    for (let i = 0; i < 14; i++) { // manchas de umidade escorrendo
      const x = rnd() * S;
      const grad = g.createLinearGradient(x, 0, x, S);
      grad.addColorStop(0, "rgba(52,56,52,0.4)");
      grad.addColorStop(1, "rgba(52,56,52,0)");
      g.fillStyle = grad;
      g.fillRect(x, rnd() * S * 0.4, 4 + rnd() * 12, S);
    }
    for (let i = 0; i < 10; i++) { // rachaduras
      g.strokeStyle = "rgba(40,42,45,0.6)";
      let x = rnd() * S, y = rnd() * S;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (rnd() - 0.5) * 40; y += rnd() * 26; g.lineTo(x, y); }
      g.stroke();
    }
  }, 66);

  const asphalt = makeCanvas(S, (g, rnd) => {
    g.fillStyle = "#3c3f43";
    g.fillRect(0, 0, S, S);
    speckle(g, rnd, S, 2600, ["#4a4e53", "#2f3236", "#565b61", "#26292d"], 0.7, 2.4, 0.8);
    speckle(g, rnd, S, 70, ["#6d6248", "#54492f"], 4, 14, 0.4); // terra sobre o asfalto
    for (let i = 0; i < 5; i++) { // remendos de piche mais escuros e lisos
      g.fillStyle = "rgba(24,25,28,0.55)";
      g.fillRect(rnd() * S * 0.8, rnd() * S * 0.8, 34 + rnd() * 70, 22 + rnd() * 44);
    }
    for (let i = 0; i < 12; i++) {
      g.strokeStyle = "rgba(18,19,21,0.7)";
      g.lineWidth = 1.4;
      let x = rnd() * S, y = rnd() * S;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (rnd() - 0.5) * 46; y += (rnd() - 0.5) * 46; g.lineTo(x, y); }
      g.stroke();
    }
  }, 77);

  const metal = makeCanvas(S, (g, rnd) => {
    g.fillStyle = "#7e8894";
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < S; i += 2) { // escovado
      g.fillStyle = `rgba(${rnd() < 0.5 ? "255,255,255" : "20,26,34"},${0.03 + rnd() * 0.06})`;
      g.fillRect(0, i, S, 1);
    }
    speckle(g, rnd, S, 90, ["#8a5a38", "#6e4526", "#9c6a40"], 3, 13, 0.45); // ferrugem
    for (let i = 0; i < 46; i++) { // riscos de uso: metal claro aparecendo
      g.strokeStyle = rnd() < 0.6 ? "rgba(225,232,238,0.5)" : "rgba(34,40,48,0.55)";
      g.lineWidth = rnd() < 0.8 ? 1 : 2;
      const x = rnd() * S, y = rnd() * S, a = rnd() * Math.PI, len = 14 + rnd() * 70;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
    }
    speckle(g, rnd, S, 40, ["#5d4a34", "#4a3a28"], 4, 16, 0.35); // sujeira grudada
    g.strokeStyle = "rgba(30,36,44,0.55)";
    g.lineWidth = 3;
    g.strokeRect(4, 4, S - 8, S - 8);
    g.fillStyle = "rgba(28,33,40,0.8)";
    for (const [x, y] of [[16, 16], [S - 16, 16], [16, S - 16], [S - 16, S - 16]] as const) {
      g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
    }
  }, 88);

  const plaster = makeCanvas(S, (g, rnd) => {
    g.fillStyle = "#cbbfa8";
    g.fillRect(0, 0, S, S);
    speckle(g, rnd, S, 380, ["#bcae94", "#dccfb6", "#a99a7e", "#e6dcc4"], 4, 18, 0.5);
    speckle(g, rnd, S, 700, ["#9c8d70", "#efe6d0"], 0.8, 2.4, 0.5);
    for (let i = 0; i < 8; i++) { // tijolo aparecendo no reboco caído
      const x = rnd() * S, y = rnd() * S, w = 22 + rnd() * 34, h = 14 + rnd() * 22;
      g.fillStyle = "#96543e";
      g.beginPath(); g.ellipse(x, y, w / 2, h / 2, rnd(), 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(70,40,28,0.6)";
      for (let ly = -h / 2; ly < h / 2; ly += 7) {
        g.beginPath(); g.moveTo(x - w / 2, y + ly); g.lineTo(x + w / 2, y + ly); g.stroke();
      }
    }
  }, 99);

  const glow = makeCanvas(128, (g) => {
    const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.35, "rgba(255,255,255,0.45)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  }, 5);
  glow.wrapS = THREE.ClampToEdgeWrapping;
  glow.wrapT = THREE.ClampToEdgeWrapping;

  const smoke = makeCanvas(128, (g, rnd) => {
    for (let i = 0; i < 26; i++) {
      const x = 64 + (rnd() - 0.5) * 56, y = 64 + (rnd() - 0.5) * 56, r = 12 + rnd() * 26;
      const grad = g.createRadialGradient(x, y, 1, x, y, r);
      grad.addColorStop(0, "rgba(255,255,255,0.16)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  }, 6);
  smoke.wrapS = THREE.ClampToEdgeWrapping;
  smoke.wrapT = THREE.ClampToEdgeWrapping;

  const surfaces: Record<PbrKey, THREE.CanvasTexture> = {
    grass, dirt, stone, wood, roof, concrete, asphalt, metal, plaster,
  };
  const normal = {} as Record<PbrKey, THREE.CanvasTexture>;
  const rough = {} as Record<PbrKey, THREE.CanvasTexture>;
  for (const key of Object.keys(surfaces) as PbrKey[]) {
    const derived = derivePbr(surfaces[key], key);
    normal[key] = derived.normal;
    rough[key] = derived.rough;
  }
  cache = { grass, dirt, stone, wood, roof, concrete, asphalt, metal, plaster, glow, smoke, normal, rough };
  return cache;
}

/** Clona a textura com repetição própria (para UVs de tamanhos diferentes). */
export function tiled(tex: THREE.CanvasTexture, rx: number, ry = rx): THREE.CanvasTexture {
  const t = tex.clone();
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}

/**
 * Mapas físicos (relevo + rugosidade) com a mesma repetição do mapa de cor.
 * Use junto de `roughness: 1` — quem manda no brilho é o mapa.
 */
export function pbrMaps(
  tex: TexSet, key: PbrKey, rx: number, ry = rx, relief = 1,
): { normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture; normalScale: THREE.Vector2 } {
  return {
    normalMap: tiled(tex.normal[key], rx, ry),
    roughnessMap: tiled(tex.rough[key], rx, ry),
    normalScale: new THREE.Vector2(relief, relief),
  };
}
