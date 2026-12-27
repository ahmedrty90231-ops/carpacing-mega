/** Main game orchestrator: rendering, input, simulation, cameras, missions and networking. */
import * as THREE from "three";
import { CarAudio } from "./audio";
import { createCar, getTemplate, lookOf, remoteLook, proceduralCar, type CarVisual, type LampState } from "./cars";
import { CAR_SPECS } from "./carSpecs";
import { ROUNDABOUT, SPEED_BUMPS } from "./city";
import { Autopilot, blendShots, Pad, shot, SHOT_COUNT } from "./showcase";
import { Traffic, type Obstacle } from "./traffic";
import { hudLayout } from "./hudLayout";
import { box, circle, carParts, hitTest, rayCast, type Box, type Collider } from "./collision";
import { Skids, Smoke } from "./effects";
import { keys, resetInput, touchInput } from "./input";
import { MISSIONS, type Mission } from "./missions";
import { FLAG, Net, type PlayerInfo, type Snapshot } from "./net";
import { AXLE_F, AXLE_R, tunedSpec, Vehicle, WHEELBASE, type Selector } from "./physics";
import { getSettings, isCarId, setSettings, subscribeSettings, CAR_IDS, tuneOf, type MapId, type Settings } from "./settings";
import { ROADS } from "./city";
import { Voice, type VoiceMode } from "./voice";
import { ceilingAt, heightAt, SPAWNS, textSprite, World } from "./world";

export type Mode = "menu" | "drive" | "garage";
export type GarageFocus = "body" | "wheels" | "lights" | "interior" | "engine";
type Pose3 = { x: number; y: number; z: number; h: number };
export const CAMERAS = ["Орбита", "Салон", "Капот", "Задний ход"] as const;

export interface MissionState {
  id: number;
  title: string;
  brief: string;
  status: "run" | "success" | "fail";
  time: number;
  hold: number;
  message: string;
  stars: number;
  distance: number;
  angle: number;
}

export interface Hud {
  speed: number;
  rpm: number;
  gear: string;
  selector: Selector;
  manualGear: number;
  clutch: number;
  throttle: number;
  brake: number;
  engineOn: boolean;
  handbrake: boolean;
  lights: boolean;
  left: boolean;
  right: boolean;
  hazard: boolean;
  blink: boolean;
  steer: number;
  camera: number;
  sensors: number[]; // cm, 999 = clear
  drift: { total: number; combo: number; mult: number; angle: number; best: number; label: string };
  mission: MissionState | null;
  toast: { id: number; text: string } | null;
  loading: number; // 0..1, 1 = ready
  room: { role: "host" | "client" | null; code: string; players: PlayerInfo[]; status: "online" | "reconnecting"; transport: "" | "p2p" | "relay"; broker: string };
  /** null when the current car has no opening door */
  door: boolean | null;
  voice: { mode: VoiceMode; muted: boolean; talking: boolean };
  chat: { id: number; name: string; text: string }[];
  fps: number;
  /** the menu autopilot is driving */
  demo: boolean;
  /** location explicitly chosen for the next start */
  pending: MapId | null;
  pos: { x: number; z: number; h: number };
  friends: Friend[];
  traffic: Obstacle[];
}

export interface Friend {
  id: string;
  name: string;
  x: number;
  z: number;
  onScreen: boolean;
  /** direction towards an off-screen car: 0 = up, clockwise */
  angle: number;
  dist: number;
  /** state packets received from this player */
  packets: number;
  via: string;
}

interface Remote {
  info: PlayerInfo;
  visual: CarVisual | null;
  /** procedural stand-in while the detailed model loads (or if it cannot) */
  stand: THREE.Group | null;
  fade: number;
  /** a real state packet has arrived */
  live: boolean;
  label: THREE.Sprite;
  mic: THREE.Sprite;
  buf: { t: number; s: Snapshot }[];
  cur: Snapshot | null;
  removed: boolean;
  /** smoothed seconds between two snapshots */
  interval: number;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerpAngle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
const DRIFT_POLES = [
  [-90, -20],
  [-62, -20],
  [-90, 22],
  [-62, 22],
];

export class Engine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(58, 1, 0.1, 1200);
  private world: World;
  private car: CarVisual | null = null;
  private carToken = 0;
  readonly v = new Vehicle();
  private audio = new CarAudio();
  private smoke = new Smoke(1600);
  private skids = new Skids();
  private net: Net;
  private voice = new Voice(
    (d) => this.net.role && this.net.sendVoice(d),
    (t) => this.net.setVoiceTrack(t),
    (text) => this.notify(text),
  );
  private doorOpen = false;
  private remotes = new Map<string, Remote>();
  private hostAnchor: { pose: [number, number, number, number]; id: string } | null = null;
  private stateTimer = 0;
  private settings: Settings = getSettings();
  private unsub: () => void;
  private raf = 0;
  private last = performance.now();
  private time = 0;
  private mode: Mode = "menu";
  private paused = false;
  private disposed = false;

  private lights = false;
  private left = false;
  private right = false;
  private hazard = false;
  private signalArmed = false;
  private lastBlink = false;

  private kbThrottle = 0;
  private kbBrake = 0;
  private clutch = 0;
  private throttle = 0;
  private brake = 0;
  private handbrake = false;

  private camMode = 0;
  private camYaw = SPAWNS.mall.h;
  private userYaw = 0;
  private userPitch = 0.26;
  private camDist = 7.2;
  private camAvoid = 0;
  private lastDrag = -10;
  /** seconds driven since the camera was last rotated by hand */
  private driveSinceDrag = 0;
  private lastGear = 0;
  private arrowHeld = 0;
  private pointers = new Map<number, { x: number; y: number }>();

  private sensors = new Array(8).fill(999);
  private beepTimer = 0;
  private drift = { total: 0, combo: 0, mult: 1, time: 0, idle: 0, angle: 0, best: Number(localStorage.getItem("apex-drift-best") || 0), label: "" };
  private mission: (MissionState & { def: Mission }) | null = null;
  private missionGroup = new THREE.Group();
  private missionColliders: Collider[] = [];
  private targetMat = new THREE.MeshBasicMaterial({ color: 0xf2c230, transparent: true, opacity: 0.9, depthWrite: false });
  private targetFill = new THREE.MeshBasicMaterial({ color: 0xf2c230, transparent: true, opacity: 0.16, depthWrite: false });

  private toast: Hud["toast"] = null;
  private toastId = 0;
  private chat: Hud["chat"] = [];
  private chatId = 0;
  private loading = 0;
  private hudTimer = 0;
  private listeners = new Set<(h: Hud) => void>();
  private fps = 60;
  private frame = 0;
  private frameDt = 1 / 60;
  /** soft fill inside the cabin so that the dashboard stays readable after dark */
  private cabin = new THREE.PointLight(0xffe2c0, 0, 1.8, 1.6);

  // menu attract mode
  private demo = true;
  private hasDriven = false;
  private pilot = new Autopilot();
  private pad = new Pad();
  private traffic = new Traffic();
  private pendingPlace: Pose3 | null = null;
  private pendingMap: MapId | null = null;
  private shotIndex = 0;
  private shotTime = 0;
  private shotLength = 8;
  private shotHeading = 0;
  private shotInterior = false;
  private garageFocus: GarageFocus = "body";
  private failedCar: string | null = null;
  /** short camera move from a remembered pose (car space) to the live camera */
  private camBlend: { t: number; dur: number; pos: THREE.Vector3; quat: THREE.Quaternion; fov: number } | null = null;
  private fadeEl = document.createElement("div");
  private fade = 1;
  private onBump = new Set<number>();

  // overlay (mirrors + reversing camera screen)
  private overlayScene = new THREE.Scene();
  private overlayCam = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  private views: { cam: THREE.PerspectiveCamera; rt: THREE.WebGLRenderTarget; quad: THREE.Mesh; frame: THREE.Mesh }[] = [];
  private path: THREE.Mesh;
  private sideRings: THREE.Mesh[] = [];
  private width = 1;
  private height = 1;
  private cleanup: (() => void)[] = [];

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.autoClear = false;
    const canvas = this.renderer.domElement;
    canvas.style.display = "block";
    canvas.style.touchAction = "none";
    container.appendChild(canvas);
    this.fadeEl.style.cssText = "position:absolute;inset:0;background:#07090c;pointer-events:none;opacity:1";
    container.appendChild(this.fadeEl);

    this.world = new World(this.scene, this.renderer);
    this.scene.add(this.cabin, this.smoke.points, this.skids.mesh, this.missionGroup, this.traffic.group, this.pad.group);

