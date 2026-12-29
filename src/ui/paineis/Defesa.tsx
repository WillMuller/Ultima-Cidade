// Defesa: o que atira, o que segura e quem está do outro lado da estrada.
import { useState } from "react";
import { Lock, ShieldHalf } from "lucide-react";
import {
  GUNS,
  GUN_MAX,
  GUN_ORDER,
  MOUNTS,
  MOUNT_ORDER,
  SLOT_TOWER,
  guardGear,
  guardGearBlock,
  guardGearCost,
  gunBlock,
  gunCost,
  gunLevel,
  gunStats,
  installMount,
  mountCost,
  mountEffect,
  mountSlots,
  mountWorkshop,
  nextGuardGear,
  removeMount,
  roundCost,
  towerAngle,
  upgradeGuardGear,
  upgradeGun,
  upgradeMount,
  workshopLevel,
  type Cost,
  type MountId,
} from "../../arsenal";
import { canAfford, defenseDps, hordeForecast, joinNames, type GameState } from "../../game";
import {
  PACT_AT,
  VILAS,
  breakPact,
  captivesTotal,
  giftCost,
  moodOf,
  pactCost,
  pactWith,
  payRansom,
  raidTonight,
  ransomCost,
  rescueChance,
  sendGift,
  signPact,
  startRescue,
  type Mood,
  type Vila,
} from "../../neighbors";
import { shotPower, switchGun } from "../../night";
import { Abas } from "../Abas";
import { Arma, Peca } from "../Silhuetas";
import { CostLine, amberBtn, ghostBtn, innerCls, sectionCls, type Act } from "../comum";

const num = (v: number, casas = 1) => v.toFixed(casas).replace(".", ",").replace(/,0$/, "");
const pct = (v: number) => `${Math.round(v * 100)}%`;

