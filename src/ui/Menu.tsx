import { useEffect, useState } from "react";
import type { Engine, Hud } from "../game/engine";
import { PLACES } from "../game/city";
import { MISSIONS } from "../game/missions";
import { CAR_LIST } from "../game/cars";
import { CAR_SPECS } from "../game/carSpecs";
import { probeBroker } from "../game/net";
import { DEFAULT_PAINT, selectCar, setSettings, type CarId, type Settings, type TimeOfDay } from "../game/settings";
import { Label, Segmented, Slider } from "./controls";
import Garage from "./Garage";
import { toggleFullscreen } from "./Hud";

export type Tab = "play" | "multi" | "missions" | "garage" | "settings";

interface Props {
  hud: Hud;
  engine: Engine;
  settings: Settings;
  tab: Tab;
  setTab: (t: Tab) => void;
  onDrive: () => void;
  invite: string;
}

const TIMES: [TimeOfDay, string][] = [
  ["day", "☀ День"],
  ["evening", "◒ Вечер"],
  ["night", "☾ Ночь"],
];
const TABS: [Tab, string][] = [
  ["play", "Свободная"],
  ["multi", "Онлайн"],
  ["missions", "Испытания"],
  ["garage", "Гараж"],
  ["settings", "Настройки"],
];

function Locations({ hud, engine, settings, disabled }: { hud: Hud; engine: Engine; settings: Settings; disabled?: boolean }) {
  return (
    <div className="no-bar pan-x flex max-w-full gap-1 overflow-x-auto">
      <button className={`btn glass h-8 shrink-0 px-3 text-xs ${hud.pending ? "" : "btn-on"}`} onClick={() => engine.chooseLocation(null)}>
        С ходу
      </button>
      {PLACES.map((p) => (
        <button
          key={p.id}
          disabled={disabled}
          className={`btn glass h-8 shrink-0 px-3 text-xs ${hud.pending === p.id ? "btn-on" : ""}`}
          onClick={() => engine.chooseLocation(p.id)}
          title={settings.map === p.id ? "Последняя выбранная точка" : undefined}
        >
          <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
          {p.name}
        </button>
      ))}
    </div>
  );
}

function RoomSetup({ hud, engine, settings, disabled }: { hud: Hud; engine: Engine; settings: Settings; disabled: boolean }) {
  return (
    <>
      <Label>Точка старта {disabled && "(комнату настраивает хост)"}</Label>
      <Locations hud={hud} engine={engine} settings={settings} />
      <Label>Время суток</Label>
      <Segmented value={settings.time} options={TIMES} disabled={disabled} onChange={(time) => setSettings({ time })} />
    </>
  );
}

