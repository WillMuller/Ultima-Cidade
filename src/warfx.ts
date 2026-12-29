// A guerra em 3D: caminhão blindado, dinamite, explosões, armas no alto das
// torres e a guarita onde os recém-chegados esperam. A cena (City3D) chama estas
// peças a cada quadro; as regras ficam em night.ts, arsenal.ts e gate.ts.
import * as THREE from "three";
import { SLOT_TOWER, towerAngle, type MountId } from "./arsenal";
import { buildFigure, disposeFigure, poseLeader, type Figure } from "./character";
import { mergeStaticChildren } from "./merge";
import { VILAS, type VilaId } from "./neighbors";
import { sprite, turnTo, type NightFxTools } from "./nightfx";

const std = (color: string, roughness = 0.85, metalness = 0, emissive?: string, glow = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...(emissive && { emissive, emissiveIntensity: glow }) });
function add(parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  o.castShadow = o.receiveShadow = true;
  parent.add(o);
  return o;
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const tube = (r: number, len: number, seg = 14, r2 = r) => new THREE.CylinderGeometry(r, r2, len, seg);
/** Cilindro deitado, com o eixo na frente (z). */
const pipe = (r: number, len: number, seg = 14, r2 = r) => tube(r, len, seg, r2).rotateX(Math.PI / 2);
function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh || o instanceof THREE.Sprite)) return;
    if (o instanceof THREE.Mesh) o.geometry.dispose();
    const m = o.material as THREE.Material;
    if (!m.userData.shared) m.dispose();
  });
}

