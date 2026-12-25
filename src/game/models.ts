/**
 * Rigging of the detailed GLB cars from public/models. Every mesh is baked into car space
 * (forward = -Z, wheelbase 2.66 m, tyres on y = 0), sorted into wheels / steering wheel /
 * static body, tagged with a material role and merged per material.
 */
import * as THREE from "three";
import type { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type DetailedId = "priora" | "m5" | "cls63";

type Part = { wheel?: "spin" | "fixed"; tyre?: boolean; steering?: boolean; role?: string };

interface ModelDef {
  file: string;
  /** true when the source model looks towards +Z */
  flip: boolean;
  bytes: number;
  /** `label` = "<parent node> <mesh>", `mat` = material name */
  classify: (label: string, mat: string) => Part;
}

export const MODEL_DEFS: Record<DetailedId, ModelDef> = {
  cls63: {
    file: "cls63.glb",
    flip: false,
    bytes: 6481136,
    classify: (label, mat) => {
      if (/^Vol_tex/.test(label)) return { steering: true };
      if (mat === "TIRES") return { wheel: "spin", tyre: true };
      if (mat.startsWith("WHEELS_")) return { wheel: "spin", role: mat === "WHEELS_FACE" || mat === "WHEELS_METAL" ? "rim" : undefined };
      if (mat === "BRAKES") return { wheel: /caliper/i.test(label) ? "fixed" : "spin" };
      if (mat === "PAINT") return { role: "paint" };
      if (mat === "GLASS") return { role: "glass" };
      if (mat === "LIGHTS") return { role: "lights" };
      if (mat === "METAL_CHROME" || mat === "METAL_SATIN") return { role: "chrome" };
      return {};
    },
  },
  m5: {
    file: "2018_bmw_m5_f90.glb",
    flip: true,
    bytes: 2751520,
    classify: (label, mat) => {
      if (/STEERING_WHEEL/.test(label)) return { steering: true };
      if (/_mm_tyre$/.test(mat)) return { wheel: "spin", tyre: true };
      if (/_mm_wheel$/.test(mat)) return { wheel: "spin", role: "rim" };
      if (/_mm_rotor$/.test(mat)) return { wheel: "spin" };
      if (/BRAKE_CALIPER/.test(label)) return { wheel: "fixed" };
      if (/_mm_ext$/.test(mat)) return { role: "paintTex" };
      if (/LOD_A_GLASS_/.test(label)) return { role: "glass" };
      if (/HEADLIGHT_LENS/.test(label) && /_mm_lights$/.test(mat)) return { role: "headLens" };
      if (/TAILLIGHT_LENS/.test(label)) return { role: "tailLens" };
      return {};
    },
  },
  priora: {
    file: "priora.glb",
    flip: true,
    bytes: 6331532,
    classify: (label, mat) => {
      if (/priora_steer/.test(label)) return { steering: true };
      if (/^wheel_/.test(label)) return { wheel: "spin", tyre: mat === "priora_wheel2", role: mat === "priora_wheel5" ? "rim" : undefined };
      if (/brakedisc/.test(label)) return { wheel: "spin" };
      if (mat === "priora_skin") return { role: "paint" };
      if (/windshield|backlight|doorglass/.test(label) && mat.startsWith("vehicle_vehglass")) return { role: "glass" };
      if (/priora_headlight_[RL]/.test(label) && mat === "material") return { role: "headLens" };
      if (mat === "priora_optik_rear") return { role: "tailLens" };
      return {};
    },
  },
};

/** Copy of a mesh geometry with plain float attributes, transformed by `m`. */
function bake(source: THREE.BufferGeometry, m: THREE.Matrix4) {
  const g = new THREE.BufferGeometry();
  const count = source.attributes.position.count;
  const copy = (name: string, size: number) => {
    const a = source.attributes[name];
    const out = new Float32Array(count * size);
    if (a) for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) out[i * size + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, size));
  };
  copy("position", 3);
  copy("normal", 3);
  copy("uv", 2);
  const index = source.index ? Array.from(source.index.array) : Array.from({ length: count }, (_, i) => i);
  // mirrored node transforms would otherwise turn the triangles inside out
  if (m.determinant() < 0) for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
  g.setIndex(index);
  if (!source.attributes.normal) g.computeVertexNormals();
  g.applyMatrix4(m);
  return g;
}

