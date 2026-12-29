// Última Cidade — vilas vizinhas: gente que também sobreviveu. Dá para
// presentear, negociar, firmar pacto ou aguentar o saque. Quem ataca leva
// recursos e moradores; quem é levado pode ser trazido de volta.
// Lógica pura, sem React nem 3D.
import {
  DAY_SECS,
  addLog,
  canAfford,
  cityTier,
  clamp,
  gainHeroXp,
  joinNames,
  payCost,
  pick,
  popCap,
  rand,
  randi,
  type Expedition,
  type GameState,
  type ResKey,
  type Survivor,
  type TickFx,
} from "./game";
import type { Cost } from "./arsenal";
import type { Wave } from "./night";

export type VilaId = "ferrugem" | "luz" | "porto" | "rodeio";
export interface VilaDef {
  id: VilaId;
  name: string;
  /** Para escrever frases: "os Ferrugem", "dos Ferrugem". */
  who: string;
  of: string;
  chief: string;
  about: string;
  /** Como eles tratam vocês se ninguém fizer nada (-100 a 100). */
  base: number;
  /** O presente que mais agrada. */
  likes: ResKey;
  pact: string;
  /** Quem é aliado de um não senta à mesa do outro. */
  rival: VilaId;
  color: string;
  /** Rumo da vila a partir da cidade, no mapa e na cena. */
  angle: number;
}
export const VILAS: Record<VilaId, VilaDef> = {
  ferrugem: {
    id: "ferrugem", name: "Os Ferrugem", who: "os Ferrugem", of: "dos Ferrugem", chief: "Dente de Aço",
    about: "Moram num ferro-velho e vivem de pedágio. Batem de frente, com caminhão blindado.",
    base: -46, likes: "sucata", pact: "Armas 20% mais baratas e metal todo dia.", rival: "rodeio", color: "#b4532a", angle: 3.4,
  },
  luz: {
    id: "luz", name: "Irmandade da Luz", who: "os da Irmandade", of: "da Irmandade da Luz", chief: "Irmão Elias",
    about: "Dizem que só querem salvar almas. Mandam gente disfarçada e levam moradores.",
    base: -22, likes: "energia", pact: "Curandeiros: feridos saram mais rápido, e eles param de mandar espiões.", rival: "porto", color: "#d9c05a", angle: 5.3,
  },
  porto: {
    id: "porto", name: "Porto Seco", who: "os do Porto Seco", of: "do Porto Seco", chief: "Dona Iracema",
    about: "Contêineres empilhados e balança honesta. Respeitam quem paga e quem se defende.",
    base: 6, likes: "madeira", pact: "Rota aberta: sucata todo dia e caravanas 10% mais baratas.", rival: "luz", color: "#3f7fa6", angle: 0.35,
  },
  rodeio: {
    id: "rodeio", name: "Vila do Rodeio", who: "os do Rodeio", of: "da Vila do Rodeio", chief: "Tião Boiadeiro",
    about: "Criam cavalos e plantam milho. Ajudam vizinho, mas não esquecem desaforo.",
    base: 24, likes: "comida", pact: "Cavaleiros na ronda da noite: defesa 12% maior, e comida todo dia.", rival: "ferrugem", color: "#6f8f3c", angle: 2.1,
  },
};
export const VILA_ORDER = Object.keys(VILAS) as VilaId[];

export interface Vila {
  id: VilaId;
  relation: number; // -100 inimigos .. 100 irmãos
  pact: boolean;
  /** Moradores que eles levaram. */
  captives: Survivor[];
  /** Quantas vezes vocês pagaram pedágio: quem paga sempre, paga mais. */
  tribute: number;
  giftDay: number;
  raids: number;
  /** O que os espiões contaram desde o último ataque. */
  intel: number;
}
export const newVilas = (): Vila[] =>
  VILA_ORDER.map((id) => ({ id, relation: VILAS[id].base, pact: false, captives: [], tribute: 0, giftDay: -9, raids: 0, intel: 0 }));

/** Um aviso de saque: hoje mesmo eles vêm, ou estão esperando a resposta. */
export interface Threat {
  from: VilaId;
  day: number;
  stage: "ultimato" | "ataque";
  ask: Cost;
  /** Ajuda de fora: quem vem lutar do lado de vocês. */
  helper: VilaId | null;
  /** Negociação que azedou: vêm em maior número. */
  angry: boolean;
}

