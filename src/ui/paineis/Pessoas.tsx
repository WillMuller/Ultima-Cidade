import { useState } from "react";
import { Eye, Heart } from "lucide-react";
import {
  ROLE_COLOR,
  BUILDINGS,
  TRAIT_LABEL,
  FLAW_LABEL,
  type GameState,
  slotsFor,
  workersOf,
  survivorStory,
  assignSurvivor,
  joinNames,
  type Survivor,
} from "../../game";
import { features } from "../../appearance";
import { expel, isNew, roleName, watchSurvivor } from "../../gate";
import { Abas } from "../Abas";
import { FotoMorador } from "../Foto";
import { type Act, Bar, ghostBtn, sectionCls } from "../comum";
import { Portao } from "./Portao";

// ---------- ficha do morador (toque na miniatura 3D) ----------
function NeedBar({ label, value, color, hint }: { label: string; value: number; color: string; hint: string }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-16 shrink-0 font-semibold text-[var(--dim)]">{label}</span>
      <Bar value={value} color={color} label={label} />
      <span className="w-24 shrink-0 text-right font-bold tabular-nums">
        {Math.round(value)}% <span className="font-semibold text-[var(--dim)]">{hint}</span>
      </span>
    </div>
  );
}

export function SurvivorPanel({ s, survivorId, act }: { s: GameState; survivorId: number; act: Act }) {
  const sv = s.survivors.find((x) => x.id === survivorId);
  if (!sv) return <p className="text-sm text-[var(--dim)]">Esse morador não está mais na cidade.</p>;
  const workplaces = s.buildings.filter((b) => BUILDINGS[b.type].role);
  const workplace = sv.buildingId ? s.buildings.find((b) => b.id === sv.buildingId) : undefined;
  return (
    <div>
      <div className="flex gap-3">
        <FotoMorador sv={sv} perto className="h-36 w-28" />
        <div className="min-w-0 flex-1">
          <p className="font-display text-lg font-extrabold leading-tight">
            {sv.name}{" "}
            <span className="text-sm" style={{ color: ROLE_COLOR[sv.role] }}>
              {roleName(sv)} Nv {sv.level}
            </span>
          </p>
          <p className="mt-1 text-sm text-[#8fd18a]">{TRAIT_LABEL[sv.trait]}</p>
          <p className="text-sm text-[#ff9a85]">{FLAW_LABEL[sv.flaw]}</p>
          <p className="mt-1.5 text-xs italic leading-snug text-[var(--dim)]">
            {sv.name} {survivorStory(sv)}
          </p>
          <p className="mt-1.5 text-xs font-semibold text-[var(--dim)]">
            {sv.away
              ? "Fora da cidade, em expedição."
              : workplace
                ? `Trabalha em ${BUILDINGS[workplace.type].name} Nv ${workplace.level}.`
                : "Descansando na praça."}
          </p>
        </div>
      </div>
      <Confianca s={s} sv={sv} act={act} />
      <div className="mt-3 flex flex-col gap-1.5" aria-label={`Necessidades de ${sv.name}`}>
        <NeedBar
          label="Saúde"
          value={sv.hp}
          color={sv.hp > 45 ? "#8fd18a" : "#ef6148"}
          hint={sv.hp > 75 ? "inteiro" : sv.hp > 45 ? "machucado" : "ferido!"}
        />
        <NeedBar
          label="Fome"
          value={sv.hunger}
          color={sv.hunger > 75 ? "#ef6148" : sv.hunger > 50 ? "#f2a24a" : "#8fd18a"}
          hint={sv.hunger > 75 ? "faminto" : sv.hunger > 50 ? "com fome" : "saciado"}
        />
        <NeedBar
          label="Cansaço"
          value={100 - sv.energy}
          color={sv.energy < 28 ? "#ef6148" : sv.energy < 55 ? "#f2a24a" : "#7db9ea"}
          hint={sv.energy < 28 ? "exausto" : sv.energy < 55 ? "cansado" : "descansado"}
        />
        <NeedBar
          label="Moral"
          value={sv.happiness}
          color="#f6c21c"
          hint={sv.happiness > 70 ? "feliz" : sv.happiness > 40 ? "levando" : "quer ir embora"}
        />
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm">
        <span className="shrink-0 text-[var(--dim)]">Trabalha em</span>
        <select
          aria-label={`Local de trabalho de ${sv.name}`}
          className="min-w-0 flex-1 rounded-md border border-white/15 bg-[var(--asfalto-3)] px-2 py-2 text-sm text-white"
          value={sv.buildingId ?? ""}
          disabled={sv.away}
          onChange={(e) => {
            const v = e.target.value;
            act((st) => assignSurvivor(st, sv.id, v === "" ? null : Number(v)), "coin");
          }}
        >
          <option value="">Descansando</option>
          {workplaces.map((b) => {
            const full = workersOf(s, b.id).length >= slotsFor(b) && sv.buildingId !== b.id;
            const match = BUILDINGS[b.type].role === sv.role;
            return (
              <option key={b.id} value={b.id} disabled={full}>
                {BUILDINGS[b.type].name} Nv {b.level} ({workersOf(s, b.id).length}/{slotsFor(b)}){match ? " ★ profissão" : ""}
                {full ? " — lotado" : ""}
              </option>
            );
          })}
        </select>
      </label>
    </div>
  );
}

