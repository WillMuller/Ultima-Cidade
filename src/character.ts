// Miniaturas 3D dos personagens: cada morador tem aparência própria e
// determinística (mesma pessoa = mesma cara sempre), sorteada a partir do
// id/nome — tom de pele, cabelo, barba, corpo, roupa e o acessório da
// profissão. Zumbis e o Colosso usam a mesma base com visual apodrecido.
// O retrato do painel de Pessoas é renderizado da própria miniatura 3D.
import * as THREE from "three";
import { mergeAny } from "./merge";
import { BOOTS, PANTS, appearanceFor, hashSeed, rngFrom, type Appearance } from "./appearance";
import type { GunId } from "./arsenal";
import { ROLE_COLOR, type Role, type Survivor } from "./game";
import { VILAS, type VilaId } from "./neighbors";

export interface Figure {
  group: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  zombie: boolean;
  scale: number;
}

const mat = (color: string, rough = 0.85, metal = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

function mesh(geo: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = false;
  return m;
}

/** Cápsula pendurada a partir do pivô (ombro/quadril): cresce para baixo. */
function limb(r: number, len: number, material: THREE.Material): THREE.Mesh {
  const m = mesh(new THREE.CapsuleGeometry(r, len, 4, 10), material, 0, -(len / 2 + r * 0.6), 0);
  return m;
}

function buildHair(head: THREE.Group, app: Appearance, hairMat: THREE.Material, zombie: boolean) {
  const style = zombie ? (app.hairStyle % 3) : app.hairStyle;
  // calota por fora do crânio, inclinada para trás: testa livre, nuca coberta
  const cap = (sy = 1, y = 0.092, z = -0.018) => {
    const m = mesh(new THREE.SphereGeometry(0.222, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.53), hairMat, 0, y, z);
    m.scale.set(0.97, 1.06 * sy, 1.03);
    m.rotation.x = -0.46;
    head.add(m);
    return m;
  };
  switch (style) {
    case 0: cap(); break;
    case 1: { // longo
      cap(1.06);
      const back = mesh(new THREE.CapsuleGeometry(0.155, 0.34, 4, 12), hairMat, 0, -0.22, -0.14);
      back.scale.set(1.05, 1, 0.62);
      head.add(back);
      for (const sx of [-1, 1]) {
        const side = mesh(new THREE.CapsuleGeometry(0.062, 0.3, 4, 8), hairMat, sx * 0.185, -0.2, -0.03);
        head.add(side);
      }
      break;
    }
    case 2: // coque
      cap();
      head.add(mesh(new THREE.SphereGeometry(0.095, 14, 10), hairMat, 0, 0.21, -0.13));
      break;
    case 3: { // moicano
      const m = mesh(new THREE.BoxGeometry(0.055, 0.2, 0.4), hairMat, 0, 0.22, -0.02);
      m.rotation.x = -0.1;
      head.add(m);
      break;
    }
    case 4: break; // careca
    case 5: { // cacheado: bolinhas
      const rnd = rngFrom(hashSeed(app.hair + app.skin));
      for (let i = 0; i < 16; i++) {
        const a = rnd() * Math.PI * 2;
        const e = rnd() * 0.95;
        const r = 0.19;
        head.add(mesh(
          new THREE.SphereGeometry(0.062 + rnd() * 0.035, 10, 8), hairMat,
          Math.cos(a) * Math.sin(e) * r, Math.cos(e) * r + 0.045, Math.sin(a) * Math.sin(e) * r - 0.02,
        ));
      }
      break;
    }
    case 6: // rabo de cavalo
      cap();
      {
        const tail = mesh(new THREE.CapsuleGeometry(0.07, 0.34, 4, 10), hairMat, 0, -0.14, -0.24);
        tail.rotation.x = 0.34;
        head.add(tail);
      }
      break;
    default: // raspado com topete
      cap(0.72, 0.085, -0.01);
      break;
  }
  if (app.beard && !zombie) {
    const beard = mesh(new THREE.SphereGeometry(0.17, 16, 12), hairMat, 0, -0.13, 0.055);
    beard.scale.set(0.92, 0.82, 0.85);
    head.add(beard);
  }
}

function roleGear(
  role: Role, torso: THREE.Group, head: THREE.Group, armR: THREE.Group, app: Appearance, gear = 1,
) {
  const accent = mat(ROLE_COLOR[role], 0.7);
  const dark = mat("#2e2a26", 0.8);
  const steel = mat("#9aa6b2", 0.35, 0.85);
  const wood = mat("#7a5a38", 0.9);
  switch (role) {
    case "fazendeiro": {
      const straw = mat("#d9b96a", 0.95);
      const brim = mesh(new THREE.CylinderGeometry(0.34, 0.36, 0.035, 20), straw, 0, 0.14, 0);
      const top = mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.16, 16), straw, 0, 0.22, 0);
      head.add(brim, top);
      const basket = mesh(new THREE.CylinderGeometry(0.17, 0.13, 0.22, 12, 1, true), wood, 0.06, -0.78, 0.1);
      armR.add(basket);
      break;
    }
    case "lenhador": {
      const beanie = mesh(new THREE.SphereGeometry(0.225, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), accent, 0, 0.07, -0.01);
      beanie.scale.set(1, 0.92, 1.02);
      head.add(beanie);
      const axe = new THREE.Group();
      axe.position.set(0, -0.72, 0.04);
      axe.rotation.z = 0.5;
      const handle = mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.72, 8), wood, 0, 0.1, 0);
      const blade = mesh(new THREE.BoxGeometry(0.05, 0.2, 0.26), steel, 0, 0.42, 0.1);
      axe.add(handle, blade);
      armR.add(axe);
      break;
    }
    case "ferreiro": {
      const band = mesh(new THREE.TorusGeometry(0.2, 0.045, 8, 20), mat("#8a3030", 0.85), 0, 0.1, 0);
      band.rotation.x = Math.PI / 2 - 0.18;
      head.add(band);
      const apron = mesh(new THREE.BoxGeometry(0.42, 0.62, 0.05), mat("#4c3826", 0.95), 0, -0.08, 0.21);
      apron.rotation.x = 0.06;
      torso.add(apron);
      const hammer = new THREE.Group();
      hammer.position.set(0, -0.72, 0.03);
      hammer.rotation.z = -0.4;
      hammer.add(mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.5, 8), wood, 0, 0.08, 0));
      hammer.add(mesh(new THREE.BoxGeometry(0.11, 0.13, 0.24), steel, 0, 0.36, 0));
      armR.add(hammer);
      break;
    }
    case "engenheiro": {
      const helmet = mesh(new THREE.SphereGeometry(0.235, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), mat("#f2b63c", 0.45), 0, 0.075, 0);
      const brim = mesh(new THREE.CylinderGeometry(0.27, 0.28, 0.03, 20), mat("#f2b63c", 0.45), 0, 0.09, 0.02);
      head.add(helmet, brim);
      const belt = mesh(new THREE.TorusGeometry(0.27, 0.05, 8, 20), dark, 0, -0.34, 0);
      belt.rotation.x = Math.PI / 2;
      belt.scale.set(1, 1, 0.8);
      torso.add(belt);
      torso.add(mesh(new THREE.BoxGeometry(0.16, 0.2, 0.09), accent, 0.24, -0.42, 0.12));
      const wrench = mesh(new THREE.BoxGeometry(0.05, 0.34, 0.05), steel, 0, -0.8, 0.05);
      wrench.rotation.z = 0.35;
      armR.add(wrench);
      break;
    }
    case "medico": {
      const coat = mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.78, 16, 1, true), mat("#e8ecf0", 0.8), 0, -0.1, 0);
      coat.scale.set(app.build, 1, 0.82);
      torso.add(coat);
      const crossMat = mat("#c23b3b", 0.6);
      torso.add(mesh(new THREE.BoxGeometry(0.07, 0.2, 0.03), crossMat, 0.14, 0.14, 0.27));
      torso.add(mesh(new THREE.BoxGeometry(0.2, 0.07, 0.03), crossMat, 0.14, 0.14, 0.27));
      const bag = mesh(new THREE.BoxGeometry(0.34, 0.26, 0.16), mat("#7a3a34", 0.8), 0.02, -0.86, 0.06);
      armR.add(bag);
      break;
    }
    case "comerciante": {
      const vest = mesh(new THREE.CylinderGeometry(0.305, 0.34, 0.55, 16, 1, true), mat("#5d4630", 0.9), 0, 0.02, 0);
      vest.scale.set(app.build, 1, 0.82);
      torso.add(vest);
      const satchel = mesh(new THREE.BoxGeometry(0.3, 0.34, 0.13), mat("#8a6844", 0.9), -0.34, -0.38, 0.08);
      satchel.rotation.z = 0.1;
      torso.add(satchel);
      const strap = mesh(new THREE.BoxGeometry(0.07, 0.78, 0.03), dark, -0.08, 0.02, 0.27);
      strap.rotation.z = 0.55;
      torso.add(strap);
      const pouch = mesh(new THREE.SphereGeometry(0.11, 12, 10), accent, 0.26, -0.4, 0.18);
      pouch.scale.set(1, 1.15, 1);
      torso.add(pouch);
      break;
    }
    case "guarda": {
      const helmet = mesh(new THREE.SphereGeometry(0.235, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), mat("#5a6b7a", 0.4, 0.7), 0, 0.07, -0.01);
      head.add(helmet);
      head.add(mesh(new THREE.BoxGeometry(0.05, 0.16, 0.03), steel, 0, -0.02, 0.21)); // nasal
      const chest = mesh(new THREE.CylinderGeometry(0.31, 0.35, 0.5, 16, 1, true), gear >= 5 ? mat("#2e3a33", 0.9) : mat("#4a5a68", 0.45, 0.65), 0, 0.05, 0);
      chest.scale.set(app.build, 1, 0.82);
      torso.add(chest);
      if (gear >= 5) for (const sx of [-1, 1]) torso.add(mesh(new THREE.BoxGeometry(0.15, 0.17, 0.08), dark, sx * 0.13, -0.02, 0.27)); // bolsos do colete
      if (gear > 1) {
        armR.add(weapon((["besta", "carabina", "fuzil", "fuzil", "metralhadora"] as const)[gear - 2] ?? "metralhadora"));
        break;
      }
      const spear = new THREE.Group();
      spear.position.set(0, -0.7, 0.05);
      spear.add(mesh(new THREE.CylinderGeometry(0.026, 0.03, 2.1, 8), wood, 0, 0.55, 0));
      spear.add(mesh(new THREE.ConeGeometry(0.06, 0.3, 10), steel, 0, 1.72, 0));
      armR.add(spear);
      break;
    }
    case "cientista": {
      const coat = mesh(new THREE.CylinderGeometry(0.3, 0.37, 0.82, 16, 1, true), mat("#dfe3ea", 0.8), 0, -0.12, 0);
      coat.scale.set(app.build, 1, 0.82);
      torso.add(coat);
      const flask = new THREE.Group();
      flask.position.set(0, -0.78, 0.06);
      const glass = new THREE.MeshStandardMaterial({
        color: "#b46be8", roughness: 0.15, metalness: 0, transparent: true, opacity: 0.85,
        emissive: "#7a3fc0", emissiveIntensity: 0.55,
      });
      flask.add(mesh(new THREE.SphereGeometry(0.11, 14, 10), glass, 0, -0.08, 0));
      flask.add(mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.14, 10), glass, 0, 0.06, 0));
      armR.add(flask);
      break;
    }
    case "taverneiro": {
      const apron = mesh(new THREE.BoxGeometry(0.44, 0.66, 0.05), mat("#e3d9c4", 0.95), 0, -0.12, 0.21);
      apron.rotation.x = 0.06;
      torso.add(apron);
      const mug = new THREE.Group();
      mug.position.set(0, -0.78, 0.07);
      mug.add(mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.17, 14), wood, 0, 0, 0));
      const foam = mesh(new THREE.SphereGeometry(0.082, 12, 8), mat("#f4ecd8", 0.9), 0, 0.09, 0);
      foam.scale.y = 0.45;
      mug.add(foam);
      armR.add(mug);
      break;
    }
  }
}

