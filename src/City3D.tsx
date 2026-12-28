// Cidade 3D em tempo real (three.js): materiais físicos com relevo e
// rugosidade procedurais, sombras dinâmicas do sol/lua, ciclo dia/noite,
// clima com chão molhado e poças, cones de luz na neblina, correção de
// cor cinematográfica, moradores com miniatura própria e horda noturna
// guiada por navmesh (com modo leve de reserva se o WASM não abrir).
// Qualidade adaptativa: se o aparelho sofrer, corta primeiro cones de
// luz, poças, partículas e bloom, depois resolução e sombras.
import { useEffect, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import FastNoiseLite from "fastnoise-lite";
import { Crowd, init as initNav, type CrowdAgent, type NavMesh } from "@recast-navigation/core";
import { threeToSoloNavMesh } from "@recast-navigation/three";
import { MeshoptSimplifier } from "meshoptimizer";
import {
  BUILDINGS, DAY_SECS, DESTINATIONS, DISTRICT_COLOR, DISTRICT_OF, NIGHT_SECS, cityTier,
  hordeApproachAngle, noiseLevel, plotPosition, seasonOf, wallMax, weatherOfDay,
  type Building, type GameState,
} from "./game";
import { buildFigure, disposeFigure, poseFigure, rngFrom, type Figure } from "./character";
import { mergeAcross, mergeStaticChildren } from "./merge";
import {
  buildSignTexture, canopyGeometry, facadeBox, facadeTextures, flowerGeometry, grassTuftGeometry, hordeSignTexture, makeCitySign,
  pineGeometry, raggedDiscMask, snowAmount, windTime, withSnow, withWind,
} from "./scenery";
import { freeSpot, steerAround, type Obstacle } from "./movement";
import { getTextures, pbrMaps, tiled, type PbrKey, type TexSet } from "./textures";

export { plotPosition };
export type GraphicsQuality = "auto" | "alto" | "economico";

export interface CamControls {
  rotate: (delta: number) => void;
  zoom: (factor: number) => void;
  reset: () => void;
  focusPlot: (plot: number | null) => void;
  focusPoint: (x: number, z: number) => void;
}

export const wallRadiusFor = (plots: number) => (plots > 16 ? 20.4 : 15.6);
const GATE_ANGLE = Math.PI / 2;
/** Distância angular até o portão (0 = bem na frente dele). */
const gateGap = (a: number) => Math.abs(Math.atan2(Math.sin(a - GATE_ANGLE), Math.cos(a - GATE_ANGLE)));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const seeded = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

// A biblioteca não aguenta dois init() ao mesmo tempo: cada um cria o seu
// módulo e a memória de um acaba lida pelo outro (o StrictMode faz isso).
let navInit: Promise<void> | null = null;
const initNavOnce = () => (navInit ??= initNav());

// ---------- materiais compartilhados ----------
interface Mats {
  /** Material criado uma vez por chave e dividido por quem pedir de novo. */
  own: (key: string, make: () => THREE.MeshStandardMaterial) => THREE.MeshStandardMaterial;
  tex: TexSet;
  stone: THREE.MeshStandardMaterial;
  stoneDark: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  woodDark: THREE.MeshStandardMaterial;
  trunk: THREE.MeshStandardMaterial;
  leaf: THREE.MeshStandardMaterial;
  leaf2: THREE.MeshStandardMaterial;
  window: THREE.MeshStandardMaterial;
  windowCool: THREE.MeshStandardMaterial;
  windowPurple: THREE.MeshStandardMaterial;
  lamp: THREE.MeshStandardMaterial;
  flame: THREE.MeshStandardMaterial;
  cross: THREE.MeshStandardMaterial;
  beacon: THREE.MeshStandardMaterial;
  amber: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  dirt: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  white: THREE.MeshStandardMaterial;
  red: THREE.MeshStandardMaterial;
  /** Cone de luz falsa (volumétrica barata) quente/frio, um material só. */
  volWarm: THREE.ShaderMaterial;
  volCool: THREE.ShaderMaterial;
  foliage: THREE.MeshStandardMaterial;
  buildSign: THREE.MeshStandardMaterial;
}

const VOL_VERT = `
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalMatrix * normal;
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const VOL_FRAG = `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  // Feixe curto e translúcido: nasce suave na fonte (topo do cone, onde o
  // brilho da lamparina já cobre), some até a ponta e derrete nas bordas
  // da silhueta — nunca vira uma cunha sólida sobre os prédios.
  float t = clamp(vUv.y, 0.0, 1.0);
  float axial = pow(t, 2.3) * (1.0 - smoothstep(0.8, 1.0, t) * 0.55);
  float facing = abs(dot(normalize(vNormal), normalize(vView)));
  float edge = pow(smoothstep(0.0, 0.9, facing), 1.7);
  gl_FragColor = vec4(uColor, uOpacity * axial * edge);
}`;

function makeVolMaterial(color: string): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    vertexShader: VOL_VERT,
    fragmentShader: VOL_FRAG,
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: 0 } },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    // Só a face externa: a face de trás somava o dobro do brilho e
    // lavava a cena atrás do cone.
    side: THREE.FrontSide,
    fog: false,
  });
  m.userData.shared = true;
  return m;
}

function makeMats(): Mats {
  const tex = getTextures();
  const std = (opts: THREE.MeshStandardMaterialParameters) => {
    const m = new THREE.MeshStandardMaterial(opts);
    m.userData.shared = true;
    return m;
  };
  const owned = new Map<string, THREE.MeshStandardMaterial>();
  return {
    own: (key, make) => {
      let m = owned.get(key);
      if (!m) {
        m = make();
        m.userData.shared = true;
        owned.set(key, m);
      }
      return m;
    },
    tex,
    stone: std({ map: tiled(tex.stone, 1.6), ...pbrMaps(tex, "stone", 1.6), roughness: 1 }),
    stoneDark: std({ map: tiled(tex.stone, 1.2), ...pbrMaps(tex, "stone", 1.2), color: "#8b9096", roughness: 1 }),
    wood: std({ map: tex.wood, ...pbrMaps(tex, "wood", 1), roughness: 1 }),
    woodDark: std({ map: tex.wood, ...pbrMaps(tex, "wood", 1), color: "#9a7a5c", roughness: 1 }),
    trunk: std({ map: tex.wood, ...pbrMaps(tex, "wood", 1, 1, 0.8), color: "#7d6248", roughness: 1 }),
    leaf: std({ color: "#5f7a3a", roughness: 1, flatShading: true }),
    leaf2: std({ color: "#7f9446", roughness: 1, flatShading: true }),
    window: std({ color: "#2c3e50", roughness: 0.16, metalness: 0.35, emissive: "#ffb45e", emissiveIntensity: 0, envMapIntensity: 0.7 }),
    windowCool: std({ color: "#33465c", roughness: 0.16, metalness: 0.35, emissive: "#bfe0ff", emissiveIntensity: 0, envMapIntensity: 0.7 }),
    windowPurple: std({ color: "#4a3a66", roughness: 0.3, emissive: "#9a5fe8", emissiveIntensity: 0.55 }),
    lamp: std({ color: "#ffd98a", roughness: 0.4, emissive: "#ffc46b", emissiveIntensity: 0.25 }),
    flame: std({ color: "#ff9a3c", roughness: 0.6, emissive: "#ff7a1e", emissiveIntensity: 1.1 }),
    cross: std({ color: "#c23b3b", roughness: 0.55, emissive: "#a02020", emissiveIntensity: 0.35 }),
    beacon: std({ color: "#ff4a4a", roughness: 0.4, emissive: "#ff2a2a", emissiveIntensity: 0.4 }),
    amber: std({ color: "#f5b942", roughness: 0.55, emissive: "#c98a1e", emissiveIntensity: 0.45 }),
    metal: std({ map: tex.metal, ...pbrMaps(tex, "metal", 1), roughness: 1, metalness: 0.72, envMapIntensity: 0.85 }),
    glass: std({ color: "#9fc6dd", roughness: 0.08, metalness: 0.55, envMapIntensity: 1 }),
    dirt: std({ map: tiled(tex.dirt, 2), ...pbrMaps(tex, "dirt", 2), roughness: 1 }),
    concrete: std({ map: tiled(tex.concrete, 1.4), ...pbrMaps(tex, "concrete", 1.4), roughness: 1 }),
    white: std({ color: "#e8e4da", roughness: 0.85 }),
    red: std({ color: "#b03a3a", roughness: 0.8 }),
    foliage: withWind(std({ color: "#ffffff", roughness: 0.95, vertexColors: true, flatShading: true }), 0.012),
    buildSign: std({ map: buildSignTexture(), roughness: 0.55, emissive: "#f6c21c", emissiveIntensity: 0.12 }),
    volWarm: makeVolMaterial("#ffc98a"),
    volCool: makeVolMaterial("#c9b8ff"),
  };
}

// ---------- ajudantes de geometria ----------
interface PlaceOpts { rx?: number; ry?: number; rz?: number; cast?: boolean; receive?: boolean }
function put(parent: THREE.Group, mesh: THREE.Mesh, x: number, y: number, z: number, o: PlaceOpts = {}): THREE.Mesh {
  mesh.position.set(x, y, z);
  mesh.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
  mesh.castShadow = o.cast ?? true;
  mesh.receiveShadow = o.receive ?? true;
  parent.add(mesh);
  return mesh;
}
const box = (p: THREE.Group, m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, o?: PlaceOpts) =>
  put(p, new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m), x, y, z, o);
const cyl = (p: THREE.Group, m: THREE.Material, x: number, y: number, z: number, rTop: number, rBot: number, h: number, o?: PlaceOpts, seg = 14) =>
  put(p, new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), m), x, y, z, o);
const cone = (p: THREE.Group, m: THREE.Material, x: number, y: number, z: number, r: number, h: number, o?: PlaceOpts, seg = 14) =>
  put(p, new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), m), x, y, z, o);
// Esfera unitária simplificada uma vez (432 -> ~220 triângulos, erro
// visual desprezível neste tamanho) e reusada em toda esfera do cenário.
let simpleSphere: THREE.BufferGeometry | null = null;
void MeshoptSimplifier.ready.then(() => {
  try {
    const base = new THREE.SphereGeometry(1, 18, 13);
    const pos = base.getAttribute("position").array as Float32Array;
    const idx = base.index?.array;
    if (!idx) return;
    const [out] = MeshoptSimplifier.simplify(
      new Uint32Array(idx), new Float32Array(pos), 3,
      Math.floor(idx.length * 0.52 / 3) * 3, 0.02,
    );
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute("normal", base.getAttribute("normal").clone());
    geo.setAttribute("uv", base.getAttribute("uv").clone());
    geo.setIndex(new THREE.BufferAttribute(out, 1));
    simpleSphere = geo;
  } catch {
    simpleSphere = null; // sem simplificação, segue com a esfera comum
  }
}).catch(() => { simpleSphere = null; });

const sph = (p: THREE.Group, m: THREE.Material, x: number, y: number, z: number, r: number, o?: PlaceOpts) => {
  const geo = simpleSphere ? simpleSphere.clone().scale(r, r, r) : new THREE.SphereGeometry(r, 14, 10);
  return put(p, new THREE.Mesh(geo, m), x, y, z, o);
};

/**
 * Cone de luz falsa saindo de uma fonte (lampiões, tochas, orbe do
 * laboratório). Curto e estreito de propósito: o feixe fica colado na
 * fonte e some antes de chegar ao chão, em vez de desenhar um triângulo
 * grande sobre a rua e os prédios vizinhos.
 */
let volConeGeo: THREE.BufferGeometry | null = null;
function volConeMesh(mats: Mats, cool: boolean): THREE.Mesh {
  if (!volConeGeo) volConeGeo = new THREE.ConeGeometry(1, 1, 18, 1, true);
  const mesh = new THREE.Mesh(volConeGeo, cool ? mats.volCool : mats.volWarm);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 6;
  return mesh;
}
function lightCone(parent: THREE.Group, mats: Mats, x: number, y: number, z: number, r: number, h: number, cool = false): THREE.Mesh {
  const hh = Math.min(h, 2.3);
  const rr = Math.min(r, 0.82, hh * 0.38);
  const mesh = volConeMesh(mats, cool);
  mesh.position.set(x, y - hh / 2, z);
  mesh.scale.set(rr, hh, rr);
  parent.add(mesh);
  return mesh;
}
/**
 * Feixe dirigido curto (holofote da torre): ápice na fonte, ponta a
 * poucos metros, caindo em direção ao chão. Mesmo material suave dos
 * cones de lamparina — nada de cunha atravessando a cidade.
 */
function lightBeam(
  parent: THREE.Group, mats: Mats,
  from: THREE.Vector3, dir: THREE.Vector3, length: number, radius: number,
): THREE.Mesh {
  const d = dir.clone().normalize();
  const mesh = volConeMesh(mats, false);
  mesh.position.copy(from).addScaledVector(d, length / 2);
  mesh.scale.set(radius, length, radius);
  // O ápice do cone unitário fica em +Y: aponta +Y de volta pra fonte.
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().negate());
  parent.add(mesh);
  return mesh;
}

let prismGeo: THREE.BufferGeometry | null = null;
function prism(p: THREE.Group, m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, o?: PlaceOpts) {
  if (!prismGeo) {
    // Telhado unitário: cumeeira ao longo de Z, base y=-0.5, topo y=0.5.
    const A = [-0.5, -0.5, -0.5], B = [0.5, -0.5, -0.5], C = [0, 0.5, -0.5];
    const D = [-0.5, -0.5, 0.5], E = [0.5, -0.5, 0.5], F = [0, 0.5, 0.5];
    const quads: number[][] = [
      [...A, ...D, ...F, ...A, ...F, ...C],
      [...E, ...B, ...C, ...E, ...C, ...F],
      [...B, ...A, ...C],
      [...D, ...E, ...F],
      [...A, ...B, ...E, ...A, ...E, ...D],
    ];
    const pos: number[] = [];
    const uv: number[] = [];
    quads.forEach((q, qi) => {
      pos.push(...q);
      for (let i = 0; i < q.length / 3; i++) {
        const [x, y, z] = [(q[i * 3] ?? 0) + 0.5, (q[i * 3 + 1] ?? 0) + 0.5, (q[i * 3 + 2] ?? 0) + 0.5];
        // águas do telhado: fiadas ao longo da cumeeira; empena: de frente
        if (qi < 2) uv.push(z, y);
        else if (qi < 4) uv.push(x, y);
        else uv.push(x, z);
      }
    });
    prismGeo = new THREE.BufferGeometry();
    prismGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    prismGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    prismGeo.computeVertexNormals();
  }
  const mesh = new THREE.Mesh(prismGeo, m);
  mesh.scale.set(sx, sy, sz);
  return put(p, mesh, x, y, z, o);
}

function glowSprite(tex: TexSet, color: string, scale: number, opacity: number): THREE.Sprite {
  const mat = new THREE.SpriteMaterial({
    map: tex.glow, color, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const sp = new THREE.Sprite(mat);
  sp.scale.setScalar(scale);
  sp.userData.baseOpacity = opacity;
  return sp;
}

function disposeGroup(group: THREE.Group) {
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      if (o.geometry !== prismGeo && o.geometry !== volConeGeo) o.geometry.dispose();
      const m = o.material as THREE.Material;
      if (!m.userData.shared) m.dispose();
    } else if (o instanceof THREE.Sprite) {
      (o.material as THREE.Material).dispose();
    }
  });
}

// ---------- prédios ----------
interface BuildingFx { spinners: THREE.Object3D[]; flags: THREE.Object3D[]; glows: THREE.Sprite[]; cones: THREE.Mesh[] }

function buildBuilding(b: Building, mats: Mats, fx: BuildingFx): THREE.Group {
  const def = BUILDINGS[b.type];
  const tex = mats.tex;
  const lvl = 1 + Math.min(1.05, (b.level - 1) * 0.17);
  const dmg = b.hp < 55 ? Math.ceil(((55 - b.hp) / 55) * 4) / 4 : 0; // em degraus, para dividir material
  const darken = (hex: string) => new THREE.Color(hex).multiplyScalar(1 - dmg * 0.38);
  const wallKey: PbrKey = b.type === "hospital" || b.type === "casa" || b.type === "taverna" ? "plaster"
    : b.type === "oficina" || b.type === "gerador" || b.type === "laboratorio" ? "metal"
    : b.type === "muralha" ? "stone" : "wood";
  const wallTex = tex[wallKey];
  const body = mats.own(`parede:${b.type}:${dmg}`, () => new THREE.MeshStandardMaterial({
    map: tiled(wallTex, 1.5),
    ...pbrMaps(tex, wallKey, 1.5),
    color: darken(def.color).lerp(new THREE.Color("#ffffff"), wallKey === "plaster" ? 0.12 : 0.48),
    roughness: 1,
    metalness: wallKey === "metal" ? 0.35 : 0.02,
    envMapIntensity: wallKey === "metal" ? 0.6 : 0.25,
  }));
  const roof = mats.own(`telhado:${b.type}:${dmg}`, () => new THREE.MeshStandardMaterial({
    map: tiled(tex.roof, 2.2),
    ...pbrMaps(tex, "roof", 2.2),
    color: darken(def.roof).lerp(new THREE.Color("#ffffff"), 0.58),
    roughness: 1,
  }));
  const own = (key: string, opts: THREE.MeshStandardMaterialParameters) => mats.own(key, () => new THREE.MeshStandardMaterial(opts));
  const g = new THREE.Group();
  const pos = plotPosition(b.plot);
  g.position.set(pos.x, 0, pos.z);
  g.rotation.y = Math.atan2(-pos.x, -pos.z);

  box(g, mats.stoneDark, 0, 0.15, 0, 4.0, 0.3, 4.0); // fundação
  const windows = (front: number, baseY: number, rows: number, spread = 0.95) => {
    for (let r = 0; r < rows; r++) {
      for (const lx of [-spread, spread]) {
        // cada janela com sua luz: quente de lampião, fria de LED, ou apagada
        const roll = seeded(b.id * 13 + r * 7 + lx);
        const winMat = roll > 0.52 ? mats.window : roll > 0.3 ? mats.windowCool : mats.glass;
        box(g, mats.woodDark, lx, baseY + r * 1.05, front, 0.62, 0.74, 0.07);
        box(g, winMat, lx, baseY + r * 1.05, front + 0.03, 0.5, 0.62, 0.05, { cast: false });
        box(g, mats.woodDark, lx, baseY + r * 1.05, front + 0.055, 0.05, 0.62, 0.03, { cast: false });
        box(g, mats.woodDark, lx, baseY + r * 1.05 + 0.42, front + 0.02, 0.72, 0.09, 0.1);
      }
    }
  };
  const door = (front: number) => {
    box(g, mats.woodDark, 0, 0.82, front, 0.84, 1.64, 0.09);
    box(g, mats.wood, 0, 0.82, front + 0.035, 0.68, 1.48, 0.05);
    sph(g, mats.amber, 0.24, 0.85, front + 0.1, 0.05, { cast: false });
    box(g, mats.stone, 0, 0.07, front + 0.32, 1.1, 0.14, 0.55);
  };
  const chimney = (lx: number, topY: number, lz: number) => {
    box(g, mats.stone, lx, topY + 0.35, lz, 0.44, 1.05, 0.44);
    box(g, mats.stoneDark, lx, topY + 0.92, lz, 0.58, 0.15, 0.58);
  };
  const crates = () => {
    box(g, mats.wood, 1.78, 0.38, 1.5, 0.74, 0.74, 0.74, { ry: 0.3 });
    box(g, mats.woodDark, 1.72, 1.04, 1.45, 0.56, 0.56, 0.56, { ry: -0.2 });
    cyl(g, mats.woodDark, -1.82, 0.44, 1.45, 0.3, 0.34, 0.88);
    const band = put(g, new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.028, 8, 20), mats.metal), -1.82, 0.62, 1.45, { rx: Math.PI / 2 });
    band.castShadow = false;
  };
  const lampPost = (lx: number, ly: number, lz: number) => {
    sph(g, mats.lamp, lx, ly, lz, 0.13, { cast: false });
    const glow = glowSprite(tex, "#ffc46b", 1.15, 0);
    glow.position.set(lx, ly, lz);
    g.add(glow);
    fx.glows.push(glow);
    fx.cones.push(lightCone(g, mats, lx, ly, lz, Math.min(1.15, ly * 0.62), ly));
  };

  switch (b.type) {
    case "fazenda": {
      const h = 2.1 * lvl;
      box(g, body, 0, h / 2 + 0.2, -0.55, 3.2, h, 2.4);
      prism(g, roof, 0, h + 0.78, -0.55, 3.75, 1.2, 2.95);
      door(0.68);
      windows(0.68, 1.62, 1);
      for (let row = 0; row < 3; row++) {
        box(g, mats.dirt, 0, 0.12, 1.2 + row * 0.55, 3.65, 0.22, 0.42);
        for (let i = 0; i < 5; i++) {
          const x = -1.5 + i * 0.75, z = 1.2 + row * 0.55;
          cone(g, i % 2 ? mats.leaf : mats.leaf2, x, 0.48, z, 0.27, 0.72, { cast: false });
          if ((i + row) % 3 === 0) sph(g, own("abobora", { color: "#d97c2e", roughness: 0.7 }), x + 0.22, 0.3, z + 0.12, 0.15, { cast: false });
        }
      }
      for (let i = 0; i < 5; i++) box(g, mats.woodDark, -1.8 + i * 0.9, 0.42, 2.08, 0.09, 0.84, 0.09);
      box(g, mats.wood, 0, 0.58, 2.08, 3.8, 0.08, 0.06);
      box(g, mats.wood, 0, 0.3, 2.08, 3.8, 0.07, 0.05);
      break;
    }
    case "serraria": {
      const h = 2.3 * lvl;
      box(g, body, 0, h / 2 + 0.2, -0.4, 3.4, h, 2.6);
      prism(g, roof, 0, h + 0.75, -0.4, 3.95, 1.15, 3.15);
      door(0.93);
      windows(0.93, 1.72, 1);
      for (let i = 0; i < 3; i++) {
        cyl(g, mats.trunk, 1.55, 0.34, 0.78 + i * 0.62, 0.3, 0.3, 1.7, { rz: Math.PI / 2 }, 12);
      }
      cyl(g, mats.wood, 1.55, 0.9, 1.4, 0.28, 0.28, 1.6, { rz: Math.PI / 2 }, 12);
      box(g, mats.woodDark, -1.62, 0.42, 1.32, 0.95, 0.84, 0.55);
      const saw = cyl(g, mats.metal, -1.62, 0.95, 1.32, 0.58, 0.58, 0.06, { rx: Math.PI / 2 }, 24);
      fx.spinners.push(saw);
      break;
    }
    case "oficina": {
      const h = 2.6 * lvl;
      box(g, body, 0, h / 2 + 0.2, 0, 3.5, h, 3.0);
      box(g, roof, 0, h + 0.45, 0, 3.95, 0.52, 3.45, { rz: 0.05 });
      door(1.53);
      windows(1.53, 1.95, Math.min(3, 1 + Math.floor(b.level / 3)));
      chimney(1.2, h + 0.62, -0.8);
      box(g, mats.stoneDark, -1.68, 0.58, 1.22, 0.88, 1.16, 0.88);
      const forge = sph(g, mats.flame, -1.68, 1.0, 1.58, 0.27, { cast: false });
      forge.scale.set(1, 0.8, 0.6);
      const glow = glowSprite(tex, "#ff8a3c", 1.5, 0.35);
      glow.position.set(-1.68, 1.05, 1.7);
      g.add(glow);
      fx.glows.push(glow);
      crates();
      break;
    }
    case "gerador": {
      box(g, body, 0, 0.88, -0.95, 2.6, 1.36, 1.6);
      box(g, roof, 0, 1.66, -0.95, 2.85, 0.2, 1.85);
      door(-0.12);
      const panel = own("painel-solar", {
        map: tiled(tex.metal, 2), ...pbrMaps(tex, "metal", 2, 2, 0.4),
        color: "#2a5f9e", roughness: 0.55, metalness: 0.65,
        emissive: "#123a66", emissiveIntensity: 0.35, envMapIntensity: 0.9,
      });
      for (const lx of [-1.08, 1.08]) {
        box(g, panel, lx, 1.28, 1.18, 1.9, 0.09, 1.55, { rx: -0.62 });
        box(g, mats.metal, lx, 1.31, 1.18, 1.96, 0.05, 0.12, { rx: -0.62, cast: false });
        box(g, mats.stoneDark, lx - 0.72, 0.55, 1.58, 0.1, 1.1, 0.1);
        box(g, mats.stoneDark, lx + 0.72, 0.55, 1.58, 0.1, 1.1, 0.1);
      }
      if (b.level >= 3) box(g, panel, 0, 2.2, 0.35, 3.5, 0.09, 1.45, { rx: -0.62 });
      box(g, own("bateria", { color: "#2e7d4f", roughness: 0.6, metalness: 0.3 }), 1.72, 0.52, -0.6, 0.72, 1.04, 0.92);
      sph(g, mats.lamp, 1.72, 0.9, -0.1, 0.08, { cast: false });
      break;
    }
    case "casa": {
      const h = 2.35 * lvl;
      box(g, body, 0, h / 2 + 0.2, 0, 3.1, h, 2.9);
      prism(g, roof, 0, h + 0.86, 0, 3.75, 1.36, 3.55);
      door(1.48);
      windows(1.48, 1.6, Math.min(3, 1 + Math.floor(b.level / 2)));
      chimney(1.05, h + 1.1, -0.5);
      box(g, roof, 0, 1.86, 1.82, 1.8, 0.1, 0.85, { rx: 0.16 });
      box(g, mats.woodDark, -0.8, 0.92, 2.12, 0.1, 1.84, 0.1);
      box(g, mats.woodDark, 0.8, 0.92, 2.12, 0.1, 1.84, 0.1);
      lampPost(0.64, 1.58, 1.95);
      box(g, mats.wood, -1.55, 0.32, 1.75, 0.8, 0.12, 0.42);
      break;
    }
    case "mercado": {
      const h = 2.2 * lvl;
      box(g, body, 0, h / 2 + 0.2, -1.28, 3.6, h, 1.3);
      prism(g, roof, 0, h + 0.68, -1.28, 4.05, 1.05, 1.85);
      for (const lx of [-1.18, 1.18]) {
        box(g, mats.wood, lx, 0.58, 0.52, 1.95, 1.16, 1.35);
        box(g, mats.woodDark, lx, 1.2, 0.52, 2.05, 0.09, 1.45);
        for (let i = 0; i < 4; i++) {
          box(g, i % 2 ? mats.white : roof, lx - 0.88 + i * 0.59, 2.14, 0.58, 0.6, 0.08, 2.0, { rx: 0.3 });
        }
        for (const px of [-0.88, 0.88]) box(g, mats.woodDark, lx + px, 1.08, 1.32, 0.09, 2.16, 0.09);
        for (let i = 0; i < 4; i++) {
          const tone = Math.floor(seeded(b.id + i * 3 + lx) * 6);
          sph(g, own(`fruta:${tone}`, { color: new THREE.Color().setHSL(tone / 6, 0.68, 0.5), roughness: 0.65 }), lx - 0.62 + i * 0.42, 1.36, 0.82, 0.17, { cast: false });
        }
        cyl(g, mats.woodDark, lx + 0.55, 1.34, 0.25, 0.2, 0.16, 0.24, { cast: false }, 10);
      }
      cyl(g, mats.woodDark, 0, 2.7, 1.68, 0.045, 0.055, 5.4, {}, 8);
      const flag = box(g, mats.amber, 0.56, 5.05, 1.68, 1.08, 0.62, 0.05);
      fx.flags.push(flag);
      lampPost(-1.85, 1.9, 1.5);
      lampPost(1.85, 1.9, 1.5);
      crates();
      break;
    }
    case "muralha": {
      const h = 3.4 * lvl;
      const wallBody = mats.own(`bloco:${dmg}`, () => new THREE.MeshStandardMaterial({ map: tiled(tex.stone, 2.4), ...pbrMaps(tex, "stone", 2.4), color: darken(def.color), roughness: 1 }));
      box(g, wallBody, 0, h / 2, 0, 3.7, h, 1.5);
      box(g, roof, 0, h + 0.1, 0, 3.95, 0.24, 1.85);
      for (let i = 0; i < 5; i++) box(g, wallBody, -1.55 + i * 0.78, h + 0.48, 0.45, 0.5, 0.56, 0.44);
      for (const lx of [-1.88, 1.88]) {
        cyl(g, wallBody, lx, h / 2 + 0.3, 0, 0.58, 0.66, h + 0.6, {}, 16);
        cone(g, roof, lx, h + 1.25, 0, 0.82, 1.15, {}, 16);
      }
      lampPost(0, h - 0.55, 0.88);
      break;
    }
    case "torre": {
      const h = 5.4 * lvl;
      for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        box(g, mats.woodDark, lx * 0.95, h / 2, lz * 0.95, 0.3, h, 0.3, { rz: lx * 0.09, rx: -lz * 0.09 });
      }
      box(g, mats.wood, 0, h * 0.42, 0, 2.35, 0.17, 0.17, { rz: 0.52 });
      box(g, mats.wood, 0, h * 0.42, 0, 0.17, 0.17, 2.35, { rx: 0.52 });
      box(g, mats.wood, 0, h * 0.72, 0, 2.15, 0.15, 0.15, { rz: -0.45 });
      box(g, mats.wood, 0, h + 0.14, 0, 2.95, 0.26, 2.95);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        box(g, body, Math.cos(a) * 1.4, h + 0.62, Math.sin(a) * 1.4, i % 2 ? 0.1 : 2.85, 0.78, i % 2 ? 2.85 : 0.1);
      }
      box(g, body, 0, h + 1.0, -0.38, 1.95, 1.55, 1.75);
      windows(0.52, h + 1.05, 1, 0.55);
      cone(g, roof, 0, h + 2.3, -0.38, 1.72, 1.55, {}, 4).rotation.y = Math.PI / 4;
      cyl(g, mats.metal, 0, h + 0.8, 1.5, 0.3, 0.36, 0.52, { rx: Math.PI / 2.5 }, 14);
      sph(g, mats.lamp, 0, h + 0.68, 1.74, 0.21, { cast: false });
      const glow = glowSprite(tex, "#ffe9b0", 2.2, 0);
      glow.position.set(0, h + 0.68, 1.85);
      g.add(glow);
      fx.glows.push(glow);
      // Holofote: feixe curto e suave saindo da lâmpada, caindo pra
      // frente da torre e sumindo em poucos metros (o cone antigo tinha
      // 11 de comprimento, sem fade, e virava uma cunha clara sobre a
      // cidade inteira).
      fx.cones.push(lightBeam(
        g, mats,
        new THREE.Vector3(0, h + 0.68, 1.85),
        new THREE.Vector3(0, -0.72, 1),
        4.0, 1.0,
      ));
      break;
    }
    case "hospital": {
      const h = 3.0 * lvl;
      box(g, body, 0, h / 2 + 0.2, 0, 3.6, h, 3.1);
      box(g, roof, 0, h + 0.42, 0, 4.0, 0.46, 3.5);
      door(1.58);
      windows(1.58, 1.85, Math.min(3, 1 + Math.floor(b.level / 2)));
      box(g, mats.cross, 0, h - 0.38, 1.62, 0.36, 1.1, 0.1, { cast: false });
      box(g, mats.cross, 0, h - 0.38, 1.62, 1.1, 0.36, 0.1, { cast: false });
      const crossGlow = glowSprite(tex, "#ff6a5e", 2.0, 0.12);
      crossGlow.position.set(0, h - 0.38, 1.85);
      g.add(crossGlow);
      fx.glows.push(crossGlow);
      cyl(g, mats.metal, 1.32, h + 1.15, -0.9, 0.035, 0.045, 1.65, {}, 8);
      sph(g, mats.beacon, 1.32, h + 2.02, -0.9, 0.1, { cast: false });
      lampPost(-1.35, 2.0, 1.75);
      break;
    }
    case "laboratorio": {
      const h = 2.7 * lvl;
      cyl(g, body, 0, h / 2 + 0.2, 0, 1.78, 1.86, h, {}, 22);
      const dome = sph(g, own("cupula", {
        color: "#8a76c9", roughness: 0.22, metalness: 0.4, transparent: true, opacity: 0.82,
        emissive: "#4a2f8a", emissiveIntensity: 0.35,
      }), 0, h + 0.28, 0, 1.88);
      dome.scale.y = 0.58;
      door(1.84);
      const winMat = mats.windowPurple;
      for (let i = 0; i < 5; i++) {
        const a = -0.9 + i * 0.45;
        box(g, winMat, Math.sin(a) * 1.84, 1.78, Math.cos(a) * 1.84, 0.46, 0.62, 0.07, { ry: a, cast: false });
      }
      cyl(g, mats.metal, 1.55, h + 1.2, -1.15, 0.045, 0.055, 1.75, {}, 8);
      cone(g, mats.metal, 1.55, h + 2.15, -1.15, 0.66, 0.4, { rx: 2.45 }, 18);
      sph(g, winMat, 0, h + 1.52, 0, 0.17, { cast: false });
      const glow = glowSprite(tex, "#c792ff", 1.6, 0.3);
      glow.position.set(0, h + 1.52, 0);
      g.add(glow);
      fx.glows.push(glow);
      fx.cones.push(lightCone(g, mats, 0, h + 1.52, 0, 1.5, h + 1.52, true));
      break;
    }
    case "quartel": {
      const h = 2.5 * lvl;
      box(g, body, 0, h / 2 + 0.2, -0.3, 3.8, h, 2.5);
      prism(g, roof, 0, h + 0.76, -0.3, 4.25, 1.16, 3.05);
      door(0.98);
      windows(0.98, 1.8, 1);
      const sand = own("saco-claro", { color: "#9a8a68", roughness: 1 });
      const sand2 = own("saco-escuro", { color: "#8a7a5c", roughness: 1 });
      for (let i = 0; i < 5; i++) {
        const s1 = sph(g, sand, -1.5 + i * 0.75, 0.3, 1.68, 0.38);
        s1.scale.set(1, 0.72, 0.78);
        if (i < 4) {
          const s2 = sph(g, sand2, -1.12 + i * 0.75, 0.72, 1.68, 0.35);
          s2.scale.set(1, 0.7, 0.76);
        }
      }
      cyl(g, mats.woodDark, 1.78, 2.45, 1.22, 0.04, 0.05, 4.9, {}, 8);
      const flag = box(g, own("bandeira", { color: "#3f6b4f", roughness: 0.85 }), 1.34, 4.55, 1.22, 0.95, 0.58, 0.05);
      fx.flags.push(flag);
      crates();
      break;
    }
    case "taverna": {
      const h = 2.7 * lvl;
      box(g, body, 0, h / 2 + 0.2, 0, 3.4, h, 3.0);
      prism(g, roof, 0, h + 0.9, 0, 4.05, 1.42, 3.65);
      door(1.53);
      windows(1.53, 1.65, Math.min(3, 1 + Math.floor(b.level / 2)));
      chimney(-1.18, h + 1.15, -0.6);
      box(g, mats.woodDark, 1.48, 2.42, 1.85, 0.08, 0.08, 0.85);
      const sign = box(g, mats.amber, 1.48, 2.0, 2.18, 0.74, 0.64, 0.07);
      fx.flags.push(sign);
      const signGlow = glowSprite(tex, "#f5b942", 1.7, 0.1);
      signGlow.position.set(1.48, 2.0, 2.3);
      g.add(signGlow);
      fx.glows.push(signGlow);
      cyl(g, mats.woodDark, -1.72, 0.47, 1.52, 0.32, 0.36, 0.94, {}, 14);
      cyl(g, mats.wood, -1.05, 0.47, 1.74, 0.32, 0.36, 0.94, {}, 14);
      lampPost(0, 2.12, 2.0);
      break;
    }
  }
  // ---- aparência por nível: o prédio muda de cara a cada faixa ----
  const districtMat = own(`faixa:${DISTRICT_OF[b.type]}`, {
    color: DISTRICT_COLOR[DISTRICT_OF[b.type]], roughness: 0.7,
    emissive: DISTRICT_COLOR[DISTRICT_OF[b.type]], emissiveIntensity: 0.18,
  });
  if (b.level >= 2) {
    // faixa do distrito + lampiões nos cantos da frente
    box(g, districtMat, 0, 0.42, 2.02, 3.9, 0.16, 0.08, { cast: false });
    lampPost(-1.9, 1.75, 1.95);
    lampPost(1.9, 1.75, 1.95);
    box(g, mats.woodDark, -1.9, 0.85, 1.95, 0.09, 1.7, 0.09);
    box(g, mats.woodDark, 1.9, 0.85, 1.95, 0.09, 1.7, 0.09);
  }
  if (b.level >= 3) {
    // estandartes do distrito
    for (const sx of [-1, 1]) {
      cyl(g, mats.woodDark, sx * 1.72, 2.5, 1.72, 0.04, 0.05, 3.4, {}, 8);
      const banner = box(g, districtMat, sx * 1.72, 3.55, 1.72, 0.62, 1.05, 0.05);
      fx.flags.push(banner);
    }
    if (b.type === "casa") {
      // sobrado: varanda no segundo andar
      box(g, mats.wood, 0, 2.62, 1.95, 2.7, 0.12, 0.95);
      for (let i = 0; i < 6; i++) box(g, mats.woodDark, -1.25 + i * 0.5, 3.02, 2.38, 0.07, 0.68, 0.07);
      box(g, mats.wood, 0, 3.38, 2.38, 2.7, 0.08, 0.08);
    }
    if (b.type === "mercado") {
      // feira coberta sobre as barracas
      prism(g, roof, 0, 3.15, 0.55, 4.5, 1.0, 2.9);
      for (const [px, pz] of [[-2.05, 1.75], [2.05, 1.75], [-2.05, -0.6], [2.05, -0.6]] as const) {
        box(g, mats.woodDark, px, 1.35, pz, 0.12, 2.7, 0.12);
      }
    }
    if (b.type === "muralha") {
      // tochas no topo do trecho
      for (const sx of [-1.2, 0, 1.2]) {
        sph(g, mats.flame, sx, 3.4 * lvl + 0.85, 0.55, 0.15, { cast: false });
        const glow = glowSprite(tex, "#ff9a3c", 1.5, 0);
        glow.position.set(sx, 3.4 * lvl + 0.85, 0.55);
        g.add(glow);
        fx.glows.push(glow);
      }
    }
    if (b.type === "hospital") {
      // ala lateral da enfermaria
      box(g, body, -2.05, 1.05, 0.4, 1.15, 2.1, 2.2);
      box(g, roof, -2.05, 2.28, 0.4, 1.4, 0.22, 2.45);
      box(g, mats.cross, -2.05, 1.55, 1.53, 0.2, 0.62, 0.07, { cast: false });
      box(g, mats.cross, -2.05, 1.55, 1.53, 0.62, 0.2, 0.07, { cast: false });
    }
  }
  if (b.level >= 4) {
    if (b.type === "fazenda") {
      // estufa de vidro
      const glassHouse = box(g, own("estufa", {
        color: "#bfe3d8", roughness: 0.12, metalness: 0.3, transparent: true, opacity: 0.55,
        emissive: "#3a6b58", emissiveIntensity: 0.3,
      }), -1.55, 0.95, -0.9, 1.5, 1.7, 1.9, { cast: false });
      glassHouse.castShadow = false;
      prism(g, mats.metal, -1.55, 2.05, -0.9, 1.7, 0.55, 2.1);
    }
    if (b.type === "oficina") {
      chimney(-1.25, 2.6 * lvl + 0.5, -0.9);
      // guindaste de sucata
      box(g, mats.metal, 1.85, 2.2, -1.2, 0.16, 4.4, 0.16);
      box(g, mats.metal, 1.1, 4.35, -1.2, 1.7, 0.14, 0.14);
      cyl(g, mats.metal, 0.45, 3.7, -1.2, 0.025, 0.025, 1.2, {}, 6);
      box(g, mats.woodDark, 0.45, 3.0, -1.2, 0.55, 0.45, 0.55);
    }
    if (b.type === "torre") {
      // segundo mirante + besta gigante
      box(g, mats.wood, 0, 5.4 * lvl + 1.95, 0.9, 2.2, 0.18, 1.5);
      box(g, mats.woodDark, 0, 5.4 * lvl + 2.35, 1.35, 0.18, 0.5, 1.15);
      box(g, mats.wood, 0, 5.4 * lvl + 2.45, 1.75, 1.7, 0.12, 0.16, { ry: 0.0 });
    }
    if (b.type === "laboratorio") {
      const dome2 = sph(g, own("cupula", {
        color: "#8a76c9", roughness: 0.22, metalness: 0.4, transparent: true, opacity: 0.8,
        emissive: "#4a2f8a", emissiveIntensity: 0.4,
      }), 1.85, 1.35, 0.9, 0.95);
      dome2.scale.y = 0.62;
      cyl(g, body, 1.85, 0.65, 0.9, 0.92, 0.98, 1.3, {}, 18);
    }
    if (b.type === "taverna") {
      // terraço com mesas
      box(g, mats.wood, 1.95, 0.5, 1.2, 1.3, 0.12, 2.2);
      cyl(g, mats.woodDark, 1.95, 0.85, 0.7, 0.42, 0.42, 0.09, {}, 12);
      cyl(g, mats.woodDark, 1.95, 0.85, 1.7, 0.42, 0.42, 0.09, {}, 12);
    }
    if (b.type === "quartel") {
      // posto de vigia lateral
      for (const [lx, lz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]] as const) {
        box(g, mats.woodDark, -1.95 + lx, 1.7, 1.35 + lz, 0.14, 3.4, 0.14);
      }
      box(g, mats.wood, -1.95, 3.5, 1.35, 1.55, 0.16, 1.55);
      cone(g, roof, -1.95, 4.25, 1.35, 1.25, 1.0, {}, 4).rotation.y = Math.PI / 4;
    }
  }
  if (b.level >= 8) {
    // acabamento dourado de prédio lendário
    box(g, mats.amber, 0, 0.24, 0, 4.14, 0.14, 4.14, { cast: false });
    sph(g, mats.amber, 0, 4.7 * lvl + 1.35, 0, 0.2, { cast: false });
    const glow = glowSprite(tex, "#f5b942", 2.4, 0.3);
    glow.position.set(0, 4.7 * lvl + 1.35, 0);
    g.add(glow);
    fx.glows.push(glow);
  }
  if (dmg > 0.15) {
    // escombros e tábua torta quando o prédio está machucado
    box(g, mats.woodDark, 1.5, 0.5, 1.9, 0.16, 1.5, 0.3, { rz: 0.5, rx: 0.2 });
    const rock = put(g, new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 0), mats.stoneDark), -1.6, 0.26, 1.9);
    rock.scale.y = 0.7;
  }
  if (b.level >= 5) {
    cyl(g, mats.woodDark, 0, 4.7 * lvl, 0, 0.035, 0.045, 2.3, {}, 8);
    const flag = box(g, mats.amber, 0.44, 5.5 * lvl, 0, 0.84, 0.46, 0.05);
    fx.flags.push(flag);
  }
  const keep = new Set<THREE.Object3D>([...fx.spinners, ...fx.flags, ...fx.cones]);
  mergeStaticChildren(g, keep);
  return g;
}

// ---------- ambiente ----------
interface EnvRefs {
  group: THREE.Group;
  clouds: THREE.Sprite[];
  torchGlows: THREE.Sprite[];
  wellWater: THREE.Mesh;
  plazaGlow: THREE.Sprite;
  cones: THREE.Mesh[];
  mist: THREE.Sprite[];
  puddles: THREE.InstancedMesh;
  puddleMat: THREE.MeshStandardMaterial;
  streaks: THREE.InstancedMesh;
  streakMat: THREE.MeshBasicMaterial;
  roadMat: THREE.MeshStandardMaterial;
  plazaMat: THREE.MeshStandardMaterial;
  pathMat: THREE.MeshStandardMaterial;
  innerMat: THREE.MeshStandardMaterial;
  groundMat: THREE.MeshStandardMaterial;
  ruinMats: THREE.MeshStandardMaterial[];
  tufts: THREE.InstancedMesh;
  tuftCount: number;
  flowers: THREE.InstancedMesh;
}

function buildEnvironment(mats: Mats): EnvRefs {
  const tex = mats.tex;
  const rnd = rngFrom(20261227);
  const g = new THREE.Group();
  const clouds: THREE.Sprite[] = [];
  const torchGlows: THREE.Sprite[] = [];
  const cones: THREE.Mesh[] = [];
  const mist: THREE.Sprite[] = [];
  // ruído procedural: manchas naturais de vegetação/entulho, sem grade
  const noise = new FastNoiseLite(20261227);
  noise.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2);
  noise.SetFractalType(FastNoiseLite.FractalType.FBm);
  noise.SetFractalOctaves(3);
  noise.SetFrequency(0.045);
  const density = (x: number, z: number) => noise.GetNoise(x, z) * 0.5 + 0.5;
  const dummy = new THREE.Object3D();

  // chão em camadas: campo, terra da cidade, praça de pedra
  const groundMat = new THREE.MeshStandardMaterial({
    map: tiled(tex.grass, 46), ...pbrMaps(tex, "grass", 46, 46, 0.5), roughness: 1, vertexColors: true,
  });
  const groundGeo = new THREE.RingGeometry(0.01, 190, 120, 90);
  {
    // manchas largas de capim seco e mato escuro quebram a repetição da textura
    const gp = groundGeo.getAttribute("position");
    const gc = new Float32Array(gp.count * 3);
    const lush = new THREE.Color("#ded4a4"), dry = new THREE.Color("#ffdf9c"), dark = new THREE.Color("#a9a67c");
    const c = new THREE.Color();
    for (let i = 0; i < gp.count; i++) {
      const d = density(gp.getX(i) * 0.7, gp.getY(i) * 0.7);
      const d2 = density(gp.getX(i) * 0.22 + 90, gp.getY(i) * 0.22);
      c.copy(lush).lerp(dry, clamp((d2 - 0.4) * 3, 0, 1)).lerp(dark, clamp((d - 0.55) * 2.6, 0, 1));
      c.toArray(gc, i * 3);
    }
    groundGeo.setAttribute("color", new THREE.BufferAttribute(gc, 3));
  }
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.08;
  ground.receiveShadow = true;
  g.add(ground);
  const innerMat = new THREE.MeshStandardMaterial({
    map: tiled(tex.dirt, 15), ...pbrMaps(tex, "dirt", 15, 15, 0.6), roughness: 1,
    alphaMap: raggedDiscMask(rnd), transparent: true, depthWrite: false,
  });
  const inner = new THREE.Mesh(new THREE.CircleGeometry(31, 44), innerMat);
  inner.rotation.x = -Math.PI / 2;
  inner.position.y = -0.03;
  inner.receiveShadow = true;
  g.add(inner);
  const plazaMat = new THREE.MeshStandardMaterial({
    map: tiled(tex.stone, 4), ...pbrMaps(tex, "stone", 4), color: "#c9bda6", roughness: 1,
  });
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(4.6, 36), plazaMat);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.015;
  plaza.receiveShadow = true;
  g.add(plaza);
  // caminhos radiais de terra batida
  const pathMat = new THREE.MeshStandardMaterial({ map: tiled(tex.dirt, 1, 7), ...pbrMaps(tex, "dirt", 1, 7, 0.6), color: "#d8c4a4", roughness: 1 });
  for (let i = 0; i < 6; i++) {
    const a = 0.35 + (i / 6) * Math.PI * 2;
    const path = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 9.6), pathMat);
    path.rotation.x = -Math.PI / 2;
    path.rotation.z = -a + Math.PI / 2;
    path.position.set(Math.cos(a) * 9.2, 0.005, Math.sin(a) * 9.2);
    path.receiveShadow = true;
    g.add(path);
  }
  // estrada de asfalto rachado saindo do portão
  const roadMat = new THREE.MeshStandardMaterial({
    map: tiled(tex.asphalt, 1, 9), ...pbrMaps(tex, "asphalt", 1, 9, 0.35),
    roughness: 1, envMapIntensity: 0.55,
  });
  const road = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 46), roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0.0, 40);
  road.receiveShadow = true;
  g.add(road);
  const dashMat = new THREE.MeshStandardMaterial({ color: "#d9b83a", roughness: 0.9 });
  for (let i = 0; i < 9; i++) {
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 1.9), dashMat);
    dash.rotation.x = -Math.PI / 2;
    dash.rotation.z = (rnd() - 0.5) * 0.14;
    dash.position.set((rnd() - 0.5) * 0.5, 0.012, 23 + i * 4.6);
    dash.receiveShadow = true;
    g.add(dash);
  }

  // manchas do terreno: capim seco, terra e mato seguindo o ruído
  {
    const patchMat = new THREE.MeshBasicMaterial({
      map: tex.smoke, transparent: true, opacity: 0.34, depthWrite: false,
    });
    const patches = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), patchMat, 90);
    const cDry = new THREE.Color("#8a7a4a"), cDark = new THREE.Color("#3d4c2c"), cDirt = new THREE.Color("#6d563d");
    let placed = 0;
    for (let tries = 0; tries < 600 && placed < 90; tries++) {
      const a = rnd() * Math.PI * 2;
      const r = 24 + Math.pow(rnd(), 0.8) * 66;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const d = density(x, z);
      if (rnd() > 0.25 + d * 0.85) continue;
      dummy.position.set(x, 0.01 + placed * 0.0004, z);
      dummy.rotation.set(-Math.PI / 2, 0, rnd() * Math.PI);
      const sc = 5 + rnd() * 11;
      dummy.scale.set(sc, sc * (0.55 + rnd() * 0.5), 1);
      dummy.updateMatrix();
      patches.setMatrixAt(placed, dummy.matrix);
      patches.setColorAt(placed, d > 0.62 ? cDark : d > 0.42 ? cDry : cDirt);
      placed++;
    }
    patches.count = placed;
    patches.renderOrder = 1;
    patches.frustumCulled = false;
    g.add(patches);
  }

  // poças: reflexo barato de chão molhado (sem renderizar a cena 2x).
  // Uma malha instanciada só; brilho/opacidade seguem chuva e noite.
  const puddleMat = new THREE.MeshStandardMaterial({
    color: "#1a2836", roughness: 0.05, metalness: 0.1,
    transparent: true, opacity: 0.1, envMapIntensity: 0.4,
    emissive: "#0e1a28", emissiveIntensity: 0.35, depthWrite: false,
  });
  const puddleSpots: [number, number, number, number][] = [];
  for (let i = 0; i < 9; i++) { // praça, em volta do poço
    const a = rnd() * Math.PI * 2, r = 2.1 + rnd() * 2.1;
    puddleSpots.push([Math.cos(a) * r, Math.sin(a) * r, 0.55 + rnd() * 0.95, rnd() * Math.PI]);
  }
  for (let i = 0; i < 6; i++) { // caminhos radiais
    const a = 0.35 + Math.floor(rnd() * 6) / 6 * Math.PI * 2;
    const r = 6.5 + rnd() * 9;
    puddleSpots.push([Math.cos(a) * r, Math.sin(a) * r, 0.5 + rnd() * 0.8, rnd() * Math.PI]);
  }
  for (let i = 0; i < 13; i++) { // estrada de asfalto
    puddleSpots.push([(rnd() - 0.5) * 3.6, 19 + rnd() * 40, 0.7 + rnd() * 1.5, rnd() * Math.PI]);
  }
  const puddles = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 22), puddleMat, puddleSpots.length);
  puddleSpots.forEach(([x, z, sc, rot], i) => {
    dummy.position.set(x, 0.028 + i * 0.0006, z);
    dummy.rotation.set(-Math.PI / 2, 0, rot);
    dummy.scale.set(sc, sc * (0.55 + (i % 4) * 0.13), 1);
    dummy.updateMatrix();
    puddles.setMatrixAt(i, dummy.matrix);
  });
  puddles.renderOrder = 2;
  puddles.frustumCulled = false;
  puddles.receiveShadow = true;
  g.add(puddles);

  // faixas de reflexo sob os lampiões da praça e do portão
  const streakMat = new THREE.MeshBasicMaterial({
    map: tex.glow, color: "#ffb45e", transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const streakSpots: [number, number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.6;
    streakSpots.push([Math.cos(a) * 5.6, Math.sin(a) * 5.6, -a]);
  }
  streakSpots.push([-1.95, 17.6, 0], [1.95, 17.6, 0], [0, 2.9, 0.4]);
  const streaks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), streakMat, streakSpots.length);
  streakSpots.forEach(([x, z, rot], i) => {
    dummy.position.set(x, 0.04 + i * 0.0006, z);
    dummy.rotation.set(-Math.PI / 2, 0, rot);
    dummy.scale.set(0.62, 3.1, 1);
    dummy.updateMatrix();
    streaks.setMatrixAt(i, dummy.matrix);
  });
  streaks.renderOrder = 3;
  streaks.frustumCulled = false;
  g.add(streaks);

  // poço central + lampiões da praça
  const well = new THREE.Group();
  cyl(well, mats.stone, 0, 0.55, 0, 1.28, 1.38, 1.1, {}, 20);
  const wellWater = new THREE.Mesh(
    new THREE.CircleGeometry(1.08, 24),
    new THREE.MeshStandardMaterial({ color: "#2e6b8a", roughness: 0.12, metalness: 0.55, emissive: "#14384c", emissiveIntensity: 0.4 }),
  );
  wellWater.rotation.x = -Math.PI / 2;
  wellWater.position.y = 1.02;
  box(well, mats.woodDark, -1.08, 1.72, 0, 0.17, 2.35, 0.17);
  box(well, mats.woodDark, 1.08, 1.72, 0, 0.17, 2.35, 0.17);
  prism(well, new THREE.MeshStandardMaterial({ map: tiled(tex.roof, 1.6), ...pbrMaps(tex, "roof", 1.6), color: "#a86a52", roughness: 1 }), 0, 3.18, 0, 3.05, 0.98, 2.25);
  sph(well, mats.lamp, 0, 2.48, 0, 0.16, { cast: false });
  const plazaGlow = glowSprite(tex, "#ffc46b", 3.4, 0);
  plazaGlow.position.set(0, 2.48, 0);
  well.add(plazaGlow);
  mergeStaticChildren(well);
  well.add(wellWater);
  cones.push(lightCone(well, mats, 0, 2.48, 0, 1.7, 2.48));
  g.add(well);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.6;
    const lx = Math.cos(a) * 5.1, lz = Math.sin(a) * 5.1;
    const post = new THREE.Group();
    post.position.set(lx, 0, lz);
    cyl(post, mats.woodDark, 0, 1.38, 0, 0.055, 0.07, 2.76, {}, 8);
    sph(post, mats.lamp, 0, 2.9, 0, 0.17, { cast: false });
    cone(post, mats.woodDark, 0, 3.16, 0, 0.3, 0.3, {}, 10);
    const glow = glowSprite(tex, "#ffc46b", 1.7, 0);
    glow.position.set(0, 2.9, 0);
    post.add(glow);
    torchGlows.push(glow);
    mergeStaticChildren(post);
    cones.push(lightCone(post, mats, 0, 2.9, 0, 1.55, 2.9));
    g.add(post);
    const bench = new THREE.Group();
    bench.position.set(Math.cos(a) * 3.7, 0, Math.sin(a) * 3.7);
    bench.rotation.y = -a + Math.PI / 2;
    box(bench, mats.wood, 0, 0.46, 0, 1.55, 0.1, 0.48);
    box(bench, mats.wood, 0, 0.82, -0.26, 1.55, 0.42, 0.08, { rx: -0.16 });
    box(bench, mats.woodDark, -0.62, 0.22, 0, 0.1, 0.44, 0.42);
    box(bench, mats.woodDark, 0.62, 0.22, 0, 0.1, 0.44, 0.42);
    mergeStaticChildren(bench);
    g.add(bench);
  }

  // montanhas com neve
  const mountainMat = new THREE.MeshStandardMaterial({ color: "#5d6b7a", roughness: 1, flatShading: true });
  const snowMat = new THREE.MeshStandardMaterial({ color: "#e4ecf4", roughness: 0.85, flatShading: true });
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + rnd() * 0.35;
    const r = 122 + rnd() * 38;
    const h = 19 + rnd() * 21;
    const rad = 27 + rnd() * 23;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const m = cone(g, mountainMat, x, h / 2 - 1.5, z, rad, h, { cast: false, receive: false }, 7);
    m.rotation.y = rnd() * Math.PI;
    cone(g, snowMat, x, h - h * 0.17 - 1.5, z, rad * 0.34, h * 0.36, { cast: false, receive: false }, 7).rotation.y = m.rotation.y;
  }
  // ruínas da cidade antiga: prédios com o topo desmoronado, em três anéis
  const facade = facadeTextures(rnd);
  const ruinMats = ["#b9b2a4", "#9fa3a1", "#c0a88c"].map((color) => new THREE.MeshStandardMaterial({
    map: facade.map, emissiveMap: facade.lit, emissive: "#ffb765", emissiveIntensity: 0, color, roughness: 1,
  }));
  {
    const ruins = new THREE.Group();
    const addRuin = (x: number, z: number, w: number, d: number, h: number, ry: number) => {
      const mat = ruinMats[Math.floor(rnd() * ruinMats.length)]!;
      const shift = Math.floor(rnd() * 4);
      const piece = (lx: number, lz: number, y: number, sw: number, sh: number, sd: number, tilt = 0) => {
        const m = new THREE.Mesh(facadeBox(sw, sh, sd, 2.1, shift), mat);
        put(ruins, m, x + lx * Math.cos(ry) + lz * Math.sin(ry), y + sh / 2, z - lx * Math.sin(ry) + lz * Math.cos(ry), { ry, rz: tilt, cast: false, receive: false });
      };
      piece(0, 0, -0.2, w, h, d);
      const cols = 3;
      for (let i = 0; i < cols; i++) { // andares que sobraram em cima
        const extra = Math.round(rnd() * 3) * 3 * (0.5 + h / 40);
        if (extra > 0) piece((i - 1) * (w / cols), (rnd() - 0.5) * d * 0.2, h - 0.2, w / cols, extra, d * (0.55 + rnd() * 0.4), (rnd() - 0.5) * 0.05);
      }
    };
    const ring = (n: number, rMin: number, rMax: number, hMin: number, hMax: number) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rnd() * 0.3;
        const r = rMin + rnd() * (rMax - rMin);
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (z > 0 && Math.abs(x) < 9) continue; // a estrada continua livre
        addRuin(x, z, 7 + rnd() * 6, 6 + rnd() * 5, hMin + density(x, z) * (hMax - hMin), Math.round(rnd() * 3) * 0.4 + a);
      }
    };
    ring(13, 60, 76, 3, 13);
    ring(20, 82, 102, 8, 26);
    ring(24, 106, 128, 14, 42);
    mergeStaticChildren(ruins);
    g.add(ruins);
  }

  // árvores (instanciadas): troncos, copas em 3 camadas e galhos mortos
  const treeSpots: { x: number; z: number; s: number; dead: boolean; rot: number }[] = [];
  const trunkTint = new THREE.Color("#a3907a");
  for (let i = 0; i < 190 && treeSpots.length < 112; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 29 + rnd() * 40;
    if (gateGap(a) < 0.16) continue; // a estrada fica livre
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (rnd() > 0.3 + density(x, z) * 0.85) continue; // mata onde o ruído manda
    treeSpots.push({ x, z, s: 0.85 + rnd() * 1.15, dead: rnd() < 0.24, rot: rnd() * Math.PI * 2 });
  }
  const alive = treeSpots.filter((t) => !t.dead);
  const dead = treeSpots.filter((t) => t.dead);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.3, 2.6, 8), mats.trunk, treeSpots.length);
  treeSpots.forEach((t, i) => {
    dummy.position.set(t.x, 1.3 * t.s, t.z);
    dummy.rotation.set((rnd() - 0.5) * 0.1, t.rot, (rnd() - 0.5) * 0.14);
    dummy.scale.setScalar(t.s);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    trunks.setColorAt(i, trunkTint);
  });
  trunks.castShadow = true;
  g.add(trunks);
  const oakBlobs: [number, number, number, number][] = [
    [0, 3.5, 0, 1.4], [0.95, 2.85, 0.45, 1.05], [-0.9, 2.95, -0.5, 1.1], [0.15, 2.8, -1.0, 0.95], [-0.25, 3.0, 1.0, 0.95],
  ];
  const leafTones = ["#a3b45c", "#8da552", "#b8b95a", "#7f9a55", "#d0a94a"].map((c) => new THREE.Color(c));
  const pineTones = ["#7fa069", "#6d9064", "#92a86c"].map((c) => new THREE.Color(c));
  const species: [(t: { rot: number }) => boolean, (far: boolean) => THREE.BufferGeometry, THREE.Color[]][] = [
    [(t) => t.rot >= 2.4, (far) => canopyGeometry(far ? oakBlobs.slice(0, 3) : oakBlobs, far ? 1 : 2), leafTones],
    [(t) => t.rot < 2.4, (far) => pineGeometry(far ? 7 : 11), pineTones],
  ];
  for (const [is, makeGeo, tones] of species) {
    for (const far of [false, true]) {
      const trees = alive.filter((t) => is(t) && (Math.hypot(t.x, t.z) >= 42) === far);
      if (!trees.length) continue;
      const inst = new THREE.InstancedMesh(makeGeo(far), mats.foliage, trees.length);
      trees.forEach((t, i) => {
        dummy.position.set(t.x, 0, t.z);
        dummy.rotation.set(0, t.rot * 2.6, 0);
        dummy.scale.set(t.s, t.s * (0.94 + seeded(i) * 0.2), t.s);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        inst.setColorAt(i, tones[Math.floor(seeded(i * 3.3) * tones.length)] ?? tones[0]!);
      });
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      g.add(inst);
    }
  }
  const branches = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.09, 1.9, 6), mats.trunk, Math.max(1, dead.length * 3));
  dead.forEach((t, i) => {
    for (let br = 0; br < 3; br++) {
      const ba = rnd() * Math.PI * 2;
      dummy.position.set(t.x + Math.cos(ba) * 0.62 * t.s, (2.7 + br * 0.4) * t.s, t.z + Math.sin(ba) * 0.62 * t.s);
      dummy.rotation.set(Math.sin(ba) * 0.9, 0, -Math.cos(ba) * 0.9);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix();
      branches.setMatrixAt(i * 3 + br, dummy.matrix);
    }
  });
  branches.castShadow = true;
  g.add(branches);

  // pedras e tufos de grama instanciados + flores
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.55, 0), mats.stoneDark, 46);
  for (let i = 0; i < 46; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 23 + rnd() * 40;
    dummy.position.set(Math.cos(a) * r, 0.16, Math.sin(a) * r);
    dummy.rotation.set(rnd(), rnd() * Math.PI, rnd());
    const s = 0.5 + rnd() * 1.5;
    dummy.scale.set(s, s * 0.62, s * 0.85);
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
  }
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  g.add(rocks);
  const tufts = new THREE.InstancedMesh(
    grassTuftGeometry(rnd),
    withWind(new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true, side: THREE.DoubleSide }), 0.09),
    2000,
  );
  const tuftTones = ["#8fa04e", "#a8a452", "#7b9146", "#c2ae62"].map((c) => new THREE.Color(c));
  let tuftCount = 0;
  for (let tries = 0; tries < 9000 && tuftCount < 2000; tries++) {
    const a = rnd() * Math.PI * 2;
    const r = 5.4 + Math.pow(rnd(), 0.62) * 50;
    const tx = Math.cos(a) * r, tz = Math.sin(a) * r;
    if (r < 23 ? rnd() > 0.16 : rnd() > density(tx * 1.6, tz * 1.6) * 1.25) continue;
    if (Math.abs(tx) < 2.9 && tz > 14) continue; // nada de capim no asfalto
    const i = tuftCount++;
    dummy.position.set(tx, -0.05, tz);
    dummy.rotation.set((rnd() - 0.5) * 0.3, rnd() * Math.PI, (rnd() - 0.5) * 0.3);
    const s = r < 23 ? 0.45 + rnd() * 0.35 : 0.8 + rnd() * 0.75;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    tufts.setMatrixAt(i, dummy.matrix);
    tufts.setColorAt(i, tuftTones[Math.floor(rnd() * tuftTones.length)] ?? tuftTones[0]!);
  }
  tufts.count = tuftCount;
  tufts.frustumCulled = false;
  tufts.receiveShadow = true;
  g.add(tufts);
  const flowerTones = ["#f4f0e2", "#f2d36b", "#e6a9c4", "#b9a5e0"].map((c) => new THREE.Color(c));
  const flowers = new THREE.InstancedMesh(
    flowerGeometry(), withWind(new THREE.MeshStandardMaterial({ roughness: 0.8, vertexColors: true, flatShading: true }), 0.06), 240,
  );
  let flowerCount = 0;
  for (let tries = 0; tries < 2400 && flowerCount < 240; tries++) { // moitas floridas no capim
    const a = rnd() * Math.PI * 2;
    const r = 25 + Math.pow(rnd(), 0.8) * 26;
    const fx = Math.cos(a) * r, fz = Math.sin(a) * r;
    if (density(fx * 1.8 + 40, fz * 1.8 - 25) < 0.6 || (Math.abs(fx) < 3.2 && fz > 14)) continue;
    const i = flowerCount++;
    dummy.position.set(fx, -0.06, fz);
    dummy.rotation.set((rnd() - 0.5) * 0.3, rnd() * Math.PI, (rnd() - 0.5) * 0.3);
    dummy.scale.setScalar(1.2 + rnd() * 0.9);
    dummy.updateMatrix();
    flowers.setMatrixAt(i, dummy.matrix);
    flowers.setColorAt(i, flowerTones[Math.floor(density(fx * 0.5, fz * 0.5 + 60) * 12) % 4]!);
  }
  flowers.count = flowerCount;
  flowers.frustumCulled = false;
  g.add(flowers);

  // carcaças de carro na estrada
  const carAt = (x: number, z: number, ry: number, color: string) => {
    const car = new THREE.Group();
    car.position.set(x, 0, z);
    car.rotation.y = ry;
    const paint = new THREE.MeshStandardMaterial({ map: tiled(tex.metal, 1.2), ...pbrMaps(tex, "metal", 1.2), color, roughness: 0.9, metalness: 0.5, envMapIntensity: 0.6 });
    box(car, paint, 0, 0.58, 0, 1.82, 0.64, 4.15);
    box(car, paint, 0, 1.12, -0.28, 1.62, 0.58, 2.05);
    box(car, mats.glass, 0, 1.14, -0.28, 1.66, 0.42, 1.72, { cast: false });
    box(car, mats.metal, 0, 0.34, 2.12, 1.86, 0.3, 0.14);
    box(car, mats.metal, 0, 0.34, -2.12, 1.86, 0.3, 0.14);
    for (const [wx, wz] of [[-0.86, 1.38], [0.86, 1.38], [-0.86, -1.38], [0.86, -1.38]] as const) {
      cyl(car, mats.own("pneu", () => new THREE.MeshStandardMaterial({ color: "#181a1c", roughness: 0.95 })), wx, 0.37, wz, 0.37, 0.37, 0.26, { rz: Math.PI / 2 }, 16);
      cyl(car, mats.metal, wx, 0.37, wz, 0.17, 0.17, 0.28, { rz: Math.PI / 2, cast: false }, 12);
    }
    mergeStaticChildren(car);
    g.add(car);
  };
  carAt(3.6, 31, 0.5, "#a85a3c");
  carAt(-4.4, 38, -0.9, "#5d7282");
  carAt(5.8, 45, 1.9, "#7d7d55");

  // ---- entulho da cidade antiga, tudo instanciado (poucas chamadas) ----
  {
    const avoidRoad = (x: number, z: number) => z > 13 && Math.abs(x) < 4.4;
    const scatter = (count: number, rMin: number, rMax: number) => {
      const spots: { x: number; z: number; rot: number; s: number }[] = [];
      for (let tries = 0; tries < count * 6 && spots.length < count; tries++) {
        const a = rnd() * Math.PI * 2;
        const r = rMin + Math.pow(rnd(), 0.85) * (rMax - rMin);
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (avoidRoad(x, z)) continue;
        if (rnd() > 0.22 + density(x - 30, z + 18) * 0.9) continue; // pilhas onde o ruído acumula
        spots.push({ x, z, rot: rnd() * Math.PI * 2, s: 0.7 + rnd() * 0.9 });
      }
      return spots;
    };
    const rubbleMat = new THREE.MeshStandardMaterial({
      map: tiled(tex.concrete, 0.7), ...pbrMaps(tex, "concrete", 0.7), color: "#a49a8c", roughness: 1,
    });
    const addInstanced = (
      geo: THREE.BufferGeometry, mat: THREE.Material,
      spots: { x: number; z: number; rot: number; s: number }[],
      place: (spot: { x: number; z: number; rot: number; s: number }, i: number) => void,
      cast = true,
    ) => {
      if (!spots.length) return;
      const inst = new THREE.InstancedMesh(geo, mat, spots.length);
      spots.forEach((spot, i) => { place(spot, i); dummy.updateMatrix(); inst.setMatrixAt(i, dummy.matrix); });
      inst.castShadow = cast;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      g.add(inst);
      return inst;
    };
    // escombros de concreto
    const rubble = addInstanced(new THREE.DodecahedronGeometry(0.42, 0), rubbleMat, scatter(90, 25, 64), (sp) => {
      dummy.position.set(sp.x, 0.14 * sp.s, sp.z);
      dummy.rotation.set(rnd() * 0.6, sp.rot, rnd() * 0.6);
      dummy.scale.set(sp.s, sp.s * 0.55, sp.s * 0.85);
    }, false);
    if (rubble) {
      const tones = [new THREE.Color("#b0a696"), new THREE.Color("#8d8578"), new THREE.Color("#9a8a76"), new THREE.Color("#7c766c")];
      for (let i = 0; i < rubble.count; i++) rubble.setColorAt(i, tones[i % tones.length] ?? tones[0]!);
    }
    // lajes quebradas tombadas
    addInstanced(new THREE.BoxGeometry(1.7, 0.16, 1.15), rubbleMat, scatter(26, 27, 60), (sp) => {
      dummy.position.set(sp.x, 0.16 * sp.s, sp.z);
      dummy.rotation.set((rnd() - 0.5) * 0.5, sp.rot, (rnd() - 0.5) * 0.5);
      dummy.scale.setScalar(sp.s);
    });
    // caixas de madeira abandonadas
    addInstanced(new THREE.BoxGeometry(0.78, 0.78, 0.78), mats.wood, scatter(16, 24, 46), (sp) => {
      dummy.position.set(sp.x, 0.39 * sp.s, sp.z);
      dummy.rotation.set(0, sp.rot, rnd() < 0.25 ? 0.5 : 0);
      dummy.scale.setScalar(sp.s);
    });
    // barris enferrujados
    const barrels = addInstanced(new THREE.CylinderGeometry(0.34, 0.34, 0.92, 12), mats.metal, scatter(20, 24, 50), (sp) => {
      const fallen = rnd() < 0.35;
      dummy.position.set(sp.x, fallen ? 0.34 * sp.s : 0.46 * sp.s, sp.z);
      dummy.rotation.set(fallen ? Math.PI / 2 : 0, sp.rot, 0);
      dummy.scale.setScalar(sp.s);
    });
    if (barrels) {
      const tones = [new THREE.Color("#a85a3c"), new THREE.Color("#5d7282"), new THREE.Color("#7d7d55"), new THREE.Color("#8a4a3a")];
      for (let i = 0; i < barrels.count; i++) barrels.setColorAt(i, tones[Math.floor(rnd() * tones.length)] ?? tones[0]!);
    }
    // tábuas e vigas caídas
    addInstanced(new THREE.BoxGeometry(2.3, 0.09, 0.34), mats.woodDark, scatter(26, 25, 60), (sp) => {
      dummy.position.set(sp.x, 0.07, sp.z);
      dummy.rotation.set((rnd() - 0.5) * 0.24, sp.rot, (rnd() - 0.5) * 0.24);
      dummy.scale.set(sp.s, 1, sp.s);
    }, false);
    // pneus velhos perto da estrada
    const tireMat = new THREE.MeshStandardMaterial({ color: "#1c1e20", roughness: 0.95 });
    const tireSpots: { x: number; z: number; rot: number; s: number }[] = [];
    for (let i = 0; i < 26; i++) {
      const side = rnd() < 0.5 ? -1 : 1;
      tireSpots.push({ x: side * (3.4 + rnd() * 3.2), z: 20 + rnd() * 38, rot: rnd() * Math.PI, s: 0.85 + rnd() * 0.4 });
    }
    addInstanced(new THREE.TorusGeometry(0.34, 0.14, 8, 16), tireMat, tireSpots, (sp) => {
      dummy.position.set(sp.x, 0.15 * sp.s, sp.z);
      dummy.rotation.set(Math.PI / 2 + (rnd() - 0.5) * 0.4, 0, sp.rot);
      dummy.scale.setScalar(sp.s);
    });
    // sacos de areia guardando a estrada depois do portão
    const sandMat = new THREE.MeshStandardMaterial({
      map: tiled(tex.dirt, 0.8), ...pbrMaps(tex, "dirt", 0.8), color: "#b3a37e", roughness: 1,
    });
    const sandSpots: { x: number; y: number; z: number; rot: number }[] = [];
    for (const side of [-1, 1]) {
      for (let row = 0; row < 2; row++) {
        for (let i = 0; i < 6; i++) {
          sandSpots.push({
            x: side * (3.1 + i * 0.72) + (row ? 0.3 : 0),
            y: 0.24 + row * 0.4,
            z: 23.4 + (rnd() - 0.5) * 0.24,
            rot: (rnd() - 0.5) * 0.35,
          });
        }
      }
    }
    for (let i = 0; i < 14; i++) { // arco de sacos fora da muralha, lado do portão
      const a = GATE_ANGLE + (i / 13 - 0.5) * 1.15;
      if (Math.abs(a - GATE_ANGLE) < 0.14) continue;
      sandSpots.push({ x: Math.cos(a) * 24.6, y: 0.24, z: Math.sin(a) * 24.6, rot: -a + Math.PI / 2 });
      sandSpots.push({ x: Math.cos(a) * 24.6, y: 0.64, z: Math.sin(a) * 24.6, rot: -a + Math.PI / 2 + 0.2 });
    }
    const sandbags = new THREE.InstancedMesh(new THREE.SphereGeometry(0.46, 10, 8), sandMat, sandSpots.length);
    sandSpots.forEach((sp, i) => {
      dummy.position.set(sp.x, sp.y, sp.z);
      dummy.rotation.set(0, sp.rot, 0);
      dummy.scale.set(1.05, 0.52, 0.72);
      dummy.updateMatrix();
      sandbags.setMatrixAt(i, dummy.matrix);
    });
    sandbags.castShadow = true;
    sandbags.receiveShadow = true;
    sandbags.frustumCulled = false;
    g.add(sandbags);
    // pilares quebrados das ruínas
    addInstanced(new THREE.CylinderGeometry(0.42, 0.5, 1, 10), rubbleMat, scatter(26, 34, 66), (sp) => {
      const h = 1.2 + density(sp.x, sp.z) * 3.4;
      dummy.position.set(sp.x, h / 2, sp.z);
      dummy.rotation.set((rnd() - 0.5) * 0.14, sp.rot, (rnd() - 0.5) * 0.14);
      dummy.scale.set(sp.s, h, sp.s);
    });
  }

  // névoa baixa sobre o campo (sprites macios derivando)
  for (let i = 0; i < 8; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex.smoke, color: "#cfdce8", transparent: true, opacity: 0, depthWrite: false,
    }));
    const a = rnd() * Math.PI * 2, r = 26 + rnd() * 26;
    sp.position.set(Math.cos(a) * r, 1.1 + rnd() * 0.9, Math.sin(a) * r);
    sp.scale.set(24 + rnd() * 16, 5.5 + rnd() * 3, 1);
    sp.userData.speed = 0.35 + rnd() * 0.5;
    mist.push(sp);
    g.add(sp);
  }

  // nuvens fofas (sprites que derivam)
  for (let i = 0; i < 11; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex.smoke, color: "#f4f7f9", transparent: true, opacity: 0.55, depthWrite: false, fog: false,
    }));
    sp.position.set(-105 + rnd() * 210, 36 + rnd() * 18, -105 + rnd() * 210);
    sp.scale.set(34 + rnd() * 30, 11 + rnd() * 7, 1);
    sp.userData.speed = 0.5 + rnd() * 0.8;
    clouds.push(sp);
    g.add(sp);
  }
  for (const [mat, cover] of [[innerMat, 0.3], [pathMat, 0.12], [roadMat, 0.35], [plazaMat, 0.15], [puddleMat, 0]] as const) {
    withSnow(new THREE.Mesh(undefined, mat), cover);
  }
  mergeAcross(g);
  withSnow(tufts, 0.4);
  withSnow(ground, 0.9);
  withSnow(g);
  return { group: g, flowers, clouds, torchGlows, wellWater, plazaGlow, cones, mist, puddles, puddleMat, streaks, streakMat, roadMat, plazaMat, pathMat, innerMat, groundMat, ruinMats, tufts, tuftCount };
}

// muralha perimetral + portão (reconstruída quando muda nível/integridade)
function buildWall(mats: Mats, wallH: number, wallPct: number, glows: THREE.Sprite[], cones: THREE.Mesh[]): THREE.Group {
  const g = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({
    map: tiled(mats.tex.stone, 1.8),
    ...pbrMaps(mats.tex, "stone", 1.8),
    color: new THREE.Color("#b8b0a0").multiplyScalar(0.55 + 0.45 * wallPct),
    roughness: 1,
  });
  const baseR = 15.6;
  const segs = 56;
  const segW = (Math.PI * 2 * baseR) / segs + 0.18;
  const dummy = new THREE.Object3D();
  const segMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(segW, 1, 0.66), wallMat, segs);
  const crenMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(segW * 0.52, 0.5, 0.52), wallMat, segs);
  const stakeMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(0.17, 1.8, 7), mats.woodDark, segs);
  let crenCount = 0, stakeCount = 0;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const x = Math.cos(a) * baseR, z = Math.sin(a) * baseR;
    if (gateGap(a) < 0.125) {
      dummy.position.set(0, -10, 0); dummy.scale.setScalar(0.001); dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      segMesh.setMatrixAt(i, dummy.matrix);
      continue;
    }
    const broken = wallPct < 0.35 && seeded(i * 3.7) > wallPct + 0.25;
    const h = broken ? wallH * 0.42 : wallH * (0.94 + seeded(i) * 0.1);
    dummy.position.set(x, h / 2, z);
    dummy.rotation.set(0, -a + Math.PI / 2, broken ? 0.1 : 0);
    dummy.scale.set(1, h, 1);
    dummy.updateMatrix();
    segMesh.setMatrixAt(i, dummy.matrix);
    if (!broken && i % 2 === 0) {
      dummy.position.set(x, h + 0.26, z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      crenMesh.setMatrixAt(crenCount++, dummy.matrix);
    }
    if (!broken && i % 3 === 0) {
      dummy.position.set(Math.cos(a) * (baseR + 1.25), 0.68, Math.sin(a) * (baseR + 1.25));
      dummy.rotation.set(Math.sin(a) * 0.68, 0, -Math.cos(a) * 0.68);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stakeMesh.setMatrixAt(stakeCount++, dummy.matrix);
    }
  }
  crenMesh.count = crenCount;
  stakeMesh.count = stakeCount;
  segMesh.castShadow = segMesh.receiveShadow = true;
  crenMesh.castShadow = true;
  stakeMesh.castShadow = true;
  g.add(segMesh, crenMesh, stakeMesh);
  // torres do perímetro com tocha
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.39;
    const tower = new THREE.Group();
    tower.position.set(Math.cos(a) * baseR, 0, Math.sin(a) * baseR);
    cyl(tower, wallMat, 0, (wallH + 1.15) / 2, 0, 0.82, 0.95, wallH + 1.15, {}, 16);
    cone(tower, mats.woodDark, 0, wallH + 1.85, 0, 1.22, 1.4, {}, 16);
    sph(tower, mats.flame, 0, wallH + 1.0, 0, 0.19, { cast: false });
    const glow = glowSprite(mats.tex, "#ff9a3c", 1.9, 0);
    glow.position.set(0, wallH + 1.0, 0);
    tower.add(glow);
    glows.push(glow);
    mergeStaticChildren(tower);
    cones.push(lightCone(tower, mats, 0, wallH + 1.0, 0, 1.9, wallH + 1.0));
    g.add(tower);
  }
  return g;
}

function buildGate(mats: Mats, glows: THREE.Sprite[], cones: THREE.Mesh[]): {
  group: THREE.Group; doorL: THREE.Group; doorR: THREE.Group; sign: ReturnType<typeof makeCitySign>; signMat: THREE.MeshStandardMaterial;
} {
  const g = new THREE.Group();
  box(g, mats.woodDark, -1.95, 2.2, 0, 0.68, 4.4, 0.9);
  box(g, mats.woodDark, 1.95, 2.2, 0, 0.68, 4.4, 0.9);
  for (const sx of [-1, 1]) { // blocos de pedra que encostam a muralha no portão
    box(g, mats.stone, sx * 3.1, 1.6, 0, 1.8, 3.2, 1.0);
    box(g, mats.stoneDark, sx * 3.1, 3.3, 0, 2.0, 0.24, 1.2);
  }
  box(g, mats.wood, 0, 4.55, 0, 4.85, 0.58, 0.74);
  for (const sx of [-1, 1]) box(g, mats.metal, sx * 1.7, 5.5, 0, 0.12, 1.7, 0.06);
  for (const sx of [-1, 1]) {
    sph(g, mats.flame, sx * 1.95, 4.78, 0.34, 0.17, { cast: false });
    const glow = glowSprite(mats.tex, "#ff9a3c", 2.1, 0);
    glow.position.set(sx * 1.95, 4.78, 0.4);
    g.add(glow);
    glows.push(glow);
  }
  const mkDoor = (sx: number) => {
    const door = new THREE.Group();
    door.position.set(sx * 1.62, 0, 0.1);
    box(door, mats.wood, -sx * 0.8, 1.62, 0, 1.6, 3.24, 0.17);
    box(door, mats.metal, -sx * 0.8, 2.5, 0.11, 1.5, 0.16, 0.05, { cast: false });
    box(door, mats.metal, -sx * 0.8, 0.8, 0.11, 1.5, 0.16, 0.05, { cast: false });
    mergeStaticChildren(door);
    g.add(door);
    return door;
  };
  const doorL = mkDoor(-1);
  const doorR = mkDoor(1);
  mergeStaticChildren(g);
  for (const sx of [-1, 1]) cones.push(lightCone(g, mats, sx * 1.95, 4.78, 0.4, 2.1, 4.78));
  // placa de limite de município, com a população que a cidade tem agora
  const sign = makeCitySign();
  const signMat = new THREE.MeshStandardMaterial({ map: sign.texture, emissiveMap: sign.texture, emissive: "#ffffff", emissiveIntensity: 0.1, roughness: 0.5 });
  box(g, mats.metal, 0, 5.72, 0, 4.7, 1.4, 0.08);
  for (const side of [1, -1]) {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.35), signMat);
    put(g, face, 0, 5.72, side * 0.06, { ry: side > 0 ? 0 : Math.PI, cast: false });
  }
  return { group: g, doorL, doorR, sign, signMat };
}

// ---------- miniaturas dos prédios para a interface ----------
let thumbCtx: { renderer: THREE.WebGLRenderer; mats: Mats; env: THREE.Texture } | null = null;
let thumbFailed = false;
const thumbCache = new Map<string, string>();

const thumbKey = (type: Building["type"], level: number) => `${type}:${Math.min(level, 8)}`;
export const cachedBuildingThumb = (type: Building["type"], level = 1) => thumbCache.get(thumbKey(type, level)) ?? null;

/** Foto do prédio real do jogo, no nível pedido (gerada uma vez e guardada). */
export function buildingThumb(type: Building["type"], level = 1): string | null {
  const look = Math.min(level, 8);
  const key = thumbKey(type, level);
  const hit = thumbCache.get(key);
  if (hit) return hit;
  if (thumbFailed) return null;
  try {
    if (!thumbCtx) {
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.setSize(224, 192);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
      const pmrem = new THREE.PMREMGenerator(renderer);
      const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
      thumbCtx = { renderer, mats: makeMats(), env };
    }
    const { renderer, mats, env } = thumbCtx;
    const scene = new THREE.Scene();
    scene.environment = env;
    scene.environmentIntensity = 0.5;
    const model = buildBuilding({ id: 7, type, level: look, plot: 0, hp: 100 }, mats, { spinners: [], flags: [], glows: [], cones: [] });
    model.position.set(0, 0, 0);
    model.rotation.y = 0;
    model.traverse((o) => { if (o instanceof THREE.Sprite || (o instanceof THREE.Mesh && o.geometry === volConeGeo)) o.visible = false; });
    scene.add(model);
    const sun = new THREE.DirectionalLight("#fff1d6", 3);
    sun.position.set(6, 9, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.normalBias = 0.05;
    Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 8, bottom: -6 });
    scene.add(sun, new THREE.HemisphereLight("#cfe0ea", "#6d5f43", 1));
    const bounds = new THREE.Box3();
    model.traverse((o) => { if (o instanceof THREE.Mesh && o.visible) bounds.expandByObject(o); });
    const size = bounds.getBoundingSphere(new THREE.Sphere());
    const camera = new THREE.PerspectiveCamera(26, 224 / 192, 0.1, 80);
    camera.position.copy(size.center).add(new THREE.Vector3(0.62, 0.5, 1).normalize().multiplyScalar(size.radius * 4.1));
    camera.lookAt(size.center);
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL("image/png");
    thumbCache.set(key, url);
    disposeGroup(model);
    return url;
  } catch {
    thumbFailed = true;
    return null;
  }
}

// ---------- agentes, zumbis, partículas ----------
interface Agent {
  x: number; z: number; tx: number; tz: number;
  heading: number; phase: number; wait: number; speed: number; moving: boolean;
  fig: Figure;
}
interface Zombie {
  x: number; z: number; angle: number; heading: number; phase: number;
  speed: number; dead: number; fig: Figure;
  agent: CrowdAgent | null;
  targetKey: string;
  hitTimer: number;
}
interface Particle {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  life: number; maxLife: number; size: number; r: number; g: number; b: number;
  gravity: number; alpha: number;
}

const PARTICLE_VERT = `
attribute float aSize;
attribute vec3 aColor;
attribute float aAlpha;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (240.0 / max(1.0, -mv.z));
  gl_Position = projectionMatrix * mv;
}`;
const PARTICLE_FRAG = `
uniform sampler2D uMap;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 tex = texture2D(uMap, gl_PointCoord);
  gl_FragColor = vec4(vColor, tex.a * vAlpha);
}`;

const SKY_VERT = `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
}`;
const SKY_FRAG = `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uNight;
uniform float uTime;
uniform float uCover;
uniform float uClouds;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * vnoise(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return v;
}
void main() {
  float h = clamp(vDir.y, -0.08, 1.0);
  vec3 col = mix(uHorizon, uTop, pow(max(h, 0.0), 0.62));
  float sunAmt = pow(max(dot(normalize(vDir), normalize(uSunDir)), 0.0), 90.0);
  float halo = pow(max(dot(normalize(vDir), normalize(uSunDir)), 0.0), 6.0);
  col += uSunColor * (sunAmt * 1.6 + halo * 0.32) * (1.0 - uNight * 0.85);
  if (uClouds > 0.5 && vDir.y > 0.01) {
    vec2 p = vDir.xz / (vDir.y + 0.16) * 1.15 + uTime * 0.006;
    float d = fbm(p);
    float mask = smoothstep(0.52 - uCover * 0.24, 0.8 - uCover * 0.1, d) * smoothstep(0.01, 0.16, vDir.y);
    float shade = smoothstep(0.35, 0.9, fbm(p + normalize(uSunDir.xz + 0.001) * 0.18));
    vec3 cloud = mix(mix(uHorizon, vec3(1.0), 0.45) + uSunColor * halo * 0.5, mix(uTop, uHorizon, 0.45) * 0.8, shade);
    cloud *= 1.0 - uNight * 0.72;
    col = mix(col, cloud, mask * 0.85);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export function City3D({ stateRef, selectedPlot, onSelectPlot, onSelectSurvivor, controlsRef, onShoot, quality = "auto", cinematic = false, inset }: {
  stateRef: MutableRefObject<GameState | null>;
  selectedPlot: number | null;
  onSelectPlot: (plot: number | null) => void;
  onSelectSurvivor?: (id: number, x: number, z: number) => void;
  controlsRef: MutableRefObject<CamControls | null>;
  onShoot?: () => void;
  quality?: GraphicsQuality;
  /** Tela inicial: câmera baixa no portão, ao entardecer. */
  cinematic?: boolean;
  /** Área coberta pela interface (px): a cidade se centraliza no que sobra. */
  inset?: { left: number; right: number; bottom: number };
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [glError, setGlError] = useState<string | null>(null);
  const selectedRef = useRef(selectedPlot);
  selectedRef.current = selectedPlot;
  const onSelectRef = useRef(onSelectPlot);
  onSelectRef.current = onSelectPlot;
  const onSelectSurvivorRef = useRef(onSelectSurvivor);
  onSelectSurvivorRef.current = onSelectSurvivor;
  const onShootRef = useRef(onShoot);
  onShootRef.current = onShoot;
  const qualityRef = useRef(quality);
  qualityRef.current = quality;
  const cinematicRef = useRef(cinematic);
  cinematicRef.current = cinematic;
  const insetRef = useRef(inset);
  insetRef.current = inset;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    } catch (e) {
      setGlError(e instanceof Error ? e.message : "WebGL indisponível.");
      return;
    }
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog("#c9bd9d", 58, 175);
    const camera = new THREE.PerspectiveCamera(38, 1, 1, 460);
    const mats = makeMats();
    const tex = mats.tex;

    // céu em cúpula com gradiente + brilho do sol
    const skyUniforms = {
      uTop: { value: new THREE.Color("#5f9fd0") },
      uHorizon: { value: new THREE.Color("#d8e2dd") },
      uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.35) },
      uSunColor: { value: new THREE.Color("#ffd9a0") },
      uNight: { value: 0 },
      uTime: { value: 0 },
      uCover: { value: 0 },
      uClouds: { value: 1 },
    };
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(215, 28, 16),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: skyUniforms,
        side: THREE.BackSide, depthWrite: false, fog: false,
      }),
    );
    sky.frustumCulled = false;
    scene.add(sky);

    // estrelas, sol e lua
    const starGeo = new THREE.BufferGeometry();
    {
      const rnd = rngFrom(777);
      const pts: number[] = [];
      for (let i = 0; i < 420; i++) {
        const a = rnd() * Math.PI * 2;
        const e = 0.14 + rnd() * 1.3;
        const r = 198;
        pts.push(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r);
      }
      starGeo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    }
    const starMat = new THREE.PointsMaterial({
      color: "#dfe9ff", size: 1.55, sizeAttenuation: false, transparent: true, opacity: 0,
      map: tex.glow, depthWrite: false, fog: false,
    });
    const stars = new THREE.Points(starGeo, starMat);
    stars.frustumCulled = false;
    scene.add(stars);
    const sunSprite = glowSprite(tex, "#ffd94d", 42, 0.95);
    scene.add(sunSprite);
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(6.4, 24, 18),
      new THREE.MeshBasicMaterial({ color: "#e8eef7", fog: false, transparent: true, opacity: 0 }),
    );
    scene.add(moon);
    const moonGlow = glowSprite(tex, "#b9cdea", 30, 0);
    scene.add(moonGlow);

    // luzes
    const hemi = new THREE.HemisphereLight("#bcd8ea", "#6d5f43", 0.85);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight("#fff1d6", 2.9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -36; sun.shadow.camera.right = 36;
    sun.shadow.camera.top = 36; sun.shadow.camera.bottom = -36;
    sun.shadow.camera.near = 8; sun.shadow.camera.far = 190;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.05;
    scene.add(sun);
    scene.add(sun.target);
    const plazaLight = new THREE.PointLight("#ffb45e", 0, 19, 1.7);
    plazaLight.position.set(0, 3.1, 0);
    scene.add(plazaLight);
    const gateLight = new THREE.PointLight("#ff9a3c", 0, 17, 1.7);
    scene.add(gateLight);

    let bounceTex: THREE.Texture | null = null;
    const env = buildEnvironment(mats);
    scene.add(env.group);
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      bounceTex = envTex; // luz rebatida: sombra deixa de ser preta
      for (const m of [mats.metal, mats.glass, mats.window, mats.windowCool, env.puddleMat, env.roadMat]) {
        m.envMap = envTex;
        m.needsUpdate = true;
      }
      pmrem.dispose();
    } catch {
      // sem reflexo de ambiente o jogo segue igual, só menos brilhante
    }
    const wallGlows: THREE.Sprite[] = [];
    const wallCones: THREE.Mesh[] = [];
    let wallGroup: THREE.Group | null = null;
    let wallSig = "";
    const gate = buildGate(mats, wallGlows, wallCones);
    scene.add(gate.group);
    withSnow(gate.group);
    let gateOpen = 0.85;
    // placa de advertência fincada no lado por onde a horda da noite vai chegar
    const hordeSign = new THREE.Group();
    const hordeMat = new THREE.MeshStandardMaterial({ map: hordeSignTexture(), roughness: 0.55, emissive: "#f6c21c", emissiveIntensity: 0.12 });
    cyl(hordeSign, mats.metal, 0, 1.15, 0, 0.06, 0.06, 2.3, {}, 8);
    box(hordeSign, hordeMat, 0, 2.75, 0, 1.45, 1.45, 0.06, { rz: Math.PI / 4 });
    scene.add(hordeSign);

    // terrenos, marcadores e seleção
    const plotsGroup = new THREE.Group();
    scene.add(plotsGroup);
    let plotsSig = "";
    const markers: { group: THREE.Group; plot: number }[] = [];
    const selRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.95, 0.09, 10, 44),
      new THREE.MeshStandardMaterial({ color: "#f5b942", emissive: "#c98a1e", emissiveIntensity: 1.1, roughness: 0.4 }),
    );
    selRing.rotation.x = Math.PI / 2;
    selRing.position.y = 0.18;
    selRing.visible = false;
    scene.add(selRing);
    const selBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(2.7, 2.95, 7.5, 28, 1, true),
      new THREE.MeshBasicMaterial({
        color: "#f5b942", transparent: true, opacity: 0.035,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      }),
    );
    selBeam.position.y = 3.75;
    selBeam.visible = false;
    scene.add(selBeam);

    const buildingsGroup = new THREE.Group();
    scene.add(buildingsGroup);
    let buildingsSig = "";
    let buildingFx: BuildingFx = { spinners: [], flags: [], glows: [], cones: [] };

    // caravana
    const caravan = new THREE.Group();
    {
      const cart = new THREE.Group();
      box(cart, mats.wood, 0, 0.98, 0, 1.95, 0.88, 3.15);
      prism(cart, new THREE.MeshStandardMaterial({ map: tiled(tex.wood, 1.4), ...pbrMaps(tex, "wood", 1.4), color: "#c97a5a", roughness: 1 }), 0, 2.08, 0, 2.3, 1.08, 3.35);
      for (const [wx, wz] of [[-1.02, 1.08], [1.02, 1.08], [-1.02, -1.08], [1.02, -1.08]] as const) {
        cyl(cart, mats.woodDark, wx, 0.56, wz, 0.56, 0.56, 0.18, { rz: Math.PI / 2 }, 16);
      }
      box(cart, mats.wood, 0.5, 1.68, 1.38, 0.76, 0.6, 0.76);
      sph(cart, mats.leaf2, -0.46, 1.74, 1.32, 0.34);
      mergeStaticChildren(cart);
      caravan.add(cart);
      const merchant = buildFigure({ id: 999001, name: "Mercador", role: "comerciante", hue: 320 });
      merchant.group.position.set(-2.0, 0, 1.5);
      merchant.group.rotation.y = 2.2;
      caravan.add(merchant.group);
      const marker = sph(caravan, mats.amber, -2.0, 2.55, 1.5, 0.16, { cast: false });
      marker.name = "caravanMarker";
      caravan.visible = false;
      scene.add(caravan);
    }

    // árvores dentro da cidade (cantos livres)
    const innerTrees = new THREE.Group();
    scene.add(innerTrees);
    let innerTreesSig = "";
    const innerLeaf = mats.foliage.clone();
    innerLeaf.color.set("#86a04c");
    innerLeaf.userData.shared = true;

    // partículas (fumaça, impactos, poeira)
    const MAXP = 640;
    const particles: Particle[] = [];
    const pGeo = new THREE.BufferGeometry();
    const pPos = new Float32Array(MAXP * 3);
    const pCol = new Float32Array(MAXP * 3);
    const pSize = new Float32Array(MAXP);
    const pAlpha = new Float32Array(MAXP);
    const pPosAttr = new THREE.BufferAttribute(pPos, 3);
    const pColAttr = new THREE.BufferAttribute(pCol, 3);
    const pSizeAttr = new THREE.BufferAttribute(pSize, 1);
    const pAlphaAttr = new THREE.BufferAttribute(pAlpha, 1);
    pGeo.setAttribute("position", pPosAttr);
    pGeo.setAttribute("aColor", pColAttr);
    pGeo.setAttribute("aSize", pSizeAttr);
    pGeo.setAttribute("aAlpha", pAlphaAttr);
    const pMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT, fragmentShader: PARTICLE_FRAG,
      uniforms: { uMap: { value: tex.smoke } },
      transparent: true, depthWrite: false,
    });
    const pPoints = new THREE.Points(pGeo, pMat);
    pPoints.frustumCulled = false;
    scene.add(pPoints);
    const spawnParticles = (x: number, y: number, z: number, n: number, color: string, speed: number, size: number, gravity = -3, alpha = 0.9) => {
      const c = new THREE.Color(color);
      // partículas são o primeiro corte do redutor de qualidade
      const factor = effLevel === 0 ? 1 : effLevel === 1 ? 0.55 : 0.3;
      const wanted = n * factor;
      const count = Math.floor(wanted) + (Math.random() < wanted - Math.floor(wanted) ? 1 : 0);
      for (let i = 0; i < count && particles.length < MAXP; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = speed * (0.4 + Math.random() * 0.9);
        particles.push({
          x, y, z,
          vx: Math.cos(a) * v, vy: Math.random() * speed * 0.9, vz: Math.sin(a) * v,
          life: 0, maxLife: 0.45 + Math.random() * 0.75,
          size: size * (0.6 + Math.random() * 0.9),
          r: c.r, g: c.g, b: c.b, gravity, alpha,
        });
      }
    };

    // detritos sólidos: pedacinhos que voam, quicam e param (pool fixo)
    interface Debris {
      active: boolean; x: number; y: number; z: number;
      vx: number; vy: number; vz: number;
      rx: number; rz: number; wx: number; wz: number;
      life: number; scale: number;
    }
    const MAXD = 90;
    const debris: Debris[] = Array.from({ length: MAXD }, () => ({
      active: false, x: 0, y: -5, z: 0, vx: 0, vy: 0, vz: 0,
      rx: 0, rz: 0, wx: 0, wz: 0, life: 0, scale: 1,
    }));
    const debrisMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.16, 0.11, 0.14),
      new THREE.MeshStandardMaterial({ roughness: 0.95 }),
      MAXD,
    );
    debrisMesh.frustumCulled = false;
    debrisMesh.castShadow = false;
    debrisMesh.receiveShadow = true;
    {
      const d0 = new THREE.Object3D();
      d0.position.y = -5;
      d0.scale.setScalar(0.001);
      d0.updateMatrix();
      for (let i = 0; i < MAXD; i++) {
        debrisMesh.setMatrixAt(i, d0.matrix);
        debrisMesh.setColorAt(i, new THREE.Color("#8d8578"));
      }
    }
    scene.add(debrisMesh);
    let debrisCursor = 0;
    const spawnDebris = (x: number, y: number, z: number, n: number, color: string, speed: number) => {
      if (effLevel > 0) return; // detrito sólido só na qualidade alta
      const c = new THREE.Color(color);
      for (let i = 0; i < n; i++) {
        const d = debris[debrisCursor];
        if (!d) continue;
        debrisMesh.setColorAt(debrisCursor, c.clone().offsetHSL(0, 0, (Math.random() - 0.5) * 0.14));
        debrisCursor = (debrisCursor + 1) % MAXD;
        const a = Math.random() * Math.PI * 2;
        const v = speed * (0.35 + Math.random() * 0.85);
        d.active = true;
        d.x = x; d.y = y; d.z = z;
        d.vx = Math.cos(a) * v;
        d.vy = 1.6 + Math.random() * speed * 0.9;
        d.vz = Math.sin(a) * v;
        d.rx = Math.random() * 3; d.rz = Math.random() * 3;
        d.wx = (Math.random() - 0.5) * 14; d.wz = (Math.random() - 0.5) * 14;
        d.life = 0;
        d.scale = 0.6 + Math.random() * 1.15;
      }
      if (debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;
    };
    const debrisDummy = new THREE.Object3D();
    const updateDebris = (dt: number) => {
      let any = false;
      debris.forEach((d, i) => {
        if (!d.active) return;
        any = true;
        d.life += dt;
        d.vy -= 9.8 * dt;
        d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
        d.rx += d.wx * dt; d.rz += d.wz * dt;
        if (d.y < 0.07) { // quica no chão e perde energia
          d.y = 0.07;
          d.vy = Math.abs(d.vy) > 1.1 ? -d.vy * 0.42 : 0;
          d.vx *= 0.68; d.vz *= 0.68;
          d.wx *= 0.55; d.wz *= 0.55;
        }
        const fade = d.life > 2.6 ? Math.max(0.001, 1 - (d.life - 2.6) / 0.7) : 1;
        if (d.life > 3.3) { d.active = false; }
        debrisDummy.position.set(d.x, d.active ? d.y : -5, d.z);
        debrisDummy.rotation.set(d.rx, 0, d.rz);
        debrisDummy.scale.setScalar(d.scale * fade);
        debrisDummy.updateMatrix();
        debrisMesh.setMatrixAt(i, debrisDummy.matrix);
      });
      if (any) debrisMesh.instanceMatrix.needsUpdate = true;
    };

    // chuva, poeira e vaga-lumes
    const RAIN_N = 650;
    const rainGeo = new THREE.BufferGeometry();
    const rainPos = new Float32Array(RAIN_N * 6);
    const rainDrops: { x: number; y: number; z: number; v: number }[] = [];
    for (let i = 0; i < RAIN_N; i++) {
      rainDrops.push({ x: (Math.random() - 0.5) * 76, y: Math.random() * 30, z: (Math.random() - 0.5) * 76, v: 17 + Math.random() * 8 });
    }
    const rainPosAttr = new THREE.BufferAttribute(rainPos, 3);
    rainGeo.setAttribute("position", rainPosAttr);
    const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({
      color: "#a9c4dd", transparent: true, opacity: 0.42,
    }));
    rain.frustumCulled = false;
    rain.visible = false;
    scene.add(rain);
    const dustGeo = new THREE.BufferGeometry();
    const dustPos = new Float32Array(320 * 3);
    for (let i = 0; i < 320; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 84;
      dustPos[i * 3 + 1] = Math.random() * 7;
      dustPos[i * 3 + 2] = (Math.random() - 0.5) * 84;
    }
    const dustPosAttr = new THREE.BufferAttribute(dustPos, 3);
    dustGeo.setAttribute("position", dustPosAttr);
    const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
      color: "#d8b98a", size: 0.32, map: tex.smoke, transparent: true, opacity: 0.5, depthWrite: false,
    }));
    dust.frustumCulled = false;
    dust.visible = false;
    scene.add(dust);
    const fireflyGeo = new THREE.BufferGeometry();
    const fireflyPos = new Float32Array(30 * 3);
    const fireflyPosAttr = new THREE.BufferAttribute(fireflyPos, 3);
    fireflyGeo.setAttribute("position", fireflyPosAttr);
    const fireflies = new THREE.Points(fireflyGeo, new THREE.PointsMaterial({
      color: "#a8f29a", size: 0.3, map: tex.glow, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    fireflies.frustumCulled = false;
    scene.add(fireflies);
    // motes: poeira fina brilhando dentro dos cones de luz
    const MOTE_N = 90;
    const moteGeo = new THREE.BufferGeometry();
    const motePos = new Float32Array(MOTE_N * 3);
    const moteSeeds: number[] = [];
    for (let i = 0; i < MOTE_N; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 7.5;
      motePos[i * 3] = Math.cos(a) * r;
      motePos[i * 3 + 1] = 0.3 + Math.random() * 3.1;
      motePos[i * 3 + 2] = Math.sin(a) * r;
      moteSeeds.push(Math.random() * 10);
    }
    const motePosAttr = new THREE.BufferAttribute(motePos, 3);
    moteGeo.setAttribute("position", motePosAttr);
    const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({
      color: "#ffd9a0", size: 0.09, map: tex.glow, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    motes.frustumCulled = false;
    scene.add(motes);

    // traçantes das torres
    interface Tracer { mesh: THREE.Mesh; life: number }
    const tracers: Tracer[] = [];
    const tracerGeo = new THREE.CylinderGeometry(0.03, 0.03, 1, 6);
    const tracerMat = new THREE.MeshBasicMaterial({
      color: "#ffe9a3", transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false,
    });

    // pós-processamento: bloom suave + correção de cor cinematográfica
    // (saturação/contraste/temperatura por fase, clima e estação, vinheta leve)
    const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType, samples: window.devicePixelRatio >= 2 ? 2 : 4, // sem isto o pós-processamento perde o antisserrilhado
    }));
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(640, 480), 0.5, 0.65, 0.82);
    composer.addPass(bloom);
    const gradePass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uSaturation: { value: 1.05 },
        uContrast: { value: 1.03 },
        uVignette: { value: 0.18 },
        uTint: { value: new THREE.Vector3(1.02, 1.0, 0.96) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float uSaturation;
        uniform float uContrast;
        uniform float uVignette;
        uniform vec3 uTint;
        varying vec2 vUv;
        void main() {
          vec4 tex = texture2D(tDiffuse, vUv);
          vec3 col = tex.rgb * uTint;
          float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(vec3(lum), col, uSaturation);
          col = max((col - 0.18) * uContrast + 0.18, col * 0.5);
          float d = distance(vUv, vec2(0.5));
          col *= 1.0 - uVignette * smoothstep(0.42, 0.86, d);
          gl_FragColor = vec4(col, tex.a);
        }`,
    });
    composer.addPass(gradePass);
    composer.addPass(new OutputPass());

    // câmera
    const portrait = window.innerHeight > window.innerWidth;
    const cam = {
      az: 0.3, pol: 1.3, dist: 60, ox: 0, oy: 0, cine: cinematicRef.current ? 1 : 0,
      tx: 0, tz: 0,
      dAz: 0.55, dPol: 0.93, dDist: portrait ? 62 : 46, dTx: 0, dTz: 0,
      interacted: false,
    };
    controlsRef.current = {
      rotate: (d) => { cam.dAz += d; cam.interacted = true; },
      zoom: (f) => { cam.dDist = clamp(cam.dDist * f, 18, 84); cam.interacted = true; },
      reset: () => {
        cam.dAz = 0.55; cam.dPol = 0.93; cam.dTx = 0; cam.dTz = 0;
        cam.dDist = window.innerHeight > window.innerWidth ? 62 : 46;
        cam.interacted = true;
      },
      focusPlot: (plot) => {
        if (plot === null) { cam.dTx = 0; cam.dTz = 0; return; }
        const p = plotPosition(plot);
        cam.dTx = p.x * 0.55;
        cam.dTz = p.z * 0.55;
        cam.dDist = Math.min(cam.dDist, 42);
      },
      focusPoint: (x, z) => {
        cam.dTx = x * 0.72;
        cam.dTz = z * 0.72;
        cam.dDist = Math.min(cam.dDist, 29);
        cam.interacted = true;
      },
    };

    // qualidade gráfica (manual ou adaptativa). Cortes nesta ordem:
    // cones de luz, faixas de reflexo, bloom e detritos -> poças e
    // correção de cor -> resolução e sombras.
    let qualityLevel = 0; // 0 alto, 1 médio, 2 econômico
    let effLevel = 0;
    let appliedQuality = "";
    const applyQuality = () => {
      const mode = qualityRef.current;
      const level = mode === "alto" ? 0 : mode === "economico" ? 2 : qualityLevel;
      effLevel = level;
      const key = `${mode}:${level}`;
      if (key === appliedQuality) return;
      appliedQuality = key;
      const dpr = Math.min(window.devicePixelRatio || 1, level === 0 ? 2 : level === 1 ? 1.5 : 1.1);
      renderer.setPixelRatio(dpr);
      composer.setPixelRatio(dpr);
      bloom.enabled = level === 0;
      gradePass.enabled = level < 2;
      env.puddles.visible = level < 2;
      env.streaks.visible = level === 0;
      debrisMesh.visible = level === 0;
      motes.visible = level === 0;
      for (const m of env.mist) m.visible = level < 2;
      // no econômico: menos capim, céu sem nuvens, sombra simples e sem luz rebatida
      env.tufts.count = Math.round(env.tuftCount * (level === 0 ? 1 : level === 1 ? 0.55 : 0.25));
      skyUniforms.uClouds.value = level < 2 ? 1 : 0;
      const bounce = level < 2 ? bounceTex : null;
      const shadowType = level < 2 ? THREE.PCFSoftShadowMap : THREE.BasicShadowMap;
      if (scene.environment !== bounce || renderer.shadowMap.type !== shadowType) {
        scene.environment = bounce;
        renderer.shadowMap.type = shadowType;
        scene.traverse((o) => { if (o instanceof THREE.Mesh) (o.material as THREE.Material).needsUpdate = true; });
      }
      const shadowSize = level === 0 ? 2048 : 1024;
      if (sun.shadow.mapSize.x !== shadowSize) {
        sun.shadow.mapSize.set(shadowSize, shadowSize);
        if (sun.shadow.map) {
          sun.shadow.map.dispose();
          sun.shadow.map = null;
        }
      }
      resize(true);
    };

    let lastW = 0, lastH = 0;
    function resize(force = false) {
      const w = canvasRef.current?.clientWidth ?? 0, h = canvasRef.current?.clientHeight ?? 0;
      if (!w || !h) return;
      if (!force && w === lastW && h === lastH) return;
      lastW = w; lastH = h;
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }

    // agentes vivos (declarado cedo: o toque no morador usa as posições)
    const agents = new Map<number, Agent>();

    // interação
    const pointers = new Map<number, { x: number; y: number }>();
    let downAt = 0, downX = 0, downY = 0, moved = 0, pinchDist = 0;
    const onPointerDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) { downAt = performance.now(); downX = e.clientX; downY = e.clientY; moved = 0; }
      if (pointers.size === 2) {
        const pts = [...pointers.values()];
        pinchDist = Math.hypot((pts[0]?.x ?? 0) - (pts[1]?.x ?? 0), (pts[0]?.y ?? 0) - (pts[1]?.y ?? 0));
      }
      cam.interacted = true;
    };
    const onPointerMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved += Math.abs(dx) + Math.abs(dy);
      if (pointers.size === 1) {
        cam.dAz -= dx * 0.0052;
        cam.dPol = clamp(cam.dPol - dy * 0.0042, 0.42, 1.32);
      } else if (pointers.size === 2) {
        const pts = [...pointers.values()];
        const d = Math.hypot((pts[0]?.x ?? 0) - (pts[1]?.x ?? 0), (pts[0]?.y ?? 0) - (pts[1]?.y ?? 0));
        if (pinchDist > 0 && d > 0) cam.dDist = clamp(cam.dDist * (pinchDist / d), 18, 84);
        pinchDist = d;
      }
    };
    const raycaster = new THREE.Raycaster();
    const pickPlot = (clientX: number, clientY: number) => {
      const s = stateRef.current;
      if (!s) return;
      const rect = canvas.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((clientY - rect.top) / rect.height) * 2,
      );
      raycaster.setFromCamera(ndc, camera);
      const { origin, direction } = raycaster.ray;
      // tocar numa miniatura abre a ficha do morador
      if (onSelectSurvivorRef.current) {
        let bestSv: { id: number; x: number; z: number } | null = null;
        let bestSvT = Infinity;
        for (const sv of s.survivors) {
          if (sv.away) continue;
          const a = agents.get(sv.id);
          if (!a || !a.fig.group.visible) continue;
          const center = new THREE.Vector3(a.x, 0.95, a.z);
          const hit = raycaster.ray.intersectSphere(new THREE.Sphere(center, 1.05), new THREE.Vector3());
          if (hit) {
            const t = origin.distanceTo(hit);
            if (t < bestSvT) { bestSvT = t; bestSv = { id: sv.id, x: a.x, z: a.z }; }
          }
        }
        if (bestSv) { onSelectSurvivorRef.current(bestSv.id, bestSv.x, bestSv.z); return; }
      }
      const plots = cityTier(s).plots;
      let bestPlot: number | null = null;
      let bestT = Infinity;
      for (const b of s.buildings) {
        const p = plotPosition(b.plot);
        const center = new THREE.Vector3(p.x, b.type === "torre" ? 3.6 : 2.0, p.z);
        const r = b.type === "torre" ? 3.6 : 2.85;
        const hit = raycaster.ray.intersectSphere(new THREE.Sphere(center, r), new THREE.Vector3());
        if (hit) {
          const t = origin.distanceTo(hit);
          if (t < bestT) { bestT = t; bestPlot = b.plot; }
        }
      }
      if (bestPlot !== null) { onSelectRef.current(bestPlot); return; }
      if (direction.y < -0.02) {
        const t = -origin.y / direction.y;
        const gx = origin.x + direction.x * t, gz = origin.z + direction.z * t;
        let bestD = 2.7;
        for (let plot = 0; plot < plots; plot++) {
          const p = plotPosition(plot);
          const d = Math.hypot(p.x - gx, p.z - gz);
          if (d < bestD) { bestD = d; bestPlot = plot; }
        }
      }
      onSelectRef.current(bestPlot);
    };
    const onPointerUp = (e: PointerEvent) => {
      const wasTap = pointers.size === 1 && moved < 9 && performance.now() - downAt < 450
        && Math.hypot(e.clientX - downX, e.clientY - downY) < 9;
      pointers.delete(e.pointerId);
      if (wasTap) pickPlot(e.clientX, e.clientY);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cam.dDist = clamp(cam.dDist * (e.deltaY > 0 ? 1.09 : 0.92), 18, 84);
      cam.interacted = true;
    };
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setGlError("O contexto gráfico foi perdido (memória do aparelho). Toque em tentar de novo.");
    };
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("webglcontextlost", onContextLost);

    // estado vivo da cena
    let zombies: Zombie[] = [];
    let boss: Zombie | null = null;
    let fireTimer = 0;
    let shootSoundTimer = 0;
    let smokeTimer = 0;
    // já abre no tamanho certo: numa cidade grande, ninguém fica fora da muralha
    let wallR = stateRef.current ? wallRadiusFor(cityTier(stateRef.current).plots) : 15.6;
    let time = 0;
    let last = performance.now();
    let raf = 0;
    let disposed = false;
    let frameEma = 16;
    let framesSinceQualityCheck = 0;
    let zombieSeed = 1;
    let caravanKey = "";
    let caravanT = 1; // 0 na estrada -> 1 estacionada dentro da cidade
    // ondas de ruído saindo dos prédios barulhentos
    const noiseRings: { mesh: THREE.Mesh; life: number }[] = [];
    const noiseRingGeo = new THREE.TorusGeometry(1, 0.018, 6, 64);
    let noiseTimer = 0;
    let noiseValue = 0;
    let wetness = 0;
    let frameNight = 0;

    let opening = true; // ao abrir o jogo, todo mundo já está no seu canto
    const syncFigures = (s: GameState) => {
      const seen = new Set<number>();
      for (const sv of s.survivors) {
        seen.add(sv.id);
        let a = agents.get(sv.id);
        if (!a) {
          const fig = buildFigure(sv);
          scene.add(fig.group);
          let x = Math.cos(GATE_ANGLE) * (wallR - 2), z = Math.sin(GATE_ANGLE) * (wallR - 2); // quem chega entra pelo portão
          if (opening) {
            const home = sv.buildingId ? s.buildings.find((b) => b.id === sv.buildingId) : undefined;
            const p = home ? plotPosition(home.plot) : { x: 0, z: 0 };
            const ang = home ? Math.atan2(-p.z, -p.x) + (Math.random() - 0.5) * 1.2 : Math.random() * Math.PI * 2;
            const r = 2.8 + Math.random();
            x = p.x + Math.cos(ang) * r;
            z = p.z + Math.sin(ang) * r;
          }
          a = {
            x, z,
            tx: x, tz: z, heading: Math.PI, phase: Math.random() * 9, wait: 0,
            speed: 1.7 + seeded(sv.id) * 0.7, moving: false, fig,
          };
          agents.set(sv.id, a);
        }
      }
      opening = false;
      for (const [id, a] of [...agents]) {
        if (!seen.has(id)) {
          scene.remove(a.fig.group);
          disposeFigure(a.fig);
          agents.delete(id);
        }
      }
    };

    const updateAgents = (s: GameState, dt: number, night: boolean) => {
      const obstacles: Obstacle[] = s.buildings.map((b) => ({ ...plotPosition(b.plot), r: 2.5 }));
      obstacles.push({ x: 0, z: 0, r: 1.65 }); // poço
      for (const sv of s.survivors) {
        const a = agents.get(sv.id);
        if (!a) continue;
        if (sv.away) {
          // em expedição: grupinho andando pela estrada do portão
          if (s.expedition && s.expedition.memberIds.includes(sv.id)) {
            const idx = s.expedition.memberIds.indexOf(sv.id);
            const prog = 1 - s.expedition.leftSecs / Math.max(1, s.expedition.totalSecs);
            const dist = wallR + 4 + Math.sin(prog * Math.PI) * 16;
            const destAngle = DESTINATIONS.find((d) => d.id === s.expedition?.destId)?.angle ?? GATE_ANGLE;
            const px = Math.cos(destAngle) * dist + Math.cos(destAngle + Math.PI / 2) * (idx - 1) * 1.2;
            const pz = Math.sin(destAngle) * dist + Math.sin(destAngle + Math.PI / 2) * (idx - 1) * 1.2;
            a.fig.group.visible = true;
            a.fig.group.position.set(px, 0, pz);
            a.fig.group.rotation.y = Math.atan2(Math.cos(destAngle), Math.sin(destAngle)) + (prog < 0.5 ? 0 : Math.PI);
            poseFigure(a.fig, time * 9.5 + idx * 2, true, time, 0, sv.id);
          } else {
            a.fig.group.visible = false;
          }
          continue;
        }
        a.fig.group.visible = true;
        const dx = a.tx - a.x, dz = a.tz - a.z;
        const dist = Math.hypot(dx, dz);
        // parado, só volta a andar se o destino estiver longe (não fica marchando no lugar)
        if (dist > (a.moving ? 0.25 : 0.9)) {
          if (!a.moving) a.wait = 0;
          a.moving = true;
          const { vx, vz } = steerAround(a.x, a.z, a.tx, a.tz, obstacles);
          const step = Math.min(dist, a.speed * dt);
          a.x += vx * step;
          a.z += vz * step;
          const turn = Math.atan2(vx, vz) - a.heading;
          a.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 9);
          a.phase += dt * 9.5;
          a.wait -= dt;
          if (a.wait < -20) { a.tx = a.x; a.tz = a.z; } // caminho sem saída: desiste e escolhe outro
        } else {
          if (a.moving) a.wait = 2.5 + Math.random() * 5; // chegou: fica um pouco antes de sair de novo
          a.moving = false;
          a.phase += dt * 2;
          a.wait -= dt;
          if (a.wait <= 0) {
            const home = sv.buildingId ? s.buildings.find((b) => b.id === sv.buildingId) : undefined;
            const roll = Math.random();
            if (night && sv.role === "guarda") {
              const ang = GATE_ANGLE + (Math.random() - 0.5) * 2.4;
              a.tx = Math.cos(ang) * (wallR - 1.7);
              a.tz = Math.sin(ang) * (wallR - 1.7);
            } else if (home && roll < (night ? 0.85 : 0.68)) {
              const p = plotPosition(home.plot);
              const toward = Math.atan2(-p.x, -p.z);
              const r = 2.7 + Math.random() * 1.1;
              a.tx = p.x + Math.sin(toward + (Math.random() - 0.5) * 1.4) * r;
              a.tz = p.z + Math.cos(toward + (Math.random() - 0.5) * 1.4) * r;
            } else {
              const market = s.buildings.find((b) => b.type === "mercado");
              if (market && roll < 0.86 && !night) {
                const p = plotPosition(market.plot);
                const ang = Math.atan2(-p.z, -p.x) + (Math.random() - 0.5) * 1.8; // na frente das bancas
                const r = 2.7 + Math.random() * 0.9;
                a.tx = p.x + Math.cos(ang) * r;
                a.tz = p.z + Math.sin(ang) * r;
              } else {
                const ang = Math.random() * Math.PI * 2;
                const r = 1.8 + Math.random() * 2.8;
                a.tx = Math.cos(ang) * r;
                a.tz = Math.sin(ang) * r;
              }
            }
            const spot = freeSpot(a.tx, a.tz, obstacles);
            a.tx = spot.x;
            a.tz = spot.z;
          }
        }
        a.fig.group.position.x = a.x;
        a.fig.group.position.z = a.z;
        a.fig.group.rotation.y = a.heading;
        poseFigure(a.fig, a.phase, a.moving, time, 0, sv.id);
      }
      // ninguém anda dentro do outro: separação leve entre moradores
      const list = [...agents.values()].filter((a) => a.fig.group.visible);
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i]!, b = list[j]!;
          const dx = b.x - a.x, dz = b.z - a.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.01 && d < 0.62) {
            const push = (0.62 - d) * 0.5;
            a.x -= (dx / d) * push; a.z -= (dz / d) * push;
            b.x += (dx / d) * push; b.z += (dz / d) * push;
            a.fig.group.position.x = a.x; a.fig.group.position.z = a.z;
            b.fig.group.position.x = b.x; b.fig.group.position.z = b.z;
          }
        }
      }
    };

    // ---------- navegação dos zumbis (navmesh + multidão) ----------
    // O navmesh nasce da geometria simplificada da cidade: chão, anel da
    // muralha com o vão do portão, prédios, poço e carcaças. Se o WASM
    // não abrir no aparelho, cai para direção simples com separação e
    // desvio de obstáculos — o jogo nunca trava esperando navegação.
    let navReady = false;
    let crowd: Crowd | null = null;
    let navMeshObj: NavMesh | null = null;
    let navSig = "";
    let lastState: GameState | null = null;

    const attachAgent = (z: Zombie, isBoss: boolean) => {
      if (!crowd || z.agent || z.dead > 0) return;
      try {
        z.agent = crowd.addAgent(
          { x: z.x, y: 0, z: z.z },
          {
            radius: isBoss ? 0.95 : 0.45,
            height: isBoss ? 3.4 : 1.8,
            maxSpeed: z.speed,
            maxAcceleration: 7,
            collisionQueryRange: isBoss ? 3.2 : 2.2,
            separationWeight: 2.2,
            updateFlags: 23, // antecipar curva + desviar + separar + otimizar caminho
            obstacleAvoidanceType: 3,
          },
        );
        z.targetKey = "";
      } catch {
        z.agent = null;
      }
    };
    const detachAgent = (z: Zombie) => {
      if (crowd && z.agent) {
        try { crowd.removeAgent(z.agent); } catch { /* agente já fora */ }
      }
      z.agent = null;
      z.targetKey = "";
    };

    const rebuildNavMesh = (s: GameState) => {
      if (!navReady) return;
      const tier = cityTier(s);
      const sig = `${tier.plots}:${s.buildings.map((b) => `${b.plot}${b.type}`).sort().join(",")}`;
      if (sig === navSig && crowd) return;
      navSig = sig;
      const meshes: THREE.Mesh[] = [];
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(92, 92));
      ground.rotation.x = -Math.PI / 2;
      meshes.push(ground);
      const R = wallRadiusFor(tier.plots);
      const segs = 56;
      const segW = (Math.PI * 2 * R) / segs + 0.18;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        if (gateGap(a) < 0.125) continue; // vão do portão
        const m = new THREE.Mesh(new THREE.BoxGeometry(segW, 3.2, 0.8));
        m.position.set(Math.cos(a) * R, 1.6, Math.sin(a) * R);
        m.rotation.y = -a + Math.PI / 2;
        meshes.push(m);
      }
      for (const sx of [-1, 1]) { // pilares do portão
        const m = new THREE.Mesh(new THREE.BoxGeometry(2.5, 4.4, 1.1));
        m.position.set(sx * 2.75, 2.2, R);
        meshes.push(m);
      }
      for (const b of s.buildings) {
        const pos = plotPosition(b.plot);
        const m = new THREE.Mesh(new THREE.BoxGeometry(4.15, 3.2, 4.15));
        m.position.set(pos.x, 1.6, pos.z);
        m.rotation.y = Math.atan2(-pos.x, -pos.z);
        meshes.push(m);
      }
      const well = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 1.4, 12));
      well.position.y = 0.7;
      meshes.push(well);
      for (const [cx, cz, ry] of [[3.6, 31, 0.5], [-4.4, 38, -0.9], [5.8, 45, 1.9]] as const) {
        const car = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.3, 4.3));
        car.position.set(cx, 0.65, cz);
        car.rotation.y = ry;
        meshes.push(car);
      }
      meshes.forEach((m) => m.updateMatrixWorld(true));
      try {
        const { success, navMesh } = threeToSoloNavMesh(meshes, {
          cs: 0.3, ch: 0.2,
          walkableSlopeAngle: 45,
          walkableHeight: 9, walkableClimb: 2, walkableRadius: 2,
          maxEdgeLen: 12, maxSimplificationError: 1.3,
          minRegionArea: 8, mergeRegionArea: 20, maxVertsPerPoly: 6,
          detailSampleDist: 6, detailSampleMaxError: 1,
          bounds: [[-46, -1, -46], [46, 7, 46]],
        });
        meshes.forEach((m) => m.geometry.dispose());
        if (!success || !navMesh) return;
        if (crowd) crowd.destroy();
        if (navMeshObj) navMeshObj.destroy();
        navMeshObj = navMesh;
        crowd = new Crowd(navMesh, { maxAgents: 48, maxAgentRadius: 1 });
        for (const z of zombies) { z.agent = null; attachAgent(z, false); }
        if (boss) { boss.agent = null; attachAgent(boss, true); }
      } catch {
        crowd = null; // segue no modo leve
      }
    };
    void initNavOnce()
      .then(() => {
        navReady = true;
        if (lastState && !disposed) rebuildNavMesh(lastState);
      })
      .catch(() => { navReady = false; });

    const makeZombie = (bossZombie = false): Zombie => {
      const approach = stateRef.current?.wave?.angle ?? GATE_ANGLE;
      const angle = approach + (Math.random() - 0.5) * (bossZombie ? 0.6 : 2.6);
      const r = wallR + (bossZombie ? 17 : 5 + Math.random() * 6);
      const fig = buildFigure(null, { zombie: true, boss: bossZombie, seed: zombieSeed++ * 131 });
      scene.add(fig.group);
      const z: Zombie = {
        x: Math.cos(angle) * r, z: Math.sin(angle) * r, angle,
        heading: Math.atan2(-Math.cos(angle), -Math.sin(angle)),
        phase: Math.random() * 9,
        speed: (1.3 + Math.random() * 0.55) * (bossZombie ? 0.52 : 1),
        dead: 0, fig, agent: null, targetKey: "", hitTimer: Math.random() * 0.8,
      };
      attachAgent(z, bossZombie);
      return z;
    };

    const updateZombies = (s: GameState, dt: number) => {
      const wave = s.phase === "noite" ? s.wave : null;
      const desired = wave ? Math.min(wave.alive, 38) : 0;
      const alive = zombies.filter((z) => z.dead === 0);
      if (alive.length < desired) {
        const toSpawn = Math.min(desired - alive.length, 3);
        for (let i = 0; i < toSpawn; i++) zombies.push(makeZombie());
      } else if (alive.length > desired) {
        let excess = alive.length - desired;
        for (const z of zombies) {
          if (excess <= 0) break;
          if (z.dead === 0) {
            z.dead = 0.001;
            excess--;
            detachAgent(z);
            spawnParticles(z.x, 1.2, z.z, 8, "#8fe388", 1.8, 5.5);
            spawnDebris(z.x, 1.0, z.z, 5, "#6d8a52", 1.7);
          }
        }
      }
      const breached = s.wallHp <= 0;
      const targetOf = (z: Zombie, isBoss: boolean) => {
        if (!breached) {
          const r = wallR + (isBoss ? 2.6 : 1.15);
          return { x: Math.cos(z.angle) * r, z: Math.sin(z.angle) * r, key: `wall:${z.angle.toFixed(2)}` };
        }
        const r = isBoss ? 6 : 3 + seeded(z.angle * 10) * 8;
        return { x: Math.cos(z.angle) * r, z: Math.sin(z.angle) * r, key: `city:${z.angle.toFixed(2)}` };
      };
      // modo leve (sem navmesh): direção + separação + desvio de prédios,
      // e pelo portão quando a muralha cai
      const steerFallback = (z: Zombie, isBoss: boolean, tx: number, tz: number) => {
        let gx = tx, gz = tz;
        const distCenter = Math.hypot(z.x, z.z);
        if (breached && distCenter > wallR + 0.6) {
          const gateOut = { x: 0, z: wallR + 2.4 };
          if (Math.hypot(z.x - gateOut.x, z.z - gateOut.z) > 1.6) { gx = gateOut.x; gz = gateOut.z; }
          else { gx = 0; gz = wallR - 2.6; }
        }
        let vx = gx - z.x, vz = gz - z.z;
        const gd = Math.hypot(vx, vz) || 1;
        vx /= gd; vz /= gd;
        for (const other of zombies) {
          if (other === z || other.dead > 0) continue;
          const dx = z.x - other.x, dz = z.z - other.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.01 && d < 1.15) { vx += (dx / d) * (1.15 - d) * 1.6; vz += (dz / d) * (1.15 - d) * 1.6; }
        }
        if (distCenter < wallR) {
          for (const b of s.buildings) {
            const pos = plotPosition(b.plot);
            const dx = z.x - pos.x, dz = z.z - pos.z;
            const d = Math.hypot(dx, dz);
            if (d > 0.01 && d < 3.1) { vx += (dx / d) * (3.1 - d) * 1.3; vz += (dz / d) * (3.1 - d) * 1.3; }
          }
          const dw = Math.hypot(z.x, z.z);
          if (dw > 0.01 && dw < 2.2) { vx += (z.x / dw) * (2.2 - dw); vz += (z.z / dw) * (2.2 - dw); }
        }
        const vl = Math.hypot(vx, vz) || 1;
        const arrive = clamp(gd / 1.4, 0.25, 1);
        z.x += (vx / vl) * z.speed * arrive * dt + Math.sin(time * 1.7 + z.phase) * dt * 0.16;
        z.z += (vz / vl) * z.speed * arrive * dt + Math.cos(time * 1.5 + z.phase) * dt * 0.16;
        if (!breached) { // muralha de pé: ninguém atravessa
          const d = Math.hypot(z.x, z.z);
          const minR = wallR + (isBoss ? 2.2 : 0.95);
          if (d < minR && d > 0.01) { z.x *= minR / d; z.z *= minR / d; }
        }
        z.heading = Math.atan2(vx, vz);
        return gd;
      };
      const stepZombie = (z: Zombie, isBoss: boolean) => {
        if (z.dead > 0) {
          z.dead += dt;
        } else {
          const target = targetOf(z, isBoss);
          let distToTarget = Math.hypot(target.x - z.x, target.z - z.z);
          if (crowd) {
            if (!z.agent) attachAgent(z, isBoss);
            if (z.agent) {
              if (z.targetKey !== target.key) {
                z.targetKey = target.key;
                z.agent.requestMoveTarget({ x: target.x, y: 0, z: target.z });
              }
              const pos = z.agent.position();
              const vel = z.agent.velocity();
              const moved = Math.hypot(pos.x - z.x, pos.z - z.z);
              z.x = pos.x;
              z.z = pos.z;
              distToTarget = Math.hypot(target.x - z.x, target.z - z.z);
              if (Math.hypot(vel.x, vel.z) > 0.12) z.heading = Math.atan2(vel.x, vel.z);
              else if (distToTarget < 2.2) z.heading = Math.atan2(target.x - z.x, target.z - z.z);
              z.phase += dt * (moved > dt * 0.25 ? (isBoss ? 4.6 : 6.2) : 7.5);
            } else {
              distToTarget = steerFallback(z, isBoss, target.x, target.z);
              z.phase += dt * (distToTarget > 0.6 ? (isBoss ? 4.6 : 6.2) : 7.5);
            }
          } else {
            distToTarget = steerFallback(z, isBoss, target.x, target.z);
            z.phase += dt * (distToTarget > 0.6 ? (isBoss ? 4.6 : 6.2) : 7.5);
          }
          // chegou: bate na muralha (ou no que estiver na frente)
          if (distToTarget < (isBoss ? 1.6 : 0.85)) {
            z.hitTimer -= dt;
            if (z.hitTimer <= 0) {
              z.hitTimer = 0.55 + Math.random() * 0.9;
              const hx = z.x + Math.sin(z.heading) * 0.55;
              const hz = z.z + Math.cos(z.heading) * 0.55;
              spawnParticles(hx, isBoss ? 1.7 : 0.9, hz, isBoss ? 9 : 4, breached ? "#c9a878" : "#9aa0a6", 1.9, 7);
              spawnDebris(hx, isBoss ? 1.6 : 0.9, hz, isBoss ? 7 : 3, breached ? "#8a7a5c" : "#8d9299", 2.0);
              if (isBoss) spawnParticles(z.x, 0.3, z.z, 5, "#7a6248", 1.6, 9);
            }
          }
        }
        z.fig.group.position.x = z.x;
        z.fig.group.position.z = z.z;
        z.fig.group.rotation.y = z.heading;
        poseFigure(z.fig, z.phase, z.dead === 0, time, z.dead, z.angle * 10);
      };
      // a multidão anda uma vez por quadro, antes de ler as posições
      if (crowd) {
        try { crowd.update(Math.min(dt, 0.05)); } catch { crowd = null; }
      }
      for (const z of zombies) stepZombie(z, false);
      zombies = zombies.filter((z) => {
        if (z.dead >= 2.6) {
          detachAgent(z);
          scene.remove(z.fig.group);
          disposeFigure(z.fig);
          return false;
        }
        return true;
      });
      if (wave && wave.bossHp > 0) {
        if (!boss) boss = makeZombie(true);
        stepZombie(boss, true);
        // barra de vida do Colosso
        const pct = clamp(wave.bossHp / Math.max(1, wave.bossMaxHp), 0, 1);
        let bar = boss.fig.group.getObjectByName("bossBar") as THREE.Group | undefined;
        if (!bar) {
          bar = new THREE.Group();
          bar.name = "bossBar";
          const bg = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.16, 0.05),
            new THREE.MeshBasicMaterial({ color: "#2a0f14" }));
          const fg = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.1, 0.06),
            new THREE.MeshBasicMaterial({ color: "#c04dff" }));
          fg.name = "bossBarFg";
          bar.add(bg, fg);
          bar.position.y = 2.05;
          boss.fig.group.add(bar);
        }
        bar.rotation.y = cam.az - boss.heading;
        const fg = bar.getObjectByName("bossBarFg") as THREE.Mesh;
        fg.scale.x = Math.max(0.001, pct);
        fg.position.x = -(1 - pct) * 0.81;
      } else if (boss) {
        if (boss.dead === 0) {
          boss.dead = 0.001;
          detachAgent(boss);
          spawnParticles(boss.x, 2.8, boss.z, 44, "#8fe388", 3.6, 9);
          spawnParticles(boss.x, 2.4, boss.z, 26, "#f5b942", 2.8, 7);
          spawnParticles(boss.x, 1.2, boss.z, 22, "#c04dff", 2.4, 10);
          spawnDebris(boss.x, 2.2, boss.z, 26, "#7a5a8a", 3.4);
          spawnDebris(boss.x, 1.4, boss.z, 16, "#6d8a52", 2.6);
        }
        stepZombie(boss, true);
        if (boss.dead > 3) {
          scene.remove(boss.fig.group);
          disposeFigure(boss.fig);
          boss = null;
        }
      }
      // torres atirando
      fireTimer -= dt;
      shootSoundTimer -= dt;
      const towers = s.buildings.filter((b) => b.type === "torre" || b.type === "quartel");
      const targets = zombies.filter((z) => z.dead === 0);
      if (wave && towers.length && targets.length && fireTimer <= 0) {
        fireTimer = clamp(0.85 / towers.length, 0.14, 0.8);
        const tower = towers[Math.floor(Math.random() * towers.length)];
        const target = targets[Math.floor(Math.random() * targets.length)];
        if (tower && target) {
          const p = plotPosition(tower.plot);
          const from = new THREE.Vector3(p.x, tower.type === "torre" ? 6.6 : 3.5, p.z);
          const to = new THREE.Vector3(target.x, 1.25, target.z);
          const mesh = new THREE.Mesh(tracerGeo, tracerMat.clone());
          const mid = from.clone().add(to).multiplyScalar(0.5);
          mesh.position.copy(mid);
          mesh.scale.y = from.distanceTo(to);
          mesh.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            to.clone().sub(from).normalize(),
          );
          scene.add(mesh);
          tracers.push({ mesh, life: 0.12 });
          spawnParticles(from.x, from.y, from.z, 2, "#f5b942", 0.7, 4.5, 0);
          spawnParticles(target.x, 1.25, target.z, 4, "#8fe388", 1.6, 4.5);
          spawnDebris(target.x, 1.25, target.z, 2, "#6d8a52", 1.4);
          if (shootSoundTimer <= 0) {
            shootSoundTimer = 0.34;
            onShootRef.current?.();
          }
        }
      }
    };

    const syncWorld = (s: GameState) => {
      const tier = cityTier(s);
      // prédios
      const bSig = s.buildings.map((b) => `${b.id}:${b.type}:${b.level}:${Math.floor(b.hp / 25)}:${b.plot}`).join("|");
      if (bSig !== buildingsSig) {
        buildingsSig = bSig;
        for (const child of [...buildingsGroup.children]) {
          buildingsGroup.remove(child);
          disposeGroup(child as THREE.Group);
        }
        buildingFx = { spinners: [], flags: [], glows: [], cones: [] };
        for (const b of s.buildings) buildingsGroup.add(buildBuilding(b, mats, buildingFx));
        mergeAcross(buildingsGroup, new Set<THREE.Object3D>([...buildingFx.spinners, ...buildingFx.flags, ...buildingFx.cones]));
        withSnow(buildingsGroup);
      }
      // terrenos
      const occupied = new Set(s.buildings.map((b) => b.plot));
      const pSig = `${tier.plots}:${s.buildings.map((b) => `${b.plot}${b.type}`).sort().join(",")}`;
      if (pSig !== plotsSig) {
        plotsSig = pSig;
        for (const child of [...plotsGroup.children]) {
          plotsGroup.remove(child);
          disposeGroup(child as THREE.Group);
        }
        markers.length = 0;
        for (let plot = 0; plot < tier.plots; plot++) {
          const p = plotPosition(plot);
          const pad = new THREE.Group();
          pad.position.set(p.x, 0, p.z);
          pad.rotation.y = Math.atan2(-p.x, -p.z);
          const isOcc = occupied.has(plot);
          const occBuilding = s.buildings.find((b) => b.plot === plot);
          const districtMat = occBuilding
            ? mats.own(`chao:${DISTRICT_OF[occBuilding.type]}`, () => new THREE.MeshStandardMaterial({
                map: tiled(tex.stone, 1.6),
                ...pbrMaps(tex, "stone", 1.6),
                color: new THREE.Color(DISTRICT_COLOR[DISTRICT_OF[occBuilding.type]]).lerp(new THREE.Color("#8a7f6d"), 0.62),
                roughness: 1,
              }))
            : null;
          if (districtMat) {
            box(pad, mats.stone, 0, 0.06, 0, 4.75, 0.12, 4.75, { cast: false });
            box(pad, districtMat, 0, 0.13, 0, 4.4, 0.05, 4.4, { cast: false });
          } else {
            box(pad, mats.dirt, 0, 0.03, 0, 4.3, 0.06, 4.3, { cast: false });
          }
          if (!isOcc) {
            for (const [cx, cz] of [[-2.18, -2.18], [2.18, -2.18], [-2.18, 2.18], [2.18, 2.18]] as const) {
              box(pad, mats.wood, cx, 0.32, cz, 0.12, 0.64, 0.12);
            }
            for (const e of [-2.18, 2.18]) { // barbante de obra
              box(pad, mats.white, 0, 0.5, e, 4.36, 0.03, 0.03, { cast: false });
              box(pad, mats.white, e, 0.5, 0, 0.03, 0.03, 4.36, { cast: false });
            }
            cyl(pad, mats.metal, 0, 0.6, 0, 0.045, 0.045, 1.2, {}, 8);
            const marker = new THREE.Group();
            box(marker, mats.buildSign, 0, 0, 0, 0.78, 0.78, 0.05, { rz: Math.PI / 4 });
            marker.position.y = 1.55;
            pad.add(marker);
            markers.push({ group: marker, plot });
          }
          mergeStaticChildren(pad);
          plotsGroup.add(pad);
        }
        mergeAcross(plotsGroup);
        withSnow(plotsGroup, 0.6);
        // árvores internas nos cantos livres
        const tSig = `${tier.plots}:${pSig}`;
        if (tSig !== innerTreesSig) {
          innerTreesSig = tSig;
          for (const child of [...innerTrees.children]) {
            innerTrees.remove(child);
            disposeGroup(child as THREE.Group);
          }
          for (let i = 0; i < 6; i++) {
            const a = i * 1.13 + 0.85;
            const r = wallRadiusFor(tier.plots) - 2.4;
            const x = Math.cos(a) * r, z = Math.sin(a) * r;
            if (s.buildings.some((b) => {
              const p = plotPosition(b.plot);
              return Math.hypot(p.x - x, p.z - z) < 3.9;
            })) continue;
            const tree = new THREE.Group();
            tree.position.set(x, 0, z);
            cyl(tree, mats.trunk, 0, 1.05, 0, 0.15, 0.24, 2.1, {}, 9);
            mergeStaticChildren(tree);
            const crown = new THREE.Mesh(canopyGeometry([[0, 2.9, 0, 1.15], [0.75, 2.4, 0.4, 0.8], [-0.7, 2.5, -0.35, 0.85]], 2), innerLeaf);
            put(tree, crown, 0, 0, 0, { ry: i * 1.9 });
            innerTrees.add(tree);
          }
          mergeAcross(innerTrees);
          withSnow(innerTrees);
        }
      }
      // muralha
      const muralhaLevels = s.buildings.filter((b) => b.type === "muralha").reduce((acc, b) => acc + b.level, 0);
      const wallPct = clamp(s.wallHp / Math.max(1, wallMax(s)), 0, 1);
      const wSig = `${muralhaLevels}:${Math.round(wallPct * 10)}`;
      if (wSig !== wallSig) {
        wallSig = wSig;
        if (wallGroup) {
          scene.remove(wallGroup);
          disposeGroup(wallGroup);
        }
        wallGlows.length = 0;
        wallCones.length = 0;
        // recolhe de novo brilhos e cones do portão (continuam na cena)
        gate.group.traverse((o) => {
          if (o instanceof THREE.Sprite) wallGlows.push(o);
          if (o instanceof THREE.Mesh && o.geometry === volConeGeo) wallCones.push(o);
        });
        const wallH = (2.45 + Math.min(1.8, muralhaLevels * 0.23)) * (0.45 + 0.55 * wallPct);
        wallGroup = buildWall(mats, wallH, wallPct, wallGlows, wallCones);
        mergeAcross(wallGroup);
        withSnow(wallGroup);
        scene.add(wallGroup);
      }
      caravan.visible = !!s.caravan;
      rebuildNavMesh(s);
    };

    const frame = (now: number) => {
      if (disposed) return;
      raf = requestAnimationFrame(frame);
      const rawDt = (now - last) / 1000;
      const dt = clamp(rawDt, 0.001, 0.05);
      last = now;
      time += dt;
      try {
        const s = stateRef.current;
        if (!s) return;
        lastState = s;
        // qualidade adaptativa no modo automático
        frameEma = frameEma * 0.94 + Math.min(rawDt * 1000, 80) * 0.06;
        if (++framesSinceQualityCheck > 90) {
          framesSinceQualityCheck = 0;
          if (qualityRef.current === "auto" && frameEma > 27 && qualityLevel < 2) qualityLevel++;
        }
        applyQuality();
        resize();

        if (!cam.interacted && !reducedMotion) cam.dAz += dt * 0.045;
        const k = Math.min(1, dt * 7);
        cam.az = lerp(cam.az, cam.dAz, k);
        cam.pol = lerp(cam.pol, cam.dPol, k);
        cam.dist = lerp(cam.dist, cam.dDist, k);
        cam.tx = lerp(cam.tx, cam.dTx, k);
        cam.tz = lerp(cam.tz, cam.dTz, k);
        cam.cine = lerp(cam.cine, cinematicRef.current ? 1 : 0, reducedMotion ? 1 : Math.min(1, dt * 1.7));
        if (cam.cine < 0.002) cam.cine = 0;
        const tall = lastH > lastW;
        const c = cam.cine;
        const vAz = lerp(cam.az, 0.42 + (reducedMotion ? 0 : Math.sin(time * 0.07) * 0.1), c);
        const vPol = lerp(cam.pol, 1.36, c);
        const vDist = lerp(cam.dist, (tall ? 56 : 44) + (wallR - 15.6) * 2.2, c);
        const vY = lerp(1.4, 5.2, c);
        camera.position.set(
          cam.tx + vDist * Math.sin(vAz) * Math.sin(vPol),
          vY + vDist * Math.cos(vPol),
          cam.tz + vDist * Math.cos(vAz) * Math.sin(vPol),
        );
        camera.lookAt(cam.tx, vY, cam.tz);
        // recorte deslocado: a cidade fica no meio do espaço livre da tela
        const ins = insetRef.current;
        const wantX = ((ins?.right ?? 0) - (ins?.left ?? 0)) / 2;
        const wantY = (ins?.bottom ?? 0) / 2;
        cam.ox = lerp(cam.ox, wantX, k);
        cam.oy = lerp(cam.oy, wantY, k);
        if (lastW && lastH) camera.setViewOffset(lastW, lastH, cam.ox, cam.oy, lastW, lastH);
        gate.sign.update(s.survivors.length, s.era);

        const tier = cityTier(s);
        wallR = lerp(wallR, wallRadiusFor(tier.plots), Math.min(1, dt * 0.7));
        syncWorld(s);
        syncFigures(s);
        if (wallGroup) {
          const sc = wallR / 15.6;
          wallGroup.scale.set(sc, 1, sc);
        }
        gate.group.position.set(Math.cos(GATE_ANGLE) * wallR, 0, Math.sin(GATE_ANGLE) * wallR);
        gate.group.rotation.y = Math.atan2(Math.cos(GATE_ANGLE), Math.sin(GATE_ANGLE));
        const hordeAt = hordeApproachAngle(s.day);
        hordeSign.position.set(Math.cos(hordeAt) * (wallR + 4), 0, Math.sin(hordeAt) * (wallR + 4));
        hordeSign.rotation.y = vAz; // sempre legível, de qualquer ângulo da câmera
        hordeSign.visible = c < 0.5;
        gateLight.position.set(0, 3.9, wallR + 2.6);
        // caravana chegando pela estrada e entrando pelo portão
        if (s.caravan) {
          const key = `${s.caravan.merchant}:${s.day}`;
          if (key !== caravanKey) { caravanKey = key; caravanT = 0; }
          caravanT = Math.min(1, caravanT + dt / 7);
          const ease = 1 - Math.pow(1 - caravanT, 2);
          caravan.position.set(
            lerp(0.6, 3.4, ease),
            Math.abs(Math.sin(time * 7)) * 0.05 * (caravanT < 1 ? 1 : 0),
            lerp(wallR + 21, wallR - 3.6, ease),
          );
          caravan.rotation.y = lerp(Math.PI, Math.PI + 0.5, ease);
        } else {
          caravanKey = "";
        }
        const targetOpen = s.phase === "dia" || caravanT < 1 || s.wallHp <= 0 ? 0.9 : 0.06;
        gateOpen = lerp(gateOpen, targetOpen, Math.min(1, dt * 1.6));
        gate.doorL.rotation.y = gateOpen;
        gate.doorR.rotation.y = -gateOpen;

        // ciclo dia/noite + clima
        let night = 0;
        let sunT = 0.5;
        if (s.phase === "dia") {
          sunT = clamp(s.phaseT / DAY_SECS, 0, 1);
          night = sunT < 0.09 ? 1 - sunT / 0.09 : sunT > 0.88 ? ((sunT - 0.88) / 0.12) * 0.78 : 0;
        } else {
          const t = clamp(s.phaseT / NIGHT_SECS, 0, 1);
          night = t < 0.1 ? 0.78 + (t / 0.1) * 0.22 : t > 0.9 ? 1 - ((t - 0.9) / 0.1) * 0.4 : 1;
          sunT = 1;
        }
        let dusk = s.phase === "dia"
          ? clamp(1 - Math.abs(sunT - 0.96) / 0.15, 0, 1) + clamp(1 - Math.abs(sunT - 0.03) / 0.1, 0, 1) * 0.7
          : 0;
        if (c > 0) { // a tela inicial é sempre no último sol do dia
          night = lerp(night, 0.34, c);
          sunT = lerp(sunT, 0.95, c);
          dusk = lerp(dusk, 1, c);
        }
        const weather = weatherOfDay(s.day);
        const overcast = (weather === "chuva" ? 0.72 : weather === "neblina" ? 0.55 : weather === "poeira" ? 0.35 : 0) * (1 - c * 0.7);
        const bloodMoon = seasonOf(s.day).id === "lua-sangue";
        const sunAngle = Math.PI * (0.1 + 0.8 * sunT);
        const sunDir = new THREE.Vector3(Math.cos(sunAngle), Math.sin(sunAngle) * 0.92 + 0.16, 0.42).normalize();
        const moonDir = new THREE.Vector3(-0.45, 0.78, -0.35).normalize();
        const lightDir = sunDir.clone().lerp(moonDir, clamp(night * 1.15, 0, 1)).normalize();
        sun.position.copy(lightDir).multiplyScalar(85);
        sun.color.copy(new THREE.Color("#fff1d6"))
          .lerp(new THREE.Color("#ff9a4d"), clamp(dusk, 0, 1))
          .lerp(new THREE.Color("#8fb2e8"), night)
          .lerp(new THREE.Color("#ff5a45"), bloodMoon ? night * 0.6 : 0);
        sun.intensity = lerp(3.1, 1.15, night) * (1 - overcast * 0.55);
        hemi.color.copy(new THREE.Color("#bcd8ea")).lerp(new THREE.Color(bloodMoon ? "#7a4658" : "#4a608f"), night);
        hemi.groundColor.copy(new THREE.Color("#6d5f43")).lerp(new THREE.Color("#28324a"), night);
        hemi.intensity = lerp(1.05, 0.75, night) * (effLevel < 2 ? 1 : lerp(1.5, 3.4, night)) * (1 - overcast * 0.2);
        scene.environmentIntensity = lerp(0.42, 0.16, night);
        for (const m of env.ruinMats) m.emissiveIntensity = night * 1.1;
        gate.signMat.emissiveIntensity = 0.08 + night * 0.3;
        gate.signMat.color.setScalar(lerp(1, 0.4, night)); // o lampião não pode apagar as letras
        renderer.toneMappingExposure = lerp(1.12, 0.92, night) * (1 - overcast * 0.12) * (1 - snowAmount.value * (1 - night) * 0.2) // neve reflete demais
          * (effLevel < 2 ? 1 : lerp(1, 1.75, night)); // no econômico não há luz rebatida: compensa na exposição

        const skyTop = new THREE.Color("#4f93cc")
          .lerp(new THREE.Color("#7a6a9e"), clamp(dusk, 0, 1) * 0.7)
          .lerp(new THREE.Color(bloodMoon ? "#2a0d18" : "#0a1428"), night)
          .lerp(new THREE.Color("#6d7d8c"), overcast * (1 - night) * 0.75);
        const skyHorizon = new THREE.Color("#d9e4da")
          .lerp(new THREE.Color("#f0a35e"), clamp(dusk, 0, 1) * 0.85)
          .lerp(new THREE.Color(bloodMoon ? "#4a1c26" : "#16233c"), night)
          .lerp(new THREE.Color("#9aa5a8"), overcast * (1 - night) * 0.7)
          .lerp(new THREE.Color("#c9a878"), weather === "poeira" ? 0.45 * (1 - night) : 0);
        skyUniforms.uTop.value.copy(skyTop);
        skyUniforms.uHorizon.value.copy(skyHorizon);
        skyUniforms.uSunDir.value.copy(sunDir);
        skyUniforms.uSunColor.value.copy(new THREE.Color("#ffd9a0").lerp(new THREE.Color("#ff8a3c"), clamp(dusk, 0, 1)));
        skyUniforms.uNight.value = night;
        skyUniforms.uTime.value = time;
        skyUniforms.uCover.value = overcast;
        windTime.value = reducedMotion ? 0 : time * (weather === "poeira" ? 2.2 : weather === "chuva" ? 1.5 : 1);
        const fog = scene.fog as THREE.Fog;
        fog.color.copy(skyHorizon);
        const fogNearBase = weather === "neblina" ? 50 : weather === "chuva" ? 58 : 70;
        const fogFarBase = weather === "neblina" ? 136 : weather === "chuva" ? 165 : 215;
        fog.near = fogNearBase - night * 16;
        fog.far = fogFarBase - night * 42;

        sunSprite.position.copy(sunDir).multiplyScalar(196);
        (sunSprite.material as THREE.SpriteMaterial).opacity = clamp(1 - night * 1.4, 0, 1) * (1 - overcast * 0.8);
        moon.position.copy(moonDir).multiplyScalar(196);
        (moon.material as THREE.MeshBasicMaterial).opacity = clamp(night * 1.3 - 0.15, 0, 1);
        (moon.material as THREE.MeshBasicMaterial).color.copy(
          new THREE.Color("#e8eef7").lerp(new THREE.Color("#ff4a3c"), bloodMoon ? 0.85 : 0),
        );
        moon.scale.setScalar(bloodMoon ? 1.35 : 1);
        moonGlow.position.copy(moon.position);
        (moonGlow.material as THREE.SpriteMaterial).opacity = night * (bloodMoon ? 0.85 : 0.5);
        (moonGlow.material as THREE.SpriteMaterial).color.copy(
          new THREE.Color("#b9cdea").lerp(new THREE.Color("#ff6a4a"), bloodMoon ? 0.9 : 0),
        );
        if (bloodMoon && night > 0.4) fog.color.lerp(new THREE.Color("#3a1620"), 0.45);
        if (seasonOf(s.day).id === "inverno") fog.color.lerp(new THREE.Color("#c8d6de"), 0.35 * (1 - night));
        starMat.opacity = clamp(night * 1.25 - 0.2, 0, 0.95) * (1 - overcast * 0.85);
        for (const cl of env.clouds) {
          cl.position.x += (cl.userData.speed as number) * dt * (weather === "poeira" ? 2.6 : 1);
          if (cl.position.x > 125) cl.position.x = -125;
          const cm = cl.material as THREE.SpriteMaterial;
          cm.color.copy(new THREE.Color("#f4f7f9")
            .lerp(new THREE.Color("#5d6672"), overcast * 0.85)
            .lerp(new THREE.Color("#1a2438"), night));
          cm.opacity = overcast * 0.5 * (1 - night * 0.45); // o céu já tem nuvens; estas só pesam no tempo fechado
        }

        // luzes acesas à noite: janelas quentes/frias, placas, holofotes
        mats.window.emissiveIntensity = night * 1.65;
        mats.windowCool.emissiveIntensity = night * 1.25;
        mats.windowPurple.emissiveIntensity = 0.55 + night * 1.15;
        mats.lamp.emissiveIntensity = 0.25 + night * 2.3 + Math.sin(time * 11) * 0.08 * night;
        mats.flame.emissiveIntensity = 1.0 + night * 1.9 + Math.sin(time * 9) * 0.3;
        mats.cross.emissiveIntensity = 0.35 + night * 1.35;
        mats.amber.emissiveIntensity = 0.45 + night * 1.1;
        mats.beacon.emissiveIntensity = Math.sin(time * 3.2) > 0 ? 2.2 : 0.2;
        plazaLight.intensity = night * 42;
        gateLight.intensity = night * 34;
        (env.plazaGlow.material as THREE.SpriteMaterial).opacity = night * 0.55;
        (env.wellWater.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.35 + night * 0.7;
        for (const glow of env.torchGlows) {
          (glow.material as THREE.SpriteMaterial).opacity = night * 0.5;
        }
        for (const glow of wallGlows) {
          (glow.material as THREE.SpriteMaterial).opacity = night * 0.55 + Math.sin(time * 8 + glow.position.x) * 0.06;
        }
        for (const glow of buildingFx.glows) {
          const base = (glow.userData.baseOpacity as number) ?? 0;
          (glow.material as THREE.SpriteMaterial).opacity = Math.max(base * (0.5 + night), night * 0.5);
        }
        const murk = weather === "neblina" ? 1 : weather === "chuva" ? 0.75 : 0;
        // cones de luz: aparecem à noite, engrossam um pouco na
        // neblina/chuva — sempre translúcidos, sem lavar a cena
        const volOpacity = effLevel === 0
          ? clamp(night, 0, 1) * (0.055 + murk * 0.05) + clamp(dusk, 0, 1) * 0.015
          : 0;
        mats.volWarm.uniforms.uOpacity!.value = volOpacity;
        mats.volCool.uniforms.uOpacity!.value = volOpacity * 0.85;
        const showCones = effLevel === 0 && volOpacity > 0.004;
        for (const cone of env.cones) cone.visible = showCones;
        for (const cone of wallCones) cone.visible = showCones;
        for (const cone of buildingFx.cones) cone.visible = showCones;
        // chão molhado: molha rápido na chuva, seca devagar depois
        const wetTarget = weather === "chuva" ? 1 : weather === "neblina" ? 0.4 : 0;
        wetness += (wetTarget - wetness) * Math.min(1, dt * (wetTarget > wetness ? 0.35 : 0.045));
        env.roadMat.roughness = lerp(1, 0.3, wetness);
        env.plazaMat.roughness = lerp(1, 0.42, wetness);
        env.pathMat.roughness = lerp(1, 0.55, wetness);
        env.innerMat.color.setScalar(lerp(1, 0.72, wetness));
        env.groundMat.color.setScalar(lerp(1, 0.8, wetness));
        env.puddles.visible = effLevel < 2 && wetness > 0.04; // seco não tem poça
        env.puddleMat.opacity = wetness * 0.7;
        env.puddleMat.emissiveIntensity = 0.25 + night * 0.55 + wetness * 0.3;
        env.streakMat.opacity = night * (0.1 + wetness * 0.5);
        // névoa baixa derivando
        const mistOpacity = (weather === "neblina" ? 0.3 : weather === "chuva" ? 0.16 : 0.05) * (0.45 + night * 0.55);
        for (const m of env.mist) {
          m.position.x += (m.userData.speed as number) * dt;
          if (m.position.x > 62) m.position.x = -62;
          (m.material as THREE.SpriteMaterial).opacity = mistOpacity;
          (m.material as THREE.SpriteMaterial).color.copy(
            new THREE.Color("#cfdce8").lerp(new THREE.Color("#5a6c84"), night),
          );
        }
        // bloom contido de dia, presente à noite
        bloom.strength = (lerp(0.16, 0.55, night) + clamp(dusk, 0, 1) * 0.1) * (1 - snowAmount.value * (1 - night) * 0.9);
        bloom.threshold = lerp(0.92, 0.7, night);
        // correção de cor por fase/clima/estação (suave, sem estourar a UI)
        const seasonId = seasonOf(s.day).id;
        const snowTarget = seasonId === "inverno" ? 1 : 0;
        snowAmount.value = time < 0.5 ? snowTarget : lerp(snowAmount.value, snowTarget, Math.min(1, dt * 0.25));
        env.flowers.visible = snowAmount.value < 0.5;
        let sat = lerp(1.07, 0.94, night) + clamp(dusk, 0, 1) * 0.06;
        let con = lerp(1.03, 1.08, night);
        const tint = new THREE.Vector3(
          lerp(1.03, 0.94, night) + clamp(dusk, 0, 1) * 0.05,
          lerp(1.0, 0.98, night),
          lerp(0.95, 1.12, night) - clamp(dusk, 0, 1) * 0.05,
        );
        if (weather === "chuva") { sat *= 0.86; con *= 0.98; tint.z *= 1.05; }
        if (weather === "neblina") { sat *= 0.88; con *= 0.97; }
        if (weather === "poeira") { sat *= 0.94; tint.x *= 1.07; tint.y *= 0.98; tint.z *= 0.86; }
        if (seasonId === "lua-sangue") { sat *= 1.04; tint.x *= 1.1 * (0.4 + night * 0.6); tint.y *= 0.92; tint.z *= 0.94; }
        if (seasonId === "inverno") { sat *= 0.92; tint.x *= 0.97; tint.z *= 1.06; }
        if (seasonId === "feira") { sat *= 1.04; }
        const gu = gradePass.uniforms;
        const gk = Math.min(1, dt * 1.6);
        gu.uSaturation!.value = lerp(gu.uSaturation!.value as number, sat, gk);
        gu.uContrast!.value = lerp(gu.uContrast!.value as number, con, gk);
        gu.uVignette!.value = lerp(gu.uVignette!.value as number, lerp(0.1, 0.24, night), gk);
        (gu.uTint!.value as THREE.Vector3).lerp(tint, gk);
        frameNight = night;
        for (const spinner of buildingFx.spinners) spinner.rotation.z += dt * 4.2;
        for (const flag of buildingFx.flags) flag.rotation.y = Math.sin(time * 2.4 + flag.position.x) * 0.3;
        for (const marker of markers) {
          marker.group.rotation.y = vAz - (marker.group.parent?.rotation.y ?? 0); // sempre de frente
          const sel = selectedRef.current === marker.plot;
          marker.group.scale.setScalar(sel ? 1.3 : 1);
        }
        const sel = selectedRef.current;
        if (sel !== null && sel < tier.plots) {
          const p = plotPosition(sel);
          selRing.visible = selBeam.visible = true;
          selRing.position.x = p.x;
          selRing.position.z = p.z;
          const pulse = 1 + Math.sin(time * 4.2) * 0.045;
          selRing.scale.set(pulse, pulse, 1);
          selBeam.position.x = p.x;
          selBeam.position.z = p.z;
        } else {
          selRing.visible = selBeam.visible = false;
        }
        const caravanMarker = caravan.getObjectByName("caravanMarker");
        if (caravanMarker) caravanMarker.position.y = 2.55 + Math.sin(time * 2.6) * 0.1;

        updateAgents(s, dt, s.phase === "noite");
        updateZombies(s, dt);

        // ruído visível: anéis sonoros dos prédios barulhentos (chuva abafa)
        noiseTimer -= dt;
        if (noiseTimer <= 0) {
          noiseTimer = 0.55;
          noiseValue = noiseLevel(s).value;
          if (s.phase === "dia" && noiseValue >= 28 && noiseRings.length < 16) {
            const noisy = s.buildings.filter((b) => ["oficina", "serraria", "gerador", "mercado"].includes(b.type));
            const src = noisy[Math.floor(Math.random() * noisy.length)];
            if (src) {
              const p = plotPosition(src.plot);
              const mesh = new THREE.Mesh(noiseRingGeo, new THREE.MeshBasicMaterial({
                color: noiseValue >= 70 ? "#ff9a5a" : "#ffd98a", transparent: true, opacity: 0.4,
                blending: THREE.AdditiveBlending, depthWrite: false,
              }));
              mesh.rotation.x = Math.PI / 2;
              mesh.position.set(p.x, 1.6, p.z);
              scene.add(mesh);
              noiseRings.push({ mesh, life: 0 });
            }
          }
        }
        for (let i = noiseRings.length - 1; i >= 0; i--) {
          const ring = noiseRings[i];
          if (!ring) continue;
          ring.life += dt;
          const scale = 1 + ring.life * (2.2 + noiseValue / 28);
          ring.mesh.scale.set(scale, scale, 1);
          ring.mesh.position.y = 1.6 + ring.life * 0.7;
          (ring.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.4 * (1 - ring.life / 1.9));
          if (ring.life >= 1.9) {
            scene.remove(ring.mesh);
            (ring.mesh.material as THREE.Material).dispose();
            noiseRings.splice(i, 1);
          }
        }

        // fumaça de chaminés e prédios danificados
        smokeTimer -= dt;
        if (smokeTimer <= 0) {
          smokeTimer = 0.24;
          for (const b of s.buildings) {
            const p = plotPosition(b.plot);
            if (b.hp < 55 && Math.random() < 0.85) {
              spawnParticles(p.x, 3.4, p.z, 1, "#3c3f45", 0.32, 13, 1.5, 0.5);
              if (b.hp < 32) { // pegando fogo: chamas e brasas subindo
                spawnParticles(p.x + (Math.random() - 0.5) * 1.6, 2.2, p.z + (Math.random() - 0.5) * 1.6, 2, "#ff8a3c", 0.5, 8, 2.2, 0.85);
                spawnParticles(p.x, 2.8, p.z, 1, "#ffc46b", 0.35, 4, 2.8, 0.9);
              }
            } else if ((b.type === "casa" || b.type === "taverna" || b.type === "oficina") && Math.random() < 0.6) {
              spawnParticles(p.x + 0.8, 4.3, p.z - 0.4, 1, "#cfd6dd", 0.2, 11, 1.25, 0.42);
            }
          }
          if (frameNight > 0.5 && Math.random() < 0.7) { // brasas dos lampiões da praça
            const a = Math.floor(Math.random() * 6) / 6 * Math.PI * 2 + 0.6;
            spawnParticles(Math.cos(a) * 5.1, 2.9, Math.sin(a) * 5.1, 1, "#ffc46b", 0.22, 3.2, 0.7, 0.8);
          }
        }
        for (let i = particles.length - 1; i >= 0; i--) {
          const pt = particles[i];
          if (!pt) continue;
          pt.life += dt;
          pt.vy += pt.gravity * dt;
          pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.z += pt.vz * dt;
          if (pt.y < 0.08) {
            pt.y = 0.08;
            pt.vy = pt.gravity < 0 && pt.vy < -1.2 ? -pt.vy * 0.38 : 0;
            pt.vx *= 0.7; pt.vz *= 0.7;
          }
          if (pt.life >= pt.maxLife) particles.splice(i, 1);
        }
        particles.forEach((pt, i) => {
          pPos[i * 3] = pt.x; pPos[i * 3 + 1] = pt.y; pPos[i * 3 + 2] = pt.z;
          pCol[i * 3] = pt.r; pCol[i * 3 + 1] = pt.g; pCol[i * 3 + 2] = pt.b;
          pSize[i] = pt.size;
          pAlpha[i] = pt.alpha * (1 - pt.life / pt.maxLife);
        });
        updateDebris(dt);
        pGeo.setDrawRange(0, particles.length);
        pPosAttr.needsUpdate = true;
        pColAttr.needsUpdate = true;
        pSizeAttr.needsUpdate = true;
        pAlphaAttr.needsUpdate = true;

        for (let i = tracers.length - 1; i >= 0; i--) {
          const tr = tracers[i];
          if (!tr) continue;
          tr.life -= dt;
          (tr.mesh.material as THREE.MeshBasicMaterial).opacity = clamp(tr.life / 0.12, 0, 1);
          if (tr.life <= 0) {
            scene.remove(tr.mesh);
            (tr.mesh.material as THREE.Material).dispose();
            tracers.splice(i, 1);
          }
        }

        // clima em partículas
        rain.visible = weather === "chuva";
        if (rain.visible) {
          rainDrops.forEach((d, i) => {
            d.y -= d.v * dt;
            d.x += dt * 2.2;
            if (d.y < 0) { d.y = 26 + Math.random() * 6; d.x = (Math.random() - 0.5) * 76; d.z = (Math.random() - 0.5) * 76; }
            rainPos[i * 6] = d.x; rainPos[i * 6 + 1] = d.y; rainPos[i * 6 + 2] = d.z;
            rainPos[i * 6 + 3] = d.x - 0.09; rainPos[i * 6 + 4] = d.y + 0.85; rainPos[i * 6 + 5] = d.z;
          });
          rainPosAttr.needsUpdate = true;
        }
        const winter = seasonOf(s.day).id === "inverno";
        dust.visible = weather === "poeira" || winter;
        (dust.material as THREE.PointsMaterial).color.copy(new THREE.Color(winter ? "#eef4f8" : "#d8b98a"));
        (dust.material as THREE.PointsMaterial).opacity = winter ? 0.85 : 0.5;
        if (dust.visible && winter) {
          for (let i = 0; i < 320; i++) {
            dustPos[i * 3] = ((dustPos[i * 3] ?? 0) + dt * 1.1 + Math.sin(time + i) * dt * 0.7 + 42) % 84 - 42;
            const y = (dustPos[i * 3 + 1] ?? 0) - dt * (1.1 + (i % 5) * 0.22);
            dustPos[i * 3 + 1] = y < 0.1 ? 8.5 : y;
          }
          dustPosAttr.needsUpdate = true;
        } else if (dust.visible) {
          for (let i = 0; i < 320; i++) {
            dustPos[i * 3] = ((dustPos[i * 3] ?? 0) + dt * 7 + 42) % 84 - 42;
            dustPos[i * 3 + 1] = 0.4 + Math.abs(Math.sin(time * 0.9 + i)) * 5.5;
          }
          dustPosAttr.needsUpdate = true;
        }
        (motes.material as THREE.PointsMaterial).opacity = night * (0.35 + murk * 0.45);
        if (night > 0.05 && effLevel === 0) {
          for (let i = 0; i < MOTE_N; i++) {
            const seed = moteSeeds[i] ?? 0;
            motePos[i * 3] = (motePos[i * 3] ?? 0) + Math.sin(time * 0.4 + seed) * dt * 0.14;
            motePos[i * 3 + 1] = 0.3 + ((seed * 0.37 + time * 0.05) % 3.1);
            motePos[i * 3 + 2] = (motePos[i * 3 + 2] ?? 0) + Math.cos(time * 0.33 + seed * 1.7) * dt * 0.14;
          }
          motePosAttr.needsUpdate = true;
        }
        (fireflies.material as THREE.PointsMaterial).opacity = night > 0.45 ? (night - 0.45) * 1.5 : 0;
        if (night > 0.45) {
          for (let i = 0; i < 30; i++) {
            const a = seeded(i * 17) * Math.PI * 2 + time * (0.05 + seeded(i) * 0.08);
            const r = 4 + seeded(i * 31) * (wallR - 3);
            fireflyPos[i * 3] = Math.cos(a) * r;
            fireflyPos[i * 3 + 1] = 0.9 + Math.sin(time * 1.7 + i * 2.4) * 0.55 + seeded(i * 7) * 1.5;
            fireflyPos[i * 3 + 2] = Math.sin(a) * r;
          }
          fireflyPosAttr.needsUpdate = true;
        }

        if (effLevel < 2) composer.render();
        else renderer.render(scene, camera);
      } catch (e) {
        console.error("Erro no quadro 3D:", e);
      }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      controlsRef.current = null;
      if (crowd) { try { crowd.destroy(); } catch { /* já destruído */ } crowd = null; }
      if (navMeshObj) { try { navMeshObj.destroy(); } catch { /* já destruído */ } navMeshObj = null; }
      for (const a of agents.values()) disposeFigure(a.fig);
      for (const z of zombies) disposeFigure(z.fig);
      if (boss) disposeFigure(boss.fig);
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh && o.geometry !== prismGeo) o.geometry.dispose();
      });
      composer.dispose();
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (glError) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#0a1122] px-6 text-center">
        <p className="font-display text-lg font-bold text-white">O 3D não abriu neste aparelho</p>
        <p className="max-w-xs text-sm text-white/70">{glError}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="font-display rounded-lg bg-[var(--accent)] px-5 py-2.5 font-bold text-[var(--on-accent)]"
        >
          Tentar de novo
        </button>
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      className="block h-full w-full touch-none select-none"
      aria-label="Cidade 3D: arraste para girar a câmera, pinçe para aproximar e toque num prédio ou terreno para selecionar"
      role="img"
    />
  );
}
