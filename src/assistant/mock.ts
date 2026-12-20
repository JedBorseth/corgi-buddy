import type { Assistant, ChatMessage } from "./types";

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(id); reject(new DOMException("aborted", "AbortError")); }, { once: true });
  });

const JOKES = [
  "Why did the cardboard box go to therapy? It had too many **unresolved issues** stuffed inside.",
  "I tried to start a band called *The Flaps*. We kept folding under pressure.",
  "My favourite exercise? **Box jumps.** Obviously. Mostly over myself.",
];

interface Rule { test: RegExp; answer: (q: string) => string }

const RULES: Rule[] = [
  { test: /^(hi|hey|hello|yo|sup|howdy)\b/i, answer: () => "Hey there! Good to see you. What are we working on today?" },
  { test: /what can you do|help|features|show me around|tour/i, answer: () =>
    "Here's the plan once my brain is plugged in:\n- **Answer questions** about whatever's on your screen\n- **Summarize** copied text and documents\n- **Draft** emails, notes and messages\n- **Remind** you about things and keep timers\n\nFor now I'm running on demo answers, but everything you see here is the real interface." },
  { test: /joke|funny|laugh/i, answer: () => JOKES[Math.floor(Math.random() * JOKES.length)] },
  { test: /\b(time|date|day)\b/i, answer: () => {
    const now = new Date();
    return `It's **${now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}** on ${now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}.`;
  } },
  { test: /who are you|your name|what are you/i, answer: () =>
    "I'm **Corgi**. Short for *corrugated*, and yes, also a very good boy. I live on your taskbar: single-wall construction, double-strength personality." },
  { test: /timer|remind/i, answer: () => "Timers and reminders are on my to-do list. Once I'm connected I'll keep track of them for you, promise." },
  { test: /thank/i, answer: () => "Anytime! That's what boxes are for: holding things. Including your to-do list." },
];

export function cannedAnswer(question: string): string {
  const q = question.trim();
  for (const r of RULES) if (r.test.test(q)) return r.answer(q);
  const short = q.length > 70 ? `${q.slice(0, 67)}…` : q;
  return `Great question! I'm still in **demo mode**, so I can't really think about “${short}” yet. Once I'm hooked up to an AI model, this is exactly where the answer will stream in.`;
}

/** Offline stand-in that streams canned answers with human-ish timing. */
export class MockAssistant implements Assistant {
  readonly name = "Demo";
  readonly connected = false;

  async *reply(history: ChatMessage[], signal: AbortSignal): AsyncIterable<string> {
    const last = [...history].reverse().find((m) => m.role === "user");
    const text = cannedAnswer(last?.content ?? "");
    await sleep(650 + Math.random() * 650, signal); // "thinking"
    const tokens = text.match(/\S+\s*|\s+/g) ?? [text];
    for (const tok of tokens) {
      await sleep(18 + Math.random() * 40, signal);
      yield tok;
    }
  }
}