/** Arma de mão. O cano segue o braço: com o braço erguido, aponta para a frente. */
export function weapon(id: GunId | "fuzil"): THREE.Group {
  const gun = new THREE.Group();
  gun.position.set(-0.05, -0.62, 0.05);
  const wood = mat("#5a3d22", 0.8), steel = mat("#6d7780", 0.35, 0.8), black = mat("#2b3033", 0.5, 0.5);
  const barrel = (r: number, len: number, x: number, z: number, y = -0.05 - len / 2, m = steel) =>
    gun.add(mesh(new THREE.CylinderGeometry(r, r, len, 10), m, x, y, z));
  const part = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0) => {
    const p = mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z);
    p.rotation.x = rx;
    gun.add(p);
  };
  switch (id) {
    case "carabina":
      part(wood, 0.07, 0.42, 0.13, 0, 0.18, 0.02);
      part(wood, 0.065, 0.36, 0.09, 0, -0.2, 0);
      barrel(0.03, 0.95, 0, 0.045);
      break;
    case "escopeta": // dois canos grossos e curtos
      part(wood, 0.08, 0.4, 0.15, 0, 0.18, 0);
      part(steel, 0.1, 0.16, 0.12, 0, -0.1, 0.02);
      part(wood, 0.11, 0.26, 0.09, 0, -0.32, -0.02);
      for (const sx of [-1, 1]) barrel(0.042, 0.78, sx * 0.043, 0.05);
      break;
    case "besta": {
      part(wood, 0.075, 0.95, 0.1, 0, -0.1, 0);
      const bow = mesh(new THREE.TorusGeometry(0.42, 0.028, 8, 24, Math.PI * 0.86), black, 0, -0.13, 0.05);
      bow.rotation.z = Math.PI * 1.07;
      gun.add(bow);
      part(mat("#e8e2cf", 0.7), 0.76, 0.012, 0.012, 0, -0.24, 0.06);
      barrel(0.014, 0.62, 0, 0.075, -0.36, mat("#d8c9a0", 0.8));
      break;
    }
    case "metralhadora":
      part(black, 0.1, 0.5, 0.16, 0, 0.02, 0.01);
      part(black, 0.06, 0.24, 0.1, 0, 0.36, -0.02);
      barrel(0.055, 0.34, 0, 0.03, -0.38, black);
      barrel(0.028, 0.95, 0, 0.03, -0.62);
      gun.add(mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.12, 16).rotateZ(Math.PI / 2), black, 0.08, -0.08, -0.13));
      part(mat("#c9a227", 0.4, 0.6), 0.05, 0.05, 0.2, 0.08, -0.08, -0.02);
      break;
    case "granadas":
      part(wood, 0.075, 0.36, 0.13, 0, 0.26, 0);
      barrel(0.078, 0.62, 0, 0.03, -0.42, black);
      gun.add(mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.22, 12), mat("#4d5a3a", 0.7), 0, -0.02, 0.02));
      part(steel, 0.05, 0.05, 0.2, 0, -0.24, -0.08);
      break;
    case "fuzil":
      part(black, 0.07, 0.62, 0.11, 0, 0.06, 0);
      part(black, 0.05, 0.08, 0.26, 0, -0.06, -0.14, 0.25);
      barrel(0.024, 0.92, 0, 0.03, -0.58);
      part(steel, 0.035, 0.24, 0.05, 0, 0, 0.1);
      break;
  }
  return gun;
}

