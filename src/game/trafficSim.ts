/**
 * Traffic logic without any rendering: cars follow closed lane routes, keep their distance,
 * obey lights, stop for the player, pass a parked obstacle when the other lane is free and
 * never drive into each other (each car looks along its own future path).
 */
import { LIGHTS, lightState, onAsphalt, ROADS, SPEED_BUMPS, TRAFFIC_ROUTES, type Waypoint } from "./city";

export interface Obstacle {
  x: number;
  z: number;
}

export interface Path {
  x: number[];
  z: number[];
  at: number[];
  total: number;
}

export interface SimCar {
  path: Path;
  s: number;
  speed: number;
  cruise: number;
  x: number;
  z: number;
  h: number;
  /** lateral offset to the left of the lane while passing something */
  off: number;
  offTarget: number;
  braking: boolean;
  /** seconds spent standing */
  wait: number;
  /** metres driven, for the wheel spin */
  travel: number;
}

/** Round the corners of a waypoint loop and measure it. */
function makePath(points: Waypoint[]): Path {
  const n = points.length;
  const x: number[] = [];
  const z: number[] = [];
  points.forEach(([cx, cz, r], i) => {
    if (!r) {
      x.push(cx);
      z.push(cz);
      return;
    }
    const toward = (p: Waypoint) => {
      const d = Math.hypot(p[0] - cx, p[1] - cz);
      const k = Math.min(r, d / 2) / d;
      return [cx + (p[0] - cx) * k, cz + (p[1] - cz) * k];
    };
    const a = toward(points[(i + n - 1) % n]);
    const b = toward(points[(i + 1) % n]);
    for (let j = 0; j <= 10; j++) {
      const t = j / 10;
      const u = 1 - t;
      x.push(u * u * a[0] + 2 * u * t * cx + t * t * b[0]);
      z.push(u * u * a[1] + 2 * u * t * cz + t * t * b[1]);
    }
  });
  const at = [0];
  for (let i = 1; i <= x.length; i++) at.push(at[i - 1] + Math.hypot(x[i % x.length] - x[i - 1], z[i % z.length] - z[i - 1]));
  return { x, z, at, total: at[x.length] };
}

function point(p: Path, s: number): [number, number] {
  s = ((s % p.total) + p.total) % p.total;
  let lo = 0;
  let hi = p.x.length;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (p.at[mid] <= s) lo = mid;
    else hi = mid;
  }
  const next = (lo + 1) % p.x.length;
  const t = (s - p.at[lo]) / Math.max(0.001, p.at[lo + 1] - p.at[lo]);
  return [p.x[lo] + (p.x[next] - p.x[lo]) * t, p.z[lo] + (p.z[next] - p.z[lo]) * t];
}

/** Position and heading from a virtual front and rear axle, shifted `off` metres to the left. */
function pose(p: Path, s: number, off: number) {
  const a = point(p, s - 1.33);
  const b = point(p, s + 1.33);
  const h = Math.atan2(-(b[0] - a[0]), -(b[1] - a[1]));
  return { x: (a[0] + b[0]) / 2 - Math.cos(h) * off, z: (a[1] + b[1]) / 2 + Math.sin(h) * off, h };
}

const angle = (a: number) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
/** centre and both ends of a car */
const hull = (x: number, z: number, h: number): [number, number][] => [-1.55, 0, 1.55].map((d) => [x - Math.sin(h) * d, z - Math.cos(h) * d]);

export class TrafficSim {
  readonly cars: SimCar[] = [];

