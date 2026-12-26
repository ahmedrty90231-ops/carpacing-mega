import { useSyncExternalStore } from "react";
import { cleanTune, type Tune } from "./tuning";

export type Quality = "phone" | "high" | "ultra";
export type TimeOfDay = "day" | "evening" | "night";
export type CarId = "ferrari" | "concept" | "priora" | "m5" | "cls63" | "supra" | "porsche911";
export const CAR_IDS: CarId[] = ["ferrari", "priora", "m5", "cls63", "supra", "porsche911", "concept"];
export const isCarId = (v: unknown): v is CarId => CAR_IDS.includes(v as CarId);
export type RoofType = "coupe" | "cabrio";
export type Transmission = "auto" | "manual";
export type MapId = "mall" | "drift" | "garage" | "embankment" | "port" | "center";
const MAP_IDS: MapId[] = ["mall", "drift", "garage", "embankment", "port", "center"];
export type ControlScheme = "wheel" | "arrows";

/** Factory body colour of every car. */
export const DEFAULT_PAINT: Record<CarId, string> = {
  ferrari: "#b30f17", // Rosso Corsa
  m5: "#12589f", // Marina Bay Blue
  priora: "#d6dade", // factory light silver
  cls63: "#3b3f45", // graphite
  concept: "#c3ccd4", // light metallic
  supra: "#e9e9e4", // super white
  porsche911: "#f2c500", // racing yellow
};

export interface Settings {
  theme: "light" | "dark";
  quality: Quality;
  transmission: Transmission;
  drift: boolean;
  touch: boolean;
  controls: ControlScheme;
  volume: number;
  nickname: string;
  time: TimeOfDay;
  map: MapId;
  car: CarId;
  /** body colour of the selected car */
  paint: string;
  /** body colour remembered per car */
  paints: Partial<Record<CarId, string>>;
  maxSteer: number; // degrees
  stiffness: number; // 0.5..2
  rideHeight: number; // metres offset
  camber: number; // degrees
  roof: RoofType; // Ferrari only
  /** body kit, interior, wheels and engine of every car */
  tunes: Partial<Record<CarId, Tune>>;
  voice: "off" | "ptt" | "open";
  /** one-time repair of saves with a black Priora has run */
  prioraSilver: boolean;
  /** ride height and camber remembered per car */
  setups: Partial<Record<CarId, { rideHeight: number; camber: number; stiffness?: number }>>;
}

const isTouch = typeof window !== "undefined" && ("ontouchstart" in window || navigator.maxTouchPoints > 0);

const DEFAULTS: Settings = {
  theme: "light",
  quality: isTouch ? "phone" : "high",
  transmission: "auto",
  drift: false,
  touch: isTouch,
  controls: "wheel",
  volume: 0.7,
  nickname: "Водитель",
  time: "day",
  map: "mall",
  car: "ferrari",
  paint: DEFAULT_PAINT.ferrari,
  paints: {},
  maxSteer: 40,
  stiffness: 1,
  rideHeight: 0,
  camber: 1,
  roof: "coupe",
  tunes: {},
  voice: "off",
  prioraSilver: false,
  setups: {},
};

const KEY = "apex-parking-settings-v1";

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const stored = JSON.parse(raw);
      const saved: Settings = { ...DEFAULTS, ...stored };
      saved.voice = "off"; // the microphone is only opened on request
      if (!stored.prioraSilver) {
        const c = saved.paints?.priora;
        if (c && parseInt(c.slice(1), 16) >> 16 < 0x40) delete saved.paints.priora;
        if (saved.car === "priora") saved.paint = saved.paints?.priora ?? DEFAULT_PAINT.priora;
        saved.prioraSilver = true;
      }
      if (!isCarId(saved.car)) saved.car = DEFAULTS.car;
      if (saved.controls !== "arrows") saved.controls = "wheel";
      if (!MAP_IDS.includes(saved.map)) saved.map = "mall";
      if (!stored.paints) {
        // saves from before per-car colours: keep a custom colour, replace the old shared default
        const custom = stored.paint && stored.paint !== "#a3121a";
        saved.paint = custom ? stored.paint : DEFAULT_PAINT[saved.car];
        saved.paints = custom ? { [saved.car]: stored.paint } : {};
      }
      return saved;
    }
  } catch {
    /* storage unavailable */
  }
  return { ...DEFAULTS };
}

let current: Settings = load();
const listeners = new Set<() => void>();

export const getSettings = () => current;

export function setSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  // a colour picked in the garage belongs to the current car only
  if (patch.paint && !patch.car) current.paints = { ...current.paints, [current.car]: patch.paint };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}

export const tuneOf = (s: Settings, car: CarId = s.car): Tune => cleanTune(s.tunes?.[car]);

export function setTune(patch: Partial<Tune>) {
  setSettings({ tunes: { ...current.tunes, [current.car]: { ...tuneOf(current), ...patch } } });
}

/** Switch cars, keeping each car's own stance (clearance and camber). */
export function selectCar(car: CarId) {
  if (car === current.car) return;
  const setups = { ...current.setups, [current.car]: { rideHeight: current.rideHeight, camber: current.camber, stiffness: current.stiffness } };
  const next = { rideHeight: 0, camber: 1, stiffness: 1, ...setups[car] };
  setSettings({ car, setups, paint: current.paints[car] ?? DEFAULT_PAINT[car], ...next });
}

export function subscribeSettings(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export const useSettings = () => useSyncExternalStore(subscribeSettings, getSettings);
