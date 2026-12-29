import { useState } from "react";
import { Coins } from "lucide-react";
import {
  RES_LABEL,
  BUILDINGS,
  type DestDef,
  type GameState,
  DAY_SECS,
  fmt,
  popCap,
  wallMax,
  defenseDps,
  cityScore,
  cityTier,
  DISTRICT_COLOR,
  districtSummary,
  DECREES,
  decreeActive,
  setDecree,
  PROJECT_LABEL,
  DESTINATIONS,
  repairWall,
  startExpedition,
  recallExpedition,
  missionProgress,
  claimMission,
} from "../../game";
import { Abas } from "../Abas";
import { type Act, Bar, amberBtn, ghostBtn, innerCls, sectionCls } from "../comum";

// ---------- painel Cidade ----------
export function CityPanel({ s, act, onSelectPlot }: { s: GameState; act: Act; onSelectPlot: (plot: number) => void }) {
  const tier = cityTier(s);
  const score = cityScore(s);
  const wallPct = Math.round((s.wallHp / wallMax(s)) * 100);
  const [aba, setAba] = useState<"geral" | "ordens" | "expedicoes" | "diario">("geral");
  const missaoPronta = s.missions.some((m) => !m.claimed && missionProgress(s, m) >= m.target);
  return (
    <div>
      <Abas
        label="Partes do painel da cidade"
        value={aba}
        onChange={setAba}
        items={[
          { id: "geral", label: "Geral" },
          { id: "ordens", label: "Missões", aviso: missaoPronta },
          { id: "expedicoes", label: "Expedições" },
          { id: "diario", label: "Diário" },
        ]}
      />
      {aba === "geral" && (
        <>
          <section className={sectionCls} aria-label="Nível da cidade">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-display text-lg font-extrabold">{tier.name}</h3>
              <span className="text-xs text-[var(--dim)]">
                {tier.nextScore ? `Próximo nível aos ${tier.nextScore} pontos (você tem ${score})` : `${score} pontos`}
              </span>
            </div>
            <div className="mt-2">
              <Bar
                value={tier.nextScore ? (score / tier.nextScore) * 100 : 100}
                color="#f6c21c"
                label="Progresso para o próximo nível de cidade"
              />
            </div>
            <p className="mt-2 text-sm text-[var(--dim)]">
              {s.survivors.length}/{popCap(s)} moradores, defesa de {defenseDps(s).toFixed(1).replace(".", ",")} por segundo e{" "}
              {tier.plots} terrenos. Cresça a população e melhore prédios para abrir novos terrenos.
            </p>
            <div className="mt-3 flex items-center gap-2">
              <span className="shrink-0 text-xs font-bold text-[var(--dim)]">Muralha</span>
              <Bar value={wallPct} color={wallPct > 50 ? "#8fd18a" : "#ef6148"} label="Vida da muralha" />
              <span className="text-sm font-bold tabular-nums">
                {fmt(s.wallHp)}/{fmt(wallMax(s))}
              </span>
              <button
                type="button"
                className={`${ghostBtn} shrink-0 px-3 py-2 text-sm`}
                disabled={wallPct >= 100 || s.phase === "noite"}
                title={s.phase === "noite" ? "De noite só dá para remendar: use a ordem Remendo" : undefined}
                onClick={() => act(repairWall)}
              >
                Reparar
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Seus prédios">
              {[...s.buildings]
                .sort((a, b) => a.plot - b.plot)
                .map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    aria-label={`Selecionar ${BUILDINGS[b.type].name} nível ${b.level}`}
                    onClick={() => onSelectPlot(b.plot)}
                    className="flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1.5 text-xs font-semibold active:bg-[var(--accent)] active:text-[var(--on-accent)]"
                  >
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ background: BUILDINGS[b.type].color }} />
                    {BUILDINGS[b.type].name} {b.level}
                    {b.hp < 60 && <span className="text-[#ff9a85]">{Math.round(b.hp)}%</span>}
                  </button>
                ))}
            </div>
          </section>

          <section className={sectionCls} aria-label="Distritos da cidade">
            <h3 className="font-display titulo">Distritos</h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {districtSummary(s).map((d) => (
                <span
                  key={d.district}
                  className="flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1.5 text-xs font-semibold"
                >
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: DISTRICT_COLOR[d.district] }} />
                  {d.district}: {d.count} {d.count === 1 ? "prédio" : "prédios"}
                </span>
              ))}
            </div>
            <p className="mt-2 text-xs text-[var(--dim)]">
              O chão de cada terreno ganha a cor do distrito, e cada prédio muda de aparência a cada nível — casa vira sobrado,
              mercado vira feira coberta, muralha ganha tochas.
            </p>
            {s.projects.length > 0 && (
              <div className="mt-2 flex flex-col gap-1">
                {s.projects.map((pr) => (
                  <p key={pr} className="text-sm text-[#c3aff0]">
                    Projeto raro: {PROJECT_LABEL[pr] ?? pr}
                  </p>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {aba === "ordens" && (
        <>
          <section className={sectionCls} aria-label="Missões do dia">
            <h3 className="font-display titulo">Missões do dia</h3>
            <p className="mt-0.5 text-xs text-[var(--dim)]">Renovam ao amanhecer. Resgate antes da próxima manhã!</p>
            <div className="mt-2.5 flex flex-col gap-2">
              {s.missions.map((m) => {
                const progress = missionProgress(s, m);
                const done = progress >= m.target;
                return (
                  <div key={m.id} className={`${innerCls} flex items-center gap-3`}>
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-semibold ${m.claimed ? "text-[var(--dim)] line-through" : ""}`}>{m.label}</p>
                      <div className="mt-1.5 flex items-center gap-2">
                        <Bar
                          value={(progress / m.target) * 100}
                          color={done ? "#8fd18a" : "#f6c21c"}
                          label={`Progresso: ${m.label}`}
                        />
                        <span className="text-xs font-bold tabular-nums">
                          {progress}/{m.target}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Resgatar recompensa da missão: ${m.label}`}
                      disabled={!done || m.claimed}
                      className={`${amberBtn} flex shrink-0 items-center gap-1 px-3 py-2 text-sm`}
                      onClick={() => act((st) => claimMission(st, m.id), "coin")}
                    >
                      <Coins className="h-4 w-4" /> {m.claimed ? "Feito" : fmt(m.reward)}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          <section className={sectionCls} aria-label="Decreto do dia">
            <h3 className="font-display titulo">Decreto do dia</h3>
            <p className="mt-0.5 text-xs text-[var(--dim)]">
              Uma ordem por dia, vale até o amanhecer. Todo decreto ajuda de um lado e cobra do outro.
            </p>
            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {DECREES.map((d) => {
                const active = decreeActive(s, d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    aria-label={`Decretar: ${d.name}`}
                    aria-pressed={active}
                    disabled={active}
                    onClick={() => act((st) => setDecree(st, d.id), "coin")}
                    className={`rounded-md border p-3 text-left ${active ? "border-[var(--accent)] bg-[var(--accent)]/15" : "border-white/10 bg-black/35 active:bg-white/10"}`}
                  >
                    <span className="font-display block font-bold">
                      {d.name}
                      {active ? " (valendo)" : ""}
                    </span>
                    <span className="mt-0.5 block text-xs leading-snug text-[var(--dim)]">{d.desc}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </>
      )}

      {aba === "expedicoes" && (
        <>
          <section className={sectionCls} aria-label="Expedições">
            <h3 className="font-display titulo">Mapa de expedições</h3>
            {s.expedition ? (
              <div className="mt-2">
                <p className="text-sm">
                  {s.survivors
                    .filter((x) => s.expedition?.memberIds.includes(x.id))
                    .map((x) => x.name)
                    .join(", ")}{" "}
                  estão em <strong>{s.expedition.dest}</strong>
                  {s.expedition.returnsAtNight && !s.expedition.recalled
                    ? " — e só voltam depois de escurecer. A estrada à noite é da horda!"
                    : " — dá para ver eles na estrada do portão."}
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <Bar
                    value={(1 - s.expedition.leftSecs / s.expedition.totalSecs) * 100}
                    color="#7db9ea"
                    label="Progresso da expedição"
                  />
                  <span className="text-xs font-bold tabular-nums">{Math.ceil(s.expedition.leftSecs)}s</span>
                </div>
                {!s.expedition.recalled && (
                  <button
                    type="button"
                    className={`${ghostBtn} mt-2.5 w-full py-2 text-sm`}
                    onClick={() => act((st) => recallExpedition(st), "coin")}
                  >
                    Chamar de volta agora (saque menor, mais seguro)
                  </button>
                )}
              </div>
            ) : (
              <>
                <p className="mt-0.5 text-sm text-[var(--dim)]">
                  Escolha um lugar. Os 3 moradores mais fortes vão buscar o saque, e o ideal é voltar antes da noite: tempo em
                  vermelho não dá. Lugares longe rendem projetos raros.
                </p>
                <ExpeditionMap s={s} act={act} />
                {s.phase === "noite" && (
                  <p className="mt-2 text-xs font-semibold text-[#f2a24a]">À noite ninguém sai. Espere o amanhecer.</p>
                )}
              </>
            )}
          </section>
        </>
      )}

      {aba === "diario" && (
        <>
          <section className={sectionCls} aria-label="Diário da cidade">
            <h3 className="font-display titulo">Diário da cidade</h3>
            <ul className="mt-2 flex flex-col gap-1.5">
              {s.log.slice(0, 14).map((entry, i) => (
                <li key={`${entry.day}-${i}`} className="flex gap-2 text-sm leading-snug text-white/85">
                  <span
                    className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                    style={{
                      background:
                        entry.kind === "good"
                          ? "#8fd18a"
                          : entry.kind === "bad" || entry.kind === "war"
                            ? "#ef6148"
                            : entry.kind === "trade"
                              ? "#f6c21c"
                              : "#7db9ea",
                    }}
                  />
                  <span>
                    <span className="text-[var(--dim)]">Dia {entry.day}: </span>
                    {entry.text}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

// Folha do mapa: 400 × 300, com a cidade um pouco abaixo do meio.
const CIDADE = { x: 200, y: 165 };
function rota(d: DestDef) {
  const x = d.mapX * 4,
    y = d.mapY * 3;
  const dx = x - CIDADE.x,
    dy = y - CIDADE.y;
  const mx = CIDADE.x + dx * 0.5 - dy * 0.2,
    my = CIDADE.y + dy * 0.5 + dx * 0.2; // curva de estrada, não raio
  return {
    path: `M${CIDADE.x} ${CIDADE.y} Q${mx} ${my} ${x} ${y}`,
    // ponto no meio do caminho, onde os mapas de estrada escrevem a distância
    tx: (CIDADE.x + 2 * mx + x) / 4,
    ty: (CIDADE.y + 2 * my + y) / 4,
  };
}
const corDoRisco = (risk: number) => (risk < 0.15 ? "#2f7a3a" : risk < 0.32 ? "#b0600a" : "#b3301b");

function ExpeditionMap({ s, act }: { s: GameState; act: Act }) {
  const [selectedId, setSelectedId] = useState(DESTINATIONS[0]?.id ?? "bairro");
  const selected = DESTINATIONS.find((d) => d.id === selectedId) ?? DESTINATIONS[0];
  const dayLeft = DAY_SECS - s.phaseT;
  return (
    <div className="mt-2.5">
      <div className="mapa" role="group" aria-label="Mapa dos lugares ao redor da cidade">
        <svg viewBox="0 0 400 300" aria-hidden>
          <path
            d="M-5 128 C30 120 60 172 20 200 S20 262 -5 270Z M92 -5 C96 34 140 44 158 -5Z M300 305 C300 236 352 224 405 236 L405 305Z"
            fill="#c3cc98"
          />
          <path d="M-5 40 C70 20 96 84 160 78 S250 128 300 116 S370 118 405 108" fill="none" stroke="#93b9c4" strokeWidth="7" />
          {/* a estrada do portão, por onde chegam as caravanas */}
          <path d="M200 165 C204 215 196 255 200 305" fill="none" stroke="#7d6f4d" strokeWidth="10" />
          <path d="M200 165 C204 215 196 255 200 305" fill="none" stroke="#e9b92e" strokeWidth="7" />
          {DESTINATIONS.map((d) => (
            <path key={d.id} d={rota(d).path} fill="none" stroke="#7d6f4d" strokeWidth="6.5" strokeLinecap="round" />
          ))}
          {DESTINATIONS.map((d) => (
            <path key={d.id} d={rota(d).path} fill="none" stroke="#fff7dc" strokeWidth="4" strokeLinecap="round" />
          ))}
          {selected && (
            <path
              d={rota(selected).path}
              fill="none"
              stroke={corDoRisco(selected.risk)}
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray="9 6"
            />
          )}
          {DESTINATIONS.map((d) => {
            const { tx, ty } = rota(d);
            const tarde = s.phase === "dia" && d.secs > dayLeft;
            return (
              <text key={d.id} x={tx} y={ty + 4} textAnchor="middle" className="distancia" fill={tarde ? "#b3301b" : "#4a4431"}>
                {d.secs}s
              </text>
            );
          })}
        </svg>
        <span className="cidade placa font-display" aria-hidden>
          Última Cidade
        </span>
        {DESTINATIONS.map((d) => (
          <button
            key={d.id}
            type="button"
            aria-label={`${d.name}: ${d.secs} segundos de viagem, risco ${Math.round(d.risk * 100)} por cento, saque vezes ${d.lootMult}`}
            aria-pressed={selected?.id === d.id}
            onClick={() => setSelectedId(d.id)}
            className={d.mapY < 20 ? "lugar de-lado" : "lugar"}
            style={{ left: `${d.mapX}%`, top: `${d.mapY}%`, "--risco": corDoRisco(d.risk) } as React.CSSProperties}
          >
            <span className="marco font-display">×{String(d.lootMult).replace(".", ",")}</span>
            <span className="nome">{d.name}</span>
          </button>
        ))}
      </div>
      {selected && (
        <div className={`${innerCls} mt-2`}>
          <p className="font-display font-bold leading-tight">{selected.name}</p>
          <p className="mt-0.5 text-sm text-[var(--dim)]">{selected.desc}</p>
          <p className="mt-1 text-xs font-semibold">
            <span className="text-[#7db9ea]">{selected.secs}s de viagem</span>,{" "}
            <span
              className={selected.risk < 0.15 ? "text-[#8fd18a]" : selected.risk < 0.32 ? "text-[#f2a24a]" : "text-[#ff9a85]"}
            >
              risco {Math.round(selected.risk * 100)}%
            </span>
            , saque ×{String(selected.lootMult).replace(".", ",")}, rende mais {RES_LABEL[selected.focus].toLowerCase()}
            {selected.project && !s.projects.includes(selected.project) && (
              <span className="text-[#c3aff0]">, pode achar projeto raro</span>
            )}
          </p>
          {s.phase === "dia" && selected.secs > dayLeft && (
            <p className="mt-1 text-xs font-bold text-[#ff9a85]">
              Atenção: não volta antes de escurecer ({Math.ceil(dayLeft)}s de dia restantes). A horda caça na estrada.
            </p>
          )}
          <button
            type="button"
            aria-label={`Enviar expedição para ${selected.name}`}
            className={`${amberBtn} mt-2 w-full py-2.5`}
            disabled={s.phase === "noite"}
            onClick={() => act((st) => startExpedition(st, selected.id), "coin")}
          >
            Enviar expedição para {selected.name}
          </button>
        </div>
      )}
    </div>
  );
}
