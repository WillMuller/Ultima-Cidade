// Última Cidade — motor do jogo: estado, definições, simulação e ações.
// Tudo aqui é lógica pura sobre o GameState (mutável), sem React.
// As regras da noite (horda, saque, cerco, ordens do líder, queda) ficam em
// night.ts; as armas em arsenal.ts, as vilas em neighbors.ts, o portão em gate.ts.
import { allyDefense, afterRaid, finishRescue, neighborsDawn, newVilas, pactWith, raidBase, raidTonight, raidTruck, RESCUE, type Threat, type Vila, type VilaId } from "./neighbors";
import { deserterEvent, favorEvent, neighborEvent, ultimatumEvent } from "./envoys";
import { guardMult, lightBonus, mountDps, mountEnergy, type GunId, type Mount } from "./arsenal";
import { arrive, flagraEvent, gateDawn, roleName, type Clue, type Newcomer, type Secret } from "./gate";
import {
  forecastNight,
  hordeBase,
  newGear,
  saveDawn,
  startNight,
  tickNight,
  type Fall,
  type Fallen,
  type NightForecast,
  type NightReport,
  type Wave,
} from "./night";

export type ResKey = "comida" | "madeira" | "metal" | "energia" | "sucata";
export const RES_KEYS: ResKey[] = ["comida", "madeira", "metal", "energia", "sucata"];
export const RES_LABEL: Record<ResKey, string> = {
  comida: "Comida",
  madeira: "Madeira",
  metal: "Metal",
  energia: "Energia",
  sucata: "Sucata",
};
export const RES_COLOR: Record<ResKey, string> = {
  comida: "#7ee081",
  madeira: "#d99a5b",
  metal: "#9fb4c8",
  energia: "#ffd94d",
  sucata: "#f5b942",
};
// Preço-base em sucata de 1 unidade de cada recurso.
export const RES_BASE_PRICE: Record<ResKey, number> = {
  comida: 1.1,
  madeira: 1.0,
  metal: 2.3,
  energia: 1.9,
  sucata: 1,
};

export type Role =
  | "fazendeiro" | "lenhador" | "ferreiro" | "engenheiro" | "medico"
  | "comerciante" | "guarda" | "cientista" | "taverneiro";
export const ROLE_LABEL: Record<Role, string> = {
  fazendeiro: "Fazendeiro",
  lenhador: "Lenhador",
  ferreiro: "Ferreiro",
  engenheiro: "Engenheiro",
  medico: "Médico",
  comerciante: "Comerciante",
  guarda: "Guarda",
  cientista: "Cientista",
  taverneiro: "Taverneiro",
};
export const ROLE_COLOR: Record<Role, string> = {
  fazendeiro: "#7ee081",
  lenhador: "#d99a5b",
  ferreiro: "#9fb4c8",
  engenheiro: "#ffd94d",
  medico: "#ff8fa3",
  comerciante: "#f5b942",
  guarda: "#6ab8ff",
  cientista: "#c792ff",
  taverneiro: "#ff9d6a",
};

export type BuildingType =
  | "fazenda" | "serraria" | "oficina" | "gerador" | "casa" | "mercado"
  | "muralha" | "torre" | "hospital" | "laboratorio" | "quartel" | "taverna";

export interface BuildingDef {
  type: BuildingType;
  name: string;
  desc: string;
  role: Role | null;
  baseCost: Partial<Record<ResKey, number>>;
  output: Partial<Record<ResKey, number>>; // por dia, nível 1, eficiência cheia
  color: string;
  roof: string;
}

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  fazenda: {
    type: "fazenda", name: "Fazenda", role: "fazendeiro",
    desc: "Planta e colhe comida para todo mundo não passar fome.",
    baseCost: { madeira: 40 }, output: { comida: 48 },
    color: "#8a6b42", roof: "#5d8a4a",
  },
  serraria: {
    type: "serraria", name: "Serraria", role: "lenhador",
    desc: "Corta madeira da floresta lá fora. Base de quase toda construção.",
    baseCost: { madeira: 30 }, output: { madeira: 62 },
    color: "#7a5a38", roof: "#4a3a28",
  },
  oficina: {
    type: "oficina", name: "Oficina", role: "ferreiro",
    desc: "Funde sucata e forja metal para armas, torres e muralhas.",
    baseCost: { madeira: 60, metal: 10 }, output: { metal: 30 },
    color: "#5a6672", roof: "#37404a",
  },
  gerador: {
    type: "gerador", name: "Gerador Solar", role: "engenheiro",
    desc: "Painéis e baterias. Energia move laboratório, hospital e holofotes.",
    baseCost: { madeira: 40, metal: 25 }, output: { energia: 40 },
    color: "#3d5a80", roof: "#274b73",
  },
  casa: {
    type: "casa", name: "Casa", role: null,
    desc: "Um teto de verdade. Aumenta quantas pessoas podem morar na cidade.",
    baseCost: { madeira: 50 }, output: {},
    color: "#a9805a", roof: "#8a4a3a",
  },
  mercado: {
    type: "mercado", name: "Mercado", role: "comerciante",
    desc: "Os moradores vendem o excedente para viajantes. Gera sucata todo dia e melhora os preços.",
    baseCost: { madeira: 70, sucata: 20 }, output: { sucata: 18 },
    color: "#b07a3f", roof: "#c4553b",
  },
  muralha: {
    type: "muralha", name: "Muralha", role: null,
    desc: "Reforça o perímetro da cidade. É o que separa vocês dos mortos.",
    baseCost: { madeira: 60, metal: 15 }, output: {},
    color: "#6b7280", roof: "#4b5563",
  },
  torre: {
    type: "torre", name: "Torre de Vigia", role: "guarda",
    desc: "Atiradores no alto com holofote. Derrete a horda antes dela chegar.",
    baseCost: { madeira: 80, metal: 30 }, output: {},
    color: "#6a5638", roof: "#3f4a3a",
  },
  hospital: {
    type: "hospital", name: "Hospital", role: "medico",
    desc: "Cura feridos, trata infecções e mantém o moral de quem sobreviveu.",
    baseCost: { madeira: 90, metal: 40, energia: 20 }, output: {},
    color: "#cfd8e3", roof: "#b03a3a",
  },
  laboratorio: {
    type: "laboratorio", name: "Laboratório", role: "cientista",
    desc: "Pesquisa sem fim: produção, defesa e comércio cada vez melhores.",
    baseCost: { madeira: 80, metal: 60, energia: 40 }, output: {},
    color: "#7a6aa8", roof: "#4a3f73",
  },
  quartel: {
    type: "quartel", name: "Quartel", role: "guarda",
    desc: "Treina a milícia. Guardas aqui defendem muito mais e ganham XP rápido.",
    baseCost: { madeira: 90, metal: 45 }, output: {},
    color: "#5a6b4a", roof: "#37402c",
  },
  taverna: {
    type: "taverna", name: "Taverna", role: "taverneiro",
    desc: "Comida quente, música e histórias. Moral alto e um trocado de sucata.",
    baseCost: { madeira: 65, comida: 30 }, output: { sucata: 12 },
    color: "#96603a", roof: "#5d3a5a",
  },
};
const MASC: BuildingType[] = ["gerador", "mercado", "hospital", "laboratorio", "quartel"];
/** "o Quartel", "a Oficina": para escrever frases. */
export const theBuilding = (type: BuildingType) => `${MASC.includes(type) ? "o" : "a"} ${BUILDINGS[type].name}`;
export const BUILDING_ORDER: BuildingType[] = [
  "fazenda", "serraria", "casa", "muralha", "torre", "mercado",
  "oficina", "gerador", "taverna", "quartel", "hospital", "laboratorio",
];

export interface Building {
  id: number;
  type: BuildingType;
  level: number;
  plot: number;
  hp: number; // 0..100 integridade
}

export type Trait = "trabalhador" | "forte" | "sortudo" | "carismatico" | "resistente" | "genio";
export const TRAIT_LABEL: Record<Trait, string> = {
  trabalhador: "Trabalhador: +25% produção",
  forte: "Forte: +defesa e produção",
  sortudo: "Sortudo: expedições rendem mais",
  carismatico: "Carismático: comércio rende mais",
  resistente: "Resistente: se machuca menos",
  genio: "Gênio: ganha XP 2× mais rápido",
};

export type Flaw = "medroso" | "preguicoso" | "comilao" | "teimoso" | "desastrado" | "insone";
export const FLAW_LABEL: Record<Flaw, string> = {
  medroso: "Medroso: moral cai à noite",
  preguicoso: "Preguiçoso: produz menos",
  comilao: "Comilão: sente fome mais rápido",
  teimoso: "Teimoso: aprende mais devagar",
  desastrado: "Desastrado: se machuca mais",
  insone: "Insone: descansa mal",
};
const FLAWS: Flaw[] = ["medroso", "preguicoso", "comilao", "teimoso", "desastrado", "insone"];
export function flawFor(sv: Pick<Survivor, "id" | "name">): Flaw {
  const seed = Math.abs(Math.sin(sv.id * 57.3 + sv.name.length * 19.1) * 10000);
  return FLAWS[Math.floor(seed) % FLAWS.length] as Flaw;
}

export interface Survivor {
  id: number;
  name: string;
  role: Role;
  trait: Trait;
  flaw: Flaw;
  hunger: number; // 0 saciado .. 100 faminto
  energy: number; // 100 descansado .. 0 exausto
  level: number;
  xp: number;
  hp: number; // 0..100
  happiness: number; // 0..100
  buildingId: number | null;
  away: boolean; // em expedição
  hue: number; // cor da roupa no canvas
  since?: number; // dia em que entrou (quem fundou a cidade não tem)
  trusted?: boolean; // já provou que é de confiança
  // o que a pessoa não conta para ninguém
  secret?: Secret;
  from?: VilaId; // para quem o espião trabalha
  turns?: number; // noite em que a mordida vence
  crimes?: number;
}

export interface Legend {
  name: string; role: Role; trait: Trait; level: number; day: number; era: number;
}

export interface LogEntry { day: number; text: string; kind: "info" | "good" | "bad" | "trade" | "war" }

export interface CaravanOffer {
  id: number;
  kind: "resource" | "recruit" | "crate";
  label: string;
  cost: number; // sucata
  res?: ResKey;
  amount?: number;
  survivor?: Survivor;
  done: boolean;
}

export interface Expedition {
  dest: string;
  destId: string;
  recalled: boolean;
  returnsAtNight: boolean;
  totalSecs: number;
  leftSecs: number;
  memberIds: number[];
  risk: number; // 0..1
  lootMult: number;
}

export interface GameState {
  version: number;
  day: number;
  phase: "dia" | "noite";
  phaseT: number; // segundos de jogo na fase atual
  resources: Record<ResKey, number>;
  buildings: Building[];
  survivors: Survivor[];
  nextId: number;
  wallHp: number;
  hero: { level: number; xp: number; points: number; skills: Record<string, number> };
  research: Record<string, number>;
  prices: Record<ResKey, number>; // multiplicador do dia
  caravan: { merchant: string; line: string; offers: CaravanOffer[] } | null;
  reputation: number; // 0..100 com as caravanas da estrada
  decree: { id: DecreeId; untilDay: number } | null;
  projects: string[]; // projetos raros achados em expedições
  nextEventDay: number;
  era: number; // Nova Era (prestígio): 1, 2, 3... para sempre
  prestige: number; // pontos de legado para gastar em vantagens permanentes
  legacy: Record<string, number>; // vantagens permanentes compradas com prestígio
  bestDay: number; // recorde de dias sobrevividos numa era
  bestScore: number; // recorde de pontos de cidade
  legends: Legend[]; // coleção de moradores lendários de todas as eras
  legendIds: number[];
  nextCaravanDay: number;
  expedition: Expedition | null;
  wave: Wave | null;
  breach: number | null; // rumo (rad) da brecha enquanto a muralha está no chão
  report: NightReport | null; // balanço da última noite
  fallen: Fallen[]; // quem morreu, do mais recente ao mais antigo
  fall: Fall | null; // a cidade caiu: o jogo espera a decisão do líder
  secondChance: boolean; // ainda dá para voltar ao amanhecer nesta cidade
  dawn: string | null; // cópia do estado no último amanhecer
  pendingEvent: string | null;
  eventQueue: string[]; // decisões que esperam a vez
  guns: Partial<Record<GunId, number>>; // armas do líder e o nível de cada uma
  gun: GunId; // a que está na mão
  mounts: (Mount | null)[]; // armas fixas, por vaga na muralha
  guardGear: number; // nível do equipamento da guarda
  vilas: Vila[];
  threat: Threat | null; // saque anunciado
  nextRaidDay: number;
  gate: Newcomer[]; // quem espera no portão
  clues: Clue[]; // o que sumiu e o que viram
  rumors: { day: number; text: string; good: boolean }[]; // o que a estrada vai contar
  watch: number | null; // morador que a guarda vigia esta noite
  log: LogEntry[];
  stats: {
    zombiesKilled: number; trades: number; expeditions: number; buildingsBuilt: number; survivorsRecruited: number; upgrades: number;
    heroKills: number; saved: number; lost: number; taken: number; raidsWon: number; caught: number; arms: number;
  };
  missions: Mission[];
  achievements: string[];
  lastSeenAt: number;
  tutorial: number; // passo do tutorial (0..3, 99 = feito)
}

