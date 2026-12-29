import { useMemo, useState } from "react";
import { Coins, FlaskConical, Home, Sparkles } from "lucide-react";
import {
  type GameState,
  fmt,
  canAfford,
  cityTier,
  SEASONS,
  seasonOf,
  LEGACY,
  legacyCost,
  buyLegacy,
  prestigeGainPreview,
  foundNewEra,
  heroXpNeed,
  SKILLS,
  RESEARCH,
  researchCost,
  labLevel,
  buyResearch,
  buySkill,
  ACHIEVEMENTS,
  claimAchievement,
} from "../../game";
import { roleName } from "../../gate";
import { Abas } from "../Abas";
import { type Act, Bar, CostLine, amberBtn, ghostBtn, innerCls, sectionCls } from "../comum";

// ---------- meta-jogo infinito: eras, prestígio, lendas ----------
function MetaSection({ s, act }: { s: GameState; act: Act }) {
  const [confirmEra, setConfirmEra] = useState(false);
  const season = seasonOf(s.day);
  const tier = cityTier(s);
  const canEra = tier.index >= 5;
  return (
    <section className={sectionCls} aria-label="Legado e eras">
      <h3 className="font-display flex items-center gap-2 titulo">
        <Sparkles className="h-5 w-5 text-[var(--accent)]" /> Legado da Era {s.era}
      </h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Temporada: <strong style={{ color: season.color }}>{season.name}</strong> ({season.dayInSeason}/10 dias) — {season.desc}{" "}
        Depois: {SEASONS[season.next].name}.
      </p>
      <div className="mt-2 grid grid-cols-3 gap-2 text-center">
        <div className={innerCls}>
          <p className="font-display text-lg font-extrabold tabular-nums">{s.prestige}</p>
          <p className="text-xs text-[var(--dim)]">Prestígio</p>
        </div>
        <div className={innerCls}>
          <p className="font-display text-lg font-extrabold tabular-nums">{s.bestDay}</p>
          <p className="text-xs text-[var(--dim)]">Recorde de dias</p>
        </div>
        <div className={innerCls}>
          <p className="font-display text-lg font-extrabold tabular-nums">{s.legends.length}</p>
          <p className="text-xs text-[var(--dim)]">Lendas</p>
        </div>
      </div>
      <p className="mt-2 text-xs text-[var(--dim)]">
        Prestígio vem de derrubar Colossos, criar moradores lendários (nível 7+) e fundar Novas Eras. Legado vale para sempre, em
        todas as eras.
      </p>
      <div className="mt-2.5 flex flex-col gap-2">
        {LEGACY.map((l) => {
          const lvl = s.legacy[l.id] ?? 0;
          const cost = legacyCost(s, l.id);
          return (
            <div key={l.id} className={`${innerCls} flex items-center gap-3`}>
              <div className="min-w-0 flex-1">
                <p className="font-display font-bold leading-tight">
                  {l.name} <span className="text-[var(--accent)]">Nv {lvl}</span>
                </p>
                <p className="text-xs text-[var(--dim)]">{l.desc}</p>
              </div>
              <button
                type="button"
                aria-label={`Fortalecer legado ${l.name} por ${cost} de prestígio`}
                disabled={s.prestige < cost}
                className={`${amberBtn} shrink-0 px-3 py-2 text-sm`}
                onClick={() => act((st) => buyLegacy(st, l.id), "coin")}
              >
                {cost} prestígio
              </button>
            </div>
          );
        })}
      </div>
      {s.legends.length > 0 && (
        <div className="mt-3">
          <h4 className="font-display text-sm titulo text-[var(--dim)]">Coleção de lendas</h4>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {s.legends.map((legend, i) => (
              <span
                key={`${legend.name}-${i}`}
                className="rounded-full border border-[var(--accent)]/50 bg-[var(--accent)]/10 px-2.5 py-1 text-xs font-semibold"
              >
                ★ {legend.name}, {roleName(legend).toLowerCase()} Nv {legend.level}, Era {legend.era}, dia {legend.day}
              </span>
            ))}
          </div>
        </div>
      )}
      <div className="mt-3 rounded-md border border-white/10 bg-black/35 p-3">
        <p className="font-display font-bold">Fundar Nova Era</p>
        <p className="mt-0.5 text-xs leading-snug text-[var(--dim)]">
          {canEra
            ? `Sua Metrópole vira lenda: nova cidade do zero, mantendo herói, armas, talentos, projetos, lendas e legado. Ganha +${prestigeGainPreview(s)} de prestígio. As hordas da Era ${s.era + 1} serão maiores — e a produção, maior também.`
            : `Quando a cidade virar Metrópole, você pode fundar uma Nova Era: recomeçar maior, com prestígio e legado permanentes. Hoje: ${tier.name}.`}
        </p>
        {confirmEra ? (
          <button
            type="button"
            className="font-display mt-2 w-full rounded-md bg-[var(--accent)] py-2.5 font-extrabold text-[var(--on-accent)]"
            onClick={() => {
              act((st) => foundNewEra(st), "dawn");
              setConfirmEra(false);
            }}
          >
            Confirmar: fundar a Era {s.era + 1} (+{prestigeGainPreview(s)} prestígio)
          </button>
        ) : (
          <button
            type="button"
            disabled={!canEra}
            className={`${ghostBtn} mt-2 w-full py-2.5 text-sm`}
            onClick={() => setConfirmEra(true)}
          >
            {canEra ? `Fundar Nova Era (+${prestigeGainPreview(s)} prestígio)` : "Nova Era (precisa virar Metrópole)"}
          </button>
        )}
      </div>
    </section>
  );
}

