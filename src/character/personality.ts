/**
 * Corgi's dog-like personality: tail wags (back flap), ear flicks (side flaps), tongue bleps and
 * pants, head tilts, sniffs, shakes, and a self-contained idle fidget scheduler.
 */
import { Clip, ease, envelope, shapeKeys, type Key } from "./motion";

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

/** Little hiccup hops at the given times (seconds). */
function hics(times: number[], dur: number) {
  const hop: Key[] = [[0, 0]], squash: Key[] = [[0, 0]], eyes: Key[] = [[0, 0]], jaw: Key[] = [[0, 0]], brows: Key[] = [[0, 0]];
  for (const t of times) {
    hop.push([t, 0], [t + 0.07, 0.07, ease.outQuad], [t + 0.18, 0, ease.inQuad]);
    squash.push([t - 0.02, 0], [t + 0.01, -0.07], [t + 0.07, 0.07], [t + 0.22, 0]);
    eyes.push([t, 0], [t + 0.03, 0.18], [t + 0.5, 0.04]);
    jaw.push([t, 0], [t + 0.04, 0.28], [t + 0.16, 0]);
    brows.push([t, 0.004], [t + 0.04, 0.04], [t + 0.6, 0.012]);
  }
  for (const k of [hop, squash, eyes, jaw, brows]) k.push([dur, 0]);
  return { hop, squash, eyesOpen: eyes, jaw, brows };
}

/**
 * Bigger tricks: lid folding, spins, dancing, waving and other silliness. Like DOG_CLIPS, every
 * track starts and ends at rest (spin ends on a whole turn, which looks the same as zero).
 */
