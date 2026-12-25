import { useSyncExternalStore } from "react";

export type Quality = "phone" | "high" | "ultra";
export type TimeOfDay = "day" | "evening" | "night";
export type CarId = "ferrari" | "concept" | "priora" | "m5" | "cls63";
export const CAR_IDS: CarId[] = ["ferrari", "priora", "m5", "cls63", "concept"];
export const isCarId = (v: unknown): v is CarId => CAR_IDS.includes(v as CarId);
export type RoofType = "coupe" | "cabrio";
export type Transmission = "auto" | "manual";
export type MapId = "mall" | "drift" | "garage";

export interface Settings {
  theme: "light" | "dark";
  quality: Quality;
  transmission: Transmission;
  drift: boolean;
  touch: boolean;
  volume: number;
  nickname: string;
  time: TimeOfDay;
  map: MapId;
  car: CarId;
  paint: string;
  rim: string;
  tint: number; // 0..0.9
  maxSteer: number; // degrees
  stiffness: number; // 0.5..2
  rideHeight: number; // metres offset
  camber: number; // degrees
  roof: RoofType; // Ferrari only
  antichrome: boolean;
  /** ride height and camber remembered per car */
  setups: Partial<Record<CarId, { rideHeight: number; camber: number }>>;
}

const isTouch = typeof window !== "undefined" && ("ontouchstart" in window || navigator.maxTouchPoints > 0);

const DEFAULTS: Settings = {
  theme: "light",
  quality: isTouch ? "phone" : "high",
  transmission: "auto",
  drift: false,
  touch: isTouch,
  volume: 0.7,
  nickname: "Водитель",
  time: "day",
  map: "mall",
  car: "ferrari",
  paint: "#a3121a",
  rim: "#c7cbd1",
  tint: 0.35,
  maxSteer: 40,
  stiffness: 1,
  rideHeight: 0,
  camber: 1,
  roof: "coupe",
  antichrome: false,
  setups: {},
};

const KEY = "apex-parking-settings-v1";

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = { ...DEFAULTS, ...JSON.parse(raw) };
      if (!isCarId(saved.car)) saved.car = DEFAULTS.car;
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
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}

/** Switch cars, keeping each car's own stance (clearance and camber). */
export function selectCar(car: CarId) {
  if (car === current.car) return;
  const setups = { ...current.setups, [current.car]: { rideHeight: current.rideHeight, camber: current.camber } };
  const next = setups[car] ?? { rideHeight: 0, camber: 1 };
  setSettings({ car, setups, ...next });
}

export function subscribeSettings(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export const useSettings = () => useSyncExternalStore(subscribeSettings, getSettings);