export const vilaOf = (s: GameState, id: VilaId) => s.vilas.find((v) => v.id === id) as Vila;
export const pactWith = (s: GameState, id: VilaId) => !!s.vilas?.find((v) => v.id === id)?.pact;
export const FIRST_RAID_DAY = 5;
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export type Mood = "inimiga" | "hostil" | "neutra" | "amiga" | "aliada";
export const moodOf = (v: Vila): Mood =>
  v.pact ? "aliada" : v.relation <= -35 ? "inimiga" : v.relation < -8 ? "hostil" : v.relation < PACT_AT ? "neutra" : "amiga";
export const PACT_AT = 40;
const PACT_BREAKS = 15;

function shift(s: GameState, id: VilaId, amount: number) {
  const v = vilaOf(s, id);
  v.relation = clamp(v.relation + amount, -100, 100);
  if (v.pact && v.relation < PACT_BREAKS) {
    v.pact = false;
    addLog(s, `O pacto com ${VILAS[id].who} acabou.`, "bad");
  }
}
export const changeRelation = shift;

// ---------- conversa ----------

/** Para onde a relação volta sozinha. Aliado do rival é inimigo. */
export const baseOf = (s: GameState, id: VilaId) => VILAS[id].base - (pactWith(s, VILAS[id].rival) ? 35 : 0);

export const giftCost = (s: GameState, id: VilaId): Cost => ({ [VILAS[id].likes]: Math.ceil(14 + 7 * Math.pow(s.day, 0.9)) });
export function sendGift(s: GameState, id: VilaId): string | null {
  const v = vilaOf(s, id);
  if (v.giftDay === s.day) return "O mensageiro de hoje já saiu. Amanhã dá para mandar outro.";
  const cost = giftCost(s, id);
  if (!canAfford(s, cost)) return "Faltam recursos para o presente.";
  payCost(s, cost);
  const gain = Math.round((s.day - v.giftDay <= 2 ? 9 : 14) * (1 + 0.1 * (s.hero.skills["carisma"] ?? 0)) * (pactWith(s, VILAS[id].rival) ? 0.6 : 1));
  v.giftDay = s.day;
  shift(s, id, gain);
  addLog(s, `Presente entregue: ${VILAS[id].who} gostaram (+${gain} de relação).`, "trade");
  gainHeroXp(s, 5);
  return null;
}

export const pactCost = (s: GameState): Cost => ({ sucata: Math.ceil(50 + 7 * s.day), comida: Math.ceil(30 + 4 * s.day) });
export function signPact(s: GameState, id: VilaId): string | null {
  const v = vilaOf(s, id);
  const rival = VILAS[VILAS[id].rival];
  if (v.pact) return "O pacto já está valendo.";
  if (pactWith(s, rival.id)) return `Eles não sentam à mesa com aliado ${rival.of}. Rompam o outro pacto antes.`;
  if (v.relation < PACT_AT) return `Eles ainda não confiam em vocês (relação ${Math.round(v.relation)} de ${PACT_AT}).`;
  const cost = pactCost(s);
  if (!canAfford(s, cost)) return "Faltam recursos para selar o pacto.";
  payCost(s, cost);
  v.pact = true;
  shift(s, rival.id, -28);
  addLog(s, `Pacto firmado com ${VILAS[id].who}! ${VILAS[id].pact} ${cap(rival.who)} não gostaram nada.`, "good");
  gainHeroXp(s, 30);
  return null;
}
export function breakPact(s: GameState, id: VilaId): string | null {
  const v = vilaOf(s, id);
  if (!v.pact) return "Não há pacto para romper.";
  v.pact = false;
  shift(s, id, -30);
  s.reputation = clamp(s.reputation - 5, 0, 100);
  addLog(s, `Vocês romperam o pacto com ${VILAS[id].who}. A notícia correu a estrada.`, "bad");
  return null;
}

/** O que os aliados deixam no portão a cada manhã. */
export function pactIncome(s: GameState): Cost {
  const out: Cost = {};
  if (pactWith(s, "ferrugem")) out.metal = Math.round(8 + 2.2 * s.day);
  if (pactWith(s, "porto")) out.sucata = Math.round(12 + 3 * s.day);
  if (pactWith(s, "rodeio")) out.comida = Math.round(14 + 3 * s.day);
  return out;
}
/** Cavaleiros do Rodeio na ronda. */
export const allyDefense = (s: GameState) => (pactWith(s, "rodeio") ? 1.12 : 1);

// ---------- saque ----------

