import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { buildArgs, claudeCandidates, classify, findClaudePath, runClaude, sessionName, StreamParser, type RunEvent } from "../electron/claude";
import { ClaudeCliAssistant, errorMessage, withTranscript, type ClaudeBridge } from "../src/assistant/claude";
import { AssistantError } from "../src/assistant/types";
import { formatMessage, speakable } from "../src/ui/format";

const FAKE = path.join(__dirname, "fixtures", "fake-claude.mjs");

describe("finding the CLI", () => {
  it("searches PATH, then the usual install locations (Windows)", () => {
    const c = claudeCandidates({ platform: "win32", home: "C:\\Users\\jed", env: { Path: "C:\\Windows;\"C:\\Tools\"", APPDATA: "C:\\Users\\jed\\AppData\\Roaming" } });
    expect(c.slice(0, 4)).toEqual(["C:\\Windows\\claude.exe", "C:\\Windows\\claude.cmd", "C:\\Tools\\claude.exe", "C:\\Tools\\claude.cmd"]);
    expect(c).toContain("C:\\Users\\jed\\.local\\bin\\claude.exe");
    expect(c).toContain("C:\\Users\\jed\\AppData\\Roaming\\npm\\claude.cmd");
  });
  it("prefers an explicit override and picks the first that exists", () => {
    const env = { CORGI_CLAUDE_PATH: "/opt/x/claude", PATH: "/usr/bin" };
    expect(claudeCandidates({ platform: "linux", home: "/home/j", env })[0]).toBe("/opt/x/claude");
    expect(findClaudePath({ platform: "linux", home: "/home/j", env: { PATH: "/usr/bin" }, exists: (p) => p === "/home/j/.local/bin/claude" })).toBe("/home/j/.local/bin/claude");
    expect(findClaudePath({ platform: "linux", home: "/home/j", env: {}, exists: () => false })).toBeNull();
  });
});

describe("arguments", () => {
  it("is chat-only with web tools, and resumes or names the session", () => {
    const fresh = buildArgs({ prompt: "x", name: "Corgi: hi" }, "/p.md");
    expect(fresh).toEqual(expect.arrayContaining(["-p", "--output-format", "stream-json", "--include-partial-messages", "--strict-mcp-config", "--disable-slash-commands"]));
    expect(fresh[fresh.indexOf("--tools") + 1]).toBe("WebSearch,WebFetch");
    expect(fresh[fresh.indexOf("--system-prompt-file") + 1]).toBe("/p.md");
    expect(fresh).toContain("--name");
    expect(fresh).not.toContain("--resume");
    const again = buildArgs({ prompt: "x", sessionId: "abc", name: "ignored" }, "/p.md");
    expect(again[again.indexOf("--resume") + 1]).toBe("abc");
    expect(again).not.toContain("--name");
  });
  it("makes session names that are safe to pass through cmd.exe", () => {
    expect(sessionName('Draft "an email" & 100% <now> | ^x')).toBe("Corgi: Draft an email 100 now x");
    expect(sessionName("   ")).toBe("Corgi");
    expect(sessionName("a".repeat(80)).length).toBeLessThanOrEqual(7 + 50);
  });
});

describe("stream parsing", () => {
  const parse = (lines: object[]) => { const ev: RunEvent[] = []; const p = new StreamParser((e) => ev.push(e)); for (const l of lines) p.line(JSON.stringify(l)); return ev; };
  it("emits the session, text deltas (not the duplicate full message) and done", () => {
    const ev = parse([
      { type: "system", subtype: "init", session_id: "s1" },
      { type: "stream_event", session_id: "s1", event: { type: "content_block_delta", delta: { type: "text_delta", text: "Hel" } } },
      { type: "stream_event", session_id: "s1", event: { type: "content_block_delta", delta: { type: "text_delta", text: "lo" } } },
      { type: "assistant", session_id: "s1", message: { content: [{ type: "text", text: "Hello" }] } },
      { type: "result", subtype: "success", is_error: false, session_id: "s1" },
    ]);
    expect(ev).toEqual([{ type: "session", sessionId: "s1" }, { type: "delta", text: "Hel" }, { type: "delta", text: "lo" }, { type: "done", sessionId: "s1" }]);
  });
  it("falls back to full messages without partials, and separates text around tools", () => {
    const ev = parse([
      { type: "assistant", message: { content: [{ type: "text", text: "Let me check." }] } },
      { type: "stream_event", event: { type: "content_block_start", content_block: { type: "tool_use", name: "WebSearch" } } },
      { type: "assistant", message: { content: [{ type: "text", text: "Found it." }] } },
    ]);
    expect(ev).toEqual([{ type: "delta", text: "Let me check." }, { type: "tool", name: "WebSearch" }, { type: "delta", text: "\n\n" }, { type: "delta", text: "Found it." }]);
  });
  it("classifies failures", () => {
    expect(classify("No conversation found with session ID: x")).toBe("session-missing");
    expect(classify("Not logged in · Please run /login")).toBe("auth");
    expect(classify("boom", 401)).toBe("auth");
    expect(classify("Overloaded")).toBe("failed");
    const ev = parse([{ type: "result", subtype: "error_during_execution", is_error: true, result: "Overloaded" }]);
    expect(ev).toEqual([{ type: "error", code: "failed", message: "Overloaded" }]);
  });
});

