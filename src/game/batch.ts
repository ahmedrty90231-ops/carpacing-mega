import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Collects static meshes and merges them by material to keep draw calls low on phones. */
export class StaticBatch {
  private map = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean }>();

  add(geo: THREE.BufferGeometry, mat: THREE.Material, matrix: THREE.Matrix4, cast = false) {
    let e = this.map.get(mat);
    if (!e) this.map.set(mat, (e = { geos: [], cast }));
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k);
    g.clearGroups();
    g.applyMatrix4(matrix);
    e.geos.push(g);
    e.cast = e.cast || cast;
  }

  addObject(obj: THREE.Object3D) {
    obj.updateMatrixWorld(true);
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) this.add(m.geometry, m.material as THREE.Material, m.matrixWorld, m.castShadow);
    });
  }

  build(parent: THREE.Object3D) {
    this.map.forEach(({ geos, cast }, mat) => {
      const merged = mergeGeometries(geos, false);
      if (!merged) return;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      parent.add(mesh);
      geos.forEach((g) => g.dispose());
    });
    this.map.clear();
  }
}
