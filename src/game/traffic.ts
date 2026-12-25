/** Background city traffic: lane followers that respect lights, each other and the player. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { proceduralCar } from "./cars";
import { LIGHTS, lightState, ROADS, TRAFFIC_LOOPS } from "./city";
import { box, type Box } from "./collision";
import { headlightTexture } from "./world";

export interface Obstacle {
  x: number;
  z: number;
}

/** Offset a closed rectilinear loop into the right-hand lane, round its corners and measure it. */
function lanePath(corners: [number, number][], offset: number) {
  const n = corners.length;
  const right = (a: [number, number], b: [number, number]) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
  };
  const lane = corners.map((c, i) => {
    const r1 = right(corners[(i + n - 1) % n], c);
    const r2 = right(c, corners[(i + 1) % n]);
    return new THREE.Vector2(c[0] + (r1[0] + r2[0]) * offset, c[1] + (r1[1] + r2[1]) * offset);
  });
  const pts: THREE.Vector2[] = [];
  lane.forEach((c, i) => {
    const prev = lane[(i + n - 1) % n];
    const next = lane[(i + 1) % n];
    // right turns hug the kerb, so they need a tighter arc to stay clear of the corner posts
    const radius = (c.x - prev.x) * (next.y - c.y) - (c.y - prev.y) * (next.x - c.x) > 0 ? 6 : 12;
    const a = c.clone().add(prev.clone().sub(c).setLength(radius));
    const b = c.clone().add(next.clone().sub(c).setLength(radius));
    pts.push(...new THREE.QuadraticBezierCurve(a, c, b).getPoints(10));
  });
  const length: number[] = [0];
  for (let i = 1; i <= pts.length; i++) length.push(length[i - 1] + pts[i % pts.length].distanceTo(pts[i - 1]));
  return { pts, length, total: length[pts.length] };
}
type Path = ReturnType<typeof lanePath>;

function sample(p: Path, s: number) {
  s = ((s % p.total) + p.total) % p.total;
  let lo = 0;
  let hi = p.pts.length;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (p.length[mid] <= s) lo = mid;
    else hi = mid;
  }
  const a = p.pts[lo];
  const b = p.pts[(lo + 1) % p.pts.length];
  const t = (s - p.length[lo]) / Math.max(0.001, p.length[lo + 1] - p.length[lo]);
  return { x: a.x + (b.x - a.x) * t, z: a.y + (b.y - a.y) * t, h: Math.atan2(-(b.x - a.x), -(b.y - a.y)) };
}

interface Car {
  path: Path;
  s: number;
  speed: number;
  cruise: number;
  x: number;
  z: number;
  h: number;
  type: number;
  slot: number;
  stuck: number;
  ghost: number;
}

const TYPES = ["sedan", "suv", "hatch"] as const;
const COLORS = [0xe8e8e6, 0x22262b, 0x8a9097, 0x24528a, 0x8c2226, 0x2f5a44, 0xc9a227, 0xb9b2a4];

export class Traffic {
  readonly group = new THREE.Group();
  private cars: Car[] = [];
  private meshes: THREE.InstancedMesh[][] = [];
  private beams: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();

