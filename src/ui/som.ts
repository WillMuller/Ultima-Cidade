// Sons sintetizados curtinhos (sem arquivos).
let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
export type SoundKind =
  | "wave" | "dawn" | "event" | "coin" | "build" | "error" | "shot"
  // a noite
  | "breach" | "siege" | "loss" | "fall" | "raid" | "blast"
  | "gun" | "escopeta" | "besta" | "rajada" | "granada" | "head" | "kill" | "empty" | "reload" | "burn"
  // o portão
  | "knock" | "gate"
  | "fogo" | "sinalizador" | "remendo" | "sino";

export function playSound(kind: SoundKind) {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    audioCtx ??= new AC();
    const ctx = audioCtx;
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    const envelope = (at: number, dur: number, gain: number) => {
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + dur);
      g.connect(ctx.destination);
      return g;
    };
    const tone = (freq: number, at: number, dur: number, type: OscillatorType, gain = 0.05, slideTo?: number) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime + at);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + at + dur);
      osc.connect(envelope(at, dur, gain));
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + dur);
    };
    /** Chiado filtrado: pólvora, fogo, pedra caindo. */
    const noise = (at: number, dur: number, gain: number, cutoff: number, slideTo?: number, type: BiquadFilterType = "lowpass") => {
      if (!noiseBuffer) {
        noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      }
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.setValueAtTime(cutoff, ctx.currentTime + at);
      if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + at + dur);
      src.connect(f).connect(envelope(at, dur, gain));
      src.start(ctx.currentTime + at, Math.random() * 0.5);
      src.stop(ctx.currentTime + at + dur);
    };
    const gun = () => {
      noise(0, 0.16, 0.2, 4200, 500);
      tone(150, 0, 0.12, "triangle", 0.16, 48);
    };
    switch (kind) {
      case "wave":
        tone(110, 0, 0.7, "sawtooth", 0.06);
        tone(98, 0.15, 0.8, "sawtooth", 0.06);
        break;
      case "dawn":
        tone(523, 0, 0.25, "sine");
        tone(659, 0.12, 0.25, "sine");
        tone(784, 0.24, 0.4, "sine");
        break;
      case "event":
        tone(880, 0, 0.18, "triangle");
        tone(1175, 0.14, 0.3, "triangle");
        break;
      case "coin":
        tone(1320, 0, 0.1, "square", 0.025);
        tone(1760, 0.07, 0.16, "square", 0.025);
        break;
      case "build":
        tone(180, 0, 0.16, "triangle", 0.08);
        tone(240, 0.08, 0.2, "triangle", 0.07);
        break;
      case "error":
        tone(220, 0, 0.2, "square", 0.03);
        break;
      case "shot": // torres, ao longe
        tone(720, 0, 0.09, "square", 0.012, 130);
        break;
      case "breach":
        noise(0, 1.5, 0.3, 900, 70);
        tone(90, 0, 1.2, "sawtooth", 0.1, 30);
        tone(330, 0.25, 0.5, "square", 0.03, 220);
        break;
      case "siege":
        tone(740, 0, 0.13, "square", 0.04);
        tone(740, 0.2, 0.13, "square", 0.04);
        tone(988, 0.4, 0.22, "square", 0.04);
        break;
      case "loss":
        tone(311, 0, 0.7, "triangle", 0.09, 294);
        tone(233, 0.35, 1.3, "triangle", 0.09, 208);
        break;
      case "fall":
        tone(220, 0, 1.1, "sawtooth", 0.06, 165);
        tone(165, 0.7, 1.4, "sawtooth", 0.06, 110);
        tone(110, 1.5, 2.4, "sawtooth", 0.07, 55);
        break;
      case "gun":
        gun();
        break;
      case "escopeta":
        noise(0, 0.3, 0.3, 2600, 220);
        tone(95, 0, 0.2, "triangle", 0.2, 34);
        noise(0.42, 0.05, 0.08, 1900, undefined, "bandpass");
        break;
      case "besta":
        tone(260, 0, 0.09, "triangle", 0.12, 90);
        noise(0, 0.13, 0.06, 3400, 900, "bandpass");
        break;
      case "rajada":
        noise(0, 0.07, 0.12, 5200, 900);
        tone(190, 0, 0.05, "square", 0.05, 70);
        break;
      case "granada":
        tone(130, 0, 0.13, "triangle", 0.17, 60);
        noise(0, 0.16, 0.08, 900, 300);
        break;
      case "blast":
        noise(0, 0.85, 0.32, 1500, 60);
        tone(70, 0, 0.6, "sine", 0.24, 26);
        break;
      // a cabeça e a queda somam-se ao som da arma
      case "head":
        tone(1480, 0.02, 0.12, "sine", 0.06, 1100);
        break;
      case "kill":
        noise(0.05, 0.14, 0.13, 700, 160);
        tone(520, 0.04, 0.12, "triangle", 0.05, 780);
        break;
      case "raid": // buzina de caminhão na estrada, três toques
        for (const at of [0, 0.42, 0.84]) {
          tone(233, at, at > 0.8 ? 0.9 : 0.3, "sawtooth", 0.055);
          tone(277, at, at > 0.8 ? 0.9 : 0.3, "sawtooth", 0.045);
        }
        break;
      case "knock": // batida no portão de madeira
        for (const at of [0, 0.19, 0.38]) {
          tone(150, at, 0.09, "triangle", 0.16, 85);
          noise(at, 0.05, 0.09, 900, 300);
        }
        break;
      case "gate": // tranca e dobradiça
        noise(0, 0.06, 0.12, 1700, undefined, "bandpass");
        tone(320, 0.1, 0.42, "sawtooth", 0.022, 410);
        tone(120, 0.5, 0.14, "triangle", 0.12, 70);
        break;
      case "empty":
        tone(1900, 0, 0.03, "square", 0.02);
        break;
      case "reload":
        noise(0, 0.05, 0.1, 2600, undefined, "bandpass");
        noise(0.16, 0.06, 0.13, 1700, undefined, "bandpass");
        break;
      case "burn":
        noise(0, 0.18, 0.06, 1500, 400, "bandpass");
        break;
      case "fogo":
        noise(0, 0.42, 0.07, 500, 1800, "bandpass");
        noise(0.45, 0.9, 0.24, 1500, 240);
        break;
      case "sinalizador":
        tone(420, 0, 0.65, "sine", 0.06, 1900);
        noise(0.1, 0.6, 0.05, 1200, 5200, "bandpass");
        noise(0.7, 0.7, 0.12, 5200, 1200);
        break;
      case "remendo":
        for (const at of [0, 0.17, 0.34]) {
          tone(240, at, 0.08, "square", 0.05, 150);
          noise(at, 0.06, 0.1, 2400, 700);
        }
        break;
      case "sino": // parciais de um sino de igreja, duas batidas
        for (const at of [0, 0.75])
          for (const [ratio, gain, dur] of [[0.5, 0.06, 2.6], [1, 0.08, 2.1], [1.19, 0.05, 1.6], [1.56, 0.03, 1.2], [2, 0.04, 1.1], [2.66, 0.02, 0.7]] as const)
            tone(392 * ratio, at, dur, "sine", gain);
        break;
    }
  } catch {
    // sem áudio, sem problema
  }
}
