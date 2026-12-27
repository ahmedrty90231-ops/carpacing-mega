/**
 * Light procedural bodies for city traffic. Every type is a handful of merged geometries (one per
 * material), so that any number of cars of that type costs the same few draw calls.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type TrafficType = "sedan" | "hatch" | "crossover" | "coupe";

interface Shape {
  /** half length of the car */
  half: number;
  sill: number;
  nose: number;
  /** hood front, windscreen base, boot base and tail: [forward, height] */
  deck: [number, number][];
  /** windscreen base, roof front, roof rear, rear window base */
  cabin: [number, number][];
  wheel: number;
}

export const SHAPES: Record<TrafficType, Shape> = {
  sedan: { half: 2.3, sill: 0.3, nose: 0.68, deck: [[2.12, 0.78], [0.92, 0.95], [-1.5, 1.0], [-2.2, 0.97]], cabin: [[0.9, 0.95], [0.18, 1.45], [-0.85, 1.47], [-1.55, 1.0]], wheel: 0.34 },
  hatch: { half: 2.05, sill: 0.3, nose: 0.7, deck: [[1.9, 0.8], [0.88, 0.97], [-1.6, 1.04], [-1.95, 1.02]], cabin: [[0.86, 0.97], [0.14, 1.49], [-1.45, 1.5], [-1.92, 1.02]], wheel: 0.33 },
  crossover: { half: 2.25, sill: 0.36, nose: 0.86, deck: [[2.08, 0.98], [0.94, 1.12], [-1.9, 1.16], [-2.18, 1.12]], cabin: [[0.92, 1.12], [0.28, 1.7], [-1.72, 1.72], [-2.14, 1.14]], wheel: 0.37 },
  coupe: { half: 2.25, sill: 0.27, nose: 0.6, deck: [[2.05, 0.69], [0.66, 0.9], [-1.65, 0.96], [-2.16, 0.94]], cabin: [[0.64, 0.9], [-0.12, 1.3], [-0.78, 1.31], [-1.7, 0.96]], wheel: 0.34 },
};

const AXLE = 1.33;

/** Extrude a side outline ([forward, height]) across the width; forward becomes -Z. */
function side(shape: THREE.Shape, width: number, bevel: number) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, curveSegments: 8, bevelEnabled: bevel > 0, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 2 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

/** Narrow the upper parts (tumblehome) and the two ends (plan view). */
function sculpt(g: THREE.BufferGeometry, belt: number, half: number) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i);
    x *= 1 - Math.max(0, p.getY(i) - belt) * 0.26;
    x *= 1 - Math.max(0, Math.abs(p.getZ(i)) - (half - 0.6)) * 0.14;
    p.setX(i, x);
  }
  g.computeVertexNormals();
  return g;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0) => new THREE.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z);

function merge(list: THREE.BufferGeometry[]) {
  return mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)))!;
}

