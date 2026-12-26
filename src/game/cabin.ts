/** Garage extras built at run time: roll cage, sport steering wheel, cabin and underbody light. */
import * as THREE from "three";

const PADDING = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.9 });

function tube(parent: THREE.Object3D, mat: THREE.Material, pts: number[][], radius: number, closed = false) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])), closed, "catmullrom", 0.12);
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(8, pts.length * 12), radius, 10, closed), mat);
  parent.add(m);
  return m;
}

/**
 * Roll cage fitted around the driver's eye point. The group's origin is on the cabin floor, so
 * scaling it along Y makes the cage rise out of the floor.
 */
export function buildCage(eye: THREE.Vector3) {
  const g = new THREE.Group();
  g.name = "cage";
  // one material per car: every player picks an own accent colour
  const CAGE = new THREE.MeshStandardMaterial({ color: 0xd8dce2, roughness: 0.32, metalness: 0.6 });
  g.userData.paint = CAGE;
  const floor = 0.36;
  g.position.y = floor;
  const top = eye.y + 0.12 - floor;
  const belt = eye.y - 0.3 - floor;
  const front = eye.z - 0.44;
  const back = eye.z + 0.34;
  const w = 0.58;
  for (const s of [-1, 1]) {
    // A-pillar leg running back along the roof
    tube(g, CAGE, [[s * 0.68, 0, front - 0.34], [s * 0.65, belt, front - 0.3], [s * 0.5, top - 0.03, front + 0.08], [s * 0.48, top, back]], 0.022);
    // door bars
    tube(g, CAGE, [[s * 0.68, belt, front - 0.3], [s * 0.66, belt * 0.35, back]], 0.02);
    tube(g, CAGE, [[s * 0.68, belt * 0.35, front - 0.3], [s * 0.66, belt, back]], 0.02);
    // back stays
    tube(g, CAGE, [[s * 0.48, top, back], [s * 0.54, belt, back + 0.55]], 0.02);
  }
  // main hoop and the header bar
  tube(g, CAGE, [[-w - 0.08, 0, back], [-w - 0.06, belt, back], [-w + 0.1, top, back], [w - 0.1, top, back], [w + 0.06, belt, back], [w + 0.08, 0, back]], 0.026);
  tube(g, CAGE, [[-0.5, top - 0.02, front + 0.08], [0.5, top - 0.02, front + 0.08]], 0.014);
  tube(g, CAGE, [[-w, 0.02, back], [w - 0.1, top, back]], 0.018);
  tube(g, CAGE, [[w, 0.02, back], [-w + 0.1, top, back]], 0.018);
  tube(g, PADDING, [[-0.3, top, back], [0.3, top, back]], 0.036);
  return g;
}

/**
 * Flat bottomed sport wheel with a 12 o'clock mark, built in the space of the steering pivot.
 * `axis` is the column (towards the driver) and `up` the top of the wheel, both in that space.
 */
export function buildSportWheel(radius: number, axis: THREE.Vector3, up: THREE.Vector3, leather: THREE.Material, mark: THREE.Material) {
  const g = new THREE.Group();
  g.name = "sport_wheel";
  const u = up.clone().addScaledVector(axis, -up.dot(axis)).normalize();
  const right = new THREE.Vector3().crossVectors(u, axis).normalize();
  g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, u, axis));
  const r = radius * 0.95;
  const at = (a: number) => [Math.sin(a) * r, Math.max(-r * 0.76, Math.cos(a) * r), 0];
  tube(g, leather, Array.from({ length: 36 }, (_, i) => at((i / 36) * Math.PI * 2)), r * 0.1, true);
  tube(g, mark, [-0.11, -0.055, 0, 0.055, 0.11].map(at), r * 0.108);
  const metal = new THREE.MeshStandardMaterial({ color: 0x8d9299, metalness: 1, roughness: 0.3 });
  const bar = (angle: number, length: number, width: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(width, length, 0.012), metal);
    m.position.set(Math.sin(angle) * length * 0.5, Math.cos(angle) * length * 0.5, -0.008);
    m.rotation.z = -angle;
    g.add(m);
    for (let i = 0; i < 2; i++) {
      const hole = new THREE.Mesh(new THREE.CircleGeometry(width * 0.18, 12), PADDING);
      hole.position.set(0, length * (i * 0.18 + 0.05), 0.0065);
      m.add(hole);
    }
  };
  bar(Math.PI / 2, r * 0.95, r * 0.2);
  bar(-Math.PI / 2, r * 0.95, r * 0.2);
  bar(Math.PI, r * 0.74, r * 0.22);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.3, r * 0.34, 0.04, 32).rotateX(Math.PI / 2), PADDING);
  g.add(hub);
  const cap = new THREE.Mesh(new THREE.TorusGeometry(r * 0.11, 0.004, 8, 32), mark);
  cap.position.z = 0.022;
  g.add(cap);
  return g;
}

function softTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.shadowColor = "#fff";
  g.shadowBlur = 34;
  g.shadowOffsetX = 600;
  g.beginPath();
  g.roundRect(34 - 600, 44, 60, 168, 24);
  g.fill();
  g.fill();
  return new THREE.CanvasTexture(c);
}
let soft: THREE.Texture | null = null;

/** Neon pool under the car plus thin tubes along the sills and bumpers. */
export function buildUnderglow(frontZ: number, rearZ: number, sillX: number) {
  const group = new THREE.Group();
  group.name = "underglow";
  soft ??= softTexture();
  const pool = new THREE.MeshBasicMaterial({ map: soft, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0.9 });
  const core = new THREE.MeshBasicMaterial({ toneMapped: false });
  const length = rearZ - frontZ;
  const mid = (rearZ + frontZ) / 2;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(sillX * 3.3, length * 1.4), pool);
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(0, 0.025, mid);
  plane.renderOrder = 3;
  group.add(plane);
  for (const s of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, length * 0.45), core);
    side.position.set(s * (sillX - 0.08), 0.14, mid);
    group.add(side);
  }
  return { group, pool, core };
}
