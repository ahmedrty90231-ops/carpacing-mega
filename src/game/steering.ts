/**
 * Steering wheel rig shared by every car: validates the wheel found in the GLB, moves it into a
 * `steerPivot` group without changing its world transform, measures the rim so that the driver's
 * gloves stay on it, and builds a spare sport wheel when the model has no usable one.
 *
 * steerPivot local frame: +Y is the steering column, pointing at the driver.
 */
import * as THREE from "three";

export const PIVOT = "steerPivot";
const BINS = 36;
const TUBE = 0.017;
const COLUMN = (22 * Math.PI) / 180;
const Y = new THREE.Vector3(0, 1, 0);

export interface RimData {
  /** outer radius of the wheel */
  radius: number;
  /** centre line of the rim tube per 10° sector, clockwise from 12 o'clock */
  profile: number[];
  /** offset of the rim along the column per sector */
  depth: number[];
}

/** "Up" and "right" of a wheel whose column is `axis`, as seen by the driver (car space). */
function frame(axis: THREE.Vector3) {
  const up = Y.clone().addScaledVector(axis, -axis.y).normalize();
  return { up, right: up.clone().cross(axis).normalize() };
}

/** Sample the rim of everything under `pivot`; `coverage` counts sectors that contain rim. */
function measureRim(pivot: THREE.Object3D): (RimData & { coverage: number }) | null {
  pivot.updateWorldMatrix(true, true);
  const centre = pivot.getWorldPosition(new THREE.Vector3());
  const axis = Y.clone().applyQuaternion(pivot.getWorldQuaternion(new THREE.Quaternion()));
  const { up, right } = frame(axis);
  const points: { r: number; bin: number; d: number }[] = [];
  const v = new THREE.Vector3();
  pivot.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).sub(centre);
      const x = v.dot(right);
      const y = v.dot(up);
      const bin = ((Math.round((Math.atan2(x, y) / (Math.PI * 2)) * BINS) % BINS) + BINS) % BINS;
      points.push({ r: Math.hypot(x, y), bin, d: v.dot(axis) });
    }
  });
  if (points.length < 60) return null;
  const sorted = points.map((p) => p.r).sort((a, b) => a - b);
  const radius = sorted[Math.floor(sorted.length * 0.98)];
  const outer = new Array<number>(BINS).fill(0);
  for (const p of points) if (p.r > radius * 0.72 && p.r <= radius * 1.08) outer[p.bin] = Math.max(outer[p.bin], p.r);
  const sum = new Array<number>(BINS).fill(0);
  const count = new Array<number>(BINS).fill(0);
  for (const p of points)
    if (outer[p.bin] && p.r <= outer[p.bin] && p.r > outer[p.bin] - TUBE * 2) {
      sum[p.bin] += p.d;
      count[p.bin]++;
    }
  const coverage = count.filter(Boolean).length;
  if (!coverage) return null;
  // empty sectors borrow the nearest measured neighbour
  const nearest = (i: number) => {
    for (let k = 0; k < BINS; k++) for (const j of [(i + k) % BINS, (i - k + BINS) % BINS]) if (count[j]) return j;
    return i;
  };
  const profile = outer.map((_, i) => outer[nearest(i)] - TUBE);
  const depth = outer.map((_, i) => sum[nearest(i)] / count[nearest(i)]);
  return { radius, profile, depth, coverage };
}

/** Procedural pebbled leather: colour and bump come from one canvas. */
function leatherTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#b4b4b4";
  g.fillRect(0, 0, 128, 128);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2200; i++) {
    const v = Math.floor(120 + rnd() * 135);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.beginPath();
    g.arc(rnd() * 128, rnd() * 128, 0.5 + rnd() * 1.3, 0, 7);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(18, 2);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Three-spoke sport wheel in pivot space (column = +Y). */
function spareWheel(radius: number, up: THREE.Vector3) {
  const g = new THREE.Group();
  g.name = "spare_wheel";
  const u = up.clone().addScaledVector(Y, -up.y).normalize();
  const right = u.clone().cross(Y).normalize();
  g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, u, Y));
  const map = leatherTexture();
  const leather = new THREE.MeshStandardMaterial({ color: 0x34363c, map, bumpMap: map, bumpScale: 0.8, roughness: 0.55, side: THREE.DoubleSide });
  const metal = new THREE.MeshStandardMaterial({ color: 0xb9bec6, metalness: 0.9, roughness: 0.32, side: THREE.DoubleSide });
  const mark = new THREE.MeshStandardMaterial({ color: 0xffc400, roughness: 0.5, side: THREE.DoubleSide });
  const ring = radius - TUBE;
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  add(new THREE.TorusGeometry(ring, TUBE, 14, 72), leather);
  // 12 o'clock mark
  add(new THREE.TorusGeometry(ring, TUBE * 1.06, 14, 8, 0.2), mark).rotation.z = Math.PI / 2 - 0.1;
  for (const a of [Math.PI / 2, -Math.PI / 2, Math.PI]) {
    const spoke = add(new THREE.BoxGeometry(ring * 0.19, ring, 0.011), metal, (Math.sin(a) * ring) / 2, (Math.cos(a) * ring) / 2, -0.008);
    spoke.rotation.z = -a;
  }
  add(new THREE.CylinderGeometry(ring * 0.29, ring * 0.33, 0.042, 32).rotateX(Math.PI / 2), leather);
  add(new THREE.TorusGeometry(ring * 0.15, 0.0045, 8, 32), metal, 0, 0, 0.023);
  // column shroud disappearing into the dashboard
  add(new THREE.CylinderGeometry(0.026, 0.034, 0.16, 16).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x111215, roughness: 0.8 }), 0, 0, -0.09);
  return g;
}

