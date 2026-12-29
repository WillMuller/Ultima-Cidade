// Última Cidade — regras da noite: a horda chega em levas (ou um bando de outra
// vila vem saquear), a muralha segura ou rompe, moradores ficam cercados e o
// líder luta. Lógica pura, sem React nem 3D.
import { GUNS, cannonDps, fence, gunLevel, gunStats, guardVest, lightBonus, ownedGuns, roundCost, type Cost, type GunId } from "./arsenal";
import { gateDusk, roleName, spiesFor, turnBitten } from "./gate";
import { VILAS, abduct, plunder, raidBase, raidTonight, raidTruck, type VilaId } from "./neighbors";
import {
  NIGHT_SECS,
  RES_KEYS,
  addLog,
  approachLabel,
  canAfford,
  cityScore,
  cityTier,
  clamp,
  defenseDps,
  hordeApproachAngle,
  newGame,
  noiseLevel,
  payCost,
  pick,
  rand,
  seasonOf,
  wallMax,
  weatherOfDay,
  theBuilding,
  type GameState,
  type ResKey,
  type Role,
  type Survivor,
  type TickFx,
} from "./game";

// ---------- a horda ----------

/** Três levas por noite: quando aparece, que parte da horda vem e o desvio do rumo principal (rad). */
export const LEVAS = [
  { at: 0, share: 0.4, side: -0.5 },
  { at: 13, share: 0.35, side: 0.55 },
  { at: 26, share: 0.25, side: 0 },
] as const;
const BOSS_AT_WALL = 16; // o Colosso é lento: segundos até alcançar a muralha

// Ajuste fino da dificuldade. As curvas acompanham o que uma cidade bem cuidada
// consegue crescer (medido com partidas simuladas): a horda aperta, mas não dispara.
const HORDE_FIRST = 4; // tamanho médio da horda: HORDE_FIRST + HORDE_GROW × dia^HORDE_POW
const HORDE_GROW = 9;
const HORDE_POW = 0.7;
const ZOMBIE_HP = 11;
const ZOMBIE_HP_GROWTH = 1.045;
const ZOMBIE_DPS = 1.05; // dano de cada zumbi na muralha por segundo
const ZOMBIE_DPS_GROWTH = 1.022;
const BOSS_HP = 24; // o Colosso em "zumbis": vida e força
const BOSS_DPS = 5.5;
const BITE = 10; // vida que um morador cercado perde por segundo
const RESCUE = 0.07; // chance por segundo de a guarda salvar sozinha, conforme a força da defesa
const BREACH_RUSH = 4; // quantos entram no instante em que a muralha cai (mais 20% dos que estavam nela)
const INSIDE_AIM = 0.18; // parte dos abates das torres que acerta quem já está nas ruas
const SIEGE_RATE = 0.6; // novos cercos por segundo enquanto há zumbis nas ruas
const SIEGE_PACK = 3; // um morador cercado para cada tantos zumbis nas ruas
const ENTER_RATE = 0.8; // zumbis que passam pela brecha por segundo (mais 3% dos que estão nela)

// Saque: menos gente que uma horda, mas com colete, tiro de longe e pressa.
const RAIDER_TOUGH = 2.2; // vida de um saqueador, em zumbis
const RAIDER_HIT = 2; // dano na muralha, em zumbis
const RAID_TRAVEL = 6;
const RAID_SIDE = 0.28; // eles vêm pela estrada: as levas quase não abrem
const RAID_BREAKS = 0.6; // parte do bando que precisa cair para o resto fugir
const TRUCK_NERVE = 0.78; // com o caminhão inteiro, eles insistem mais
const TRUCK_HP = 9; // caminhão blindado, em saqueadores
const TRUCK_DPS = 4.6;
// O arrombador: corre com dinamite para o portão. Ou cai no caminho, ou leva um pedaço da muralha.
const RUNNERS = [6, 18, 30]; // segundo em que cada um sai
export const RUN_SECS = 9; // tempo até o portão
const BLAST = 0.15; // parte da muralha que a dinamite leva
const RUNNER_TOUGH = 1.6; // vida, em saqueadores
const SAFE_HP = 14; // com esta vida, em vez de morrer, a pessoa é levada
const VEST = 0.8; // o colete tira parte do tiro no corpo; na cabeça, não

export interface Siege {
  /** Morador cercado. */
  id: number;
  /** Segundos desde que a perseguição começou. */
  t: number;
  /** O zumbi já alcançou a pessoa? A cena avisa; sem cena, vale depois de um tempo. */
  contact: boolean;
  /** Saque: já está sendo carregado para fora, há tantos segundos. Ainda dá para soltar. */
  haul?: number;
}
export const HAUL_SECS = 8;

export type OrderId = "fogo" | "sinalizador" | "remendo" | "sino";

export interface Mag {
  ammo: number;
  /** Segundos até o pente novo (0 = arma pronta). */
  reload: number;
}
export interface Gear {
  /** Cada arma tem o seu pente; só a que está na mão recarrega. */
  mags: Partial<Record<GunId, Mag>>;
  /** Recado para o próximo tique ("acabou a munição"). */
  note?: string;
  cool: Record<OrderId, number>;
  /** Segundos restantes de luz do sinalizador e de abrigo do sino. */
  flare: number;
  bell: number;
  /** Segundos em que a brecha recém-fechada aguenta mais do que parece. */
  brace: number;
  fires: { id: number; x: number; z: number; left: number }[];
}

