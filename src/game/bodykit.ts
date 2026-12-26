/**
 * Garage parts built at run time. Every car is measured once (from its own vertices), so the
 * same spoilers, splitters, rims and plates fit the procedural, sample and Sketchfab models.
 */
import * as THREE from "three";
import { components, splitTriangles } from "./geo";
import type { Tune } from "./tuning";

export interface Measure {
  frontZ: number;
  rearZ: number;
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
    noseY: scan(nose, (_x, y) => y, false, 0.2),
    noseW: scan(nose, (x) => Math.abs(x), true, 0.85),
    deckY,
    deckZ: scan((x, y, z) => deck(x, y, z) && y > deckY - 0.02, (_x, _y, z) => z, true, rearZ - 0.3),
    deckW: Math.min(0.82, scan((x, y, z) => z > rearZ - 0.45 && z < rearZ - 0.2 && y > deckY - 0.25 && y < deckY && x > 0, (x) => x, true, 0.75)),
    sillY: scan(sill, (_x, y) => y, false, 0.18),
    sillX: scan(sill, (x) => Math.abs(x), true, 0.92),
    fenderX: scan((_x, y, z) => z > -0.9 && z < -0.6 && y > 0.62 && y < 0.78, (x) => Math.abs(x), true, 0.9),
    diffY: scan((x, y, z) => z > rearZ - 0.35 && y < 0.7 && Math.abs(x) < 0.5, (_x, y) => y, false, 0.25),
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
const CARBON = new THREE.MeshStandardMaterial({ color: 0x141519, roughness: 0.34, metalness: 0.55 });
const DARK = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.7 });
const STEEL = new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.18, metalness: 1 });
const BLACK_CHROME = new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.2, metalness: 1 });
const TITAN = new THREE.MeshStandardMaterial({ color: 0x6d6ad0, roughness: 0.25, metalness: 1 });

const BOX = new THREE.BoxGeometry(1, 1, 1);
const PIPE = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true).rotateX(Math.PI / 2);
const HOLE = new THREE.CircleGeometry(1, 20);

