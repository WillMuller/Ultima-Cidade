// Evento de escolha: para o jogo até alguém decidir.
import { useEffect, useRef } from "react";
import type { EventDef } from "../game";
import { ghostBtn } from "./comum";

export function Evento({ event, onChoose }: { event: EventDef; onChoose: (choice: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  // o foco vai para a caixa, não para uma opção: nada é escolhido sem querer
  useEffect(() => {
    box.current?.focus();
  }, [event.id]);
  return (
    <div className="absolute inset-0 z-50 flex items-end justify-center bg-black/55 p-3 sm:items-center">
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="evento-titulo"
        className="abre max-h-full w-full max-w-md overflow-y-auto rounded-xl bg-[var(--asfalto)] shadow-2xl outline-none"
      >
        <h2
          id="evento-titulo"
          className="font-display bg-[var(--accent)] px-5 pb-3 pt-4 text-2xl font-extrabold leading-tight text-[var(--on-accent)]"
        >
          {event.title}
        </h2>
        <div className="p-5">
          <p className="leading-relaxed">{event.text}</p>
          <div className="mt-4 flex flex-col gap-2">
            {event.choices.map((choice, i) => (
              <button key={choice.label} type="button" className={`${ghostBtn} !py-3 text-left`} onClick={() => onChoose(i)}>
                {choice.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
