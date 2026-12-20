export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ReplyOptions {
  /** Short activity label while the assistant works ("Searching the web"), or null when it's writing. */
  onStatus?: (label: string | null) => void;
}

/** An error with a message that's fine to show the user as-is. */
export class AssistantError extends Error {
  constructor(message: string, readonly code = "failed") { super(message); this.name = "AssistantError"; }
}

/**
 * Anything that can answer Corgi's chat ({@link MockAssistant}, {@link ClaudeCliAssistant}, ...):
 * stream text chunks as they arrive and stop when the signal aborts.
 */
export interface Assistant {
  readonly name: string;
  readonly connected: boolean;
  reply(history: ChatMessage[], signal: AbortSignal, opts?: ReplyOptions): AsyncIterable<string>;
}
