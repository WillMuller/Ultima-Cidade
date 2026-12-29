// Última Cidade — recados das outras vilas: ultimato antes do saque, pedido de
// ajuda e fugitivo pedindo abrigo. Cada um vira uma decisão para o líder.
import {
  RES_BASE_PRICE,
  RES_LABEL,
  canAfford,
  clamp,
  payCost,
  pick,
  type EventDef,
  type GameState,
  type ResKey,
} from "./game";
import type { Cost } from "./arsenal";
import { arrive } from "./gate";
import {
  VILAS, changeRelation, haggle, haggleChance, halfOf, helperFor, payTribute, raidTruck, refuse, vilaOf, type VilaId,
} from "./neighbors";

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const costText = (cost: Cost) =>
  Object.entries(cost).map(([k, n]) => `${n} de ${RES_LABEL[k as ResKey].toLowerCase()}`).join(" e ");
const short = (s: GameState, cost: Cost) => (canAfford(s, cost) ? null : "Falta recurso");

export function ultimatumEvent(s: GameState): EventDef | null {
  const t = s.threat;
  if (!t || t.stage !== "ultimato") return null;
  const v = VILAS[t.from], half = halfOf(t.ask), helper = helperFor(s);
  const truck = raidTruck(s, t);
  return {
    id: "ultimato",
    title: `Recado ${v.of}`,
    text: `“${cap(costText(t.ask))} no portão até escurecer. Senão a gente entra e escolhe o que levar.” Quem assina é ${v.chief}. ${
      truck ? "Lá fora, um caminhão blindado acelera em ponto morto." : "Quem entra leva mantimento e leva gente."}`,
    choices: [
      { label: "Recusar e defender o portão", hint: "Eles atacam esta noite. O moral sobe.", apply: (st) => refuse(st, false) },
      ...(helper ? [{ label: `Recusar e chamar ${VILAS[helper].who}`, hint: "Os aliados seguram um terço do bando.", apply: (st: GameState) => refuse(st, true) }] : []),
      {
        label: `Oferecer metade: ${costText(half)}`,
        hint: `${Math.round(haggleChance(s) * 100)}% de aceitarem. Se não, vêm com mais gente.`,
        block: (st) => short(st, half),
        apply: haggle,
      },
      { label: `Pagar ${costText(t.ask)}`, hint: "Vão embora, e da próxima pedem mais.", block: (st) => short(st, t.ask), apply: payTribute },
    ],
  };
}

const NEED: Record<VilaId, { res: ResKey; why: string }> = {
  ferrugem: { res: "metal", why: "O caminhão deles quebrou o eixo, e no ferro-velho não sobrou peça que sirva." },
  luz: { res: "energia", why: "O gerador parou, e há doentes lá dentro no escuro." },
  porto: { res: "madeira", why: "Um contêiner caiu em cima da cerca. Precisam fechar o buraco antes da noite." },
  rodeio: { res: "comida", why: "A geada matou metade do milho. Pedem ajuda até a colheita." },
};
/** Uma vila pede socorro: boa hora de fazer amigos. */
export function favorEvent(s: GameState, arg: string): EventDef | null {
  const id = arg as VilaId, v = VILAS[id];
  if (!v) return null;
  const { res, why } = NEED[id], n = Math.ceil(16 + 6 * Math.pow(s.day, 0.9)), cost: Cost = { [res]: n };
  const fee = Math.ceil(n * RES_BASE_PRICE[res] * 1.5);
  const need = `${n} de ${RES_LABEL[res].toLowerCase()}`;
  return {
    id: `favor:${id}`,
    title: `Pedido ${v.of}`,
    text: `${why} ${v.chief} manda perguntar se vocês têm ${need}.`,
    choices: [
      {
        label: `Mandar ${need}`,
        hint: "A relação melhora bastante.",
        block: (st) => short(st, cost),
        apply: (st) => {
          payCost(st, cost);
          changeRelation(st, id, 20);
          st.reputation = clamp(st.reputation + 3, 0, 100);
          return `A carroça voltou vazia e com um bilhete: ${v.who} não vão esquecer.`;
        },
      },
      {
        label: `Vender por ${fee} de sucata`,
        hint: "Negócio é negócio.",
        block: (st) => short(st, cost),
        apply: (st) => {
          payCost(st, cost);
          st.resources.sucata += fee;
          changeRelation(st, id, 3);
          return `${cap(v.who)} pagaram sem reclamar: +${fee} de sucata.`;
        },
      },
      {
        label: "Dizer que não dá",
        apply: (st) => {
          changeRelation(st, id, -7);
          return `O mensageiro foi embora calado. ${cap(v.who)} vão lembrar disso.`;
        },
      },
    ],
  };
}

/** Alguém fugiu de uma vila inimiga. Ou diz que fugiu. */
export function deserterEvent(s: GameState, arg: string): EventDef | null {
  const id = arg as VilaId, v = VILAS[id];
  if (!v || vilaOf(s, id).pact) return null;
  return {
    id: `fugitivo:${id}`,
    title: "Alguém com o colete deles",
    text: `Uma pessoa armada largou no portão o colete ${v.of} e pediu abrigo. Luta bem e diz que cansou de roubar. Atrás veio o recado de ${v.chief}: quem esconder traidor vira inimigo.`,
    choices: [
      {
        label: "Deixar esperar no portão",
        hint: "Guarda experiente, se a história for verdade. A outra vila não perdoa.",
        apply: (st) => {
          changeRelation(st, id, -14);
          const [n] = arrive(st, 1, {
            role: "guarda", level: clamp(3 + Math.floor(st.day / 7), 3, 30), spyFor: Math.random() < 0.28 ? id : null,
            tale: `Eu usava o colete ${v.of}. Não uso mais. Sei como eles atacam.`,
          });
          return `${n?.sv.name ?? "A pessoa"} espera no portão. Conversem antes de abrir.`;
        },
      },
      {
        label: `Entregar para ${v.who}`,
        hint: "A relação melhora, o moral cai.",
        apply: (st) => {
          changeRelation(st, id, 13);
          for (const x of st.survivors) x.happiness = clamp(x.happiness - 7, 0, 100);
          return "Levaram a pessoa amarrada. Ninguém jantou direito naquela noite.";
        },
      },
      { label: "Mandar seguir viagem", apply: () => "Deram água, um mapa e um conselho: não voltar para aquele lado." },
    ],
  };
}

/** Recado do dia, quando há com quem conversar. */
export function neighborEvent(s: GameState): string | null {
  if (s.day < 3) return null;
  const foes = s.vilas.filter((v) => !v.pact && v.relation < -10);
  if (s.day >= 6 && foes.length && s.gate.length < 3 && Math.random() < 0.4) return `fugitivo:${pick(foes).id}`;
  const calm = s.vilas.filter((v) => v.relation > -40);
  return calm.length ? `favor:${pick(calm).id}` : null;
}
