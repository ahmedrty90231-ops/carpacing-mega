/**
 * Procedural, detailed models of Lada Priora, BMW M5 F90 and Mercedes-AMG CLS 63.
 * Bodies are lofted from cross-sections (with real wheel wells), details are projected
 * onto the curved nose / tail. Frame: forward = -Z, front axle z=-1.16, rear z=+1.5.
 */
import * as THREE from "three";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { AXLE_F, AXLE_R, WHEEL_R } from "./physics";

export type ProcId = "priora" | "m5" | "cls63";

type Curve = [number, number][]; // [z, value]
type XY = [number, number];

interface Body {
  zf: number;
  zr: number;
  width: Curve;
  bottom: Curve;
  belt: Curve;
  top: Curve;
  roof: Curve;
  roofW: number;
  roofFrom: number;
  roofTo: number;
  bPillar: number;
  cPillar: number;
  bow: [number, number];
  eye: [number, number, number];
  wheel: "priora" | "m5" | "amg";
  caliper: number;
  plate: string;
  region: string;
  /** lamp glow positions [x, y] */
  head: XY;
  tail: XY;
  rearPlate: number;
  frontPlate: number;
}

const BODIES: Record<ProcId, Body> = {
  priora: {
    zf: -2.08, zr: 2.3,
    width: [[-2.08, 0.77], [-1.75, 0.84], [-1.2, 0.86], [1.5, 0.86], [2.0, 0.84], [2.3, 0.79]],
    bottom: [[-2.08, 0.3], [-1.7, 0.25], [2.0, 0.26], [2.3, 0.31]],
    belt: [[-2.08, 0.71], [-1.4, 0.83], [-0.75, 0.92], [0.4, 0.95], [1.5, 1.0], [2.3, 0.99]],
    top: [[-2.08, 0.75], [-1.7, 0.84], [-0.8, 0.96], [0.4, 0.96], [1.4, 1.0], [1.75, 1.07], [2.2, 1.07], [2.3, 1.02]],
    roof: [[-0.85, 0.93], [-0.5, 1.19], [-0.15, 1.41], [0.2, 1.47], [0.7, 1.47], [1.1, 1.41], [1.45, 1.23], [1.75, 1.03]],
    roofW: 0.63, roofFrom: -0.12, roofTo: 1.08, bPillar: 0.44, cPillar: 1.12,
    bow: [0.17, 0.11], eye: [-0.34, 1.2, 0.24], wheel: "priora", caliper: 0xb3261e, plate: "А 163 КС", region: "163",
    head: [0.52, 0.63], tail: [0.56, 0.87], rearPlate: 0.71, frontPlate: 0.42,
  },
  m5: {
    zf: -2.14, zr: 2.36,
    width: [[-2.14, 0.84], [-1.8, 0.94], [-1.16, 0.97], [-0.4, 0.935], [0.9, 0.94], [1.5, 0.975], [2.1, 0.94], [2.36, 0.86]],
    bottom: [[-2.14, 0.23], [-1.8, 0.2], [2.0, 0.23], [2.36, 0.29]],
    belt: [[-2.14, 0.72], [-1.5, 0.83], [-0.8, 0.92], [0.5, 0.95], [1.6, 1.02], [2.36, 0.99]],
    top: [[-2.14, 0.76], [-1.7, 0.86], [-0.8, 0.96], [0.5, 0.97], [1.6, 1.02], [2.0, 1.07], [2.36, 1.03]],
    roof: [[-0.85, 0.93], [-0.48, 1.2], [-0.08, 1.39], [0.35, 1.45], [0.8, 1.44], [1.2, 1.37], [1.6, 1.19], [1.88, 1.04]],
    roofW: 0.66, roofFrom: -0.08, roofTo: 1.12, bPillar: 0.45, cPillar: 1.32,
    bow: [0.2, 0.13], eye: [-0.37, 1.19, 0.24], wheel: "m5", caliper: 0x1557b0, plate: "М 555 МР", region: "77",
    head: [0.56, 0.66], tail: [0.56, 0.88], rearPlate: 0.71, frontPlate: 0.38,
  },
  cls63: {
    zf: -2.16, zr: 2.38,
    width: [[-2.16, 0.81], [-1.8, 0.93], [-1.16, 0.96], [0.2, 0.93], [1.5, 0.965], [2.1, 0.91], [2.38, 0.81]],
    bottom: [[-2.16, 0.23], [-1.8, 0.2], [2.0, 0.23], [2.38, 0.28]],
    belt: [[-2.16, 0.69], [-1.6, 0.8], [-0.7, 0.91], [0.4, 0.94], [1.3, 1.0], [1.9, 0.98], [2.38, 0.87]],
    top: [[-2.16, 0.73], [-1.75, 0.85], [-0.6, 0.96], [0.4, 0.96], [1.3, 1.01], [1.9, 1.03], [2.25, 0.99], [2.38, 0.91]],
    roof: [[-0.68, 0.92], [-0.28, 1.2], [0.08, 1.35], [0.5, 1.4], [0.9, 1.37], [1.35, 1.26], [1.75, 1.13], [2.02, 1.02]],
    roofW: 0.6, roofFrom: 0.02, roofTo: 1.0, bPillar: 0.5, cPillar: 1.3,
    bow: [0.24, 0.17], eye: [-0.36, 1.17, 0.3], wheel: "amg", caliper: 0xc81e14, plate: "С 063 МС", region: "99",
    head: [0.57, 0.62], tail: [0.52, 0.76], rearPlate: 0.6, frontPlate: 0.36,
  },
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function at(c: Curve, z: number) {
  if (z <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) {
    if (z <= c[i][0]) {
      const t = (z - c[i - 1][0]) / (c[i][0] - c[i - 1][0]);
      return lerp(c[i - 1][1], c[i][1], t);
    }
  }
  return c[c.length - 1][1];
}

// ------------------------------------------------------------------ materials
const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
const phys = (p: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(p);
const MAT = {
  paint: phys({ color: 0x888888, metalness: 0.6, roughness: 0.35, clearcoat: 1 }),
  glass: phys({ color: 0x1a242c, metalness: 0.2, roughness: 0.03, transparent: true, opacity: 0.45 }),
  chrome: std({ color: 0xdfe4ea, metalness: 1, roughness: 0.12 }),
  rim: std({ color: 0xc7cbd1, metalness: 1, roughness: 0.28 }),
  black: phys({ color: 0x0b0c0e, roughness: 0.25, metalness: 0.3, clearcoat: 0.7, side: THREE.DoubleSide }),
  plastic: std({ color: 0x151618, roughness: 0.75, side: THREE.DoubleSide }),
  interior: std({ color: 0x1d1e22, roughness: 0.9, side: THREE.DoubleSide }),
  leather: std({ color: 0x3a2a26, roughness: 0.6 }),
  tyre: std({ color: 0x111112, roughness: 0.92 }),
  disc: std({ color: 0x6c7076, metalness: 0.9, roughness: 0.45 }),
  lens: phys({ color: 0xdfe8f0, metalness: 0.75, roughness: 0.06, clearcoat: 1 }),
  lensDark: phys({ color: 0x39434d, metalness: 0.85, roughness: 0.08, clearcoat: 1 }),
  led: std({ color: 0xffffff, emissive: 0xdfefff, emissiveIntensity: 0.55 }),
  amber: std({ color: 0xd97a10, roughness: 0.2, metalness: 0.3 }),
  tail: std({ color: 0x7d0a0c, roughness: 0.14, metalness: 0.35 }),
  screen: std({ color: 0x080d14, emissive: 0x1d4666, emissiveIntensity: 0.25, roughness: 0.15 }),
};

function mesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, role?: string, shadow = false) {
  const m = new THREE.Mesh(geo, mat);
  if (role) m.userData.role = role;
  m.castShadow = shadow;
  parent.add(m);
  return m;
}
const boxAt = (p: THREE.Object3D, mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, role?: string) => {
  const m = mesh(p, new THREE.BoxGeometry(w, h, d), mat, role);
  m.position.set(x, y, z);
  return m;
};
const tube = (p: THREE.Object3D, pts: THREE.Vector3[], r: number, mat: THREE.Material, role?: string) => {
  const path = new THREE.CurvePath<THREE.Vector3>();
  for (let i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(pts[i - 1], pts[i]));
  return mesh(p, new THREE.TubeGeometry(path, Math.max(8, pts.length * 3), r, 6, false), mat, role);
};

// ------------------------------------------------------------------ lofting
/** Stitches equally sized rings into a surface; `pick` assigns a material to every quad. */
function loft(rings: THREE.Vector3[][], closed: boolean, pick: (seg: number, z: number) => string, extra?: (idx: number[], keys: string[], pos: THREE.Vector3[]) => void) {
  const pos = rings.flat();
  const n = rings[0].length;
  const idx: number[] = [];
  const keys: string[] = [];
  for (let s = 0; s < rings.length - 1; s++) {
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = s * n + i;
      const b = s * n + ((i + 1) % n);
      const c = a + n;
      const d = b + n;
      const k = pick(i, (pos[a].z + pos[c].z) / 2);
      idx.push(a, b, c, b, d, c);
      keys.push(k, k);
    }
  }
  extra?.(idx, keys, pos);
  const g = new THREE.BufferGeometry().setFromPoints(pos);
  g.setIndex(idx);
  const creased = toCreasedNormals(g, Math.PI / 4.2);
  const P = creased.attributes.position.array as Float32Array;
  const N = creased.attributes.normal.array as Float32Array;
  const out = new Map<string, { p: number[]; n: number[] }>();
  keys.forEach((k, t) => {
    let e = out.get(k);
    if (!e) out.set(k, (e = { p: [], n: [] }));
    for (let j = t * 9; j < t * 9 + 9; j++) {
      e.p.push(P[j]);
      e.n.push(N[j]);
    }
  });
  return [...out].map(([key, { p, n: nn }]) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(nn, 3));
    return { key, geo };
  });
}

