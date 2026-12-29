// Aparência de cada morador, sorteada a partir do id, do nome e da profissão:
// a mesma pessoa tem sempre a mesma cara. A figura 3D e o retrato usam estes
// dados, e as testemunhas também: "viram alguém de barba perto do depósito".
import { isWoman, type Survivor } from "./game";

export function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rngFrom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SKIN = ["#f6cfa5", "#eebd8f", "#dda06c", "#c07f4e", "#96592f", "#6f3f20"];
const HAIR = ["#241a12", "#3a2718", "#5a3d22", "#7d5a33", "#a8844f", "#c9b189", "#8c8c8c", "#4a4a52", "#7a3324"];
export const PANTS = ["#39435a", "#4a4038", "#3c4a3a", "#5a4a3a", "#33383f", "#6b5a44", "#46586b"];
export const BOOTS = ["#3a2c20", "#2c2620", "#4c3826"];

export interface Appearance {
  skin: string;
  hair: string;
  hairStyle: number; // 0 curto, 1 longo, 2 coque, 3 moicano, 4 careca, 5 cacheado, 6 rabo de cavalo, 7 raspado
  beard: boolean;
  glasses: boolean;
  height: number;
  build: number;
  shirt: string;
  shirtHue: number; // 0 a 1
  pants: string;
  boots: string;
}

/** Matiz, saturação e brilho em luz linear, como a cena 3D calcula, para cor de tela. */
function hslHex(h: number, s: number, l: number): string {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const channel = (t0: number) => {
    const t = t0 < 0 ? t0 + 1 : t0 > 1 ? t0 - 1 : t0;
    const c = t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * 6 * (2 / 3 - t) : p;
    const srgb = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, srgb)) * 255).toString(16).padStart(2, "0");
  };
  return `#${channel(h + 1 / 3)}${channel(h)}${channel(h - 1 / 3)}`;
}

type Person = Pick<Survivor, "id" | "name" | "role" | "hue">;

export function appearanceFor(sv: Person): Appearance {
  const rnd = rngFrom(hashSeed(`${sv.id}:${sv.name}:${sv.role}`));
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)] as T;
  let shirtHue = ((((sv.hue + (rnd() - 0.5) * 36) % 360) + 360) % 360) / 360;
  if (shirtHue > 0.02 && shirtHue < 0.125) shirtHue = (shirtHue + 0.5) % 1; // laranja se confunde com pele
  const shirt = hslHex(shirtHue, 0.48 + rnd() * 0.2, 0.34 + rnd() * 0.16);
  const skin = pick(SKIN), hair = pick(HAIR), style = Math.floor(rnd() * 8);
  return {
    skin,
    hair,
    hairStyle: isWoman(sv.name) ? ([0, 1, 2, 1, 6, 5, 6, 2][style] ?? 1) : style, // careca, moicano e raspado ficam com os homens
    beard: rnd() < 0.34 && !isWoman(sv.name),
    glasses: sv.role === "cientista" || sv.role === "medico" ? rnd() < 0.65 : rnd() < 0.14,
    height: 0.93 + rnd() * 0.15,
    build: 0.86 + rnd() * 0.42,
    shirt,
    shirtHue,
    pants: pick(PANTS),
    boots: pick(BOOTS),
  };
}

const HAIR_WORDS = [
  "de cabelo curto", "de cabelo comprido", "de coque", "de moicano", "careca", "de cabelo cacheado", "de rabo de cavalo", "de cabelo raspado",
];
const shirtWord = (hue: number) => {
  const h = hue * 360;
  return h < 18 || h >= 340 ? "vermelha" : h < 45 ? "laranja" : h < 70 ? "amarela" : h < 165 ? "verde" : h < 200 ? "azul-clara" : h < 255 ? "azul" : h < 290 ? "roxa" : "rosa";
};
/** O que uma testemunha conseguiria notar de longe, do mais ao menos marcante. */
export function features(sv: Person): string[] {
  const a = appearanceFor(sv);
  const out: string[] = [];
  if (a.beard) out.push("de barba");
  if (a.glasses) out.push("de óculos");
  // capacete, chapéu e lenço da profissão escondem o cabelo
  if (a.hairStyle !== 0) out.push(HAIR_WORDS[a.hairStyle] ?? "de cabelo curto");
  out.push(`de camisa ${shirtWord(a.shirtHue)}`);
  return out;
}
