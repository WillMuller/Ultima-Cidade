// Última Cidade — o portão: quem chega espera do lado de fora até alguém
// decidir. A maioria só quer um teto. Alguns roubam, alguns espionam para outra
// vila, alguns foram mordidos. As perguntas dão pistas, nunca certeza.
// Lógica pura, sem React nem 3D.
import {
  ROLE_LABEL,
  addLog,
  clamp,
  gainHeroXp,
  isWoman,
  joinNames,
  makeSurvivor,
  pick,
  popCap,
  queueEvent,
  randi,
  workersOf,
  RES_LABEL,
  theBuilding,
  type EventDef,
  type GameState,
  type ResKey,
  type Role,
  type Survivor,
  type TickFx,
} from "./game";
import { features } from "./appearance";
import type { Wave } from "./night";
import { VILAS, changeRelation, vilaOf, type VilaId } from "./neighbors";

export type Secret = "ladrao" | "espiao" | "infectado";
export type QuestionId = "origem" | "oficio" | "mochila" | "bracos";
/** ok: nada de errado. estranho: pode ser nada. grave: bandeira vermelha. */
export type Mark = "ok" | "estranho" | "grave";
export interface Answer {
  q: QuestionId;
  mark: Mark;
  text: string;
}
export interface Newcomer {
  sv: Survivor;
  day: number;
  tale: string;
  /** O que a sentinela reparou enquanto a pessoa esperava. */
  hunch: string;
  answers: Answer[];
  /** Passando a noite na guarita, atrás da grade. */
  held: boolean;
  /** Já passou uma noite na guarita: não está mordido. */
  clean: boolean;
  /** Veio junto com esta pessoa. */
  with: string | null;
}
/** Algo sumiu, alguém viu alguma coisa. */
export interface Clue {
  day: number;
  text: string;
  by: number;
}

export const QUESTIONS: { id: QuestionId; ask: string; about: string; finds: Partial<Record<Secret, number>> }[] = [
  { id: "origem", ask: "De onde você vem?", about: "Pega quem inventa história: espiões de outra vila.", finds: { espiao: 1 } },
  { id: "oficio", ask: "O que você sabe fazer?", about: "Pega quem mente sobre a profissão.", finds: { espiao: 0.6, ladrao: 0.6 } },
  { id: "mochila", ask: "Abra a mochila.", about: "Pega ladrão, e às vezes espião.", finds: { ladrao: 1, espiao: 0.5 } },
  { id: "bracos", ask: "Mostre os braços.", about: "Pega quem foi mordido.", finds: { infectado: 1 } },
];
export const questionsLeft = (s: GameState, n: Newcomer) =>
  Math.max(0, 2 + ((s.hero.skills["lideranca"] ?? 0) > 0 ? 1 : 0) - n.answers.length);
/** Quantas pessoas cabem na guarita. */
export const cells = (s: GameState) => (s.buildings.some((b) => b.type === "quartel") ? 2 : 1);

