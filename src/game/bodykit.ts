/**
 * Garage parts built at run time. Every car is measured once (from its own vertices), so the
 * same spoilers, splitters, rims and plates fit the procedural, sample and Sketchfab models.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { components, splitTriangles } from "./geo";
import type { Tune } from "./tuning";

export interface Measure {
  frontZ: number;
  rearZ: number;
  /** rearmost point of the lower bumper (stock wings reach further back) */
  bumperZ: number;
  noseY: number;
  noseW: number;
  deckY: number;
  deckZ: number;
  deckW: number;
  sillY: number;
  sillX: number;
  fenderX: number;
  diffY: number;
  plateF: number;
  plateR: number;
}

export interface Mirror {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
}

/** Interior zones painted from the garage. */
export const ZONE = { seats: 1, doors: 2, console: 3, headliner: 4, rim: 5 } as const;

const under = (o: THREE.Object3D, names: RegExp) => {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (names.test(p.name)) return true;
  return false;
};

const meshesOf = (root: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && o.name !== "ao") out.push(m);
  });
  return out;
};

export function measure(root: THREE.Object3D): Measure {
  const points: number[] = [];
  const v = new THREE.Vector3();
  for (const m of meshesOf(root)) {
    if (under(m, /^(pivot_|steering_wheel)/)) continue;
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      points.push(v.x, v.y, v.z);
    }
  }
  const scan = (test: (x: number, y: number, z: number) => boolean, pick: (x: number, y: number, z: number) => number, max: boolean, fallback: number) => {
    let best = max ? -Infinity : Infinity;
    for (let i = 0; i < points.length; i += 3) {
      const [x, y, z] = [points[i], points[i + 1], points[i + 2]];
      if (!test(x, y, z)) continue;
      const q = pick(x, y, z);
      best = max ? Math.max(best, q) : Math.min(best, q);
    }
    return Number.isFinite(best) ? best : fallback;
  };
  const all = () => true;
  const frontZ = scan(all, (_x, _y, z) => z, false, -2.15);
  const rearZ = scan(all, (_x, _y, z) => z, true, 2.35);
  const nose = (_x: number, y: number, z: number) => z < frontZ + 0.3 && y < 0.5;
  const deck = (x: number, y: number, z: number) => Math.abs(x) < 0.3 && y < 1.1 && z > rearZ - 0.5 && z < rearZ - 0.18;
  const deckY = scan(deck, (_x, y) => y, true, 0.95);
  const sill = (_x: number, y: number, z: number) => z > -0.6 && z < 0.8 && y < 0.45;
  return {
    frontZ,
    rearZ,
    bumperZ: scan((x, y) => y > 0.25 && y < 0.62 && Math.abs(x) < 0.7, (_x, _y, z) => z, true, rearZ),
    noseY: scan(nose, (_x, y) => y, false, 0.2),
    noseW: scan(nose, (x) => Math.abs(x), true, 0.85),
    deckY,
    deckZ: scan((x, y, z) => deck(x, y, z) && y > deckY - 0.02, (_x, _y, z) => z, true, rearZ - 0.3),
    deckW: Math.min(0.82, scan((x, y, z) => z > rearZ - 0.45 && z < rearZ - 0.2 && y > deckY - 0.25 && y < deckY && x > 0, (x) => x, true, 0.75)),
    sillY: scan(sill, (_x, y) => y, false, 0.18),
    sillX: scan(sill, (x) => Math.abs(x), true, 0.92),
    fenderX: scan((_x, y, z) => z > -0.9 && z < -0.6 && y > 0.62 && y < 0.78, (x) => Math.abs(x), true, 0.9),
    diffY: scan((x, y, z) => z > rearZ - 0.55 && y < 0.7 && Math.abs(x) < 0.5, (_x, y) => y, false, 0.25),
    plateF: scan((x, y, z) => Math.abs(x) < 0.27 && y > 0.34 && y < 0.56 && z < 0, (_x, _y, z) => z, false, frontZ),
    plateR: scan((x, y, z) => Math.abs(x) < 0.27 && y > 0.62 && y < 0.84 && z > 0, (_x, _y, z) => z, true, rearZ),
  };
}

