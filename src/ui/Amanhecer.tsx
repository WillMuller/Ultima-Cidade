// Balanço da noite: o que ela levou, o que deixou e o conserto da muralha.
import { agree, joinNames, repairWall, wallMax, wallRepairCost, RES_KEYS, RES_LABEL, type GameState } from "../game";
import type { NightReport } from "../night";
import { VILAS } from "../neighbors";
import { CostLine, amberBtn, type Act } from "./comum";

function headline(r: NightReport): string {
  if (r.kind === "saque") {
    const who = r.from ? VILAS[r.from].name : "Os saqueadores";
    if (r.taken?.length) return r.taken.length === 1 ? "Levaram alguém de vocês" : `Levaram ${r.taken.length} pessoas`;
    if (r.breached) return "Arrombaram o portão";
    return r.fled ? `${who} fugiram` : "O portão aguentou";
  }
  if (r.dead.length) return r.dead.length === 1 ? "A noite levou alguém" : `A noite levou ${r.dead.length} pessoas`;
  if (r.breached) return "A muralha caiu, mas ninguém morreu";
  if (r.killed >= r.total) return "Nenhum zumbi sobrou";
  return "A muralha aguentou";
}

export function Amanhecer({ s, act }: { s: GameState; act: Act }) {
  const r = s.report;
  if (!r) return null;
  const wall = Math.round((s.wallHp / wallMax(s)) * 100);
  const raid = r.kind === "saque", lost = RES_KEYS.filter((k) => r.stolen?.[k]);
  const stats: [string, string][] = [
    [raid ? "Derrubados" : "Abatidos", `${r.killed} de ${r.total}`],
    ["Por você", String(r.byHero)],
    ["Sucata", `+${r.loot}`],
    raid ? ["Metal", `+${r.metal ?? 0}`] : ["Muralha", `${wall}%`],
  ];
  return (
    <section
      aria-label="Balanço da noite"
      className="abre rounded-lg bg-[var(--refletivo)] p-4 text-[#1c201f] shadow-[0_8px_28px_rgb(0_0_0/0.4)]"
    >
      <h2 className="font-display text-lg font-extrabold leading-tight">{headline(r)}</h2>
      <dl className="mt-2 grid grid-cols-4 gap-2 text-sm">
        {stats.map(([k, v]) => (
          <div key={k}>
            <dt className="text-[#4d564f]">{k}</dt>
            <dd className="font-display text-base font-extrabold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {r.dead.length > 0 && (
        <p className="mt-2 border-l-4 border-[var(--alerta)] pl-2.5 font-medium leading-snug">
          {joinNames(r.dead)} {r.dead.length === 1 ? "morreu" : "morreram"} dentro da cidade.
        </p>
      )}
      {!!r.taken?.length && (
        <p className="mt-2 border-l-4 border-[var(--alerta)] pl-2.5 font-medium leading-snug">
          {joinNames(r.taken)} {r.taken.length === 1 ? agree(r.taken[0] ?? "", "foi levado(a)") : "foram levados"} para a vila deles. Dá para pagar resgate ou mandar buscar em Defesa, Vizinhos.
        </p>
      )}
      {lost.length > 0 && (
        <p className="mt-2 border-l-4 border-[var(--alerta)] pl-2.5 font-medium leading-snug">
          Do depósito sumiram {joinNames(lost.map((k) => `${Math.round(r.stolen?.[k] ?? 0)} de ${RES_LABEL[k].toLowerCase()}`))}.
        </p>
      )}
      {r.saved.length > 0 && (
        <p className="mt-2 border-l-4 border-[#1f7a4d] pl-2.5 font-medium leading-snug">Você salvou {joinNames(r.saved)}.</p>
      )}
      {r.boss && (
        <p className="mt-2 leading-snug">
          {raid
            ? r.boss === "caiu" ? "O caminhão blindado virou ferro-velho na frente do portão." : "O caminhão blindado escapou."
            : r.boss === "caiu" ? "O Colosso caiu: saque enorme e +1 de prestígio." : "O Colosso foi embora ferido. Ele volta daqui a 7 noites."}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {wall < 100 && (
          <button type="button" className={`${amberBtn} flex items-center gap-2.5 !py-1.5`} onClick={() => act(repairWall)}>
            Reparar muralha
            <CostLine s={s} cost={wallRepairCost(s)} />
          </button>
        )}
        <button
          type="button"
          className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-4"
          onClick={() =>
            act((st) => {
              st.report = null;
              return null;
            }, "coin")
          }
        >
          Fechar
        </button>
      </div>
    </section>
  );
}
