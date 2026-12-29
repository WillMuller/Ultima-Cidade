// A noite nas mãos do líder: a arma, o gatilho, o pente e quatro ordens. As ordens
// são placas redondas de regulamentação; a sombra que gira é o tempo de recarga.
import { useEffect, useRef } from "react";
import { Bell, Crosshair, Flame, Hammer, RotateCw, TriangleAlert, type LucideIcon } from "lucide-react";
import { RES_KEYS, wallMax, type GameState } from "../game";
import { GUNS, gunLevel, gunStats, ownedGuns, type GunId } from "../arsenal";
import { ORDERS, magOf, orderBlock, orderCost, type OrderId } from "../night";
import { Arma } from "./Silhuetas";
import { RES_ICON } from "./comum";

/** Sinalizador: estrela no alto e o rastro da subida. */
function FlareIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
      <circle cx="14.5" cy="8.5" r="2.6" fill="currentColor" stroke="none" />
      <path d="M14.5 2.2v1.4M14.5 13.4v1.4M8.2 8.5h1.4M19.4 8.5h1.4M10 4l1 1M18 12l1 1M19 4l-1 1" />
      <path d="M11 13.5C9 16.5 7 19 3.5 21.5" strokeDasharray="3.5 3" />
    </svg>
  );
}
const ICON: Record<OrderId, LucideIcon | typeof FlareIcon> = { fogo: Flame, sinalizador: FlareIcon, remendo: Hammer, sino: Bell };
export const ORDER_KEY: Record<OrderId, string> = { fogo: "z", sinalizador: "x", remendo: "c", sino: "v" };

