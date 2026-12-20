/**
 * Text-driven mouth shapes. Each character of a reply maps to a jaw openness
 * (0 = shut, 1 = wide). Later, a TTS audio stream can drive the jaw instead via
 * {@link AudioMouth}.
 */
const OPEN: Record<string, number> = {
  a: 1, o: 0.9, e: 0.75, i: 0.55, u: 0.6, y: 0.5,
  h: 0.45, r: 0.4, l: 0.4, w: 0.3, s: 0.22, z: 0.22, c: 0.3, k: 0.35, g: 0.35, j: 0.3,
  d: 0.3, t: 0.28, n: 0.25, x: 0.3, q: 0.3, f: 0.18, v: 0.18,
  m: 0, b: 0, p: 0,
};

export function mouthFor(ch: string): number {
  const c = ch.toLowerCase();
  if (c in OPEN) return OPEN[c];
  if (/[0-9]/.test(c)) return 0.6;
  return 0; // spaces, punctuation, emoji: rest
}

/** Seconds of pause a character adds while "speaking" (punctuation breathes). */
export function pauseFor(ch: string): number {
  if (".!?".includes(ch)) return 0.28;
  if (",;:".includes(ch)) return 0.12;
  if (ch === "\n") return 0.2;
  return 0;
}

/** Drives the jaw from live audio loudness (for TTS later). */
export class AudioMouth {
  private analyser: AnalyserNode;
  private buf: Uint8Array<ArrayBuffer>;
  constructor(ctx: AudioContext, source: AudioNode) {
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    source.connect(this.analyser);
    this.buf = new Uint8Array(this.analyser.fftSize);
  }
  level(): number {
    this.analyser.getByteTimeDomainData(this.buf);
    let sum = 0;
    for (const v of this.buf) { const s = (v - 128) / 128; sum += s * s; }
    return Math.min(1, Math.sqrt(sum / this.buf.length) * 5);
  }
}
