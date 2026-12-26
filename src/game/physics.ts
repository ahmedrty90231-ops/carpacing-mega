/**
 * Vehicle dynamics: two-axle tyre model with load transfer, friction circle,
 * clutch/engine simulation for the manual box and a torque-converter automatic.
 * Convention: forward = (-sin h, -cos h), right = (cos h, -sin h), yawRate > 0 = turning left,
 * steering > 0 = turning right.
 */
import { STAGE_TORQUE, type Tune } from "./tuning";
import { CAR_SPECS, type CarSpec } from "./carSpecs";
import type { Settings } from "./settings";

export const AXLE_F = 1.16;
export const AXLE_R = 1.5;
export const WHEELBASE = AXLE_F + AXLE_R;
export const TRACK = 1.66;
export const WHEEL_R = 0.36;

const G = 9.81;
const CG_H = 0.46;
const RPM = (w: number) => (w * 60) / (Math.PI * 2);
const RAD = (rpm: number) => (rpm * Math.PI * 2) / 60;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export type Selector = "P" | "R" | "N" | "D";

export interface Controls {
  steerTarget: number;
  steerRate: number;
  throttle: number;
  brake: number;
  clutch: number;
  handbrake: boolean;
}

function torqueCurve(spec: CarSpec, rpm: number) {
  const x = clamp(rpm / spec.redline, 0, 1.05);
  // turbo engines: fast spool, long plateau, mild fall-off near the limiter
  if (spec.turbo) return spec.torque * clamp(Math.min(0.55 + x * 1.8, 1 - Math.max(0, x - 0.74) * 1.1), 0.5, 1);
  return spec.torque * clamp(0.55 + 1.35 * x - 1.02 * x * x, 0.3, 1);
}

export class Vehicle {
  spec: CarSpec = CAR_SPECS.ferrari;
  x = 0;
  y = 0;
  z = 0;
  h = 0;
  vx = 0;
  vz = 0;
  r = 0;

  steer = 0; // steering wheel position -1..1
  delta = 0; // road wheel angle (bicycle), radians

  engineOn = true;
  engineW = RAD(850);
  rpm = 850;
  selector: Selector = "P"; // automatic
  autoGear = 1;
  gear = 0; // manual: -1 R, 0 N, 1..6
  private shiftTimer = 0;
  private shiftCut = 0;
  private starting = 0;
  private prevEngage = 0;
  private dump = 0; // how fast the clutch was recently released
  private engageRate = 0;

  accF = 0;
  accS = 0;
  beta = 0; // body slip angle
  rearSlip = 0; // 0..1 for smoke/sound
  frontSlip = 0;
  wheelSpinF = 0;
  wheelSpinR = 0;
  braking = false;
  stalledEvent = false;

  // sprung mass visual state
  roll = 0;
  pitch = 0;
  heave = 0;
  private vRoll = 0;
  private vPitch = 0;
  private vHeave = 0;
  slopePitch = 0;
  slopeRoll = 0;

  get fwdX() {
    return -Math.sin(this.h);
  }
  get fwdZ() {
    return -Math.cos(this.h);
  }
  get speed() {
    return Math.hypot(this.vx, this.vz);
  }
  get forwardSpeed() {
    return this.vx * this.fwdX + this.vz * this.fwdZ;
  }

