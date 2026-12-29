// Última Cidade — arsenal: as armas do líder, as armas fixas da muralha e o
// equipamento da guarda. Tudo tem nível, e a Oficina diz até onde dá para ir.
// Lógica pura, sem React nem 3D.
import {
  addLog,
  canAfford,
  gainHeroXp,
  levelMult,
  payCost,
  type BuildingType,
  type GameState,
  type ResKey,
} from "./game";
import { pactWith } from "./neighbors";

export type Cost = Partial<Record<ResKey, number>>;

const bestLevel = (s: GameState, type: BuildingType) =>
  s.buildings.reduce((max, b) => (b.type === type ? Math.max(max, b.level) : max), 0);
const totalLevel = (s: GameState, type: BuildingType) =>
  s.buildings.reduce((sum, b) => (b.type === type ? sum + b.level : sum), 0);
export const workshopLevel = (s: GameState) => bestLevel(s, "oficina");

/** Preço de um nível. Com os Ferrugem do lado de vocês, os armeiros deles cobram menos. */
function price(s: GameState, base: Cost, factor: number): Cost {
  const k = factor * (pactWith(s, "ferrugem") ? 0.8 : 1);
  return Object.fromEntries(Object.entries(base).map(([res, n]) => [res, Math.ceil(n * k)]));
}

// ---------- armas do líder ----------

export type GunId = "carabina" | "escopeta" | "besta" | "metralhadora" | "granadas";
export interface GunDef {
  id: GunId;
  name: string;
  desc: string;
  /** Nível da Oficina para conseguir a arma; cada nível a mais da arma pede um a mais da Oficina. */
  workshop: number;
  cost: Cost;
  /** Balas no pente, por nível da arma. */
  mags: [number, number, number, number, number];
  reload: number;
  /** Parte da vida de um zumbi comum que um tiro no corpo tira. */
  power: number;
  /** Quanto o tiro na cabeça multiplica. */
  head: number;
  /** Quem está em volta também leva: raio e parte do dano. */
  splash?: { radius: number; share: number };
  /** Atravessa e pega quem está atrás, com esta parte do dano. */
  pierce?: number;
  /** Tiros por toque. */
  burst: number;
  /** Segundos entre um tiro e outro com o gatilho apertado. */
  cadence: number;
  /** Quanto um pente cheio gasta (a carabina e a besta são de graça). */
  round?: ResKey;
}
export const GUNS: Record<GunId, GunDef> = {
  carabina: {
    id: "carabina", name: "Carabina", desc: "Firme e de graça. Na cabeça, resolve.",
    workshop: 0, cost: { metal: 14, sucata: 18 }, mags: [6, 7, 8, 9, 10], reload: 2.2, power: 0.36, head: 2.4, burst: 1, cadence: 0.21,
  },
  escopeta: {
    id: "escopeta", name: "Escopeta", desc: "Espalha chumbo: pega quem estiver colado no alvo.",
    workshop: 1, cost: { metal: 40, sucata: 55 }, mags: [4, 4, 5, 5, 6], reload: 2.6, power: 0.5, head: 1.6, splash: { radius: 1.9, share: 0.5 },
    burst: 1, cadence: 0.46,
  },
  besta: {
    id: "besta", name: "Besta", desc: "Uma flecha por vez, mas atravessa e acerta quem vem atrás.",
    workshop: 2, cost: { madeira: 80, metal: 45 }, mags: [1, 1, 2, 2, 3], reload: 1.5, power: 0.85, head: 1.5, pierce: 0.6, burst: 1, cadence: 0.3,
  },
  metralhadora: {
    id: "metralhadora", name: "Metralhadora", desc: "Uma rajada por toque; segure o gatilho e não para. O pente custa sucata.",
    workshop: 4, cost: { metal: 120, sucata: 160 }, mags: [30, 34, 38, 42, 46], reload: 3.4, power: 0.17, head: 1.9, burst: 4, cadence: 0.1, round: "sucata",
  },
  granadas: {
    id: "granadas", name: "Lança-granadas", desc: "Estoura no meio da horda. Cada carga custa metal.",
    workshop: 6, cost: { metal: 210, sucata: 260 }, mags: [1, 1, 2, 2, 3], reload: 4.4, power: 1.1, head: 1, splash: { radius: 2.9, share: 0.7 },
    burst: 1, cadence: 0.6, round: "metal",
  },
};
export const GUN_ORDER = Object.keys(GUNS) as GunId[];
export const GUN_MAX = 5;