describe("running a (fake) CLI process", () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), "corgi-ws-"));
  afterEach(() => { delete process.env.FAKE_CLAUDE_MODE; });
  const run = (mode: string, req: Parameters<typeof runClaude>[1]) => {
    process.env.FAKE_CLAUDE_MODE = mode;
    const events: RunEvent[] = [];
    const r = runClaude(process.execPath, req, { workspace: ws, systemPromptFile: "/dev/null", onEvent: (e) => events.push(e), argsPrefix: [FAKE] });
    return { r, events };
  };
  it("streams a reply, passing the prompt on stdin", async () => {
    const { r, events } = run("echo", { prompt: "hello & <world>", name: "Corgi: hello" });
    await r.done;
    const text = events.filter((e) => e.type === "delta").map((e) => (e as { text: string }).text).join("");
    expect(text).toContain("Hi there");
    expect(text).toContain("prompt=hello & <world>");
    expect(text).toContain("--name Corgi: hello");
    expect(events.at(-1)).toEqual({ type: "done", sessionId: "11111111-2222-4333-8444-555555555555" });
  });
  it("reports a missing session from plain stderr text", async () => {
    const { r, events } = run("missing", { prompt: "x", sessionId: "00000000-0000-4000-8000-000000000000" });
    await r.done;
    expect(events.at(-1)).toMatchObject({ type: "error", code: "session-missing" });
  });
  it("reports sign-in problems", async () => {
    const { r, events } = run("auth", { prompt: "x" });
    await r.done;
    expect(events.at(-1)).toMatchObject({ type: "error", code: "auth" });
  });
  it("cancels a running reply", async () => {
    const { r, events } = run("slow", { prompt: "x" });
    await new Promise((res) => setTimeout(res, 300));
    r.cancel();
    await r.done;
    expect(events.at(-1)?.type).toBe("done");
    expect(events.filter((e) => e.type === "delta").length).toBeGreaterThan(2);
  });
});