const TALES = [
  "Vi a fumaça da taverna de longe. Faz três dias que sigo ela.",
  "Me disseram na estrada que aqui ainda tem lei. Só quero dormir sem medo.",
  "Não peço de graça. Trabalho por comida e um canto.",
  "O grupo em que eu andava acabou ontem. Não tenho para onde ir.",
  "Passei a noite em cima de uma árvore ouvindo eles embaixo. Deixa eu entrar.",
  "Ouvi o rádio de vocês. Achei que era mentira.",
  "Tenho duas mãos boas e não como muito.",
  "Se não puder ficar, só me deixem encher o cantil.",
  "Conheci esta estrada quando ainda passava ônibus. Nunca pensei em bater num portão.",
  "Disseram que vocês precisam de gente. Eu preciso de um lugar.",
];
const ORIGIN_OK = [
  "Do sítio do meu avô, depois do rio. Sobrou só eu.",
  "Vim pelo trilho do trem desde a capital. Faz onze dias que não vejo uma cama.",
  "De um posto na rodovia. Éramos seis. Eles chegaram de madrugada.",
  "Da cidade velha. Saí pelo esgoto com a roupa do corpo.",
  "Do litoral. Lá os mortos saem da água.",
];
const ORIGIN_ODD = [
  "De vários lugares. Não gosto de falar disso.",
  "Do norte. Ou nordeste. Andei muito, perdi a conta.",
  "Isso importa? Estou com fome.",
];
const ORIGIN_SPY: Record<VilaId, string> = {
  ferrugem: "“Do sul, a pé.” Mas a barra da calça está preta de graxa de caminhão.",
  luz: "“De lugar nenhum. A luz me trouxe.” No pescoço, a corrente da Irmandade.",
  porto: "“De barco.” Faz anos que não passa barco, e o casaco tem o selo do Porto Seco.",
  rodeio: "“Vim andando.” A bota ainda está com a espora.",
};
const TRADE_OK: Record<Role, string> = {
  fazendeiro: "Planto milho desde criança. Me dá um canto de terra e eu mostro.",
  lenhador: "Machado. Uma árvore por manhã, se tiver café.",
  ferreiro: "Solda, forja, dobradiça. Olha as queimaduras na mão.",
  engenheiro: "Painel, bateria, fio. Já liguei um bairro inteiro com sucata.",
  medico: "Plantão de hospital por nove anos. Sei costurar gente no escuro.",
  comerciante: "Vendo qualquer coisa a qualquer um. E anoto tudo.",
  guarda: "Fui vigilante de banco. Não durmo em serviço.",
  cientista: "Dava aula de química. Sei fazer sabão, remédio e pólvora.",
  taverneiro: "Cozinho para cinquenta com duas panelas.",
};
const TRADE_ODD = [
  "Um pouco de tudo. Aprendo rápido.",
  "Faz tempo que não trabalho com isso, mas lembro.",
  "Depende. Do que vocês precisam?",
];
const BAG_OK = [
  "Uma manta, duas latas e uma foto de família.",
  "Água, uma faca de pão e um rádio quebrado.",
  "Um caderno molhado e meia rapadura.",
  "Sementes num vidro de remédio e um par de meias.",
];
const BAG_ODD = [
  "Três relógios e nenhuma comida. Diz que eram do pai.",
  "Não quis abrir o bolso da frente. Diz que é coisa de família.",
  "Muita munição para quem diz que não tem arma.",
];
const BAG_THIEF = [
  "Gazuas, um pé de cabra e carteiras de outras pessoas.",
  "Um molho com mais de vinte chaves e joias com nomes diferentes.",
  "Um caderno com o horário de cada caravana da região, e o que elas levam.",
];
const ARMS_OK = [
  "Arranhão de arame, já seco. Nada de mordida.",
  "Braços limpos, só queimados de sol.",
  "Uma cicatriz antiga de cirurgia. Nada novo.",
];
const ARMS_ODD = [
  "Um pano amarrado no punho. Diz que foi caco de vidro.",
  "Mostrou um braço só. O outro, diz que dói.",
  "Está suando frio, e o dia não está quente.",
];
const ARMS_BITE = [
  "Debaixo da manga, uma mordida. Diz que foi cachorro.",
  "A marca é de dentes, e a pele em volta está cinza.",
];
const HUNCH_OK = [
  "Agradeceu pela água e dividiu o pão com o cachorro da guarda.",
  "Ficou olhando as crianças na praça e sorriu.",
  "Sentou na sombra e dormiu na hora, de cansaço.",
  "Ajudou a guarda a empurrar uma carroça sem ninguém pedir.",
  "Chegou mancando, mas de cabeça erguida.",
];
const HUNCH_ODD: Record<Secret, string[]> = {
  ladrao: ["Perguntou duas vezes onde fica o depósito.", "Não tira os olhos do cadeado do portão."],
  espiao: ["Contava os guardas em voz baixa.", "Fez perguntas demais sobre a muralha."],
  infectado: ["Treme de frio com o sol a pino.", "Não quis chegar perto do hospital."],
};
const SECRETS: Secret[] = ["ladrao", "espiao", "infectado"];

// ---------- chegadas ----------

/** Quem é essa pessoa de verdade? Os primeiros são sempre honestos. */
function rollSecret(s: GameState, ruins: boolean): Secret | undefined {
  if (s.day < 4) return undefined;
  if (Math.random() > Math.min(0.42, 0.24 + s.day * 0.008)) return undefined;
  if (ruins) return "infectado"; // das ruínas não vem espião
  const r = Math.random();
  return r < 0.42 ? "ladrao" : r < 0.72 ? "espiao" : "infectado";
}

