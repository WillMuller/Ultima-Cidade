import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Gauge, LocateFixed, Minus, Plus, RotateCcw, RotateCw, Volume2, VolumeX, X } from "lucide-react";
import { api } from "./api";
import type { CamControls, GraphicsQuality } from "./City3D";
import {
  BUILDINGS,
  EVENTS,
  RES_KEYS,
  RES_LABEL,
  ROLE_LABEL,
  applyEventChoice,
  applyOffline,
  consumptionPerDay,
  fmt,
  missionProgress,
  newGame,
  normalizeState,
  productionPerDay,
  tickGame,
  type GameState,
} from "./game";
import { Estado } from "./ui/Estado";
import { Evento } from "./ui/Evento";
import { ORDEM, Placas, SECOES, type Aviso, type Secao } from "./ui/Placas";
import { TelaInicial } from "./ui/TelaInicial";
import { RES_ICON, RES_ICON_COLOR, amberBtn } from "./ui/comum";
import { CityPanel } from "./ui/paineis/Cidade";
import { HeroPanel, type AbaHeroi } from "./ui/paineis/Heroi";
import { TradePanel } from "./ui/paineis/Comercio";
import { playSound, type SoundKind } from "./ui/som";

const City3D = lazy(() => import("./City3D").then((m) => ({ default: m.City3D })));
// estes painéis mostram miniaturas 3D, então carregam junto com a cena
const BuildingPanel = lazy(() => import("./ui/paineis/Predio").then((m) => ({ default: m.BuildingPanel })));
const BuildPanel = lazy(() => import("./ui/paineis/Construir").then((m) => ({ default: m.BuildPanel })));
const PeoplePanel = lazy(() => import("./ui/paineis/Pessoas").then((m) => ({ default: m.PeoplePanel })));
const SurvivorPanel = lazy(() => import("./ui/paineis/Pessoas").then((m) => ({ default: m.SurvivorPanel })));

type Panel = Secao | "predio" | "morador" | null;
const PANEL_TITLES: Record<Exclude<Panel, null>, string> = {
  cidade: "Cidade",
  construir: "Construir",
  pessoas: "Moradores",
  comercio: "Comércio",
  heroi: "Herói e pesquisas",
  predio: "Prédio",
  morador: "Morador",
};
/** Largura da gaveta na tela larga (27.25rem). */
const PANEL_W = 436;

const TUTORIAL = [
  "Arraste para girar a câmera; a roda do mouse ou a pinça aproximam. Escolha um prédio para ver detalhes, ou uma placa amarela para construir ali.",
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
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function storageSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* sem persistência, sem problema */
  }
}

/** A placa a que cada painel pertence: prédio é de Construir, morador é de Pessoas. */
const sectionOf = (p: Panel): Secao | null => (p === "predio" ? "construir" : p === "morador" ? "pessoas" : p);

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
  );
}

