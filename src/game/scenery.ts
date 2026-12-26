/** Instanced trees with layered crowns and high-rise buildings with procedural facades. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { InstanceField } from "./instancing";

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// ------------------------------------------------------------------ trees
function leafTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const rnd = seeded(91);
  for (let i = 0; i < 170; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 54;
    const l = 62 + rnd() * 38;
    g.fillStyle = `rgb(${l * 1.45}, ${l * 2.1}, ${l * 0.95})`;
    g.beginPath();
    g.ellipse(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 5 + rnd() * 6, 2.5 + rnd() * 3, rnd() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Leaf cards filling stacked ellipsoid tiers [y, radius, height, cards]. Normals point outwards for soft light. */
function crownGeometry(tiers: [number, number, number, number][], card: number, seed: number) {
  const rnd = seeded(seed);
  const parts: THREE.BufferGeometry[] = [];
  const centre = new THREE.Vector3(0, tiers.reduce((s, t) => s + t[0], 0) / tiers.length, 0);
  for (const [y, radius, height, count] of tiers) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd();
      const r = radius * (0.35 + 0.65 * Math.sqrt(rnd()));
      const p = new THREE.Vector3(Math.cos(a) * r, y + (rnd() - 0.5) * height, Math.sin(a) * r);
      const g = new THREE.PlaneGeometry(card * (0.8 + rnd() * 0.5), card * (0.8 + rnd() * 0.5));
      g.rotateX((rnd() - 0.5) * 2.2);
      g.rotateY(rnd() * Math.PI * 2);
      g.translate(p.x, p.y, p.z);
      const n = p.clone().sub(centre).normalize();
      n.y += 0.5;
      n.normalize();
      const normal = g.attributes.normal as THREE.BufferAttribute;
      for (let k = 0; k < normal.count; k++) normal.setXYZ(k, n.x, n.y, n.z);
      parts.push(g);
    }
  }
  return mergeGeometries(parts)!;
}

function trunkGeometry(height: number, branches: [number, number, number, number][]) {
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.09, 0.26, height, 8).translate(0, height / 2, 0)];
  for (const [y, yaw, tilt, len] of branches) {
    const g = new THREE.CylinderGeometry(0.03, 0.09, len, 5).translate(0, len / 2, 0);
    g.rotateZ(tilt);
    g.rotateY(yaw);
    g.translate(0, y, 0);
    parts.push(g);
  }
  return mergeGeometries(parts)!;
}

/** Two layered tree species as instancing prototypes: `trunkN` + `crownN`. */
export function treeProtos(field: InstanceField) {
  const bark = new THREE.MeshStandardMaterial({ color: 0x5a4433, roughness: 1 });
  const foliage = new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.95 });
  // keep the outward normals on back faces too
  foliage.onBeforeCompile = (shader) => {
    // a crown the camera has flown into turns see-through (screen-door, no sorting needed)
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vInside;")
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\n#ifdef USE_INSTANCING\nvec3 crown = (modelMatrix * instanceMatrix * vec4(0.0, 3.4, 0.0, 1.0)).xyz;\nvInside = 1.0 - smoothstep(2.6, 3.4, length((cameraPosition - crown) * vec3(1.0, 0.75, 1.0)));\n#else\nvInside = 0.0;\n#endif",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vInside;")
      .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nif (vInside > 0.01 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < vInside * 0.78) discard;")
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n\tnormal = normalize( vNormal );");
  };
  // broad-leaf: three overlapping tiers
  field.proto("trunk0", trunkGeometry(3.4, [[1.9, 0.3, 0.8, 1.6], [2.3, 2.4, -0.75, 1.5], [2.6, 4.3, 0.65, 1.4], [3.0, 1.4, -0.5, 1.1]]), bark, { cast: true });
  field.proto("crown0", crownGeometry([[3.0, 1.85, 0.8, 34], [3.95, 1.55, 0.8, 28], [4.85, 0.95, 0.7, 16]], 1.25, 5), foliage, { cast: true });
  // conifer: five narrowing tiers
  field.proto("trunk1", trunkGeometry(4.6, [[1.5, 0, 1.25, 1.2], [1.6, 2.1, 1.25, 1.2], [1.55, 4.2, 1.25, 1.2]]), bark, { cast: true });
  field.proto("crown1", crownGeometry([[1.9, 1.55, 0.3, 22], [2.7, 1.28, 0.3, 19], [3.5, 1.0, 0.3, 16], [4.3, 0.72, 0.3, 12], [5.05, 0.34, 0.4, 8]], 0.95, 17), foliage, { cast: true });
}

const TREE_COLORS = [
  [0xbfd89a, 0xd5e6a8, 0xa9c98a],
  [0x6f9a78, 0x80a67e, 0x5f8a6c],
];

