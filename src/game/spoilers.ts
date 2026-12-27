/**
 * Procedural spoilers: cambered aerofoils made with ExtrudeGeometry, carbon weave with clear
 * coat, and mounts whose feet follow the boot lid found by casting rays down onto the body.
 */
import * as THREE from "three";

/** Heights of the rear deck on a regular grid (car space), JSON safe for userData. */
export interface DeckMap {
  x0: number;
  z0: number;
  step: number;
  nx: number;
  nz: number;
  h: (number | null)[];
}

const STEP = 0.07;

/** Cast a ray downwards at every grid point over the last 0.75 m of the car. */
export function sampleDeck(meshes: THREE.Mesh[], rearZ: number): DeckMap {
  // one small geometry with only the tail triangles keeps a few hundred rays cheap
  const tail: number[] = [];
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const m of meshes) {
    const pos = m.geometry.attributes.position;
    const index = m.geometry.index;
    const n = index ? index.count : pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      for (let k = 0; k < 3; k++) p[k].fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(m.matrixWorld);
      if (Math.max(p[0].z, p[1].z, p[2].z) < rearZ - 0.8) continue;
      if (Math.min(p[0].y, p[1].y, p[2].y) > 1.25) continue; // roof racks, aerials
      for (const v of p) tail.push(v.x, v.y, v.z);
    }
  }
  const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(tail, 3));
  const target = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const x0 = -0.91;
  const z0 = rearZ - 0.75;
  const nx = 27;
  const nz = 12;
  const h: (number | null)[] = [];
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      ray.set(new THREE.Vector3(x0 + i * STEP, 2.5, z0 + j * STEP), down);
      const hit = tail.length ? ray.intersectObject(target, false)[0] : undefined;
      h.push(hit && hit.point.y > 0.45 ? +hit.point.y.toFixed(4) : null);
    }
  geo.dispose();
  return { x0, z0, step: STEP, nx, nz, h };
}

/** Surface height at (x, z); `fallback` where the ray missed the body. */
export function deckAt(d: DeckMap | undefined, x: number, z: number, fallback: number) {
  if (!d) return fallback;
  const fx = THREE.MathUtils.clamp((x - d.x0) / d.step, 0, d.nx - 1.001);
  const fz = THREE.MathUtils.clamp((z - d.z0) / d.step, 0, d.nz - 1.001);
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const at = (a: number, b: number) => d.h[b * d.nx + a] ?? fallback;
  const near = THREE.MathUtils.lerp(at(i, j), at(i + 1, j), fx - i);
  const far = THREE.MathUtils.lerp(at(i, j + 1), at(i + 1, j + 1), fx - i);
  return THREE.MathUtils.lerp(near, far, fz - j);
}

function weave() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  for (let x = 0; x < 8; x++)
    for (let y = 0; y < 8; y++) {
      const across = (x + y) % 4 < 2;
      const gr = g.createLinearGradient(x * 8, y * 8, x * 8 + (across ? 8 : 0), y * 8 + (across ? 0 : 8));
      gr.addColorStop(0, "#101115");
      gr.addColorStop(0.5, across ? "#565a64" : "#353840");
      gr.addColorStop(1, "#101115");
      g.fillStyle = gr;
      g.fillRect(x * 8, y * 8, 8, 8);
    }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  // extruded UVs are in metres: one tile is about 7 cm
  t.repeat.set(14, 14);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export const SPOILER_CARBON = new THREE.MeshPhysicalMaterial({ map: weave(), roughness: 0.32, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.04, side: THREE.DoubleSide });

function mesh(g: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.userData.ownGeo = true;
  g.add(m);
  return m;
}

/** Extrude a side outline (x = car z, y = height) symmetrically across `width`. */
function extrude(shape: THREE.Shape, width: number, steps = 1, bevel = 0.004) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, steps, curveSegments: 10, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

/** Inverted NACA-style section: camber bulges downwards, leading edge towards the nose. */
function aerofoil(chord: number, thickness = 0.12, camber = 0.07) {
  const upper: THREE.Vector2[] = [];
  const lower: THREE.Vector2[] = [];
  for (let i = 0; i <= 18; i++) {
    const s = (1 - Math.cos((i / 18) * Math.PI)) / 2;
    const half = 5 * thickness * (0.2969 * Math.sqrt(s) - 0.126 * s - 0.3516 * s * s + 0.2843 * s ** 3 - 0.1015 * s ** 4) + 0.006;
    const mid = -4 * camber * s * (1 - s);
    upper.push(new THREE.Vector2((s - 0.5) * chord, (mid + half) * chord));
    lower.push(new THREE.Vector2((s - 0.5) * chord, (mid - half) * chord));
  }
  return new THREE.Shape([...upper, ...lower.reverse()]);
}