export interface Wave {
  kind: "horda" | "saque";
  /** De que vila vem o saque. */
  from: VilaId | null;
  /** O bando desistiu e fugiu. */
  fled: boolean;
  /** Vida de cada um em zumbis comuns: o tiro do líder conta por ela. */
  tough: number;
  stolen: Cost;
  taken: string[];
  /** Metal largado na estrada (contado ao amanhecer). */
  metal: number;
  /** Moradores mordidos que viraram dentro da cidade. */
  turned: number[];
  sabotage?: boolean;
  /** Quem corre com a dinamite agora: segundos de corrida e quanto já apanhou (0 a 1). */
  runner: { n: number; t: number; hurt: number } | null;
  runners: number;
  total: number;
  alive: number;
  zombieHp: number;
  zombieDps: number;
  killProgress: number;
  killed: number;
  breached: boolean;
  bossHp: number;
  bossMaxHp: number;
  bossKilled: boolean;
  angle: number;
  /** Quantos passaram pela brecha e estão nas ruas. */
  inside: number;
  sieges: Siege[];
  gear: Gear;
  byHero: number;
  dead: string[];
  saved: string[];
  leva: number;
}

/** O que a noite deixou, para o balanço do amanhecer. */
export interface NightReport {
  day: number;
  total: number;
  killed: number;
  byHero: number;
  loot: number;
  breached: boolean;
  boss: "caiu" | "fugiu" | null;
  dead: string[];
  saved: string[];
  // noites de saque (relatórios antigos não têm)
  kind?: Wave["kind"];
  from?: VilaId | null;
  fled?: boolean;
  taken?: string[];
  stolen?: Cost;
  metal?: number;
}

export interface Fallen {
  name: string;
  role: Role;
  level: number;
  day: number;
  era: number;
  how?: "mordida";
}

export const FIRE_SECS = 7;
export const FIRE_RADIUS = 3.4;
const FLARE_SECS = 10;
const FLARE_MULT = 1.7;
const BELL_SECS = 12;
const PATCH = 0.12; // parte da muralha que um remendo devolve
const BRACE_SECS = 9; // ao fechar a brecha, todo mundo escora: o dano cai por um tempo
const BRACE_MULT = 0.4;

export const newGear = (): Gear => ({
  mags: {},
  cool: { fogo: 0, sinalizador: 0, remendo: 0, sino: 0 },
  flare: 0,
  bell: 0,
  brace: 0,
  fires: [],
});

const seasonHorde = (day: number) => {
  const id = seasonOf(day).id;
  return id === "lua-sangue" ? 1.3 : id === "inverno" ? 0.82 : 1;
};
/** Tamanho médio da horda desta noite, antes da sorte. */
export function hordeBase(s: GameState): number {
  return (HORDE_FIRST + HORDE_GROW * Math.pow(s.day, HORDE_POW)) * (1 + cityTier(s).index * 0.08)
    * noiseLevel(s).hordeMult * seasonHorde(s.day) * (1 + 0.12 * ((s.era ?? 1) - 1));
}
const zombieHpOn = (day: number) => ZOMBIE_HP * Math.pow(ZOMBIE_HP_GROWTH, day - 1);
// as primeiras noites batem mais leve: dá tempo de aprender
const zombieDpsOn = (day: number) => ZOMBIE_DPS * Math.pow(ZOMBIE_DPS_GROWTH, day - 1) * Math.min(1, 0.5 + day * 0.055);
const bossHpOn = (day: number) => (day % 7 === 0 ? BOSS_HP * zombieHpOn(day) * (1 + day / 25) : 0);
const bossDpsOn = (day: number) => BOSS_DPS * zombieDpsOn(day) * (1 + day / 40);

/** Tempo entre aparecer no mato e bater na muralha. A neblina esconde; chuva e neve atrasam. */
function travelSecs(day: number): number {
  const weather = weatherOfDay(day);
  return weather === "neblina" ? 4.5 : weather === "chuva" || seasonOf(day).id === "inverno" ? 11 : 8;
}
/** Quantos da horda já apareceram no segundo `t` da noite. */
function arrivedBy(total: number, t: number): number {
  let share = 0;
  for (const l of LEVAS) if (t >= l.at) share += l.share;
  return Math.round(total * Math.min(1, share));
}
/** Inimigos à vista agora: os que já apareceram e ainda estão de pé. */
export const presentNow = (wave: Wave, t: number) => (wave.fled ? 0 : Math.max(0, arrivedBy(wave.total, t) - wave.killed));
/** Na muralha (ou já dentro): os que tiveram tempo de chegar. */
const atWallNow = (wave: Wave, t: number, travel: number) => (wave.fled ? 0 : Math.max(0, arrivedBy(wave.total, t - travel) - wave.killed));

/** Quem vem esta noite: tamanho médio, vida, dano e o grandalhão que vem junto. */
interface Foes {
  size: number;
  hp: number;
  hit: number;
  travel: number;
  bossHp: number;
  bossHit: number;
  /** Parte do bando que precisa cair para a noite acabar. */
  breaks: number;
}
function foesTonight(s: GameState): Foes {
  if (raidTonight(s) && s.threat) {
    const hp = zombieHpOn(s.day) * RAIDER_TOUGH;
    return {
      size: raidBase(s, s.threat), hp, hit: zombieDpsOn(s.day) * RAIDER_HIT, travel: RAID_TRAVEL,
      bossHp: raidTruck(s, s.threat) ? TRUCK_HP * hp * (1 + s.day / 40) : 0, bossHit: TRUCK_DPS * zombieDpsOn(s.day) * (1 + s.day / 60), breaks: RAID_BREAKS,
    };
  }
  return {
    size: hordeBase(s), hp: zombieHpOn(s.day), hit: zombieDpsOn(s.day), travel: travelSecs(s.day),
    bossHp: bossHpOn(s.day), bossHit: bossDpsOn(s.day), breaks: 1,
  };
}