const RAIDER_CLOTH: Record<VilaId, string[]> = {
  ferrugem: ["#4a2f22", "#3b3431", "#5b3a26", "#46423d"],
  luz: ["#7d5f22", "#6b5526", "#8a6a2a"],
  porto: ["#2d4a5e", "#37424a", "#24394a"],
  rodeio: ["#5a4a32", "#6b5a3d", "#4b5233"],
};
/** Saqueador: rosto coberto, a cor da vila no braço e a arma na mão. */
function raiderGear(
  vila: VilaId, torso: THREE.Group, head: THREE.Group, armL: THREE.Group, armR: THREE.Group, app: Appearance, rnd: () => number,
) {
  const accent = mat(VILAS[vila].color, 0.8), dark = mat("#26241f", 0.85), steel = mat("#7a7068", 0.45, 0.6);
  const scarf = mesh(new THREE.CylinderGeometry(0.19, 0.2, 0.17, 16, 1, true), dark, 0, -0.03, 0.012);
  scarf.scale.z = 1.04;
  head.add(scarf);
  armL.add(mesh(new THREE.CylinderGeometry(0.103, 0.1, 0.11, 12, 1, true), accent, 0, -0.17, 0));
  if (vila === "ferrugem") { // óculos de solda, ombreira de pneu e, em alguns, capacete de lata
    const hat = rnd();
    if (hat < 0.38) head.add(mesh(new THREE.CylinderGeometry(0.19, 0.245, 0.2, 14), mat("#80624a", 0.55, 0.5), 0, 0.23, -0.01));
    else if (hat < 0.62) head.add(mesh(new THREE.BoxGeometry(0.055, 0.2, 0.4), accent, 0, 0.25, -0.02));
    for (const sx of [-1, 1]) head.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 12).rotateX(Math.PI / 2), steel, sx * 0.075, 0.115, 0.19));
    head.add(mesh(new THREE.CylinderGeometry(0.215, 0.215, 0.05, 18, 1, true), dark, 0, 0.115, 0));
    const tyre = mesh(new THREE.TorusGeometry(0.17, 0.07, 8, 18), mat("#1d1d1d", 0.95), rnd() < 0.5 ? -0.36 : 0.36, 0.66, 0);
    tyre.rotation.y = Math.PI / 2;
    torso.add(tyre);
  } else if (vila === "luz") { // capacete de mineiro com a lanterna acesa e capa de chuva
    const shell = mat("#3a4246", 0.5, 0.3);
    head.add(mesh(new THREE.SphereGeometry(0.24, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), shell, 0, 0.11, -0.01));
    head.add(mesh(new THREE.CylinderGeometry(0.262, 0.27, 0.03, 20), shell, 0, 0.115, 0));
    head.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.07, 14).rotateX(Math.PI / 2), dark, 0, 0.23, 0.215));
    const lamp = new THREE.MeshStandardMaterial({ color: "#fff3c8", emissive: "#fff3c8", emissiveIntensity: 3.2, roughness: 0.3 });
    head.add(mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 14).rotateX(Math.PI / 2), lamp, 0, 0.23, 0.26));
    const coat = mesh(new THREE.CylinderGeometry(0.285, 0.4, 0.98, 16, 1, true), mat("#b08a2c", 0.7), 0, 0.08, 0);
    coat.scale.set(app.build, 1, 0.86);
    torso.add(coat);
    const sun = new THREE.MeshStandardMaterial({ color: "#ffe9a0", emissive: "#ffd766", emissiveIntensity: 0.9, roughness: 0.6 });
    const badge = mesh(new THREE.CircleGeometry(0.085, 14), sun, 0.1, 0.42, 0.262);
    badge.rotation.x = -0.1;
    torso.add(badge);
  } else if (vila === "porto") { // gorro de lã e colete salva-vidas
    head.add(
      mesh(new THREE.SphereGeometry(0.228, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), mat("#22313b", 0.95), 0, 0.09, -0.01),
      mesh(new THREE.CylinderGeometry(0.232, 0.232, 0.06, 18, 1, true), accent, 0, 0.1, -0.01),
    );
    const vest = mesh(new THREE.CylinderGeometry(0.31, 0.33, 0.5, 16, 1, true), mat("#c8642c", 0.85), 0, 0.28, 0);
    vest.scale.set(app.build, 1, 0.86);
    torso.add(vest);
  } else { // chapéu de vaqueiro e poncho
    const felt = mat("#6a4a2c", 0.85);
    head.add(mesh(new THREE.CylinderGeometry(0.38, 0.35, 0.04, 22), felt, 0, 0.15, 0), mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.2, 16), felt, 0, 0.26, 0));
    const poncho = mesh(new THREE.ConeGeometry(0.5, 0.6, 4, 1, true), accent, 0, 0.34, 0);
    poncho.rotation.y = Math.PI / 4;
    torso.add(poncho);
  }
  if (vila === "ferrugem" || vila === "porto") torso.add(mesh(new THREE.BoxGeometry(0.36, 0.36, 0.05), steel, 0, 0.34, vila === "porto" ? 0.285 : 0.215)); // chapa no peito
  const r = rnd();
  armR.add(weapon(r < 0.42 ? "carabina" : r < 0.72 ? "fuzil" : r < 0.9 ? "escopeta" : "metralhadora"));
}