export const TRICK_CLIPS = {
  /** Folds his lid shut, hides... then bursts out: "ta-da!" */
  peekaboo: new Clip({
    lid: [[0, 0], [0.8, 1, ease.inOutSine], [2.2, 1], [2.38, 0, ease.outQuad]],
    eyesOpen: [[0, 0], [0.5, -0.25], [0.85, -0.94], [2.15, -0.94], [2.3, 0.18], [3.0, 0]],
    bow: [[0, 0], [0.8, 0.05], [2.15, 0.05], [2.3, -0.06], [2.7, 0]],
    squash: [[0, 0], [0.8, -0.06], [2.12, -0.09], [2.27, 0.11, ease.outQuad], [2.45, -0.05], [2.7, 0]],
    hop: [[0, 0], [2.18, 0], [2.36, 0.13, ease.outQuad], [2.56, 0, ease.inQuad], [2.7, 0]],
    flapKick: [[0, 0], [2.32, 0], [2.34, 1.3], [2.4, 0]],
    happy: [[0, 0], [2.35, 0], [2.55, 1], [3.3, 1], [3.7, 0]],
    brows: [[0, 0], [2.25, 0], [2.35, 0.036], [3.3, 0.03], [3.7, 0]],
    hatHop: [[0, 0], [2.3, 0], [2.45, 0.08, ease.outQuad], [2.62, 0, ease.inQuad], [2.7, 0]],
  }),
  /** Hop and a full pirouette in the air. */
  spin: new Clip({
    hop: [[0, 0], [0.18, 0], [0.5, 0.3, ease.outQuad], [0.84, 0, ease.inQuad], [1.2, 0]],
    spin: [[0, 0], [0.2, 0], [0.84, Math.PI * 2, ease.inOutSine], [1.2, Math.PI * 2]],
    squash: [[0, 0], [0.14, -0.12], [0.3, 0.1], [0.5, 0.04], [0.84, -0.15, ease.outQuad], [0.97, 0.05], [1.1, -0.02], [1.2, 0]],
    eyesOpen: [[0, 0], [0.3, 0.1], [0.78, 0.1], [0.88, -0.5], [1.05, 0]],
    happy: [[0, 0], [0.88, 0], [1.05, 1], [1.8, 1], [2.1, 0]],
    ears: [[0, 0], [0.3, 0.32], [0.8, 0.32], [1.0, 0]],
    flapKick: [[0, 0], [0.85, 0], [0.86, 1.1], [0.92, 0]],
    hatHop: [[0, 0], [0.84, 0], [0.95, 0.05, ease.outQuad], [1.1, 0, ease.inQuad], [1.2, 0]],
  }),
  /** A little groove: shuffle side to side, bop on the beat, flaps up like jazz hands. */
  dance: new Clip({
    lean: shapeKeys(3.4, (t) => wave(t, 1.1) * 0.075 * envelope(t, 3.4, 0.3, 0.4)),
    shiftX: shapeKeys(3.4, (t) => wave(t, 1.1) * 0.045 * envelope(t, 3.4, 0.3, 0.4)),
    turn: shapeKeys(3.4, (t) => wave(t, 0.55) * 0.14 * envelope(t, 3.4, 0.4, 0.5)),
    hop: shapeKeys(3.4, (t) => Math.abs(wave(t, 2.2)) * 0.055 * envelope(t, 3.4, 0.3, 0.4)),
    squash: shapeKeys(3.4, (t) => (Math.abs(wave(t, 2.2)) - 0.6) * 0.06 * envelope(t, 3.4, 0.3, 0.4)),
    flapNear: shapeKeys(3.4, (t) => (wave(t, 2.2) * 0.32 - 0.34) * envelope(t, 3.4, 0.3, 0.4)),
    flapFar: shapeKeys(3.4, (t) => (wave(t, 2.2, Math.PI) * 0.32 - 0.34) * envelope(t, 3.4, 0.3, 0.4)),
    wag: shapeKeys(3.4, (t) => wave(t, 4.4) * 0.26 * envelope(t, 3.4, 0.3, 0.4)),
    happy: [[0, 0], [0.3, 1], [3.0, 1], [3.4, 0]],
    brows: [[0, 0], [0.3, 0.022], [3.0, 0.022], [3.4, 0]],
    hatTilt: shapeKeys(3.4, (t) => wave(t, 1.1, 0.8) * 0.1 * envelope(t, 3.4, 0.3, 0.4)),
  }),
  /** "Hi!": waves the flap nearest you. */
  wave: new Clip({
    flapNear: shapeKeys(2.3, (t) => (-1.0 + wave(t, 2.7) * 0.55) * envelope(t, 2.3, 0.28, 0.35)),
    bow: [[0, 0], [0.3, -0.03], [2.0, -0.03], [2.3, 0]],
    happy: [[0, 0], [0.3, 1], [2.0, 1], [2.3, 0]],
    brows: [[0, 0], [0.25, 0.026], [2.0, 0.026], [2.3, 0]],
    jaw: [[0, 0], [0.25, 0.32], [0.55, 0.08], [0.8, 0.3], [1.15, 0]],
    wag: wagClip(2.3, 0.2),
    lean: [[0, 0], [0.3, 0.04], [2.0, 0.04], [2.3, 0]],
  }),
  /** Chases his own tail (the back flap) round and round, then wobbles, dizzy. */
  chase: new Clip({
    spin: [[0, 0], [0.3, 0], [2.3, Math.PI * 4, ease.inOutSine], [3.6, Math.PI * 4]],
    hop: shapeKeys(3.6, (t) => (t < 2.4 ? Math.abs(wave(t, 3.5)) * 0.04 * envelope(t, 2.4, 0.3, 0.3) : 0)),
    wag: wagClip(2.5, 0.36, 6).concat([[3.6, 0]]),
    lookX: [[0, 0], [0.3, -0.34], [2.3, -0.34], [2.5, 0], [3.6, 0]],
    happy: [[0, 0], [0.3, 0.8], [2.3, 0.8], [2.6, 0]],
    lean: shapeKeys(3.6, (t) => (t > 2.3 ? wave(t - 2.3, 1.5) * 0.07 * envelope(t - 2.3, 1.3, 0.1, 0.55) : 0)),
    eyesOpen: [[0, 0], [2.3, 0], [2.45, -0.38], [3.3, -0.38], [3.6, 0]],
    hatTilt: shapeKeys(3.6, (t) => (t > 2.3 ? wave(t - 2.3, 1.5, 1) * 0.14 * envelope(t - 2.3, 1.3, 0.1, 0.55) : 0)),
  }),
  /** Ah... ah... ACHOO! (the hat jumps) */
  sneeze: new Clip({
    bow: [[0, 0], [0.3, -0.03], [0.9, -0.08], [1.0, 0.14, ease.outQuad], [1.3, 0.02], [1.7, 0]],
    squash: [[0, 0], [0.9, 0.07], [1.0, -0.16, ease.outQuad], [1.15, 0.06], [1.35, -0.02], [1.6, 0]],
    jaw: [[0, 0], [0.3, 0.3], [0.55, 0.15], [0.85, 0.55], [0.98, 0.9], [1.12, 0], [1.6, 0]],
    eyesOpen: [[0, 0], [0.4, -0.4], [0.9, -0.92], [1.3, -0.92], [1.45, 0.1], [1.8, 0]],
    brows: [[0, 0], [0.85, 0.035], [1.0, -0.01], [1.4, 0.01], [1.8, 0]],
    flapKick: [[0, 0], [0.99, 0], [1.0, 1.7], [1.06, 0]],
    hatHop: [[0, 0], [0.98, 0], [1.12, 0.16, ease.outQuad], [1.36, 0, ease.inQuad], [1.6, 0]],
    hop: [[0, 0], [0.98, 0], [1.08, 0.045, ease.outQuad], [1.2, 0, ease.inQuad], [1.3, 0]],
  }),
  hiccup: new Clip(hics([0.3, 1.25, 2.05], 2.8)),
  /** Dives into the floor, lurks, then pops up: "boo!" */
  dive: new Clip({
    hop: [[0, 0], [0.15, 0], [0.35, 0.13, ease.outQuad], [0.78, -1.5, ease.inQuad], [1.95, -1.5], [2.25, 0.17, ease.outCubic], [2.5, 0, ease.inQuad], [2.65, 0]],
    squash: [[0, 0], [0.12, -0.1], [0.3, 0.1], [0.6, 0.12], [2.2, 0.12], [2.5, -0.13, ease.outQuad], [2.65, 0.04], [2.85, 0]],
    eyesOpen: [[0, 0], [0.3, 0.1], [0.62, -0.9], [1.95, -0.9], [2.12, 0.2], [2.9, 0.08], [3.2, 0]],
    brows: [[0, 0], [2.05, 0], [2.15, 0.042], [2.9, 0.03], [3.3, 0]],
    jaw: [[0, 0], [2.08, 0], [2.18, 0.55], [2.65, 0.3], [3.05, 0]],
    happy: [[0, 0], [2.6, 0], [2.8, 1], [3.1, 1], [3.4, 0]],
    flapKick: [[0, 0], [2.49, 0], [2.51, 1.25], [2.57, 0]],
    ears: [[0, 0], [0.4, -0.3], [1.95, -0.3], [2.25, 0.28], [2.7, 0]],
    hatHop: [[0, 0], [2.48, 0], [2.6, 0.07, ease.outQuad], [2.75, 0, ease.inQuad], [2.85, 0]],
  }),
  /** Straightens his Santa hat with both flaps. */
  hatAdjust: new Clip({
    flapNear: [[0, 0], [0.32, -0.8, ease.outBack], [1.45, -0.78], [1.8, 0]],
    flapFar: [[0, 0], [0.38, -0.8, ease.outBack], [1.45, -0.78], [1.85, 0]],
    hatTilt: shapeKeys(1.8, (t) => wave(t, 2.3) * 0.13 * envelope(t, 1.8, 0.3, 0.4)),
    hatHop: [[0, 0], [0.35, 0.03], [1.45, 0.03], [1.65, 0]],
    lookY: [[0, 0], [0.3, 0.24], [1.45, 0.24], [1.8, 0]],
    happy: [[0, 0], [1.45, 0], [1.65, 0.85], [2.3, 0.85], [2.7, 0]],
  }),
  /** "Got it!": a little pop for when the answer starts (the lightbulb appears). */
  eureka: new Clip({
    hop: [[0, 0], [0.06, 0], [0.18, 0.06, ease.outQuad], [0.32, 0, ease.inQuad]],
    squash: [[0, 0], [0.05, -0.07], [0.17, 0.07], [0.32, -0.03], [0.45, 0]],
    brows: [[0, 0], [0.08, 0.04], [0.9, 0.032], [1.2, 0]],
    eyesOpen: [[0, 0], [0.06, 0.16], [0.9, 0.1], [1.2, 0]],
    lookY: [[0, 0], [0.12, 0.22], [0.9, 0.22], [1.2, 0]],
    flapKick: [[0, 0], [0.31, 0], [0.32, 0.6], [0.38, 0]],
  }),
  /** Crouch, spring up and somersault over backwards; sticks the landing. */
  backflip: new Clip({
    hop: [[0, 0], [0.3, 0], [0.72, 0.62, ease.outQuad], [1.14, 0, ease.inQuad], [1.6, 0]],
    flip: [[0, 0], [0.36, 0], [1.08, -Math.PI * 2, ease.inOutSine], [1.6, -Math.PI * 2]],
    squash: [[0, 0], [0.12, -0.14], [0.3, -0.16], [0.4, 0.12], [0.7, 0.03], [1.14, -0.17, ease.outQuad], [1.28, 0.06], [1.42, -0.02], [1.55, 0]],
    bow: [[0, 0], [0.28, 0.06], [0.38, -0.04], [0.6, 0]],
    eyesOpen: [[0, 0], [0.3, -0.5], [0.42, 0.15], [1.0, 0.15], [1.14, -0.3], [1.35, 0]],
    ears: [[0, 0], [0.4, 0.35], [1.05, 0.35], [1.25, 0]],
    flapKick: [[0, 0], [1.14, 0], [1.15, 1.4], [1.21, 0]],
    happy: [[0, 0], [1.15, 0], [1.3, 1], [2.2, 1], [2.5, 0]],
    brows: [[0, 0], [1.15, 0], [1.3, 0.03], [2.2, 0.025], [2.5, 0]],
    hatHop: [[0, 0], [1.14, 0], [1.25, 0.06, ease.outQuad], [1.4, 0, ease.inQuad], [1.5, 0]],
  }),
  /** A cartwheel in the air, flaps out like arms. */
  cartwheel: new Clip({
    hop: [[0, 0], [0.28, 0], [0.7, 0.6, ease.outQuad], [1.12, 0, ease.inQuad], [1.6, 0]],
    roll: [[0, 0], [0.32, 0], [1.08, Math.PI * 2, ease.inOutSine], [1.6, Math.PI * 2]],
    shiftX: [[0, 0], [0.3, 0], [1.1, 0.12, ease.inOutSine], [1.6, 0.12], [2.3, 0, ease.inOutSine]],
    squash: [[0, 0], [0.12, -0.13], [0.28, -0.15], [0.38, 0.11], [0.7, 0.03], [1.12, -0.16, ease.outQuad], [1.26, 0.05], [1.4, -0.02], [1.55, 0]],
    flapNear: [[0, 0], [0.3, -0.55, ease.outQuad], [1.1, -0.55], [1.4, 0]],
    flapFar: [[0, 0], [0.3, -0.55, ease.outQuad], [1.1, -0.55], [1.4, 0]],
    eyesOpen: [[0, 0], [0.32, 0.12], [1.0, 0.12], [1.15, -0.25], [1.35, 0]],
    flapKick: [[0, 0], [1.12, 0], [1.13, 1.2], [1.19, 0]],
    happy: [[0, 0], [0.3, 0.7], [1.0, 0.7], [1.3, 1], [2.0, 1], [2.3, 0]],
    hatHop: [[0, 0], [1.12, 0], [1.22, 0.05, ease.outQuad], [1.36, 0, ease.inQuad], [1.45, 0]],
  }),
  /** Tips onto one edge, wobbles, flails... and just about saves it. Phew. */
  teeter: new Clip({
    tip: [[0, 0], [0.25, -0.05], [0.55, 0.36, ease.outQuad], [0.8, 0.27], [1.05, 0.4], [1.3, 0.3], [1.6, 0.4],
      [2.05, 0.12, ease.inOutSine], [2.25, -0.06, ease.outQuad], [2.45, 0.02], [2.6, 0]],
    flapNear: shapeKeys(2.6, (t) => (t > 0.4 && t < 2.1 ? -0.35 + wave(t, 4.6) * 0.4 : 0) * envelope(t, 2.6, 0.5, 0.6)),
    flapFar: shapeKeys(2.6, (t) => (t > 0.4 && t < 2.1 ? -0.35 + wave(t, 4.6, Math.PI) * 0.4 : 0) * envelope(t, 2.6, 0.5, 0.6)),
    eyesOpen: [[0, 0], [0.45, 0.22], [2.0, 0.22], [2.25, -0.55], [2.5, -0.55], [2.8, 0]],
    brows: [[0, 0], [0.45, 0.042], [2.0, 0.04], [2.25, -0.005], [2.8, 0]],
    jaw: [[0, 0], [0.5, 0.42], [1.9, 0.38], [2.2, 0.12], [2.6, 0]],
    happy: [[0, 0], [2.2, 0], [2.45, 0.9], [3.1, 0.9], [3.4, 0]],
    hatTilt: shapeKeys(2.6, (t) => wave(t, 2.3) * 0.12 * envelope(t, 2.6, 0.4, 0.6)),
  }),
  /** Flaps his ears as hard as he can, lifts off a little... and plops back down. */
  fly: new Clip({
    ears: shapeKeys(3.6, (t) => (t < 2.55 ? (wave(t, 6.2) * 0.62 - 0.4) * envelope(t, 2.55, 0.25, 0.08) : 0), 120),
    hop: [[0, 0], [0.45, 0], [0.8, 0.06], [1.3, 0.16], [1.9, 0.26], [2.45, 0.3], [2.6, 0.29], [2.78, 0, ease.inQuad], [3.6, 0]],
    squash: [[0, 0], [0.3, -0.05], [0.5, 0.05], [2.6, 0.06], [2.78, -0.17, ease.outQuad], [2.95, 0.05], [3.1, -0.02], [3.3, 0]],
    bow: [[0, 0], [0.5, 0.04], [2.5, 0.04], [2.75, 0], [3.6, 0]],
    brows: [[0, 0], [0.4, -0.012], [2.5, -0.012], [2.6, 0.045], [3.0, 0.03], [3.6, 0]],
    eyesOpen: [[0, 0], [0.4, -0.25], [2.5, -0.25], [2.6, 0.25], [2.78, -0.6], [3.0, 0], [3.6, 0]],
    jaw: [[0, 0], [2.55, 0], [2.65, 0.4], [3.0, 0.1], [3.3, 0]],
    flapKick: [[0, 0], [2.78, 0], [2.79, 1.6], [2.85, 0]],
    happy: [[0, 0], [3.0, 0], [3.25, 0.7], [3.9, 0.7], [4.2, 0]],
    hatHop: [[0, 0], [2.78, 0], [2.9, 0.08, ease.outQuad], [3.06, 0, ease.inQuad], [3.15, 0]],
  }),
  /** "Woof! Woof!" */
  bark: new Clip({
    jaw: [[0, 0], [0.15, 0], [0.27, 0.8], [0.38, 0.6], [0.5, 0], [0.62, 0], [0.74, 0.85], [0.85, 0.6], [0.98, 0], [1.6, 0]],
    hop: [[0, 0], [0.16, 0], [0.26, 0.05, ease.outQuad], [0.38, 0, ease.inQuad], [0.6, 0], [0.7, 0.055, ease.outQuad], [0.82, 0, ease.inQuad], [1.0, 0]],
    squash: [[0, 0], [0.14, -0.06], [0.24, 0.07], [0.4, -0.04], [0.58, -0.06], [0.68, 0.07], [0.84, -0.04], [1.0, 0]],
    bow: [[0, 0], [0.18, 0.04], [0.26, -0.05], [0.45, 0], [0.62, 0.04], [0.7, -0.05], [0.9, 0]],
    ears: [[0, 0], [0.22, -0.22], [1.1, -0.2], [1.4, 0]],
    flapKick: [[0, 0], [0.24, 0], [0.25, 0.7], [0.3, 0], [0.68, 0], [0.69, 0.7], [0.74, 0]],
    brows: [[0, 0], [0.2, 0.03], [1.1, 0.03], [1.4, 0]],
    happy: [[0, 0], [0.2, 1], [1.3, 1], [1.6, 0]],
    wag: wagClip(1.6, 0.28, 5),
  }),
  /** Dozes off where he stands, head nodding... then jolts awake. "I'm up!" */
  nodOff: new Clip({
    eyesOpen: [[0, 0], [0.6, -0.4], [1.4, -0.75], [1.8, -0.45], [2.6, -0.92], [3.15, -0.92], [3.2, 0.25], [3.8, 0.1], [4.4, 0]],
    bow: [[0, 0], [1.4, 0.05], [1.8, 0.02], [2.9, 0.09], [3.15, 0.1], [3.22, -0.05, ease.outQuad], [3.6, 0.01], [4.0, 0]],
    ears: [[0, 0], [0.8, 0.12], [3.1, 0.3], [3.25, -0.22], [3.8, 0]],
    jaw: [[0, 0], [1.5, 0.1], [3.1, 0.14], [3.2, 0], [3.25, 0.45], [3.6, 0.1], [3.9, 0]],
    hop: [[0, 0], [3.17, 0], [3.27, 0.08, ease.outQuad], [3.42, 0, ease.inQuad], [3.5, 0]],
    squash: [[0, 0], [1.4, -0.03], [3.15, -0.05], [3.25, 0.08], [3.45, -0.04], [3.7, 0]],
    flapKick: [[0, 0], [3.2, 0], [3.21, 1.5], [3.27, 0]],
    brows: [[0, 0], [2.6, -0.006], [3.2, 0.045], [3.9, 0.03], [4.4, 0]],
    lean: shapeKeys(4.6, (t) => (t > 3.4 ? wave(t - 3.4, 2.4) * 0.05 * envelope(t - 3.4, 1.2, 0.1, 0.6) : 0)),
  }),
  /** Blows a big pink bubblegum bubble, which pops in his face. */
  bubblegum: new Clip({
    gum: [[0, 0], [0.5, 0], [0.9, 0.22], [1.3, 0.28], [1.8, 0.55], [2.3, 0.7], [2.8, 1.0], [2.83, 0], [4.2, 0]],
    jaw: [[0, 0], [0.4, 0.08], [2.8, 0.08], [2.86, 0.3], [3.2, 0.05], [3.6, 0]],
    lookY: [[0, 0], [0.5, -0.22], [2.8, -0.26], [2.9, 0], [4.2, 0]],
    lookX: [[0, 0], [0.5, 0.06], [2.8, 0.06], [2.9, 0], [4.2, 0]],
    eyesOpen: [[0, 0], [1.5, 0.05], [2.75, 0.18], [2.84, -0.85], [3.15, -0.8], [3.4, 0], [4.2, 0]],
    brows: [[0, 0], [1.8, 0.02], [2.75, 0.04], [2.85, -0.01], [3.4, 0.02], [4.2, 0]],
    squash: [[0, 0], [2.8, 0.02], [2.85, -0.09, ease.outQuad], [3.0, 0.04], [3.2, 0]],
    bow: [[0, 0], [2.82, 0], [2.86, -0.06], [3.2, 0]],
    flapKick: [[0, 0], [2.83, 0], [2.84, 1.2], [2.9, 0]],
    happy: [[0, 0], [3.3, 0], [3.5, 1], [4.0, 1], [4.4, 0]],
    hop: [[0, 0], [3.4, 0], [3.5, 0.03], [3.6, 0], [3.7, 0.03], [3.8, 0], [4.0, 0]],
  }),
  /** Slides smoothly toward the middle of the screen and back, leaning back, flaps swinging. Smooth. */
  moonwalk: new Clip({
    shiftX: [[0, 0], [0.3, 0], [1.8, 0.2, ease.inOutSine], [2.0, 0.2], [3.5, 0, ease.inOutSine], [3.8, 0]],
    hop: shapeKeys(3.8, (t) => Math.abs(wave(t, 1.3)) * 0.028 * envelope(t, 3.8, 0.3, 0.3)),
    squash: shapeKeys(3.8, (t) => (Math.abs(wave(t, 1.3)) - 0.6) * 0.04 * envelope(t, 3.8, 0.3, 0.3)),
    bow: [[0, 0], [0.4, -0.06], [3.4, -0.06], [3.8, 0]],
    turn: shapeKeys(3.8, (t) => wave(t, 0.26) * 0.12 * envelope(t, 3.8, 0.3, 0.4)),
    flapNear: shapeKeys(3.8, (t) => (wave(t, 1.3) * 0.28 - 0.2) * envelope(t, 3.8, 0.3, 0.3)),
    flapFar: shapeKeys(3.8, (t) => (wave(t, 1.3, Math.PI) * 0.28 - 0.2) * envelope(t, 3.8, 0.3, 0.3)),
    browAsym: [[0, 0], [0.4, 0.02], [3.4, 0.02], [3.8, 0]],
    eyesOpen: [[0, 0], [0.4, -0.35], [3.4, -0.35], [3.8, 0]],
    happy: [[0, 0], [0.4, 0.8], [3.4, 0.8], [3.8, 0]],
  }),
  /** Looks up as the Santa hat drops onto him, then beams. */
  dressUp: new Clip({
    lookY: [[0, 0], [0.2, 0.3], [1.2, 0.3], [1.5, 0]],
    brows: [[0, 0], [0.2, 0.03], [1.2, 0.03], [1.5, 0]],
    ears: [[0, 0], [0.25, -0.15], [1.1, -0.15], [1.4, 0]],
    happy: [[0, 0], [1.1, 0], [1.3, 1], [2.0, 1], [2.4, 0]],
  }),
  /** Pushes the hat off with both flaps and watches it go. */
  undress: new Clip({
    flapNear: [[0, 0], [0.12, -0.95, ease.outQuad], [0.35, -0.9], [0.7, 0]],
    flapFar: [[0, 0], [0.15, -0.95, ease.outQuad], [0.38, -0.9], [0.75, 0]],
    lookY: [[0, 0], [0.15, 0.32], [0.8, 0.32], [1.2, 0]],
    eyesOpen: [[0, 0], [0.15, 0.12], [0.8, 0.1], [1.2, 0]],
    happy: [[0, 0], [0.8, 0], [1.0, 0.6], [1.5, 0.6], [1.8, 0]],
  }),
  /** Small talking gestures: a nod with a flap flourish, either side. */
  gestureNear: new Clip({
    bow: [[0, 0], [0.12, 0.045], [0.3, -0.01], [0.5, 0]],
    flapNear: [[0, 0], [0.16, -0.36, ease.outQuad], [0.5, -0.3], [0.85, 0]],
    brows: [[0, 0], [0.1, 0.014], [0.6, 0.01], [0.85, 0]],
  }),
  gestureFar: new Clip({
    lean: [[0, 0], [0.2, 0.035], [0.7, 0.03], [1.0, 0]],
    flapFar: [[0, 0], [0.16, -0.32, ease.outQuad], [0.55, -0.28], [0.9, 0]],
    browAsym: [[0, 0], [0.15, 0.014], [0.7, 0.012], [1.0, 0]],
  }),
};

