/** Loading, rigging and styling of the drivable GLB cars plus procedural parked cars. */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import type { CarId, Settings } from "./settings";
import { TRACK } from "./physics";

const THREE_REPO = "https://raw.githubusercontent.com/mrdoob/three.js/dev/examples";
const KHRONOS = "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models";

export const CAR_LIST: { id: CarId; name: string; note: string }[] = [
  { id: "ferrari", name: "Ferrari 458 Italia", note: "three.js · 1.6 МБ" },
  { id: "concept", name: "GT Concept", note: "Khronos · 11 МБ" },
];

const draco = new DRACOLoader();
draco.setDecoderPath("https://www.gstatic.com/draco/versioned/decoders/1.5.7/");
export const gltfLoader = new GLTFLoader();
gltfLoader.setDRACOLoader(draco);

export const loadTruck = () => gltfLoader.loadAsync(`${KHRONOS}/CesiumMilkTruck/glTF-Binary/CesiumMilkTruck.glb`);

// ------------------------------------------------------------------ textures
function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.3, "rgba(255,255,255,0.7)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
export const GLOW = glowTexture();

function blobShadow() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.shadowColor = "rgba(0,0,0,0.75)";
  g.shadowBlur = 24;
  g.shadowOffsetX = 500;
  g.fillStyle = "#000";
  g.beginPath();
  g.roundRect(30 - 500, 36, 68, 184, 26);
  g.fill();
  return new THREE.CanvasTexture(c);
}
const BLOB = blobShadow();

// ------------------------------------------------------------------ templates
interface Template {
  root: THREE.Group;
  length: number;
}
const cache = new Map<CarId, Promise<Template>>();

const WHEEL_NAMES: Record<CarId, string[]> = {
  ferrari: ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"],
  concept: ["WheelFrontL", "WheelFrontR", "WheelRearL", "WheelRearR"],
};

function rig(scene: THREE.Object3D, id: CarId): Template {
  scene.updateMatrixWorld(true);
  const nodes = WHEEL_NAMES[id].map((n) => scene.getObjectByName(n));
  if (nodes.some((n) => !n)) throw new Error("wheel nodes not found in " + id);
  const centers = nodes.map((n) => new THREE.Box3().setFromObject(n!).getCenter(new THREE.Vector3()));
  const front = centers[0].clone().add(centers[1]).multiplyScalar(0.5);
  const rear = centers[2].clone().add(centers[3]).multiplyScalar(0.5);
  const dir = front.clone().sub(rear);
  dir.y = 0;

  // normalise: forward = -Z, wheelbase 2.66 m, wheels touching y = 0
  const wrap = new THREE.Group();
  wrap.add(scene);
  wrap.rotation.y = Math.PI - Math.atan2(dir.x, dir.z);
  const scale = 2.66 / dir.length();
  wrap.scale.setScalar(scale);
  wrap.updateMatrixWorld(true);
  const wc = nodes.map((n) => new THREE.Box3().setFromObject(n!));
  const mid = new THREE.Vector3();
  wc.forEach((b) => mid.add(b.getCenter(new THREE.Vector3())));
  mid.multiplyScalar(0.25);
  const minY = Math.min(...wc.map((b) => b.min.y));
  wrap.position.set(-mid.x, -minY, -mid.z + 0.17);
  wrap.updateMatrixWorld(true);

  // tag material roles
  wrap.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.Material;
    if (id === "ferrari") {
      if (m.name === "body") m.userData.role = "paint";
      else if (m.name.startsWith("rim_") || m.name === "trim") m.userData.role = m.name === "trim" ? "trim" : "rim";
      else if (m.name === "glass") m.userData.role = "glass";
      else if (m.name === "lights_red" || m.name === "brakes") m.userData.role = "tail";
    } else {
      if (mat.name.startsWith("Paint 1")) m.userData.role = "paint";
      else if (mat.name === "Rim1") m.userData.role = "rim";
      else if (mat.name === "Glass") m.userData.role = "glass";
      else if (mat.name === "Brakelight") m.userData.role = "tail";
    }
    m.castShadow = m.userData.role !== "glass";
    m.receiveShadow = false;
  });

  const root = new THREE.Group();
  const chassis = new THREE.Group();
  chassis.name = "chassis";
  root.add(chassis);

  const order = ["fl", "fr", "rl", "rr"];
  nodes.forEach((node, i) => {
    const b = new THREE.Box3().setFromObject(node!);
    const c = b.getCenter(new THREE.Vector3());
    const pivot = new THREE.Group();
    pivot.name = "pivot_" + order[i];
    pivot.position.copy(c);
    const spin = new THREE.Group();
    spin.name = "spin_" + order[i];
    pivot.add(spin);
    root.add(pivot);
    root.updateMatrixWorld(true);
    const calipers = node!.children.filter((ch) => /brake(pad)?$/i.test(ch.name));
    spin.attach(node!);
    calipers.forEach((cl) => pivot.attach(cl));
  });

  chassis.attach(wrap);
  root.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  return { root, length: size.z };
}

