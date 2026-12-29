// A cidade caiu: a placa da entrada riscada, como no fim de uma localidade.
import { useEffect, useRef } from "react";
import { joinNames, type GameState } from "../game";
import { canReturn } from "../night";

export function Queda({ s, onReturn, onRebuild }: { s: GameState; onReturn: () => void; onRebuild: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  // o foco vai para a caixa, não para um botão: nada é escolhido sem querer
  useEffect(() => box.current?.focus(), []);
  if (!s.fall) return null;
  const { day, dead, prestige } = s.fall;
  const again = canReturn(s);
  const option = "btn block w-full px-4 py-3 text-left";
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/65 p-4">
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="queda-titulo"
        className="placa-chega my-auto w-full max-w-md outline-none"
      >
        <div className="placa placa-riscada relative px-6 pb-4 pt-6 text-center">
          <h2 id="queda-titulo" className="font-display text-4xl font-extrabold leading-none tracking-tight">
            Última Cidade
          </h2>
          <p className="mt-2.5 flex justify-between text-lg font-semibold">
            <span>População 0</span>
            <span>Dia {day}</span>
          </p>
        </div>
        <div className="mt-3 rounded-xl bg-[var(--asfalto)] p-5 shadow-2xl">
          <p className="text-lg font-semibold leading-snug">A cidade caiu. Não sobrou ninguém para fechar o portão.</p>
          <p className="mt-2 leading-relaxed text-[var(--dim)]">
            {dead.length ? `Nesta noite se ${dead.length === 1 ? "foi" : "foram"} ${joinNames(dead)}. ` : ""}
            Vocês aguentaram {day} {day === 1 ? "dia" : "dias"}
            {day >= s.bestDay ? ", o seu recorde." : `; seu recorde é ${s.bestDay}.`}
          </p>
          <div className="mt-4 flex flex-col gap-2.5">
            {again && (
              <button type="button" className={`${option} btn-amarelo`} onClick={onReturn}>
                <span className="font-display block text-lg font-extrabold leading-tight">Voltar ao amanhecer do dia {day}</span>
                <span className="mt-0.5 block text-sm font-medium leading-snug">
                  Uma vez por cidade. A muralha volta inteira, com madeira e metal no portão.
                </span>
              </button>
            )}
            <button type="button" className={`${option} ${again ? "btn-neutro" : "btn-amarelo"}`} onClick={onRebuild}>
              <span className="font-display block text-lg font-extrabold leading-tight">Fundar outra cidade</span>
              <span className="mt-0.5 block text-sm font-medium leading-snug">
                Você leva as armas, o nível {s.hero.level}, os talentos, as conquistas e o legado{prestige > 0 ? `, e ganha ${prestige} de prestígio` : ""}.
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
