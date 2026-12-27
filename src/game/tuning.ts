/** Per-car tuning, stored with the settings and sent to the other players. */

export interface Tune {
  // body and paint
  finish: number; // see FINISHES
  spoiler: number; // 0..6
  splitter: boolean;
  skirts: boolean;
  diffuser: boolean;
  vents: boolean;
  /** body kit painted in the body colour instead of carbon */
  kitPaint: boolean;
  cage: boolean;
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
  sportWheel: boolean;
  // wheels
  rimStyle: number; // 0 = factory
  rim: string; // custom colour, "" = the finish's own
  rimFinish: number; // see RIM_FINISHES
  rimSize: number; // inches, 0 = factory
  caliper: string;
  offset: number; // metres outwards
  camberR: number; // rear camber, degrees (the front one is in the settings)
  // lights and plate
  tint: number; // 0..0.95
  tintRear: boolean; // only the rear half
  headTint: string;
  headPower: number; // 0.3..2
  glow: string; // underglow colour, "" = off
  glowMode: number; // see GLOW_MODES
  plate: string;
  region: string;
  // engine and drift setup
  stage: number; // 0..3
  angle: number; // extra steering lock, degrees
  brakeBias: number; // front share, 0.45..0.75
  tyre: number; // see TYRES
}

export const STOCK_TUNE: Tune = {
  finish: 1, spoiler: 0, splitter: false, skirts: false, diffuser: false, vents: false, kitPaint: false, cage: false, trim: "stock", tips: 0,
  seats: "", doors: "", console: "", headliner: "", wheelRim: "", stitch: "", ambient: "", sportWheel: false,
  rimStyle: 0, rim: "", rimFinish: 0, rimSize: 0, caliper: "", offset: 0, camberR: 1,
  tint: 0.35, tintRear: false, headTint: "", headPower: 1, glow: "", glowMode: 0, plate: "", region: "77",
  stage: 0, angle: 0, brakeBias: 0.6, tyre: 0,
};

const RANGES: Partial<Record<keyof Tune, [number, number]>> = {
  finish: [0, 4], spoiler: [0, 6], tips: [0, 3], rimStyle: [0, 7], rimFinish: [0, 4], rimSize: [0, 21], offset: [-0.03, 0.09], camberR: [0, 12],
  tint: [0, 0.95], headPower: [0.3, 2], glowMode: [0, 2], stage: [0, 3], angle: [0, 25], brakeBias: [0.45, 0.75], tyre: [0, 2],
};

export const FINISHES = ["Глянец", "Металлик", "Матовый", "Хамелеон", "Перламутр"];
export const SPOILERS = ["Нет", "Лип", "Дактейл", "Туринг", "GT swan-neck", "Дрифт-крыло", "Двойной"];
export const TIPS = ["Сток", "Двойные", "Quad", "Титан"];
export const RIM_STYLES = ["Сток", "5 спиц", "10 спиц", "Мультиспица", "Турбофан", "Глубокая полка", "Кованые Y", "Спорт 14"];
export const RIM_FINISHES = ["Литьё", "Хром", "Чёрный мат", "Бронза", "Золото"];
export const GLOW_MODES = ["Статичный", "Пульсация", "RGB"];
export const TYRES = ["Спорт", "Дрифт", "Слик"];
export const STAGES = ["Сток", "Stage 1", "Stage 2", "Stage 3"];
export const STAGE_TORQUE = [1, 1.15, 1.32, 1.55];

/** Accepts anything from storage or the network and returns a well formed tune. */
export function cleanTune(raw: unknown): Tune {
  const out = { ...STOCK_TUNE } as unknown as Record<string, unknown>;
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(STOCK_TUNE)) {
    const x = src[k];
    if (typeof x !== typeof v) continue;
    if (typeof x === "number") {
      const [min, max] = RANGES[k as keyof Tune]!;
      out[k] = Number.isFinite(x) ? Math.max(min, Math.min(max, x)) : v;
    } else if (typeof x === "string") out[k] = x.slice(0, 9);
    else out[k] = x;
  }
  // saves made before the steering angle became a slider
  if (src.angleKit === true && src.angle === undefined) out.angle = 18;
  return out as unknown as Tune;
}