/** Põe gente nova esperando do lado de fora. */
export function arrive(s: GameState, count: number, o: { ruins?: boolean; role?: Role; level?: number; tale?: string; spyFor?: VilaId | null } = {}): Newcomer[] {
  const group: Newcomer[] = [];
  let dirty = false; // numa família, no máximo um esconde alguma coisa
  for (let i = 0; i < count; i++) {
    const sv = makeSurvivor(s, o.role);
    const secret = o.spyFor !== undefined ? (o.spyFor ? "espiao" : undefined) : dirty ? undefined : rollSecret(s, !!o.ruins);
    // quem tem algo a esconder se vende melhor
    sv.level = o.level ?? clamp(1 + Math.floor(s.day / 9) + (Math.random() < (secret ? 0.65 : 0.25) ? 1 : 0), 1, 30);
    if (secret) {
      dirty = true;
      sv.secret = secret;
      if (secret === "espiao") {
        const foes = s.vilas.filter((v) => !v.pact && v.relation < 10);
        if (o.spyFor) sv.from = o.spyFor;
        else if (foes.length) sv.from = pick(foes).id;
        else sv.secret = "ladrao";
      }
    }
    const odd = Math.random() < (sv.secret ? 0.42 : 0.13);
    group.push({
      sv, day: s.day, tale: o.tale ?? pick(TALES), hunch: odd ? pick(HUNCH_ODD[sv.secret ?? pick(SECRETS)]) : pick(HUNCH_OK),
      answers: [], held: false, clean: false, with: group[0]?.sv.name ?? null,
    });
  }
  s.gate.push(...group);
  return group;
}

/** Movimento do portão a cada manhã. */
function knock(s: GameState, fx: TickFx) {
  if (s.gate.length >= 3) return;
  const room = s.survivors.length + s.gate.length < popCap(s);
  const chance = s.day === 2 ? 1 : (room ? 0.52 : 0.2) + (s.reputation - 50) * 0.003;
  if (Math.random() > chance) return;
  const r = Math.random();
  const group = arrive(s, s.day === 2 || r < 0.72 ? 1 : r < 0.94 ? 2 : 3);
  const names = group.map((n) => n.sv.name);
  fx.toasts.push(names.length === 1 ? `${names[0]} espera no portão.` : `${joinNames(names)} esperam no portão.`);
  fx.sound ??= "knock";
}

// ---------- conversa no portão ----------

const newcomer = (s: GameState, id: number) => s.gate.find((n) => n.sv.id === id);

export function askNewcomer(s: GameState, id: number, q: QuestionId): string | null {
  const n = newcomer(s, id);
  if (!n) return "Essa pessoa já foi embora.";
  if (n.answers.some((a) => a.q === q)) return "Você já perguntou isso.";
  if (!questionsLeft(s, n)) return `${n.sv.name} se cansou de perguntas.`;
  const { secret, from, role } = n.sv;
  const fits = secret ? (QUESTIONS.find((x) => x.id === q)?.finds[secret] ?? 0) : 0;
  const r = Math.random();
  const mark: Mark = fits > 0
    ? r < 0.5 * fits + 0.06 * (s.hero.skills["lideranca"] ?? 0) ? "grave" : r < 0.5 * fits + 0.38 ? "estranho" : "ok"
    : r < 0.16 ? "estranho" : "ok";
  const label = roleName(n.sv).toLowerCase();
  const text = q === "origem"
    ? mark === "grave" ? ORIGIN_SPY[from ?? "ferrugem"] : pick(mark === "ok" ? ORIGIN_OK : ORIGIN_ODD)
    : q === "oficio"
      ? mark === "grave"
        ? pick([`Diz que trabalha como ${label}, mas não soube o nome de uma ferramenta.`, `As mãos são lisas demais para quem diz trabalhar como ${label}.`])
        : mark === "ok" ? TRADE_OK[role] : pick(TRADE_ODD)
      : q === "mochila"
        ? mark === "grave"
          ? secret === "espiao"
            ? pick(["Um desenho da nossa muralha, com o portão marcado de vermelho.", `Um rádio pequeno, ligado, na frequência ${VILAS[from ?? "ferrugem"].of}.`])
            : pick(BAG_THIEF)
          : pick(mark === "ok" ? BAG_OK : BAG_ODD)
        : pick(mark === "grave" ? ARMS_BITE : mark === "ok" ? ARMS_OK : ARMS_ODD);
  n.answers.push({ q, mark, text });
  return null;
}