interface Shell {
  faceF: (x: number, y: number) => number;
  faceR: (x: number, y: number) => number;
  sideX: (z: number, y: number) => number;
}

function buildShell(b: Body, chassis: THREE.Object3D): Shell {
  const faceF = (x: number, y: number) => b.zf + b.bow[0] * Math.pow(Math.abs(x) / 0.9, 3) + 0.14 * Math.max(0, y - 0.55);
  const faceR = (x: number, y: number) => b.zr - b.bow[1] * Math.pow(Math.abs(x) / 0.9, 3) - 0.12 * Math.max(0, y - 0.75);
  const R = 0.435;
  const arch = (z: number) => {
    for (const a of [-AXLE_F, AXLE_R]) {
      const d = Math.abs(z - a);
      if (d < R) return WHEEL_R + Math.sqrt(R * R - d * d);
    }
    return 0;
  };
  const ringAt = (z: number): XY[] => {
    const yb = at(b.bottom, z);
    const ya = Math.max(yb, arch(z));
    const flare = ya > yb ? 0.012 : 0;
    const w = at(b.width, z) + flare;
    const belt = Math.max(at(b.belt, z), ya + 0.07);
    const top = Math.max(at(b.top, z), belt);
    const mid = yb + (belt - yb) * 0.55;
    const wi = w - 0.34;
    return [
      [0, yb],
      [wi, yb],
      [wi, ya],
      [w * 0.95, ya],
      [w * 0.99, Math.max(ya + 0.02, yb + 0.12)],
      [w, Math.max(ya + 0.03, mid)],
      [w * 0.975, Math.max(ya + 0.05, belt - 0.11)],
      [w * 0.93, belt],
      [w * 0.7, lerp(belt, top, 0.75)],
      [0, top],
    ];
  };
  const zs = new Set<number>([b.zf, b.zr]);
  for (let z = b.zf + 0.07; z < b.zr - 0.02; z += 0.07) zs.add(Math.round(z * 1000) / 1000);
  for (const a of [-AXLE_F, AXLE_R]) for (let i = 0; i <= 10; i++) zs.add(a - R + (i / 10) * R * 2);
  for (const c of [a1(b.top), a1(b.belt)].flat()) if (c > b.zf && c < b.zr) zs.add(c);
  const stations = [...zs].sort((a, c) => a - c).filter((z, i, l) => i === 0 || z - l[i - 1] > 0.012);
  const rings = stations.map((z) => {
    const half = ringAt(z);
    const full = [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y] as XY)];
    return full.map(([x, y]) => {
      let vz = z;
      const df = z - b.zf;
      const dr = b.zr - z;
      if (df < 0.5) vz += (faceF(x, y) - b.zf) * Math.pow(1 - df / 0.5, 2);
      if (dr < 0.5) vz += (faceR(x, y) - b.zr) * Math.pow(1 - dr / 0.5, 2);
      return new THREE.Vector3(x, y, vz);
    });
  });
  const cabinFrom = b.roof[0][0] + 0.02;
  const cabinTo = b.roof[b.roof.length - 1][0] - 0.02;
  const parts = loft(
    rings,
    true,
    (seg, z) => {
      if (seg <= 2 || seg >= 15) return "plastic";
      if (seg >= 7 && seg <= 10 && z > cabinFrom && z < cabinTo) return "interior";
      return "paint";
    },
    (idx, keys, pos) => {
      const n = rings[0].length;
      // nose and tail caps as concentric rings that follow the curved face
      for (const front of [true, false]) {
        const base = front ? 0 : (rings.length - 1) * n;
        const ring = pos.slice(base, base + n);
        const cy = (ring[0].y + ring[9].y) / 2;
        let prev = ring.map((_, i) => base + i);
        for (const t of [0.8, 0.55, 0.3, 0]) {
          const cur = ring.map((p) => {
            const x = p.x * t;
            const y = cy + (p.y - cy) * t;
            pos.push(new THREE.Vector3(x, y, front ? faceF(x, y) : faceR(x, y)));
            return pos.length - 1;
          });
          for (let i = 0; i < n; i++) {
            const j = (i + 1) % n;
            const tri = [prev[i], prev[j], cur[i], prev[j], cur[j], cur[i]];
            if (front) tri.reverse();
            idx.push(...tri);
            keys.push("paint", "paint");
          }
          prev = cur;
        }
      }
    },
  );
  for (const { key, geo } of parts) {
    if (key === "paint") mesh(chassis, geo, MAT.paint, "paint", true);
    else mesh(chassis, geo, key === "plastic" ? MAT.plastic : MAT.interior, undefined, key === "plastic");
  }

  // ---------------- greenhouse ----------------
  const gz: number[] = [];
  const g0 = b.roof[0][0];
  const g1 = b.roof[b.roof.length - 1][0];
  const marks = [b.roofFrom, b.roofTo, b.bPillar - 0.045, b.bPillar + 0.045, b.cPillar];
  for (let z = g0; z < g1; z += 0.09) gz.push(z);
  gz.push(g1, ...marks);
  gz.sort((a, c) => a - c);
  const gr = gz
    .filter((z, i) => i === 0 || z - gz[i - 1] > 0.01)
    .map((z) => {
      const base = at(b.belt, z) - 0.015;
      const topY = Math.max(at(b.roof, z), base + 0.004);
      const f = clamp((topY - base) / 0.35, 0, 1);
      const wb = at(b.width, z) * 0.89;
      const wt = lerp(wb, b.roofW, f);
      const half: XY[] = [
        [wb, base],
        [lerp(wb, wt, 0.45) + 0.02 * f, lerp(base, topY, 0.5)],
        [wt, topY - 0.05 * f],
        [wt * 0.9, topY - 0.012 * f],
        [0, topY + 0.018 * f],
      ];
      return [...half, ...half.slice(0, -1).reverse().map(([x, y]) => [-x, y] as XY)].map(([x, y]) => new THREE.Vector3(x, y, z));
    });
  for (const { key, geo } of loft(gr, false, (seg, z) => {
    const s = seg < 4 ? seg : 7 - seg;
    if (s === 2) return z < b.roofFrom ? "black" : "paint";
    if (s === 3) return z > b.roofFrom && z < b.roofTo ? "paint" : "glass";
    if (Math.abs(z - b.bPillar) < 0.045) return "black";
    return z > b.cPillar ? "paint" : "glass";
  })) {
    if (key === "paint") mesh(chassis, geo, MAT.paint, "paint", true);
    else if (key === "glass") mesh(chassis, geo, MAT.glass, "glass");
    else mesh(chassis, geo, MAT.black);
  }

  const sideX = (z: number, y: number) => {
    const r = ringAt(z);
    for (let i = 3; i < 7; i++) {
      const [x0, y0] = r[i];
      const [x1, y1] = r[i + 1];
      if (y >= y0 && y <= y1) return lerp(x0, x1, (y - y0) / Math.max(0.001, y1 - y0));
    }
    return y < r[3][1] ? r[3][0] : r[7][0];
  };
  return { faceF, faceR, sideX };
}
const a1 = (c: Curve) => c.map((p) => p[0]);