export function levaIndex(t: number): number {
  let i = 0;
  LEVAS.forEach((l, k) => { if (t >= l.at) i = k; });
  return i;
}
/** De onde vem a leva deste momento: perto do rumo da noite, ora de um lado, ora do outro. */
export function levaAngle(wave: Pick<Wave, "angle" | "kind">, day: number, t: number): number {
  return wave.angle + (LEVAS[levaIndex(t)]?.side ?? 0) * (day % 2 ? 1 : -1) * (wave.kind === "saque" ? RAID_SIDE : 1);
}
/** O rumo do portão: por onde entra quem vem pela estrada. */
export const ROAD_ANGLE = Math.PI / 2;

export function startNight(s: GameState, fx: TickFx) {
  gateDusk(s, fx);
  const raid = raidTonight(s) ? s.threat : null;
  const foes = foesTonight(s);
  const total = Math.max(4, Math.round(foes.size * rand(0.85, 1.25)));
  s.wave = {
    kind: raid ? "saque" : "horda",
    from: raid?.from ?? null,
    fled: false,
    tough: raid ? RAIDER_TOUGH : 1,
    stolen: {},
    taken: [],
    metal: 0,
    turned: [],
    runner: null,
    runners: 0,
    total,
    alive: total,
    zombieHp: foes.hp,
    zombieDps: foes.hit,
    killProgress: 0,
    killed: 0,
    breached: false,
    bossHp: foes.bossHp,
    bossMaxHp: foes.bossHp,
    bossKilled: false,
    angle: raid ? ROAD_ANGLE : hordeApproachAngle(s.day),
    inside: 0,
    sieges: [],
    gear: newGear(),
    byHero: 0,
    dead: [],
    saved: [],
    leva: 0,
  };
  if (raid) {
    const { who } = VILAS[raid.from], truck = foes.bossHp > 0;
    addLog(s, `A noite caiu, e ${who} vêm pela estrada: ${total} armados${truck ? " e um caminhão blindado" : ""}.`, "war");
    if (raid.helper) addLog(s, `Aliados ${VILAS[raid.helper].of} cercaram parte do bando antes do portão.`, "good");
    fx.toasts.push(`Saque! ${total} ${VILAS[raid.from].of}${truck ? " e um caminhão blindado" : ""} no portão!`);
    fx.sound = "raid";
  } else {
    if (foes.bossHp > 0) {
      addLog(s, "Um COLOSSO vem com a horda esta noite. Se ele cair, o saque é enorme.", "war");
      fx.toasts.push("Noite do Colosso! Um zumbi gigante se aproxima!");
    }
    addLog(s, `A noite caiu. ${total} mortos vêm ${approachLabel(s.wave.angle)} para a muralha...`, "war");
    fx.toasts.push(`Noite do dia ${s.day}: ${total} zumbis vindo!`);
    fx.sound = "wave";
  }
  if (s.wallHp <= 0) { // sem muralha para derrubar, eles entram direto
    s.breach = levaAngle(s.wave, s.day, 0);
    s.wave.breached = true;
    fx.toasts.push("Sem muralha, eles vão entrar direto. Feche a brecha!");
  }
}

/** A luta desta noite acabou? */
export const nightWon = (s: GameState) => !!s.wave && (s.wave.fled || (s.wave.killed >= s.wave.total && s.wave.bossHp <= 0));

function killOne(s: GameState, wave: Wave, inside: boolean) {
  wave.killed++;
  wave.alive = Math.max(0, wave.total - wave.killed);
  s.stats.zombiesKilled++;
  if (inside) wave.inside = Math.max(0, wave.inside - 1);
  wave.inside = Math.min(wave.inside, wave.alive);
}

function bossFalls(s: GameState, wave: Wave, fx?: TickFx) {
  wave.bossHp = 0;
  wave.bossKilled = true;
  s.stats.zombiesKilled++;
  const raid = wave.kind === "saque";
  addLog(s, raid ? "O caminhão blindado explodiu na frente do portão!" : "O COLOSSO CAIU! A cidade inteira gritou.", "good");
  if (raid) wave.gear.note = "O caminhão explodiu!";
  else fx?.toasts.push("O Colosso caiu!");
}

/** Perderam gente demais: largam tudo e correm para a estrada. */
function raidFlees(s: GameState, wave: Wave) {
  wave.fled = true;
  wave.alive = 0;
  wave.inside = 0;
  wave.bossHp = 0;
  for (const siege of [...wave.sieges]) free(s, wave, siege, "guarda");
  const who = wave.from ? VILAS[wave.from].who : "os saqueadores";
  addLog(s, `${who.charAt(0).toUpperCase()}${who.slice(1)} desistiram e fugiram pela estrada!`, "good");
  wave.gear.note = "Eles estão fugindo!";
}

function breachWall(s: GameState, wave: Wave, fx: TickFx) {
  s.wallHp = 0;
  s.breach = levaAngle(wave, s.day, s.phaseT);
  // quem estava batendo na muralha entra de uma vez; o resto vem atrás
  const raid = wave.kind === "saque";
  const front = atWallNow(wave, s.phaseT, raid ? RAID_TRAVEL : travelSecs(s.day)) - wave.inside;
  if (front > 0) wave.inside += Math.min(front, BREACH_RUSH + front * 0.2);
  if (!wave.breached) {
    addLog(s, raid ? "ARROMBARAM O PORTÃO! Eles vieram buscar mantimento e gente!" : "A MURALHA CAIU! Os mortos estão entrando na cidade!", "war");
    fx.toasts.push(raid ? "Arrombaram o portão! Eles levam mantimento e gente!" : "A muralha caiu! Feche a brecha e proteja sua gente!");
  } else {
    fx.toasts.push("O remendo não aguentou. Eles estão entrando de novo!");
  }
  wave.breached = true;
  fx.sound = "breach";
}