/** Give every cabin vertex a zone number so that the garage can recolour it, textures kept. */
export function assignZones(root: THREE.Object3D, eye: THREE.Vector3) {
  const v = new THREE.Vector3();
  const exterior = /^(paint|paintTex|glass|headLens|tailLens|tail|rim|chrome|trim)$/;
  for (const m of meshesOf(root)) {
    if (under(m, /^pivot_/)) continue;
    const wheel = under(m, /^(steering_wheel|InteriorSteeringCylinder)$/);
    const role = m.userData.role as string | undefined;
    if (!wheel && role && exterior.test(role)) continue;
    const g = m.geometry;
    const p = g.attributes.position;
    const zones = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      const x = Math.abs(v.x);
      const z = v.z - eye.z;
      let zone = 0;
      if (wheel) zone = ZONE.rim;
      else if (x < 0.84 && v.y > 0.3 && z > -0.95 && z < 0.8) {
        if (v.y > eye.y + 0.04) zone = x < 0.62 && z > -0.55 ? ZONE.headliner : 0;
        else if (x > 0.64) zone = v.y < eye.y - 0.14 && z > -0.62 && z < 0.45 ? ZONE.doors : 0;
        else if (x < 0.17 ? v.y < eye.y - 0.1 : z < -0.38 && v.y < eye.y - 0.12) zone = ZONE.console;
        else if (z > -0.3 && v.y < eye.y - 0.02) zone = ZONE.seats;
      }
      zones[i] = zone;
    }
    g.setAttribute("zone", new THREE.BufferAttribute(zones, 1));
  }
}

/** Per-car copy of a material with zone colours injected (works on top of any texture). */
export function zoneMaterial(source: THREE.MeshStandardMaterial, uniforms: { value: THREE.Vector4[] }) {
  const mat = source.clone();
  const before = source.onBeforeCompile;
  const key = source.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    before.call(mat, shader, renderer);
    shader.uniforms.uZone = uniforms;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float zone;\nflat varying float vZone;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvZone = zone;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec4 uZone[6];\nflat varying float vZone;")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\n{ int mi = int(vZone + 0.5); if (mi > 0 && uZone[mi].a > 0.5) metalnessFactor = 0.0; }")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n{ int ri = int(vZone + 0.5); if (ri > 0 && uZone[ri].a > 0.5) roughnessFactor = uZone[ri].a > 1.5 ? 1.0 : 0.42; }")
      .replace(
        "#include <map_fragment>",
        "#include <map_fragment>\n{ int zi = int(vZone + 0.5); if (zi > 0) { vec4 zc = uZone[zi]; if (zc.a > 0.5) { float l = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)); diffuseColor.rgb = zc.rgb * (0.6 + min(l * 3.0, 0.8)); } } }",
      );
  };
  mat.customProgramCacheKey = () => "zone|" + key;
  return mat;
}

/**
 * Locate the stock rear-view mirror, remove its (pale, empty) faces and report where it was,
 * so that the live mirror can take exactly that place.
 */
export function findMirror(root: THREE.Object3D, eye: THREE.Vector3): Mirror {
  const meshes = meshesOf(root).filter((m) => !under(m, /^(pivot_|steering_wheel)/));
  let best: THREE.Box3 | null = null;
  const size = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (const m of meshes) {
    const g = m.geometry;
    g.computeBoundingBox();
    const bb = g.boundingBox!.clone().applyMatrix4(m.matrixWorld);
    if (bb.max.y < eye.y - 0.1) continue;
    for (const part of components(g, m.matrixWorld)) {
      part.box.getSize(size);
      part.box.getCenter(c);
      if (Math.abs(c.x) > 0.09 || size.x < 0.13 || size.x > 0.36 || size.y < 0.04 || size.y > 0.15 || size.z > 0.2) continue;
      if (c.y < eye.y - 0.08 || c.y > eye.y + 0.24 || c.z > eye.z - 0.25 || c.z < eye.z - 1) continue;
      if (!best || size.x * size.y > (best.max.x - best.min.x) * (best.max.y - best.min.y)) best = part.box.clone();
    }
  }
  if (!best) return { x: 0, y: eye.y + 0.05, z: eye.z - 0.55, w: 0.24, h: 0.078 };
  const zone = best.clone().expandByScalar(0.008);
  for (const m of meshes) {
    const g = m.geometry;
    if (!g.boundingBox!.clone().applyMatrix4(m.matrixWorld).intersectsBox(zone)) continue;
    const cut = splitTriangles(g, (_, centre) => zone.containsPoint(c.copy(centre).applyMatrix4(m.matrixWorld)));
    if (cut.yes && cut.no) m.geometry = cut.no;
  }
  best.getSize(size);
  best.getCenter(c);
  return { x: c.x, y: c.y, z: best.max.z, w: Math.max(0.24, size.x * 1.08), h: Math.max(0.075, size.y * 1.08) };
}

