/**
 * Plan of the ~900 × 900 m open city: pure data shared by the world builder, the traffic,
 * the menu autopilot and the mini-map. +x = east, +z = south.
 * Heading h: forward = (-sin h, -cos h), so 0 = north, π/2 = west, π = south, -π/2 = east.
 */
import type { MapId } from "./settings";

export const WORLD_HALF = 450;
/** the fenced shopping-mall block with the car park and the old drift pad */
export const ATRIUM = { x0: -115, x1: 85, z0: -72, z1: 58 };

export interface Road {
  /** the axis the road runs along */
  axis: "x" | "z";
  /** the other coordinate of its centre line */
  at: number;
  from: number;
  to: number;
  width: number;
}

const road = (axis: "x" | "z", at: number, from: number, to: number, width: number): Road => ({ axis, at, from, to, width });

export const ROADS: Road[] = [
  road("x", 100, -400, 400, 22), // central avenue
  road("x", -140, -400, 400, 14), // north street
  road("x", 260, -400, 400, 16), // embankment
  road("x", -400, -400, 400, 16), // ring road, north
  road("z", -400, -400, 260, 16), // ring road, west
  road("z", 400, -400, 260, 16), // ring road, east
  road("z", -230, -400, 260, 14),
  road("z", 200, -400, 260, 14),
  road("z", -60, 100, 260, 12),
  road("z", -60, -400, -140, 12),
  road("z", 115, -140, 100, 12),
  road("x", 180, -230, 200, 10),
  road("z", 38, 58, 100, 10), // mall exit (south)
  road("x", 47, 85, 115, 9), // mall exit (east)
];

export const ROUNDABOUT = { x: -230, z: 100, inner: 16, outer: 37 };

export const SPEED_BUMPS: { x: number; z: number; axis: "x" | "z"; width: number }[] = [
  { x: 38, z: 74, axis: "z", width: 10 },
  { x: 100, z: 47, axis: "x", width: 9 },
  { x: -60, z: 145, axis: "z", width: 12 },
  { x: -60, z: 215, axis: "z", width: 12 },
  { x: 20, z: 180, axis: "x", width: 10 },
  { x: -150, z: 180, axis: "x", width: 10 },
];

/** signalised junctions */
export const LIGHTS: [number, number][] = [
  [-60, 100],
  [115, 100],
  [200, 100],
  [-230, -140],
  [-60, -140],
  [115, -140],
  [200, -140],
  [-60, 180],
];

/** seconds of one full traffic-light cycle */
export const LIGHT_CYCLE = 24;
export type Lamp = "green" | "yellow" | "red";
/** State for cars moving along the given axis. */
export function lightState(axis: "x" | "z", time: number): Lamp {
  const t = (time + (axis === "x" ? 0 : LIGHT_CYCLE / 2)) % LIGHT_CYCLE;
  return t < 9.5 ? "green" : t < 11 ? "yellow" : "red";
}

export const SPAWNS: Record<MapId, { x: number; y: number; z: number; h: number }> = {
  mall: { x: 0, y: 0, z: 12, h: Math.PI / 2 },
  drift: { x: -203, y: 0, z: 96, h: 0.35 },
  garage: { x: 35, y: 0, z: 0, h: -Math.PI / 2 },
  embankment: { x: -20, y: 0, z: 264, h: -Math.PI / 2 },
  port: { x: 231, y: 0, z: 68, h: 0 },
  center: { x: -20, y: 0, z: 107, h: -Math.PI / 2 },
};

export const PLACES: { id: MapId; name: string; short: string; color: string }[] = [
  { id: "mall", name: "Парковка ТЦ", short: "Т", color: "#e0a81c" },
  { id: "drift", name: "Дрифт-кольцо", short: "Д", color: "#d9372c" },
  { id: "garage", name: "Паркинг 3 уровня", short: "P", color: "#2866b8" },
  { id: "embankment", name: "Набережная", short: "Н", color: "#1995a8" },
  { id: "port", name: "Промзона", short: "П", color: "#8a5a2b" },
  { id: "center", name: "Центр города", short: "Ц", color: "#7a3fa8" },
];

const C = ROUNDABOUT;
const ring = (deg: number, r = 26.5): [number, number] => [C.x + r * Math.cos((deg * Math.PI) / 180), C.z - r * Math.sin((deg * Math.PI) / 180)];