function die(s: GameState, sv: Survivor, wave: Wave, fx: TickFx) {
  s.survivors = s.survivors.filter((x) => x.id !== sv.id);
  s.fallen = [{ name: sv.name, role: sv.role, level: sv.level, day: s.day, era: s.era }, ...s.fallen].slice(0, 80);
  s.stats.lost++;
  wave.dead.push(sv.name);
  for (const x of s.survivors) x.happiness = clamp(x.happiness - 7, 0, 100);
  addLog(s, `${sv.name} (${roleName(sv)}) morreu defendendo a cidade.`, "bad");
  fx.toasts.push(`${sv.name} não resistiu.`);
  fx.sound = "loss";
}

function free(s: GameState, wave: Wave, siege: Siege, how: "guarda" | "fuga" | "sino" | "líder") {
  wave.sieges = wave.sieges.filter((x) => x !== siege);
  const sv = s.survivors.find((x) => x.id === siege.id);
  if (!sv || !siege.contact) return;
  if (how === "líder") {
    if (!wave.saved.includes(sv.name)) wave.saved.push(sv.name);
    s.stats.saved++;
    sv.happiness = clamp(sv.happiness + 12, 0, 100);
    addLog(s, `Você salvou ${sv.name} na última hora.`, "good");
  } else if (how === "guarda") addLog(s, `A guarda chegou a tempo e salvou ${sv.name}.`, "good");
  else if (how === "fuga") addLog(s, `${sv.name} se machucou, mas conseguiu escapar.`, "bad");
}

// A cena mostra os zumbis de verdade e corrige as regras quando elas se adiantam.
/** O zumbi alcançou a pessoa. */
export function siegeContact(s: GameState, id: number) {
  const siege = s.wave?.sieges.find((x) => x.id === id);
  if (siege) siege.contact = true;
}
/** Não há ninguém para perseguir esta pessoa: o cerco se desfaz. */
export function dropSiege(s: GameState, id: number) {
  if (s.wave) s.wave.sieges = s.wave.sieges.filter((x) => x.id !== id);
}
/** A brecha fechou: só conta como "dentro" quem já tinha passado. */
export function settleInside(s: GameState, count: number) {
  if (s.wave) s.wave.inside = Math.min(s.wave.inside, count);
}

export function tickNight(s: GameState, dt: number, fx: TickFx) {
  const wave = s.wave;
  if (!wave || s.phase !== "noite") return;
  const t = s.phaseT;
  const gear = wave.gear;

  // equipamento do líder
  const mag = gear.mags[s.gun];
  if (mag && mag.reload > 0) {
    mag.reload = Math.max(0, mag.reload - dt);
    if (mag.reload === 0) mag.ammo = gunStats(s.gun, gunLevel(s, s.gun)).mag;
  }
  if (gear.note) {
    fx.toasts.push(gear.note);
    gear.note = undefined;
  }
  for (const id of Object.keys(gear.cool) as OrderId[]) gear.cool[id] = Math.max(0, gear.cool[id] - dt);
  gear.flare = Math.max(0, gear.flare - dt);
  gear.bell = Math.max(0, gear.bell - dt);
  gear.brace = Math.max(0, gear.brace - dt);
  for (const f of gear.fires) f.left -= dt;
  gear.fires = gear.fires.filter((f) => f.left > 0);

  const raid = wave.kind === "saque";
  const leva = levaIndex(t);
  if (leva > wave.leva) {
    wave.leva = leva;
    if (wave.alive > 0) {
      fx.toasts.push(leva === LEVAS.length - 1 ? (raid ? "Último grupo do bando!" : "Última leva da noite!") : raid ? "Mais gente chegando pela estrada!" : "Mais zumbis saindo das ruínas!");
      fx.sound = "wave";
    }
  }

  turnBitten(s, wave, fx);
  // quem espionava para eles abre o portão por dentro
  if (raid && !wave.sabotage && t >= 8 && s.wallHp > 0) {
    wave.sabotage = true;
    const spy = spiesFor(s, wave.from)[0];
    if (spy) {
      s.wallHp = Math.max(1, s.wallHp - wallMax(s) * 0.3);
      spy.crimes = (spy.crimes ?? 0) + 1;
      s.clues = [{ day: s.day, text: "Alguém soltou a tranca do portão por dentro, no meio do ataque.", by: spy.id }, ...s.clues].slice(0, 6);
      addLog(s, "TRAIÇÃO! Alguém soltou a tranca do portão por dentro.", "war");
      fx.toasts.push("Traição! Soltaram a tranca do portão por dentro!");
      fx.sound = "siege";
    }
  }

  const travel = raid ? RAID_TRAVEL : travelSecs(s.day);
  const flare = gear.flare > 0 ? FLARE_MULT : 1;
  const dps = defenseDps(s) * flare;
  const shock = fence(s);
  const present = presentNow(wave, t);
  const outside = Math.max(0, atWallNow(wave, t, travel) - wave.inside);

  // torres e guardas
  if (wave.bossHp > 0) {
    wave.bossHp -= (dps * (present > 0 ? 0.45 : 1) + cannonDps(s) * flare) * dt;
    if (wave.bossHp <= 0 && !wave.bossKilled) bossFalls(s, wave, fx);
  }
  if (present > 0) {
    wave.killProgress += (((wave.bossHp > 0 ? dps * 0.55 : dps) + shock.dps * Math.min(shock.crowd, outside)) / wave.zombieHp) * dt;
    while (wave.killProgress >= 1 && presentNow(wave, t) > 0) {
      wave.killProgress -= 1;
      killOne(s, wave, wave.inside >= 1 && Math.random() < INSIDE_AIM);
    }
  } else wave.killProgress = 0;
  if (raid && !wave.fled && wave.killed >= wave.total * (wave.bossHp > 0 ? TRUCK_NERVE : RAID_BREAKS)) raidFlees(s, wave);

  if (raid) tickRunner(s, wave, dt, dps, fx);

  // na muralha
  const atWall = atWallNow(wave, t, travel);
  const bossHits = wave.bossHp > 0 && t >= BOSS_AT_WALL ? (raid ? TRUCK_DPS * zombieDpsOn(s.day) * (1 + s.day / 60) : bossDpsOn(s.day)) : 0;
  if (s.wallHp > 0) {
    s.wallHp = Math.max(0, s.wallHp - (Math.max(0, atWall - wave.inside) * wave.zombieDps + bossHits) * (gear.brace > 0 ? BRACE_MULT : 1) * (1 - shock.guard) * dt);
    if (s.wallHp <= 0) breachWall(s, wave, fx);
  } else {
    const waiting = Math.max(0, atWall - wave.inside);
    if (waiting > 0) wave.inside = Math.min(atWall, wave.inside + (ENTER_RATE + waiting * 0.03) * dt);
  }

  tickInside(s, wave, dt, dps, fx);
  if (!s.survivors.length) cityFalls(s, fx);
}