// ------------------------------------------------------------------ details projected on nose / tail
function makeFace(chassis: THREE.Object3D, shell: Shell, front: boolean) {
  const f = front ? shell.faceF : shell.faceR;
  const dir = front ? -1 : 1;
  const point = (x: number, y: number, off: number) => new THREE.Vector3(x, y, f(x, y) + dir * off);
  /** filled polygon following the curved surface */
  const poly = (pts: XY[], mat: THREE.Material, off = 0.012, role?: string, mirror = false) => {
    for (const sx of mirror ? [1, -1] : [1]) {
      const contour = pts.map(([x, y]) => new THREE.Vector2(x * sx, y));
      if (THREE.ShapeUtils.isClockWise(contour)) contour.reverse();
      let tris = THREE.ShapeUtils.triangulateShape(contour, []).map((t) => t.map((i) => contour[i]));
      for (let k = 0; k < 3; k++) {
        tris = tris.flatMap(([a, b, c]) => {
          const ab = a.clone().add(b).multiplyScalar(0.5);
          const bc = b.clone().add(c).multiplyScalar(0.5);
          const ca = c.clone().add(a).multiplyScalar(0.5);
          return [
            [a, ab, ca],
            [ab, b, bc],
            [ca, bc, c],
            [ab, bc, ca],
          ];
        });
      }
      const verts = tris.flatMap((t) => (front ? [t[0], t[2], t[1]] : t).map((p) => point(p.x, p.y, off)));
      const g = new THREE.BufferGeometry().setFromPoints(verts);
      g.computeVertexNormals();
      mesh(chassis, g, mat, role);
    }
  };
  const line = (pts: XY[], r: number, mat: THREE.Material, off = 0.018, role?: string, mirror = false) => {
    for (const sx of mirror ? [1, -1] : [1]) {
      const out: THREE.Vector3[] = [];
      for (let i = 1; i < pts.length; i++) {
        for (let k = i === 1 ? 0 : 1; k <= 8; k++) out.push(point(lerp(pts[i - 1][0], pts[i][0], k / 8) * sx, lerp(pts[i - 1][1], pts[i][1], k / 8), off));
      }
      tube(chassis, out, r, mat, role);
    }
  };
  const outline = (pts: XY[], r: number, mat: THREE.Material, role?: string, mirror = false) => line([...pts, pts[0]], r, mat, 0.018, role, mirror);
  return { point, poly, line, outline };
}
type Face = ReturnType<typeof makeFace>;

