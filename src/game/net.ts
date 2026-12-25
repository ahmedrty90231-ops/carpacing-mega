/**
 * Serverless multiplayer over WebRTC (PeerJS). The host is the authority for room
 * settings and relays every guest message to the other guests (star topology).
 */
import Peer, { type DataConnection, type PeerOptions } from "peerjs";
import type { CarId, MapId, RoofType, TimeOfDay } from "./settings";

export const MAX_PLAYERS = 8;
const PREFIX = "apex-park-v1-";

const env = import.meta.env;

/** Public STUN servers with fallbacks; an own TURN server can be added through env. */
const ICE = {
  iceServers: [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
    { urls: ["stun:stun2.l.google.com:19302", "stun:stun3.l.google.com:19302", "stun:stun4.l.google.com:19302"] },
    { urls: "stun:stun.cloudflare.com:3478" },
    { urls: ["turn:eu-0.turn.peerjs.com:3478", "turn:us-0.turn.peerjs.com:3478"], username: "peerjs", credential: "peerjsp" },
    ...(env.VITE_TURN_URL ? [{ urls: env.VITE_TURN_URL, username: env.VITE_TURN_USERNAME, credential: env.VITE_TURN_CREDENTIAL }] : []),
  ],
};

/** Signalling server: PeerJS cloud by default, or your own via VITE_PEER_*. */
function peerOptions(): PeerOptions {
  const o: PeerOptions = { config: ICE, pingInterval: 4000 };
  if (env.VITE_PEER_HOST) {
    o.host = env.VITE_PEER_HOST;
    o.secure = env.VITE_PEER_SECURE ? env.VITE_PEER_SECURE === "true" : true;
    o.port = Number(env.VITE_PEER_PORT) || (o.secure ? 443 : 9000);
    o.path = env.VITE_PEER_PATH || "/";
    if (env.VITE_PEER_KEY) o.key = env.VITE_PEER_KEY;
  }
  return o;
}

/** Exponential backoff: 1, 2, 4, 8, 16, 30 s (+ jitter). */
const backoff = (attempt: number) => Math.min(30000, 1000 * 2 ** attempt) + Math.random() * 400;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const TRANSIENT = ["network", "server-error", "socket-error", "socket-closed", "disconnected", "timeout"];
const errType = (e: unknown) => (e as { type?: string }).type ?? "";

export interface PlayerInfo {
  id: string;
  name: string;
  car: CarId;
  paint: string;
  rim: string;
  tint: number;
  roof?: RoofType;
  antichrome?: boolean;
}

/** Compact state snapshot: [x,y,z,h,steer,delta,spinF,spinR,speed,slip,pitch,roll,flags,rideHeight,camber] */
export type Snapshot = number[];
export const FLAG = { head: 1, brake: 2, reverse: 4, left: 8, right: 16, horn: 32 };

export type Msg =
  | { t: "hello"; p: PlayerInfo }
  | { t: "welcome"; you: string; players: PlayerInfo[]; time: TimeOfDay; map: MapId; host: [number, number, number, number]; slot: number }
  | { t: "join"; p: PlayerInfo }
  | { t: "leave"; id: string }
  | { t: "look"; p: PlayerInfo }
  | { t: "s"; id: string; s: Snapshot }
  | { t: "chat"; id: string; name: string; text: string }
  | { t: "room"; time: TimeOfDay; map: MapId }
  | { t: "full" }
  | { t: "bye" }
  | { t: "kick" };

export interface NetHandlers {
  onJoin: (p: PlayerInfo) => void;
  onLook: (p: PlayerInfo) => void;
  onLeave: (id: string) => void;
  onState: (id: string, s: Snapshot) => void;
  onChat: (name: string, text: string) => void;
  onRoom: (time: TimeOfDay, map: MapId) => void;
  onWelcome: (time: TimeOfDay, map: MapId, host: [number, number, number, number], slot: number) => void;
  onClosed: (reason: string) => void;
  onStatus: (text: string) => void;
  hostPose: () => [number, number, number, number];
  room: () => { time: TimeOfDay; map: MapId };
}

