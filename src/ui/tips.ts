/** Proactive tips: shown one at a time, never repeated until all have been seen, spaced well apart. */
export interface Tip { id: string; text: string; chips?: { label: string; action: string; primary?: boolean }[] }

export interface TipContext {
  now: number;
  idleMs: number;
  /** Something else is going on (chat open, tucked, busy, asleep, bubble showing): never interrupt. */
  blocked: boolean;
}

export class TipQueue {
  private shown = new Set<string>();
  private lastAt: number;
  constructor(private tips: Tip[], private opts = { gapMs: 4 * 60_000, firstAfterMs: 45_000, minIdleMs: 20_000, maxIdleMs: 50_000 }, start = 0) {
    this.lastAt = start - opts.gapMs + opts.firstAfterMs;
  }
  /** The next tip to show now, or null. Marks it shown. */
  next(ctx: TipContext): Tip | null {
    if (ctx.blocked || !this.tips.length) return null;
    if (ctx.now - this.lastAt < this.opts.gapMs) return null;
    if (ctx.idleMs < this.opts.minIdleMs || ctx.idleMs > this.opts.maxIdleMs) return null;
    if (this.shown.size >= this.tips.length) this.shown.clear();
    const tip = this.tips.find((t) => !this.shown.has(t.id))!;
    this.shown.add(tip.id);
    this.lastAt = ctx.now;
    return tip;
  }
  /** Postpone tips (e.g. after the user dismisses one or starts chatting). */
  snooze(now: number) { this.lastAt = now; }
}

export const TIPS: Tip[] = [
  { id: "drag", text: "Psst! You can **drag me** anywhere along the taskbar. I always land on my feet. Well, my bottom flaps." },
  { id: "shortcut", text: "Need me in a hurry? **Ctrl + Shift + Space** and I'll pop right up, wherever you are.", chips: [{ label: "Try it now", action: "open-chat", primary: true }] },
  { id: "tuck", text: "In the way? Hover me and hit the **arrow** to tuck me behind the taskbar. I'll keep an eye out." },
  { id: "theme", text: "I come in **dark mode** too. Same box, moodier lighting.", chips: [{ label: "Open settings", action: "open-settings" }] },
];
