/** Chunked InstancedMesh field: one mesh per prototype and map chunk, hidden by distance. */
import * as THREE from "three";

interface Proto {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  cast: boolean;
  /** small props disappear at a shorter distance */
  detail: boolean;
}

interface Item {
  m: THREE.Matrix4;
  color?: THREE.Color;
}

interface Chunk {
  x: number;
  z: number;
  main: THREE.Group;
  detail: THREE.Group;
}

export class InstanceField {
  private protos = new Map<string, Proto>();
  private items = new Map<string, Map<string, Item[]>>();
  private chunks = new Map<string, Chunk>();
  private dummy = new THREE.Object3D();

  constructor(private size = 150) {}

  proto(key: string, geo: THREE.BufferGeometry, mat: THREE.Material, opts: { cast?: boolean; detail?: boolean } = {}) {
    this.protos.set(key, { geo, mat, cast: !!opts.cast, detail: !!opts.detail });
  }

  has(key: string) {
    return this.protos.has(key);
  }

  add(key: string, x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1, color?: number) {
    const ck = `${Math.floor(x / this.size)},${Math.floor(z / this.size)}`;
    let byProto = this.items.get(ck);
    if (!byProto) this.items.set(ck, (byProto = new Map()));
    let list = byProto.get(key);
    if (!list) byProto.set(key, (list = []));
    const d = this.dummy;
    d.position.set(x, y, z);
    d.rotation.set(0, ry, 0);
    d.scale.set(sx, sy, sz);
    d.updateMatrix();
    list.push({ m: d.matrix.clone(), color: color === undefined ? undefined : new THREE.Color(color) });
  }

  build(parent: THREE.Object3D) {
    this.items.forEach((byProto, ck) => {
      const [cx, cz] = ck.split(",").map(Number);
      const chunk: Chunk = { x: (cx + 0.5) * this.size, z: (cz + 0.5) * this.size, main: new THREE.Group(), detail: new THREE.Group() };
      this.chunks.set(ck, chunk);
      parent.add(chunk.main, chunk.detail);
      byProto.forEach((list, key) => {
        const p = this.protos.get(key);
        if (!p) return;
        const mesh = new THREE.InstancedMesh(p.geo, p.mat, list.length);
        list.forEach((it, i) => {
          mesh.setMatrixAt(i, it.m);
          if (it.color) mesh.setColorAt(i, it.color);
        });
        mesh.castShadow = p.cast;
        mesh.receiveShadow = !p.mat.transparent;
        mesh.computeBoundingSphere();
        mesh.matrixAutoUpdate = false;
        (p.detail ? chunk.detail : chunk.main).add(mesh);
      });
    });
    this.items.clear();
  }

  /** Show only the chunks near the camera. */
  cull(x: number, z: number, far: number, detailFar: number) {
    const half = this.size / 2;
    this.chunks.forEach((c) => {
      const d = Math.hypot(Math.max(0, Math.abs(x - c.x) - half), Math.max(0, Math.abs(z - c.z) - half));
      c.main.visible = d < far;
      c.detail.visible = d < detailFar;
    });
  }
}