/** O líder: chapéu de couro, colete refletivo de estrada e a arma da vez. */
function leaderGear(torso: THREE.Group, head: THREE.Group, armR: THREE.Group, app: Appearance, gun: GunId) {
  const leather = mat("#7b4a26", 0.8);
  const brim = mesh(new THREE.CylinderGeometry(0.37, 0.33, 0.045, 24), leather, 0, 0.155, 0);
  brim.scale.z = 0.86;
  brim.rotation.x = -0.1;
  const crown = mesh(new THREE.SphereGeometry(0.215, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), leather, 0, 0.15, -0.01);
  crown.scale.set(1, 0.95, 1.02);
  head.add(brim, crown);
  const vest = mesh(new THREE.CylinderGeometry(0.305, 0.325, 0.56, 18, 1, true), mat("#f6c21c", 0.75), 0, 0.3, 0);
  vest.scale.set(app.build, 1, 0.84);
  torso.add(vest);
  const strip = new THREE.MeshStandardMaterial({ color: "#f1f3ea", roughness: 0.35, emissive: "#f1f3ea", emissiveIntensity: 0.3 });
  for (const y of [0.18, 0.38]) {
    const band = mesh(new THREE.CylinderGeometry(0.316, 0.324, 0.055, 18, 1, true), strip.clone(), 0, y, 0);
    band.scale.copy(vest.scale);
    torso.add(band);
  }
  armR.add(weapon(gun));
}