/** Move every vertex vertically by a function of its spanwise position. */
function bend(geo: THREE.BufferGeometry, dy: (x: number) => number) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + dy(p.getX(i)));
  p.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** A wing element with a gentle spanwise arch; negative pitch lifts the trailing edge. */
function wing(g: THREE.Object3D, mat: THREE.Material, span: number, chord: number, y: number, z: number, pitch: number, arch: number) {
  const geo = extrude(aerofoil(chord), span, 20);
  bend(geo, (x) => -arch * (2 * x / span) ** 2);
  const m = mesh(g, geo, mat);
  m.position.set(0, y, z);
  m.rotation.x = pitch;
  return m;
}

function endPlate(g: THREE.Object3D, mat: THREE.Material, x: number, y: number, z: number, length: number, up: number, drop: number) {
  const l = length / 2;
  const s = new THREE.Shape();
  s.moveTo(-l, -drop * 0.35);
  s.quadraticCurveTo(-l * 0.9, up * 0.7, -l * 0.45, up * 0.75);
  s.lineTo(l * 0.95, up);
  s.quadraticCurveTo(l * 1.12, up * 0.2, l * 0.9, -drop);
  s.quadraticCurveTo(0, -drop * 1.1, -l, -drop * 0.35);
  mesh(g, extrude(s, 0.012, 1, 0.003), mat).position.set(x, y, z);
}

