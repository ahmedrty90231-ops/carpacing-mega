/** Per-car tuning, stored with the settings and sent to the other players. */

export interface Tune {
  // body kit
  spoiler: number; // 0..5
  splitter: boolean;
  skirts: boolean;
  diffuser: boolean;
  vents: boolean;
  trim: "stock" | "chrome" | "black";
  tips: number; // 0..3
  // interior, "" = factory
  seats: string;
  doors: string;
  console: string;
  headliner: string;
  wheelRim: string;
  stitch: string;
  ambient: string;
  // wheels
  rimStyle: number; // 0 = factory, 1..5
  rim: string;
  caliper: string;
  offset: number; // metres outwards
  // lights and plate
  tint: number; // 0..0.95
  headTint: string;
  plate: string;
  region: string;
  // engine
  stage: number; // 0..3
  angleKit: boolean;
}

export const STOCK_TUNE: Tune = {
  spoiler: 0, splitter: false, skirts: false, diffuser: false, vents: false, trim: "stock", tips: 0,
  seats: "", doors: "", console: "", headliner: "", wheelRim: "", stitch: "", ambient: "",
  rimStyle: 0, rim: "", caliper: "", offset: 0,
  tint: 0.35, headTint: "", plate: "", region: "77",
  stage: 0, angleKit: false,
};

export const SPOILERS = ["Нет", "Лип", "Дактейл", "Туринг", "GT-крыло", "Swan neck"];
export const TIPS = ["Сток", "Двойные", "Quad", "Титан"];
export const RIM_STYLES = ["Сток", "5 спиц", "10 спиц", "Мультиспица", "Турбофан", "Deep dish"];
export const STAGES = ["Сток", "Stage 1", "Stage 2", "Stage 3"];
export const STAGE_TORQUE = [1, 1.15, 1.32, 1.55];
export const ANGLE_KIT_DEG = 18;

/** Accepts anything from storage or the network and returns a well formed tune. */
export function cleanTune(raw: unknown): Tune {
  const out = { ...STOCK_TUNE } as unknown as Record<string, unknown>;
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(STOCK_TUNE)) {
    const x = src[k];
    if (typeof x !== typeof v) continue;
    if (typeof x === "number") out[k] = Number.isFinite(x) ? Math.max(-0.1, Math.min(5, x)) : v;
    else if (typeof x === "string") out[k] = x.slice(0, 9);
    else out[k] = x;
  }
  return out as unknown as Tune;
}
