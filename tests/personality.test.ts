import { describe, expect, it } from "vitest";
import { DOG_CLIPS, FidgetScheduler } from "../src/character/personality";
import { envelope, shapeKeys } from "../src/character/motion";

/** Deterministic LCG so the scheduler tests are reproducible. */
function seeded(seed = 1) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

function run(sched: FidgetScheduler, ctx: { idle: boolean; tucked: boolean; cursorActive: boolean }, until = 600) {
  const out: { t: number; f: string }[] = [];
  for (let t = 0; t < until; t += 0.1) {
    const f = sched.tick(t, ctx);
    if (f) out.push({ t, f });
  }
  return out;
}

describe("FidgetScheduler", () => {
  const idle = { idle: true, tucked: false, cursorActive: false };

  it("never fires the same fidget twice in a row and spaces them out", () => {
    const events = run(new FidgetScheduler(seeded(3)), idle, 1800);
    expect(events.length).toBeGreaterThan(40);
    for (let i = 1; i < events.length; i++) {
      expect(events[i].f).not.toBe(events[i - 1].f);
      expect(events[i].t - events[i - 1].t).toBeGreaterThanOrEqual(14.9);
      expect(events[i].t - events[i - 1].t).toBeLessThanOrEqual(40.2);
    }
    expect(events[0].t).toBeGreaterThanOrEqual(12);
  });

  it("uses a variety of fidgets", () => {
    const kinds = new Set(run(new FidgetScheduler(seeded(7)), idle, 2000).map((e) => e.f));
    expect(kinds.size).toBeGreaterThanOrEqual(6);
  });

  it("stays quiet while not idle", () => {
    expect(run(new FidgetScheduler(seeded(1)), { ...idle, idle: false })).toHaveLength(0);
  });

  it("only does small fidgets when tucked", () => {
    const kinds = new Set(run(new FidgetScheduler(seeded(5)), { ...idle, tucked: true }, 2000).map((e) => e.f));
    for (const k of kinds) expect(["lookAround", "earFlick", "tilt"]).toContain(k);
  });

  it("does not look around while the cursor is driving the eyes", () => {
    const kinds = run(new FidgetScheduler(seeded(9)), { ...idle, cursorActive: true }, 2000).map((e) => e.f);
    expect(kinds).not.toContain("lookAround");
  });

  it("snooze pushes the next fidget back", () => {
    const s = new FidgetScheduler(() => 0, 7);
    s.snooze(6, 4, 0);
    expect(s.tick(7.5, idle)).toBeNull();
    expect(s.tick(10.1, idle)).not.toBeNull();
  });
});

describe("envelope / shapeKeys", () => {
  it("envelope ramps 0→1→0", () => {
    expect(envelope(0, 2, 0.5, 0.5)).toBeCloseTo(0);
    expect(envelope(1, 2, 0.5, 0.5)).toBeCloseTo(1);
    expect(envelope(2, 2, 0.5, 0.5)).toBeCloseTo(0);
    expect(envelope(0.25, 2, 0.5, 0.5)).toBeGreaterThan(0);
    expect(envelope(0.25, 2, 0.5, 0.5)).toBeLessThan(1);
  });

  it("shapeKeys samples a function across the duration", () => {
    const keys = shapeKeys(1, (t) => t * 2, 10);
    expect(keys[0][0]).toBe(0);
    expect(keys[keys.length - 1][0]).toBeCloseTo(1);
    expect(keys[keys.length - 1][1]).toBeCloseTo(2);
  });
});

describe("DOG_CLIPS", () => {
  it("every clip starts and ends at rest so it blends in and out without a pop", () => {
    for (const [name, clip] of Object.entries(DOG_CLIPS)) {
      for (const [ch, track] of Object.entries(clip.tracks)) {
        const keys = track as [number, number][];
        expect(Math.abs(keys[0][1]), `${name}.${ch} start`).toBeLessThan(1e-3);
        expect(Math.abs(keys[keys.length - 1][1]), `${name}.${ch} end`).toBeLessThan(1e-3);
      }
    }
  });
});
