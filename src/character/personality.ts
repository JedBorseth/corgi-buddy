/**
 * Corgi's dog-like personality: tail wags (back flap), ear flicks (side flaps), tongue bleps and
 * pants, head tilts, sniffs, shakes, and a self-contained idle fidget scheduler.
 */
import { Clip, ease, envelope, shapeKeys } from "./motion";

const TAU = Math.PI * 2;
const wave = (t: number, hz: number, phase = 0) => Math.sin(TAU * hz * t + phase);

/** Wagging tail: fast back-flap oscillation that ramps in and out. */
function wagClip(dur: number, amp: number, hz = 5.2) {
  return shapeKeys(dur, (t) => wave(t, hz) * amp * envelope(t, dur, 0.12, 0.45));
}

export const DOG_CLIPS = {
  wag: new Clip({
    wag: wagClip(1.8, 0.32),
    // the whole box wiggles with the tail (corgi butt-wiggle), half speed so it reads as a sway, not a buzz
    lean: shapeKeys(1.8, (t) => wave(t, 2.6) * 0.035 * envelope(t, 1.8, 0.15, 0.45)),
    happy: [[0, 0], [0.25, 0.45], [1.4, 0.45], [1.8, 0]],
    squash: shapeKeys(1.8, (t) => Math.abs(wave(t, 2.6)) * 0.012 * envelope(t, 1.8, 0.2, 0.4)),
  }),
  /** Happy panting: jaw bobs, tongue hangs out, tail goes. */
  pant: new Clip({
    jaw: shapeKeys(2.6, (t) => (0.42 + wave(t, 3.6) * 0.1) * envelope(t, 2.6, 0.18, 0.35)),
    tongue: [[0, 0], [0.22, 1, ease.outBack], [2.2, 1], [2.55, 0, ease.inQuad]],
    squash: shapeKeys(2.6, (t) => wave(t, 3.6, 1.2) * 0.012 * envelope(t, 2.6, 0.2, 0.4)),
    happy: [[0, 0], [0.3, 0.7], [2.2, 0.7], [2.6, 0]],
    wag: wagClip(2.6, 0.22, 5.6),
    ears: [[0, 0], [0.3, -0.1], [2.2, -0.1], [2.6, 0]],
  }),
  /** Tongue tip pokes out with the mouth shut. */
  blep: new Clip({
    tongue: [[0, 0], [0.12, 0.62, ease.outBack], [1.5, 0.62], [1.68, 0, ease.inQuad]],
    eyesOpen: [[0, 0], [0.15, -0.12], [1.4, -0.12], [1.7, 0]],
    lean: [[0, 0], [0.3, 0.04], [1.4, 0.04], [1.8, 0]],
  }),
  /** Classic dog head-tilt: "huh?" */
  tilt: new Clip({
    lean: [[0, 0], [0.22, 0.13, ease.outBack], [1.5, 0.12], [1.9, 0]],
    turn: [[0, 0], [0.22, 0.05], [1.5, 0.05], [1.9, 0]],
    browAsym: [[0, 0], [0.2, 0.018], [1.5, 0.018], [1.9, 0]],
    ears: [[0, 0], [0.18, -0.16], [1.5, -0.14], [1.9, 0]],
    eyesOpen: [[0, 0], [0.2, 0.06], [1.5, 0.06], [1.9, 0]],
  }),
  /** Nose to the ground, three quick snuffles. */
  sniff: new Clip({
    bow: shapeKeys(1.5, (t) => (0.05 + Math.max(0, wave(t, 6.5)) * 0.018) * envelope(t, 1.5, 0.25, 0.3)),
    lookY: [[0, 0], [0.25, -0.22], [1.2, -0.22], [1.5, 0]],
    squash: shapeKeys(1.5, (t) => Math.max(0, wave(t, 6.5)) * 0.014 * envelope(t, 1.5, 0.25, 0.3)),
    brows: [[0, 0], [0.3, 0.01], [1.2, 0.01], [1.5, 0]],
  }),
  /** Glance around the desktop, then back. */
  lookAround: new Clip({
    lookX: [[0, 0], [0.18, 0.36], [0.9, 0.36], [1.1, -0.32], [1.9, -0.32], [2.15, 0]],
    lookY: [[0, 0], [0.18, 0.05], [0.9, 0.05], [1.1, -0.02], [1.9, -0.02], [2.15, 0]],
    turn: [[0, 0], [0.3, 0.07], [0.9, 0.07], [1.2, -0.06], [1.9, -0.06], [2.2, 0]],
  }),
  /** Big stretch: rise up tall with eyes shut, settle with a happy squint. */
  stretch: new Clip({
    squash: [[0, 0], [0.2, -0.05], [0.8, 0.1, ease.outQuad], [1.5, 0.11], [1.85, -0.04], [2.1, 0]],
    bow: [[0, 0], [0.8, -0.06], [1.5, -0.06], [2.0, 0]],
    eyesOpen: [[0, 0], [0.6, -0.92], [1.5, -0.92], [1.75, 0]],
    jaw: [[0, 0], [0.7, 0.55], [1.4, 0.6], [1.7, 0]],
    ears: [[0, 0], [0.8, -0.2], [1.5, -0.2], [2.0, 0]],
    happy: [[0, 0], [1.7, 0], [1.9, 0.6], [2.6, 0]],
    flapKick: [[0, 0], [1.84, 0], [1.86, 0.5], [1.92, 0]],
  }),
  /** Wet-dog shake: quick body twist that whips the flaps around. */
  shake: new Clip({
    turn: shapeKeys(0.95, (t) => wave(t, 6.2) * 0.13 * envelope(t, 0.95, 0.12, 0.3)),
    lean: shapeKeys(0.95, (t) => wave(t, 6.2, 1.6) * 0.035 * envelope(t, 0.95, 0.12, 0.3)),
    squash: [[0, 0], [0.1, -0.04], [0.8, -0.02], [1.0, 0]],
    eyesOpen: [[0, 0], [0.08, -0.85], [0.85, -0.85], [1.0, 0]],
    flapKick: shapeKeys(0.95, (t) => Math.max(0, wave(t, 6.2)) > 0.97 ? 0.5 : 0, 60),
  }),
  /** Reactions for the app to call. */
  happy: new Clip({
    squash: [[0, 0], [0.1, -0.08], [0.22, 0.06, ease.outQuad], [0.36, -0.06], [0.5, 0.02], [0.62, 0]],
    hop: [[0, 0], [0.12, 0], [0.26, 0.06, ease.outQuad], [0.38, 0, ease.inQuad]],
    happy: [[0, 0], [0.2, 1], [1.6, 1], [2.0, 0]],
    brows: [[0, 0], [0.2, 0.026], [1.6, 0.024], [1.9, 0]],
    wag: wagClip(2.0, 0.28, 5.6),
    ears: [[0, 0], [0.2, -0.14], [1.6, -0.12], [2.0, 0]],
    flapKick: [[0, 0], [0.37, 0], [0.38, 0.5], [0.44, 0]],
  }),
  sad: new Clip({
    bow: [[0, 0], [0.5, 0.08], [2.2, 0.08], [2.8, 0]],
    ears: [[0, 0], [0.5, 0.36], [2.2, 0.36], [2.8, 0]],
    brows: [[0, 0], [0.4, -0.012], [2.2, -0.012], [2.8, 0]],
    browAsym: [[0, 0], [0.4, -0.01], [2.2, -0.01], [2.8, 0]],
    lookY: [[0, 0], [0.5, -0.2], [2.2, -0.2], [2.8, 0]],
    eyesOpen: [[0, 0], [0.5, -0.2], [2.2, -0.2], [2.8, 0]],
    squash: [[0, 0], [0.5, -0.04], [2.2, -0.04], [2.8, 0]],
  }),
  surprised: new Clip({
    squash: [[0, 0], [0.05, -0.1, ease.outQuad], [0.16, 0.1], [0.3, -0.03], [0.45, 0]],
    hop: [[0, 0], [0.05, 0], [0.18, 0.07, ease.outQuad], [0.32, 0, ease.inQuad]],
    brows: [[0, 0], [0.05, 0.042], [0.9, 0.036], [1.3, 0]],
    eyesOpen: [[0, 0], [0.05, 0.16], [0.9, 0.14], [1.2, 0]],
    jaw: [[0, 0], [0.06, 0.35], [0.5, 0.3], [0.8, 0]],
    ears: [[0, 0], [0.06, -0.24], [0.9, -0.2], [1.3, 0]],
    flapKick: [[0, 0], [0.31, 0], [0.32, 0.7], [0.38, 0]],
  }),
};

