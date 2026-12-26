import { useState } from "react";
import type { Engine, GarageFocus } from "../game/engine";
import { DEFAULT_PAINT, setSettings, setTune, tuneOf, type Settings } from "../game/settings";
import { RIM_STYLES, SPOILERS, STAGES, STAGE_TORQUE, TIPS, type Tune } from "../game/tuning";
import { CAR_SPECS } from "../game/carSpecs";
import { Label, Segmented, Slider } from "./controls";

const PAINTS = [...new Set([...Object.values(DEFAULT_PAINT), "#d9a50b", "#f0efea", "#141518", "#8d9197", "#173a6b", "#0e4a36", "#6a1f3a", "#b9621c"])];
const RIMS = ["#c7cbd1", "#2a2c30", "#8a6d3b", "#f4f4f2", "#6b1d1d"];
const CABIN = ["#a3121a", "#7a4a26", "#d8c3a0", "#16171a", "#e8e6e0", "#173a6b", "#0e4a36"];
const GLOWS = ["#ff2a2a", "#2aa8ff", "#8b4dff", "#2aff8a", "#ffb02a", "#ffffff"];
const HEAD = ["#fff4d6", "#cfe4ff", "#ffd23a", "#b98cff"];

function Swatches({ colors, value, onPick, stock }: { colors: string[]; value: string; onPick: (c: string) => void; stock?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {stock && (
        <button className={`btn h-7 px-2 text-[11px] ${value ? "" : "btn-on"}`} onClick={() => onPick("")}>
          {stock}
        </button>
      )}
      {colors.map((c) => (
        <button
          key={c}
          aria-label={c}
          onClick={() => onPick(c)}
          className="h-7 w-7 rounded-full border shadow-inner"
          style={{ background: c, borderColor: "var(--line)", outline: value === c ? "2px solid var(--ink)" : "none", outlineOffset: 2 }}
        />
      ))}
      <input type="color" value={value || colors[0]} onChange={(e) => onPick(e.target.value)} className="h-8 w-9 cursor-pointer bg-transparent" title="Свой цвет" />
    </div>
  );
}

function Choices({ options, value, onPick }: { options: string[]; value: number; onPick: (i: number) => void }) {
  return (
    <div className="grid grid-cols-3 gap-1">
      {options.map((o, i) => (
        <button key={o} className={`btn h-8 px-1 text-[11px] ${value === i ? "btn-on" : ""}`} onClick={() => onPick(i)}>
          {o}
        </button>
      ))}
    </div>
  );
}

function Toggle({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button className={`btn h-8 px-2 text-[11px] ${on ? "btn-on" : ""}`} onClick={() => onChange(!on)}>
      {label}
    </button>
  );
}

const TABS: [GarageFocus, string][] = [
  ["body", "Кузов и обвес"],
  ["interior", "Салон"],
  ["wheels", "Колёса и подвеска"],
  ["lights", "Свет и номера"],
  ["engine", "Двигатель (Stage)"],
];

const field = "w-full min-w-0 rounded-md border bg-transparent px-2 py-1 text-sm uppercase outline-none";

