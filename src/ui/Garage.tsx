import { useEffect, useRef, useState } from "react";
import type { Engine, GarageFocus } from "../game/engine";
import { DEFAULT_PAINT, selectCar, setSettings, setTune, tuneOf, type CarId, type Settings } from "../game/settings";
import { FINISHES, GLOW_MODES, RIM_FINISHES, RIM_STYLES, SPOILERS, STAGES, STAGE_TORQUE, TIPS, TYRES, type Tune } from "../game/tuning";
import { CAR_SPECS } from "../game/carSpecs";
import { CAR_LIST } from "../game/cars";
import { Label, Segmented, Slider } from "./controls";

const PAINTS = [...new Set([...Object.values(DEFAULT_PAINT), "#d9a50b", "#f0efea", "#141518", "#8d9197", "#173a6b", "#0e4a36", "#6a1f3a", "#b9621c", "#5b2a86", "#0a9fb0"])];
const RIMS = ["#c7cbd1", "#2a2c30", "#f4f4f2", "#6b1d1d", "#1d4e89"];
/** "#131315" is treated as alcantara: completely matte */
const CABIN: [string, string][] = [
  ["#131315", "Чёрная алькантара"],
  ["#a3121a", "Красная кожа"],
  ["#d8c3a0", "Бежевая кожа"],
  ["#6e4022", "Коричневая кожа"],
  ["#e8e6e0", "Белая кожа"],
];
const STITCH = ["#ffcc00", "#e0141c", "#f4f4f4", "#2aa8ff", "#39e75f", "#ff7a00"];
const GLOWS = ["#ff2a2a", "#2aa8ff", "#8b4dff", "#2aff8a", "#ffb02a", "#ffffff"];
const HEAD: [string, string][] = [
  ["#cfe0ff", "Ксенон"],
  ["#ffc928", "Жёлтый JDM"],
  ["#e4f6ff", "Ледяной белый"],
];
const CALIPERS: [string, string][] = [
  ["#d11a1a", "Brembo красный"],
  ["#f2c500", "Жёлтый"],
  ["#b6ff00", "Кислотный"],
  ["#1760c9", "Синий"],
  ["#101114", "Чёрный"],
];

const dot = "h-7 w-7 shrink-0 rounded-full border shadow-inner";
const dotStyle = (c: string, on: boolean) => ({ background: c, borderColor: "var(--line)", outline: on ? "2px solid var(--ink)" : "none", outlineOffset: 2 });

function Swatches({ colors, value, onPick, stock }: { colors: (string | [string, string])[]; value: string; onPick: (c: string) => void; stock?: string }) {
  const list = colors.map((c) => (typeof c === "string" ? [c, c] : c));
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {stock && (
        <button className={`btn h-7 px-2 text-[11px] ${value ? "" : "btn-on"}`} onClick={() => onPick("")}>
          {stock}
        </button>
      )}
      {list.map(([c, title]) => (
        <button key={c} aria-label={title} title={title} data-color={c} onClick={() => onPick(c)} className={dot} style={dotStyle(c, value === c)} />
      ))}
      <input type="color" value={value || list[0][0]} onChange={(e) => onPick(e.target.value)} className="h-8 w-9 cursor-pointer bg-transparent" title="Свой цвет" />
    </div>
  );
}

function Choices({ options, value, onPick, name }: { options: string[]; value: number; onPick: (i: number) => void; name?: string }) {
  return (
    <div className="grid gap-1 [grid-template-columns:repeat(auto-fill,minmax(5.2rem,1fr))]">
      {options.map((o, i) => (
        <button key={o} data-opt={name ? `${name}-${i}` : undefined} className={`btn min-h-8 px-1 text-[11px] leading-tight ${value === i ? "btn-on" : ""}`} onClick={() => onPick(i)}>
          {o}
        </button>
      ))}
    </div>
  );
}

function Toggle({ on, label, onChange, name }: { on: boolean; label: string; onChange: (v: boolean) => void; name?: string }) {
  return (
    <button data-opt={name} aria-pressed={on} className={`btn min-h-8 px-2 text-[11px] ${on ? "btn-on" : ""}`} onClick={() => onChange(!on)}>
      {label}
    </button>
  );
}

const TABS: [GarageFocus, string][] = [
  ["body", "Кузов и обвес"],
  ["interior", "Салон"],
  ["wheels", "Колёса и подвеска"],
  ["lights", "Свет и номера"],
  ["engine", "Двигатель и физика"],
];