// tamanho médio do bando: RAID_FIRST + RAID_GROW × dia^RAID_POW
const RAID_FIRST = 3;
const RAID_GROW = 6;
const RAID_POW = 0.68;
const RAID_DEBUT = 0.72; // o primeiro ataque de cada vila é de reconhecimento
export const raidTonight = (s: GameState) => s.threat?.stage === "ataque" && s.threat.day === s.day;

/** Tamanho médio do bando, antes da sorte. Barulho não importa: eles já sabem onde vocês moram. */
export function raidBase(s: GameState, threat: Threat): number {
  const v = vilaOf(s, threat.from);
  return (RAID_FIRST + RAID_GROW * Math.pow(s.day, RAID_POW)) * (1 + cityTier(s).index * 0.07) * (v.raids ? 1 + Math.min(0.3, v.raids * 0.05) : RAID_DEBUT)
    * (1 + 0.12 * ((s.era ?? 1) - 1)) * (threat.angry ? 1.15 : 1) * (1 + 0.08 * Math.min(4, v.intel)) * (threat.helper ? 0.68 : 1);
}
/** Caminhão blindado: aparece quando a cidade já tem o que roubar. */
export const raidTruck = (s: GameState, threat: Threat) => s.day >= 10 && (threat.from === "ferrugem" || vilaOf(s, threat.from).raids >= 1);

const demand = (s: GameState, v: Vila): Cost => {
  const more = 1 + 0.25 * v.tribute;
  const other: ResKey = VILAS[v.id].likes === "sucata" ? "comida" : VILAS[v.id].likes;
  return { sucata: Math.ceil((14 + 8 * Math.pow(s.day, 0.95)) * more), [other]: Math.ceil((12 + 6 * Math.pow(s.day, 0.95)) * more) };
};

/** Quem está com mais vontade de atacar hoje. Vila em paz ou aliada fica de fora. */
function pickRaider(s: GameState): Vila | null {
  const angry = s.vilas.filter((v) => !v.pact && v.relation < -8);
  if (!angry.length) return null;
  let r = Math.random() * angry.reduce((sum, v) => sum - v.relation, 0);
  return angry.find((v) => (r += v.relation) <= 0) ?? (angry[0] as Vila);
}

/** Chance de baixar o pedágio na conversa. */
export const haggleChance = (s: GameState) =>
  clamp(0.34 + 0.08 * ((s.hero.skills["carisma"] ?? 0) + (s.hero.skills["negociador"] ?? 0)) + (s.reputation - 50) / 250, 0.15, 0.88);
export const helperFor = (s: GameState): VilaId | null => s.vilas.find((v) => v.pact && v.id !== s.threat?.from)?.id ?? null;
export const halfOf = (cost: Cost): Cost => Object.fromEntries(Object.entries(cost).map(([k, n]) => [k, Math.ceil(n / 2)]));

export function payTribute(s: GameState): string {
  const t = s.threat;
  if (!t) return "";
  payCost(s, t.ask);
  const v = vilaOf(s, t.from);
  v.tribute++;
  shift(s, t.from, 5);
  s.threat = null;
  s.nextRaidDay = s.day + randi(4, 6);
  return `${cap(VILAS[t.from].who)} levaram o pedágio e foram embora rindo. Da próxima vez vão pedir mais.`;
}
export function haggle(s: GameState): string {
  const t = s.threat;
  if (!t) return "";
  if (Math.random() < haggleChance(s)) {
    payCost(s, halfOf(t.ask));
    shift(s, t.from, 9);
    s.threat = null;
    s.nextRaidDay = s.day + randi(5, 7);
    gainHeroXp(s, 25);
    return `Conversa dura, mas ${VILAS[t.from].who} aceitaram a metade e respeitaram vocês.`;
  }
  t.stage = "ataque";
  t.angry = true;
  return `${VILAS[t.from].chief} se ofendeu com a proposta. Eles vêm esta noite, e com mais gente.`;
}
export function refuse(s: GameState, call: boolean): string {
  const t = s.threat;
  if (!t) return "";
  t.stage = "ataque";
  shift(s, t.from, -3);
  for (const sv of s.survivors) sv.happiness = clamp(sv.happiness + 4, 0, 100);
  const helper = call ? helperFor(s) : null;
  if (helper) {
    t.helper = helper;
    shift(s, helper, -5);
    return `Recusado. ${cap(VILAS[helper].who)} vão lutar do lado de vocês esta noite.`;
  }
  return "Recusado. Eles vêm pela estrada quando escurecer: preparem o portão.";
}

