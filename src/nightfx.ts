// A noite em 3D: o líder no alto da muralha, fogo, sinalizador, marcas de
// quem está cercado, mira do fogo e escombros da brecha. A cena (City3D)
// chama estas peças a cada quadro; as regras ficam em night.ts.
import * as THREE from "three";
import { rngFrom } from "./appearance";
import { buildFigure, disposeFigure, poseLeader } from "./character";
import type { GunId } from "./arsenal";
import { FIRE_RADIUS, type Wave } from "./night";

export interface NightFxTools {
  scene: THREE.Scene;
  glow: THREE.Texture;
  puff: (x: number, y: number, z: number, n: number, color: string, speed: number, size: number, gravity?: number, alpha?: number) => void;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Menor giro (com sinal) de um ângulo até outro. */
export const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export function sprite(map: THREE.Texture, color: string, additive = true): THREE.Sprite {
  return new THREE.Sprite(
    new THREE.SpriteMaterial({
      map, color, transparent: true, opacity: 0, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }),
  );
}

// ---------- o líder ----------
export function createLeader({ scene, glow }: NightFxTools) {
  const who = { id: 7, name: "Líder", role: "guarda", hue: 212 } as const;
  let gun: GunId = "carabina";
  let fig = buildFigure(who, { leader: gun });
  scene.add(fig.group);
  const flash = sprite(glow, "#ffd98a");
  scene.add(flash);
  let angle = Math.PI / 2 + 0.34; // de dia, fica ao lado do portão
  let y = 3, phase = 0, kick = 0, flashLeft = 0, aimLeft = 0;
  const target = new THREE.Vector3(0, 0, 40);
  const muzzle = new THREE.Vector3();
  const aimYaw = () => Math.atan2(target.x - fig.group.position.x, target.z - fig.group.position.z);
  return {
    get group() { return fig.group; },
    /** Troca a arma na mão. */
    hold(id: GunId) {
      if (id === gun) return;
      gun = id;
      const old = fig;
      fig = buildFigure(who, { leader: id });
      fig.group.position.copy(old.group.position);
      fig.group.rotation.copy(old.group.rotation);
      scene.remove(old.group);
      disposeFigure(old);
      scene.add(fig.group);
    },
    /** Atira num ponto; devolve de onde a bala sai. */
    fire(at: THREE.Vector3): THREE.Vector3 {
      target.copy(at);
      aimLeft = 2.2;
      kick = 1;
      flashLeft = 0.07;
      const p = fig.group.position, yaw = aimYaw();
      muzzle.set(p.x + Math.sin(yaw) * 1.75, p.y + 1.62, p.z + Math.cos(yaw) * 1.75);
      flash.position.copy(muzzle);
      return muzzle;
    },
    /** `post`: rumo que ele deve vigiar; `place`: onde se pisa em cada ponto da muralha. */
    update(dt: number, time: number, o: { post: number; place: (angle: number) => { r: number; top: number }; night: boolean }) {
      const gap = turnTo(angle, o.post);
      const step = clamp(gap, -dt * 0.62, dt * 0.62);
      const moving = Math.abs(gap) > 0.03;
      if (moving) angle += step;
      const { r, top } = o.place(angle);
      y += (top - y) * Math.min(1, dt * 7);
      const x = Math.cos(angle) * r, z = Math.sin(angle) * r;
      fig.group.position.set(x, y, z);
      aimLeft = Math.max(0, aimLeft - dt);
      kick = Math.max(0, kick - dt * 6);
      flashLeft = Math.max(0, flashLeft - dt);
      const aiming = o.night && (aimLeft > 0 || !moving);
      if (aimLeft <= 0) target.set(Math.cos(o.post) * (r + 9), 0.9, Math.sin(o.post) * (r + 9));
      const outward = Math.atan2(Math.cos(angle), Math.sin(angle));
      const along = outward + (gap > 0 ? -Math.PI / 2 : Math.PI / 2);
      const yaw = moving && aimLeft <= 0 ? along : o.night ? aimYaw() : outward;
      fig.group.rotation.y += turnTo(fig.group.rotation.y, yaw) * Math.min(1, dt * 12);
      const flat = Math.hypot(target.x - x, target.z - z);
      phase += dt * (moving ? 11 : 2);
      poseLeader(fig, time, { phase, moving, aiming, pitch: Math.atan2(target.y - (y + 1.5), Math.max(1, flat)), kick });
      fig.group.position.y += y;
      const m = flash.material;
      m.opacity = flashLeft > 0 ? 1 : 0;
      flash.scale.setScalar(1.6 + kick * 1.2);
    },
    dispose() {
      disposeFigure(fig);
      flash.material.dispose();
    },
  };
}

// ---------- fogo ----------
/** Língua de fogo: gota alongada, clara embaixo e vermelha na ponta. */
function flameTexture(): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = 64;
  cv.height = 128;
  const g = cv.getContext("2d");
  if (g) {
    g.filter = "blur(3px)";
    for (const [k, color] of [[1, "rgba(255,74,20,0.55)"], [0.74, "rgba(255,140,36,0.8)"], [0.46, "rgba(255,226,140,0.95)"]] as const) {
      const w = 25 * k, top = 118 - 108 * k;
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(32 + 4 * k, top);
      g.bezierCurveTo(32 + w * 0.25, 118 - 62 * k, 32 + w, 118 - 48 * k, 32 + w * 0.92, 118 - 22 * k);
      g.bezierCurveTo(32 + w * 0.8, 120, 32 - w * 0.8, 120, 32 - w * 0.92, 118 - 22 * k);
      g.bezierCurveTo(32 - w, 118 - 52 * k, 32 - w * 0.1, 118 - 58 * k, 32 + 4 * k, top);
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const TONGUES = 11;

interface Blaze { id: number; x: number; z: number; age: number; left: number; glow: THREE.Sprite; low: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; scorch: THREE.Mesh; bottle: THREE.Sprite; tongues: THREE.Sprite[]; from: THREE.Vector3; emit: number; seen: boolean }
const FLIGHT = 0.5; // segundos da garrafa no ar

export function createFires({ scene, glow, puff }: NightFxTools) {
  const fires = new Map<number, Blaze>();
  const scorchGeo = new THREE.CircleGeometry(FIRE_RADIUS, 36);
  const lowGeo = new THREE.PlaneGeometry(FIRE_RADIUS * 3.1, FIRE_RADIUS * 3.1);
  const flameTex = flameTexture();
  const remove = (b: Blaze) => {
    for (const o of [b.glow, b.low, b.scorch, b.bottle, ...b.tongues]) {
      scene.remove(o);
      (o.material as THREE.Material).dispose();
    }
    fires.delete(b.id);
  };
  return {
    /** Fogos acesos e quanto cada um queimou desde o último quadro (s de jogo). */
    update(dt: number, time: number, wave: Wave | null, thrower: THREE.Vector3): { x: number; z: number; burned: number }[] {
      const out: { x: number; z: number; burned: number }[] = [];
      for (const b of fires.values()) b.seen = false;
      for (const f of wave?.gear.fires ?? []) {
        let b = fires.get(f.id);
        if (!b) {
          const scorch = new THREE.Mesh(scorchGeo, new THREE.MeshBasicMaterial({ map: glow, color: "#0d0805", transparent: true, opacity: 0, depthWrite: false }));
          scorch.rotation.x = -Math.PI / 2;
          scorch.position.set(f.x, 0.045, f.z);
          b = {
            id: f.id, x: f.x, z: f.z, age: 0, left: f.left, scorch, emit: 0, seen: true,
            glow: sprite(glow, "#ff7a24"), bottle: sprite(glow, "#ffb347"),
            // o clarão no chão é uma chapa deitada: um sprite seria cortado reto pelo terreno
            low: new THREE.Mesh(lowGeo, new THREE.MeshBasicMaterial({ map: glow, color: "#ffab3d", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })),
            from: thrower.clone().setY(thrower.y + 1.7),
            tongues: Array.from({ length: TONGUES }, (_, i) => {
              const t = sprite(flameTex, "#ffffff");
              const a = i * 2.4 + Math.random(), r = Math.sqrt((i + 0.4) / TONGUES) * FIRE_RADIUS * 0.86;
              t.position.set(f.x + Math.cos(a) * r, 0, f.z + Math.sin(a) * r);
              t.center.set(0.5, 0.06);
              return t;
            }),
          };
          b.glow.position.set(f.x, 1.7, f.z);
          b.glow.material.depthTest = false;
          b.low.rotation.x = -Math.PI / 2;
          b.low.position.set(f.x, 0.09, f.z);
          b.bottle.scale.setScalar(1.3);
          b.bottle.material.opacity = 1;
          scene.add(scorch, b.glow, b.low, b.bottle, ...b.tongues);
          fires.set(f.id, b);
        }
        b.seen = true;
        const burned = Math.max(0, b.left - f.left);
        b.left = f.left;
        if (b.age >= FLIGHT && burned > 0) out.push({ x: b.x, z: b.z, burned });
      }
      for (const b of [...fires.values()]) {
        b.age += dt;
        if (b.age < FLIGHT) {
          const k = b.age / FLIGHT;
          b.bottle.position.set(b.from.x + (b.x - b.from.x) * k, b.from.y * (1 - k) + Math.sin(k * Math.PI) * 4.5, b.from.z + (b.z - b.from.z) * k);
          continue;
        }
        if (b.bottle.material.opacity > 0) { // estourou no chão
          b.bottle.material.opacity = 0;
          puff(b.x, 0.5, b.z, 26, "#ff9a3c", 4.2, 9, 1.2);
          puff(b.x, 0.4, b.z, 14, "#ffd76b", 3.2, 6, 1.6);
        }
        const dying = b.seen ? clamp(b.left / 1.2, 0, 1) : 0;
        const grow = clamp((b.age - FLIGHT) / 0.35, 0, 1);
        const flick = 0.86 + Math.sin(time * 23 + b.id) * 0.08 + Math.sin(time * 37 + b.id * 3) * 0.06;
        const power = grow * dying;
        b.glow.material.opacity = 0.5 * power * flick;
        b.glow.scale.setScalar(FIRE_RADIUS * 3 * (0.6 + 0.4 * grow));
        b.low.material.opacity = 0.75 * power * flick;
        b.tongues.forEach((t, i) => {
          const lick = 0.72 + 0.28 * Math.sin(time * (9 + (i % 4) * 2.3) + i * 1.7) + 0.16 * Math.sin(time * 21 + i * 4);
          const size = (1.5 + ((i * 37) % 10) * 0.11) * power;
          t.scale.set(size * 0.92, size * 1.75 * lick, 1);
          t.material.opacity = Math.min(1, power * 1.4) * (0.72 + 0.28 * lick);
          t.material.rotation = Math.sin(time * 6 + i * 2) * 0.09;
        });
        const sm = b.scorch.material as THREE.MeshBasicMaterial;
        sm.opacity = b.seen ? 0.62 * grow : sm.opacity - dt * 0.12;
        b.emit += dt * 85 * power;
        for (; b.emit >= 1; b.emit--) {
          const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * FIRE_RADIUS * 0.92;
          const x = b.x + Math.cos(a) * r, z = b.z + Math.sin(a) * r;
          puff(x, 0.25, z, 1, Math.random() < 0.55 ? "#ff8a2e" : "#ffc654", 0.5, 7.5, 3.4, 0.95);
          if (Math.random() < 0.12) puff(x, 1.6, z, 1, "#3a3532", 0.4, 12, 1.8, 0.4);
        }
        if (!b.seen && sm.opacity <= 0) remove(b);
      }
      return out;
    },
    dispose() {
      for (const b of [...fires.values()]) remove(b);
      scorchGeo.dispose();
      lowGeo.dispose();
      flameTex.dispose();
    },
  };
}

// ---------- sinalizador ----------
export function createFlare({ scene, glow, puff }: NightFxTools) {
  const core = sprite(glow, "#fff3e2"), halo = sprite(glow, "#ff8f6b");
  scene.add(core, halo);
  let amount = 0, age = 0, on = false, trail = 0;
  const from = new THREE.Vector3(), over = new THREE.Vector3();
  return {
    position: core.position,
    /** Devolve a força da luz (0 a 1), para a cena clarear junto. */
    update(dt: number, time: number, wave: Wave | null, thrower: THREE.Vector3, angle: number, radius: number): number {
      const left = wave?.gear.flare ?? 0;
      if (left > 0 && !on) {
        on = true;
        age = 0;
        from.copy(thrower).setY(thrower.y + 2);
        over.set(Math.cos(angle) * (radius + 6), 24, Math.sin(angle) * (radius + 6));
      }
      if (left <= 0) on = false;
      age += dt;
      const want = on && age > 0.45 ? clamp(left / 1.5, 0, 1) : 0;
      amount += (want - amount) * Math.min(1, dt * (want > amount ? 9 : 2.5));
      if (on || amount > 0.01) {
        const k = clamp(age / 0.75, 0, 1), rise = 1 - Math.pow(1 - k, 3);
        core.position.lerpVectors(from, over, rise);
        core.position.y -= Math.max(0, age - 0.75) * 0.85; // desce devagar, no paraquedas
        core.position.x += Math.sin(time * 0.9) * 0.5 * k;
        halo.position.copy(core.position);
        const flick = 0.9 + Math.sin(time * 41) * 0.06 + Math.sin(time * 17) * 0.04;
        core.material.opacity = Math.max(on && age < 0.8 ? 0.9 : 0, amount) * flick;
        halo.material.opacity = amount * 0.75 * flick;
        core.scale.setScalar(3.2 + amount * 1.6);
        halo.scale.setScalar(17 * (0.5 + amount * 0.5));
        trail -= dt;
        if (on && trail <= 0) {
          trail = 0.05;
          puff(core.position.x, core.position.y, core.position.z, 1, "#e8b9a4", 0.35, 8, 0.4, 0.35);
        }
      } else core.material.opacity = halo.material.opacity = 0;
      return amount;
    },
    dispose() {
      core.material.dispose();
      halo.material.dispose();
    },
  };
}

// ---------- quem está cercado ----------
interface Mark { sprite: THREE.Sprite; texture: THREE.CanvasTexture; canvas: HTMLCanvasElement; key: string }

/** Losango vermelho com o nome e a vida, visível mesmo atrás dos prédios. */
export function createMarks({ scene }: NightFxTools) {
  const marks = new Map<number, Mark>();
  const draw = (m: Mark, name: string, hp: number) => {
    const g = m.canvas.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, 320, 224);
    g.save();
    g.translate(160, 74);
    g.rotate(Math.PI / 4);
    g.fillStyle = "#c93a22";
    g.strokeStyle = "#fff";
    g.lineWidth = 7;
    g.beginPath();
    g.roundRect(-44, -44, 88, 88, 9);
    g.fill();
    g.stroke();
    g.restore();
    g.fillStyle = "#fff";
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    g.font = `800 76px "Overpass Variable", system-ui, sans-serif`;
    g.fillText("!", 160, 103);
    g.font = `800 40px "Overpass Variable", system-ui, sans-serif`;
    g.lineJoin = "round";
    g.lineWidth = 10;
    g.strokeStyle = "rgba(20,10,8,0.9)";
    g.strokeText(name, 160, 176, 300);
    g.fillText(name, 160, 176, 300);
    g.fillStyle = "rgba(20,10,8,0.9)";
    g.beginPath();
    g.roundRect(80, 190, 160, 20, 10);
    g.fill();
    g.fillStyle = hp > 50 ? "#8fd18a" : hp > 25 ? "#f2a24a" : "#ff5a40";
    g.beginPath();
    g.roundRect(83, 193, Math.max(12, 154 * (hp / 100)), 14, 7);
    g.fill();
    m.texture.needsUpdate = true;
  };
  return {
    update(list: { id: number; name: string; hp: number; x: number; z: number; urgent: boolean }[], time: number, tall: boolean) {
      const seen = new Set<number>();
      for (const it of list) {
        seen.add(it.id);
        let m = marks.get(it.id);
        if (!m) {
          const canvas = document.createElement("canvas");
          canvas.width = 320;
          canvas.height = 224;
          const texture = new THREE.CanvasTexture(canvas);
          texture.colorSpace = THREE.SRGBColorSpace;
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, color: "#bdbdbd", transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, fog: false, toneMapped: false }));
          sp.center.set(0.5, 0); // cor abaixo do limite do bloom: vermelho continua vermelho
          sp.renderOrder = 20;
          scene.add(sp);
          m = { sprite: sp, texture, canvas, key: "" };
          marks.set(it.id, m);
        }
        const key = `${it.name}:${Math.ceil(it.hp / 6)}`;
        if (key !== m.key) {
          m.key = key;
          draw(m, it.name, it.hp);
        }
        const pulse = it.urgent ? 1 + Math.sin(time * 9) * 0.07 : 1;
        const size = (tall ? 0.062 : 0.078) * pulse;
        m.sprite.scale.set(size * (320 / 224), size, 1);
        m.sprite.position.set(it.x, 2.5 + Math.abs(Math.sin(time * 3.2)) * 0.22, it.z);
      }
      for (const [id, m] of marks) {
        if (seen.has(id)) continue;
        scene.remove(m.sprite);
        m.texture.dispose();
        m.sprite.material.dispose();
        marks.delete(id);
      }
    },
    dispose() {
      for (const m of marks.values()) {
        m.texture.dispose();
        m.sprite.material.dispose();
      }
      marks.clear();
    },
  };
}

