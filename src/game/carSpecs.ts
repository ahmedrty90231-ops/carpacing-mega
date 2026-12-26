/** Per-car physics, gearbox and engine-sound data. */
import type { CarId } from "./settings";

export interface SoundProfile {
  cylinders: number;
  /** gains of the 1/4, 1/2, 1x and 2x firing-order voices */
  voices: [number, number, number, number];
  /** harmonic roll-off of the oscillator wave: bigger = softer */
  rolloff: number;
  cutoff: number; // Hz at idle
  cutoffRpm: number; // Hz per rpm
  cutoffThrottle: number; // Hz at full throttle
  resonance: number;
  intake: number;
  exhaust: number;
  lope: number; // uneven idle burble 0..1
  sub?: number; // sub-bass layer level 0..1
  /** resonance of the exhaust / cabin: [Hz, boost dB] */
  formant: [number, number];
  /** gain of the 4th-order scream voice */
  scream: number;
  /** turbo whistle and blow-off 0..1 */
  whistle: number;
  /** strength of the overrun pops and bangs 0..1 */
  pops: number;
}

export interface CarSpec {
  name: string;
  note: string;
  /** figures shown on the menu cards */
  power: number; // hp
  drive: "FWD" | "RWD" | "AWD";
  driftScore: number; // 0..10
  mass: number;
  inertia: number;
  torque: number; // Nm, peak
  turbo: boolean; // flat torque plateau
  redline: number;
  idle: number;
  auto: number[]; // forward ratios of the automatic
  manual: number[]; // forward ratios of the manual
  reverse: number;
  final: number;
  /** fraction of the drive torque sent to the front axle */
  frontGrip: number;
  frontDrift: number;
  stiffness: number; // multiplies the garage slider
  muF: number;
  muR: number;
  muRDrift: number;
  driftShape: number;
  drag: number;
  /** front share of the braking, set in the garage */
  bias?: number;
  brake: number; // m/s² at full pedal
  dialMax: number; // tachometer, x1000
  sound: SoundProfile;
}

const ferrariSound: SoundProfile = { cylinders: 8, voices: [0.02, 0.16, 0.6, 0.42], rolloff: 1.1, cutoff: 650, cutoffRpm: 0.55, cutoffThrottle: 2800, resonance: 2.6, intake: 0.85, exhaust: 0.3, lope: 0.03, formant: [2300, 9], scream: 0.17, whistle: 0, pops: 0.85 };

