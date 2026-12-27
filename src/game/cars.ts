/** Loading, rigging and styling of the drivable GLB cars plus procedural parked cars. */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { CAR_SPECS } from "./carSpecs";
import { CAR_IDS, type CarId, type RoofType, type Settings } from "./settings";
import { TRACK } from "./physics";
import { loadDetailed, type DetailedId } from "./models";
import { buildCage, buildSportWheel, buildUnderglow } from "./cabin";
import { applyFinish, injectFinish, type FinishUniform } from "./finish";
import { assignZones, buildKit, buildRim, disposeKit, exhaustPoints, findMirror, measure, zoneMaterial, ZONE, type Measure, type Mirror } from "./bodykit";
import { planeNormal } from "./geo";
import { cleanTune, type Tune } from "./tuning";
import { tuneOf } from "./settings";
import { Driver } from "./driver";
import { PIVOT, rigSteering, type RimData } from "./steering";
import { headlightTexture } from "./world";

const THREE_REPO = "https://raw.githubusercontent.com/mrdoob/three.js/dev/examples";
const KHRONOS = "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models";

export const CAR_LIST = CAR_IDS.map((id) => ({ id, name: CAR_SPECS[id].name, note: CAR_SPECS[id].note }));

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

type GlbId = "ferrari" | "concept";
const isDetailed = (id: CarId): id is DetailedId => id !== "ferrari" && id !== "concept";
const WHEEL_NAMES: Record<GlbId, string[]> = {
  ferrari: ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"],
  concept: ["WheelFrontL", "WheelFrontR", "WheelRearL", "WheelRearR"],
};

function rig(scene: THREE.Object3D, id: GlbId): Template {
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
      else if (m.name === "lights") m.userData.role = "headLens";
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
  // your own .glb or nothing: a look-alike on the podium would be worse than an error message
  if (isDetailed(id)) return loadDetailed(id, gltfLoader, onProgress).catch(() => loadDetailed(id, gltfLoader, onProgress));
  const url =
    id === "ferrari" ? `${THREE_REPO}/models/gltf/ferrari.glb` : `${KHRONOS}/CarConcept/glTF-Binary/CarConcept.glb`;
  const total = id === "ferrari" ? 1681572 : 11778688;
  const gltf = await gltfLoader.loadAsync(url, (e) => onProgress?.(Math.min(1, e.loaded / (e.total || total))));
  const t = rig(gltf.scene, id as GlbId);
  if (id === "ferrari") {
    addFerrariRoof(t.root);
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

/** One-time analysis of a freshly loaded model: cabin zones, stock mirror, body dimensions. */
function prepare(t: Template, id: CarId) {
  const root = t.root;
  const step = (name: string, fn: () => void) => {
    try {
      fn();
    } catch (e) {
      console.error(`[GLB ${id}] preparation "${name}" failed: ${e instanceof Error ? e.message : String(e)}`, e);
    }
  };
  if (!isDetailed(id)) step("steering pivot", () => repivotWheel(root));
  step("steering rig", () => rigSteering(root, id === "supra" ? 1 : id === "concept" ? 0 : -1, id));
  const eye = new THREE.Vector3(...((root.userData.eye as [number, number, number] | undefined) ?? [-0.36, 1, 0.24]));
  if (!root.userData.eye) {
    const wheel = root.getObjectByName(PIVOT);
    if (wheel) {
      root.updateMatrixWorld(true);
      const w = wheel.getWorldPosition(new THREE.Vector3());
      // low enough to keep the header and the mirror out of the way
      eye.set(w.x, THREE.MathUtils.clamp(w.y + 0.25, 0.94, 1.03), w.z + 0.55);
    }
    root.userData.eye = eye.toArray();
  }
  step("body measurements", () => (root.userData.measure = measure(root)));
  step("rear-view mirror", () => (root.userData.mirror = findMirror(root, eye)));
  step("interior zones", () => assignZones(root, eye));
  return t;
}

/** Give a sample model's steering wheel a pivot in the middle of the rim, Y along the column. */
function repivotWheel(root: THREE.Group) {
  const node = root.getObjectByName("steering_wheel") ?? root.getObjectByName("InteriorSteeringCylinder");
  if (!node) return;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(node);
  const points: THREE.Vector3[] = [];
  node.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld));
  });
  const axis = planeNormal(new THREE.BufferGeometry().setFromPoints(points));
  if (axis.z < 0.6) axis.set(0, 0.35, 0.94).normalize();
  const pivot = new THREE.Group();
  pivot.name = "steering_wheel";
  box.getCenter(pivot.position);
  pivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
  pivot.userData.radius = (box.max.x - box.min.x) / 2;
  node.name = "steering_mesh";
  const chassis = root.getObjectByName("chassis")!;
  chassis.add(pivot);
  chassis.updateMatrixWorld(true);
  pivot.attach(node);
}

