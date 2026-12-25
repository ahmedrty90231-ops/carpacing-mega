import { useState } from "react";
import type { Engine, GarageFocus } from "../game/engine";
import { DEFAULT_PAINT, setSettings, type Settings } from "../game/settings";
import { Label, Segmented, Slider } from "./controls";

const PAINTS = [...Object.values(DEFAULT_PAINT), "#d9a50b", "#f0efea", "#141518", "#8d9197", "#173a6b", "#0e4a36", "#6a1f3a", "#b9621c", "#4b5563"];
const RIMS = ["#c7cbd1", "#2a2c30", "#8a6d3b", "#f4f4f2", "#6b1d1d"];

function Swatches({ colors, value, onPick, fallback }: { colors: string[]; value: string; onPick: (c: string) => void; fallback?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {colors.map((c) => (
        <button
          key={c}
          aria-label={c}
          onClick={() => onPick(c)}
          className="h-7 w-7 rounded-full border shadow-inner"
          style={{ background: c, borderColor: "var(--line)", outline: value === c ? "2px solid var(--ink)" : "none", outlineOffset: 2 }}
        />
      ))}
      <input type="color" value={value || fallback} onChange={(e) => onPick(e.target.value)} className="h-8 w-9 cursor-pointer bg-transparent" title="Свой цвет" />
    </div>
  );
}

const FOCUS: [GarageFocus, string][] = [
  ["body", "Кузов"],
  ["wheels", "Диски"],
  ["lights", "Фары"],
  ["interior", "Салон"],
];

/** Right-hand tuning panel; the car stops on a lit pad behind it. */
export default function Garage({ engine, settings }: { engine: Engine; settings: Settings }) {
  const [focus, setFocus] = useState<GarageFocus>("body");
  return (
    <>
      <div className="pointer-events-auto absolute bottom-0 left-0 flex gap-1">
        {FOCUS.map(([id, label]) => (
          <button
            key={id}
            data-focus={id}
            className={`btn glass h-9 px-3 text-xs short:h-8 ${focus === id ? "btn-on" : ""}`}
            onClick={() => {
              setFocus(id);
              engine.focusGarage(id);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="glass pointer-events-auto absolute top-0 right-0 flex max-h-full w-[min(19rem,46vw)] flex-col rounded-2xl portrait:w-[60vw]">
        <div className="pan-y min-h-0 flex-1 px-4 pb-3">
          {settings.car === "ferrari" && (
            <>
              <Label>Крыша Ferrari</Label>
              <Segmented value={settings.roof} options={[["coupe", "Купе"], ["cabrio", "Кабриолет"]]} onChange={(roof) => setSettings({ roof })} />
            </>
          )}
          {(settings.car === "priora" || settings.car === "m5" || settings.car === "cls63") && (
            <>
              <Label>Декор кузова</Label>
              <Segmented value={settings.antichrome ? "a" : "c"} options={[["c", "Хром"], ["a", "Антихром"]]} onChange={(v) => setSettings({ antichrome: v === "a" })} />
            </>
          )}
          <Label>Кузов</Label>
          <Swatches colors={PAINTS} value={settings.paint} onPick={(paint) => setSettings({ paint })} />
          <Label>Диски</Label>
          <button className={`btn mb-1.5 h-8 w-full text-xs ${settings.rim ? "" : "btn-on"}`} onClick={() => setSettings({ rim: "" })}>
            Заводские
          </button>
          <Swatches colors={RIMS} value={settings.rim} fallback="#c7cbd1" onPick={(rim) => setSettings({ rim })} />
          <Label>Настройка</Label>
          <Slider label="Тонировка" value={settings.tint} min={0} max={0.95} step={0.05} onChange={(tint) => setSettings({ tint })} fmt={(v) => `${Math.round(v * 100)}%`} />
          <Slider label="Угол выворота" value={settings.maxSteer} min={30} max={55} step={1} onChange={(maxSteer) => setSettings({ maxSteer })} fmt={(v) => `${v}°`} />
          <Slider label="Жёсткость подвески" value={settings.stiffness} min={0.5} max={2} step={0.1} onChange={(stiffness) => setSettings({ stiffness })} fmt={(v) => `${v.toFixed(1)}×`} />
          <Slider label={settings.car === "priora" ? "Клиренс (занижение)" : "Клиренс"} value={settings.rideHeight} min={settings.car === "priora" ? -0.12 : -0.06} max={0.08} step={0.01} onChange={(rideHeight) => setSettings({ rideHeight })} fmt={(v) => `${v > 0 ? "+" : ""}${Math.round(v * 100)} см`} />
          <Slider label="Развал колёс" value={settings.camber} min={0} max={settings.car === "priora" ? 12 : 9} step={0.5} onChange={(camber) => setSettings({ camber })} fmt={(v) => `−${v}°`} />
        </div>
      </div>
    </>
  );
}