// ---------- caminhão blindado ----------
export interface Truck {
  fig: Figure;
  wheels: THREE.Object3D[];
  lights: THREE.Sprite[];
  gunner: Figure;
}
/** Caminhão com limpa-trilhos, chapas soldadas e um atirador na caçamba. */
export function buildTruck(vila: VilaId, glow: THREE.Texture): Truck {
  const group = new THREE.Group(), body = new THREE.Group();
  const rust = std("#7a4427", 0.9, 0.25), plate = std("#6b6a63", 0.6, 0.55), dark = std("#23221f", 0.9), steel = std("#8b8f8d", 0.4, 0.75), accent = std(VILAS[vila].color, 0.8);
  accent.side = THREE.DoubleSide;
  add(body, box(1.9, 0.34, 5.1), dark, 0, 0.78, -0.1);
  add(body, box(2.05, 1.3, 1.55), rust, 0, 1.6, 0.75);
  add(body, box(1.85, 0.75, 1.05), rust, 0, 1.3, 1.95);
  add(body, box(1.6, 0.13, 0.05), dark, 0, 1.95, 1.55); // fresta do para-brisa
  add(body, box(1.95, 0.5, 0.09), plate, 0, 2.22, 1.56, -0.12);
  add(body, box(1.95, 0.42, 0.09), plate, 0, 1.68, 1.58, 0.1);
  for (const sx of [-1, 1]) {
    add(body, box(0.08, 0.95, 1.4), plate, sx * 1.07, 1.55, 0.75, 0, 0, sx * 0.05);
    add(body, box(0.1, 0.95, 2.35), sx > 0 ? plate : rust, sx * 1.05, 1.5, -1.45, 0, 0, sx * -0.06);
    add(body, box(0.09, 0.5, 1.1), sx > 0 ? rust : plate, sx * 1.12, 1.95, -1.1, 0.06);
    // limpa-trilhos em cunha
    add(body, box(1.35, 0.95, 0.12), steel, sx * 0.55, 0.78, 2.92, -0.12, sx * 0.62, 0);
    for (let i = 0; i < 3; i++) add(body, new THREE.ConeGeometry(0.07, 0.42, 7), steel, sx * (0.25 + i * 0.36), 0.95, 3.2 - i * 0.24, Math.PI / 2, 0, -sx * 0.5);
    add(body, tube(0.05, 1.5, 8), steel, sx * 1.12, 2.3, -0.12); // escapamentos
  }
  add(body, box(2.1, 0.9, 0.1), rust, 0, 1.5, -2.6);
  add(body, box(2.0, 0.1, 2.5), dark, 0, 1.0, -1.4);
  add(body, tube(0.03, 1.9, 6), steel, -0.85, 2.9, -2.45);
  add(body, new THREE.PlaneGeometry(0.95, 0.55), accent, -0.36, 3.5, -2.45);
  const lens = std("#fff2c4", 0.3, 0, "#ffe6a0", 2.4);
  const lights: THREE.Sprite[] = [];
  for (const sx of [-1, 1]) {
    add(body, pipe(0.15, 0.1), lens, sx * 0.68, 1.42, 2.5);
    const halo = sprite(glow, "#ffe0a0");
    halo.position.set(sx * 0.68, 1.42, 2.75);
    halo.scale.setScalar(2.1);
    halo.material.opacity = 0.75;
    lights.push(halo);
    group.add(halo);
  }
  mergeStaticChildren(body);
  group.add(body);
  const wheels: THREE.Object3D[] = [];
  const tyre = std("#191919", 0.95), hub = std("#7d7469", 0.6, 0.5);
  for (const sx of [-1, 1]) for (const z of [1.75, -0.95, -2.05]) {
    const w = new THREE.Group();
    w.position.set(sx * 0.98, 0.52, z);
    add(w, tube(0.52, 0.36, 18).rotateZ(Math.PI / 2), tyre, 0, 0, 0);
    add(w, tube(0.2, 0.38, 8).rotateZ(Math.PI / 2), hub, 0, 0, 0);
    wheels.push(w);
    group.add(w);
  }
  const gunner = buildFigure(null, { raider: vila, seed: 4242 });
  gunner.group.position.set(0.2, 1.05, -1.4);
  group.add(gunner.group);
  const none = new THREE.Group();
  const fig: Figure = { group, torso: none, head: none, armL: none, armR: none, legL: none, legR: none, zombie: false, scale: 1.65 };
  return { fig, wheels, lights, gunner };
}
export function rollTruck(t: Truck, dt: number, time: number, speed: number, firing: boolean) {
  for (const w of t.wheels) w.rotation.x += (speed * dt) / 0.52;
  poseLeader(t.gunner, time, { phase: 0, moving: false, aiming: true, pitch: 0.1, kick: firing ? 0.6 : 0 });
  t.gunner.group.position.y += 1.05;
  t.fig.group.position.y = Math.abs(speed) > 0.2 ? Math.abs(Math.sin(time * 17)) * 0.035 : 0;
}
/** Destruído: apaga os faróis e escurece. */
export function wreckTruck(t: Truck) {
  for (const l of t.lights) l.visible = false;
  t.gunner.group.visible = false;
  t.fig.group.traverse((o) => {
    if (o instanceof THREE.Mesh && !(o.material as THREE.Material).userData.shared) {
      const m = o.material as THREE.MeshStandardMaterial;
      m.color.multiplyScalar(0.28);
      m.emissiveIntensity = 0;
    }
  });
}
export function disposeTruck(t: Truck) {
  t.gunner.group.removeFromParent();
  disposeFigure(t.gunner);
  disposeTree(t.fig.group);
}

/** Fardo de dinamite para prender no peito do arrombador. */
export function buildDynamite(glow: THREE.Texture): { group: THREE.Group; spark: THREE.Sprite } {
  const group = new THREE.Group();
  const red = std("#c22f1f", 0.7, 0, "#c22f1f", 0.55), tape = std("#1f1d1b", 0.9), cord = std("#e8dcc0", 0.9);
  for (let i = 0; i < 6; i++) add(group, tube(0.062, 0.46, 10), red, ((i % 3) - 1) * 0.13, 0, i < 3 ? 0.06 : -0.06);
  add(group, box(0.42, 0.09, 0.28), tape, 0, 0.09, 0);
  add(group, box(0.42, 0.09, 0.28), tape, 0, -0.1, 0);
  add(group, tube(0.012, 0.3, 6), cord, 0.05, 0.36, 0, 0, 0, -0.4);
  mergeStaticChildren(group);
  const spark = sprite(glow, "#ff5a2a");
  spark.position.set(0.12, 0.5, 0);
  group.add(spark);
  return { group, spark };
}