async function loadTemplate(id: CarId, onProgress?: (p: number) => void): Promise<Template> {
  const url =
    id === "ferrari" ? `${THREE_REPO}/models/gltf/ferrari.glb` : `${KHRONOS}/CarConcept/glTF-Binary/CarConcept.glb`;
  const total = id === "ferrari" ? 1681572 : 11778688;
  const gltf = await gltfLoader.loadAsync(url, (e) => onProgress?.(Math.min(1, e.loaded / (e.total || total))));
  const t = rig(gltf.scene, id);
  if (id === "ferrari") {
    // baked contact shadow from the official three.js example
    const ao = new THREE.TextureLoader().load(`${THREE_REPO}/models/gltf/ferrari_ao.png`);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.655 * 4, 1.3 * 4),
      new THREE.MeshBasicMaterial({ map: ao, blending: THREE.MultiplyBlending, toneMapped: false, transparent: true, premultipliedAlpha: true, depthWrite: false }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.012;
    mesh.renderOrder = 2;
    mesh.name = "ao";
    t.root.add(mesh);
  }
  return t;
}

export function getTemplate(id: CarId, onProgress?: (p: number) => void) {
  let p = cache.get(id);
  if (!p) {
    p = loadTemplate(id, onProgress);
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}

// ------------------------------------------------------------------ car instance
export interface Look {
  paint: string;
  rim: string;
  tint: number;
}

export interface Pose {
  steer: number; // -1..1
  delta: number; // road wheel angle, >0 right
  spinF: number;
  spinR: number;
  roll: number;
  pitch: number;
  heave: number;
  rideHeight: number;
  camber: number;
}

export interface LampState {
  head: boolean;
  brake: boolean;
  reverse: boolean;
  left: boolean;
  right: boolean;
}

function lamp(color: number, x: number, y: number, z: number, size: number) {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: GLOW, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
  );
  s.position.set(x, y, z);
  s.scale.setScalar(size);
  s.visible = false;
  return s;
}

export class CarVisual {
  root = new THREE.Group();
  model = new THREE.Group();
  private chassis: THREE.Object3D;
  private pivots: THREE.Object3D[] = [];
  private spins: THREE.Object3D[] = [];
  private steeringWheel: THREE.Object3D | null = null;
  private steeringBase = new THREE.Quaternion();
  private steeringSign = 1;
  /** Driver eye point in car space. */
  readonly eye = new THREE.Vector3(-0.35, 1.13, 0.22);
  private paintMat: THREE.MeshPhysicalMaterial;
  private rimMat: THREE.MeshStandardMaterial;
  private glassMat: THREE.MeshPhysicalMaterial;
  private tailMats: THREE.MeshStandardMaterial[] = [];
  private lamps: Record<string, THREE.Sprite[]> = { head: [], tail: [], brake: [], reverse: [], left: [], right: [] };
  readonly id: CarId | "fallback";
  private tintValue = 0.35;