export interface GunStats {
  mag: number;
  reload: number;
  /** Multiplica a força do tiro (o nível do líder e a Pontaria entram depois). */
  power: number;
}
export function gunStats(id: GunId, level: number): GunStats {
  const def = GUNS[id], lv = Math.max(1, Math.min(GUN_MAX, level));
  return { mag: def.mags[lv - 1] ?? def.mags[0], reload: def.reload * (1 - 0.06 * (lv - 1)), power: def.power * (1 + 0.15 * (lv - 1)) };
}
export const gunLevel = (s: GameState, id: GunId) => s.guns[id] ?? 0;
export const ownedGuns = (s: GameState) => GUN_ORDER.filter((id) => gunLevel(s, id) > 0);

export const gunCost = (s: GameState, id: GunId) => price(s, GUNS[id].cost, Math.pow(1.75, gunLevel(s, id)));
/** Oficina que o próximo nível desta arma pede. */
export const gunWorkshop = (s: GameState, id: GunId) => GUNS[id].workshop + gunLevel(s, id);
export function gunBlock(s: GameState, id: GunId): string | null {
  if (gunLevel(s, id) >= GUN_MAX) return "Nível máximo";
  const need = gunWorkshop(s, id);
  return workshopLevel(s) < need ? `Precisa de Oficina nível ${need}` : null;
}
export function upgradeGun(s: GameState, id: GunId): string | null {
  const block = gunBlock(s, id);
  if (block) return `${block}.`;
  const cost = gunCost(s, id);
  if (!canAfford(s, cost)) return "Faltam recursos para essa arma.";
  payCost(s, cost);
  s.stats.arms++;
  const level = gunLevel(s, id) + 1;
  s.guns[id] = level;
  if (level === 1) {
    s.gun = id;
    addLog(s, `Arma nova na mão do líder: ${GUNS[id].name}.`, "good");
  } else addLog(s, `${GUNS[id].name} chegou ao nível ${level}.`, "good");
  gainHeroXp(s, 12);
  return null;
}
/** Preço de encher o pente (vazio = de graça). */
export function roundCost(s: GameState, id: GunId): Cost {
  const res = GUNS[id].round;
  if (!res) return {};
  const mag = gunStats(id, gunLevel(s, id)).mag;
  return { [res]: Math.ceil(res === "metal" ? (1 + Math.pow(s.day, 0.55)) * mag : 2 + Math.pow(s.day, 0.75)) };
}

// ---------- armas da muralha ----------

export type MountId = "ninho" | "holofote" | "cerca" | "canhao";
export interface Mount {
  id: MountId;
  level: number;
}
export interface MountDef {
  id: MountId;
  name: string;
  desc: string;
  workshop: number;
  cost: Cost;
  /** Quantas cabem na muralha. */
  max: number;
  /** Energia por dia. */
  energy: number;
}
export const MOUNTS: Record<MountId, MountDef> = {
  ninho: {
    id: "ninho", name: "Ninho de metralhadora", desc: "Atira sozinho a noite toda, sem precisar de equipe.",
    workshop: 1, cost: { madeira: 30, metal: 32, sucata: 30 }, max: 8, energy: 0,
  },
  holofote: {
    id: "holofote", name: "Holofote", desc: "Ilumina quem chega: torres, guardas e você acertam mais.",
    workshop: 1, cost: { madeira: 25, metal: 30, energia: 20 }, max: 2, energy: 5,
  },
  cerca: {
    id: "cerca", name: "Cerca elétrica", desc: "Dá choque em quem encosta e poupa a muralha.",
    workshop: 2, cost: { metal: 50, energia: 45 }, max: 1, energy: 8,
  },
  canhao: {
    id: "canhao", name: "Canhão de sucata", desc: "Lento, mas arrebenta Colosso e caminhão blindado.",
    workshop: 3, cost: { madeira: 45, metal: 70, sucata: 50 }, max: 8, energy: 0,
  },
};
export const MOUNT_ORDER = Object.keys(MOUNTS) as MountId[];

/** Vagas para armas na muralha: uma no começo e mais uma a cada dois níveis dela. */
export const mountSlots = (s: GameState) => {
  const level = totalLevel(s, "muralha");
  return level > 0 ? Math.min(8, 1 + Math.floor(level / 2)) : 0;
};
/** Rumo de cada uma das 8 torres da muralha (rad). */
export const towerAngle = (i: number) => (i / 8) * Math.PI * 2 + 0.39;
/** Torre de cada vaga: primeiro as duas ao lado do portão, depois as mais perto delas. */
export const SLOT_TOWER = [1, 2, 0, 3, 7, 4, 6, 5];
export const mountsOn = (s: GameState) =>
  s.mounts.flatMap((m, slot) => (m && slot < mountSlots(s) ? [{ ...m, slot }] : []));