function circlePts(cx: number, cy: number, rx: number, ry: number, n = 20): XY[] {
  return Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * Math.PI * 2) * rx, cy + Math.sin((i / n) * Math.PI * 2) * ry] as XY);
}

const plateCache = new Map<string, THREE.Material>();
function plateMat(text: string, region: string) {
  let m = plateCache.get(text);
  if (!m) {
    const c = document.createElement("canvas");
    c.width = 520;
    c.height = 112;
    const g = c.getContext("2d")!;
    g.fillStyle = "#f4f4ef";
    g.fillRect(0, 0, 520, 112);
    g.strokeStyle = "#111";
    g.lineWidth = 6;
    g.strokeRect(6, 6, 508, 100);
    g.strokeRect(380, 6, 4, 100);
    g.fillStyle = "#111";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "bold 72px Arial, sans-serif";
    g.fillText(text, 196, 60, 350);
    g.font = "bold 50px Arial, sans-serif";
    g.fillText(region, 448, 42);
    g.font = "bold 24px Arial, sans-serif";
    g.fillText("RUS", 430, 86);
    ["#fff", "#1c4fc4", "#d52b1e"].forEach((col, i) => {
      g.fillStyle = col;
      g.fillRect(462, 74 + i * 8, 34, 8);
    });
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    m = std({ map: t, roughness: 0.5 });
    plateCache.set(text, m);
  }
  return m;
}
function plate(chassis: THREE.Object3D, b: Body, shell: Shell, front: boolean, y: number) {
  const m = mesh(chassis, new THREE.PlaneGeometry(0.52, 0.112), plateMat(b.plate, b.region));
  m.position.set(0, y, (front ? shell.faceF(0.2, y) - 0.03 : shell.faceR(0.2, y) + 0.03));
  if (front) m.rotation.y = Math.PI;
}

function roundPipe(chassis: THREE.Object3D, x: number, y: number, z: number, r: number) {
  const outer = mesh(chassis, new THREE.CylinderGeometry(r, r, 0.2, 20, 1, true), MAT.chrome, "chrome");
  outer.rotation.x = Math.PI / 2;
  outer.position.set(x, y, z - 0.05);
  const lip = mesh(chassis, new THREE.TorusGeometry(r, 0.009, 8, 20), MAT.chrome, "chrome");
  lip.position.set(x, y, z + 0.05);
  const hole = mesh(chassis, new THREE.CircleGeometry(r * 0.92, 20), MAT.plastic);
  hole.position.set(x, y, z + 0.035);
}

