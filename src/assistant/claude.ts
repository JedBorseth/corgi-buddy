import { AssistantError, type Assistant, type ChatMessage, type ReplyOptions } from "./types";

/** What the preload exposes as `corgiHost.claude` (electron/preload.ts). */
export interface ClaudeBridge {
  status(refresh?: boolean): Promise<ClaudeStatus>;
  send(reqId: string, req: { prompt: string; sessionId?: string }): void;
  cancel(reqId: string): void;
  openInTerminal(sessionId: string): Promise<boolean>;
}
export interface ClaudeStatus { available: boolean; path?: string; version?: string; workspace: string; error?: string }

type RunEvent =
  | { type: "session"; sessionId: string }
  | { type: "delta"; text: string }
  | { type: "tool"; name: string }
  | { type: "done"; sessionId?: string }
  | { type: "error"; code: string; message: string };

type Subscribe = (fn: (reqId: string, ev: RunEvent) => void) => () => void;

const TOOL_LABELS: Record<string, string> = { WebSearch: "Searching the web", WebFetch: "Reading a page" };

/** Friendly wording for failures; the CLI's own message is kept when it's informative. */
export function errorMessage(code: string, message: string): string {
  if (code === "missing") return "I need **Claude Code** to think. Install it (claude.com/claude-code), sign in once in a terminal, then try again.";
  if (code === "auth") return "Claude Code isn't signed in. Open a terminal, run `claude` and log in, then ask me again.";
  const m = message.length > 240 ? `${message.slice(0, 237)}...` : message;
  return `Something went wrong talking to Claude Code: ${m}`;
}

/** When a saved session can't be resumed, replay the visible chat so Claude keeps the thread. */
export function withTranscript(history: ChatMessage[]): string {
  const last = history[history.length - 1];
  const earlier = history.slice(0, -1).slice(-20);
  if (!earlier.length) return last.content;
  const lines = earlier.map((m) => `${m.role === "user" ? "User" : "Corgi"}: ${m.content}`).join("\n\n");
  return `(Our earlier conversation, for context:)\n\n${lines}\n\n(New message:)\n\n${last.content}`;
}

/**
 * Replies through the Claude Code CLI on this machine. One Claude Code session per Corgi
 * conversation: the first reply starts it, later replies resume it by id.
 */
export class ClaudeCliAssistant implements Assistant {
  readonly name = "Claude";
  readonly connected = true;
  sessionId: string | null;
  private seq = 0;

  constructor(private bridge: ClaudeBridge, private subscribe: Subscribe, sessionId: string | null = null, private onSession?: (id: string | null) => void) {
    this.sessionId = sessionId;
  }

  /** Start a fresh Claude Code session on the next message. */
  reset() { this.sessionId = null; this.onSession?.(null); }

  async *reply(history: ChatMessage[], signal: AbortSignal, opts: ReplyOptions = {}): AsyncIterable<string> {
    const last = history[history.length - 1];
    if (!last || last.role !== "user") return;
    let prompt = last.content;
    let resume = this.sessionId ?? undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      const outcome = yield* this.run(prompt, resume, signal, opts);
      if (outcome !== "session-missing") return;
      // The saved session is gone (deleted, or a different Claude account): start over with the chat as context.
      this.sessionId = null; this.onSession?.(null);
      resume = undefined;
      prompt = withTranscript(history);
    }
  }

  private async *run(prompt: string, sessionId: string | undefined, signal: AbortSignal, opts: ReplyOptions): AsyncGenerator<string, "ok" | "session-missing"> {
    const reqId = `r${Date.now().toString(36)}${(this.seq++).toString(36)}`;
    const queue: RunEvent[] = [];
    let wake: (() => void) | null = null;
    const off = this.subscribe((id, ev) => { if (id === reqId) { queue.push(ev); wake?.(); } });
    const onAbort = () => { this.bridge.cancel(reqId); wake?.(); };
    signal.addEventListener("abort", onAbort, { once: true });
    this.bridge.send(reqId, { prompt, sessionId });
    let wrote = false;
    try {
      for (;;) {
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        const ev = queue.shift();
        if (!ev) { await new Promise<void>((r) => (wake = r)); wake = null; continue; }
        switch (ev.type) {
          case "session":
            if (ev.sessionId !== this.sessionId) { this.sessionId = ev.sessionId; this.onSession?.(ev.sessionId); }
            break;
          case "tool":
            opts.onStatus?.(TOOL_LABELS[ev.name] ?? "Working on it");
            break;
          case "delta":
            if (!wrote) { wrote = true; opts.onStatus?.(null); }
            yield ev.text;
            break;
          case "done":
            return "ok";
          case "error":
            if (ev.code === "session-missing" && !wrote) return "session-missing";
            throw new AssistantError(errorMessage(ev.code, ev.message), ev.code);
        }
      }
    } finally {
      off();
      signal.removeEventListener("abort", onAbort);
    }
  }
}
