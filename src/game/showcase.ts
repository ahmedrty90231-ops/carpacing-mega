/**
 * Menu attract mode: an autopilot that laps a closed city route, the lit pad it parks on for
 * the garage, and four cinematic camera shots expressed in car space.
 */
import * as THREE from "three";
import { SHOWCASE_ROUTE } from "./city";
import { WHEEL_R, WHEELBASE, type Vehicle } from "./physics";
import type { Obstacle } from "./traffic";

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Autopilot {
  private curve: THREE.CatmullRomCurve3;
  readonly length: number;
  /** metres travelled along the loop */
  s = 30;
  speed = 17;
  private steer = 0;
  private p = new THREE.Vector3();

  constructor() {
    this.curve = new THREE.CatmullRomCurve3(SHOWCASE_ROUTE.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, "centripetal");
    this.curve.arcLengthDivisions = 3000;
    this.length = this.curve.getLength();
  }

  private u(s: number) {
    return (((s % this.length) + this.length) % this.length) / this.length;
  }

  private heading(s: number) {
    const t = this.curve.getTangentAt(this.u(s), this.p);
    return Math.atan2(-t.x, -t.z);
  }

  /** Continue from the point of the loop closest to the given position. */
  snapTo(x: number, z: number) {
    let best = Infinity;
    for (let s = 0; s < this.length; s += 4) {
      const p = this.curve.getPointAt(this.u(s), this.p);
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < best) {
        best = d;
        this.s = s;
      }
    }
  }

  /** Drive the vehicle kinematically along the loop. `park` brakes it gently to a halt. */
  update(dt: number, time: number, v: Vehicle, obstacles: Obstacle[], maxSteer: number, park: boolean) {
    const h = this.heading(this.s);
    // about 70 km/h on the straights, 55 km/h in the bends
    const curvature = Math.abs(wrapAngle(this.heading(this.s + 18) - h)) / 18;
    let target = clamp(Math.sqrt(6 / Math.max(curvature, 0.001)), 15.3, 19.4);
    for (const o of obstacles) {
      // look along the route, not just straight ahead
      for (const d of [6, 12, 19, 27]) {
        const q = this.curve.getPointAt(this.u(this.s + d), this.p);
        if (Math.hypot(o.x - q.x, o.z - q.z) < 2.6) target = Math.min(target, Math.max(0, (d - 7) * 0.9));
      }
    }
    if (park) target = 0;
    const before = this.speed;
    this.speed += clamp(target - this.speed, -(park ? 5.5 : 8) * dt, 3.2 * dt);
    if (this.speed < 0.05 && target === 0) this.speed = 0;
    const accel = dt > 0 ? (this.speed - before) / dt : 0;
    this.s += this.speed * dt;

    const nh = this.heading(this.s);
    const yawRate = dt > 0 ? wrapAngle(nh - v.h) / dt : 0;
    const turn = wrapAngle(this.heading(this.s + 6) - this.heading(this.s - 2)) / 8;
    // exaggerated a little so that the front wheels and the hands visibly work
    const delta = clamp(-Math.atan(WHEELBASE * turn) * 1.15, -0.5, 0.5);
    this.steer += (delta / ((maxSteer * Math.PI) / 180) - this.steer) * Math.min(1, dt * 4);

    const p = this.curve.getPointAt(this.u(this.s), this.p);
    v.x = p.x;
    v.y = 0;
    v.z = p.z;
    v.h = nh;
    v.slopePitch = 0;
    v.vx = -Math.sin(nh) * this.speed;
    v.vz = -Math.cos(nh) * this.speed;
    v.r = Math.abs(yawRate) < 2 ? yawRate : 0;
    v.steer = clamp(this.steer, -1, 1);
    v.delta = (v.steer * maxSteer * Math.PI) / 180;
    v.wheelSpinF += (this.speed * dt) / WHEEL_R;
    v.wheelSpinR += (this.speed * dt) / WHEEL_R;
    const bumps = Math.min(1, this.speed / 8);
    const lateral = this.speed * v.r;
    v.roll += (clamp(-lateral * 0.0045, -0.04, 0.04) - v.roll) * Math.min(1, dt * 5);
    v.pitch += (clamp(accel * 0.0045, -0.03, 0.02) - v.pitch) * Math.min(1, dt * 5);
    v.heave = (Math.sin(time * 11.3) * 0.0035 + Math.sin(time * 6.1 + 1) * 0.0045) * bumps;
    v.engineOn = true;
    v.selector = this.speed > 0.1 ? "D" : "P";
    v.autoGear = 3;
    v.rpm += ((this.speed > 0.1 ? 1100 + this.speed * 95 : v.spec.idle) - v.rpm) * Math.min(1, dt * 3);
    v.braking = accel < -1.2;
    v.rearSlip = v.frontSlip = v.beta = 0;
  }
}

