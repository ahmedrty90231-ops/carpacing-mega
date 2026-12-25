import { useCallback, useEffect, useRef, useState } from "react";
import { Engine, type Hud as HudData, type Mode } from "./game/engine";
import { useSettings } from "./game/settings";
import Hud from "./ui/Hud";
import Menu, { type Tab } from "./ui/Menu";

const invite = (new URLSearchParams(location.search).get("room") ?? "").replace(/\D/g, "").slice(0, 4);

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [hud, setHud] = useState<HudData | null>(null);
  const [mode, setMode] = useState<Mode>("menu");
  const [tab, setTab] = useState<Tab>(invite ? "multi" : "play");
  const [error, setError] = useState("");
  const settings = useSettings();

  useEffect(() => {
    let e: Engine;
    try {
      e = new Engine(host.current!);
    } catch (err) {
      console.error(err);
      setError("Не удалось запустить WebGL. Обновите браузер или включите аппаратное ускорение.");
      return;
    }
    setEngine(e);
    const off = e.onHud(setHud);
    const block = (ev: Event) => ev.preventDefault();
    // stop pinch zoom / context menu on iOS and Android
    document.addEventListener("gesturestart", block);
    document.addEventListener("contextmenu", block);
    document.addEventListener("dblclick", block);
    return () => {
      off();
      e.dispose();
      document.removeEventListener("gesturestart", block);
      document.removeEventListener("contextmenu", block);
      document.removeEventListener("dblclick", block);
    };
  }, []);

  const go = useCallback(
    (m: Mode) => {
      setMode(m);
      if (m === "menu") setTab((t) => (t === "garage" ? "play" : t));
      engine?.setPaused(false);
      engine?.setMode(m);
      (document.activeElement as HTMLElement | null)?.blur();
    },
    [engine],
  );

  // the "garage" tab is its own engine mode: the car brakes onto the lit pad
  const openTab = useCallback(
    (t: Tab) => {
      setTab(t);
      const m: Mode = t === "garage" ? "garage" : "menu";
      setMode(m);
      engine?.setMode(m);
    },
    [engine],
  );

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.code === "Escape" && (e.target as HTMLElement).tagName !== "INPUT") go(mode === "menu" ? "drive" : "menu");
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [go, mode]);

  return (
    <div className={`theme-${settings.theme} absolute inset-0`}>
      <div ref={host} className="absolute inset-0" />
      {error && <div className="absolute inset-0 flex items-center justify-center p-8 text-center text-white">{error}</div>}
      {engine && hud && (
        <>
          {mode === "drive" && <Hud hud={hud} engine={engine} settings={settings} onMenu={() => go("menu")} />}
          {mode !== "drive" && <Menu hud={hud} engine={engine} settings={settings} tab={tab} setTab={openTab} onDrive={() => go("drive")} invite={invite} />}
        </>
      )}
      {mode === "drive" && (
        <div className="portrait-hint pointer-events-none absolute inset-x-0 top-24 justify-center">
          <div className="glass rounded-xl px-4 py-2 text-sm font-semibold">↻ Поверните телефон горизонтально</div>
        </div>
      )}
    </div>
  );
}