export type TrickName = keyof typeof TRICK_CLIPS;
export type DogClipName = keyof typeof DOG_CLIPS | TrickName;
export type Reaction = "happy" | "curious" | "sad" | "surprised";

// ------------------------------------------------------------------ idle fidgets
export type Fidget =
  | "lookAround" | "earFlick" | "sniff" | "tilt" | "blep" | "yawn" | "stretch" | "shake" | "wave" | "hatAdjust"
  | "peekaboo" | "spin" | "dance" | "chase" | "sneeze" | "hiccup" | "dive"
  | "backflip" | "cartwheel" | "teeter" | "fly" | "bark" | "nodOff" | "bubblegum" | "moonwalk"
  /** Decides to put the Santa hat on / take it off (Corgi handles these itself). */
  | "hatOn" | "hatOff";

const WEIGHTS: Record<Fidget, number> = {
  lookAround: 3, earFlick: 3, sniff: 2, tilt: 2, blep: 1.4, yawn: 0.6, stretch: 1, shake: 1, wave: 1.6, hatAdjust: 1.4,
  peekaboo: 1.2, spin: 1.1, dance: 1.1, chase: 0.9, sneeze: 0.9, hiccup: 0.8, dive: 0.8,
  backflip: 1, cartwheel: 1, teeter: 0.9, fly: 0.9, bark: 1, nodOff: 0.7, bubblegum: 1, moonwalk: 1,
  hatOn: 1.2, hatOff: 1.6,
};
/**
 * Show-off tricks are what he does when you're not using him: they wait until he's been left alone
 * for BIG_AFTER seconds, then make up most of what he does (AMBIENT of the picks).
 */
