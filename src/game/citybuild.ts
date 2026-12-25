/** Builds the open city around the mall: roads, blocks, port, embankment and street furniture. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LIGHTS, lightState, ROADS, ROUNDABOUT, SPEED_BUMPS, type Lamp, type Road } from "./city";
import { box, circle, type ColliderGrid } from "./collision";
import { InstanceField } from "./instancing";
import { facadeBox, facadeMaterials, plantTrees, treeProtos } from "./scenery";
import type { TimeOfDay } from "./settings";

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const std = (color: number, roughness = 0.8, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const flat = (color: number, offset: number, roughness = 0.8) => new THREE.MeshStandardMaterial({ color, roughness, polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset });

/** Box with its base at y = 0 */
const boxAt = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
const merge = (list: THREE.BufferGeometry[]) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)))!;

/** Horizontal rectangle with world-space UVs (one texture tile every 8 m). */
function slabGeo(x0: number, x1: number, z0: number, z1: number, y: number) {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  const p = g.attributes.position;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 8, p.getZ(i) / 8);
  return g;
}

/** Parts of [from, to] that are not covered by any of the blocked intervals. */
function open(from: number, to: number, blocked: [number, number][]) {
  const out: [number, number][] = [];
  let at = from;
  for (const [a, b] of [...blocked].sort((p, q) => p[0] - q[0])) {
    if (a > at) out.push([at, Math.min(a, to)]);
    at = Math.max(at, b);
    if (at >= to) break;
  }
  if (at < to) out.push([at, to]);
  return out.filter(([a, b]) => b - a > 0.5);
}

/** Where other roads (and the roundabout) cross a line running parallel to `r` at `offset`. */
function crossings(r: Road, offset: number, margin = 0): [number, number][] {
  const out: [number, number][] = [];
  const line = r.at + offset;
  for (const q of ROADS) {
    if (q.axis === r.axis) continue;
    if (line < q.from - q.width / 2 || line > q.to + q.width / 2) continue;
    // the other road has to reach this one, not just its extension
    if (r.at < q.from - r.width / 2 - 1 || r.at > q.to + r.width / 2 + 1) continue;
    if (q.at < r.from - q.width || q.at > r.to + q.width) continue;
    out.push([q.at - q.width / 2 - margin, q.at + q.width / 2 + margin]);
  }
  const c = ROUNDABOUT;
  const across = r.axis === "x" ? r.at - c.z : r.at - c.x;
  if (Math.abs(across) < 1) {
    const mid = r.axis === "x" ? c.x : c.z;
    out.push([mid - c.outer - margin, mid + c.outer + margin]);
  }
  return out;
}

export interface CityParts {
  field: InstanceField;
  /** to be called every frame: traffic lights */
  update: (time: number) => void;
  setTime: (t: TimeOfDay) => void;
}

