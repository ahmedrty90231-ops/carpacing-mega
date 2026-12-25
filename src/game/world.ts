/** The open-world location: mall parking lot, drift area and a three-level concrete car park. */
import * as THREE from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import type { TimeOfDay } from "./settings";
import { box, circle, ColliderGrid } from "./collision";
import { buildCity, type CityParts } from "./citybuild";
import { StaticBatch } from "./batch";
import { loadTruck, proceduralCar } from "./cars";
import { plantTrees, treeProtos } from "./scenery";
import { InstanceField } from "./instancing";
import { SPAWNS } from "./city";

const HDR_BASE = "https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/textures/equirectangular/";
export const L1 = 3.2;
export const L2 = 6.4;
export const GARAGE = { x0: 40, x1: 80, z0: -32, z1: 32 };
const RAMP1 = { x0: 72, x1: 80, z0: -8, z1: 16 }; // ground -> L1
const RAMP2 = { x0: 40, x1: 48, z0: -16, z1: 8 }; // L1 -> L2

type Rect = { x0: number; x1: number; z0: number; z1: number };
const inside = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

export function heightAt(x: number, z: number, curY: number) {
  let best = 0;
  const consider = (h: number) => {
    if (h <= curY + 0.7 && h > best) best = h;
  };
  if (inside(GARAGE, x, z)) {
    if (!inside(RAMP1, x, z)) consider(L1);
    if (!inside(RAMP2, x, z)) consider(L2);
    if (inside(RAMP1, x, z)) consider((L1 * (RAMP1.z1 - z)) / (RAMP1.z1 - RAMP1.z0));
    if (inside(RAMP2, x, z)) consider(L1 + ((L2 - L1) * (z - RAMP2.z0)) / (RAMP2.z1 - RAMP2.z0));
  }
  return best;
}

/** Height of the slab directly above a point (for camera clamping). */
export function ceilingAt(x: number, z: number, y: number) {
  if (!inside(GARAGE, x, z)) return Infinity;
  if (y < L1 - 0.8 && !inside(RAMP1, x, z)) return L1 - 0.3;
  if (y < L2 - 0.8 && y > 1.5 && !inside(RAMP2, x, z)) return L2 - 0.3;
  return Infinity;
}

export { SPAWNS };

/** draw distances per graphics preset: [buildings, small props, fog start] */
const RANGE = { phone: [250, 130, 60], high: [400, 230, 110], ultra: [640, 390, 170] } as const;

// ------------------------------------------------------------ canvas textures
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}

function noiseTex(base: number, amp: number, repeat: [number, number]) {
  return canvasTex(
    512,
    512,
    (g) => {
      const img = g.createImageData(512, 512);
      let seed = 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = base + (rnd() - 0.5) * amp + (rnd() > 0.985 ? 40 : 0);
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v + 2;
        img.data[i + 3] = 255;
      }
      g.putImageData(img, 0, 0);
      for (let i = 0; i < 40; i++) {
        const x = rnd() * 512;
        const y = rnd() * 512;
        const r = 20 + rnd() * 70;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, `rgba(0,0,0,${0.03 + rnd() * 0.07})`);
        gr.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = gr;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    },
    repeat,
  );
}

