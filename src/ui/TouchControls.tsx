import { useEffect, useRef, useState, type PointerEvent as RPE } from "react";
import { touchInput } from "../game/input";
import type { Hud, Engine } from "../game/engine";

/** 900° steering wheel driven by finger rotation. */
export function SteeringWheel({ steer, size }: { steer: number; size: string }) {
  const [held, setHeld] = useState<number | null>(null);
  const state = useRef({ id: -1, last: 0, angle: 0 });

  const angleOf = (e: RPE<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return (Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180) / Math.PI;
  };
  const down = (e: RPE<HTMLDivElement>) => {
    if (state.current.id !== -1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    state.current = { id: e.pointerId, last: angleOf(e), angle: steer * 450 };
    touchInput.steering = true;
    touchInput.steer = steer;
    setHeld(steer * 450);
  };
  const move = (e: RPE<HTMLDivElement>) => {
    const s = state.current;
    if (e.pointerId !== s.id) return;
    const a = angleOf(e);
    let d = a - s.last;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    s.last = a;
    s.angle = Math.max(-450, Math.min(450, s.angle + d));
    touchInput.steer = s.angle / 450;
    setHeld(s.angle);
  };
  const up = (e: RPE<HTMLDivElement>) => {
    if (e.pointerId !== state.current.id) return;
    state.current.id = -1;
    touchInput.steering = false;
    touchInput.steer = 0;
    setHeld(null);
  };
  const rot = held ?? steer * 450;

  return (
    <div className="pointer-events-auto relative touch-none" style={{ width: size, height: size }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <svg viewBox="0 0 200 200" className="h-full w-full drop-shadow-xl" style={{ transform: `rotate(${rot}deg)` }}>
        <circle cx="100" cy="100" r="86" fill="none" stroke="#17181b" strokeWidth="22" />
        <circle cx="100" cy="100" r="97" fill="none" stroke="#8b8f96" strokeWidth="1.5" />
        <circle cx="100" cy="100" r="75" fill="none" stroke="#8b8f96" strokeWidth="1.5" />
        <circle cx="100" cy="100" r="86" fill="none" stroke="#3a3c41" strokeWidth="1" strokeDasharray="3 4" />
        <path d="M22 92 Q60 82 75 100 L72 116 Q50 108 20 112 Z" fill="#a9adb3" />
        <path d="M178 92 Q140 82 125 100 L128 116 Q150 108 180 112 Z" fill="#a9adb3" />
        <path d="M88 120 L112 120 L108 178 L92 178 Z" fill="#a9adb3" />
        <circle cx="100" cy="102" r="33" fill="#1f2125" stroke="#4a4d53" strokeWidth="2" />
        <rect x="95" y="4" width="10" height="21" rx="2" fill="#c8261d" />
      </svg>
      <button
        className="absolute top-1/2 left-1/2 flex h-[30%] w-[30%] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-[10px] font-bold tracking-widest text-neutral-300"
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          touchInput.horn = true;
        }}
        onPointerUp={() => (touchInput.horn = false)}
        onPointerCancel={() => (touchInput.horn = false)}
      >
        HORN
      </button>
      <div className="glass absolute -top-2 left-1/2 -translate-x-1/2 rounded-md px-2 text-[10px] font-semibold tabular-nums">{Math.round(rot)}°</div>
    </div>
  );
}

/** One large ◀ / ▶ button. Every finger is tracked on its own, so both work together with the pedals. */
function Arrow({ side, size }: { side: "arrowLeft" | "arrowRight"; size: string }) {
  const fingers = useRef(new Set<number>());
  const [down, setDown] = useState(false);
  const sync = () => {
    touchInput[side] = fingers.current.size > 0;
    setDown(fingers.current.size > 0);
  };
  const release = (e: RPE<HTMLButtonElement>) => {
    if (fingers.current.delete(e.pointerId)) sync();
  };
  useEffect(
    () => () => {
      touchInput[side] = false;
    },
    [side],
  );
  return (
    <button
      aria-label={side === "arrowLeft" ? "Руль влево" : "Руль вправо"}
      className={`pointer-events-auto flex touch-none select-none items-center justify-center rounded-2xl border border-black/50 bg-gradient-to-b text-white shadow-xl ${down ? "from-neutral-800 to-neutral-900" : "from-neutral-500 to-neutral-800"}`}
      style={{ width: size, height: size, fontSize: `calc(${size} * 0.45)`, WebkitTouchCallout: "none" }}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        fingers.current.add(e.pointerId);
        sync();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      {side === "arrowLeft" ? "◀" : "▶"}
    </button>
  );
}