export const DAY_SECS = 75;
export const NIGHT_SECS = 45;
export const CYCLE_SECS = DAY_SECS + NIGHT_SECS;

const NAMES = [
  "Marina", "Carlos", "Beatriz", "Rafael", "Juliana", "Pedro", "Fernanda", "Lucas",
  "Camila", "Bruno", "Aline", "Thiago", "Patrícia", "Rodrigo", "Larissa", "Felipe",
  "Mariana", "Gustavo", "Renata", "André", "Vanessa", "Diego", "Tatiane", "Marcelo",
  "Priscila", "Leandro", "Débora", "Vinícius", "Carolina", "Fábio", "Amanda", "Rogério",
  "Simone", "Alexandre", "Cristina", "Paulo", "Michele", "Roberto", "Daniela", "Sérgio",
  "Elaine", "Márcio", "Roberta", "Cláudio", "Sandra", "Eduardo", "Mônica", "Ricardo",
  "Adriana", "Fernando", "Luciana", "Antônio", "Cíntia", "Jorge", "Valéria", "Otávio",
  "Rita", "Hugo", "Nádia", "Igor", "Sônia", "Caio", "Lívia", "Tomás",
];
const WOMEN = new Set(["Beatriz", "Aline", "Tatiane", "Simone", "Michele", "Elaine"]);
export const isWoman = (name: string) => {
  const first = name.split(" ")[0] ?? name;
  return WOMEN.has(first) || first.endsWith("a");
};
/** "ferido(a)" vira "ferida" ou "ferido", conforme a pessoa. */
export const agree = (name: string, text: string) => text.replace(/o\(a\)/g, isWoman(name) ? "a" : "o");
/** "Rita, Hugo e Bia". */
export const joinNames = (names: string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
const ROLES: Role[] = ["fazendeiro", "lenhador", "ferreiro", "engenheiro", "medico", "comerciante", "guarda", "cientista", "taverneiro"];
const TRAITS: Trait[] = ["trabalhador", "forte", "sortudo", "carismatico", "resistente", "genio"];

export const rand = (min: number, max: number) => min + Math.random() * (max - min);
export const randi = (min: number, max: number) => Math.floor(rand(min, max + 1));
export const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)] as T;
export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export function fmt(n: number): string {
  if (n < 1000) return String(Math.floor(n));
  // os limites já contam o arredondamento: 999.900 vira "1,0 mi", não "1000 mil"
  if (n < 999_500) return `${(n / 1000).toFixed(n < 9_950 ? 1 : 0).replace(".", ",")} mil`;
  if (n < 999_950_000) return `${(n / 1_000_000).toFixed(1).replace(".", ",")} mi`;
  return `${(n / 1_000_000_000).toFixed(1).replace(".", ",")} bi`;
}

export function makeSurvivor(s: GameState, role?: Role): Survivor {
  const used = new Set(s.survivors.map((x) => x.name));
  const free = NAMES.filter((n) => !used.has(n));
  return {
    id: s.nextId++,
    name: free.length ? pick(free) : `${pick(NAMES)} ${randi(2, 99)}`,
    role: role ?? pick(ROLES),
    trait: pick(TRAITS),
    flaw: pick(FLAWS),
    hunger: randi(15, 45),
    energy: randi(65, 100),
    level: 1,
    xp: 0,
    hp: randi(80, 100),
    happiness: randi(55, 80),
    buildingId: null,
    away: false,
    hue: randi(0, 359),
  };
}

export function newGame(): GameState {
  const s: GameState = {
    version: 1,
    day: 1,
    phase: "dia",
    phaseT: 0,
    resources: { comida: 70, madeira: 90, metal: 35, energia: 25, sucata: 60 },
    buildings: [],
    survivors: [],
    nextId: 1,
    wallHp: 0,
    hero: { level: 1, xp: 0, points: 1, skills: {} },
    research: {},
    prices: { comida: 1, madeira: 1, metal: 1, energia: 1, sucata: 1 },
    caravan: null,
    reputation: 50,
    decree: null,
    projects: [],
    nextEventDay: 2,
    era: 1,
    prestige: 0,
    legacy: {},
    bestDay: 1,
    bestScore: 0,
    legends: [],
    legendIds: [],
    nextCaravanDay: 2,
    expedition: null,
    wave: null,
    breach: null,
    report: null,
    fallen: [],
    fall: null,
    secondChance: true,
    dawn: null,
    pendingEvent: null,
    eventQueue: [],
    guns: { carabina: 1 },
    gun: "carabina",
    mounts: [],
    guardGear: 1,
    vilas: newVilas(),
    threat: null,
    nextRaidDay: 5,
    gate: [],
    clues: [],
    rumors: [],
    watch: null,
    log: [],
    stats: {
      zombiesKilled: 0, trades: 0, expeditions: 0, buildingsBuilt: 0, survivorsRecruited: 0, upgrades: 0,
      heroKills: 0, saved: 0, lost: 0, taken: 0, raidsWon: 0, caught: 0, arms: 0,
    },
    missions: [],
    achievements: [],
    lastSeenAt: Date.now(),
    tutorial: 0,
  };
  const starter: [BuildingType, number][] = [
    ["fazenda", 0], ["casa", 1], ["mercado", 2],
    ["serraria", 4], ["torre", 5], ["muralha", 6],
  ];
  for (const [type, plot] of starter) {
    s.buildings.push({ id: s.nextId++, type, level: 1, plot, hp: 100 });
  }
  const roles: Role[] = ["fazendeiro", "lenhador", "comerciante", "guarda", "ferreiro", "medico"];
  for (const role of roles) s.survivors.push(makeSurvivor(s, role));
  // Atribui cada um ao prédio da sua profissão, se existir.
  for (const sv of s.survivors) {
    const b = s.buildings.find((x) => BUILDINGS[x.type].role === sv.role);
    if (b) sv.buildingId = b.id;
  }
  s.wallHp = wallMax(s);
  generateMissions(s);
  addLog(s, "Vocês levantaram as primeiras paredes. A noite vem aí — reforcem a defesa.", "info");
  const seller = s.survivors.find((x) => x.role === "comerciante");
  if (seller) addLog(s, `${seller.name} já está vendendo o excedente no mercado para viajantes.`, "trade");
  saveDawn(s);
  return s;
}

export function addLog(s: GameState, text: string, kind: LogEntry["kind"] = "info") {
  s.log.unshift({ day: s.day, text, kind });
  if (s.log.length > 70) s.log.length = 70;
}

// ---------- derivados ----------
export const levelMult = (level: number) => Math.pow(1.38, level - 1);
export const slotsFor = (b: Building) => Math.min(6, 2 + Math.floor((b.level - 1) / 2));

export function buildingCost(s: GameState, type: BuildingType, level: number): Partial<Record<ResKey, number>> {
  const def = BUILDINGS[type];
  const discount = 1 - 0.06 * (s.hero.skills["engenharia"] ?? 0);
  const out: Partial<Record<ResKey, number>> = {};
  for (const k of RES_KEYS) {
    const base = def.baseCost[k];
    if (base) out[k] = Math.ceil(base * Math.pow(1.55, level - 1) * discount);
  }
  if (level >= 3) out.sucata = (out.sucata ?? 0) + Math.ceil(26 * Math.pow(1.62, level - 3) * discount);
  return out;
}

export function canAfford(s: GameState, cost: Partial<Record<ResKey, number>>): boolean {
  return RES_KEYS.every((k) => (cost[k] ?? 0) <= s.resources[k]);
}
export function payCost(s: GameState, cost: Partial<Record<ResKey, number>>) {
  for (const k of RES_KEYS) s.resources[k] -= cost[k] ?? 0;
}

export function workersOf(s: GameState, buildingId: number): Survivor[] {
  return s.survivors.filter((x) => x.buildingId === buildingId && !x.away);
}

function workerContribution(sv: Survivor, def: BuildingDef): number {
  let c = 1 + 0.16 * (sv.level - 1);
  if (def.role && sv.role === def.role) c *= 1.6;
  if (sv.trait === "trabalhador") c *= 1.25;
  if (sv.trait === "forte") c *= 1.1;
  if (sv.trait === "carismatico" && (def.type === "mercado" || def.type === "taverna")) c *= 1.3;
  c *= 0.45 + 0.55 * (sv.hp / 100);
  c *= 0.6 + 0.4 * (sv.happiness / 100);
  c *= 1 - 0.35 * clamp(((sv.hunger ?? 30) - 55) / 45, 0, 1); // faminto rende menos
  c *= 0.62 + 0.38 * ((sv.energy ?? 80) / 100); // exausto rende menos
  if (sv.flaw === "preguicoso") c *= 0.85;
  return c;
}

export function efficiency(s: GameState, b: Building): number {
  const def = BUILDINGS[b.type];
  if (!def.role) return 1;
  const ws = workersOf(s, b.id);
  const sum = ws.reduce((acc, sv) => acc + workerContribution(sv, def), 0);
  return clamp(0.22 + 0.78 * (sum / slotsFor(b)), 0.22, 1.9) * (b.hp / 100);
}

export function researchMult(s: GameState, key: string): number {
  return 1 + 0.08 * (s.research[key] ?? 0);
}

export function productionPerDay(s: GameState): Record<ResKey, number> {
  const out: Record<ResKey, number> = { comida: 0, madeira: 0, metal: 0, energia: 0, sucata: 0 };
  const logistica = 1 + 0.1 * (s.hero.skills["logistica"] ?? 0);
  const techFor: Partial<Record<ResKey, string>> = {
    comida: "irrigacao", madeira: "serras", metal: "fundicao", energia: "baterias", sucata: "comercio",
  };
  const weather = weatherOfDay(s.day);
  for (const b of s.buildings) {
    const def = BUILDINGS[b.type];
    const eff = efficiency(s, b) * adjacencyBonus(s, b).mult;
    for (const k of RES_KEYS) {
      const base = def.output[k];
      if (!base) continue;
      const tech = techFor[k] ? researchMult(s, techFor[k] as string) : 1;
      const weatherMult = k === "comida" && weather === "chuva" ? 1.15
        : k === "energia" && weather === "limpo" ? 1.1 : 1;
      const season = seasonOf(s.day);
      const seasonMult = season.id === "calmaria" ? 1.1
        : season.id === "inverno" && k === "comida" ? 0.68 : 1;
      const legacyMult = (1 + 0.04 * (s.legacy?.["oficinas-ancestrais"] ?? 0)) * (1 + 0.05 * ((s.era ?? 1) - 1));
      const projectMult = k === "comida" && s.projects?.includes("estufa") ? 1.18 : 1;
      const decreeMult = decreeActive(s, "silencio") ? 0.85 : 1;
      out[k] += base * levelMult(b.level) * eff * logistica * tech * weatherMult * projectMult * decreeMult * seasonMult * legacyMult;
    }
  }
  return out;
}

/** O que a cidade gasta por dia: comida por morador, energia por torre, hospital e laboratório. */
export function consumptionPerDay(s: GameState): { comida: number; energia: number } {
  const decree = decreeActive(s, "racionamento") ? 0.65 : decreeActive(s, "festival") ? 1.5 : 1;
  const winter = seasonOf(s.day).id === "inverno" ? 1.3 : 1;
  return {
    comida: s.survivors.length * 2.2 * decree * winter,
    energia: s.buildings.filter((b) => ["laboratorio", "hospital", "torre"].includes(b.type)).length * 9 + mountEnergy(s),
  };
}

export function popCap(s: GameState): number {
  let cap = 6;
  for (const b of s.buildings) if (b.type === "casa") cap += Math.min(60, Math.round(3 * levelMult(b.level)));
  return cap;
}