// ---------- explosões ----------
interface Boom { flash: THREE.Sprite; core: THREE.Sprite; ring: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; age: number; size: number }
interface Shell { mesh: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; age: number; secs: number; high: number; hit: () => void }
export function createBlasts({ scene, glow, puff }: NightFxTools) {
  const booms: Boom[] = [], shells: Shell[] = [];
  const ringGeo = new THREE.RingGeometry(0.82, 1, 40), shellGeo = new THREE.SphereGeometry(0.13, 10, 8), shellMat = std("#2a2f22", 0.6, 0.3, "#ff8a3c", 0.5);
  const drop = (b: Boom) => {
    for (const o of [b.flash, b.core, b.ring]) {
      scene.remove(o);
      (o.material as THREE.Material).dispose();
    }
  };
  return {
    /** Estouro no lugar, com clarão, onda no chão, fumaça e brasas. `size` 1 = granada. */
    boom(x: number, y: number, z: number, size = 1) {
      const flash = sprite(glow, "#ff9a3c"), core = sprite(glow, "#fff0c8");
      flash.position.set(x, y + 0.5 * size, z);
      core.position.copy(flash.position);
      flash.material.depthTest = false;
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: "#ffcf8a", transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, 0.12, z);
      scene.add(flash, core, ring);
      booms.push({ flash, core, ring, age: 0, size });
      puff(x, y + 0.4, z, Math.round(20 * size), "#ff9a3c", 4.6 * Math.sqrt(size), 9 * size, 1.4);
      puff(x, y + 0.3, z, Math.round(12 * size), "#ffd76b", 3.4, 6, 1.8);
      puff(x, y + 0.6, z, Math.round(16 * size), "#4a443e", 2.3 * size, 17 * size, 0.9, 0.55);
      puff(x, 0.3, z, Math.round(10 * size), "#8a7452", 3.4, 10, -3, 0.8);
    },
    /** Granada ou bala de canhão no ar; `hit` acontece quando cai. */
    lob(from: THREE.Vector3, to: THREE.Vector3, secs: number, high: number, hit: () => void) {
      const mesh = new THREE.Mesh(shellGeo, shellMat);
      mesh.position.copy(from);
      scene.add(mesh);
      shells.push({ mesh, from: from.clone(), to: to.clone(), age: 0, secs, high, hit });
    },
    update(dt: number) {
      for (let i = shells.length - 1; i >= 0; i--) {
        const s = shells[i]!;
        s.age += dt;
        const k = Math.min(1, s.age / s.secs);
        s.mesh.position.lerpVectors(s.from, s.to, k);
        s.mesh.position.y += Math.sin(k * Math.PI) * s.high;
        if (Math.random() < dt * 40) puff(s.mesh.position.x, s.mesh.position.y, s.mesh.position.z, 1, "#b8ada0", 0.2, 5, 0.3, 0.4);
        if (k >= 1) {
          scene.remove(s.mesh);
          shells.splice(i, 1);
          s.hit();
        }
      }
      for (let i = booms.length - 1; i >= 0; i--) {
        const b = booms[i]!;
        b.age += dt;
        const k = b.age / 0.5;
        if (k >= 1) {
          drop(b);
          booms.splice(i, 1);
          continue;
        }
        const out = 1 - Math.pow(1 - k, 3);
        b.flash.scale.setScalar(b.size * (3 + out * 5));
        b.flash.material.opacity = Math.pow(1 - k, 1.6) * 0.95;
        b.core.scale.setScalar(b.size * (2.4 + out * 1.4));
        b.core.material.opacity = Math.max(0, 1 - k * 2.4);
        b.ring.scale.setScalar(0.4 + out * 3.1 * b.size);
        b.ring.material.opacity = (1 - k) * 0.7;
      }
    },
    dispose() {
      for (const b of booms) drop(b);
      for (const s of shells) scene.remove(s.mesh);
      ringGeo.dispose();
      shellGeo.dispose();
      shellMat.dispose();
    },
  };
}