// ------------------------------------------------------------------ front and rear of each car
function prioraEnds(F: Face, R: Face, chassis: THREE.Object3D, sh: Shell) {
  // elongated swept headlights
  const head: XY[] = [[0.27, 0.6], [0.34, 0.665], [0.62, 0.7], [0.735, 0.69], [0.71, 0.6], [0.52, 0.565]];
  F.poly(head, MAT.lens, 0.012, undefined, true);
  F.outline(head, 0.008, MAT.black, undefined, true);
  F.poly(circlePts(0.45, 0.625, 0.04, 0.036), MAT.lensDark, 0.018, undefined, true);
  F.poly(circlePts(0.58, 0.64, 0.035, 0.033), MAT.lensDark, 0.018, undefined, true);
  F.poly([[0.66, 0.625], [0.705, 0.622], [0.715, 0.675], [0.67, 0.68]], MAT.amber, 0.019, undefined, true);
  // signature grille with chrome bars and emblem
  const grille: XY[] = [[-0.25, 0.665], [0.25, 0.665], [0.21, 0.54], [-0.21, 0.54]];
  F.poly(grille, MAT.plastic);
  F.outline(grille, 0.011, MAT.chrome, "chrome");
  F.line([[-0.232, 0.62], [0.232, 0.62]], 0.008, MAT.chrome, 0.02, "chrome");
  F.line([[-0.22, 0.578], [0.22, 0.578]], 0.008, MAT.chrome, 0.02, "chrome");
  F.poly(circlePts(0, 0.668, 0.062, 0.042), MAT.black, 0.026);
  F.outline(circlePts(0, 0.668, 0.062, 0.042), 0.008, MAT.chrome, "chrome");
  F.line([[-0.045, 0.66], [0.03, 0.66], [0.012, 0.695], [0.004, 0.66]], 0.0045, MAT.chrome, 0.034, "chrome");
  F.poly([[-0.48, 0.5], [0.48, 0.5], [0.4, 0.34], [-0.4, 0.34]], MAT.plastic);
  F.line([[-0.43, 0.43], [0.43, 0.43]], 0.009, MAT.black, 0.02);
  F.poly(circlePts(0.57, 0.42, 0.055, 0.04), MAT.lens, 0.014, undefined, true);
  F.line([[-0.6, 0.32], [0.6, 0.32]], 0.016, MAT.plastic, 0.01);

  const tail: XY[] = [[0.37, 0.81], [0.4, 0.945], [0.7, 0.95], [0.735, 0.82], [0.6, 0.78]];
  R.poly(tail, MAT.tail, 0.012, "tail", true);
  R.outline(tail, 0.007, MAT.chrome, "chrome", true);
  R.poly([[0.42, 0.84], [0.6, 0.835], [0.6, 0.868], [0.42, 0.872]], MAT.lens, 0.018, undefined, true);
  R.poly([[0.62, 0.845], [0.69, 0.85], [0.685, 0.91], [0.625, 0.91]], MAT.amber, 0.018, undefined, true);
  R.line([[-0.37, 0.87], [0.37, 0.87]], 0.014, MAT.chrome, 0.015, "chrome");
  R.poly(circlePts(0, 0.95, 0.045, 0.03), MAT.chrome, 0.018, "chrome");
  R.poly([[-0.34, 0.79], [0.34, 0.79], [0.34, 0.63], [-0.34, 0.63]], MAT.plastic, 0.008);
  R.poly([[-0.62, 0.53], [0.62, 0.53], [0.55, 0.39], [-0.55, 0.39]], MAT.plastic);
  R.poly([[0.5, 0.49], [0.66, 0.49], [0.66, 0.455], [0.5, 0.455]], MAT.tail, 0.02, "tail", true);
  roundPipe(chassis, 0.45, 0.33, sh.faceR(0.45, 0.33), 0.042);
}

function m5Ends(F: Face, R: Face, chassis: THREE.Object3D, sh: Shell, b: Body) {
  // narrow headlights with twin LED "angel eyes"
  const head: XY[] = [[0.34, 0.62], [0.36, 0.69], [0.74, 0.715], [0.79, 0.69], [0.7, 0.625]];
  F.poly(head, MAT.lensDark, 0.012, undefined, true);
  F.outline(head, 0.008, MAT.black, undefined, true);
  F.line([[0.38, 0.632], [0.4, 0.675], [0.51, 0.68], [0.54, 0.638]], 0.008, MAT.led, 0.022, undefined, true);
  F.line([[0.57, 0.64], [0.59, 0.682], [0.7, 0.687], [0.71, 0.648]], 0.008, MAT.led, 0.022, undefined, true);
  // double kidneys with vertical slats
  const kidney: XY[] = [[0.03, 0.685], [0.09, 0.705], [0.29, 0.705], [0.325, 0.67], [0.29, 0.555], [0.08, 0.545], [0.035, 0.58]];
  F.poly(kidney, MAT.plastic, 0.012, undefined, true);
  F.outline(kidney, 0.014, MAT.chrome, "chrome", true);
  for (let x = 0.08; x < 0.3; x += 0.044) F.line([[x, 0.565], [x + 0.004, 0.69]], 0.0065, MAT.black, 0.022, undefined, true);
  // aggressive bumper: three air intakes, blades and splitter
  F.poly([[-0.37, 0.49], [0.37, 0.49], [0.3, 0.29], [-0.3, 0.29]], MAT.plastic);
  F.line([[-0.34, 0.42], [0.34, 0.42]], 0.009, MAT.black, 0.022);
  F.line([[-0.31, 0.35], [0.31, 0.35]], 0.009, MAT.black, 0.022);
  F.poly([[0.45, 0.52], [0.79, 0.55], [0.76, 0.29], [0.55, 0.28], [0.4, 0.34]], MAT.plastic, 0.012, undefined, true);
  F.line([[0.46, 0.4], [0.76, 0.43]], 0.014, MAT.black, 0.024, undefined, true);
  F.line([[0.44, 0.52], [0.53, 0.3]], 0.018, MAT.black, 0.024, undefined, true);
  F.line([[-0.8, 0.26], [-0.4, 0.245], [0.4, 0.245], [0.8, 0.26]], 0.028, MAT.black, 0.03);

  const tail: XY[] = [[0.33, 0.85], [0.36, 0.94], [0.8, 0.945], [0.83, 0.83], [0.7, 0.8], [0.66, 0.865]];
  R.poly(tail, MAT.tail, 0.012, "tail", true);
  R.outline(tail, 0.008, MAT.black, undefined, true);
  R.line([[0.38, 0.905], [0.75, 0.912], [0.775, 0.84]], 0.007, MAT.lens, 0.022, undefined, true);
  R.poly(circlePts(0, 0.93, 0.045, 0.045), MAT.chrome, 0.016, "chrome");
  R.poly(circlePts(0, 0.93, 0.03, 0.03), MAT.screen, 0.022);
  R.poly([[-0.34, 0.79], [0.34, 0.79], [0.34, 0.63], [-0.34, 0.63]], MAT.plastic, 0.008);
  [0x2b8fe0, 0x1c2f7a, 0xd01f26].forEach((color, i) => R.poly([[0.42 + i * 0.022, 0.75], [0.44 + i * 0.022, 0.75], [0.455 + i * 0.022, 0.79], [0.435 + i * 0.022, 0.79]], std({ color }), 0.016));
  // diffuser with fins and four round tail pipes
  R.poly([[-0.72, 0.56], [0.72, 0.56], [0.66, 0.31], [-0.66, 0.31]], MAT.plastic);
  for (const x of [-0.21, -0.07, 0.07, 0.21]) boxAt(chassis, MAT.black, 0.018, 0.12, 0.2, x, 0.36, sh.faceR(x, 0.36) - 0.04);
  for (const sx of [-1, 1]) for (const x of [0.37, 0.53]) roundPipe(chassis, sx * x, 0.42, sh.faceR(x, 0.42) + 0.02, 0.064);
  // lip spoiler
  const z = b.zr - 0.14;
  tube(chassis, [-0.68, -0.34, 0, 0.34, 0.68].map((x) => new THREE.Vector3(x, at(b.top, z) + 0.022 - x * x * 0.045, sh.faceR(x, 1.03) - 0.04)), 0.022, MAT.black);
}

