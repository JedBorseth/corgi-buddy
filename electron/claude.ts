/**
 * Corgi's brain: the Claude Code CLI already installed on this machine.
 *
 * Nothing is bundled. We find the user's `claude` binary (it is already signed in to their
 * account), run one `claude -p` process per reply with streaming JSON output, and forward
 * text deltas to the renderer. Sessions are ordinary Claude Code sessions saved in the
 * user's normal config dir, filed under a dedicated working folder (~/Corgi), so a chat
 * started here can be continued with `claude --resume <id>` in that folder (or any other
 * Claude app that lists local Claude Code sessions), and vice versa.
 */
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const IS_WIN = process.platform === "win32";

// ------------------------------------------------------------------ locating the CLI
export interface FindEnv {
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  home: string;
  exists: (p: string) => boolean;
}

/** Candidate paths in priority order (pure; tests drive it with a fake env). */
export function claudeCandidates({ platform, env, home }: Omit<FindEnv, "exists">): string[] {
  const win = platform === "win32";
  const join = win ? path.win32.join : path.posix.join;
  const out: string[] = [];
  if (env.CORGI_CLAUDE_PATH) out.push(env.CORGI_CLAUDE_PATH);
  const names = win ? ["claude.exe", "claude.cmd"] : ["claude"];
  for (const dir of (env.PATH ?? env.Path ?? "").split(win ? ";" : ":")) {
    const d = dir.trim().replace(/^"(.*)"$/, "$1");
    if (d) for (const n of names) out.push(join(d, n));
  }
  // GUI apps can start with a stale PATH (installed after sign-in), so also try the usual homes.
  if (win) {
    out.push(join(home, ".local", "bin", "claude.exe")); // native installer
    if (env.APPDATA) out.push(join(env.APPDATA, "npm", "claude.cmd")); // npm -g
    if (env.LOCALAPPDATA) out.push(join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links", "claude.exe"));
  } else {
    out.push(
      join(home, ".local", "bin", "claude"), join(home, ".claude", "local", "claude"),
      "/opt/homebrew/bin/claude", "/usr/local/bin/claude",
      join(home, ".npm-global", "bin", "claude"), join(home, ".bun", "bin", "claude"),
    );
  }
  return [...new Set(out)];
}

export function findClaudePath(e: FindEnv): string | null {
  return claudeCandidates(e).find((p) => e.exists(p)) ?? null;
}

const isFile = (p: string) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

// .cmd/.bat shims (npm installs) can only be started through cmd.exe.
const needsShell = (cmd: string) => IS_WIN && /\.(cmd|bat)$/i.test(cmd);
// For cmd.exe every argument we pass is either a fixed flag, a path, a UUID or sanitised text.
const q = (s: string) => (/[\s"&|<>^()%!]/.test(s) ? `"${s.replace(/"/g, "")}"` : s);

function spawnClaude(cmd: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv }): ChildProcess {
  const shell = needsShell(cmd);
  return spawn(shell ? q(cmd) : cmd, shell ? args.map(q) : args, {
    cwd: opts.cwd, env: opts.env, shell, windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
  });
}

/** Environment for child runs: the user's own, minus markers from a Claude Code session that launched us (dev). */
function childEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const k of ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SSE_PORT", "ELECTRON_RUN_AS_NODE"]) delete env[k];
  return env;
}

export interface ClaudeStatus { available: boolean; path?: string; version?: string; workspace: string; error?: string }

let cached: { at: number; status: ClaudeStatus } | null = null;

/** Find the CLI and read its version (cached for a minute; `refresh` forces a re-check). */
export async function claudeStatus(workspace: string, refresh = false): Promise<ClaudeStatus> {
  if (!refresh && cached && Date.now() - cached.at < 60_000) return cached.status;
  const p = findClaudePath({ platform: process.platform, env: process.env, home: os.homedir(), exists: isFile });
  let status: ClaudeStatus;
  if (!p) status = { available: false, workspace, error: "Claude Code isn't installed (no `claude` found)." };
  else {
    const version = await new Promise<string | null>((resolve) => {
      let out = "";
      let child: ChildProcess;
      try { child = spawnClaude(p, ["--version"], { env: childEnv() }); } catch { resolve(null); return; }
      const t = setTimeout(() => { killTree(child); resolve(null); }, 15_000);
      child.stdout?.on("data", (d) => (out += d));
      child.on("error", () => { clearTimeout(t); resolve(null); });
      child.on("close", (code) => { clearTimeout(t); resolve(code === 0 ? out.trim().split(/\s+/)[0] || "?" : null); });
    });
    status = version
      ? { available: true, path: p, version, workspace }
      : { available: false, path: p, workspace, error: `Found ${p}, but it didn't run.` };
  }
  cached = { at: Date.now(), status };
  return status;
}

// ------------------------------------------------------------------ one reply
export interface RunRequest {
  prompt: string;
  /** Continue this Claude Code session; omit to start a new one. */
  sessionId?: string;
  /** Display name for a new session (shown in Claude Code's /resume picker). */
  name?: string;
}

export type RunEvent =
  | { type: "session"; sessionId: string }
  | { type: "delta"; text: string }
  | { type: "tool"; name: string }
  | { type: "done"; sessionId?: string }
  | { type: "error"; code: "session-missing" | "auth" | "missing" | "failed"; message: string };

/** Only letters, digits and plain punctuation: safe inside double quotes for cmd.exe, readable in a picker. */
export function sessionName(firstPrompt: string): string {
  const clean = firstPrompt.replace(/[^\p{L}\p{N} .,?'-]+/gu, " ").replace(/\s+/g, " ").trim();
  const short = clean.length > 48 ? `${clean.slice(0, 47).trimEnd()}…`.replace(/…$/, "...") : clean;
  return short ? `Corgi: ${short}` : "Corgi";
}

export function buildArgs(req: RunRequest, systemPromptFile: string): string[] {
  const args = [
    "-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
    // A desktop buddy, not a coding agent: it may look things up, but never touch the machine.
    "--tools", "WebSearch,WebFetch", "--allowedTools", "WebSearch,WebFetch",
    "--strict-mcp-config", "--disable-slash-commands",
    "--effort", "medium",
    "--system-prompt-file", systemPromptFile,
  ];
  if (req.sessionId) args.push("--resume", req.sessionId);
  else if (req.name) args.push("--name", req.name);
  return args;
}

/** Turns stream-json lines into run events. Unknown lines are ignored. */
export class StreamParser {
  sessionId: string | undefined;
  private sawResult = false;
  private textSeen = false;
  private pendingBreak = false;
  private deltasThisMessage = false;
  constructor(private emit: (e: RunEvent) => void) {}

  get finished() { return this.sawResult; }

  private text(t: string) {
    if (!t) return;
    // keep a paragraph break between text blocks that are separated by tool calls
    if (this.pendingBreak && this.textSeen) this.emit({ type: "delta", text: "\n\n" });
    this.pendingBreak = false;
    this.textSeen = true;
    this.emit({ type: "delta", text: t });
  }

  line(raw: string) {
    const s = raw.trim();
    if (!s || s[0] !== "{") return;
    let o: Record<string, any>;
    try { o = JSON.parse(s); } catch { return; }
    if (typeof o.session_id === "string" && o.session_id !== this.sessionId) {
      this.sessionId = o.session_id;
      this.emit({ type: "session", sessionId: o.session_id });
    }
    if (o.type === "stream_event") {
      const ev = o.event ?? {};
      if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") {
        this.deltasThisMessage = true;
        this.text(String(ev.delta.text ?? ""));
      } else if (ev.type === "content_block_start") {
        const b = ev.content_block ?? {};
        if (b.type === "tool_use" || b.type === "server_tool_use") {
          this.pendingBreak = true;
          this.emit({ type: "tool", name: String(b.name ?? "") });
        }
      }
    } else if (o.type === "assistant") {
      // Complete message. Its text already streamed as deltas; use it only if partial messages didn't arrive.
      if (!this.deltasThisMessage) {
        for (const b of o.message?.content ?? []) if (b?.type === "text") this.text(String(b.text ?? ""));
      }
      this.deltasThisMessage = false;
    } else if (o.type === "result") {
      this.sawResult = true;
      if (o.is_error || o.subtype !== "success") {
        const msg = String(o.result ?? o.error ?? o.subtype ?? "Claude Code reported an error.");
        this.emit({ type: "error", code: classify(msg, o.api_error_status), message: msg });
      } else {
        this.emit({ type: "done", sessionId: this.sessionId });
      }
    }
  }
}

export function classify(message: string, status?: unknown): "session-missing" | "auth" | "failed" {
  if (/no conversation found/i.test(message)) return "session-missing";
  if (status === 401 || status === 403 || /not logged in|\/login|log ?in again|authenticat|invalid api key|oauth/i.test(message)) return "auth";
  return "failed";
}

function killTree(child: ChildProcess) {
  if (child.exitCode !== null || child.killed || !child.pid) return;
  if (IS_WIN) {
    // cmd.exe shims and the CLI's own children: take the whole tree down.
    try { spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }); } catch { child.kill(); }
  } else child.kill("SIGTERM");
}

export interface Run { cancel(): void; readonly done: Promise<void> }

export function runClaude(
  cmd: string, req: RunRequest, opts: { workspace: string; systemPromptFile: string; onEvent: (e: RunEvent) => void; argsPrefix?: string[] },
): Run {
  fs.mkdirSync(opts.workspace, { recursive: true });
  let ended = false;
  const emit = (e: RunEvent) => { if (!ended) { if (e.type === "done" || e.type === "error") ended = true; opts.onEvent(e); } };
  const parser = new StreamParser(emit);
  let cancelled = false;
  let child: ChildProcess;
  try {
    child = spawnClaude(cmd, [...(opts.argsPrefix ?? []), ...buildArgs(req, opts.systemPromptFile)], { cwd: opts.workspace, env: childEnv() });
  } catch (e) {
    emit({ type: "error", code: "failed", message: `Couldn't start Claude Code: ${(e as Error).message}` });
    return { cancel() {}, done: Promise.resolve() };
  }
  let buf = "";
  let stderr = "";
  child.stdout!.setEncoding("utf8");
  child.stdout!.on("data", (d: string) => {
    buf += d;
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) { parser.line(buf.slice(0, i)); buf = buf.slice(i + 1); }
  });
  child.stderr!.setEncoding("utf8");
  child.stderr!.on("data", (d: string) => { stderr = (stderr + d).slice(-4000); });
  child.stdin!.on("error", () => {}); // EPIPE if it exits before reading the prompt
  child.stdin!.end(req.prompt);

  const done = new Promise<void>((resolve) => {
    child.on("error", (e) => { emit({ type: "error", code: "failed", message: `Couldn't start Claude Code: ${e.message}` }); resolve(); });
    child.on("close", (code) => {
      if (buf) parser.line(buf);
      if (cancelled) emit({ type: "done", sessionId: parser.sessionId });
      else if (!parser.finished) {
        // Errors before the stream starts (bad session id, not signed in...) arrive as plain text.
        const msg = stderr.trim().split("\n").filter(Boolean).slice(-3).join(" ") || `Claude Code exited (code ${code}).`;
        emit({ type: "error", code: classify(msg), message: msg });
      }
      resolve();
    });
  });
  return { cancel() { cancelled = true; killTree(child); }, done };
}

// ------------------------------------------------------------------ continue elsewhere
/** Open a terminal in the workspace running `claude --resume <id>`. */
export function openInTerminal(cmd: string, sessionId: string, workspace: string): boolean {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) return false;
  try {
    if (IS_WIN) {
      // `start` opens a new console window (Windows Terminal, if it's the default terminal).
      spawn("cmd.exe", ["/d", "/c", "start", '""', "/D", q(workspace), "cmd.exe", "/k", q(cmd), "--resume", sessionId], {
        detached: true, stdio: "ignore", windowsVerbatimArguments: true, windowsHide: false,
      }).unref();
    } else if (process.platform === "darwin") {
      const line = `cd ${JSON.stringify(workspace)} && ${JSON.stringify(cmd)} --resume ${sessionId}`;
      spawn("osascript", ["-e", `tell application "Terminal" to do script ${JSON.stringify(line)}`, "-e", 'tell application "Terminal" to activate'], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn("x-terminal-emulator", ["-e", cmd, "--resume", sessionId], { cwd: workspace, detached: true, stdio: "ignore" }).unref();
    }
    return true;
  } catch { return false; }
}

// ------------------------------------------------------------------ persona
export function systemPrompt(now = new Date()): string {
  const date = now.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  return `You are Corgi, a friendly desktop buddy: a small 3D cardboard box with cartoon eyes who sits on the user's taskbar and chats with them in a little chat card. The name is short for "corrugated" (and yes, also the dog breed); you have a warm, lightly playful personality and the occasional cardboard or dog pun, but you never let jokes get in the way of being useful.

How to reply:
- Answer like a sharp, kind friend. Lead with the answer. Most replies are 1-4 short sentences; go longer only when the user asks for detail or the task needs it (a draft email, step-by-step instructions).
- The chat card is narrow and renders only simple formatting: paragraphs, "- " bullet lists, **bold**, *italic*, \`inline code\`, and [links](https://example.com). No headings, tables, numbered-list syntax, or code fences; for steps, use "- " bullets.
- You can search and read the web when it would genuinely help (current events, facts you're unsure of). Cite a source as a link when you do.
- You can't see the user's screen, files or apps, and can't run commands or change anything on their computer. If they ask for that, say so briefly and offer what you can do instead.

This conversation is a Claude Code session started from Corgi, so the user may continue it later in a terminal or another Claude app.

Today is ${date}.`;
}

/** Where Corgi's sessions are filed (CORGI_WORKSPACE overrides it, e.g. for tests). */
export const workspaceDir = () => process.env.CORGI_WORKSPACE || path.join(os.homedir(), "Corgi");

export function ensureWorkspace(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  const readme = path.join(dir, "README.txt");
  if (!fs.existsSync(readme)) {
    fs.writeFileSync(readme,
      "Corgi keeps its Claude Code conversations filed under this folder.\r\n\r\n" +
      "To continue one, open a terminal here and run:  claude --resume\r\n" +
      "(or use \"Continue in terminal\" in Corgi's chat).\r\n");
  }
}