/** Entra para a cidade de vez. */
function settle(s: GameState, n: Newcomer) {
  s.gate = s.gate.filter((x) => x !== n);
  n.sv.since = s.day;
  if (n.sv.secret === "infectado") n.sv.turns = s.day + (Math.random() < 0.6 ? 0 : 1);
  s.survivors.push(n.sv);
  s.stats.survivorsRecruited++;
}
export function admit(s: GameState, id: number): string | null {
  const n = newcomer(s, id);
  if (!n) return "Essa pessoa já foi embora.";
  if (s.survivors.length >= popCap(s)) return "Sem vaga nas casas. Construa ou melhore uma casa.";
  settle(s, n);
  s.reputation = clamp(s.reputation + 1, 0, 100);
  addLog(s, `${n.sv.name} (${roleName(n.sv)}, nível ${n.sv.level}) entrou para a cidade.`, "good");
  return null;
}
export function turnAway(s: GameState, id: number): string | null {
  const n = newcomer(s, id);
  if (!n) return "Essa pessoa já foi embora.";
  s.gate = s.gate.filter((x) => x !== n);
  const grave = n.answers.some((a) => a.mark === "grave");
  if (!grave) s.reputation = clamp(s.reputation - 2, 0, 100);
  addLog(s, `${n.sv.name} foi mandad${oa(n.sv)} embora.`, "info");
  // dias depois a estrada conta quem era: assim se aprende a ler as pistas
  const { sv } = n;
  if (Math.random() < 0.7) {
    s.rumors.push({
      day: s.day + randi(1, 2),
      good: !!sv.secret,
      text: sv.secret === "espiao" ? `Contaram na estrada que ${sv.name} trabalhava para ${VILAS[sv.from ?? "ferrugem"].who}. Vocês fizeram bem.`
        : sv.secret === "ladrao" ? `${sv.name} limpou o depósito de uma vila vizinha e sumiu. Vocês escaparam dessa.`
          : sv.secret === "infectado" ? `Acharam ${sv.name} na estrada, já virad${oa(sv)}. Vocês fizeram bem.`
            : `${sv.name} foi vist${oa(sv)} trabalhando no Porto Seco. Era boa gente.`,
    });
  }
  return null;
}
export function holdNewcomer(s: GameState, id: number): string | null {
  const n = newcomer(s, id);
  if (!n) return "Essa pessoa já foi embora.";
  if (n.held) {
    n.held = false;
    return null;
  }
  if (n.clean) return `${n.sv.name} já passou uma noite na guarita e está bem.`;
  if (s.gate.filter((x) => x.held).length >= cells(s)) return cells(s) > 1 ? "A guarita está cheia." : "A guarita só tem uma cama. Um Quartel abre outra.";
  n.held = true;
  n.sv.happiness = clamp(n.sv.happiness - 8, 0, 100);
  return null;
}

// ---------- quem já entrou ----------

const oa = (sv: Pick<Survivor, "name">) => (isWoman(sv.name) ? "a" : "o");
const ROLE_FEM: Partial<Record<Role, string>> = {
  fazendeiro: "Fazendeira", lenhador: "Lenhadora", ferreiro: "Ferreira", engenheiro: "Engenheira", medico: "Médica", taverneiro: "Taverneira",
};
export const roleName = (sv: Pick<Survivor, "name" | "role">) => (isWoman(sv.name) && ROLE_FEM[sv.role]) || ROLE_LABEL[sv.role];
/** Recém-chegado: ainda não deu tempo de conhecer. */
export const isNew = (s: GameState, sv: Survivor) => sv.since !== undefined && !sv.trusted && s.day - sv.since < 8;

/** Põe um guarda de olho nesta pessoa até de manhã (ou desiste). */
export function watchSurvivor(s: GameState, id: number): string | null {
  const sv = s.survivors.find((x) => x.id === id);
  if (!sv) return "Morador não encontrado.";
  if (s.watch === id) {
    s.watch = null;
    return null;
  }
  if (sv.trusted) return `${sv.name} já passou por isso e é de confiança.`;
  if (s.phase === "noite") return "A ronda já saiu. Escolha durante o dia.";
  if (!s.survivors.some((x) => x.role === "guarda" && !x.away && x.id !== id)) return "Falta um guarda na cidade para vigiar.";
  s.watch = id;
  return null;
}

