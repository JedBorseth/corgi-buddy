import { describe, expect, it } from "vitest";
import { BIG_AFTER, DOG_CLIPS, FidgetScheduler, TRICK_CLIPS, type FidgetContext } from "../src/character/personality";
import { hatOn } from "../src/ui/settings";
import { envelope, shapeKeys } from "../src/character/motion";

/** Deterministic LCG so the scheduler tests are reproducible. */
function seeded(seed = 1) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

function run(sched: FidgetScheduler, ctx: FidgetContext, until = 600) {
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
      expect(events[i].t - events[i - 1].t).toBeGreaterThanOrEqual(5.9);
      expect(events[i].t - events[i - 1].t).toBeLessThanOrEqual(14.2);
    }
    expect(events[0].t).toBeGreaterThanOrEqual(7);
  });

  it("uses a variety of fidgets", () => {
    const kinds = new Set(run(new FidgetScheduler(seeded(7)), idle, 2000).map((e) => e.f));
    expect(kinds.size).toBeGreaterThanOrEqual(10);
  });

  const BIG = ["peekaboo", "spin", "dance", "chase", "sneeze", "hiccup", "dive"];

  it("saves the big tricks for when he has been left alone a while", () => {
    const busy = run(new FidgetScheduler(seeded(11)), { ...idle, idleFor: BIG_AFTER - 1 }, 2000).map((e) => e.f);
    for (const k of busy) expect(BIG).not.toContain(k);
    const alone = new Set(run(new FidgetScheduler(seeded(11)), { ...idle, idleFor: BIG_AFTER + 1 }, 4000).map((e) => e.f));
    expect(BIG.filter((k) => alone.has(k)).length).toBeGreaterThanOrEqual(5);
  });

  it("only adjusts the hat when wearing it, and only waves when you are around", () => {
    const noHat = run(new FidgetScheduler(seeded(4)), idle, 3000).map((e) => e.f);
    expect(noHat).not.toContain("hatAdjust");
    expect(noHat).not.toContain("wave");
    const hat = run(new FidgetScheduler(seeded(4)), { ...idle, hat: true, cursorActive: true }, 3000).map((e) => e.f);
    expect(hat).toContain("hatAdjust");
    expect(hat).toContain("wave");
  });

  it("stays quiet while not idle", () => {
    expect(run(new FidgetScheduler(seeded(1)), { ...idle, idle: false })).toHaveLength(0);
  });

  it("only does small fidgets when tucked", () => {
    const kinds = new Set(run(new FidgetScheduler(seeded(5)), { ...idle, tucked: true }, 2000).map((e) => e.f));
    for (const k of kinds) expect(["lookAround", "earFlick", "tilt", "hatAdjust"]).toContain(k);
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

describe("DOG_CLIPS / TRICK_CLIPS", () => {
  it("every clip starts and ends at rest so it blends in and out without a pop", () => {
    for (const [name, clip] of Object.entries({ ...DOG_CLIPS, ...TRICK_CLIPS })) {
      for (const [ch, track] of Object.entries(clip.tracks)) {
        const keys = track as [number, number][];
        // a spin may end any number of whole turns round: that is the same pose
        const end = ch === "spin" ? Math.abs(Math.sin(keys[keys.length - 1][1] / 2)) : Math.abs(keys[keys.length - 1][1]);
        expect(Math.abs(keys[0][1]), `${name}.${ch} start`).toBeLessThan(1e-3);
        expect(end, `${name}.${ch} end`).toBeLessThan(1e-3);
      }
    }
  });

  it("spins go whole turns round", () => {
    const end = (k: [number, number][]) => k[k.length - 1][1];
    expect(end(TRICK_CLIPS.spin.tracks.spin as [number, number][])).toBeCloseTo(Math.PI * 2);
    expect(end(TRICK_CLIPS.chase.tracks.spin as [number, number][])).toBeCloseTo(Math.PI * 4);
  });
});

describe("hatOn", () => {
  const at = (m: number, d: number) => new Date(2026, m, d, 12);
  it("auto wears the hat Dec 1 to Jan 6", () => {
    expect(hatOn({ hat: "auto" }, at(10, 30))).toBe(false);
    expect(hatOn({ hat: "auto" }, at(11, 1))).toBe(true);
    expect(hatOn({ hat: "auto" }, at(11, 25))).toBe(true);
    expect(hatOn({ hat: "auto" }, at(0, 6))).toBe(true);
    expect(hatOn({ hat: "auto" }, at(0, 7))).toBe(false);
  });
  it("on/off override the calendar", () => {
    expect(hatOn({ hat: "on" }, at(6, 4))).toBe(true);
    expect(hatOn({ hat: "off" }, at(11, 25))).toBe(false);
  });
});