export function App() {
  const wide = useMedia("(min-width: 1024px), (min-width: 700px) and (max-height: 500px)");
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

  const sound = useCallback(
    (kind: SoundKind) => {
      if (soundOn) playSound(kind);
    },
    [soundOn],
  );

  const parseSave = useCallback((raw: string | null | undefined): GameState | null => {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as GameState;
      if (parsed && parsed.version === 1 && Array.isArray(parsed.buildings)) {
        return normalizeState(parsed);
      }
    } catch {
      /* save ilegível: começa uma cidade nova */
    }
    return null;
  }, []);

  const startWith = useCallback((s: GameState, isNew: boolean) => {
    stateRef.current = s;
    if (isNew) {
      setWelcome(
        "O mundo acabou lá fora. Aqui dentro, vocês são a última cidade. Cuide das pessoas, reforce a muralha, comercie, explore as ruínas — e evolua para sempre.",
      );
      dirtyRef.current = true;
    } else {
      try {
        const offline = applyOffline(s);
        if (offline) {
          setWelcome(offline);
          dirtyRef.current = true;
        } else setWelcome("Sua cidade continua de pé, líder. A noite vem aí — confira a muralha e as torres.");
      } catch {
        /* progresso offline é bônus; nunca impede de abrir */
      }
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

  // deixa os painéis prontos em segundo plano: abrem na hora no primeiro clique
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      void Promise.all([import("./ui/paineis/Predio"), import("./ui/paineis/Construir"), import("./ui/paineis/Pessoas")]).catch(
        () => {},
      );
    }, 1200);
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
    try {
      offline = applyOffline(saved);
    } catch {
      offline = null;
    }
    setWelcome(offline ?? "Sua cidade salva foi carregada. Bem-vindo de volta, líder.");
    dirtyRef.current = true;
    setFrame((f) => f + 1);
  }, [saveQuery.isPending, saveQuery.data, parseSave]);

  const putSave = useMutation({
    mutationFn: (state: string) => api.putSave({ state }),
    onSuccess: () =>
      setSavedAt(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })),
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
      if (!s || paused || welcome) return; // o tempo só corre com o jogador dentro da cidade
      const fx = tickGame(s, 0.2 * speed);
      for (const text of fx.toasts) pushToast(text);
      if (fx.sound) sound(fx.sound);
      dirtyRef.current = true;
      setFrame((f) => f + 1);
    }, 200);
    return () => clearInterval(iv);
  }, [ready, paused, welcome, speed, pushToast, sound]);

  useEffect(() => {
    if (!ready) return;
    const iv = setInterval(() => {
      if (dirtyRef.current) saveNow();
    }, 8000);
    const onVis = () => {
      if (document.visibilityState === "hidden") saveNow();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(iv);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [ready, saveNow]);

  const [heroTab, setHeroTab] = useState<AbaHeroi | undefined>(undefined);
  const toggleSection = useCallback((id: Secao) => {
    setHeroTab(undefined);
    setPanel((p) => (sectionOf(p) === id ? null : id));
  }, []);
  // o prédio leva ao painel que cuida dele (laboratório → pesquisas)
  const openFromBuilding = useCallback((id: Secao) => {
    setHeroTab(id === "heroi" ? "pesquisas" : undefined);
    setPanel(id);
  }, []);

  // teclado (desktop): setas giram, +/- aproximam, espaço pausa, 1 a 5 abrem os painéis
  const inMenuRef = useRef(true);
  inMenuRef.current = !!welcome;
  useEffect(() => {
    let tabbing = false; // a pessoa está andando pelos botões com Tab?
    const onPointer = () => {
      tabbing = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab") tabbing = true;
      const el = e.target instanceof HTMLElement ? e.target : null;
      // na tela inicial, num evento ou num campo, as teclas são deles
      if (inMenuRef.current || stateRef.current?.pendingEvent || (el?.closest("select, input") && e.key !== "Escape")) return;
      if (e.key === "ArrowLeft") controlsRef.current?.rotate(0.35);
      else if (e.key === "ArrowRight") controlsRef.current?.rotate(-0.35);
      else if (e.key === "+" || e.key === "=") controlsRef.current?.zoom(0.85);
      else if (e.key === "-") controlsRef.current?.zoom(1.18);
      else if (e.key === " ") {
        // com Tab, espaço aperta o botão em foco; depois de um clique, pausa o jogo
        const button = el?.closest("button");
        if (button && tabbing) return;
        button?.blur();
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.key === "Escape") setPanel(null);
      else if (/^[1-5]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) toggleSection(ORDEM[Number(e.key) - 1]!);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, [toggleSection]);

  const act = useCallback(
    (fn: (s: GameState) => string | null, okSound: SoundKind = "build") => {
      const s = stateRef.current;
      if (!s) return;
      const err = fn(s);
      if (err) {
        pushToast(err);
        sound("error");
      } else {
        sound(okSound);
        dirtyRef.current = true;
      }
      setFrame((f) => f + 1);
    },
    [pushToast, sound],
  );

  const selectSurvivor = useCallback(
    (id: number, x: number, z: number) => {
      setSelectedSurvivorId(id);
      setSelectedPlot(null);
      setPanel("morador");
      controlsRef.current?.focusPoint(x, z);
      sound("coin");
    },
    [sound],
  );

  const selectPlot = useCallback(
    (plot: number | null) => {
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
    },
    [sound],
  );

  if (!ready || !stateRef.current) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center text-white">
        <p className="placa font-display px-8 pb-4 pt-6 text-4xl font-extrabold">Última Cidade</p>
        {showForceStart && (
          <>
            <p className="max-w-xs text-[var(--dim)]">
              Sua cidade está demorando para carregar. Você pode entrar agora: se houver uma cidade salva, ela aparece assim que
              carregar.
            </p>
            <button type="button" onClick={forceStart} className={`${amberBtn} w-full max-w-xs`}>
              Entrar agora
            </button>
          </>
        )}
      </div>
    );
  }

  const s = stateRef.current;
  const prod = productionPerDay(s);
  const use = consumptionPerDay(s);
  const selectedBuilding = selectedPlot !== null ? s.buildings.find((b) => b.plot === selectedPlot) : undefined;
  const pendingEvent = s.pendingEvent ? EVENTS.find((e) => e.id === s.pendingEvent) : undefined;
  const selectedSurvivor = selectedSurvivorId !== null ? s.survivors.find((x) => x.id === selectedSurvivorId) : undefined;
  const panelTitle =
    panel === "predio" && selectedBuilding
      ? `${BUILDINGS[selectedBuilding.type].name}, nível ${selectedBuilding.level}`
      : panel === "morador" && selectedSurvivor
        ? `${selectedSurvivor.name}, ${ROLE_LABEL[selectedSurvivor.role].toLowerCase()}`
        : panel
          ? PANEL_TITLES[panel]
          : "";
  const title = !!welcome;
  const secao = sectionOf(panel);
  const idle = s.survivors.filter((x) => !x.buildingId && !x.away).length;
  const done = s.missions.filter((m) => !m.claimed && missionProgress(s, m) >= m.target).length;
  const avisos: Partial<Record<Secao, Aviso>> = {
    ...(done && { cidade: { curto: String(done), texto: done === 1 ? "1 missão concluída" : `${done} missões concluídas` } }),
    ...(idle && {
      pessoas: {
        curto: String(Math.min(9, idle)),
        texto: idle === 1 ? "1 morador sem trabalho" : `${idle} moradores sem trabalho`,
      },
    }),
    ...(s.caravan && { comercio: { curto: "!", texto: "Caravana na cidade" } }),
    ...(s.hero.points > 0 && {
      heroi: {
        curto: String(Math.min(9, s.hero.points)),
        texto: s.hero.points === 1 ? "1 ponto de talento para gastar" : `${s.hero.points} pontos de talento para gastar`,
      },
    }),
  };
  // a cidade se recentraliza no espaço que a interface deixa livre
  const inset = title
    ? wide
      ? { left: window.innerWidth * 0.52, right: 0, bottom: 0 }
      : { left: 0, right: 0, bottom: window.innerHeight * 0.5 }
    : wide
      ? { left: panel ? 320 : 0, right: panel ? PANEL_W + 80 : 0, bottom: 0 }
      : { left: 0, right: 0, bottom: panel ? window.innerHeight * 0.5 : 0 };
  const cycleGraphics = () => {
    const next: GraphicsQuality = graphics === "auto" ? "alto" : graphics === "alto" ? "economico" : "auto";
    storageSet("uc-graphics", next);
    setGraphics(next);
    pushToast(
      next === "alto"
        ? "Gráficos no máximo: sombras e brilho completos."
        : next === "economico"
          ? "Gráficos econômicos: menos detalhe, mais fluidez e bateria."
          : "Gráficos automáticos: o jogo se ajusta ao aparelho.",
    );
  };

  return (
    <div className="fixed inset-0 overflow-hidden text-white">
      <div className="absolute inset-0">
        <Suspense fallback={null}>
          <City3D
            stateRef={stateRef}
            selectedPlot={selectedPlot}
            onSelectPlot={selectPlot}
            onSelectSurvivor={selectSurvivor}
            controlsRef={controlsRef}
            onShoot={() => sound("shot")}
            quality={graphics}
            cinematic={title}
            inset={inset}
          />
        </Suspense>
      </div>

      {!title && (
        <>
          <header className="pt-safe pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col gap-2 px-2 largo:px-3 largo:pt-3">
            {/* recursos: logo acima do painel, onde os custos aparecem */}
            <ul aria-label="Recursos" className="chapa pointer-events-auto flex largo:absolute largo:right-3 largo:top-3">
              {RES_KEYS.map((k) => {
                const Icon = RES_ICON[k];
                const net = prod[k] - (k === "comida" ? use.comida : k === "energia" ? use.energia : 0);
                return (
                  // celular: número em cima, ícone e saldo embaixo (cabe "999 mil" em 360 px)
                  <li
                    key={k}
                    title={`${RES_LABEL[k]}: saldo de ${net >= 0 ? "+" : ""}${fmt(net)} por dia`}
                    className="grid min-w-0 flex-1 grid-cols-[auto_auto] items-center justify-center gap-x-1 py-1.5 largo:w-[4.75rem] largo:flex-none mesa:w-auto mesa:gap-x-1.5 mesa:px-3 amplo:grid-cols-[auto_auto_auto] amplo:py-2"
                  >
                    <Icon
                      className="h-3.5 w-3.5 justify-self-end mesa:h-5 mesa:w-5"
                      style={{ color: RES_ICON_COLOR[k] }}
                      aria-hidden
                    />
                    <span className="sr-only">{RES_LABEL[k]}</span>
                    <strong className="font-display order-first col-span-2 whitespace-nowrap text-center text-base font-extrabold leading-tight tabular-nums mesa:order-none mesa:col-span-1 mesa:text-xl">
                      {fmt(s.resources[k])}
                    </strong>
                    <span
                      className={`justify-self-start whitespace-nowrap text-xs font-semibold tabular-nums mesa:col-span-2 mesa:justify-self-center mesa:text-sm amplo:col-span-1 ${net < 0 ? "text-[#ff9a85]" : net > 0 ? "text-[#a9d6a4]" : "text-[var(--dim)]"}`}
                    >
                      {net >= 0 ? "+" : ""}
                      {fmt(net)}
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="largo:absolute largo:left-3 largo:top-3">
              <Estado
                s={s}
                speed={speed}
                paused={paused}
                compact={!wide && !!panel}
                onPause={() => setPaused((p) => !p)}
                onSpeed={() => setSpeed((v) => (v === 1 ? 2 : v === 2 ? 4 : 1))}
              />
            </div>
          </header>

          {/* câmera, som e gráficos */}
          <div
            className={`chapa absolute z-10 overflow-hidden largo:bottom-3 largo:left-3 largo:right-auto largo:top-auto largo:flex largo:translate-y-0 largo:flex-row ${panel ? "hidden" : "right-2 top-1/2 flex -translate-y-1/2 flex-col"}`}
          >
            {[
              { label: "Aproximar câmera", icon: Plus, fn: () => controlsRef.current?.zoom(0.8) },
              { label: "Afastar câmera", icon: Minus, fn: () => controlsRef.current?.zoom(1.25) },
              // no toque, girar é só arrastar: a coluna fica menor
              {
                label: "Girar câmera para a esquerda",
                icon: RotateCcw,
                fn: () => controlsRef.current?.rotate(0.55),
                wideOnly: true,
              },
              {
                label: "Girar câmera para a direita",
                icon: RotateCw,
                fn: () => controlsRef.current?.rotate(-0.55),
                wideOnly: true,
              },
              { label: "Centralizar câmera", icon: LocateFixed, fn: () => controlsRef.current?.reset() },
              {
                label: soundOn ? "Desligar sons" : "Ligar sons",
                icon: soundOn ? Volume2 : VolumeX,
                fn: () => {
                  storageSet("uc-sound", soundOn ? "off" : "on");
                  setSoundOn(!soundOn);
                },
              },
              {
                label: `Qualidade gráfica: ${graphics === "auto" ? "automática" : graphics === "alto" ? "alta" : "econômica"}`,
                icon: Gauge,
                fn: cycleGraphics,
              },
            ].map(({ label, icon: Icon, fn, wideOnly }) => (
              <button
                key={label}
                type="button"
                aria-label={label}
                title={label}
                onClick={fn}
                className={`icone-hud ${wideOnly ? "hidden mesa:grid" : ""}`}
              >
                <Icon className="h-5 w-5" />
              </button>
            ))}
          </div>

          {/* tutorial */}
          {!panel && s.tutorial < TUTORIAL.length && (
            <div className="absolute inset-x-2 bottom-24 z-20 mx-auto max-w-lg largo:bottom-5">
              <div className="abre rounded-lg bg-[var(--refletivo)] p-4 text-[#1c201f] shadow-[0_8px_28px_rgb(0_0_0/0.4)]">
                <p className="font-medium leading-snug">{TUTORIAL[s.tutorial]}</p>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    className={`${amberBtn} !py-1.5`}
                    onClick={() =>
                      act((st) => {
                        st.tutorial++;
                        return null;
                      }, "coin")
                    }
                  >
                    {s.tutorial === TUTORIAL.length - 1 ? "Começar" : "Próxima dica"}
                  </button>
                  <button
                    type="button"
                    className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-4"
                    onClick={() =>
                      act((st) => {
                        st.tutorial = 99;
                        return null;
                      }, "coin")
                    }
                  >
                    Pular dicas
                  </button>
                  <span className="ml-auto text-sm tabular-nums text-[#4d564f]">
                    {s.tutorial + 1} de {TUTORIAL.length}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* painel: gaveta à direita na tela larga, folha embaixo no celular */}
          {panel && (
            <section
              key={panel}
              aria-label={panelTitle}
              className="abre absolute inset-x-0 bottom-[4.6rem] z-30 flex max-h-[56dvh] flex-col overflow-hidden rounded-t-xl bg-[var(--asfalto)] shadow-[0_0_40px_rgb(0_0_0/0.5)] largo:inset-x-auto largo:bottom-3 largo:right-3 largo:top-[4.6rem] amplo:top-[4.25rem] largo:max-h-none largo:w-[27.25rem] largo:rounded-xl"
            >
              <div
                className="placa m-1.5 flex shrink-0 items-center justify-between !shadow-[inset_0_0_0_2px_var(--placa),inset_0_0_0_4px_var(--refletivo)] py-1.5 pl-5 pr-2"
                style={
                  secao
                    ? ({ "--placa": SECOES[secao].cor, "--refletivo": SECOES[secao].tinta } as React.CSSProperties)
                    : undefined
                }
              >
                <h2 className="font-display text-xl font-extrabold leading-tight">{panelTitle}</h2>
                <button
                  type="button"
                  aria-label="Fechar painel"
                  onClick={() => {
                    setPanel(null);
                    setSelectedPlot(null);
                    setSelectedSurvivorId(null);
                  }}
                  className="icone-hud rounded-md"
                >
                  <X className="h-6 w-6" />
                </button>
              </div>
              <div className="min-h-0 overflow-y-auto px-4 py-3 [scrollbar-color:var(--asfalto-3)_transparent]">
                <Suspense fallback={<p className="text-[var(--dim)]">Abrindo…</p>}>
                  {panel === "predio" && selectedBuilding && (
                    <BuildingPanel
                      s={s}
                      building={selectedBuilding}
                      act={act}
                      onDemolished={() => {
                        setPanel(null);
                        setSelectedPlot(null);
                      }}
                      onOpen={openFromBuilding}
                    />
                  )}
                  {panel === "predio" && !selectedBuilding && (
                    <p className="text-sm text-[var(--dim)]">Toque num prédio da cidade para ver detalhes, melhorar e reparar.</p>
                  )}
                  {panel === "cidade" && <CityPanel s={s} act={act} onSelectPlot={selectPlot} />}
                  {panel === "construir" && (
                    <BuildPanel
                      s={s}
                      selectedPlot={selectedPlot}
                      act={act}
                      onBuilt={(plot) => {
                        setSelectedPlot(plot);
                        setPanel("predio");
                      }}
                    />
                  )}
                  {panel === "morador" && selectedSurvivor && <SurvivorPanel s={s} survivorId={selectedSurvivor.id} act={act} />}
                  {panel === "morador" && !selectedSurvivor && (
                    <p className="text-sm text-[var(--dim)]">Toque num morador andando na cidade para abrir a ficha dele.</p>
                  )}
                  {panel === "pessoas" && (
                    <PeoplePanel
                      s={s}
                      act={act}
                      onOpenSurvivor={(id) => {
                        setSelectedSurvivorId(id);
                        setPanel("morador");
                      }}
                    />
                  )}
                  {panel === "comercio" && <TradePanel s={s} act={act} />}
                  {panel === "heroi" && (
                    <HeroPanel
                      key={heroTab}
                      inicial={heroTab}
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
                </Suspense>
              </div>
            </section>
          )}

          <Placas
            active={secao}
            open={wide && !!panel}
            right={wide && panel ? PANEL_W + 12 : 16}
            avisos={avisos}
            onPick={toggleSection}
          />
        </>
      )}

      {/* avisos */}
      <div
        className="pointer-events-none absolute inset-x-0 top-60 z-40 flex flex-col items-center gap-1.5 px-4 largo:top-20"
        aria-live="polite"
      >
        {paused && !title && (
          <p className="font-display rounded-md bg-[var(--accent)] px-4 py-1.5 font-bold text-[var(--on-accent)]">Jogo pausado</p>
        )}
        {toasts.map((t) => (
          <div
            key={t.id}
            className="abre max-w-md rounded-md bg-[var(--refletivo)] px-4 py-2 text-center font-semibold text-[#1c201f] shadow-lg"
          >
            {t.text}
          </div>
        ))}
      </div>

      {welcome && (
        <TelaInicial
          s={s}
          message={welcome}
          onPlay={() => {
            setWelcome(null);
            sound("dawn");
          }}
        />
      )}

      {pendingEvent && !welcome && (
        <Evento
          event={pendingEvent}
          onChoose={(i) => {
            const st = stateRef.current;
            if (!st) return;
            const result = applyEventChoice(st, i);
            if (result) pushToast(result);
            sound("coin");
            dirtyRef.current = true;
            setFrame((f) => f + 1);
          }}
        />
      )}
    </div>
  );
}