export const BIG: Fidget[] = [
  "peekaboo", "spin", "dance", "chase", "sneeze", "hiccup", "dive",
  "backflip", "cartwheel", "teeter", "fly", "bark", "nodOff", "bubblegum", "moonwalk", "hatOn",
];
export const BIG_AFTER = 20;
const AMBIENT = 0.65;
/** He keeps the hat on at least this long before he may take it off again. */
export const HAT_MIN_WEAR = 30;
/** Fidgets that still read when only Corgi's top peeks out from behind the taskbar. */
const TUCKED_OK: Fidget[] = ["lookAround", "earFlick", "tilt", "hatAdjust"];

export interface FidgetContext {
  idle: boolean;          // calm mood, nothing else playing
  tucked: boolean;
  cursorActive: boolean;  // user moved the cursor in the last few seconds (eyes are busy tracking it)
  /** Seconds since the user last interacted with Corgi (defaults to "a while"). */
  idleFor?: number;
  /** Wearing the Santa hat. */
  hat?: boolean;
  /** He may put the hat on (holiday season, or the setting says any time). */
  hatAllowed?: boolean;
  /** Seconds he's had the hat on. */
  hatWornFor?: number;
}

/** Picks an occasional idle behaviour with randomness, weights and no back-to-back repeats. */
export class FidgetScheduler {
  private nextAt: number;
  private last: Fidget | null = null;

