import { useEffect, useState, type ReactNode } from "react";
import { CAMERAS, type Engine, type Hud as HudData } from "../game/engine";
import { CAR_SPECS } from "../game/carSpecs";
import { hudLayout } from "../game/hudLayout";
import { touchInput } from "../game/input";
import { setSettings, type Settings } from "../game/settings";
import { Dial } from "./Gauges";
import { BigMap, MiniMap } from "./MiniMap";
import { ArrowPad, Handbrake, Pedals, Selector, SteeringWheel } from "./TouchControls";

export function toggleFullscreen() {
  const d = document as Document & { webkitFullscreenElement?: Element };
  if (document.fullscreenElement || d.webkitFullscreenElement) {
    void document.exitFullscreen?.();
    return;
  }
  const el = document.documentElement;
  el.requestFullscreen?.()
    .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape"))
    .catch(() => {});
}

function useViewport() {
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  useEffect(() => {
    const f = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  return size;
}

export function useCompact() {
  const [c, setC] = useState(window.innerHeight < 560 || window.innerWidth < 900);
  useEffect(() => {
    const f = () => setC(window.innerHeight < 560 || window.innerWidth < 900);
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  return c;
}

function TopButton({ on, onClick, title, children }: { on?: boolean; onClick?: () => void; title: string; children: ReactNode }) {
  return (
    <button title={title} aria-label={title} className={`btn pointer-events-auto h-8 min-w-8 px-2 text-xs ${on ? "btn-on" : ""}`} onClick={onClick}>
      {children}
    </button>
  );
}

function Parktronic({ sensors, height }: { sensors: number[]; height: number }) {
  const active = sensors.filter((s) => s < 999);
  if (!active.length) return null;
  const min = Math.min(...active);
  // positions around a top-down car, matching the 8 rays
  const pos: [number, number, number][] = [
    [22, 18, -45],
    [40, 10, -8],
    [60, 10, 8],
    [78, 18, 45],
    [22, 122, -135],
    [40, 130, -172],
    [60, 130, 172],
    [78, 122, 135],
  ];
  const color = (d: number) => (d < 40 ? "#d92d20" : d < 110 ? "#e8a317" : "#2e9e50");
  return (
    <div data-hud="parktronic" className="glass flex shrink-0 items-center gap-2 overflow-hidden rounded-xl px-2" style={{ height }}>
      <svg viewBox="0 0 100 140" style={{ height: height - 6, width: (height - 6) * 0.72 }}>
        <rect x="30" y="24" width="40" height="92" rx="14" fill="none" stroke="currentColor" strokeWidth="3" />
        <path d="M36 50 Q50 42 64 50 M36 94 Q50 100 64 94" fill="none" stroke="currentColor" strokeWidth="2" />
        {pos.map(([x, y, r], i) => {
          const d = sensors[i];
          const n = d >= 999 ? 0 : d < 40 ? 3 : d < 110 ? 2 : 1;
          return (
            <g key={i} transform={`translate(${x} ${y}) rotate(${r})`}>
              {[0, 1, 2].map((k) => (
                <path key={k} d={`M-8 ${-k * 6 + 2} Q0 ${-k * 6 - 3} 8 ${-k * 6 + 2}`} fill="none" strokeWidth="3.5" stroke={n && k >= 3 - n ? color(d) : "rgba(128,128,128,0.25)"} />
              ))}
            </g>
          );
        })}
      </svg>
      <div className="w-16 text-center">
        <div className="text-xl leading-tight font-bold tabular-nums" style={{ color: color(min) }}>
          {min}
        </div>
        <div className="text-[10px]" style={{ color: "var(--muted)" }}>
          см до препятствия
        </div>
      </div>
    </div>
  );
}

function VoicePanel({ hud, engine }: { hud: HudData; engine: Engine }) {
  const { mode, muted, talking } = hud.voice;
  const modes = [
    ["off", "Выкл"],
    ["ptt", "Рация"],
    ["open", "Всегда"],
  ] as const;
  return (
    <div className="glass pointer-events-auto flex w-max items-center gap-1 rounded-xl p-1">
      <span className="px-1 text-xs" title="Голосовой чат">{talking ? "🔴" : "🎙"}</span>
      {modes.map(([id, label]) => (
        <button key={id} className={`btn h-7 px-2 text-[11px] ${mode === id ? "btn-on" : ""}`} onClick={() => engine.setVoiceMode(id)}>
          {label}
        </button>
      ))}
      {mode === "ptt" && (
        <button
          className={`btn h-7 touch-none px-3 text-[11px] select-none ${talking ? "btn-on" : ""}`}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            engine.talk(true);
          }}
          onPointerUp={() => engine.talk(false)}
          onPointerCancel={() => engine.talk(false)}
        >
          Говорить (V)
        </button>
      )}
      <button className={`btn h-7 px-2 text-[11px] ${muted ? "btn-on" : ""}`} title="Не слышать других" onClick={() => engine.toggleMute()}>
        {muted ? "🔇 Mute" : "🔊 Mute"}
      </button>
    </div>
  );
}

function Chat({ hud, engine }: { hud: HudData; engine: Engine }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [seen, setSeen] = useState(0);
  const last = hud.chat[hud.chat.length - 1]?.id ?? 0;
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.code === "Enter" || e.code === "KeyT") && (e.target as HTMLElement).tagName !== "INPUT") {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);
  useEffect(() => {
    if (open) setSeen(last);
  }, [open, last]);
  const unread = hud.chat.filter((m) => m.id > seen).length;

  return (
    <div className="flex w-56 flex-col items-start gap-1">
      <button className="btn glass pointer-events-auto h-8 px-3 text-xs" onClick={() => setOpen(!open)}>
        Чат · {hud.room.code} · {hud.room.players.length + 1}/8
        {unread > 0 && !open && <span className="rounded-full px-1.5 text-[10px] text-white" style={{ background: "var(--accent)" }}>{unread}</span>}
      </button>
      {!open && last > seen && (
        <div className="glass max-w-full truncate rounded-lg px-2 py-1 text-xs">
          <b>{hud.chat[hud.chat.length - 1].name}:</b> {hud.chat[hud.chat.length - 1].text}
        </div>
      )}
      {open && (
        <div className="glass pointer-events-auto w-full rounded-xl p-2 text-xs">
          <div className="pan-y flex max-h-28 flex-col-reverse">
            {[...hud.chat].reverse().map((m) => (
              <div key={m.id} className="break-words">
                <b>{m.name}:</b> {m.text}
              </div>
            ))}
          </div>
          <form
            className="mt-1 flex gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              engine.sendChat(text);
              setText("");
              (document.activeElement as HTMLElement)?.blur();
              setOpen(false);
            }}
          >
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
              placeholder="Сообщение…"
              maxLength={160}
              autoFocus
              className="min-w-0 flex-1 rounded-md border bg-transparent px-2 py-1 outline-none"
              style={{ borderColor: "var(--line)" }}
            />
            <button className="btn px-2">➤</button>
          </form>
        </div>
      )}
    </div>
  );
}