/** Leva um morador cercado para a vila deles. */
export function abduct(s: GameState, wave: Wave, sv: Survivor, fx: TickFx) {
  if (!wave.from) return;
  s.survivors = s.survivors.filter((x) => x.id !== sv.id);
  sv.buildingId = null;
  sv.hp = Math.max(20, sv.hp);
  vilaOf(s, wave.from).captives.push(sv);
  wave.taken.push(sv.name);
  s.stats.taken++;
  for (const x of s.survivors) x.happiness = clamp(x.happiness - 5, 0, 100);
  addLog(s, `${cap(VILAS[wave.from].who)} levaram ${sv.name}. Dá para resgatar em Defesa, Vizinhos.`, "bad");
  fx.toasts.push(`Levaram ${sv.name}!`);
  fx.sound = "loss";
}

/** O que sobra da noite de saque para a relação e para o próximo ataque. */
export function afterRaid(s: GameState, wave: Wave) {
  if (!wave.from) return;
  const v = vilaOf(s, wave.from), won = !wave.breached;
  v.raids++;
  v.intel = 0;
  s.threat = null;
  if (won) { // apanharam: demoram a voltar e passam a respeitar
    shift(s, v.id, 7);
    s.nextRaidDay = s.day + randi(5, 7);
    s.reputation = clamp(s.reputation + 4, 0, 100);
    s.stats.raidsWon++;
  } else s.nextRaidDay = s.day + randi(3, 5);
}

// ---------- quem foi levado ----------

export const captivesTotal = (s: GameState) => s.vilas.reduce((n, v) => n + v.captives.length, 0);
export const ransomCost = (s: GameState, id: VilaId): Cost => ({
  sucata: Math.ceil(vilaOf(s, id).captives.reduce((sum, sv) => sum + 45 + 28 * sv.level, 0) + 4 * s.day),
});
function bringBack(s: GameState, v: Vila): string[] {
  const back = v.captives;
  v.captives = [];
  for (const sv of back) {
    sv.away = false;
    sv.happiness = clamp(sv.happiness + 15, 30, 100);
    s.survivors.push(sv);
  }
  return back.map((sv) => sv.name);
}
export function payRansom(s: GameState, id: VilaId): string | null {
  const v = vilaOf(s, id);
  if (!v.captives.length) return "Eles não estão com ninguém de vocês.";
  const cost = ransomCost(s, id);
  if (!canAfford(s, cost)) return "Falta sucata para o resgate.";
  payCost(s, cost);
  shift(s, id, 4);
  const names = bringBack(s, v);
  addLog(s, `Resgate pago: ${joinNames(names)} ${names.length === 1 ? "voltou" : "voltaram"} para casa.`, "good");
  return null;
}

export const RESCUE = "resgate:";
const RESCUE_SECS = 55;
const rescuers = (s: GameState) =>
  s.survivors.filter((x) => !x.away && x.hp > 40)
    .sort((a, b) => (b.role === "guarda" ? 3 : 0) + b.level - ((a.role === "guarda" ? 3 : 0) + a.level)).slice(0, 3);
