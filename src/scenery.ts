// Peças do cenário feitas em código: capim, copas de árvore, prédios em
// ruínas, bordas orgânicas de terreno e as placas de estrada da cidade.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

type Rnd = () => number;

/** Relógio do vento, compartilhado por toda a vegetação. */
export const windTime = { value: 0 };

/** Balanço leve no vértice: quanto mais alto, mais o vento leva. */
export function withWind<T extends THREE.Material>(mat: T, strength: number): T {
  mat.customProgramCacheKey = () => `vento-${strength}`; // cada força é um programa próprio
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = windTime;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nuniform float uWind;").replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float wp = uWind * 1.5 + instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.22;
          float wh = max(position.y, 0.0) * ${strength.toFixed(3)};
          transformed.x += sin(wp) * wh;
          transformed.z += cos(wp * 0.8) * wh * 0.6;
        #endif`,
    );
  };
  return mat;
}

/** Árvore entre a câmera e a cena some aos poucos: x = distância em que já sumiu, y = em que aparece inteira. */
export const nearFade = { value: new THREE.Vector2(0, 0) };
export function withNearFade<T extends THREE.Material>(mat: T): T {
  const before = mat.onBeforeCompile,
    key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    before.call(mat, shader, renderer);
    shader.uniforms.uNearFade = nearFade;
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec2 uNearFade;").replace(
      "#include <clipping_planes_fragment>",
      `#include <clipping_planes_fragment>
        if (uNearFade.y > 0.0) {
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (smoothstep(uNearFade.x, uNearFade.y, length(vViewPosition)) <= grain) discard;
        }`,
    );
  };
  mat.customProgramCacheKey = () => `${key}-perto`;
  return mat;
}

/** Quanto de neve cobre o cenário agora (0 a 1). */
export const snowAmount = { value: 0 };
const snowed = new WeakSet<THREE.Material>();

