/** Instanced trees with layered crowns and high-rise buildings with procedural facades. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { StaticBatch } from "./batch";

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

export function plantTrees(group: THREE.Group, spots: [number, number][]) {
  const bark = new THREE.MeshStandardMaterial({ color: 0x5a4433, roughness: 1 });
  const foliage = new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.95 });
  // keep the outward normals on back faces too
  foliage.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n\tnormal = normalize( vNormal );");
  };
  const species = [
    {
      // broad-leaf: three overlapping tiers
      trunk: trunkGeometry(3.4, [[1.9, 0.3, 0.8, 1.6], [2.3, 2.4, -0.75, 1.5], [2.6, 4.3, 0.65, 1.4], [3.0, 1.4, -0.5, 1.1]]),
      crown: crownGeometry([[3.0, 1.85, 0.8, 46], [3.95, 1.55, 0.8, 38], [4.85, 0.95, 0.7, 22]], 1.15, 5),
      colors: [0xbfd89a, 0xd5e6a8, 0xa9c98a],
    },
    {
      // conifer: five narrowing tiers
      trunk: trunkGeometry(4.6, [[1.5, 0, 1.25, 1.2], [1.6, 2.1, 1.25, 1.2], [1.55, 4.2, 1.25, 1.2]]),
      crown: crownGeometry([[1.9, 1.55, 0.3, 30], [2.7, 1.28, 0.3, 26], [3.5, 1.0, 0.3, 22], [4.3, 0.72, 0.3, 16], [5.05, 0.34, 0.4, 10]], 0.85, 17),
      colors: [0x6f9a78, 0x80a67e, 0x5f8a6c],
    },
  ];
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  species.forEach((sp, k) => {
    const list = spots.filter((_, i) => (i % 4 === 3 ? 1 : 0) === k);
    const trunks = new THREE.InstancedMesh(sp.trunk, bark, list.length);
    const crowns = new THREE.InstancedMesh(sp.crown, foliage, list.length);
    const rnd = seeded(31 + k);
    list.forEach(([x, z], i) => {
      const s = 0.82 + rnd() * 0.42;
      dummy.position.set(x + (rnd() - 0.5) * 1.2, 0, z + (rnd() - 0.5) * 1.2);
      dummy.rotation.set(0, rnd() * Math.PI * 2, 0);
      dummy.scale.set(s, s * (0.92 + rnd() * 0.22), s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      crowns.setMatrixAt(i, dummy.matrix);
      crowns.setColorAt(i, color.set(sp.colors[Math.floor(rnd() * sp.colors.length)]));
    });
    trunks.castShadow = crowns.castShadow = true;
    group.add(trunks, crowns);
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
function facadeBox(w: number, h: number, d: number) {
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

export function buildCity(b: StaticBatch) {
  const styles = [
    facadeTextures("#c9b8a0", "#eee7da", true, 3),
    facadeTextures("#a9b0b8", "#dfe3e6", true, 8),
    facadeTextures("#a86f55", "#e8dccb", false, 13),
    facadeTextures("#d8d2c4", "#8d877b", true, 21),
  ];
  const materials = styles.map(
    ([map, emissiveMap]) => new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.85 }),
  );
  const stone = new THREE.MeshStandardMaterial({ color: 0xbdb6a8, roughness: 0.9 });
  const roof = new THREE.MeshStandardMaterial({ color: 0x55575b, roughness: 0.9 });
  const M = (x: number, y: number, z: number, ry: number) => new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);

  const building = (x: number, z: number, ry: number, w: number, floors: number, style: number, detail: boolean) => {
    const h = floors * 3;
    const d = 14;
    const at = (lx: number, y: number, lz: number) => M(x + Math.cos(ry) * lx + Math.sin(ry) * lz, y, z - Math.sin(ry) * lx + Math.cos(ry) * lz, ry);
    b.add(facadeBox(w, h, d), materials[style], at(0, h / 2, 0));
    // ground-floor plinth, top cornice and roof plant
    b.add(new THREE.BoxGeometry(w + 0.5, 0.9, d + 0.5), stone, at(0, 0.45, 0));
    b.add(new THREE.BoxGeometry(w + 1.1, 0.5, d + 1.1), stone, at(0, h + 0.2, 0));
    b.add(new THREE.BoxGeometry(w * 0.3, 1.8, d * 0.4), roof, at(w * 0.15, h + 1.3, 0));
    if (!detail) return;
    for (let y = 12; y < h; y += 12) b.add(new THREE.BoxGeometry(w + 0.6, 0.22, d + 0.6), stone, at(0, y, 0));
    // real balcony slabs and rails on the side that faces the game area (+z)
    const tiles = Math.max(1, Math.round(w / TILE));
    const bay = w / (tiles * 4);
    for (let floor = 1; floor < floors; floor++) {
      for (let col = 0; col < tiles * 4; col++) {
        const row = 3 - (floor % 4); // texture rows run top to bottom
        if (style === 2 || (col + row) % 2) continue;
        const lx = -w / 2 + (col + 0.5) * bay;
        b.add(new THREE.BoxGeometry(bay * 0.82, 0.14, 0.9), stone, at(lx, floor * 3 + 0.3, d / 2 + 0.45));
        b.add(new THREE.BoxGeometry(bay * 0.82, 0.75, 0.07), roof, at(lx, floor * 3 + 0.75, d / 2 + 0.88));
      }
    }
  };

  // near ring of residential blocks just outside the perimeter walls
  for (let i = 0; i < 7; i++) {
    const x = -102 + i * 30;
    building(x, 90 + (i % 2) * 9, Math.PI, 24, 7 + ((i * 3) % 6), i % 4, true);
    if (Math.abs(x + 2) > 20) building(x, -102 - (i % 2) * 8, 0, 24, 9 + ((i * 5) % 6), (i + 2) % 4, true);
  }
  for (let i = 0; i < 4; i++) {
    building(-146, -58 + i * 34, Math.PI / 2, 24, 8 + ((i * 5) % 7), (i + 1) % 4, true);
    building(114, -58 + i * 34, -Math.PI / 2, 24, 6 + ((i * 7) % 8), (i + 3) % 4, true);
  }
  // distant skyline
  for (let k = 0; k < 36; k++) {
    const a = (k / 36) * Math.PI * 2;
    const r = 190 + ((k * 53) % 55);
    building(Math.cos(a) * r - 15, Math.sin(a) * r, -a - Math.PI / 2, 24, 6 + ((k * 29) % 12), k % 4, false);
  }
  return materials;
}