function clsEnds(F: Face, R: Face, chassis: THREE.Object3D, sh: Shell, b: Body) {
  // raked headlights
  const head: XY[] = [[0.38, 0.555], [0.47, 0.625], [0.75, 0.69], [0.775, 0.665], [0.66, 0.565], [0.5, 0.535]];
  F.poly(head, MAT.lens, 0.012, undefined, true);
  F.outline(head, 0.008, MAT.black, undefined, true);
  F.line([[0.43, 0.565], [0.53, 0.62], [0.74, 0.672]], 0.008, MAT.led, 0.024, undefined, true);
  F.poly(circlePts(0.56, 0.588, 0.038, 0.03), MAT.lensDark, 0.02, undefined, true);
  F.poly(circlePts(0.66, 0.622, 0.034, 0.028), MAT.lensDark, 0.02, undefined, true);
  // grille with a single bar and the three-pointed star
  const grille: XY[] = [[-0.31, 0.665], [0.31, 0.665], [0.35, 0.58], [0.25, 0.445], [-0.25, 0.445], [-0.35, 0.58]];
  F.poly(grille, MAT.plastic);
  F.outline(grille, 0.012, MAT.chrome, "chrome");
  for (let x = -0.26; x <= 0.27; x += 0.052) for (const y of [0.485, 0.525, 0.615, 0.645]) F.poly(circlePts(x, y, 0.008, 0.008, 6), MAT.chrome, 0.018, "chrome");
  F.line([[-0.34, 0.57], [-0.1, 0.57]], 0.016, MAT.chrome, 0.024, "chrome");
  F.line([[0.1, 0.57], [0.34, 0.57]], 0.016, MAT.chrome, 0.024, "chrome");
  F.poly(circlePts(0, 0.57, 0.095, 0.095, 28), MAT.black, 0.028);
  F.outline(circlePts(0, 0.57, 0.095, 0.095, 28), 0.01, MAT.chrome, "chrome");
  for (const a of [Math.PI / 2, (Math.PI * 7) / 6, (Math.PI * 11) / 6]) F.line([[0, 0.57], [Math.cos(a) * 0.087, 0.57 + Math.sin(a) * 0.087]], 0.009, MAT.chrome, 0.038, "chrome");
  // AMG bumper
  F.poly([[0.4, 0.47], [0.77, 0.51], [0.73, 0.29], [0.47, 0.28]], MAT.plastic, 0.012, undefined, true);
  F.line([[0.43, 0.39], [0.73, 0.41]], 0.012, MAT.chrome, 0.024, "chrome", true);
  F.poly([[-0.36, 0.4], [0.36, 0.4], [0.3, 0.28], [-0.3, 0.28]], MAT.plastic);
  F.line([[-0.76, 0.265], [-0.4, 0.245], [0.4, 0.245], [0.76, 0.265]], 0.022, MAT.chrome, 0.028, "chrome");

  const tail: XY[] = [[0.27, 0.73], [0.34, 0.79], [0.74, 0.82], [0.76, 0.74], [0.5, 0.7]];
  R.poly(tail, MAT.tail, 0.012, "tail", true);
  R.outline(tail, 0.007, MAT.chrome, "chrome", true);
  R.line([[0.33, 0.745], [0.5, 0.765], [0.72, 0.785]], 0.008, MAT.lens, 0.022, undefined, true);
  R.line([[-0.27, 0.73], [0.27, 0.73]], 0.011, MAT.chrome, 0.016, "chrome");
  R.outline(circlePts(0, 0.81, 0.055, 0.055, 24), 0.007, MAT.chrome, "chrome");
  for (const a of [Math.PI / 2, (Math.PI * 7) / 6, (Math.PI * 11) / 6]) R.line([[0, 0.81], [Math.cos(a) * 0.05, 0.81 + Math.sin(a) * 0.05]], 0.005, MAT.chrome, 0.022, "chrome");
  R.poly([[-0.34, 0.68], [0.34, 0.68], [0.34, 0.52], [-0.34, 0.52]], MAT.plastic, 0.008);
  R.poly([[-0.72, 0.5], [0.72, 0.5], [0.66, 0.29], [-0.66, 0.29]], MAT.plastic);
  for (const x of [-0.18, 0, 0.18]) boxAt(chassis, MAT.black, 0.018, 0.1, 0.16, x, 0.34, sh.faceR(x, 0.34) - 0.03);
  // four rectangular AMG tail pipes
  for (const sx of [-1, 1]) {
    for (const x of [0.34, 0.54]) {
      const z = sh.faceR(x, 0.4) + 0.03;
      boxAt(chassis, MAT.plastic, 0.15, 0.08, 0.04, sx * x, 0.4, z);
      for (const dy of [-0.047, 0.047]) boxAt(chassis, MAT.chrome, 0.17, 0.016, 0.1, sx * x, 0.4 + dy, z, "chrome");
      for (const dx of [-0.077, 0.077]) boxAt(chassis, MAT.chrome, 0.016, 0.094, 0.1, sx * x + dx, 0.4, z, "chrome");
    }
  }
  const z = b.zr - 0.16;
  tube(chassis, [-0.6, -0.3, 0, 0.3, 0.6].map((x) => new THREE.Vector3(x, at(b.top, z) + 0.012 - x * x * 0.05, sh.faceR(x, 0.93) - 0.03)), 0.016, MAT.black);
}