/** Dá para confiar nesta pessoa? Vigiar por uma noite ou expulsar. */
function Confianca({ s, sv, act }: { s: GameState; sv: Survivor; act: Act }) {
  const [sure, setSure] = useState(false);
  const watching = s.watch === sv.id, days = s.day - (sv.since ?? 0);
  const other = s.watch !== null && !watching ? s.survivors.find((x) => x.id === s.watch) : undefined;
  return (
    <div className="mt-3 rounded-md bg-black/25 p-3 text-sm">
      <p className="leading-snug">
        <strong>Aparência:</strong> {joinNames(features(sv))}.{" "}
        <span className="text-[var(--dim)]">
          {sv.since === undefined
            ? "Fundou a cidade com você."
            : sv.trusted
              ? "É de confiança."
              : days === 0
                ? "Chegou hoje."
                : `Chegou há ${days} ${days === 1 ? "dia" : "dias"}.`}
        </span>
      </p>
      {sv.since !== undefined && !sv.trusted && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <button type="button" className={`${ghostBtn} flex items-center gap-2 !px-3 !py-2`} aria-pressed={watching} data-ligado={watching} onClick={() => act((st) => watchSurvivor(st, sv.id), "coin")}>
            <Eye className="h-4 w-4" aria-hidden />
            {watching ? "Um guarda vigia esta noite" : other ? `Vigiar no lugar de ${other.name}` : "Vigiar esta noite"}
          </button>
          <button type="button" className={`${ghostBtn} !px-3 !py-2 ${sure ? "!bg-[var(--alerta)]" : ""}`} onClick={() => (sure ? act((st) => expel(st, sv.id), "gate") : setSure(true))}>
            {sure ? "Confirmar: expulsar" : "Expulsar"}
          </button>
        </div>
      )}
      {sure && <p className="mt-2 leading-snug text-[var(--dim)]">Expulsar um inocente derruba o moral de todo mundo.</p>}
    </div>
  );
}

// ---------- painel Pessoas ----------
export type AbaPessoas = "cidade" | "portao";
export function PeoplePanel({ s, act, onOpenSurvivor, inicial }: { s: GameState; act: Act; onOpenSurvivor: (id: number) => void; inicial?: AbaPessoas }) {
  const [aba, setAba] = useState<AbaPessoas>(inicial ?? (s.gate.some((n) => !n.held) ? "portao" : "cidade"));
  return (
    <div>
      <Abas
        label="Partes do painel de moradores"
        value={aba}
        onChange={setAba}
        items={[
          { id: "cidade", label: "Na cidade", aviso: s.clues.length > 0 },
          { id: "portao", label: s.gate.length ? `No portão (${s.gate.length})` : "No portão", aviso: s.gate.some((n) => !n.held) },
        ]}
      />
      {aba === "portao" ? <Portao s={s} act={act} /> : <NaCidade s={s} act={act} onOpenSurvivor={onOpenSurvivor} />}
    </div>
  );
}

