/** Volumetric-looking tyre smoke and persistent skid marks. */
import * as THREE from "three";

function puffTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4;
    const r = (i % 7) * 5;
    const x = 64 + Math.cos(a) * r;
    const y = 64 + Math.sin(a) * r;
    const gr = g.createRadialGradient(x, y, 0, x, y, 30);
    gr.addColorStop(0, "rgba(255,255,255,0.3)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
}

/** seconds a puff stays alive */
const LIFE = 2.1;

export class Smoke {
  private n: number;
  private pos: Float32Array;
  private data: Float32Array; // size, alpha, rotation
  private vel: Float32Array;
  private age: Float32Array;
  private phase: Float32Array;
  private head = 0;
  private geo = new THREE.BufferGeometry();
  private mat: THREE.ShaderMaterial;
  points: THREE.Points;

  constructor(n = 700) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.data = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.age = new Float32Array(n).fill(99);
    this.phase = new Float32Array(n);
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute("data", new THREE.BufferAttribute(this.data, 3));
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { map: { value: puffTexture() }, scale: { value: 500 }, tint: { value: new THREE.Color(0.82, 0.82, 0.84) } },
      vertexShader: `attribute vec3 data; uniform float scale; varying float vA; varying float vR;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vA = data.y * smoothstep(0.6, 3.0, -mv.z); vR = data.z;
          gl_PointSize = min(data.x * scale / max(-mv.z, 0.1), 230.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 tint; varying float vA; varying float vR;
        void main(){ vec2 q = gl_PointCoord - 0.5; float c = cos(vR), s = sin(vR); q = mat2(c, -s, s, c) * q + 0.5;
          float a = texture2D(map, q).a * vA; if (a < 0.004) discard; gl_FragColor = vec4(tint, a);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  setViewport(heightPx: number, brightness: number) {
    this.mat.uniforms.scale.value = heightPx * 0.9;
    (this.mat.uniforms.tint.value as THREE.Color).setRGB(0.82 * brightness, 0.82 * brightness, 0.84 * brightness);
  }

  /**
   * @param vx,vz velocity of the car
   * @param sx,sz velocity of the slide across the car (drags the cloud sideways)
   */
  emit(x: number, y: number, z: number, vx: number, vz: number, strength: number, sx = 0, sz = 0) {
    const i = this.head;
    this.head = (this.head + 1) % this.n;
    const around = Math.random() * Math.PI * 2;
    const r = Math.random() * 0.3;
    this.pos[i * 3] = x + Math.cos(around) * r;
    this.pos[i * 3 + 1] = y + 0.08 + Math.random() * 0.3;
    this.pos[i * 3 + 2] = z + Math.sin(around) * r;
    const drag = 0.25 + Math.random() * 0.45;
    this.vel[i * 3] = vx * 0.1 + sx * drag + Math.cos(around) * (0.3 + Math.random() * 0.8);
    this.vel[i * 3 + 1] = 0.25 + Math.random() * 0.75;
    this.vel[i * 3 + 2] = vz * 0.1 + sz * drag + Math.sin(around) * (0.3 + Math.random() * 0.8);
    this.age[i] = 0;
    this.phase[i] = Math.random() * 100;
    this.data[i * 3 + 1] = strength * (0.35 + Math.random() * 0.25);
    this.data[i * 3] = 0.3 + Math.random() * 0.2;
    this.data[i * 3 + 2] = around;
  }

  update(dt: number) {
    const damp = Math.max(0, 1 - dt * 1.5);
    for (let i = 0; i < this.n; i++) {
      if (this.age[i] > LIFE) {
        this.data[i * 3 + 1] = 0;
        continue;
      }
      const t = (this.age[i] += dt);
      const p = this.phase[i];
      // curling turbulence
      this.vel[i * 3] = this.vel[i * 3] * damp + Math.sin(t * 5.3 + p) * 2.6 * dt;
      this.vel[i * 3 + 1] += Math.sin(t * 4.1 + p * 1.7) * 1.3 * dt;
      this.vel[i * 3 + 2] = this.vel[i * 3 + 2] * damp + Math.cos(t * 4.7 + p * 0.6) * 2.6 * dt;
      for (let k = 0; k < 3; k++) this.pos[i * 3 + k] += this.vel[i * 3 + k] * dt;
      this.data[i * 3] += dt * (0.55 + (p % 1) * 0.5);
      this.data[i * 3 + 1] *= Math.max(0, 1 - dt * 1.7);
      this.data[i * 3 + 2] += dt * ((p % 2) - 1) * 1.4;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.data.needsUpdate = true;
  }
}

export class Skids {
  private max = 4000;
  private pos = new Float32Array(this.max * 18);
  private geo = new THREE.BufferGeometry();
  private head = 0;
  private last = new Map<string, THREE.Vector3[]>();
  mesh: THREE.Mesh;

  constructor() {
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.mesh = new THREE.Mesh(
      this.geo,
      new THREE.MeshBasicMaterial({
        color: 0x0a0a0a,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
      }),
    );
    this.mesh.frustumCulled = false;
  }

  /** Extend a tyre track; pass active=false to lift the tyre. */
  track(key: string, x: number, y: number, z: number, active: boolean) {
    if (!active) {
      this.last.delete(key);
      return;
    }
    const prev = this.last.get(key);
    const c = new THREE.Vector3(x, y + 0.014, z);
    if (!prev) {
      this.last.set(key, [c, c.clone(), c.clone()]);
      return;
    }
    const [pc] = prev;
    const dx = x - pc.x;
    const dz = z - pc.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.18) return;
    if (len > 3) {
      this.last.delete(key);
      return;
    }
    const w = 0.12;
    const ox = (-dz / len) * w;
    const oz = (dx / len) * w;
    const l = new THREE.Vector3(x + ox, c.y, z + oz);
    const r = new THREE.Vector3(x - ox, c.y, z - oz);
    const first = prev[1].equals(pc);
    const pl = first ? new THREE.Vector3(pc.x + ox, pc.y, pc.z + oz) : prev[1];
    const pr = first ? new THREE.Vector3(pc.x - ox, pc.y, pc.z - oz) : prev[2];
    const verts = [pl, pr, l, pr, r, l];
    verts.forEach((v, i) => this.pos.set([v.x, v.y, v.z], this.head * 18 + i * 3));
    this.head = (this.head + 1) % this.max;
    this.geo.attributes.position.needsUpdate = true;
    this.last.set(key, [c, l, r]);
  }

  clear() {
    this.pos.fill(0);
    this.last.clear();
    this.geo.attributes.position.needsUpdate = true;
  }
}