  constructor(id: CarId | "fallback", source: THREE.Object3D, look: Look) {
    this.id = id;
    this.model = source.clone(true) as THREE.Group;
    this.root.add(this.model);
    this.chassis = this.model.getObjectByName("chassis")!;
    for (const k of ["fl", "fr", "rl", "rr"]) {
      this.pivots.push(this.model.getObjectByName("pivot_" + k)!);
      this.spins.push(this.model.getObjectByName("spin_" + k)!);
    }
    this.steeringWheel = this.model.getObjectByName("steering_wheel") ?? this.model.getObjectByName("InteriorSteeringCylinder") ?? null;
    if (this.steeringWheel) {
      this.steeringBase.copy(this.steeringWheel.quaternion);
      // turn clockwise for the driver whichever way the column axis points
      this.model.updateMatrixWorld(true);
      const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(this.steeringWheel.getWorldQuaternion(new THREE.Quaternion()));
      this.steeringSign = axis.z > 0 ? -1 : 1;
      // driver's eye sits above and behind the steering wheel (the concept has a central seat)
      const wheel = this.steeringWheel.getWorldPosition(new THREE.Vector3());
      this.eye.set(wheel.x, Math.max(1.03, Math.min(1.13, wheel.y + 0.34)), wheel.z + 0.57);
    }

    this.paintMat = new THREE.MeshPhysicalMaterial({ metalness: 0.65, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.03 });
    this.rimMat = new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0.28 });
    this.glassMat = new THREE.MeshPhysicalMaterial({ metalness: 0.2, roughness: 0.02, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const role = m.userData.role;
      if (role === "paint") m.material = this.paintMat;
      else if (role === "rim") m.material = this.rimMat;
      else if (role === "glass") m.material = this.glassMat;
      else if (role === "tail") {
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        m.material = mat;
        this.tailMats.push(mat);
      }
    });
    this.setLook(look);

    const lowY = id === "concept" ? 0.7 : 0.66;
    for (const sx of [-1, 1]) {
      this.lamps.head.push(lamp(0xfff2d6, sx * 0.72, lowY - 0.03, -2.12, 0.42));
      this.lamps.tail.push(lamp(0xaa0a08, sx * 0.62, 0.82, 2.3, 0.3));
      this.lamps.brake.push(lamp(0xff1a10, sx * 0.62, 0.82, 2.33, 0.62));
      this.lamps.reverse.push(lamp(0xffffff, sx * 0.3, 0.55, 2.32, 0.3));
      const arr = sx < 0 ? this.lamps.left : this.lamps.right;
      arr.push(lamp(0xff9d00, sx * 0.93, 0.68, -1.95, 0.5));
      arr.push(lamp(0xff9d00, sx * 0.88, 0.8, 2.2, 0.5));
    }
    Object.values(this.lamps)
      .flat()
      .forEach((s) => this.chassis.add(s));

    if (!this.model.getObjectByName("ao")) {
      const blob = new THREE.Mesh(
        new THREE.PlaneGeometry(2.9, 5.8),
        new THREE.MeshBasicMaterial({ map: BLOB, transparent: true, depthWrite: false, opacity: 0.65 }),
      );
      blob.rotation.x = -Math.PI / 2;
      blob.position.set(0, 0.015, 0.05);
      this.model.add(blob);
    }
  }

  /** Clearer glass when looking out from the driver seat. */
  setCockpit(inside: boolean) {
    this.glassMat.opacity = inside ? 0.05 + this.tintValue * 0.25 : 0.16 + this.tintValue * 0.75;
  }

  setLook(look: Look) {
    this.tintValue = look.tint;
    this.paintMat.color.set(look.paint);
    this.rimMat.color.set(look.rim);
    this.glassMat.color.set(0x9fb4bd).lerp(new THREE.Color(0x05070a), look.tint);
    this.glassMat.opacity = 0.16 + look.tint * 0.75;
  }

  setPose(p: Pose) {
    this.chassis.position.y = p.rideHeight + p.heave;
    this.chassis.rotation.set(p.pitch, 0, p.roll);
    // Ackermann: the inner wheel turns more than the outer one
    let left = 0;
    let right = 0;
    const d = Math.abs(p.delta);
    if (d > 0.001) {
      const radius = 2.66 / Math.tan(d);
      const inner = Math.atan(2.66 / (radius - TRACK / 2));
      const outer = Math.atan(2.66 / (radius + TRACK / 2));
      if (p.delta > 0) {
        right = -inner;
        left = -outer;
      } else {
        left = inner;
        right = outer;
      }
    }
    const cam = (p.camber * Math.PI) / 180;
    for (let i = 0; i < 4; i++) {
      const isLeft = i % 2 === 0;
      this.pivots[i].rotation.set(0, i === 0 ? left : i === 1 ? right : 0, isLeft ? -cam : cam);
      this.spins[i].rotation.x = -(i < 2 ? p.spinF : p.spinR);
    }
    if (this.steeringWheel) {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.steeringSign * p.steer * ((450 * Math.PI) / 180));
      this.steeringWheel.quaternion.copy(this.steeringBase).multiply(q);
    }
  }

  setLamps(s: LampState, night: boolean) {
    this.lamps.head.forEach((l) => (l.visible = s.head));
    this.lamps.tail.forEach((l) => (l.visible = s.head && night));
    this.lamps.brake.forEach((l) => (l.visible = s.brake));
    this.lamps.reverse.forEach((l) => (l.visible = s.reverse));
    this.lamps.left.forEach((l) => (l.visible = s.left));
    this.lamps.right.forEach((l) => (l.visible = s.right));
    for (const m of this.tailMats) {
      m.emissive.set(0xff0d05);
      m.emissiveIntensity = s.brake ? 2.2 : s.head ? 0.5 : 0;
    }
  }

  dispose() {
    this.root.removeFromParent();
    this.paintMat.dispose();
    this.rimMat.dispose();
    this.glassMat.dispose();
  }
}

