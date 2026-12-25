/**
 * One source of truth for the bottom-centre HUD stack (parktronic above the dials) and the
 * reversing-camera window (drawn on the WebGL canvas), so they can never overlap.
 */
export interface LayoutInput {
  width: number;
  height: number;
  touch: boolean;
  manual: boolean;
  camera: number;
  /** "arrows" steering instead of the wheel */
  arrows?: boolean;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function hudLayout({ width: W, height: H, touch, manual, camera, arrows }: LayoutInput) {
  const compact = H < 560 || W < 900;
  const cockpit = camera === 1;
  const base = cockpit ? (compact ? Math.min(H * 0.18, W * 0.1) : 115) : compact ? Math.min(H * 0.25, W * 0.13) : 170;
  const parkHeight = compact ? 52 : 76;
  const wheel = touch ? (compact ? Math.min(H * 0.46, W * 0.24) : 240) : 0;
  const column = Math.max(manual ? 124 : 46, touch ? (compact ? Math.min(H * 0.17, 68) : 84) : 0);
  const pedals = touch ? (compact ? 128 : 160) + (manual ? (compact ? 60 : 74) : 0) : 0;
  const left = touch ? (arrows ? Math.max(68, wheel * 0.58) * 2 + 26 : wheel + 14) : 0;
  const right = column + pedals + 16;

  // centred between the wheel and the pedals if it fits, otherwise centred in the free gap
  let dial = Math.min(base, W / 2 - Math.max(left, right) - 8);
  let offset = 0;
  let bottom = 4;
  if (dial < Math.min(base, 84)) {
    const gap = Math.min(base, (W - left - right - 20) / 2);
    if (gap >= 62) {
      dial = gap;
      offset = (left - right) / 2;
    } else {
      // portrait / very narrow: lift the instruments above the controls
      dial = Math.min(base, W * 0.22, 120);
      const selector = (manual ? 116 : 150) + (touch ? (compact ? Math.min(H * 0.17, 68) : 84) + 8 : 0);
      bottom = Math.max(touch ? (compact ? H * 0.38 : 240) : 0, wheel, selector) + 14;
    }
  }
  const hint = !touch && W >= 768 ? 18 : 0;

  // reversing camera window (top centre)
  const mirrorWidth = clamp(W * 0.24, 150, 360);
  const small = H < 500;
  const pipTop = cockpit ? (small ? 46 : 64) + mirrorWidth * 0.31 + 8 : small ? 44 : 64;
  const aspect = cockpit ? 0.6 / 0.36 : 1 / 0.6;
  const wanted = (cockpit ? mirrorWidth * 0.6 : mirrorWidth) / aspect;
  const margin = touch ? 30 : 12; // includes a phone home-indicator inset
  const room = () => H - bottom - hint - dial - 4 - parkHeight - pipTop - margin;
  const minPip = Math.min(wanted, 70);
  if (room() < minPip) dial = Math.max(48, dial - (minPip - room()));
  const pipHeight = Math.max(36, Math.min(wanted, room()));

  return { compact, dial, parkHeight, bottom, offset, pip: { top: pipTop, width: pipHeight * aspect, height: pipHeight } };
}