/** O arrombador sai, corre e, se ninguém o derrubar, explode o portão. */
function tickRunner(s: GameState, wave: Wave, dt: number, dps: number, fx: TickFx) {
  if (wave.fled || s.wallHp <= 0) {
    wave.runner = null;
    return;
  }
  const at = RUNNERS[wave.runners];
  if (!wave.runner && at !== undefined && s.phaseT >= at && presentNow(wave, s.phaseT) > 2) {
    wave.runners++;
    wave.runner = { n: wave.runners, t: 0, hurt: 0 };
    fx.toasts.push("Dinamite! Derrube o arrombador antes do portão!");
    fx.sound = "siege";
  }
  const run = wave.runner;
  if (!run) return;
  run.t += dt;
  // a defesa também mira nele, mas dividida com o resto do bando
  if (Math.random() < dt * clamp((dps / wave.zombieHp) * 0.09, 0.015, 0.11)) runnerFalls(s, wave);
  else if (run.t >= RUN_SECS) {
    wave.runner = null;
    s.wallHp = Math.max(0, s.wallHp - wallMax(s) * BLAST);
    addLog(s, "Explodiram dinamite no portão!", "war");
    if (s.wallHp <= 0) breachWall(s, wave, fx);
    else {
      fx.toasts.push("Explodiram o portão! A muralha perdeu 15%.");
      fx.sound = "blast";
    }
  }
}
function runnerFalls(s: GameState, wave: Wave) {
  wave.runner = null;
  if (presentNow(wave, s.phaseT) > 0) killOne(s, wave, false);
}

/** Inimigos nas ruas: zumbis quebram e matam; saqueadores carregam mantimento e gente. */
function tickInside(s: GameState, wave: Wave, dt: number, dps: number, fx: TickFx) {
  const inside = Math.floor(wave.inside);
  const raid = wave.kind === "saque";
  const bossIn = !raid && wave.bossHp > 0 && s.wallHp <= 0 && s.phaseT >= BOSS_AT_WALL;
  if (raid && inside > 0) plunder(s, wave, inside, dt);
  else if (Math.random() < dt * Math.min(0.8, (inside > 0 ? 0.1 + inside * 0.03 : 0) + (bossIn ? 0.35 : 0))) {
    const b = pick(s.buildings);
    if (b) {
      b.hp = clamp(b.hp - rand(4, 11) * (bossIn ? 1.5 : 1), 5, 100);
      addLog(s, `Zumbis estão destruindo ${theBuilding(b.type)} (integridade ${Math.round(b.hp)}%).`, "war");
    }
  }
  // cidade pequena não perde todo mundo de uma vez: no máximo um terço cercado ao mesmo tempo
  const full = raid && wave.taken.length >= 2 + Math.floor(s.survivors.length / 8); // não cabe mais ninguém no carro
  const maxSieges = inside > 0 && !full ? clamp(Math.ceil(inside / SIEGE_PACK), 1, Math.min(5, Math.ceil(s.survivors.length / 3))) : 0;
  if (wave.gear.bell <= 0 && wave.sieges.length < maxSieges && Math.random() < dt * SIEGE_RATE) {
    const targets = s.survivors.filter((x) => !x.away && !wave.sieges.some((g) => g.id === x.id));
    // guardas sabem se defender; quem já está mal se esconde melhor
    const weight = (x: Survivor) => (x.role === "guarda" ? 0.4 : 1) * (x.hp < 30 ? 0.5 : 1);
    let r = Math.random() * targets.reduce((a, x) => a + weight(x), 0);
    const sv = targets.find((x) => (r -= weight(x)) <= 0);
    if (sv) {
      wave.sieges.push({ id: sv.id, t: 0, contact: false });
      fx.sound = "siege";
    }
  }
  for (const siege of [...wave.sieges]) {
    const sv = s.survivors.find((x) => x.id === siege.id);
    if (!sv || inside === 0) {
      free(s, wave, siege, "guarda");
      continue;
    }
    siege.t += dt;
    if (siege.haul !== undefined) {
      siege.haul += dt;
      if (siege.haul >= HAUL_SECS) {
        wave.sieges = wave.sieges.filter((x) => x !== siege);
        abduct(s, wave, sv, fx);
      } else if (Math.random() < dt * clamp((RESCUE * dps) / wave.zombieHp, 0.03, 0.2)) {
        free(s, wave, siege, "guarda");
        if (presentNow(wave, s.phaseT) > 0) killOne(s, wave, true);
      }
      continue;
    }
    if (!siege.contact && siege.t > 9) siege.contact = true;
    if (!siege.contact) continue;
    sv.hp -= BITE * (1 + 0.006 * Math.min(60, s.day - 1)) * (sv.trait === "resistente" ? 0.55 : 1) * (sv.role === "guarda" ? (guardVest(s) ? 0.3 : 0.6) : 1) * (sv.flaw === "desastrado" ? 1.25 : 1) * dt;
    if (raid && sv.hp <= SAFE_HP) {
      sv.hp = SAFE_HP;
      siege.haul = 0;
      fx.toasts.push(`Estão levando ${sv.name}! Atire em quem carrega!`);
      fx.sound = "siege";
    } else if (sv.hp <= 0) {
      wave.sieges = wave.sieges.filter((x) => x !== siege);
      die(s, sv, wave, fx);
    } else if (Math.random() < dt * clamp(0.03 + (RESCUE * dps) / wave.zombieHp, 0.04, 0.3)) {
      free(s, wave, siege, "guarda");
      if (presentNow(wave, s.phaseT) > 0) killOne(s, wave, true);
    } else if (Math.random() < dt * 0.05 * (sv.energy / 100)) free(s, wave, siege, "fuga");
  }
}