// ------------------------------------------------------------------ sides and interior
function sides(chassis: THREE.Object3D, b: Body, sh: Shell, id: ProcId) {
  const side = (z: number, y: number, sx: number, off = 0.006) => new THREE.Vector3(sx * (sh.sideX(z, y) + off), y, z);
  for (const sx of [-1, 1]) {
    // door seams
    for (const z of [-0.66, 0.46, 1.04]) {
      const hi = at(b.belt, z) - 0.02;
      const lo = z > 1 ? 0.78 : 0.32;
      tube(chassis, Array.from({ length: 9 }, (_, i) => side(z + (z > 1 && i < 4 ? (4 - i) * 0.02 : 0), lerp(lo, hi, i / 8), sx, 0.002)), 0.0045, MAT.plastic);
    }
    for (const z of [0.2, 0.86]) {
      const p = side(z, at(b.belt, z) - 0.12, sx, 0.012);
      boxAt(chassis, id === "priora" ? MAT.paint : MAT.chrome, 0.028, 0.036, 0.16, p.x, p.y, p.z, id === "priora" ? "paint" : "chrome");
    }
    // window surround
    const zs = Array.from({ length: 16 }, (_, i) => lerp(b.roof[0][0] + 0.12, b.cPillar + 0.2, i / 15));
    tube(chassis, zs.map((z) => new THREE.Vector3(sx * (at(b.width, z) * 0.9 + 0.012), at(b.belt, z) + 0.002, z)), 0.011, MAT.chrome, "chrome");
    // side skirt
    boxAt(chassis, id === "priora" ? MAT.plastic : MAT.black, 0.07, 0.085, 1.74, sx * (at(b.width, 0.17) - 0.035), at(b.bottom, 0) + 0.02, 0.17);
    // mirrors
    const mz = b.roof[0][0] + 0.24;
    const my = at(b.belt, mz) + 0.075;
    const mx = at(b.width, mz) + 0.1;
    boxAt(chassis, MAT.black, 0.14, 0.035, 0.07, sx * (mx - 0.1), my - 0.05, mz);
    const cap = mesh(chassis, new THREE.SphereGeometry(1, 16, 10), MAT.paint, "paint", true);
    cap.scale.set(0.12, 0.072, 0.082);
    cap.position.set(sx * mx, my, mz);
    boxAt(chassis, MAT.lens, 0.17, 0.085, 0.012, sx * mx, my, mz + 0.072);
    boxAt(chassis, MAT.amber, 0.1, 0.014, 0.02, sx * (mx + 0.02), my, mz - 0.078);
    if (id !== "priora") {
      // fender vent / AMG badge strip
      for (const dy of [0, 0.035]) tube(chassis, [side(-0.68, 0.7 + dy, sx, 0.008), side(-0.5, 0.71 + dy, sx, 0.008)], 0.009, MAT.chrome, "chrome");
    } else {
      // moulding line
      tube(chassis, Array.from({ length: 10 }, (_, i) => side(lerp(-0.66, 1.0, i / 9), 0.56, sx, 0.004)), 0.016, MAT.plastic);
    }
  }
  const fin = mesh(chassis, new THREE.ConeGeometry(0.045, 0.1, 4), MAT.black);
  fin.position.set(0, at(b.roof, b.roofTo - 0.1) + 0.045, b.roofTo - 0.1);
  fin.scale.set(0.5, 1, 1.9);
  // wipers
  for (const x of [-0.42, 0.06]) tube(chassis, [new THREE.Vector3(x, at(b.belt, b.roof[0][0]) + 0.02, b.roof[0][0] + 0.02), new THREE.Vector3(x + 0.4, at(b.belt, b.roof[0][0]) + 0.075, b.roof[0][0] + 0.09)], 0.008, MAT.plastic);
}

function interior(root: THREE.Object3D, chassis: THREE.Object3D, b: Body) {
  const cowl = b.roof[0][0];
  const belt = at(b.belt, 0);
  boxAt(chassis, MAT.interior, 1.46, 0.11, 0.3, 0, belt - 0.015, cowl + 0.3);
  const screen = boxAt(chassis, MAT.screen, 0.2, 0.08, 0.02, 0, belt + 0.08, cowl + 0.4);
  screen.rotation.x = -0.2;
  boxAt(chassis, MAT.screen, 0.16, 0.035, 0.02, b.eye[0], belt + 0.045, cowl + 0.42);
  const seat = (x: number, z: number, h: number) => {
    const back = boxAt(chassis, MAT.leather, 0.44, h, 0.12, x, belt - 0.2 + h / 2, z);
    back.rotation.x = 0.16;
    boxAt(chassis, MAT.leather, 0.22, 0.13, 0.1, x, belt - 0.11 + h, z + h * 0.1);
  };
  seat(b.eye[0], b.eye[2] + 0.3, 0.38);
  seat(-b.eye[0], b.eye[2] + 0.3, 0.38);
  boxAt(chassis, MAT.leather, 1.3, 0.2, 0.14, 0, belt + 0.04, 1.2);
  boxAt(chassis, MAT.black, 0.2, 0.06, 0.04, 0, at(b.roof, b.roofFrom) - 0.09, b.roofFrom);
  // steering wheel: local Y is the column axis
  const holder = new THREE.Group();
  holder.position.set(b.eye[0], b.eye[1] - 0.28, b.eye[2] - 0.57);
  holder.rotation.x = 1.2;
  const sw = new THREE.Group();
  sw.name = "steering_wheel";
  holder.add(sw);
  const ring = mesh(sw, new THREE.TorusGeometry(0.175, 0.022, 10, 32), MAT.plastic);
  ring.rotation.x = Math.PI / 2;
  mesh(sw, new THREE.CylinderGeometry(0.055, 0.055, 0.04, 16), MAT.black);
  boxAt(sw, MAT.plastic, 0.33, 0.018, 0.035, 0, 0, 0);
  boxAt(sw, MAT.plastic, 0.035, 0.018, 0.17, 0, 0, 0.085);
  root.add(holder);
}