// ------------------------------------------------------------------ parts
/** 2×2 twill weave. */
function carbonTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  for (let x = 0; x < 8; x++)
    for (let y = 0; y < 8; y++) {
      const across = (x + y) % 4 < 2;
      const gr = g.createLinearGradient(x * 8, y * 8, x * 8 + (across ? 8 : 0), y * 8 + (across ? 0 : 8));
      gr.addColorStop(0, "#15161a");
      gr.addColorStop(0.5, across ? "#4a4d55" : "#33353c");
      gr.addColorStop(1, "#15161a");
      g.fillStyle = gr;
      g.fillRect(x * 8, y * 8, 8, 8);
    }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(9, 9);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const CARBON = new THREE.MeshPhysicalMaterial({ map: carbonTexture(), roughness: 0.34, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05, side: THREE.DoubleSide });
const DARK = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.7 });
const STEEL = new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.18, metalness: 1 });
const BLACK_CHROME = new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.2, metalness: 1 });
const TITAN = new THREE.MeshStandardMaterial({ color: 0x6d6ad0, roughness: 0.25, metalness: 1 });
const DISC = new THREE.MeshStandardMaterial({ color: 0x6b6e73, roughness: 0.45, metalness: 0.9 });

const BOX = new THREE.BoxGeometry(1, 1, 1);
const PIPE = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).rotateX(Math.PI / 2);
const HOLE = new THREE.CircleGeometry(1, 32);

function part(parent: THREE.Object3D, mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number, geo: THREE.BufferGeometry = BOX) {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

/** Mesh with a geometry of its own, released together with its group. */
function custom(parent: THREE.Object3D, mat: THREE.Material, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.userData.ownGeo = true;
  parent.add(m);
  return m;
}

/** Flat part seen from above: `pts` are [x, z] pairs, the plate is `h` thick. */
function plan(pts: [number, number][], h: number) {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: true, bevelSize: h * 0.3, bevelThickness: h * 0.3, bevelSegments: 2 });
  g.rotateX(Math.PI / 2);
  g.translate(0, h / 2, 0);
  return g;
}

/** Side profile [z, y] swept across the width. */
function sweep(pts: [number, number][], width: number) {
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 });
  g.translate(0, 0, -width / 2);
  g.rotateY(-Math.PI / 2); // shape x -> car z
  return g;
}

const airfoil = (chord: number, t: number): [number, number][] => [
  [-chord / 2, 0], [-chord * 0.4, t], [-chord * 0.1, t * 1.15], [chord / 2, t * 0.5], [chord / 2, t * 0.1], [0, -t * 0.25], [-chord * 0.4, -t * 0.3],
];

export function exhaustPoints(k: Measure, tips: number): THREE.Vector3[] {
  const y = k.diffY + 0.13;
  const z = k.bumperZ - 0.06;
  const xs = tips === 2 ? [-0.6, -0.46, 0.46, 0.6] : [-0.52, 0.52];
  return xs.map((x) => new THREE.Vector3(x, y, z));
}