function part(parent: THREE.Object3D, mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number, geo: THREE.BufferGeometry = BOX) {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

export function exhaustPoints(k: Measure, tips: number): THREE.Vector3[] {
  const y = k.diffY + 0.13;
  const z = k.rearZ - 0.04;
  const xs = tips === 2 ? [-0.6, -0.46, 0.46, 0.6] : [-0.52, 0.52];
  return xs.map((x) => new THREE.Vector3(x, y, z));
}

export function buildKit(k: Measure, t: Tune, paint: THREE.Material) {
  const g = new THREE.Group();
  g.name = "kit";
  const trim = t.trim === "chrome" ? STEEL : t.trim === "black" ? BLACK_CHROME : CARBON;
  const { deckY: y, deckZ: z, deckW: w } = k;
  if (t.spoiler === 1) part(g, paint, w * 1.6, 0.025, 0.09, 0, y + 0.012, z);
  if (t.spoiler === 2) part(g, paint, w * 1.7, 0.035, 0.26, 0, y + 0.05, z + 0.02).rotation.x = -0.34;
  if (t.spoiler === 3) {
    part(g, paint, w * 1.6, 0.03, 0.2, 0, y + 0.14, z);
    for (const s of [-1, 1]) part(g, paint, 0.06, 0.15, 0.1, s * w * 0.6, y + 0.06, z);
  }
  if (t.spoiler === 4) {
    part(g, CARBON, 1.62, 0.03, 0.27, 0, y + 0.3, z + 0.02).rotation.x = -0.1;
    for (const s of [-1, 1]) {
      part(g, CARBON, 0.035, 0.3, 0.09, s * 0.46, y + 0.14, z);
      part(g, trim, 0.025, 0.14, 0.34, s * 0.82, y + 0.3, z + 0.02);
    }
  }
  if (t.spoiler === 5) {
    part(g, CARBON, 1.82, 0.028, 0.3, 0, y + 0.42, z + 0.06).rotation.x = -0.14;
    part(g, CARBON, 1.5, 0.018, 0.1, 0, y + 0.47, z + 0.22).rotation.x = -0.4;
    for (const s of [-1, 1]) {
      part(g, STEEL, 0.03, 0.46, 0.05, s * 0.34, y + 0.23, z - 0.03).rotation.x = 0.25;
      part(g, STEEL, 0.03, 0.03, 0.18, s * 0.34, y + 0.45, z + 0.04);
      part(g, CARBON, 0.03, 0.2, 0.4, s * 0.92, y + 0.42, z + 0.08);
    }
  }
  if (t.splitter) {
    part(g, CARBON, k.noseW * 1.92, 0.028, 0.34, 0, k.noseY - 0.005, k.frontZ + 0.13);
    part(g, trim, k.noseW * 1.92, 0.014, 0.02, 0, k.noseY + 0.012, k.frontZ - 0.035);
    for (const s of [-1, 1]) part(g, CARBON, 0.02, 0.1, 0.24, s * k.noseW * 0.95, k.noseY + 0.05, k.frontZ + 0.2);
  }
  if (t.skirts)
    for (const s of [-1, 1]) {
      part(g, CARBON, 0.09, 0.07, 1.72, s * (k.sillX - 0.04), k.sillY + 0.02, 0.17);
      part(g, trim, 0.012, 0.014, 1.72, s * (k.sillX + 0.006), k.sillY + 0.045, 0.17);
    }
  if (t.diffuser) {
    part(g, CARBON, 1.35, 0.025, 0.42, 0, k.diffY, k.rearZ - 0.2).rotation.x = -0.18;
    for (const x of [-0.6, -0.3, 0, 0.3, 0.6]) part(g, CARBON, 0.022, 0.12, 0.36, x, k.diffY + 0.02, k.rearZ - 0.17);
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
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 });
    const geo = new THREE.PlaneGeometry(0.52, 0.112);
    const front = new THREE.Mesh(geo, mat);
    front.position.set(0, 0.45, k.plateF - 0.012);
    front.rotation.y = Math.PI;
    const rear = new THREE.Mesh(geo, mat);
    rear.position.set(0, 0.73, k.plateR + 0.012);
    front.userData.own = rear.userData.own = true;
    g.add(front, rear);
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
  g.fillText("RUS", 456, 89);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function disposeKit(g: THREE.Group) {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.userData.own) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    mat.map?.dispose();
    mat.dispose();
    m.geometry.dispose();
  });
  g.removeFromParent();
}

/** Custom wheel face, built around the X axis; `side` = -1 left, 1 right. */
export function buildRim(style: number, r: number, mat: THREE.Material, side: number) {
  const g = new THREE.Group();
  const face = new THREE.Group(); // local +Z points out of the car
  face.rotation.y = (side * Math.PI) / 2;
  g.add(face);
  const deep = style === 5 ? -0.07 : 0;
  part(face, DARK, r, r, 1, 0, 0, deep - 0.004, HOLE);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(r * 0.98, style === 5 ? 0.028 : 0.016, 10, 40), style === 5 ? STEEL : mat);
  face.add(lip);
  if (style === 5) {
    const barrel = part(face, STEEL, r * 0.96, r * 0.96, 0.07, 0, 0, -0.036, PIPE);
    (barrel.material as THREE.Material).side = THREE.DoubleSide;
  }
  const [count, width] = [
    [5, 0.05],
    [10, 0.026],
    [18, 0.011],
    [9, 0.09],
    [6, 0.045],
  ][style - 1];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const spoke = part(face, mat, width, r * 0.98, 0.022, -Math.sin(a) * r * 0.49, Math.cos(a) * r * 0.49, deep + 0.012);
    spoke.rotation.z = a;
    if (style === 4) spoke.rotation.y = 0.5;
  }
  part(face, mat, r * 0.24, r * 0.24, 1, 0, 0, deep + 0.028, HOLE);
  part(face, STEEL, r * 0.08, r * 0.08, 1, 0, 0, deep + 0.031, HOLE);
  return g;
}