// ---------- o líder ----------

export interface ShotTarget {
  boss?: boolean;
  /** O arrombador com a dinamite. */
  runner?: boolean;
  head?: boolean;
  /** Tiro que passou longe: gasta a bala e mais nada. */
  miss?: boolean;
  /** Quanto da vida este zumbi já perdeu (0 a 1). */
  hurt?: number;
  inside?: boolean;
  /** Morador que ele está cercando. */
  siege?: number;
}
export interface ShotResult {
  fired: boolean;
  killed: boolean;
  /** Parte da vida que o tiro tira de um zumbi comum. */
  power: number;
}

/** O que o líder soma à arma: nível, Pontaria, Balística e os holofotes. */
const leaderMult = (s: GameState) =>
  1 + 0.05 * (s.hero.level - 1) + 0.14 * (s.hero.skills["pontaria"] ?? 0) + 0.055 * (s.research["balistica"] ?? 0) + lightBonus(s);
/** Força do tiro no corpo de um zumbi comum: com a carabina do começo, três derrubam. */
export const shotPower = (s: GameState, id: GunId = s.gun) => gunStats(id, gunLevel(s, id)).power * leaderMult(s);
/** O gatilho (sem mirar) acerta só parte dos tiros: mirar com o dedo ou o mouse compensa. */
export const autoAim = (s: GameState) => Math.min(0.92, 0.65 + lightBonus(s) * 0.7);

export const magOf = (s: GameState, id: GunId = s.gun): Mag =>
  s.wave ? (s.wave.gear.mags[id] ??= { ammo: gunStats(id, gunLevel(s, id)).mag, reload: 0 }) : { ammo: 0, reload: 0 };
/** Troca o pente; metralhadora e granada só com recurso para isso. */
function loadMag(s: GameState, id: GunId): boolean {
  const mag = magOf(s, id), cost = roundCost(s, id);
  if (!canAfford(s, cost)) return false;
  payCost(s, cost);
  mag.ammo = 0;
  mag.reload = gunStats(id, gunLevel(s, id)).reload;
  return true;
}

export function heroShot(s: GameState, target: ShotTarget): ShotResult {
  const wave = s.wave;
  const none = { fired: false, killed: false, power: 0 };
  if (!wave || s.phase !== "noite" || s.pendingEvent || s.fall) return none;
  const id = s.gun, mag = magOf(s);
  if (mag.reload > 0) return none;
  if (mag.ammo <= 0) {
    loadMag(s, id);
    return none;
  }
  mag.ammo--;
  if (mag.ammo === 0 && !loadMag(s, id)) {
    s.gun = "carabina";
    wave.gear.note = `Acabou a munição da ${GUNS[id].name.toLowerCase()}. Você pegou a carabina.`;
  }
  if (target.miss) return { fired: true, killed: false, power: 0 };
  return hit(s, wave, target, shotPower(s, id) * (target.head ? GUNS[id].head : wave.kind === "saque" ? VEST : 1));
}
/** Aplica `power` (em vidas de zumbi comum) num alvo. */
function hit(s: GameState, wave: Wave, target: ShotTarget, power: number): ShotResult {
  if (target.boss) {
    if (wave.bossHp <= 0) return { fired: true, killed: false, power };
    wave.bossHp -= (power * wave.zombieHp) / wave.tough;
    const killed = wave.bossHp <= 0;
    if (killed) bossFalls(s, wave);
    return { fired: true, killed, power };
  }
  if (target.runner) {
    const run = wave.runner;
    if (!run) return { fired: true, killed: false, power: 0 };
    run.hurt += power / wave.tough / RUNNER_TOUGH;
    if (run.hurt < 0.999) return { fired: true, killed: false, power };
    runnerFalls(s, wave);
    wave.byHero++;
    s.stats.heroKills++;
    return { fired: true, killed: true, power };
  }
  const dealt = power / wave.tough, killed = (target.hurt ?? 0) + dealt >= 0.999;
  if (killed) heroKill(s, target);
  return { fired: true, killed, power: dealt };
}
/** Chumbo espalhado, flecha que atravessou ou estilhaço: parte do dano em quem estava perto. */
export function heroSplash(s: GameState, target: ShotTarget, id: GunId, share: number): ShotResult {
  const wave = s.wave;
  if (!wave || s.phase !== "noite") return { fired: false, killed: false, power: 0 };
  return hit(s, wave, target, shotPower(s, id) * share);
}