export function getTemplate(id: CarId, onProgress?: (p: number) => void) {
  let p = cache.get(id);
  if (!p) {
    p = loadTemplate(id, onProgress).then((t) => prepare(t, id));
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}

// ------------------------------------------------------------------ Ferrari roof
/** Smooth surface through rows of points (all rows the same length). */
function surface(rows: number[][][]) {
  const n = rows[0].length;
  const idx: number[] = [];
  for (let r = 0; r < rows.length - 1; r++) {
    for (let i = 0; i < n - 1; i++) {
      const a = r * n + i;
      idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
  }
  const g = new THREE.BufferGeometry().setFromPoints(rows.flat().map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * The downloadable 458 is the open Spider. This repairs stray transparency and adds a hard top
 * whose edges follow the windscreen header, door sills and headrest fairings of that mesh.
 */
function addFerrariRoof(root: THREE.Group) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData.role === "glass") return;
    const mat = m.material as THREE.Material;
    mat.transparent = false;
    mat.opacity = 1;
    mat.depthWrite = true;
    mat.side = THREE.DoubleSide;
  });

  const top = new THREE.Group();
  top.name = "hardtop";
  const paint = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
  const black = new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.3, metalness: 0.4, side: THREE.DoubleSide });
  const add = (geo: THREE.BufferGeometry, role: "paint" | "glass" | "black") => {
    const m = new THREE.Mesh(geo, role === "black" ? black : paint);
    if (role !== "black") m.userData.role = role;
    m.castShadow = role !== "glass";
    top.add(m);
  };

  // roof panel: [z, centre height, half width, edge height]
  const sections = [
    [-0.175, 1.243, 0.585, 1.176],
    [-0.02, 1.268, 0.59, 1.2],
    [0.16, 1.279, 0.595, 1.213],
    [0.36, 1.272, 0.59, 1.213],
    [0.52, 1.256, 0.585, 1.205],
    [0.66, 1.228, 0.575, 1.188],
  ];
  const across = [-1, -0.94, -0.75, -0.4, 0, 0.4, 0.75, 0.94, 1];
  add(
    surface(
      sections.map(([z, c, w, e]) =>
        across.map((u) => {
          const a = Math.abs(u);
          const y = a === 1 ? e : e + (c - e) * Math.pow(1 - a * a, 0.45);
          // the front edge follows the curved windscreen header
          return [u * w, y, z + (z === sections[0][0] ? a * a * 0.03 : 0)];
        }),
      ),
    ),
    "paint",
  );
  // rear window between the buttresses
  add(
    surface(
      [
        [0.66, 1.228, 0.37],
        [0.82, 1.14, 0.36],
        [1.02, 1.01, 0.34],
      ].map(([z, y, w]) => [-1, -0.5, 0, 0.5, 1].map((u) => [u * w, y - u * u * 0.012, z])),
    ),
    "glass",
  );
  for (const s of [-1, 1]) {
    const pts = (list: number[][]) => list.map(([x, y, z]) => [x * s, y, z]);
    // flying buttress running down over the headrest fairing
    add(surface([pts([[0.365, 1.216, 0.66], [0.47, 1.212, 0.66], [0.575, 1.188, 0.66]]), pts([[0.36, 1.13, 0.84], [0.49, 1.15, 0.84], [0.66, 1.09, 0.84]]), pts([[0.34, 1.01, 1.03], [0.52, 1.075, 1.04], [0.7, 1.0, 1.06]])]), "paint");
    // quarter panel closing the side behind the window
    add(surface([pts([[0.575, 1.188, 0.66], [0.66, 1.09, 0.84], [0.7, 1.0, 1.06]]), pts([[0.77, 0.95, 0.52], [0.775, 0.95, 0.8], [0.7, 1.0, 1.06]])]), "paint");
    add(surface([pts([[0.585, 1.205, 0.52], [0.575, 1.188, 0.66]]), pts([[0.77, 0.95, 0.42], [0.77, 0.95, 0.52]])]), "black");
    // side window from the A-pillar back to the quarter panel
    add(
      surface([
        pts([[0.59, 1.172, -0.14], [0.59, 1.2, -0.02], [0.595, 1.213, 0.16], [0.59, 1.213, 0.36], [0.585, 1.205, 0.52]]),
        pts([[0.775, 0.945, -0.5], [0.79, 0.93, -0.22], [0.8, 0.92, 0.04], [0.795, 0.93, 0.26], [0.77, 0.95, 0.42]]),
      ]),
      "glass",
    );
    const frame = new THREE.CatmullRomCurve3(pts([[0.778, 0.95, -0.5], [0.69, 1.09, -0.29], [0.592, 1.176, -0.14], [0.597, 1.214, 0.16], [0.587, 1.207, 0.52]]).map((p) => new THREE.Vector3(...p)), false, "catmullrom", 0.2);
    add(new THREE.TubeGeometry(frame, 32, 0.016, 6), "black");
  }
  root.getObjectByName("chassis")!.add(top);
}

