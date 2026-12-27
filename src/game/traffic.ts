/** Rendering of the city traffic; the driving itself lives in trafficSim.ts. */
import * as THREE from "three";
import { box, type Box } from "./collision";
import { buildBody, buildWheel, plateTexture, SHAPES, type TrafficType } from "./trafficBodies";
import { TrafficSim, type Obstacle, type SimCar } from "./trafficSim";
import { headlightTexture } from "./world";

export type { Obstacle } from "./trafficSim";

const TYPES: TrafficType[] = ["sedan", "hatch", "crossover", "coupe"];
/** white, silver, grey, dark blue, burgundy, black */
const COLORS = [0xeceeee, 0xb6bbc2, 0x686e76, 0x1c2e58, 0x6b1b26, 0x141619];
const PLATES: [string, string][] = [["А123ВС", "77"], ["К508МН", "99"], ["Е777КХ", "197"], ["О264РТ", "50"]];

interface Slot {
  type: TrafficType;
  index: number;
}

export class Traffic {
  readonly group = new THREE.Group();
  private sim = new TrafficSim();
  private slots: Slot[] = [];
  private bodies: Record<string, THREE.InstancedMesh[]> = {};
  private brakes: Record<string, THREE.InstancedMesh> = {};
  private tyres: THREE.InstancedMesh;
  private rims: THREE.InstancedMesh;
  private beams: THREE.InstancedMesh;
  private tailGlow: THREE.InstancedMesh;
  private headMat = new THREE.MeshStandardMaterial({ color: 0xdfe8ee, emissive: 0xfff1d0, emissiveIntensity: 0.05, roughness: 0.15, metalness: 0.4 });
  private tailMat = new THREE.MeshStandardMaterial({ color: 0x6e0b0b, emissive: 0xff1408, emissiveIntensity: 0.05, roughness: 0.25 });
  private dummy = new THREE.Object3D();
  private matrix = new THREE.Matrix4();
  private hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor() {
    const counts: Record<string, number> = {};
    this.sim.cars.forEach((_, i) => {
      const type = TYPES[i % TYPES.length];
      this.slots.push({ type, index: (counts[type] = (counts[type] ?? -1) + 1) });
    });
    const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
    const paint = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.45, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.06 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x1d2b35, metalness: 0.75, roughness: 0.06 });
    const dark = std({ color: 0x0b0c0e, roughness: 0.75 });
    const chrome = std({ color: 0xc9ced5, metalness: 1, roughness: 0.25 });
    const brake = new THREE.MeshBasicMaterial({ color: 0xff2414, toneMapped: false });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number, shadow = true) => {
      const m = new THREE.InstancedMesh(geo, mat, count);
      m.castShadow = shadow;
      m.receiveShadow = shadow;
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };

    TYPES.forEach((type, t) => {
      const n = (counts[type] ?? -1) + 1;
      if (!n) return;
      const g = buildBody(type);
      const body = add(g.paint, paint, n);
      this.slots.forEach((s, i) => s.type === type && body.setColorAt(s.index, new THREE.Color(COLORS[(i * 5 + Math.floor(i / 6)) % COLORS.length])));
      this.bodies[type] = [
        body,
        add(g.glass, glass, n),
        add(g.dark, dark, n),
        add(g.chrome, chrome, n, false),
        add(g.head, this.headMat, n, false),
        add(g.tail, this.tailMat, n, false),
        add(g.plates, new THREE.MeshStandardMaterial({ map: plateTexture(...PLATES[t]), roughness: 0.6 }), n, false),
      ];
      this.brakes[type] = add(g.brake, brake, n, false);
    });

    const wheel = buildWheel();
    this.tyres = add(wheel.tyre, std({ color: 0x141415, roughness: 0.92 }), this.sim.cars.length * 4);
    this.rims = add(wheel.rim, chrome, this.sim.cars.length * 4, false);

    const additive = (p: THREE.MeshBasicMaterialParameters) =>
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10, ...p });
    this.beams = add(new THREE.PlaneGeometry(4.6, 8).rotateX(-Math.PI / 2).translate(0, 0.05, -5.8), additive({ map: headlightTexture(), opacity: 0.4 }), this.sim.cars.length, false);
    this.tailGlow = add(new THREE.PlaneGeometry(2.2, 1.6).rotateX(-Math.PI / 2).translate(0, 0.045, 2.8), additive({ map: headlightTexture(), color: 0xff1a0a, opacity: 0.7 }), this.sim.cars.length, false);
    this.write();
  }

  clearAround(x: number, z: number) {
    this.sim.clearAround(x, z);
    this.write();
  }

  get enabled() {
    return this.group.visible;
  }
  set enabled(v: boolean) {
    this.group.visible = v;
  }

  update(dt: number, time: number, others: Obstacle[], night: boolean) {
    if (!this.enabled) return;
    this.sim.update(dt, time, others);
    this.headMat.emissiveIntensity = night ? 2.2 : 0.05;
    this.tailMat.emissiveIntensity = night ? 1.1 : 0.05;
    this.beams.visible = this.tailGlow.visible = night;
    this.write();
  }

  private write() {
    const d = this.dummy;
    const local = new THREE.Matrix4();
    this.sim.cars.forEach((c: SimCar, i) => {
      const { type, index } = this.slots[i];
      d.position.set(c.x, 0, c.z);
      d.rotation.set(0, c.h, 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      this.matrix.copy(d.matrix);
      for (const m of this.bodies[type]) m.setMatrixAt(index, this.matrix);
      this.brakes[type].setMatrixAt(index, c.braking ? this.matrix : this.hidden);
      this.beams.setMatrixAt(i, this.matrix);
      this.tailGlow.setMatrixAt(i, this.matrix);
      const r = SHAPES[type].wheel;
      for (let w = 0; w < 4; w++) {
        d.position.set(w % 2 ? 0.82 : -0.82, r, w < 2 ? -1.33 : 1.33);
        d.rotation.set(-c.travel / r, 0, 0);
        d.scale.set(1, r, r);
        d.updateMatrix();
        local.multiplyMatrices(this.matrix, d.matrix);
        this.tyres.setMatrixAt(i * 4 + w, local);
        this.rims.setMatrixAt(i * 4 + w, local);
      }
    });
    for (const m of this.group.children as THREE.InstancedMesh[]) m.instanceMatrix.needsUpdate = true;
  }

  positions(): Obstacle[] {
    return this.enabled ? this.sim.cars.map((c) => ({ x: c.x, z: c.z })) : [];
  }

  /** Collision boxes (with velocities) of the cars near a point. */
  boxes(x: number, z: number): { b: Box; vx: number; vz: number }[] {
    if (!this.enabled) return [];
    return this.sim.cars
      .map((c, i) => ({ c, half: SHAPES[this.slots[i].type].half }))
      .filter(({ c }) => Math.abs(c.x - x) < 9 && Math.abs(c.z - z) < 9)
      .map(({ c, half }) => ({ b: box(c.x, c.z, 0.95, half, c.h, 0.15, 1.5), vx: -Math.sin(c.h) * c.speed, vz: -Math.cos(c.h) * c.speed }));
  }
}
