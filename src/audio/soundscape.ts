export interface AudioEventLog {
  t: number;
  kind:
    | "ambient_start"
    | "twilight_wire"
    | "overclock"
    | "ward_crack"
    | "brass_alarm"
    | "demon_breach"
    | "angel_breach"
    | "capture"
    | "recapture"
    | "build_blocked";
  detail?: string;
}

export class Soundscape {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;
  private ambientRunning = false;
  private startedAt = performance.now();
  public eventLog: AudioEventLog[] = [];

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.45, this.ctx.currentTime, 0.08);
    }
  }

  public resetEventLog(): void {
    this.startedAt = performance.now();
    this.eventLog = [];
  }

  public logEvent(kind: AudioEventLog["kind"], detail?: string): void {
    const t = Number(((performance.now() - this.startedAt) / 1000).toFixed(3));
    this.eventLog.push({ t, kind, detail });
    if (this.eventLog.length > 300) {
      this.eventLog.shift();
    }
  }

  public unlock(): void {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.45;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    if (!this.ambientRunning && this.ctx && this.masterGain) {
      this.startAmbient();
    }
  }

  private startAmbient(): void {
    if (!this.ctx || !this.masterGain) return;
    this.ambientRunning = true;
    this.logEvent("ambient_start");

    const now = this.ctx.currentTime;
    // Deep furnace drone (55 Hz + 82.4 Hz)
    const furnaceFilter = this.ctx.createBiquadFilter();
    furnaceFilter.type = "lowpass";
    furnaceFilter.frequency.value = 140;
    const furnaceGain = this.ctx.createGain();
    furnaceGain.gain.value = 0.12;
    furnaceFilter.connect(furnaceGain);
    furnaceGain.connect(this.masterGain);

    for (const freq of [55, 82.41]) {
      const osc = this.ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(furnaceFilter);
      osc.start(now);
    }

    // Resonant choral hum (A3, E4, B4 soft sine/triangle triad)
    const choirFilter = this.ctx.createBiquadFilter();
    choirFilter.type = "bandpass";
    choirFilter.frequency.value = 480;
    choirFilter.Q.value = 2.2;
    const choirGain = this.ctx.createGain();
    choirGain.gain.value = 0.06;
    choirFilter.connect(choirGain);
    choirGain.connect(this.masterGain);

    for (const freq of [220, 329.63, 440]) {
      const osc = this.ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(choirFilter);
      osc.start(now);
    }
  }

  public playClick(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.06);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playTwilightWire(): void {
    this.logEvent("twilight_wire");
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    for (const [freq, delay] of [[146.8, 0], [220, 0.07], [329.6, 0.14], [440, 0.21]] as const) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(freq, now + delay);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.15, now + delay + 0.6);
      const flt = this.ctx.createBiquadFilter();
      flt.type = "lowpass";
      flt.frequency.value = 950;
      g.gain.setValueAtTime(0.001, now + delay);
      g.gain.linearRampToValueAtTime(0.14, now + delay + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.85);
      osc.connect(flt);
      flt.connect(g);
      g.connect(this.masterGain);
      osc.start(now + delay);
      osc.stop(now + delay + 0.9);
    }
  }

  public playOverclock(): void {
    this.logEvent("overclock");
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(92, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.55);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.68);
  }

  public playWardCrack(): void {
    this.logEvent("ward_crack");
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const bufLen = Math.floor(this.ctx.sampleRate * 0.18);
    const buf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.25));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = "highpass";
    flt.frequency.value = 1800;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }

  public playBrassAlarm(): void {
    this.logEvent("brass_alarm");
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.38;
      for (const ratio of [1, 1.498, 2.01]) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(370 * ratio, t);
        g.gain.setValueAtTime(0.14 / ratio, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(t);
        osc.stop(t + 0.35);
      }
    }
  }

  public playDemonBreach(entityName?: string): void {
    this.logEvent("demon_breach", entityName);
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Shattering ward glass burst
    this.playWardCrack();
    // Sub-bass rift thunder
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = "sawtooth";
    sub.frequency.setValueAtTime(110, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 1.4);
    const flt = this.ctx.createBiquadFilter();
    flt.type = "lowpass";
    flt.frequency.setValueAtTime(360, now);
    flt.frequency.exponentialRampToValueAtTime(75, now + 1.4);
    subG.gain.setValueAtTime(0.45, now);
    subG.gain.exponentialRampToValueAtTime(0.001, now + 1.5);
    sub.connect(flt);
    flt.connect(subG);
    subG.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 1.55);
  }

  public playAngelBreach(entityName?: string): void {
    this.logEvent("angel_breach", entityName);
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Golden cathedral chordal detonation (D4, A4, D5, F#5, A5)
    for (const freq of [293.66, 440, 587.33, 739.99, 880]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.85);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 1.9);
    }
  }

  public playCapture(kind: "demon" | "angel"): void {
    this.logEvent("capture", kind);
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const base = kind === "demon" ? 130.8 : 261.6;
    for (let i = 0; i < 3; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(base * (1 + i * 0.25), now + i * 0.09);
      g.gain.setValueAtTime(0.14, now + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.35);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.38);
    }
  }

  public playBuildBlocked(): void {
    this.logEvent("build_blocked");
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.setValueAtTime(145, now + 0.08);
    g.gain.setValueAtTime(0.1, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }
}