export class Net {
  peer: Peer | null = null;
  role: "host" | "client" | null = null;
  code = "";
  selfId = "";
  status: "online" | "reconnecting" = "online";
  players = new Map<string, PlayerInfo>();
  private conns = new Map<string, DataConnection>();
  private me!: PlayerInfo;
  private closed = true;
  /** bumped on every close() so stale async retries stop */
  private session = 0;
  private signalTimer = 0;
  private signalAttempt = 0;
  private rejoining = false;

  constructor(private h: NetHandlers) {
    window.addEventListener("online", this.wake);
    document.addEventListener("visibilitychange", this.wake);
  }

  /** Network came back or the app returned to the foreground: retry immediately. */
  private wake = () => {
    if (this.closed || document.hidden || !this.peer?.disconnected) return;
    window.clearTimeout(this.signalTimer);
    this.signalTimer = 0;
    this.signalAttempt = 0;
    this.scheduleSignal(100);
  };

  async host(me: Omit<PlayerInfo, "id">): Promise<string> {
    this.closed = false;
    const session = this.session;
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = String(Math.floor(1000 + Math.random() * 9000));
      try {
        const peer = await this.open(PREFIX + code);
        if (session !== this.session) {
          peer.destroy();
          break;
        }
        this.role = "host";
        this.code = code;
        this.selfId = peer.id;
        this.me = { ...me, id: peer.id };
        this.watch(peer);
        return code;
      } catch (e) {
        if (errType(e) !== "unavailable-id") throw e;
      }
    }
    throw new Error("Не удалось получить свободный код комнаты");
  }

  async join(code: string, me: Omit<PlayerInfo, "id">): Promise<void> {
    this.closed = false;
    const session = this.session;
    const peer = await this.open();
    if (session !== this.session) return peer.destroy();
    this.role = "client";
    this.code = code;
    this.selfId = peer.id;
    this.me = { ...me, id: peer.id };
    this.watch(peer);
    try {
      await this.connectHost(false);
    } catch (e) {
      this.close();
      throw e;
    }
  }

  /** Create a peer, retrying with backoff while the signalling server is unreachable. */
  private async open(id?: string, attempts = 4): Promise<Peer> {
    const session = this.session;
    for (let attempt = 0; ; attempt++) {
      try {
        return await new Promise<Peer>((resolve, reject) => {
          const peer = id ? new Peer(id, peerOptions()) : new Peer(peerOptions());
          const fail = (e: unknown) => {
            clearTimeout(timer);
            peer.destroy();
            reject(e);
          };
          const timer = setTimeout(() => fail({ type: "timeout" }), 10000);
          peer.once("open", () => {
            clearTimeout(timer);
            peer.off("error", fail);
            resolve(peer);
          });
          peer.on("error", fail);
        });
      } catch (e) {
        if (session !== this.session || !TRANSIENT.includes(errType(e))) throw e;
        if (attempt >= attempts - 1) throw new Error("Сигнальный сервер недоступен. Проверьте интернет и попробуйте ещё раз.");
        this.h.onStatus(`Сервер недоступен, повтор ${attempt + 2}/${attempts}…`);
        await sleep(backoff(attempt));
      }
    }
  }

  private watch(peer: Peer) {
    this.peer = peer;
    peer.on("open", () => {
      if (this.peer !== peer) return;
      this.signalAttempt = 0;
      this.setStatus("online", "Связь с сервером восстановлена");
    });
    if (this.role === "host") peer.on("connection", (c) => this.accept(c));
    peer.on("disconnected", () => {
      if (this.closed || this.peer !== peer) return;
      // existing WebRTC channels survive a signalling drop, so only the server link is retried
      if (this.role === "host") this.setStatus("reconnecting", "Сервер недоступен — переподключаемся…");
      this.scheduleSignal();
    });
    peer.on("close", () => {
      if (!this.closed && this.peer === peer) this.scheduleSignal();
    });
    // without a listener PeerJS errors would surface as uncaught
    peer.on("error", (e) => console.warn("PeerJS:", errType(e), e.message));
  }

  private scheduleSignal(delay?: number) {
    if (this.closed || this.signalTimer) return;
    const session = this.session;
    this.signalTimer = window.setTimeout(async () => {
      this.signalTimer = 0;
      const peer = this.peer;
      if (session !== this.session || !peer) return;
      if (peer.destroyed) {
        try {
          const next = await this.open(this.role === "host" ? PREFIX + this.code : undefined, 1);
          if (session !== this.session) return next.destroy();
          this.selfId = next.id;
          this.me = { ...this.me, id: next.id };
          this.signalAttempt = 0;
          this.watch(next);
          this.setStatus("online", "Связь с сервером восстановлена");
        } catch {
          if (session === this.session) this.scheduleSignal();
        }
      } else if (peer.disconnected) {
        peer.reconnect();
      }
    }, delay ?? backoff(this.signalAttempt++));
  }

  private setStatus(status: "online" | "reconnecting", text: string) {
    if (this.status === status) return;
    this.status = status;
    this.h.onStatus(text);
  }

  private connectHost(rejoin: boolean) {
    const peer = this.peer!;
    const session = this.session;
    return new Promise<void>((resolve, reject) => {
      const conn = peer.connect(PREFIX + this.code, { reliable: true, serialization: "json" });
      let welcomed = false;
      let done = false;
      const fail = (m: string) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        peer.off("error", onError);
        conn.close();
        reject(new Error(m));
      };
      const onError = (e: Error) => {
        const t = errType(e);
        if (t === "peer-unavailable") fail("Комната с таким кодом не найдена");
        else if (!TRANSIENT.includes(t)) fail("Ошибка соединения: " + e.message);
      };
      const lost = () => {
        if (welcomed && !this.closed && session === this.session && this.conns.get(conn.peer) === conn) void this.rejoin();
      };
      const timer = setTimeout(() => fail("Хост не отвечает. Проверьте код и интернет-соединение."), rejoin ? 9000 : 18000);
      peer.on("error", onError);
      this.conns.set(conn.peer, conn);
      conn.on("iceStateChanged", (s) => {
        if (s === "failed" || s === "closed") lost();
      });
      conn.on("open", () => conn.send({ t: "hello", p: this.me } satisfies Msg));
      conn.on("close", () => (welcomed ? lost() : fail("Хост закрыл соединение")));
      conn.on("error", (e) => console.warn("PeerJS channel:", e.message));
      conn.on("data", (d) => {
        if (session !== this.session) return;
        const m = d as Msg;
        if (m.t === "welcome") {
          done = welcomed = true;
          clearTimeout(timer);
          peer.off("error", onError);
          m.players.forEach((p) => {
            this.players.set(p.id, p);
            this.h.onJoin(p);
          });
          if (rejoin) this.h.onRoom(m.time, m.map);
          else this.h.onWelcome(m.time, m.map, m.host, m.slot);
          resolve();
        } else if (m.t === "full") fail("Комната заполнена (8 игроков)");
        else this.receive(m);
      });
    });
  }

  /** The data channel to the host died: retry before giving up. */
  private async rejoin() {
    if (this.rejoining) return;
    this.rejoining = true;
    const session = this.session;
    this.setStatus("reconnecting", "Связь с хостом прервана — переподключаемся…");
    this.players.forEach((_, id) => this.h.onLeave(id));
    this.players.clear();
    this.conns.clear();
    for (let attempt = 0; attempt < 5 && session === this.session; attempt++) {
      await sleep(backoff(attempt));
      if (session !== this.session) break;
      if (!this.peer || this.peer.destroyed || this.peer.disconnected) {
        this.scheduleSignal(0);
        await sleep(2500);
        if (!this.peer || this.peer.destroyed || this.peer.disconnected) continue;
      }
      try {
        await this.connectHost(true);
        this.rejoining = false;
        this.setStatus("online", "Снова в комнате");
        return;
      } catch {
        /* next attempt */
      }
    }
    this.rejoining = false;
    if (session === this.session) {
      this.h.onClosed("Связь с хостом потеряна");
      this.close();
    }
  }

  private accept(conn: DataConnection) {
    conn.on("data", (d) => {
      const m = d as Msg;
      const id = conn.peer;
      if (m.t === "hello") {
        if (this.conns.has(id) && this.conns.get(id) !== conn) this.drop(id);
        if (this.conns.size >= MAX_PLAYERS - 1) {
          conn.send({ t: "full" } satisfies Msg);
          setTimeout(() => conn.close(), 500);
          return;
        }
        const p = { ...m.p, id };
        const used = this.conns.size;
        this.conns.set(id, conn);
        const room = this.h.room();
        conn.send({ t: "welcome", you: id, players: [this.me, ...this.players.values()], ...room, host: this.h.hostPose(), slot: used + 1 } satisfies Msg);
        this.players.set(id, p);
        this.h.onJoin(p);
        this.relay({ t: "join", p }, id);
        return;
      }
      if (!this.conns.has(id)) return;
      if (m.t === "s") {
        m.id = id;
        this.receive(m);
        this.relay(m, id);
      } else if (m.t === "chat") {
        m.id = id;
        this.receive(m);
        this.relay(m, id);
      } else if (m.t === "look") {
        m.p.id = id;
        this.receive(m);
        this.relay(m, id);
      }
    });
    const gone = () => {
      if (this.conns.get(conn.peer) === conn) this.drop(conn.peer);
    };
    conn.on("close", gone);
    conn.on("iceStateChanged", (s) => {
      if (s === "failed" || s === "closed") gone();
    });
    conn.on("error", gone);
  }

  private drop(id: string) {
    if (!this.conns.delete(id)) return;
    this.players.delete(id);
    this.h.onLeave(id);
    this.relay({ t: "leave", id }, id);
  }

  private receive(m: Msg) {
    switch (m.t) {
      case "join":
        this.players.set(m.p.id, m.p);
        this.h.onJoin(m.p);
        break;
      case "leave":
        this.players.delete(m.id);
        this.h.onLeave(m.id);
        break;
      case "look":
        this.players.set(m.p.id, m.p);
        this.h.onLook(m.p);
        break;
      case "s":
        this.h.onState(m.id, m.s);
        break;
      case "chat":
        this.h.onChat(m.name, m.text);
        break;
      case "room":
        this.h.onRoom(m.time, m.map);
        break;
      case "bye":
        this.h.onClosed("Хост закрыл комнату");
        this.close();
        break;
      case "kick":
        this.h.onClosed("Хост удалил вас из комнаты");
        this.close();
        break;
    }
  }

  private relay(m: Msg, except?: string) {
    this.conns.forEach((c, id) => {
      if (id !== except && c.open) c.send(m);
    });
  }

  sendState(s: Snapshot) {
    this.relay({ t: "s", id: this.selfId, s });
  }
  sendChat(text: string) {
    this.relay({ t: "chat", id: this.selfId, name: this.me.name, text });
  }
  sendLook(p: Omit<PlayerInfo, "id">) {
    this.me = { ...p, id: this.selfId };
    this.relay({ t: "look", p: this.me });
  }
  sendRoom(time: TimeOfDay, map: MapId) {
    if (this.role === "host") this.relay({ t: "room", time, map });
  }
  kick(id: string) {
    const c = this.conns.get(id);
    if (this.role !== "host" || !c) return;
    c.send({ t: "kick" } satisfies Msg);
    setTimeout(() => {
      c.close();
      this.drop(id);
    }, 300);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.session++;
    window.clearTimeout(this.signalTimer);
    this.signalTimer = 0;
    this.signalAttempt = 0;
    this.rejoining = false;
    this.status = "online";
    const peer = this.peer;
    if (this.role === "host") this.relay({ t: "bye" });
    this.conns.clear();
    this.players.clear();
    this.peer = null;
    this.role = null;
    this.code = "";
    // give the goodbye message a moment to leave
    setTimeout(() => peer?.destroy(), 200);
  }

  dispose() {
    this.close();
    window.removeEventListener("online", this.wake);
    document.removeEventListener("visibilitychange", this.wake);
  }
}