export function buildSpoiler(g: THREE.Object3D, kind: number, deck: DeckMap | undefined, d: { deckY: number; deckZ: number; rearZ: number; deckW: number }, skin: THREE.Material, metal: THREE.Material) {
  if (!kind) return;
  const tail = Math.min(d.deckZ, d.rearZ - 0.2);
  const height = (x: number, z: number) => deckAt(deck, x, z, d.deckY);
  /** highest point of the deck under a footprint */
  const top = (x: number, from: number, to: number) => Math.max(...[0, 0.25, 0.5, 0.75, 1].map((f) => height(x, from + (to - from) * f)));
  const half = THREE.MathUtils.clamp(d.deckW, 0.5, 0.72);

  /** a lip or ducktail moulded onto the boot: it follows the surface across the whole width */
  const moulded = (shape: THREE.Shape, width: number, z: number, from: number) => {
    const geo = extrude(shape, width, 28);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const pz = p.getZ(i);
      // every point keeps its height above the panel directly below it
      const zc = THREE.MathUtils.clamp(z + pz, z + from, d.rearZ - 0.1);
      p.setY(i, p.getY(i) + Math.max(d.deckY - 0.16, height(x, zc)));
    }
    geo.computeVertexNormals();
    mesh(g, geo, skin).position.z = z;
  };
  if (kind === 1) {
    const s = new THREE.Shape();
    s.moveTo(-0.07, -0.012);
    s.quadraticCurveTo(0.02, 0.012, 0.07, 0.052);
    s.lineTo(0.082, 0.046);
    s.quadraticCurveTo(0.072, 0.012, 0.065, -0.012);
    moulded(s, half * 1.8, tail - 0.03, -0.07);
    return;
  }
  if (kind === 2) {
    const s = new THREE.Shape();
    s.moveTo(-0.19, -0.012);
    s.quadraticCurveTo(-0.02, 0.01, 0.1, 0.11);
    s.lineTo(0.118, 0.102);
    s.quadraticCurveTo(0.085, 0.045, 0.08, -0.012);
    moulded(s, half * 1.85, tail - 0.07, -0.19);
    return;
  }

  /** straight or curved upright whose sole is cut to the deck */
  const upright = (x: number, z: number, length: number, topY: number, lean: number) => {
    const s = new THREE.Shape();
    const sole = [0, 0.25, 0.5, 0.75, 1].map((f) => new THREE.Vector2(f * length, height(x, z + f * length) - 0.006));
    s.moveTo(sole[0].x, sole[0].y);
    sole.slice(1).forEach((v) => s.lineTo(v.x, v.y));
    s.quadraticCurveTo(length * 0.7 + lean * 0.3, (sole[4].y + topY) / 2, length * 0.75 + lean, topY);
    s.lineTo(length * 0.25 + lean, topY);
    s.quadraticCurveTo(length * 0.1 + lean * 0.3, (sole[0].y + topY) / 2, sole[0].x, sole[0].y);
    mesh(g, extrude(s, 0.018), skin).position.set(x, 0, z);
    foot(x, z, length);
  };
  /** bolted base plate lying on the panel */
  const foot = (x: number, z: number, length: number) => {
    const s = new THREE.Shape();
    const pts = [0, 0.25, 0.5, 0.75, 1].map((f) => new THREE.Vector2(f * (length + 0.03) - 0.015, height(x, z + f * length) - 0.004));
    s.moveTo(pts[0].x, pts[0].y);
    pts.slice(1).forEach((v) => s.lineTo(v.x, v.y));
    [...pts].reverse().forEach((v) => s.lineTo(v.x, v.y + 0.014));
    mesh(g, extrude(s, 0.05, 1, 0.002), metal).position.set(x, 0, z);
  };

  const z = d.rearZ - 0.3;
  if (kind === 3) {
    const y = Math.max(top(0, z - 0.1, z + 0.1), top(half * 0.85, z - 0.1, z + 0.1)) + 0.14;
    wing(g, skin, half * 1.9, 0.2, y, z, -0.08, 0.012);
    for (const s of [-1, 1]) {
      upright(s * half * 0.78, z - 0.09, 0.13, y - 0.014, 0.01);
      endPlate(g, skin, s * half * 0.955, y - 0.012, z, 0.23, 0.035, 0.035);
    }
  } else if (kind === 4) {
    // GT wing hanging from swan necks: the mounts hook over and hold the upper surface
    const y = top(0.4, z - 0.25, z + 0.05) + 0.3;
    const zw = z + 0.07;
    wing(g, skin, 1.6, 0.29, y, zw, -0.1, 0.02);
    for (const s of [-1, 1]) {
      const x = s * 0.4;
      const from = z - 0.24;
      const a = height(x, from) - 0.006;
      const b = height(x, from + 0.11) - 0.006;
      const n = new THREE.Shape();
      n.moveTo(0, a);
      n.lineTo(0.11, b);
      n.bezierCurveTo(0.11, y - 0.05, 0.14, y + 0.055, 0.27, y + 0.055);
      n.quadraticCurveTo(0.34, y + 0.055, 0.35, y - 0.004);
      n.lineTo(0.315, y - 0.004);
      n.quadraticCurveTo(0.3, y + 0.022, 0.25, y + 0.024);
      n.bezierCurveTo(0.12, y + 0.03, 0.02, y - 0.08, 0, a);
      mesh(g, extrude(n, 0.014, 1, 0.003), skin).position.set(x, 0, from);
      foot(x, from, 0.11);
      endPlate(g, skin, s * 0.812, y - 0.012, zw, 0.33, 0.055, 0.085);
    }
  } else if (kind === 5) {
    // tall drift wing with big end washers
    const y = top(0.45, z - 0.15, z + 0.1) + 0.45;
    wing(g, skin, 1.64, 0.27, y, z + 0.08, -0.22, 0.015);
    for (const s of [-1, 1]) {
      upright(s * 0.45, z - 0.13, 0.15, y - 0.024, 0.09);
      endPlate(g, skin, s * 0.832, y, z + 0.08, 0.34, 0.11, 0.11);
      // alloy washers that hold the end plate to the element
      for (const dz of [-0.07, 0.07]) {
        const washer = mesh(g, new THREE.TorusGeometry(0.016, 0.006, 8, 20), metal);
        washer.rotation.y = Math.PI / 2;
        washer.position.set(s * 0.845, y + dz * 0.22, z + 0.08 + dz);
      }
    }
  } else {
    // double spoiler: a ducktail below and a second element above it
    buildSpoiler(g, 2, deck, d, skin, metal);
    const y = Math.max(top(0, z - 0.1, z + 0.1), top(half * 0.8, z - 0.1, z + 0.1)) + 0.3;
    wing(g, skin, 1.46, 0.24, y, z + 0.04, -0.12, 0.022);
    wing(g, skin, 1.4, 0.09, y + 0.055, z + 0.18, -0.42, 0.022);
    for (const s of [-1, 1]) {
      upright(s * half * 0.72, z - 0.19, 0.12, y - 0.026, 0.13);
      endPlate(g, skin, s * 0.74, y + 0.008, z + 0.08, 0.34, 0.085, 0.065);
    }
  }
}
