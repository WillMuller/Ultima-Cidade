// fastnoise-lite não publica tipos; declaramos só o que o jogo usa.
declare module "fastnoise-lite" {
  export default class FastNoiseLite {
    static NoiseType: { OpenSimplex2: number; Perlin: number; Value: number; Cellular: number };
    static FractalType: { None: number; FBm: number; Ridged: number; PingPong: number };
    constructor(seed?: number);
    SetSeed(seed: number): void;
    SetFrequency(frequency: number): void;
    SetNoiseType(noiseType: number): void;
    SetFractalType(fractalType: number): void;
    SetFractalOctaves(octaves: number): void;
    GetNoise(x: number, y: number): number;
  }
}

