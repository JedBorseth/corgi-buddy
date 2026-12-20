import { describe, expect, it } from "vitest";
import { BIG, BIG_AFTER, DOG_CLIPS, FidgetScheduler, HAT_MIN_WEAR, TRICK_CLIPS, type Fidget, type FidgetContext } from "../src/character/personality";
import { hatAllowed, loadSettings } from "../src/ui/settings";
import { envelope, shapeKeys } from "../src/character/motion";

/** Deterministic LCG so the scheduler tests are reproducible. */
function seeded(seed = 1) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

function run(sched: FidgetScheduler, ctx: FidgetContext, until = 600) {
  const out: { t: number; f: Fidget }[] = [];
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
      expect(events[i].t - events[i - 1].t).toBeGreaterThanOrEqual(3.9);
      expect(events[i].t - events[i - 1].t).toBeLessThanOrEqual(9.2); // left alone: every 4-9 s
    }
    expect(events[0].t).toBeGreaterThanOrEqual(7);
  });

  it("uses a variety of fidgets", () => {
    const kinds = new Set(run(new FidgetScheduler(seeded(7)), idle, 2000).map((e) => e.f));
    expect(kinds.size).toBeGreaterThanOrEqual(10);
  });

  it("saves the big tricks for when he has been left alone a while", () => {
    const busy = run(new FidgetScheduler(seeded(11)), { ...idle, idleFor: BIG_AFTER - 1 }, 2000).map((e) => e.f);
    for (const k of busy) expect(BIG).not.toContain(k);
    const gaps = run(new FidgetScheduler(seeded(11)), { ...idle, idleFor: BIG_AFTER - 1 }, 2000).map((e) => e.t);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i] - gaps[i - 1]).toBeGreaterThanOrEqual(5.9);
    const alone = new Set(run(new FidgetScheduler(seeded(11)), { ...idle, idleFor: BIG_AFTER + 1 }, 4000).map((e) => e.f));
    expect(BIG.filter((k) => alone.has(k)).length).toBeGreaterThanOrEqual(12);
  });

  it("does mostly tricks once you're not using him", () => {
    const alone = run(new FidgetScheduler(seeded(21)), { ...idle, idleFor: BIG_AFTER + 1 }, 4000).map((e) => e.f);
    const share = alone.filter((k) => BIG.includes(k)).length / alone.length;
    expect(share).toBeGreaterThan(0.6);
  });

  it("puts the hat on only when allowed and not already wearing it", () => {
    const alone = { ...idle, idleFor: BIG_AFTER + 1 };
    expect(run(new FidgetScheduler(seeded(2)), alone, 4000).map((e) => e.f)).not.toContain("hatOn");
    expect(run(new FidgetScheduler(seeded(2)), { ...alone, hatAllowed: true }, 4000).map((e) => e.f)).toContain("hatOn");
    expect(run(new FidgetScheduler(seeded(2)), { ...alone, hatAllowed: true, hat: true }, 4000).map((e) => e.f)).not.toContain("hatOn");
  });

  it("keeps the hat on for a while before taking it off", () => {
    const worn = { ...idle, hat: true, hatAllowed: true };
    expect(run(new FidgetScheduler(seeded(6)), { ...worn, hatWornFor: HAT_MIN_WEAR - 1 }, 3000).map((e) => e.f)).not.toContain("hatOff");
    expect(run(new FidgetScheduler(seeded(6)), { ...worn, hatWornFor: HAT_MIN_WEAR + 1 }, 3000).map((e) => e.f)).toContain("hatOff");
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
        // a spin/flip/cartwheel may end any number of whole turns round: that is the same pose
        const end = ["spin", "flip", "roll"].includes(ch) ? Math.abs(Math.sin(keys[keys.length - 1][1] / 2)) : Math.abs(keys[keys.length - 1][1]);
        expect(Math.abs(keys[0][1]), `${name}.${ch} start`).toBeLessThan(1e-3);
        expect(end, `${name}.${ch} end`).toBeLessThan(1e-3);
      }
    }
  });

  it("spins go whole turns round", () => {
    const end = (k: [number, number][]) => k[k.length - 1][1];
    expect(end(TRICK_CLIPS.spin.tracks.spin as [number, number][])).toBeCloseTo(Math.PI * 2);
    expect(end(TRICK_CLIPS.chase.tracks.spin as [number, number][])).toBeCloseTo(Math.PI * 4);
    expect(end(TRICK_CLIPS.backflip.tracks.flip as [number, number][])).toBeCloseTo(-Math.PI * 2);
    expect(end(TRICK_CLIPS.cartwheel.tracks.roll as [number, number][])).toBeCloseTo(Math.PI * 2);
  });

  it("the bubblegum bubble pops (drops suddenly from full)", () => {
    const k = TRICK_CLIPS.bubblegum.tracks.gum as [number, number][];
    const i = k.findIndex(([, v]) => v === 1);
    expect(k[i + 1][1]).toBe(0);
    expect(k[i + 1][0] - k[i][0]).toBeLessThan(0.05);
  });
});

describe("hatAllowed", () => {
  const at = (m: number, d: number) => new Date(2026, m, d, 12);
  it("holidays: Dec 1 to Jan 6", () => {
    expect(hatAllowed({ hat: "holidays" }, at(10, 30))).toBe(false);
    expect(hatAllowed({ hat: "holidays" }, at(11, 1))).toBe(true);
    expect(hatAllowed({ hat: "holidays" }, at(11, 25))).toBe(true);
    expect(hatAllowed({ hat: "holidays" }, at(0, 6))).toBe(true);
    expect(hatAllowed({ hat: "holidays" }, at(0, 7))).toBe(false);
  });
  it("any time / never override the calendar", () => {
    expect(hatAllowed({ hat: "anytime" }, at(6, 4))).toBe(true);
    expect(hatAllowed({ hat: "off" }, at(11, 25))).toBe(false);
  });
  it("migrates the old always-on settings", () => {
    const store: Record<string, string> = {};
    const g = globalThis as { localStorage?: unknown };
    const prev = g.localStorage;
    g.localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } };
    try {
      for (const [old, now] of [["auto", "holidays"], ["on", "anytime"], ["off", "off"], ["bogus", "holidays"]]) {
        store["corgi.settings.v1"] = JSON.stringify({ hat: old });
        expect(loadSettings().hat).toBe(now);
      }
    } finally { g.localStorage = prev; }
  });
});