// Um material só para todo mundo: cor, aspereza, metal e brilho de cada peça
// vão gravados nos vértices. Cada figura vira 6 malhas em vez de umas 16.
const figureMat = new THREE.MeshStandardMaterial({ vertexColors: true });
figureMat.userData.shared = true;
figureMat.customProgramCacheKey = () => "miniatura";
figureMat.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nattribute vec3 surf;\nvarying vec3 vSurf;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSurf = surf;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vSurf;")
    .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vSurf.x;")
    .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurf.y;")
    .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor * vSurf.z;");
};

/** Funde tudo que é fixo dentro de uma parte do corpo (inclusive o acessório na mão). */
function bakePart(part: THREE.Group, animated: Set<THREE.Object3D>) {
  const geos: THREE.BufferGeometry[] = [];
  const visit = (o: THREE.Object3D, parent: THREE.Matrix4) => {
    o.updateMatrix();
    const matrix = parent.clone().multiply(o.matrix);
    if (o instanceof THREE.Mesh) {
      const m = o.material as THREE.MeshStandardMaterial;
      const g = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(matrix);
      const n = g.getAttribute("position").count;
      const color = new Float32Array(n * 3), surf = new Float32Array(n * 3);
      const glow = m.emissive.r + m.emissive.g + m.emissive.b > 0 ? m.emissiveIntensity : 0;
      for (let i = 0; i < n; i++) {
        m.color.toArray(color, i * 3);
        surf[i * 3] = m.roughness; surf[i * 3 + 1] = m.metalness; surf[i * 3 + 2] = glow;
      }
      g.setAttribute("color", new THREE.BufferAttribute(color, 3));
      g.setAttribute("surf", new THREE.BufferAttribute(surf, 3));
      g.deleteAttribute("uv");
      geos.push(g);
      o.geometry.dispose();
      m.dispose();
    }
    for (const c of o.children) visit(c, matrix);
  };
  for (const child of [...part.children]) {
    if (animated.has(child)) continue;
    visit(child, new THREE.Matrix4());
    part.remove(child);
  }
  const merged = mergeAny(geos);
  for (const g of geos) if (g !== merged) g.dispose();
  if (!merged) return;
  const m = new THREE.Mesh(merged, figureMat);
  m.castShadow = true;
  m.receiveShadow = true;
  part.add(m);
}

export interface FigureOpts {
  zombie?: boolean;
  boss?: boolean;
  seed?: number;
  /** O líder, com esta arma na mão. */
  leader?: GunId;
  /** Saqueador desta vila. */
  raider?: VilaId;
  /** Nível do equipamento da guarda. */
  gear?: number;
  /** Quem ainda está na estrada: de mochila, sem o uniforme da profissão. */
  traveler?: boolean;
}