/** Points every ~`step` metres on a straight leg, so that the spline cannot bulge. */
function leg(ax: number, az: number, bx: number, bz: number, step = 24): [number, number][] {
  const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / step));
  return Array.from({ length: n + 1 }, (_, i) => [ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n]);
}

/**
 * Closed loop of the menu autopilot, always in the right-hand lane:
 * central avenue (west) -> roundabout -> embankment (east) -> back north to the avenue.
 */
export const SHOWCASE_ROUTE: [number, number][] = [
  ...leg(178, 92.5, -188, 92.5),
  [-200, 89.5],
  ring(35),
  ring(65),
  ring(100),
  ring(140),
  ring(180),
  ring(218),
  [-242, 122],
  [-234.5, 135],
  ...leg(-233.5, 150, -233.5, 238),
  [-232, 254],
  [-224, 262],
  [-210, 264],
  ...leg(-190, 264, 176, 264),
  [193, 262],
  [201.5, 254],
  [203.5, 240],
  ...leg(203.5, 222, 203.5, 124),
  [202, 108],
  [195, 97],
];

/**
 * Closed traffic routes as lane coordinates (already in the right-hand lane): [x, z, turn radius].
 * The roundabout is driven anticlockwise through dense points with no rounding.
 */
export type Waypoint = [x: number, z: number, radius: number];

const LANE = 3.5;
/** rectilinear loop given by road centre lines -> right-hand lane */
function lane(corners: [number, number][]): Waypoint[] {
  const n = corners.length;
  const right = (a: [number, number], b: [number, number]) => [-Math.sign(b[1] - a[1]), Math.sign(b[0] - a[0])];
  return corners.map((c, i) => {
    const prev = corners[(i + n - 1) % n];
    const next = corners[(i + 1) % n];
    const r1 = right(prev, c);
    const r2 = right(c, next);
    const turn = (c[0] - prev[0]) * (next[1] - c[1]) - (c[1] - prev[1]) * (next[0] - c[0]);
    // right turns hug the kerb, so they use a tighter arc
    return [c[0] + (r1[0] + r2[0]) * LANE, c[1] + (r1[1] + r2[1]) * LANE, turn > 0 ? 4.5 : 11];
  });
}

/** anticlockwise arc of the roundabout lane, degrees from east towards north */
function arc(from: number, to: number): Waypoint[] {
  const out: Waypoint[] = [];
  for (let d = from; d <= to; d += 9) out.push([ROUNDABOUT.x + 26.5 * Math.cos((d * Math.PI) / 180), ROUNDABOUT.z - 26.5 * Math.sin((d * Math.PI) / 180), 0]);
  return out;
}

/** true when the point is on asphalt: a street or the roundabout */
export function onAsphalt(x: number, z: number, margin = 0) {
  const r = Math.hypot(x - ROUNDABOUT.x, z - ROUNDABOUT.z);
  if (r < ROUNDABOUT.inner + margin) return false;
  if (r < ROUNDABOUT.outer - margin) return true;
  return ROADS.some((q) => {
    const t = q.axis === "x" ? x : z;
    const across = q.axis === "x" ? z : x;
    return t > q.from - q.width / 2 && t < q.to + q.width / 2 && Math.abs(across - q.at) <= q.width / 2 - margin;
  });
}

export const TRAFFIC_ROUTES: { points: Waypoint[]; cars: number }[] = [
  { points: lane([[400, 260], [-400, 260], [-400, -400], [400, -400]]), cars: 5 },
  { points: lane([[-60, 100], [115, 100], [115, -140], [200, -140], [200, 180], [-60, 180]]), cars: 3 },
  { points: lane([[-60, -140], [-230, -140], [-230, -400], [-60, -400]]), cars: 2 },
  { points: lane([[200, -400], [200, -140], [400, -140], [400, -400]]), cars: 2 },
  // central avenue westbound -> roundabout -> south
  { points: [[-56.5, 183.5, 11], [-56.5, 96.5, 11], [-188, 96.5, 8], ...arc(24, 249), [-233.5, 140, 8], [-233.5, 183.5, 11]], cars: 2 },
  // from the south -> roundabout -> central avenue eastbound
  { points: [[-226.5, 176.5, 4.5], [-226.5, 139, 8], ...arc(288, 342), [-190, 103.5, 8], [-63.5, 103.5, 4.5], [-63.5, 176.5, 4.5]], cars: 2 },
];