export function plantTrees(field: InstanceField, spots: [number, number][]) {
  const rnd = seeded(31);
  spots.forEach(([x, z], i) => {
    const k = i % 4 === 3 ? 1 : 0;
    const s = 0.82 + rnd() * 0.42;
    const px = x + (rnd() - 0.5) * 1.2;
    const pz = z + (rnd() - 0.5) * 1.2;
    const ry = rnd() * Math.PI * 2;
    const sy = s * (0.92 + rnd() * 0.22);
    field.add("trunk" + k, px, 0, pz, ry, s, sy, s);
    field.add("crown" + k, px, 0, pz, ry, s, sy, s, TREE_COLORS[k][Math.floor(rnd() * 3)]);
  });
}

// ------------------------------------------------------------------ buildings
const TILE = 12; // metres covered by one facade texture: 4 windows x 4 floors

function facadeTextures(wall: string, trim: string, balcony: boolean, seed: number) {
  const make = () => {
    const c = document.createElement("canvas");
    c.width = c.height = 512;
    return [c, c.getContext("2d")!] as const;
  };
  const [c, g] = make();
  const [e, l] = make();
  const rnd = seeded(seed);
  g.fillStyle = wall;
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(${rnd() > 0.5 ? "255,255,255" : "0,0,0"},0.05)`;
    g.fillRect(rnd() * 512, rnd() * 512, 3 + rnd() * 6, 2 + rnd() * 3);
  }
  l.fillStyle = "#000";
  l.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 4; row++) {
    const y = row * 128;
    // cornice with its shadow
    g.fillStyle = trim;
    g.fillRect(0, y, 512, 10);
    g.fillStyle = "rgba(0,0,0,0.25)";
    g.fillRect(0, y + 10, 512, 5);
    for (let col = 0; col < 4; col++) {
      const x = col * 128;
      const door = balcony && (col + row) % 2 === 0;
      const wx = x + 30;
      const wy = y + 30;
      const ww = 68;
      const wh = door ? 88 : 68;
      g.fillStyle = trim;
      g.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);
      const sky = g.createLinearGradient(0, wy, 0, wy + wh);
      sky.addColorStop(0, "#8fa9bd");
      sky.addColorStop(1, "#2c3b49");
      g.fillStyle = sky;
      g.fillRect(wx, wy, ww, wh);
      if (rnd() > 0.6) {
        g.fillStyle = "rgba(235,228,212,0.55)";
        g.fillRect(wx, wy, ww * (0.25 + rnd() * 0.3), wh);
      }
      g.fillStyle = trim;
      g.fillRect(wx + ww / 2 - 2, wy, 4, wh);
      g.fillRect(wx, wy + 20, ww, 3);
      if (rnd() > 0.52) {
        const warm = ["#ffd08a", "#ffe2b0", "#f4b56a", "#cfe0ff"][Math.floor(rnd() * 4)];
        const glow = l.createRadialGradient(wx + ww / 2, wy + 18, 6, wx + ww / 2, wy + wh / 2, ww);
        glow.addColorStop(0, warm);
        glow.addColorStop(1, "#5a3a18");
        l.fillStyle = glow;
        l.fillRect(wx, wy, ww, wh);
        l.fillStyle = "#000";
        l.fillRect(wx + ww / 2 - 2, wy, 4, wh);
        l.fillRect(wx, wy + 20, ww, 3);
      }
      if (door) {
        g.fillStyle = "rgba(0,0,0,0.35)";
        g.fillRect(x + 14, y + 114, 100, 9);
        g.fillStyle = "#d7d4cd";
        g.fillRect(x + 14, y + 108, 100, 7);
        g.fillStyle = "#3b4046";
        g.fillRect(x + 14, y + 82, 100, 5);
        for (let k = 0; k <= 10; k++) g.fillRect(x + 14 + k * 9.7, y + 82, 3, 27);
        l.fillStyle = "#000";
        l.fillRect(x + 14, y + 82, 100, 5);
        for (let k = 0; k <= 10; k++) l.fillRect(x + 14 + k * 9.7, y + 82, 3, 33);
      } else {
        g.fillStyle = trim;
        g.fillRect(wx - 10, wy + wh + 6, ww + 20, 6);
      }
    }
  }
  return [c, e].map((canvas) => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  });
}

/** Box whose side UVs are in facade tiles; roof and floor sample a plain patch of wall. */
export function facadeBox(w: number, h: number, d: number) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const widths = [d, d, w, w, w, w];
  for (let face = 0; face < 6; face++) {
    for (let k = 0; k < 4; k++) {
      const i = face * 4 + k;
      if (face === 2 || face === 3) uv.setXY(i, 0.02, 0.1);
      else uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(widths[face] / TILE)), (uv.getY(i) * h) / TILE);
    }
  }
  return g;
}

/** Facade materials of the four building styles; their emissive maps light the windows at night. */
export function facadeMaterials() {
  const styles = [
    facadeTextures("#c9b8a0", "#eee7da", true, 3),
    facadeTextures("#a9b0b8", "#dfe3e6", true, 8),
    facadeTextures("#a86f55", "#e8dccb", false, 13),
    facadeTextures("#d8d2c4", "#8d877b", true, 21),
  ];
  return styles.map(([map, emissiveMap]) => new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.85 }));
}
