/** 2.5D collision: oriented boxes and circles with a vertical span. */
export interface Box {
  type: "box";
  x: number;
  z: number;
  hw: number; // half extent along local x
  hl: number; // half extent along local z
  h: number; // rotation around Y
  y0: number;
  y1: number;
}
export interface Circle {
  type: "circle";
  x: number;
  z: number;
  r: number;
  y0: number;
  y1: number;
}
export type Collider = Box | Circle;

export const box = (x: number, z: number, hw: number, hl: number, h = 0, y0 = 0, y1 = 2): Box => ({ type: "box", x, z, hw, hl, h, y0, y1 });
export const circle = (x: number, z: number, r: number, y0 = 0, y1 = 4): Circle => ({ type: "circle", x, z, r, y0, y1 });

/** Car hull = body + mirror tips. */
export function carParts(x: number, z: number, h: number, y: number): Box[] {
  const fx = -Math.sin(h);
  const fz = -Math.cos(h);
  const off = (d: number) => ({ x: x + fx * d, z: z + fz * d });
  const b = off(-0.02);
  const m = off(0.55);
  return [box(b.x, b.z, 0.98, 2.24, h, y + 0.15, y + 1.25), box(m.x, m.z, 1.14, 0.09, h, y + 0.85, y + 1.1)];
}

function axes(h: number): [number, number][] {
  const c = Math.cos(h);
  const s = Math.sin(h);
  return [
    [c, -s],
    [s, c],
  ];
}

export interface Hit {
  nx: number; // direction that pushes A out
  nz: number;
  depth: number;
}

export function hitTest(a: Box, b: Collider): Hit | null {
  if (a.y1 < b.y0 || a.y0 > b.y1) return null;
  const [ax, az] = axes(a.h);
  if (b.type === "circle") {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lx = dx * ax[0] + dz * ax[1];
    const lz = dx * az[0] + dz * az[1];
    const cx = Math.max(-a.hw, Math.min(a.hw, lx));
    const cz = Math.max(-a.hl, Math.min(a.hl, lz));
    let ex = lx - cx;
    let ez = lz - cz;
    let d = Math.hypot(ex, ez);
    let depth = b.r - d;
    if (depth <= 0) return null;
    if (d < 1e-5) {
      // centre inside the box
      const px = a.hw - Math.abs(lx);
      const pz = a.hl - Math.abs(lz);
      if (px < pz) {
        ex = Math.sign(lx) || 1;
        ez = 0;
        depth = px + b.r;
      } else {
        ex = 0;
        ez = Math.sign(lz) || 1;
        depth = pz + b.r;
      }
      d = 1;
    }
    ex /= d;
    ez /= d;
    return { nx: -(ex * ax[0] + ez * az[0]), nz: -(ex * ax[1] + ez * az[1]), depth };
  }
  const [bx, bz] = axes(b.h);
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  let best: Hit | null = null;
  for (const [ux, uz] of [ax, az, bx, bz]) {
    const ra = a.hw * Math.abs(ax[0] * ux + ax[1] * uz) + a.hl * Math.abs(az[0] * ux + az[1] * uz);
    const rb = b.hw * Math.abs(bx[0] * ux + bx[1] * uz) + b.hl * Math.abs(bz[0] * ux + bz[1] * uz);
    const dist = dx * ux + dz * uz;
    const depth = ra + rb - Math.abs(dist);
    if (depth <= 0) return null;
    if (!best || depth < best.depth) {
      const sg = dist < 0 ? -1 : 1;
      best = { nx: ux * sg, nz: uz * sg, depth };
    }
  }
  return best;
}

/** Distance along a ray to the collider, or Infinity. */
export function rayCast(ox: number, oz: number, dx: number, dz: number, y: number, c: Collider): number {
  if (y < c.y0 || y > c.y1) return Infinity;
  if (c.type === "circle") {
    const px = ox - c.x;
    const pz = oz - c.z;
    const b = px * dx + pz * dz;
    const cc = px * px + pz * pz - c.r * c.r;
    if (cc <= 0) return 0;
    const disc = b * b - cc;
    if (disc < 0) return Infinity;
    const t = -b - Math.sqrt(disc);
    return t >= 0 ? t : Infinity;
  }
  const [ax, az] = axes(c.h);
  const px = ox - c.x;
  const pz = oz - c.z;
  const o = [px * ax[0] + pz * ax[1], px * az[0] + pz * az[1]];
  const d = [dx * ax[0] + dz * ax[1], dx * az[0] + dz * az[1]];
  const e = [c.hw, c.hl];
  let t0 = 0;
  let t1 = Infinity;
  for (let i = 0; i < 2; i++) {
    if (Math.abs(d[i]) < 1e-6) {
      if (Math.abs(o[i]) > e[i]) return Infinity;
    } else {
      let a = (-e[i] - o[i]) / d[i];
      let b = (e[i] - o[i]) / d[i];
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
      if (t0 > t1) return Infinity;
    }
  }
  return t0;
}

/** Spatial hash over the static colliders, so that a big city costs as little as a car park. */
export class ColliderGrid {
  private cells = new Map<number, Collider[]>();
  private static CELL = 20;
  private key(i: number, j: number) {
    return (i + 512) * 1024 + (j + 512);
  }
  push(...list: Collider[]) {
    const s = ColliderGrid.CELL;
    for (const c of list) {
      const r = c.type === "circle" ? c.r : Math.hypot(c.hw, c.hl);
      for (let i = Math.floor((c.x - r) / s); i <= Math.floor((c.x + r) / s); i++) {
        for (let j = Math.floor((c.z - r) / s); j <= Math.floor((c.z + r) / s); j++) {
          const k = this.key(i, j);
          const cell = this.cells.get(k);
          if (cell) cell.push(c);
          else this.cells.set(k, [c]);
        }
      }
    }
  }
  /** Every collider that may lie within `radius` of the point. */
  near(x: number, z: number, radius: number): Collider[] {
    const s = ColliderGrid.CELL;
    const out = new Set<Collider>();
    for (let i = Math.floor((x - radius) / s); i <= Math.floor((x + radius) / s); i++) {
      for (let j = Math.floor((z - radius) / s); j <= Math.floor((z + radius) / s); j++) {
        this.cells.get(this.key(i, j))?.forEach((c) => out.add(c));
      }
    }
    return [...out];
  }
}