export const lookOf = (s: Settings): Look => ({ paint: s.paint, rim: s.rim, tint: s.tint });

// ------------------------------------------------------------------ procedural cars
type BodyType = "sedan" | "suv" | "hatch";

const shapeFrom = (pts: [number, number][]) => {
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
};

// profile: x = forward (m), y = height
const PROFILES: Record<BodyType, { body: [number, number][]; glass: [number, number][]; roof: [number, number][] }> = {
  sedan: {
    body: [[-2.25, 0.38], [2.25, 0.38], [2.3, 0.68], [2.1, 0.82], [1.0, 0.98], [-1.45, 1.02], [-2.22, 0.95], [-2.3, 0.6]],
    glass: [[1.0, 0.96], [0.3, 1.38], [-0.85, 1.4], [-1.5, 0.98]],
    roof: [[0.38, 1.37], [0.2, 1.46], [-0.75, 1.47], [-0.95, 1.37]],
  },
  suv: {
    body: [[-2.2, 0.45], [2.2, 0.45], [2.28, 0.85], [2.05, 1.05], [1.05, 1.16], [-2.2, 1.18], [-2.28, 0.7]],
    glass: [[1.05, 1.14], [0.45, 1.72], [-1.95, 1.72], [-2.2, 1.14]],
    roof: [[0.55, 1.7], [0.35, 1.82], [-1.9, 1.82], [-2.0, 1.7]],
  },
  hatch: {
    body: [[-1.95, 0.4], [2.05, 0.4], [2.12, 0.72], [1.9, 0.9], [0.95, 1.02], [-1.95, 1.05], [-2.02, 0.65]],
    glass: [[0.95, 1.0], [0.2, 1.48], [-1.35, 1.48], [-1.95, 1.02]],
    roof: [[0.3, 1.47], [0.1, 1.56], [-1.25, 1.56], [-1.45, 1.47]],
  },
};