/** Right-hand tuning panel; the car stops on a lit pad behind it. */
export default function Garage({ engine, settings }: { engine: Engine; settings: Settings }) {
  const [tab, setTab] = useState<GarageFocus>("body");
  const [door, setDoor] = useState(false);
  const t = tuneOf(settings);
  const set = <K extends keyof Tune>(k: K) => (v: Tune[K]) => setTune({ [k]: v } as Partial<Tune>);
  const color = (label: string, k: "seats" | "doors" | "console" | "headliner" | "wheelRim" | "stitch") => (
    <>
      <Label>{label}</Label>
      <Swatches colors={CABIN} value={t[k]} stock="Сток" onPick={set(k)} />
    </>
  );
  const spec = CAR_SPECS[settings.car];

  return (
    <>
      <div className="pointer-events-auto absolute bottom-0 left-0 flex max-w-[52vw] flex-wrap gap-1">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            data-focus={id}
            className={`btn glass h-9 px-3 text-xs short:h-7 short:px-2 short:text-[10px] ${tab === id ? "btn-on" : ""}`}
            onClick={() => {
              setTab(id);
              engine.focusGarage(id);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="glass pointer-events-auto absolute top-0 right-0 flex max-h-full w-[min(20rem,46vw)] flex-col rounded-2xl portrait:w-[60vw]">
        <div className="pan-y min-h-0 flex-1 px-4 pt-1 pb-3">
          {tab === "body" && (
            <>
              <Label>Цвет кузова</Label>
              <Swatches colors={PAINTS} value={settings.paint} onPick={(paint) => setSettings({ paint })} />
              {settings.car === "ferrari" && (
                <>
                  <Label>Крыша Ferrari</Label>
                  <Segmented value={settings.roof} options={[["coupe", "Купе"], ["cabrio", "Кабриолет"]]} onChange={(roof) => setSettings({ roof })} />
                </>
              )}
              {settings.car === "porsche911" && (
                <button
                  className="btn mt-2 h-8 w-full text-xs"
                  onClick={() => {
                    engine.toggleDoor();
                    setDoor(!door);
                  }}
                >
                  🚪 Открыть / закрыть дверь водителя
                </button>
              )}
              <Label>Спойлер</Label>
              <Choices options={SPOILERS} value={t.spoiler} onPick={set("spoiler")} />
              <Label>Обвес</Label>
              <div className="grid grid-cols-2 gap-1">
                <Toggle label="Сплиттер" on={t.splitter} onChange={set("splitter")} />
                <Toggle label="Пороги" on={t.skirts} onChange={set("skirts")} />
                <Toggle label="Диффузор" on={t.diffuser} onChange={set("diffuser")} />
                <Toggle label="Жабры" on={t.vents} onChange={set("vents")} />
              </div>
              <Label>Декор</Label>
              <Segmented value={t.trim} options={[["stock", "Сток"], ["chrome", "Хром"], ["black", "Антихром"]]} onChange={set("trim")} />
              <Label>Насадки выхлопа (backfire)</Label>
              <Choices options={TIPS} value={t.tips} onPick={set("tips")} />
            </>
          )}
          {tab === "interior" && (
            <>
              {color("Сиденья", "seats")}
              {color("Дверные карты", "doors")}
              {color("Консоль и торпедо", "console")}
              {color("Потолок", "headliner")}
              {color("Обод руля", "wheelRim")}
              {color("Строчка руля", "stitch")}
              <Label>Контурная подсветка</Label>
              <Swatches colors={GLOWS} value={t.ambient} stock="Выкл" onPick={set("ambient")} />
            </>
          )}
          {tab === "wheels" && (
            <>
              <Label>Диски</Label>
              <Choices options={RIM_STYLES} value={t.rimStyle} onPick={set("rimStyle")} />
              <Label>Цвет дисков</Label>
              <Swatches colors={RIMS} value={t.rim} stock="Сток" onPick={set("rim")} />
              <Label>Суппорты</Label>
              <Swatches colors={["#d11a1a", "#f2c500", "#1760c9", "#1fa35a", "#101114"]} value={t.caliper} stock="Сток" onPick={set("caliper")} />
              <Label>Подвеска</Label>
              <Slider label={settings.car === "priora" ? "Клиренс (занижение)" : "Клиренс"} value={settings.rideHeight} min={settings.car === "priora" ? -0.12 : -0.06} max={0.08} step={0.01} onChange={(rideHeight) => setSettings({ rideHeight })} fmt={(v) => `${v > 0 ? "+" : ""}${Math.round(v * 100)} см`} />
              <Slider label="Развал колёс" value={settings.camber} min={0} max={settings.car === "priora" ? 12 : 9} step={0.5} onChange={(camber) => setSettings({ camber })} fmt={(v) => `−${v}°`} />
              <Slider label="Вылет" value={t.offset} min={-0.03} max={0.09} step={0.01} onChange={set("offset")} fmt={(v) => `${v > 0 ? "+" : ""}${Math.round(v * 100)} см`} />
              <Slider label="Жёсткость подвески" value={settings.stiffness} min={0.5} max={2} step={0.1} onChange={(stiffness) => setSettings({ stiffness })} fmt={(v) => `${v.toFixed(1)}×`} />
            </>
          )}
          {tab === "lights" && (
            <>
              <Label>Стёкла</Label>
              <Slider label="Тонировка" value={t.tint} min={0} max={0.95} step={0.05} onChange={set("tint")} fmt={(v) => `${Math.round(v * 100)}%`} />
              <Label>Оттенок фар</Label>
              <Swatches colors={HEAD} value={t.headTint} stock="Сток" onPick={set("headTint")} />
              <Label>Номер</Label>
              <div className="flex gap-1">
                <input className={field} style={{ borderColor: "var(--line)" }} maxLength={9} placeholder="А777АА" value={t.plate} onChange={(e) => setTune({ plate: e.target.value })} />
                <input className={`${field} !w-16`} style={{ borderColor: "var(--line)" }} maxLength={3} placeholder="77" value={t.region} onChange={(e) => setTune({ region: e.target.value })} />
              </div>
              <div className="mt-1 text-[10px]" style={{ color: "var(--muted)" }}>Пустое поле — заводские таблички модели.</div>
            </>
          )}
          {tab === "engine" && (
            <>
              <Label>Стадия двигателя</Label>
              <Choices options={STAGES} value={t.stage} onPick={set("stage")} />
              <div className="mt-2 text-xs">
                {spec.name}: <b>{Math.round(spec.power * STAGE_TORQUE[t.stage])} л.с.</b> · {Math.round(spec.torque * STAGE_TORQUE[t.stage])} Нм · отсечка {spec.redline + t.stage * 200}
              </div>
              <Label>Дрифт</Label>
              <Toggle label="Angle Kit (+18° выворота)" on={t.angleKit} onChange={set("angleKit")} />
              <Slider label="Угол выворота" value={settings.maxSteer} min={30} max={55} step={1} onChange={(maxSteer) => setSettings({ maxSteer })} fmt={(v) => `${v}°`} />
            </>
          )}
        </div>
      </div>
    </>
  );
}
