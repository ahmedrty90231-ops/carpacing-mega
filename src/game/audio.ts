/** Procedural WebAudio: V8 engine, tyre squeal, horn, parktronic and blinker. */
export class CarAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private oscs: OscillatorNode[] = [];
  private engineGain!: GainNode;
  private filter!: BiquadFilterNode;
  private squealGain!: GainNode;
  private squealFilter!: BiquadFilterNode;
  private hornGain!: GainNode;
  private remoteHornGain!: GainNode;
  private noise!: AudioBuffer;
  volume = 0.7;

  resume() {
    if (!this.ctx) this.init();
    if (this.ctx?.state === "suspended") void this.ctx.resume();
  }

  private init() {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);

    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.Q.value = 2;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) curve[i] = Math.tanh((i / 128 - 1) * 2.2);
    shaper.curve = curve;
    shaper.connect(this.filter);
    this.filter.connect(this.engineGain);
    this.engineGain.connect(this.master);

    const voices: [OscillatorType, number][] = [
      ["sawtooth", 0.45],
      ["square", 0.3],
      ["sawtooth", 0.18],
      ["triangle", 0.5],
    ];
    for (const [type, g] of voices) {
      const o = ctx.createOscillator();
      o.type = type;
      const gn = ctx.createGain();
      gn.gain.value = g;
      o.connect(gn);
      gn.connect(shaper);
      o.start();
      this.oscs.push(o);
    }

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    this.squealFilter = ctx.createBiquadFilter();
    this.squealFilter.type = "bandpass";
    this.squealFilter.frequency.value = 1100;
    this.squealFilter.Q.value = 9;
    this.squealGain = ctx.createGain();
    this.squealGain.gain.value = 0;
    src.connect(this.squealFilter);
    this.squealFilter.connect(this.squealGain);
    this.squealGain.connect(this.master);
    src.start();

    const makeHorn = (freqs: number[]) => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(this.master);
      for (const f of freqs) {
        const o = ctx.createOscillator();
        o.type = "square";
        o.frequency.value = f;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 2200;
        o.connect(lp);
        lp.connect(g);
        o.start();
      }
      return g;
    };
    this.hornGain = makeHorn([405, 508]);
    this.remoteHornGain = makeHorn([370, 466]);
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.value = v;
  }

  update(rpm: number, throttle: number, on: boolean, squeal: number, horn: boolean, remoteHorn: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = Math.max(20, (rpm / 60) * 4); // V8 firing frequency
    const ratios = [1, 0.5, 1.51, 0.25];
    this.oscs.forEach((o, i) => o.frequency.setTargetAtTime(f * ratios[i], t, 0.03));
    this.filter.frequency.setTargetAtTime(260 + rpm * 0.28 + throttle * 1500, t, 0.05);
    this.engineGain.gain.setTargetAtTime(on ? 0.07 + throttle * 0.11 + (rpm / 8500) * 0.05 : 0, t, 0.06);
    this.squealGain.gain.setTargetAtTime(squeal * 0.32, t, 0.05);
    this.squealFilter.frequency.setTargetAtTime(850 + squeal * 450 + Math.random() * 120, t, 0.05);
    this.hornGain.gain.setTargetAtTime(horn ? 0.14 : 0, t, 0.01);
    this.remoteHornGain.gain.setTargetAtTime(remoteHorn * 0.12, t, 0.02);
  }

  beep(freq = 1500, dur = 0.07, vol = 0.12) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  thud(strength: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 320;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.9, 0.2 + strength * 0.12), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    s.connect(f);
    f.connect(g);
    g.connect(this.master);
    s.start(t);
    s.stop(t + 0.3);
  }

  silence() {
    this.update(800, 0, false, 0, false, 0);
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
    this.oscs = [];
  }
}