  constructor() {
    let id = 0;
    const counts = [0, 0, 0];
    for (const loop of TRAFFIC_LOOPS) {
      const path = lanePath(loop.corners, 3.5);
      for (let i = 0; i < loop.cars; i++, id++) {
        const type = id % 3;
        this.cars.push({ path, s: ((i + 0.37) / loop.cars) * path.total, speed: 0, cruise: 10 + ((id * 7) % 5), x: 0, z: 0, h: 0, type, slot: counts[type]++, stuck: 0, ghost: 0 });
      }
    }

    TYPES.forEach((type, t) => {
      const template = proceduralCar("#ffffff", type);
      template.updateMatrixWorld(true);
      const parts = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; paint: boolean }>();
      template.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mat = m.material as THREE.Material;
        let e = parts.get(mat);
        if (!e) parts.set(mat, (e = { geos: [], paint: m.userData.role === "paint" }));
        const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        e.geos.push(g.applyMatrix4(m.matrixWorld));
      });
      this.meshes[t] = [];
      parts.forEach(({ geos, paint }, mat) => {
        const mesh = new THREE.InstancedMesh(mergeGeometries(geos)!, mat, counts[t]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        if (paint) for (let i = 0; i < counts[t]; i++) mesh.setColorAt(i, new THREE.Color(COLORS[(i * 3 + t) % COLORS.length]));
        this.meshes[t].push(mesh);
        this.group.add(mesh);
      });
    });

    this.beams = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(4.6, 8).rotateX(-Math.PI / 2).translate(0, 0.05, -5.8),
      new THREE.MeshBasicMaterial({ map: headlightTexture(), transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 }),
      this.cars.length,
    );
    this.beams.frustumCulled = false;
    this.group.add(this.beams);
    this.cars.forEach((c) => this.place(c));
    this.write();
  }

  private place(c: Car) {
    const p = sample(c.path, c.s);
    c.x = p.x;
    c.z = p.z;
    c.h = p.h;
  }

  /** Move cars that would be born inside the player. */
  clearAround(x: number, z: number) {
    for (const c of this.cars) {
      if (Math.hypot(c.x - x, c.z - z) < 22) {
        c.s += 45;
        c.speed = 0;
        this.place(c);
      }
    }
  }

  get enabled() {
    return this.group.visible;
  }
  set enabled(v: boolean) {
    this.group.visible = v;
  }

  update(dt: number, time: number, others: Obstacle[], night: boolean) {
    if (!this.enabled) return;
    for (const c of this.cars) {
      const fx = -Math.sin(c.h);
      const fz = -Math.cos(c.h);
      // slow down ahead of a bend
      const bend = sample(c.path, c.s + 14).h - c.h;
      let target = Math.abs(Math.atan2(Math.sin(bend), Math.cos(bend))) > 0.25 ? 6 : c.cruise;
      let blockedByTraffic = false;
      const look = (o: Obstacle, traffic: boolean) => {
        const dx = o.x - c.x;
        const dz = o.z - c.z;
        const ahead = dx * fx + dz * fz;
        if (ahead < 0.5 || ahead > 26 || Math.abs(dx * -fz + dz * fx) > 2.4) return;
        const v = Math.max(0, (ahead - 7.5) * 0.8);
        if (v < target) {
          target = v;
          blockedByTraffic = traffic;
        }
      };
      for (const o of others) look(o, false);
      c.ghost -= dt;
      if (c.ghost <= 0) for (const o of this.cars) if (o !== c) look(o, true);

      // red lights
      const axis = Math.abs(fx) > 0.9 ? "x" : Math.abs(fz) > 0.9 ? "z" : null;
      if (axis) {
        const state = lightState(axis, time);
        if (state !== "green") {
          for (const [jx, jz] of LIGHTS) {
            const ahead = (jx - c.x) * fx + (jz - c.z) * fz;
            const side = Math.abs((jx - c.x) * -fz + (jz - c.z) * fx);
            if (side > 8 || ahead < 0 || ahead > 45) continue;
            const cross = ROADS.find((r) => r.axis !== axis && r.at === (axis === "x" ? jx : jz));
            const dist = ahead - (cross?.width ?? 14) / 2 - 6.5;
            if (dist > (state === "yellow" ? 6 : -1) && dist < 25) target = Math.min(target, Math.max(0, dist * 0.6));
          }
        }
      }

      c.speed += Math.max(-9 * dt, Math.min(2.5 * dt, target - c.speed));
      c.speed = Math.max(0, c.speed);
      // break gridlocks between traffic cars only
      c.stuck = c.speed < 0.4 && blockedByTraffic ? c.stuck + dt : 0;
      if (c.stuck > 8) {
        c.ghost = 4;
        c.stuck = 0;
      }
      c.s += c.speed * dt;
      this.place(c);
    }
    this.beams.visible = night;
    this.write();
  }

  private write() {
    const d = this.dummy;
    this.cars.forEach((c, i) => {
      d.position.set(c.x, 0, c.z);
      d.rotation.set(0, c.h, 0);
      d.updateMatrix();
      for (const m of this.meshes[c.type]) m.setMatrixAt(c.slot, d.matrix);
      this.beams.setMatrixAt(i, d.matrix);
    });
    for (const list of this.meshes) for (const m of list) m.instanceMatrix.needsUpdate = true;
    this.beams.instanceMatrix.needsUpdate = true;
  }

  positions(): Obstacle[] {
    return this.enabled ? this.cars.map((c) => ({ x: c.x, z: c.z })) : [];
  }

  /** Collision boxes (with velocities) of the cars near a point. */
  boxes(x: number, z: number): { b: Box; vx: number; vz: number }[] {
    if (!this.enabled) return [];
    return this.cars
      .filter((c) => Math.abs(c.x - x) < 9 && Math.abs(c.z - z) < 9)
      .map((c) => ({ b: box(c.x, c.z, 0.98, 2.28, c.h, 0.15, 1.5), vx: -Math.sin(c.h) * c.speed, vz: -Math.cos(c.h) * c.speed }));
  }
}
