// Entrada do jogo: as placas na beira da estrada, com a cidade atrás.
import type { GameState } from "../game";

export function TelaInicial({ s, message, onPlay }: { s: GameState; message: string; onPlay: () => void }) {
  return (
    <div className="absolute inset-0 z-50 flex items-end justify-center px-4 largo:items-center largo:justify-start largo:pl-[7vw]">
      <div className="relative w-full max-w-md pb-[max(1.75rem,env(safe-area-inset-bottom))] largo:pb-0 mesa:max-w-lg">
        {/* postes de aço que seguram as placas */}
        {["left-[14%]", "right-[14%]"].map((side) => (
          <span
            key={side}
            aria-hidden
            className={`absolute top-6 h-[120vh] w-3 ${side} bg-[linear-gradient(90deg,#4c5350,#aeb6b1_45%,#5b625f)]`}
          />
        ))}
        <div className="placa-chega relative">
          <div className="placa px-6 pb-4 pt-6 text-center mesa:px-9 mesa:pb-6 mesa:pt-9">
            <h1 className="font-display text-[clamp(2.2rem,min(11.5vw,13vh),4.5rem)] font-extrabold leading-[0.95] tracking-tight">
              Última Cidade
            </h1>
            <p className="mt-3 flex justify-between text-xl font-semibold mesa:text-2xl">
              <span>População {s.survivors.length}</span>
              <span>
                Dia {s.day}
                {s.era > 1 ? `, Era ${s.era}` : ""}
              </span>
            </p>
          </div>
          <p className="mx-3 mt-3 rounded-lg bg-[var(--refletivo)] px-5 py-3.5 text-pretty font-medium leading-relaxed text-[#1c201f]">
            {message}
          </p>
          <button
            type="button"
            autoFocus
            onClick={onPlay}
            className="btn btn-amarelo font-display mx-3 mt-3 block w-[calc(100%-1.5rem)] py-4 text-2xl font-extrabold shadow-[inset_0_0_0_3px_var(--accent),inset_0_0_0_5px_var(--on-accent)]"
          >
            Entrar na cidade
          </button>
        </div>
      </div>
    </div>
  );
}
