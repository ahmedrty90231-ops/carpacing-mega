/**
 * Procedural WebAudio: per-car engine (soft harmonic voices -> dynamic low-pass, plus
 * filtered intake and exhaust noise), tyre squeal, horn, parktronic and blinker.
 */
import { CAR_SPECS, type SoundProfile } from "./carSpecs";

export class CarAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private oscs: OscillatorNode[] = [];
  private oscGains: GainNode[] = [];
  private engineGain!: GainNode;
  private filter!: BiquadFilterNode;
  private lope!: OscillatorNode;
  private lopeDepth!: GainNode;
  private intakeFilter!: BiquadFilterNode;
  private intakeGain!: GainNode;
  private exhaustFilter!: BiquadFilterNode;
  private exhaustGain!: GainNode;
  private pulse!: OscillatorNode;
  private squealGain!: GainNode;
  private squealFilter!: BiquadFilterNode;
  private hornGain!: GainNode;
  private remoteHornGain!: GainNode;
  private subOsc!: OscillatorNode;
  private subGain!: GainNode;
  private noise!: AudioBuffer;
  private bus!: GainNode;
  private formant!: BiquadFilterNode;
  private whistle!: OscillatorNode;
  private whistleGain!: GainNode;
  private redline = 7000;
  /** engine level: 1 while driving, quiet behind the menu */
  private level = 1;
  private lastThrottle = 0;
  private boost = 0;
  private popCooldown = 0;
  private profile: SoundProfile = CAR_SPECS.ferrari.sound;
  volume = 0.7;
  /** fired together with the overrun pops, for the flames */
  onPops: () => void = () => {};

  resume() {
    if (!this.ctx) this.init();
    if (this.ctx?.state === "suspended") void this.ctx.resume();
  }

  setProfile(p: SoundProfile, redline = 7000) {
    this.profile = p;
    this.redline = redline;
    this.applyProfile();
  }

  private applyProfile() {
    const ctx = this.ctx;
    if (!ctx) return;
    const p = this.profile;
    // band-limited wave with a smooth roll-off instead of a harsh sawtooth
    const n = 24;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let h = 1; h < n; h++) imag[h] = (h % 2 ? 1 : 0.7) / Math.pow(h, p.rolloff);
    const wave = ctx.createPeriodicWave(real, imag);
    this.oscs.forEach((o, i) => {
      o.setPeriodicWave(wave);
      this.oscGains[i].gain.value = i < 4 ? p.voices[i as 0 | 1 | 2 | 3] : p.scream;
    });
    this.filter.Q.value = p.resonance;
    this.formant.frequency.value = p.formant[0];
    this.formant.gain.value = p.formant[1];
  }

  private init() {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    this.master.connect(limiter);
    limiter.connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noiseSource = () => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      src.start();
      return src;
    };
    const biquad = (type: BiquadFilterType, freq: number, q: number) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      return f;
    };
    const gain = (v: number) => {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    };

    // every engine layer goes through one bus so that the menu can duck it
    this.bus = gain(this.level);
    this.formant = biquad("peaking", 1000, 1.4);
    this.bus.connect(this.formant);
    this.formant.connect(this.master);

    // tonal part: voices -> soft saturation -> low-pass -> volume
    this.filter = biquad("lowpass", 300, 1.5);
    this.engineGain = gain(0);
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(512);
    for (let i = 0; i < 512; i++) curve[i] = Math.tanh((i / 256 - 1) * 1.4);
    shaper.curve = curve;
    const am = gain(1);
    shaper.connect(this.filter);
    this.filter.connect(am);
    am.connect(this.engineGain);
    this.engineGain.connect(this.bus);
    for (let i = 0; i < 5; i++) {
      const o = ctx.createOscillator();
      const g = gain(0);
      o.detune.value = [0, -6, 4, 9, -11][i];
      o.connect(g);
      g.connect(shaper);
      o.start();
      this.oscs.push(o);
      this.oscGains.push(g);
    }
    // uneven cross-plane burble
    this.lope = ctx.createOscillator();
    this.lopeDepth = gain(0);
    this.lope.connect(this.lopeDepth);
    this.lopeDepth.connect(am.gain);
    this.lope.start();

    // intake hiss
    this.intakeFilter = biquad("bandpass", 700, 0.9);
    this.intakeGain = gain(0);
    noiseSource().connect(this.intakeFilter);
    this.intakeFilter.connect(this.intakeGain);
    this.intakeGain.connect(this.bus);

    // exhaust: low noise chopped at the firing frequency
    this.exhaustFilter = biquad("lowpass", 260, 0.8);
    this.exhaustGain = gain(0);
    const chop = gain(0.55);
    this.pulse = ctx.createOscillator();
    const pulseDepth = gain(0.45);
    this.pulse.connect(pulseDepth);
    pulseDepth.connect(chop.gain);
    this.pulse.start();
    noiseSource().connect(this.exhaustFilter);
    this.exhaustFilter.connect(chop);
    chop.connect(this.exhaustGain);
    this.exhaustGain.connect(this.bus);

    // V8 sub-bass: a sine an octave below the firing note, gently saturated so that
    // small speakers still reproduce its harmonics
    this.subOsc = ctx.createOscillator();
    this.subGain = gain(0);
    const subShaper = ctx.createWaveShaper();
    const subCurve = new Float32Array(256);
    for (let i = 0; i < 256; i++) subCurve[i] = Math.tanh((i / 128 - 1) * 2.2);
    subShaper.curve = subCurve;
    const subLow = biquad("lowpass", 120, 0.7);
    this.subOsc.connect(subShaper);
    subShaper.connect(subLow);
    subLow.connect(this.subGain);
    this.subGain.connect(this.bus);
    this.subOsc.start();

    this.whistle = ctx.createOscillator();
    this.whistleGain = gain(0);
    this.whistle.connect(this.whistleGain);
    this.whistleGain.connect(this.bus);
    this.whistle.start();

    this.squealFilter = biquad("bandpass", 1100, 9);
    this.squealGain = gain(0);
    noiseSource().connect(this.squealFilter);
    this.squealFilter.connect(this.squealGain);
    this.squealGain.connect(this.master);

    const makeHorn = (freqs: number[]) => {
      const g = gain(0);
      g.connect(this.master);
      for (const f of freqs) {
        const o = ctx.createOscillator();
        o.type = "square";
        o.frequency.value = f;
        const lp = biquad("lowpass", 2200, 1);
        o.connect(lp);
        lp.connect(g);
        o.start();
      }
      return g;
    };
    this.hornGain = makeHorn([405, 508]);
    this.remoteHornGain = makeHorn([370, 466]);
    this.applyProfile();
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.value = v;
  }

  /** Engine loudness relative to driving (the menu uses about a quarter). */
  setLevel(level: number) {
    if (level === this.level) return;
    const faster = level > this.level;
    this.level = level;
    if (this.ctx) this.bus.gain.setTargetAtTime(level, this.ctx.currentTime, faster ? 0.18 : 0.35);
  }

  update(rpm: number, throttle: number, on: boolean, squeal: number, horn: boolean, remoteHorn: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const p = this.profile;
    const f = Math.max(12, (rpm / 60) * (p.cylinders / 2)); // firing frequency
    [0.25, 0.5, 1, 2, 4].forEach((r, i) => this.oscs[i].frequency.setTargetAtTime(f * r, t, 0.03));
    const load = Math.min(1, rpm / 7000);
    this.filter.frequency.setTargetAtTime(p.cutoff + rpm * p.cutoffRpm + throttle * p.cutoffThrottle, t, 0.06);
    this.engineGain.gain.setTargetAtTime(on ? 0.1 + throttle * 0.11 + load * 0.05 : 0, t, 0.06);
    this.lope.frequency.setTargetAtTime(f / 8, t, 0.05);
    this.lopeDepth.gain.setTargetAtTime(p.lope * (1 - load * 0.75), t, 0.1);
    this.pulse.frequency.setTargetAtTime(f, t, 0.03);
    this.intakeFilter.frequency.setTargetAtTime(350 + rpm * 0.22 + throttle * 500, t, 0.08);
    this.intakeGain.gain.setTargetAtTime(on ? p.intake * (0.008 + throttle * load * 0.09) : 0, t, 0.08);
    this.exhaustFilter.frequency.setTargetAtTime(130 + rpm * 0.07 + throttle * 260, t, 0.06);
    this.exhaustGain.gain.setTargetAtTime(on ? p.exhaust * (0.07 + throttle * 0.17 + load * 0.04) : 0, t, 0.06);
    this.subOsc.frequency.setTargetAtTime(Math.max(28, f * 0.5), t, 0.03);
    this.subGain.gain.setTargetAtTime(on ? (p.sub ?? 0) * (0.11 + throttle * 0.13 + load * 0.03) : 0, t, 0.07);
    // turbo spools with load and dumps with a blow-off when the throttle snaps shut
    this.boost += ((on ? throttle * load : 0) - this.boost) * 0.05;
    this.whistle.frequency.setTargetAtTime(1500 + this.boost * 3800, t, 0.05);
    this.whistleGain.gain.setTargetAtTime(p.whistle * this.boost * this.boost * 0.035, t, 0.08);
    const lifted = this.lastThrottle - throttle > 0.3 || (this.lastThrottle > 0.55 && throttle < 0.15);
    if (on && lifted && t > this.popCooldown && this.level > 0.6) {
      this.popCooldown = t + 1.1;
      if (p.whistle * this.boost > 0.2) this.blowOff(p.whistle * this.boost);
      if (rpm > this.redline * 0.5 && p.pops > 0) {
        this.pops(p.pops);
        this.onPops();
      }
    }
    this.lastThrottle = throttle;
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

  /** Short exhaust pop with a low thump on a gear change. */
  shiftPop(power = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.02;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 420;
    band.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.75 * power, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    src.connect(band);
    band.connect(g);
    g.connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.12);
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.1);
    og.gain.setValueAtTime(0.4 * power, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(og);
    og.connect(this.master);
    o.start(t);
    o.stop(t + 0.14);
  }

  /** A short filtered noise burst. */
  private burst(at: number, freq: number, q: number, peak: number, dur: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.bus);
    src.start(at, Math.random());
    src.stop(at + dur + 0.02);
  }

  /** Irregular crackle of unburnt fuel on the overrun. */
  private pops(power: number) {
    let at = this.ctx!.currentTime + 0.08;
    const count = 2 + Math.floor(Math.random() * 3 + power * 4);
    for (let i = 0; i < count; i++) {
      const bang = i === 0 || Math.random() < 0.2;
      this.burst(at, bang ? 180 + Math.random() * 150 : 500 + Math.random() * 1100, 1.1, power * (bang ? 1.5 : 0.55), bang ? 0.11 : 0.04);
      at += 0.045 + Math.random() * 0.13;
    }
  }

  private blowOff(power: number) {
    this.burst(this.ctx!.currentTime + 0.02, 3200, 0.7, 0.16 * power, 0.32);
  }

  silence() {
    this.update(800, 0, false, 0, false, 0);
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
    this.oscs = [];
    this.oscGains = [];
  }
}