// ------------------------------------------------------------------ lit pad
/** Glowing stage with a soft spot light, shown under the car once it stops for the garage. */
export class Pad {
  readonly group = new THREE.Group();
  private mats: THREE.Material[] = [];
  private light = new THREE.SpotLight(0xfff2da, 0, 22, 0.7, 0.6, 1.2);
  private level = 0;

  constructor() {
    const add = (geo: THREE.BufferGeometry, color: number, opacity: number, y: number) => {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -12, polygonOffsetUnits: -12 });
      mat.userData.base = opacity;
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      m.position.y = y;
      this.mats.push(mat);
      this.group.add(m);
    };
    add(new THREE.CircleGeometry(4.1, 64), 0x0d1016, 0.42, 0.024);
    add(new THREE.RingGeometry(4.1, 4.28, 96), 0xffe1a8, 1, 0.03);
    add(new THREE.RingGeometry(4.55, 4.6, 96), 0xffe1a8, 0.5, 0.03);
    this.light.position.set(1.5, 8, 2);
    this.group.add(this.light, this.light.target);
    this.group.visible = false;
  }

  update(dt: number, v: Vehicle, on: boolean) {
    this.level = clamp(this.level + (on ? dt * 1.6 : -dt * 3), 0, 1);
    this.group.visible = this.level > 0;
    if (on) this.group.position.set(v.x, v.y, v.z);
    this.mats.forEach((m) => (m.opacity = this.level * (m.userData.base as number)));
    this.light.intensity = this.level * 34;
  }
}

// ------------------------------------------------------------------ camera shots
export interface Shot {
  /** camera and target in car space: x right, y up, z back */
  pos: THREE.Vector3;
  look: THREE.Vector3;
  fov: number;
  interior: boolean;
}

export const SHOT_COUNT = 4;

/** `t` runs 0..1 over the life of the shot and adds a slow dolly move. */
export function shot(index: number, t: number, eye: THREE.Vector3): Shot {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const k = t - 0.5;
  switch (index) {
    case 0: // low three-quarter chase from behind
      return { pos: v(-3.1 + k * 1.6, 0.85 + t * 0.25, 5.3 - t * 0.5), look: v(0.2, 0.65, -0.3), fov: 50, interior: false };
    case 1: // from the front wing down to the wheel and caliper
      return { pos: v(-2.15 - t * 0.25, 0.72, -2.95 + t * 0.55), look: v(-0.7, 0.45, -0.75), fov: 46, interior: false };
    case 2: // rolling shot level with the body
      return { pos: v(-5.6, 0.82, 1.4 - t * 2.4), look: v(0, 0.66, 0.05), fov: 42, interior: false };
    default: // over the driver's shoulder
      return { pos: v(eye.x + 0.3 - k * 0.08, eye.y + 0.08, eye.z + 0.22 - t * 0.08), look: v(eye.x + 0.05, eye.y - 0.3, eye.z - 1.5), fov: 72, interior: true };
  }
}

/** Blend two exterior shots by swinging around the car instead of cutting through it. */
export function blendShots(a: Shot, b: Shot, t: number): Shot {
  const e = t * t * (3 - 2 * t);
  const az = Math.atan2(a.pos.x, a.pos.z);
  const bz = Math.atan2(b.pos.x, b.pos.z);
  const angle = az + wrapAngle(bz - az) * e;
  const radius = THREE.MathUtils.lerp(Math.hypot(a.pos.x, a.pos.z), Math.hypot(b.pos.x, b.pos.z), e) + Math.sin(e * Math.PI) * 0.8;
  return {
    pos: new THREE.Vector3(Math.sin(angle) * radius, THREE.MathUtils.lerp(a.pos.y, b.pos.y, e) + Math.sin(e * Math.PI) * 0.35, Math.cos(angle) * radius),
    look: a.look.clone().lerp(b.look, e),
    fov: THREE.MathUtils.lerp(a.fov, b.fov, e),
    interior: false,
  };
}