/** Monta a miniatura completa (~1,78 de altura antes da escala). */
export function buildFigure(
  sv: Pick<Survivor, "id" | "name" | "role" | "hue"> | null,
  opts: FigureOpts = {},
): Figure {
  const zombie = !!opts.zombie;
  const raidRnd = rngFrom((opts.seed ?? 1) + 77);
  const app: Appearance = opts.raider
    ? {
        ...appearanceFor({ id: opts.seed ?? 1, name: "Bruno", role: "guarda", hue: 20 }),
        shirt: RAIDER_CLOTH[opts.raider][Math.floor(raidRnd() * RAIDER_CLOTH[opts.raider].length)] ?? "#3b3431",
      }
    : sv
    ? appearanceFor(sv)
    : (() => {
        const rnd = rngFrom(opts.seed ?? 1);
        const pick = <T,>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)] as T;
        return {
          skin: pick(["#8fae6b", "#7d9c5e", "#a3b57e", "#6e8a58"]),
          hair: pick(["#2c2c26", "#3d3830", "#1f1f1c"]),
          hairStyle: Math.floor(rnd() * 8),
          beard: false,
          glasses: false,
          height: 0.94 + rnd() * 0.14,
          build: 0.88 + rnd() * 0.5,
          shirt: pick(["#4c5548", "#5d5142", "#44505c", "#5c4444", "#3f4a3a", "#655a3d"]),
          shirtHue: 0,
          pants: pick(PANTS),
          boots: pick(BOOTS),
        };
      })();

  const skinMat = mat(app.skin, zombie ? 0.95 : 0.62);
  const hairMat = mat(app.hair, 0.92);
  const shirtMat = mat(app.shirt, 0.88);
  const pantsMat = mat(app.pants, 0.9);
  const bootMat = mat(app.boots, 0.75);

  const group = new THREE.Group();

  // pernas (pivô no quadril)
  const mkLeg = (sx: number) => {
    const leg = new THREE.Group();
    leg.position.set(sx * 0.145 * app.build, 0.94, 0);
    leg.add(limb(0.105 * Math.min(1.25, app.build), 0.62, pantsMat));
    const boot = mesh(new THREE.BoxGeometry(0.17, 0.13, 0.3), bootMat, 0, -0.88, 0.05);
    leg.add(boot);
    group.add(leg);
    return leg;
  };
  const legL = mkLeg(-1);
  const legR = mkLeg(1);

  // torso (pivô na cintura para curvar o zumbi)
  const torso = new THREE.Group();
  torso.position.y = 0.94;
  group.add(torso);
  const chest = mesh(new THREE.CylinderGeometry(0.27, 0.23, 0.66, 18), shirtMat, 0, 0.32, 0);
  chest.scale.set(app.build, 1, 0.78);
  torso.add(chest);
  const shoulders = mesh(new THREE.SphereGeometry(0.27, 18, 12), shirtMat, 0, 0.62, 0);
  shoulders.scale.set(app.build * 1.18, 0.62, 0.8);
  torso.add(shoulders);
  if (!zombie) { // gola: separa a camisa do pescoço
    const collar = mesh(new THREE.TorusGeometry(0.115, 0.032, 8, 18), mat(`#${new THREE.Color(app.shirt).multiplyScalar(0.62).getHexString()}`, 0.9), 0, 0.755, 0);
    collar.rotation.x = Math.PI / 2;
    torso.add(collar);
  }
  const belt = mesh(new THREE.TorusGeometry(0.245, 0.045, 8, 22), mat("#3a2c20", 0.85), 0, 0.02, 0);
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(app.build, 0.8, 1);
  torso.add(belt);
  if (zombie) {
    // rasgo no peito + mancha
    const wound = mesh(new THREE.CircleGeometry(0.11, 12), mat("#5e1f24", 0.95), 0.1, 0.36, 0.205);
    wound.rotation.x = -0.12;
    torso.add(wound);
  }

  // braços (pivô no ombro)
  const mkArm = (sx: number) => {
    const arm = new THREE.Group();
    arm.position.set(sx * (0.3 * app.build + 0.05), 0.58, 0);
    arm.rotation.z = sx * 0.1;
    arm.add(limb(0.088, 0.34, shirtMat)); // manga
    const fore = limb(0.072, 0.3, skinMat);
    fore.position.y = -0.42;
    arm.add(fore);
    arm.add(mesh(new THREE.SphereGeometry(0.085, 12, 10), skinMat, 0, -0.74, 0));
    torso.add(arm);
    return arm;
  };
  const armL = mkArm(-1);
  const armR = mkArm(1);

  // cabeça
  const head = new THREE.Group();
  head.position.y = 0.86;
  torso.add(head);
  head.add(mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.16, 12), skinMat, 0, -0.1, 0)); // pescoço
  const skull = mesh(new THREE.SphereGeometry(0.21, 24, 18), skinMat, 0, 0.08, 0);
  skull.scale.set(0.92, 1.06, 0.98);
  head.add(skull);
  const nose = mesh(new THREE.SphereGeometry(0.038, 10, 8), skinMat, 0, 0.045, 0.2);
  nose.scale.set(0.8, 1.15, 0.9);
  head.add(nose);
  for (const sx of [-1, 1]) {
    head.add(mesh(new THREE.SphereGeometry(0.045, 10, 8), skinMat, sx * 0.195, 0.07, 0)); // orelha
  }
  if (zombie) {
    const eyeMat = new THREE.MeshStandardMaterial({
      color: "#ff2a1e", emissive: "#ff1a0e", emissiveIntensity: 2.6, roughness: 0.4,
    });
    for (const sx of [-1, 1]) {
      head.add(mesh(new THREE.SphereGeometry(0.032, 10, 8), eyeMat, sx * 0.075, 0.11, 0.185));
    }
    const mouth = mesh(new THREE.BoxGeometry(0.11, 0.045, 0.02), mat("#2c1414", 1), 0, -0.055, 0.19);
    mouth.rotation.z = 0.18;
    head.add(mouth);
  } else {
    const eyeMat = mat("#221a14", 0.35);
    for (const sx of [-1, 1]) {
      const eye = mesh(new THREE.SphereGeometry(0.026, 10, 8), eyeMat, sx * 0.072, 0.11, 0.19);
      eye.scale.set(1, 1.25, 0.6);
      head.add(eye);
      const brow = mesh(new THREE.BoxGeometry(0.075, 0.018, 0.02), hairMat, sx * 0.075, 0.165, 0.192);
      brow.rotation.z = sx * -0.12;
      head.add(brow);
    }
    const mouth = mesh(new THREE.BoxGeometry(0.07, 0.016, 0.015), mat("#8a5a4a", 0.8), 0, -0.045, 0.196);
    head.add(mouth);
    if (app.glasses) {
      const frame = mat("#26262c", 0.4, 0.4);
      for (const sx of [-1, 1]) {
        const lens = mesh(new THREE.TorusGeometry(0.055, 0.011, 8, 20), frame, sx * 0.075, 0.11, 0.2);
        head.add(lens);
      }
      head.add(mesh(new THREE.BoxGeometry(0.05, 0.014, 0.014), frame, 0, 0.125, 0.2));
    }
  }
  buildHair(head, app, hairMat, zombie);
  if (opts.leader) leaderGear(torso, head, armR, app, opts.leader);
  else if (opts.raider) raiderGear(opts.raider, torso, head, armL, armR, app, raidRnd);
  else if (sv && opts.traveler) {
    const pack = mat("#5f5a3c", 0.95), roll = mat("#8a7a5c", 0.95);
    torso.add(mesh(new THREE.BoxGeometry(0.4, 0.5, 0.2), pack, 0, 0.36, -0.3));
    torso.add(mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.48, 12).rotateZ(Math.PI / 2), roll, 0, 0.68, -0.29));
    for (const sx of [-1, 1]) torso.add(mesh(new THREE.BoxGeometry(0.055, 0.5, 0.03), pack, sx * 0.17, 0.4, 0.205));
  } else if (sv && !zombie) roleGear(sv.role, torso, head, armR, app, opts.gear);

  if (opts.boss) {
    // Colosso: ombreiras com espinhos e núcleo brilhante no peito
    const spikeMat = mat("#d8d2c2", 0.55);
    for (const sx of [-1, 1]) {
      const pad = mesh(new THREE.SphereGeometry(0.24, 14, 10), mat("#4a2e52", 0.8), sx * 0.38, 0.66, 0);
      pad.scale.set(1.15, 0.75, 1.15);
      torso.add(pad);
      for (let i = 0; i < 3; i++) {
        const spike = mesh(new THREE.ConeGeometry(0.07, 0.34, 8), spikeMat, sx * (0.3 + i * 0.13), 0.86, (i - 1) * 0.14);
        spike.rotation.z = sx * -0.35;
        torso.add(spike);
      }
    }
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 16, 12),
      new THREE.MeshStandardMaterial({ color: "#c04dff", emissive: "#a02fe8", emissiveIntensity: 2.2, roughness: 0.3 }),
    );
    core.position.set(0, 0.34, 0.2);
    torso.add(core);
  }

  const animated = new Set<THREE.Object3D>([armL, armR, head]);
  for (const part of [legL, legR, armL, armR, head, torso]) bakePart(part, animated);
  const scale = (opts.boss ? 2.35 : 1.12) * app.height;
  group.scale.setScalar(scale);
  return { group, torso, head, armL, armR, legL, legR, zombie, scale };
}

