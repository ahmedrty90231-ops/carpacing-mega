/** Small geometry helpers for post-processing the downloaded models. */
import * as THREE from "three";

export interface Component {
  tris: number[]; // triangle numbers
  box: THREE.Box3;
}

/** Connected parts of a mesh (vertices welded by position). `m` maps into car space. */
export function components(g: THREE.BufferGeometry, m?: THREE.Matrix4): Component[] {
  const p = g.attributes.position;
  const count = p.count;
  const index = g.index;
  const n = index ? index.count : count;
  const ids = new Map<string, number>();
  const vid = new Int32Array(count);
  const points: THREE.Vector3[] = [];
  for (let i = 0; i < count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    if (m) v.applyMatrix4(m);
    points.push(v);
    const key = `${Math.round(v.x * 1000)},${Math.round(v.y * 1000)},${Math.round(v.z * 1000)}`;
    let id = ids.get(key);
    if (id === undefined) ids.set(key, (id = ids.size));
    vid[i] = id;
  }
  const par = new Int32Array(ids.size).map((_, i) => i);
  const find = (x: number) => {
    while (par[x] !== x) x = par[x] = par[par[x]];
    return x;
  };
  const at = (i: number) => (index ? index.getX(i) : i);
  for (let t = 0; t + 2 < n; t += 3) {
    const a = find(vid[at(t)]);
    par[find(vid[at(t + 1)])] = a;
    par[find(vid[at(t + 2)])] = a;
  }
  const out = new Map<number, Component>();
  for (let t = 0; t + 2 < n; t += 3) {
    const root = find(vid[at(t)]);
    let c = out.get(root);
    if (!c) out.set(root, (c = { tris: [], box: new THREE.Box3() }));
    c.tris.push(t / 3);
    for (let k = 0; k < 3; k++) c.box.expandByPoint(points[at(t + k)]);
  }
  return [...out.values()];
}

/** Split a geometry in two by a per-triangle test; both halves stay indexed and compact. */
export function splitTriangles(g: THREE.BufferGeometry, pick: (tri: number, centre: THREE.Vector3) => boolean) {
  const p = g.attributes.position;
  const index = g.index ? Array.from(g.index.array) : Array.from({ length: p.count }, (_, i) => i);
  const yes: number[] = [];
  const no: number[] = [];
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i + 2 < index.length; i += 3) {
    c.set(0, 0, 0);
    for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(p, index[i + k]));
    c.divideScalar(3);
    (pick(i / 3, c) ? yes : no).push(index[i], index[i + 1], index[i + 2]);
  }
  const build = (list: number[]) => {
    if (!list.length) return null;
    const map = new Map<number, number>();
    const idx = list.map((i) => {
      let j = map.get(i);
      if (j === undefined) map.set(i, (j = map.size));
      return j;
    });
    const out = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(g.attributes)) {
      const data = new Float32Array(map.size * a.itemSize);
      map.forEach((to, from) => {
        for (let k = 0; k < a.itemSize; k++) data[to * a.itemSize + k] = a.getComponent(from, k);
      });
      out.setAttribute(name, new THREE.BufferAttribute(data, a.itemSize));
    }
    out.setIndex(idx);
    return out;
  };
  return { yes: build(yes), no: build(no) };
}

/** Normal of the plane the points lie in (eigenvector of the smallest variance), +z side. */
export function planeNormal(g: THREE.BufferGeometry) {
  const p = g.attributes.position;
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) c.add(v.fromBufferAttribute(p, i));
  c.divideScalar(p.count);
  const m = [0, 0, 0, 0, 0, 0]; // xx xy xz yy yz zz
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).sub(c);
    m[0] += v.x * v.x;
    m[1] += v.x * v.y;
    m[2] += v.x * v.z;
    m[3] += v.y * v.y;
    m[4] += v.y * v.z;
    m[5] += v.z * v.z;
  }
  // power iteration on (trace·I − C) converges to the smallest eigenvector of C
  const tr = m[0] + m[3] + m[5];
  const n = new THREE.Vector3(0, 0.35, 0.94).normalize();
  for (let i = 0; i < 200; i++) {
    n.set(
      (tr - m[0]) * n.x - m[1] * n.y - m[2] * n.z,
      -m[1] * n.x + (tr - m[3]) * n.y - m[4] * n.z,
      -m[2] * n.x - m[4] * n.y + (tr - m[5]) * n.z,
    ).normalize();
  }
  return n.z < 0 ? n.negate() : n;
}