  constructor() {
    let id = 0;
    for (const route of TRAFFIC_ROUTES) {
      const path = makePath(route.points);
      for (let i = 0; i < route.cars; i++, id++) {
        const c: SimCar = { path, s: ((i + 0.37) / route.cars) * path.total, speed: 0, cruise: 9 + ((id * 7) % 5), x: 0, z: 0, h: 0, off: 0, offTarget: 0, braking: false, wait: 0, travel: 0 };
        // routes share streets: never start on top of another car
        for (let k = 0; k < 40; k++) {
          Object.assign(c, pose(path, c.s, 0));
          if (!this.cars.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 14)) break;
          c.s += 17;
        }
        this.cars.push(c);
      }
    }
  }

  private free(c: SimCar, x: number, z: number, radius: number) {
    return this.cars.every((o) => o === c || Math.hypot(o.x - x, o.z - z) > radius);
  }

  /** Move cars that would be born inside the player. */
  clearAround(x: number, z: number) {
    for (const c of this.cars) {
      if (Math.hypot(c.x - x, c.z - z) >= 22) continue;
      for (let k = 0; k < 60; k++) {
        c.s += 9;
        const p = pose(c.path, c.s, 0);
        if (Math.hypot(p.x - x, p.z - z) > 26 && this.free(c, p.x, p.z, 12)) break;
      }
      c.speed = c.off = c.offTarget = 0;
      Object.assign(c, pose(c.path, c.s, 0));
    }
  }

  update(dt: number, time: number, others: Obstacle[]) {
    const hulls = this.cars.map((c) => hull(c.x, c.z, c.h));
    // what each car is about to occupy; decides who goes first where paths cross
    const claims = this.cars.map((c) => {
      const out: [number, number][] = [];
      for (let d = 1.5; d <= 4 + c.speed * 1.3; d += 1.5) out.push(point(c.path, c.s + d));
      return out;
    });
    const priority = (i: number) => Math.min(60, this.cars[i].wait) * 100 + (this.cars[i].speed > 1 ? 10000 : 0) + i;

    this.cars.forEach((c, i) => {
      const fx = -Math.sin(c.h);
      const fz = -Math.cos(c.h);
      const bend = angle(pose(c.path, c.s + 13, 0).h - c.h);
      let target = bend > 0.25 ? 6 : c.cruise;
      if (Math.abs(c.off) > 0.3) target = Math.min(target, 4.5);

      // ---- look along the own path, including the planned lane change
      let obstacle = 99;
      let traffic = 99;
      const reach = 8 + c.speed * 2.4;
      for (let d = 1.5; d <= reach; d += 1.25) {
        const off = c.off + Math.max(-0.45 * d, Math.min(0.45 * d, c.offTarget - c.off));
        const p = pose(c.path, c.s + d, off);
        if (obstacle > d && others.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 2.45)) obstacle = d;
        if (traffic <= d) continue;
        for (let j = 0; j < this.cars.length; j++) {
          if (j === i) continue;
          const o = this.cars[j];
          if (Math.abs(o.x - p.x) > 45 || Math.abs(o.z - p.z) > 45) continue;
          const body = hulls[j].some(([x, z]) => Math.hypot(x - p.x, z - p.z) < 2.1);
          const crossing = !body && angle(o.h - c.h) > 0.45 && priority(j) > priority(i) && claims[j].some(([x, z]) => Math.hypot(x - p.x, z - p.z) < 3);
          if (body || crossing) {
            traffic = d;
            break;
          }
        }
      }
      // stop with a gap: more room behind a parked player, so that it can be passed
      if (obstacle < 99) target = Math.min(target, Math.max(0, (obstacle - 7) * 0.8));
      if (traffic < 99) target = Math.min(target, Math.max(0, (traffic - 4.6) * 0.8));

      // ---- red lights
      const axis = Math.abs(fx) > 0.92 ? "x" : Math.abs(fz) > 0.92 ? "z" : null;
      if (axis) {
        const state = lightState(axis, time);
        if (state !== "green")
          for (const [jx, jz] of LIGHTS) {
            const ahead = (jx - c.x) * fx + (jz - c.z) * fz;
            const side = Math.abs((jx - c.x) * -fz + (jz - c.z) * fx);
            if (side > 8 || ahead < 0 || ahead > 45) continue;
            const cross = ROADS.find((r) => r.axis !== axis && r.at === (axis === "x" ? jx : jz));
            const dist = ahead - (cross?.width ?? 14) / 2 - 6.5;
            if (dist > (state === "yellow" ? 6 : -1) && dist < 25) target = Math.min(target, Math.max(0, dist * 0.6));
          }
      }
      for (const b of SPEED_BUMPS) {
        const ahead = (b.x - c.x) * fx + (b.z - c.z) * fz;
        if (ahead > -2 && ahead < 12 && Math.abs((b.x - c.x) * -fz + (b.z - c.z) * fx) < b.width / 2) target = Math.min(target, 4.5);
      }

      // ---- pass whatever stays parked in the lane: left or right, wherever there is free asphalt
      if (!c.offTarget && obstacle < 11 && c.speed < 0.3 && c.wait > 3) {
        for (const off of [3.7, -3.7]) {
          let clear = true;
          for (let d = -10; clear && d < 46; d += 3) {
            const p = pose(c.path, c.s + d, off);
            clear = onAsphalt(p.x, p.z, 1) && this.free(c, p.x, p.z, 3.3) && (d < 3 || !others.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 2.6));
          }
          if (clear) {
            c.offTarget = off;
            break;
          }
        }
      }
      if (c.offTarget) {
        // back into the lane once nothing is left alongside
        const beside = others.some((o) => {
          const ahead = (o.x - c.x) * fx + (o.z - c.z) * fz;
          return ahead > -7 && ahead < 16 && Math.hypot(o.x - c.x, o.z - c.z) < 17;
        });
        const ahead = pose(c.path, c.s + 8, c.offTarget);
        if (!beside || !onAsphalt(ahead.x, ahead.z, 1)) c.offTarget = 0;
      }

      const braking = target < c.speed - 0.25;
      c.speed = Math.max(0, c.speed + Math.max(-12 * dt, Math.min(2.5 * dt, target - c.speed)));
      // never roll into anything, however late it appeared
      if (Math.min(obstacle, traffic) <= 4.2) c.speed = 0;
      c.braking = braking || c.speed < 0.4;
      c.wait = c.speed < 0.3 ? c.wait + dt : 0;
      const move = c.speed * dt;
      c.s = (c.s + move) % c.path.total;
      c.travel += move;
      c.off += Math.sign(c.offTarget - c.off) * Math.min(Math.abs(c.offTarget - c.off), move * 0.45);
      Object.assign(c, pose(c.path, c.s, c.off));

      // a real jam far from the player: move this car further along its route instead of clipping
      if (c.wait > 30 && others.every((o) => Math.hypot(o.x - c.x, o.z - c.z) > 80)) {
        for (let k = 1; k < 30; k++) {
          const p = pose(c.path, c.s + k * 25, 0);
          if (this.free(c, p.x, p.z, 16) && others.every((o) => Math.hypot(o.x - p.x, o.z - p.z) > 80)) {
            c.s += k * 25;
            c.wait = c.off = c.offTarget = 0;
            Object.assign(c, p);
            break;
          }
        }
      }
    });
  }
}
