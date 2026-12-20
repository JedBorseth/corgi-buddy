/** Tiny synthesized UI sounds (no audio assets). */
export class Sounds {
  enabled = true;
  private ctx: AudioContext | null = null;

  private ac() {
    if (!this.enabled) return null;
    this.ctx ??= new AudioContext();
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  private tone(freq: number, to: number, dur: number, gain: number, type: OscillatorType = "sine", delay = 0) {
    const c = this.ac(); if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
  }

  /** Soft cardboard "thump" (filtered noise + low sine). */
  thud(strength = 0.6) {
    const c = this.ac(); if (!c) return;
    const t = c.currentTime;
    const len = Math.floor(c.sampleRate * 0.16);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = c.createBufferSource(); src.buffer = buf;
    const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 420;
    const g = c.createGain(); g.gain.value = 0.35 * strength;
    src.connect(lp).connect(g).connect(c.destination); src.start(t);
    this.tone(120, 55, 0.14, 0.25 * strength);
  }
  pop() { this.tone(520, 880, 0.09, 0.07); }
  send() { this.tone(660, 990, 0.07, 0.05, "triangle"); }
  receive() { this.tone(880, 660, 0.08, 0.045, "triangle"); this.tone(990, 1320, 0.08, 0.035, "sine", 0.07); }
}
