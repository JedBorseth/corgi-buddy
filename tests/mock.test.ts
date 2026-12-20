import { describe, expect, it } from "vitest";
import { cannedAnswer, MockAssistant } from "../src/assistant/mock";

describe("MockAssistant", () => {
  it("matches canned intents", () => {
    expect(cannedAnswer("hello there")).toMatch(/Hey there/);
    expect(cannedAnswer("who are you?")).toMatch(/Corgi/);
    expect(cannedAnswer("something unusual")).toMatch(/demo mode/);
  });
  it("streams the whole answer in chunks", async () => {
    const a = new MockAssistant();
    let out = "";
    for await (const c of a.reply([{ role: "user", content: "what can you do" }], new AbortController().signal)) out += c;
    expect(out).toBe(cannedAnswer("what can you do"));
  });
  it("stops when aborted", async () => {
    const ctrl = new AbortController();
    const it = new MockAssistant().reply([{ role: "user", content: "hi" }], ctrl.signal)[Symbol.asyncIterator]();
    const p = it.next();
    ctrl.abort();
    await expect(p).rejects.toThrow(/aborted/);
  });
});
