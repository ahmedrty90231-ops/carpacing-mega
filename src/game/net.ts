/**
 * Serverless multiplayer. Public MQTT brokers (WebSocket) carry the signalling in the topic
 * grand-parking/v1/<code>; game data goes over a WebRTC DataChannel. When the channel does
 * not open within 6 s the same messages are relayed through that MQTT topic instead.
 * The host is the authority for room settings and relays guests to each other (star).
 */
import mqtt, { type MqttClient } from "mqtt";
import type { CarId, MapId, RoofType, TimeOfDay } from "./settings";

export const MAX_PLAYERS = 8;
export const BROKERS = ["wss://broker.emqx.io:8084/mqtt", "wss://broker.hivemq.com:8884/mqtt", "wss://test.mosquitto.org:8081/mqtt"];
const TOPIC = "grand-parking/v1/";
const BROKER_TIMEOUT = 4000;
const CHANNEL_TIMEOUT = 6000;
/** ms between relayed position updates (≈14 Hz) */
const RELAY_STEP = 72;
const PING_EVERY = 2000;
const MAX_MISSED_PINGS = 7;

const env = import.meta.env;
const ICE: RTCConfiguration = {
  iceServers: [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
    { urls: "stun:stun.cloudflare.com:3478" },
    ...(env.VITE_TURN_URL ? [{ urls: env.VITE_TURN_URL, username: env.VITE_TURN_USER, credential: env.VITE_TURN_PASS }] : []),
  ],
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const randomId = () => Math.random().toString(36).slice(2, 12);

/** One message in the room topic. `to`: player id(s), "host" or "*". */
interface Signal {
  from: string;
  to: string | string[];
  k: "join" | "offer" | "answer" | "candidate" | "leave" | "data" | "ping" | "pong" | "taken";
  sdp?: string;
  c?: RTCIceCandidateInit;
  m?: Msg;
  /** a would-be host checking whether the code is in use */
  probe?: boolean;
  /** deliberate goodbye (the MQTT last will lacks it) */
  bye?: boolean;
}

/** Connection to one other participant. */
interface Link {
  id: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  relay: boolean;
  ready: boolean;
  missed: number;
  created: number;
  timer: number;
  /** candidates that arrived before the remote description */
  pending: RTCIceCandidateInit[];
}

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

/** Can any of the public brokers be reached? Used by the status dot in the menu. */
export async function probeBroker(): Promise<boolean> {
  for (const url of BROKERS) {
    const ok = await new Promise<boolean>((resolve) => {
      const client = mqtt.connect(url, { clientId: "gp_probe_" + randomId(), clean: true, reconnectPeriod: 0, connectTimeout: BROKER_TIMEOUT });
      let done = false;
      const finish = (v: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        client.end(true);
        resolve(v);
      };
      const timer = setTimeout(() => finish(false), BROKER_TIMEOUT);
      client.on("connect", () => finish(true));
      client.on("error", () => finish(false));
    });
    if (ok) return true;
  }
  return false;
}

export class Net {
  role: "host" | "client" | null = null;
  code = "";
  selfId = "";
  status: "online" | "reconnecting" = "online";
  players = new Map<string, PlayerInfo>();
  private client: MqttClient | null = null;
  /** our side of the protocol, known before `role` is published to the UI */
  private side: "host" | "client" | null = null;
  private links = new Map<string, Link>();
  private hostId = "";
  private me!: PlayerInfo;
  /** bumped on every close() so that stale async work stops */
  private session = 0;
  private pinger = 0;
  /** newest unsent position of every car for the relayed links */
  private outbox = new Map<string, Msg & { t: "s" }>();
  private flusher = 0;
  private rejoining = false;
  private taken = false;
  private waiting: { resolve: () => void; reject: (e: Error) => void; rejoin: boolean } | null = null;

  constructor(private h: NetHandlers) {
    window.addEventListener("online", this.wake);
    document.addEventListener("visibilitychange", this.wake);
  }

  /** How game data travels right now. */
  get transport(): "" | "p2p" | "relay" {
    const ready = [...this.links.values()].filter((l) => l.ready);
    return !ready.length ? "" : ready.some((l) => l.relay) ? "relay" : "p2p";
  }

  /** Network came back or the app returned to the foreground: retry immediately. */
  private wake = () => {
    if (!document.hidden && this.client && !this.client.connected) this.client.reconnect();
  };

  // ------------------------------------------------------------- room
  async host(me: Omit<PlayerInfo, "id">): Promise<string> {
    this.close();
    const session = this.session;
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = String(Math.floor(1000 + Math.random() * 9000));
      let opened = false;
      for (const url of BROKERS) {
        this.selfId = randomId();
        const client = await this.open(url, code);
        if (session !== this.session) {
          client?.end(true);
          throw new Error("Отменено");
        }
        if (client) {
          this.attach(client, code);
          opened = true;
          break;
        }
        this.h.onStatus("Брокер недоступен, пробуем следующий…");
      }
      if (!opened) break;
      this.taken = false;
      this.publish({ to: "host", k: "join", probe: true }, code);
      await sleep(700);
      if (session !== this.session) throw new Error("Отменено");
      if (this.taken) {
        this.teardown();
        continue;
      }
      this.side = this.role = "host";
      this.code = code;
      this.hostId = this.selfId;
      this.me = { ...me, id: this.selfId };
      this.startPing();
      return code;
    }
    throw new Error("Брокеры недоступны. Проверьте интернет и попробуйте ещё раз.");
  }

  async join(code: string, me: Omit<PlayerInfo, "id">): Promise<void> {
    this.close();
    const session = this.session;
    let reached = false;
    // the host may sit on any of the brokers: move on when nobody answers
    for (const url of BROKERS) {
      this.selfId = randomId();
      const client = await this.open(url, code);
      if (session !== this.session) {
        client?.end(true);
        throw new Error("Отменено");
      }
      if (!client) continue;
      reached = true;
      this.attach(client, code);
      this.side = "client";
      this.code = code;
      this.me = { ...me, id: this.selfId };
      try {
        await this.knock(false);
        this.startPing();
        return;
      } catch (e) {
        if (session !== this.session) throw new Error("Отменено");
        this.teardown();
        if ((e as Error).message !== "silent") {
          this.close();
          throw e;
        }
      }
    }
    this.close();
    throw new Error(reached ? "Комната с таким кодом не найдена" : "Брокеры недоступны. Проверьте интернет и попробуйте ещё раз.");
  }

  /** Ask the host to let us in. Rejects with "silent" when no host answers. */
  private async knock(rejoin: boolean) {
    let timer = 0;
    let repeat = 0;
    try {
      await new Promise<void>((resolve, reject) => {
        this.waiting = { resolve, reject, rejoin };
        const ask = () => this.publish({ to: "host", k: "join" });
        ask();
        repeat = window.setInterval(() => (this.links.size ? clearInterval(repeat) : ask()), 1200);
        const check = () => {
          // once an offer arrived, leave time for the channel and the relay fallback
          if (!this.links.size) return reject(new Error("silent"));
          timer = window.setTimeout(() => reject(new Error("Хост не отвечает. Попробуйте ещё раз.")), CHANNEL_TIMEOUT + 6000);
        };
        timer = window.setTimeout(check, BROKER_TIMEOUT);
      });
    } finally {
      clearTimeout(timer);
      clearInterval(repeat);
      this.waiting = null;
    }
  }

  private async rejoin() {
    if (this.rejoining || this.side !== "client" || this.role !== "client") return;
    this.rejoining = true;
    const session = this.session;
    this.setStatus("reconnecting", "Связь с хостом прервана — переподключаемся…");
    for (let attempt = 0; attempt < 4 && session === this.session; attempt++) {
      this.links.forEach((l) => this.closeLink(l));
      this.players.forEach((_, id) => this.h.onLeave(id));
      this.players.clear();
      try {
        await this.knock(true);
        this.rejoining = false;
        this.setStatus("online", "Снова в комнате");
        return;
      } catch {
        await sleep(1000 * 2 ** attempt);
      }
    }
    if (session !== this.session) return;
    this.h.onClosed("Связь с хостом потеряна");
    this.close();
  }

  // ------------------------------------------------------------- MQTT
  /** Connect and subscribe within 4 s, or give up on this broker. */
  private open(url: string, code: string) {
    const topic = TOPIC + code;
    return new Promise<MqttClient | null>((resolve) => {
      let done = false;
      const client = mqtt.connect(url, {
        clientId: "gp_" + this.selfId,
        clean: true,
        keepalive: 20,
        reconnectPeriod: 2000,
        connectTimeout: BROKER_TIMEOUT,
        // tells the room about us even if the tab or the network dies
        will: { topic, payload: JSON.stringify({ from: this.selfId, to: "*", k: "leave" } satisfies Signal) as unknown as Buffer, qos: 1, retain: false },
      });
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (!ok) client.end(true);
        resolve(ok ? client : null);
      };
      const timer = setTimeout(() => finish(false), BROKER_TIMEOUT);
      client.on("error", (e) => console.warn("MQTT:", url, e.message));
      client.once("connect", () => client.subscribe(topic, { qos: 1 }, (err) => finish(!err)));
    });
  }

  private attach(client: MqttClient, code: string) {
    this.client = client;
    const topic = TOPIC + code;
    client.on("message", (t, payload) => {
      if (this.client !== client || t !== topic) return;
      try {
        const s = JSON.parse(payload.toString()) as Signal;
        if (s && typeof s.from === "string" && s.from !== this.selfId) this.signal(s);
      } catch (e) {
        console.warn("bad room message", e);
      }
    });
    client.on("offline", () => {
      if (this.client === client && this.role) this.setStatus("reconnecting", "Нет связи с брокером — переподключаемся…");
    });
    client.on("connect", () => {
      if (this.client !== client || !this.role) return;
      this.setStatus("online", "Связь с брокером восстановлена");
      // the broker published our last will: a relayed guest has to introduce itself again
      if (this.role === "client" && this.transport === "relay") void this.rejoin();
    });
  }

  private publish(s: Omit<Signal, "from">, code = this.code, qos: 0 | 1 = 1) {
    // position updates are worthless once stale, so nothing is queued while offline
    if (!this.client || (qos === 0 && !this.client.connected)) return;
    this.client.publish(TOPIC + code, JSON.stringify({ ...s, from: this.selfId }), { qos });
  }

  private signal(s: Signal) {
    const forMe = s.to === "*" || s.to === this.selfId || (Array.isArray(s.to) && s.to.includes(this.selfId)) || (s.to === "host" && this.side === "host");
    if (!forMe) return;
    const link = this.links.get(s.from);
    if (link) link.missed = 0;
    switch (s.k) {
      case "join":
        if (this.side !== "host") return;
        if (s.probe) return this.publish({ to: s.from, k: "taken" });
        // repeated knocks while the handshake is running are ignored
        if (link && !link.ready && Date.now() - link.created < CHANNEL_TIMEOUT) return;
        if (link) this.drop(s.from);
        if (this.links.size >= MAX_PLAYERS - 1) return this.publish({ to: s.from, k: "data", m: { t: "full" } });
        void this.offer(s.from);
        break;
      case "taken":
        this.taken = true;
        break;
      case "offer":
        if (this.side === "client" && this.waiting && !link && s.sdp) {
          this.hostId = s.from;
          void this.answer(s.from, s.sdp);
        }
        break;
      case "answer":
        if (this.side === "host" && link && s.sdp && link.pc.signalingState === "have-local-offer") {
          link.pc
            .setRemoteDescription({ type: "answer", sdp: s.sdp })
            .then(() => this.flushCandidates(link))
            .catch((e) => console.warn("answer:", e));
        }
        break;
      case "candidate":
        if (!link || !s.c) return;
        if (link.pc.remoteDescription) link.pc.addIceCandidate(s.c).catch(() => {});
        else link.pending.push(s.c);
        break;
      case "leave": {
        if (!link) return;
        const gone = () => {
          if (this.links.get(s.from) !== link) return;
          if (this.side === "host") this.drop(s.from);
          else if (s.from === this.hostId) void this.rejoin();
        };
        // a last will while the direct channel still works only means the broker link blinked
        if (s.bye || link.relay) gone();
        else
          setTimeout(() => {
            if (link.dc?.readyState !== "open" || link.pc.connectionState !== "connected") gone();
          }, 1500);
        break;
      }
      case "data":
        if (!s.m) return;
        if (s.m.t === "full" && this.side === "client") return this.waiting?.reject(new Error("Комната заполнена (8 игроков)"));
        if (!link) return;
        // the other end could not use the channel: answer the same way
        this.useRelay(link);
        this.incoming(link, s.m);
        break;
      case "ping":
        if (link) this.publish({ to: s.from, k: "pong" }, this.code, 0);
        break;
    }
  }

  // ------------------------------------------------------------- WebRTC
  private createLink(id: string) {
    const pc = new RTCPeerConnection(ICE);
    const link: Link = { id, pc, dc: null, relay: false, ready: false, missed: 0, created: Date.now(), timer: 0, pending: [] };
    this.links.set(id, link);
    pc.onicecandidate = (e) => {
      if (e.candidate && this.links.get(id) === link) this.publish({ to: id, k: "candidate", c: e.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" && this.links.get(id) === link) this.useRelay(link);
    };
    // the guest decides first; the host is a little more patient
    link.timer = window.setTimeout(() => this.useRelay(link), CHANNEL_TIMEOUT + (this.side === "host" ? 500 : 0));
    return link;
  }

  private bindChannel(link: Link, dc: RTCDataChannel) {
    link.dc = dc;
    dc.onopen = () => {
      if (this.links.get(link.id) !== link || link.relay) return;
      clearTimeout(link.timer);
      this.ready(link);
    };
    dc.onmessage = (e) => {
      if (this.links.get(link.id) !== link) return;
      link.missed = 0;
      try {
        this.incoming(link, JSON.parse(e.data) as Msg);
      } catch (err) {
        console.warn("bad channel message", err);
      }
    };
    dc.onclose = () => {
      if (this.links.get(link.id) === link) this.useRelay(link);
    };
  }

  private useRelay(link: Link) {
    if (link.relay || this.links.get(link.id) !== link) return;
    if (link.dc?.readyState === "open" && !link.ready) return;
    link.relay = true;
    link.missed = 0;
    clearTimeout(link.timer);
    this.h.onStatus("Прямое соединение недоступно — играем через MQTT");
    this.ready(link);
  }

  private ready(link: Link) {
    const first = !link.ready;
    link.ready = true;
    // the guest introduces itself; after a switch to the relay an unanswered hello is repeated
    if (this.side === "client" && (first || this.waiting)) this.send(link, { t: "hello", p: this.me });
  }

  private async offer(id: string) {
    try {
      const link = this.createLink(id);
      this.bindChannel(link, link.pc.createDataChannel("game"));
      await link.pc.setLocalDescription(await link.pc.createOffer());
      this.publish({ to: id, k: "offer", sdp: link.pc.localDescription!.sdp });
    } catch (e) {
      console.warn("offer:", e);
    }
  }

  private async answer(id: string, sdp: string) {
    try {
      const link = this.createLink(id);
      link.pc.ondatachannel = (e) => this.bindChannel(link, e.channel);
      await link.pc.setRemoteDescription({ type: "offer", sdp });
      this.flushCandidates(link);
      await link.pc.setLocalDescription(await link.pc.createAnswer());
      this.publish({ to: id, k: "answer", sdp: link.pc.localDescription!.sdp });
    } catch (e) {
      console.warn("answer:", e);
    }
  }

  private flushCandidates(link: Link) {
    link.pending.splice(0).forEach((c) => link.pc.addIceCandidate(c).catch(() => {}));
  }

  // ------------------------------------------------------------- game messages
  private send(link: Link, m: Msg) {
    if (link.relay) this.publish({ to: link.id, k: "data", m }, this.code, m.t === "s" ? 0 : 1);
    else if (link.dc?.readyState === "open") link.dc.send(JSON.stringify(m));
  }

  private incoming(link: Link, m: Msg) {
    const id = link.id;
    if (this.side === "client") {
      if (m.t !== "welcome") return this.receive(m);
      const waiting = this.waiting;
      if (!waiting) return;
      this.waiting = null;
      this.role = "client";
      m.players.forEach((p) => {
        this.players.set(p.id, p);
        this.h.onJoin(p);
      });
      if (waiting.rejoin) this.h.onRoom(m.time, m.map);
      else this.h.onWelcome(m.time, m.map, m.host, m.slot);
      waiting.resolve();
      return;
    }
    if (m.t === "hello") {
      const known = this.players.has(id);
      const p = { ...m.p, id, name: String(m.p.name).slice(0, 18) };
      const others = [...this.players.values()].filter((o) => o.id !== id);
      this.send(link, { t: "welcome", you: id, players: [this.me, ...others], ...this.h.room(), host: this.h.hostPose(), slot: others.length + 1 });
      if (known) return;
      this.players.set(id, p);
      this.h.onJoin(p);
      this.broadcast({ t: "join", p }, id);
      return;
    }
    if (!this.players.has(id)) return;
    if (m.t === "s" || m.t === "chat") m.id = id;
    else if (m.t === "look") m.p.id = id;
    else return;
    this.receive(m);
    this.broadcast(m, id);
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

  private relayedIds(except?: string) {
    return [...this.links.values()]
      .filter((l) => l.relay && l.ready && l.id !== except && (this.side !== "host" || this.players.has(l.id)))
      .map((l) => l.id);
  }

  /** Send to every ready link; relayed recipients share one publication. */
  private broadcast(m: Msg, except?: string) {
    this.links.forEach((l) => {
      if (l.relay || l.id === except || !l.ready || (this.side === "host" && !this.players.has(l.id))) return;
      this.send(l, m);
    });
    const relayed = this.relayedIds(except);
    if (!relayed.length) return;
    // positions leave on their own ~14 Hz timer to spare the public broker
    if (m.t === "s") this.outbox.set(m.id, m);
    else this.publish({ to: relayed, k: "data", m });
  }

  private flush() {
    this.outbox.forEach((m, id) => {
      const to = this.relayedIds(id);
      if (to.length) this.publish({ to, k: "data", m }, this.code, 0);
    });
    this.outbox.clear();
  }

  private startPing() {
    clearInterval(this.pinger);
    clearInterval(this.flusher);
    this.flusher = window.setInterval(() => this.flush(), RELAY_STEP);
    this.pinger = window.setInterval(() => {
      if (!this.client?.connected) return;
      this.links.forEach((l) => {
        if (!l.relay) return;
        if (++l.missed > MAX_MISSED_PINGS) {
          if (this.side === "host") this.drop(l.id);
          else void this.rejoin();
        } else this.publish({ to: l.id, k: "ping" }, this.code, 0);
      });
    }, PING_EVERY);
  }

  private setStatus(status: "online" | "reconnecting", text: string) {
    if (this.status === status) return;
    this.status = status;
    this.h.onStatus(text);
  }

  private closeLink(l: Link) {
    clearTimeout(l.timer);
    this.links.delete(l.id);
    l.pc.close();
  }

  private drop(id: string) {
    const link = this.links.get(id);
    if (link) this.closeLink(link);
    if (!this.players.delete(id)) return;
    this.h.onLeave(id);
    this.broadcast({ t: "leave", id });
  }

  sendState(s: Snapshot) {
    this.broadcast({ t: "s", id: this.selfId, s });
  }
  sendChat(text: string) {
    this.broadcast({ t: "chat", id: this.selfId, name: this.me.name, text });
  }
  sendLook(p: Omit<PlayerInfo, "id">) {
    this.me = { ...p, id: this.selfId };
    this.broadcast({ t: "look", p: this.me });
  }
  sendRoom(time: TimeOfDay, map: MapId) {
    if (this.role === "host") this.broadcast({ t: "room", time, map });
  }
  kick(id: string) {
    const link = this.links.get(id);
    if (this.role !== "host" || !link) return;
    this.send(link, { t: "kick" });
    setTimeout(() => this.drop(id), 300);
  }

  /** Drop the broker and all links without touching the session. */
  private teardown(delay = 0) {
    const client = this.client;
    this.client = null;
    const links = [...this.links.values()];
    this.links.clear();
    const end = () => {
      links.forEach((l) => {
        clearTimeout(l.timer);
        l.pc.close();
      });
      client?.end();
    };
    if (delay) setTimeout(end, delay);
    else end();
  }

  close() {
    if (this.role === "host") this.broadcast({ t: "bye" });
    if (this.side) this.publish({ to: "*", k: "leave", bye: true });
    this.session++;
    this.waiting?.reject(new Error("Отменено"));
    this.waiting = null;
    clearInterval(this.pinger);
    clearInterval(this.flusher);
    // give the goodbye a moment to leave
    this.teardown(this.side ? 250 : 0);
    this.outbox.clear();
    this.players.clear();
    this.rejoining = false;
    this.status = "online";
    this.side = this.role = null;
    this.code = "";
    this.hostId = "";
  }

  dispose() {
    this.close();
    window.removeEventListener("online", this.wake);
    document.removeEventListener("visibilitychange", this.wake);
  }
}