// ------------------------------------------------------------------ wheels
function wheelParts(style: Body["wheel"]) {
  const tyrePts = [[0.262, -0.105], [0.31, -0.135], [0.345, -0.128], [0.36, -0.095], [0.36, 0.095], [0.345, 0.128], [0.31, 0.135], [0.262, 0.105]].map(([r, h]) => new THREE.Vector2(r, h));
  const tyre = new THREE.LatheGeometry(tyrePts, 36).rotateZ(-Math.PI / 2);
  const barrel = new THREE.CylinderGeometry(0.266, 0.266, 0.2, 36, 1, true).rotateZ(Math.PI / 2);
  const lip = new THREE.TorusGeometry(0.256, 0.016, 8, 40).rotateY(Math.PI / 2).translate(0.108, 0, 0);
  const metal: THREE.BufferGeometry[] = [lip.toNonIndexed()];
  const spoke = (angle: number, width: number, splay = 0) => {
    const g = new THREE.BoxGeometry(0.028, 0.22, width);
    g.translate(0, 0.145, 0);
    if (splay) {
      g.translate(0, -0.05, 0);
      g.rotateX(splay);
      g.translate(0, 0.05, 0);
    }
    g.rotateX(angle);
    g.translate(0.092, 0, 0);
    metal.push(g.toNonIndexed());
  };
  if (style === "priora") for (let i = 0; i < 7; i++) spoke((i / 7) * Math.PI * 2, 0.052);
  else if (style === "m5")
    for (let i = 0; i < 5; i++) {
      spoke((i / 5) * Math.PI * 2 - 0.13, 0.03, 0.09);
      spoke((i / 5) * Math.PI * 2 + 0.13, 0.03, -0.09);
    }
  else for (let i = 0; i < 14; i++) spoke((i / 14) * Math.PI * 2, 0.022, i % 2 ? 0.07 : -0.07);
  metal.push(new THREE.CylinderGeometry(0.07, 0.085, 0.055, 20).rotateZ(-Math.PI / 2).translate(0.09, 0, 0).toNonIndexed());
  return { tyre, barrel, rim: mergeGeometries(metal)! };
}

function wheels(root: THREE.Object3D, b: Body) {
  const g = wheelParts(b.wheel);
  const caliperMat = std({ color: b.caliper, roughness: 0.35, metalness: 0.4 });
  const track = at(b.width, -AXLE_F) - 0.135;
  ["fl", "fr", "rl", "rr"].forEach((name, i) => {
    const sx = i % 2 ? 1 : -1;
    const pivot = new THREE.Group();
    pivot.name = "pivot_" + name;
    pivot.position.set(sx * track, WHEEL_R, i < 2 ? -AXLE_F : AXLE_R);
    const spin = new THREE.Group();
    spin.name = "spin_" + name;
    const face = new THREE.Group();
    face.rotation.y = sx > 0 ? 0 : Math.PI;
    mesh(face, g.tyre, MAT.tyre, undefined, true);
    mesh(face, g.barrel, MAT.black);
    mesh(face, g.rim, MAT.rim, "rim");
    const disc = mesh(face, new THREE.CylinderGeometry(0.2, 0.2, 0.025, 28).rotateZ(Math.PI / 2), MAT.disc);
    disc.position.x = 0.02;
    const badge = mesh(face, new THREE.CircleGeometry(0.038, 16).rotateY(Math.PI / 2), MAT.black);
    badge.position.x = 0.12;
    spin.add(face);
    pivot.add(spin);
    const caliper = mesh(pivot, new THREE.TorusGeometry(0.17, 0.038, 8, 12, 1.25), caliperMat);
    caliper.rotation.set(0, Math.PI / 2, 0);
    caliper.rotateZ(Math.PI / 2 - 0.2);
    caliper.position.x = sx * 0.045;
    root.add(pivot);
  });
}

/** Merge all static chassis meshes per material and role to keep draw calls low. */
function optimise(chassis: THREE.Object3D) {
  const groups = new Map<string, { mat: THREE.Material; role?: string; shadow: boolean; geos: THREE.BufferGeometry[] }>();
  chassis.updateMatrixWorld(true);
  const meshes = chassis.children.filter((o) => (o as THREE.Mesh).isMesh) as THREE.Mesh[];
  for (const m of meshes) {
    const mat = m.material as THREE.Material;
    const key = mat.uuid + (m.userData.role ?? "");
    let e = groups.get(key);
    if (!e) groups.set(key, (e = { mat, role: m.userData.role, shadow: false, geos: [] }));
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.applyMatrix4(m.matrix);
    e.geos.push(g);
    e.shadow ||= m.castShadow;
    chassis.remove(m);
  }
  groups.forEach((e) => {
    const merged = mergeGeometries(e.geos);
    if (merged) mesh(chassis, merged, e.mat, e.role, e.shadow);
  });
}

export function buildProceduralModel(id: ProcId) {
  const b = BODIES[id];
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  chassis.name = "chassis";
  root.add(chassis);
  const sh = buildShell(b, chassis);
  const F = makeFace(chassis, sh, true);
  const R = makeFace(chassis, sh, false);
  if (id === "priora") prioraEnds(F, R, chassis, sh);
  else if (id === "m5") m5Ends(F, R, chassis, sh, b);
  else clsEnds(F, R, chassis, sh, b);
  plate(chassis, b, sh, true, b.frontPlate);
  plate(chassis, b, sh, false, b.rearPlate);
  sides(chassis, b, sh, id);
  optimise(chassis);
  interior(chassis, chassis, b);
  wheels(root, b);
  root.userData.eye = b.eye;
  root.userData.lamps = {
    head: [b.head[0], b.head[1], sh.faceF(b.head[0], b.head[1]) - 0.05],
    tail: [b.tail[0], b.tail[1], sh.faceR(b.tail[0], b.tail[1]) + 0.05],
    reverse: [0.3, 0.55, sh.faceR(0.3, 0.55) + 0.05],
  };
  return { root, length: b.zr - b.zf };
}
