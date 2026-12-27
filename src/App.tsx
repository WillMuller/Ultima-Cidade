import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Castle, CloudFog, CloudRain, Coins, Cog, FastForward, FlaskConical, Hammer, Heart, Home, LocateFixed,
  Minus, Moon, Pause, Play, Plus, RotateCcw, RotateCw, Shield, ShoppingBag, Skull, Sparkles,
  Sun, Swords, TreePine, Users, Volume1, Volume2, VolumeX, Wheat, Wind, X, Zap, type LucideIcon,
} from "lucide-react";
import { api } from "./api";
import { City3D, type CamControls, type GraphicsQuality } from "./City3D";
import { portraitUrl } from "./character";
import {
  ACHIEVEMENTS, BUILDINGS, BUILDING_ORDER, DAY_SECS, DECREES, DESTINATIONS, DISTRICT_COLOR,
  DISTRICT_OF, EVENTS, FLAW_LABEL, LEGACY, NIGHT_SECS, PROJECT_LABEL, SEASONS,
  RESEARCH, RES_KEYS, RES_LABEL, ROLE_COLOR, ROLE_LABEL, SKILLS, TRAIT_LABEL,
  adjacencyBonus, applyEventChoice, applyOffline, assignSurvivor, buildAt, buildingCost,
  buyCaravanOffer, buyResearch, buySkill, canAfford, cityScore, cityTier,
  buyLegacy, claimAchievement, claimMission, decreeActive, defenseDps, demolishBuilding, districtSummary, efficiency, fmt, foundNewEra,
  heroXpNeed, labLevel, legacyCost, levelMult, missionProgress, newGame, normalizeState, popCap, prestigeGainPreview, seasonOf,
  hordeForecast, noiseLevel, priceOf, productionPerDay, recallExpedition, repairBuilding, repairWall, researchCost, setDecree, slotsFor,
  startExpedition, survivorStory, tickGame, trade, upgradeBuilding, wallMax, weatherOfDay,
  WEATHER_LABEL, workersOf,
  type Building, type BuildingType, type GameState, type ResKey,
} from "./game";

const RES_ICON: Record<ResKey, LucideIcon> = {
  comida: Wheat, madeira: TreePine, metal: Cog, energia: Zap, sucata: Coins,
};
const RES_ICON_COLOR: Record<ResKey, string> = {
  comida: "#7ee081", madeira: "#d99a5b", metal: "#9fb4c8", energia: "#ffd94d", sucata: "#f5b942",
};

type Panel = "cidade" | "construir" | "pessoas" | "comercio" | "heroi" | "predio" | "morador" | null;
const PANEL_BUTTONS: { id: Exclude<Panel, null | "predio" | "morador">; label: string; icon: LucideIcon }[] = [
  { id: "cidade", label: "Cidade", icon: Castle },
  { id: "construir", label: "Construir", icon: Hammer },
  { id: "pessoas", label: "Pessoas", icon: Users },
  { id: "comercio", label: "Comércio", icon: ShoppingBag },
  { id: "heroi", label: "Herói", icon: Swords },
];
const PANEL_TITLES: Record<Exclude<Panel, null>, string> = {
  cidade: "Cidade", construir: "Construir", pessoas: "Moradores",
  comercio: "Comércio", heroi: "Herói e pesquisas", predio: "Prédio", morador: "Morador",
};

const TUTORIAL = [
  "Arraste para girar a câmera, pinçe para dar zoom e toque num prédio ou terreno com + para selecionar.",
  "De dia sua gente produz e comercia. À noite a horda ataca a muralha — torres e guardas defendem. Reforce antes do escurecer!",
  "No Comércio os moradores vendem o excedente e caravanas trazem ofertas e gente nova. Preços mudam todo dia.",
  "Expedições, missões, talentos e pesquisas sem fim: a cidade evolui para sempre, de Acampamento a Última Cidade.",
  "De dia os escoteiros preveem a horda da noite e o clima rende bônus. Prédios vizinhos que se ajudam produzem até +36% — planeje o bairro!",
  "Cada morador tem sua miniatura 3D e sua história no painel de Pessoas. Cuide deles: são a última cidade.",
  "Toque num morador na cidade para abrir a ficha dele: profissão, traço, defeito, fome, cansaço e moral.",
  "Olho no Ruído: oficina e serraria trabalhando atraem horda maior. Chuva abafa; decreto de silêncio também.",
  "No mapa de expedições, cada lugar tem risco e recompensa. Voltar depois de escurecer é perigoso — dá para chamar de volta.",
];

function storageGet(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function storageSet(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* sem persistência, sem problema */ }
}

// Sons sintetizados curtinhos (sem arquivos).
let audioCtx: AudioContext | null = null;
type SoundKind = "wave" | "dawn" | "event" | "coin" | "build" | "error" | "shot";
function playSound(kind: SoundKind) {
  try {
    const AC = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    audioCtx ??= new AC();
    const ctx = audioCtx;
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    const tone = (freq: number, at: number, dur: number, type: OscillatorType, gain = 0.05, slideTo?: number) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime + at);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + at + dur);
      g.gain.setValueAtTime(gain, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + dur);
      osc.connect(g).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + dur);
    };
    if (kind === "wave") { tone(110, 0, 0.7, "sawtooth", 0.06); tone(98, 0.15, 0.8, "sawtooth", 0.06); }
    if (kind === "dawn") { tone(523, 0, 0.25, "sine"); tone(659, 0.12, 0.25, "sine"); tone(784, 0.24, 0.4, "sine"); }
    if (kind === "event") { tone(880, 0, 0.18, "triangle"); tone(1175, 0.14, 0.3, "triangle"); }
    if (kind === "coin") { tone(1320, 0, 0.1, "square", 0.025); tone(1760, 0.07, 0.16, "square", 0.025); }
    if (kind === "build") { tone(180, 0, 0.16, "triangle", 0.08); tone(240, 0.08, 0.2, "triangle", 0.07); }
    if (kind === "error") { tone(220, 0, 0.2, "square", 0.03); }
    if (kind === "shot") { tone(720, 0, 0.09, "square", 0.012, 130); }
  } catch {
    // sem áudio, sem problema
  }
}

const plate = "rounded-lg border border-white/12 bg-black/50 shadow-[0_4px_24px_rgba(0,0,0,0.45)] backdrop-blur-md";
const sectionCls = "rounded-lg border border-white/10 bg-white/[0.06] p-3.5";
const innerCls = "rounded-md border border-white/8 bg-black/35 p-3";
const amberBtn = "font-display rounded-md bg-[var(--accent)] px-3 py-2.5 font-bold text-[var(--on-accent)] shadow-[0_2px_0_rgba(0,0,0,0.55)] active:translate-y-px disabled:opacity-40 disabled:shadow-none";
const ghostBtn = "font-display rounded-md border border-white/15 bg-white/10 px-3 py-2.5 font-bold text-white active:bg-white/20 disabled:opacity-40";