export function textSprite(text: string, w = 512, h = 128, fg = "#1d232b", bg = "rgba(255,255,255,0.85)") {
  const tex = canvasTex(w, h, (g) => {
    g.fillStyle = bg;
    g.beginPath();
    g.roundRect(0, 0, w, h, 28);
    g.fill();
    g.fillStyle = fg;
    g.font = `600 ${Math.floor(h * 0.48)}px system-ui, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, w / 2, h / 2, w - 30);
  });
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
}

let beam: THREE.Texture | null = null;

/** Soft two-lobe headlight pool painted on a canvas (top of the image = far end). */
export function headlightTexture() {
  if (beam) return beam;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 384;
  const g = c.getContext("2d")!;
  g.globalCompositeOperation = "lighter";
  const blob = (x: number, y: number, rx: number, ry: number, alpha: number) => {
    g.save();
    g.translate(x, y);
    g.scale(rx, ry);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, `rgba(255,244,218,${alpha})`);
    gr.addColorStop(0.45, `rgba(255,240,208,${alpha * 0.45})`);
    gr.addColorStop(1, "rgba(255,236,200,0)");
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, 1, 0, Math.PI * 2);
    g.fill();
    g.restore();
  };
  blob(96, 200, 84, 176, 0.55);
  blob(160, 200, 84, 176, 0.55);
  blob(128, 280, 110, 100, 0.35);
  beam = new THREE.CanvasTexture(c);
  beam.colorSpace = THREE.SRGBColorSpace;
  return beam;
}

const M = (x: number, y: number, z: number, ry = 0, rx = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0, "YXZ")), new THREE.Vector3(1, 1, 1));

export class World {
  group = new THREE.Group();
  colliders = new ColliderGrid();
  private atrium = new THREE.Group();
  private city!: CityParts;
  private quality: keyof typeof RANGE = "high";
  sun = new THREE.DirectionalLight(0xffffff, 3);
  private hemi = new THREE.HemisphereLight(0xbfd6ff, 0x8b8880, 0.6);
  private nightLights: THREE.PointLight[] = [];
  private sky: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private lampMat = new THREE.MeshStandardMaterial({ color: 0xf4f1e8, emissive: 0xffe6b0, emissiveIntensity: 0 });
  private windowMat: THREE.MeshPhysicalMaterial;
    private envCache = new Map<string, Promise<THREE.Texture>>();
  private pmrem: THREE.PMREMGenerator;
  private sunDir = new THREE.Vector3(0.4, 0.8, 0.3);
  private time: TimeOfDay = "day";

  constructor(
    private scene: THREE.Scene,
    private renderer: THREE.WebGLRenderer,
  ) {
    this.group.add(this.atrium);
    scene.add(this.group, this.hemi, this.sun, this.sun.target);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -32;
    sc.right = sc.top = 32;
    sc.near = 1;
    sc.far = 160;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;

    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color() },
        horizon: { value: new THREE.Color() },
        sunDir: { value: new THREE.Vector3() },
        sunColor: { value: new THREE.Color() },
        clouds: { value: 1 },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 top, horizon, sunDir, sunColor; uniform float clouds; varying vec3 vDir;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*n(p); p*=2.1; a*=0.5; } return s; }
        void main(){
          vec3 d = normalize(vDir);
          vec3 col = mix(horizon, top, pow(clamp(d.y,0.0,1.0), 0.55));
          float s = max(dot(d, normalize(sunDir)), 0.0);
          col += sunColor * (pow(s, 900.0) * 3.0 + pow(s, 12.0) * 0.18);
          if (d.y > 0.01) {
            float c = smoothstep(0.5, 0.82, fbm(d.xz / (d.y + 0.15) * 1.6));
            col = mix(col, mix(horizon, vec3(1.0), 0.6) * (0.35 + 0.65*clouds), c * 0.75 * clouds * smoothstep(0.0,0.2,d.y));
          }
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), this.skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    scene.add(this.sky);
    this.windowMat = new THREE.MeshPhysicalMaterial({ color: 0x39505f, metalness: 0.9, roughness: 0.06 });
    for (const [x, y, z] of [
      [0, 9, -20],
      [-76, 10, 0],
      [60, 2.6, 0],
      [0, 9, 24],
    ]) {
      const l = new THREE.PointLight(0xffdfae, 0, 55, 1.4);
      l.position.set(x, y, z);
      this.nightLights.push(l);
      scene.add(l);
    }
    this.build();
  }

  private solid(b: StaticBatch, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, collide = true, ry = 0, cast = true) {
    b.add(new THREE.BoxGeometry(sx, sy, sz), mat, M(x, y + sy / 2, z, ry), cast);
    if (collide) this.colliders.push(box(x, z, sx / 2, sz / 2, ry, y, y + sy));
  }

  private build() {
    const b = new StaticBatch();
    const asphaltTex = noiseTex(72, 26, [40, 24]);
    const asphalt = new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.93, metalness: 0 });
    const concrete = new THREE.MeshStandardMaterial({ map: noiseTex(172, 22, [2, 2]), roughness: 0.88 });
    const slab = new THREE.MeshStandardMaterial({ map: noiseTex(136, 20, [3, 3]), roughness: 0.82 });
    const white = new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xe0ae1c, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x5a6068, metalness: 0.8, roughness: 0.4 });
    const facade = new THREE.MeshStandardMaterial({ color: 0xd8d0c2, roughness: 0.8 });
    const stone = new THREE.MeshStandardMaterial({ color: 0x8d8478, roughness: 0.85 });
    const grass = new THREE.MeshStandardMaterial({ color: 0x55703a, roughness: 1 });

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 130), asphalt);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(-15, 0, -7);
    ground.receiveShadow = true;
    this.atrium.add(ground);
    grass.polygonOffset = true;
    grass.polygonOffsetFactor = grass.polygonOffsetUnits = 2;
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(1100, 750), grass);
    outer.rotation.x = -Math.PI / 2;
    outer.position.set(0, -0.05, -90);
    outer.receiveShadow = true;
    this.group.add(outer);

    const mark = (x: number, z: number, w: number, l: number, mat: THREE.Material = white, y = 0.008, ry = 0) =>
      b.add(new THREE.PlaneGeometry(w, l), mat, M(x, y, z, ry, -Math.PI / 2));

    // perimeter walls with a southern and an eastern gate into the city
    this.solid(b, concrete, -115, 0, -7, 0.6, 1.1, 130);
    this.solid(b, concrete, 85, 0, -15.5, 0.6, 1.1, 113);
    this.solid(b, concrete, 85, 0, 55, 0.6, 1.1, 6);
    this.solid(b, concrete, -41, 0, 58, 148, 1.1, 0.6);
    this.solid(b, concrete, 64, 0, 58, 42, 1.1, 0.6);
    this.solid(b, concrete, -15, 0, -72, 200, 1.1, 0.6);

    // ------------------------------------------------ mall
    this.solid(b, facade, -2, 0, -64, 76, 13, 12);
    this.solid(b, stone, -2, 13, -64, 77, 1.2, 13, false);
    for (let i = 0; i < 18; i++) {
      const x = -36 + i * 4;
      b.add(new THREE.BoxGeometry(3.4, 3.6, 0.15), this.windowMat, M(x, 2.1, -57.95));
      b.add(new THREE.BoxGeometry(3.4, 2.8, 0.15), this.windowMat, M(x, 7.6, -57.95));
      b.add(new THREE.BoxGeometry(0.25, 13, 0.3), stone, M(x + 2, 6.5, -57.9));
    }
    this.solid(b, metal, -2, 4.1, -56.6, 22, 0.25, 3, false);
    const sign = textSprite("ТЦ  «АТРИУМ»", 1024, 160, "#ffffff", "#27323f");
    sign.scale.set(20, 3.1, 1);
    sign.position.set(-2, 11.2, -57);
    this.atrium.add(sign);
    // sidewalk with curb
    this.solid(b, concrete, -2, 0, -54, 76, 0.24, 8);

    // ------------------------------------------------ lot markings and parked cars
    const rows: { z: number; face: number }[] = [
      { z: -46.6, face: 0 },
      { z: -30, face: Math.PI },
      { z: -24.6, face: 0 },
      { z: -7.3, face: Math.PI },
      { z: -1.9, face: 0 },
    ];
    const colors = ["#e8e8e6", "#1c1f23", "#8a9097", "#1f3b63", "#6d1f22", "#2f4a3c", "#b9b2a4"];
    const types = ["sedan", "suv", "hatch"] as const;
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const row of rows) {
      for (let k = 0; k <= 22; k++) mark(-32.2 + k * 2.8, row.z, 0.12, 5.3);
      for (let k = 0; k < 22; k++) {
        const x = -30.8 + k * 2.8;
        // bays around mission 1 stay free
        const reserved = row.z === -1.9 && x > -8 && x < 8;
        if (reserved || rnd() > (row.z < -20 ? 0.45 : 0.22)) continue;
        const car = proceduralCar(colors[Math.floor(rnd() * colors.length)], types[Math.floor(rnd() * 3)]);
        car.position.set(x, 0, row.z);
        car.rotation.y = row.face + (rnd() > 0.7 ? Math.PI : 0);
        b.addObject(car);
        this.colliders.push(box(x, row.z, 0.98, 2.28, car.rotation.y, 0, 1.5));
      }
    }
    for (const x of [-34.2, 31.2]) {
      for (const z of [-27.3, -4.6]) {
        this.solid(b, concrete, x, 0, z, 1.6, 0.25, 10);
        this.pole(b, metal, x, z);
      }
    }
    // lane arrows and crossing
    for (let x = -26; x <= 22; x += 16) {
      for (const z of [-38, -15.8]) {
        mark(x, z, 2.2, 0.18, white);
        mark(x + 1.2, z - 0.25, 0.8, 0.18, white, 0.009, 0.7);
        mark(x + 1.2, z + 0.25, 0.8, 0.18, white, 0.009, -0.7);
      }
    }
    for (let i = 0; i < 9; i++) mark(-6 + i, -49 + 3, 0.5, 3.6);
    // parallel parking curb on the south side
    this.solid(b, concrete, -2, 0, 42, 60, 0.26, 1.4);
    for (let x = -30; x <= 26; x += 7) mark(x, 40, 0.1, 2.4);
    mark(-2, 38.8, 60, 0.12);

    // ------------------------------------------------ drift area
    for (const [x, z] of [
      [-90, -20],
      [-62, -20],
      [-90, 22],
      [-62, 22],
    ]) {
      this.pole(b, metal, x, z, true);
      const ring = new THREE.RingGeometry(6.8, 7.0, 64);
      b.add(ring, yellow, M(x, 0.009, z, 0, -Math.PI / 2));
    }
    mark(-44, 0, 0.3, 100, yellow);
    for (let z = -46; z < 48; z += 4) mark(-108, z, 0.4, 2);
    for (let i = 0; i < 9; i++) {
      this.solid(b, i % 2 ? white : new THREE.MeshStandardMaterial({ color: 0xa82a22, roughness: 0.7 }), -100 + i * 6, 0, -52, 5.6, 0.8, 0.7);
    }
    const drift = textSprite("ДРИФТ-ПЛОЩАДКА", 1024, 160);
    drift.scale.set(12, 1.9, 1);
    drift.position.set(-76, 6, -54);
    this.atrium.add(drift);

    this.buildGarage(b, concrete, slab, white, yellow);
    // bollards near mall entrance
    for (let x = -16; x <= 12; x += 3.5) {
      b.add(new THREE.CylinderGeometry(0.12, 0.12, 0.9, 10), metal, M(x, 0.65, -50.4), true);
    }
    b.build(this.atrium);
    this.city = buildCity(this.group, this.colliders, asphalt);
    this.trees();

    loadTruck()
      .then((g) => {
        const truck = g.scene;
        const bb = new THREE.Box3().setFromObject(truck);
        const size = bb.getSize(new THREE.Vector3());
        truck.scale.setScalar(5.6 / Math.max(size.x, size.z));
        truck.position.set(-42, 0, -46);
        truck.updateMatrixWorld(true);
        const b2 = new THREE.Box3().setFromObject(truck);
        truck.position.y -= b2.min.y;
        truck.traverse((o) => {
          o.castShadow = true;
        });
        this.atrium.add(truck);
        const c = b2.getCenter(new THREE.Vector3());
        const s = b2.getSize(new THREE.Vector3());
        this.colliders.push(box(c.x, c.z, s.x / 2, s.z / 2, 0, 0, 2.5));
      })
      .catch(() => {});
  }

  private pole(b: StaticBatch, metal: THREE.Material, x: number, z: number, tall = false) {
    const h = tall ? 9 : 7;
    b.add(new THREE.CylinderGeometry(0.11, 0.17, h, 10), metal, M(x, h / 2, z), true);
    b.add(new THREE.CylinderGeometry(0.34, 0.4, 0.6, 14), metal, M(x, 0.3, z), true);
    b.add(new THREE.BoxGeometry(1.6, 0.12, 0.22), metal, M(x, h, z), true);
    b.add(new THREE.BoxGeometry(0.5, 0.1, 0.32), this.lampMat, M(x - 0.7, h - 0.1, z));
    b.add(new THREE.BoxGeometry(0.5, 0.1, 0.32), this.lampMat, M(x + 0.7, h - 0.1, z));
    this.colliders.push(circle(x, z, 0.4));
  }

  private buildGarage(b: StaticBatch, concrete: THREE.Material, slab: THREE.Material, white: THREE.Material, yellow: THREE.Material) {
    const { x0, x1, z0, z1 } = GARAGE;
    const floor = (r: Rect, y: number) => b.add(new THREE.BoxGeometry(r.x1 - r.x0, 0.3, r.z1 - r.z0), slab, M((r.x0 + r.x1) / 2, y - 0.15, (r.z0 + r.z1) / 2), true);
    // floors with ramp openings
    floor({ x0, x1: RAMP1.x0, z0, z1 }, L1);
    floor({ x0: RAMP1.x0, x1, z0, z1: RAMP1.z0 }, L1);
    floor({ x0: RAMP1.x0, x1, z0: RAMP1.z1, z1 }, L1);
    floor({ x0: RAMP2.x1, x1, z0, z1 }, L2);
    floor({ x0, x1: RAMP2.x1, z0, z1: RAMP2.z0 }, L2);
    floor({ x0, x1: RAMP2.x1, z0: RAMP2.z1, z1 }, L2);

    const ramp = (r: Rect, yStart: number, rising: 1 | -1) => {
      const len = r.z1 - r.z0;
      const rise = L1;
      const ang = Math.atan2(rise, len);
      const geo = new THREE.BoxGeometry(r.x1 - r.x0, 0.2, Math.hypot(len, rise));
      // rising: +1 climbs toward +z, -1 toward -z
      b.add(geo, slab, M((r.x0 + r.x1) / 2, yStart + rise / 2 - 0.1, (r.z0 + r.z1) / 2, 0, -rising * ang), true);
      for (let i = 1; i < 6; i++) {
        const t = i / 6;
        const z = rising > 0 ? r.z0 + t * len : r.z1 - t * len;
        b.add(new THREE.PlaneGeometry(3, 0.18), yellow, M((r.x0 + r.x1) / 2, yStart + t * rise + 0.02, z, 0, -Math.PI / 2 - rising * ang));
      }
    };
    ramp(RAMP1, 0, -1);
    ramp(RAMP2, L1, 1);

    // ramp side walls and blocked undersides
    this.solid(b, concrete, RAMP1.x0, 0, (RAMP1.z0 + RAMP1.z1) / 2, 0.3, L1 + 1.1, RAMP1.z1 - RAMP1.z0);
    this.solid(b, concrete, (RAMP1.x0 + x1) / 2, 0, RAMP1.z0 + 0.1, x1 - RAMP1.x0, 2.4, 0.2);
    this.solid(b, concrete, (RAMP1.x0 + x1) / 2, L1, RAMP1.z1, x1 - RAMP1.x0, 1.1, 0.3);
    this.solid(b, concrete, RAMP2.x1, L1, (RAMP2.z0 + RAMP2.z1) / 2, 0.3, L1 + 1.1, RAMP2.z1 - RAMP2.z0);
    this.solid(b, concrete, (x0 + RAMP2.x1) / 2, L1, RAMP2.z1 - 0.1, RAMP2.x1 - x0, 2.4, 0.2);
    this.solid(b, concrete, (x0 + RAMP2.x1) / 2, L2, RAMP2.z0, RAMP2.x1 - x0, 1.1, 0.3);

    // parapets
    for (const y of [0, L1, L2]) {
      const h = 1.05;
      const wz = (x: number, a: number, c: number) => this.solid(b, concrete, x, y, (a + c) / 2, 0.3, h, c - a);
      const wx = (z: number, a: number, c: number) => this.solid(b, concrete, (a + c) / 2, y, z, c - a, h, 0.3);
      if (y === 0) {
        wz(x0, z0, -7);
        wz(x0, 7, z1);
        wx(z1, x0, 52);
        wx(z1, 62, x1);
      } else {
        wz(x0, z0, z1);
        wx(z1, x0, x1);
      }
      wz(x1, z0, z1);
      wx(z0, x0, x1);
    }
    // columns
    const colGeo = new THREE.BoxGeometry(0.6, L2 + 1.2, 0.6);
    const xs = [x0 + 0.1, 52, 64, x1 - 0.1];
    for (const x of xs) {
      for (const z of [-32, -22, -11, 0, 11, 22, 32]) {
        if ((x === x0 + 0.1 || x === x1 - 0.1) && Math.abs(z) < 30) continue;
        b.add(colGeo, concrete, M(x, (L2 + 1.2) / 2, z), true);
        this.colliders.push(box(x, z, 0.3, 0.3, 0, 0, L2 + 1.2));
        for (const y of [0, L1]) {
          b.add(new THREE.BoxGeometry(0.62, 0.9, 0.62), yellow, M(x, y + 0.45, z));
        }
      }
    }
    // lighter concrete floor inside the car park
    b.add(new THREE.PlaneGeometry(x1 - x0, z1 - z0), slab, M((x0 + x1) / 2, 0.004, (z0 + z1) / 2, 0, -Math.PI / 2));
    const tube = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2d8, emissiveIntensity: 1.6 });
    // bays and ceiling lamps
    for (const y of [0.01, L1 + 0.008, L2 + 0.008]) {
      for (const bx of [52, 64]) {
        for (let s = -22; s < 22; s += 11) {
          for (let k = 0; k <= 3; k++) b.add(new THREE.PlaneGeometry(5, 0.1), white, M(bx, y, s + 1.15 + k * 2.9, 0, -Math.PI / 2));
        }
      }
      b.add(new THREE.PlaneGeometry(0.15, 40), yellow, M(58, y, 0, 0, -Math.PI / 2));
    }
    for (const y of [L1 - 0.34, L2 - 0.34]) {
      for (let x = 46; x < 72; x += 12) for (let z = -24; z <= 24; z += 12) b.add(new THREE.BoxGeometry(0.3, 0.06, 2.4), tube, M(x + 0.01, y, z + 3));
    }
    const sign = textSprite("P  ПАРКИНГ · 3 УРОВНЯ", 1024, 160, "#ffffff", "#1e4f8f");
    sign.scale.set(10, 1.55, 1);
    sign.position.set(38.8, L1 + 1.9, 0);
    this.atrium.add(sign);
    // a few parked cars inside
    const cars: [number, number, number, string][] = [
      [52, 0, -19.3, "#1c1f23"],
      [64, 0, 5.35, "#e8e8e6"],
      [64, 0, -8.3, "#1f3b63"],
      [64, L1, 19.35, "#6d1f22"],
      [64, L1, -5.4, "#8a9097"],
      [52, L2, 13.9, "#e8e8e6"],
      [64, L2, -19.3, "#2f4a3c"],
    ];
    cars.forEach(([x, y, z, c], i) => {
      const car = proceduralCar(c, i % 2 ? "suv" : "sedan");
      car.position.set(x, y, z);
      car.rotation.y = Math.PI / 2;
      b.addObject(car);
      this.colliders.push(box(x, z, 0.98, 2.28, Math.PI / 2, y, y + 1.5));
    });
  }

  private trees() {
    const spots: [number, number][] = [];
    for (let x = -112; x <= 84; x += 7.5) {
      if (x < 28 || x > 48) spots.push([x, 62]);
      spots.push([x + 3, -76]);
    }
    for (let z = -68; z <= 56; z += 7.5) {
      spots.push([-119, z]);
      if (z < 38 || z > 56) spots.push([89, z]);
    }
    const field = new InstanceField(300);
    treeProtos(field);
    plantTrees(field, spots);
    field.build(this.atrium);
    for (const [x, z] of spots) this.colliders.push(circle(x, z, 0.3, 0, 3));
  }

  private loadEnv(file: string) {
    let p = this.envCache.get(file);
    if (!p) {
      p = new RGBELoader().loadAsync(HDR_BASE + file).then((tex) => {
        const env = this.pmrem.fromEquirectangular(tex).texture;
        tex.dispose();
        return env;
      });
      p.catch(() => this.envCache.delete(file));
      this.envCache.set(file, p);
    }
    return p;
  }

  setTime(t: TimeOfDay) {
    this.time = t;
    const cfg = {
      day: { sun: 0xfff1dc, si: 2.6, dir: [0.45, 0.78, 0.35], top: 0x3f78bd, hor: 0xc7d9e8, hemi: 0.55, env: "pedestrian_overpass_1k.hdr", ei: 0.9, exp: 0.95, lamp: 0, cl: 1 },
      evening: { sun: 0xffb26b, si: 2.4, dir: [-0.8, 0.27, 0.45], top: 0x47598a, hor: 0xf0ac78, hemi: 0.4, env: "venice_sunset_1k.hdr", ei: 0.75, exp: 0.95, lamp: 1.2, cl: 0.8 },
      night: { sun: 0x9db4e8, si: 0.4, dir: [0.3, 0.7, -0.4], top: 0x05080f, hor: 0x1b2538, hemi: 0.18, env: "venice_sunset_1k.hdr", ei: 0.16, exp: 1.05, lamp: 3, cl: 0.12 },
    }[t];
    this.sun.color.set(cfg.sun);
    this.sun.intensity = cfg.si;
    this.sunDir.set(cfg.dir[0], cfg.dir[1], cfg.dir[2]).normalize();
    this.hemi.intensity = cfg.hemi;
    this.skyMat.uniforms.top.value.set(cfg.top);
    this.skyMat.uniforms.horizon.value.set(cfg.hor);
    this.skyMat.uniforms.sunDir.value.copy(this.sunDir);
    this.skyMat.uniforms.sunColor.value.set(cfg.sun);
    this.skyMat.uniforms.clouds.value = cfg.cl;
    this.scene.fog = new THREE.Fog(cfg.hor, RANGE[this.quality][2], RANGE[this.quality][0]);
    this.city.setTime(t);
    this.renderer.toneMappingExposure = cfg.exp;
    this.lampMat.emissiveIntensity = cfg.lamp;
    this.nightLights.forEach((l) => (l.intensity = t === "night" ? 70 : t === "evening" ? 14 : 0));
    this.nightLights[2].intensity = t === "day" ? 30 : 45; // the car park is always lit
    this.windowMat.emissive.set(t === "day" ? 0x000000 : 0xffd9a0);
    this.windowMat.emissiveIntensity = t === "night" ? 0.45 : 0.14;
    this.scene.environmentIntensity = cfg.ei;
    this.loadEnv(cfg.env)
      .then((env) => {
        if (this.time === t) this.scene.environment = env;
      })
      .catch(() => console.warn("HDR environment unavailable"));
  }

  setQuality(q: keyof typeof RANGE) {
    this.quality = q;
    this.setShadows(q === "phone" ? 1024 : q === "high" ? 2048 : 4096);
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog) {
      fog.near = RANGE[q][2];
      fog.far = RANGE[q][0];
    }
  }

  private setShadows(size: number) {
    this.sun.castShadow = size > 0;
    if (size > 0 && this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }

  update(focus: THREE.Vector3, camPos: THREE.Vector3, time: number) {
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(this.sunDir, 70);
    this.sky.position.copy(camPos);
    const [far, detail] = RANGE[this.quality];
    this.city.field.cull(camPos.x, camPos.z, far, detail);
    this.city.update(time);
    this.atrium.visible = Math.hypot(camPos.x + 15, camPos.z + 7) < far + 110;
  }
}
