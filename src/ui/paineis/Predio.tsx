import { useState } from "react";
import {
  RES_KEYS,
  RES_LABEL,
  ROLE_LABEL,
  ROLE_COLOR,
  BUILDINGS,
  type Building,
  type BuildingType,
  type GameState,
  fmt,
  levelMult,
  slotsFor,
  buildingCost,
  canAfford,
  workersOf,
  efficiency,
  DISTRICT_OF,
  DISTRICT_COLOR,
  adjacencyBonus,
  upgradeBuilding,
  repairBuilding,
  demolishBuilding,
  assignSurvivor,
} from "../../game";
import { roleName } from "../../gate";
import { FotoPredio } from "../Foto";
import type { Secao } from "../Placas";
import { type Act, Bar, CostLine, RES_ICON_COLOR, amberBtn, ghostBtn } from "../comum";

// ---------- painel do prédio selecionado ----------
const ATALHO: Partial<Record<BuildingType, { label: string; secao: Secao }>> = {
  mercado: { label: "Negociar no mercado", secao: "comercio" },
  laboratorio: { label: "Abrir pesquisas", secao: "heroi" },
  casa: { label: "Ver moradores", secao: "pessoas" },
  taverna: { label: "Ver moradores", secao: "pessoas" },
  hospital: { label: "Ver moradores", secao: "pessoas" },
  oficina: { label: "Melhorar armas", secao: "defesa" },
  quartel: { label: "Equipar a guarda", secao: "defesa" },
  torre: { label: "Ver armas da defesa", secao: "defesa" },
  muralha: { label: "Montar armas na muralha", secao: "defesa" },
};

export function BuildingPanel({
  s,
  building,
  act,
  onDemolished,
  onOpen,
}: {
  s: GameState;
  building: Building;
  act: Act;
  onDemolished: () => void;
  onOpen: (secao: Secao, type: BuildingType) => void;
}) {
  const [confirmDemolish, setConfirmDemolish] = useState(false);
  const def = BUILDINGS[building.type];
  const atalho = ATALHO[building.type];
  const upgradeCost = buildingCost(s, building.type, building.level + 1);
  return (
    <div>
      <FotoPredio type={building.type} level={building.level} className="mb-3 h-44 w-full" />
      <p className="text-[var(--dim)]">{def.desc}</p>
      <p
        className="mt-1.5 flex items-center gap-1.5 text-xs font-bold"
        style={{ color: DISTRICT_COLOR[DISTRICT_OF[building.type]] }}
      >
        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: DISTRICT_COLOR[DISTRICT_OF[building.type]] }} />
        Distrito de {DISTRICT_OF[building.type]}
      </p>
      <div className="mt-3 flex items-center gap-2 text-xs">
        <span className="w-20 shrink-0 font-semibold text-[var(--dim)]">Integridade</span>
        <Bar value={building.hp} color={building.hp > 55 ? "#8fd18a" : "#ef6148"} label="Integridade do prédio" />
        <span className="font-bold tabular-nums">{Math.round(building.hp)}%</span>
      </div>
      {def.role && (
        <div className="mt-1.5 flex items-center gap-2 text-xs">
          <span className="w-20 shrink-0 font-semibold text-[var(--dim)]">Eficiência</span>
          <Bar value={efficiency(s, building) * 55} color="#f6c21c" label="Eficiência do prédio" />
          <span className="font-bold tabular-nums">{Math.round(efficiency(s, building) * 100)}%</span>
        </div>
      )}
      {(() => {
        const adj = adjacencyBonus(s, building);
        return adj.partners.length > 0 ? (
          <p className="mt-2 text-sm text-[#8fd18a]">
            Bônus de vizinhança <strong>+{Math.round((adj.mult - 1) * 100)}%</strong> por estar perto de {adj.partners.join(", ")}
            .
          </p>
        ) : (
          <p className="mt-2 text-xs text-[var(--dim)]">
            Dica: prédios que se ajudam lado a lado ganham até +36% de bônus de vizinhança.
          </p>
        );
      })()}
      {Object.keys(def.output).length > 0 && (
        <p className="mt-2 text-sm">
          Produz{" "}
          {RES_KEYS.filter((k) => def.output[k]).map((k) => (
            <strong key={k} style={{ color: RES_ICON_COLOR[k] }}>
              {fmt((def.output[k] ?? 0) * levelMult(building.level) * efficiency(s, building))} de {RES_LABEL[k].toLowerCase()}
              /dia
            </strong>
          ))}
        </p>
      )}
      {building.type === "casa" && (
        <p className="mt-2 text-sm">
          Abriga <strong>{Math.round(3 * levelMult(building.level))} moradores</strong>.
        </p>
      )}
      {building.type === "muralha" && <p className="mt-2 text-sm">Reforça a muralha da cidade e deixa o perímetro mais alto.</p>}
      {building.type === "torre" && <p className="mt-2 text-sm">Atira na horda à noite com holofote. Ponha guardas aqui!</p>}

      {def.role && (
        <div className="mt-3">
          <p className="text-xs font-bold text-[var(--dim)]">
            Trabalhadores ({workersOf(s, building.id).length}/{slotsFor(building)}; ideal: {ROLE_LABEL[def.role].toLowerCase()})
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {workersOf(s, building.id).map((sv) => (
              <span
                key={sv.id}
                className="flex items-center gap-1 rounded-full bg-white/10 py-1 pl-2.5 pr-1 text-xs font-semibold"
              >
                <span className="h-2 w-2 rounded-full" style={{ background: ROLE_COLOR[sv.role] }} />
                {sv.name}, {roleName(sv).toLowerCase()} Nv {sv.level}
                <button
                  type="button"
                  aria-label={`Tirar ${sv.name} deste prédio`}
                  className="rounded-full bg-black/50 px-1.5 py-0.5"
                  onClick={() => act((st) => assignSurvivor(st, sv.id, null), "coin")}
                >
                  ✕
                </button>
              </span>
            ))}
            {workersOf(s, building.id).length < slotsFor(building) && (
              <span className="rounded-full border border-dashed border-white/25 px-2.5 py-1 text-xs text-[var(--dim)]">
                Vaga livre — atribua em Pessoas
              </span>
            )}
          </div>
        </div>
      )}

      {atalho && (
        <button type="button" className={`${ghostBtn} mt-4 w-full`} onClick={() => onOpen(atalho.secao, building.type)}>
          {atalho.label}
        </button>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          className={`${amberBtn} min-w-44 flex-1`}
          disabled={!canAfford(s, upgradeCost)}
          onClick={() => act((st) => upgradeBuilding(st, building.id))}
        >
          Melhorar p/ Nv {building.level + 1}
          <span className="mt-0.5 flex justify-center">
            <CostLine s={s} cost={upgradeCost} />
          </span>
        </button>
        {building.hp < 100 && (
          <button type="button" className={ghostBtn} onClick={() => act((st) => repairBuilding(st, building.id))}>
            Reparar
          </button>
        )}
        {confirmDemolish ? (
          <button
            type="button"
            className="font-display rounded-md bg-[#6b2618] px-3 py-2.5 font-bold text-[#ff9a85]"
            onClick={() => {
              act((st) => demolishBuilding(st, building.id), "error");
              setConfirmDemolish(false);
              onDemolished();
            }}
          >
            Confirmar demolição
          </button>
        ) : (
          <button type="button" className={`${ghostBtn} text-[var(--dim)]`} onClick={() => setConfirmDemolish(true)}>
            Demolir
          </button>
        )}
      </div>
    </div>
  );
}