const BURN = 0.3; // vida que o fogo tira de um zumbi por segundo (o Colosso sente mais: é grande)
/** Zumbi dentro do fogo por `secs` segundos de jogo. */
export function heroBurn(s: GameState, target: ShotTarget, secs: number): ShotResult {
  const wave = s.wave;
  if (!wave) return { fired: false, killed: false, power: 0 };
  if (target.runner) return hit(s, wave, target, BURN * 1.6 * secs);
  if (target.boss) {
    wave.bossHp -= (secs * 1.2 * wave.zombieHp) / wave.tough;
    const killed = wave.bossHp <= 0;
    if (killed) bossFalls(s, wave);
    return { fired: true, killed, power: 0 };
  }
  const power = (BURN * secs) / wave.tough;
  const killed = (target.hurt ?? 0) + power >= 0.999;
  if (killed) heroKill(s, target);
  return { fired: true, killed, power };
}

/** Conta uma morte causada pelo líder (tiro ou fogo) e solta quem estava cercado. */
export function heroKill(s: GameState, target: Pick<ShotTarget, "inside" | "siege">) {
  const wave = s.wave;
  if (!wave || presentNow(wave, s.phaseT) <= 0) return;
  killOne(s, wave, !!target.inside);
  wave.byHero++;
  s.stats.heroKills++;
  const siege = target.siege === undefined ? undefined : wave.sieges.find((x) => x.id === target.siege);
  if (siege) free(s, wave, siege, "líder");
}

export function reloadGun(s: GameState): string | null {
  if (!s.wave) return null;
  const mag = magOf(s);
  if (mag.reload > 0 || mag.ammo >= gunStats(s.gun, gunLevel(s, s.gun)).mag) return null;
  return loadMag(s, s.gun) ? null : "Falta recurso para essa munição.";
}
export function switchGun(s: GameState, id: GunId): string | null {
  if (!gunLevel(s, id)) return "Você ainda não tem essa arma.";
  s.gun = id;
  return null;
}
/** A próxima arma da lista, para a tecla de troca. */
export function nextGun(s: GameState): string | null {
  const own = ownedGuns(s);
  s.gun = own[(own.indexOf(s.gun) + 1) % own.length] ?? "carabina";
  return null;
}

// ---------- ordens ----------

export interface OrderDef {
  id: OrderId;
  name: string;
  desc: string;
  cool: number;
}
export const ORDERS: OrderDef[] = [
  { id: "fogo", name: "Fogo", desc: "Garrafa com fogo onde você escolher. Queima quem estiver em volta por 7 segundos.", cool: 13 },
  { id: "sinalizador", name: "Sinalizador", desc: "Ilumina a horda: torres e guardas causam 70% mais dano por 10 segundos.", cool: 24 },
  { id: "remendo", name: "Remendo", desc: "Devolve 12% da muralha na hora. Se ela caiu, fecha a brecha e segura por alguns segundos.", cool: 18 },
  { id: "sino", name: "Sino", desc: "Todo mundo para dentro: por 12 segundos ninguém é cercado.", cool: 34 },
];

export function orderCost(s: GameState, id: OrderId): Partial<Record<ResKey, number>> {
  const grow = Math.pow(s.day, 0.75);
  if (id === "fogo") return { madeira: Math.ceil(3 * grow) + 3, sucata: Math.ceil(2 * grow) + 6 };
  if (id === "sinalizador") return { energia: Math.ceil(3 * grow) + 5 };
  if (id === "remendo") return { madeira: Math.ceil(wallMax(s) * PATCH * 0.24), metal: Math.ceil(wallMax(s) * PATCH * 0.08) };
  return {};
}

/** Por que a ordem não pode ser dada agora (null = pode). */
export function orderBlock(s: GameState, id: OrderId): string | null {
  const wave = s.wave;
  if (!wave || s.phase !== "noite") return "As ordens valem durante a noite.";
  if (wave.gear.cool[id] > 0) return `Pronto em ${Math.ceil(wave.gear.cool[id])}s.`;
  if (id === "sino" && wave.inside < 1) return "O sino é para quando eles entram na cidade.";
  if (id === "remendo" && s.wallHp >= wallMax(s)) return "A muralha está inteira.";
  if (!canAfford(s, orderCost(s, id))) return "Faltam recursos para essa ordem.";
  return null;
}

