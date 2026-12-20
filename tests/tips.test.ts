import { describe, expect, it } from "vitest";
import { TipQueue, type Tip } from "../src/ui/tips";

const tips: Tip[] = [{ id: "a", text: "A" }, { id: "b", text: "B" }];
const opts = { gapMs: 1000, firstAfterMs: 100, minIdleMs: 10, maxIdleMs: 500 };

describe("TipQueue", () => {
  it("waits for the first delay, idleness and no blockers", () => {
    const q = new TipQueue(tips, opts, 0);
    expect(q.next({ now: 50, idleMs: 20, blocked: false })).toBeNull();
    expect(q.next({ now: 200, idleMs: 20, blocked: true })).toBeNull();
    expect(q.next({ now: 200, idleMs: 5, blocked: false })).toBeNull();
    expect(q.next({ now: 200, idleMs: 20, blocked: false })?.id).toBe("a");
  });
  it("spaces tips apart and cycles without repeats", () => {
    const q = new TipQueue(tips, opts, 0);
    expect(q.next({ now: 200, idleMs: 20, blocked: false })?.id).toBe("a");
    expect(q.next({ now: 900, idleMs: 20, blocked: false })).toBeNull();
    expect(q.next({ now: 1300, idleMs: 20, blocked: false })?.id).toBe("b");
    expect(q.next({ now: 2400, idleMs: 20, blocked: false })?.id).toBe("a");
  });
  it("snooze pushes the next tip back", () => {
    const q = new TipQueue(tips, opts, 0);
    q.snooze(150);
    expect(q.next({ now: 200, idleMs: 20, blocked: false })).toBeNull();
    expect(q.next({ now: 1200, idleMs: 20, blocked: false })?.id).toBe("a");
  });
});