// ---------- painel Herói ----------
export type AbaHeroi = "talentos" | "pesquisas" | "conquistas" | "legado";

export function HeroPanel({
  s,
  act,
  savedAt,
  onReset,
  inicial,
}: {
  s: GameState;
  /** Aba para abrir direto (o laboratório leva às pesquisas). */
  inicial?: AbaHeroi;
  act: Act;
  savedAt: string;
  onReset: () => Promise<void>;
}) {
  const [confirmReset, setConfirmReset] = useState(false);
  const branches = useMemo(() => [...new Set(SKILLS.map((x) => x.branch))], []);
  const lab = labLevel(s);
  const [aba, setAba] = useState<AbaHeroi>(inicial ?? "talentos");
  return (
    <div>
      <Abas
        label="Partes do painel do herói"
        value={aba}
        onChange={setAba}
        items={[
          { id: "talentos", label: "Talentos", aviso: s.hero.points > 0 },
          { id: "pesquisas", label: "Pesquisas" },
          {
            id: "conquistas",
            label: "Conquistas",
            aviso: ACHIEVEMENTS.some((a) => !s.achievements.includes(a.id) && a.check(s)),
          },
          { id: "legado", label: "Legado" },
        ]}
      />
      {aba === "talentos" && (
        <>
          <section className={sectionCls} aria-label="Seu herói">
            <div className="flex items-center gap-3">
              <span className="font-display flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-2xl font-extrabold text-[var(--on-accent)]">
                {s.hero.level}
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-lg font-extrabold leading-tight">Líder da Última Cidade</h3>
                <p className="text-sm text-[var(--dim)]">
                  {s.hero.points === 1 ? "1 ponto" : `${s.hero.points} pontos`} de talento para gastar
                </p>
                <div className="mt-1.5 flex items-center gap-2">
                  <Bar value={(s.hero.xp / heroXpNeed(s.hero.level)) * 100} color="#c3aff0" label="Experiência do herói" />
                  <span className="text-xs font-bold tabular-nums">
                    {Math.floor(s.hero.xp)}/{heroXpNeed(s.hero.level)} XP
                  </span>
                </div>
              </div>
            </div>
            <p className="mt-2 text-sm text-[var(--dim)]">
              Você ganha XP vencendo noites, construindo, comerciando e liderando expedições.
            </p>
          </section>
          {branches.map((branch) => (
            <section key={branch} className={sectionCls} aria-label={`Talentos de ${branch}`}>
              <h3 className="font-display mb-2 titulo">{branch}</h3>
              <div className="flex flex-col gap-2">
                {SKILLS.filter((x) => x.branch === branch).map((skill) => {
                  const lvl = s.hero.skills[skill.id] ?? 0;
                  return (
                    <div key={skill.id} className={`${innerCls} flex items-center gap-3`}>
                      <div className="min-w-0 flex-1">
                        <p className="font-display font-bold leading-tight">{skill.name}</p>
                        <p className="text-xs text-[var(--dim)]">{skill.desc}</p>
                        <div className="mt-1.5 flex gap-1" role="img" aria-label={`${skill.name} nível ${lvl} de 5`}>
                          {[0, 1, 2, 3, 4].map((i) => (
                            <span
                              key={i}
                              className={`h-1.5 w-6 rounded-full ${i < lvl ? "bg-[var(--accent)]" : "bg-black/60"}`}
                            />
                          ))}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`Aprender ${skill.name} (nível ${lvl + 1})`}
                        disabled={s.hero.points <= 0 || lvl >= 5}
                        className={`${amberBtn} shrink-0 px-3 py-2 text-sm`}
                        onClick={() => act((st) => buySkill(st, skill.id), "coin")}
                      >
                        {lvl >= 5 ? "Máx" : "+1"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </>
      )}
      {aba === "pesquisas" && (
        <section className={sectionCls} aria-label="Pesquisas">
          <h3 className="font-display flex items-center gap-2 titulo">
            <FlaskConical className="h-5 w-5 text-[#c3aff0]" /> Pesquisas infinitas
          </h3>
          {lab === 0 ? (
            <p className="mt-1.5 text-sm text-[var(--dim)]">
              Construa um Laboratório para pesquisar melhorias sem limite de nível.
            </p>
          ) : (
            <p className="mt-1 text-sm text-[var(--dim)]">
              Laboratório nível {lab}. Cada pesquisa pode subir para sempre (níveis altos pedem laboratório melhor).
            </p>
          )}
          <div className="mt-2.5 flex flex-col gap-2">
            {RESEARCH.map((r) => {
              const lvl = s.research[r.id] ?? 0;
              const cost = researchCost(s, r.id);
              const needLab = 1 + Math.floor(lvl / 3);
              return (
                <div key={r.id} className={`${innerCls} flex items-center gap-3`}>
                  <div className="min-w-0 flex-1">
                    <p className="font-display font-bold leading-tight">
                      {r.name} <span className="text-[#c3aff0]">Nv {lvl}</span>
                    </p>
                    <p className="text-xs text-[var(--dim)]">{r.desc}</p>
                    {lab < needLab && (
                      <p className="text-xs font-semibold text-[#f2a24a]">Precisa de Laboratório nível {needLab}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label={`Pesquisar ${r.name} nível ${lvl + 1}`}
                    disabled={lab < needLab || !canAfford(s, cost)}
                    className="font-display shrink-0 rounded-md bg-[#43396a] px-3 py-2 text-sm font-bold text-[#ece5ff] disabled:opacity-40"
                    onClick={() => act((st) => buyResearch(st, r.id), "coin")}
                  >
                    Pesquisar
                    <span className="mt-0.5 flex justify-center">
                      <CostLine s={s} cost={cost} />
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {aba === "conquistas" && (
        <section className={sectionCls} aria-label="Conquistas">
          <h3 className="font-display mb-2 titulo">
            Conquistas{" "}
            <span className="text-sm text-[var(--dim)]">
              ({s.achievements.length}/{ACHIEVEMENTS.length})
            </span>
          </h3>
          <div className="flex flex-col gap-2">
            {ACHIEVEMENTS.map((a) => {
              const claimed = s.achievements.includes(a.id);
              const unlocked = !claimed && a.check(s);
              return (
                <div key={a.id} className={`${innerCls} flex items-center gap-3 ${unlocked ? "border-[var(--accent)]/60" : ""}`}>
                  <div className="min-w-0 flex-1">
                    <p className={`font-display font-bold leading-tight ${claimed ? "text-[var(--dim)]" : ""}`}>
                      {claimed ? "✓ " : ""}
                      {a.name}
                    </p>
                    <p className="text-xs text-[var(--dim)]">{a.desc}</p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Resgatar conquista ${a.name}`}
                    disabled={!unlocked}
                    className={`${amberBtn} flex shrink-0 items-center gap-1 px-3 py-2 text-sm`}
                    onClick={() => act((st) => claimAchievement(st, a.id), "coin")}
                  >
                    <Coins className="h-4 w-4" /> {claimed ? "Feito" : fmt(a.reward)}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {aba === "legado" && (
        <>
          <MetaSection s={s} act={act} />
          <section className={sectionCls} aria-label="Estatísticas">
            <h3 className="font-display mb-2 titulo">A história até aqui</h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-[var(--dim)]">Dias sobrevividos</dt>
                <dd className="font-bold tabular-nums">
                  {s.day} (Era {s.era})
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--dim)]">Recorde de dias</dt>
                <dd className="font-bold tabular-nums">{s.bestDay}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--dim)]">Zumbis abatidos</dt>
                <dd className="font-bold tabular-nums">{fmt(s.stats.zombiesKilled)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--dim)]">Moradores</dt>
                <dd className="font-bold tabular-nums">{s.survivors.length}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--dim)]">Prédios construídos</dt>
                <dd className="font-bold tabular-nums">{s.stats.buildingsBuilt}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--dim)]">Expedições</dt>
                <dd className="font-bold tabular-nums">{s.stats.expeditions}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--dim)]">Negócios fechados</dt>
                <dd className="font-bold tabular-nums">{s.stats.trades}</dd>
              </div>
            </dl>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-[var(--dim)]">
              <Home className="h-3.5 w-3.5" />
              {savedAt ? `Progresso salvo automaticamente às ${savedAt}.` : "Progresso salvo automaticamente."}
            </p>
            {confirmReset ? (
              <button
                type="button"
                className="font-display mt-3 w-full rounded-md bg-[#6b2618] py-2.5 font-bold text-[#ff9a85]"
                onClick={() => {
                  void onReset();
                  setConfirmReset(false);
                }}
              >
                Tem certeza? Apagar esta cidade e começar do zero
              </button>
            ) : (
              <button
                type="button"
                className={`${ghostBtn} mt-3 w-full text-sm text-[var(--dim)]`}
                onClick={() => setConfirmReset(true)}
              >
                Começar uma cidade nova
              </button>
            )}
          </section>
        </>
      )}
    </div>
  );
}