export function wallMax(s: GameState): number {
  let hp = 150;
  for (const b of s.buildings) if (b.type === "muralha") hp += 205 * levelMult(b.level);
  hp *= 1 + 0.15 * (s.hero.skills["muralha-viva"] ?? 0);
  hp *= 1 + 0.1 * (s.research["muralhas"] ?? 0);
  return Math.round(hp);
}

// dano por segundo no nível 1, com a equipe completa
const TOWER_DPS = 2.6;
const BARRACKS_DPS = 1.6;
const GUARD_DPS = 0.7;
export function defenseDps(s: GameState): number {
  const gear = guardMult(s);
  let dps = mountDps(s);
  for (const b of s.buildings) {
    if (b.type === "torre") dps += TOWER_DPS * levelMult(b.level) * efficiency(s, b) * adjacencyBonus(s, b).mult * (b.hp / 100);
    if (b.type === "quartel") dps += BARRACKS_DPS * (1 + (gear - 1) * 0.6) * levelMult(b.level) * efficiency(s, b) * adjacencyBonus(s, b).mult * (b.hp / 100);
  }
  for (const sv of s.survivors) {
    if (sv.away || sv.hp <= 5) continue;
    if (sv.role === "guarda") {
      const inQuartel = s.buildings.some((b) => b.id === sv.buildingId && b.type === "quartel");
      const inTorre = s.buildings.some((b) => b.id === sv.buildingId && b.type === "torre");
      if (!inTorre) dps += (GUARD_DPS + 0.15 * (sv.level - 1)) * gear * (inQuartel ? 2.1 : 1) * (sv.trait === "forte" ? 1.4 : 1);
    }
  }
  if (s.projects?.includes("torre-besta")) dps *= 1.14;
  dps *= (1 + lightBonus(s)) * allyDefense(s);
  dps *= 1 + 0.04 * (s.legacy?.["muralha-lendaria"] ?? 0);
  dps *= 1 + 0.12 * (s.hero.skills["pontaria"] ?? 0);
  dps *= 1 + 0.12 * (s.research["balistica"] ?? 0);
  // Holofotes consomem energia: sem energia, defesa cai.
  if (s.resources.energia <= 0) dps *= 0.65;
  return dps;
}

export function cityScore(s: GameState): number {
  return s.survivors.length * 2 + s.buildings.reduce((a, b) => a + b.level, 0);
}

export const TIERS = [
  { name: "Acampamento", score: 0, plots: 12 },
  { name: "Vila", score: 40, plots: 15 },
  { name: "Povoado", score: 80, plots: 18 },
  { name: "Cidade", score: 140, plots: 20 },
  { name: "Grande Cidade", score: 230, plots: 24 },
  { name: "Metrópole", score: 360, plots: 28 },
  { name: "Última Cidade", score: 560, plots: 32 },
];
export function cityTier(s: GameState): { index: number; name: string; plots: number; nextScore: number | null } {
  const score = cityScore(s);
  let idx = 0;
  for (let i = 0; i < TIERS.length; i++) if (score >= (TIERS[i]?.score ?? 0)) idx = i;
  const tier = TIERS[idx] as (typeof TIERS)[number];
  const extra = idx === TIERS.length - 1 ? Math.floor((score - tier.score) / 250) : 0;
  return {
    index: idx,
    name: extra > 0 ? `${tier.name} ${extra + 1}` : tier.name,
    plots: tier.plots + extra * 2,
    nextScore: idx < TIERS.length - 1 ? (TIERS[idx + 1]?.score ?? null) : tier.score + (extra + 1) * 250,
  };
}


// ---------- temporadas: a regra do mundo muda por um tempo ----------
export type SeasonId = "calmaria" | "feira" | "lua-sangue" | "inverno";
export const SEASON_DAYS = 10;
export const SEASONS: Record<SeasonId, { name: string; desc: string; color: string }> = {
  "calmaria": { name: "Calmaria", desc: "Dias tranquilos: produção +10% e moral em alta.", color: "#7ee081" },
  "feira": { name: "Feira dos Comerciantes", desc: "Caravanas toda hora, preços melhores — e mais barulho na cidade.", color: "#f5b942" },
  "lua-sangue": { name: "Lua de Sangue", desc: "Hordas 30% maiores, mas o saque dos mortos rende 60% mais.", color: "#ff5d5d" },
  "inverno": { name: "Inverno Rigoroso", desc: "Fazendas rendem menos e o povo come mais; a horda vem menor e lenta.", color: "#9fd4e8" },
};
const SEASON_ORDER: SeasonId[] = ["calmaria", "feira", "lua-sangue", "inverno"];
export function seasonOf(day: number): { id: SeasonId; name: string; desc: string; color: string; dayInSeason: number; daysLeft: number; next: SeasonId } {
  const idx = Math.floor((day - 1) / SEASON_DAYS);
  const id = SEASON_ORDER[idx % SEASON_ORDER.length] as SeasonId;
  const dayInSeason = ((day - 1) % SEASON_DAYS) + 1;
  return {
    id, ...SEASONS[id], dayInSeason,
    daysLeft: SEASON_DAYS - dayInSeason,
    next: SEASON_ORDER[(idx + 1) % SEASON_ORDER.length] as SeasonId,
  };
}

// ---------- legado (meta-jogo infinito) ----------
export interface LegacyDef { id: string; name: string; desc: string }
export const LEGACY: LegacyDef[] = [
  { id: "oficinas-ancestrais", name: "Oficinas Ancestrais", desc: "+4% de produção para sempre, em todas as eras" },
  { id: "muralha-lendaria", name: "Muralha Lendária", desc: "+4% de dano das defesas para sempre" },
  { id: "nome-na-estrada", name: "Nome na Estrada", desc: "Preços 3% melhores e caravanas mais generosas" },
  { id: "sementeira", name: "Sementeira Guardada", desc: "Cada Nova Era começa com mais recursos" },
];
export function legacyCost(s: GameState, id: string): number {
  return 1 + (s.legacy[id] ?? 0);
}
export function buyLegacy(s: GameState, id: string): string | null {
  const cost = legacyCost(s, id);
  if (s.prestige < cost) return `Precisa de ${cost} de prestígio. Vença Colossos e funde Novas Eras para ganhar.`;
  s.prestige -= cost;
  s.legacy[id] = (s.legacy[id] ?? 0) + 1;
  const def = LEGACY.find((l) => l.id === id);
  addLog(s, `Legado fortalecido: ${def?.name} nível ${s.legacy[id]}. Vale para todas as eras.`, "good");
  return null;
}
export function prestigeGainPreview(s: GameState): number {
  return Math.floor(cityScore(s) / 60) + Math.floor(s.day / 7);
}
export function foundNewEra(s: GameState): string | null {
  if (cityTier(s).index < 5) return "Para fundar uma Nova Era, a cidade precisa virar Metrópole.";
  const gain = prestigeGainPreview(s);
  const carried = {
    era: s.era + 1,
    prestige: s.prestige + gain,
    legacy: s.legacy,
    bestDay: Math.max(s.bestDay, s.day),
    bestScore: Math.max(s.bestScore, cityScore(s)),
    legends: s.legends,
    legendIds: s.legendIds,
    hero: s.hero,
    guns: s.guns,
    gun: s.gun,
    projects: s.projects,
    reputation: s.reputation,
    stats: s.stats,
    achievements: s.achievements,
    fallen: s.fallen,
    tutorial: 99,
  };
  const fresh = newGame();
  Object.assign(s, fresh, carried);
  s.wallHp = wallMax(s); // os talentos do líder já valem na muralha nova
  const seed = 1 + 0.6 * (s.legacy["sementeira"] ?? 0) + (s.era - 1) * 0.25;
  for (const k of RES_KEYS) s.resources[k] = Math.round(s.resources[k] * seed);
  addLog(s, `ERA ${s.era}: uma nova cidade nasce das cinzas da antiga. +${gain} de prestígio. As hordas serão maiores — e vocês, mais fortes.`, "good");
  saveDawn(s);
  return null;
}

// ---------- distritos: cada prédio pertence a um bairro da cidade ----------
export type District = "Produção" | "Comércio" | "Moradia" | "Defesa" | "Saúde e Ciência";
export const DISTRICT_OF: Record<BuildingType, District> = {
  fazenda: "Produção", serraria: "Produção", oficina: "Produção", gerador: "Produção",
  mercado: "Comércio", taverna: "Comércio",
  casa: "Moradia",
  muralha: "Defesa", torre: "Defesa", quartel: "Defesa",
  hospital: "Saúde e Ciência", laboratorio: "Saúde e Ciência",
};
export const DISTRICT_COLOR: Record<District, string> = {
  "Produção": "#d99a5b", "Comércio": "#f5b942", "Moradia": "#ff9d6a",
  "Defesa": "#6ab8ff", "Saúde e Ciência": "#c792ff",
};
export function districtSummary(s: GameState): { district: District; count: number; levels: number }[] {
  const map = new Map<District, { district: District; count: number; levels: number }>();
  for (const b of s.buildings) {
    const d = DISTRICT_OF[b.type];
    const row = map.get(d) ?? { district: d, count: 0, levels: 0 };
    row.count++; row.levels += b.level;
    map.set(d, row);
  }
  return [...map.values()].sort((a, b) => b.levels - a.levels);
}

// ---------- decretos da cidade (efeito bom e ruim ao mesmo tempo) ----------
export type DecreeId = "racionamento" | "turno-noite" | "festival" | "silencio";
export const DECREES: { id: DecreeId; name: string; desc: string }[] = [
  { id: "racionamento", name: "Racionar comida", desc: "Consome 35% menos comida até amanhã, mas o moral cai." },
  { id: "turno-noite", name: "Turno da noite", desc: "Produção noturna quase igual à do dia, mas o povo cansa o dobro." },
  { id: "festival", name: "Festival na praça", desc: "Moral lá em cima até amanhã; consome comida extra e faz barulho." },
  { id: "silencio", name: "Cidade silenciosa", desc: "Ruído cai 45% (horda menor), mas a produção cai 15%." },
];
export function decreeActive(s: GameState, id: DecreeId): boolean {
  return s.decree?.id === id && s.day <= s.decree.untilDay;
}
export function setDecree(s: GameState, id: DecreeId): string | null {
  if (decreeActive(s, id)) return "Esse decreto já está valendo.";
  s.decree = { id, untilDay: s.day };
  const def = DECREES.find((d) => d.id === id);
  addLog(s, `Decreto do dia: ${def?.name}. Vale até o amanhecer.`, "info");
  return null;
}

// ---------- ruído da cidade: produzir forte atrai a horda ----------
const NOISE_OF: Partial<Record<BuildingType, number>> = {
  oficina: 15, serraria: 11, gerador: 8, mercado: 7, taverna: 5, quartel: 4, laboratorio: 3,
};
export interface NoiseInfo {
  value: number; // 0..100
  label: "silenciosa" | "moderado" | "barulhenta" | "ensurdecedora";
  hordeMult: number; // multiplicador do tamanho da horda
  sources: string[];
}
export function noiseLevel(s: GameState): NoiseInfo {
  let raw = s.survivors.length * 0.55;
  const byType = new Map<string, number>();
  for (const b of s.buildings) {
    const base = NOISE_OF[b.type];
    if (!base) continue;
    const workers = BUILDINGS[b.type].role ? Math.min(1.25, 0.35 + workersOf(s, b.id).length * 0.3) : 1;
    const v = base * (0.7 + Math.min(1.6, (b.level - 1) * 0.22)) * workers * (b.hp / 100);
    raw += v;
    byType.set(BUILDINGS[b.type].name, (byType.get(BUILDINGS[b.type].name) ?? 0) + v);
  }
  raw += s.mounts.reduce((sum, m) => sum + (m?.id === "canhao" ? 4 : m?.id === "ninho" ? 2 : 0), 0);
  if (s.caravan) raw += 6;
  if (seasonOf(s.day).id === "feira") raw += 10;
  if (decreeActive(s, "festival")) raw += 14;
  const weather = weatherOfDay(s.day);
  if (weather === "chuva") raw *= 0.55; // chuva abafa o barulho
  else if (weather === "neblina") raw *= 0.9;
  else if (weather === "poeira") raw *= 1.08;
  if (decreeActive(s, "silencio")) raw *= 0.55;
  const value = clamp(Math.round(raw), 0, 100);
  const sources = [...byType.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n]) => n);
  return {
    value,
    label: value < 25 ? "silenciosa" : value < 50 ? "moderado" : value < 75 ? "barulhenta" : "ensurdecedora",
    hordeMult: 0.8 + (value / 100) * 0.7,
    sources,
  };
}