export function buildKit(k: Measure, t: Tune, paint: THREE.Material) {
  const g = new THREE.Group();
  g.name = "kit";
  const skin = t.kitPaint ? paint : CARBON;
  const trim = t.trim === "chrome" ? STEEL : t.trim === "black" ? BLACK_CHROME : CARBON;
  const { deckY: y, deckZ: z, deckW: w } = k;
  if (t.spoiler === 1) custom(g, skin, sweep([[-0.06, 0], [0.02, 0.012], [0.07, 0.05], [0.085, 0.045], [0.06, 0]], w * 1.6), 0, y - 0.004, z);
  if (t.spoiler === 2) custom(g, skin, sweep([[-0.16, 0], [-0.05, 0.02], [0.05, 0.055], [0.1, 0.1], [0.115, 0.092], [0.09, 0.028], [0.06, 0]], w * 1.65), 0, y - 0.012, Math.min(z, k.rearZ - 0.2) - 0.02);
  if (t.spoiler === 3) {
    custom(g, skin, sweep(airfoil(0.22, 0.028), w * 1.6), 0, y + 0.14, z);
    for (const s of [-1, 1]) custom(g, skin, sweep([[-0.06, 0], [0.06, 0], [0.05, 0.14], [-0.01, 0.14]], 0.05), s * w * 0.6, y - 0.005, z);
  }
  if (t.spoiler === 4) {
    custom(g, skin, sweep(airfoil(0.3, 0.032), 1.62), 0, y + 0.3, z + 0.02).rotation.x = -0.1;
    for (const s of [-1, 1]) {
      custom(g, CARBON, sweep([[-0.05, 0], [0.06, 0], [0.045, 0.3], [-0.005, 0.3]], 0.026), s * 0.46, y - 0.01, z - 0.01);
      custom(g, trim, sweep([[-0.18, -0.03], [0.14, -0.08], [0.18, 0.08], [-0.14, 0.05]], 0.016), s * 0.82, y + 0.3, z + 0.02);
    }
  }
  if (t.spoiler === 5) {
    custom(g, skin, sweep(airfoil(0.32, 0.034), 1.82), 0, y + 0.42, z + 0.06).rotation.x = -0.14;
    custom(g, CARBON, sweep(airfoil(0.11, 0.016), 1.5), 0, y + 0.47, z + 0.22).rotation.x = -0.4;
    for (const s of [-1, 1]) {
      const neck = new THREE.CatmullRomCurve3([[0, -0.02, -0.1], [0, 0.3, -0.1], [0, 0.48, -0.03], [0, 0.47, 0.06]].map((p) => new THREE.Vector3(...p)));
      custom(g, STEEL, new THREE.TubeGeometry(neck, 20, 0.018, 8), s * 0.34, y, z);
      custom(g, CARBON, sweep([[-0.2, -0.08], [0.18, -0.12], [0.22, 0.09], [-0.12, 0.05]], 0.022), s * 0.92, y + 0.42, z + 0.08);
    }
  }
  if (t.splitter) {
    const n = k.noseW;
    const f = k.frontZ;
    const lip: [number, number][] = [[-n, f + 0.3], [-n * 0.98, f + 0.1], [-n * 0.72, f - 0.03], [0, f - 0.085], [n * 0.72, f - 0.03], [n * 0.98, f + 0.1], [n, f + 0.3]];
    custom(g, skin, plan(lip, 0.024), 0, k.noseY - 0.008, 0);
    const edge = new THREE.CatmullRomCurve3(lip.slice(1, -1).map(([x, pz]) => new THREE.Vector3(x, 0, pz - 0.006)));
    custom(g, trim, new THREE.TubeGeometry(edge, 32, 0.007, 6), 0, k.noseY - 0.008, 0);
    for (const s of [-1, 1]) custom(g, CARBON, sweep([[0, 0], [0.24, 0], [0.24, 0.13], [0.17, 0.12]], 0.018), s * n * 0.95, k.noseY, f + 0.06);
  }
  if (t.skirts)
    for (const s of [-1, 1]) {
      const x = s * (k.sillX - 0.07);
      custom(g, skin, plan([[0, -0.82], [s * 0.1, -0.7], [s * 0.105, 0.95], [s * 0.04, 1.08], [-s * 0.04, 1.08], [-s * 0.04, -0.82]], 0.045), x, k.sillY + 0.025, 0.04);
      custom(g, trim, plan([[0, -0.7], [s * 0.022, -0.66], [s * 0.022, 0.92], [0, 0.96]], 0.008), x + s * 0.095, k.sillY + 0.004, 0.04);
      custom(g, CARBON, sweep([[0, 0], [0.18, 0], [0.18, 0.11]], 0.014), x + s * 0.09, k.sillY + 0.02, 0.9);
    }
  if (t.diffuser) {
    custom(g, skin, plan([[-0.6, -0.16], [0.6, -0.16], [0.66, 0.14], [-0.66, 0.14]], 0.02), 0, k.diffY + 0.01, k.bumperZ - 0.2).rotation.x = -0.18;
    for (const x of [-0.5, -0.25, 0, 0.25, 0.5]) custom(g, CARBON, sweep([[-0.16, 0], [0.14, -0.085], [0.14, 0.015]], 0.014), x, k.diffY + 0.02, k.bumperZ - 0.18);
  }
  if (t.vents)
    for (const s of [-1, 1])
      for (let i = 0; i < 3; i++) {
        part(g, DARK, 0.014, 0.19, 0.04, s * (k.fenderX + 0.004), 0.69, -0.8 + i * 0.08).rotation.x = 0.45;
        part(g, trim, 0.02, 0.19, 0.012, s * (k.fenderX + 0.006), 0.69, -0.823 + i * 0.08).rotation.x = 0.45;
      }
  if (t.tips) {
    const mat = t.tips === 3 ? TITAN : t.trim === "black" ? BLACK_CHROME : STEEL;
    const r = t.tips === 3 ? 0.085 : t.tips === 2 ? 0.055 : 0.065;
    mat.side = THREE.DoubleSide;
    for (const p of exhaustPoints(k, t.tips)) {
      part(g, mat, r, r, 0.2, p.x, p.y, p.z, PIPE);
      part(g, DARK, r * 0.9, r * 0.9, 1, p.x, p.y, p.z + 0.03, HOLE);
    }
  }
  if (t.plate.trim()) {
    const tex = plateTexture(t.plate, t.region);
    const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.12 });
    const geo = new THREE.PlaneGeometry(0.52, 0.112);
    for (const [py, pz, dir] of [[0.45, k.plateF - 0.012, -1], [0.73, k.plateR + 0.012, 1]]) {
      const plate = new THREE.Group();
      plate.position.set(0, py, pz);
      plate.rotation.y = dir < 0 ? Math.PI : 0;
      part(plate, BLACK_CHROME, 0.54, 0.13, 0.016, 0, 0, -0.01);
      const m = new THREE.Mesh(geo, face);
      m.userData.own = true;
      plate.add(m);
      for (const s of [-1, 1]) part(plate, STEEL, 0.007, 0.007, 1, s * 0.245, 0, 0.002, HOLE);
      g.add(plate);
    }
  }
  return g;
}

