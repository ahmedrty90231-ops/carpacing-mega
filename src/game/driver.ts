/** Stylised low-poly driver: hands hold the steering wheel rim, the head leans into turns. */
import * as THREE from "three";

const mat = (color: number, roughness = 0.75) => new THREE.MeshStandardMaterial({ color, roughness });
const JACKET = mat(0x2c4268);
const SKIN = mat(0xd59c76, 0.6);
const HAIR = mat(0x2b1b12, 0.9);
const PANTS = mat(0x23262d);
const DARK = mat(0x121315, 0.5);

const ball = new THREE.SphereGeometry(1, 16, 12);
/** unit-long limb along +Y starting at the origin */
const limbGeo = (r0: number, r1: number) => new THREE.CylinderGeometry(r1, r0, 1, 10).translate(0, 0.5, 0);
const UPPER = limbGeo(0.046, 0.034);
const FORE = limbGeo(0.033, 0.021);
const THIGH = limbGeo(0.08, 0.06);
const SHIN = limbGeo(0.055, 0.04);
const UP = new THREE.Vector3(0, 1, 0);

function setLimb(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
  const d = b.clone().sub(a);
  const len = d.length();
  m.position.copy(a);
  m.scale.set(1, len, 1);
  m.quaternion.setFromUnitVectors(UP, d.divideScalar(len || 1));
}

interface Arm {
  side: -1 | 1;
  shoulder: THREE.Vector3;
  upper: THREE.Mesh;
  fore: THREE.Mesh;
  elbow: THREE.Mesh;
  hand: THREE.Mesh;
}

export class Driver {
  readonly group = new THREE.Group();
  /** neck pivot; hidden in the first person view */
  readonly head = new THREE.Group();
  private arms: Arm[] = [];
  private up: THREE.Vector3;
  private right: THREE.Vector3;
  private lastRot = NaN;

  constructor(
    private centre: THREE.Vector3,
    private axis: THREE.Vector3,
    private radius: number,
    eye: THREE.Vector3,
  ) {
    this.group.name = "driver";
    this.up = UP.clone().addScaledVector(axis, -axis.y).normalize();
    this.right = this.up.clone().cross(axis).normalize();

    const at = (x: number, y: number, z: number) => new THREE.Vector3(eye.x + x, eye.y + y, eye.z + z);
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material) => {
      const o = new THREE.Mesh(geo, m);
      parent.add(o);
      return o;
    };
    const blob = (parent: THREE.Object3D, m: THREE.Material, p: THREE.Vector3, sx: number, sy = sx, sz = sx) => {
      const o = add(parent, ball, m);
      o.position.copy(p);
      o.scale.set(sx, sy, sz);
      return o;
    };

    // torso, hips and legs
    blob(this.group, JACKET, at(0, -0.34, 0.14), 0.16, 0.22, 0.11).rotation.x = 0.14;
    blob(this.group, JACKET, at(0, -0.28, 0.15), 0.2, 0.1, 0.1);
    blob(this.group, PANTS, at(0, -0.56, 0.1), 0.15, 0.09, 0.12);
    for (const s of [-1, 1]) {
      const knee = at(s * 0.13, -0.55, -0.3);
      setLimb(add(this.group, THIGH, PANTS), at(s * 0.09, -0.57, 0.08), knee);
      blob(this.group, PANTS, knee, 0.062);
      const foot = at(s * 0.13, -0.77, -0.48);
      setLimb(add(this.group, SHIN, PANTS), knee, foot);
      blob(this.group, DARK, foot, 0.055, 0.04, 0.09);
    }

    // head with hair and glasses
    this.head.position.copy(at(0, -0.15, 0.12));
    this.group.add(this.head);
    add(this.head, limbGeo(0.045, 0.04), SKIN).scale.y = 0.08;
    blob(this.head, SKIN, new THREE.Vector3(0, 0.13, -0.01), 0.092, 0.112, 0.098);
    blob(this.head, HAIR, new THREE.Vector3(0, 0.165, 0.012), 0.102, 0.092, 0.106);
    for (const s of [-1, 1]) blob(this.head, DARK, new THREE.Vector3(s * 0.036, 0.14, -0.1), 0.025, 0.014, 0.008);
    blob(this.head, SKIN, new THREE.Vector3(0, 0.112, -0.106), 0.014, 0.02, 0.016);

    for (const side of [-1, 1] as const) {
      const shoulder = at(side * 0.19, -0.28, 0.13);
      blob(this.group, JACKET, shoulder, 0.062);
      this.arms.push({
        side,
        shoulder,
        upper: add(this.group, UPPER, JACKET),
        fore: add(this.group, FORE, JACKET),
        elbow: blob(this.group, JACKET, shoulder, 0.036),
        hand: blob(this.group, SKIN, shoulder, 0.035, 0.048, 0.035),
      });
    }
    this.update(0, 0);
  }

  /**
   * @param rot steering wheel angle in radians, positive = clockwise (turning right)
   * @param steer -1..1
   */
  update(rot: number, steer: number) {
    this.head.rotation.set(0, -steer * 0.22, -steer * 0.2);
    if (Math.abs(rot - this.lastRot) < 0.002) return;
    this.lastRot = rot;
    // arms cannot follow 450°: the hands travel with the wheel and ease off near the limit
    const turn = 0.95 * Math.tanh(rot / 1.6);
    for (const a of this.arms) {
      const angle = a.side * 1.4 + turn;
      const hand = this.centre
        .clone()
        .addScaledVector(this.right, Math.sin(angle) * this.radius)
        .addScaledVector(this.up, Math.cos(angle) * this.radius)
        .addScaledVector(this.axis, 0.025);
      // two-bone IK with the elbow pushed outwards and down
      const dir = hand.clone().sub(a.shoulder);
      const d = dir.length();
      dir.divideScalar(d);
      const l1 = Math.max(0.3, d * 0.52);
      const l2 = Math.max(0.27, d * 0.5);
      const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
      const pole = new THREE.Vector3(a.side * 0.55, -1, 0.1);
      pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      const elbow = a.shoulder.clone().addScaledVector(dir, along).addScaledVector(pole, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
      setLimb(a.upper, a.shoulder, elbow);
      setLimb(a.fore, elbow, hand);
      a.elbow.position.copy(elbow);
      a.hand.position.copy(hand);
      a.hand.quaternion.copy(a.fore.quaternion);
    }
  }
}