function Multiplayer({ hud, engine, settings, onDrive, invite }: Props) {
  const [code, setCode] = useState(invite);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const { role, players } = hud.room;
  // native builds have no public address: set VITE_PUBLIC_URL, otherwise only the code is copied
  const web = import.meta.env.VITE_PUBLIC_URL || (location.protocol.startsWith("http") && location.hostname !== "localhost" ? location.origin + location.pathname : "");
  const link = web ? `${web}?room=${hud.room.code}` : hud.room.code;

  const run = async (label: string, fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(label);
    setError("");
    try {
      await fn();
      after?.();
    } catch (e) {
      setError((e as Error).message || "Ошибка соединения");
      engine.leaveRoom();
    }
    setBusy("");
  };

  return (
    <div>
      <Label>Никнейм</Label>
      <input
        value={settings.nickname}
        maxLength={18}
        onChange={(e) => setSettings({ nickname: e.target.value })}
        className="h-10 w-full rounded-lg border bg-transparent px-3 text-sm font-semibold outline-none"
        style={{ borderColor: "var(--line)" }}
      />

      {!role ? (
        <>
          <RoomSetup hud={hud} engine={engine} settings={settings} disabled={false} />
          <button className="btn btn-on mt-3 h-11 w-full" disabled={!!busy} onClick={() => run("host", () => engine.hostRoom())}>
            {busy === "host" ? "Создаём комнату…" : "Создать хост"}
          </button>
          <Label>Присоединиться по коду</Label>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (code.length === 4) void run("join", () => engine.joinRoom(code), onDrive);
            }}
          >
            <input
              value={code}
              inputMode="numeric"
              placeholder="0000"
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
              className="h-11 w-28 rounded-lg border bg-transparent text-center text-xl font-bold tracking-[0.3em] outline-none"
              style={{ borderColor: "var(--line)" }}
            />
            <button className="btn h-11 flex-1" disabled={code.length !== 4 || !!busy}>
              {busy === "join" ? "Подключаемся…" : "Присоединиться"}
            </button>
          </form>
        </>
      ) : (
        <>
          <div className="mt-3 rounded-xl border p-3 text-center" style={{ borderColor: "var(--line)" }}>
            <div className="text-xs" style={{ color: "var(--muted)" }}>{role === "host" ? "Вы — хост. Код комнаты" : "Вы в комнате"}</div>
            <div className="text-4xl font-bold tracking-[0.3em] tabular-nums">{hud.room.code}</div>
            <button
              className="btn mt-2 h-9 w-full text-xs"
              onClick={() => {
                navigator.clipboard
                  ?.writeText(link)
                  .then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  })
                  .catch(() => window.prompt("Ссылка-приглашение", link));
              }}
            >
              {copied ? "Скопировано ✓" : web ? "Копировать ссылку-приглашение" : "Копировать код комнаты"}
            </button>
          </div>
          <RoomSetup hud={hud} engine={engine} settings={settings} disabled={role !== "host"} />
          <Label>Игроки {players.length + 1}/8</Label>
          <div className="space-y-1 text-sm">
            <div className="font-semibold">● {settings.nickname} (вы)</div>
            {players.map((p) => (
              <div key={p.id} className="flex items-center justify-between">
                <span>● {p.name}</span>
                {role === "host" && (
                  <button className="btn h-7 px-2 text-xs" onClick={() => engine.kick(p.id)}>Удалить</button>
                )}
              </div>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <button className="btn btn-on h-11 flex-1" onClick={onDrive}>За руль</button>
            <button className="btn h-11 px-4" onClick={() => engine.leaveRoom()}>Выйти</button>
          </div>
        </>
      )}
      {error && <div className="mt-2 text-sm font-semibold" style={{ color: "var(--accent)" }}>{error}</div>}
      <p className="mt-3 text-[11px]" style={{ color: "var(--muted)" }}>
        {role && hud.room.transport === "relay"
          ? "Связь через MQTT-брокер (прямой канал не поднялся)."
          : role && hud.room.transport === "p2p"
            ? "Прямое соединение WebRTC."
            : "WebRTC (STUN), при закрытом NAT — через публичный MQTT-брокер."}{" "}
        Хост должен держать вкладку открытой. Брокер публичный: не пишите в чат личное.
      </p>
    </div>
  );
}