// ---------- armas nas torres da muralha ----------

const HEAD_Y = 0.82; // altura do eixo da arma acima da plataforma
interface Gunpost { slot: number; id: MountId; group: THREE.Group; head: THREE.Group; tip: THREE.Object3D; flash: THREE.Sprite; beam: THREE.Mesh | null; kick: number; heat: number; aimFor: number; at: THREE.Vector3; timer: number }

/** Facho do holofote: claro na lâmpada, some no fim. */
function beamTexture(): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = 4;
  cv.height = 128;
  const g = cv.getContext("2d");
  if (g) {
    const k = g.createLinearGradient(0, 0, 0, 128);
    k.addColorStop(0, "rgba(255,255,255,0.95)");
    k.addColorStop(0.4, "rgba(255,255,255,0.35)");
    k.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = k;
    g.fillRect(0, 0, 4, 128);
  }
  return new THREE.CanvasTexture(cv);
}

export function createMounts({ scene, glow, puff }: NightFxTools) {
  let posts: Gunpost[] = [], sig = "", beamTex: THREE.CanvasTexture | null = null;
  const muzzle = new THREE.Vector3();
  const build = (slot: number, id: MountId, level: number): Gunpost => {
    const group = new THREE.Group(), base = new THREE.Group(), head = new THREE.Group(), tip = new THREE.Object3D();
    const steel = std("#76808a", 0.4, 0.75), dark = std("#2c3134", 0.55, 0.5), wood = std("#6b4a2c", 0.9), sand = std("#9a8a66", 0.98);
    head.position.y = HEAD_Y;
    let beam: THREE.Mesh | null = null;
    if (id === "ninho") {
      for (const [y, r] of [[0.14, 0.8], [0.36, 0.76]] as const) add(base, new THREE.TorusGeometry(r, 0.15, 7, 14), sand, 0, y, 0, Math.PI / 2);
      add(base, tube(0.07, 0.5, 8), dark, 0, 0.45, 0);
      add(head, box(0.2, 0.22, 0.62), dark, 0, 0, 0);
      const guns = level >= 7 ? [[-0.12, 0.08], [0.12, 0.08], [-0.12, -0.08], [0.12, -0.08]] : level >= 4 ? [[-0.1, 0], [0.1, 0]] : [[0, 0]];
      for (const [x = 0, y = 0] of guns) {
        add(head, pipe(0.055, 0.5, 10), dark, x, y, 0.52);
        add(head, pipe(0.028, 0.85, 8), steel, x, y, 0.95);
      }
      add(head, box(0.22, 0.26, 0.24), std("#4d5a3a", 0.8), 0.24, -0.04, 0.05);
      if (level >= 3) add(head, box(0.8, 0.5, 0.05), steel, 0, 0.06, 0.32, -0.12);
      tip.position.set(0, 0, 1.4);
    } else if (id === "canhao") {
      const r = Math.min(0.3, 0.17 + level * 0.016);
      add(base, box(0.9, 0.2, 1.1), wood, 0, 0.12, 0);
      for (const sx of [-1, 1]) add(base, box(0.12, 0.62, 0.7), wood, sx * 0.34, 0.42, 0);
      add(head, pipe(r, 1.7, 16, r * 1.25), dark, 0, 0, 0.38);
      for (const z of [-0.3, 0.35, 1.05]) add(head, pipe(r * 1.22, 0.1, 16), steel, 0, 0, z);
      add(head, new THREE.SphereGeometry(r * 1.2, 12, 10), dark, 0, 0, -0.5);
      tip.position.set(0, 0, 1.35);
    } else if (id === "holofote") {
      add(base, tube(0.12, 0.5, 10, 0.3), dark, 0, 0.25, 0);
      for (const sx of [-1, 1]) add(head, box(0.06, 0.5, 0.12), steel, sx * 0.5, -0.1, 0);
      add(head, pipe(0.46, 0.5, 20, 0.34), dark, 0, 0, 0);
      add(head, pipe(0.4, 0.05, 20), std("#f3f8ff", 0.2, 0, "#e6f0ff", 2.6), 0, 0, 0.25);
      beamTex ??= beamTexture();
      const geo = new THREE.CylinderGeometry(0.16, 1, 1, 22, 1, true).translate(0, -0.5, 0).rotateX(-Math.PI / 2);
      beam = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: beamTex, color: "#dfeaff", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
      beam.position.z = 0.28;
      beam.renderOrder = 7;
      head.add(beam);
      tip.position.set(0, 0, 0.3);
    } else {
      const coil = std("#b5703a", 0.35, 0.8), ball = std("#cfe6ff", 0.2, 0.4, "#58a8ff", 1.6);
      add(base, tube(0.4, 0.2, 14), dark, 0, 0.1, 0);
      add(base, tube(0.12, 1.1, 10), dark, 0, 0.7, 0);
      for (let i = 0; i < 5; i++) add(base, new THREE.TorusGeometry(0.26 - i * 0.02, 0.045, 7, 18), coil, 0, 0.34 + i * 0.16, 0, Math.PI / 2);
      add(head, new THREE.SphereGeometry(0.24, 16, 12), ball, 0, 0.66, 0);
      tip.position.set(0, 0.66, 0);
    }
    head.scale.setScalar(id === "ninho" ? 1.5 : id === "canhao" ? 1.25 : 1);
    mergeStaticChildren(base);
    mergeStaticChildren(head, new Set(beam ? [beam] : []));
    head.add(tip);
    group.add(base, head);
    const flash = sprite(glow, id === "cerca" ? "#8cc6ff" : "#ffd98a");
    scene.add(group, flash);
    return { slot, id, group, head, tip, flash, beam, kick: 0, heat: 0, aimFor: 0, at: new THREE.Vector3(), timer: Math.random() * 2 };
  };
  const drop = (p: Gunpost) => {
    scene.remove(p.group, p.flash);
    disposeTree(p.group);
    p.flash.material.dispose();
  };
  return {
    get posts() { return posts; },
    /** Aponta e dispara; devolve de onde o tiro sai. */
    fire(p: Gunpost, at: THREE.Vector3): THREE.Vector3 {
      p.at.copy(at);
      p.aimFor = 1.6;
      p.kick = 1;
      p.heat = 0.08;
      p.tip.getWorldPosition(muzzle);
      return muzzle;
    },
    /** Vira devagar para um alvo sem atirar (holofote). */
    follow(p: Gunpost, at: THREE.Vector3) {
      p.at.lerp(at, 0.06);
      p.aimFor = 1;
    },
    update(dt: number, o: { list: { slot: number; id: MountId; level: number }[]; radius: number; top: number; night: number; hidden: (angle: number) => boolean }) {
      const next = o.list.map((m) => `${m.slot}${m.id}${m.level}`).join();
      if (next !== sig) {
        sig = next;
        for (const p of posts) drop(p);
        posts = o.list.map((m) => build(m.slot, m.id, m.level));
      }
      for (const p of posts) {
        const a = towerAngle(SLOT_TOWER[p.slot] ?? 0);
        p.group.visible = !o.hidden(a);
        p.group.position.set(Math.cos(a) * o.radius, o.top, Math.sin(a) * o.radius);
        p.aimFor = Math.max(0, p.aimFor - dt);
        p.kick = Math.max(0, p.kick - dt * 5);
        p.heat = Math.max(0, p.heat - dt);
        if (p.aimFor <= 0 && p.id !== "holofote") p.at.set(Math.cos(a) * (o.radius + 14), 1, Math.sin(a) * (o.radius + 14));
        if (p.id === "cerca") {
          p.flash.material.opacity = o.night * (0.35 + Math.random() * 0.4);
          p.flash.scale.setScalar(1.5 + Math.random() * 0.5);
          p.flash.position.set(p.group.position.x, o.top + 1.4, p.group.position.z);
          continue;
        }
        const dx = p.at.x - p.group.position.x, dz = p.at.z - p.group.position.z, dy = p.at.y - (o.top + HEAD_Y), flat = Math.hypot(dx, dz) || 1;
        p.head.rotation.order = "YXZ";
        p.head.rotation.y += turnTo(p.head.rotation.y, Math.atan2(dx, dz)) * Math.min(1, dt * 8);
        p.head.rotation.x += (-Math.atan2(dy, flat) - p.head.rotation.x) * Math.min(1, dt * 8);
        p.head.position.set(0, HEAD_Y, 0); // o recuo parte sempre do lugar certo
        p.head.translateZ(-p.kick * (p.id === "canhao" ? 0.35 : 0.07));
        if (p.beam) {
          const len = Math.hypot(flat, dy) * 1.12;
          p.beam.scale.set(len * 0.15, len * 0.15, len);
          (p.beam.material as THREE.MeshBasicMaterial).opacity = o.night * 0.24;
        }
        p.flash.material.opacity = p.id === "holofote" ? o.night * 0.6 : p.heat > 0 ? 1 : 0;
        if (p.flash.material.opacity > 0) {
          p.tip.getWorldPosition(p.flash.position);
          p.flash.scale.setScalar(p.id === "canhao" ? 3.4 : p.id === "holofote" ? 2 : 1.3);
          if (p.id === "canhao" && p.kick > 0.85) puff(p.flash.position.x, p.flash.position.y, p.flash.position.z, 2, "#b9b1a6", 1.1, 13, 0.5, 0.5);
        }
      }
    },
    dispose() {
      for (const p of posts) drop(p);
      beamTex?.dispose();
    },
  };
}