export function giveOrder(s: GameState, id: OrderId, at?: { x: number; z: number }): string | null {
  const block = orderBlock(s, id);
  if (block) return block;
  const wave = s.wave as Wave;
  if (id === "fogo" && !at) return "Escolha onde o fogo cai.";
  payCost(s, orderCost(s, id));
  wave.gear.cool[id] = ORDERS.find((o) => o.id === id)?.cool ?? 20;
  if (id === "fogo" && at) wave.gear.fires.push({ id: s.nextId++, x: at.x, z: at.z, left: FIRE_SECS });
  if (id === "sinalizador") wave.gear.flare = FLARE_SECS;
  if (id === "remendo") {
    const wasOpen = s.wallHp <= 0;
    s.wallHp = Math.min(wallMax(s), s.wallHp + wallMax(s) * PATCH);
    s.breach = null;
    if (wasOpen) {
      wave.gear.brace = BRACE_SECS;
      addLog(s, "A brecha foi fechada às pressas. Agora é tirar os que entraram.", "good");
    }
  }
  if (id === "sino") {
    wave.gear.bell = BELL_SECS;
    for (const siege of [...wave.sieges]) free(s, wave, siege, "sino");
    addLog(s, "O sino tocou: todo mundo para dentro de casa.", "info");
  }
  return null;
}

// ---------- previsão ----------

export interface NightForecast {
  /** Muralha ao amanhecer, em %, se ninguém fizer mais nada. */
  wallEnd: number;
  /** Segundo da noite em que ela cai (null = aguenta). */
  breachAt: number | null;
}
/** Roda a noite que vem com as defesas de agora, sem o líder. */
export function forecastNight(s: GameState): NightForecast {
  const f = foesTonight(s), shock = fence(s), cannon = cannonDps(s);
  const total = Math.max(4, Math.round(f.size * 1.08));
  const dps = defenseDps(s);
  let wall = s.wallHp, killed = 0, boss = f.bossHp;
  const step = 0.5;
  for (let t = 0; t < NIGHT_SECS; t += step) {
    if (killed >= total * (boss > 0 && f.breaks < 1 ? TRUCK_NERVE : f.breaks) && (boss <= 0 || f.breaks < 1)) break;
    const present = Math.max(0, arrivedBy(total, t) - killed);
    const outside = Math.max(0, arrivedBy(total, t - f.travel) - killed);
    if (present > 0) killed += Math.min(present, (((boss > 0 ? dps * 0.55 : dps) + shock.dps * Math.min(shock.crowd, outside)) / f.hp) * step);
    if (boss > 0) boss -= (dps * (present > 0 ? 0.45 : 1) + cannon) * step;
    wall -= (Math.max(0, arrivedBy(total, t - f.travel) - killed) * f.hit + (boss > 0 && t >= BOSS_AT_WALL ? f.bossHit : 0)) * (1 - shock.guard) * step;
    if (wall <= 0) return { wallEnd: 0, breachAt: t };
  }
  return { wallEnd: Math.round((wall / Math.max(1, wallMax(s))) * 100), breachAt: null };
}

// ---------- queda da cidade ----------

export interface Fall {
  day: number;
  dead: string[];
  prestige: number;
}

/** Fotografia da cidade ao amanhecer, para a segunda chance. */
export function saveDawn(s: GameState) {
  s.dawn = JSON.stringify({ ...s, phase: "dia", phaseT: 0, wave: null, dawn: null, report: null });
}

function cityFalls(s: GameState, fx: TickFx) {
  if (s.fall) return;
  s.fall = { day: s.day, dead: s.wave?.dead ?? [], prestige: Math.floor(s.day / 7) };
  s.bestDay = Math.max(s.bestDay, s.day);
  s.bestScore = Math.max(s.bestScore, cityScore(s));
  fx.sound = "fall";
}

export const canReturn = (s: GameState) => s.secondChance && !!s.dawn;

/** Volta ao amanhecer do dia da queda, uma vez por cidade, com ajuda para virar o jogo. */
export function takeSecondChance(s: GameState): string | null {
  if (!canReturn(s) || !s.dawn) return "A segunda chance desta cidade já foi usada.";
  const dawn = s.dawn;
  Object.assign(s, JSON.parse(dawn) as GameState, { dawn, secondChance: false, fall: null, report: null, breach: null });
  s.lastSeenAt = Date.now();
  s.wallHp = wallMax(s);
  s.resources.madeira += 60 + s.day * 12;
  s.resources.metal += 25 + s.day * 5;
  for (const sv of s.survivors) sv.hp = Math.max(sv.hp, 70);
  addLog(s, "Vocês acordaram do pesadelo. A muralha está de pé, e alguém da estrada deixou madeira e metal no portão.", "good");
  return null;
}

/** Cidade nova depois da queda: o líder leva o que aprendeu. */
export function rebuildAfterFall(s: GameState): string | null {
  if (!s.fall) return "A cidade ainda está de pé.";
  const carried = {
    era: s.era,
    prestige: s.prestige + s.fall.prestige,
    legacy: s.legacy,
    bestDay: s.bestDay,
    bestScore: s.bestScore,
    legends: s.legends,
    legendIds: s.legendIds,
    hero: s.hero,
    guns: s.guns,
    gun: s.gun,
    stats: s.stats,
    achievements: s.achievements,
    fallen: s.fallen,
    tutorial: 99,
  };
  const day = s.fall.day;
  Object.assign(s, newGame(), carried);
  s.wallHp = wallMax(s); // os talentos do líder já valem na muralha nova
  const seed = 1 + 0.6 * (s.legacy["sementeira"] ?? 0) + (s.era - 1) * 0.25;
  for (const k of RES_KEYS) s.resources[k] = Math.round(s.resources[k] * seed);
  addLog(s, `A cidade caiu no dia ${day}. Você achou outro grupo na estrada, e juntos levantaram esta aqui.`, "info");
  saveDawn(s);
  return null;
}