export function rescueChance(s: GameState): number {
  const team = rescuers(s);
  return clamp(0.2 + 0.055 * (s.guardGear - 1) + 0.022 * team.reduce((n, x) => n + x.level, 0)
    + 0.06 * team.filter((x) => x.role === "guarda").length + (pactWith(s, "rodeio") ? 0.1 : 0) - 0.003 * s.day, 0.12, 0.92);
}
export function startRescue(s: GameState, id: VilaId): string | null {
  if (!vilaOf(s, id).captives.length) return "Eles não estão com ninguém de vocês.";
  if (s.expedition) return "Já há uma expedição lá fora.";
  if (s.phase === "noite") return "Ninguém sai à noite. Espere o amanhecer.";
  const team = rescuers(s);
  if (!team.length) return "Ninguém em condições de sair.";
  for (const x of team) x.away = true;
  s.expedition = {
    dest: `terras ${VILAS[id].of}`, destId: `${RESCUE}${id}`, recalled: false, returnsAtNight: RESCUE_SECS > DAY_SECS - s.phaseT,
    totalSecs: RESCUE_SECS, leftSecs: RESCUE_SECS, memberIds: team.map((x) => x.id), risk: 1 - rescueChance(s), lootMult: 1,
  };
  addLog(s, `${joinNames(team.map((x) => x.name))} ${team.length === 1 ? "saiu" : "saíram"} para buscar quem ${VILAS[id].who} levaram.`, "war");
  return null;
}
/** A equipe de resgate voltou (com ou sem eles). */
export function finishRescue(s: GameState, exp: Expedition, team: Survivor[], fx: TickFx) {
  const id = exp.destId.slice(RESCUE.length) as VilaId;
  const v = vilaOf(s, id), ok = !exp.recalled && Math.random() > exp.risk;
  if (ok) {
    const names = bringBack(s, v);
    shift(s, id, -8);
    gainHeroXp(s, 45);
    addLog(s, names.length ? `Resgate! ${joinNames(names)} ${names.length === 1 ? "está" : "estão"} em casa.` : "A equipe voltou: já não havia ninguém preso lá.", "good");
    fx.toasts.push(names.length ? `${joinNames(names)} ${names.length === 1 ? "voltou" : "voltaram"} para casa!` : "A equipe de resgate voltou.");
  } else if (exp.recalled) {
    addLog(s, `A equipe de resgate voltou antes de chegar ${VILAS[id].of.replace(/^d/, "n")}.`, "info");
  } else {
    for (const m of team) m.hp = clamp(m.hp - randi(22, 45) * (m.trait === "resistente" ? 0.5 : 1), 8, 100);
    shift(s, id, -4);
    addLog(s, `A equipe de resgate foi vista na chegada e apanhou ${VILAS[id].of}. Voltou ferida e sem ninguém.`, "bad");
    fx.toasts.push("O resgate falhou. A equipe voltou ferida.");
  }
}

// ---------- a cada manhã ----------

/** Vizinhos ao amanhecer. Devolve o evento que precisa de resposta, se houver. */
export function neighborsDawn(s: GameState, fx: TickFx): string | null {
  for (const v of s.vilas) {
    if (!v.pact) v.relation += clamp(baseOf(s, v.id) - v.relation, -0.7, 0.7); // o tempo esfria favores e brigas
    // às vezes alguém escapa sozinho
    if (v.captives.length && s.survivors.length < popCap(s) + 2 && Math.random() < 0.05) {
      const sv = pick(v.captives);
      v.captives = v.captives.filter((x) => x !== sv);
      sv.hp = 25;
      s.survivors.push(sv);
      addLog(s, `${sv.name} fugiu ${VILAS[v.id].of} e chegou ao portão de madrugada, a pé.`, "good");
      fx.toasts.push(`${sv.name} escapou e voltou para casa!`);
    }
  }
  const gift = pactIncome(s);
  for (const [k, n] of Object.entries(gift)) s.resources[k as ResKey] += n;

  if (s.threat && s.threat.day < s.day) s.threat = null;
  if (s.threat || s.day < s.nextRaidDay) return null;
  if (s.day % 7 === 0) { // a noite do Colosso já basta
    s.nextRaidDay = s.day + 1;
    return null;
  }
  const v = pickRaider(s);
  if (!v) {
    s.nextRaidDay = s.day + 3;
    return null;
  }
  const first = s.vilas.every((x) => x.raids === 0 && x.tribute === 0);
  const talk = first || Math.random() < 0.68;
  s.threat = { from: v.id, day: s.day, stage: talk ? "ultimato" : "ataque", ask: demand(s, v), helper: null, angry: false };
  if (talk) return "ultimato";
  addLog(s, `A sentinela viu fumaça de acampamento na estrada: ${VILAS[v.id].who} atacam esta noite.`, "war");
  fx.toasts.push(`${cap(VILAS[v.id].who)} vêm esta noite! Preparem o portão.`);
  return null;
}

/** Leva um pouco de tudo enquanto houver saqueador nas ruas. */
export function plunder(s: GameState, wave: Wave, hands: number, dt: number) {
  if (Math.random() > dt * 1.4) return;
  const pool = (["comida", "madeira", "metal", "sucata"] as ResKey[]).filter((k) => s.resources[k] > 12 && (wave.stolen[k] ?? 0) < 60 + s.resources[k] * 0.45);
  const k = pool.length ? pick(pool) : null;
  if (!k) return;
  const amount = Math.min(s.resources[k], Math.ceil((2 + s.resources[k] * 0.012) * Math.min(6, hands) * rand(0.6, 1.2)));
  s.resources[k] -= amount;
  wave.stolen[k] = (wave.stolen[k] ?? 0) + amount;
}
