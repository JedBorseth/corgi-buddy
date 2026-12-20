import { describe, expect, it } from "vitest";
import { mouthFor, pauseFor } from "../src/character/lipsync";

describe("lip sync", () => {
  it("opens wide on vowels and shuts on bilabials and spaces", () => {
    expect(mouthFor("A")).toBe(1);
    expect(mouthFor("o")).toBeGreaterThan(0.8);
    for (const c of ["m", "B", "p", " ", "!"]) expect(mouthFor(c)).toBe(0);
  });
  it("pauses longer on sentence ends than on commas", () => {
    expect(pauseFor(".")).toBeGreaterThan(pauseFor(","));
    expect(pauseFor("a")).toBe(0);
  });
});
