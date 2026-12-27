/**
 * Driver with anatomical two-bone IK arms (shoulder -> elbow -> forearm -> gloved hand).
 * Bone lengths never change: the hands are pinned to the rim at 9 and 3 o'clock, follow the
 * wheel up to ±110° and then re-grip, one hand at a time.
 */
import * as THREE from "three";
import type { RimData } from "./steering";

const UPPER_LEN = 0.3;
const FORE_LEN = 0.28;
const DEG = Math.PI / 180;
const DEFAULT_RADIUS = 0.17;

function grain() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#808080";
  g.fillRect(0, 0, 128, 128);
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1800; i++) {
    const v = Math.floor(60 + rnd() * 140);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.beginPath();
    g.arc(rnd() * 128, rnd() * 128, 0.6 + rnd() * 1.4, 0, 7);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 3);
  return t;
}
const GRAIN = grain();

const leather = (color: number, roughness: number) => new THREE.MeshStandardMaterial({ color, roughness, bumpMap: GRAIN, bumpScale: 0.6 });
const JACKET = leather(0x2a2623, 0.52);
const CUFF = leather(0x151312, 0.7);
const GLOVE = leather(0x6b4228, 0.48);
const STITCH = new THREE.MeshStandardMaterial({ color: 0xc9a77a, roughness: 0.7 });
const SKIN = new THREE.MeshStandardMaterial({ color: 0xc98e69, roughness: 0.62 });
const HAIR = new THREE.MeshStandardMaterial({ color: 0x24170f, roughness: 0.9 });
const PANTS = leather(0x252a35, 0.9);
const DARK = new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.3, metalness: 0.4 });
const STEEL = new THREE.MeshStandardMaterial({ color: 0xd6d9de, roughness: 0.22, metalness: 1 });
const DIAL = new THREE.MeshStandardMaterial({ color: 0x0d1830, roughness: 0.1, metalness: 0.5, emissive: 0x1c3566, emissiveIntensity: 0.6 });

const Y = new THREE.Vector3(0, 1, 0);
const ball = new THREE.SphereGeometry(1, 18, 14);

/** Surface of revolution along +Y from [radius, height] pairs. */
const lathe = (pts: [number, number][], segments = 18) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segments);

const UPPER_GEO = lathe([[0, -0.035], [0.036, -0.024], [0.052, 0.01], [0.05, 0.1], [0.043, 0.22], [0.04, UPPER_LEN], [0.026, UPPER_LEN + 0.025], [0, UPPER_LEN + 0.03]]);
const FORE_GEO = lathe([[0, -0.03], [0.034, -0.016], [0.043, 0.03], [0.04, 0.09], [0.032, FORE_LEN - 0.085], [0.031, FORE_LEN - 0.074], [0, FORE_LEN - 0.074]]);

