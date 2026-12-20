/** Small motion toolkit: critically-damped springs, easing and keyframe timelines. */

export class Spring {
  value: number;
  velocity = 0;
  target: number;
  constructor(value = 0, public stiffness = 120, public damping = 2 * Math.sqrt(120)) {
    this.value = value;
    this.target = value;
  }
  /** Semi-implicit Euler, sub-stepped for stability at low frame rates. */
  update(dt: number) {
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const a = this.stiffness * (this.target - this.value) - this.damping * this.velocity;
      this.velocity += a * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }
  kick(v: number) { this.velocity += v; }
  snap(v: number) { this.value = this.target = v; this.velocity = 0; }
}

/** Spring with damping ratio instead of a raw damping coefficient. */
export const spring = (value: number, stiffness: number, ratio = 1) =>
  new Spring(value, stiffness, 2 * ratio * Math.sqrt(stiffness));

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export const ease = {
  linear: (t: number) => t,
  inQuad: (t: number) => t * t,
  outQuad: (t: number) => 1 - (1 - t) * (1 - t),
  inOutSine: (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * t),
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  outBack: (t: number) => { const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
};

export type Key = [time: number, value: number, easing?: (t: number) => number];

/** Evaluate a keyframe track at time t (seconds). Keys must be sorted by time. */
export function sampleTrack(keys: Key[], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1, e] = keys[i];
    if (t <= t1) {
      const [t0, v0] = keys[i - 1];
      const k = (e ?? ease.inOutSine)((t - t0) / (t1 - t0));
      return v0 + (v1 - v0) * k;
    }
  }
  return keys[keys.length - 1][1];
}

/** A named set of tracks played once; channels it doesn't animate are untouched. */
export class Clip {
  readonly duration: number;
  constructor(public readonly tracks: Partial<Record<Channel, Key[]>>) {
    this.duration = Math.max(...Object.values(tracks).map((k) => k![k!.length - 1][0]));
  }
}

export type Channel = "hop" | "squash" | "bow" | "lean" | "turn" | "brows" | "eyesOpen" | "happy" | "jaw" | "flapKick";