/** Keep only the triangles whose centre passes the test. */
function filterTriangles(g: THREE.BufferGeometry, keep: (z: number) => boolean) {
  const p = g.attributes.position;
  const idx = g.index!;
  const out: number[] = [];
  for (let i = 0; i < idx.count; i += 3) {
    const [a, b, c] = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
    if (keep((p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3)) out.push(a, b, c);
  }
  const part = g.clone();
  part.setIndex(out);
  // compact so that bounding boxes only see the used vertices
  const flat = part.toNonIndexed();
  flat.setIndex(Array.from({ length: flat.attributes.position.count }, (_, i) => i));
  return flat;
}

/** Normal of the plane the points lie in (eigenvector of the smallest variance). */
function planeNormal(g: THREE.BufferGeometry) {
  const p = g.attributes.position;
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) c.add(v.fromBufferAttribute(p, i));
  c.divideScalar(p.count);
  const m = [0, 0, 0, 0, 0, 0]; // xx xy xz yy yz zz
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).sub(c);
    m[0] += v.x * v.x;
    m[1] += v.x * v.y;
    m[2] += v.x * v.z;
    m[3] += v.y * v.y;
    m[4] += v.y * v.z;
    m[5] += v.z * v.z;
  }
  // power iteration on (trace·I − C) converges to the smallest eigenvector of C
  const tr = m[0] + m[3] + m[5];
  const n = new THREE.Vector3(0, 0.35, 0.94).normalize();
  for (let i = 0; i < 200; i++) {
    n.set(
      (tr - m[0]) * n.x - m[1] * n.y - m[2] * n.z,
      -m[1] * n.x + (tr - m[3]) * n.y - m[4] * n.z,
      -m[2] * n.x - m[4] * n.y + (tr - m[5]) * n.z,
    ).normalize();
  }
  return n.z < 0 ? n.negate() : n;
}

interface Item {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  info: Part;
}

/** Merge items sharing a material and role into one mesh each. */
function addMerged(parent: THREE.Object3D, items: Item[]) {
  const groups = new Map<string, Item[]>();
  for (const it of items) {
    const key = it.mat.uuid + (it.info.role ?? "");
    const list = groups.get(key);
    if (list) list.push(it);
    else groups.set(key, [it]);
  }
  groups.forEach((list) => {
    const geo = list.length > 1 ? mergeGeometries(list.map((i) => i.geo)) : list[0].geo;
    if (!geo) return;
    const mesh = new THREE.Mesh(geo, list[0].mat);
    const role = list[0].info.role;
    if (role) mesh.userData.role = role;
    mesh.castShadow = role !== "glass" && !list[0].mat.transparent;
    parent.add(mesh);
  });
}

/**
 * The Priora file ships its instrument cluster without a texture (a flat grey plate) and with
 * near-black plastics, so nothing on the dashboard can be read. Restore the gauge atlas, give
 * the printed panels a little own light and separate the plastics by tone.
 */