export function App() {
  const saveQuery = useQuery({
    queryKey: ["save"],
    queryFn: () => api.getSave({}),
    retry: 1,
    retryDelay: 800,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const stateRef = useRef<GameState | null>(null);
  const controlsRef = useRef<CamControls | null>(null);
  const [, setFrame] = useState(0);
  const [ready, setReady] = useState(false);
  const [showForceStart, setShowForceStart] = useState(false);
  const [welcome, setWelcome] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [selectedPlot, setSelectedPlot] = useState<number | null>(null);
  const [selectedSurvivorId, setSelectedSurvivorId] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [soundOn, setSoundOn] = useState(() => storageGet("uc-sound") !== "off");
  const [graphics, setGraphics] = useState<GraphicsQuality>(() => {
    const v = storageGet("uc-graphics");
    return v === "alto" || v === "economico" ? v : "auto";
  });
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const [savedAt, setSavedAt] = useState<string>("");
  const dirtyRef = useRef(false);
  const forcedStartRef = useRef(false);
  const lateSaveMergedRef = useRef(false);
  const savePendingRef = useRef(true);
  savePendingRef.current = saveQuery.isPending;
  const toastId = useRef(0);

  const pushToast = useCallback((text: string) => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev.slice(-2), { id, text }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4200);
  }, []);

  const sound = useCallback((kind: SoundKind) => {
    if (soundOn) playSound(kind);
  }, [soundOn]);

  const parseSave = useCallback((raw: string | null | undefined): GameState | null => {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as GameState;
      if (parsed && parsed.version === 1 && Array.isArray(parsed.buildings)) {
        return normalizeState(parsed);
      }
    } catch { /* save ilegível: começa uma cidade nova */ }
    return null;
  }, []);

  const startWith = useCallback((s: GameState, isNew: boolean) => {
    stateRef.current = s;
    if (isNew) {
      setWelcome("O mundo acabou lá fora. Aqui dentro, vocês são a última cidade. Cuide das pessoas, reforce a muralha, comercie, explore as ruínas — e evolua para sempre.");
      dirtyRef.current = true;
    } else {
      try {
        const offline = applyOffline(s);
        if (offline) { setWelcome(offline); dirtyRef.current = true; }
        else setWelcome("Sua cidade continua de pé, líder. A noite vem aí — confira a muralha e as torres.");
      } catch { /* progresso offline é bônus; nunca impede de abrir */ }
    }
    setReady(true);
    setFrame((f) => f + 1);
  }, []);

  useEffect(() => {
    if (ready || saveQuery.isPending) return;
    const saved = parseSave(saveQuery.data?.state);
    if (saved) startWith(saved, false);
    else startWith(newGame(), true);
  }, [ready, saveQuery.isPending, saveQuery.data, parseSave, startWith]);

  useEffect(() => {
    if (ready) return;
    const t = setTimeout(() => setShowForceStart(true), 2500);
    return () => clearTimeout(t);
  }, [ready]);

  const forceStart = useCallback(() => {
    if (stateRef.current) return;
    forcedStartRef.current = true;
    startWith(newGame(), true);
  }, [startWith]);

  useEffect(() => {
    if (!forcedStartRef.current || lateSaveMergedRef.current) return;
    if (saveQuery.isPending || !saveQuery.data?.state) return;
    const saved = parseSave(saveQuery.data.state);
    if (!saved) return;
    lateSaveMergedRef.current = true;
    stateRef.current = saved;
    let offline: string | null = null;
    try { offline = applyOffline(saved); } catch { offline = null; }
    setWelcome(offline ?? "Sua cidade salva foi carregada. Bem-vindo de volta, líder.");
    dirtyRef.current = true;
    setFrame((f) => f + 1);
  }, [saveQuery.isPending, saveQuery.data, parseSave]);

  const putSave = useMutation({
    mutationFn: (state: string) => api.putSave({ state }),
    onSuccess: () => setSavedAt(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })),
    onError: () => {},
  });
  const saveNow = useCallback(() => {
    const s = stateRef.current;
    if (!s) return;
    if (forcedStartRef.current && savePendingRef.current) return;
    s.lastSeenAt = Date.now();
    putSave.mutate(JSON.stringify(s));
    dirtyRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready) return;
    const iv = setInterval(() => {
      const s = stateRef.current;
      if (!s || paused) return;
      const fx = tickGame(s, 0.2 * speed);
      for (const text of fx.toasts) pushToast(text);
      if (fx.sound) sound(fx.sound);
      dirtyRef.current = true;
      setFrame((f) => f + 1);
    }, 200);
    return () => clearInterval(iv);
  }, [ready, paused, speed, pushToast, sound]);

  useEffect(() => {
    if (!ready) return;
    const iv = setInterval(() => { if (dirtyRef.current) saveNow(); }, 8000);
    const onVis = () => { if (document.visibilityState === "hidden") saveNow(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(iv); document.removeEventListener("visibilitychange", onVis); };
  }, [ready, saveNow]);

  // teclado (desktop): setas giram, +/- zoom, espaço pausa
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") controlsRef.current?.rotate(0.35);
      else if (e.key === "ArrowRight") controlsRef.current?.rotate(-0.35);
      else if (e.key === "+" || e.key === "=") controlsRef.current?.zoom(0.85);
      else if (e.key === "-") controlsRef.current?.zoom(1.18);
      else if (e.key === " ") { e.preventDefault(); setPaused((p) => !p); }
      else if (e.key === "Escape") setPanel(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const act = useCallback((fn: (s: GameState) => string | null, okSound: SoundKind = "build") => {
    const s = stateRef.current;
    if (!s) return;
    const err = fn(s);
    if (err) { pushToast(err); sound("error"); }
    else { sound(okSound); dirtyRef.current = true; }
    setFrame((f) => f + 1);
  }, [pushToast, sound]);

  const selectSurvivor = useCallback((id: number, x: number, z: number) => {
    setSelectedSurvivorId(id);
    setSelectedPlot(null);
    setPanel("morador");
    controlsRef.current?.focusPoint(x, z);
    sound("coin");
  }, [sound]);

  const selectPlot = useCallback((plot: number | null) => {
    setSelectedPlot(plot);
    const s = stateRef.current;
    if (plot === null || !s) {
      setPanel((p) => (p === "predio" || p === "construir" ? null : p));
      return;
    }
    const building = s.buildings.find((b) => b.plot === plot);
    setPanel(building ? "predio" : "construir");
    controlsRef.current?.focusPlot(plot);
    sound("coin");
  }, [sound]);

  if (!ready || !stateRef.current) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#0a1122] px-6 text-center text-white">
        <Moon className="h-10 w-10 text-[var(--accent)]" />
        <p className="font-display text-2xl font-black tracking-wide">ÚLTIMA CIDADE</p>
        <p className="text-sm text-white/60">Acendendo os lampiões...</p>
        {showForceStart && (
          <>
            <p className="max-w-xs text-sm text-white/60">
              Está demorando para carregar sua cidade. Você pode entrar agora —
              se existir uma cidade salva, ela é carregada assim que responder.
            </p>
            <button type="button" onClick={forceStart} className={`${amberBtn} mt-1 w-full max-w-xs py-3 text-base`}>
              Entrar na cidade agora
            </button>
          </>
        )}
      </div>
    );
  }

  const s = stateRef.current;
  const tier = cityTier(s);
  const prod = productionPerDay(s);
  const wallPct = Math.round((s.wallHp / wallMax(s)) * 100);
  const phaseTotal = s.phase === "dia" ? DAY_SECS : NIGHT_SECS;
  const phasePct = Math.min(100, (s.phaseT / phaseTotal) * 100);
  const avgMoral = s.survivors.length
    ? Math.round(s.survivors.reduce((a, x) => a + x.happiness, 0) / s.survivors.length)
    : 0;
  const selectedBuilding = selectedPlot !== null ? s.buildings.find((b) => b.plot === selectedPlot) : undefined;
  const pendingEvent = s.pendingEvent ? EVENTS.find((e) => e.id === s.pendingEvent) : undefined;
  const selectedSurvivor = selectedSurvivorId !== null ? s.survivors.find((x) => x.id === selectedSurvivorId) : undefined;
  const panelTitle = panel === "predio" && selectedBuilding
    ? `${BUILDINGS[selectedBuilding.type].name} · Nv ${selectedBuilding.level}`
    : panel === "morador" && selectedSurvivor
      ? `${selectedSurvivor.name} · ${ROLE_LABEL[selectedSurvivor.role]}`
      : panel ? PANEL_TITLES[panel] : "";

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#0a1122] text-white">
      {/* Mundo 3D em tela cheia */}
      <div className="absolute inset-0">
        <City3D
          stateRef={stateRef}
          selectedPlot={selectedPlot}
          onSelectPlot={selectPlot}
          onSelectSurvivor={selectSurvivor}
          controlsRef={controlsRef}
          onShoot={() => sound("shot")}
          quality={graphics}
        />
      </div>
      {/* vinheta cinematográfica */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_58%,rgba(0,0,0,0.42)_100%)]" />

      {/* HUD superior: recursos + controles */}
      <header className="pt-safe pointer-events-none absolute inset-x-0 top-0 px-2 pt-2">
        <div className="mx-auto flex max-w-4xl items-stretch gap-1.5">
          <div className={`${plate} pointer-events-auto grid min-w-0 flex-1 grid-cols-5`}>
            {RES_KEYS.map((k) => {
              const Icon = RES_ICON[k];
              const net = prod[k] - (k === "comida" ? s.survivors.length * 2.2 : 0);
              return (
                <div key={k} className="min-w-0 px-0.5 py-1.5 text-center" title={`${RES_LABEL[k]}: ${fmt(prod[k])}/dia de produção`}>
                  <div className="flex items-center justify-center gap-0.5 sm:gap-1">
                    <Icon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" style={{ color: RES_ICON_COLOR[k] }} />
                    <span className="font-display whitespace-nowrap text-[13px] font-black tabular-nums sm:text-sm">{fmt(s.resources[k])}</span>
                  </div>
                  <div className={`whitespace-nowrap text-[9px] font-semibold leading-tight tabular-nums sm:text-[10px] ${net >= 0 ? "text-[#7ee081]" : "text-[#ff5d5d]"}`}>
                    {net >= 0 ? "+" : ""}{fmt(net)}/dia
                  </div>
                </div>
              );
            })}
          </div>
          <div className={`${plate} pointer-events-auto flex items-center gap-1 px-1.5`}>
            <button type="button" aria-label={paused ? "Continuar o jogo" : "Pausar o jogo"} onClick={() => setPaused((p) => !p)} className="rounded-md bg-white/10 p-1.5 active:bg-white/20 sm:p-2">
              {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            </button>
            <button
              type="button"
              aria-label={`Velocidade do jogo: ${speed}×. Toque para mudar`}
              onClick={() => setSpeed((v) => (v === 1 ? 2 : v === 2 ? 4 : 1))}
              className="font-display flex items-center gap-0.5 rounded-md bg-white/10 px-1.5 py-1.5 text-xs font-black active:bg-white/20 sm:px-2 sm:py-2"
            >
              <FastForward className="h-3.5 w-3.5" />{speed}×
            </button>
            <button
              type="button"
              aria-label={soundOn ? "Desligar sons" : "Ligar sons"}
              onClick={() => setSoundOn((v) => { storageSet("uc-sound", v ? "off" : "on"); return !v; })}
              className="rounded-md bg-white/10 p-1.5 active:bg-white/20 sm:p-2"
            >
              {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* dia/noite + status */}
        <div className="mx-auto mt-1.5 flex max-w-4xl items-center gap-1.5">
          <div className={`${plate} pointer-events-auto flex items-center gap-2 px-2.5 py-1.5`}>
            {s.phase === "dia"
              ? <Sun className="h-4 w-4 shrink-0 text-[#ffd94d]" />
              : <Moon className="h-4 w-4 shrink-0 text-[#9fb4ff]" />}
            <span className="font-display shrink-0 text-sm font-black">
              Dia {s.day} · {s.phase === "dia" ? "Dia" : "Noite"}
            </span>
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-black/60 sm:w-28" role="progressbar" aria-label="Progresso da fase do dia" aria-valuenow={Math.round(phasePct)} aria-valuemin={0} aria-valuemax={100}>
              <div className={`h-full rounded-full transition-[width] duration-200 ${s.phase === "dia" ? "bg-[#ffd94d]" : "bg-[#6a7fd6]"}`} style={{ width: `${phasePct}%` }} />
            </div>
          </div>
          <div className={`${plate} pointer-events-auto hidden items-center gap-2.5 px-2.5 py-1.5 text-xs font-semibold min-[420px]:flex`}>
            <span className="font-display font-black text-[var(--accent)]">{tier.name}</span>
            <span className="flex items-center gap-1" title="Moradores / vagas nas casas">
              <Users className="h-3.5 w-3.5 text-[#6ab8ff]" />{s.survivors.length}/{popCap(s)}
            </span>
            <span className="flex items-center gap-1" title="Dano por segundo das defesas">
              <Shield className="h-3.5 w-3.5 text-[#7ee081]" />{defenseDps(s).toFixed(1)}
            </span>
            <span className="hidden items-center gap-1 sm:flex" title="Moral médio dos moradores">
              <Heart className="h-3.5 w-3.5 text-[#ff8fa3]" />{avgMoral}%
            </span>
          </div>
          <div className={`${plate} pointer-events-auto ml-auto flex items-center gap-2 px-2.5 py-1.5`}>
            <span className="text-[11px] font-bold uppercase tracking-wide text-white/70">Muralha</span>
            <div className="h-2 w-14 overflow-hidden rounded-full bg-black/60 sm:w-24" role="progressbar" aria-label="Vida da muralha" aria-valuenow={wallPct} aria-valuemin={0} aria-valuemax={100}>
              <div className={`h-full rounded-full ${wallPct > 50 ? "bg-[#7ee081]" : wallPct > 0 ? "bg-[#ffb35a]" : "bg-[#ff5d5d]"}`} style={{ width: `${wallPct}%` }} />
            </div>
            <span className={`font-display text-sm font-black tabular-nums ${wallPct <= 0 ? "pulse-danger text-[#ff8a8a]" : ""}`}>{wallPct}%</span>
          </div>
        </div>

        {/* clima do dia + previsão da horda */}
        <div className="mx-auto mt-1.5 flex max-w-4xl flex-wrap items-center gap-1.5">
          <div className={`${plate} pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold`}>
            {weatherOfDay(s.day) === "chuva" ? <CloudRain className="h-4 w-4 text-[#8fc3dd]" />
              : weatherOfDay(s.day) === "neblina" ? <CloudFog className="h-4 w-4 text-white/70" />
              : weatherOfDay(s.day) === "poeira" ? <Wind className="h-4 w-4 text-[#d8b98a]" />
              : <Sun className="h-4 w-4 text-[#ffd94d]" />}
            <span>{WEATHER_LABEL[weatherOfDay(s.day)]}</span>
          </div>
          {(() => {
            const season = seasonOf(s.day);
            return (
              <div
                className={`${plate} pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold`}
                title={`${season.desc} Depois vem: ${SEASONS[season.next].name}.`}
              >
                <Sparkles className="h-4 w-4" style={{ color: season.color }} />
                <span>
                  <strong style={{ color: season.color }}>{season.name}</strong>
                  <span className="text-white/60"> · {season.daysLeft === 0 ? "último dia" : `faltam ${season.daysLeft}d`} · Era {s.era}</span>
                </span>
              </div>
            );
          })()}
          {(() => {
            const noise = noiseLevel(s);
            const color = noise.value < 25 ? "text-[#7ee081]" : noise.value < 50 ? "text-[#ffd98a]" : noise.value < 75 ? "text-[#ffb35a]" : "text-[#ff8a8a]";
            return (
              <div
                className={`${plate} pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold`}
                title={`Barulho da cidade${noise.sources.length ? ` (principalmente ${noise.sources.join(", ")})` : ""}. Quanto maior, maior a horda da noite. Chuva abafa.`}
              >
                {noise.value < 25 ? <VolumeX className={`h-4 w-4 ${color}`} /> : noise.value < 60 ? <Volume1 className={`h-4 w-4 ${color}`} /> : <Volume2 className={`h-4 w-4 ${color}`} />}
                <span>Ruído <strong className={color}>{noise.value} · {noise.label}</strong></span>
                <span className="h-1.5 w-12 overflow-hidden rounded-full bg-black/60" role="progressbar" aria-label="Ruído da cidade" aria-valuenow={noise.value} aria-valuemin={0} aria-valuemax={100}>
                  <span className="block h-full rounded-full bg-current" style={{ width: `${noise.value}%` }} />
                </span>
              </div>
            );
          })()}
          {s.phase === "dia" && (() => {
            const f = hordeForecast(s);
            const color = f.threat === "tranquila" ? "text-[#7ee081]" : f.threat === "perigosa" ? "text-[#ffb35a]" : "text-[#ff8a8a]";
            return (
              <div className={`${plate} pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold`} title="Estimativa dos escoteiros para a horda desta noite, comparada às suas defesas">
                <Skull className={`h-4 w-4 ${color}`} />
                <span>
                  Horda de hoje: <strong className={color}>{f.min}–{f.max} zumbis{f.boss ? " + COLOSSO" : ""}</strong>
                  <span className="text-white/60"> · {f.threat} · vem {f.approach}</span>
                </span>
              </div>
            );
          })()}
        </div>

        {/* banner da horda */}
        {s.phase === "noite" && s.wave && (
          <div className="pointer-events-none mt-2 flex justify-center">
            <div className="flex items-center gap-2 rounded-md border border-red-400/40 bg-red-950/70 px-3 py-1.5 backdrop-blur-md">
              <Skull className="h-4 w-4 text-[#ff8a8a]" />
              <span className="font-display text-sm font-black tracking-wide text-[#ffb3b3]">
                HORDA: {s.wave.alive} ZUMBIS
                {s.wave.bossHp > 0 && (
                  <span className="text-[#e2a8ff]"> + COLOSSO {Math.round((s.wave.bossHp / Math.max(1, s.wave.bossMaxHp)) * 100)}%</span>
                )}
              </span>
              <span className="text-xs font-semibold text-white/70">{s.wave.killed} abatidos</span>
            </div>
          </div>
        )}
        {paused && (
          <div className="pointer-events-none mt-2 flex justify-center">
            <span className="font-display rounded-md bg-black/70 px-3 py-1 text-sm font-black tracking-widest">PAUSADO</span>
          </div>
        )}
      </header>

      {/* controles de câmera */}
      <div className="absolute right-2 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-1.5">
        {[
          { label: "Aproximar câmera", icon: Plus, fn: () => controlsRef.current?.zoom(0.8) },
          { label: "Afastar câmera", icon: Minus, fn: () => controlsRef.current?.zoom(1.25) },
          { label: "Girar câmera para a esquerda", icon: RotateCcw, fn: () => controlsRef.current?.rotate(0.55) },
          { label: "Girar câmera para a direita", icon: RotateCw, fn: () => controlsRef.current?.rotate(-0.55) },
          { label: "Centralizar câmera", icon: LocateFixed, fn: () => controlsRef.current?.reset() },
        ].map(({ label, icon: Icon, fn }) => (
          <button
            key={label}
            type="button"
            aria-label={label}
            onClick={fn}
            className="flex h-10 w-10 items-center justify-center rounded-md border border-white/15 bg-black/50 text-white backdrop-blur-md active:bg-[var(--accent)] active:text-[var(--on-accent)]"
          >
            <Icon className="h-5 w-5" />
          </button>
        ))}
      <button
        type="button"
        aria-label={`Qualidade gráfica: ${graphics === "auto" ? "automática" : graphics}. Toque para mudar`}
        title={`Gráficos: ${graphics}`}
        onClick={() => setGraphics((v) => {
          const next: GraphicsQuality = v === "auto" ? "alto" : v === "alto" ? "economico" : "auto";
          storageSet("uc-graphics", next);
          pushToast(next === "alto" ? "Gráficos no máximo: sombras e brilho total."
            : next === "economico" ? "Gráficos econômicos: mais bateria e fluidez."
            : "Gráficos automáticos: ajusta sozinho pelo aparelho.");
          return next;
        })}
        className={`flex h-10 w-10 items-center justify-center rounded-md border backdrop-blur-md ${graphics === "alto" ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]" : "border-white/15 bg-black/50 text-white active:bg-[var(--accent)] active:text-[var(--on-accent)]"}`}
      >
        <Sparkles className="h-4 w-4" />
      </button>
      </div>

      {/* toasts */}
      <div className="pointer-events-none absolute inset-x-0 top-32 z-40 flex flex-col items-center gap-1.5 px-4">
        {toasts.map((t) => (
          <div key={t.id} className="toast-in max-w-md rounded-md border border-[var(--accent)]/40 bg-black/80 px-3.5 py-2 text-center text-sm font-semibold shadow-lg backdrop-blur-md">
            {t.text}
          </div>
        ))}
      </div>

      {/* tutorial */}
      {!panel && !welcome && s.tutorial < TUTORIAL.length && (
        <div className="absolute inset-x-2 bottom-24 z-20 mx-auto max-w-xl">
          <div className={`${plate} pop-in border-[var(--accent)]/50 p-3`}>
            <p className="text-sm leading-snug">{TUTORIAL[s.tutorial]}</p>
            <div className="mt-2 flex gap-2">
              <button type="button" className={`${amberBtn} px-4 py-1.5 text-sm`} onClick={() => act((st) => { st.tutorial++; return null; }, "coin")}>
                {s.tutorial === TUTORIAL.length - 1 ? "Bora jogar!" : "Entendi"}
              </button>
              <button type="button" className={`${ghostBtn} px-3 py-1.5 text-sm`} onClick={() => act((st) => { st.tutorial = 99; return null; }, "coin")}>
                Pular
              </button>
              <span className="ml-auto self-center text-xs font-bold text-white/50">{s.tutorial + 1}/{TUTORIAL.length}</span>
            </div>
          </div>
        </div>
      )}

      {/* painel do jogo (sobre a cidade) */}
      {panel && (
        <section
          aria-label={panelTitle}
          className="pop-in absolute inset-x-0 bottom-[4.7rem] z-30 mx-auto flex max-h-[60dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-b-0 border-white/15 bg-[#0c1320]/94 shadow-[0_-12px_44px_rgba(0,0,0,0.65)] backdrop-blur-xl sm:inset-x-3 sm:bottom-24 sm:rounded-2xl sm:border-b"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-2.5">
            <h2 className="font-display text-base font-black uppercase tracking-wider text-[var(--accent)]">{panelTitle}</h2>
            <button
              type="button"
              aria-label="Fechar painel"
              onClick={() => { setPanel(null); setSelectedPlot(null); setSelectedSurvivorId(null); }}
              className="flex h-9 w-9 items-center justify-center rounded-md bg-white/10 active:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto px-3 py-3">
            {panel === "predio" && selectedBuilding && (
              <BuildingPanel s={s} building={selectedBuilding} act={act} onDemolished={() => { setPanel(null); setSelectedPlot(null); }} />
            )}
            {panel === "predio" && !selectedBuilding && (
              <p className="text-sm text-white/70">Toque num prédio da cidade para ver detalhes, melhorar e reparar.</p>
            )}
            {panel === "cidade" && (
              <CityPanel s={s} act={act} onSelectPlot={selectPlot} />
            )}
            {panel === "construir" && (
              <BuildPanel
                s={s}
                selectedPlot={selectedPlot}
                act={act}
                onBuilt={(plot) => { setSelectedPlot(plot); setPanel("predio"); }}
              />
            )}
            {panel === "morador" && selectedSurvivor && (
              <SurvivorPanel s={s} survivorId={selectedSurvivor.id} act={act} />
            )}
            {panel === "morador" && !selectedSurvivor && (
              <p className="text-sm text-white/70">Toque num morador andando na cidade para abrir a ficha dele.</p>
            )}
            {panel === "pessoas" && (
              <PeoplePanel s={s} act={act} onOpenSurvivor={(id) => { setSelectedSurvivorId(id); setPanel("morador"); }} />
            )}
            {panel === "comercio" && <TradePanel s={s} act={act} />}
            {panel === "heroi" && (
              <HeroPanel
                s={s}
                act={act}
                savedAt={savedAt}
                onReset={async () => {
                  await api.resetSave({});
                  stateRef.current = newGame();
                  setSelectedPlot(null);
                  setPanel(null);
                  dirtyRef.current = true;
                  saveNow();
                  setFrame((f) => f + 1);
                  pushToast("Nova cidade fundada. Boa sorte, líder.");
                }}
              />
            )}
          </div>
        </section>
      )}

      {/* barra de ações do jogo */}
      <nav className="pb-safe absolute inset-x-0 bottom-0 z-30 px-2 pb-2" aria-label="Ações do jogo">
        <div className="mx-auto flex max-w-2xl gap-1.5">
          {PANEL_BUTTONS.map(({ id, label, icon: Icon }) => {
            const badge =
              id === "comercio" && s.caravan ? "!" :
              id === "heroi" && s.hero.points > 0 ? String(s.hero.points) :
              id === "pessoas" && s.survivors.some((x) => !x.buildingId && !x.away) ? "•" :
              id === "cidade" && s.missions.some((m) => !m.claimed && missionProgress(s, m) >= m.target) ? "!" : null;
            const active = panel === id || (id === "construir" && panel === "predio");
            return (
              <button
                key={id}
                type="button"
                aria-label={label}
                aria-pressed={active}
                onClick={() => setPanel((p) => (p === id ? null : id))}
                className={`relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg border font-display text-[10px] font-black uppercase tracking-wide sm:text-[11px] backdrop-blur-md transition-colors ${
                  active
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)] shadow-[0_4px_20px_rgba(245,185,66,0.35)]"
                    : "border-white/15 bg-black/55 text-white/85 active:bg-black/75"
                }`}
              >
                <Icon className="h-5 w-5" />
                {label}
                {badge && (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border border-black/40 bg-[#ff5d5d] px-1 text-[10px] font-black text-white">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* tela de título */}
      {welcome && (
        <div className="absolute inset-0 z-50 flex flex-col justify-end bg-gradient-to-t from-black/88 via-black/25 to-transparent px-5 pb-safe">
          <div className="mx-auto w-full max-w-xl pb-24 pt-16 text-center">
            <p className="font-display text-xs font-black uppercase tracking-[0.35em] text-[#7ee081]">Estratégia · RPG · Sobrevivência</p>
            <h1 className="font-display mt-2 text-5xl font-black uppercase leading-none tracking-tight text-white drop-shadow-[0_4px_18px_rgba(0,0,0,0.8)] sm:text-6xl">
              Última<br /><span className="text-[var(--accent)]">Cidade</span>
            </h1>
            <p className="mx-auto mt-4 max-w-md text-sm leading-relaxed text-white/85">{welcome}</p>
            <button
              type="button"
              onClick={() => { setWelcome(null); sound("dawn"); }}
              className="font-display mt-6 w-full max-w-sm rounded-lg bg-[var(--accent)] py-4 text-xl font-black uppercase tracking-widest text-[var(--on-accent)] shadow-[0_6px_0_rgba(0,0,0,0.6),0_14px_34px_rgba(245,185,66,0.35)] active:translate-y-1 active:shadow-none"
            >
              Jogar
            </button>
            <p className="mt-4 text-xs font-semibold text-white/60">
              Arraste para girar · Pinça para zoom · Toque num prédio
            </p>
          </div>
        </div>
      )}

      {/* evento de escolha */}
      {pendingEvent && !welcome && (
        <div className="absolute inset-0 z-50 flex items-end justify-center bg-black/55 p-3 backdrop-blur-[2px] sm:items-center" role="dialog" aria-modal="true" aria-label={pendingEvent.title}>
          <div className="pop-in w-full max-w-md rounded-2xl border border-[var(--accent)]/40 bg-[#0c1320]/96 p-5 pb-safe shadow-2xl">
            <h2 className="font-display text-xl font-black uppercase tracking-wide text-[var(--accent)]">{pendingEvent.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-white/90">{pendingEvent.text}</p>
            <div className="mt-4 flex flex-col gap-2">
              {pendingEvent.choices.map((choice, i) => (
                <button
                  key={choice.label}
                  type="button"
                  className="font-display rounded-lg border border-white/15 bg-white/10 px-3 py-3 text-left font-bold text-white active:bg-[var(--accent)] active:text-[var(--on-accent)]"
                  onClick={() => {
                    const st = stateRef.current;
                    if (!st) return;
                    const result = applyEventChoice(st, i);
                    if (result) pushToast(result);
                    sound("coin");
                    dirtyRef.current = true;
                    setFrame((f) => f + 1);
                  }}
                >
                  {choice.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CostLine({ s, cost }: { s: GameState; cost: Partial<Record<ResKey, number>> }) {
  const parts = RES_KEYS.filter((k) => (cost[k] ?? 0) > 0);
  if (!parts.length) return <span className="text-xs opacity-70">Grátis</span>;
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
      {parts.map((k) => {
        const Icon = RES_ICON[k];
        const enough = s.resources[k] >= (cost[k] ?? 0);
        return (
          <span key={k} className={`flex items-center gap-0.5 font-bold tabular-nums ${enough ? "" : "text-[#ff5d5d]"}`}>
            <Icon className="h-3.5 w-3.5" style={{ color: RES_ICON_COLOR[k] }} />
            {fmt(cost[k] ?? 0)}
          </span>
        );
      })}
    </span>
  );
}

function Bar({ value, color, label }: { value: number; color: string; label: string }) {
  return (
    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/60" role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
    </div>
  );
}

type Act = (fn: (s: GameState) => string | null, okSound?: SoundKind) => void;

// ---------- painel do prédio selecionado ----------
function BuildingPanel({ s, building, act, onDemolished }: {
  s: GameState;
  building: Building;
  act: Act;
  onDemolished: () => void;
}) {
  const [confirmDemolish, setConfirmDemolish] = useState(false);
  const def = BUILDINGS[building.type];
  const upgradeCost = buildingCost(s, building.type, building.level + 1);
  return (
    <div>
      <p className="text-sm text-white/70">{def.desc}</p>
      <p className="mt-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide" style={{ color: DISTRICT_COLOR[DISTRICT_OF[building.type]] }}>
        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: DISTRICT_COLOR[DISTRICT_OF[building.type]] }} />
        Distrito de {DISTRICT_OF[building.type]} · aparência evolui a cada nível
      </p>
      <div className="mt-3 flex items-center gap-2 text-xs">
        <span className="w-20 shrink-0 font-semibold text-white/60">Integridade</span>
        <Bar value={building.hp} color={building.hp > 55 ? "#7ee081" : "#ff5d5d"} label="Integridade do prédio" />
        <span className="font-bold tabular-nums">{Math.round(building.hp)}%</span>
      </div>
      {def.role && (
        <div className="mt-1.5 flex items-center gap-2 text-xs">
          <span className="w-20 shrink-0 font-semibold text-white/60">Eficiência</span>
          <Bar value={efficiency(s, building) * 55} color="#f5b942" label="Eficiência do prédio" />
          <span className="font-bold tabular-nums">{Math.round(efficiency(s, building) * 100)}%</span>
        </div>
      )}
      {(() => {
        const adj = adjacencyBonus(s, building);
        return adj.partners.length > 0 ? (
          <p className="mt-2 text-sm text-[#7ee081]">
            Bônus de vizinhança <strong>+{Math.round((adj.mult - 1) * 100)}%</strong> por estar perto de {adj.partners.join(", ")}.
          </p>
        ) : (
          <p className="mt-2 text-xs text-white/45">Dica: prédios que se ajudam lado a lado ganham até +36% de bônus de vizinhança.</p>
        );
      })()}
      {Object.keys(def.output).length > 0 && (
        <p className="mt-2 text-sm">
          Produz{" "}
          {RES_KEYS.filter((k) => def.output[k]).map((k) => (
            <strong key={k} style={{ color: RES_ICON_COLOR[k] }}>
              {fmt((def.output[k] ?? 0) * levelMult(building.level) * efficiency(s, building))} de {RES_LABEL[k].toLowerCase()}/dia
            </strong>
          ))}
        </p>
      )}
      {building.type === "casa" && <p className="mt-2 text-sm">Abriga <strong>{Math.round(3 * levelMult(building.level))} moradores</strong>.</p>}
      {building.type === "muralha" && <p className="mt-2 text-sm">Reforça a muralha da cidade e deixa o perímetro mais alto.</p>}
      {building.type === "torre" && <p className="mt-2 text-sm">Atira na horda à noite com holofote. Ponha guardas aqui!</p>}

      {def.role && (
        <div className="mt-3">
          <p className="text-xs font-bold uppercase tracking-wide text-white/55">
            Trabalhadores ({workersOf(s, building.id).length}/{slotsFor(building)} · ideal: {ROLE_LABEL[def.role]})
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {workersOf(s, building.id).map((sv) => (
              <span key={sv.id} className="flex items-center gap-1 rounded-full bg-white/10 py-1 pl-2.5 pr-1 text-xs font-semibold">
                <span className="h-2 w-2 rounded-full" style={{ background: ROLE_COLOR[sv.role] }} />
                {sv.name} · {ROLE_LABEL[sv.role]} nv.{sv.level}
                <button
                  type="button"
                  aria-label={`Tirar ${sv.name} deste prédio`}
                  className="rounded-full bg-black/50 px-1.5 py-0.5"
                  onClick={() => act((st) => assignSurvivor(st, sv.id, null), "coin")}
                >✕</button>
              </span>
            ))}
            {workersOf(s, building.id).length < slotsFor(building) && (
              <span className="rounded-full border border-dashed border-white/25 px-2.5 py-1 text-xs text-white/60">
                Vaga livre — atribua em Pessoas
              </span>
            )}
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className={`${amberBtn} min-w-44 flex-1`}
          disabled={!canAfford(s, upgradeCost)}
          onClick={() => act((st) => upgradeBuilding(st, building.id))}
        >
          Melhorar p/ Nv {building.level + 1}
          <span className="mt-0.5 flex justify-center"><CostLine s={s} cost={upgradeCost} /></span>
        </button>
        {building.hp < 100 && (
          <button type="button" className={ghostBtn} onClick={() => act((st) => repairBuilding(st, building.id))}>
            Reparar
          </button>
        )}
        {confirmDemolish ? (
          <button
            type="button"
            className="font-display rounded-md bg-[#5a1f1f] px-3 py-2.5 font-bold text-[#ff8a8a]"
            onClick={() => { act((st) => demolishBuilding(st, building.id), "error"); setConfirmDemolish(false); onDemolished(); }}
          >
            Confirmar demolição
          </button>
        ) : (
          <button type="button" className={`${ghostBtn} text-white/60`} onClick={() => setConfirmDemolish(true)}>
            Demolir
          </button>
        )}
      </div>
    </div>
  );
}

// ---------- painel Cidade ----------
function CityPanel({ s, act, onSelectPlot }: { s: GameState; act: Act; onSelectPlot: (plot: number) => void }) {
  const tier = cityTier(s);
  const score = cityScore(s);
  const wallPct = Math.round((s.wallHp / wallMax(s)) * 100);
  return (
    <div className="flex flex-col gap-3">
      <section className={sectionCls} aria-label="Nível da cidade">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-display text-lg font-black">{tier.name}</h3>
          <span className="text-xs text-white/60">
            {tier.nextScore ? `Próximo nível aos ${tier.nextScore} pontos (você tem ${score})` : `${score} pontos`}
          </span>
        </div>
        <div className="mt-2">
          <Bar value={tier.nextScore ? (score / tier.nextScore) * 100 : 100} color="#f5b942" label="Progresso para o próximo nível de cidade" />
        </div>
        <p className="mt-2 text-sm text-white/65">
          {s.survivors.length}/{popCap(s)} moradores · defesa {defenseDps(s).toFixed(1)}/s · {tier.plots} terrenos.
          Cresça a população e melhore prédios para abrir novos terrenos.
        </p>
        <div className="mt-3 flex items-center gap-2">
          <span className="shrink-0 text-xs font-bold uppercase tracking-wide text-white/60">Muralha</span>
          <Bar value={wallPct} color={wallPct > 50 ? "#7ee081" : "#ff5d5d"} label="Vida da muralha" />
          <span className="text-sm font-bold tabular-nums">{fmt(s.wallHp)}/{fmt(wallMax(s))}</span>
          <button
            type="button"
            className={`${ghostBtn} shrink-0 px-3 py-2 text-sm`}
            disabled={wallPct >= 100}
            onClick={() => act((st) => repairWall(st))}
          >
            Reparar
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Seus prédios">
          {[...s.buildings].sort((a, b) => a.plot - b.plot).map((b) => (
            <button
              key={b.id}
              type="button"
              aria-label={`Selecionar ${BUILDINGS[b.type].name} nível ${b.level}`}
              onClick={() => onSelectPlot(b.plot)}
              className="flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1.5 text-xs font-semibold active:bg-[var(--accent)] active:text-[var(--on-accent)]"
            >
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: BUILDINGS[b.type].color }} />
              {BUILDINGS[b.type].name} {b.level}
              {b.hp < 60 && <span className="text-[#ff8a8a]">{Math.round(b.hp)}%</span>}
            </button>
          ))}
        </div>
      </section>

      <section className={sectionCls} aria-label="Distritos da cidade">
        <h3 className="font-display font-black uppercase tracking-wide">Distritos</h3>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {districtSummary(s).map((d) => (
            <span key={d.district} className="flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1.5 text-xs font-semibold">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: DISTRICT_COLOR[d.district] }} />
              {d.district}: {d.count} prédio(s) · {d.levels} níveis
            </span>
          ))}
        </div>
        <p className="mt-2 text-xs text-white/55">
          O chão de cada terreno ganha a cor do distrito, e cada prédio muda de aparência a cada nível —
          casa vira sobrado, mercado vira feira coberta, muralha ganha tochas.
        </p>
        {s.projects.length > 0 && (
          <div className="mt-2 flex flex-col gap-1">
            {s.projects.map((pr) => (
              <p key={pr} className="text-sm text-[#c792ff]">Projeto raro: {PROJECT_LABEL[pr] ?? pr}</p>
            ))}
          </div>
        )}
      </section>

      <section className={sectionCls} aria-label="Decreto do dia">
        <h3 className="font-display font-black uppercase tracking-wide">Decreto do dia</h3>
        <p className="mt-0.5 text-xs text-white/55">Uma ordem por dia, vale até o amanhecer. Todo decreto ajuda de um lado e cobra do outro.</p>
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
                <span className="font-display block font-bold">{d.name}{active ? " · valendo" : ""}</span>
                <span className="mt-0.5 block text-xs leading-snug text-white/60">{d.desc}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className={sectionCls} aria-label="Missões do dia">
        <h3 className="font-display font-black uppercase tracking-wide">Missões do dia</h3>
        <p className="mt-0.5 text-xs text-white/55">Renovam ao amanhecer. Resgate antes da próxima manhã!</p>
        <div className="mt-2.5 flex flex-col gap-2">
          {s.missions.map((m) => {
            const progress = missionProgress(s, m);
            const done = progress >= m.target;
            return (
              <div key={m.id} className={`${innerCls} flex items-center gap-3`}>
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-semibold ${m.claimed ? "text-white/45 line-through" : ""}`}>{m.label}</p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <Bar value={(progress / m.target) * 100} color={done ? "#7ee081" : "#f5b942"} label={`Progresso: ${m.label}`} />
                    <span className="text-xs font-bold tabular-nums">{progress}/{m.target}</span>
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

      <section className={sectionCls} aria-label="Expedições">
        <h3 className="font-display font-black uppercase tracking-wide">Mapa de expedições</h3>
        {s.expedition ? (
          <div className="mt-2">
            <p className="text-sm">
              {s.survivors.filter((x) => s.expedition?.memberIds.includes(x.id)).map((x) => x.name).join(", ")} estão em{" "}
              <strong>{s.expedition.dest}</strong>
              {s.expedition.returnsAtNight && !s.expedition.recalled
                ? " — e só voltam depois de escurecer. A estrada à noite é da horda!"
                : " — dá para ver eles na estrada do portão."}
            </p>
            <div className="mt-2 flex items-center gap-2">
              <Bar value={(1 - s.expedition.leftSecs / s.expedition.totalSecs) * 100} color="#6ab8ff" label="Progresso da expedição" />
              <span className="text-xs font-bold tabular-nums">{Math.ceil(s.expedition.leftSecs)}s</span>
            </div>
            {!s.expedition.recalled && (
              <button
                type="button"
                className={`${ghostBtn} mt-2.5 w-full py-2 text-sm`}
                onClick={() => act((st) => recallExpedition(st), "coin")}
              >
                Chamar de volta agora (loot menor, mais seguro)
              </button>
            )}
          </div>
        ) : (
          <>
            <p className="mt-0.5 text-sm text-white/65">
              Toque num lugar do mapa. Os 3 moradores mais fortes vão buscar loot — o ideal é voltar antes da noite.
              Lugares longe rendem projetos raros.
            </p>
            <ExpeditionMap s={s} act={act} />
            {s.phase === "noite" && <p className="mt-2 text-xs font-semibold text-[#ffb35a]">À noite ninguém sai. Espere o amanhecer.</p>}
          </>
        )}
      </section>

      <section className={sectionCls} aria-label="Diário da cidade">
        <h3 className="font-display font-black uppercase tracking-wide">Diário da cidade</h3>
        <ul className="mt-2 flex flex-col gap-1.5">
          {s.log.slice(0, 14).map((entry, i) => (
            <li key={`${entry.day}-${i}`} className="flex gap-2 text-sm leading-snug text-white/85">
              <span
                className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                style={{
                  background:
                    entry.kind === "good" ? "#7ee081" :
                    entry.kind === "bad" || entry.kind === "war" ? "#ff5d5d" :
                    entry.kind === "trade" ? "#f5b942" : "#6ab8ff",
                }}
              />
              <span><span className="text-white/45">Dia {entry.day} · </span>{entry.text}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function ExpeditionMap({ s, act }: { s: GameState; act: Act }) {
  const [selectedId, setSelectedId] = useState(DESTINATIONS[0]?.id ?? "bairro");
  const selected = DESTINATIONS.find((d) => d.id === selectedId) ?? DESTINATIONS[0];
  const dayLeft = DAY_SECS - s.phaseT;
  return (
    <div className="mt-2.5">
      <div
        className="relative h-56 w-full overflow-hidden rounded-lg border border-white/12"
        style={{ background: "radial-gradient(circle at 50% 55%, #2c3a2e 0%, #1c2620 55%, #121a16 100%)" }}
        role="group"
        aria-label="Mapa dos lugares ao redor da cidade"
      >
        {/* estrada do portão */}
        <div className="absolute left-1/2 top-[58%] h-[46%] w-2 -translate-x-1/2 rounded bg-[#3a3f45]" aria-hidden />
        {/* a cidade no centro */}
        <div className="absolute left-1/2 top-[55%] flex -translate-x-1/2 -translate-y-1/2 flex-col items-center" aria-hidden>
          <span className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-[var(--accent)] bg-black/70">
            <Castle className="h-5 w-5 text-[var(--accent)]" />
          </span>
          <span className="mt-0.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-white">Última Cidade</span>
        </div>
        {DESTINATIONS.map((d) => {
          const active = selected?.id === d.id;
          const riskColor = d.risk < 0.15 ? "#7ee081" : d.risk < 0.32 ? "#ffb35a" : "#ff5d5d";
          return (
            <button
              key={d.id}
              type="button"
              aria-label={`Destino: ${d.name}, risco ${Math.round(d.risk * 100)} por cento, loot vezes ${d.lootMult}`}
              aria-pressed={active}
              onClick={() => setSelectedId(d.id)}
              className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
              style={{ left: `${d.mapX}%`, top: `${d.mapY}%` }}
            >
              <span
                className={`flex items-center justify-center rounded-full border-2 bg-black/75 font-display font-black ${active ? "h-10 w-10 text-sm" : "h-8 w-8 text-xs"}`}
                style={{ borderColor: riskColor, color: riskColor, boxShadow: active ? `0 0 0 3px ${riskColor}55` : undefined }}
              >
                ×{d.lootMult}
              </span>
              <span className={`mt-0.5 max-w-24 rounded bg-black/70 px-1 py-0.5 text-center text-[9px] font-bold leading-tight ${active ? "text-white" : "text-white/65"}`}>
                {d.name}
              </span>
            </button>
          );
        })}
      </div>
      {selected && (
        <div className={`${innerCls} mt-2`}>
          <p className="font-display font-bold leading-tight">{selected.name}</p>
          <p className="mt-0.5 text-sm text-white/65">{selected.desc}</p>
          <p className="mt-1 text-xs font-semibold">
            <span className="text-[#6ab8ff]">{selected.secs}s de viagem</span> ·{" "}
            <span className={selected.risk < 0.15 ? "text-[#7ee081]" : selected.risk < 0.32 ? "text-[#ffb35a]" : "text-[#ff8a8a]"}>
              risco {Math.round(selected.risk * 100)}%
            </span> · loot ×{selected.lootMult} · rende mais {RES_LABEL[selected.focus].toLowerCase()}
            {selected.project && !s.projects.includes(selected.project) && (
              <span className="text-[#c792ff]"> · pode achar projeto raro</span>
            )}
          </p>
          {s.phase === "dia" && selected.secs > dayLeft && (
            <p className="mt-1 text-xs font-bold text-[#ff8a8a]">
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

// ---------- painel Construir ----------
function BuildPanel({ s, selectedPlot, act, onBuilt }: {
  s: GameState;
  selectedPlot: number | null;
  act: Act;
  onBuilt: (plot: number) => void;
}) {
  const tier = cityTier(s);
  const emptyPlots = Array.from({ length: tier.plots }, (_, i) => i)
    .filter((p) => !s.buildings.some((b) => b.plot === p));
  const targetPlot = selectedPlot !== null && emptyPlots.includes(selectedPlot) ? selectedPlot : emptyPlots[0];

  return (
    <div>
      <p className="mb-3 text-sm text-white/65">
        {emptyPlots.length > 0
          ? `${emptyPlots.length} terreno(s) livre(s) com + dourado na cidade. ${targetPlot !== undefined && selectedPlot === targetPlot ? "Construindo no terreno selecionado." : "O prédio vai para o primeiro terreno livre — ou toque num terreno antes."}`
          : "Sem terrenos livres! Suba o nível da cidade (mais moradores e prédios melhorados) para abrir novos terrenos."}
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {BUILDING_ORDER.map((type) => {
          const def = BUILDINGS[type];
          const cost = buildingCost(s, type, 1);
          const owned = s.buildings.filter((b) => b.type === type);
          const afford = canAfford(s, cost);
          return (
            <div key={type} className={`${sectionCls} flex flex-col`}>
              <div className="flex items-center gap-2">
                <span className="h-4 w-4 shrink-0 rounded-sm" style={{ background: def.color, boxShadow: `inset 0 -6px 0 ${def.roof}` }} />
                <h3 className="font-display font-bold leading-tight">{def.name}</h3>
                {owned.length > 0 && (
                  <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-xs font-bold">
                    {owned.length}× (Nv {Math.max(...owned.map((b) => b.level))})
                  </span>
                )}
              </div>
              <p className="mt-1 flex-1 text-sm text-white/65">{def.desc}</p>
              {Object.keys(def.output).length > 0 && (
                <p className="mt-1 text-xs">
                  {RES_KEYS.filter((k) => def.output[k]).map((k) => (
                    <span key={k} style={{ color: RES_ICON_COLOR[k] }} className="font-bold">
                      +{fmt(def.output[k] ?? 0)} {RES_LABEL[k].toLowerCase()}/dia{" "}
                    </span>
                  ))}
                </p>
              )}
              {def.role && <p className="mt-0.5 text-xs text-white/50">Trabalha melhor com: {ROLE_LABEL[def.role]}</p>}
              <button
                type="button"
                aria-label={`Construir ${def.name}`}
                disabled={targetPlot === undefined || !afford}
                className={`${amberBtn} mt-2.5 flex items-center justify-between px-3 py-2`}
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
          );
        })}
      </div>
    </div>
  );
}

// ---------- ficha do morador (toque na miniatura 3D) ----------
function NeedBar({ label, value, color, hint }: { label: string; value: number; color: string; hint: string }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-16 shrink-0 font-semibold text-white/60">{label}</span>
      <Bar value={value} color={color} label={label} />
      <span className="w-24 shrink-0 text-right font-bold tabular-nums">{Math.round(value)}% <span className="font-semibold text-white/45">{hint}</span></span>
    </div>
  );
}

function SurvivorPanel({ s, survivorId, act }: { s: GameState; survivorId: number; act: Act }) {
  const sv = s.survivors.find((x) => x.id === survivorId);
  if (!sv) return <p className="text-sm text-white/70">Esse morador não está mais na cidade.</p>;
  const workplaces = s.buildings.filter((b) => BUILDINGS[b.type].role);
  const workplace = sv.buildingId ? s.buildings.find((b) => b.id === sv.buildingId) : undefined;
  const portrait = portraitUrl(sv);
  return (
    <div>
      <div className="flex gap-3">
        {portrait ? (
          <img src={portrait} alt={`Miniatura 3D de ${sv.name}`} className="h-36 w-24 shrink-0 rounded-lg border border-white/15 object-cover"
            style={{ boxShadow: `inset 0 -4px 0 ${ROLE_COLOR[sv.role]}` }} />
        ) : (
          <span className="font-display flex h-24 w-24 shrink-0 items-center justify-center rounded-lg text-4xl font-black text-white"
            style={{ background: `hsl(${sv.hue} 55% 42%)` }} aria-hidden>{sv.name.slice(0, 1)}</span>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-display text-lg font-black leading-tight">
            {sv.name} <span className="text-sm" style={{ color: ROLE_COLOR[sv.role] }}>{ROLE_LABEL[sv.role]} Nv {sv.level}</span>
          </p>
          <p className="mt-1 text-sm text-[#7ee081]">{TRAIT_LABEL[sv.trait]}</p>
          <p className="text-sm text-[#ff8a8a]">{FLAW_LABEL[sv.flaw]}</p>
          <p className="mt-1.5 text-xs italic leading-snug text-white/55">{sv.name} {survivorStory(sv)}</p>
          <p className="mt-1.5 text-xs font-semibold text-white/65">
            {sv.away ? "Fora da cidade, em expedição." : workplace ? `Trabalha em ${BUILDINGS[workplace.type].name} Nv ${workplace.level}.` : "Descansando na praça."}
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-col gap-1.5" aria-label={`Necessidades de ${sv.name}`}>
        <NeedBar label="Saúde" value={sv.hp} color={sv.hp > 45 ? "#7ee081" : "#ff5d5d"} hint={sv.hp > 75 ? "inteiro" : sv.hp > 45 ? "machucado" : "ferido!"} />
        <NeedBar label="Fome" value={sv.hunger} color={sv.hunger > 75 ? "#ff5d5d" : sv.hunger > 50 ? "#ffb35a" : "#7ee081"} hint={sv.hunger > 75 ? "faminto" : sv.hunger > 50 ? "com fome" : "saciado"} />
        <NeedBar label="Cansaço" value={100 - sv.energy} color={sv.energy < 28 ? "#ff5d5d" : sv.energy < 55 ? "#ffb35a" : "#6ab8ff"} hint={sv.energy < 28 ? "exausto" : sv.energy < 55 ? "cansado" : "descansado"} />
        <NeedBar label="Moral" value={sv.happiness} color="#f5b942" hint={sv.happiness > 70 ? "feliz" : sv.happiness > 40 ? "levando" : "quer ir embora"} />
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm">
        <span className="shrink-0 text-white/60">Trabalha em</span>
        <select
          aria-label={`Local de trabalho de ${sv.name}`}
          className="min-w-0 flex-1 rounded-md border border-white/15 bg-[#1a2436] px-2 py-2 text-sm text-white"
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
                {BUILDINGS[b.type].name} Nv {b.level} ({workersOf(s, b.id).length}/{slotsFor(b)}){match ? " ★ profissão" : ""}{full ? " — lotado" : ""}
              </option>
            );
          })}
        </select>
      </label>
    </div>
  );
}

// ---------- painel Pessoas ----------
function PeoplePanel({ s, act, onOpenSurvivor }: { s: GameState; act: Act; onOpenSurvivor: (id: number) => void }) {
  const workplaces = s.buildings.filter((b) => BUILDINGS[b.type].role);
  const idle = s.survivors.filter((x) => !x.buildingId && !x.away).length;
  return (
    <div>
      <p className="mb-3 text-sm text-white/65">
        {s.survivors.length} moradores ({idle} sem trabalho) andando pela cidade. Toque num morador aqui ou na cidade
        para abrir a ficha. Quem trabalha na profissão certa rende 60% mais; faminto e exausto rende menos.
      </p>
      <div className="flex flex-col gap-2">
        {[...s.survivors].sort((a, b) => b.level - a.level).map((sv) => (
          <div key={sv.id} className={sectionCls}>
            <div className="flex items-center gap-2.5">
              {portraitUrl(sv) ? (
                <button type="button" aria-label={`Abrir ficha de ${sv.name}`} onClick={() => onOpenSurvivor(sv.id)} className="shrink-0">
                  <img
                    src={portraitUrl(sv) ?? undefined}
                    alt={`Miniatura 3D de ${sv.name}`}
                    className="h-[4.4rem] w-14 rounded-md border border-white/15 object-cover"
                    style={{ boxShadow: `inset 0 -3px 0 ${ROLE_COLOR[sv.role]}` }}
                  />
                </button>
              ) : (
                <span
                  className="font-display flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-black text-white"
                  style={{ background: `hsl(${sv.hue} 55% 42%)`, boxShadow: `inset 0 -8px 0 ${ROLE_COLOR[sv.role]}` }}
                  aria-hidden
                >
                  {sv.name.slice(0, 1)}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="font-display font-bold leading-tight">
                  {sv.name} <span className="text-sm font-bold" style={{ color: ROLE_COLOR[sv.role] }}>{ROLE_LABEL[sv.role]} Nv {sv.level}</span>
                </p>
                <p className="text-xs text-[#7ee081]">{TRAIT_LABEL[sv.trait]}</p>
                <p className="text-xs text-[#ff8a8a]">{FLAW_LABEL[sv.flaw]}</p>
                <p className="mt-0.5 text-xs italic leading-snug text-white/45">{sv.name} {survivorStory(sv)}</p>
              </div>
              {sv.away && <span className="rounded-full bg-[#1d3a5a] px-2 py-1 text-xs font-bold text-[#6ab8ff]">Em expedição</span>}
            </div>
            <div className="mt-2.5 flex items-center gap-3 text-xs">
              <span className="flex flex-1 items-center gap-1.5">
                <Heart className="h-3.5 w-3.5 shrink-0 text-[#ff8fa3]" />
                <Bar value={sv.hp} color={sv.hp > 45 ? "#7ee081" : "#ff5d5d"} label={`Saúde de ${sv.name}`} />
                <span className="font-bold tabular-nums">{Math.round(sv.hp)}</span>
              </span>
              <span className="flex flex-1 items-center gap-1.5">
                <span className="shrink-0 text-white/55">Moral</span>
                <Bar value={sv.happiness} color="#f5b942" label={`Moral de ${sv.name}`} />
                <span className="font-bold tabular-nums">{Math.round(sv.happiness)}%</span>
              </span>
            </div>
            <div className="mt-1.5 flex items-center gap-3 text-xs">
              <span className="flex flex-1 items-center gap-1.5">
                <span className="shrink-0 text-white/55">Fome</span>
                <Bar value={sv.hunger} color={sv.hunger > 75 ? "#ff5d5d" : "#ffb35a"} label={`Fome de ${sv.name}`} />
                <span className="font-bold tabular-nums">{Math.round(sv.hunger)}%</span>
              </span>
              <span className="flex flex-1 items-center gap-1.5">
                <span className="shrink-0 text-white/55">Cansaço</span>
                <Bar value={100 - sv.energy} color="#6ab8ff" label={`Cansaço de ${sv.name}`} />
                <span className="font-bold tabular-nums">{Math.round(100 - sv.energy)}%</span>
              </span>
            </div>
            <label className="mt-2.5 flex items-center gap-2 text-sm">
              <span className="shrink-0 text-white/60">Trabalha em</span>
              <select
                aria-label={`Local de trabalho de ${sv.name}`}
                className="min-w-0 flex-1 rounded-md border border-white/15 bg-[#1a2436] px-2 py-2 text-sm text-white"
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
                      {BUILDINGS[b.type].name} Nv {b.level} ({workersOf(s, b.id).length}/{slotsFor(b)}){match ? " ★ profissão" : ""}{full ? " — lotado" : ""}
                    </option>
                  );
                })}
              </select>
            </label>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- painel Comércio ----------
function TradePanel({ s, act }: { s: GameState; act: Act }) {
  const [qty, setQty] = useState(25);
  const tradable: ResKey[] = ["comida", "madeira", "metal", "energia"];
  return (
    <div className="flex flex-col gap-3">
      {s.caravan ? (
        <section className={`${sectionCls} border-[var(--accent)]/60`} aria-label="Caravana">
          <h3 className="font-display font-black uppercase tracking-wide">Caravana de {s.caravan.merchant}</h3>
          <p className="mt-0.5 text-sm italic text-white/65">“{s.caravan.line}” A carroça entrou pelo portão.</p>
          <p className="mt-1 text-xs font-semibold text-white/60">
            Reputação da cidade na estrada: <strong className="text-[var(--accent)]">{Math.round(s.reputation)}/100</strong> — fechar negócio e acolher gente melhora os preços.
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
          <p className="mt-2 text-xs text-white/55">A caravana parte ao amanhecer.</p>
        </section>
      ) : (
        <section className={sectionCls}>
          <h3 className="font-display font-black uppercase tracking-wide">Nenhuma caravana hoje</h3>
          <p className="mt-0.5 text-sm text-white/65">
            A próxima deve chegar por volta do dia {s.nextCaravanDay}. Enquanto isso, seus comerciantes vendem o excedente para viajantes no mercado.
          </p>
        </section>
      )}

      <section className={sectionCls} aria-label="Mercado">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display font-black uppercase tracking-wide">Mercado da cidade</h3>
          <div className="flex gap-1" role="group" aria-label="Quantidade por negociação">
            {[10, 25, 100].map((q) => (
              <button
                key={q}
                type="button"
                aria-label={`Negociar ${q} por vez`}
                aria-pressed={qty === q}
                onClick={() => setQty(q)}
                className={`font-display rounded-md px-2.5 py-1 text-sm font-black ${qty === q ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-white/10 text-white"}`}
              >
                {q}
              </button>
            ))}
          </div>
        </div>
        <p className="mt-1 text-sm text-white/65">Preços mudam todo amanhecer. Verde = barato para comprar, vermelho = caro.</p>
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
                  <span className="text-xs text-white/55">você tem {fmt(s.resources[k])}</span>
                  <span className={`ml-auto text-sm font-black ${mult < 0.9 ? "text-[#7ee081]" : mult > 1.15 ? "text-[#ff8a8a]" : "text-white/55"}`}>
                    {mult < 0.9 ? "▼ barato" : mult > 1.15 ? "▲ caro" : "• normal"}
                  </span>
                </div>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    aria-label={`Comprar ${qty} de ${RES_LABEL[k].toLowerCase()} por ${Math.ceil(buyPrice)} de sucata`}
                    disabled={s.resources.sucata < Math.ceil(buyPrice)}
                    className="font-display flex-1 rounded-md bg-[#274b2e] py-2 text-sm font-bold text-[#a8e8ae] disabled:opacity-40"
                    onClick={() => act((st) => trade(st, k, "buy", qty), "coin")}
                  >
                    Comprar {qty} · {fmt(Math.ceil(buyPrice))} sucata
                  </button>
                  <button
                    type="button"
                    aria-label={`Vender ${qty} de ${RES_LABEL[k].toLowerCase()} por ${Math.floor(sellPrice)} de sucata`}
                    disabled={s.resources[k] < qty}
                    className="font-display flex-1 rounded-md bg-[#5a4416] py-2 text-sm font-bold text-[#ffd98a] disabled:opacity-40"
                    onClick={() => act((st) => trade(st, k, "sell", qty), "coin")}
                  >
                    Vender {qty} · {fmt(Math.floor(sellPrice))} sucata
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

// ---------- meta-jogo infinito: eras, prestígio, lendas ----------
function MetaSection({ s, act }: { s: GameState; act: Act }) {
  const [confirmEra, setConfirmEra] = useState(false);
  const season = seasonOf(s.day);
  const tier = cityTier(s);
  const canEra = tier.index >= 5;
  return (
    <section className={sectionCls} aria-label="Legado e eras">
      <h3 className="font-display flex items-center gap-2 font-black uppercase tracking-wide">
        <Sparkles className="h-5 w-5 text-[var(--accent)]" /> Legado · Era {s.era}
      </h3>
      <p className="mt-1 text-sm text-white/65">
        Temporada: <strong style={{ color: season.color }}>{season.name}</strong> ({season.dayInSeason}/10 dias) — {season.desc}
        Depois: {SEASONS[season.next].name}.
      </p>
      <div className="mt-2 grid grid-cols-3 gap-2 text-center">
        <div className={innerCls}>
          <p className="font-display text-lg font-black tabular-nums">{s.prestige}</p>
          <p className="text-[11px] font-bold uppercase tracking-wide text-white/55">Prestígio</p>
        </div>
        <div className={innerCls}>
          <p className="font-display text-lg font-black tabular-nums">{s.bestDay}</p>
          <p className="text-[11px] font-bold uppercase tracking-wide text-white/55">Recorde de dias</p>
        </div>
        <div className={innerCls}>
          <p className="font-display text-lg font-black tabular-nums">{s.legends.length}</p>
          <p className="text-[11px] font-bold uppercase tracking-wide text-white/55">Lendas</p>
        </div>
      </div>
      <p className="mt-2 text-xs text-white/55">
        Prestígio vem de derrubar Colossos, criar moradores lendários (nível 7+) e fundar Novas Eras.
        Legado vale para sempre, em todas as eras.
      </p>
      <div className="mt-2.5 flex flex-col gap-2">
        {LEGACY.map((l) => {
          const lvl = s.legacy[l.id] ?? 0;
          const cost = legacyCost(s, l.id);
          return (
            <div key={l.id} className={`${innerCls} flex items-center gap-3`}>
              <div className="min-w-0 flex-1">
                <p className="font-display font-bold leading-tight">{l.name} <span className="text-[var(--accent)]">Nv {lvl}</span></p>
                <p className="text-xs text-white/55">{l.desc}</p>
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
          <h4 className="font-display text-sm font-black uppercase tracking-wide text-white/70">Coleção de lendas</h4>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {s.legends.map((legend, i) => (
              <span key={`${legend.name}-${i}`} className="rounded-full border border-[var(--accent)]/50 bg-[var(--accent)]/10 px-2.5 py-1 text-xs font-semibold">
                ★ {legend.name} · {ROLE_LABEL[legend.role]} Nv {legend.level} · Era {legend.era}, dia {legend.day}
              </span>
            ))}
          </div>
        </div>
      )}
      <div className="mt-3 rounded-md border border-white/10 bg-black/35 p-3">
        <p className="font-display font-bold">Fundar Nova Era</p>
        <p className="mt-0.5 text-xs leading-snug text-white/60">
          {canEra
            ? `Sua Metrópole vira lenda: nova cidade do zero, mantendo herói, talentos, projetos, lendas e legado. Ganha +${prestigeGainPreview(s)} de prestígio. As hordas da Era ${s.era + 1} serão maiores — e a produção, maior também.`
            : `Quando a cidade virar Metrópole, você pode fundar uma Nova Era: recomeçar maior, com prestígio e legado permanentes. Hoje: ${tier.name}.`}
        </p>
        {confirmEra ? (
          <button
            type="button"
            className="font-display mt-2 w-full rounded-md bg-[var(--accent)] py-2.5 font-black text-[var(--on-accent)]"
            onClick={() => { act((st) => foundNewEra(st), "dawn"); setConfirmEra(false); }}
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
function HeroPanel({ s, act, savedAt, onReset }: {
  s: GameState;
  act: Act;
  savedAt: string;
  onReset: () => Promise<void>;
}) {
  const [confirmReset, setConfirmReset] = useState(false);
  const branches = useMemo(() => [...new Set(SKILLS.map((x) => x.branch))], []);
  const lab = labLevel(s);
  return (
    <div className="flex flex-col gap-3">
      <section className={sectionCls} aria-label="Seu herói">
        <div className="flex items-center gap-3">
          <span className="font-display flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-2xl font-black text-[var(--on-accent)]">
            {s.hero.level}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-lg font-black leading-tight">Líder da Última Cidade</h3>
            <p className="text-sm text-white/65">Nível {s.hero.level} · {s.hero.points} ponto(s) de talento</p>
            <div className="mt-1.5 flex items-center gap-2">
              <Bar value={(s.hero.xp / heroXpNeed(s.hero.level)) * 100} color="#c792ff" label="Experiência do herói" />
              <span className="text-xs font-bold tabular-nums">{Math.floor(s.hero.xp)}/{heroXpNeed(s.hero.level)} XP</span>
            </div>
          </div>
        </div>
        <p className="mt-2 text-sm text-white/65">Você ganha XP vencendo noites, construindo, comerciando e liderando expedições.</p>
      </section>

      <MetaSection s={s} act={act} />

      <section className={sectionCls} aria-label="Conquistas">
        <h3 className="font-display mb-2 font-black uppercase tracking-wide">
          Conquistas <span className="text-sm text-white/55">({s.achievements.length}/{ACHIEVEMENTS.length})</span>
        </h3>
        <div className="flex flex-col gap-2">
          {ACHIEVEMENTS.map((a) => {
            const claimed = s.achievements.includes(a.id);
            const unlocked = !claimed && a.check(s);
            return (
              <div key={a.id} className={`${innerCls} flex items-center gap-3 ${unlocked ? "border-[var(--accent)]/60" : ""}`}>
                <div className="min-w-0 flex-1">
                  <p className={`font-display font-bold leading-tight ${claimed ? "text-white/45" : ""}`}>
                    {claimed ? "✓ " : ""}{a.name}
                  </p>
                  <p className="text-xs text-white/55">{a.desc}</p>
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

      {branches.map((branch) => (
        <section key={branch} className={sectionCls} aria-label={`Talentos de ${branch}`}>
          <h3 className="font-display mb-2 font-black uppercase tracking-wide">{branch}</h3>
          <div className="flex flex-col gap-2">
            {SKILLS.filter((x) => x.branch === branch).map((skill) => {
              const lvl = s.hero.skills[skill.id] ?? 0;
              return (
                <div key={skill.id} className={`${innerCls} flex items-center gap-3`}>
                  <div className="min-w-0 flex-1">
                    <p className="font-display font-bold leading-tight">{skill.name}</p>
                    <p className="text-xs text-white/55">{skill.desc}</p>
                    <div className="mt-1 flex gap-1" aria-label={`${skill.name} nível ${lvl} de 5`}>
                      {[0, 1, 2, 3, 4].map((i) => (
                        <span key={i} className={`h-1.5 w-6 rounded-full ${i < lvl ? "bg-[var(--accent)]" : "bg-black/60"}`} />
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

      <section className={sectionCls} aria-label="Pesquisas">
        <h3 className="font-display flex items-center gap-2 font-black uppercase tracking-wide">
          <FlaskConical className="h-5 w-5 text-[#c792ff]" /> Pesquisas infinitas
        </h3>
        {lab === 0 ? (
          <p className="mt-1.5 text-sm text-white/65">Construa um Laboratório para pesquisar melhorias sem limite de nível.</p>
        ) : (
          <p className="mt-1 text-sm text-white/65">Laboratório nível {lab}. Cada pesquisa pode subir para sempre (níveis altos pedem laboratório melhor).</p>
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
                    {r.name} <span className="text-[#c792ff]">Nv {lvl}</span>
                  </p>
                  <p className="text-xs text-white/55">{r.desc}</p>
                  {lab < needLab && <p className="text-xs font-semibold text-[#ffb35a]">Precisa de Laboratório nível {needLab}</p>}
                </div>
                <button
                  type="button"
                  aria-label={`Pesquisar ${r.name} nível ${lvl + 1}`}
                  disabled={lab < needLab || !canAfford(s, cost)}
                  className="font-display shrink-0 rounded-md bg-[#4a3f73] px-3 py-2 text-sm font-bold text-[#e2d8ff] disabled:opacity-40"
                  onClick={() => act((st) => buyResearch(st, r.id), "coin")}
                >
                  Pesquisar
                  <span className="mt-0.5 flex justify-center"><CostLine s={s} cost={cost} /></span>
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <section className={sectionCls} aria-label="Estatísticas">
        <h3 className="font-display mb-2 font-black uppercase tracking-wide">A história até aqui</h3>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
          <div className="flex justify-between"><dt className="text-white/55">Dias sobrevividos</dt><dd className="font-bold tabular-nums">{s.day} (Era {s.era})</dd></div>
          <div className="flex justify-between"><dt className="text-white/55">Recorde de dias</dt><dd className="font-bold tabular-nums">{s.bestDay}</dd></div>
          <div className="flex justify-between"><dt className="text-white/55">Zumbis abatidos</dt><dd className="font-bold tabular-nums">{fmt(s.stats.zombiesKilled)}</dd></div>
          <div className="flex justify-between"><dt className="text-white/55">Moradores</dt><dd className="font-bold tabular-nums">{s.survivors.length}</dd></div>
          <div className="flex justify-between"><dt className="text-white/55">Prédios construídos</dt><dd className="font-bold tabular-nums">{s.stats.buildingsBuilt}</dd></div>
          <div className="flex justify-between"><dt className="text-white/55">Expedições</dt><dd className="font-bold tabular-nums">{s.stats.expeditions}</dd></div>
          <div className="flex justify-between"><dt className="text-white/55">Negócios fechados</dt><dd className="font-bold tabular-nums">{s.stats.trades}</dd></div>
        </dl>
        <p className="mt-3 flex items-center gap-1.5 text-xs text-white/55">
          <Home className="h-3.5 w-3.5" />
          {savedAt ? `Progresso salvo automaticamente às ${savedAt}.` : "Progresso salvo automaticamente."}
        </p>
        {confirmReset ? (
          <button
            type="button"
            className="font-display mt-3 w-full rounded-md bg-[#5a1f1f] py-2.5 font-bold text-[#ff8a8a]"
            onClick={() => { void onReset(); setConfirmReset(false); }}
          >
            Tem certeza? Apagar esta cidade e começar do zero
          </button>
        ) : (
          <button
            type="button"
            className={`${ghostBtn} mt-3 w-full text-sm text-white/60`}
            onClick={() => setConfirmReset(true)}
          >
            Começar uma cidade nova
          </button>
        )}
      </section>
    </div>
  );
}