/** Pose de andar/parado/caído aplicada a cada quadro. */
export function poseFigure(
  fig: Figure, phase: number, moving: boolean, time: number, deadT = 0, seed = 0,
) {
  const fall = deadT > 0 ? Math.min(1, deadT * 2.6) : 0;
  const sink = deadT > 1.7 ? (deadT - 1.7) * 0.55 : 0;
  const swing = moving ? Math.sin(phase) : 0;
  const amp = fig.zombie ? 0.5 : 0.72;
  fig.legL.rotation.x = swing * amp;
  fig.legR.rotation.x = -swing * amp;
  if (fig.zombie) {
    fig.armL.rotation.x = -1.42 + Math.sin(phase * 0.9 + seed) * 0.16;
    fig.armR.rotation.x = -1.28 + Math.cos(phase * 0.8 + seed) * 0.16;
    fig.torso.rotation.x = 0.34 + Math.sin(phase * 0.5) * 0.05;
    fig.head.rotation.z = 0.16 + Math.sin(time * 1.3 + seed) * 0.07;
    fig.head.rotation.x = 0.18;
  } else {
    fig.armL.rotation.x = -swing * amp * 0.85;
    fig.armR.rotation.x = swing * amp * 0.7; // mão do acessório balança menos
    fig.torso.rotation.x = moving ? 0.07 : Math.sin(time * 1.6 + seed) * 0.015;
    fig.head.rotation.z = moving ? Math.sin(phase) * 0.04 : Math.sin(time * 0.7 + seed) * 0.05;
    fig.head.rotation.y = moving ? 0 : Math.sin(time * 0.45 + seed * 2) * 0.35;
    fig.head.rotation.x = 0;
  }
  const bob = moving ? Math.abs(Math.cos(phase)) * 0.055 : Math.sin(time * 1.6 + seed) * 0.012;
  fig.group.position.y = bob * fig.scale - sink;
  fig.group.rotation.x = -fall * (Math.PI / 2) * 0.94;
}

/** Líder na muralha: arma apontada (pitch < 0 mira para baixo), coice e corrida. */
export function poseLeader(fig: Figure, time: number, o: { phase: number; moving: boolean; aiming: boolean; pitch: number; kick: number }) {
  poseFigure(fig, o.phase, o.moving, time, 0, 1);
  const up = o.aiming ? 1 : 0.42;
  fig.armR.rotation.set((-Math.PI / 2 - o.pitch) * up - o.kick * 0.35, 0, -0.16 * up);
  fig.armL.rotation.set((-Math.PI / 2 - o.pitch) * up * 0.94 - o.kick * 0.3, 0, 0.62 * up);
  fig.torso.rotation.x = (o.aiming ? 0.1 : 0) - o.kick * 0.12;
  if (o.aiming) fig.head.rotation.set(-o.pitch * 0.5, 0, -0.08);
}