  place(x: number, y: number, z: number, h: number) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.h = h;
    this.vx = this.vz = this.r = 0;
    this.roll = this.pitch = this.heave = this.vRoll = this.vPitch = this.vHeave = 0;
    this.steer = 0;
    this.accF = this.accS = 0;
    this.selector = "P";
    this.autoGear = 1;
    this.gear = 0;
    this.engineOn = true;
    this.engineW = RAD(this.spec.idle);
    this.rpm = this.spec.idle;
  }

  setSpec(spec: CarSpec) {
    this.spec = spec;
    this.autoGear = Math.min(this.autoGear, spec.auto.length);
    this.gear = Math.min(this.gear, spec.manual.length);
    if (this.engineOn) {
      this.engineW = RAD(spec.idle);
      this.rpm = spec.idle;
    }
  }

  startEngine() {
    this.engineOn = true;
    this.starting = 0.7;
    this.engineW = RAD(this.spec.idle * 1.5);
  }

  stopEngine() {
    this.engineOn = false;
  }

  gearLabel(manual: boolean) {
    if (manual) return this.gear === -1 ? "R" : this.gear === 0 ? "N" : String(this.gear);
    return this.selector === "D" ? `D${this.autoGear}` : this.selector;
  }

  step(dt: number, c: Controls, s: Settings) {
    const n = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / n;
    for (let i = 0; i < n; i++) this.sub(h, c, s);
    this.suspension(dt, s);
  }

  private sub(dt: number, c: Controls, s: Settings) {
    const manual = s.transmission === "manual";
    const drift = s.drift;
    const spec = this.spec;
    const MASS = spec.mass;
    const INERTIA = spec.inertia;
    const REDLINE = spec.redline;
    const IDLE = spec.idle;
    const FINAL = spec.final;
    const autoRatio = (g: number) => (g === -1 ? -spec.reverse : spec.auto[g - 1]);

    // steering wheel moves with finite speed
    const ds = c.steerTarget - this.steer;
    this.steer += clamp(ds, -c.steerRate * dt, c.steerRate * dt);

    const fx = this.fwdX;
    const fz = this.fwdZ;
    const rx = Math.cos(this.h);
    const rz = -Math.sin(this.h);
    let vf = this.vx * fx + this.vz * fz;
    let vs = this.vx * rx + this.vz * rz;
    const speed = Math.hypot(vf, vs);
    this.beta = speed > 1.5 ? Math.atan2(vs, Math.abs(vf)) : 0;

    const maxSteer = ((drift ? Math.max(s.maxSteer, 50) : s.maxSteer) * Math.PI) / 180;
    let delta = this.steer * maxSteer;
    if (drift && speed > 6 && vf > 0) delta = clamp(delta + this.beta * 0.5, -maxSteer, maxSteer);
    this.delta = delta;

    // ---------------- drivetrain ----------------
    let driveForce = 0;
    let parkLock = false;
    this.shiftCut = Math.max(0, this.shiftCut - dt);
    this.starting = Math.max(0, this.starting - dt);
    const wheelW = vf / WHEEL_R;

    if (manual) {
      const ratio = this.gear === 0 ? 0 : (this.gear === -1 ? -spec.reverse : spec.manual[this.gear - 1]) * FINAL;
      // friction point between pedal 0.85 (start of bite) and 0.25 (locked)
      const engage = ratio === 0 ? 0 : clamp((0.85 - c.clutch) / 0.6, 0, 1);
      const cap = engage * engage * Math.max(300, spec.torque * 1.5);
      const driveW = wheelW * ratio;
      let clutchT = clamp((this.engineW - driveW) * 28, -cap, cap);
      let engineT = 0;
      if (this.engineOn) {
        const rpm = RPM(this.engineW);
        const thr = rpm > REDLINE ? 0 : c.throttle;
        const friction = 22 + rpm * 0.007;
        const idleT = clamp((IDLE - rpm) * 0.5 + friction, 0, 115);
        engineT = thr * torqueCurve(spec, rpm) + idleT * (1 - thr) - friction * (1 - thr * 0.6);
      } else {
        // dead engine gives compression resistance through an engaged clutch
        engineT = this.engineW > 0 ? -60 : 0;
        clutchT = clamp((this.engineW - driveW) * 28, -cap * 0.4, cap * 0.4);
      }
      // A gently released clutch (or some throttle) lets the plate slip instead of stalling
      // in 1st / reverse. Dumping it, high gears or a held brake still stall the engine.
      // low-passed: the pedal only changes once per rendered frame
      this.engageRate += ((engage - this.prevEngage) / dt - this.engageRate) * Math.min(1, dt * 12);
      this.dump = Math.max(this.dump - dt * 2, this.engageRate);
      this.prevEngage = engage;
      const rpmNow = RPM(this.engineW);
      if (this.engineOn && Math.abs(this.gear) === 1 && !c.handbrake && c.brake < 0.1 && (c.throttle > 0.15 || this.dump < 0.8) && rpmNow < 750) {
        // clutch torque is measured on the engine side, so this works for reverse too
        clutchT = Math.min(clutchT, Math.max(0, engineT + (rpmNow - 650) * 0.6));
      }
      this.engineW += ((engineT - clutchT) / 0.24) * dt;
      if (!this.engineOn) this.engineW = Math.max(0, this.engineW);
      if (this.engineOn && this.starting <= 0 && engage > 0.05 && RPM(this.engineW) < 480) {
        this.engineOn = false;
        this.stalledEvent = true;
        this.engineW = 0;
      }
      this.engineW = clamp(this.engineW, -RAD(REDLINE), RAD(REDLINE + 300));
      driveForce = (clutchT * ratio) / WHEEL_R;
      this.rpm = Math.abs(RPM(this.engineW));
    } else {
      parkLock = this.selector === "P";
      this.shiftTimer -= dt;
      const dir = this.selector === "D" ? 1 : this.selector === "R" ? -1 : 0;
      const gearIndex = dir === -1 ? -1 : this.autoGear;
      const ratio = autoRatio(gearIndex) * FINAL;
      const wheelRpm = Math.abs(RPM(wheelW * ratio));
      let targetRpm = IDLE + c.throttle * 2300;
      if (dir !== 0) targetRpm = Math.max(targetRpm, wheelRpm);
      else targetRpm = IDLE + c.throttle * 5500;
      if (!this.engineOn) targetRpm = 0;
      this.rpm += (Math.min(targetRpm, REDLINE) - this.rpm) * Math.min(1, dt * 9);
      this.engineW = RAD(this.rpm);

      if (dir !== 0 && this.engineOn) {
        const conv = 1 + 0.35 * clamp(1 - Math.abs(vf) / 9, 0, 1);
        const cut = this.shiftCut > 0 ? 0.35 : 1;
        const over = wheelRpm > REDLINE ? 0 : 1;
        driveForce = (dir * c.throttle * torqueCurve(spec, Math.max(this.rpm, 2500)) * Math.abs(ratio) * conv * cut * over) / WHEEL_R;
        // creep like a torque converter
        const along = vf * dir;
        if (c.brake < 0.05 && c.throttle < 0.1 && along < 1.9) driveForce += dir * clamp((1.9 - along) * 2200, 0, 2900);
        // engine braking
        if (c.throttle < 0.05 && along > 3) driveForce -= dir * (250 + this.rpm * 0.12);
      }
      if (dir === 1 && this.shiftTimer <= 0 && this.rearSlip < 0.4) {
        const up = REDLINE * (0.35 + c.throttle * 0.57);
        const down = 1500 + c.throttle * 2300;
        if (wheelRpm > up && this.autoGear < spec.auto.length) {
          this.autoGear++;
          this.shiftTimer = 0.7;
          this.shiftCut = 0.18;
        } else if (wheelRpm < down && this.autoGear > 1) {
          const lower = Math.abs(RPM(wheelW * autoRatio(this.autoGear - 1) * FINAL));
          if (lower < up * 0.92) {
            this.autoGear--;
            this.shiftTimer = 0.5;
          }
        }
      }
      if (dir !== 1) this.autoGear = 1;
    }

    // ---------------- tyre forces ----------------
    const nF = Math.max(1500, (MASS * G * AXLE_R) / WHEELBASE - (MASS * this.accF * CG_H) / WHEELBASE);
    const nR = Math.max(1500, (MASS * G * AXLE_F) / WHEELBASE + (MASS * this.accF * CG_H) / WHEELBASE);
    const muF = spec.muF + (drift ? 0.04 : 0);
    const muR = drift ? spec.muRDrift : spec.muR;

    // drivetrain layout: FWD / AWD / RWD can differ between Grip and Drift
    const front = drift ? spec.frontDrift : spec.frontGrip;
    let fxF = driveForce * front;
    const limitF = muF * nF;
    if (Math.abs(fxF) > limitF * 0.72) fxF = Math.sign(fxF) * limitF * 0.72;
    const usageF = clamp(Math.abs(fxF) / limitF, 0, 1);

    let fxR = driveForce * (1 - front);
    const limit = muR * nR;
    let spin = 0;
    if (!drift && Math.abs(fxR) > limit * 0.75) fxR = Math.sign(fxR) * limit * 0.75; // traction control
    else if (Math.abs(fxR) > limit) {
      spin = clamp(Math.abs(fxR) / limit - 1, 0, 1);
      fxR = Math.sign(fxR) * limit * 0.92;
    }
    const usage = clamp(Math.abs(fxR) / limit, 0, 1);

    // front axle
    const sLat = vs - AXLE_F * this.r;
    const vLongF = vf * Math.cos(delta) + sLat * Math.sin(delta);
    const vLatF = -vf * Math.sin(delta) + sLat * Math.cos(delta);
    const aF = Math.atan2(vLatF, Math.max(Math.abs(vLongF), 3));
    const fyF = -muF * nF * Math.sin(1.3 * Math.atan(10 * aF)) * (1 - c.brake * 0.3 * (spec.bias ?? 0.6)) * Math.sqrt(1 - usageF * usageF * 0.55);

    // rear axle
    const vLatR = vs + AXLE_R * this.r;
    const aR = Math.atan2(vLatR, Math.max(Math.abs(vf), 3));
    let gripR = muR * nR;
    if (drift) gripR *= Math.sqrt(Math.max(0.22, 1 - usage * usage * 0.82)) * (1 - spin * 0.25);
    else gripR *= Math.sqrt(Math.max(0.6, 1 - usage * usage * 0.5));
    if (c.handbrake) gripR *= drift ? 0.36 : 0.72;
    gripR *= 1 - c.brake * 0.3 * (1 - (spec.bias ?? 0.6));
    const shape = drift ? spec.driftShape : 1.25;
    const fyR = -gripR * Math.sin(shape * Math.atan((drift ? 8.5 : 11) * aR));

    const sideF = fyF * Math.cos(delta) + fxF * Math.sin(delta);
    const longF = -fyF * Math.sin(delta) + fxF * Math.cos(delta);

    // slope gravity (positive pitch = nose up)
    const gF = -G * Math.sin(this.slopePitch);
    const gS = G * Math.sin(this.slopeRoll);
    const drag = spec.drag * vf * Math.abs(vf);
    const af = (fxR + longF - drag) / MASS + gF;
    let as = (sideF + fyR) / MASS + gS;

    const prevVf = vf;
    vf += af * dt;
    vs += as * dt;

    const dr = (-AXLE_F * sideF + AXLE_R * fyR) / INERTIA;
    this.r += dr * dt;

    // ---------------- brakes as static friction ----------------
    let brakeDecel = c.brake * spec.brake + 0.12;
    if (c.handbrake) brakeDecel += drift ? 3.2 : 6;
    if (parkLock) brakeDecel += 12;
    const bd = brakeDecel * dt;
    vf = Math.abs(vf) <= bd ? 0 : vf - Math.sign(vf) * bd;
    if (Math.hypot(vf, vs) < 0.6 && (c.brake > 0.2 || c.handbrake || parkLock)) {
      const k = 12 * dt;
      vs = Math.abs(vs) <= k ? 0 : vs - Math.sign(vs) * k;
      this.r *= 1 - Math.min(1, dt * 14);
    }

    // ---------------- stability ----------------
    if (!drift && speed > 2.5 && !c.handbrake) {
      const target = (-vf * Math.tan(delta)) / WHEELBASE;
      const maxR = (muF * G) / Math.max(speed, 1);
      this.r += (clamp(target, -maxR, maxR) - this.r) * Math.min(1, dt * 3.2);
    }
    if (drift && speed > 3) {
      if (Math.abs(this.beta) > 0.95) this.r *= 1 - Math.min(1, dt * 4);
      this.r = clamp(this.r, -2.6, 2.6);
    }
    if (speed < 0.05 && Math.abs(vf) < 0.05) this.r *= 1 - Math.min(1, dt * 10);

    this.accF += ((vf - prevVf) / dt - this.accF) * Math.min(1, dt * 12);
    this.accS += (as - this.accS) * Math.min(1, dt * 12);

    this.h += this.r * dt;
    this.vx = fx * vf + rx * vs;
    this.vz = fz * vf + rz * vs;
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    this.braking = c.brake > 0.05;
    const sliding = speed > 2.5 ? clamp((Math.abs(aR) - 0.13) * 3.5, 0, 1) : 0;
    const lock = c.handbrake && speed > 3 ? 0.8 : 0;
    const burn = drift && spin > 0.05 && c.throttle > 0.5 && speed < 16 ? clamp(spin * 2, 0, 1) : 0;
    this.rearSlip = Math.max(sliding, lock, burn);
    this.frontSlip = speed > 4 ? clamp((Math.abs(aF) - 0.2) * 3, 0, 1) : 0;
    const burnF = front > 0.9 && c.throttle > 0.8 && speed < 6 && Math.abs(driveForce) > limitF * 0.72 ? 1 : 0;
    this.wheelSpinF += (vLongF / WHEEL_R + burnF * 14 * Math.sign(driveForce)) * dt;
    this.wheelSpinR += (c.handbrake ? 0 : vf / WHEEL_R + burn * 40 * Math.sign(driveForce)) * dt;
  }

  private suspension(dt: number, s: Settings) {
    const k = s.stiffness * this.spec.stiffness;
    const w = 9 * Math.sqrt(k) * Math.pow(1420 / this.spec.mass, 0.25);
    const z = 0.42;
    const tRoll = clamp((this.accS * 0.0075) / k, -0.09, 0.09);
    const tPitch = clamp((this.accF * 0.0048) / k, -0.06, 0.06);
    const n = Math.ceil(dt / 0.008);
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.vRoll += ((tRoll - this.roll) * w * w - 2 * z * w * this.vRoll) * h;
      this.roll += this.vRoll * h;
      this.vPitch += ((tPitch - this.pitch) * w * w - 2 * z * w * this.vPitch) * h;
      this.pitch += this.vPitch * h;
      this.vHeave += (-this.heave * w * w - 2 * z * w * this.vHeave) * h;
      this.heave += this.vHeave * h;
    }
  }

  bump(v: number) {
    this.vHeave += v;
  }
}

