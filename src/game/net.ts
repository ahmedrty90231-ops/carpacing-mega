/**
 * Serverless multiplayer over WebRTC (PeerJS). The host is the authority for room
 * settings and relays every guest message to the other guests (star topology).
 */
import Peer, { type DataConnection } from "peerjs";
import type { CarId, MapId, TimeOfDay } from "./settings";

export const MAX_PLAYERS = 8;
const PREFIX = "apex-park-v1-";

const ICE = {
  iceServers: [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
    { urls: "stun:stun.cloudflare.com:3478" },
    { urls: ["turn:eu-0.turn.peerjs.com:3478", "turn:us-0.turn.peerjs.com:3478"], username: "peerjs", credential: "peerjsp" },
  ],
};

export interface PlayerInfo {
  id: string;
  name: string;
  car: CarId;
  paint: string;
  rim: string;
  tint: number;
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
  hostPose: () => [number, number, number, number];
  room: () => { time: TimeOfDay; map: MapId };
}

export class Net {
  peer: Peer | null = null;
  role: "host" | "client" | null = null;
  code = "";
  selfId = "";
  players = new Map<string, PlayerInfo>();
  private conns = new Map<string, DataConnection>();
  private me!: PlayerInfo;
  private closed = false;

  constructor(private h: NetHandlers) {}

  async host(me: Omit<PlayerInfo, "id">): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = String(Math.floor(1000 + Math.random() * 9000));
      try {
        const peer = await this.open(PREFIX + code);
        this.peer = peer;
        this.role = "host";
        this.code = code;
        this.selfId = peer.id;
        this.me = { ...me, id: peer.id };
        peer.on("connection", (c) => this.accept(c));
        peer.on("disconnected", () => !this.closed && peer.reconnect());
        return code;
      } catch (e) {
        if ((e as { type?: string }).type !== "unavailable-id") throw e;
      }
    }
    throw new Error("Не удалось получить свободный код комнаты");
  }

  async join(code: string, me: Omit<PlayerInfo, "id">): Promise<void> {
    const peer = await this.open();
    this.peer = peer;
    this.role = "client";
    this.code = code;
    this.selfId = peer.id;
    this.me = { ...me, id: peer.id };
    await new Promise<void>((resolve, reject) => {
      const fail = (m: string) => {
        clearTimeout(timer);
        this.close();
        reject(new Error(m));
      };
      const timer = setTimeout(() => fail("Хост не отвечает. Проверьте код и интернет-соединение."), 15000);
      peer.on("error", (e) => fail((e as { type?: string }).type === "peer-unavailable" ? "Комната с таким кодом не найдена" : "Ошибка соединения: " + e.message));
      const conn = peer.connect(PREFIX + code, { reliable: true, serialization: "json" });
      this.conns.set(conn.peer, conn);
      conn.on("iceStateChanged", (s) => {
        if (s === "failed" && !this.closed) {
          this.h.onClosed("Связь с хостом потеряна");
          this.close();
        }
      });
      conn.on("open", () => conn.send({ t: "hello", p: this.me } satisfies Msg));
      conn.on("data", (d) => {
        const m = d as Msg;
        if (m.t === "welcome") {
          clearTimeout(timer);
          m.players.forEach((p) => {
            this.players.set(p.id, p);
            this.h.onJoin(p);
          });
          this.h.onWelcome(m.time, m.map, m.host, m.slot);
          resolve();
        } else if (m.t === "full") fail("Комната заполнена (8 игроков)");
        else this.receive(m);
      });
      conn.on("close", () => {
        if (!this.closed) {
          this.h.onClosed("Хост отключился");
          this.close();
        }
      });
    });
  }

  private open(id?: string) {
    return new Promise<Peer>((resolve, reject) => {
      this.closed = false;
      const peer = id ? new Peer(id, { config: ICE }) : new Peer({ config: ICE });
      const timer = setTimeout(() => {
        peer.destroy();
        reject(new Error("Сигнальный сервер недоступен"));
      }, 12000);
      peer.once("open", () => {
        clearTimeout(timer);
        resolve(peer);
      });
      peer.once("error", (e) => {
        clearTimeout(timer);
        peer.destroy();
        reject(e);
      });
    });
  }

  private accept(conn: DataConnection) {
    conn.on("data", (d) => {
      const m = d as Msg;
      const id = conn.peer;
      if (m.t === "hello") {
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
    conn.on("close", () => this.drop(conn.peer));
    conn.on("iceStateChanged", (s) => {
      if (s === "failed") this.drop(conn.peer);
    });
    conn.on("error", () => this.drop(conn.peer));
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
    this.conns.forEach((c) => c.close());
    this.conns.clear();
    this.players.clear();
    this.peer?.destroy();
    this.peer = null;
    this.role = null;
    this.code = "";
  }
}