function add(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
function blob(parent: THREE.Object3D, mat: THREE.Material, p: THREE.Vector3, sx: number, sy = sx, sz = sx) {
  const m = add(parent, ball, mat, p.x, p.y, p.z);
  m.scale.set(sx, sy, sz);
  return m;
}
const tube = (pts: THREE.Vector3[], r: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, r, 8);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * Glove wrapped around the rim. Local frame: origin in the middle of the rim tube, X along the
 * rim (thumb towards `thumb`), Y radially outwards, Z towards the driver.
 */
function makeHand(thumb: number) {
  const g = new THREE.Group();
  const around = (x: number, deg: number, r: number) => {
    const a = (deg * Math.PI) / 180;
    return V(x, Math.sin(a) * r, Math.cos(a) * r);
  };
  // little finger is the furthest from the thumb and the shortest
  [0.028, 0.009, -0.01, -0.028].forEach((offset, i) => {
    const x = offset * thumb;
    const end = [228, 244, 236, 214][i];
    const r = [0.0096, 0.01, 0.0097, 0.0086][i];
    const pts = [35, 85, 135, 185, end].map((d) => around(x, d, 0.028));
    add(g, tube(pts, r), GLOVE);
    blob(g, GLOVE, pts[pts.length - 1], r);
    blob(g, GLOVE, pts[1], r * 1.18); // knuckle
    blob(g, STITCH, around(x, 85, 0.0395), 0.0022);
  });
  blob(g, GLOVE, V(0, 0.004, 0.031), 0.044, 0.031, 0.017);
  blob(g, GLOVE, V(-0.006 * thumb, -0.022, 0.036), 0.033, 0.026, 0.017);
  const tip = [V(0.02 * thumb, -0.024, 0.036), V(0.043 * thumb, -0.014, 0.031), V(0.066 * thumb, 0.0, 0.024)];
  add(g, tube(tip, 0.0115), GLOVE);
  blob(g, GLOVE, tip[2], 0.0115);
  return g;
}

interface Arm {
  side: -1 | 1;
  shoulder: THREE.Vector3;
  upper: THREE.Mesh;
  fore: THREE.Group;
  elbow: THREE.Mesh;
  heel: THREE.Mesh;
  hand: THREE.Group;
  /** how far the hand has travelled from its home grip, radians */
  offset: number;
  regrip: { from: number; to: number; t: number } | null;
  /** grip point parented to the steering wheel itself, so the glove cannot leave the rim */
  target: THREE.Object3D | null;
  home: THREE.Vector3;
}

export class Driver {
  readonly group = new THREE.Group();
  /** head and upper torso, hidden in the first person view */
  private body = new THREE.Group();
  private head = new THREE.Group();
  private arms: Arm[] = [];
  private up: THREE.Vector3;
  private right: THREE.Vector3;
  private lastRot = 0;
  /** seconds the wheel has been (almost) still */
  private still = 0;
  /** how far a hand follows the rim before re-gripping: a bigger wheel means a shorter arc */
  private limit: number;

  constructor(
    private centre: THREE.Vector3,
    private axis: THREE.Vector3,
    private rimData: RimData | null,
    eye: THREE.Vector3,
    wheel: THREE.Object3D | null = null,
    /** direction of the wheel's local Y rotation that is clockwise for the driver */
    private sign = 1,
  ) {
    this.group.name = "driver";
    const radius = rimData?.profile[9] ?? DEFAULT_RADIUS;
    this.limit = THREE.MathUtils.clamp(110 * DEG * (0.175 / radius), 80 * DEG, 110 * DEG);
    this.up = Y.clone().addScaledVector(axis, -axis.y).normalize();
    this.right = this.up.clone().cross(axis).normalize();
    const at = (x: number, y: number, z: number) => V(eye.x + x, eye.y + y, eye.z + z);
    this.group.add(this.body);

    // hips and legs
    blob(this.group, PANTS, at(0, -0.6, 0.11), 0.16, 0.09, 0.13);
    const limb = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) => {
      const d = b.clone().sub(a);
      const m = add(this.group, lathe([[0, -0.02], [r0, 0], [r1, d.length()], [0, d.length() + 0.02]], 12), PANTS, a.x, a.y, a.z);
      m.quaternion.setFromUnitVectors(Y, d.normalize());
    };
    for (const s of [-1, 1]) {
      const knee = at(s * 0.14, -0.6, -0.28);
      limb(at(s * 0.09, -0.6, 0.08), knee, 0.078, 0.058);
      const foot = at(s * 0.13, -0.8, -0.5);
      limb(knee, foot, 0.056, 0.038);
      blob(this.group, DARK, foot, 0.052, 0.038, 0.092);
    }

    // jacket: tapered torso with shoulders, collar and zip
    const torso = add(this.body, lathe([[0, 0], [0.14, 0.01], [0.135, 0.1], [0.165, 0.24], [0.17, 0.3], [0.11, 0.36], [0.055, 0.385], [0, 0.39]]), JACKET);
    torso.position.copy(at(0, -0.6, 0.15));
    torso.scale.set(1.08, 1, 0.66);
    torso.rotation.x = 0.1;
    const zip = add(this.body, new THREE.BoxGeometry(0.008, 0.26, 0.006), STEEL);
    zip.position.copy(at(0, -0.4, 0.04));
    zip.rotation.x = 0.1;
    const collar = add(this.body, new THREE.TorusGeometry(0.06, 0.018, 8, 20), CUFF);
    collar.position.copy(at(0, -0.215, 0.13));
    collar.rotation.x = Math.PI / 2;

    // head with hair, ears and glasses
    this.head.position.copy(at(0, -0.2, 0.12));
    this.body.add(this.head);
    add(this.head, new THREE.CylinderGeometry(0.043, 0.05, 0.09, 14), SKIN, 0, 0.035, 0);
    blob(this.head, SKIN, V(0, 0.155, -0.008), 0.086, 0.11, 0.095);
    blob(this.head, SKIN, V(0, 0.11, -0.035), 0.064, 0.055, 0.064); // jaw
    blob(this.head, HAIR, V(0, 0.19, 0.012), 0.096, 0.088, 0.103);
    blob(this.head, HAIR, V(0, 0.155, 0.04), 0.089, 0.088, 0.072);
    blob(this.head, SKIN, V(0, 0.14, -0.102), 0.012, 0.022, 0.016);
    for (const s of [-1, 1]) {
      blob(this.head, SKIN, V(s * 0.087, 0.145, 0.005), 0.012, 0.026, 0.018);
      add(this.head, new THREE.BoxGeometry(0.048, 0.022, 0.006), DARK, s * 0.033, 0.166, -0.101);
    }
    add(this.head, new THREE.BoxGeometry(0.02, 0.005, 0.005), DARK, 0, 0.17, -0.102);

    for (const side of [-1, 1] as const) {
      const shoulder = this.seatShoulder(side, at(side * 0.19, -0.27, 0.11));
      blob(this.body, JACKET, shoulder, 0.064, 0.058, 0.062);
      const fore = new THREE.Group();
      add(fore, FORE_GEO, JACKET);
      add(fore, new THREE.CylinderGeometry(0.0345, 0.0355, 0.032, 18), CUFF, 0, FORE_LEN - 0.088, 0);
      add(fore, new THREE.CylinderGeometry(0.024, 0.027, 0.05, 16), SKIN, 0, FORE_LEN - 0.052, 0);
      add(fore, new THREE.CylinderGeometry(0.027, 0.0265, 0.034, 16), GLOVE, 0, FORE_LEN - 0.012, 0);
      add(fore, new THREE.CylinderGeometry(0.0285, 0.0285, 0.009, 16), CUFF, 0, FORE_LEN - 0.025, 0);
      if (side < 0) {
        // wrist watch: strap, case and dial on the back of the left wrist
        add(fore, new THREE.CylinderGeometry(0.0272, 0.0276, 0.017, 20), DARK, 0, FORE_LEN - 0.052, 0);
        const watch = new THREE.Group();
        watch.position.set(0, FORE_LEN - 0.052, 0.028);
        watch.rotation.x = Math.PI / 2;
        add(watch, new THREE.CylinderGeometry(0.0185, 0.0185, 0.009, 24), STEEL);
        add(watch, new THREE.CylinderGeometry(0.0145, 0.0145, 0.0012, 24), DIAL, 0, 0.0048, 0);
        add(watch, new THREE.BoxGeometry(0.0015, 0.0008, 0.011), STEEL, 0, 0.0058, -0.004);
        add(watch, new THREE.BoxGeometry(0.008, 0.0008, 0.0015), STEEL, 0.003, 0.0058, 0);
        fore.add(watch);
      }
      this.group.add(fore);
      const hand = makeHand(-side);
      this.group.add(hand);
      this.arms.push({
        side,
        shoulder,
        upper: add(this.group, UPPER_GEO, JACKET),
        fore,
        elbow: blob(this.group, JACKET, shoulder, 0.043),
        heel: add(this.group, lathe([[0, 0], [0.024, 0.004], [0.028, 1], [0, 1.02]], 12), GLOVE),
        hand,
        offset: 0,
        regrip: null,
        target: null,
        home: new THREE.Vector3(),
      });
      if (wheel) {
        const arm = this.arms[this.arms.length - 1];
        const target = new THREE.Object3D();
        target.name = side < 0 ? "grip_9" : "grip_3";
        wheel.updateWorldMatrix(true, false);
        arm.home.copy(wheel.worldToLocal(this.rim((side * Math.PI) / 2)));
        target.position.copy(arm.home);
        wheel.add(target);
        arm.target = target;
      }
    }
    this.arms.forEach((a) => this.pose(a, 0, 0));
  }

  /** Point on the rim centre line at a world angle; flat bottoms turn with the wheel. */
  private rim(angle: number, out = new THREE.Vector3()) {
    let radius = DEFAULT_RADIUS;
    let depth = 0;
    if (this.rimData) {
      const { profile, depth: along } = this.rimData;
      const n = profile.length;
      const f = (((((angle - this.lastRot) / (Math.PI * 2)) * n) % n) + n) % n;
      const i = Math.floor(f) % n;
      const j = (i + 1) % n;
      radius = THREE.MathUtils.lerp(profile[i], profile[j], f - Math.floor(f));
      depth = THREE.MathUtils.lerp(along[i], along[j], f - Math.floor(f));
    }
    return out
      .copy(this.centre)
      .addScaledVector(this.axis, depth)
      .addScaledVector(this.right, Math.sin(angle) * radius)
      .addScaledVector(this.up, Math.cos(angle) * radius);
  }

  private wristAt(angle: number) {
    const p = this.rim(angle);
    const radial = p.clone().sub(this.centre).normalize();
    return p.addScaledVector(this.axis, 0.072).addScaledVector(radial, -0.012).addScaledVector(this.up, -0.022);
  }

  /** Move the shoulder until every reachable rim point is within a slightly bent arm. */
  private seatShoulder(side: -1 | 1, start: THREE.Vector3) {
    const s = start.clone();
    const home = this.wristAt((side * Math.PI) / 2);
    const reach = (UPPER_LEN + FORE_LEN) * 0.965;
    for (let i = 0; i < 40; i++) {
      let far = 0;
      for (let o = -this.limit; o <= this.limit; o += this.limit / 4) far = Math.max(far, s.distanceTo(this.wristAt((side * Math.PI) / 2 + o)));
      if (far <= reach) break;
      s.lerp(home, 0.04);
    }
    return s;
  }

  private pose(a: Arm, angle: number, lift: number) {
    const home = (a.side * Math.PI) / 2;
    let theta = home + angle;
    if (a.target) {
      // place the grip on the (already turned) wheel and read its true position back
      a.target.position.copy(a.home).applyAxisAngle(Y, this.sign * (angle - this.lastRot));
      this.group.updateWorldMatrix(true, false);
      const world = this.group.worldToLocal(a.target.getWorldPosition(new THREE.Vector3())).sub(this.centre);
      theta = Math.atan2(world.dot(this.right), world.dot(this.up));
    }
    const grip = this.rim(theta).addScaledVector(this.axis, lift);
    const radial = this.rim(theta).sub(this.centre).normalize();
    const x = radial.clone().cross(this.axis).normalize();
    a.hand.position.copy(grip);
    a.hand.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, radial, this.axis));

    const wrist = this.wristAt(theta).addScaledVector(this.axis, lift);
    const dir = wrist.clone().sub(a.shoulder);
    const distance = dir.length();
    dir.divideScalar(distance);
    const d = THREE.MathUtils.clamp(distance, 0.16, (UPPER_LEN + FORE_LEN) * 0.995);
    // elbows stay outwards and down: the shoulder can never twist over
    const pole = V(a.side * 0.75, -1, 0.12);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const along = (UPPER_LEN * UPPER_LEN - FORE_LEN * FORE_LEN + d * d) / (2 * d);
    const elbow = a.shoulder.clone().addScaledVector(dir, along).addScaledVector(pole, Math.sqrt(Math.max(0, UPPER_LEN * UPPER_LEN - along * along)));

    a.upper.position.copy(a.shoulder);
    a.upper.quaternion.setFromUnitVectors(Y, elbow.clone().sub(a.shoulder).normalize());
    a.elbow.position.copy(elbow);
    const fy = wrist.clone().sub(elbow).normalize();
    // back of the wrist (watch) faces up and towards the driver
    const fz = V(0, 1, 0.5).addScaledVector(fy, -V(0, 1, 0.5).dot(fy)).normalize();
    a.fore.position.copy(elbow);
    a.fore.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(fy.clone().cross(fz), fy, fz));

    const end = elbow.clone().addScaledVector(fy, FORE_LEN);
    const palm = new THREE.Vector3(0, -0.018, 0.034).applyQuaternion(a.hand.quaternion).add(grip);
    const heel = palm.sub(end);
    a.heel.position.copy(end);
    a.heel.scale.set(1, Math.min(0.09, heel.length()), 1);
    a.heel.quaternion.setFromUnitVectors(Y, heel.normalize());
  }

  setCockpit(inside: boolean) {
    this.body.visible = !inside;
  }

  /**
   * @param rot steering wheel angle in radians, positive = clockwise (turning right)
   * @param steer -1..1
   */
  update(rot: number, steer: number, dt: number) {
    this.head.rotation.set(0, -steer * 0.3, -steer * 0.14);
    const turned = THREE.MathUtils.clamp(rot - this.lastRot, -0.6, 0.6);
    this.lastRot = rot;
    this.still = Math.abs(turned) < dt * 0.35 ? this.still + dt : 0;
    for (const a of this.arms) {
      const other = this.arms[a.side < 0 ? 1 : 0];
      let lift = 0;
      let angle: number;
      if (a.regrip) {
        const r = a.regrip;
        r.t = Math.min(1, r.t + dt / 0.2);
        angle = r.from + (r.to - r.from) * r.t * r.t * (3 - 2 * r.t);
        lift = Math.sin(r.t * Math.PI) * 0.035;
        if (r.t >= 1) {
          a.offset = r.to;
          a.regrip = null;
        }
      } else {
        a.offset += turned;
        // a resting wheel is always held at 9 and 3: pinned to the rim while it is turned less
        // than the limit, otherwise the hands return to those positions
        const home = Math.abs(rot) <= this.limit ? rot : 0;
        const settle = this.still > 0.25 && Math.abs(a.offset - home) > 0.2;
        if ((Math.abs(a.offset) > this.limit || settle) && !other.regrip) {
          const to = settle ? home : a.offset - Math.sign(a.offset) * this.limit * 0.95;
          a.regrip = { from: THREE.MathUtils.clamp(a.offset, -this.limit, this.limit), to, t: 0 };
        }
        // waiting for the other hand: hold still and let the rim slide through the glove
        a.offset = THREE.MathUtils.clamp(a.offset, -this.limit, this.limit);
        angle = a.offset;
      }
      this.pose(a, angle, lift);
    }
  }
}
