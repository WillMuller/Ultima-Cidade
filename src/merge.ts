// Menos chamadas de desenho: funde peças paradas que usam o mesmo material.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

interface Bucket {
  mat: THREE.Material;
  geos: THREE.BufferGeometry[];
  cast: boolean;
}

/** Funde mantendo os índices quando todas têm (bem menos vértices para a placa processar). */
export function mergeAny(geos: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  const indexed = geos.every((g) => g.index);
  return mergeGeometries(indexed ? geos : geos.map((g) => (g.index ? g.toNonIndexed() : g)), false);
}

function addMerged(target: THREE.Object3D, bucket: Bucket) {
  const merged = bucket.geos.length === 1 ? bucket.geos[0] : mergeAny(bucket.geos);
  if (!merged) return;
  const m = new THREE.Mesh(merged, bucket.mat);
  m.castShadow = bucket.cast;
  m.receiveShadow = true;
  target.add(m);
}

const isStaticMesh = (o: THREE.Object3D): o is THREE.Mesh =>
  o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && !Array.isArray(o.material);

/**
 * Funde os meshes filhos diretos de um grupo por material (mesma aparência).
 * Subgrupos animados ficam intactos. `keep` preserva peças que precisam
 * animar sozinhas (bandeira, lâmina, cone de luz...).
 */
export function mergeStaticChildren(group: THREE.Group, keep?: Set<THREE.Object3D>) {
  const buckets = new Map<string, Bucket>();
  for (const child of [...group.children]) {
    if (!(child instanceof THREE.Mesh) || keep?.has(child)) continue;
    child.updateMatrix();
    const mat = child.material as THREE.Material;
    const bucket = buckets.get(mat.uuid) ?? { mat, geos: [], cast: false };
    buckets.set(mat.uuid, bucket);
    bucket.geos.push(child.geometry.clone().applyMatrix4(child.matrix));
    bucket.cast ||= child.castShadow;
    child.geometry.dispose();
    group.remove(child);
  }
  for (const bucket of buckets.values()) addMerged(group, bucket);
}

/**
 * Segunda passada: junta peças de mesmo material espalhadas por grupos
 * vizinhos (20 prédios com a mesma madeira viram uma chamada, não 20).
 */
export function mergeAcross(root: THREE.Group, keep?: Set<THREE.Object3D>) {
  const found = new Map<string, { group: THREE.Object3D; mesh: THREE.Mesh }[]>();
  for (const group of root.children) {
    if (!(group instanceof THREE.Group)) continue;
    for (const mesh of group.children) {
      if (!isStaticMesh(mesh) || keep?.has(mesh)) continue;
      const mat = mesh.material as THREE.Material;
      if (mat instanceof THREE.ShaderMaterial) continue; // cones de luz animam sozinhos
      const list = found.get(mat.uuid) ?? [];
      found.set(mat.uuid, list);
      list.push({ group, mesh });
    }
  }
  for (const list of found.values()) {
    if (list.length < 2) continue;
    const bucket: Bucket = { mat: list[0]!.mesh.material as THREE.Material, geos: [], cast: false };
    for (const { group, mesh } of list) {
      group.updateMatrix();
      mesh.updateMatrix();
      bucket.geos.push(mesh.geometry.clone().applyMatrix4(mesh.matrix).applyMatrix4(group.matrix));
      bucket.cast ||= mesh.castShadow;
      mesh.geometry.dispose();
      group.remove(mesh);
    }
    addMerged(root, bucket);
  }
}