function drop(s: GameState, sv: Survivor) {
  s.survivors = s.survivors.filter((x) => x !== sv);
  s.clues = s.clues.filter((c) => c.by !== sv.id);
  if (s.watch === sv.id) s.watch = null;
}
/** O que o ladrão ainda não gastou. */
function recover(s: GameState, sv: Survivor): string {
  const k = pick(["comida", "madeira", "metal", "sucata"] as ResKey[]);
  const n = Math.round(12 + s.day * 4 + s.resources[k] * 0.06);
  s.resources[k] += n;
  return `Na mochila del${isWoman(sv.name) ? "a" : "e"} havia ${n} de ${RES_LABEL[k].toLowerCase()}.`;
}
export function expel(s: GameState, id: number): string | null {
  const sv = s.survivors.find((x) => x.id === id);
  if (!sv) return "Morador não encontrado.";
  if (sv.away) return `${sv.name} está em expedição.`;
  if (s.survivors.length <= 2) return "São tão poucos que ninguém pode sair.";
  const guilty = sv.secret;
  drop(s, sv);
  if (guilty) {
    for (const x of s.survivors) x.happiness = clamp(x.happiness + 4, 0, 100);
    gainHeroXp(s, 20);
    s.stats.caught++;
    const proof = guilty === "ladrao" ? recover(s, sv)
      : guilty === "espiao" ? `Levava um mapa da cidade desenhado para ${VILAS[sv.from ?? "ferrugem"].who}.`
        : `Tinha uma mordida escondida debaixo da manga.`;
    addLog(s, `${sv.name} foi expuls${oa(sv)}. ${proof}`, "good");
  } else {
    for (const x of s.survivors) x.happiness = clamp(x.happiness - 9, 0, 100);
    s.reputation = clamp(s.reputation - 6, 0, 100);
    addLog(s, `${sv.name} foi expuls${oa(sv)}, e na mochila só havia roupa. A cidade inteira ficou calada.`, "bad");
  }
  return null;
}

const thingsSeen = (sv: Survivor) => {
  const all = features(sv);
  return `Viram alguém ${pick(all)} por perto.`;
};
function clue(s: GameState, sv: Survivor, what: string, fx: TickFx) {
  for (const x of s.survivors) x.happiness = clamp(x.happiness - 3, 0, 100); // todo mundo desconfia de todo mundo
  const text = Math.random() < 0.8 ? `${what} ${thingsSeen(sv)}` : `${what} Ninguém viu quem foi.`;
  s.clues = [{ day: s.day, text, by: sv.id }, ...s.clues].slice(0, 6);
  addLog(s, text, "bad");
  fx.toasts.push(what);
}