/** O que sumiu e o que viram: a lista para comparar com a cara de cada um. */
function Suspeitas({ s, onOpenSurvivor }: { s: GameState; onOpenSurvivor: (id: number) => void }) {
  const fresh = s.survivors.filter((x) => isNew(s, x));
  const watched = s.survivors.find((x) => x.id === s.watch);
  if (!s.clues.length) return null;
  return (
    <section className="mb-4 rounded-md bg-[var(--accent)] p-4 text-[var(--on-accent)]" aria-label="Suspeitas">
      <h3 className="font-display titulo">Há alguém agindo à noite</h3>
      <ul className="mt-1.5 flex flex-col gap-1.5 leading-snug">
        {s.clues.slice(0, 3).map((c, i) => (
          <li key={`${c.day}${i}`}>
            <strong>{c.day === s.day ? "Hoje" : `Dia ${c.day}`}:</strong> {c.text}
          </li>
        ))}
      </ul>
      {watched ? (
        <p className="mt-2.5 font-semibold leading-snug">Esta noite um guarda vigia {watched.name}.</p>
      ) : (
        fresh.length > 0 && (
          <>
            <p className="mt-2.5 text-sm leading-snug">Quem chegou há pouco. Abra a ficha para vigiar ou expulsar:</p>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {fresh.map((sv) => (
                <li key={sv.id}>
                  <button type="button" className="min-h-10 rounded-md bg-[var(--on-accent)] px-3 py-1.5 text-left text-sm font-semibold leading-tight text-[var(--refletivo)]" onClick={() => onOpenSurvivor(sv.id)}>
                    {sv.name}
                    <span className="block text-xs font-medium text-[var(--dim)]">{features(sv).slice(0, 2).join(", ")}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )
      )}
    </section>
  );
}

function NaCidade({ s, act, onOpenSurvivor }: { s: GameState; act: Act; onOpenSurvivor: (id: number) => void }) {
  const workplaces = s.buildings.filter((b) => BUILDINGS[b.type].role);
  const idle = s.survivors.filter((x) => !x.buildingId && !x.away).length;
  return (
    <div>
      <Suspeitas s={s} onOpenSurvivor={onOpenSurvivor} />
      <p className="mb-3 text-sm text-[var(--dim)]">
        {s.survivors.length} moradores ({idle} sem trabalho) andando pela cidade. Toque num morador aqui ou na cidade para abrir a
        ficha. Quem trabalha na profissão certa rende 60% mais; faminto e exausto rende menos.
      </p>
      <div className="flex flex-col gap-2">
        {[...s.survivors]
          .sort((a, b) => b.level - a.level)
          .map((sv) => (
            <div key={sv.id} className={sectionCls}>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  aria-label={`Abrir ficha de ${sv.name}`}
                  onClick={() => onOpenSurvivor(sv.id)}
                  className="shrink-0 self-start rounded-md"
                >
                  <FotoMorador sv={sv} className="h-[5.2rem] w-16" />
                </button>
                <div className="min-w-0 flex-1">
                  <p className="font-display font-bold leading-tight">
                    {sv.name}{" "}
                    <span className="text-sm font-bold" style={{ color: ROLE_COLOR[sv.role] }}>
                      {roleName(sv)} Nv {sv.level}
                    </span>
                    {isNew(s, sv) && <span className="ml-1.5 rounded bg-white/15 px-1.5 pt-0.5 text-xs font-semibold">chegou há pouco</span>}
                    {s.watch === sv.id && <span className="ml-1.5 rounded bg-[var(--accent)] px-1.5 pt-0.5 text-xs font-semibold text-[var(--on-accent)]">sob vigia</span>}
                  </p>
                  <p className="text-xs text-[#8fd18a]">{TRAIT_LABEL[sv.trait]}</p>
                  <p className="text-xs text-[#ff9a85]">{FLAW_LABEL[sv.flaw]}</p>
                  <p className="mt-0.5 text-xs italic leading-snug text-[var(--dim)]">
                    {sv.name} {survivorStory(sv)}
                  </p>
                </div>
                {sv.away && (
                  <span className="rounded-full bg-[#1d3a5a] px-2 py-1 text-xs font-bold text-[#7db9ea]">Em expedição</span>
                )}
              </div>
              <div className="mt-2.5 flex items-center gap-3 text-xs">
                <span className="flex flex-1 items-center gap-1.5">
                  <Heart className="h-3.5 w-3.5 shrink-0 text-[#ff9a85]" />
                  <Bar value={sv.hp} color={sv.hp > 45 ? "#8fd18a" : "#ef6148"} label={`Saúde de ${sv.name}`} />
                  <span className="font-bold tabular-nums">{Math.round(sv.hp)}</span>
                </span>
                <span className="flex flex-1 items-center gap-1.5">
                  <span className="shrink-0 text-[var(--dim)]">Moral</span>
                  <Bar value={sv.happiness} color="#f6c21c" label={`Moral de ${sv.name}`} />
                  <span className="font-bold tabular-nums">{Math.round(sv.happiness)}%</span>
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-3 text-xs">
                <span className="flex flex-1 items-center gap-1.5">
                  <span className="shrink-0 text-[var(--dim)]">Fome</span>
                  <Bar value={sv.hunger} color={sv.hunger > 75 ? "#ef6148" : "#f2a24a"} label={`Fome de ${sv.name}`} />
                  <span className="font-bold tabular-nums">{Math.round(sv.hunger)}%</span>
                </span>
                <span className="flex flex-1 items-center gap-1.5">
                  <span className="shrink-0 text-[var(--dim)]">Cansaço</span>
                  <Bar value={100 - sv.energy} color="#7db9ea" label={`Cansaço de ${sv.name}`} />
                  <span className="font-bold tabular-nums">{Math.round(100 - sv.energy)}%</span>
                </span>
              </div>
              <label className="mt-2.5 flex items-center gap-2 text-sm">
                <span className="shrink-0 text-[var(--dim)]">Trabalha em</span>
                <select
                  aria-label={`Local de trabalho de ${sv.name}`}
                  className="min-w-0 flex-1 rounded-md border border-white/15 bg-[var(--asfalto-3)] px-2 py-2 text-sm text-white"
                  value={sv.buildingId ?? ""}
                  disabled={sv.away}
                  onChange={(e) => {
                    const v = e.target.value;
                    act((st) => assignSurvivor(st, sv.id, v === "" ? null : Number(v)), "coin");
                  }}
                >
                  <option value="">Descansando</option>
                  {workplaces.map((b) => {
                    const full = workersOf(s, b.id).length >= slotsFor(b) && sv.buildingId !== b.id;
                    const match = BUILDINGS[b.type].role === sv.role;
                    return (
                      <option key={b.id} value={b.id} disabled={full}>
                        {BUILDINGS[b.type].name} Nv {b.level} ({workersOf(s, b.id).length}/{slotsFor(b)})
                        {match ? " ★ profissão" : ""}
                        {full ? " — lotado" : ""}
                      </option>
                    );
                  })}
                </select>
              </label>
            </div>
          ))}
      </div>
      {s.fallen.length > 0 && (
        <section className={sectionCls} aria-label="Memorial">
          <h3 className="font-display titulo">Quem se foi</h3>
          <ul className="mt-2 flex flex-col gap-1.5 text-sm">
            {s.fallen.map((f, i) => (
              <li key={`${f.name}${f.day}${i}`} className="flex items-baseline justify-between gap-3">
                <span>
                  <strong>{f.name}</strong>, {roleName(f).toLowerCase()} de nível {f.level}
                  {f.how === "mordida" ? ", com uma mordida escondida" : ""}
                </span>
                <span className="shrink-0 text-[var(--dim)]">
                  dia {f.day}
                  {s.era > 1 || f.era > 1 ? `, era ${f.era}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