const powered = (s: GameState, id: MountId) => MOUNTS[id].energy === 0 || s.resources.energia > 0;

export const mountCost = (s: GameState, id: MountId, level: number) => price(s, MOUNTS[id].cost, Math.pow(1.55, level - 1));
export const mountWorkshop = (id: MountId, level: number) => MOUNTS[id].workshop + level - 1;

export function installMount(s: GameState, id: MountId): string | null {
  const slots = mountSlots(s);
  if (!slots) return "Construa uma Muralha primeiro.";
  let slot = -1;
  for (let i = 0; i < slots && slot < 0; i++) if (!s.mounts[i]) slot = i;
  if (slot < 0) return "Sem vaga na muralha. Melhore a Muralha para abrir outra.";
  if (s.mounts.filter((m) => m?.id === id).length >= MOUNTS[id].max) return `Já tem ${MOUNTS[id].name.toLowerCase()} o bastante.`;
  if (workshopLevel(s) < MOUNTS[id].workshop) return `Precisa de Oficina nível ${MOUNTS[id].workshop}.`;
  const cost = mountCost(s, id, 1);
  if (!canAfford(s, cost)) return "Faltam recursos para montar.";
  payCost(s, cost);
  s.stats.arms++;
  while (s.mounts.length <= slot) s.mounts.push(null);
  s.mounts[slot] = { id, level: 1 };
  addLog(s, `${MOUNTS[id].name} no alto da muralha.`, "good");
  gainHeroXp(s, 10);
  return null;
}
export function upgradeMount(s: GameState, slot: number): string | null {
  const m = s.mounts[slot];
  if (!m) return "Não há nada montado aí.";
  const need = mountWorkshop(m.id, m.level + 1);
  if (workshopLevel(s) < need) return `Precisa de Oficina nível ${need}.`;
  const cost = mountCost(s, m.id, m.level + 1);
  if (!canAfford(s, cost)) return "Faltam recursos para melhorar.";
  payCost(s, cost);
  s.stats.arms++;
  m.level++;
  addLog(s, `${MOUNTS[m.id].name} melhorado para o nível ${m.level}.`, "good");
  gainHeroXp(s, 8);
  return null;
}
/** Desmonta e devolve metade do que ela custou, para trocar de ideia sem perder tudo. */
export function removeMount(s: GameState, slot: number): string | null {
  const m = s.mounts[slot];
  if (!m) return "Não há nada montado aí.";
  for (let lv = 1; lv <= m.level; lv++)
    for (const [res, n] of Object.entries(mountCost(s, m.id, lv))) s.resources[res as ResKey] += Math.floor(n / 2);
  s.mounts[slot] = null;
  addLog(s, `${MOUNTS[m.id].name} desmontado. Metade do material voltou para o depósito.`, "info");
  return null;
}

const NEST_DPS = 1.25;
const CANNON_DPS = 0.65;
const CANNON_ARMOR = 3.4; // contra Colosso e caminhão
const FENCE_DPS = 0.13;
const FENCE_CROWD = 14; // quantos a cerca pega de uma vez
/** Dano por segundo das armas da muralha contra quem está à vista. */
export function mountDps(s: GameState): number {
  let dps = 0;
  for (const m of mountsOn(s)) dps += m.id === "ninho" ? NEST_DPS * levelMult(m.level) : m.id === "canhao" ? CANNON_DPS * levelMult(m.level) : 0;
  return dps;
}
/** Dano a mais em Colosso e caminhão. */
export const cannonDps = (s: GameState) =>
  mountsOn(s).reduce((sum, m) => (m.id === "canhao" ? sum + CANNON_ARMOR * levelMult(m.level) : sum), 0);
/** Choque: dano por segundo em quem encosta e quanto a muralha deixa de apanhar. */
export function fence(s: GameState): { dps: number; crowd: number; guard: number } {
  const m = powered(s, "cerca") ? mountsOn(s).find((x) => x.id === "cerca") : undefined;
  return m ? { dps: FENCE_DPS * levelMult(m.level), crowd: FENCE_CROWD, guard: Math.min(0.32, 0.1 + 0.03 * m.level) } : { dps: 0, crowd: 0, guard: 0 };
}
/** Quanto o holofote soma à pontaria de todo mundo. */
export const lightBonus = (s: GameState) =>
  powered(s, "holofote") ? mountsOn(s).reduce((sum, m) => (m.id === "holofote" ? sum + 0.07 + 0.03 * m.level : sum), 0) : 0;
