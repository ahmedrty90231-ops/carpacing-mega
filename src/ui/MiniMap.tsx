import { useEffect, useRef, useState } from "react";
import { ATRIUM, PLACES, ROADS, ROUNDABOUT, SPAWNS, WORLD_HALF } from "../game/city";
import type { Engine, Hud } from "../game/engine";
import type { MapId } from "../game/settings";

/** Draw the city in world coordinates (the context is already transformed). */
function drawCity(g: CanvasRenderingContext2D) {
  g.fillStyle = "#2b3a2c";
  g.fillRect(-700, -700, 1400, 1400);
  g.fillStyle = "#17485f";
  g.fillRect(-700, 286, 1400, 420);
  g.fillStyle = "#57564f";
  g.fillRect(213, -126, 177, 210);
  g.fillStyle = "#4a4d55";
  g.fillRect(ATRIUM.x0, ATRIUM.z0, ATRIUM.x1 - ATRIUM.x0, ATRIUM.z1 - ATRIUM.z0);
  g.fillStyle = "#6f7580";
  g.fillRect(40, -32, 40, 64);
  g.fillStyle = "#c9c6bd";
  for (const r of ROADS) {
    if (r.axis === "x") g.fillRect(r.from - r.width / 2, r.at - r.width / 2, r.to - r.from + r.width, r.width);
    else g.fillRect(r.at - r.width / 2, r.from, r.width, r.to - r.from);
  }
  g.beginPath();
  g.arc(ROUNDABOUT.x, ROUNDABOUT.z, ROUNDABOUT.outer, 0, 7);
  g.fill();
  g.fillStyle = "#3f6434";
  g.beginPath();
  g.arc(ROUNDABOUT.x, ROUNDABOUT.z, ROUNDABOUT.inner, 0, 7);
  g.fill();
}

function marker(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, text: string) {
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fillStyle = color;
  g.fill();
  g.lineWidth = 1.5;
  g.strokeStyle = "#fff";
  g.stroke();
  g.fillStyle = "#fff";
  g.font = `700 ${Math.round(r * 1.3)}px system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, x, y + 0.5);
}

/** Round heading-up radar in the top-left corner of the HUD. */
export function MiniMap({ hud, size, onOpen }: { hud: Hud; size: number; onOpen: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(size * dpr)) canvas.width = canvas.height = Math.round(size * dpr);
    const g = canvas.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size);
    const half = size / 2;
    const scale = half / 105; // metres shown from the centre
    const { x, z, h } = hud.pos;
    g.save();
    g.beginPath();
    g.arc(half, half, half - 1, 0, 7);
    g.clip();
    g.translate(half, half);
    g.rotate(h);
    g.scale(scale, scale);
    g.translate(-x, -z);
    drawCity(g);
    g.fillStyle = "#e58a3a";
    for (const t of hud.traffic) g.fillRect(t.x - 2.2, t.z - 2.2, 4.4, 4.4);
    g.restore();

    // markers stay upright and stick to the rim when their place is out of view
    const project = (wx: number, wz: number) => {
      const dx = (wx - x) * scale;
      const dz = (wz - z) * scale;
      let px = dx * Math.cos(h) - dz * Math.sin(h);
      let py = dx * Math.sin(h) + dz * Math.cos(h);
      const d = Math.hypot(px, py);
      const max = half - 8;
      if (d > max) {
        px *= max / d;
        py *= max / d;
      }
      return [half + px, half + py] as const;
    };
    for (const p of PLACES) marker(g, ...project(SPAWNS[p.id].x, SPAWNS[p.id].z), 6, p.color, p.short);
    for (const f of hud.friends) marker(g, ...project(f.x, f.z), 6, "#12b5e5", f.name.slice(0, 1).toUpperCase());
    g.fillStyle = "#fff";
    g.strokeStyle = "#c11";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(half, half - 8);
    g.lineTo(half + 6, half + 7);
    g.lineTo(half, half + 3);
    g.lineTo(half - 6, half + 7);
    g.closePath();
    g.stroke();
    g.fill();
  });
  return (
    <button data-minimap className="pointer-events-auto block cursor-pointer overflow-hidden rounded-full border-2 shadow-xl" style={{ width: size, height: size, borderColor: "var(--glass)" }} onClick={onOpen} title="Карта и телепортация">
      <canvas ref={ref} style={{ width: size, height: size }} />
    </button>
  );
}

/** Full north-up map with the teleport points. */
export function BigMap({ hud, engine, onClose }: { hud: Hud; engine: Engine; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [size] = useState(() => Math.min(window.innerWidth - 220, window.innerHeight - 40, 620));
  const px = Math.max(220, size);
  const go = (id: MapId) => {
    engine.teleport(id);
    onClose();
  };
  useEffect(() => {
    const g = ref.current!.getContext("2d")!;
    const k = 800 / (WORLD_HALF * 2);
    g.setTransform(k, 0, 0, k, 400, 400);
    drawCity(g);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const at = (x: number, z: number) => [400 + x * k, 400 + z * k] as const;
    for (const p of PLACES) marker(g, ...at(SPAWNS[p.id].x, SPAWNS[p.id].z), 15, p.color, p.short);
    for (const f of hud.friends) marker(g, ...at(f.x, f.z), 12, "#12b5e5", f.name.slice(0, 1).toUpperCase());
    marker(g, ...at(hud.pos.x, hud.pos.z), 10, "#c11", "Я");
  });
  return (
    <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-black/55 p-2" onClick={onClose}>
      <div className="glass flex max-h-full items-stretch gap-2 rounded-2xl p-2" style={{ background: "var(--glass-strong)" }} onClick={(e) => e.stopPropagation()}>
        <canvas
          ref={ref}
          width={800}
          height={800}
          className="cursor-pointer rounded-xl"
          style={{ width: px, height: px }}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const x = ((e.clientX - r.left) / r.width - 0.5) * WORLD_HALF * 2;
            const z = ((e.clientY - r.top) / r.height - 0.5) * WORLD_HALF * 2;
            const near = PLACES.find((p) => Math.hypot(SPAWNS[p.id].x - x, SPAWNS[p.id].z - z) < 30);
            if (near) go(near.id);
          }}
        />
        <div className="pan-y flex w-44 flex-col gap-1">
          <div className="text-sm font-bold">Телепортация</div>
          {PLACES.map((p) => (
            <button key={p.id} data-place={p.id} className="btn min-h-8 !justify-start px-2 text-xs" onClick={() => go(p.id)}>
              <span className="flex h-4 w-4 items-center justify-center rounded-full text-[9px] text-white" style={{ background: p.color }}>{p.short}</span>
              {p.name}
            </button>
          ))}
          <button className="btn mt-auto min-h-8 text-xs" onClick={onClose}>Закрыть</button>
        </div>
      </div>
    </div>
  );
}