export function buildBody(type: TrafficType) {
  const s = SHAPES[type];
  const { half, sill, wheel } = s;
  const belt = s.deck[1][1];
  const tailY = s.deck[3][1];
  const arch = wheel + 0.07;

  // lower body with real wheel arches cut into the outline
  const lower = new THREE.Shape();
  lower.moveTo(-half + 0.08, sill + 0.08);
  for (const u of [-AXLE, AXLE]) {
    const a = Math.asin(THREE.MathUtils.clamp((sill - wheel) / arch, -1, 1));
    lower.lineTo(u - Math.cos(a) * arch, sill);
    lower.absarc(u, wheel, arch, Math.PI - a, a, true);
  }
  lower.lineTo(half - 0.1, sill);
  lower.quadraticCurveTo(half, sill + 0.05, half, sill + 0.2);
  lower.lineTo(half - 0.03, s.nose);
  for (const [u, y] of s.deck) lower.lineTo(u, y);
  lower.quadraticCurveTo(-half, tailY - 0.02, -half, tailY - 0.22);
  lower.lineTo(-half + 0.02, sill + 0.2);

  const [w0, r0, r1, w1] = s.cabin;
  const glassShape = new THREE.Shape();
  glassShape.moveTo(w0[0], w0[1] - 0.04);
  glassShape.lineTo(r0[0], r0[1] - 0.03);
  glassShape.quadraticCurveTo((r0[0] + r1[0]) / 2, r0[1] + 0.04, r1[0], r1[1] - 0.03);
  glassShape.lineTo(w1[0], w1[1] - 0.04);
  const roofShape = new THREE.Shape();
  roofShape.moveTo(r0[0] + 0.09, r0[1] - 0.07);
  roofShape.lineTo(r0[0], r0[1] + 0.012);
  roofShape.quadraticCurveTo((r0[0] + r1[0]) / 2, r0[1] + 0.1, r1[0], r1[1] + 0.012);
  roofShape.lineTo(r1[0] - 0.1, r1[1] - 0.08);
  roofShape.quadraticCurveTo((r0[0] + r1[0]) / 2, r0[1] + 0.03, r0[0] + 0.09, r0[1] - 0.07);

  const paint: THREE.BufferGeometry[] = [sculpt(side(lower, 1.84, 0.06), belt, half), sculpt(side(roofShape, 1.66, 0.03), belt, half)];
  const dark: THREE.BufferGeometry[] = [];
  // pillars follow the tumblehome of the glass
  const lean = (y: number) => 0.83 * (1 - Math.max(0, y - belt) * 0.26);
  const pillar = (a: [number, number], b: [number, number], t: number, list: THREE.BufferGeometry[]) => {
    const du = b[0] - a[0];
    const dy = b[1] - a[1];
    for (const sx of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.035, Math.hypot(du, dy), t).rotateX(Math.atan2(-du, dy));
      const p = g.attributes.position;
      const um = (a[0] + b[0]) / 2;
      const ym = (a[1] + b[1]) / 2;
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + sx * (lean(p.getY(i) + ym) + 0.008), p.getY(i) + ym, p.getZ(i) - um);
      list.push(g);
    }
  };
  pillar([w0[0], w0[1]], [r0[0], r0[1] - 0.04], 0.07, paint);
  pillar([w1[0], w1[1]], [r1[0], r1[1] - 0.04], type === "coupe" ? 0.14 : 0.1, paint);
  const mid = (r0[0] + r1[0]) / 2 + (type === "coupe" ? -0.2 : 0);
  pillar([mid, belt], [mid, r0[1] - 0.04], 0.09, dark);

  // mirrors
  for (const sx of [-1, 1]) {
    paint.push(box(0.2, 0.12, 0.13, sx * 1.02, belt + 0.1, -(w0[0] - 0.12)));
    dark.push(box(0.12, 0.04, 0.06, sx * 0.91, belt + 0.05, -(w0[0] - 0.12)));
  }
  // dark core seen inside the arches, grille, sills, bumper inserts
  dark.push(box(1.3, s.nose - sill - 0.14, half * 2 - 0.5, 0, (s.nose + sill) / 2 - 0.03, 0));
  dark.push(box(0.82, 0.19, 0.05, 0, s.nose - 0.13, -half - 0.005));
  dark.push(box(1.3, 0.12, 0.05, 0, sill + 0.14, -half + 0.005), box(1.4, 0.14, 0.05, 0, sill + 0.16, half - 0.005));
  for (const sx of [-1, 1]) dark.push(box(0.05, 0.11, 1.7, sx * 0.91, sill + 0.06, 0));
  const chrome: THREE.BufferGeometry[] = [box(0.86, 0.025, 0.03, 0, s.nose - 0.03, -half - 0.025)];
  for (let i = 0; i < 3; i++) chrome.push(box(0.74, 0.012, 0.02, 0, s.nose - 0.08 - i * 0.045, -half - 0.033));
  // door handles
  for (const sx of [-1, 1]) for (const u of [0.2, -0.75]) chrome.push(box(0.02, 0.03, 0.14, sx * 0.925, belt - 0.12, -u));

  const head: THREE.BufferGeometry[] = [];
  const tail: THREE.BufferGeometry[] = [];
  const brake: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    head.push(box(0.36, 0.1, 0.07, sx * 0.62, s.nose - 0.05, -half + 0.005));
    tail.push(box(0.4, 0.11, 0.07, sx * 0.62, tailY - 0.2, half - 0.005));
    brake.push(box(0.42, 0.13, 0.04, sx * 0.62, tailY - 0.2, half + 0.025));
  }
  brake.push(box(0.34, 0.035, 0.05, 0, r1[1] - 0.09, -r1[0] + 0.06));

  const plates = [
    new THREE.PlaneGeometry(0.52, 0.12).rotateY(Math.PI).translate(0, sill + 0.15, -half - 0.035),
    new THREE.PlaneGeometry(0.52, 0.12).translate(0, tailY - 0.3, half + 0.032),
  ];

  return {
    paint: merge(paint),
    glass: sculpt(side(glassShape, 1.66, 0.02), belt, half),
    dark: merge(dark),
    chrome: merge(chrome),
    head: merge(head),
    tail: merge(tail),
    brake: merge(brake),
    plates: merge(plates),
  };
}

/** Wheel with its axle along X: tyre, and a five spoke alloy that shows the rotation. */
export function buildWheel() {
  const tyre = new THREE.CylinderGeometry(1, 1, 0.24, 24).rotateZ(Math.PI / 2);
  const rim: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    rim.push(new THREE.TorusGeometry(0.66, 0.06, 8, 28).rotateY(Math.PI / 2).translate(sx * 0.122, 0, 0));
    for (let i = 0; i < 5; i++) rim.push(box(0.02, 0.62, 0.13, sx * 0.125, 0.32, 0).rotateX((i / 5) * Math.PI * 2));
    rim.push(new THREE.CylinderGeometry(0.16, 0.16, 0.03, 12).rotateZ(Math.PI / 2).translate(sx * 0.13, 0, 0));
  }
  return { tyre, rim: merge(rim) };
}

export function plateTexture(text: string, region: string) {
  const c = document.createElement("canvas");
  c.width = 260;
  c.height = 60;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f4f4f0";
  g.fillRect(0, 0, 260, 60);
  g.strokeStyle = "#111";
  g.lineWidth = 4;
  g.strokeRect(2, 2, 256, 56);
  g.beginPath();
  g.moveTo(190, 2);
  g.lineTo(190, 58);
  g.stroke();
  g.fillStyle = "#111";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "bold 40px monospace";
  g.fillText(text, 96, 32);
  g.font = "bold 30px monospace";
  g.fillText(region, 224, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
