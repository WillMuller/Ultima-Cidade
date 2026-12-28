import {
  RES_KEYS,
  RES_LABEL,
  ROLE_LABEL,
  type BuildingType,
  BUILDINGS,
  BUILDING_ORDER,
  type GameState,
  fmt,
  buildingCost,
  canAfford,
  cityTier,
  buildAt,
} from "../../game";
import { FotoPredio } from "../Foto";
import { type Act, CostLine, RES_ICON_COLOR, amberBtn } from "../comum";

// ---------- painel Construir ----------
export function BuildPanel({
  s,
  selectedPlot,
  act,
  onBuilt,
}: {
  s: GameState;
  selectedPlot: number | null;
  act: Act;
  onBuilt: (plot: number) => void;
}) {
  const tier = cityTier(s);
  const emptyPlots = Array.from({ length: tier.plots }, (_, i) => i).filter((p) => !s.buildings.some((b) => b.plot === p));
  const targetPlot = selectedPlot !== null && emptyPlots.includes(selectedPlot) ? selectedPlot : emptyPlots[0];

  return (
    <div>
      <p className="mb-3 text-sm text-[var(--dim)]">
        {emptyPlots.length > 0
          ? targetPlot === selectedPlot
            ? "Construindo no terreno que você escolheu."
            : `${emptyPlots.length === 1 ? "Resta 1 terreno livre" : `${emptyPlots.length} terrenos livres`}. Escolha uma placa amarela na cidade para construir ali, ou o prédio vai para o primeiro terreno vago.`
          : "Sem terrenos livres! Suba o nível da cidade (mais moradores e prédios melhorados) para abrir novos terrenos."}
      </p>
      <ul>
        {BUILDING_ORDER.map((type) => {
          const def = BUILDINGS[type];
          const cost = buildingCost(s, type, 1);
          const owned = s.buildings.filter((b) => b.type === type).length;
          const afford = canAfford(s, cost);
          return (
            <li key={type} className="flex gap-3 border-t border-white/10 py-3">
              <FotoPredio type={type} className="h-24 w-28 self-start" />
              <div className="min-w-0 flex-1">
                <h3 className="titulo flex items-baseline justify-between gap-2">
                  {def.name}
                  {owned > 0 && <span className="text-sm font-medium text-[var(--dim)]">você tem {owned}</span>}
                </h3>
                <p className="text-sm leading-snug text-[var(--dim)]">{def.desc}</p>
                <p className="mt-0.5 text-sm font-semibold">
                  {RES_KEYS.filter((k) => def.output[k]).map((k) => (
                    <span key={k} style={{ color: RES_ICON_COLOR[k] }}>
                      +{fmt(def.output[k] ?? 0)} {RES_LABEL[k].toLowerCase()}/dia.{" "}
                    </span>
                  ))}
                  {def.role && (
                    <span className="font-normal text-[var(--dim)]">Ideal: {ROLE_LABEL[def.role].toLowerCase()}.</span>
                  )}
                </p>
                <button
                  type="button"
                  aria-label={`Construir ${def.name}`}
                  disabled={targetPlot === undefined || !afford}
                  className={`${amberBtn} mt-2 flex w-full items-center justify-between !py-2`}
                  onClick={() => {
                    if (targetPlot === undefined) return;
                    let built = false;
                    act((st) => {
                      const err = buildAt(st, targetPlot, type as BuildingType);
                      built = !err;
                      return err;
                    });
                    if (built) onBuilt(targetPlot);
                  }}
                >
                  Construir
                  <CostLine s={s} cost={cost} />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