/** "Arrows" steering scheme; occupies the place of the wheel. */
export function ArrowPad({ size }: { size: string }) {
  const button = `max(68px, calc(${size} * 0.58))`;
  return (
    <div className="flex items-end gap-3" style={{ height: size }}>
      <Arrow side="arrowLeft" size={button} />
      <Arrow side="arrowRight" size={button} />
    </div>
  );
}

function Pedal({ kind, label, value, width, height }: { kind: "throttle" | "brake" | "clutch"; label: string; value: number; width: string; height: string }) {
  const start = useRef(0);
  const set = (e: RPE<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (kind === "clutch") {
      // full press on touch, slide the finger down to ease the clutch out
      touchInput.clutch = Math.max(0, Math.min(1, 1 - (e.clientY - start.current) / (r.height * 0.8)));
    } else {
      touchInput[kind] = Math.max(0.15, Math.min(1, ((r.bottom - e.clientY) / r.height) * 1.35));
    }
  };
  const release = () => (touchInput[kind] = 0);
  return (
    <div
      className="pointer-events-auto relative touch-none overflow-hidden rounded-xl border border-black/50 bg-gradient-to-b from-neutral-500 to-neutral-800 shadow-xl"
      style={{ width, height }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = e.clientY;
        set(e);
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && set(e)}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <div className="absolute inset-x-0 bottom-0 bg-white/25" style={{ height: `${value * 100}%` }} />
      <div className="absolute inset-1.5 flex flex-col justify-evenly">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-1 rounded-full bg-black/45 shadow-[0_1px_0_rgba(255,255,255,0.25)]" />
        ))}
      </div>
      <span className="absolute inset-x-0 bottom-1 text-center text-[9px] font-bold tracking-wider text-white drop-shadow">{label}</span>
    </div>
  );
}

export function Pedals({ hud, manual, compact }: { hud: Hud; manual: boolean; compact: boolean }) {
  const h = compact ? "27vh" : "180px";
  return (
    <div className="flex items-end gap-2">
      {manual && <Pedal kind="clutch" label="СЦЕПЛ." value={hud.clutch} width={compact ? "52px" : "66px"} height={h} />}
      <Pedal kind="brake" label="ТОРМОЗ" value={hud.brake} width={compact ? "62px" : "80px"} height={compact ? "29vh" : "190px"} />
      <Pedal kind="throttle" label="ГАЗ" value={hud.throttle} width={compact ? "50px" : "64px"} height={compact ? "38vh" : "240px"} />
    </div>
  );
}

export function Handbrake({ active, size }: { active: boolean; size: string }) {
  const [latched, setLatched] = useState(false);
  const t = useRef(0);
  const was = useRef(false);
  return (
    <button
      className={`btn pointer-events-auto flex-col rounded-full shadow-xl ${active ? "btn-on" : "glass"}`}
      style={{ width: size, height: size }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        t.current = performance.now();
        was.current = latched;
        touchInput.handbrake = true;
      }}
      onPointerUp={() => {
        // short tap latches the handbrake, holding is momentary (drift entry)
        const tap = performance.now() - t.current < 220;
        const next = tap && !was.current;
        setLatched(next);
        touchInput.handbrake = next;
      }}
      onPointerCancel={() => {
        touchInput.handbrake = false;
        setLatched(false);
      }}
    >
      <span className="text-xl leading-none">Ⓟ</span>
      <span className="text-[9px]">РУЧНИК</span>
    </button>
  );
}

export function Selector({ hud, manual, engine, gears: count }: { hud: Hud; manual: boolean; engine: Engine; gears: number }) {
  const cell = "btn pointer-events-auto h-8 w-9 text-sm";
  if (!manual) {
    return (
      <div className="glass flex flex-col gap-1 rounded-xl p-1">
        {(["P", "R", "N", "D"] as const).map((g) => (
          <button key={g} className={`${cell} ${hud.selector === g ? "btn-on" : ""}`} onPointerDown={() => engine.setSelector(g)}>
            {g}
          </button>
        ))}
      </div>
    );
  }
  const gears: [string, number][] = [
    ["1", 1],
    ["3", 3],
    ["5", 5],
    ["", 9],
    ["N", 0],
    count > 5 ? ["6", 6] : ["", 9],
    ["2", 2],
    ["4", 4],
    ["R", -1],
  ];
  return (
    <div className="glass grid grid-cols-3 gap-1 rounded-xl p-1">
      {gears.map(([label, g], i) =>
        g === 9 ? (
          <div key={i} />
        ) : (
          <button key={i} className={`${cell} ${hud.manualGear === g ? "btn-on" : ""}`} onPointerDown={() => engine.setGear(g)}>
            {label}
          </button>
        ),
      )}
    </div>
  );
}