function Niveis({ value, max, label }: { value: number; max: number; label: string }) {
  return (
    <span className="flex gap-1" role="img" aria-label={`${label}: nível ${value} de ${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={`h-1.5 w-5 rounded-full ${i < value ? "bg-[var(--accent)]" : "bg-black/55"}`} />
      ))}
    </span>
  );
}

/** Botão de compra: o preço quando dá, o motivo quando não dá. */
function Compra({ s, cost, block, label, onClick, aria }: { s: GameState; cost: Cost; block: string | null; label: string; onClick: () => void; aria: string }) {
  if (block) return <p className="shrink-0 text-right text-sm font-semibold leading-tight text-[var(--dim)]">{block}</p>;
  return (
    <button type="button" aria-label={aria} disabled={!canAfford(s, cost)} className={`${amberBtn} shrink-0 !px-3 !py-2 text-sm`} onClick={onClick}>
      {label}
      <span className="mt-0.5 flex justify-center">
        <CostLine s={s} cost={cost} />
      </span>
    </button>
  );
}

// ---------- armas ----------
function Arsenal({ s, act }: { s: GameState; act: Act }) {
  const next = nextGuardGear(s);
  return (
    <>
      <section className={sectionCls} aria-label="Suas armas">
        <h3 className="font-display titulo">Suas armas</h3>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          {workshopLevel(s)
            ? `Oficina nível ${workshopLevel(s)}: melhore a Oficina para liberar armas e níveis.`
            : "Construa uma Oficina para melhorar e fabricar armas."}
        </p>
        <ul className="mt-3 flex flex-col gap-2">
          {GUN_ORDER.map((id) => {
            const level = gunLevel(s, id), def = GUNS[id], own = level > 0, hand = s.gun === id;
            const stats = gunStats(id, Math.max(1, level)), refill = Object.values(roundCost(s, id))[0];
            return (
              <li key={id} className={innerCls} data-na-mao={hand}>
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    className="estojo"
                    aria-pressed={hand}
                    disabled={!own}
                    aria-label={hand ? `${def.name}, na sua mão` : own ? `Pegar ${def.name}` : `${def.name}, você ainda não tem`}
                    onClick={() => act((st) => switchGun(st, id), "reload")}
                  >
                    <Arma id={id} />
                    <span>{hand ? "Na mão" : own ? "Pegar" : "Não tem"}</span>
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="font-display flex flex-wrap items-center gap-x-2.5 gap-y-1 font-bold leading-tight">
                      {def.name}
                      {own && <Niveis value={level} max={GUN_MAX} label={def.name} />}
                    </p>
                    <p className="mt-0.5 text-sm leading-snug text-[var(--dim)]">{def.desc}</p>
                  </div>
                </div>
                <div className="mt-2 flex items-end justify-between gap-3">
                  <p className="text-sm leading-snug">
                    <strong>{pct(shotPower(s, id))}</strong> de um zumbi por tiro
                    <span className="block text-[var(--dim)]">
                      pente de {stats.mag}, recarga {num(stats.reload)}s{refill ? `, ${refill} de ${def.round} por pente` : ""}
                    </span>
                  </p>
                  <Compra
                    s={s}
                    cost={gunCost(s, id)}
                    block={gunBlock(s, id)}
                    label={own ? `Nível ${level + 1}` : "Fabricar"}
                    aria={own ? `Melhorar ${def.name} para o nível ${level + 1}` : `Fabricar ${def.name}`}
                    onClick={() => act((st) => upgradeGun(st, id))}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      <section className={sectionCls} aria-label="Armas da guarda">
        <h3 className="font-display titulo">Armas da guarda</h3>
        <div className="mt-2 flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="font-display font-bold leading-tight">
              {guardGear(s).name}, nível{"\u00a0"}{s.guardGear}
            </p>
            <p className="mt-0.5 text-sm leading-snug text-[var(--dim)]">
              {guardGear(s).desc} Cada guarda causa {num(guardGear(s).mult, 2)}× o dano básico.
            </p>
            {next && (
              <p className="mt-1.5 text-sm leading-snug">
                Depois: <strong>{next.name.toLowerCase()}</strong>, {num(next.mult, 2)}×
              </p>
            )}
          </div>
          {next && (
            <Compra s={s} cost={guardGearCost(s)} block={guardGearBlock(s)} label="Equipar" aria={`Equipar a guarda com ${next.name}`} onClick={() => act(upgradeGuardGear)} />
          )}
        </div>
      </section>
    </>
  );
}

// ---------- muralha ----------
function Muralha({ s, act }: { s: GameState; act: Act }) {
  const slots = mountSlots(s);
  const [picked, setPicked] = useState<number | null>(null);
  const firstFree = Array.from({ length: slots }, (_, i) => i).find((i) => !s.mounts[i]) ?? null;
  const slot = picked ?? s.mounts.findIndex(Boolean);
  const mount = slot >= 0 && slot < slots ? s.mounts[slot] : null;
  const def = mount && MOUNTS[mount.id];
  return (
    <>
      <section className={sectionCls} aria-label="Planta da muralha">
        <h3 className="font-display titulo">Armas no alto das torres</h3>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          {slots
            ? `${s.mounts.slice(0, slots).filter(Boolean).length} de ${slots} ${slots === 1 ? "vaga ocupada" : "vagas ocupadas"}.${slots < 8 ? ` Muralha nível ${slots * 2} abre outra.` : ""}`
            : "Construa uma Muralha para ter onde montar armas."}
        </p>
        <div className="planta mt-3" role="group" aria-label="Torres da muralha">
          <span className="portao font-display">Portão</span>
          {SLOT_TOWER.map((tower, i) => {
            const a = towerAngle(tower), m = s.mounts[i], open = i < slots;
            return (
              <button
                key={tower}
                type="button"
                className="torre"
                data-estado={m && open ? "armada" : open ? "livre" : "fechada"}
                aria-pressed={slot === i && !!m}
                disabled={!m || !open}
                aria-label={m && open ? `${MOUNTS[m.id].name}, nível ${m.level}` : open ? "Vaga livre" : `Abre com Muralha nível ${i * 2}`}
                title={m && open ? `${MOUNTS[m.id].name}, nível ${m.level}` : open ? "Vaga livre" : `Abre com Muralha nível ${i * 2}`}
                style={{ left: `${50 + Math.cos(a) * 41}%`, top: `${50 + Math.sin(a) * 41}%` }}
                onClick={() => setPicked(i)}
              >
                {m && open ? <Peca id={m.id} className="h-5 w-5" /> : open ? null : <Lock className="h-3.5 w-3.5" aria-hidden />}
                {m && open && <span className="nivel">{m.level}</span>}
              </button>
            );
          })}
          <p className="centro">
            <strong className="font-display">{num(defenseDps(s))}</strong>
            dano por segundo
          </p>
        </div>
        {mount && def && (
          <div className={`${innerCls} mt-3`}>
            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display font-bold leading-tight">
                  {def.name}, nível{"\u00a0"}{mount.level}
                </p>
                <p className="mt-1 text-sm leading-snug">{mountEffect(mount)}</p>
                <p className="mt-0.5 text-sm leading-snug text-[var(--dim)]">Depois: {mountEffect({ ...mount, level: mount.level + 1 })}</p>
              </div>
              <Compra
                s={s}
                cost={mountCost(s, mount.id, mount.level + 1)}
                block={workshopLevel(s) < mountWorkshop(mount.id, mount.level + 1) ? `Precisa de Oficina nível ${mountWorkshop(mount.id, mount.level + 1)}` : null}
                label={`Nível ${mount.level + 1}`}
                aria={`Melhorar ${def.name}`}
                onClick={() => act((st) => upgradeMount(st, slot))}
              />
            </div>
            <button type="button" className="mt-2 text-sm font-semibold underline underline-offset-4" onClick={() => act((st) => removeMount(st, slot), "coin")}>
              Desmontar e receber metade
            </button>
          </div>
        )}
      </section>
      <section className={sectionCls} aria-label="Montar arma nova">
        <h3 className="font-display titulo">Montar outra</h3>
        <ul className="mt-2.5 flex flex-col gap-2">
          {MOUNT_ORDER.map((id: MountId) => {
            const m = MOUNTS[id], have = s.mounts.filter((x) => x?.id === id).length;
            const block = firstFree === null ? "Sem vaga na muralha" : have >= m.max ? "Já tem o bastante" : workshopLevel(s) < m.workshop ? `Precisa de Oficina nível ${m.workshop}` : null;
            return (
              <li key={id} className={`${innerCls} flex items-center gap-3`}>
                <Peca id={id} className="h-7 w-7 shrink-0 text-[var(--accent)]" />
                <div className="min-w-0 flex-1">
                  <p className="font-display font-bold leading-tight">{m.name}</p>
                  <p className="mt-0.5 text-sm leading-snug text-[var(--dim)]">
                    {m.desc}
                    {m.energy ? ` Gasta ${m.energy} de energia por dia.` : ""}
                  </p>
                </div>
                <Compra s={s} cost={mountCost(s, id, 1)} block={block} label="Montar" aria={`Montar ${m.name}`} onClick={() => { setPicked(null); act((st) => installMount(st, id)); }} />
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}

// ---------- vizinhos ----------
const MOOD: Record<Mood, { label: string; cor: string }> = {
  inimiga: { label: "Inimigos", cor: "#ff9a85" },
  hostil: { label: "Hostis", cor: "#f2a24a" },
  neutra: { label: "Neutros", cor: "var(--dim)" },
  amiga: { label: "Amigos", cor: "#a9d6a4" },
  aliada: { label: "Aliados", cor: "#8fd18a" },
};
function Vizinho({ s, v, act }: { s: GameState; v: Vila; act: Act }) {
  const def = VILAS[v.id], mood = MOOD[moodOf(v)], rival = VILAS[def.rival];
  const [sure, setSure] = useState(false);
  const names = v.captives.map((x) => x.name);
  const relation = Math.round(v.relation);
  return (
    <li className="vizinho" style={{ "--cor": def.color } as React.CSSProperties}>
      <div className="flex items-baseline justify-between gap-3">
        <h4 className="font-display text-lg font-extrabold leading-tight">{def.name}</h4>
        <strong style={{ color: mood.cor }}>{mood.label}</strong>
      </div>
      <p className="mt-0.5 text-sm leading-snug text-[var(--dim)]">{def.about}</p>
      <div className="relacao mt-2.5" role="meter" aria-label={`Relação com ${def.name}`} aria-valuemin={-100} aria-valuemax={100} aria-valuenow={relation}>
        <span style={{ left: `${Math.min(50, 50 + v.relation / 2)}%`, width: `${Math.abs(v.relation) / 2}%`, background: v.relation < 0 ? "#ef6148" : "#8fd18a" }} />
        <i style={{ left: `${50 + PACT_AT / 2}%` }} title="Daqui para cima aceitam pacto" />
      </div>
      {names.length > 0 && (
        <div className="mt-3 rounded-md bg-[var(--alerta)]/20 p-3">
          <p className="font-semibold leading-snug">
            Levaram {joinNames(names)}.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={`${amberBtn} !py-2 text-sm`} disabled={!canAfford(s, ransomCost(s, v.id))} onClick={() => act((st) => payRansom(st, v.id), "coin")}>
              Pagar resgate
              <span className="mt-0.5 flex justify-center">
                <CostLine s={s} cost={ransomCost(s, v.id)} />
              </span>
            </button>
            <button type="button" className={`${ghostBtn} !py-2 text-sm`} disabled={!!s.expedition || s.phase === "noite"} onClick={() => act((st) => startRescue(st, v.id), "coin")}>
              Mandar 3 pessoas buscar
              <span className="mt-0.5 block font-semibold text-[var(--dim)]">
                {s.expedition ? "já há gente na estrada" : s.phase === "noite" ? "só de dia" : `${pct(rescueChance(s))} de chance`}
              </span>
            </button>
          </div>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className={`${ghostBtn} !py-2 text-sm`} disabled={v.giftDay === s.day || !canAfford(s, giftCost(s, v.id))} onClick={() => act((st) => sendGift(st, v.id), "coin")}>
          {v.giftDay === s.day ? "Presente enviado" : "Mandar presente"}
          {v.giftDay !== s.day && (
            <span className="mt-0.5 flex justify-center">
              <CostLine s={s} cost={giftCost(s, v.id)} />
            </span>
          )}
        </button>
        {v.pact ? (
          <button type="button" className={`${ghostBtn} !py-2 text-sm`} onClick={() => (sure ? (setSure(false), act((st) => breakPact(st, v.id), "error")) : setSure(true))}>
            {sure ? "Confirmar: romper" : "Romper pacto"}
          </button>
        ) : (
          v.relation >= PACT_AT && (
            <button type="button" className={`${amberBtn} !py-2 text-sm`} disabled={!canAfford(s, pactCost(s)) || pactWith(s, rival.id)} onClick={() => act((st) => signPact(st, v.id), "dawn")}>
              Firmar pacto
              <span className="mt-0.5 flex justify-center">
                <CostLine s={s} cost={pactCost(s)} />
              </span>
            </button>
          )
        )}
      </div>
      <p className="mt-2 text-sm leading-snug">
        <strong>{v.pact ? "Pacto valendo:" : "Com pacto:"}</strong> {def.pact}{" "}
        <span className="text-[var(--dim)]">
          {pactWith(s, rival.id) ? `Não assinam enquanto vocês forem aliados ${rival.of}.` : `Eles são rivais ${rival.of}, e quem se junta a um perde o outro.`}
        </span>
      </p>
    </li>
  );
}

function Vizinhos({ s, act }: { s: GameState; act: Act }) {
  const t = s.threat, f = hordeForecast(s), raid = raidTonight(s);
  // quem está mais bravo primeiro; quem tem gente nossa, antes de todos
  const list = [...s.vilas].sort((a, b) => b.captives.length - a.captives.length || a.relation - b.relation);
  return (
    <section className={sectionCls} aria-label="Vilas vizinhas">
      <h3 className="font-display titulo">Quem mais sobreviveu</h3>
      {raid && t ? (
        <p className="mt-1.5 rounded-md bg-[var(--alerta)] px-3 py-2 font-semibold leading-snug">
          {VILAS[t.from].name} atacam esta noite: {f.min} a {f.max} pessoas{f.boss ? " e um caminhão blindado" : ""}, pela estrada.
        </p>
      ) : (
        <p className="mt-0.5 text-sm leading-snug text-[var(--dim)]">
          Vila hostil manda ultimato e depois saqueia: leva mantimento e gente. Presente acalma; pacto traz ajuda, mas toda aliança desagrada a alguém.
        </p>
      )}
      <ul className="mt-3 flex flex-col gap-3">
        {list.map((v) => (
          <Vizinho key={v.id} s={s} v={v} act={act} />
        ))}
      </ul>
    </section>
  );
}

export type AbaDefesa = "armas" | "muralha" | "vizinhos";
export function DefensePanel({ s, act, inicial }: { s: GameState; act: Act; inicial?: AbaDefesa }) {
  const [aba, setAba] = useState<AbaDefesa>(inicial ?? (captivesTotal(s) || raidTonight(s) ? "vizinhos" : "armas"));
  return (
    <div>
      <Abas
        label="Partes da defesa"
        value={aba}
        onChange={setAba}
        items={[
          { id: "armas", label: "Armas" },
          { id: "muralha", label: "Muralha", aviso: mountSlots(s) > s.mounts.filter(Boolean).length && workshopLevel(s) > 0 },
          { id: "vizinhos", label: "Vizinhos", aviso: captivesTotal(s) > 0 || !!raidTonight(s) },
        ]}
      />
      {aba === "armas" && <Arsenal s={s} act={act} />}
      {aba === "muralha" && <Muralha s={s} act={act} />}
      {aba === "vizinhos" && <Vizinhos s={s} act={act} />}
      {aba !== "vizinhos" && !workshopLevel(s) && (
        <p className="mt-1 flex items-start gap-2 text-sm leading-snug text-[var(--dim)]">
          <ShieldHalf className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> A Oficina fica em Construir. Um ferreiro nela rende mais metal.
        </p>
      )}
    </div>
  );
}
