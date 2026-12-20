import { describe, expect, it } from "vitest";
import { Clip, ease, sampleTrack, spring } from "../src/character/motion";

describe("motion", () => {
  it("springs settle on their target even with large frame steps", () => {
    const s = spring(0, 120, 1);
    s.target = 1;
    for (let i = 0; i < 60; i++) s.update(1 / 10);
    expect(s.value).toBeCloseTo(1, 3);
  });
  it("samples keyframe tracks with clamping at both ends", () => {
    const keys: [number, number, (t: number) => number][] = [[0, 0, ease.linear], [1, 10, ease.linear]];
    expect(sampleTrack(keys, -1)).toBe(0);
    expect(sampleTrack(keys, 0.5)).toBeCloseTo(5);
    expect(sampleTrack(keys, 2)).toBe(10);
  });
  it("derives clip duration from its longest track", () => {
    expect(new Clip({ hop: [[0, 0], [0.4, 1]], squash: [[0, 0], [1.2, 0]] }).duration).toBe(1.2);
  });
});