function plateTexture(text: string, region: string) {
  const c = document.createElement("canvas");
  c.width = 520;
  c.height = 112;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f4f4f0";
  g.fillRect(0, 0, 520, 112);
  g.strokeStyle = g.fillStyle = "#101010";
  g.lineWidth = 6;
  g.strokeRect(4, 4, 512, 104);
  g.fillRect(392, 4, 5, 104);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "bold 76px 'Arial Narrow', Arial, sans-serif";
  g.fillText(text.toUpperCase().slice(0, 9), 200, 60, 364);
  g.font = "bold 52px Arial, sans-serif";
  g.fillText(region.slice(0, 3), 456, 44, 100);
  g.font = "bold 24px Arial, sans-serif";
  g.fillText("RUS", 434, 89);
  for (const [i, colour] of ["#fff", "#1c57a5", "#d52b1e"].entries()) {
    g.fillStyle = colour;
    g.fillRect(466, 80 + i * 6, 30, 6);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function disposeKit(g: THREE.Object3D) {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.userData.ownGeo) m.geometry.dispose();
    if (!m.userData.own) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    mat.map?.dispose();
    mat.dispose();
    m.geometry.dispose();
  });
  g.removeFromParent();
}

// ------------------------------------------------------------------ wheels
/** One spoke from the hub (y = r0) to the lip (y = r), tapered from w0 to w1 and leaning by `lean`. */
function spokeGeo(r0: number, r: number, w0: number, w1: number, lean = 0) {
  const shape = new THREE.Shape([
    new THREE.Vector2(-w0 / 2, r0), new THREE.Vector2(w0 / 2, r0),
    new THREE.Vector2(lean + w1 / 2, r), new THREE.Vector2(lean - w1 / 2, r),
  ]);
  return new THREE.ExtrudeGeometry(shape, { depth: 0.014, bevelEnabled: true, bevelSize: Math.min(0.004, w1 * 0.2), bevelThickness: 0.005, bevelSegments: 2 });
}

