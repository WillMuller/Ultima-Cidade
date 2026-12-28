import { useState } from "react";
import { Coins } from "lucide-react";
import { type ResKey, RES_LABEL, type GameState, fmt, priceOf, trade, buyCaravanOffer } from "../../game";
import { type Act, RES_ICON, RES_ICON_COLOR, amberBtn, innerCls, sectionCls } from "../comum";

// ---------- painel Comércio ----------
export function TradePanel({ s, act }: { s: GameState; act: Act }) {
  const [qty, setQty] = useState(25);
  const tradable: ResKey[] = ["comida", "madeira", "metal", "energia"];
  return (
    <div className="flex flex-col gap-3">
      {s.caravan ? (
        <section className={`${sectionCls} border-[var(--accent)]/60`} aria-label="Caravana">
          <h3 className="font-display titulo">Caravana de {s.caravan.merchant}</h3>
          <p className="mt-0.5 text-sm italic text-[var(--dim)]">“{s.caravan.line}” A carroça entrou pelo portão.</p>
          <p className="mt-1 text-xs font-semibold text-[var(--dim)]">
            Reputação da cidade na estrada: <strong className="text-[var(--accent)]">{Math.round(s.reputation)}/100</strong> —
            fechar negócio e acolher gente melhora os preços.
          </p>
          <div className="mt-2.5 flex flex-col gap-2">
            {s.caravan.offers.map((offer) => (
              <div key={offer.id} className={`${innerCls} flex items-center gap-3`}>
                <p className="min-w-0 flex-1 text-sm font-semibold">{offer.label}</p>
                <button
                  type="button"
                  aria-label={`Aceitar oferta: ${offer.label}`}
                  disabled={offer.done || s.resources.sucata < offer.cost}
                  className={`${amberBtn} flex shrink-0 items-center gap-1 px-3 py-2 text-sm`}
                  onClick={() => act((st) => buyCaravanOffer(st, offer.id), "coin")}
                >
                  <Coins className="h-4 w-4" /> {offer.done ? "Fechado" : fmt(offer.cost)}
                </button>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-[var(--dim)]">A caravana parte ao amanhecer.</p>
        </section>
      ) : (
        <section className={sectionCls}>
          <h3 className="font-display titulo">Nenhuma caravana hoje</h3>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            A próxima deve chegar por volta do dia {s.nextCaravanDay}. Enquanto isso, seus comerciantes vendem o excedente para
            viajantes no mercado.
          </p>
        </section>
      )}

      <section className={sectionCls} aria-label="Mercado">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display titulo">Mercado da cidade</h3>
          <div className="flex gap-1" role="group" aria-label="Quantidade por negociação">
            {[10, 25, 100].map((q) => (
              <button
                key={q}
                type="button"
                aria-label={`Negociar ${q} por vez`}
                aria-pressed={qty === q}
                onClick={() => setQty(q)}
                className={`font-display rounded-md px-2.5 py-1 text-sm font-extrabold ${qty === q ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-white/10 text-white"}`}
              >
                {q}
              </button>
            ))}
          </div>
        </div>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Preços em sucata, novos a cada amanhecer. Verde é barato para comprar; vermelho, caro.
        </p>
        <div className="mt-2.5 flex flex-col gap-2">
          {tradable.map((k) => {
            const Icon = RES_ICON[k];
            const mult = s.prices[k];
            const buyPrice = priceOf(s, k, "buy") * qty;
            const sellPrice = priceOf(s, k, "sell") * qty;
            return (
              <div key={k} className={innerCls}>
                <div className="flex items-center gap-2">
                  <Icon className="h-5 w-5" style={{ color: RES_ICON_COLOR[k] }} />
                  <span className="font-display font-bold">{RES_LABEL[k]}</span>
                  <span className="text-xs text-[var(--dim)]">você tem {fmt(s.resources[k])}</span>
                  <span
                    className={`ml-auto text-sm font-extrabold ${mult < 0.9 ? "text-[#8fd18a]" : mult > 1.15 ? "text-[#ff9a85]" : "text-[var(--dim)]"}`}
                  >
                    {mult < 0.9 ? "▼ barato" : mult > 1.15 ? "▲ caro" : "• normal"}
                  </span>
                </div>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    aria-label={`Comprar ${qty} de ${RES_LABEL[k].toLowerCase()} por ${Math.ceil(buyPrice)} de sucata`}
                    disabled={s.resources.sucata < Math.ceil(buyPrice)}
                    className="font-display flex-1 rounded-md bg-[var(--placa)] py-2 text-sm font-bold text-[var(--refletivo)] disabled:opacity-40"
                    onClick={() => act((st) => trade(st, k, "buy", qty), "coin")}
                  >
                    Comprar {qty} por {fmt(Math.ceil(buyPrice))}
                  </button>
                  <button
                    type="button"
                    aria-label={`Vender ${qty} de ${RES_LABEL[k].toLowerCase()} por ${Math.floor(sellPrice)} de sucata`}
                    disabled={s.resources[k] < qty}
                    className="font-display flex-1 rounded-md bg-[var(--asfalto-3)] py-2 text-sm font-bold text-[var(--refletivo)] disabled:opacity-40"
                    onClick={() => act((st) => trade(st, k, "sell", qty), "coin")}
                  >
                    Vender {qty} por {fmt(Math.floor(sellPrice))}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