function fixPrioraCabin(materials: THREE.MeshPhysicalMaterial[]) {
  const byName = new Map(materials.map((m) => [m.name, m]));
  const printed = (name: string, map: THREE.Texture | null, glow: number) => {
    const m = byName.get(name);
    if (!m || !map) return;
    map.anisotropy = 8;
    m.map = map;
    m.color.set(0xffffff);
    m.emissive.set(0xffffff);
    m.emissiveMap = map;
    m.emissiveIntensity = glow;
    m.roughness = 0.45;
    m.needsUpdate = true;
  };
  const gauges = byName.get("priora_prib2")?.map ?? null;
  printed("priora_prib_1", gauges, 1.1);
  for (const name of ["priora_prib2", "priora_salon1", "priora_salon2", "priora_misc"]) printed(name, byName.get(name)?.map ?? null, 0.3);
  // the console frame samples navy corners of its atlas and came out violet: neutralise the
  // dim blue texels, keep the bright radio display as it is
  const console_ = byName.get("priora_salon2");
  if (console_) {
    const neutral = (v: string) => `${v}.rgb = mix(vec3(dot(${v}.rgb, vec3(0.3, 0.6, 0.1))) * 0.8, ${v}.rgb, smoothstep(0.22, 0.45, ${v}.b));`;
    console_.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <map_fragment>", `#include <map_fragment>\n${neutral("diffuseColor")}`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\ntotalEmissiveRadiance = mix(vec3(dot(totalEmissiveRadiance, vec3(0.3, 0.6, 0.1))), totalEmissiveRadiance, smoothstep(0.05, 0.15, totalEmissiveRadiance.b));`);
    };
    console_.customProgramCacheKey = () => "priora-console";
  }
  const tone = (name: string, color: number, roughness: number) => {
    const m = byName.get(name);
    if (!m) return;
    m.color.set(color);
    m.roughness = roughness;
  };
  tone("priora_leather1_1.001", 0x2a2d32, 0.82); // dash top
  tone("priora_tor", 0x4a4f57, 0.55); // console frame
  tone("priora_tor.001", 0x26292e, 0.5); // wheel rim
  tone("priora_leather1_1", 0x1c1d20, 0.6);
  tone("priora_misc_1", 0x8d949e, 0.35);
  tone("priora_prib2_1", 0x07131a, 0.12);
  const needle = byName.get("priora_salon11");
  if (needle) {
    needle.color.set(0xff3b1f);
    needle.emissive.set(0xff2a0c);
    needle.emissiveIntensity = 1.4;
  }
}