/** O que os mal-intencionados fizeram durante a noite, e o que a vigia descobriu. */
function secretsDawn(s: GameState, fx: TickFx) {
  const watched = s.watch === null ? undefined : s.survivors.find((x) => x.id === s.watch);
  s.watch = null;
  for (const sv of [...s.survivors]) {
    if (sv.away || !sv.secret || sv.since === s.day) continue;
    if (sv === watched && sv.secret !== "infectado" && Math.random() < 0.85) {
      queueEvent(s, `flagra:${sv.id}`);
      continue;
    }
    if (sv.secret === "ladrao" && Math.random() < 0.5) {
      const pool = (["comida", "madeira", "metal", "energia", "sucata"] as ResKey[]).filter((k) => s.resources[k] > 25);
      if (!pool.length) continue;
      sv.crimes = (sv.crimes ?? 0) + 1; // cada vez leva mais
      const k = pick(pool), n = Math.min(Math.floor(s.resources[k]), Math.round(8 + s.resources[k] * (0.07 + 0.05 * sv.crimes + Math.random() * 0.06)));
      s.resources[k] -= n;
      if (sv.crimes >= 4) {
        drop(s, sv);
        addLog(s, `${sv.name} sumiu de madrugada com ${n} de ${RES_LABEL[k].toLowerCase()}. Era ${isWoman(sv.name) ? "ela" : "ele"} quem roubava o depósito.`, "bad");
        fx.toasts.push(`${sv.name} fugiu com ${n} de ${RES_LABEL[k].toLowerCase()}!`);
      } else clue(s, sv, `Sumiram ${n} de ${RES_LABEL[k].toLowerCase()} do depósito.`, fx);
    } else if (sv.secret === "espiao" && Math.random() < 0.42) {
      sv.crimes = (sv.crimes ?? 0) + 1;
      if (Math.random() < 0.55 && s.buildings.length) {
        const b = pick(s.buildings);
        b.hp = clamp(b.hp - randi(18, 34), 8, 100);
        clue(s, sv, `Alguém sabotou ${theBuilding(b.type)} durante a noite.`, fx);
      } else {
        s.nextRaidDay = Math.max(s.day + 1, s.nextRaidDay - 1);
        vilaOf(s, sv.from ?? "ferrugem").intel++;
        clue(s, sv, "Piscaram um lampião do alto da muralha para a estrada.", fx);
      }
    }
  }
  if (watched && !watched.secret && s.survivors.includes(watched)) {
    watched.trusted = true;
    watched.happiness = clamp(watched.happiness - 6, 0, 100);
    addLog(s, `A guarda seguiu ${watched.name} a noite toda: ${isWoman(watched.name) ? "ela" : "ele"} só dormiu. É de confiança.`, "good");
    fx.toasts.push(`${watched.name} é de confiança.`);
  } else if (watched && watched.secret && s.pendingEvent !== `flagra:${watched.id}` && !s.eventQueue.includes(`flagra:${watched.id}`) && s.survivors.includes(watched)) {
    addLog(s, `A guarda perdeu ${watched.name} de vista por uma hora. Vale tentar de novo.`, "info");
    fx.toasts.push(`A guarda perdeu ${watched.name} de vista.`);
  }
}

/** Pego no flagra: expulsar, dar outra chance ou trocar por alguém. */
export function flagraEvent(s: GameState, arg: string): EventDef | null {
  const sv = s.survivors.find((x) => x.id === Number(arg));
  if (!sv?.secret) return null;
  const el = isWoman(sv.name) ? "ela" : "ele";
  const spy = sv.secret === "espiao", from = sv.from ?? "ferrugem";
  const prisoner = spy ? vilaOf(s, from).captives[0] : undefined;
  const loyal = clamp(0.5 + 0.1 * (s.hero.skills["lideranca"] ?? 0) + 0.05 * (s.hero.skills["carisma"] ?? 0) + (sv.happiness - 55) / 200, 0.25, 0.9);
  return {
    id: `flagra:${sv.id}`,
    title: `Flagra: ${sv.name}`,
    text: spy
      ? `A guarda seguiu ${sv.name} no escuro. No alto da muralha, ${el} piscava um lampião para a estrada: trabalha para ${VILAS[from].who}.`
      : `A guarda seguiu ${sv.name} no escuro. ${el === "ela" ? "Ela" : "Ele"} saía do depósito com um saco nas costas, e não era a primeira vez.`,
    choices: [
      { label: "Expulsar da cidade", apply: (st) => { expel(st, sv.id); return `${sv.name} foi embora de cabeça baixa. A cidade respirou.`; } },
      ...(prisoner ? [{
        label: `Trocar por ${prisoner.name}, que eles levaram`,
        apply: (st: GameState) => {
          const v = vilaOf(st, from);
          v.captives = v.captives.filter((x) => x.id !== prisoner.id);
          drop(st, sv);
          prisoner.happiness = 75;
          st.survivors.push(prisoner);
          st.stats.caught++;
          return `Troca feita na estrada, à luz do dia. ${prisoner.name} está em casa.`;
        },
      }] : []),
      {
        label: `Dar outra chance (${Math.round(loyal * 100)}% de dar certo)`,
        apply: (st) => {
          if (Math.random() < loyal) {
            sv.secret = undefined;
            sv.trusted = true;
            sv.happiness = 85;
            st.clues = st.clues.filter((c) => c.by !== sv.id);
            st.stats.caught++;
            if (spy) {
              changeRelation(st, from, -6);
              st.nextRaidDay = Math.max(st.nextRaidDay, st.day + 3);
              return `${sv.name} contou tudo o que sabia ${VILAS[from].of} e jurou ficar do lado de vocês.`;
            }
            return `${sv.name} devolveu o que tinha e pediu trabalho dobrado. Ganhou a confiança da cidade.`;
          }
          drop(st, sv);
          if (spy) st.nextRaidDay = Math.max(st.day + 1, st.nextRaidDay - 2);
          return `${sv.name} agradeceu, esperou escurecer e fugiu. ${spy ? "A outra vila agora sabe por onde entrar." : recoverLoss(st)}`;
        },
      },
    ],
  };
}
function recoverLoss(s: GameState): string {
  const n = Math.min(Math.floor(s.resources.sucata), Math.round(15 + s.resources.sucata * 0.15));
  s.resources.sucata -= n;
  return `Levou ${n} de sucata.`;
}

