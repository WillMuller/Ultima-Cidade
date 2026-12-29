// O portão: quem espera do lado de fora, o que conta e o que a sentinela viu.
import { Ban, DoorOpen, Moon, Search } from "lucide-react";
import { popCap, type GameState } from "../../game";
import {
  QUESTIONS,
  admit,
  askNewcomer,
  cells,
  holdNewcomer,
  questionsLeft,
  roleName,
  turnAway,
  type Mark,
  type Newcomer,
} from "../../gate";
import { FotoMorador } from "../Foto";
import { amberBtn, ghostBtn, sectionCls, type Act } from "../comum";

const MARK: Record<Mark, { label: string; cor: string; tinta: string }> = {
  ok: { label: "Tudo certo", cor: "#8fd18a", tinta: "#12301a" },
  estranho: { label: "Estranho", cor: "var(--accent)", tinta: "var(--on-accent)" },
  grave: { label: "Grave", cor: "var(--alerta)", tinta: "#fff" },
};

function Ficha({ s, n, act }: { s: GameState; n: Newcomer; act: Act }) {
  const { sv } = n;
  const left = questionsLeft(s, n), full = s.survivors.length >= popCap(s);
  const busy = !n.held && s.gate.filter((x) => x.held).length >= cells(s);
  return (
    <li className={sectionCls}>
      <div className="flex gap-3">
        <FotoMorador sv={sv} perto className="h-36 w-28" />
        <div className="min-w-0 flex-1">
          <h4 className="font-display text-lg font-extrabold leading-tight">{sv.name}</h4>
          <p className="text-sm text-[var(--dim)]">
            Diz ser <strong className="text-white">{roleName(sv).toLowerCase()}</strong> de nível {sv.level}
            {n.with ? `. Veio com ${n.with}` : ""}
          </p>
          <p className="mt-2 leading-snug">“{n.tale}”</p>
          <p className="mt-2 flex items-start gap-1.5 text-sm leading-snug text-[var(--dim)]">
            <Search className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>A sentinela reparou: {n.hunch}</span>
          </p>
        </div>
      </div>
      {n.answers.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2.5" aria-label="Respostas">
          {n.answers.map((a) => {
            const m = MARK[a.mark];
            return (
              <li key={a.q} className="border-l-4 pl-3" style={{ borderColor: m.cor }}>
                <p className="flex items-center justify-between gap-2 text-sm text-[var(--dim)]">
                  {QUESTIONS.find((q) => q.id === a.q)?.ask}
                  <span className="shrink-0 rounded px-1.5 pt-0.5 text-xs font-bold" style={{ background: m.cor, color: m.tinta }}>
                    {m.label}
                  </span>
                </p>
                <p className="leading-snug">{a.text}</p>
              </li>
            );
          })}
        </ul>
      )}
      {n.clean && <p className="mt-3 border-l-4 border-[#8fd18a] pl-3 leading-snug">Passou a noite na guarita: não está com mordida nenhuma.</p>}
      {left > 0 && (
        <>
          <p className="mt-3 text-sm text-[var(--dim)]">
            {left === 1 ? "Cabe mais uma pergunta:" : `Cabem ${left} perguntas:`}
          </p>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            {QUESTIONS.filter((q) => !n.answers.some((a) => a.q === q.id)).map((q) => (
              <button key={q.id} type="button" title={q.about} className={`${ghostBtn} !px-3 !py-2 text-left text-sm`} onClick={() => act((st) => askNewcomer(st, sv.id, q.id), "coin")}>
                {q.ask}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        <button type="button" className={`${amberBtn} portao-acao`} disabled={full} onClick={() => act((st) => admit(st, sv.id), "gate")}>
          <DoorOpen className="h-5 w-5" aria-hidden />
          {full ? "Sem vaga" : "Deixar entrar"}
        </button>
        <button
          type="button"
          className={`${ghostBtn} portao-acao`}
          aria-pressed={n.held}
          disabled={n.clean || busy}
          title="Passa a noite atrás da grade. Se tiver mordida, vira lá dentro e ninguém se fere."
          onClick={() => act((st) => holdNewcomer(st, sv.id), "coin")}
        >
          <Moon className="h-5 w-5" aria-hidden />
          {n.held ? "Na guarita" : busy ? "Guarita cheia" : "Guarita até amanhã"}
        </button>
        <button type="button" className={`${ghostBtn} portao-acao`} onClick={() => act((st) => turnAway(st, sv.id), "coin")}>
          <Ban className="h-5 w-5" aria-hidden />
          Mandar embora
        </button>
      </div>
    </li>
  );
}

export function Portao({ s, act }: { s: GameState; act: Act }) {
  const free = popCap(s) - s.survivors.length;
  return (
    <section aria-label="No portão">
      <p className="pt-1 text-sm leading-snug text-[var(--dim)]">
        A maioria só quer um teto. Mas há quem roube, quem trabalhe para outra vila e quem esconda uma mordida.{" "}
        {free > 0 ? `${free === 1 ? "Há 1 vaga" : `Há ${free} vagas`} nas casas.` : "Não há vaga nas casas."}{" "}
        {s.gate.length > 0 && "Quem não for atendido vai embora ao anoitecer."}
      </p>
      {s.gate.length ? (
        <ul className="mt-2">
          {s.gate.map((n) => (
            <Ficha key={n.sv.id} s={s} n={n} act={act} />
          ))}
        </ul>
      ) : (
        <p className="mt-4 leading-snug">
          Ninguém esperando agora. Gente nova chega de manhã, e mais ainda quando a cidade tem vaga e boa fama na estrada (reputação{" "}
          {Math.round(s.reputation)} de 100).
        </p>
      )}
    </section>
  );
}
