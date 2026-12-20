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

export type Channel =
  | "hop" | "squash" | "bow" | "lean" | "turn" | "brows" | "browAsym" | "eyesOpen" | "happy" | "jaw" | "flapKick"
  | "wag" | "tongue" | "ears" | "lookX" | "lookY"
  /** 0 open .. 1 lid folded shut (side flaps fold first, then front and back on top). */
  | "lid"
  /** Extra angle on the side flap nearest the screen centre / the far one (negative lifts it, like an arm). */
  | "flapNear" | "flapFar"
  /** Extra spin about the vertical axis (radians; a full trick is 2π). */
  | "spin"
  /** Sideways shuffle in body widths' worth of units. */
  | "shiftX"
  /** Santa hat: wiggle/tilt (radians) and a hop off the head (units). */
  | "hatTilt" | "hatHop"
  /** Somersault about the box's centre (radians; negative goes over backwards, a full flip is 2π). */
  | "flip"
  /** Cartwheel roll about the box's centre (radians, a full turn is 2π). */
  | "roll"
  /** Tip onto the bottom edge nearest the screen centre (radians; teetering, not falling over). */
  | "tip"
  /** Bubblegum bubble size 0..1 (a sudden drop pops it). */
  | "gum";

/** Smooth 0..1..0 envelope: rises over `attack`, holds, falls over `release` before `dur`. */
export function envelope(t: number, dur: number, attack: number, release: number) {
  if (t <= 0 || t >= dur) return 0;
  const up = attack > 0 ? clamp(t / attack, 0, 1) : 1;
  const down = release > 0 ? clamp((dur - t) / release, 0, 1) : 1;
  return ease.inOutSine(Math.min(up, down));
}

/** Sample an arbitrary function of time into linear keys (for oscillations like wagging or panting). */
export function shapeKeys(dur: number, fn: (t: number) => number, fps = 60): Key[] {
  const n = Math.max(2, Math.ceil(dur * fps));
  const keys: Key[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * dur;
    keys.push([t, fn(t), ease.linear]);
  }
  return keys;
}
