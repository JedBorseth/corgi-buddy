export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/**
 * Anything that can answer Corgi's chat. Swap {@link MockAssistant} for a real
 * provider (Claude, a local model, ...) by implementing this interface: stream
 * text chunks as they arrive and stop when the signal aborts.
 */
export interface Assistant {
  readonly name: string;
  readonly connected: boolean;
  reply(history: ChatMessage[], signal: AbortSignal): AsyncIterable<string>;
}