export default function Hud({ hud, engine, settings, onMenu }: { hud: HudData; engine: Engine; settings: Settings; onMenu: () => void }) {
  const compact = useCompact();
  const manual = settings.transmission === "manual";
  const touch = settings.touch;
  const [toast, setToast] = useState("");
  useEffect(() => {
    if (!hud.toast) return;
    setToast(hud.toast.text);
    const t = setTimeout(() => setToast(""), 3200);
    return () => clearTimeout(t);
  }, [hud.toast?.id]);

  const view = useViewport();
  const [mapOpen, setMapOpen] = useState(false);
  const mapSize = compact ? Math.round(Math.max(76, Math.min(104, view.height * 0.24))) : 148;
  const layout = hudLayout({ ...view, touch, manual, camera: hud.camera, arrows: settings.controls === "arrows" });
  const dial = `${layout.dial}px`;
  const spec = CAR_SPECS[settings.car];
  const reversing = hud.gear === "R" && hud.camera !== 3;
  const m = hud.mission;
  const arrow = (side: "left" | "right") => {
    const lit = hud.blink && (hud[side] || hud.hazard);
    return <span style={{ color: lit ? "#22a447" : undefined, opacity: lit ? 1 : 0.6 }}>{side === "left" ? "◀" : "▶"}</span>;
  };

  return (
    <div className="pointer-events-none absolute inset-0" style={{ padding: "env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)" }}>
      <div className="relative h-full w-full">
        {/* top bar */}
        <div className="absolute top-1 left-1.5">
          <MiniMap hud={hud} size={mapSize} onOpen={() => setMapOpen(true)} />
          <FriendArrows friends={hud.friends} />
        </div>
        <div className="absolute top-1 right-1.5 flex flex-wrap items-start justify-between gap-1" style={{ left: mapSize + 14 }}>
          <div className="glass flex gap-1 rounded-xl p-1">
            <TopButton title="Меню (Esc)" onClick={onMenu}>☰</TopButton>
            <TopButton title="Камера (B)" onClick={() => engine.cycleCamera()}>
              📷 <span className="hidden sm:inline">{CAMERAS[hud.camera]}</span>
            </TopButton>
            <TopButton title="Трансмиссия (M)" onClick={() => setSettings({ transmission: manual ? "auto" : "manual" })}>
              {manual ? "МКПП" : "АКПП"}
            </TopButton>
            <TopButton title="Режим вождения (G)" on={settings.drift} onClick={() => setSettings({ drift: !settings.drift })}>
              {settings.drift ? "DRIFT" : "GRIP"}
            </TopButton>
            {touch && (
              <TopButton
                title="Способ руления: руль 900° или стрелочки"
                onClick={() => {
                  touchInput.steer = 0;
                  touchInput.steering = false;
                  setSettings({ controls: settings.controls === "wheel" ? "arrows" : "wheel" });
                }}
              >
                {settings.controls === "wheel" ? "Руль" : "◀▶"}
              </TopButton>
            )}
            <TopButton title="Вернуть машину (Backspace)" onClick={() => engine.resetCar()}>↺</TopButton>
            <TopButton title="Переставить машину на ближайшую дорогу" onClick={() => engine.toRoad()}>На дорогу</TopButton>
            {hud.door !== null && (
              <TopButton title="Дверь водителя (O)" on={hud.door} onClick={() => engine.toggleDoor()}>
                🚪 {hud.door ? "Закрыть" : "Открыть"}
              </TopButton>
            )}
          </div>
          <div className="glass flex gap-1 rounded-xl p-1">
            <TopButton title="Запуск двигателя (I)" on={!hud.engineOn} onClick={() => engine.toggleEngine()}>
              {hud.engineOn ? "STOP" : "START"}
            </TopButton>
            <TopButton title="Фары (L)" on={hud.lights} onClick={() => engine.toggleLights()}>
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M14 5c-4 0-4 14 0 14 9 0 9-14 0-14zM2 8l7 1M2 12h7M2 16l7-1" />
              </svg>
            </TopButton>
            <TopButton title="Левый поворотник (Z)" onClick={() => engine.toggleSignal("left")}>{arrow("left")}</TopButton>
            <TopButton title="Аварийка (X)" on={hud.hazard} onClick={() => engine.toggleHazard()}>▲</TopButton>
            <TopButton title="Правый поворотник (C)" onClick={() => engine.toggleSignal("right")}>{arrow("right")}</TopButton>
            <button
              title="Гудок (H)"
              className="btn pointer-events-auto h-8 min-w-8 px-2 text-xs"
              onPointerDown={() => (touchInput.horn = true)}
              onPointerUp={() => (touchInput.horn = false)}
              onPointerLeave={() => (touchInput.horn = false)}
              onPointerCancel={() => (touchInput.horn = false)}
            >
              📢
            </button>
            <TopButton title="Сенсорные кнопки (K)" on={touch} onClick={() => setSettings({ touch: !touch })}>🕹</TopButton>
            <TopButton title="Полный экран" onClick={toggleFullscreen}>⛶</TopButton>
          </div>
        </div>

        {/* left column: chat and mission */}
        <div className="absolute left-2 flex flex-col gap-1.5" style={{ top: mapSize + 10 }}>
          {hud.room.role && <Chat hud={hud} engine={engine} />}
          {hud.room.role && hud.friends.length > 0 && (
            <div className="pointer-events-auto flex flex-col items-end gap-1">
              {hud.friends.map((f) => (
                <button key={f.id} data-friend={f.id} className="btn min-h-7 px-2 text-[11px]" onClick={() => engine.goToFriend(f.id)}>
                  К другу: {f.name} · {Math.round(f.dist)} м
                </button>
              ))}
            </div>
          )}
          {hud.room.role && <VoicePanel hud={hud} engine={engine} />}
          {hud.room.role && (
            <div className="glass w-max rounded-lg px-2 py-0.5 text-[10px]">
              Брокер: {hud.room.broker} · {hud.room.transport === "p2p" ? "WebRTC" : hud.room.transport === "relay" ? "MQTT" : "ждём игроков"}
            </div>
          )}
          {hud.room.status === "reconnecting" && (
            <div className="glass rounded-lg px-2 py-1 text-xs font-semibold" style={{ color: "var(--accent)" }}>⟳ Переподключение…</div>
          )}
          {m && m.status === "run" && (
            <div className="glass w-52 rounded-xl p-2 text-xs">
              <div className="flex justify-between font-bold">
                <span className="truncate">{m.id}. {m.title}</span>
                <span className="tabular-nums">{m.time.toFixed(0)}с</span>
              </div>
              {!compact && <div className="mt-1" style={{ color: "var(--muted)" }}>{m.brief}</div>}
              <div className="mt-1 font-semibold" style={{ color: "var(--accent)" }}>{m.message}</div>
              <div style={{ color: "var(--muted)" }}>До места {m.distance.toFixed(1)} м · угол {m.angle.toFixed(0)}°</div>
            </div>
          )}
        </div>

        {/* drift score */}
        {settings.drift && !m && (
          <div className="absolute top-20 right-2 text-right sm:top-12">
            <div className="glass inline-block min-w-32 rounded-xl px-3 py-1">
              <div className="text-[10px] font-semibold tracking-widest" style={{ color: "var(--muted)" }}>
                ДРИФТ-СЧЁТ · РЕКОРД {hud.drift.best}
              </div>
              <div className="text-xl font-bold tabular-nums">{hud.drift.total}</div>
              {hud.drift.combo > 0 && (
                <div className="font-bold tabular-nums" style={{ color: "var(--accent)" }}>
                  +{Math.round(hud.drift.combo)} ×{hud.drift.mult}
                  <div className="text-[10px]">{hud.drift.label} · {Math.round(hud.drift.angle)}°</div>
                </div>
              )}
            </div>
          </div>
        )}

        {toast && (
          <div
            className="glass absolute z-10 w-max rounded-xl px-3 py-2 text-center text-sm font-semibold"
            style={
              // while reversing keep clear of the camera window and the parktronic
              reversing && view.width >= 560
                ? { top: 48, left: 8, maxWidth: (view.width - layout.pip.width) / 2 - 20 }
                : { top: reversing ? layout.pip.top + layout.pip.height + 6 : "30%", left: "50%", transform: "translateX(-50%)", maxWidth: "70%" }
            }
          >
            {toast}
          </div>
        )}

        {/* cockpit: speed and gear projected above the bonnet */}
        {hud.camera === 1 && (
          <div
            data-hud="projection"
            className="absolute top-[47%] left-1/2 flex -translate-x-1/2 items-baseline gap-2 tabular-nums"
            style={{ color: "#8fffd0", opacity: 0.78, textShadow: "0 0 8px rgba(0,0,0,0.85), 0 0 14px rgba(60,255,180,0.5)" }}
          >
            <span className="text-3xl font-bold">{Math.round(hud.speed)}</span>
            <span className="text-[10px]">км/ч</span>
            <span className="text-2xl font-bold">{hud.gear}</span>
          </div>
        )}

        {/* bottom centre: parktronic and instruments */}
        <div data-hud="cluster" className="absolute flex w-max -translate-x-1/2 flex-col items-center gap-1" style={{ bottom: layout.bottom, left: `calc(50% + ${layout.offset}px)` }}>
          <Parktronic sensors={hud.sensors} height={layout.parkHeight} />
          <div data-hud="dials" className="flex items-end gap-1">
            <Dial value={hud.rpm / 1000} max={spec.dialMax} step={1} minor={0.5} redFrom={Math.floor(spec.redline / 500) / 2} label="×1000 об/мин" sub={hud.gear} size={dial} />
            <Dial value={hud.speed} max={300} step={60} minor={20} label="км/ч" sub={String(Math.round(hud.speed))} size={dial} />
          </div>
          {!touch && (
            <div className="hidden text-center text-[10px] whitespace-nowrap text-white drop-shadow md:block">
              WASD/стрелки — руль и педали · Пробел — ручник · Shift — сцепление · Q/E — передачи · B — камера · V — рация · G — дрифт · H — гудок
            </div>
          )}
        </div>

        {/* bottom left: wheel */}
        {touch && (
          <div data-hud="wheel" className="absolute bottom-2 left-3">
            {settings.controls === "arrows" ? (
              <ArrowPad size={compact ? "min(46vh, 24vw)" : "240px"} />
            ) : (
              <SteeringWheel steer={hud.steer} size={compact ? "min(46vh, 24vw)" : "240px"} />
            )}
          </div>
        )}

        {/* bottom right: pedals, selector, handbrake */}
        <div data-hud="controls" className="absolute right-2 bottom-2 flex items-end gap-2">
          <div className="flex flex-col items-center gap-2">
            {touch && <Handbrake active={hud.handbrake} size={compact ? "min(17vh, 68px)" : "84px"} />}
            <Selector hud={hud} manual={manual} engine={engine} gears={spec.manual.length} />
          </div>
          {touch && <Pedals hud={hud} manual={manual} compact={compact} />}
        </div>

        {mapOpen && <BigMap hud={hud} engine={engine} onClose={() => setMapOpen(false)} />}

        {m && m.status !== "run" && (
          <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/35">
            <div className="glass w-80 rounded-2xl p-5 text-center" style={{ background: "var(--glass-strong)" }}>
              <div className="text-xs font-bold tracking-widest" style={{ color: "var(--muted)" }}>ИСПЫТАНИЕ {m.id}</div>
              <div className="my-1 text-2xl font-bold">{m.status === "success" ? "Зачёт" : "Не сдано"}</div>
              {m.status === "success" && <div className="text-3xl" style={{ color: "#d9a514" }}>{"★".repeat(m.stars) + "☆".repeat(3 - m.stars)}</div>}
              <div className="mb-3 text-sm">{m.message}</div>
              <div className="flex justify-center gap-2">
                <button className="btn h-9 px-4" onClick={() => engine.startMission(m.id)}>Заново</button>
                {m.status === "success" && m.id < 5 && (
                  <button className="btn btn-on h-9 px-4" onClick={() => engine.startMission(m.id + 1)}>Следующее</button>
                )}
                <button
                  className="btn h-9 px-4"
                  onClick={() => {
                    engine.exitMission();
                    onMenu();
                  }}
                >
                  Меню
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Arrows on the screen edge towards players who are out of view. */
function FriendArrows({ friends }: { friends: HudData["friends"] }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-10">
      {friends
        .filter((f) => !f.onScreen)
        .map((f) => {
          const x = Math.sin(f.angle);
          const y = -Math.cos(f.angle);
          const k = 1 / Math.max(Math.abs(x), Math.abs(y), 1e-3);
          return (
            <div key={f.id} data-arrow={f.id} className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center" style={{ left: `${50 + x * k * 43}%`, top: `${50 + y * k * 38}%` }}>
              <span className="text-3xl leading-none drop-shadow-lg" style={{ color: "#12b5e5", transform: `rotate(${f.angle}rad)` }}>▲</span>
              <span className="rounded bg-black/65 px-1.5 text-[11px] font-bold text-white">{f.name} · {Math.round(f.dist)} м</span>
            </div>
          );
        })}
    </div>
  );
}