const field = "w-full min-w-0 rounded-md border bg-transparent px-2 py-1 text-sm uppercase outline-none";
const cm = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v * 100)} см`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Right-hand tuning panel; the car stops on a lit pad behind it. */
export default function Garage({ engine, settings }: { engine: Engine; settings: Settings }) {
  const [tab, setTab] = useState<GarageFocus>("body");
  const t = tuneOf(settings);
  const set = <K extends keyof Tune>(k: K) => (v: Tune[K]) => setTune({ [k]: v } as Partial<Tune>);
  const cabin = (label: string, k: "seats" | "doors" | "console" | "headliner") => (
    <>
      <Label>{label}</Label>
      <Swatches colors={CABIN} value={t[k]} stock="Сток" onPick={set(k)} />
    </>
  );
  const spec = CAR_SPECS[settings.car];
  const priora = settings.car === "priora";

  return (
    <>
      <div className="no-bar pan-x pointer-events-auto absolute bottom-0 left-0 z-10 flex max-w-[52vw] gap-1 overflow-x-auto portrait:max-w-[38vw] portrait:flex-col">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            data-focus={id}
            className={`btn glass h-9 shrink-0 px-3 text-xs whitespace-nowrap short:h-7 short:px-2 short:text-[10px] ${tab === id ? "btn-on" : ""}`}
            onClick={(e) => {
              setTab(id);
              engine.focusGarage(id);
              e.currentTarget.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="glass pointer-events-auto absolute top-0 right-0 flex max-h-full w-[min(20rem,46vw)] flex-col rounded-2xl portrait:w-[60vw]">
        <div className="pan-y min-h-0 flex-1 overflow-y-auto px-4 pt-1 pb-3">
          {tab === "body" && (
            <>
              <Label>Цвет кузова</Label>
              <Swatches colors={PAINTS} value={settings.paint} onPick={(paint) => setSettings({ paint })} />
              <Label>Финиш краски</Label>
              <Choices name="finish" options={FINISHES} value={t.finish} onPick={set("finish")} />
              {settings.car === "ferrari" && (
                <>
                  <Label>Крыша Ferrari</Label>
                  <Segmented value={settings.roof} options={[["coupe", "Купе"], ["cabrio", "Кабриолет"]]} onChange={(roof) => setSettings({ roof })} />
                </>
              )}
              {settings.car === "porsche911" && (
                <button className="btn mt-2 h-8 w-full text-xs" data-opt="door" onClick={() => engine.toggleDoor()}>
                  🚪 Открыть / закрыть дверь (O)
                </button>
              )}
              <Label>Антикрыло / спойлер</Label>
              <Choices name="spoiler" options={SPOILERS} value={t.spoiler} onPick={set("spoiler")} />
              <Label>Обвес</Label>
              <Segmented value={t.kitPaint ? "paint" : "carbon"} options={[["carbon", "Карбон"], ["paint", "В цвет кузова"]]} onChange={(v) => setTune({ kitPaint: v === "paint" })} />
              <div className="mt-1 grid grid-cols-2 gap-1">
                <Toggle name="splitter" label="Сплиттер" on={t.splitter} onChange={set("splitter")} />
                <Toggle name="skirts" label="Боковые юбки" on={t.skirts} onChange={set("skirts")} />
                <Toggle name="diffuser" label="Диффузор" on={t.diffuser} onChange={set("diffuser")} />
                <Toggle name="vents" label="Жабры" on={t.vents} onChange={set("vents")} />
              </div>
              <Label>Безопасность</Label>
              <div className="grid">
                <Toggle name="cage" label="Выдвижной каркас в салон" on={t.cage} onChange={set("cage")} />
              </div>
              <Label>Декор</Label>
              <Segmented value={t.trim} options={[["stock", "Сток"], ["chrome", "Хром"], ["black", "Антихром"]]} onChange={set("trim")} />
              <Label>Насадки выхлопа</Label>
              <Choices options={TIPS} value={t.tips} onPick={set("tips")} />
            </>
          )}
          {tab === "interior" && (
            <>
              <Label>Весь салон сразу</Label>
              <Swatches colors={CABIN} value={t.seats === t.doors && t.doors === t.console ? t.seats : "-"} stock="Сток" onPick={(c) => setTune({ seats: c, doors: c, console: c })} />
              {cabin("Сиденья", "seats")}
              {cabin("Дверные карты", "doors")}
              {cabin("Торпедо и консоль", "console")}
              {cabin("Потолок", "headliner")}
              <Label>Строчка и акценты</Label>
              <Swatches colors={STITCH} value={t.stitch} stock="Сток" onPick={set("stitch")} />
              <Label>Руль</Label>
              <div className="grid">
                <Toggle name="sportWheel" label="Спортивный руль с нулевой меткой" on={t.sportWheel} onChange={set("sportWheel")} />
              </div>
              <Label>Кожа руля</Label>
              <Swatches colors={CABIN} value={t.wheelRim} stock="Сток" onPick={set("wheelRim")} />
              <Label>Ambient Light</Label>
              <Swatches colors={GLOWS} value={t.ambient} stock="Выкл" onPick={set("ambient")} />
            </>
          )}
          {tab === "wheels" && (
            <>
              <Label>Диски</Label>
              <Choices name="rim" options={RIM_STYLES} value={t.rimStyle} onPick={set("rimStyle")} />
              <Label>Покрытие дисков</Label>
              <Choices name="rimFinish" options={RIM_FINISHES} value={t.rimFinish} onPick={(rimFinish) => setTune({ rimFinish, rim: "" })} />
              <Label>Свой цвет дисков</Label>
              <Swatches colors={RIMS} value={t.rim} stock="Нет" onPick={set("rim")} />
              <Label>Суппорты</Label>
              <Swatches colors={CALIPERS} value={t.caliper} stock="Сток" onPick={set("caliper")} />
              <Label>Стенс</Label>
              <Slider label="Размер дисков" value={t.rimSize || 19} min={17} max={21} step={1} onChange={set("rimSize")} fmt={(v) => `R${v}`} />
              <Slider label="Клиренс (занижение)" value={settings.rideHeight} min={priora ? -0.12 : -0.08} max={0.08} step={0.01} onChange={(rideHeight) => setSettings({ rideHeight })} fmt={cm} />
              <Slider label="Развал спереди" value={settings.camber} min={0} max={priora ? 12 : 9} step={0.5} onChange={(camber) => setSettings({ camber })} fmt={(v) => `−${v}°`} />
              <Slider label="Развал сзади" value={t.camberR} min={0} max={priora ? 12 : 9} step={0.5} onChange={set("camberR")} fmt={(v) => `−${v}°`} />
              <Slider label="Вылет (Offset)" value={t.offset} min={-0.03} max={0.09} step={0.01} onChange={set("offset")} fmt={cm} />
            </>
          )}
          {tab === "lights" && (
            <>
              <Label>Цвет передних фар</Label>
              <Swatches colors={HEAD} value={t.headTint} stock="Сток" onPick={set("headTint")} />
              <Slider label="Яркость фар" value={t.headPower} min={0.3} max={2} step={0.1} onChange={set("headPower")} fmt={pct} />
              <button className="btn mt-1 h-8 w-full text-xs" onClick={() => engine.toggleLights()}>Включить / выключить фары</button>
              <Label>Тонировка стёкол</Label>
              <Segmented value={t.tintRear ? "rear" : "all"} options={[["all", "Вкруг"], ["rear", "Задняя полусфера"]]} onChange={(v) => setTune({ tintRear: v === "rear" })} />
              <Slider label="Затемнение" value={t.tint} min={0} max={0.95} step={0.05} onChange={set("tint")} fmt={pct} />
              <Label>Неон под днищем (UnderGlow)</Label>
              <Swatches colors={GLOWS} value={t.glow} stock="Выкл" onPick={set("glow")} />
              <div className="mt-1">
                <Choices name="glowMode" options={GLOW_MODES} value={t.glowMode} onPick={(glowMode) => setTune({ glowMode, glow: t.glow || GLOWS[1] })} />
              </div>
              <Label>3D-номер: текст и регион</Label>
              <div className="flex gap-1">
                <input data-opt="plate" className={field} style={{ borderColor: "var(--line)" }} maxLength={9} placeholder="А777АА" value={t.plate} onChange={(e) => setTune({ plate: e.target.value })} />
                <input className={`${field} !w-16`} style={{ borderColor: "var(--line)" }} maxLength={3} placeholder="77" value={t.region} onChange={(e) => setTune({ region: e.target.value })} />
              </div>
              <div className="mt-1 text-[10px]" style={{ color: "var(--muted)" }}>Пустое поле — заводские таблички модели.</div>
            </>
          )}
          {tab === "engine" && (
            <>
              <Label>Прошивка</Label>
              <Choices name="stage" options={STAGES} value={t.stage} onPick={set("stage")} />
              <div className="mt-2 text-xs">
                {spec.name}: <b>{Math.round(spec.power * STAGE_TORQUE[t.stage])} л.с.</b> · {Math.round(spec.torque * STAGE_TORQUE[t.stage])} Нм · отсечка {spec.redline + t.stage * 200}
              </div>
              <button className="btn mt-2 h-8 w-full text-xs" onClick={() => engine.revTest()}>🔥 Проверить выхлоп</button>
              <Label>Настройка дрифта</Label>
              <Choices name="tyre" options={TYRES} value={t.tyre} onPick={set("tyre")} />
              <Slider label="Angle Kit (доп. выворот)" value={t.angle} min={0} max={25} step={1} onChange={set("angle")} fmt={(v) => `+${v}°`} />
              <Slider label="Базовый угол руля" value={settings.maxSteer} min={30} max={55} step={1} onChange={(maxSteer) => setSettings({ maxSteer })} fmt={(v) => `${v}°`} />
              <Slider label="Жёсткость подвески" value={settings.stiffness} min={0.5} max={2} step={0.1} onChange={(stiffness) => setSettings({ stiffness })} fmt={(v) => `${v.toFixed(1)}×`} />
              <Slider label="Баланс тормозов (перед)" value={t.brakeBias} min={0.45} max={0.75} step={0.01} onChange={set("brakeBias")} fmt={pct} />
            </>
          )}
        </div>
      </div>
    </>
  );
}

function Meter({ label, value, text }: { label: string; value: number; text: string }) {
  return (
    <div className="grid grid-cols-[1.9rem_1fr_2.7rem] items-center gap-1 text-[9px] leading-3 short:leading-[11px]">
      <span style={{ color: "var(--muted)" }}>{label}</span>
      <span className="h-1 overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
        <span className="block h-full rounded-full" style={{ width: pct(value), background: "var(--accent)" }} />
      </span>
      <span className="text-right tabular-nums">{text}</span>
    </div>
  );
}

function CarCard({ id, engine, settings }: { id: CarId; engine: Engine; settings: Settings }) {
  const spec = CAR_SPECS[id];
  const on = settings.car === id;
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (on) ref.current?.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
  }, [on]);
  return (
    <button
      ref={ref}
      data-car={id}
      className="glass w-36 shrink-0 cursor-pointer snap-start rounded-xl p-1.5 text-left short:w-32"
      style={on ? { borderColor: "var(--accent)", boxShadow: "inset 0 0 0 1px var(--accent)", background: "var(--glass-strong)" } : undefined}
      onClick={() => (on ? engine.retryCar() : selectCar(id))}
    >
      <div className="flex items-center gap-1">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full border" style={{ background: on ? settings.paint : (settings.paints[id] ?? DEFAULT_PAINT[id]), borderColor: "var(--line)" }} />
        <span className="min-w-0 flex-1 truncate text-[11px] font-bold">{spec.name}</span>
      </div>
      <div className="mt-1">
        <Meter label="Мощ." value={spec.power / 620} text={`${spec.power} лс`} />
        <Meter label="Масса" value={spec.mass / 2000} text={`${spec.mass} кг`} />
        <Meter label={spec.drive} value={spec.driftScore / 10} text={`${spec.driftScore}/10`} />
      </div>
    </button>
  );
}

/** Horizontally scrollable list of cars: swipe, scrollbar, mouse wheel or the arrows. */
export function CarStrip({ engine, settings, hidden }: { engine: Engine; settings: Settings; hidden: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const scroll = (dir: number) => ref.current?.scrollBy({ left: dir * 300, behavior: "smooth" });
  return (
    <div className={`pointer-events-auto flex min-w-0 flex-1 items-stretch gap-1 ${hidden ? "short:invisible" : ""}`}>
      <button aria-label="Листать влево" className="btn glass w-6 shrink-0 px-0" onClick={() => scroll(-1)}>‹</button>
      <div
        ref={ref}
        data-strip
        className="car-strip pan-x flex min-w-0 flex-1 snap-x gap-1.5 overflow-x-auto pb-1"
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
        }}
      >
        {CAR_LIST.map((c) => (
          <CarCard key={c.id} id={c.id} engine={engine} settings={settings} />
        ))}
      </div>
      <button aria-label="Листать вправо" className="btn glass w-6 shrink-0 px-0" onClick={() => scroll(1)}>›</button>
    </div>
  );
}
