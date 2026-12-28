// Movimento dos moradores: contornar prédios sem atravessar paredes.

export interface Obstacle {
  x: number;
  z: number;
  r: number;
}

/** Empurra um destino que caiu dentro de um prédio para a calçada mais próxima. */
export function freeSpot(x: number, z: number, obstacles: Obstacle[]): { x: number; z: number } {
  for (let pass = 0; pass < 6; pass++) {
    let clear = true;
    for (const o of obstacles) {
      const ex = x - o.x,
        ez = z - o.z;
      const d = Math.hypot(ex, ez);
      if (d >= o.r) continue;
      clear = false;
      const k = (o.r + 0.05) / (d || 1);
      x = o.x + (d ? ex : 1) * k;
      z = o.z + ez * k;
    }
    if (clear) break;
  }
  return { x, z };
}

/** Direção (unitária) para ir de (x, z) até (tx, tz) contornando círculos. */
export function steerAround(x: number, z: number, tx: number, tz: number, obstacles: Obstacle[]): { vx: number; vz: number } {
  const dx = tx - x,
    dz = tz - z;
  const dist = Math.hypot(dx, dz) || 1;
  let vx = dx / dist,
    vz = dz / dist;
  for (const o of obstacles) {
    const ex = x - o.x,
      ez = z - o.z;
    const d = Math.hypot(ex, ez);
    if (d >= o.r || d < 0.01) continue;
    // destino colado neste prédio: o círculo encolhe até deixar o destino de fora
    const r = Math.min(o.r, Math.hypot(tx - o.x, tz - o.z) - 0.05);
    if (d >= r) continue;
    const nx = ex / d,
      nz = ez / d;
    const into = vx * nx + vz * nz;
    if (into < 0) {
      // tira o avanço contra a parede e desliza pelo lado mais curto
      vx -= into * nx;
      vz -= into * nz;
      const side = vz * nx - vx * nz >= 0 ? 1 : -1;
      vx -= nz * side * 0.7;
      vz += nx * side * 0.7;
    }
    vx += nx * (r - d) * 1.6;
    vz += nz * (r - d) * 1.6;
  }
  const len = Math.hypot(vx, vz) || 1;
  return { vx: vx / len, vz: vz / len };
}