export function buildCity(group: THREE.Group, colliders: ColliderGrid, asphalt: THREE.Material): CityParts {
  const field = new InstanceField(150);
  const rnd = seeded(4127);

  // ---------------------------------------------------------------- materials
  // fine grain without the dark stains of the car-park concrete: those repeat visibly on big yards
  const grain = tex(256, 256, (g) => {
    g.fillStyle = "#b4b2ad";
    g.fillRect(0, 0, 256, 256);
    const r = seeded(17);
    for (let i = 0; i < 5000; i++) {
      g.fillStyle = r() > 0.5 ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.09)";
      g.fillRect(r() * 256, r() * 256, 1 + r() * 2, 1 + r() * 2);
    }
    g.fillStyle = "rgba(0,0,0,0.18)";
    g.fillRect(0, 0, 256, 2);
    g.fillRect(0, 0, 2, 256);
  });
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.repeat.set(2, 2);
  const pavement = new THREE.MeshStandardMaterial({ map: grain, color: 0xd8d5ce, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const roadMat = (asphalt as THREE.MeshStandardMaterial).clone();
  roadMat.color.set(0xb8bcc2);
  if (roadMat.map) {
    roadMat.map = roadMat.map.clone();
    roadMat.map.repeat.set(1, 1);
    roadMat.map.needsUpdate = true;
  }
  roadMat.polygonOffset = true;
  roadMat.polygonOffsetFactor = roadMat.polygonOffsetUnits = -2;
  const white = flat(0xe6e6e0, -6, 0.7);
  const yellow = flat(0xe0ae1c, -6, 0.7);
  const metal = std(0x555b63, 0.45, 0.75);
  const dark = std(0x1d2024, 0.6, 0.3);
  const stone = std(0xbdb6a8, 0.9);
  const curbMat = std(0x9d9a93, 0.9);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xf4f1e8, emissive: 0xffe6b0, emissiveIntensity: 0 });
  const facades = facadeMaterials();

  // ---------------------------------------------------------------- prototypes
  const unitPlane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  field.proto("mark", unitPlane, white);
  field.proto("markY", unitPlane, yellow);
  field.proto("curb", boxAt(1, 1, 1), curbMat);
  field.proto("pole", merge([new THREE.CylinderGeometry(0.09, 0.15, 8, 8).translate(0, 4, 0), boxAt(2.2, 0.1, 0.12, 1.1, 7.9, 0)]), metal, { cast: true });
  field.proto("lampHead", boxAt(0.7, 0.14, 0.34, 2.15, 7.76, 0), lampMat);

  const pool = tex(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, "rgba(255,226,170,0.9)");
    gr.addColorStop(0.55, "rgba(255,214,150,0.3)");
    gr.addColorStop(1, "rgba(255,210,140,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  });
  const poolMat = new THREE.MeshBasicMaterial({ map: pool, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 });
  field.proto("pool", unitPlane.clone(), poolMat);

  // traffic lights
  field.proto("tlPole", merge([new THREE.CylinderGeometry(0.08, 0.1, 3.4, 8).translate(0, 1.7, 0), boxAt(0.36, 1.05, 0.28, 0, 3.3, 0)]), dark, { cast: true });
  const bulbMats: { axis: "x" | "z"; lamp: Lamp; mat: THREE.MeshStandardMaterial }[] = [];
  const bulbGeo = new THREE.SphereGeometry(0.11, 10, 8);
  for (const axis of ["x", "z"] as const) {
    (["red", "yellow", "green"] as const).forEach((lamp) => {
      const color = lamp === "red" ? 0xff2416 : lamp === "yellow" ? 0xffb414 : 0x27e06a;
      const mat = new THREE.MeshStandardMaterial({ color: 0x151515, emissive: color, emissiveIntensity: 0.05, roughness: 0.3 });
      bulbMats.push({ axis, lamp, mat });
      field.proto(`bulb_${axis}_${lamp}`, bulbGeo, mat);
    });
  }

  // road signs
  const signTex = (draw: (g: CanvasRenderingContext2D) => void) => {
    const m = new THREE.MeshStandardMaterial({ map: tex(128, 128, draw), transparent: true, alphaTest: 0.5, roughness: 0.5 });
    m.emissive.set(0xffffff);
    m.emissiveMap = m.map;
    m.emissiveIntensity = 0.12;
    return m;
  };
  field.proto(
    "sign60",
    new THREE.PlaneGeometry(0.8, 0.8).translate(0, 2.7, 0.06),
    signTex((g) => {
      g.fillStyle = "#c8281e";
      g.beginPath();
      g.arc(64, 64, 62, 0, 7);
      g.fill();
      g.fillStyle = "#fff";
      g.beginPath();
      g.arc(64, 64, 48, 0, 7);
      g.fill();
      g.fillStyle = "#111";
      g.font = "700 54px system-ui";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("60", 64, 68);
    }),
    { detail: true },
  );
  field.proto(
    "signCross",
    new THREE.PlaneGeometry(0.8, 0.8).translate(0, 2.7, 0.06),
    signTex((g) => {
      g.fillStyle = "#1d5fb4";
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = "#fff";
      g.beginPath();
      g.moveTo(64, 12);
      g.lineTo(118, 112);
      g.lineTo(10, 112);
      g.fill();
      g.strokeStyle = "#111";
      g.lineWidth = 8;
      g.beginPath();
      g.arc(66, 48, 7, 0, 7);
      g.moveTo(66, 56);
      g.lineTo(60, 80);
      g.lineTo(46, 102);
      g.moveTo(60, 80);
      g.lineTo(78, 102);
      g.moveTo(48, 72);
      g.lineTo(80, 70);
      g.stroke();
    }),
    { detail: true },
  );
  field.proto("signPole", new THREE.CylinderGeometry(0.045, 0.045, 2.8, 6).translate(0, 1.4, 0), metal, { detail: true });

  // bus stops
  field.proto("stopFrame", merge([boxAt(4.2, 0.14, 1.7, 0, 2.5, 0), boxAt(0.1, 2.5, 0.1, -2, 0, -0.7), boxAt(0.1, 2.5, 0.1, 2, 0, -0.7), boxAt(2.6, 0.12, 0.45, -0.4, 0.45, -0.4), boxAt(0.12, 1.9, 0.12, 2.3, 0, 0.7), boxAt(0.6, 0.6, 0.08, 2.3, 1.9, 0.7)]), metal, { cast: true, detail: true });
  field.proto("stopGlass", boxAt(4, 1.9, 0.05, 0, 0.35, -0.72), new THREE.MeshStandardMaterial({ color: 0x9fc4d8, transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.4, depthWrite: false }), { detail: true });

  field.proto("rail", merge([boxAt(8, 0.32, 0.08, 0, 0.45, 0), ...[-3.5, -1.2, 1.2, 3.5].map((x) => boxAt(0.1, 0.75, 0.1, x, 0, -0.08))]), std(0xaab0b8, 0.4, 0.8), { detail: true });
  field.proto(
    "container",
    merge([boxAt(2.44, 2.6, 12.2), ...Array.from({ length: 11 }, (_, i) => boxAt(2.54, 2.3, 0.22, 0, 0.15, -5 + i))]),
    std(0xffffff, 0.6, 0.35),
    { cast: true },
  );
  field.proto("crane", merge([boxAt(1, 14, 1, -12, 0, -4), boxAt(1, 14, 1, -12, 0, 4), boxAt(1, 14, 1, 12, 0, -4), boxAt(1, 14, 1, 12, 0, 4), boxAt(30, 1.2, 1.2, 0, 14, -4), boxAt(30, 1.2, 1.2, 0, 14, 4), boxAt(3, 1.4, 9.5, 4, 14.2, 0), boxAt(0.12, 6, 0.12, 4, 8.2, 0), boxAt(2.6, 0.4, 6, 4, 7.8, 0)]), std(0xd9901c, 0.55, 0.4), { cast: true });

  // buildings: a small family of sizes, shared by every block
  const FLOORS = [6, 9, 12, 16, 22];
  const WIDTHS = [24, 36];
  for (const floors of FLOORS) {
    for (const w of WIDTHS) {
      const h = floors * 3;
      const geo = facadeBox(w, h, 14).translate(0, h / 2, 0);
      for (let s = 0; s < 4; s++) field.proto(`house_${s}_${floors}_${w}`, geo, facades[s], { cast: true });
      field.proto(`trim_${floors}_${w}`, merge([boxAt(w + 0.5, 0.9, 14.5), boxAt(w + 1.1, 0.5, 15.1, 0, h - 0.05, 0), boxAt(w * 0.3, 1.8, 5.6, w * 0.15, h + 0.4, 0)]), stone);
    }
  }
  const shopTex = tex(512, 96, (g) => {
    g.fillStyle = "#1a1d22";
    g.fillRect(0, 0, 512, 96);
    const names = ["КОФЕЙНЯ", "АПТЕКА", "ПРОДУКТЫ", "АВТОМИР"];
    const colors = ["#f0b35a", "#5fd39a", "#f06a5a", "#6aa8ff"];
    names.forEach((n, i) => {
      const x = i * 128;
      g.fillStyle = colors[i];
      g.fillRect(x + 6, 6, 116, 22);
      g.fillStyle = "#14161a";
      g.font = "700 17px system-ui";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(n, x + 64, 18);
      const gr = g.createLinearGradient(0, 34, 0, 96);
      gr.addColorStop(0, "#fff0cc");
      gr.addColorStop(1, "#a98a5a");
      g.fillStyle = gr;
      for (let k = 0; k < 3; k++) g.fillRect(x + 8 + k * 39, 34, 34, 56);
    });
  });
  const shopMat = new THREE.MeshStandardMaterial({ map: shopTex, emissiveMap: shopTex, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.25, metalness: 0.3 });
  for (const w of WIDTHS) field.proto(`shop_${w}`, new THREE.PlaneGeometry(w - 1.5, 3.2).translate(0, 2.3, 0), shopMat, { detail: true });
  treeProtos(field);

  // ---------------------------------------------------------------- roads
  const asphaltParts: THREE.BufferGeometry[] = [];
  const paveParts: THREE.BufferGeometry[] = [];
  const along = (r: Road, t: number, offset: number): [number, number] => (r.axis === "x" ? [t, r.at + offset] : [r.at + offset, t]);
  /** a marking or curb lying along the road, from t0 to t1 */
  const strip = (key: string, r: Road, t0: number, t1: number, offset: number, width: number, y: number, height = 1) => {
    const [x, z] = along(r, (t0 + t1) / 2, offset);
    const len = t1 - t0;
    field.add(key, x, y, z, 0, r.axis === "x" ? len : width, height, r.axis === "x" ? width : len);
  };
  /** split long strips so that chunk culling stays meaningful */
  const pieces = (a: number, b: number, step = 40): [number, number][] => {
    const n = Math.ceil((b - a) / step);
    return Array.from({ length: n }, (_, i) => [a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n]);
  };
  const lampSpots: [number, number][] = [];
  const trees: [number, number][] = [];
  const lamp = (x: number, z: number, ry: number) => {
    field.add("pole", x, 0, z, ry);
    field.add("lampHead", x, 0, z, ry);
    field.add("pool", x + Math.cos(ry) * 3, 0.03, z - Math.sin(ry) * 3, 0, 17, 1, 17);
    colliders.push(circle(x, z, 0.2));
    lampSpots.push([x, z]);
  };

  ROADS.forEach((r, ri) => {
    const half = r.width / 2;
    const y = 0.005 + (ri % 3) * 0.0006; // crossing roads must not be coplanar
    const [sx0, sz0] = along(r, r.from - half, -half);
    const [sx1, sz1] = along(r, r.to + half, half);
    const gate = r.at === 38 || r.at === 47;
    if (gate) {
      const [a, b] = along(r, r.from, -half);
      const [c, d] = along(r, r.to, half);
      asphaltParts.push(slabGeo(a, c, b, d, y));
    } else asphaltParts.push(slabGeo(sx0, sx1, sz0, sz1, y));

    for (const side of [-1, 1]) {
      // sidewalk with a low curb
      for (const [a, b] of open(r.from, r.to, crossings(r, side * (half + 1.6), 0.2))) {
        const [ax, az] = along(r, a, side * half);
        const [bx, bz] = along(r, b, side * (half + 3));
        paveParts.push(slabGeo(Math.min(ax, bx), Math.max(ax, bx), Math.min(az, bz), Math.max(az, bz), 0.004 + (ri % 2) * 0.0005));
        for (const [p, q] of pieces(a, b)) strip("curb", r, p, q, side * (half + 0.1), 0.22, 0, 0.12);
      }
      // solid edge line
      for (const [a, b] of open(r.from, r.to, crossings(r, 0, 0.5))) for (const [p, q] of pieces(a, b)) strip("mark", r, p, q, side * (half - 0.35), 0.13, 0.012);
    }
    // centre and lane lines
    for (const [a, b] of open(r.from, r.to, crossings(r, 0, 7))) {
      if (r.width >= 14) {
        for (const [p, q] of pieces(a, b)) {
          strip("markY", r, p, q, -0.16, 0.12, 0.012);
          strip("markY", r, p, q, 0.16, 0.12, 0.012);
        }
      } else for (let t = a; t + 3 <= b; t += 7) strip("mark", r, t, t + 3, 0, 0.13, 0.012);
      if (r.width >= 20) for (let t = a; t + 3 <= b; t += 9) for (const o of [-5.4, 5.4]) strip("mark", r, t, t + 3, o, 0.13, 0.012);
    }

    // street lamps, trees and speed signs
    if (gate) return;
    const step = r.width >= 20 ? 32 : 42;
    for (const side of [-1, 1]) {
      const off = side * (half + 1.3);
      const ry = r.axis === "x" ? (side * Math.PI) / 2 : side > 0 ? Math.PI : 0;
      for (const [a, b] of open(r.from, r.to, crossings(r, off, 3))) {
        for (let t = a + 6 + (side > 0 ? step / 2 : 0); t < b - 3; t += step) lamp(...along(r, t, off), ry);
        const ringRoad = Math.abs(r.at) === 400;
        const treeStep = r.width >= 20 ? 15 : ringRoad ? 34 : 22;
        for (let t = a + 9; t < b - 4; t += treeStep) trees.push(along(r, t, side * (half + (ringRoad ? 13 : 4.6))));
        for (let t = a + 27 + (side > 0 ? 60 : 0); t < b - 10; t += 140) {
          const [x, z] = along(r, t, off);
          // the face looks at the traffic in the right-hand lane
          const face = r.axis === "x" ? (side > 0 ? -Math.PI / 2 : Math.PI / 2) : side > 0 ? Math.PI : 0;
          field.add("signPole", x, 0, z);
          field.add("sign60", x, 0, z, face);
        }
      }
    }
  });

  // ---------------------------------------------------------------- junctions with lights
  for (const [jx, jz] of LIGHTS) {
    const wx = ROADS.find((r) => r.axis === "x" && r.at === jz)!.width; // width of the east-west road
    const wz = ROADS.find((r) => r.axis === "z" && r.at === jx && r.from <= jz && r.to >= jz)!.width;
    const px = wz / 2 + 1;
    const pz = wx / 2 + 1;
    // [pole x, pole z, facing rotation, axis of the traffic it controls]
    const heads: [number, number, number, "x" | "z"][] = [
      [jx - px, jz + pz, -Math.PI / 2, "x"],
      [jx + px, jz - pz, Math.PI / 2, "x"],
      [jx - px, jz - pz, Math.PI, "z"],
      [jx + px, jz + pz, 0, "z"],
    ];
    for (const [x, z, ry, axis] of heads) {
      field.add("tlPole", x, 0, z, ry);
      colliders.push(circle(x, z, 0.18));
      (["red", "yellow", "green"] as const).forEach((l, i) => field.add(`bulb_${axis}_${l}`, x + Math.sin(ry) * 0.14, 4.1 - i * 0.3, z + Math.cos(ry) * 0.14));
    }
    // zebra crossings on every arm that exists
    for (const dir of [-1, 1]) {
      for (let s = -wx / 2 + 0.8; s < wx / 2 - 0.4; s += 1.3) field.add("mark", jx + dir * (wz / 2 + 2.6), 0.013, jz + s, 0, 3.2, 1, 0.6);
      const armZ = jz + dir * (wx / 2 + 2.6);
      if (ROADS.some((r) => r.axis === "z" && r.at === jx && r.from <= armZ && r.to >= armZ)) {
        for (let s = -wz / 2 + 0.8; s < wz / 2 - 0.4; s += 1.3) field.add("mark", jx + s, 0.013, armZ, 0, 0.6, 1, 3.2);
      }
      const sx = jx + dir * (wz / 2 + 5.5);
      const sz = jz - dir * (wx / 2 + 1.5);
      field.add("signPole", sx, 0, sz);
      field.add("signCross", sx, 0, sz, dir > 0 ? Math.PI / 2 : -Math.PI / 2);
    }
  }

  // ---------------------------------------------------------------- speed bumps
  for (const b of SPEED_BUMPS) {
    const n = Math.round(b.width / 0.9);
    for (let i = 0; i < n; i++) {
      const o = -b.width / 2 + (i + 0.5) * (b.width / n);
      const x = b.axis === "x" ? b.x : b.x + o;
      const z = b.axis === "x" ? b.z + o : b.z;
      field.add(i % 2 ? "markY" : "curb", x, i % 2 ? 0.075 : 0, z, 0, b.axis === "x" ? 0.6 : b.width / n, i % 2 ? 1 : 0.07, b.axis === "x" ? b.width / n : 0.6);
    }
  }

  // ---------------------------------------------------------------- roundabout
  {
    const c = ROUNDABOUT;
    const ringGeo = new THREE.RingGeometry(c.inner - 0.5, c.outer, 72, 1).rotateX(-Math.PI / 2).translate(c.x, 0.0085, c.z);
    const uv = ringGeo.attributes.uv as THREE.BufferAttribute;
    const p = ringGeo.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 8, p.getZ(i) / 8);
    asphaltParts.push(ringGeo);
    const grass = flat(0x5b7a3a, -4, 1);
    const island = new THREE.Mesh(new THREE.CircleGeometry(c.inner, 48).rotateX(-Math.PI / 2), grass);
    island.position.set(c.x, 0.03, c.z);
    island.receiveShadow = true;
    group.add(island);
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      field.add("curb", c.x + Math.cos(a) * c.inner, 0, c.z - Math.sin(a) * c.inner, a + Math.PI / 2, (c.inner * Math.PI * 2) / 64 + 0.05, 0.28, 0.5);
      if (i % 2) field.add("mark", c.x + Math.cos(a) * 26, 0.016, c.z - Math.sin(a) * 26, a + Math.PI / 2, 1.6, 1, 0.14);
      field.add("markY", c.x + Math.cos(a) * (c.inner + 1.4), 0.016, c.z - Math.sin(a) * (c.inner + 1.4), a + Math.PI / 2, ((c.inner + 1.4) * Math.PI * 2) / 64 + 0.05, 1, 0.2);
    }
    colliders.push(circle(c.x, c.z, c.inner - 0.1, 0, 6));
    const obelisk = new THREE.Mesh(merge([boxAt(6, 1, 6), new THREE.CylinderGeometry(0.5, 1.4, 14, 4).translate(0, 8, 0)]), stone);
    obelisk.position.set(c.x, 0, c.z);
    obelisk.castShadow = true;
    group.add(obelisk);
    for (let i = 0; i < 6; i++) trees.push([c.x + Math.cos(i * 1.05) * 10, c.z + Math.sin(i * 1.05) * 10]);
    for (const deg of [30, 60, 120, 150, 210, 240, 300, 330]) {
      const a = (deg * Math.PI) / 180;
      lamp(c.x + Math.cos(a) * (c.outer + 2), c.z - Math.sin(a) * (c.outer + 2), a + Math.PI);
    }
  }

  // ---------------------------------------------------------------- city blocks
  const house = (x: number, z: number, ry: number, w: number, floors: number, style: number, shops: boolean) => {
    field.add(`house_${style}_${floors}_${w}`, x, 0, z, ry);
    field.add(`trim_${floors}_${w}`, x, 0, z, ry);
    if (shops) field.add(`shop_${w}`, x + Math.sin(ry) * 7.3, 0, z + Math.cos(ry) * 7.3, ry);
    colliders.push(box(x, z, w / 2 + 0.3, 7.3, ry, 0, floors * 3));
  };
  /** buildings along the north and south edges of a block, a courtyard of trees between them */
  const block = (x0: number, x1: number, z0: number, z1: number, floors: number[], styles: number[], shops = false) => {
    const rows = z1 - z0 < 40 ? [[(z0 + z1) / 2, 0]] : [[z0 + 8, Math.PI], [z1 - 8, 0]];
    for (const [z, ry] of rows) {
      let x = x0;
      while (x + 24 <= x1) {
        const w = x + 36 <= x1 && rnd() > 0.5 ? 36 : 24;
        house(x + w / 2, z, ry, w, floors[Math.floor(rnd() * floors.length)], styles[Math.floor(rnd() * styles.length)], shops);
        x += w + 7 + rnd() * 5;
      }
    }
    if (z1 - z0 > 45) for (let x = x0 + 8; x < x1 - 4; x += 17) for (let z = z0 + 24; z < z1 - 22; z += 19) trees.push([x, z]);
  };
  // downtown between the avenue and the embankment
  block(-184, -74, 119, 169, [12, 16, 22], [1, 3], true);
  block(-214, -74, 191, 244, [9, 12, 16], [0, 1], true);
  block(-46, 188, 119, 169, [12, 16, 22], [1, 3], true);
  block(-46, 188, 191, 244, [9, 16, 22], [1, 2], true);
  // sleeping districts
  for (const [a, b] of [[-385, -245], [-215, -74], [-46, 186], [214, 385]]) {
    block(a, b, -382, -282, [9, 12, 16], [0, 3]);
    block(a, b, -260, -155, [9, 9, 12], [0, 2]);
  }
  block(-385, -245, -124, 55, [6, 9, 12], [2, 0]);
  block(-385, -245, 146, 244, [6, 9], [0, 3]);
  block(214, 385, 119, 244, [9, 12], [3, 0]);
  // around the mall
  block(-187, -128, -124, 56, [6, 9], [2, 3]);
  block(132, 184, -124, 78, [6, 9, 12], [1, 2], true);
  block(-110, 104, -124, -86, [6, 9], [0, 1]);
  // skyline beyond the ring road
  for (let x = -396; x <= 396; x += 66) house(x, -436, 0, 36, rnd() > 0.5 ? 22 : 16, Math.floor(rnd() * 4), false);
  for (let z = -370; z <= 220; z += 70) {
    house(-436, z, Math.PI / 2, 36, rnd() > 0.5 ? 16 : 12, Math.floor(rnd() * 4), false);
    house(436, z, -Math.PI / 2, 36, rnd() > 0.5 ? 22 : 12, Math.floor(rnd() * 4), false);
  }

  // ---------------------------------------------------------------- industrial port
  {
    paveParts.push(slabGeo(213, 390, -126, 84, 0.003));
    const colors = [0xa8382a, 0x2b5c8a, 0x3f7a4c, 0xc9892a, 0x777d86, 0x6a3550];
    for (let x = 252; x < 372; x += 17) {
      for (let z = -108; z < 70; z += 16) {
        if (Math.abs(z + 20) < 14 || rnd() < 0.18) continue;
        const stack = 1 + Math.floor(rnd() * 3);
        const double = rnd() > 0.5;
        for (const o of double ? [-1.3, 1.3] : [0]) {
          for (let k = 0; k < stack; k++) field.add("container", x + o, k * 2.62, z, 0, 1, 1, 1, colors[Math.floor(rnd() * colors.length)]);
        }
        colliders.push(box(x, z, double ? 2.55 : 1.28, 6.2, 0, 0, stack * 2.6));
      }
    }
    for (const z of [-60, 34]) {
      field.add("crane", 374, 0, z);
      for (const sx of [-12, 12]) for (const sz of [-4, 4]) colliders.push(box(374 + sx, z + sz, 0.55, 0.55, 0, 0, 14));
    }
  }

  // ---------------------------------------------------------------- guard rails, stops, sea
  const rail = (x: number, z: number, ry: number) => {
    field.add("rail", x, 0, z, ry);
    colliders.push(box(x, z, 4, 0.2, ry, 0, 1));
  };
  for (let x = -446; x <= 446; x += 8) {
    rail(x, 272, 0);
    if (Math.abs(x) <= 410) rail(x, -410, 0);
  }
  for (let z = -406; z <= 242; z += 8) {
    rail(-410, z, Math.PI / 2);
    rail(410, z, Math.PI / 2);
  }
  // ring ends: close the gap between the side rails and the embankment
  for (const s of [-1, 1]) for (let x = 414; x <= 446; x += 8) rail(s * x, 250, 0);
  const stop = (x: number, z: number, ry: number) => {
    field.add("stopFrame", x, 0, z, ry);
    field.add("stopGlass", x, 0, z, ry);
    colliders.push(box(x - Math.sin(ry) * 0.72, z - Math.cos(ry) * 0.72, 2.1, 0.12, ry, 0, 2.4));
  };
  for (const x of [-130, 40, 160]) {
    stop(x, 113.4, Math.PI);
    stop(x + 14, 86.6, 0);
  }
  stop(-120, 249, 0);
  stop(90, 249, 0);
  stop(30, -149, 0);
  stop(-160, -131, Math.PI);

  // promenade along the water
  paveParts.push(slabGeo(-446, 446, 268, 286, 0.0045));
  for (let x = -440; x <= 440; x += 18) trees.push([x, 279]);
  for (let x = -431; x <= 440; x += 36) lamp(x, 283, Math.PI / 2);
  const seaMat = new THREE.MeshStandardMaterial({ color: 0x14567a, roughness: 0.28, metalness: 0.35, envMapIntensity: 0.55 });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1100, 320).rotateX(-Math.PI / 2), seaMat);
  sea.position.set(0, -0.02, 446);
  group.add(sea);
  field.add("curb", 0, 0, 286, 0, 900, 0.5, 0.7);

  plantTrees(
    field,
    trees.filter(([x, z]) => !lampSpots.some(([lx, lz]) => Math.abs(lx - x) < 1.6 && Math.abs(lz - z) < 1.6)),
  );
  for (const [x, z] of trees) colliders.push(circle(x, z, 0.3, 0, 3));

  for (const [parts, mat] of [[asphaltParts, roadMat], [paveParts, pavement]] as const) {
    const mesh = new THREE.Mesh(merge(parts), mat);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  field.build(group);

  return {
    field,
    update(time) {
      for (const b of bulbMats) b.mat.emissiveIntensity = lightState(b.axis, time) === b.lamp ? 2.6 : 0.05;
    },
    setTime(t) {
      const dark = t === "night" ? 1 : t === "evening" ? 0.55 : 0;
      lampMat.emissiveIntensity = dark * 3.2;
      poolMat.opacity = dark * 0.42;
      poolMat.visible = dark > 0;
      shopMat.emissiveIntensity = 0.05 + dark * 0.95;
      facades.forEach((m) => (m.emissiveIntensity = dark === 0 ? 0 : t === "evening" ? 0.55 : 0.9));
    },
  };
}
