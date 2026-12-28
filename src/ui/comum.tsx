// Peças pequenas usadas por toda a interface.
import { Cog, Coins, TreePine, Wheat, Zap, type LucideIcon } from "lucide-react";
import { RES_KEYS, fmt, type GameState, type ResKey } from "../game";
import type { SoundKind } from "./som";

export type Act = (fn: (s: GameState) => string | null, okSound?: SoundKind) => void;

export const RES_ICON: Record<ResKey, LucideIcon> = {
  comida: Wheat,
  madeira: TreePine,
  metal: Cog,
  energia: Zap,
  sucata: Coins,
};
export const RES_ICON_COLOR: Record<ResKey, string> = {
  comida: "#a9d67c",
  madeira: "#dba36a",
  metal: "#a9bccb",
  energia: "#ffe066",
  sucata: "#f0b24a",
};

export const sectionCls = "secao";
export const innerCls = "rounded-md bg-black/25 p-3";
export const amberBtn = "btn btn-amarelo font-display px-3 py-2.5 font-bold";
export const ghostBtn = "btn btn-neutro font-display px-3 py-2.5 font-bold";

export function CostLine({ s, cost }: { s: GameState; cost: Partial<Record<ResKey, number>> }) {
  const parts = RES_KEYS.filter((k) => (cost[k] ?? 0) > 0);
  if (!parts.length) return <span className="text-xs opacity-70">Grátis</span>;
  return (
    <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-sm">
      {parts.map((k) => {
        const Icon = RES_ICON[k];
        const missing = s.resources[k] < (cost[k] ?? 0);
        return (
          <span key={k} title={k} className={`flex items-center gap-1 font-bold tabular-nums ${missing ? "falta" : ""}`}>
            <Icon className="h-3.5 w-3.5" aria-hidden />
            {fmt(cost[k] ?? 0)}
          </span>
        );
      })}
    </span>
  );
}

export function Bar({ value, color, label }: { value: number; color: string; label: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div
      className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/45"
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(v)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="h-full rounded-full" style={{ width: `${v}%`, background: color }} />
    </div>
  );
}