// ------------------------------------------------------------------ car instance
export interface Look {
  paint: string;
  roof: RoofType;
  tune: Tune;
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
  /** frame time, drives the driver's hand animation */
  dt: number;
}

export interface LampState {
  head: boolean;
  brake: boolean;
  reverse: boolean;
  left: boolean;
  right: boolean;
}

/** Factory silver for models whose wheels have no material of their own. */
const ALCANTARA = "#131315";
const STOCK_RIM = "#c7cbd1";
/** colour, metalness, roughness of each rim finish */
const RIM_LOOK: [string, number, number][] = [[STOCK_RIM, 1, 0.28], ["#f2f4f7", 1, 0.04], ["#1b1c1f", 0.35, 0.8], ["#9a6b35", 1, 0.3], ["#d9a93b", 1, 0.2]];

/**
 * Atlas paint (M5): only the light, unsaturated lacquer of the texture takes the body colour.
 * The black carbon roof, tail lights, badges and vents keep their own pixels.
 */
function atlasPaint(source: THREE.MeshStandardMaterial, finish: FinishUniform) {
  const colour = { value: new THREE.Color() };
  const m = new THREE.MeshPhysicalMaterial({ map: source.map, metalness: 0.5, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.04, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPaint = colour;
    shader.fragmentShader =
      "uniform vec3 uPaint;\n" +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        {
          float mx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
          float mn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
          float sat = (mx - mn) / max(mx, 0.0001);
          float mask = smoothstep(0.16, 0.34, mx) * (1.0 - smoothstep(0.12, 0.3, sat));
          diffuseColor.rgb = mix(diffuseColor.rgb, uPaint * clamp(mx / 0.68, 0.0, 1.1), mask);
        }`,
      );
    injectFinish(shader, finish);
  };
  m.customProgramCacheKey = () => "atlas-paint";
  return { material: m, colour };
}

function lamp(color: number, x: number, y: number, z: number, size: number, opacity = 0.9) {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: GLOW, color, opacity, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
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
  private finish: FinishUniform = { value: new THREE.Vector3(0, 1, 0) };
  private atlasMats: THREE.MeshPhysicalMaterial[] = [];
  private frontGlass!: THREE.MeshPhysicalMaterial;
  private glassSplit = { value: -1000 };
  private glassFront = { value: new THREE.Vector4() };
  private cage: THREE.Group | null = null;
  private cageRise = 1;
  private sport: THREE.Group | null = null;
  private leather = new THREE.MeshStandardMaterial({ roughness: 0.55 });
  private markMat = new THREE.MeshStandardMaterial({ roughness: 0.5 });
  private glow: ReturnType<typeof buildUnderglow> | null = null;
  private glowColor = "";
  private glowMode = 0;
  private clock = 0;
  private headPower = 1;
  private camberR = 1;
  private rimMat: THREE.MeshStandardMaterial;
  private glassMat: THREE.MeshPhysicalMaterial;
  private chromeMat: THREE.MeshStandardMaterial;
  private hardTop: THREE.Object3D[] = [];
  private tailMats: THREE.MeshStandardMaterial[] = [];
  private lamps: Record<string, THREE.Sprite[]> = { head: [], tail: [], brake: [], reverse: [], left: [], right: [] };
  readonly id: CarId | "fallback";
  private tintValue = 0.35;
  private tintRear = false;
  private headMats: THREE.MeshStandardMaterial[] = [];
  private atlas: { value: THREE.Color }[] = [];
  private rims: { mesh: THREE.Mesh; stock: THREE.Material }[] = [];
  private owned: THREE.Material[] = [];
  private driver: Driver | null = null;
  private beam: THREE.Mesh;
  private zones = { value: Array.from({ length: 6 }, () => new THREE.Vector4()) };
  private headliner = { value: new THREE.Vector4() };
  private measured: Measure | null;
  private kit: THREE.Group | null = null;
  private kitKey = "";
  private extras: THREE.Object3D[] = [];
  private extraMats: THREE.Material[] = [];
  private calipers: { mesh: THREE.Mesh; stock: THREE.Material }[] = [];
  private tyreSize: { r: number; face: number }[] = [];
  private pivotHome: number[] = [];
  private offset = 0;
  private headTint = "";
  private flames: THREE.Sprite[] = [];
  private flameTime = 0;
  private door: THREE.Object3D | null = null;
  private doorOpen = false;
  private doorAngle = 0;
  private stitch: THREE.MeshStandardMaterial | null = null;
  private ambient: THREE.Group | null = null;
  private ambientMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  private mirror: THREE.Group | null = null;
  private mirrorFace = new THREE.MeshBasicMaterial({ color: 0x223040 });
  /** half width between the rear tyres */
  readonly rearTrack: number;

  constructor(id: CarId | "fallback", source: THREE.Object3D, look: Look) {
    this.id = id;
    this.model = source.clone(true) as THREE.Group;
    this.root.add(this.model);
    this.chassis = this.model.getObjectByName("chassis")!;
    for (const k of ["fl", "fr", "rl", "rr"]) {
      this.pivots.push(this.model.getObjectByName("pivot_" + k)!);
      this.spins.push(this.model.getObjectByName("spin_" + k)!);
    }
    this.steeringWheel = this.model.getObjectByName(PIVOT) ?? null;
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
    const eye = source.userData.eye as [number, number, number] | undefined;
    if (eye) this.eye.set(...eye);

    // double sided: pillars, roof and open shells stay solid when seen from inside
    this.paintMat = new THREE.MeshPhysicalMaterial({ metalness: 0.65, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.03, side: THREE.DoubleSide });
    this.chromeMat = new THREE.MeshStandardMaterial({ metalness: 1 });
    // the inner side of the roof shell is the headliner
    this.paintMat.onBeforeCompile = (shader) => {
      shader.uniforms.uLiner = this.headliner;
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying float vCarY;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvCarY = position.y;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform vec4 uLiner;\nvarying float vCarY;")
        .replace("#include <map_fragment>", "#include <map_fragment>\nif (!gl_FrontFacing && uLiner.a > 0.5 && vCarY > 1.0) diffuseColor.rgb = uLiner.rgb;");
      injectFinish(shader, this.finish);
    };
    this.rimMat = new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0.28 });
    this.glassMat = new THREE.MeshPhysicalMaterial({ metalness: 0.2, roughness: 0.02, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    // "rear half" tint: fragments ahead of the split keep the light front glass
    this.frontGlass = this.glassMat.clone();
    this.glassMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSplit = this.glassSplit;
      shader.uniforms.uFront = this.glassFront;
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying float vCarZ;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvCarZ = position.z;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uSplit;\nuniform vec4 uFront;\nvarying float vCarZ;")
        .replace("#include <map_fragment>", "#include <map_fragment>\nif (vCarZ < uSplit) diffuseColor = uFront;");
    };
    this.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const role = m.userData.role;
      /** per car copy of a lamp material, so that cars switch their lights independently */
      const own = () => {
        const copy = (m.material as THREE.MeshStandardMaterial).clone();
        copy.side = THREE.DoubleSide;
        copy.userData.opacity = copy.opacity;
        m.material = copy;
        this.owned.push(copy);
        return copy;
      };
      if (role === "paint") m.material = this.paintMat;
      else if (role === "paintTex") {
        const paint = atlasPaint(m.material as THREE.MeshStandardMaterial, this.finish);
        m.material = paint.material;
        this.atlas.push(paint.colour);
        this.atlasMats.push(paint.material);
        this.owned.push(paint.material);
      } else if (role === "rim") {
        if (source.userData.detailed) this.rims.push({ mesh: m, stock: m.material as THREE.Material });
        else m.material = this.rimMat;
      }
      else if (role === "glass") m.material = m.parent?.name === "door_l" ? this.frontGlass : this.glassMat;
      else if (role === "chrome") m.material = this.chromeMat;
      else if (role === "tail" || role === "tailLens") this.tailMats.push(own());
      else if (role === "headLens") this.headMats.push(own());
    });
    this.model.traverse((o) => {
      if (o.name === "hardtop") this.hardTop.push(o);
    });
    this.measured = (source.userData.measure as Measure | undefined) ?? null;
    this.setupExtras(source);

    const pos = source.userData.lamps as { head: number[]; tail: number[]; reverse: number[] } | undefined;
    const lowY = id === "concept" ? 0.7 : 0.66;
    const head = pos?.head ?? [0.72, lowY - 0.03, -2.12];
    const tail = pos?.tail ?? [0.62, 0.82, 2.3];
    const rev = pos?.reverse ?? [0.3, 0.55, 2.32];
    for (const sx of [-1, 1]) {
      this.lamps.head.push(lamp(0xfff0cf, sx * head[0], head[1], head[2], 0.5, 0.55));
      this.lamps.tail.push(lamp(0xaa0a08, sx * tail[0], tail[1], tail[2], 0.3));
      this.lamps.brake.push(lamp(0xff1a10, sx * tail[0], tail[1], tail[2] + 0.03, 0.62));
      this.lamps.reverse.push(lamp(0xffffff, sx * rev[0], rev[1], rev[2], 0.3));
      const arr = sx < 0 ? this.lamps.left : this.lamps.right;
      arr.push(lamp(0xff9d00, sx * (head[0] + 0.2), head[1], head[2] + 0.2, 0.5));
      arr.push(lamp(0xff9d00, sx * (tail[0] + 0.22), tail[1], tail[2] - 0.1, 0.5));
    }
    Object.values(this.lamps)
      .flat()
      .forEach((s) => this.chassis.add(s));

    // soft pool of light on the road in front of the bumper
    this.beam = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 8),
      new THREE.MeshBasicMaterial({ map: headlightTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -6 }),
    );
    this.beam.rotation.x = -Math.PI / 2;
    this.beam.position.set(0, 0.04, head[2] - 3.6);
    this.beam.visible = false;
    this.root.add(this.beam);

    this.setLook(look);
    this.seatDriver();
    this.rearTrack = Math.abs(this.pivots[2].position.x) || 0.8;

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

  private seatDriver() {
    const wheel = this.steeringWheel;
    this.model.updateMatrixWorld(true);
    // the fallback body has no steering wheel: seat the driver at an estimated one
    const centre = wheel ? wheel.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(this.eye.x, this.eye.y - 0.3, this.eye.z - 0.45);
    const axis = wheel ? new THREE.Vector3(0, 1, 0).applyQuaternion(wheel.getWorldQuaternion(new THREE.Quaternion())) : new THREE.Vector3(0, 0.35, 0.94);
    if (axis.z < 0) axis.negate();
    if (axis.z < 0.5) axis.set(0, 0.35, 0.94);
    const rim = (wheel?.userData.rim as RimData | undefined) ?? null;
    this.driver = new Driver(centre, axis.normalize(), rim, this.eye, wheel, this.steeringSign);
    this.chassis.add(this.driver.group);
  }

  /** Everything the garage can change that needs its own objects or materials. */
  private setupExtras(source: THREE.Object3D) {
    this.model.updateMatrixWorld(true);
    // interior materials with paintable zones
    const made = new Map<THREE.Material, THREE.Material>();
    this.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry.attributes.zone) return;
      const src = m.material as THREE.MeshStandardMaterial;
      if (!src.isMeshStandardMaterial) return;
      let mat = made.get(src);
      if (!mat) {
        mat = zoneMaterial(src, this.zones);
        made.set(src, mat);
        this.extraMats.push(mat);
      }
      m.material = mat;
    });
    this.door = this.model.getObjectByName("door_l") ?? null;
    this.pivotHome = this.pivots.map((p) => p.position.x);
    this.pivots.forEach((pivot, i) => {
      const box = new THREE.Box3().setFromObject(this.spins[i]);
      const r = (box.max.y - box.min.y) / 2;
      const face = Math.max(Math.abs(box.max.x - pivot.position.x), Math.abs(box.min.x - pivot.position.x));
      this.tyreSize.push({ r: THREE.MathUtils.clamp(r || 0.33, 0.25, 0.42), face: face || 0.12 });
      pivot.children.forEach((c) => {
        if (c === this.spins[i]) return;
        c.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) this.calipers.push({ mesh: m, stock: m.material as THREE.Material });
        });
      });
    });
    // steering wheel stitching
    const wheel = this.steeringWheel;
    if (wheel?.userData.radius) {
      this.stitch = new THREE.MeshStandardMaterial({ roughness: 0.6 });
      this.extraMats.push(this.stitch);
      const r = wheel.userData.radius as number;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.9, 0.0045, 6, 72), this.stitch);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.022 * -this.steeringSign + ((wheel.userData.rim as RimData | undefined)?.depth[9] ?? 0);
      ring.visible = false;
      ring.name = "stitch";
      wheel.add(ring);
    }
    // ambient light: door and dashboard lines, footwell glow
    const e = this.eye;
    this.ambient = new THREE.Group();
    const line = (x: number, y: number, z: number, sx: number, sz: number) => {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.009, sz), this.ambientMat);
      strip.position.set(x, y, z);
      this.ambient!.add(strip);
    };
    for (const side of [-1, 1]) {
      line(side * 0.69, e.y - 0.3, e.z - 0.22, 0.006, 0.66);
      line(side * 0.36, e.y - 0.46, e.z - 0.56, 0.3, 0.006);
    }
    line(0, e.y - 0.34, e.z - 0.64, 1.16, 0.006);
    const haze = new THREE.SpriteMaterial({ map: GLOW, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.3 });
    haze.color = this.ambientMat.color;
    this.extraMats.push(haze);
    for (const [x, y, z] of [[-0.4, -0.55, -0.5], [0.4, -0.55, -0.5], [-0.66, -0.35, -0.15], [0.66, -0.35, -0.15]]) {
      const sprite = new THREE.Sprite(haze);
      sprite.position.set(x, e.y + y, e.z + z);
      sprite.scale.setScalar(0.42);
      this.ambient.add(sprite);
    }
    this.chassis.add(this.ambient);
    this.cage = buildCage(e);
    this.cage.visible = false;
    this.chassis.add(this.cage);
    if (wheel?.userData.radius) {
      // where "towards the driver" and "up" are in the space of the steering pivot
      const inverse = wheel.getWorldQuaternion(new THREE.Quaternion()).invert();
      const axis = new THREE.Vector3(0, -this.steeringSign, 0);
      const rim = wheel.userData.rim as RimData;
      // same centre line as the stock rim, so the gloves stay on either wheel
      this.sport = buildSportWheel(rim.profile[9] / 0.95, axis, new THREE.Vector3(0, 1, 0).applyQuaternion(inverse), this.leather, this.markMat);
      this.sport.visible = false;
      this.sport.position.y = rim.depth[9];
      wheel.add(this.sport);
    }
    const k = this.measured;
    this.glow = buildUnderglow(k?.frontZ ?? -2.2, k?.rearZ ?? 2.35, k?.sillX ?? 0.9);
    this.glow.group.visible = false;
    this.root.add(this.glow.group);
    this.extraMats.push(this.cage.userData.paint, this.leather, this.markMat, this.glow.pool, this.glow.core);
    // live rear-view mirror in place of the stock one
    const spot = source.userData.mirror as Mirror | undefined;
    if (spot) {
      const group = new THREE.Group();
      group.position.set(spot.x, spot.y, spot.z + 0.006);
      group.lookAt(e.x * 0.5, e.y, e.z); // turned a little towards the driver
      const shell = new THREE.Mesh(new THREE.BoxGeometry(spot.w + 0.018, spot.h + 0.018, 0.024), new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.5 }));
      shell.position.z = -0.013;
      const geo = new THREE.PlaneGeometry(spot.w, spot.h);
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
      const glass = new THREE.Mesh(geo, this.mirrorFace);
      glass.layers.set(2); // never seen by the mirror cameras themselves
      group.add(shell, glass);
      this.chassis.add(group);
      this.mirror = group;
      this.extraMats.push(shell.material as THREE.Material, this.mirrorFace);
    }
    const flame = new THREE.SpriteMaterial({ map: GLOW, color: 0xff7a1a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.extraMats.push(flame);
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Sprite(flame);
      s.visible = false;
      this.chassis.add(s);
      this.flames.push(s);
    }
  }

  /** Show the live picture in the mirror; false when this car has no mirror of its own. */
  setMirror(texture: THREE.Texture | null) {
    if (!this.mirror) return false;
    if (this.mirrorFace.map !== texture) {
      this.mirrorFace.map = texture;
      this.mirrorFace.color.set(texture ? 0xffffff : 0x223040);
      this.mirrorFace.needsUpdate = true;
    }
    return true;
  }

  get hasDoor() {
    return !!this.door;
  }

  setDoor(open: boolean) {
    this.doorOpen = open;
  }

  /** Short flash out of the tail pipes. */
  backfire() {
    this.flameTime = 0.16;
  }

  private applyTune(t: Tune) {
    const zone = (i: number, hex: string) => {
      const c = new THREE.Color(hex || "#000000");
      this.zones.value[i].set(c.r, c.g, c.b, hex === ALCANTARA ? 2 : hex ? 1 : 0);
    };
    zone(ZONE.seats, t.seats);
    zone(ZONE.doors, t.doors);
    zone(ZONE.console, t.console);
    zone(ZONE.headliner, t.headliner);
    zone(ZONE.rim, t.wheelRim);
    this.headliner.value.copy(this.zones.value[ZONE.headliner]);
    const ring = this.steeringWheel?.getObjectByName("stitch");
    if (ring) ring.visible = !!t.stitch;
    if (t.stitch) this.stitch?.color.set(t.stitch);
    if (this.sport) {
      for (const child of this.steeringWheel!.children) if (child !== this.sport && child.name !== "stitch") child.visible = !t.sportWheel;
      this.sport.visible = t.sportWheel;
      this.leather.color.set(t.wheelRim || "#18191c");
      this.markMat.color.set(t.stitch || "#ffcc00");
      if (ring && t.sportWheel) ring.visible = false;
    }
    if (this.cage) {
      if (t.cage && !this.cage.visible) this.cageRise = 0.02;
      this.cage.visible = t.cage;
    }
    this.cage?.userData.paint.color.set(t.stitch || "#d8dce2");
    this.glowColor = t.glow;
    this.glowMode = t.glowMode;
    if (this.glow) {
      this.glow.group.visible = !!t.glow;
      if (t.glow) for (const m of [this.glow.pool, this.glow.core]) m.color.set(t.glow);
    }
    this.headPower = t.headPower;
    this.camberR = t.camberR;
    if (this.ambient) this.ambient.visible = !!t.ambient;
    if (t.ambient) this.ambientMat.color.set(t.ambient);
    this.offset = t.offset;
    this.headTint = t.headTint;

    // wheels
    this.extras.forEach((o) => disposeKit(o));
    this.extras = [];
    this.calipers.forEach((c) => (c.mesh.material = c.stock));
    let caliperMat: THREE.MeshStandardMaterial | null = null;
    if (t.caliper) {
      caliperMat = new THREE.MeshStandardMaterial({ color: t.caliper, roughness: 0.35, metalness: 0.3 });
      this.extraMats.push(caliperMat);
      this.calipers.forEach((c) => (c.mesh.material = caliperMat!));
    }
    this.pivots.forEach((pivot, i) => {
      const side = i % 2 === 0 ? -1 : 1;
      const { r, face } = this.tyreSize[i];
      // wheel size: inches around the factory 19"
      const inch = t.rimSize ? t.rimSize - 19 : 0;
      const scale = 1 + inch * 0.04;
      this.spins[i].traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || m.userData.tyre !== undefined || !this.model.userData.detailed) return;
        m.visible = !t.rimStyle;
        m.scale.set(1, scale, scale);
      });
      if (t.rimStyle) {
        const rim = buildRim(t.rimStyle, r * (0.72 + inch * 0.035), this.rimMat, side);
        rim.position.x = side * (face - 0.012);
        this.spins[i].add(rim);
        this.extras.push(rim);
      }
      if (caliperMat && (t.rimStyle || !this.calipers.length)) {
        const arc = new THREE.Mesh(new THREE.TorusGeometry(r * 0.52, 0.024, 8, 16, 1.2), caliperMat);
        arc.rotation.set(0, Math.PI / 2, -0.6);
        arc.position.x = side * (face + 0.026);
        pivot.add(arc);
        this.extras.push(arc);
      }
    });

    // body kit is rebuilt only when one of its own settings changed
    const key = JSON.stringify([t.spoiler, t.splitter, t.skirts, t.diffuser, t.vents, t.kitPaint, t.trim, t.tips, t.plate, t.region]);
    if (key !== this.kitKey && this.measured) {
      this.kitKey = key;
      if (this.kit) disposeKit(this.kit);
      this.kit = buildKit(this.measured, t, this.paintMat);
      this.chassis.add(this.kit);
      const tips = exhaustPoints(this.measured, t.tips);
      this.flames.forEach((f, i) => f.position.copy(tips[i % tips.length]).add(new THREE.Vector3(0, 0, 0.16)));
    }
  }

  /** Clearer glass when looking out from the driver seat; the driver's head is hidden there. */
  setCockpit(inside: boolean) {
    this.driver?.setCockpit(inside);
    const [base, per] = inside ? [0.05, 0.25] : [0.16, 0.75];
    this.glassMat.opacity = base + this.tintValue * per;
    this.updateFrontGlass(base, per);
  }

  private updateFrontGlass(base: number, per: number) {
    const clear = new THREE.Color(0x9fb4bd);
    if (this.tintRear) {
      this.glassFront.value.set(clear.r, clear.g, clear.b, base);
      this.frontGlass.color.copy(clear);
      this.frontGlass.opacity = base;
    } else {
      this.frontGlass.color.copy(this.glassMat.color);
      this.frontGlass.opacity = base + this.tintValue * per;
    }
  }

  setLook(look: Look) {
    const t = look.tune;
    this.tintValue = t.tint;
    this.paintMat.color.set(look.paint);
    this.atlas.forEach((c) => c.value.set(look.paint));
    applyFinish(this.paintMat, this.finish, t.finish);
    this.atlasMats.forEach((m) => applyFinish(m, this.finish, t.finish));
    const [colour, metalness, roughness] = RIM_LOOK[t.rimFinish] ?? RIM_LOOK[0];
    this.rimMat.color.set(t.rim || colour);
    this.rimMat.metalness = metalness;
    this.rimMat.roughness = roughness;
    this.rims.forEach((r) => (r.mesh.material = t.rim || t.rimFinish ? this.rimMat : r.stock));
    this.glassMat.color.set(0x9fb4bd).lerp(new THREE.Color(0x05070a), t.tint);
    this.glassMat.opacity = 0.16 + t.tint * 0.75;
    this.tintRear = t.tintRear;
    this.glassSplit.value = t.tintRear ? this.eye.z + 0.22 : -1000;
    this.updateFrontGlass(0.16, 0.75);
    this.chromeMat.color.set(t.trim === "black" ? 0x0c0d10 : 0xdfe4ea);
    this.chromeMat.roughness = t.trim === "black" ? 0.28 : 0.12;
    this.hardTop.forEach((o) => (o.visible = look.roof !== "cabrio"));
    this.applyTune(t);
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
    for (let i = 0; i < 4; i++) {
      const isLeft = i % 2 === 0;
      const cam = ((i < 2 ? p.camber : this.camberR) * Math.PI) / 180;
      this.pivots[i].position.x = this.pivotHome[i] + (isLeft ? -this.offset : this.offset);
      this.pivots[i].rotation.set(0, i === 0 ? left : i === 1 ? right : 0, isLeft ? -cam : cam);
      this.spins[i].rotation.x = -(i < 2 ? p.spinF : p.spinR);
    }
    if (this.steeringWheel) {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.steeringSign * p.steer * ((450 * Math.PI) / 180));
      this.steeringWheel.quaternion.copy(this.steeringBase).multiply(q);
    }
    this.doorAngle += ((this.doorOpen ? -1.1 : 0) - this.doorAngle) * Math.min(1, p.dt * 7);
    if (this.door) this.door.rotation.y = this.doorAngle;
    this.clock += p.dt;
    if (this.cage && this.cageRise < 1) this.cageRise = Math.min(1, this.cageRise + p.dt * 1.1);
    this.cage?.scale.set(1, this.cageRise, 1);
    if (this.glow && this.glowColor) {
      this.glow.pool.opacity = this.glowMode === 1 ? 0.2 + 0.75 * (0.5 + 0.5 * Math.sin(this.clock * 3.2)) : 0.9;
      if (this.glowMode === 2) {
        this.glow.pool.color.setHSL((this.clock * 0.18) % 1, 1, 0.55);
        this.glow.core.color.copy(this.glow.pool.color);
      }
    }
    this.flameTime = Math.max(0, this.flameTime - p.dt);
    const tips = this.flames.length;
    for (let i = 0; i < tips; i++) {
      const f = this.flames[i];
      f.visible = this.flameTime > 0 && Math.random() < 0.8;
      f.scale.setScalar(0.18 + Math.random() * 0.24);
    }
    this.driver?.update(p.steer * ((450 * Math.PI) / 180), p.steer, p.dt);
  }

  setLamps(s: LampState, night: boolean) {
    this.lamps.head.forEach((l) => {
      l.visible = s.head;
      l.material.color.set(this.headTint || 0xfff0cf);
      l.material.opacity = Math.min(1, 0.55 * this.headPower);
      l.scale.setScalar(0.3 + 0.2 * this.headPower);
    });
    this.lamps.tail.forEach((l) => (l.visible = s.head && night));
    this.lamps.brake.forEach((l) => (l.visible = s.brake));
    this.lamps.reverse.forEach((l) => (l.visible = s.reverse));
    this.lamps.left.forEach((l) => (l.visible = s.left));
    this.lamps.right.forEach((l) => (l.visible = s.right));
    this.beam.visible = s.head;
    const beam = this.beam.material as THREE.MeshBasicMaterial;
    beam.opacity = Math.min(1, (night ? 0.55 : 0.18) * this.headPower);
    beam.color.set(this.headTint || 0xffffff);
    for (const m of this.tailMats) {
      m.emissive.set(0xff0d05);
      m.emissiveIntensity = s.brake ? 1.5 : s.head ? 0.6 : 0.04;
      // clear lens covers have to become denser to show the glow
      if (m.transparent) m.opacity = s.brake || s.head ? Math.max(0.7, m.userData.opacity) : m.userData.opacity;
    }
    for (const m of this.headMats) {
      m.emissive.set(0xfff1d0);
      m.emissiveMap = m.map;
      m.emissiveIntensity = s.head ? 0.85 * this.headPower : 0.03;
      if (this.headTint) {
        m.emissive.set(this.headTint);
        m.emissiveIntensity = (s.head ? 1.2 : 0.3) * this.headPower;
      }
    }
  }

  dispose() {
    this.root.removeFromParent();
    this.paintMat.dispose();
    this.frontGlass.dispose();
    this.extras.forEach((o) => disposeKit(o));
    this.rimMat.dispose();
    this.glassMat.dispose();
    this.chromeMat.dispose();
    this.owned.forEach((m) => m.dispose());
    this.extraMats.forEach((m) => m.dispose());
    if (this.kit) disposeKit(this.kit);
    this.beam.geometry.dispose();
    (this.beam.material as THREE.Material).dispose();
  }
}

export const lookOf = (s: Settings): Look => ({ paint: s.paint, roof: s.roof, tune: tuneOf(s) });
export const remoteLook = (p: { paint: string; roof?: RoofType; tune?: unknown }): Look => ({ paint: p.paint, roof: p.roof ?? "coupe", tune: cleanTune(p.tune) });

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
  const t = await getTemplate(id, onProgress);
  return new CarVisual(id, t.root, look);
}