/** Morador encurralado: encolhido, braços na frente do rosto, tremendo. */
export function poseCornered(fig: Figure, time: number, seed: number) {
  const shake = Math.sin(time * 34 + seed) * 0.05;
  fig.legL.rotation.x = -0.45;
  fig.legR.rotation.x = 0.5;
  fig.armL.rotation.set(-2.1 + shake, 0, 0.35);
  fig.armR.rotation.set(-1.95 - shake, 0, -0.35);
  fig.torso.rotation.x = -0.22 + shake * 0.4;
  fig.head.rotation.set(0.25, shake, 0);
  fig.group.position.y = -0.1 * fig.scale;
  fig.group.rotation.x = 0;
}

/** Sendo arrastado para fora: tropeça, puxado para a frente, com os braços presos. */
export function poseHauled(fig: Figure, phase: number, time: number, seed: number) {
  poseFigure(fig, phase, true, time, 0, seed);
  fig.armL.rotation.set(-1.35, 0, -0.35);
  fig.armR.rotation.set(-1.35, 0, 0.35);
  fig.torso.rotation.x = 0.3 + Math.sin(phase * 0.5) * 0.14;
  fig.head.rotation.set(-0.35, Math.sin(time * 5 + seed) * 0.5, 0);
}

export function disposeFigure(fig: Figure) {
  fig.group.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      const m = o.material as THREE.Material;
      if (!m.userData.shared) m.dispose();
    }
  });
}

// ---------- retrato 3D para o painel de Pessoas ----------
let portraitRenderer: THREE.WebGLRenderer | null = null;
const portraitCache = new Map<string, string>();
let portraitFailed = false;

const portraitKey = (sv: Survivor, close: boolean) => `${sv.id}:${sv.name}:${sv.role}:${sv.hue}${close ? ":perto" : ""}`;
export const cachedPortrait = (sv: Survivor, close = false) => portraitCache.get(portraitKey(sv, close)) ?? null;

/** Foto da pessoa. `close`: do peito para cima, contra a parede com régua do posto de controle. */
export function portraitUrl(sv: Survivor, close = false): string | null {
  const key = portraitKey(sv, close);
  const hit = portraitCache.get(key);
  if (hit) return hit;
  if (portraitFailed) return null;
  try {
    if (!portraitRenderer) {
      portraitRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      portraitRenderer.setSize(168, 210);
      portraitRenderer.setPixelRatio(1);
      portraitRenderer.shadowMap.enabled = true;
      portraitRenderer.shadowMap.type = THREE.PCFShadowMap;
      portraitRenderer.toneMapping = THREE.ACESFilmicToneMapping;
      portraitRenderer.toneMappingExposure = 1.12;
      portraitRenderer.outputColorSpace = THREE.SRGBColorSpace;
    }
    const renderer = portraitRenderer;
    const scene = new THREE.Scene();
    const bg = close ? new THREE.Color("#6f776c") : new THREE.Color(ROLE_COLOR[sv.role]).multiplyScalar(0.32);
    scene.background = bg;
    scene.fog = new THREE.Fog(bg, 7, 13);

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(1.5, 28),
      new THREE.MeshStandardMaterial({ color: "#4c4234", roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    const fig = buildFigure(sv, { traveler: close }); // de perto, sem capacete nem chapéu: é o rosto que interessa
    fig.group.rotation.y = close ? 0.24 : 0.5;
    poseFigure(fig, 0.6, false, 0, 0, sv.id);
    fig.armL.rotation.x = -0.25;
    fig.armL.rotation.z = 0.35;
    if (close) {
      fig.head.rotation.set(0, 0, 0);
      const line = new THREE.MeshBasicMaterial({ color: "#d9ded2" });
      for (let i = 0; i < 14; i++) { // régua de altura na parede
        const mark = new THREE.Mesh(new THREE.PlaneGeometry(i % 2 ? 0.5 : 4, 0.013), line);
        mark.position.set(i % 2 ? -0.95 : 0, 0.95 + i * 0.12, -0.75);
        scene.add(mark);
      }
    }
    scene.add(fig.group);

    const sun = new THREE.DirectionalLight("#fff0d8", 3.1);
    sun.position.set(2.6, 4.2, 3.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(512, 512);
    sun.shadow.camera.left = -2; sun.shadow.camera.right = 2;
    sun.shadow.camera.top = 3; sun.shadow.camera.bottom = -1;
    scene.add(sun);
    scene.add(new THREE.HemisphereLight("#bcd6f2", "#4a4034", 0.95));
    const rim = new THREE.DirectionalLight(ROLE_COLOR[sv.role], 1.5);
    rim.position.set(-3, 2.4, -2.6);
    scene.add(rim);

    const camera = new THREE.PerspectiveCamera(34, 168 / 210, 0.1, 30);
    if (close) {
      const eye = 1.93 * fig.scale;
      camera.position.set(0.18, eye + 0.06, 2.75);
      camera.lookAt(0, eye - 0.22, 0);
    } else {
      camera.position.set(1.55, 1.72, 4.35);
      camera.lookAt(0, 1.02, 0);
    }
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL("image/png");
    portraitCache.set(key, url);
    disposeFigure(fig);
    ground.geometry.dispose();
    (ground.material as THREE.Material).dispose();
    return url;
  } catch {
    portraitFailed = true;
    return null;
  }
}