export const CAR_SPECS: Record<CarId, CarSpec> = {
  ferrari: {
    name: "Ferrari 458 Italia", note: "V8 · 570 л.с.", power: 570, drive: "RWD", driftScore: 8,
    mass: 1420, inertia: 2350, torque: 430, turbo: false, redline: 8200, idle: 850,
    auto: [3.15, 2.18, 1.66, 1.3, 1.05, 0.86], manual: [3.15, 2.18, 1.66, 1.3, 1.05], reverse: 3.0, final: 3.7,
    frontGrip: 0, frontDrift: 0, stiffness: 1.15, muF: 1.28, muR: 1.42, muRDrift: 1.02, driftShape: 1.42, drag: 0.42, brake: 10.5, dialMax: 9,
    sound: ferrariSound,
  },
  priora: {
    name: "Lada Priora", note: "ВАЗ-2170 · 1.6 · 106 л.с.", power: 106, drive: "FWD", driftScore: 3,
    mass: 1160, inertia: 1750, torque: 172, turbo: false, redline: 6500, idle: 820,
    auto: [2.85, 1.55, 1.0, 0.7], manual: [3.64, 1.95, 1.36, 0.94, 0.78], reverse: 3.5, final: 3.9,
    frontGrip: 1, frontDrift: 0, stiffness: 0.85, muF: 1.18, muR: 1.3, muRDrift: 0.9, driftShape: 1.38, drag: 0.46, brake: 9.4, dialMax: 8,
    sound: { cylinders: 4, voices: [0, 0.22, 0.62, 0.16], rolloff: 1.7, cutoff: 280, cutoffRpm: 0.22, cutoffThrottle: 950, resonance: 1.2, intake: 0.6, exhaust: 0.35, lope: 0.14, formant: [1050, 10], scream: 0.03, whistle: 0, pops: 0.25 },
  },
  m5: {
    name: "BMW M5 F90", note: "V8 4.4 Turbo · 600 л.с.", power: 600, drive: "AWD", driftScore: 7,
    mass: 1940, inertia: 3650, torque: 750, turbo: true, redline: 7200, idle: 700,
    auto: [5.0, 3.2, 2.14, 1.72, 1.31, 1.0, 0.82, 0.64], manual: [4.11, 2.32, 1.54, 1.18, 1.0, 0.85], reverse: 3.4, final: 3.15,
    frontGrip: 0.38, frontDrift: 0, stiffness: 1.35, muF: 1.3, muR: 1.42, muRDrift: 0.96, driftShape: 1.34, drag: 0.6, brake: 11, dialMax: 8,
    sound: { cylinders: 8, voices: [0.42, 0.55, 0.42, 0.08], rolloff: 1.75, cutoff: 250, cutoffRpm: 0.24, cutoffThrottle: 1400, resonance: 2.6, intake: 0.5, exhaust: 0.85, lope: 0.18, sub: 0.85, formant: [420, 7], scream: 0.04, whistle: 0.8, pops: 0.75 },
  },
  cls63: {
    name: "Mercedes-AMG CLS 63", note: "V8 Biturbo · 585 л.с.", power: 585, drive: "RWD", driftScore: 10,
    mass: 1870, inertia: 3500, torque: 780, turbo: true, redline: 6600, idle: 650,
    auto: [4.38, 2.86, 1.92, 1.37, 1.0, 0.82, 0.73], manual: [3.9, 2.3, 1.55, 1.16, 0.94, 0.79], reverse: 3.4, final: 2.95,
    frontGrip: 0, frontDrift: 0, stiffness: 1.1, muF: 1.27, muR: 1.52, muRDrift: 0.91, driftShape: 1.3, drag: 0.63, brake: 10.6, dialMax: 8,
    sound: { cylinders: 8, voices: [0.5, 0.62, 0.34, 0.05], rolloff: 1.45, cutoff: 165, cutoffRpm: 0.15, cutoffThrottle: 800, resonance: 4.5, intake: 0.22, exhaust: 1.15, lope: 0.5, sub: 1.1, formant: [190, 11], scream: 0, whistle: 0.3, pops: 1 },
  },
  concept: {
    name: "GT Concept", note: "Khronos · 11 МБ", power: 480, drive: "RWD", driftScore: 8,
    mass: 1480, inertia: 2450, torque: 470, turbo: false, redline: 8000, idle: 850,
    auto: [3.15, 2.18, 1.66, 1.3, 1.05, 0.86], manual: [3.15, 2.18, 1.66, 1.3, 1.05], reverse: 3.0, final: 3.6,
    frontGrip: 0, frontDrift: 0, stiffness: 1.1, muF: 1.28, muR: 1.42, muRDrift: 1.02, driftShape: 1.42, drag: 0.42, brake: 10.5, dialMax: 9,
    sound: { ...ferrariSound, cutoff: 380, cutoffRpm: 0.34 },
  },
  supra: {
    name: "Toyota Supra Mk4", note: "2JZ-GTE · 3.0 Twin Turbo · JDM", power: 330, drive: "RWD", driftScore: 10,
    mass: 1510, inertia: 2550, torque: 440, turbo: true, redline: 7600, idle: 750,
    auto: [3.55, 2.06, 1.4, 1.0, 0.74], manual: [3.83, 2.36, 1.69, 1.31, 1.0, 0.79], reverse: 3.4, final: 3.27,
    frontGrip: 0, frontDrift: 0, stiffness: 1.15, muF: 1.27, muR: 1.45, muRDrift: 0.94, driftShape: 1.34, drag: 0.45, brake: 10.4, dialMax: 9,
    sound: { cylinders: 6, voices: [0.1, 0.34, 0.6, 0.26], rolloff: 1.35, cutoff: 360, cutoffRpm: 0.34, cutoffThrottle: 1700, resonance: 3.2, intake: 0.8, exhaust: 0.7, lope: 0.06, sub: 0.4, formant: [820, 9], scream: 0.07, whistle: 1.8, pops: 1 },
  },
  porsche911: {
    name: "Porsche 911 GT3 RS", note: "Flat-6 4.0 · 520 л.с.", power: 520, drive: "RWD", driftScore: 7,
    mass: 1430, inertia: 2250, torque: 470, turbo: false, redline: 9000, idle: 900,
    auto: [3.75, 2.38, 1.72, 1.34, 1.11, 0.96, 0.84], manual: [3.75, 2.38, 1.72, 1.34, 1.08, 0.88], reverse: 3.4, final: 3.97,
    frontGrip: 0, frontDrift: 0, stiffness: 1.45, muF: 1.34, muR: 1.55, muRDrift: 1.02, driftShape: 1.4, drag: 0.46, brake: 11.6, dialMax: 10,
    sound: { cylinders: 6, voices: [0.04, 0.5, 0.5, 0.36], rolloff: 1.15, cutoff: 520, cutoffRpm: 0.46, cutoffThrottle: 2300, resonance: 3.6, intake: 1, exhaust: 0.55, lope: 0.24, sub: 0.35, formant: [1500, 10], scream: 0.14, whistle: 0, pops: 0.7 },
  },
};