    // mirrors: rear-view, left, right, reversing screen
    const specs: [number, number, number][] = [
      [30, 384, 120],
      [34, 256, 160],
      [34, 256, 160],
      [80, 400, 240],
    ];
    for (const [fov, w, h] of specs) {
      const cam = new THREE.PerspectiveCamera(fov, w / h, 0.15, 520);
      const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 2 });
      const geo = new THREE.PlaneGeometry(1, 1);
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); // mirrored image
      const quad = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: rt.texture, depthTest: false }));
      const frame = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x0c0d0f, depthTest: false, toneMapped: false }));
      frame.renderOrder = 0;
      quad.renderOrder = 1;
      this.overlayScene.add(frame, quad);
      this.views.push({ cam, rt, quad, frame });
    }
    this.views[3].cam.layers.enable(1);
    // thin dark rims of the side mirrors
    const ringCanvas = document.createElement("canvas");
    ringCanvas.width = 256;
    ringCanvas.height = 160;
    const rg = ringCanvas.getContext("2d")!;
    rg.fillStyle = "#0a0b0d";
    rg.beginPath();
    rg.rect(0, 0, 256, 160);
    rg.roundRect(8, 8, 240, 144, 34);
    rg.fill("evenodd");
    const ringTex = new THREE.CanvasTexture(ringCanvas);
    ringTex.colorSpace = THREE.SRGBColorSpace;
    const ringMat = new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, depthTest: false, toneMapped: false });
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ringMat);
      ring.renderOrder = 2;
      this.overlayScene.add(ring);
      this.sideRings.push(ring);
    }

    const pg = new THREE.BufferGeometry();
    pg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(2 * 26 * 18), 3));
    pg.setAttribute("color", new THREE.BufferAttribute(new Float32Array(2 * 26 * 18), 3));
    this.path = new THREE.Mesh(
      pg,
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }),
    );
    this.path.layers.set(1);
    this.path.frustumCulled = false;
    this.scene.add(this.path);

    this.net = new Net({
      onJoin: (p) => this.addRemote(p),
      onLook: (p) => {
        // same car: repaint and retune it in place, without flicker while a slider is dragged
        const r = this.remotes.get(p.id);
        if (r?.visual && r.info.car === p.car && r.info.name === p.name) {
          r.info = p;
          r.visual.setLook(remoteLook(p));
          return;
        }
        const prev = r && { live: r.live, buf: r.buf, cur: r.cur };
        this.removeRemote(p.id);
        this.addRemote(p, true);
        if (prev) Object.assign(this.remotes.get(p.id)!, prev);
      },
      onLeave: (id) => {
        const r = this.remotes.get(id);
        if (r) this.notify(`${r.info.name} покинул комнату`);
        this.removeRemote(id);
        this.voice.detach(id);
      },
      onVoice: (id, data, direct) => this.voice.receive(id, data, direct),
      onAudio: (id, stream) => this.voice.attach(id, stream),
      onHostPose: (host, hostId) => {
        this.hostAnchor = { pose: host, id: hostId };
      },
      onState: (id, s) => {
        const r = this.remotes.get(id);
        if (!r) return;
        // the first real packet replaces the parking spot the car was announced at
        if (!r.live) {
          r.live = true;
          r.buf.length = 0;
        }
        const last = r.buf[r.buf.length - 1];
        if (last) r.interval += (Math.min(0.4, this.time - last.t) - r.interval) * 0.1;
        r.buf.push({ t: this.time, s });
        if (r.buf.length > 30) r.buf.shift();
      },
      onChat: (name, text) => this.pushChat(name, text),
      onRoom: (time, map) => {
        const prev = this.settings.map;
        setSettings({ time, map });
        if (map !== prev) this.teleport(map);
      },
      onWelcome: (time, map, host, slot) => {
        setSettings({ time, map });
        this.spawnNear(host, slot);
      },
      onClosed: (reason) => {
        this.clearRemotes();
        this.notify(reason);
      },
      onStatus: (text) => this.notify(text),
      hostPose: () => {
        const p = this.demo ? (this.pendingPlace ?? this.spawnPose(this.settings.map)) : this.v;
        return [p.x, p.y, p.z, p.h];
      },
      room: () => ({ time: this.settings.time, map: this.settings.map }),
    });

    this.camera.layers.enable(2); // the live mirror glass
    this.audio.onPops = () => {
      const t = tuneOf(this.settings);
      if (t.tips || t.stage || this.settings.car === "supra") this.car?.backfire();
    };
    this.bindEvents(canvas);
    // a timer, not the frame loop: a tab in the background must keep sending its car
    this.stateTimer = window.setInterval(() => this.sendState(), 75);
    this.unsub = subscribeSettings(() => this.onSettings());
    this.applyQuality();
    this.world.setTime(this.settings.time);
    this.audio.volume = this.settings.volume;
    this.applySpec();
    const sp = SPAWNS[this.settings.map];
    this.v.place(sp.x, sp.y, sp.z, sp.h);
    this.pilot.update(0.001, 0, this.v, [], this.settings.maxSteer, false);
    this.shotHeading = this.v.h;
    this.traffic.clearAround(this.v.x, this.v.z);
    this.recenterCamera();
    this.applyViewOffset();
    this.audio.setLevel(0.22);
    void this.loadCar().then(() => this.preload());
    this.raf = requestAnimationFrame(this.loop);
    if (location.search.includes("debug")) (window as unknown as { __engine: Engine }).__engine = this;
  }

  // ------------------------------------------------------------- public API
  onHud(fn: (h: Hud) => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  setMode(m: Mode) {
    const prev = this.mode;
    if (prev === m) return;
    resetInput();
    this.audio.resume();
    if (m === "drive") {
      this.mode = m;
      this.camDist = 7.2;
      if (this.demo) this.leaveDemo();
      else {
        this.recenterCamera();
        if (this.pendingPlace) this.placeAt(this.pendingPlace);
      }
      this.pendingPlace = this.pendingMap = null;
      this.hasDriven = true;
    } else {
      this.blendCamera(m === "garage" ? 1.1 : 0.8);
      this.mode = m;
      // a running mission or a session in a network room keeps the real car where it is
      const keep = this.mission?.status === "run" || (!!this.net.role && this.hasDriven);
      if (!this.demo && !keep) this.enterDemo();
      if (m === "garage") {
        this.garageFocus = "body";
        this.userYaw = 2.45;
        this.userPitch = 0.2;
        this.camDist = 6.2;
        this.camYaw = this.v.h;
      } else {
        this.userYaw = 2.45;
        this.userPitch = 0.2;
        this.camDist = 7.5;
        this.camYaw = this.v.h;
        this.shotTime = 0;
        this.shotIndex = 0;
        this.shotHeading = this.v.h;
      }
      if (!this.demo) this.v.vx = this.v.vz = this.v.r = 0;
    }
    this.audio.setLevel(m === "drive" ? 1 : 0.22);
    this.applyViewOffset();
  }

  /** Pick where the next "drive" starts; null = take over the car on the move. */
  chooseLocation(map: MapId | null) {
    this.pendingMap = map;
    this.pendingPlace = map ? this.spawnPose(map) : null;
    if (map) setSettings({ map });
  }

  focusGarage(part: GarageFocus) {
    this.blendCamera(0.9);
    if (part === "interior" || this.garageFocus === "interior") this.fade = 0.9;
    this.garageFocus = part;
    const preset = { body: [2.45, 0.2, 6.2], wheels: [-Math.PI / 2 + 0.25, 0.08, 2.9], lights: [Math.PI - 0.55, 0.12, 4.2], interior: [0, 0.26, 6], engine: [0.55, 0.16, 5.4] }[part];
    [this.userYaw, this.userPitch, this.camDist] = preset;
    this.camYaw = this.v.h;
    this.lastDrag = this.time;
  }

  private enterDemo() {
    const { x, z, speed } = this.v;
    this.exitMission();
    this.demo = true;
    this.pilot.snapTo(x, z);
    this.pilot.speed = clamp(speed, 9, 17);
    this.pilot.update(0.001, this.time, this.v, [], this.settings.maxSteer, false);
    this.left = this.right = this.hazard = false;
    this.skids.clear();
    this.sensors.fill(999);
    this.drift.combo = 0;
    // the car had to jump to the route: cover the cut
    if (Math.hypot(this.v.x - x, this.v.z - z) > 4) {
      this.fade = 1;
      this.camBlend = null;
    }
  }

  private leaveDemo() {
    const v = this.v;
    this.demo = false;
    if (this.pendingPlace) {
      this.fade = 1;
      return this.placeAt(this.pendingPlace);
    }
    // hand over on the move: same place, same speed, a matching gear
    const speed = this.pilot.speed;
    const moving = speed > 1;
    v.selector = moving ? "D" : "P";
    v.autoGear = speed > 14 ? 3 : speed > 7 ? 2 : 1;
    v.gear = this.settings.transmission === "manual" ? (speed > 14 ? 3 : speed > 6 ? 2 : moving ? 1 : 0) : 0;
    v.engineOn = true;
    v.engineW = (v.rpm * Math.PI) / 30;
    this.blendCamera(0.6);
    const blend = this.camBlend;
    this.recenterCamera();
    this.camBlend = blend;
    this.lights = this.settings.time !== "day";
  }

  private blendCamera(dur: number) {
    const inv = new THREE.Matrix4().compose(
      new THREE.Vector3(this.v.x, this.v.y, this.v.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(this.v.slopePitch, this.v.h, 0, "YXZ")),
      new THREE.Vector3(1, 1, 1),
    ).invert();
    this.camBlend = { t: 0, dur, pos: this.camera.position.clone().applyMatrix4(inv), quat: this.camera.quaternion.clone(), fov: this.camera.fov };
  }

  private placeAt(p: Pose3) {
    this.v.place(p.x, p.y, p.z, p.h);
    this.traffic.clearAround(p.x, p.z);
    this.recenterCamera();
    this.skids.clear();
  }

  /** Warm the model cache so that swapping cars in the carousel is instant. */
  private async preload() {
    for (const id of CAR_IDS) {
      if (this.disposed) return;
      // the heavy files are only fetched on demand on the phone preset
      if (this.settings.quality === "phone" && (id === "concept" || id === "supra" || id === "porsche911")) continue;
      await getTemplate(id).catch(() => {});
    }
  }

  /** Put the chase camera straight behind the boot. */
  private recenterCamera() {
    this.camBlend = null;
    this.camYaw = this.v.h;
    this.userYaw = 0;
    this.userPitch = 0.26;
    this.camAvoid = 0;
    this.driveSinceDrag = 0;
    // in the menu and garage the showcase rotation starts a few seconds later
    this.lastDrag = this.time;
  }

  setPaused(p: boolean) {
    this.paused = p;
    if (p) resetInput();
  }

  notify(text: string) {
    this.toast = { id: ++this.toastId, text };
  }

  shift(dir: 1 | -1) {
    if (this.settings.transmission === "manual") this.setGear(clamp(this.v.gear + dir, -1, this.v.spec.manual.length));
    else {
      const order: Selector[] = ["P", "R", "N", "D"];
      this.setSelector(order[clamp(order.indexOf(this.v.selector) + dir, 0, 3)]);
    }
  }

  setSelector(s: Selector) {
    if (s === this.v.selector) return;
    if ((s === "P" || s === "R" || s === "D") && this.v.speed > 2.5) {
      const wrongWay = s === "P" || (s === "R" ? this.v.forwardSpeed > 0 : this.v.forwardSpeed < 0);
      if (wrongWay) return this.notify("Сначала остановитесь");
    }
    this.v.selector = s;
    this.audio.beep(420, 0.04, 0.1);
  }

  setGear(g: number) {
    if (g === this.v.gear) return;
    if (this.clutch < 0.6) {
      this.audio.beep(90, 0.18, 0.2);
      return this.notify("Выжмите сцепление, чтобы переключить передачу");
    }
    if (g === -1 && this.v.forwardSpeed > 2) return this.notify("Нельзя включить заднюю на ходу");
    this.v.gear = g;
    this.audio.beep(320, 0.04, 0.12);
  }

  toggleEngine() {
    this.audio.resume();
    if (this.v.engineOn) return this.v.stopEngine();
    if (this.settings.transmission === "manual") {
      if (this.v.gear !== 0 && this.clutch < 0.8) return this.notify("Выжмите сцепление или включите N");
    } else if (this.v.selector !== "P" && this.v.selector !== "N") return this.notify("Переведите селектор в P или N");
    this.v.startEngine();
  }

  toggleLights() {
    this.lights = !this.lights;
    this.audio.beep(900, 0.03, 0.08);
  }
  toggleSignal(side: "left" | "right") {
    this.hazard = false;
    const on = side === "left" ? !this.left : !this.right;
    this.left = side === "left" && on;
    this.right = side === "right" && on;
    this.signalArmed = false;
  }
  toggleHazard() {
    this.hazard = !this.hazard;
    this.left = this.right = false;
  }
  setVoiceMode(mode: VoiceMode) {
    void this.voice.setMode(mode);
  }

  talk(held: boolean) {
    this.voice.setHeld(held);
  }

  toggleMute() {
    this.voice.setMuted(!this.voice.muted);
  }

  toggleDoor() {
    if (!this.car?.hasDoor) return;
    if (!this.doorOpen && this.mode !== "garage" && this.v.speed > 1) return this.notify("Сначала остановитесь");
    this.doorOpen = !this.doorOpen;
    this.audio.beep(this.doorOpen ? 320 : 180, 0.08, 0.14);
  }

  /** Put the car into the right-hand lane of the nearest road. */
  toRoad() {
    if (this.demo) return;
    if (this.mission) this.exitMission();
    const v = this.v;
    let best = { d: Infinity, x: 0, z: 0, h: 0 };
    for (const r of ROADS) {
      const along = clamp(r.axis === "x" ? v.x : v.z, r.from + 8, r.to - 8);
      const x = r.axis === "x" ? along : r.at;
      const z = r.axis === "x" ? r.at : along;
      const d = Math.hypot(x - v.x, z - v.z);
      if (d >= best.d) continue;
      const options = r.axis === "x" ? [Math.PI / 2, -Math.PI / 2] : [0, Math.PI];
      const h = options.sort((a, b) => Math.cos(b - v.h) - Math.cos(a - v.h))[0];
      best = { d, x: x + (Math.cos(h) * r.width) / 4, z: z - (Math.sin(h) * r.width) / 4, h };
    }
    this.placeAt({ x: best.x, y: 0, z: best.z, h: best.h });
    this.fade = 0.8;
    this.notify("Машина на дороге");
  }

  cycleCamera() {
    this.camMode = (this.camMode + 1) % CAMERAS.length;
    this.userYaw = 0;
    this.userPitch = 0.26;
  }

  resetCar() {
    if (this.mission) return this.startMission(this.mission.id);
    this.teleport(this.settings.map);
  }

  /** Jump to a location (in the menu it becomes the starting point). */
  teleport(map: MapId) {
    if (this.demo) {
      this.pendingPlace = this.spawnPose(map);
      this.pendingMap = map;
    } else {
      if (this.mission) this.exitMission();
      this.placeAt(this.spawnPose(map));
      this.fade = 0.8;
    }
  }

  private spawnPose(map: MapId): Pose3 {
    const s = SPAWNS[map];
    let x: number = s.x;
    let z: number = s.z;
    // avoid landing on top of another player
    for (let i = 0; i < 8; i++) {
      const busy = [...this.remotes.values()].some((r) => r.cur && Math.hypot(r.cur[0] - x, r.cur[2] - z) < 3);
      if (!busy) break;
      // step sideways or backwards, whichever keeps us on the same lane
      const along = map === "garage" ? [-5.5, 0] : [Math.sin(s.h) * 6, Math.cos(s.h) * 6];
      x += along[0];
      z += along[1];
    }
    return { x, y: s.y, z, h: s.h };
  }

  private spawnNear(host: [number, number, number, number], slot: number) {
    const [hx, hy, hz, hh] = host;
    const rx = Math.cos(hh);
    const rz = -Math.sin(hh);
    const fx = -Math.sin(hh);
    const fz = -Math.cos(hh);
    const offsets: [number, number][] = [];
    for (const f of [0, -6, 6, -12]) for (const s of [4.5, -4.5, 8, -8, 0]) if (f || s) offsets.push([f, s]);
    let free = 0;
    for (const [f, s] of offsets) {
      const x = hx + fx * f + rx * s;
      const z = hz + fz * f + rz * s;
      if (Math.abs(heightAt(x, z, hy) - hy) > 0.3) continue;
      const parts = carParts(x, z, hh, hy);
      if (this.world.colliders.near(x, z, 6).some((c) => parts.some((p) => hitTest(p, c)))) continue;
      if (++free < slot) continue;
      const pose = { x, y: hy, z, h: hh };
      if (this.demo) this.pendingPlace = pose;
      else this.placeAt(pose);
      return;
    }
    this.teleport(this.settings.map);
  }

  // ------------------------------------------------------------- multiplayer
  private me() {
    const s = this.settings;
    return { name: s.nickname.trim().slice(0, 18) || "Водитель", car: s.car, paint: s.paint, roof: s.roof, tune: tuneOf(s) };
  }

  async hostRoom() {
    this.exitMission();
    this.leaveRoom();
    this.hasDriven = !this.demo;
    const code = await this.net.host(this.me());
    this.teleport(this.settings.map);
    return code;
  }

  async joinRoom(code: string) {
    this.exitMission();
    this.leaveRoom();
    this.hasDriven = !this.demo;
    await this.net.join(code, this.me());
  }

  leaveRoom() {
    this.net.close();
    this.clearRemotes();
    this.hostAnchor = null;
    this.chat = [];
  }

  kick(id: string) {
    this.net.kick(id);
  }

  sendChat(text: string) {
    const t = text.trim().slice(0, 160);
    if (!t || !this.net.role) return;
    this.net.sendChat(t);
    this.pushChat(this.me().name, t);
  }

  private pushChat(name: string, text: string) {
    this.chat = [...this.chat.slice(-30), { id: ++this.chatId, name: String(name).slice(0, 18), text: String(text).slice(0, 160) }];
  }

  private sendState() {
    if (!this.net.role || this.disposed) return;
    const snap = this.snapshot();
    // in the menu the car the others see is the parked one, not the camera autopilot
    if (this.demo) {
      const p = this.pendingPlace ?? this.spawnPose(this.settings.map);
      [snap[0], snap[1], snap[2], snap[3]] = [p.x, p.y, p.z, p.h];
      snap[4] = snap[5] = snap[8] = snap[9] = snap[10] = snap[11] = snap[15] = 0;
      snap[12] = 0;
    }
    const me = this.me();
    this.net.sendState({ x: snap[0], y: snap[1], z: snap[2], yaw: snap[3], speed: snap[8], steer: snap[4], carId: me.car, color: me.paint, tuning: me.tune, lights: snap[12], s: snap });
  }

  /** Where a car is shown before its first packet: beside the host, 4.5 m to the right. */
  private parkingSpot(id: string): Snapshot {
    const host = this.net.role === "client" ? this.hostAnchor : null;
    let pose: [number, number, number, number];
    if (host) {
      const live = this.remotes.get(host.id);
      pose = live?.live && live.cur ? [live.cur[0], live.cur[1], live.cur[2], live.cur[3]] : host.pose;
    } else {
      const p = this.demo ? (this.pendingPlace ?? this.spawnPose(this.settings.map)) : this.v;
      pose = [p.x, p.y, p.z, p.h];
    }
    let [x, , z, h] = pose.map((n) => (Number.isFinite(n) ? n : 0));
    let y = 0;
    if (host?.id === id) y = pose[1] || 0;
    else {
      x += Math.cos(h) * 4.5;
      z -= Math.sin(h) * 4.5;
    }
    return [x, y, z, h, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0];
  }

  private addRemote(info: PlayerInfo, silent = false) {
    const label = textSprite(info.name, 384, 80, "#fff", "rgba(10,120,190,0.92)");
    const mic = textSprite("🎤", 96, 96, "#fff", "rgba(34,164,71,0.92)");
    mic.scale.set(0.5, 0.5, 1);
    mic.visible = false;
    // readable through walls and other cars
    for (const s of [label, mic]) {
      s.material.depthTest = false;
      s.renderOrder = 20;
    }
    // a visible body at once; the detailed model fades in over it when it has arrived
    const stand = proceduralCar(info.paint);
    stand.rotation.order = "YXZ";
    stand.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.material = (m.material as THREE.Material).clone();
    });
    const start = this.parkingSpot(info.id);
    stand.position.set(start[0], start[1], start[2]);
    stand.rotation.y = start[3];
    this.scene.add(label, mic, stand);
    const r: Remote = { info, visual: null, stand, fade: 1, live: false, label, mic, buf: [{ t: this.time, s: start }], cur: start, removed: false, interval: 0.075 };
    this.remotes.set(info.id, r);
    void createCar(isCarId(info.car) ? info.car : "ferrari", remoteLook(info))
      .then((v) => {
        if (r.removed || this.disposed) return v.dispose();
        r.visual = v;
        v.root.rotation.order = "YXZ";
        const s = r.cur ?? start;
        v.root.position.set(s[0], s[1], s[2]);
        v.root.rotation.y = s[3];
        this.scene.add(v.root);
      })
      .catch((e) => console.error(`[GLB] remote car ${info.car}`, e));
    if (!silent) this.notify(`${info.name} в комнате`);
  }

  private dropStand(r: Remote) {
    r.stand?.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) (m.material as THREE.Material).dispose();
    });
    r.stand?.removeFromParent();
    r.stand = null;
  }

  /** Teleport beside another player. */
  goToFriend(id: string) {
    const s = this.remotes.get(id)?.cur;
    if (!s) return;
    this.spawnNear([s[0], s[1], s[2], s[3]], 1);
    this.fade = 0.8;
  }

  private removeRemote(id: string) {
    const r = this.remotes.get(id);
    if (!r) return;
    r.removed = true;
    r.visual?.dispose();
    this.dropStand(r);
    r.label.removeFromParent();
    r.mic.removeFromParent();
    this.remotes.delete(id);
  }

  private clearRemotes() {
    [...this.remotes.keys()].forEach((id) => this.removeRemote(id));
  }

  // ------------------------------------------------------------- missions
  startMission(id: number) {
    const def = MISSIONS.find((m) => m.id === id);
    if (!def) return;
    if (this.net.role) return this.notify("Испытания доступны вне сетевой комнаты");
    this.exitMission();
    this.mission = { def, id, title: def.title, brief: def.brief, status: "run", time: 0, hold: 0, message: "", stars: 0, distance: 0, angle: 0 };
    const g = this.missionGroup;
    for (const c of def.cars) {
      const car = proceduralCar(c.color);
      car.position.set(c.x, c.y, c.z);
      car.rotation.y = c.h;
      g.add(car);
      this.missionColliders.push(box(c.x, c.z, 0.98, 2.28, c.h, c.y, c.y + 1.5));
    }
    const coneGeo = new THREE.ConeGeometry(0.2, 0.62, 14);
    const orange = new THREE.MeshStandardMaterial({ color: 0xe8601c, roughness: 0.6 });
    const baseGeo = new THREE.BoxGeometry(0.42, 0.06, 0.42);
    const bandGeo = new THREE.CylinderGeometry(0.095, 0.125, 0.12, 14);
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.5 });
    for (const c of def.cones) {
      const cone = new THREE.Mesh(coneGeo, orange);
      cone.position.set(c.x, c.y + 0.34, c.z);
      cone.castShadow = true;
      const base = new THREE.Mesh(baseGeo, orange);
      base.position.set(c.x, c.y + 0.03, c.z);
      const band = new THREE.Mesh(bandGeo, white);
      band.position.set(c.x, c.y + 0.36, c.z);
      g.add(cone, base, band);
      this.missionColliders.push(circle(c.x, c.z, 0.2, c.y, c.y + 0.7));
    }
    const t = def.target;
    const tg = new THREE.Group();
    tg.position.set(t.x, t.y + 0.025, t.z);
    tg.rotation.y = t.h;
    const plane = (w: number, l: number, x: number, z: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0, z);
      tg.add(m);
    };
    plane(t.w, t.l, 0, 0, this.targetFill);
    plane(0.12, t.l, -t.w / 2, 0, this.targetMat);
    plane(0.12, t.l, t.w / 2, 0, this.targetMat);
    plane(t.w, 0.12, 0, -t.l / 2, this.targetMat);
    plane(t.w, 0.12, 0, t.l / 2, this.targetMat);
    const tri = new THREE.Mesh(new THREE.CircleGeometry(0.55, 3), this.targetMat);
    tri.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    tri.position.set(0, 0.004, -t.l / 4);
    tg.add(tri);
    g.add(tg);
    const sp = def.spawn;
    this.demo = false;
    this.placeAt(sp);
  }

  exitMission() {
    this.mission = null;
    this.missionColliders = [];
    this.missionGroup.clear();
  }

  private updateMission(dt: number) {
    const m = this.mission;
    if (!m || m.status !== "run") return;
    m.time += dt;
    const t = m.def.target;
    const v = this.v;
    m.distance = Math.hypot(v.x - t.x, v.z - t.z);
    let err = Math.atan2(Math.sin(v.h - t.h), Math.cos(v.h - t.h));
    if (!m.def.strictHeading && Math.abs(err) > Math.PI / 2) err -= Math.sign(err) * Math.PI;
    m.angle = (Math.abs(err) * 180) / Math.PI;
    const c = Math.cos(t.h);
    const s = Math.sin(t.h);
    let inside = Math.abs(v.y - t.y) < 0.3;
    for (const [f, r] of [
      [2.22, -0.97],
      [2.22, 0.97],
      [-2.24, -0.97],
      [-2.24, 0.97],
    ]) {
      const px = v.x - Math.sin(v.h) * f + Math.cos(v.h) * r - t.x;
      const pz = v.z - Math.cos(v.h) * f - Math.sin(v.h) * r - t.z;
      if (Math.abs(px * c - pz * s) > t.w / 2 || Math.abs(px * s + pz * c) > t.l / 2) inside = false;
    }
    const secured = this.settings.transmission === "auto" ? v.selector === "P" || this.handbrake : this.handbrake;
    const ok = inside && m.angle < 8;
    const color = ok ? 0x2faa55 : 0xf2c230;
    this.targetMat.color.set(color);
    this.targetFill.color.set(color);
    m.message = !inside
      ? "Заведите весь кузов в разметку"
      : m.angle >= 8
        ? `Выровняйте машину: отклонение ${m.angle.toFixed(0)}°`
        : v.speed > 0.1
          ? "Остановитесь"
          : !secured
            ? this.settings.transmission === "auto"
              ? "Включите P или затяните ручник"
              : "Затяните ручник"
            : "Фиксируем…";
    if (ok && v.speed <= 0.1 && secured) {
      m.hold += dt;
      if (m.hold > 1.2) {
        m.status = "success";
        m.stars = m.time <= m.def.par ? 3 : m.time <= m.def.par * 1.6 ? 2 : 1;
        m.message = `Припарковано за ${m.time.toFixed(1)} с`;
        const key = "apex-stars-" + m.id;
        localStorage.setItem(key, String(Math.max(m.stars, Number(localStorage.getItem(key) || 0))));
        [660, 880, 1320].forEach((f, i) => setTimeout(() => this.audio.beep(f, 0.18, 0.15), i * 130));
      }
    } else m.hold = 0;
  }

  // ------------------------------------------------------------- events
  private bindEvents(canvas: HTMLCanvasElement) {
    const on = <T extends Event>(t: EventTarget, type: string, fn: (e: T) => void, opts?: AddEventListenerOptions) => {
      t.addEventListener(type, fn as EventListener, opts);
      this.cleanup.push(() => t.removeEventListener(type, fn as EventListener, opts));
    };
    on<KeyboardEvent>(window, "keydown", (e) => {
      const el = e.target as HTMLElement;
      // the door also opens in the garage
      if (e.code === "KeyO" && !e.repeat && this.mode === "garage" && el.tagName !== "INPUT") return this.toggleDoor();
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || this.mode !== "drive" || this.paused) return;
      if (e.code.startsWith("Arrow") || e.code === "Space" || e.code === "Backspace") e.preventDefault();
      keys.add(e.code);
      this.audio.resume();
      if (e.repeat) return;
      const manual = this.settings.transmission === "manual";
      switch (e.code) {
        case "KeyE":
          this.shift(1);
          break;
        case "KeyQ":
          this.shift(-1);
          break;
        case "KeyR":
          if (manual) this.setGear(-1);
          else this.setSelector("R");
          break;
        case "KeyN":
          if (manual) this.setGear(0);
          else this.setSelector("N");
          break;
        case "KeyF":
          if (!manual) this.setSelector("D");
          break;
        case "KeyP":
          if (!manual) this.setSelector("P");
          break;
        case "KeyI":
          this.toggleEngine();
          break;
        case "KeyL":
          this.toggleLights();
          break;
        case "KeyZ":
          this.toggleSignal("left");
          break;
        case "KeyC":
          this.toggleSignal("right");
          break;
        case "KeyX":
          this.toggleHazard();
          break;
        case "KeyB":
          this.cycleCamera();
          break;
        case "KeyV":
          this.voice.setHeld(true);
          break;
        case "KeyO":
          this.toggleDoor();
          break;
        case "KeyM":
          setSettings({ transmission: manual ? "auto" : "manual" });
          break;
        case "KeyG":
          setSettings({ drift: !this.settings.drift });
          break;
        case "KeyK":
          setSettings({ touch: !this.settings.touch });
          break;
        case "Backspace":
          this.resetCar();
          break;
        default:
          if (manual && /^Digit[1-6]$/.test(e.code) && Number(e.code.slice(5)) <= this.v.spec.manual.length) this.setGear(Number(e.code.slice(5)));
      }
    });
    on<KeyboardEvent>(window, "keyup", (e) => {
      keys.delete(e.code);
      if (e.code === "KeyV") this.voice.setHeld(false);
    });
    on(window, "blur", () => this.voice.setHeld(false));
    on(window, "blur", () => resetInput());
    // tell the room we are leaving when the tab is closed
    on(window, "pagehide", () => this.leaveRoom());
    on(window, "pointerdown", () => this.audio.resume());

    on<PointerEvent>(canvas, "pointerdown", (e) => {
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      canvas.setPointerCapture(e.pointerId);
    });
    on<PointerEvent>(canvas, "pointermove", (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      if (this.pointers.size === 1) {
        this.userYaw -= (e.clientX - p.x) * 0.006;
        this.userPitch = clamp(this.userPitch + (e.clientY - p.y) * 0.004, 0.03, 1.3);
      } else {
        const other = [...this.pointers.entries()].find(([id]) => id !== e.pointerId)![1];
        const before = Math.hypot(p.x - other.x, p.y - other.y);
        const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        this.camDist = clamp(this.camDist * (before / Math.max(1, after)), this.mode === "garage" ? 2.4 : 4, 16);
      }
      p.x = e.clientX;
      p.y = e.clientY;
      this.lastDrag = this.time;
      this.driveSinceDrag = 0;
    });
    const up = (e: PointerEvent) => this.pointers.delete(e.pointerId);
    on(canvas, "pointerup", up);
    on(canvas, "pointercancel", up);
    on<WheelEvent>(
      canvas,
      "wheel",
      (e) => {
        e.preventDefault();
        this.camDist = clamp(this.camDist + e.deltaY * 0.006, this.mode === "garage" ? 2.4 : 4, 16);
      },
      { passive: false },
    );
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.container);
    this.cleanup.push(() => ro.disconnect());
  }

  private onSettings() {
    const prev = this.settings;
    const s = getSettings();
    this.settings = s;
    if (s.quality !== prev.quality) this.applyQuality();
    if (s.time !== prev.time) this.world.setTime(s.time);
    if (s.volume !== prev.volume) this.audio.setVolume(s.volume);
    const looks = s.paint !== prev.paint || s.roof !== prev.roof || s.tunes !== prev.tunes;
    if (s.car !== prev.car) {
      this.applySpec();
      if (this.mode === "drive") this.recenterCamera();
      void this.loadCar();
    } else if (looks) {
      this.car?.setLook(lookOf(s));
      const a = tuneOf(prev);
      const b = tuneOf(s);
      if (a.stage !== b.stage || a.tips !== b.tips || a.angle !== b.angle || a.tyre !== b.tyre || a.brakeBias !== b.brakeBias) this.applySpec();
    }
    if (s.car !== prev.car || looks || s.nickname !== prev.nickname) {
      if (this.net.role) this.net.sendLook(this.me());
    }
    if (this.net.role === "host" && (s.time !== prev.time || s.map !== prev.map)) {
      this.net.sendRoom(s.time, s.map);
    }
    if (s.transmission !== prev.transmission) {
      const v = this.v;
      if (s.transmission === "manual") v.gear = v.selector === "D" ? Math.min(v.spec.manual.length, v.autoGear) : v.selector === "R" ? -1 : 0;
      else {
        v.selector = v.gear > 0 ? "D" : v.gear < 0 ? "R" : v.speed < 0.5 ? "P" : "N";
        v.autoGear = Math.max(1, v.gear);
      }
      if (!v.engineOn) v.startEngine();
      if (!this.demo) this.notify(s.transmission === "manual" ? "МКПП: сцепление — Shift / левая педаль" : "АКПП включена");
    }
    if (s.drift !== prev.drift) this.notify(s.drift ? "Drift Mode: стабилизация отключена" : "Grip Mode: максимальное сцепление");
  }

  private applySpec() {
    const spec = tunedSpec(CAR_SPECS[this.settings.car], tuneOf(this.settings));
    this.v.setSpec(spec);
    this.audio.setProfile(spec.sound, spec.redline);
  }

  private async loadCar() {
    const token = ++this.carToken;
    this.loading = 0.02;
    // the previous car leaves the podium at once, not when the new file has arrived
    if (this.car) this.car.root.visible = false;
    const id = this.settings.car;
    let car: CarVisual;
    try {
      car = await createCar(id, lookOf(this.settings), (p) => {
        if (token === this.carToken) this.loading = Math.min(0.98, p);
      });
    } catch (e) {
      console.error(`[GLB ${id}] ${e instanceof Error ? e.message : String(e)}`, e);
      if (token === this.carToken && !this.disposed) {
        this.loading = 1;
        this.notify("Не удалось загрузить модель — выберите машину ещё раз");
        this.failedCar = id;
      }
      return;
    }
    if (token !== this.carToken || this.disposed) return car.dispose();
    this.failedCar = null;
    this.car?.dispose();
    this.car = car;
    this.doorOpen = false;
    car.setLook(lookOf(this.settings));
    car.root.rotation.order = "YXZ";
    this.scene.add(car.root);
    this.loading = 1;
  }

  /** Clicking the card of a car whose file failed tries again. */
  retryCar() {
    if (this.failedCar === this.settings.car) void this.loadCar();
  }

  /** Blip for the garage: exhaust pop and flames. */
  revTest() {
    this.audio.resume();
    this.audio.shiftPop(1);
    this.car?.backfire();
    window.setTimeout(() => this.car?.backfire(), 220);
  }

  private applyQuality() {
    const q = this.settings.quality;
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(q === "phone" ? Math.min(dpr, 1.25) : q === "high" ? Math.min(dpr, 1.5) : Math.min(Math.max(dpr, 1.5), 2));
    this.world.setQuality(q);
    this.resize();
  }

  private resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.applyViewOffset();
    this.overlayCam.right = w;
    this.overlayCam.top = h;
    this.overlayCam.updateProjectionMatrix();
  }

  private applyViewOffset() {
    const w = this.width;
    const h = this.height;
    // keep the car clear of the menu: above the carousel, left of the garage panel
    if (this.mode === "garage" && w > 640) this.camera.setViewOffset(w, h, w * 0.14, h * 0.08, w, h);
    else if (this.mode === "menu") this.camera.setViewOffset(w, h, 0, h * 0.09, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------- loop
  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const raw = (now - this.last) / 1000;
    // cap at ~60 FPS on the phone preset to save battery
    if (this.settings.quality === "phone" && raw < 1 / 65) return;
    this.last = now;
    const dt = Math.min(raw, 1 / 20);
    this.fps += (1 / Math.max(raw, 0.001) - this.fps) * 0.05;
    this.time += dt;
    this.frameDt = dt;
    this.frame++;

    const driving = this.mode === "drive";
    this.traffic.enabled = !this.net.role;
    const friends: Obstacle[] = [];
    this.remotes.forEach((r) => r.cur && friends.push({ x: r.cur[0], z: r.cur[2] }));
    this.traffic.update(dt, this.time, [this.v, ...friends], this.settings.time !== "day");
    if (this.demo) this.autopilot(dt, friends, this.mode === "garage");
    // for the first moments after "drive" the autopilot holds the line unless the player reacts
    else if (driving && this.camBlend && !this.hasInput()) this.autopilot(dt, friends, false);
    // in a network room the world keeps running while a menu is open
    else if (driving && (!this.paused || this.net.role)) this.simulate(dt);
    this.pad.update(dt, this.v, this.demo && this.mode === "garage" && this.pilot.speed < 1.5);
    this.updateCarVisual();
    this.updateRemotes();
    this.updateEffects(dt);
    this.updateCamera(dt);
    const inCabin = (this.mode === "drive" && this.camMode === 1) || this.shotInterior;
    this.cabin.intensity = !inCabin ? 0 : this.settings.time === "night" ? 0.5 : this.settings.time === "evening" ? 0.35 : 0;
    if (inCabin && this.car) this.cabin.position.copy(this.local(this.car.eye.x + 0.35, this.car.eye.y + 0.02, this.car.eye.z - 0.1));
    this.updateFade(dt);
    this.updateAudio();
    this.render();

    this.hudTimer += dt;
    if (this.hudTimer >= 0.05) {
      this.hudTimer = 0;
      this.emit();
    }
  };

  private autopilot(dt: number, friends: Obstacle[], park: boolean) {
    // on hand-over the pilot continues with the speed it already has
    this.pilot.update(dt, this.time, this.v, [...this.traffic.positions(), ...friends], this.settings.maxSteer, park);
    this.throttle = this.pilot.speed > 0.5 ? 0.22 : 0;
    this.brake = 0;
  }

  private hasInput() {
    const t = touchInput;
    return keys.size > 0 || t.throttle > 0 || t.brake > 0 || t.steering || t.arrowLeft || t.arrowRight || t.handbrake;
  }

  private updateFade(dt: number) {
    this.fade = Math.max(0, this.fade - dt * (this.loading < 1 && this.demo && !this.car ? 0 : 2.6));
    this.fadeEl.style.opacity = String(Math.min(1, this.fade));
  }

  private readControls(dt: number) {
    const k = (a: string, b?: string) => keys.has(a) || (!!b && keys.has(b));
    const approach = (v: number, t: number, up: number, down: number) => (t > v ? Math.min(t, v + up * dt) : Math.max(t, v - down * dt));
    this.kbThrottle = approach(this.kbThrottle, k("KeyW", "ArrowUp") ? 1 : 0, 3.5, 6);
    this.kbBrake = approach(this.kbBrake, k("KeyS", "ArrowDown") ? 1 : 0, 3.5, 8);
    this.throttle = Math.max(this.kbThrottle, touchInput.throttle);
    this.brake = Math.max(this.kbBrake, touchInput.brake);
    this.handbrake = k("Space") || touchInput.handbrake;

    const clutchTarget = k("ShiftLeft", "ShiftRight") ? 1 : touchInput.clutch;
    // releasing with throttle is progressive; dumping it without gas stalls the engine
    this.clutch = approach(this.clutch, clutchTarget, 12, this.throttle > 0.15 ? 1.1 : 3);

    const keyDir = (k("KeyD", "ArrowRight") ? 1 : 0) - (k("KeyA", "ArrowLeft") ? 1 : 0);
    const arrows = this.settings.touch && this.settings.controls === "arrows";
    const padDir = arrows ? (touchInput.arrowRight ? 1 : 0) - (touchInput.arrowLeft ? 1 : 0) : 0;
    const dir = keyDir || padDir;
    this.arrowHeld = padDir ? this.arrowHeld + dt : 0;
    const speed = this.v.speed;
    let target = 0;
    let rate = 1.6 + Math.min(speed, 15) * 0.09;
    if (dir !== 0) {
      target = dir * (this.settings.drift ? 1 : 1 / (1 + Math.max(0, speed - 5) * 0.06));
      rate = this.settings.drift ? 2.6 : 1.35;
      // the angle builds up gently on a tap and faster the longer an arrow is held
      if (!keyDir) rate = (this.settings.drift ? 3 : 1.7) * (0.45 + 0.55 * Math.min(1, this.arrowHeld / 0.45));
      if (Math.sign(this.v.steer) !== dir) rate *= 1.8;
    } else if (arrows) {
      // released ◀ ▶ buttons: the wheel returns to centre, quicker in drift
      rate = this.settings.drift ? 4.5 : 2.2;
    } else if (touchInput.steering) {
      target = touchInput.steer;
      rate = 7;
    } else if (speed < 0.5) rate = 0.9;
    return {
      steerTarget: target,
      steerRate: rate,
      throttle: this.throttle,
      brake: this.brake,
      clutch: this.clutch,
      handbrake: this.handbrake,
    };
  }

  private colliders(): Collider[] {
    const v = this.v;
    const near = (c: Collider) => {
      const r = c.type === "circle" ? c.r : c.hw + c.hl;
      return Math.abs(c.x - v.x) < r + 7 && Math.abs(c.z - v.z) < r + 7;
    };
    return [...this.world.colliders.near(v.x, v.z, 9), ...this.missionColliders].filter(near);
  }

  private remoteBoxes() {
    const out: { b: Box; vx: number; vz: number }[] = [];
    this.remotes.forEach((r) => {
      const s = r.cur;
      if (!s || !r.live) return;
      const vx = -Math.sin(s[3]) * s[8];
      const vz = -Math.cos(s[3]) * s[8];
      for (const b of carParts(s[0], s[2], s[3], s[1])) out.push({ b, vx, vz });
    });
    return out;
  }

  private simulate(dt: number) {
    const v = this.v;
    const c = this.readControls(dt);
    const angle = tuneOf(this.settings).angle;
    v.step(dt, c, angle ? { ...this.settings, maxSteer: this.settings.maxSteer + angle } : this.settings);
    if (v.stalledEvent) {
      v.stalledEvent = false;
      this.notify("Двигатель заглох — выжмите сцепление и запустите (I)");
      this.audio.thud(0.5);
    }

    // ground, ramps and slopes
    const fx = v.fwdX;
    const fz = v.fwdZ;
    const hf = heightAt(v.x + fx * AXLE_F, v.z + fz * AXLE_F, v.y);
    const hr = heightAt(v.x - fx * AXLE_R, v.z - fz * AXLE_R, v.y);
    const targetY = hr + ((hf - hr) * AXLE_R) / WHEELBASE;
    v.y += (targetY - v.y) * Math.min(1, dt * 22);
    v.slopePitch = Math.atan2(hf - hr, WHEELBASE);

    // collisions
    const list = this.colliders();
    const others = [...this.remoteBoxes(), ...this.traffic.boxes(v.x, v.z)];
    let touched = false;
    let impact = 0;
    const resolve = (part: Box, c2: Collider, ovx: number, ovz: number, share: number) => {
      const hit = hitTest(part, c2);
      if (!hit) return;
      touched = true;
      const push = hit.depth * share + 0.001;
      v.x += hit.nx * push;
      v.z += hit.nz * push;
      part.x += hit.nx * push;
      part.z += hit.nz * push;
      const vn = (v.vx - ovx) * hit.nx + (v.vz - ovz) * hit.nz;
      if (vn < 0) {
        v.vx -= 1.2 * vn * hit.nx;
        v.vz -= 1.2 * vn * hit.nz;
        impact = Math.max(impact, -vn);
        // yaw kick based on the point of contact
        const lx = (c2.x - v.x) * fx + (c2.z - v.z) * fz;
        const side = hit.nx * Math.cos(v.h) - hit.nz * Math.sin(v.h);
        v.r = v.r * 0.7 - clamp(lx, -2, 2) * side * -vn * 0.05;
      }
    };
    for (let iter = 0; iter < 2; iter++) {
      for (const part of carParts(v.x, v.z, v.h, v.y)) {
        for (const col of list) resolve(part, col, 0, 0, 1);
        for (const o of others) resolve(part, o.b, o.vx, o.vz, 0.5);
      }
    }
    if (impact > 0.5) {
      this.audio.thud(impact);
      v.bump(Math.min(0.5, impact * 0.08));
      navigator.vibrate?.(Math.min(90, impact * 20));
    }
    if (touched && this.mission?.status === "run") {
      this.mission.status = "fail";
      this.mission.message = "Касание препятствия! Проверяйте зеркала и парктроник.";
      this.audio.beep(180, 0.5, 0.2);
    }
    // speed bumps kick each axle as it rolls over them
    SPEED_BUMPS.forEach((b, i) => {
      [AXLE_F, -AXLE_R].forEach((axle, k) => {
        const px = v.x + fx * axle;
        const pz = v.z + fz * axle;
        const on = Math.abs(b.axis === "x" ? px - b.x : pz - b.z) < 0.4 && Math.abs(b.axis === "x" ? pz - b.z : px - b.x) < b.width / 2;
        const key = i * 2 + k;
        if (on && !this.onBump.has(key) && v.speed > 1) {
          this.onBump.add(key);
          v.bump(Math.min(0.35, 0.05 + v.speed * 0.018));
          this.audio.thud(Math.min(1.6, v.speed * 0.12));
        } else if (!on) this.onBump.delete(key);
      });
    });

    // safety net
    if (Math.abs(v.x) > 455 || v.z < -455 || v.z > 290 || !Number.isFinite(v.x)) this.resetCar();

    // self-cancelling indicators
    if ((this.left && v.steer < -0.25) || (this.right && v.steer > 0.25)) this.signalArmed = true;
    if (this.signalArmed && Math.abs(v.steer) < 0.05 && v.speed > 2) {
      this.left = this.right = false;
      this.signalArmed = false;
    }

    this.updateSensors(list, others, dt);
    this.updateDrift(dt, impact);
    this.updateMission(dt);
  }

  private updateSensors(list: Collider[], others: { b: Box }[], dt: number) {
    const v = this.v;
    const fx = v.fwdX;
    const fz = v.fwdZ;
    const rx = Math.cos(v.h);
    const rz = -Math.sin(v.h);
    // [forward, right, dirForward, dirRight]
    const rays = [
      [2.05, -0.85, 0.707, -0.707],
      [2.22, -0.35, 1, 0],
      [2.22, 0.35, 1, 0],
      [2.05, 0.85, 0.707, 0.707],
      [-2.08, -0.85, -0.707, -0.707],
      [-2.26, -0.35, -1, 0],
      [-2.26, 0.35, -1, 0],
      [-2.08, 0.85, -0.707, 0.707],
    ];
    const all = [...list, ...others.map((o) => o.b)];
    let min = 999;
    rays.forEach(([f, r, df, dr], i) => {
      const ox = v.x + fx * f + rx * r;
      const oz = v.z + fz * f + rz * r;
      let best = 2.5;
      for (const c of all) {
        if (c.y1 - c.y0 < 0.25) continue; // lawns and other flat things
        if (i >= 4 && c.type === "circle" && c.r <= 0.31 && c.y1 - c.y0 > 1) continue; // thin trunks
        best = Math.min(best, rayCast(ox, oz, fx * df + rx * dr, fz * df + rz * dr, v.y + 0.2, c));
      }
      this.sensors[i] = best >= 2.5 ? 999 : Math.round(best * 100);
      const rearGear = this.settings.transmission === "auto" ? v.selector === "R" : v.gear === -1;
      const relevant = rearGear ? i >= 4 : v.forwardSpeed > 0.15 ? i < 4 : v.forwardSpeed < -0.15 ? i >= 4 : false;
      if (relevant) min = Math.min(min, this.sensors[i]);
    });
    this.beepTimer -= dt;
    if (min < 150 && v.speed < 5 && this.beepTimer <= 0) {
      this.audio.beep(min < 35 ? 1900 : 1500, min < 35 ? 0.11 : 0.06, 0.09);
      this.beepTimer = min < 35 ? 0.11 : 0.1 + min / 250;
    }
  }

  private updateDrift(dt: number, impact: number) {
    const d = this.drift;
    const v = this.v;
    const angle = (Math.abs(v.beta) * 180) / Math.PI;
    d.angle = angle;
    const drifting = this.settings.drift && angle > 14 && angle < 105 && v.speed > 5 && v.forwardSpeed > 0;
    if (impact > 1.5 && d.combo > 0) {
      d.combo = 0;
      d.time = 0;
      this.notify("Удар — комбо сгорело");
      return;
    }
    if (drifting) {
      d.idle = 0;
      d.time += dt;
      let mult = 1 + Math.min(3, Math.floor(d.time / 2.5));
      d.label = "Дрифт";
      if (Math.hypot(v.x - ROUNDABOUT.x, v.z - ROUNDABOUT.z) < ROUNDABOUT.outer) {
        mult += 1;
        d.label = "Дрифт по кольцу";
      } else if (DRIFT_POLES.some(([x, z]) => Math.hypot(v.x - x, v.z - z) < 9.5)) {
        mult += 1;
        d.label = "Вокруг столба";
      }
      if ([...this.remotes.values()].some((r) => r.cur && r.cur[9] > 0.3 && Math.hypot(r.cur[0] - v.x, r.cur[2] - v.z) < 10)) {
        mult *= 2;
        d.label = "Парный дрифт";
      }
      d.mult = mult;
      d.combo += dt * v.speed * angle * 0.11 * mult;
    } else if (d.combo > 0) {
      d.idle += dt;
      if (d.idle > 1.4) {
        const gained = Math.round(d.combo);
        d.total += gained;
        if (gained > d.best) {
          d.best = gained;
          localStorage.setItem("apex-drift-best", String(gained));
        }
        d.combo = 0;
        d.time = 0;
        d.mult = 1;
      }
    }
  }

  private lampState(): LampState {
    const blink = this.time % 0.76 < 0.38;
    const reverse = this.settings.transmission === "auto" ? this.v.selector === "R" : this.v.gear === -1;
    return {
      head: this.demo ? this.settings.time !== "day" : this.lights,
      brake: (this.mode === "drive" || this.demo) && this.v.braking,
      reverse: this.mode === "drive" && reverse,
      left: blink && (this.left || this.hazard),
      right: blink && (this.right || this.hazard),
    };
  }

  private updateCarVisual() {
    const car = this.car;
    const v = this.v;
    this.world.update(new THREE.Vector3(v.x, v.y, v.z), this.camera.position, this.time);
    if (!car) return;
    car.root.position.set(v.x, v.y, v.z);
    car.root.rotation.set(v.slopePitch, v.h, 0);
    car.setPose({
      steer: v.steer,
      delta: v.delta,
      spinF: v.wheelSpinF,
      spinR: v.wheelSpinR,
      roll: v.roll,
      pitch: v.pitch,
      heave: v.heave,
      rideHeight: this.settings.rideHeight,
      camber: this.settings.camber,
      dt: this.frameDt,
    });
    if (this.doorOpen && v.speed > 3 && this.mode !== "garage") this.doorOpen = false;
    car.setDoor(this.doorOpen);
    car.setLamps(this.lampState(), this.settings.time !== "day");
    car.setCockpit((this.mode === "drive" && this.camMode === 1) || (this.mode !== "drive" && this.shotInterior));
  }

  private snapshot(): Snapshot {
    const v = this.v;
    const l = this.lampState();
    const flags =
      (l.head ? FLAG.head : 0) |
      (l.brake ? FLAG.brake : 0) |
      (l.reverse ? FLAG.reverse : 0) |
      (this.left || this.hazard ? FLAG.left : 0) |
      (this.right || this.hazard ? FLAG.right : 0) |
      (this.hornOn() ? FLAG.horn : 0) |
      (this.doorOpen ? FLAG.door : 0) |
      (this.voice.talking ? FLAG.talk : 0);
    const r = (n: number) => Math.round(n * 1000) / 1000;
    return [v.x, v.y, v.z, v.h, v.steer, v.delta, v.wheelSpinF % 6283, v.wheelSpinR % 6283, v.forwardSpeed, v.rearSlip, v.pitch, v.roll, flags, this.settings.rideHeight, this.settings.camber, v.slopePitch].map(r);
  }

  private updateRemotes() {
    this.remotes.forEach((r) => {
      // render slightly in the past; relayed (slower, jittery) streams need a longer delay
      const renderT = this.time - clamp(r.interval * 2.2, 0.11, 0.3);
      const buf = r.buf;
      if (!buf.length) return;
      while (buf.length > 2 && buf[1].t <= renderT) buf.shift();
      const a = buf[0];
      const b = buf[1] ?? a;
      const t = b.t > a.t ? clamp((renderT - a.t) / (b.t - a.t), 0, 1.25) : 1;
      const s = b.s.map((val, i) => {
        if (i === 12) return val;
        if (i === 3) return lerpAngle(a.s[i], val, t);
        if ((i === 6 || i === 7) && Math.abs(val - a.s[i]) > 1000) return val;
        return a.s[i] + (val - a.s[i]) * t;
      });
      r.cur = s;
      const car = r.visual;
      // the name tag keeps a readable size at any distance
      const far = clamp(Math.hypot(s[0] - this.camera.position.x, s[2] - this.camera.position.z) / 11, 1, 9);
      r.label.scale.set(2.2 * far, 0.46 * far, 1);
      r.label.position.set(s[0], s[1] + 2.1 + (far - 1) * 0.25, s[2]);
      if (r.stand) {
        r.stand.position.set(s[0], s[1], s[2]);
        r.stand.rotation.set(0, s[3], 0);
        if (car) {
          r.fade -= this.frameDt / 0.6;
          if (r.fade <= 0) this.dropStand(r);
          else
            r.stand.traverse((o) => {
              const m = o as THREE.Mesh;
              if (!m.isMesh) return;
              const mat = m.material as THREE.Material;
              mat.transparent = true;
              mat.depthWrite = false;
              mat.opacity = r.fade;
            });
        }
      }
      r.mic.visible = this.voice.speaking(r.info.id) || !!(s[12] & FLAG.talk);
      r.mic.position.set(s[0], s[1] + 2.65, s[2]);
      if (!car) return;
      car.root.visible = true;
      car.root.position.set(s[0], s[1], s[2]);
      car.root.rotation.set(s[15] || 0, s[3], 0);
      car.setPose({ steer: s[4], delta: s[5], spinF: s[6], spinR: s[7], pitch: s[10], roll: s[11], heave: 0, rideHeight: s[13], camber: s[14], dt: this.frameDt });
      const f = s[12];
      car.setDoor(!!(f & FLAG.door));
      const blink = this.time % 0.76 < 0.38;
      car.setLamps(
        {
          head: !!(f & FLAG.head),
          brake: !!(f & FLAG.brake),
          reverse: !!(f & FLAG.reverse),
          left: blink && !!(f & FLAG.left),
          right: blink && !!(f & FLAG.right),
        },
        this.settings.time !== "day",
      );
    });
  }

  private tyreFx(key: string, x: number, y: number, z: number, h: number, slip: number, vx: number, vz: number, drift: boolean, track = 0.8, sx = 0, sz = 0) {
    const fx = -Math.sin(h);
    const fz = -Math.cos(h);
    const rx = Math.cos(h);
    const rz = -Math.sin(h);
    for (const side of [-1, 1]) {
      // contact patch of the rear tyre, inside its arch
      const wx = x - fx * AXLE_R + rx * side * track;
      const wz = z - fz * AXLE_R + rz * side * track;
      this.skids.track(key + side, wx, y, wz, slip > 0.25);
      if (slip > 0.3 && Math.random() < (drift ? 0.95 : 0.3)) {
        // the cloud is flung out of the arch and dragged along the direction of the slide
        this.smoke.emit(wx - fx * 0.1, y, wz - fz * 0.1, vx, vz, slip * (drift ? 0.9 : 0.35), sx + rx * side * 0.7, sz + rz * side * 0.7);
        if (drift && slip > 0.55) this.smoke.emit(wx + fx * 0.25, y, wz + fz * 0.25, vx * 0.5, vz * 0.5, slip * 0.5, sx + rx * side, sz + rz * side);
      }
    }
  }

  private updateEffects(dt: number) {
    const v = this.v;
    if (this.mode === "drive" && !this.demo) {
      const forward = v.forwardSpeed;
      this.tyreFx("me", v.x, v.y, v.z, v.h, v.rearSlip, v.vx, v.vz, this.settings.drift, this.car?.rearTrack, (v.vx - v.fwdX * forward) * 0.6, (v.vz - v.fwdZ * forward) * 0.6);
    }
    this.remotes.forEach((r) => {
      const s = r.cur;
      if (s) this.tyreFx(r.info.id, s[0], s[1], s[2], s[3], s[9], -Math.sin(s[3]) * s[8], -Math.cos(s[3]) * s[8], s[9] > 0.3, r.visual?.rearTrack);
    });
    this.smoke.setViewport(this.height * this.renderer.getPixelRatio(), this.settings.time === "night" ? 0.35 : this.settings.time === "evening" ? 0.8 : 1);
    this.smoke.update(dt);
  }

  private hornOn() {
    return this.mode === "drive" && (keys.has("KeyH") || touchInput.horn);
  }

  private updateAudio() {
    const v = this.v;
    let remote = 0;
    this.remotes.forEach((r) => {
      if (r.cur && r.cur[12] & FLAG.horn) remote = Math.max(remote, clamp(1 - Math.hypot(r.cur[0] - v.x, r.cur[2] - v.z) / 70, 0, 1));
    });
    const drive = this.mode === "drive" && (!this.paused || !!this.net.role);
    const squeal = drive ? Math.max(v.rearSlip, v.frontSlip * 0.6) : 0;
    this.audio.update(v.rpm, this.throttle, v.engineOn && (drive || this.demo), squeal, this.hornOn(), remote);
    const gear = this.settings.transmission === "manual" ? v.gear : v.selector === "D" ? v.autoGear : 0;
    if (gear !== 0) {
      if (this.lastGear !== 0 && gear !== this.lastGear && drive && v.engineOn) this.audio.shiftPop(0.55 + this.throttle * 0.45);
      this.lastGear = gear;
    }
    const blinking = this.left || this.right || this.hazard;
    const phase = this.time % 0.76 < 0.38;
    if (blinking && drive && phase !== this.lastBlink) this.audio.beep(phase ? 2100 : 1600, 0.015, 0.05);
    this.lastBlink = phase;
  }

  private local(x: number, y: number, z: number) {
    return new THREE.Vector3(x, y, z).applyEuler(new THREE.Euler(this.v.slopePitch, this.v.h, 0, "YXZ")).add(new THREE.Vector3(this.v.x, this.v.y, this.v.z));
  }

  private updateCamera(dt: number) {
    const v = this.v;
    const cam = this.camera;
    const interiorFocus = this.mode === "garage" && this.garageFocus === "interior";
    const mode = this.mode === "drive" ? this.camMode : 0;
    let fov = 58;
    this.shotInterior = false;
    cam.layers.disable(1);
    this.renderer.domElement.style.transform = mode === 3 ? "scaleX(-1)" : "";

    if (this.mode === "menu" && this.demo) {
      this.cinematicCamera(dt);
      fov = cam.userData.shotFov as number;
    } else if (interiorFocus) {
      const e = this.car?.eye ?? new THREE.Vector3(-0.35, 1.13, 0.22);
      const side = e.x > 0 ? -1 : 1;
      cam.position.copy(this.local(e.x + 0.34 * side, e.y + this.settings.rideHeight + v.heave + 0.06, e.z + 0.2));
      cam.rotation.set(v.slopePitch - 0.3 - (this.userPitch - 0.26) * 0.7, v.h + 0.22 * side + this.userYaw, 0, "YXZ");
      cam.near = 0.05;
      fov = 72;
      this.shotInterior = true;
    } else if (mode === 0) {
      let heading = v.h;
      if (this.mode === "drive") {
        if (this.settings.drift && v.speed > 6 && v.forwardSpeed > 0) heading = lerpAngle(v.h, Math.atan2(-v.vx, -v.vz), 0.6);
        // after a manual look around, swing back behind the boot after 1.5 s of driving
        if (this.pointers.size) this.driveSinceDrag = 0;
        else if (v.speed > 1) this.driveSinceDrag += dt;
        if (this.driveSinceDrag > 1.5 && v.speed > 1) {
          this.userYaw += (Math.round(this.userYaw / (Math.PI * 2)) * Math.PI * 2 - this.userYaw) * Math.min(1, dt * 5);
          this.userPitch += (0.26 - this.userPitch) * Math.min(1, dt * 4);
        }
        this.camYaw = lerpAngle(this.camYaw, heading, Math.min(1, dt * (this.settings.drift ? 3 : 4.5)));
      } else {
        this.camYaw = v.h;
        if (this.time - this.lastDrag > 4 && this.garageFocus === "body") this.userYaw += dt * 0.12;
      }

      const wanted = this.camYaw + this.userYaw;
      const ceil = ceilingAt(v.x, v.z, v.y);
      const narrow = cam.aspect < 1 ? 1.35 : 1;
      let dist = this.camDist * narrow;
      if (ceil !== Infinity) dist = Math.min(dist, 6.5);
      const target = new THREE.Vector3(v.x, v.y + 0.95, v.z);
      if (this.mode === "garage") {
        if (this.garageFocus === "wheels") target.copy(this.local(-0.8, 0.42, -1.15));
        else if (this.garageFocus === "lights") target.copy(this.local(-0.45, 0.65, -1.9));
      }
      const nearby = this.world.colliders.near(v.x, v.z, Math.min(20, dist + 4));
      let horiz = Math.cos(this.userPitch) * dist;
      let cy = target.y + Math.sin(this.userPitch) * dist + 0.25;
      if (ceil !== Infinity) cy = Math.min(cy, ceil - 0.2);

      // Never closer than MIN_CAM to the car: swing aside or climb over obstacles instead
      // of being pushed into the boot.
      const MIN_CAM = this.mode === "garage" ? Math.min(4.4, this.camDist * 0.9) : 4.4;
      const GAP = 0.35;
      const clear = (yaw: number) => {
        let free = Infinity;
        const dx = Math.sin(yaw);
        const dz = Math.cos(yaw);
        for (const c of nearby) {
          if (c.type !== "box" || c.y1 - c.y0 < 0.9 || cy > c.y1 + 0.35 || c.y1 < v.y + 0.5 || c.y0 > cy) continue;
          free = Math.min(free, rayCast(v.x, v.z, dx, dz, clamp(cy, c.y0, c.y1), c) - GAP);
        }
        return free;
      };
      const need = Math.min(horiz, MIN_CAM);
      let avoid = 0;
      if (clear(wanted) < need) {
        search: for (let step = 0.2; step <= Math.PI; step += 0.2) {
          for (const sign of [1, -1]) {
            if (clear(wanted + step * sign) >= need) {
              avoid = step * sign;
              break search;
            }
          }
        }
      }
      this.camAvoid = lerpAngle(this.camAvoid, avoid, Math.min(1, dt * 7));
      const yaw = wanted + this.camAvoid;
      const free = clear(yaw);
      if (free < horiz) horiz = Math.max(Math.min(free, horiz), 1.6);
      if (horiz < MIN_CAM) {
        // still boxed in (or mid-swing): rise to keep the distance
        cy = Math.max(cy, target.y + Math.sqrt(MIN_CAM * MIN_CAM - horiz * horiz));
        if (ceil !== Infinity && cy > ceil - 0.2) {
          cy = ceil - 0.2;
          horiz = Math.max(horiz, Math.sqrt(Math.max(0, MIN_CAM * MIN_CAM - (cy - target.y) ** 2)));
        }
      }
      cam.position.set(target.x + Math.sin(yaw) * horiz, Math.max(cy, v.y + (this.mode === "garage" ? 0.45 : 0.9)), target.z + Math.cos(yaw) * horiz);
      cam.lookAt(target);
      cam.near = 0.2;
    } else if (mode === 1) {
      const e = this.car?.eye ?? new THREE.Vector3(-0.35, 1.13, 0.22);
      const eye = this.local(e.x, e.y + this.settings.rideHeight + v.heave, e.z);
      cam.position.copy(eye);
      if (this.time - this.lastDrag > 1.5 && !this.pointers.size) {
        this.userYaw *= 1 - Math.min(1, dt * 4);
        this.userPitch += (0.26 - this.userPitch) * Math.min(1, dt * 4);
      }
      cam.rotation.set(v.slopePitch + v.pitch - 0.1 - (this.userPitch - 0.26) * 0.7, v.h + this.userYaw, v.roll, "YXZ");
      cam.near = 0.06;
      fov = 70;
    } else if (mode === 2) {
      cam.position.copy(this.local(0, 1.18 + this.settings.rideHeight + v.heave, -0.55));
      cam.rotation.set(v.slopePitch + v.pitch - 0.1, v.h + this.userYaw * 0.3, v.roll, "YXZ");
      cam.near = 0.1;
      fov = 66;
    } else {
      cam.position.copy(this.local(0, 1.12, 2.42));
      cam.rotation.set(v.slopePitch - 0.5, v.h + Math.PI, 0, "YXZ");
      cam.near = 0.1;
      cam.layers.enable(1);
      fov = 80;
    }
    const blend = this.camBlend;
    if (blend) {
      blend.t += dt / blend.dur;
      if (blend.t >= 1) this.camBlend = null;
      else {
        const e = blend.t * blend.t * (3 - 2 * blend.t);
        const from = this.local(blend.pos.x, blend.pos.y, blend.pos.z);
        cam.position.lerpVectors(from, cam.position.clone(), e);
        cam.quaternion.slerpQuaternions(blend.quat, cam.quaternion.clone(), e);
        fov = blend.fov + (fov - blend.fov) * e;
      }
    }
    if (cam.fov !== fov || cam.near !== cam.userData.near) {
      cam.fov = fov;
      cam.userData.near = cam.near;
      cam.updateProjectionMatrix();
    }
  }

  /** Four shots that follow the autopilot car, changing every 7–9 seconds. */
  private cinematicCamera(dt: number) {
    const v = this.v;
    const cam = this.camera;
    const eye = this.car?.eye ?? new THREE.Vector3(-0.35, 1.13, 0.22);
    this.shotTime += dt;
    if (this.shotTime >= this.shotLength) {
      this.shotTime = 0;
      this.shotIndex = (this.shotIndex + 1) % SHOT_COUNT;
      this.shotLength = 7 + Math.random() * 2;
    }
    const t = this.shotTime / this.shotLength;
    const previous = shot((this.shotIndex + SHOT_COUNT - 1) % SHOT_COUNT, 1, eye);
    let s = shot(this.shotIndex, t, eye);
    const BLEND = 1.7;
    // exterior shots swing into each other; going in or out of the cabin dips through dark
    if (!s.interior && !previous.interior && this.shotTime < BLEND) s = blendShots(previous, s, this.shotTime / BLEND);
    else if (s.interior || previous.interior) {
      if (this.shotTime < 0.35) this.fade = Math.max(this.fade, 1 - this.shotTime / 0.35);
    }
    const next = shot((this.shotIndex + 1) % SHOT_COUNT, 0, eye);
    if (s.interior !== next.interior) this.fade = Math.max(this.fade, 1 - (this.shotLength - this.shotTime) / 0.35);

    this.shotHeading = lerpAngle(this.shotHeading, v.h, Math.min(1, dt * (s.interior ? 30 : 3.5)));
    const heading = s.interior ? v.h : this.shotHeading;
    const narrow = !s.interior && cam.aspect < 1 ? 1.4 : 1;
    const car = new THREE.Vector3(v.x, v.y, v.z);
    const up = new THREE.Vector3(0, 1, 0);
    const lift = s.interior ? this.settings.rideHeight + v.heave : 0;
    cam.position.set(s.pos.x * narrow, s.pos.y + lift, s.pos.z * narrow).applyAxisAngle(up, heading).add(car);
    cam.lookAt(s.look.clone().applyAxisAngle(up, heading).add(car).setY(v.y + s.look.y + lift));
    cam.near = s.interior ? 0.05 : 0.2;
    cam.userData.shotFov = s.fov;
    this.shotInterior = s.interior;
  }

  private updatePath() {
    const v = this.v;
    const pos = this.path.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.path.geometry.attributes.color as THREE.BufferAttribute;
    let x = v.x - v.fwdX * AXLE_R;
    let z = v.z - v.fwdZ * AXLE_R;
    let h = v.h;
    const curv = -Math.tan(v.delta) / WHEELBASE;
    const pts: [number, number][][] = [[], []];
    for (let i = 0; i <= 26; i++) {
      const fx = -Math.sin(h);
      const fz = -Math.cos(h);
      const rx = Math.cos(h);
      const rz = -Math.sin(h);
      [-1, 1].forEach((s, k) => pts[k].push([x - fx * 0.8 + rx * s * 1.0, z - fz * 0.8 + rz * s * 1.0]));
      x -= fx * 0.2;
      z -= fz * 0.2;
      h -= curv * 0.2;
    }
    let n = 0;
    const color = new THREE.Color();
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i < 26; i++) {
        const [ax, az] = pts[k][i];
        const [bx, bz] = pts[k][i + 1];
        const len = Math.hypot(bx - ax, bz - az) || 1;
        const ox = (-(bz - az) / len) * 0.035;
        const oz = ((bx - ax) / len) * 0.035;
        color.set(i < 5 ? 0xe0342b : i < 13 ? 0xf2c230 : 0x35b45a);
        const y = v.y + 0.04;
        for (const [px, pz] of [
          [ax + ox, az + oz],
          [ax - ox, az - oz],
          [bx + ox, bz + oz],
          [ax - ox, az - oz],
          [bx - ox, bz - oz],
          [bx + ox, bz + oz],
        ]) {
          pos.setXYZ(n, px, y, pz);
          col.setXYZ(n, color.r, color.g, color.b);
          n++;
        }
      }
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
  }

  private render() {
    const r = this.renderer;
    const v = this.v;
    const reverse = this.mode === "drive" && (this.settings.transmission === "auto" ? v.selector === "R" : v.gear === -1);
    this.path.visible = reverse;
    if (reverse) this.updatePath();

    const cockpit = this.mode === "drive" && this.camMode === 1;
    const pip = reverse && this.camMode !== 3;
    const W = this.width;
    const H = this.height;
    const active = [cockpit, cockpit, cockpit, pip];

    const mw = clamp(W * 0.24, 150, 360);
    const sw = clamp(W * 0.17, 110, 260);
    const small = H < 500;
    const screen = hudLayout({ width: W, height: H, touch: this.settings.touch, manual: this.settings.transmission === "manual", camera: this.camMode, arrows: this.settings.controls === "arrows" }).pip;
    const rects = [
      [W / 2, H - (small ? 40 : 56) - (mw * 0.31) / 2, mw, mw * 0.31],
      [12 + sw / 2, H * 0.47, sw, sw * 0.625],
      [W - 12 - sw / 2, H * 0.47, sw, sw * 0.625],
      [W / 2, H - screen.top - screen.height / 2, screen.width, screen.height],
    ];

    const mirrorCams: [THREE.Vector3, number, number][] = [
      [this.local(0, 1.25, 2.5), v.h + Math.PI, -0.05],
      [this.local(-1.22, 1.02, -0.5), v.h + Math.PI - 0.2, -0.1],
      [this.local(1.22, 1.02, -0.5), v.h + Math.PI + 0.2, -0.1],
      [this.local(0, 1.12, 2.42), v.h + Math.PI, -0.52],
    ];
    const low = this.settings.quality === "phone";
    // the rear-view picture goes onto the car's own mirror, not onto a floating window
    // the garage interior view has a working mirror too
    const garageMirror = this.mode === "garage" && this.shotInterior;
    const inCar = !!this.car?.setMirror(cockpit || garageMirror ? this.views[0].rt.texture : null);
    this.sideRings.forEach((ring, i) => {
      ring.visible = active[i + 1];
      const [x, y, w, h] = rects[i + 1];
      ring.position.set(x, y, 0);
      ring.scale.set(w + 8, h + 8, 1);
    });
    this.views.forEach((view, i) => {
      view.quad.visible = active[i] && !(i === 0 && inCar);
      // side mirrors have their own rounded rim
      view.frame.visible = view.quad.visible && i !== 1 && i !== 2;
      if (!active[i] && !(i === 0 && garageMirror && inCar)) return;
      const [x, y, w, h] = rects[i];
      view.quad.position.set(x, y, 0);
      view.quad.scale.set(w, h, 1);
      view.frame.position.set(x, y, 0);
      view.frame.scale.set(w + 6, h + 6, 1);
      // on phones refresh one mirror per frame
      if (low && i < 3 && this.frame % 3 !== i) return;
      const [p, yaw, pitch] = mirrorCams[i];
      view.cam.position.copy(p);
      view.cam.rotation.set(v.slopePitch + pitch, yaw, 0, "YXZ");
      const shadows = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false;
      r.setRenderTarget(view.rt);
      r.clear();
      r.render(this.scene, view.cam);
      r.shadowMap.autoUpdate = shadows;
    });
    r.setRenderTarget(null);
    r.clear();
    r.render(this.scene, this.camera);
    if (active.some(Boolean)) {
      r.clearDepth();
      r.render(this.overlayScene, this.overlayCam);
    }
  }

  private friendMarks(): Friend[] {
    const out: Friend[] = [];
    const v = new THREE.Vector3();
    this.camera.updateMatrixWorld();
    this.remotes.forEach((r) => {
      const s = r.cur;
      if (!s) return;
      // direction in view space: +x right, +y up, -z ahead
      v.set(s[0], s[1] + 1, s[2]).applyMatrix4(this.camera.matrixWorldInverse);
      const behind = v.z > 0;
      const angle = Math.atan2(v.x, behind ? -Math.abs(v.z) : v.y);
      v.applyMatrix4(this.camera.projectionMatrix);
      const onScreen = !behind && Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95;
      const stat = this.net.stats.get(r.info.id);
      out.push({ id: r.info.id, name: r.info.name, x: s[0], z: s[2], onScreen, angle, dist: Math.hypot(s[0] - this.v.x, s[2] - this.v.z), packets: stat?.count ?? 0, via: stat?.via ?? "" });
    });
    return out;
  }

  private emit() {
    const v = this.v;
    const manual = this.settings.transmission === "manual";
    const hud: Hud = {
      speed: v.speed * 3.6,
      rpm: v.engineOn ? v.rpm : 0,
      gear: v.gearLabel(manual),
      selector: v.selector,
      manualGear: v.gear,
      clutch: this.clutch,
      throttle: this.throttle,
      brake: this.brake,
      engineOn: v.engineOn,
      handbrake: this.handbrake,
      lights: this.lights,
      left: this.left,
      right: this.right,
      hazard: this.hazard,
      blink: this.time % 0.76 < 0.38,
      steer: v.steer,
      camera: this.camMode,
      sensors: [...this.sensors],
      drift: { total: this.drift.total, combo: this.drift.combo, mult: this.drift.mult, angle: this.drift.angle, best: this.drift.best, label: this.drift.label },
      mission: this.mission ? { ...this.mission } : null,
      toast: this.toast,
      loading: this.loading,
      room: { role: this.net.role, code: this.net.code, players: [...this.net.players.values()], status: this.net.status, transport: this.net.transport, broker: this.net.broker },
      door: this.car?.hasDoor ? this.doorOpen : null,
      voice: { mode: this.voice.mode, muted: this.voice.muted, talking: this.voice.talking },
      chat: this.chat,
      fps: Math.round(this.fps),
      demo: this.demo,
      pending: this.pendingMap,
      pos: { x: v.x, z: v.z, h: v.h },
      friends: this.friendMarks(),
      traffic: this.traffic.positions(),
    };
    this.listeners.forEach((l) => l(hud));
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.unsub();
    this.cleanup.forEach((f) => f());
    clearInterval(this.stateTimer);
    this.net.dispose();
    this.voice.dispose();
    this.audio.dispose();
    this.views.forEach((v) => v.rt.dispose());
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.fadeEl.remove();
  }
}