export async function loadDetailed(id: DetailedId, loader: GLTFLoader, onProgress?: (p: number) => void) {
  const def = MODEL_DEFS[id];
  const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/${def.file}`, (e) => onProgress?.(Math.min(1, e.loaded / (e.total || def.bytes))));
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  if (id === "priora") fixPrioraCabin(meshes.map((m) => m.material as THREE.MeshPhysicalMaterial));
  const infos = meshes.map((m) => def.classify(`${m.parent?.name ?? ""} ${m.name}`, (m.material as THREE.Material).name));

  // ---------------- fit: heading, scale and origin from the four tyres ----------------
  const rot = new THREE.Matrix4().makeRotationY(def.flip ? Math.PI : 0);
  const tyres = meshes.filter((_, i) => infos[i].tyre).map((m) => new THREE.Box3().setFromObject(m).applyMatrix4(rot));
  if (tyres.length < 4) throw new Error("wheels not found in " + def.file);
  const centres = tyres.map((b) => b.getCenter(new THREE.Vector3()));
  const mid = centres.reduce((s, c) => s.add(c), new THREE.Vector3()).divideScalar(centres.length);
  const axle = (front: boolean) => {
    const list = centres.filter((c) => c.z < mid.z === front);
    return list.reduce((s, c) => s + c.z, 0) / list.length;
  };
  const scale = 2.66 / Math.abs(axle(false) - axle(true));
  const minY = Math.min(...tyres.map((b) => b.min.y));
  const fit = new THREE.Matrix4()
    .makeTranslation(-mid.x * scale, -minY * scale, -((axle(true) + axle(false)) / 2) * scale + 0.17)
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale))
    .multiply(rot);

  // ---------------- sort and bake ----------------
  const body: Item[] = [];
  const steering: Item[] = [];
  const spin: Item[][] = [[], [], [], []];
  const fixed: Item[][] = [[], [], [], []];
  const wheelBox = [0, 1, 2, 3].map(() => new THREE.Box3());
  meshes.forEach((mesh, i) => {
    const info = infos[i];
    const mat = mesh.material as THREE.MeshPhysicalMaterial;
    // transmission needs an extra render pass per frame: plain blending is enough here
    if (mat.transmission > 0) {
      mat.transmission = 0;
      mat.transparent = true;
      mat.opacity = Math.min(mat.opacity, 0.3);
      mat.depthWrite = false;
    }
    mat.vertexColors = false;
    const geo = bake(mesh.geometry, fit.clone().multiply(mesh.matrixWorld));
    const item: Item = { geo, mat, info };
    if (info.steering) steering.push(item);
    else if (info.wheel) {
      geo.computeBoundingBox();
      const c = geo.boundingBox!.getCenter(new THREE.Vector3());
      const q = (c.z < 0.17 ? 0 : 2) + (c.x < 0 ? 0 : 1); // fl fr rl rr
      (info.wheel === "spin" ? spin : fixed)[q].push(item);
      if (info.tyre) wheelBox[q].union(geo.boundingBox!);
    } else if (info.role === "lights") {
      // one mesh holds both ends of the car
      body.push({ geo: filterTriangles(geo, (z) => z < 0), mat, info: { role: "headLens" } });
      const red = mat.clone();
      red.color.set(0x8c0d0d);
      body.push({ geo: filterTriangles(geo, (z) => z >= 0), mat: red, info: { role: "tailLens" } });
    } else body.push(item);
  });

  // ---------------- assemble ----------------
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  chassis.name = "chassis";
  root.add(chassis);

  /** centre of one lamp on the right-hand side, on its outer face */
  const lampAt = (role: string, front: boolean, fallback: number[]) => {
    const b = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const it of body) {
      if (it.info.role !== role) continue;
      const p = it.geo.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getX(i) > 0.05) b.expandByPoint(v.fromBufferAttribute(p, i));
    }
    if (b.isEmpty()) return fallback;
    const c = b.getCenter(new THREE.Vector3());
    return [c.x, c.y, front ? b.min.z - 0.02 : b.max.z + 0.02];
  };
  const head = lampAt("headLens", true, [0.62, 0.66, -2.05]);
  const tail = lampAt("tailLens", false, [0.62, 0.86, 2.2]);

  ["fl", "fr", "rl", "rr"].forEach((name, q) => {
    const centre = wheelBox[q].getCenter(new THREE.Vector3());
    const pivot = new THREE.Group();
    pivot.name = "pivot_" + name;
    pivot.position.copy(centre);
    const rotor = new THREE.Group();
    rotor.name = "spin_" + name;
    for (const it of [...spin[q], ...fixed[q]]) it.geo.translate(-centre.x, -centre.y, -centre.z);
    addMerged(rotor, spin[q]);
    addMerged(pivot, fixed[q]);
    pivot.add(rotor);
    root.add(pivot);
  });

  let eye: [number, number, number] = [-0.36, 1.13, 0.22];
  if (steering.length) {
    const rim = steering.reduce((a, b) => (b.geo.attributes.position.count > a.geo.attributes.position.count ? b : a));
    const box = new THREE.Box3();
    for (const it of steering) {
      it.geo.computeBoundingBox();
      box.union(it.geo.boundingBox!);
    }
    const centre = box.getCenter(new THREE.Vector3());
    const axis = planeNormal(rim.geo);
    // local +Y of the group is the steering column, pointing at the driver
    const wheel = new THREE.Group();
    wheel.name = "steering_wheel";
    wheel.position.copy(centre);
    wheel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
    const inverse = wheel.quaternion.clone().invert();
    for (const it of steering) it.geo.translate(-centre.x, -centre.y, -centre.z).applyQuaternion(inverse);
    addMerged(wheel, steering);
    wheel.userData.radius = (box.max.x - box.min.x) / 2;
    chassis.add(wheel);
    eye = [centre.x, THREE.MathUtils.clamp(centre.y + 0.33, 1.04, 1.11), centre.z + 0.5];
  }
  addMerged(chassis, body);

  root.userData.detailed = true;
  root.userData.eye = eye;
  root.userData.lamps = { head, tail, reverse: [0.32, tail[1] - 0.22, tail[2]] };
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  return { root, length: size.z };
}