  constructor(private rng: () => number = Math.random, firstAt = 7) {
    this.nextAt = firstAt + rng() * 3;
  }

  /** Push the next fidget back (e.g. after the user interacts or a reaction plays). */
  snooze(now: number, min = 3, spread = 3) {
    this.nextAt = Math.max(this.nextAt, now + min + this.rng() * spread);
  }

  tick(now: number, ctx: FidgetContext): Fidget | null {
    if (now < this.nextAt) return null;
    if (!ctx.idle) { this.nextAt = now + 1.5; return null; }
    const idleFor = ctx.idleFor ?? Infinity;
    let pool = (Object.keys(WEIGHTS) as Fidget[]).filter((f) =>
      f !== this.last
      && (!ctx.tucked || TUCKED_OK.includes(f))
      && !(f === "lookAround" && ctx.cursorActive)
      && !(f === "wave" && !ctx.cursorActive)        // waves at you only when you're around
      && !(f === "hatAdjust" && !ctx.hat)
      && !(f === "hatOn" && (ctx.hat || !ctx.hatAllowed))
      && !(f === "hatOff" && (!ctx.hat || (ctx.hatWornFor ?? 0) < HAT_MIN_WEAR))
      && !(BIG.includes(f) && idleFor < BIG_AFTER));
    // left alone: mostly tricks
    const tricks = pool.filter((f) => BIG.includes(f));
    if (tricks.length && this.rng() < AMBIENT) pool = tricks;
    const total = pool.reduce((s, f) => s + WEIGHTS[f], 0);
    let r = this.rng() * total;
    let pick = pool[pool.length - 1];
    for (const f of pool) { r -= WEIGHTS[f]; if (r <= 0) { pick = f; break; } }
    this.last = pick;
    // lively but not frantic: something every 6-14 s, a bit more often when he's left alone
    this.nextAt = idleFor >= BIG_AFTER ? now + 4 + this.rng() * 5 : now + 6 + this.rng() * 8;
    return pick;
  }
}