// Lado de onde a horda vem esta noite (determinístico pelo dia).
export function hordeApproachAngle(day: number): number {
  const x = Math.sin(day * 71.7 + 13.3) * 43758.5453;
  return (x - Math.floor(x)) * Math.PI * 2;
}
export function approachLabel(angle: number): string {
  // na cena, +x é leste e +z é sul: a estrada e o portão ficam no sul (π/2)
  const names = ["do leste", "do sudeste", "do sul (estrada)", "do sudoeste", "do oeste", "do noroeste", "do norte", "do nordeste"];
  const idx = Math.round((((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8;
  return names[idx] ?? "do sul (estrada)";
}

// ---------- layout dos terrenos (compartilhado com a cena 3D) ----------
export function plotPosition(plot: number): { x: number; z: number; angle: number } {
  const rings = [
    { count: 6, radius: 6.6, offset: 0.35 },
    { count: 10, radius: 11.6, offset: 0.05 },
    { count: 16, radius: 16.6, offset: 0.22 },
  ];
  let rest = plot;
  for (const ring of rings) {
    if (rest < ring.count) {
      const angle = ring.offset + (rest / ring.count) * Math.PI * 2;
      return { x: Math.cos(angle) * ring.radius, z: Math.sin(angle) * ring.radius, angle };
    }
    rest -= ring.count;
  }
  const angle = plot * 0.7;
  return { x: Math.cos(angle) * 16.6, z: Math.sin(angle) * 16.6, angle };
}

// ---------- clima do dia (determinístico pelo dia; muda a cena e rende bônus) ----------
export type Weather = "limpo" | "chuva" | "neblina" | "poeira";
export const WEATHER_LABEL: Record<Weather, string> = {
  limpo: "Céu limpo, geradores +10%",
  chuva: "Chuva, fazendas +15%",
  neblina: "Neblina sobre as ruínas",
  poeira: "Vento de poeira",
};
export function weatherOfDay(day: number): Weather {
  const x = Math.sin(day * 127.1 + 311.7) * 43758.5453;
  const r = x - Math.floor(x);
  if (r < 0.42) return "limpo";
  if (r < 0.66) return "chuva";
  if (r < 0.85) return "neblina";
  return "poeira";
}

// ---------- previsão da horda (escoteiros avisam antes da noite) ----------
export interface HordeForecast extends NightForecast {
  min: number;
  max: number;
  boss: boolean;
  /** Tranquila: sobra muralha. Perigosa: passa raspando. Brutal: a muralha cai. */
  threat: "tranquila" | "perigosa" | "brutal";
  noise: NoiseInfo;
  approach: string;
  /** Vila que ataca esta noite, no lugar da horda. */
  raid: VilaId | null;
}
export function hordeForecast(s: GameState): HordeForecast {
  const raid = raidTonight(s) ? s.threat : null;
  const base = raid ? raidBase(s, raid) : hordeBase(s);
  const min = Math.max(4, Math.round(base * 0.85));
  const max = Math.max(min, Math.round(base * 1.25));
  const night = forecastNight(s);
  return {
    ...night, min, max,
    boss: raid ? raidTruck(s, raid) : s.day % 7 === 0,
    threat: night.breachAt !== null ? "brutal" : night.wallEnd < 45 ? "perigosa" : "tranquila",
    noise: noiseLevel(s),
    approach: raid ? "pela estrada" : approachLabel(hordeApproachAngle(s.day)),
    raid: raid?.from ?? null,
  };
}

// ---------- bônus de vizinhança (prédios que se ajudam quando perto) ----------
const SYNERGY: Partial<Record<BuildingType, BuildingType[]>> = {
  fazenda: ["mercado", "taverna"],
  serraria: ["oficina"],
  oficina: ["serraria", "gerador"],
  gerador: ["oficina", "laboratorio", "hospital"],
  mercado: ["fazenda", "taverna"],
  taverna: ["mercado", "casa"],
  hospital: ["casa", "laboratorio"],
  laboratorio: ["hospital", "gerador"],
  quartel: ["torre", "muralha"],
  torre: ["quartel", "muralha"],
  muralha: ["torre", "quartel"],
  casa: ["taverna", "hospital", "mercado"],
};
export function adjacencyBonus(s: GameState, b: Building): { mult: number; partners: string[] } {
  const wants = SYNERGY[b.type] ?? [];
  if (!wants.length) return { mult: 1, partners: [] };
  const pos = plotPosition(b.plot);
  const partners: string[] = [];
  for (const other of s.buildings) {
    if (other.id === b.id || !wants.includes(other.type)) continue;
    const op = plotPosition(other.plot);
    if (Math.hypot(op.x - pos.x, op.z - pos.z) < 7.4) partners.push(BUILDINGS[other.type].name);
  }
  const capped = Math.min(3, partners.length);
  return { mult: 1 + capped * 0.12, partners: partners.slice(0, 3) };
}

// ---------- história de cada morador (determinística, para o painel) ----------
const STORY_ORIGIN = [
  "chegou fugindo das ruínas do norte", "foi resgatado(a) numa expedição",
  "bateu no portão numa noite de chuva", "veio com uma caravana e ficou",
  "sobreviveu meses escondido(a) num mercado abandonado",
  "perdeu o grupo inteiro para a horda e seguiu sozinho(a)",
  "conhecia o caminho pelo rio e guiou outros até aqui",
  "foi encontrado(a) dormindo num carro quebrado na estrada",
];
const STORY_QUIRK = [
  "guarda uma foto amassada da vida antiga", "canta baixinho enquanto trabalha",
  "coleciona tampinhas como se fossem moedas", "não dorme sem uma lamparina acesa",
  "ensina as crianças a ler nas tardes livres", "conserta qualquer coisa com arame e paciência",
  "conhece cada atalho das ruínas", "planta flores onde ninguém pediu",
  "conta histórias da cidade antiga na taverna", "treina todo amanhecer, faça chuva ou sol",
];
export function survivorStory(sv: Survivor): string {
  const seed = Math.abs(Math.sin(sv.id * 91.7 + sv.name.length * 13.3) * 10000);
  const origin = STORY_ORIGIN[Math.floor(seed) % STORY_ORIGIN.length] ?? STORY_ORIGIN[0];
  const quirk = STORY_QUIRK[Math.floor(seed / 7) % STORY_QUIRK.length] ?? STORY_QUIRK[0];
  return agree(sv.name, `${origin}; ${quirk}.`);
}

export function heroXpNeed(level: number): number {
  return Math.round(90 * Math.pow(1.38, level - 1));
}
export function gainHeroXp(s: GameState, amount: number) {
  s.hero.xp += amount;
  while (s.hero.xp >= heroXpNeed(s.hero.level)) {
    s.hero.xp -= heroXpNeed(s.hero.level);
    s.hero.level++;
    s.hero.points++;
    addLog(s, `Você subiu para o nível ${s.hero.level}! +1 ponto de talento.`, "good");
  }
}
export function gainSurvivorXp(s: GameState, sv: Survivor, amount: number) {
  sv.xp += amount * (sv.trait === "genio" ? 2 : 1) * (sv.flaw === "teimoso" ? 0.65 : 1) * (1 + 0.15 * (s.hero.skills["lideranca"] ?? 0));
  const need = 60 * Math.pow(1.45, sv.level - 1);
  if (sv.xp >= need) {
    sv.xp -= need;
    sv.level++;
    addLog(s, `${sv.name} (${roleName(sv)}) subiu para o nível ${sv.level}.`, "good");
    if (sv.level >= 7 && !s.legendIds?.includes(sv.id)) {
      s.legendIds = [...(s.legendIds ?? []), sv.id];
      s.legends = [...(s.legends ?? []), {
        name: sv.name, role: sv.role, trait: sv.trait, level: sv.level, day: s.day, era: s.era ?? 1,
      }];
      s.prestige = (s.prestige ?? 0) + 1;
      addLog(s, `${sv.name} virou LENDA da cidade! Entrou para a coleção de lendas (+1 prestígio).`, "good");
    }
  }
}

// ---------- herói: talentos ----------
export interface SkillDef { id: string; branch: string; name: string; desc: string }
export const SKILLS: SkillDef[] = [
  { id: "pontaria", branch: "Combate", name: "Pontaria", desc: "+12% de dano das defesas e tiro mais forte por ponto" },
  { id: "muralha-viva", branch: "Combate", name: "Muralha Viva", desc: "+15% de vida da muralha por ponto" },
  { id: "cacador", branch: "Combate", name: "Caçador de Ruínas", desc: "+18% de loot em expedições por ponto" },
  { id: "logistica", branch: "Cidade", name: "Logística", desc: "+10% de produção de tudo por ponto" },
  { id: "engenharia", branch: "Cidade", name: "Engenharia", desc: "−6% no custo de construir e melhorar por ponto" },
  { id: "medicina", branch: "Cidade", name: "Medicina de Campo", desc: "Sobreviventes curam e recuperam o moral mais rápido" },
  { id: "negociador", branch: "Comércio", name: "Negociador", desc: "Preços 6% melhores na compra e na venda por ponto" },
  { id: "carisma", branch: "Comércio", name: "Carisma", desc: "Caravanas vêm mais seguido e com ofertas melhores" },
  { id: "lideranca", branch: "Comércio", name: "Liderança", desc: "Sobreviventes ganham +15% de XP e moral por ponto" },
];

// ---------- pesquisas infinitas ----------
export interface ResearchDef { id: string; name: string; desc: string }
export const RESEARCH: ResearchDef[] = [
  { id: "irrigacao", name: "Irrigação", desc: "+8% de comida por nível" },
  { id: "serras", name: "Serras Elétricas", desc: "+8% de madeira por nível" },
  { id: "fundicao", name: "Fundição Avançada", desc: "+8% de metal por nível" },
  { id: "baterias", name: "Baterias de Lítio", desc: "+8% de energia por nível" },
  { id: "comercio", name: "Rede Comercial", desc: "+8% de sucata do comércio por nível" },
  { id: "balistica", name: "Balística", desc: "+12% de dano das defesas por nível" },
  { id: "muralhas", name: "Muralhas Reforçadas", desc: "+10% de vida da muralha por nível" },
  { id: "medicina-av", name: "Medicina Avançada", desc: "Cura e moral bem mais rápidos por nível" },
];
export function researchCost(s: GameState, id: string): Partial<Record<ResKey, number>> {
  const lvl = s.research[id] ?? 0;
  return {
    energia: Math.ceil(30 * Math.pow(1.65, lvl)),
    sucata: Math.ceil(40 * Math.pow(1.65, lvl)),
  };
}
export function labLevel(s: GameState): number {
  return s.buildings.filter((b) => b.type === "laboratorio").reduce((a, b) => Math.max(a, b.level), 0);
}

// ---------- expedições ----------
export interface DestDef {
  id: string; name: string; desc: string; secs: number; risk: number; lootMult: number;
  focus: ResKey; // recurso que mais rende lá
  mapX: number; mapY: number; // posição no mapa (0..100), no mesmo rumo de `angle` e mais longe quanto maior a viagem
  angle: number; // direção de saída da cidade (rad)
  project?: string; // projeto raro que pode ser achado
}
export const PROJECT_LABEL: Record<string, string> = {
  "estufa": "Estufa de vidro: fazendas +18% de comida para sempre",
  "torre-besta": "Torre de besta: defesas +14% de dano para sempre",
  "radio": "Rádio da estrada: caravanas vêm mais seguido e mais baratas",
};
export const DESTINATIONS: DestDef[] = [
  { id: "bairro", name: "Bairro Próximo", desc: "Casas vazias aqui do lado. Pouco risco, pouco loot.", secs: 35, risk: 0.08, lootMult: 1, focus: "madeira", mapX: 63, mapY: 77, angle: 0.9 },
  { id: "mercado-velho", name: "Supermercado Abandonado", desc: "O depósito ainda guarda comida. Saqueadores rondam.", secs: 65, risk: 0.22, lootMult: 2.4, focus: "comida", mapX: 82, mapY: 59, angle: 0.1 },
  { id: "hospital-ruinas", name: "Hospital em Ruínas", desc: "Remédios e curativos. Quem voltar, volta tratado — e pode achar a estufa.", secs: 85, risk: 0.3, lootMult: 3.2, focus: "comida", mapX: 21, mapY: 78, angle: 2.6, project: "estufa" },
  { id: "delegacia", name: "Delegacia Tomada", desc: "Armas e metal no cofre. Pode render o projeto da torre de besta.", secs: 95, risk: 0.38, lootMult: 4, focus: "metal", mapX: 18, mapY: 34, angle: 3.6, project: "torre-besta" },
  { id: "ruinas", name: "Ruínas da Cidade Velha", desc: "Onde tudo começou. Tesouros, mortos e talvez gente viva.", secs: 110, risk: 0.42, lootMult: 5, focus: "sucata", mapX: 50, mapY: 12, angle: 4.7 },
  { id: "bunker", name: "Bunker Selado", desc: "Longe e perigoso. Lá dentro pode estar o rádio da estrada.", secs: 150, risk: 0.55, lootMult: 7, focus: "energia", mapX: 82, mapY: 21, angle: 5.6, project: "radio" },
];

// ---------- eventos de escolha ----------
export interface EventChoice {
  label: string;
  /** O que essa escolha costuma dar. */
  hint?: string;
  /** Por que não dá para escolher agora. */
  block?: (s: GameState) => string | null;
  apply: (s: GameState) => string;
}
export interface EventDef {
  id: string;
  title: string;
  text: string;
  choices: EventChoice[];
}
function hurtRandom(s: GameState, amount: number): string {
  const alive = s.survivors.filter((x) => !x.away);
  if (!alive.length) return "";
  const sv = pick(alive);
  sv.hp = clamp(sv.hp - amount * (sv.trait === "resistente" ? 0.5 : 1) * (sv.flaw === "desastrado" ? 1.5 : 1), 1, 100);
  return `${sv.name} se machucou.`;
}
export const EVENTS: EventDef[] = [
  {
    id: "caixa",
    title: "Caixa de suprimentos",
    text: "Um drone antigo caiu perto da muralha com uma caixa lacrada. Pode ser comida, pode ser armadilha de saqueadores.",
    choices: [
      {
        label: "Abrir com cuidado",
        apply: (s) => {
          if (Math.random() < 0.7) {
            const loot = randi(30, 70) + s.day * 4;
            s.resources.comida += loot;
            s.resources.sucata += Math.round(loot / 2);
            return `Suprimentos de verdade! +${loot} de comida e sucata.`;
          }
          return `Era uma armadilha de fumaça. ${hurtRandom(s, 18)}`;
        },
      },
      { label: "Deixar pra lá", apply: () => "Melhor não arriscar. A caixa apodreceu lá fora." },
    ],
  },
  {
    id: "zumbi-preso",
    title: "Preso na cerca",
    text: "Um zumbi ficou preso na cerca externa, rosnando. Os guardas querem usar ele de treino de tiro.",
    choices: [
      {
        label: "Treino de tiro",
        apply: (s) => { gainHeroXp(s, 25); s.stats.zombiesKilled++; return "Treino concluído. A milícia está mais afiada (+XP)."; },
      },
      {
        label: "Estudar no laboratório",
        apply: (s) => {
          if (labLevel(s) > 0) { s.resources.energia += 20; gainHeroXp(s, 40); return "Os cientistas aprenderam muito com o espécime (+XP, +energia)."; }
          return "Sem laboratório, só restou despachar o coitado.";
        },
      },
    ],
  },
  {
    id: "festa",
    title: "Aniversário da cidade",
    text: "Alguém lembrou que hoje faz um tempo que vocês estão vivos. O pessoal quer uma festa na taverna — ou onde der.",
    choices: [
      {
        label: "Festa! (−30 comida)",
        apply: (s) => {
          s.resources.comida = Math.max(0, s.resources.comida - 30);
          for (const sv of s.survivors) sv.happiness = clamp(sv.happiness + 18, 0, 100);
          return "Música, comida quente e risadas. O moral disparou.";
        },
      },
      { label: "Guardar a comida", apply: () => "Prudente. Mas o clima ficou pesado." },
    ],
  },
  {
    id: "doente",
    title: "Morador doente",
    text: "Alguém acordou com febre alta e tosse. Pode ser só cansaço — ou pode espalhar pela cidade inteira.",
    choices: [
      {
        label: "Isolar e tratar (−25 comida, −10 energia)",
        apply: (s) => {
          s.resources.comida = Math.max(0, s.resources.comida - 25);
          s.resources.energia = Math.max(0, s.resources.energia - 10);
          const sick = pick(s.survivors.filter((x) => !x.away));
          if (sick) sick.hp = clamp(sick.hp + 18, 1, 100);
          return "Repouso, caldo quente e isolamento. A febre cedeu sem espalhar.";
        },
      },
      {
        label: "Deixar trabalhando",
        apply: (s) => {
          if (Math.random() < 0.55) return `A doença espalhou. ${hurtRandom(s, 16)} ${hurtRandom(s, 12)}`;
          return "Era só cansaço mesmo. Todo mundo respirou aliviado.";
        },
      },
    ],
  },
  {
    id: "boato-horda",
    title: "Boato da estrada",
    text: "Um viajante jura que viu uma horda enorme se formando nas ruínas. Pode ser verdade, pode ser exagero de quem quer vender munição.",
    choices: [
      {
        label: "Preparar a defesa (−30 madeira)",
        apply: (s) => {
          s.resources.madeira = Math.max(0, s.resources.madeira - 30);
          s.wallHp = Math.min(wallMax(s), s.wallHp + wallMax(s) * 0.35);
          return "Estacas novas, muralha reforçada. Se vierem, que venham.";
        },
      },
      {
        label: "Comprar suprimentos do viajante (−50 sucata)",
        apply: (s) => {
          s.resources.sucata = Math.max(0, s.resources.sucata - 50);
          s.resources.metal += 35;
          s.reputation = clamp(s.reputation + 5, 0, 100);
          return "Metal bom para as torres, e o viajante espalha que aqui se paga bem.";
        },
      },
      { label: "Ignorar o boato", apply: () => "Boato é boato. A cidade segue o dia." },
    ],
  },
  {
    id: "decreto",
    title: "Conselho da cidade",
    text: "Os moradores pedem uma decisão para hoje: apertar o cinto, trabalhar dobrado, festejar ou ficar em silêncio para a horda não ouvir.",
    choices: [
      { label: "Racionar comida hoje", apply: (s) => { setDecree(s, "racionamento"); return "Decreto: racionamento até o amanhecer."; } },
      { label: "Turno da noite hoje", apply: (s) => { setDecree(s, "turno-noite"); return "Decreto: turno da noite até o amanhecer."; } },
      { label: "Festival na praça hoje", apply: (s) => { setDecree(s, "festival"); return "Decreto: festival! Moral alto, mas faz barulho."; } },
      { label: "Cidade silenciosa hoje", apply: (s) => { setDecree(s, "silencio"); return "Decreto: silêncio total. A horda vai ouvir bem menos."; } },
    ],
  },
  {
    id: "chuva",
    title: "Chuva forte",
    text: "Uma tempestade desaba sobre a cidade. A fazenda agradece, mas os telhados sofrem.",
    choices: [
      {
        label: "Coletar água da chuva",
        apply: (s) => { const g = 25 + s.day * 3; s.resources.comida += g; return `As plantações beberam bem: +${g} de comida.`; },
      },
      {
        label: "Reforçar os telhados (−20 madeira)",
        apply: (s) => {
          s.resources.madeira = Math.max(0, s.resources.madeira - 20);
          for (const b of s.buildings) b.hp = clamp(b.hp + 12, 0, 100);
          return "Todo mundo trabalhou junto. Prédios reparados.";
        },
      },
    ],
  },
];

/** Eventos montados na hora, com o que está acontecendo ("flagra:12" é o flagra do morador 12). */
const LIVE: Record<string, (s: GameState, arg: string) => EventDef | null> = {
  ultimato: ultimatumEvent, favor: favorEvent, fugitivo: deserterEvent, flagra: flagraEvent,
};
export function currentEvent(s: GameState): EventDef | null {
  if (!s.pendingEvent) return null;
  const [kind = "", arg = ""] = s.pendingEvent.split(":");
  return LIVE[kind]?.(s, arg) ?? EVENTS.find((e) => e.id === s.pendingEvent) ?? null;
}
/** Uma decisão por vez: as outras esperam na fila. */
export function queueEvent(s: GameState, id: string) {
  if (s.pendingEvent) s.eventQueue.push(id);
  else s.pendingEvent = id;
}
const nextEvent = (s: GameState) => { s.pendingEvent = s.eventQueue.shift() ?? null; };

// ---------- caravana ----------
const MERCHANTS: [string, string][] = [
  ["Dona Zefa", "Trouxe coisa boa, meu filho. Preço de amiga, só hoje."],
  ["Capitão Ramiro", "Cruzei três cidades mortas pra chegar aqui. Valoriza, hein."],
  ["Luna, a Mascate", "O que não se acha nas ruínas, se acha comigo."],
  ["Seu Onofre", "Comércio é confiança. E eu confio em vocês."],
  ["Vera da Estrada", "Vendo, compro e ainda conto as fofocas do fim do mundo."],
];
export function spawnCaravan(s: GameState) {
  const [merchant, line] = pick(MERCHANTS);
  const repBonus = 0.82 + (s.reputation / 100) * 0.36; // reputação boa = preço de amigo
  const bonus = (1 + 0.08 * (s.hero.skills["carisma"] ?? 0)) * repBonus * (s.projects.includes("radio") ? 1.12 : 1)
    * (1 + 0.05 * (s.legacy["nome-na-estrada"] ?? 0)) * (seasonOf(s.day).id === "feira" ? 1.2 : 1);
  const offers: CaravanOffer[] = [];
  const resPool: ResKey[] = ["comida", "madeira", "metal", "energia"];
  // A caravana traz justamente o que está faltando na cidade (e cobra pela escassez).
  const scarce = [...resPool].sort((a, b) => s.resources[a] / RES_BASE_PRICE[a] - s.resources[b] / RES_BASE_PRICE[b]);
  const picks: ResKey[] = [scarce[0] as ResKey, pick(resPool)];
  for (const res of picks) {
    const amount = Math.round((60 + s.day * 14) * rand(0.8, 1.3) * bonus);
    const scarcity = clamp(1.25 - s.resources[res] / 500, 0.8, 1.25);
    const cost = Math.round(amount * RES_BASE_PRICE[res] * rand(0.7, 0.95) * scarcity * (pactWith(s, "porto") ? 0.9 : 1) / repBonus);
    offers.push({
      id: s.nextId++, kind: "resource", res, amount, cost, done: false,
      label: `${amount} de ${RES_LABEL[res].toLowerCase()} por ${cost} de sucata`,
    });
  }
  const recruit = makeSurvivor(s);
  recruit.level = clamp(1 + Math.floor(s.day / 6) + randi(0, 1), 1, 30);
  offers.push({
    id: s.nextId++, kind: "recruit", survivor: recruit, done: false,
    cost: Math.round((90 + recruit.level * 45) / bonus),
    label: `${recruit.name}, ${roleName(recruit).toLowerCase()} de nível ${recruit.level}, quer ficar. ${merchant} garante que é gente de confiança`,
  });
  offers.push({
    id: s.nextId++, kind: "crate", done: false,
    cost: Math.round((70 + s.day * 8) / bonus),
    label: "Caixa misteriosa das ruínas (conteúdo surpresa)",
  });
  s.caravan = { merchant, line, offers };
  addLog(s, `A caravana de ${merchant} entrou pelo portão! Reputação da cidade: ${Math.round(s.reputation)}/100.`, "trade");
}

// ---------- simulação ----------
export interface TickFx { toasts: string[]; sound: "wave" | "raid" | "dawn" | "event" | "knock" | "breach" | "siege" | "blast" | "loss" | "fall" | null }

function startDay(s: GameState, fx: TickFx) {
  const wave = s.wave;
  s.wave = null;
  s.day++;
  const raid = wave?.kind === "saque";
  if (wave) {
    let loot = Math.round(wave.killed * rand(0.8, 1.6) * (1 + s.day * 0.02)
      * (raid ? 1.9 : seasonOf(s.day).id === "lua-sangue" ? 1.6 : 1)); // gente armada carrega mais que zumbi
    if (raid) {
      const metal = Math.round(wave.killed * rand(0.7, 1.1) + (wave.bossKilled ? 25 + s.day * 3 : 0));
      s.resources.metal += metal;
      wave.metal = metal;
      if (wave.bossKilled) gainHeroXp(s, 40);
    } else if (wave.bossKilled) {
      const bossLoot = Math.round(120 + 8 * Math.pow(s.day, 1.35));
      loot += bossLoot;
      s.prestige += 1;
      addLog(s, `O Colosso caiu! Saque lendário: +${bossLoot} de sucata e +1 de prestígio.`, "good");
      gainHeroXp(s, 60);
    }
    s.resources.sucata += loot;
    gainHeroXp(s, 18 + wave.killed * 1.6 + wave.byHero * 0.8);
    s.report = {
      day: s.day - 1, total: wave.total, killed: wave.killed, byHero: wave.byHero, loot, breached: wave.breached,
      boss: wave.bossMaxHp > 0 ? (wave.bossKilled ? "caiu" : "fugiu") : null,
      dead: wave.dead, saved: wave.saved.filter((name) => !wave.dead.includes(name) && !wave.taken.includes(name)),
      kind: wave.kind, from: wave.from, fled: wave.fled, taken: wave.taken, stolen: wave.stolen, metal: wave.metal,
    };
    if (raid) {
      addLog(s, wave.breached
        ? "Amanheceu. O portão está no chão, e os saqueadores já vão longe com o que pegaram."
        : `Amanheceu no dia ${s.day}. O portão segurou o saque: +${loot} de sucata e +${wave.metal} de metal deixados para trás.`, wave.breached ? "bad" : "good");
      afterRaid(s, wave);
    } else if (wave.breached) {
      addLog(s, `Amanheceu. A muralha caiu na noite passada. Vocês juntaram ${loot} de sucata dos corpos.`, "bad");
    } else {
      addLog(s, `Amanheceu no dia ${s.day}. ${wave.killed} zumbis abatidos, +${loot} de sucata saqueada.`, "good");
    }
  }
  fx.sound = "dawn";
  s.bestDay = Math.max(s.bestDay ?? 1, s.day);
  s.bestScore = Math.max(s.bestScore ?? 0, cityScore(s));
  const seasonNow = seasonOf(s.day);
  if (seasonNow.dayInSeason === 1 && s.day > 1) {
    addLog(s, `Começou a temporada: ${seasonNow.name}. ${seasonNow.desc}`, "info");
    fx.toasts.push(`Nova temporada: ${seasonNow.name} (${SEASON_DAYS} dias)`);
  }
  generateMissions(s);
  // Preços do dia (passeio aleatório)
  for (const k of RES_KEYS) {
    if (k === "sucata") continue;
    s.prices[k] = clamp(s.prices[k] * rand(0.78, 1.28), 0.55, 1.9);
  }
  // Caravana
  if (s.caravan) {
    addLog(s, `A caravana de ${s.caravan.merchant} partiu ao amanhecer.`, "trade");
    s.caravan = null;
  }
  if (s.day >= s.nextCaravanDay) {
    spawnCaravan(s);
    s.nextCaravanDay = s.day + Math.max(1, randi(3, 4) - Math.min(1, s.hero.skills["carisma"] ?? 0) - (s.projects.includes("radio") ? 1 : 0) - (seasonOf(s.day).id === "feira" ? 2 : 0));
    fx.toasts.push("Uma caravana chegou ao mercado!");
  }
  // Alguém muito infeliz pode ir embora (menos os últimos: esses não abandonam a cidade)
  const unhappy = s.survivors.length > 3 ? s.survivors.filter((x) => x.happiness < 15 && !x.away && !x.secret) : [];
  if (unhappy.length && Math.random() < 0.5) {
    const sv = pick(unhappy);
    s.survivors = s.survivors.filter((x) => x.id !== sv.id);
    addLog(s, `${sv.name} não aguentou e foi embora durante a noite.`, "bad");
  }
  // Decreto valeu só até o amanhecer
  if (s.decree && s.day > s.decree.untilDay) s.decree = null;
  // Vizinhos e portão: recado de saque vem antes de tudo
  const news = neighborsDawn(s, fx);
  if (news) queueEvent(s, news);
  gateDawn(s, fx);
  // Evento de decisão: garantido a cada poucos dias, às vezes de surpresa
  if (!s.pendingEvent && !raidTonight(s) && (s.day >= (s.nextEventDay ?? 2) || Math.random() < 0.22)) {
    s.pendingEvent = (Math.random() < 0.38 ? neighborEvent(s) : null) ?? pick(EVENTS).id;
    s.nextEventDay = s.day + randi(2, 4);
  }
  if (s.pendingEvent) fx.sound = "event";
  // Moral/comida do amanhecer
  if (s.resources.comida <= 0) {
    addLog(s, "Sem comida! Todo mundo acordou de barriga vazia.", "bad");
    fx.toasts.push("Sem comida! Plante mais ou compre no mercado.");
  }
  saveDawn(s);
}

function finishExpedition(s: GameState, fx: TickFx) {
  const exp = s.expedition;
  if (!exp) return;
  s.expedition = null;
  s.stats.expeditions++;
  const members = s.survivors.filter((x) => exp.memberIds.includes(x.id));
  for (const m of members) m.away = false;
  if (exp.destId.startsWith(RESCUE)) {
    finishRescue(s, exp, members, fx);
    return;
  }
  const sortudo = members.some((m) => m.trait === "sortudo") ? 1.35 : 1;
  const destDef = DESTINATIONS.find((d) => d.id === exp.destId);
  const lootMult = exp.lootMult * sortudo * (1 + 0.18 * (s.hero.skills["cacador"] ?? 0)) * (1 + s.day * 0.05)
    * (exp.recalled ? 0.45 : 1);
  const gains: string[] = [];
  const pool: ResKey[] = ["comida", "madeira", "metal", "energia", "sucata"];
  for (const k of pool) {
    if (Math.random() < 0.75 || k === destDef?.focus) {
      const amount = Math.round(rand(10, 26) * lootMult * (k === destDef?.focus ? 1.9 : 1));
      s.resources[k] += amount;
      gains.push(`+${amount} ${RES_LABEL[k].toLowerCase()}`);
    }
  }
  let extra = "";
  for (const m of members) {
    gainSurvivorXp(s, m, 30 * exp.lootMult);
    if (Math.random() < exp.risk) {
      const dmg = randi(15, 40) * (m.trait === "resistente" ? 0.5 : 1);
      m.hp = clamp(m.hp - dmg, 1, 100);
      extra += ` ${m.name} voltou ferido.`;
    }
  }
  if (Math.random() < exp.risk * 0.6 && s.gate.length < 4) {
    const [n] = arrive(s, 1, { ruins: true, tale: `Estava nas ruínas quando a sua gente me achou. Devo a vida a eles.` });
    if (n) {
      n.held = s.phase === "noite"; // de noite, só pela guarita
      extra += ` Trouxeram ${n.sv.name}, que espera no portão.`;
    }
  }
  if (exp.destId === "hospital-ruinas") {
    for (const m of members) m.hp = clamp(m.hp + 35, 1, 100);
    extra += " Voltaram tratados com remédios do hospital.";
  }
  if (destDef?.project && !s.projects.includes(destDef.project) && Math.random() < 0.45) {
    s.projects.push(destDef.project);
    extra += ` PROJETO RARO: ${PROJECT_LABEL[destDef.project]}!`;
    gainHeroXp(s, 40);
  }
  gainHeroXp(s, 22 * exp.lootMult);
  addLog(s, `Expedição voltou de ${exp.dest}: ${gains.join(", ")}.${extra}`, "good");
  fx.toasts.push(`Expedição voltou: ${gains.join(", ")}`);
}

export function tickGame(s: GameState, dt: number): TickFx {
  const fx: TickFx = { toasts: [], sound: null };
  while (s.pendingEvent && !currentEvent(s)) nextEvent(s); // o assunto se resolveu sozinho
  if (s.pendingEvent || s.fall) return fx; // pausa durante evento e quando a cidade cai
  s.phaseT += dt;
  if (s.wallHp > 0) s.breach = null; // muralha de pé de novo: a brecha fechou

  // Produção contínua (à noite rende 35%: quase todo mundo dorme)
  const prod = productionPerDay(s);
  const phaseFactor = s.phase === "dia" ? 1 : decreeActive(s, "turno-noite") ? 0.9 : 0.35;
  for (const k of RES_KEYS) {
    s.resources[k] += (prod[k] / CYCLE_SECS) * dt * phaseFactor * (CYCLE_SECS / DAY_SECS) * (s.phase === "dia" ? 1 : 1);
  }
  // Consumo de comida e energia
  const use = consumptionPerDay(s);
  s.resources.comida -= (use.comida / CYCLE_SECS) * dt;
  s.resources.energia -= (use.energia / CYCLE_SECS) * dt;
  if (s.resources.comida < 0) s.resources.comida = 0;
  if (s.resources.energia < 0) s.resources.energia = 0;

  // XP de trabalho + cura + moral
  const hasHospital = s.buildings.some((b) => b.type === "hospital");
  const healRate = (hasHospital ? 0.55 : 0.12) * (pactWith(s, "luz") ? 1.35 : 1) * (1 + 0.4 * (s.hero.skills["medicina"] ?? 0)) * (1 + 0.25 * (s.research["medicina-av"] ?? 0));
  const hasTaverna = s.buildings.some((b) => b.type === "taverna");
  const housed = s.survivors.length <= popCap(s);
  const fed = s.resources.comida > 0;
  let moralTarget = 52 + (fed ? 14 : -26) + (housed ? 10 : -18) + (hasTaverna ? 12 : 0) + (hasHospital ? 6 : 0)
    + 3 * (s.hero.skills["lideranca"] ?? 0) + 2 * (s.research["medicina-av"] ?? 0)
    + (decreeActive(s, "festival") ? 16 : 0) + (decreeActive(s, "racionamento") ? -9 : 0)
    + (seasonOf(s.day).id === "calmaria" ? 6 : seasonOf(s.day).id === "feira" ? 6 : seasonOf(s.day).id === "inverno" ? -8 : seasonOf(s.day).id === "lua-sangue" ? -5 : 0)
    + (s.reputation - 50) * 0.04;
  moralTarget = clamp(moralTarget, 5, 97);
  for (const sv of s.survivors) {
    if (sv.away) {
      sv.hunger = clamp((sv.hunger ?? 30) + dt * 0.3, 0, 100);
      sv.energy = clamp((sv.energy ?? 80) - dt * 0.3, 0, 100);
      continue;
    }
    // fome: trabalha, sente fome; com comida na cidade, come e volta
    sv.hunger = clamp((sv.hunger ?? 30) + dt * (sv.buildingId && s.phase === "dia" ? 0.34 : 0.16) * (sv.flaw === "comilao" ? 1.55 : 1), 0, 100);
    if (fed && sv.hunger > 62) {
      sv.hunger = 22;
      s.resources.comida = Math.max(0, s.resources.comida - 1);
    }
    // cansaço: gasta de dia trabalhando, recupera dormindo à noite
    const tiredRate = decreeActive(s, "turno-noite") && s.phase === "noite" ? 0.5 : 0;
    if (s.phase === "noite" && !tiredRate) {
      sv.energy = clamp((sv.energy ?? 80) + dt * 1.5 * (sv.flaw === "insone" ? 0.45 : 1), 0, 100);
    } else if (sv.buildingId) {
      sv.energy = clamp((sv.energy ?? 80) - dt * (0.24 + tiredRate), 0, 100);
    } else {
      sv.energy = clamp((sv.energy ?? 80) + dt * 0.3, 0, 100);
    }
    const starving = sv.hunger > 85;
    sv.hp = clamp(sv.hp + healRate * dt * (fed && !starving ? 1 : 0.15) - (starving ? dt * 0.12 : 0), 1, 100);
    const personalTarget = clamp(moralTarget
      - (sv.flaw === "medroso" && s.phase === "noite" ? 16 : 0)
      - (sv.hunger > 75 ? 14 : 0)
      - (sv.energy < 28 ? 10 : 0), 3, 97);
    sv.happiness += (personalTarget - sv.happiness) * 0.01 * dt;
    if (sv.buildingId && s.phase === "dia") gainSurvivorXp(s, sv, 0.55 * dt);
  }

  // Comércio vivo: o mercado vende para viajantes ao longo do dia
  if (s.phase === "dia" && Math.random() < dt * 0.02) {
    const market = s.buildings.find((b) => b.type === "mercado");
    const seller = market ? workersOf(s, market.id)[0] : undefined;
    if (market && seller) {
      const res = pick(["comida", "madeira", "metal"] as ResKey[]);
      const amount = randi(4, 12);
      if (s.resources[res] > amount + 20) {
        s.resources[res] -= amount;
        const earned = Math.round(amount * RES_BASE_PRICE[res] * s.prices[res] * rand(0.9, 1.3));
        s.resources.sucata += earned;
        addLog(s, `${seller.name} vendeu ${amount} de ${RES_LABEL[res].toLowerCase()} para um viajante (+${earned} sucata).`, "trade");
      }
    }
  }

  // Expedição (na estrada à noite, a horda caça quem está fora)
  if (s.expedition) {
    s.expedition.leftSecs -= dt;
    if (s.phase === "noite" && Math.random() < dt * 0.05) {
      const members = s.survivors.filter((x) => s.expedition?.memberIds.includes(x.id));
      const m = members.length ? pick(members) : undefined;
      if (m) {
        m.hp = clamp(m.hp - randi(8, 20) * (m.flaw === "desastrado" ? 1.5 : 1), 1, 100);
        addLog(s, agree(m.name, `${m.name} foi atacado(a) na estrada durante a noite e voltou mancando.`), "bad");
        fx.toasts.push("A expedição foi atacada na estrada!");
      }
    }
    if (s.expedition.leftSecs <= 0) finishExpedition(s, fx);
  }

  tickNight(s, dt, fx);
  if (s.fall) return fx;

  // Transições de fase
  if (s.phase === "dia" && s.phaseT >= DAY_SECS) {
    s.phase = "noite";
    s.phaseT = 0;
    startNight(s, fx);
  } else if (s.phase === "noite" && s.phaseT >= NIGHT_SECS) {
    s.phase = "dia";
    s.phaseT = 0;
    startDay(s, fx);
  }
  return fx;
}

// Progresso offline: produção parcial, sem ondas (a cidade se vira).
export function applyOffline(s: GameState): string | null {
  const elapsed = (Date.now() - s.lastSeenAt) / 1000;
  s.lastSeenAt = Date.now();
  if (elapsed < 600) return null;
  const capped = Math.min(elapsed, 8 * 3600);
  const cycles = capped / CYCLE_SECS;
  const prod = productionPerDay(s);
  const gains: string[] = [];
  for (const k of RES_KEYS) {
    const amount = Math.round(prod[k] * cycles * 0.4);
    if (amount > 0) {
      s.resources[k] += amount;
      gains.push(`+${fmt(amount)} ${RES_LABEL[k].toLowerCase()}`);
    }
  }
  const foodEaten = Math.round(s.survivors.length * 2.2 * cycles * 0.4);
  s.resources.comida = Math.max(0, s.resources.comida - foodEaten);
  s.wallHp = Math.min(wallMax(s), s.wallHp + wallMax(s) * 0.3);
  const hours = Math.floor(capped / 3600);
  const mins = Math.floor((capped % 3600) / 60);
  return `Enquanto você estava fora (${hours}h${mins > 0 ? ` ${mins}min` : ""}), a cidade trabalhou: ${gains.join(", ")}.`;
}

// ---------- ações do jogador ----------
export function buildAt(s: GameState, plot: number, type: BuildingType): string | null {
  if (s.buildings.some((b) => b.plot === plot)) return "Esse terreno já está ocupado.";
  const cost = buildingCost(s, type, 1);
  if (!canAfford(s, cost)) return "Recursos insuficientes.";
  payCost(s, cost);
  const b: Building = { id: s.nextId++, type, level: 1, plot, hp: 100 };
  s.buildings.push(b);
  s.stats.buildingsBuilt++;
  if (type === "muralha") s.wallHp = Math.min(wallMax(s), s.wallHp + 205);
  gainHeroXp(s, 12);
  addLog(s, `${BUILDINGS[type].name} construído!`, "good");
  // Puxa um morador desempregado da profissão certa
  const def = BUILDINGS[type];
  if (def.role) {
    const idle = s.survivors.find((x) => !x.buildingId && !x.away && x.role === def.role)
      ?? s.survivors.find((x) => !x.buildingId && !x.away);
    if (idle) idle.buildingId = b.id;
  }
  return null;
}

export function upgradeBuilding(s: GameState, buildingId: number): string | null {
  const b = s.buildings.find((x) => x.id === buildingId);
  if (!b) return "Prédio não encontrado.";
  const cost = buildingCost(s, b.type, b.level + 1);
  if (!canAfford(s, cost)) return "Recursos insuficientes para melhorar.";
  payCost(s, cost);
  b.level++;
  s.stats.upgrades++;
  b.hp = clamp(b.hp + 40, 0, 100);
  if (b.type === "muralha") s.wallHp = Math.min(wallMax(s), s.wallHp + 205 * levelMult(b.level));
  gainHeroXp(s, 10 + b.level * 2);
  addLog(s, `${BUILDINGS[b.type].name} melhorado para o nível ${b.level}!`, "good");
  return null;
}

export function repairBuilding(s: GameState, buildingId: number): string | null {
  const b = s.buildings.find((x) => x.id === buildingId);
  if (!b) return "Prédio não encontrado.";
  if (b.hp >= 100) return "Já está inteiro.";
  const cost = { madeira: Math.ceil((100 - b.hp) * 0.5 * b.level), metal: Math.ceil((100 - b.hp) * 0.2 * b.level) };
  if (!canAfford(s, cost)) return "Sem madeira/metal para reparar.";
  payCost(s, cost);
  b.hp = 100;
  addLog(s, `${BUILDINGS[b.type].name} ${MASC.includes(b.type) ? "reparado" : "reparada"} por completo.`, "good");
  return null;
}

export function demolishBuilding(s: GameState, buildingId: number): string | null {
  const b = s.buildings.find((x) => x.id === buildingId);
  if (!b) return "Prédio não encontrado.";
  const refund = Math.round(20 * levelMult(b.level));
  s.resources.madeira += refund;
  for (const sv of s.survivors) if (sv.buildingId === b.id) sv.buildingId = null;
  s.buildings = s.buildings.filter((x) => x.id !== b.id);
  s.wallHp = Math.min(s.wallHp, wallMax(s));
  addLog(s, `${BUILDINGS[b.type].name} demolido (+${refund} de madeira reaproveitada).`, "info");
  return null;
}

export function wallRepairCost(s: GameState): { madeira: number; metal: number } {
  const missing = Math.max(0, wallMax(s) - s.wallHp);
  return { madeira: Math.ceil(missing * 0.16), metal: Math.ceil(missing * 0.05) };
}
export function repairWall(s: GameState): string | null {
  if (s.wallHp >= wallMax(s)) return "A muralha já está inteira.";
  if (s.phase === "noite") return "Com a horda na porta, só dá para remendar. O reparo completo é de dia.";
  const cost = wallRepairCost(s);
  if (!canAfford(s, cost)) return `Falta recurso: precisa de ${cost.madeira} de madeira e ${cost.metal} de metal.`;
  payCost(s, cost);
  s.wallHp = wallMax(s);
  s.breach = null;
  addLog(s, "Muralha reparada e reforçada. Que venha a noite.", "good");
  return null;
}

export function assignSurvivor(s: GameState, survivorId: number, buildingId: number | null): string | null {
  const sv = s.survivors.find((x) => x.id === survivorId);
  if (!sv) return "Morador não encontrado.";
  if (sv.away) return `${sv.name} está em expedição.`;
  if (buildingId !== null) {
    const b = s.buildings.find((x) => x.id === buildingId);
    if (!b) return "Prédio não encontrado.";
    if (!BUILDINGS[b.type].role) return "Esse prédio não tem vagas de trabalho.";
    if (workersOf(s, b.id).length >= slotsFor(b) && sv.buildingId !== b.id) return "Sem vagas livres nesse prédio.";
  }
  sv.buildingId = buildingId;
  return null;
}

export function priceOf(s: GameState, res: ResKey, side: "buy" | "sell"): number {
  const marketBonus = s.buildings.some((b) => b.type === "mercado") ? 1.06 : 1;
  const skill = (1 + 0.06 * (s.hero.skills["negociador"] ?? 0))
    * (1 + 0.03 * (s.legacy?.["nome-na-estrada"] ?? 0))
    * (seasonOf(s.day).id === "feira" ? 1.1 : 1);
  const base = RES_BASE_PRICE[res] * s.prices[res];
  const buy = (base * 1.26) / (marketBonus * skill);
  // bônus somados não podem fazer a revenda pagar mais que a compra (dinheiro infinito)
  return side === "buy" ? buy : Math.min(base * 0.62 * marketBonus * skill, buy * 0.9);
}

export function trade(s: GameState, res: ResKey, side: "buy" | "sell", qty: number): string | null {
  if (res === "sucata" || qty <= 0) return null;
  const price = priceOf(s, res, side);
  if (side === "buy") {
    const cost = Math.ceil(price * qty);
    if (s.resources.sucata < cost) return `Precisa de ${cost} de sucata.`;
    s.resources.sucata -= cost;
    s.resources[res] += qty;
    addLog(s, `Você comprou ${qty} de ${RES_LABEL[res].toLowerCase()} por ${cost} de sucata.`, "trade");
  } else {
    if (s.resources[res] < qty) return `Você só tem ${Math.floor(s.resources[res])} de ${RES_LABEL[res].toLowerCase()}.`;
    const earned = Math.floor(price * qty);
    s.resources[res] -= qty;
    s.resources.sucata += earned;
    addLog(s, `Você vendeu ${qty} de ${RES_LABEL[res].toLowerCase()} por ${earned} de sucata.`, "trade");
  }
  s.stats.trades++;
  gainHeroXp(s, 3);
  return null;
}

export function buyCaravanOffer(s: GameState, offerId: number): string | null {
  const offer = s.caravan?.offers.find((o) => o.id === offerId);
  if (!offer || offer.done) return "Oferta indisponível.";
  if (s.resources.sucata < offer.cost) return `Precisa de ${offer.cost} de sucata.`;
  if (offer.kind === "recruit" && s.survivors.length >= popCap(s)) return "Sem vaga nas casas. Construa ou melhore casas.";
  s.resources.sucata -= offer.cost;
  offer.done = true;
  s.stats.trades++;
  s.reputation = clamp(s.reputation + 4, 0, 100); // negócio fechado melhora o nome da cidade
  if (offer.kind === "resource" && offer.res && offer.amount) {
    s.resources[offer.res] += offer.amount;
    addLog(s, `Negócio fechado com a caravana: +${offer.amount} de ${RES_LABEL[offer.res].toLowerCase()}.`, "trade");
  } else if (offer.kind === "recruit" && offer.survivor) {
    const sv = offer.survivor;
    sv.id = s.nextId++;
    sv.since = s.day;
    sv.trusted = true; // quem vem com a caravana tem quem responda por ele
    s.survivors.push(sv);
    s.stats.survivorsRecruited++;
    addLog(s, `${sv.name} (${roleName(sv)}, nível ${sv.level}) decidiu ficar na cidade!`, "good");
  } else if (offer.kind === "crate") {
    const pool: ResKey[] = ["comida", "madeira", "metal", "energia"];
    const res = pick(pool);
    const amount = Math.round(rand(50, 120) * (1 + s.day * 0.08));
    s.resources[res] += amount;
    addLog(s, `A caixa misteriosa tinha ${amount} de ${RES_LABEL[res].toLowerCase()}!`, "trade");
  }
  gainHeroXp(s, 8);
  return null;
}

export function startExpedition(s: GameState, destId: string): string | null {
  if (s.expedition) return "Já há uma expedição lá fora.";
  if (s.phase === "noite") return "Ninguém sai à noite. Espere o amanhecer.";
  const dest = DESTINATIONS.find((d) => d.id === destId);
  if (!dest) return "Destino inválido.";
  const candidates = s.survivors
    .filter((x) => !x.away && x.hp > 35)
    .sort((a, b) => b.level - a.level)
    .slice(0, 3);
  if (!candidates.length) return "Ninguém em condições de sair.";
  for (const c of candidates) c.away = true;
  const dayLeft = DAY_SECS - s.phaseT;
  const returnsAtNight = dest.secs > dayLeft;
  s.expedition = {
    dest: dest.name, destId: dest.id, recalled: false, returnsAtNight,
    totalSecs: dest.secs, leftSecs: dest.secs,
    memberIds: candidates.map((c) => c.id), risk: dest.risk, lootMult: dest.lootMult,
  };
  addLog(s, `${candidates.map((c) => c.name).join(", ")} saíram rumo a ${dest.name}.${returnsAtNight ? " Não voltam antes de escurecer — a estrada à noite é da horda." : " Devem voltar antes da noite."}`, returnsAtNight ? "bad" : "info");
  return null;
}

export function recallExpedition(s: GameState): string | null {
  const exp = s.expedition;
  if (!exp) return "Nenhuma expedição lá fora.";
  if (exp.recalled) return "Eles já estão voltando correndo.";
  exp.recalled = true;
  exp.leftSecs = Math.min(exp.leftSecs, 12);
  exp.returnsAtNight = s.phase === "noite";
  addLog(s, `Sinal de fumaça no portão: a expedição de ${exp.dest} está voltando correndo (loot menor).`, "info");
  return null;
}

export function buyResearch(s: GameState, id: string): string | null {
  const lvl = s.research[id] ?? 0;
  if (labLevel(s) < 1 + Math.floor(lvl / 3)) return `Precisa de Laboratório nível ${1 + Math.floor(lvl / 3)}.`;
  const cost = researchCost(s, id);
  if (!canAfford(s, cost)) return "Energia/sucata insuficientes para pesquisar.";
  payCost(s, cost);
  s.research[id] = lvl + 1;
  const def = RESEARCH.find((r) => r.id === id);
  addLog(s, `Pesquisa concluída: ${def?.name} nível ${lvl + 1}.`, "good");
  gainHeroXp(s, 14);
  return null;
}

export function buySkill(s: GameState, id: string): string | null {
  if (s.hero.points <= 0) return "Sem pontos de talento. Suba de nível!";
  if ((s.hero.skills[id] ?? 0) >= 5) return "Talento já está no máximo.";
  s.hero.points--;
  s.hero.skills[id] = (s.hero.skills[id] ?? 0) + 1;
  const def = SKILLS.find((x) => x.id === id);
  addLog(s, `Talento aprendido: ${def?.name} nível ${s.hero.skills[id]}.`, "good");
  return null;
}

export function applyEventChoice(s: GameState, choiceIndex: number): string {
  const ev = currentEvent(s);
  const choice = ev?.choices[choiceIndex] ?? ev?.choices[0];
  const block = choice?.block?.(s);
  if (block) return `${block}.`; // a pergunta continua na mesa
  nextEvent(s);
  const result = choice?.apply(s) ?? "";
  if (result) addLog(s, result, "info");
  return result;
}

// ---------- missões do dia ----------
export interface Mission {
  id: number;
  kind: string;
  label: string;
  target: number;
  baseline: number;
  reward: number; // sucata
  claimed: boolean;
}

function missionMetric(s: GameState, kind: string): number {
  switch (kind) {
    case "zombies": return s.stats.zombiesKilled;
    case "build": return s.stats.buildingsBuilt;
    case "upgrade": return s.stats.upgrades;
    case "trades": return s.stats.trades;
    case "expeditions": return s.stats.expeditions;
    case "recruit": return s.stats.survivorsRecruited;
    case "hero": return s.stats.heroKills;
    case "arms": return s.stats.arms;
    default: return 0;
  }
}

const MISSION_DEFS: { kind: string; label: (t: number) => string; target: (day: number) => number }[] = [
  { kind: "zombies", label: (t) => `Abata ${t} inimigos`, target: (d) => Math.round(6 + d * 2.2) },
  { kind: "upgrade", label: (t) => `Melhore prédios ${t === 1 ? "1 vez" : `${t} vezes`}`, target: () => randi(1, 3) },
  { kind: "build", label: () => "Construa 1 prédio novo", target: () => 1 },
  { kind: "trades", label: (t) => `Feche ${t} negócios no comércio`, target: () => randi(2, 5) },
  { kind: "expeditions", label: (t) => `Complete ${t === 1 ? "1 expedição" : `${t} expedições`}`, target: () => randi(1, 2) },
  { kind: "recruit", label: () => "Receba 1 morador novo", target: () => 1 },
  { kind: "arms", label: () => "Melhore ou monte 1 arma", target: () => 1 },
  { kind: "hero", label: (t) => `Abata ${t} inimigos com seus tiros`, target: (d) => Math.min(20, 3 + Math.floor(d / 2)) },
];

export function generateMissions(s: GameState) {
  // Missões concluídas e não resgatadas sobrevivem à renovação.
  const carry = (s.missions ?? []).filter((m) => !m.claimed && missionProgress(s, m) >= m.target);
  const defs = [...MISSION_DEFS].sort(() => Math.random() - 0.5).slice(0, 3);
  s.missions = [...carry, ...defs.map((def) => {
    const target = def.target(s.day);
    return {
      id: s.nextId++,
      kind: def.kind,
      label: def.label(target),
      target,
      baseline: missionMetric(s, def.kind),
      reward: Math.round((25 + s.day * 4) * rand(0.9, 1.4)),
      claimed: false,
    };
  })].slice(0, 5);
}

export function missionProgress(s: GameState, m: Mission): number {
  return clamp(missionMetric(s, m.kind) - m.baseline, 0, m.target);
}

export function claimMission(s: GameState, missionId: number): string | null {
  const m = s.missions.find((x) => x.id === missionId);
  if (!m || m.claimed) return "Missão indisponível.";
  if (missionProgress(s, m) < m.target) return "Missão ainda não concluída.";
  m.claimed = true;
  s.resources.sucata += m.reward;
  gainHeroXp(s, 12);
  addLog(s, `Missão cumprida: ${m.label} (+${m.reward} de sucata).`, "good");
  return null;
}

// ---------- conquistas ----------
export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  reward: number; // sucata
  check: (s: GameState) => boolean;
}
export const ACHIEVEMENTS: AchievementDef[] = [
  { id: "primeira-noite", name: "Primeira Noite", desc: "Sobreviva à primeira noite", reward: 60, check: (s) => s.day >= 2 },
  { id: "cacador-100", name: "Caçador de Mortos", desc: "Abata 100 zumbis no total", reward: 150, check: (s) => s.stats.zombiesKilled >= 100 },
  { id: "cacador-1000", name: "Exterminador", desc: "Abata 1.000 zumbis no total", reward: 800, check: (s) => s.stats.zombiesKilled >= 1000 },
  { id: "cacador-10000", name: "Lenda do Apocalipse", desc: "Abata 10.000 zumbis no total", reward: 5000, check: (s) => s.stats.zombiesKilled >= 10000 },
  { id: "vila", name: "Vila", desc: "Sua cidade vira uma Vila", reward: 120, check: (s) => cityTier(s).index >= 1 },
  { id: "cidade", name: "Cidade de Verdade", desc: "Sua cidade vira uma Cidade", reward: 400, check: (s) => cityTier(s).index >= 3 },
  { id: "metropole", name: "Metrópole", desc: "Sua cidade vira uma Metrópole", reward: 1500, check: (s) => cityTier(s).index >= 5 },
  { id: "ultima", name: "A Última Cidade", desc: "Alcance o nível máximo de cidade", reward: 4000, check: (s) => cityTier(s).index >= 6 },
  { id: "pop-15", name: "Comunidade", desc: "Tenha 15 moradores", reward: 200, check: (s) => s.survivors.length >= 15 },
  { id: "pop-30", name: "Multidão Viva", desc: "Tenha 30 moradores", reward: 600, check: (s) => s.survivors.length >= 30 },
  { id: "exp-10", name: "Explorador", desc: "Complete 10 expedições", reward: 250, check: (s) => s.stats.expeditions >= 10 },
  { id: "comercio-50", name: "Magnata do Fim do Mundo", desc: "Feche 50 negócios", reward: 300, check: (s) => s.stats.trades >= 50 },
  { id: "heroi-5", name: "Líder Nato", desc: "Alcance o nível 5 de herói", reward: 200, check: (s) => s.hero.level >= 5 },
  { id: "heroi-10", name: "Lenda Viva", desc: "Alcance o nível 10 de herói", reward: 700, check: (s) => s.hero.level >= 10 },
  { id: "muralha-5", name: "Fortaleza", desc: "Tenha uma Muralha nível 5", reward: 350, check: (s) => s.buildings.some((b) => b.type === "muralha" && b.level >= 5) },
  { id: "lab-3", name: "Ciência Viva", desc: "Tenha um Laboratório nível 3", reward: 350, check: (s) => labLevel(s) >= 3 },
  { id: "gatilho-50", name: "Dedo no Gatilho", desc: "Abata 50 zumbis com seus tiros", reward: 150, check: (s) => s.stats.heroKills >= 50 },
  { id: "salvou-5", name: "Ninguém Fica para Trás", desc: "Salve 5 moradores cercados", reward: 300, check: (s) => s.stats.saved >= 5 },
  { id: "arsenal", name: "Armeiro", desc: "Tenha uma arma sua no nível 5", reward: 400, check: (s) => Object.values(s.guns).some((n) => n >= 5) },
  { id: "muralha-armada", name: "Muralha Armada", desc: "Monte 4 armas na muralha", reward: 300, check: (s) => s.mounts.filter(Boolean).length >= 4 },
  { id: "saque-3", name: "Portão Fechado", desc: "Repila 3 saques", reward: 350, check: (s) => s.stats.raidsWon >= 3 },
  { id: "olho-vivo", name: "Olho Vivo", desc: "Desmascare 3 infiltrados", reward: 350, check: (s) => s.stats.caught >= 3 },
  { id: "pacto", name: "Boa Vizinhança", desc: "Firme um pacto com outra vila", reward: 250, check: (s) => s.vilas.some((v) => v.pact) },
  { id: "colosso", name: "Matador de Colossos", desc: "Sobreviva a uma noite do Colosso (dia 7+)", reward: 500, check: (s) => s.day >= 8 },
];

export function claimAchievement(s: GameState, id: string): string | null {
  const def = ACHIEVEMENTS.find((a) => a.id === id);
  if (!def) return "Conquista inválida.";
  if (s.achievements.includes(id)) return "Já resgatada.";
  if (!def.check(s)) return "Ainda não desbloqueada.";
  s.achievements.push(id);
  s.resources.sucata += def.reward;
  gainHeroXp(s, 20);
  addLog(s, `Conquista desbloqueada: ${def.name} (+${def.reward} de sucata)!`, "good");
  return null;
}

// Preenche campos novos em saves antigos.
export function normalizeState(s: GameState): GameState {
  s.missions ??= [];
  s.achievements ??= [];
  s.stats.upgrades ??= 0;
  s.stats.heroKills ??= 0;
  s.stats.saved ??= 0;
  s.stats.lost ??= 0;
  s.stats.taken ??= 0;
  s.stats.raidsWon ??= 0;
  s.stats.caught ??= 0;
  s.stats.arms ??= 0;
  s.eventQueue ??= [];
  s.guns ??= { carabina: 1 };
  s.gun ??= "carabina";
  s.mounts ??= [];
  s.guardGear ??= 1;
  s.vilas ??= newVilas();
  s.threat ??= null;
  s.nextRaidDay ??= s.day + 4;
  s.gate ??= [];
  s.clues ??= [];
  s.rumors ??= [];
  s.watch ??= null;
  s.reputation ??= 50;
  s.decree ??= null;
  s.projects ??= [];
  s.nextEventDay ??= s.day + 1;
  s.era ??= 1;
  s.prestige ??= 0;
  s.legacy ??= {};
  s.bestDay ??= s.day;
  s.bestScore ??= 0;
  s.legends ??= [];
  s.legendIds ??= [];
  for (const sv of s.survivors) {
    sv.flaw ??= flawFor(sv);
    sv.hunger ??= 30;
    sv.energy ??= 80;
  }
  if (s.caravan) {
    for (const offer of s.caravan.offers) {
      if (offer.survivor) {
        offer.survivor.flaw ??= flawFor(offer.survivor);
        offer.survivor.hunger ??= 30;
        offer.survivor.energy ??= 80;
      }
    }
  }
  if (s.expedition) {
    s.expedition.destId ??= DESTINATIONS.find((d) => d.name === s.expedition?.dest)?.id ?? "bairro";
    s.expedition.recalled ??= false;
    s.expedition.returnsAtNight ??= false;
  }
  if (s.wave) {
    s.wave.bossHp ??= 0;
    s.wave.bossMaxHp ??= 0;
    s.wave.bossKilled ??= false;
    s.wave.angle ??= hordeApproachAngle(s.day);
    s.wave.inside ??= 0;
    s.wave.sieges ??= [];
    s.wave.gear ??= newGear();
    s.wave.byHero ??= 0;
    s.wave.dead ??= [];
    s.wave.saved ??= [];
    s.wave.leva ??= 0;
    s.wave.kind ??= "horda";
    s.wave.from ??= null;
    s.wave.fled ??= false;
    s.wave.stolen ??= {};
    s.wave.taken ??= [];
    s.wave.turned ??= [];
    s.wave.runner ??= null;
    s.wave.runners ??= 0;
    s.wave.tough ??= 1;
    s.wave.metal ??= 0;
    s.wave.gear.mags ??= {};
  }
  s.breach ??= null;
  s.report ??= null;
  s.fallen ??= [];
  s.fall ??= null;
  s.secondChance ??= true;
  s.dawn ??= null;
  if (!s.missions.length) generateMissions(s);
  return s;
}
