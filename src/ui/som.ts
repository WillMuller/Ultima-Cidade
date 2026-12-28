// Sons sintetizados curtinhos (sem arquivos).
let audioCtx: AudioContext | null = null;
export type SoundKind = "wave" | "dawn" | "event" | "coin" | "build" | "error" | "shot";
export function playSound(kind: SoundKind) {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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
    if (kind === "wave") {
      tone(110, 0, 0.7, "sawtooth", 0.06);
      tone(98, 0.15, 0.8, "sawtooth", 0.06);
    }
    if (kind === "dawn") {
      tone(523, 0, 0.25, "sine");
      tone(659, 0.12, 0.25, "sine");
      tone(784, 0.24, 0.4, "sine");
    }
    if (kind === "event") {
      tone(880, 0, 0.18, "triangle");
      tone(1175, 0.14, 0.3, "triangle");
    }
    if (kind === "coin") {
      tone(1320, 0, 0.1, "square", 0.025);
      tone(1760, 0.07, 0.16, "square", 0.025);
    }
    if (kind === "build") {
      tone(180, 0, 0.16, "triangle", 0.08);
      tone(240, 0.08, 0.2, "triangle", 0.07);
    }
    if (kind === "error") {
      tone(220, 0, 0.2, "square", 0.03);
    }
    if (kind === "shot") {
      tone(720, 0, 0.09, "square", 0.012, 130);
    }
  } catch {
    // sem áudio, sem problema
  }
}