function Missions({ hud, engine, onDrive }: Props) {
  return (
    <div className="mt-2 space-y-2">
      {hud.room.role && <div className="text-xs">Выйдите из комнаты, чтобы проходить испытания.</div>}
      {hud.mission?.status === "run" && (
        <button className="btn btn-on h-11 w-full" onClick={onDrive}>
          Продолжить «{hud.mission.title}»
        </button>
      )}
      {MISSIONS.map((m) => {
        const stars = Number(localStorage.getItem("apex-stars-" + m.id) || 0);
        return (
          <button
            key={m.id}
            disabled={!!hud.room.role}
            className="btn w-full !justify-between px-3 py-2 text-left"
            onClick={() => {
              onDrive();
              engine.startMission(m.id);
            }}
          >
            <span className="min-w-0">
              <span className="block text-sm">{m.id}. {m.title}</span>
              <span className="block text-[11px] font-normal" style={{ color: "var(--muted)" }}>{m.brief}</span>
            </span>
            <span className="shrink-0 text-right text-[11px]">
              <span className="block">{m.level}</span>
              <span style={{ color: "#c99400" }}>{"★".repeat(stars) + "☆".repeat(3 - stars)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function SettingsPanel({ hud, settings }: Props) {
  const tab = "settings";
  return (
    <>
          {tab === "settings" && (
            <>
              <Label>Графика</Label>
              <Segmented value={settings.quality} options={[["phone", "Смартфон 60 FPS"], ["high", "Высокие"], ["ultra", "Ультра ПК"]]} onChange={(quality) => setSettings({ quality })} />
              <Label>Оформление</Label>
              <Segmented value={settings.theme} options={[["light", "Светлая"], ["dark", "Тёмная"]]} onChange={(theme) => setSettings({ theme })} />
              <Label>Сенсорные кнопки</Label>
              <Segmented value={settings.touch ? "1" : "0"} options={[["1", "Показывать"], ["0", "Скрыть"]]} onChange={(v) => setSettings({ touch: v === "1" })} />
              <Label>Управление (сенсорное)</Label>
              <Segmented value={settings.controls} options={[["wheel", "Руль 900°"], ["arrows", "Стрелочки"]]} onChange={(controls) => setSettings({ controls, touch: true })} />
              <Slider label="Громкость" value={settings.volume} min={0} max={1} step={0.05} onChange={(volume) => setSettings({ volume })} fmt={(v) => `${Math.round(v * 100)}%`} />
              <Label>Клавиатура</Label>
              <div className="text-xs leading-5" style={{ color: "var(--muted)" }}>
                W/S — газ/тормоз · A/D — руль · Пробел — ручник · Shift — сцепление · Q/E — передача вниз/вверх · 1–5, R, N — передачи МКПП · P/R/N/F — АКПП · I — двигатель · L — фары · Z/C/X — поворотники · H — гудок · B — камера · V — рация · O — дверь Porsche · M — коробка · G — дрифт · K — скрыть кнопки · T — чат · мышь и колесо — обзор · FPS: {hud.fps}
              </div>
              <div className="mt-3 text-[10px]" style={{ color: "var(--muted)" }}>
                Модели: Ferrari 458 (vicent091036, пример three.js), CarConcept и CesiumMilkTruck (Khronos glTF-Sample-Assets). HDR: репозиторий three.js.
              </div>
            </>
          )}
    </>
  );
}

function Meter({ label, value, text }: { label: string; value: number; text: string }) {
  return (
    <div className="grid grid-cols-[2.6rem_1fr_2.9rem] items-center gap-1 text-[9px] leading-3 short:leading-[11px]">
      <span style={{ color: "var(--muted)" }}>{label}</span>
      <span className="h-1 overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
        <span className="block h-full rounded-full" style={{ width: `${Math.round(value * 100)}%`, background: "var(--accent)" }} />
      </span>
      <span className="text-right tabular-nums">{text}</span>
    </div>
  );
}

function CarCard({ id, settings }: { id: CarId; settings: Settings }) {
  const spec = CAR_SPECS[id];
  const on = settings.car === id;
  const colour = on ? settings.paint : (settings.paints[id] ?? DEFAULT_PAINT[id]);
  return (
    <button
      data-car={id}
      className="glass w-44 shrink-0 cursor-pointer snap-start rounded-xl p-2 text-left transition-transform short:w-36 short:p-1.5"
      style={on ? { borderColor: "var(--accent)", boxShadow: "inset 0 0 0 1px var(--accent)", background: "var(--glass-strong)" } : undefined}
      onClick={(e) => {
        selectCar(id);
        e.currentTarget.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
      }}
    >
      <div className="flex items-center gap-1.5">
        <span className="h-3 w-3 shrink-0 rounded-full border" style={{ background: colour, borderColor: "var(--line)" }} />
        <span className="min-w-0 flex-1 truncate text-xs font-bold short:text-[11px]">{spec.name}</span>
        <span className="rounded border px-1 text-[9px] font-bold" style={{ borderColor: "var(--line)" }}>{spec.drive}</span>
      </div>
      <div className="mt-1.5 short:mt-1">
        <Meter label="Мощн." value={spec.power / 620} text={`${spec.power} лс`} />
        <Meter label="Масса" value={spec.mass / 2000} text={`${spec.mass} кг`} />
        <Meter label="Дрифт" value={spec.driftScore / 10} text={`${spec.driftScore}/10`} />
      </div>
    </button>
  );
}

function Mini<T extends string>({ value, options, onChange, disabled }: { value: T; options: [T, string][]; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <div className="glass grid auto-cols-fr grid-flow-col gap-0.5 rounded-xl p-0.5">
      {options.map(([v, label]) => (
        <button key={v} disabled={disabled} className={`btn !border-transparent h-7 px-1.5 text-[11px] whitespace-nowrap short:h-6 short:text-[10px] ${value === v ? "btn-on" : ""}`} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Result of the last broker probe, shared between menu openings. */
let brokerOk: boolean | null = null;

export default function Menu(props: Props) {
  const { hud, engine, settings, tab, setTab, onDrive } = props;
  const [broker, setBroker] = useState(brokerOk);
  useEffect(() => {
    let alive = true;
    void probeBroker().then((ok) => {
      brokerOk = ok;
      if (alive) setBroker(ok);
    });
    return () => {
      alive = false;
    };
  }, []);
  const online = hud.room.role ? hud.room.status === "online" : broker === true;
  const panel = tab === "multi" || tab === "missions" || tab === "settings";
  const running = hud.mission?.status === "run";
  const drive = () => {
    if (!(tab === "missions" && running)) engine.exitMission();
    onDrive();
  };

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col gap-2 p-2 sm:p-3" style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))", paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}>
      <header className="strip pointer-events-auto flex shrink-0 items-center gap-2 rounded-2xl px-2 py-1.5 short:py-1">
        <div className="hidden px-2 text-sm font-bold tracking-[0.18em] lg:block">GRAND PARKING</div>
        <nav className="no-bar pan-x flex min-w-0 flex-1 gap-1 overflow-x-auto lg:justify-center">
          {TABS.map(([id, label]) => (
            <button key={id} data-tab={id} className={`tab ${tab === id ? "tab-on" : ""}`} onClick={() => setTab(id)}>
              {label}
              {id === "multi" && (
                <span
                  title={online ? "MQTT: на связи" : "MQTT: соединение…"}
                  className={`h-2 w-2 rounded-full ${online ? "" : "animate-pulse"}`}
                  style={{ background: online ? "#2fbf5b" : "#e8b317" }}
                />
              )}
            </button>
          ))}
        </nav>
        <button className="btn h-8 w-8 shrink-0" title="Светлая / тёмная тема" onClick={() => setSettings({ theme: settings.theme === "light" ? "dark" : "light" })}>
          {settings.theme === "light" ? "☾" : "☀"}
        </button>
        <button className="btn hidden h-8 w-8 shrink-0 sm:inline-flex" title="Полный экран" onClick={toggleFullscreen}>⛶</button>
      </header>

      {tab === "play" && (
        <div className="pointer-events-auto flex shrink-0 flex-wrap items-center justify-center gap-1 short:flex-nowrap">
          <Locations hud={hud} engine={engine} settings={settings} disabled={false} />
          <button className="btn glass h-8 px-3 text-xs" onClick={() => setSettings({ drift: !settings.drift })}>
            Режим: {settings.drift ? "Drift" : "Grip"}
          </button>
        </div>
      )}
      {hud.loading < 1 && (
        <div className="glass mx-auto w-56 shrink-0 rounded-lg px-3 py-1 text-[11px]">
          Загрузка 3D-модели… {Math.round(hud.loading * 100)}%
          <div className="h-1 rounded" style={{ background: "var(--line)" }}>
            <div className="h-1 rounded" style={{ width: `${hud.loading * 100}%`, background: "var(--accent)" }} />
          </div>
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        {panel && (
          <div className="glass pointer-events-auto absolute top-0 left-0 z-10 flex max-h-full w-full max-w-sm flex-col rounded-2xl short:max-h-[calc(100%+9.5rem)]" style={{ background: "var(--glass-strong)" }}>
            <div className="pan-y min-h-0 flex-1 px-4 pt-1 pb-3">
              {tab === "multi" && <Multiplayer {...props} />}
              {tab === "missions" && <Missions {...props} />}
              {tab === "settings" && <SettingsPanel {...props} />}
            </div>
          </div>
        )}
        {tab === "garage" && <Garage engine={engine} settings={settings} />}
      </div>

      <footer className="flex shrink-0 items-end gap-2 portrait:flex-col portrait:items-stretch">
        <div className={`no-bar pan-x pointer-events-auto flex min-w-0 flex-1 snap-x gap-2 overflow-x-auto ${panel ? "short:invisible" : ""}`}>
          {CAR_LIST.map((c) => (
            <CarCard key={c.id} id={c.id} settings={settings} />
          ))}
        </div>
        <div className="pointer-events-auto flex w-60 shrink-0 flex-col gap-1 short:w-52 portrait:w-full">
          {/* the garage panel needs the room on a landscape phone */}
          <div className={`flex flex-col gap-1 ${tab === "garage" ? "short:hidden" : ""}`}>
          <Mini value={settings.time} options={TIMES} disabled={hud.room.role === "client"} onChange={(time) => setSettings({ time })} />
          <Mini value={settings.transmission} options={[["auto", "АКПП"], ["manual", "МКПП"]]} onChange={(transmission) => setSettings({ transmission })} />
          <Mini value={settings.controls} options={[["wheel", "Руль 900°"], ["arrows", "Стрелочки"]]} onChange={(controls) => setSettings({ controls, touch: true })} />
          </div>
          <button data-drive className="btn btn-on h-14 w-full rounded-xl text-xl font-bold tracking-wide shadow-xl short:h-11 short:text-lg" onClick={drive}>
            {tab === "missions" && running ? "Продолжить ▶" : "Выехать ▶"}
          </button>
        </div>
      </footer>
    </div>
  );
}