export function Ordens({
  s,
  aiming,
  left,
  right,
  onShoot,
  onReload,
  onGun,
  onOrder,
  onCancelAim,
  onDefend,
}: {
  s: GameState;
  aiming: boolean;
  /** Espaço ocupado pela interface de cada lado (px). */
  left: number;
  right: number;
  onShoot: (holding: boolean) => void;
  onReload: () => void;
  onGun: (id: GunId) => void;
  onOrder: (id: OrderId) => void;
  onCancelAim: () => void;
  onDefend: (survivorId: number) => void;
}) {
  // segurar o gatilho continua atirando
  const timer = useRef(0);
  const release = () => {
    window.clearInterval(timer.current);
    timer.current = 0;
  };
  useEffect(() => release, []);

  const wave = s.wave;
  if (!wave) return null;
  const { gear } = wave;
  const mag = magOf(s), size = gunStats(s.gun, gunLevel(s, s.gun)), gun = GUNS[s.gun];
  const loading = mag.reload > 0, raid = wave.kind === "saque", guns = ownedGuns(s);
  const loaded = loading ? Math.floor((1 - mag.reload / size.reload) * size.mag) : mag.ammo;
  const wall = s.wallHp / Math.max(1, wallMax(s));
  const urgent: Partial<Record<OrderId, boolean>> = { remendo: wall < 0.35, sino: wave.sieges.length > 0 };
  const hauled = new Set(wave.sieges.filter((g) => g.haul !== undefined).map((g) => g.id));
  // os três mais urgentes: quem já está sendo levado, depois quem tem menos vida
  const cornered = wave.sieges
    .flatMap((g) => s.survivors.filter((x) => x.id === g.id))
    .sort((a, b) => Number(hauled.has(b.id)) - Number(hauled.has(a.id)) || a.hp - b.hp)
    .slice(0, 3);
  const learning = !cornered.length && (raid ? s.stats.raidsWon < 1 && !wave.fled : s.stats.heroKills < 3);

  return (
    <div className="ordens" style={{ left, right }} role="group" aria-label="Defesa da noite">
      {aiming ? (
        <p className="recado">
          Escolha onde o fogo cai.
          <button type="button" className="underline underline-offset-4" onClick={onCancelAim}>
            Cancelar
          </button>
        </p>
      ) : (
        <>
          {cornered.length > 0 && (
            <ul className="flex flex-wrap justify-center gap-1.5" aria-label="Moradores cercados">
              {cornered.map((sv) => (
                <li key={sv.id}>
                  <button type="button" className="cercado font-display" onClick={() => onDefend(sv.id)}>
                    <TriangleAlert className="h-4 w-4" aria-hidden />
                    <span>
                      <span className="defender">{hauled.has(sv.id) ? "Soltar " : "Defender "}</span>
                      {sv.name}
                    </span>
                    <span className="tabular-nums">{Math.max(1, Math.round(sv.hp))}%</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {learning && (
            <p className="recado">
              {raid ? "Eles usam colete: mire na cabeça. Quem corre com dinamite vem primeiro." : "Toque nos zumbis para atirar. Na cabeça vale mais."}
            </p>
          )}
          {cornered.length > 0 && s.stats.saved < 2 && <p className="recado">Atire em quem está cercando ou toque o sino.</p>}
        </>
      )}
      <div className="chapa">
      {guns.length > 1 && (
        <div className="coldre" role="group" aria-label="Arma na mão">
          {guns.map((id) => {
            const m = gear.mags[id], empty = !!m && (m.reload > 0 || m.ammo === 0);
            return (
              <button key={id} type="button" aria-pressed={s.gun === id} data-vazia={empty} aria-label={GUNS[id].name} title={`${GUNS[id].name} (Q troca de arma)`} onClick={() => onGun(id)}>
                <Arma id={id} />
              </button>
            );
          })}
        </div>
      )}
      <div className="fila">
        <button
          type="button"
          className="gatilho font-display"
          aria-label={loading ? "Recarregando" : `Atirar com a ${gun.name.toLowerCase()} no inimigo mais próximo, ${mag.ammo} de ${size.mag} balas`}
          title="Atira no mais próximo, mas nem sempre acerta; segure para continuar (tecla F)"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            onShoot(false);
            release();
            timer.current = window.setInterval(() => onShoot(true), gun.cadence * 1000);
          }}
          onPointerUp={release}
          onPointerLeave={release}
          onPointerCancel={release}
          onContextMenu={(e) => e.preventDefault()}
          onClick={(e) => e.detail === 0 && onShoot(false)}
        >
          <span className="botao" data-vazio={loading}>
            <Crosshair className="h-7 w-7" aria-hidden />
          </span>
          <span className="nome">{loading ? "Recarga" : "Atirar"}</span>
        </button>
        <button
          type="button"
          className="pente"
          aria-label="Recarregar"
          title="Recarregar (tecla R)"
          disabled={loading || mag.ammo === size.mag}
          onClick={onReload}
        >
          {size.mag <= 10 ? (
            <span className="balas" data-carregando={loading} style={{ "--n": size.mag } as React.CSSProperties}>
              {Array.from({ length: size.mag }, (_, i) => (
                <span key={i} data-cheia={i < loaded} />
              ))}
            </span>
          ) : (
            <span className="tambor font-display" data-carregando={loading} style={{ "--cheio": loaded / size.mag } as React.CSSProperties}>
              {loaded}
            </span>
          )}
          <RotateCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden />
        </button>
        {ORDERS.map((o) => {
          const Icon = ICON[o.id];
          const block = orderBlock(s, o.id);
          const cost = orderCost(s, o.id);
          const on = o.id === "fogo" ? aiming : o.id === "sinalizador" ? gear.flare > 0 : o.id === "sino" && gear.bell > 0;
          return (
            <button
              key={o.id}
              type="button"
              className="ordem font-display"
              data-pronta={!block}
              data-ativa={on}
              data-urgente={!block && !!urgent[o.id]}
              aria-label={`${o.name}. ${o.desc}${block ? ` ${block}` : ""}`}
              title={`${o.desc}${block ? ` ${block}` : ""} (tecla ${ORDER_KEY[o.id].toUpperCase()})`}
              onClick={() => onOrder(o.id)}
              style={{ "--falta": gear.cool[o.id] / o.cool } as React.CSSProperties}
            >
              <span className="aro">
                <Icon className="h-6 w-6" />
              </span>
              <kbd aria-hidden>{ORDER_KEY[o.id].toUpperCase()}</kbd>
              <span className="nome">{o.name}</span>
              <span className="custo" aria-hidden>
                {RES_KEYS.filter((k) => cost[k]).map((k) => {
                  const Res = RES_ICON[k];
                  return (
                    <span key={k} className={s.resources[k] < (cost[k] ?? 0) ? "falta" : ""}>
                      <Res className="h-3 w-3" />
                      {cost[k]}
                    </span>
                  );
                })}
                {!Object.keys(cost).length && <span>grátis</span>}
              </span>
            </button>
          );
        })}
      </div>
      </div>
    </div>
  );
}