const geoCache = new Map<string, THREE.BufferGeometry>();
function extruded(key: string, pts: [number, number][], width: number, bevel: number) {
  let g = geoCache.get(key);
  if (!g) {
    g = new THREE.ExtrudeGeometry(shapeFrom(pts), { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 });
    g.translate(0, 0, -(width - bevel * 2) / 2);
    g.rotateY(Math.PI / 2); // +x (forward) -> -z
    geoCache.set(key, g);
  }
  return g;
}

const paintCache = new Map<string, THREE.MeshPhysicalMaterial>();
const tyreMat = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 });
const alloyMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 1, roughness: 0.3 });
const darkGlass = new THREE.MeshPhysicalMaterial({ color: 0x0b1218, metalness: 0.6, roughness: 0.04 });
const headMat = new THREE.MeshStandardMaterial({ color: 0xe8eef2, metalness: 0.5, roughness: 0.1 });
const tailMat = new THREE.MeshStandardMaterial({ color: 0x7d0c0c, roughness: 0.15, metalness: 0.3 });
const tyreGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 24).rotateZ(Math.PI / 2);
const alloyGeo = new THREE.CylinderGeometry(0.23, 0.23, 0.27, 12).rotateZ(Math.PI / 2);
const lampGeo = new THREE.BoxGeometry(0.42, 0.11, 0.06);

export function proceduralCar(color: string, type: BodyType = "sedan"): THREE.Group {
  let paint = paintCache.get(color);
  if (!paint) {
    paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.55, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05 });
    paintCache.set(color, paint);
  }
  const g = new THREE.Group();
  const chassis = new THREE.Group();
  chassis.name = "chassis";
  g.add(chassis);
  const p = PROFILES[type];
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    chassis.add(m);
    return m;
  };
  add(extruded(type + "b", p.body, 1.9, 0.12), paint).userData.role = "paint";
  add(extruded(type + "g", p.glass, 1.7, 0.08), darkGlass);
  add(extruded(type + "r", p.roof, 1.55, 0.06), paint).userData.role = "paint";
  const front = -(p.body[2][0] + 0.09);
  const rear = -(p.body[0][0] - 0.1);
  for (const sx of [-1, 1]) {
    add(lampGeo, headMat, sx * 0.6, 0.68, front);
    add(lampGeo, tailMat, sx * 0.6, 0.82, rear);
    add(new THREE.BoxGeometry(0.22, 0.13, 0.14), paint, sx * 1.03, p.body[4][1] + 0.08, -0.75);
  }
  const names = ["fl", "fr", "rl", "rr"];
  [
    [-0.84, -1.3],
    [0.84, -1.3],
    [-0.84, 1.35],
    [0.84, 1.35],
  ].forEach(([x, z], i) => {
    const pivot = new THREE.Group();
    pivot.name = "pivot_" + names[i];
    pivot.position.set(x, 0.36, z);
    const spin = new THREE.Group();
    spin.name = "spin_" + names[i];
    const tyre = new THREE.Mesh(tyreGeo, tyreMat);
    tyre.castShadow = true;
    const rim = new THREE.Mesh(alloyGeo, alloyMat);
    rim.userData.role = "rim";
    spin.add(tyre, rim);
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.06, 0.4), tyreMat);
    spin.add(spoke);
    pivot.add(spin);
    g.add(pivot);
  });
  return g;
}

export async function createCar(id: CarId, look: Look, onProgress?: (p: number) => void): Promise<CarVisual> {
  try {
    const t = await getTemplate(id, onProgress);
    return new CarVisual(id, t.root, look);
  } catch (e) {
    console.warn("Car model failed to load, using fallback", e);
    return new CarVisual("fallback", proceduralCar(look.paint), look);
  }
}