export type DogClipName = keyof typeof DOG_CLIPS;
export type Reaction = "happy" | "curious" | "sad" | "surprised";

// ------------------------------------------------------------------ idle fidgets
export type Fidget = "lookAround" | "earFlick" | "sniff" | "tilt" | "blep" | "stretch" | "shake";

const WEIGHTS: Record<Fidget, number> = { lookAround: 3, earFlick: 3, sniff: 2, tilt: 2, blep: 1.2, stretch: 0.6, shake: 0.6 };
/** Fidgets that still read when only Corgi's top peeks out from behind the taskbar. */
const TUCKED_OK: Fidget[] = ["lookAround", "earFlick", "tilt"];

export interface FidgetContext {
  idle: boolean;          // calm mood, nothing else playing
  tucked: boolean;
  cursorActive: boolean;  // user moved the cursor in the last few seconds (eyes are busy tracking it)
}

/** Picks an occasional idle behaviour with randomness, weights and no back-to-back repeats. */
export class FidgetScheduler {
  private nextAt: number;
  private last: Fidget | null = null;

  constructor(private rng: () => number = Math.random, firstAt = 12) {
    this.nextAt = firstAt + rng() * 4;
  }

  /** Push the next fidget back (e.g. after the user interacts or a reaction plays). */
  snooze(now: number, min = 4, spread = 5) {
    this.nextAt = Math.max(this.nextAt, now + min + this.rng() * spread);
  }

  tick(now: number, ctx: FidgetContext): Fidget | null {
    if (now < this.nextAt) return null;
    if (!ctx.idle) { this.nextAt = now + 1.5; return null; }
    const pool = (Object.keys(WEIGHTS) as Fidget[]).filter((f) =>
      f !== this.last && (!ctx.tucked || TUCKED_OK.includes(f)) && !(f === "lookAround" && ctx.cursorActive));
    const total = pool.reduce((s, f) => s + WEIGHTS[f], 0);
    let r = this.rng() * total;
    let pick = pool[pool.length - 1];
    for (const f of pool) { r -= WEIGHTS[f]; if (r <= 0) { pick = f; break; } }
    this.last = pick;
    // an always-on desktop buddy should be lively but not busy: one small behaviour every 15-40 s
    this.nextAt = now + 15 + this.rng() * 25;
    return pick;
  }
}