/**
 * @param side -1 driver on the left, 1 on the right, 0 central seat
 * @returns true when the model's own wheel is used
 */
export function rigSteering(root: THREE.Object3D, side: -1 | 0 | 1, log = "") {
  root.updateMatrixWorld(true);
  const chassis = root.getObjectByName("chassis") ?? root;
  const found = root.getObjectByName("steering_wheel") ?? root.getObjectByName("InteriorSteeringCylinder");
  const pivot = new THREE.Group();
  pivot.name = PIVOT;
  chassis.add(pivot);
  let rim: ReturnType<typeof measureRim> = null;
  let reason = "node not found";

  if (found) {
    const box = new THREE.Box3().setFromObject(found);
    const centre = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    found.getWorldPosition(pivot.position);
    pivot.quaternion.copy(chassis.getWorldQuaternion(new THREE.Quaternion()).invert()).multiply(found.getWorldQuaternion(new THREE.Quaternion()));
    chassis.worldToLocal(pivot.position);
    pivot.updateWorldMatrix(true, false);
    const meshes: THREE.Object3D[] = [...found.children];
    if ((found as THREE.Mesh).isMesh) meshes.splice(0, meshes.length, found);
    // attach() keeps the world matrix: the wheel cannot jump to the origin
    meshes.forEach((m) => pivot.attach(m));
    if (found !== pivot) found.removeFromParent();

    const inZone = (side === 0 ? Math.abs(centre.x) < 0.6 : centre.x * side > 0.16 && centre.x * side < 0.62) && centre.y > 0.55 && centre.y < 1.2 && centre.z > -0.8 && centre.z < 0.35;
    rim = measureRim(pivot);
    if (!inZone) reason = `outside the cabin zone (${centre.toArray().map((n) => n.toFixed(2))})`;
    else if (size.x < 0.26 || size.x > 0.55) reason = `implausible width ${size.x.toFixed(2)}`;
    else if (!rim || rim.coverage < 27) reason = "no closed rim";
    else reason = "";
  }

  if (!reason) {
    pivot.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const own = (src: THREE.Material) => {
        // Interior atlases are flagged transparent in some files (Supra, 911): the rim then
        // samples empty alpha and disappears. The wheel gets an opaque double sided copy.
        const copy = src.transparent ? src.clone() : src;
        copy.transparent = false;
        copy.opacity = 1;
        copy.alphaTest = 0;
        copy.depthWrite = true;
        copy.side = THREE.DoubleSide;
        return copy;
      };
      m.material = Array.isArray(m.material) ? m.material.map(own) : own(m.material);
    });
  } else {
    console.info(`[steering ${log}] spare wheel: ${reason}`);
    pivot.clear();
    // cabins sit at different depths: keep the usual reach from this car's driver
    const eye = root.userData.eye as [number, number, number] | undefined;
    if (eye) pivot.position.set(side * Math.abs(eye[0]), eye[1] - 0.25, eye[2] - 0.5);
    else pivot.position.set(side * 0.36, 0.84, -0.14);
    const axis = new THREE.Vector3(0, Math.sin(COLUMN), Math.cos(COLUMN));
    pivot.quaternion.setFromUnitVectors(Y, axis);
    const up = frame(axis).up.applyQuaternion(pivot.quaternion.clone().invert());
    pivot.add(spareWheel(0.188, up));
    rim = measureRim(pivot);
  }

  const data: RimData = { radius: rim!.radius, profile: rim!.profile, depth: rim!.depth };
  pivot.userData.radius = data.radius;
  pivot.userData.rim = data;
  return !reason;
}