// ---------- mira do fogo ----------
export function createAim({ scene }: NightFxTools) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(FIRE_RADIUS - 0.22, FIRE_RADIUS, 48),
    new THREE.MeshBasicMaterial({ color: "#ff8a2e", transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, fog: false }),
  );
  const fill = new THREE.Mesh(
    new THREE.CircleGeometry(FIRE_RADIUS, 48),
    new THREE.MeshBasicMaterial({ color: "#ff8a2e", transparent: true, opacity: 0.2, depthTest: false, depthWrite: false, fog: false }),
  );
  const g = new THREE.Group();
  g.add(ring, fill);
  g.rotation.x = -Math.PI / 2;
  g.position.y = 0.12;
  g.visible = false;
  g.renderOrder = 15;
  scene.add(g);
  return {
    show(at: { x: number; z: number } | null, time: number) {
      g.visible = !!at;
      if (!at) return;
      g.position.x = at.x;
      g.position.z = at.z;
      ring.scale.setScalar(1 + Math.sin(time * 6) * 0.03);
    },
    dispose() {
      for (const m of [ring, fill]) {
        m.geometry.dispose();
        m.material.dispose();
      }
    },
  };
}

// ---------- brecha ----------
/** Escombros onde a muralha rompeu: blocos caídos para dentro e vigas quebradas. */
export function buildRubble(stone: THREE.Material, wood: THREE.Material, angle: number, radius: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
  g.rotation.y = -angle + Math.PI / 2;
  const rnd = rngFrom(Math.round(angle * 1000) + 11);
  const blocks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), stone, 34);
  const d = new THREE.Object3D();
  for (let i = 0; i < 34; i++) {
    const side = rnd() < 0.62; // a maior parte fica nas beiradas: o meio é por onde eles passam
    const s = 0.22 + rnd() * 0.62;
    d.position.set((side ? (rnd() < 0.5 ? -1 : 1) * (1.7 + rnd() * 1.1) : (rnd() - 0.5) * 3), s * 0.32, (rnd() - 0.35) * 3.4 * (side ? 1 : 1.3));
    d.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
    d.scale.set(s * 1.3, s, s);
    d.updateMatrix();
    blocks.setMatrixAt(i, d.matrix);
  }
  blocks.castShadow = blocks.receiveShadow = true;
  g.add(blocks);
  for (let i = 0; i < 5; i++) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 1.7 + rnd() * 1.3), wood);
    beam.position.set((rnd() - 0.5) * 4.6, 0.25 + rnd() * 0.3, (rnd() - 0.5) * 2.6);
    beam.rotation.set((rnd() - 0.5) * 0.5, rnd() * 3, (rnd() - 0.5) * 0.4);
    beam.castShadow = true;
    g.add(beam);
  }
  return g;
}
