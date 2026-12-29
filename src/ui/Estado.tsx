// Quadro de situação: hora, muralha, horda prevista e o que mexe com a noite.
import { useState } from "react";
import { BrickWall, ChevronDown, CloudFog, CloudRain, FastForward, Moon, Pause, Play, Skull, Sun, Swords, Wind } from "lucide-react";
import {
  DAY_SECS,
  NIGHT_SECS,
  SEASONS,
  WEATHER_LABEL,
  cityTier,
  defenseDps,
  hordeForecast,
  noiseLevel,
  popCap,
  seasonOf,
  wallMax,
  weatherOfDay,
  type GameState,
} from "../game";
import { LEVAS, levaIndex, presentNow } from "../night";
import { VILAS } from "../neighbors";
import { Bar } from "./comum";

const TOTAL = DAY_SECS + NIGHT_SECS;

/** O dia do jogo vai das 6h às 18h; a noite, das 18h às 6h. */
function clock(day: boolean, t: number): string {
  const h = (day ? 6 : 18) + 12 * Math.min(0.999, t / (day ? DAY_SECS : NIGHT_SECS));
  const mins = Math.floor((h * 60) / 10) * 10;
  return `${String(Math.floor(mins / 60) % 24).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

function Row({ label, title, children }: { label: string; title?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1" title={title}>
      <dt className="shrink-0 text-[var(--dim)]">{label}</dt>
      <dd className="text-right font-semibold">{children}</dd>
    </div>
  );
}

export function Estado({
  s,
  speed,
  paused,
  compact,
  small,
  onPause,
  onSpeed,
}: {
  s: GameState;
  speed: number;
  paused: boolean;
  /** Só o relógio e os controles de tempo (celular com painel aberto). */
  compact: boolean;
  /** Celular em pé: durante a luta, o quadro encolhe para sobrar cena. */
  small: boolean;
  onPause: () => void;
  onSpeed: () => void;
}) {
  const [open, setOpen] = useState(() => window.matchMedia("(min-width: 1024px) and (min-height: 620px)").matches);
  const isDay = s.phase === "dia";
  const elapsed = isDay ? s.phaseT : DAY_SECS + s.phaseT;
  const left = Math.max(0, Math.ceil(((isDay ? DAY_SECS : NIGHT_SECS) - s.phaseT) / speed));
  const wallPct = Math.max(0, Math.round((s.wallHp / wallMax(s)) * 100));
  const forecast = hordeForecast(s);
  const noise = noiseLevel(s);
  const season = seasonOf(s.day);
  const weather = weatherOfDay(s.day);
  const WeatherIcon = weather === "chuva" ? CloudRain : weather === "neblina" ? CloudFog : weather === "poeira" ? Wind : Sun;
  const moral = s.survivors.length ? Math.round(s.survivors.reduce((a, x) => a + x.happiness, 0) / s.survivors.length) : 0;
  const wave = !isDay ? s.wave : null;
  const danger = !!wave || forecast.threat !== "tranquila";
  const tight = small && !!wave && !compact;
  const wallColor = wallPct > 50 ? "#8fd18a" : wallPct > 25 ? "#f2a24a" : "#ef6148";
  const inside = Math.floor(wave?.inside ?? 0);
  const seen = wave ? presentNow(wave, s.phaseT) : 0;
  const next = LEVAS[levaIndex(s.phaseT) + 1];
  const nextIn = next && !wave?.fled && Math.max(1, Math.ceil((next.at - s.phaseT) / speed));
  // hoje é gente ou é zumbi?
  const raid = wave ? wave.kind === "saque" : !!forecast.raid;
  const Foe = raid ? Swords : Skull;
  const foes = (n: number) => (raid ? (n === 1 ? "saqueador" : "saqueadores") : n === 1 ? "zumbi" : "zumbis");
  const giant = raid ? "o caminhão" : "o Colosso";
  return (
    <section
      aria-label="Situação da cidade"
      className="chapa pointer-events-auto w-full p-3 min-[560px]:w-80 largo:w-64 mesa:w-76"
    >
      <div className="-my-1 flex items-center gap-3">
        <p className="font-display whitespace-nowrap text-xl font-extrabold leading-none">Dia {s.day}</p>
        <p className="flex items-center gap-1.5 text-lg font-semibold leading-none tabular-nums">
          {isDay ? (
            <Sun className="h-4 w-4 text-[#ffe066]" aria-hidden />
          ) : (
            <Moon className="h-4 w-4 text-[#b9cdf5]" aria-hidden />
          )}
          {clock(isDay, s.phaseT)}
        </p>
        <div className="-mr-1.5 ml-auto flex">
          <button
            type="button"
            aria-label={paused ? "Continuar o jogo" : "Pausar o jogo"}
            title={paused ? "Continuar (espaço)" : "Pausar (espaço)"}
            onClick={onPause}
            className={`icone-hud rounded-md ${paused ? "bg-[var(--accent)] !text-[var(--on-accent)]" : ""}`}
          >
            {paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
          </button>
          <button
            type="button"
            aria-label={`Velocidade ${speed}×, tocar para mudar`}
            title="Velocidade do jogo"
            onClick={onSpeed}
            className="icone-hud font-display rounded-md text-sm font-bold"
          >
            <span className="flex items-center gap-1">
              <FastForward className="h-4 w-4" />
              {speed}×
            </span>
          </button>
        </div>
      </div>

      {/* linha do dia: claro até o anoitecer, escuro até a manhã */}
      <div
        hidden={tight}
        className="relative mt-2.5 flex h-2 rounded-full"
        role="progressbar"
        aria-label="Andamento do dia"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round((elapsed / TOTAL) * 100)}
      >
        <span className="rounded-l-full bg-[#d9b84a]" style={{ width: `${(DAY_SECS / TOTAL) * 100}%` }} />
        <span className="flex-1 rounded-r-full bg-[#40517f]" />
        <span
          className="absolute -top-1 h-4 w-1.5 -translate-x-1/2 rounded-sm bg-white shadow-[0_0_0_2px_var(--asfalto)]"
          style={{ left: `${(elapsed / TOTAL) * 100}%` }}
        />
      </div>

      {tight && wave && (
        <div className="mt-2 flex items-center gap-2 text-sm">
          <span className="losango ml-1 mr-1 h-5 w-5 shrink-0" data-nivel="alto">
            <Foe className="h-3 w-3" aria-hidden />
          </span>
          <strong className={`whitespace-nowrap ${inside ? "text-[#ff9a85]" : ""}`}>
            {wave.fled ? "Fugiram!" : inside ? `${inside} nas ruas` : `${seen} ${raid ? "no portão" : "na muralha"}`}
          </strong>
          <span className="whitespace-nowrap tabular-nums text-[var(--dim)]" title="Abatidos">
            {wave.killed}/{wave.total}
          </span>
          <BrickWall className="ml-auto h-4 w-4 shrink-0 text-[var(--dim)]" aria-hidden />
          <Bar value={wallPct} color={wallColor} label="Vida da muralha" />
          <strong className={`tabular-nums ${wallPct <= 0 ? "pulse-danger text-[#ff9a85]" : ""}`}>{wallPct}%</strong>
        </div>
      )}
      {!compact && !tight && (
        <>
          <div className="mt-3 flex items-center gap-3">
            <span
              className="losango ml-1 h-7 w-7 shrink-0"
              data-nivel={wave || raid || forecast.threat === "brutal" ? "alto" : "normal"}
              style={danger ? undefined : { background: "#8fd18a" }}
            >
              <Foe className="h-4 w-4" aria-hidden />
            </span>
            <p className="min-w-0 flex-1 text-sm leading-tight">
              {wave && !wave.fled && (wave.alive > 0 || wave.bossHp > 0) ? (
                <>
                  <strong className={`block text-base ${inside ? "text-[#ff9a85]" : ""}`}>
                    {inside
                      ? `${inside} ${foes(inside)} nas ruas`
                      : seen
                        ? `${seen} ${foes(seen)} ${raid ? "no portão" : "na muralha"}`
                        : wave.bossHp > 0
                          ? `Só falta ${giant}`
                          : "Ninguém à vista"}
                  </strong>
                  <span className="text-[var(--dim)]">
                    {wave.killed} de {wave.total} {raid ? "derrubados" : "abatidos"}
                    {wave.bossHp > 0
                      ? `, ${giant.slice(2)} com ${Math.max(1, Math.round((wave.bossHp / Math.max(1, wave.bossMaxHp)) * 100))}% de vida`
                      : ""}
                    , {nextIn ? `mais em ${nextIn}s` : `amanhece em ${left}s`}
                  </span>
                </>
              ) : isDay ? (
                <>
                  <strong className="block text-base">
                    {forecast.raid ? `${VILAS[forecast.raid].name}: ` : ""}
                    {forecast.min} a {forecast.max} {raid ? "armados" : "zumbis"}
                    {forecast.boss ? (raid ? " e um caminhão" : " e um Colosso") : ""} em <span className="tabular-nums">{left}s</span>
                  </strong>
                  <span className="text-[var(--dim)]">
                    Vêm {forecast.approach}.{" "}
                    {s.wallHp <= 0 ? (
                      <span className="text-[#ff9a85]">A muralha está no chão: repare!</span>
                    ) : forecast.breachAt !== null ? (
                      <span className="text-[#ff9a85]">Sem você, a muralha cai às {clock(false, forecast.breachAt)}.</span>
                    ) : forecast.threat === "perigosa" ? (
                      `Sem você, sobra ${forecast.wallEnd}% da muralha.`
                    ) : (
                      "A muralha aguenta."
                    )}
                  </span>
                </>
              ) : (
                <>
                  <strong className="block text-base">{raid ? "Eles fugiram" : "Horda vencida"}</strong>
                  <span className="text-[var(--dim)]">Amanhece em {left}s</span>
                </>
              )}
            </p>
            <button
              type="button"
              hidden={!!wave}
              aria-expanded={open}
              aria-label={open ? "Esconder detalhes" : "Mostrar detalhes"}
              onClick={() => setOpen((v) => !v)}
              className="icone-hud -mr-1 rounded-md"
            >
              <ChevronDown className={`h-5 w-5 transition-transform ${open ? "rotate-180" : ""}`} />
            </button>
          </div>

          <div className="mt-2.5 flex items-center gap-2.5 text-sm">
            <span className="text-[var(--dim)]">Muralha</span>
            <Bar
              value={wallPct}
              color={wallColor}
              label="Vida da muralha"
            />
            <strong className={`tabular-nums ${wallPct <= 0 ? "pulse-danger text-[#ff9a85]" : ""}`}>{wallPct}%</strong>
          </div>

          {open && !wave && (
            <dl className="mt-2.5 border-t border-white/10 pt-1.5 text-sm">
              <Row label={cityTier(s).name} title="Moradores / vagas nas casas">
                {s.survivors.length} de {popCap(s)} moradores
              </Row>
              <Row label="Moral">{moral}%</Row>
              <Row label="Defesa" title="Dano por segundo das torres e guardas">
                {defenseDps(s).toFixed(1).replace(".", ",")} por segundo
              </Row>
              <Row
                label="Ruído"
                title={`Quanto mais barulho, maior a horda.${noise.sources.length ? ` Vem de: ${noise.sources.join(", ")}.` : ""}`}
              >
                {noise.value}, {noise.label}
              </Row>
              <Row label="Clima">
                <span className="inline-flex items-center gap-1.5">
                  <WeatherIcon className="h-4 w-4" aria-hidden />
                  {WEATHER_LABEL[weather]}
                </span>
              </Row>
              <Row label="Temporada" title={`${season.desc} Depois vem: ${SEASONS[season.next].name}.`}>
                <span style={{ color: season.color }}>{season.name}</span>,{" "}
                {season.daysLeft === 0 ? "último dia" : season.daysLeft === 1 ? "mais 1 dia" : `mais ${season.daysLeft} dias`}
              </Row>
            </dl>
          )}
        </>
      )}
    </section>
  );
}
