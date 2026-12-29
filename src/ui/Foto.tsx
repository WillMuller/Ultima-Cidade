// Fotos 3D da interface, geradas uma por vez para o painel abrir na hora.
import { useEffect, useState } from "react";
import { buildingThumb, cachedBuildingThumb } from "../City3D";
import { cachedPortrait, portraitUrl } from "../character";
import { ROLE_COLOR, type BuildingType, type Survivor } from "../game";

const queue = new Set<() => void>();
let running = false;

function step() {
  // alguns milissegundos por vez: a cidade não engasga enquanto as fotos saem
  const until = performance.now() + 10;
  for (const job of queue) {
    queue.delete(job);
    job();
    if (performance.now() > until) break;
  }
  if (queue.size) setTimeout(step, 16);
  else running = false;
}

/** Põe a foto na fila; a função devolvida desiste dela (painel fechado, por exemplo). */
function enqueue(job: () => void): () => void {
  queue.add(job);
  if (!running) {
    running = true;
    setTimeout(step, 40);
  }
  return () => {
    queue.delete(job);
  };
}

function usePhoto(key: string, cached: () => string | null, make: () => string | null): string | null {
  const [made, setMade] = useState<{ key: string; url: string | null } | null>(null);
  useEffect(() => {
    if (cached()) return;
    return enqueue(() => setMade({ key, url: make() }));
    // a chave resume tudo o que muda a foto
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return cached() ?? (made?.key === key ? made.url : null);
}

export function FotoPredio({ type, level = 1, className }: { type: BuildingType; level?: number; className: string }) {
  const url = usePhoto(
    `${type}:${level}`,
    () => cachedBuildingThumb(type, level),
    () => buildingThumb(type, level),
  );
  return (
    <span className={`block shrink-0 overflow-hidden rounded-md bg-[#4a564d] ${className}`}>
      {url && <img src={url} alt="" className="h-full w-full object-contain" />}
    </span>
  );
}

export function FotoMorador({ sv, className, perto = false }: { sv: Survivor; className: string; perto?: boolean }) {
  const url = usePhoto(
    `${sv.id}:${sv.name}:${sv.role}:${perto}`,
    () => cachedPortrait(sv, perto),
    () => portraitUrl(sv, perto),
  );
  return (
    <span
      className={`font-display relative grid shrink-0 place-items-center overflow-hidden rounded-md text-2xl font-extrabold ${className}`}
      style={{ background: `hsl(${sv.hue} 30% 30%)` }}
    >
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <span aria-hidden>{sv.name.slice(0, 1)}</span>}
      <span aria-hidden className="absolute inset-x-0 bottom-0 h-1" style={{ background: ROLE_COLOR[sv.role] }} />
    </span>
  );
}