export const mountEnergy = (s: GameState) => mountsOn(s).reduce((sum, m) => sum + MOUNTS[m.id].energy, 0);

/** O que a arma faz neste nível, em uma linha. */
export function mountEffect(m: Mount): string {
  const n = (v: number) => v.toFixed(1).replace(".", ",");
  const k = levelMult(m.level);
  if (m.id === "ninho") return `${n(NEST_DPS * k)} de dano por segundo`;
  if (m.id === "canhao") return `${n(CANNON_DPS * k)} por segundo, ${n(CANNON_ARMOR * k)} em Colosso e caminhão`;
  if (m.id === "holofote") return `+${Math.round((0.07 + 0.03 * m.level) * 100)}% de dano de toda a defesa`;
  return `${n(FENCE_DPS * k)} por segundo em cada um que encosta; muralha apanha ${Math.round(Math.min(0.32, 0.1 + 0.03 * m.level) * 100)}% menos`;
}

// ---------- equipamento da guarda ----------

export interface GuardGearDef {
  name: string;
  desc: string;
  mult: number;
  cost: Cost;
  need: { type: BuildingType; level: number } | null;
}
export const GUARD_GEAR: GuardGearDef[] = [
  { name: "Lanças", desc: "Cabo de vassoura e ponta de ferro.", mult: 1, cost: {}, need: null },
  { name: "Bestas", desc: "Feitas de mola de caminhão. Acertam antes de o zumbi chegar.", mult: 1.35, cost: { madeira: 45, metal: 30, sucata: 20 }, need: { type: "oficina", level: 1 } },
  { name: "Carabinas", desc: "Cano velho, munição recarregada.", mult: 1.75, cost: { madeira: 40, metal: 75, sucata: 60 }, need: { type: "quartel", level: 1 } },
  { name: "Fuzis", desc: "Do cofre da delegacia. Param uma leva.", mult: 2.25, cost: { metal: 165, sucata: 150 }, need: { type: "quartel", level: 3 } },
  { name: "Coletes e fuzis", desc: "Quem é atacado aguenta o dobro.", mult: 2.8, cost: { metal: 340, sucata: 320, energia: 60 }, need: { type: "quartel", level: 5 } },
  { name: "Metralhadoras leves", desc: "Cada guarda vale por uma torre.", mult: 3.5, cost: { metal: 700, sucata: 680, energia: 140 }, need: { type: "quartel", level: 7 } },
];
export const guardGear = (s: GameState) => GUARD_GEAR[s.guardGear - 1] ?? (GUARD_GEAR[0] as GuardGearDef);
export const guardMult = (s: GameState) => guardGear(s).mult;
/** Colete: guardas aguentam o dobro quando são cercados. */
export const guardVest = (s: GameState) => s.guardGear >= 5;
export const nextGuardGear = (s: GameState) => GUARD_GEAR[s.guardGear] ?? null;
export const guardGearCost = (s: GameState) => price(s, nextGuardGear(s)?.cost ?? {}, 1);
export function guardGearBlock(s: GameState): string | null {
  const next = nextGuardGear(s);
  if (!next) return "Nível máximo";
  const need = next.need;
  return need && bestLevel(s, need.type) < need.level ? `Precisa de ${need.type === "quartel" ? "Quartel" : "Oficina"} nível ${need.level}` : null;
}
export function upgradeGuardGear(s: GameState): string | null {
  const block = guardGearBlock(s);
  if (block) return `${block}.`;
  const cost = guardGearCost(s);
  if (!canAfford(s, cost)) return "Faltam recursos para equipar a guarda.";
  payCost(s, cost);
  s.stats.arms++;
  s.guardGear++;
  addLog(s, `A guarda trocou de equipamento: ${guardGear(s).name.toLowerCase()}.`, "good");
  gainHeroXp(s, 16);
  return null;
}

/** Alguma arma pode subir de nível agora? Para o aviso na placa. */
export const canArm = (s: GameState) =>
  GUN_ORDER.some((id) => !gunBlock(s, id) && canAfford(s, gunCost(s, id))) ||
  (!guardGearBlock(s) && canAfford(s, guardGearCost(s)));