/** The stock car data with the garage engine stage applied. */
export function tunedSpec(spec: CarSpec, tune: Tune): CarSpec {
  const stage = Math.max(0, Math.min(3, Math.round(tune.stage)));
  const loud = tune.tips > 0 || stage > 0;
  // tyre compound: sport, drift, slick
  const grip = [1, 0.95, 1.12][tune.tyre];
  return {
    ...spec,
    torque: spec.torque * STAGE_TORQUE[stage],
    power: Math.round(spec.power * STAGE_TORQUE[stage]),
    redline: spec.redline + stage * 200,
    muF: spec.muF * (1 + stage * 0.02) * grip,
    muR: spec.muR * (1 + stage * 0.02) * grip,
    drag: spec.drag * (1 - stage * 0.04),
    bias: tune.brakeBias,
    brake: spec.brake * (1 + stage * 0.04),
    // an angle kit lets the rear go and hold bigger slides; drift tyres do it even more
    muRDrift: spec.muRDrift * (1 - (tune.angle / 25) * 0.07) * [1, 0.9, 1.14][tune.tyre],
    sound: loud
      ? { ...spec.sound, exhaust: spec.sound.exhaust * (1 + stage * 0.12 + (tune.tips ? 0.2 : 0)), pops: Math.min(1.2, spec.sound.pops + stage * 0.15 + (tune.tips ? 0.25 : 0)), whistle: spec.turbo ? spec.sound.whistle * (1 + stage * 0.15) : spec.sound.whistle }
      : spec.sound,
  };
}
