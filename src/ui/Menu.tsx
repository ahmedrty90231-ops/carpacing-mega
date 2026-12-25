import { useState } from "react";
import type { Engine, Hud } from "../game/engine";
import { MISSIONS } from "../game/missions";
import { CAR_LIST } from "../game/cars";
import { selectCar, setSettings, type MapId, type Settings, type TimeOfDay } from "../game/settings";
import { Label, Segmented, Slider } from "./controls";
import { toggleFullscreen } from "./Hud";

export type Tab = "play" | "multi" | "missions" | "settings";

interface Props {
  hud: Hud;
  engine: Engine;
  settings: Settings;
  tab: Tab;
  setTab: (t: Tab) => void;
  onDrive: () => void;
  onGarage: () => void;
  invite: string;
}

const MAPS: [MapId, string][] = [
  ["mall", "Парковка ТЦ"],
  ["drift", "Дрифт-зона"],
  ["garage", "Паркинг 3 эт."],
];
const TIMES: [TimeOfDay, string][] = [
  ["day", "День"],
  ["evening", "Вечер"],
  ["night", "Ночь"],
];

function RoomSetup({ engine, settings, disabled }: { engine: Engine; settings: Settings; disabled: boolean }) {
  return (
    <>
      <Label>Автомобиль</Label>
      <div className="grid grid-cols-2 gap-1">
        {CAR_LIST.map((c) => (
          <button key={c.id} className={`btn min-h-9 px-1 text-xs ${settings.car === c.id ? "btn-on" : ""}`} onClick={() => selectCar(c.id)}>
            {c.name}
          </button>
        ))}
      </div>
      <Label>Локация {disabled && "(выбирает хост)"}</Label>
      <Segmented
        value={settings.map}
        options={MAPS}
        disabled={disabled}
        onChange={(map) => {
          setSettings({ map });
          engine.teleport(map);
        }}
      />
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
          <RoomSetup engine={engine} settings={settings} disabled={false} />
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
          <RoomSetup engine={engine} settings={settings} disabled={role !== "host"} />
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

export default function Menu(props: Props) {
  const { hud, engine, settings, tab, setTab, onDrive, onGarage } = props;
  const tabs: [Tab, string][] = [
    ["play", "Свободно"],
    ["multi", "Совместная игра"],
    ["missions", "Испытания"],
    ["settings", "Настройки"],
  ];
  return (
    <div className="absolute inset-0 flex justify-start p-2 sm:p-4">
      <div className="glass flex max-h-full w-full max-w-md flex-col rounded-2xl">
        <div className="flex items-center justify-between px-4 pt-3">
          <div>
            <div className="text-xl font-bold tracking-tight">GRAND PARKING</div>
            <div className="text-[11px]" style={{ color: "var(--muted)" }}>Симулятор вождения · парковки · дрифта</div>
          </div>
          <div className="flex gap-1">
            <button className="btn h-9 w-9" title="Тема" onClick={() => setSettings({ theme: settings.theme === "light" ? "dark" : "light" })}>
              {settings.theme === "light" ? "☾" : "☀"}
            </button>
            <button className="btn h-9 w-9" title="Полный экран" onClick={toggleFullscreen}>⛶</button>
            <button className="btn h-9 px-3 text-xs" onClick={onGarage}>Гараж</button>
          </div>
        </div>
        <div className="mt-2 px-4">
          <Segmented value={tab} options={tabs} onChange={setTab} />
        </div>
        {hud.loading < 1 && (
          <div className="mx-4 mt-2 text-[11px]" style={{ color: "var(--muted)" }}>
            Загрузка 3D-модели… {Math.round(hud.loading * 100)}%
            <div className="h-1 rounded" style={{ background: "var(--line)" }}>
              <div className="h-1 rounded" style={{ width: `${hud.loading * 100}%`, background: "var(--accent)" }} />
            </div>
          </div>
        )}
        <div className="pan-y min-h-0 flex-1 px-4 pt-1 pb-4">
          {tab === "play" && (
            <>
              <RoomSetup engine={engine} settings={settings} disabled={hud.room.role === "client"} />
              <Label>Трансмиссия</Label>
              <Segmented value={settings.transmission} options={[["auto", "АКПП"], ["manual", "МКПП (хардкор)"]]} onChange={(transmission) => setSettings({ transmission })} />
              <Label>Режим вождения</Label>
              <Segmented value={settings.drift ? "d" : "g"} options={[["g", "Grip — парковка"], ["d", "Drift"]]} onChange={(v) => setSettings({ drift: v === "d" })} />
              <button
                className="btn btn-on mt-4 h-12 w-full text-base"
                onClick={() => {
                  engine.exitMission();
                  onDrive();
                }}
              >
                Поехали
              </button>
            </>
          )}
          {tab === "multi" && <Multiplayer {...props} />}
          {tab === "missions" && (
            <div className="mt-2 space-y-2">
              {hud.room.role && <div className="text-xs">Выйдите из комнаты, чтобы проходить испытания.</div>}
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
          )}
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
                W/S — газ/тормоз · A/D — руль · Пробел — ручник · Shift — сцепление · Q/E — передача вниз/вверх · 1–5, R, N — передачи МКПП · P/R/N/F — АКПП · I — двигатель · L — фары · Z/C/X — поворотники · H — гудок · V — камера · M — коробка · G — дрифт · K — скрыть кнопки · T — чат · мышь и колесо — обзор · FPS: {hud.fps}
              </div>
              <div className="mt-3 text-[10px]" style={{ color: "var(--muted)" }}>
                Модели: Ferrari 458 (vicent091036, пример three.js), CarConcept и CesiumMilkTruck (Khronos glTF-Sample-Assets). HDR: репозиторий three.js.
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