describe("ClaudeCliAssistant", () => {
  /** Bridge that answers each send with scripted events. */
  function fakeBridge(script: (req: { prompt: string; sessionId?: string }, n: number) => object[]) {
    let listener: ((id: string, ev: never) => void) | null = null;
    const sent: { prompt: string; sessionId?: string }[] = [];
    const cancelled: string[] = [];
    const bridge: ClaudeBridge = {
      status: async () => ({ available: true, workspace: "/w" }),
      send: (id, req) => { sent.push(req); const evs = script(req, sent.length); setTimeout(() => evs.forEach((e) => listener?.(id, e as never)), 5); },
      cancel: (id) => cancelled.push(id),
      openInTerminal: async () => true,
    };
    const subscribe = (fn: (id: string, ev: never) => void) => { listener = fn; return () => { listener = null; }; };
    return { bridge, subscribe, sent, cancelled };
  }
  const collect = async (it: AsyncIterable<string>) => { let s = ""; for await (const c of it) s += c; return s; };
  const ok = (sid: string, text: string) => [{ type: "session", sessionId: sid }, { type: "delta", text }, { type: "done", sessionId: sid }];

  it("starts a session, then resumes it", async () => {
    const f = fakeBridge((_r, n) => ok("aaaaaaaa-0000-4000-8000-000000000001", `reply ${n}`));
    const saved: (string | null)[] = [];
    const a = new ClaudeCliAssistant(f.bridge, f.subscribe, null, (id) => saved.push(id));
    expect(await collect(a.reply([{ role: "user", content: "one" }], new AbortController().signal))).toBe("reply 1");
    expect(await collect(a.reply([{ role: "user", content: "one" }, { role: "assistant", content: "reply 1" }, { role: "user", content: "two" }], new AbortController().signal))).toBe("reply 2");
    expect(f.sent[0]).toEqual({ prompt: "one", sessionId: undefined });
    expect(f.sent[1]).toEqual({ prompt: "two", sessionId: "aaaaaaaa-0000-4000-8000-000000000001" });
    expect(saved).toEqual(["aaaaaaaa-0000-4000-8000-000000000001"]);
  });
  it("starts over with the chat as context when the saved session is gone", async () => {
    const f = fakeBridge((req) => req.sessionId ? [{ type: "error", code: "session-missing", message: "No conversation found" }] : ok("bbbbbbbb-0000-4000-8000-000000000002", "fresh"));
    const a = new ClaudeCliAssistant(f.bridge, f.subscribe, "dead0000-0000-4000-8000-000000000000");
    const h = [{ role: "user" as const, content: "my name is Jed" }, { role: "assistant" as const, content: "Hi Jed" }, { role: "user" as const, content: "what's my name?" }];
    expect(await collect(a.reply(h, new AbortController().signal))).toBe("fresh");
    expect(f.sent[1].sessionId).toBeUndefined();
    expect(f.sent[1].prompt).toContain("User: my name is Jed");
    expect(f.sent[1].prompt).toContain("what's my name?");
    expect(a.sessionId).toBe("bbbbbbbb-0000-4000-8000-000000000002");
  });
  it("turns errors into friendly messages and reports tool activity", async () => {
    const f = fakeBridge(() => [{ type: "error", code: "auth", message: "Not logged in" }]);
    const a = new ClaudeCliAssistant(f.bridge, f.subscribe);
    await expect(collect(a.reply([{ role: "user", content: "hi" }], new AbortController().signal))).rejects.toBeInstanceOf(AssistantError);
    const g = fakeBridge(() => [{ type: "tool", name: "WebSearch" }, { type: "delta", text: "ok" }, { type: "done" }]);
    const labels: (string | null)[] = [];
    await collect(new ClaudeCliAssistant(g.bridge, g.subscribe).reply([{ role: "user", content: "hi" }], new AbortController().signal, { onStatus: (l) => labels.push(l) }));
    expect(labels).toEqual(["Searching the web", null]);
    expect(errorMessage("missing", "")).toContain("Claude Code");
  });
  it("cancels the CLI run when aborted", async () => {
    const f = fakeBridge(() => [{ type: "session", sessionId: "cccccccc-0000-4000-8000-000000000003" }]);
    const a = new ClaudeCliAssistant(f.bridge, f.subscribe);
    const ctrl = new AbortController();
    const p = collect(a.reply([{ role: "user", content: "hi" }], ctrl.signal));
    setTimeout(() => ctrl.abort(), 30);
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
    expect(f.cancelled.length).toBe(1);
  });
  it("replays at most the last 20 messages", () => {
    const h = Array.from({ length: 30 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", content: `m${i}` }));
    const t = withTranscript([...h, { role: "user", content: "now" }]);
    expect(t).not.toContain("m9\n");
    expect(t).toContain("m29");
    expect(t.endsWith("now")).toBe(true);
  });
});

describe("formatting Claude's markdown", () => {
  it("renders safe links, numbered lists and headings", () => {
    expect(formatMessage("See [Electron](https://electronjs.org/releases?a=1&b=2)")).toBe('<p>See <a href="https://electronjs.org/releases?a=1&amp;b=2" target="_blank" rel="noreferrer">Electron</a></p>');
    expect(formatMessage("[x](javascript:alert(1))")).not.toContain("<a");
    expect(formatMessage("[Wiki](https://en.wikipedia.org/wiki/Electron_(software_framework))")).toBe('<p><a href="https://en.wikipedia.org/wiki/Electron_(software_framework)" target="_blank" rel="noreferrer">Wiki</a></p>');
    expect(formatMessage("1. one\n2. two")).toBe("<ul><li>one</li><li>two</li></ul>");
    expect(formatMessage("## Title")).toBe("<p><strong>Title</strong></p>");
    expect(speakable("Read [this](https://a.b) **now**")).toBe("Read this now");
  });
});