/** Neve pousa no que está virado para cima: telhado, copa, chão, topo da muralha. */
export function withSnow(root: THREE.Object3D, cover = 1) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mat = o.material as THREE.Material;
    if (!(mat instanceof THREE.MeshStandardMaterial) || snowed.has(mat)) return;
    snowed.add(mat);
    const before = mat.onBeforeCompile,
      key = mat.customProgramCacheKey();
    mat.onBeforeCompile = (shader, renderer) => {
      before.call(mat, shader, renderer);
      shader.uniforms.uSnow = snowAmount;
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uSnow;")
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
          if (uSnow > 0.0) {
            float upward = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.52, 0.60, 0.70), uSnow * ${cover.toFixed(2)} * smoothstep(0.3, 0.72, upward));
          }`,
        );
    };
    mat.customProgramCacheKey = () => `${key}-neve${cover}`;
    mat.needsUpdate = true;
  });
}

function paint(geo: THREE.BufferGeometry, colorAt: (x: number, y: number, z: number) => THREE.Color) {
  const pos = geo.getAttribute("position");
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) colorAt(pos.getX(i), pos.getY(i), pos.getZ(i)).toArray(col, i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
}

/** Tufo de capim: lâminas finas e curvas, escuras na base e claras na ponta. */
export function grassTuftGeometry(rnd: Rnd, blades = 7): THREE.BufferGeometry {
  const pos: number[] = [],
    col: number[] = [],
    nor: number[] = [];
  const base = new THREE.Color("#4f5a30"),
    tip = new THREE.Color("#ffffff");
  const push = (p: number[], c: THREE.Color) => {
    pos.push(...p);
    col.push(c.r, c.g, c.b);
    nor.push(0, 1, 0);
  };
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + rnd();
    const lean = 0.12 + rnd() * 0.3,
      h = 0.45 + rnd() * 0.5,
      w = 0.035 + rnd() * 0.03;
    const r = rnd() * 0.12;
    const cx = Math.cos(a),
      cz = Math.sin(a),
      px = -cz * w,
      pz = cx * w;
    const b = [cx * r, 0, cz * r],
      m = [cx * (r + lean * 0.35), h * 0.6, cz * (r + lean * 0.35)];
    const t = [cx * (r + lean), h, cz * (r + lean)];
    const mid = base.clone().lerp(tip, 0.55);
    const L0 = [b[0]! - px, 0, b[2]! - pz],
      R0 = [b[0]! + px, 0, b[2]! + pz];
    const L1 = [m[0]! - px * 0.7, m[1]!, m[2]! - pz * 0.7],
      R1 = [m[0]! + px * 0.7, m[1]!, m[2]! + pz * 0.7];
    push(L0, base);
    push(R0, base);
    push(R1, mid);
    push(L0, base);
    push(R1, mid);
    push(L1, mid);
    push(L1, mid);
    push(R1, mid);
    push(t, tip);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Florzinha com haste: pétalas claras (a cor vem da instância) e miolo amarelo. */
export function flowerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, color: string) => {
    const c = new THREE.Color(color);
    const flat = g.index ? g.toNonIndexed() : g;
    paint(flat, () => c);
    parts.push(flat);
  };
  add(new THREE.CylinderGeometry(0.012, 0.018, 0.34, 4).translate(0, 0.17, 0), "#5f7a35");
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    add(
      new THREE.OctahedronGeometry(0.062, 0)
        .scale(1, 0.35, 0.7)
        .rotateY(-a)
        .translate(Math.cos(a) * 0.075, 0.35, Math.sin(a) * 0.075),
      "#ffffff",
    );
  }
  add(new THREE.OctahedronGeometry(0.04, 0).translate(0, 0.365, 0), "#f0c23a");
  return mergeGeometries(parts)!;
}

const bump = (x: number, y: number, z: number) =>
  Math.sin(x * 3.1 + y * 1.7) * 0.5 + Math.sin(y * 4.3 - z * 2.9) * 0.3 + Math.sin(z * 5.7 + x * 4.1) * 0.2;

/** Copa frondosa: várias bolotas irregulares, sombra pintada por baixo. */
export function canopyGeometry(blobs: [number, number, number, number][], detail: number): THREE.BufferGeometry {
  const parts = blobs.map(([bx, by, bz, r], bi) => {
    const g = new THREE.IcosahedronGeometry(r, bi ? Math.min(detail, 1) : detail);
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i);
      const k = 1 + bump(x * 1.6 + bx, y * 1.6 + by, z * 1.6 + bz) * 0.17;
      p.setXYZ(i, x * k + bx, y * k * 0.88 + by, z * k + bz);
    }
    return g;
  });
  const g = mergeGeometries(parts)!;
  g.computeBoundingBox();
  const lo = g.boundingBox!.min.y,
    hi = g.boundingBox!.max.y;
  const dark = new THREE.Color("#5d6a55"),
    light = new THREE.Color("#ffffff");
  paint(g, (x, y, z) => dark.clone().lerp(light, Math.pow((y - lo) / (hi - lo), 0.8) * 0.9 + bump(x * 3, y * 3, z * 3) * 0.1));
  g.computeVertexNormals();
  return g;
}

/** Pinheiro: saias empilhadas com borda irregular. */
export function pineGeometry(sides: number): THREE.BufferGeometry {
  const dark = new THREE.Color("#56645a"),
    light = new THREE.Color("#ffffff");
  const parts = [
    [1.35, 1.9, 1.9],
    [1.1, 1.7, 2.9],
    [0.82, 1.5, 3.85],
    [0.5, 1.3, 4.7],
  ].map(([r, h, y], k) => {
    const g = new THREE.ConeGeometry(r, h, sides, 1).toNonIndexed();
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        z = p.getZ(i),
        yy = p.getY(i);
      const edge = yy < 0 && Math.hypot(x, z) > 0.1;
      const j = edge ? 1 + Math.sin(Math.atan2(z, x) * 5 + k * 2) * 0.14 : 1;
      p.setXYZ(i, x * j, yy - (edge ? Math.sin(Math.atan2(z, x) * 5 + k) * 0.12 : 0), z * j);
    }
    paint(g, (_x, yy) => dark.clone().lerp(light, (yy / h! + 0.5) * 0.75));
    g.translate(0, y!, 0);
    return g;
  });
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

function canvasOf(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const g = cv.getContext("2d");
  if (g) draw(g);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Fachada abandonada (4×4 vãos) e o mapa das poucas janelas ainda acesas. */
export function facadeTextures(rnd: Rnd): { map: THREE.CanvasTexture; lit: THREE.CanvasTexture } {
  const S = 512,
    B = S / 4;
  const lit: [number, number][] = [
    [1, 2],
    [3, 0],
  ];
  const map = canvasOf(S, S, (g) => {
    g.fillStyle = "#a6a196";
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 700; i++) {
      g.fillStyle = rnd() < 0.5 ? "rgba(70,66,58,0.10)" : "rgba(222,214,196,0.10)";
      g.fillRect(rnd() * S, rnd() * S, 4 + rnd() * 34, 2 + rnd() * 20);
    }
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const px = x * B,
          py = y * B;
        g.fillStyle = "rgba(60,56,50,0.55)";
        g.fillRect(px, py + B - 9, B, 9); // laje do andar
        g.fillStyle = "#16191b";
        g.fillRect(px + 26, py + 22, B - 52, B - 58);
        if (rnd() < 0.6) {
          // caco de vidro
          g.fillStyle = "rgba(140,165,172,0.6)";
          g.beginPath();
          g.moveTo(px + 26, py + 22);
          g.lineTo(px + B - 26, py + 22);
          g.lineTo(px + 40 + rnd() * 40, py + 50 + rnd() * 30);
          g.closePath();
          g.fill();
        }
        g.fillStyle = "#6f6a60";
        g.fillRect(px + B / 2 - 2, py + 22, 4, B - 58);
        const run = g.createLinearGradient(0, py + B - 36, 0, py + B + 20); // escorrido
        run.addColorStop(0, "rgba(48,42,34,0.55)");
        run.addColorStop(1, "rgba(48,42,34,0)");
        g.fillStyle = run;
        g.fillRect(px + 24, py + B - 36, B - 48, 56);
      }
    g.fillStyle = "rgba(74,92,48,0.5)"; // hera
    for (let i = 0; i < 150; i++) {
      const x = 40 + Math.sin(i * 0.3) * 26 + rnd() * 34;
      g.beginPath();
      g.arc(x, rnd() * S, 3 + rnd() * 8, 0, 7);
      g.fill();
    }
  });
  const litMap = canvasOf(S, S, (g) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, S, S);
    for (const [x, y] of lit) {
      g.fillStyle = "#ffb765";
      g.fillRect(x * B + 26, y * B + 22, B - 52, B - 58);
    }
  });
  for (const t of [map, litMap]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return { map, lit: litMap };
}

/** Caixa com UV em metros, para a fachada não esticar. */
export function facadeBox(w: number, h: number, d: number, bay: number, shift: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute("uv");
  const dims: [number, number][] = [
    [d, h],
    [d, h],
    [0, 0],
    [0, 0],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++)
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i,
        [a, b] = dims[f]!;
      uv.setXY(
        k,
        (uv.getX(k) * Math.max(1, Math.round(a / bay))) / 4 + shift / 4,
        (uv.getY(k) * Math.max(1, Math.round(b / bay))) / 4,
      );
    }
  return g;
}

/** Máscara de um círculo que se desmancha na borda (terra que invade o capim). */
export function raggedDiscMask(rnd: Rnd): THREE.CanvasTexture {
  return canvasOf(
    512,
    512,
    (g) => {
      g.fillStyle = "#000";
      g.fillRect(0, 0, 512, 512);
      g.filter = "blur(9px)";
      g.fillStyle = "#fff";
      g.beginPath();
      g.arc(256, 256, 196, 0, 7);
      g.fill();
      for (let i = 0; i < 110; i++) {
        const a = rnd() * Math.PI * 2,
          r = 176 + rnd() * 48;
        g.globalAlpha = 0.35 + rnd() * 0.65;
        g.beginPath();
        g.ellipse(256 + Math.cos(a) * r, 256 + Math.sin(a) * r, 8 + rnd() * 24, 6 + rnd() * 13, a, 0, 7);
        g.fill();
      }
    },
    false,
  );
}

const SIGN_FONT = '"Overpass Variable", "Overpass", "Arial Narrow", sans-serif';

/** Placa verde de limite de município, com a população de verdade. */
export function makeCitySign(): { texture: THREE.CanvasTexture; update: (population: number, era: number) => void } {
  const cv = document.createElement("canvas");
  cv.width = 1024;
  cv.height = 300;
  const texture = new THREE.CanvasTexture(cv);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  let key = "",
    last: [number, number] = [0, 1];
  const draw = () => {
    const g = cv.getContext("2d");
    if (!g) return;
    g.fillStyle = "#0e5a3c";
    g.fillRect(0, 0, 1024, 300);
    g.strokeStyle = "#f1f3ea";
    g.lineWidth = 9;
    g.beginPath();
    g.roundRect(17, 17, 990, 266, 26);
    g.stroke();
    g.fillStyle = "#f1f3ea";
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    g.font = `800 138px ${SIGN_FONT}`;
    g.fillText("Última Cidade", 512, 158);
    g.font = `600 70px ${SIGN_FONT}`;
    g.fillText(`População ${last[0]}${last[1] > 1 ? `, Era ${last[1]}` : ""}`, 512, 246);
    texture.needsUpdate = true;
  };
  void document.fonts
    ?.load(`800 138px "Overpass Variable"`, "Úçã")
    .then(draw)
    .catch(() => {});
  return {
    texture,
    update: (population, era) => {
      const k = `${population}:${era}`;
      if (k === key) return;
      key = k;
      last = [population, era];
      draw();
    },
  };
}

/** Advertência de horda: a mesma caveira do quadro de situação. */
export function hordeSignTexture(): THREE.CanvasTexture {
  return canvasOf(256, 256, (g) => {
    const Y = "#f6c21c",
      K = "#1d1a08";
    g.fillStyle = Y;
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = K;
    g.lineWidth = 11;
    g.strokeRect(17, 17, 222, 222);
    g.translate(128, 128);
    g.rotate(-Math.PI / 4);
    g.fillStyle = K;
    g.beginPath();
    g.ellipse(0, -14, 58, 52, 0, 0, 7);
    g.fill();
    g.beginPath();
    g.roundRect(-33, 20, 66, 42, 10);
    g.fill();
    g.fillStyle = Y;
    for (const x of [-24, 24]) {
      g.beginPath();
      g.ellipse(x, -8, 15, 17, 0, 0, 7);
      g.fill();
    }
    g.beginPath();
    g.moveTo(0, 8);
    g.lineTo(-8, 24);
    g.lineTo(8, 24);
    g.closePath();
    g.fill();
    for (const x of [-15, 0, 15]) g.fillRect(x - 2, 40, 4, 22);
  });
}

/** Losango amarelo de advertência com um "+": aqui dá para construir. */
export function buildSignTexture(): THREE.CanvasTexture {
  return canvasOf(128, 128, (g) => {
    g.fillStyle = "#f6c21c";
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = "#1d1a08";
    g.lineWidth = 6;
    g.strokeRect(9, 9, 110, 110);
    g.translate(64, 64);
    g.rotate(-Math.PI / 4);
    g.fillStyle = "#1d1a08";
    g.fillRect(-33, -8, 66, 16);
    g.fillRect(-8, -33, 16, 66);
  });
}
