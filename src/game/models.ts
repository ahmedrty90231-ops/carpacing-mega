/**
 * Rigging of the detailed GLB cars from public/models. Every mesh is baked into car space
 * (forward = -Z, wheelbase 2.66 m, tyres on y = 0), sorted into wheels / steering wheel /
 * static body, tagged with a material role and merged per material.
 */
import * as THREE from "three";
import type { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { components, planeNormal, splitTriangles } from "./geo";

export type DetailedId = "priora" | "m5" | "cls63" | "supra" | "porsche911";

type Part = { wheel?: "spin" | "fixed"; tyre?: boolean; steering?: boolean; role?: string; interior?: boolean; mirrorX?: boolean };

interface ModelDef {
  file: string;
  /** true when the source model looks towards +Z */
  flip: boolean;
  bytes: number;
  /** eye height above the steering wheel centre and its limits */
  eye: [rise: number, min: number, max: number];
  /** move the cabin to the right-hand side (JDM) */
  rhd?: boolean;
  /** the steering wheel is part of the interior mesh and has to be cut out */
  findWheel?: boolean;
  /** driver door outline [z, y] in metres of the 4.5 m long source model */
  door?: { k: number; outline: [number, number][]; hinge: [number, number] };
  /** `label` = "<parent node> <mesh>", `mat` = material name */
  classify: (label: string, mat: string) => Part;
}

const REPO_MODELS = "https://raw.githubusercontent.com/ahmedrty90231-ops/carpacing-mega/main/public/models";

export const MODEL_DEFS: Record<DetailedId, ModelDef> = {
  cls63: {
    file: "cls63.glb",
    flip: false,
    bytes: 6481136,
    eye: [0.24, 0.97, 1.04],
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
    file: "m5_f90.glb",
    flip: true,
    bytes: 2751520,
    eye: [0.24, 0.97, 1.04],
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
    eye: [0.29, 1.02, 1.09],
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
  supra: {
    file: "supra.glb",
    flip: true,
    bytes: 12623740,
    eye: [0.26, 0.98, 1.1],
    rhd: true,
    findWheel: true,
    classify: (label, mat) => {
      if (/TireBlur/.test(mat)) return { wheel: "spin", tyre: true };
      if (/Rim85A/.test(mat)) return { wheel: "spin", role: "rim" };
      if (/BrakeDisc/.test(mat)) return { wheel: "spin" };
      if (/Calliper/.test(mat)) return { wheel: "fixed" };
      if (/PaintTNR/.test(mat)) return { role: "paint" };
      if (/WindowInside/.test(mat)) return { role: "glass" };
      if (/LightA/.test(mat)) return { role: "lamps" };
      if (/InteriorA/.test(mat)) return { interior: true, mirrorX: true };
      // one seat / cabin trim piece and the symmetric cabin grilles
      if (/_0_98\b|Object_143/.test(label) || /Grille[689]A/.test(mat) || /_0_76\b|Object_108/.test(label)) return { mirrorX: true };
      return {};
    },
  },
  porsche911: {
    file: "porsche911.glb",
    flip: true,
    bytes: 11681652,
    eye: [0.26, 1.02, 1.14],
    findWheel: true,
    door: {
      k: 98.998,
      outline: [[-0.715, 0.262], [-0.722, 0.58], [-0.7, 0.755], [-0.6, 0.86], [-0.13, 1.17], [0.17, 1.19], [0.53, 1.155], [0.515, 0.98], [0.57, 0.87], [0.56, 0.68], [0.44, 0.45], [0.24, 0.29], [0, 0.262]],
      hinge: [-0.86, -0.69],
    },
    classify: (_label, mat) => {
      if (/Wheel1A/.test(mat)) return { wheel: "spin", tyre: true };
      if (/phong21SG1/.test(mat)) return { wheel: "spin", role: "rim" };
      if (/phong20SG1/.test(mat)) return { wheel: "spin" };
      if (/Calliper|Caliper/.test(mat)) return { wheel: "fixed" };
      if (/phong2SG1/.test(mat)) return { role: "paint" };
      if (/phong18SG1/.test(mat)) return { role: "glass" };
      if (/phong12SG1/.test(mat)) return { role: "tailLens" };
      if (/phong13SG1/.test(mat)) return { role: "lamps" };
      if (/phong9SG1|phong11SG1/.test(mat)) return { interior: true };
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

interface Item {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  info: Part;
}

/** Merge items sharing a material and role into one mesh each. */
function addMerged(parent: THREE.Object3D, items: Item[]) {
  const groups = new Map<string, Item[]>();
  for (const it of items) {
    const key = it.mat.uuid + (it.info.role ?? "") + (it.info.tyre ? "t" : "");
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
    if (list[0].info.tyre) mesh.userData.tyre = true;
    if (list[0].info.interior) mesh.userData.interior = true;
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

/** Run one optional post-processing step: a failure must never cost the whole model. */
function step(id: string, name: string, fn: () => void) {
  try {
    fn();
  } catch (e) {
    console.error(`[GLB ${id}] post-processing "${name}" failed: ${e instanceof Error ? e.message : String(e)}`, e);
  }
}

/** Cut the steering wheel out of the interior mesh: the largest round part in front of a seat. */
function extractWheel(body: Item[], steering: Item[]) {
  const parts = body.filter((it) => it.info.interior).map((it) => ({ it, list: components(it.geo) }));
  let best: THREE.Box3 | null = null;
  let most = 0;
  const size = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (const { list } of parts)
    for (const part of list) {
      part.box.getSize(size);
      part.box.getCenter(c);
      if (size.x < 0.25 || size.x > 0.48 || size.y < 0.15 || size.y > 0.46 || size.z > 0.32) continue;
      if (Math.abs(c.x) < 0.2 || Math.abs(c.x) > 0.6 || c.y < 0.6 || c.y > 1.15 || c.z > 0.5 || c.z < -0.75) continue;
      if (part.tris.length > most) {
        most = part.tris.length;
        best = part.box;
      }
    }
  if (!best) throw new Error("steering wheel not found in the interior mesh");
  const zone = best.clone().expandByScalar(0.012);
  for (const { it, list } of parts) {
    const tris = new Set<number>();
    for (const part of list) if (zone.containsBox(part.box)) part.tris.forEach((t) => tris.add(t));
    if (!tris.size) continue;
    const cut = splitTriangles(it.geo, (t) => tris.has(t));
    if (cut.yes) steering.push({ ...it, geo: cut.yes, info: { interior: true, mirrorX: it.info.mirrorX } });
    const i = body.indexOf(it);
    if (cut.no) body[i] = { ...it, geo: cut.no };
    else body.splice(i, 1);
  }
}

/** Reflect the cabin across the centre line: left-hand drive becomes right-hand drive. */
function mirrorAcross(items: Item[]) {
  const m = new THREE.Matrix4().makeScale(-1, 1, 1);
  for (const it of items) {
    if (!it.info.mirrorX) continue;
    const geo = it.geo.clone().applyMatrix4(m);
    const idx = Array.from(geo.index!.array);
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    geo.setIndex(idx);
    it.geo = geo;
  }
}

function inPolygon(x: number, y: number, poly: [number, number][]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** Move the driver door triangles into their own hinged group (closed by default). */
function cutDoor(body: Item[], def: NonNullable<ModelDef["door"]>, offset: THREE.Vector3, scale: number) {
  const unit = def.k / scale; // car space -> outline space
  const hinge = new THREE.Vector3((def.hinge[0] / def.k) * scale + offset.x, 0, (def.hinge[1] / def.k) * scale + offset.z);
  const door: Item[] = [];
  const rest: Item[] = [];
  for (const it of body) {
    const cut = splitTriangles(it.geo, (_, c) => (c.x - offset.x) * unit < -0.66 && inPolygon((c.z - offset.z) * unit, (c.y - offset.y) * unit, def.outline));
    if (cut.yes) door.push({ ...it, geo: cut.yes.translate(-hinge.x, 0, -hinge.z) });
    if (cut.no) rest.push({ ...it, geo: cut.no });
  }
  if (!door.length) throw new Error("no triangles inside the door outline");
  const group = new THREE.Group();
  group.name = "door_l";
  group.position.copy(hinge);
  addMerged(group, door);
  body.splice(0, body.length, ...rest);
  return group;
}

export async function loadDetailed(id: DetailedId, loader: GLTFLoader, onProgress?: (p: number) => void) {
  const def = MODEL_DEFS[id];
  const progress = (e: ProgressEvent) => onProgress?.(Math.min(1, e.loaded / (e.total || def.bytes)));
  // the files next to the page first; a host that serves only index.html gets them from the repository
  const local = `${import.meta.env.BASE_URL}models/${def.file}`;
  const gltf = await loader.loadAsync(local, progress).catch((e: unknown) => {
    console.warn(`[GLB ${id}] ${local} unavailable (${e instanceof Error ? e.message : String(e)}), trying the repository copy`);
    const remote = loader.loadAsync(`${REPO_MODELS}/${def.file}`, progress);
    // the M5 was uploaded under its long name first
    return id === "m5" ? remote.catch(() => loader.loadAsync(`${REPO_MODELS}/2018_bmw_m5_f90.glb`, progress)) : remote;
  });
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  if (id === "priora") step(id, "priora cabin", () => fixPrioraCabin(meshes.map((m) => m.material as THREE.MeshPhysicalMaterial)));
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
  const offset = new THREE.Vector3(-mid.x * scale, -minY * scale, -((axle(true) + axle(false)) / 2) * scale + 0.17);
  const fit = new THREE.Matrix4()
    .makeTranslation(offset.x, offset.y, offset.z)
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
    } else if (info.role === "lamps") {
      // front and rear lamps in one mesh, already coloured by the texture
      const front = filterTriangles(geo, (z) => z < 0);
      const rear = filterTriangles(geo, (z) => z >= 0);
      if (front.attributes.position.count) body.push({ geo: front, mat, info: { role: "headLens" } });
      if (rear.attributes.position.count) body.push({ geo: rear, mat: mat.clone(), info: { role: "tailLens" } });
    } else body.push(item);
  });

  if (def.findWheel)
    step(id, "steering wheel", () => {
      const b = [...body];
      const s = [...steering];
      extractWheel(b, s);
      body.splice(0, body.length, ...b);
      steering.splice(0, steering.length, ...s);
    });
  // moving the cabin to the right is cosmetic: if it throws, the factory left-hand cabin stays
  let rhd = false;
  if (def.rhd)
    step(id, "right-hand drive", () => {
      const b = body.map((it) => ({ ...it }));
      const s = steering.map((it) => ({ ...it }));
      mirrorAcross(b);
      mirrorAcross(s);
      body.splice(0, body.length, ...b);
      steering.splice(0, steering.length, ...s);
      rhd = true;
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
  const buildWheel = () => {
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
    eye = [centre.x, THREE.MathUtils.clamp(centre.y + def.eye[0], def.eye[1], def.eye[2]), centre.z + 0.5];
  };
  if (steering.length) step(id, "steering wheel rig", buildWheel);
  if (rhd && !steering.length) eye = [0.36, 1.06, 0.3];
  const door = def.door;
  if (door) step(id, "driver door", () => chassis.add(cutDoor(body, door, offset, scale)));
  addMerged(chassis, body);

  root.userData.detailed = true;
  root.userData.eye = eye;
  root.userData.lamps = { head, tail, reverse: [0.32, tail[1] - 0.22, tail[2]] };
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  return { root, length: size.z };
}
