/**
 * Voice chat. Direct links carry a WebRTC audio track; everyone else gets small µ-law packets
 * (8 kHz) over the data path, i.e. the MQTT relay. Each packet decodes on its own.
 */
export type VoiceMode = "off" | "ptt" | "open";

const RATE = 8000;
/** samples per relayed packet (a quarter of a second) */
const PACKET = 2000;
const GATE = 0.012;

const toMu = (v: number) => {
  const s = Math.sign(v) * (Math.log1p(255 * Math.min(1, Math.abs(v))) / Math.log(256));
  return Math.round((s + 1) * 127.5);
};
const fromMu = (b: number) => {
  const s = b / 127.5 - 1;
  return (Math.sign(s) * (Math.pow(256, Math.abs(s)) - 1)) / 255;
};

export class Voice {
  mode: VoiceMode = "off";
  muted = false;
  /** push-to-talk key or button is held */
  held = false;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private node: ScriptProcessorNode | null = null;
  private buffer: number[] = [];
  private phase = 0;
  private loudUntil = 0;
  private heard = new Map<string, number>();
  private queue = new Map<string, number>();
  private players = new Map<string, HTMLAudioElement>();

  constructor(
    private send: (data: string) => void,
    private onTrack: (track: MediaStreamTrack | null) => void,
    private onError: (text: string) => void,
  ) {}

  /** The local microphone is transmitting right now. */
  get talking() {
    if (!this.stream) return false;
    return this.mode === "ptt" ? this.held : this.mode === "open" && performance.now() < this.loudUntil;
  }

  private context() {
    this.ctx ??= new AudioContext();
    void this.ctx.resume();
    return this.ctx;
  }

  async setMode(mode: VoiceMode) {
    this.mode = mode;
    if (mode === "off") return this.stopMic();
    const ctx = this.context();
    if (!this.stream) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        if ((this.mode as VoiceMode) === "off" || this.stream) return stream.getTracks().forEach((t) => t.stop());
        this.stream = stream;
        const source = ctx.createMediaStreamSource(stream);
        this.node = ctx.createScriptProcessor(2048, 1, 1);
        this.node.onaudioprocess = (e) => this.capture(e.inputBuffer.getChannelData(0), ctx.sampleRate);
        source.connect(this.node);
        this.node.connect(ctx.destination); // output stays silent
        this.onTrack(stream.getAudioTracks()[0]);
      } catch (e) {
        console.error("Voice chat: microphone unavailable", e);
        this.mode = "off";
        this.onError("Микрофон недоступен — разрешите доступ в браузере");
        return;
      }
    }
    this.gate();
  }

  setHeld(held: boolean) {
    this.held = held;
    this.gate();
  }

  /** In push-to-talk the WebRTC track is silent unless the key is held. */
  private gate() {
    const on = this.mode === "open" || (this.mode === "ptt" && this.held);
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = on));
  }

  private capture(input: Float32Array, rate: number) {
    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
    if (Math.sqrt(sum / input.length) > GATE) this.loudUntil = performance.now() + 500;
    if (!this.talking) {
      this.buffer.length = 0;
      return;
    }
    const step = rate / RATE;
    for (; this.phase < input.length; this.phase += step) this.buffer.push(toMu(input[Math.floor(this.phase)]));
    this.phase -= input.length;
    while (this.buffer.length >= PACKET) this.send(btoa(String.fromCharCode(...this.buffer.splice(0, PACKET))));
  }

  /** A relayed packet from another player. */
  receive(id: string, data: string, direct: boolean) {
    this.heard.set(id, performance.now());
    if (direct || this.muted) return;
    try {
      const bytes = atob(data);
      const ctx = this.context();
      const buffer = ctx.createBuffer(1, bytes.length, RATE);
      const out = buffer.getChannelData(0);
      for (let i = 0; i < bytes.length; i++) out[i] = fromMu(bytes.charCodeAt(i));
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(ctx.destination);
      let at = this.queue.get(id) ?? 0;
      // small jitter buffer; drop the backlog after a stall
      if (at < ctx.currentTime || at > ctx.currentTime + 1.2) at = ctx.currentTime + 0.12;
      src.start(at);
      this.queue.set(id, at + buffer.duration);
    } catch (e) {
      console.warn("Voice packet:", e);
    }
  }

  speaking(id: string) {
    return performance.now() - (this.heard.get(id) ?? -1e9) < 600;
  }

  attach(id: string, stream: MediaStream) {
    this.detach(id);
    const audio = new Audio();
    audio.autoplay = true;
    audio.srcObject = stream;
    audio.muted = this.muted;
    void audio.play().catch(() => window.addEventListener("pointerdown", () => void audio.play().catch(() => {}), { once: true }));
    this.players.set(id, audio);
  }

  detach(id: string) {
    const a = this.players.get(id);
    if (a) a.srcObject = null;
    this.players.delete(id);
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.players.forEach((a) => (a.muted = muted));
  }

  private stopMic() {
    this.onTrack(null);
    this.node?.disconnect();
    this.node = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.buffer.length = 0;
  }

  dispose() {
    this.stopMic();
    [...this.players.keys()].forEach((id) => this.detach(id));
    void this.ctx?.close();
    this.ctx = null;
  }
}