// ---------- noite e manhã ----------

/** Escureceu: quem não foi atendido vai embora, e o hospital olha quem parece doente. */
export function gateDusk(s: GameState, fx: TickFx) {
  const gone = s.gate.filter((n) => !n.held);
  s.gate = s.gate.filter((n) => n.held);
  if (gone.length) {
    s.reputation = clamp(s.reputation - gone.length, 0, 100);
    addLog(s, `${joinNames(gone.map((n) => n.sv.name))} ${gone.length === 1 ? "cansou" : "cansaram"} de esperar no portão e ${gone.length === 1 ? "seguiu" : "seguiram"} viagem.`, "info");
  }
  const hospital = s.buildings.find((b) => b.type === "hospital");
  if (!hospital || !workersOf(s, hospital.id).length) return;
  for (const sv of s.survivors) {
    if (sv.secret !== "infectado" || sv.away || Math.random() > 0.65) continue;
    sv.secret = undefined;
    sv.turns = undefined;
    sv.trusted = true;
    sv.hp = Math.min(sv.hp, 35);
    addLog(s, `O hospital achou uma mordida em ${sv.name} e cortou a infecção a tempo.`, "good");
    fx.toasts.push(`O hospital salvou ${sv.name}: havia uma mordida.`);
  }
}

/** Mordido que entrou sem ninguém notar: vira no meio da noite, dentro da cidade. */
export function turnBitten(s: GameState, wave: Wave, fx: TickFx) {
  if (wave.kind === "saque") return;
  for (const sv of [...s.survivors]) {
    if (sv.secret !== "infectado" || sv.away || (sv.turns ?? 0) > s.day || s.phaseT < 7 + (sv.id % 9)) continue;
    s.survivors = s.survivors.filter((x) => x !== sv);
    if (s.watch === sv.id) s.watch = null;
    s.fallen = [{ name: sv.name, role: sv.role, level: sv.level, day: s.day, era: s.era, how: "mordida" as const }, ...s.fallen].slice(0, 80);
    s.stats.lost++;
    wave.total++;
    wave.alive++;
    wave.inside++;
    wave.turned.push(sv.id);
    const near = s.survivors.filter((x) => !x.away && !wave.sieges.some((g) => g.id === x.id)); // quem dormia ao lado
    if (near.length) wave.sieges.push({ id: pick(near).id, t: 0, contact: false });
    addLog(s, `${sv.name} escondia uma mordida e virou dentro da cidade!`, "war");
    fx.toasts.push(`${sv.name} virou dentro da cidade!`);
    fx.sound = "siege";
  }
}

export const spiesFor = (s: GameState, from: VilaId | null) =>
  s.survivors.filter((x) => x.secret === "espiao" && x.from === from && !x.away && x.id !== s.watch);

export function gateDawn(s: GameState, fx: TickFx) {
  for (const r of s.rumors.filter((x) => x.day <= s.day)) addLog(s, r.text, r.good ? "good" : "info");
  s.rumors = s.rumors.filter((x) => x.day > s.day);
  for (const n of [...s.gate]) {
    if (!n.held) continue;
    n.held = false;
    if (n.sv.secret === "infectado") {
      s.gate = s.gate.filter((x) => x !== n);
      s.stats.caught++;
      addLog(s, `${n.sv.name} virou na guarita durante a noite. A grade segurou: ninguém se feriu.`, "good");
      fx.toasts.push(`${n.sv.name} estava mordid${oa(n.sv)}. A guarita salvou a cidade.`);
    } else {
      n.clean = true;
      n.day = s.day;
      addLog(s, `${n.sv.name} passou a noite na guarita e está bem: não foi mordid${oa(n.sv)}.`, "info");
      fx.toasts.push(`${n.sv.name} passou bem a noite na guarita.`);
    }
  }
  secretsDawn(s, fx);
  knock(s, fx);
}