// ---------- guarita ----------
function pareTexture(): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const g = cv.getContext("2d");
  if (g) {
    g.fillStyle = "#f1f3ea";
    g.fillRect(0, 0, 256, 256);
    g.beginPath();
    for (let i = 0; i < 8; i++) g.lineTo(128 + Math.cos((i + 0.5) * (Math.PI / 4)) * 121, 128 + Math.sin((i + 0.5) * (Math.PI / 4)) * 121);
    g.closePath();
    g.fillStyle = "#b3261a";
    g.fill();
    g.fillStyle = "#f1f3ea";
    g.font = `800 78px "Overpass Variable", system-ui, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("PARE", 128, 137);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
/** Posição da guarita e da fila, a partir do portão (x para o lado, z para fora). */
export const BOOTH = { x: 4.7, z: 4.1 };
export const queueSpot = (i: number) => ({ x: -2.55 - (i % 2) * 1.15, z: 2.9 + i * 1.05 });

/** Guarita com grade, cancela e a placa de PARE na beira da estrada. */
export function buildCheckpoint(glow: THREE.Texture): { group: THREE.Group; arm: THREE.Group; lamp: THREE.Sprite; bulb: THREE.MeshStandardMaterial; sign: THREE.MeshStandardMaterial } {
  const group = new THREE.Group(), fixed = new THREE.Group(), arm = new THREE.Group();
  const wall = std("#7f8a7c", 0.9), post = std("#4a4f4a", 0.7, 0.4), roof = std("#8a4a33", 0.85, 0.2), bars = std("#9aa3a0", 0.45, 0.7), floor = std("#6d6250", 0.95);
  const { x, z } = BOOTH;
  add(fixed, box(2.2, 0.12, 2.2), floor, x, 0.06, z);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(fixed, box(0.13, 2.4, 0.13), post, x + sx * 0.98, 1.25, z + sz * 0.98);
  add(fixed, box(2.0, 0.85, 0.09), wall, x, 0.52, z + 0.98);
  add(fixed, box(2.0, 0.85, 0.09), wall, x, 0.52, z - 0.98);
  add(fixed, box(0.09, 0.85, 2.0), wall, x + 0.98, 0.52, z);
  add(fixed, box(0.09, 0.85, 2.0), wall, x - 0.98, 0.52, z);
  for (let i = 1; i < 7; i++) {
    const k = -0.98 + i * 0.28;
    for (const side of [-1, 1]) {
      add(fixed, tube(0.022, 1.45, 6), bars, x + k, 1.68, z + side * 0.98);
      add(fixed, tube(0.022, 1.45, 6), bars, x + side * 0.98, 1.68, z + k);
    }
  }
  add(fixed, box(2.6, 0.1, 2.7), roof, x, 2.5, z, 0.07);
  // cancela
  add(fixed, box(0.3, 1.05, 0.3), post, x - 1.6, 0.52, z + 1.6);
  arm.position.set(x - 1.6, 1.0, z + 1.6);
  const white = std("#f1f3ea", 0.6), red = std("#c22f1f", 0.6);
  for (let i = 0; i < 9; i++) add(arm, box(0.62, 0.13, 0.08), i % 2 ? red : white, -0.35 - i * 0.62, 0, 0);
  add(arm, box(0.5, 0.26, 0.26), post, 0.35, 0, 0);
  mergeStaticChildren(arm);
  // PARE
  add(fixed, tube(0.05, 2.5, 8), bars, -4.0, 1.25, z + 1.4);
  const sign = new THREE.MeshStandardMaterial({ map: pareTexture(), roughness: 0.5, emissive: "#b3261a", emissiveIntensity: 0.08 });
  const face = add(group, new THREE.CircleGeometry(0.68, 8, Math.PI / 8), sign, -4.0, 2.55, z + 1.46, 0, 0.12);
  face.receiveShadow = false;
  add(fixed, new THREE.CylinderGeometry(0.69, 0.69, 0.05, 8).rotateY(Math.PI / 8).rotateX(Math.PI / 2), post, -4.0, 2.55, z + 1.42, 0, 0.12);
  const bulb = std("#ffe9b8", 0.3, 0, "#ffc46b", 0.2);
  add(group, new THREE.SphereGeometry(0.11, 10, 8), bulb, x - 0.6, 2.32, z).castShadow = false;
  const lamp = sprite(glow, "#ffb45e");
  lamp.position.set(x - 0.6, 2.32, z);
  lamp.scale.setScalar(2.6);
  mergeStaticChildren(fixed);
  group.add(fixed, arm, lamp);
  return { group, arm, lamp, bulb, sign };
}

/** Losango amarelo com "?" em cima de quem espera uma resposta. */
export function createBadges(scene: THREE.Scene) {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 128;
  const g = cv.getContext("2d");
  if (g) {
    g.translate(64, 64);
    g.rotate(Math.PI / 4);
    g.fillStyle = "#f6c21c";
    g.strokeStyle = "#1d1a08";
    g.lineWidth = 6;
    g.beginPath();
    g.roundRect(-39, -39, 78, 78, 9);
    g.fill();
    g.stroke();
    g.rotate(-Math.PI / 4);
    g.fillStyle = "#1d1a08";
    g.font = `800 66px "Overpass Variable", system-ui, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("?", 0, 6);
  }
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map, color: "#cfcfcf", transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, fog: false, toneMapped: false });
  const pool: THREE.Sprite[] = [];
  return {
    update(list: { x: number; y: number; z: number }[], time: number, tall: boolean) {
      while (pool.length < list.length) {
        const sp = new THREE.Sprite(material);
        sp.renderOrder = 19;
        sp.center.set(0.5, 0);
        scene.add(sp);
        pool.push(sp);
      }
      pool.forEach((sp, i) => {
        const at = list[i];
        sp.visible = !!at;
        if (!at) return;
        sp.scale.setScalar(tall ? 0.034 : 0.044);
        sp.position.set(at.x, at.y + Math.abs(Math.sin(time * 2.4 + i)) * 0.16, at.z);
      });
    },
    dispose() {
      map.dispose();
      material.dispose();
    },
  };
}