/** Custom wheel built around the X axis; `side` = -1 left, 1 right. */
export function buildRim(style: number, r: number, mat: THREE.Material, side: number) {
  const g = new THREE.Group();
  const face = new THREE.Group(); // local +Z points out of the car
  face.rotation.y = (side * Math.PI) / 2;
  g.add(face);
  const dish = style === 5 ? -0.075 : 0;
  // well, barrel and the brake disc seen between the spokes
  part(face, DARK, r, r, 1, 0, 0, -0.105, HOLE);
  const barrel = part(face, BLACK_CHROME, r * 0.97, r * 0.97, 0.11, 0, 0, -0.05, PIPE);
  barrel.material = BLACK_CHROME;
  BLACK_CHROME.side = THREE.DoubleSide;
  custom(face, DISC, new THREE.RingGeometry(r * 0.28, r * 0.78, 40), 0, 0, -0.082);
  custom(face, style === 5 ? STEEL : mat, new THREE.TorusGeometry(r * 0.98, style === 5 ? 0.022 : 0.017, 12, 48), 0, 0, 0.004);
  if (style === 5) {
    custom(face, STEEL, new THREE.CylinderGeometry(r * 0.96, r * 0.74, 0.07, 48, 1, true).rotateX(Math.PI / 2), 0, 0, -0.033);
    custom(face, mat, new THREE.TorusGeometry(r * 0.74, 0.009, 8, 48), 0, 0, -0.064);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      part(face, STEEL, 0.007, 0.007, 1, Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9, -0.004, HOLE);
    }
  }
  const outer = style === 5 ? r * 0.75 : r * 0.96;
  const one: THREE.BufferGeometry[] =
    style === 1 ? [spokeGeo(r * 0.16, outer, r * 0.3, r * 0.17)]
    : style === 2 ? [-1, 1].map((s) => spokeGeo(r * 0.18, outer, r * 0.07, r * 0.05, s * r * 0.16))
    : style === 3 ? [-1, 1].map((s) => spokeGeo(r * 0.2, outer, r * 0.045, r * 0.035, s * r * 0.34))
    : style === 4 ? [spokeGeo(r * 0.2, outer, r * 0.2, r * 0.56, r * 0.22)]
    : style === 5 ? [spokeGeo(r * 0.16, outer, r * 0.2, r * 0.12)]
    : style === 6 ? [spokeGeo(r * 0.16, r * 0.56, r * 0.2, r * 0.14), ...[-1, 1].map((s) => spokeGeo(r * 0.5, outer, r * 0.1, r * 0.075, s * r * 0.2))]
    : [spokeGeo(r * 0.2, outer, r * 0.09, r * 0.065, r * 0.05)];
  const count = [5, 5, 10, 7, 6, 5, 14][style - 1] ?? 5;
  const all: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) for (const s of one) all.push(s.clone().rotateZ((i / count) * Math.PI * 2));
  const spokes = mergeGeometries(all);
  all.forEach((a) => a.dispose());
  one.forEach((a) => a.dispose());
  // concave face: the spokes dive towards the hub
  const p = spokes.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const rad = Math.min(1, Math.hypot(p.getX(i), p.getY(i)) / outer);
    p.setZ(i, p.getZ(i) - (style === 4 ? 0.008 : 0.034) * (1 - rad * rad));
  }
  custom(face, mat, spokes, 0, 0, dish - 0.006);
  custom(face, mat, new THREE.CylinderGeometry(r * 0.22, r * 0.26, 0.026, 32).rotateX(Math.PI / 2), 0, 0, dish - 0.026);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    part(face, STEEL, 0.01, 0.01, 1, Math.cos(a) * r * 0.155, Math.sin(a) * r * 0.155, dish - 0.012, HOLE);
  }
  part(face, BLACK_CHROME, r * 0.085, r * 0.085, 1, 0, 0, dish - 0.011, HOLE);
  return g;
}
