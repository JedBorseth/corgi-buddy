import "@fontsource-variable/inter";
import "./styles.css";
import { Corgi, type Dock } from "./character/Corgi";
import { mouthFor, pauseFor } from "./character/lipsync";
import { ClaudeCliAssistant, type ClaudeBridge, type ClaudeStatus } from "./assistant/claude";
import { MockAssistant } from "./assistant/mock";
import { AssistantError, type Assistant, type ChatMessage } from "./assistant/types";
import { escapeHtml, formatMessage, speakable } from "./ui/format";
import { icons } from "./ui/icons";
import { Sounds } from "./ui/sounds";
import { hatAllowed, loadSettings, renderSettings, saveSettings, type Settings } from "./ui/settings";
import { TIPS, TipQueue, type Tip } from "./ui/tips";

// ------------------------------------------------------------------ host bridge (Electron preload, or a browser stub)
interface Host {
  on(ch: string, fn: (...a: never[]) => void): () => void;
  setIgnoreMouse(i: boolean): void; focus(): void; blur(): void;
  dragStart(): void; dragEnd(): void;
  setDock(d: Dock): void; setSize(s: Settings["size"]): void; hide(): void; quit(): void;
  /** Added by newer hosts; absent in the browser stub and older builds. */
  setLaunchAtLogin?(on: boolean): void;
  setHideInFullscreen?(on: boolean): void;
  /** Claude Code CLI bridge (desktop app only). */
  claude?: ClaudeBridge;
}
declare global { interface Window { corgiHost?: Host; __corgiDemo?: (step: string) => void } }
const inElectron = !!window.corgiHost;
const host: Host = window.corgiHost ?? {
  on: () => () => {}, setIgnoreMouse() {}, focus() {}, blur() {}, dragStart() {}, dragEnd() {},
  setDock: (d) => applyDock(d), setSize() {}, hide() {}, quit() {},
};

// ------------------------------------------------------------------ elements
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const app = $("app"), stage = $("stage"), canvas = $<HTMLCanvasElement>("corgi-canvas");
const bubble = $("bubble"), bubbleText = $("bubble-text"), bubbleChips = $("bubble-chips");
const card = $("card"), thread = $("thread"), empty = $("empty"), suggest = $("suggest");
const composer = $<HTMLFormElement>("composer"), input = $<HTMLTextAreaElement>("input"), sendBtn = $<HTMLButtonElement>("send-btn");
const scrollDown = $<HTMLButtonElement>("scroll-down"), hint = $("hint"), srLive = $("sr-live");
const zzz = $("zzz"), loading = $("loading"), statusText = $("status-text"), cardTitle = $("card-title");

const setIcon = (id: string, svg: string) => { $(id).innerHTML = svg; };
setIcon("bubble-close", icons.close); setIcon("settings-btn", icons.settings); setIcon("tuck-btn", icons.tuck);
setIcon("close-btn", icons.close); setIcon("back-btn", icons.back); setIcon("mic-btn", icons.mic);
setIcon("tool-trick", icons.sparkle); setIcon("tool-chat", icons.chat); setIcon("tool-tuck", icons.tuck); setIcon("tool-hide", icons.hide);
setIcon("scroll-down", icons.down); setIcon("new-btn", icons.compose); setIcon("term-btn", icons.terminal);
empty.querySelector(".empty-badge")!.innerHTML = icons.box;

// ------------------------------------------------------------------ state
const settings = loadSettings();
const sounds = new Sounds(); sounds.enabled = settings.sounds;
let assistant: Assistant = new MockAssistant();
let claude: ClaudeCliAssistant | null = null;
let claudeInfo: ClaudeStatus | null = null;
const history: ChatMessage[] = [];

// The current conversation survives restarts (with its Claude Code session id).
const CHAT_KEY = "corgi.chat.v1";
function saveChat() {
  if (!claude) return;
  try { localStorage.setItem(CHAT_KEY, JSON.stringify({ sessionId: claude.sessionId, messages: history.slice(-60) })); } catch { /* storage full: not fatal */ }
}
function loadChat(): { sessionId: string | null; messages: ChatMessage[] } {
  try {
    const v = JSON.parse(localStorage.getItem(CHAT_KEY) ?? "null");
    const messages = Array.isArray(v?.messages) ? v.messages.filter((m: ChatMessage) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string") : [];
    return { sessionId: typeof v?.sessionId === "string" ? v.sessionId : null, messages };
  } catch { return { sessionId: null, messages: [] }; }
}
const corgi = new Corgi(canvas);
const tips = new TipQueue(TIPS, undefined, performance.now());
let shortcut = "CommandOrControl+Shift+Space";
// Host-managed options: null until the host says it supports them (init event).
let launchAtLogin: boolean | null = null;
let hideInFullscreen: boolean | null = null;
let platform = "";
let chatOpen = false;
let tucked = false;
let lastActivity = performance.now();
let cursor = { x: -9999, y: -9999 };
let bubbleTimer = 0;

statusText.textContent = "Demo mode";
const emptyCopy = empty.querySelector("p")!;
/** Header buttons that depend on the conversation: new chat, continue in a terminal. */
function setHeadActions() {
  $("new-btn").hidden = !claude || !history.length;
  $("term-btn").hidden = !claude?.sessionId || !host.claude;
}

// ------------------------------------------------------------------ theme
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
function applyTheme() {
  const dark = settings.theme === "dark" || (settings.theme === "system" && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
darkQuery.addEventListener("change", applyTheme);
applyTheme();

// ------------------------------------------------------------------ speaking (typewriter + lip sync)
/** Reveals text character by character while driving Corgi's jaw. */
class Speaker {
  private queue = "";
  private shown = "";
  private ended = false;
  private resolve: (() => void) | null = null;
  private timer = 0;
  constructor(private render: (text: string, typing: boolean) => void, private rate = 34) {}
  get text() { return this.shown; }
  push(text: string) { this.queue += text; if (!this.timer) this.tick(); }
  end() { this.ended = true; if (!this.timer) this.tick(); return new Promise<void>((r) => (this.resolve = r)); }
  /** Reveal everything at once. */
  flush() { this.finish(this.shown + this.queue); }
  /** Stop mid-sentence, keeping only what has been said so far. */
  stop() { this.finish(this.shown); }
  private finish(text: string) {
    clearTimeout(this.timer); this.timer = 0;
    this.shown = text; this.queue = ""; this.ended = true;
    this.render(this.shown, false); corgi.setMouth(0);
    this.resolve?.();
  }
  private tick = () => {
    this.timer = 0;
    if (!this.queue) {
      corgi.setMouth(0);
      if (this.ended) { this.render(this.shown, false); this.resolve?.(); }
      return;
    }
    // A real model streams much faster than talking pace: when text backs up, say a few
    // characters per beat and shorten the pauses so Corgi keeps up (short replies are unchanged).
    const backlog = this.queue.length;
    const step = Math.min(4, 1 + Math.floor(backlog / 60));
    const chunk = this.queue.slice(0, step);
    this.queue = this.queue.slice(step);
    this.shown += chunk;
    const ch = chunk[chunk.length - 1];
    if (ch !== "*" && ch !== "`") corgi.setMouth(mouthFor(ch) * (0.75 + Math.random() * 0.25));
    this.render(this.shown, true);
    this.timer = window.setTimeout(this.tick, 1000 / this.rate + pauseFor(ch) * 1000 * (backlog > 60 ? 0.3 : 1));
  };
}
const speakers = new Set<Speaker>();

/** Close any half-typed markdown so partial text renders cleanly. */
function balanced(text: string) {
  // a link still streaming in shows as its text until the URL is complete
  let t = text.replace(/\[([^\]]*)\]\([^)\s]*$/, "$1").replace(/\[([^\]]*)$/, "$1");
  // an opener with nothing after it yet is dropped (closing it would show a raw "****")
  if ((t.match(/\*\*/g)?.length ?? 0) % 2) t = t.endsWith("**") ? t.slice(0, -2) : t + "**";
  if ((t.replace(/\*\*/g, "").match(/\*/g)?.length ?? 0) % 2) t = t.endsWith("*") ? t.slice(0, -1) : t + "*";
  if ((t.match(/`/g)?.length ?? 0) % 2) t += "`";
  return t;
}
const formatInline = (t: string) => formatMessage(balanced(t)).replace(/^<p>|<\/p>$/g, "").replace(/<\/p><p>/g, "<br>");
const announce = (text: string) => { srLive.textContent = ""; requestAnimationFrame(() => (srLive.textContent = text)); };

// ------------------------------------------------------------------ dock / layout
// Santa hat: Corgi decides when to wear it; the speech bubble moves up so it doesn't cover the hat
corgi.onHatChange = (on) => app.classList.toggle("hatted", on);

function applyDock(d: Dock) {
  settings.dock = d; saveSettings(settings);
  app.classList.toggle("dock-right", d === "right");
  app.classList.toggle("dock-left", d === "left");
  corgi.setDock(d);
}
applyDock(settings.dock);

// ------------------------------------------------------------------ speech bubble
interface ChipDef { label: string; primary?: boolean; run: () => void }

function chipEls(container: HTMLElement, chips: ChipDef[]) {
  container.innerHTML = "";
  chips.forEach((c, i) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = `chip${c.primary ? " primary" : ""}`; b.textContent = c.label;
    b.style.setProperty("--i", String(i));
    b.addEventListener("click", (e) => { e.stopPropagation(); c.run(); });
    container.append(b);
  });
}

let bubbleSpeaker: Speaker | null = null;
let bubbleHideMs = 0;
async function say(text: string, chips: ChipDef[] = [], autoHideMs = 14000) {
  if (chatOpen || tucked) return;
  clearTimeout(bubbleTimer);
  bubbleSpeaker?.flush();
  chipEls(bubbleChips, []);
  bubble.dataset.open = "true";
  sounds.pop();
  corgi.setMood("talking");
  const sp = (bubbleSpeaker = new Speaker((t, typing) => {
    bubbleText.innerHTML = `${formatInline(t)}${typing ? '<span class="caret"></span>' : ""}`;
  }, 30));
  speakers.add(sp);
  sp.push(text);
  await sp.end();
  speakers.delete(sp);
  if (bubbleSpeaker !== sp) return;
  bubbleSpeaker = null;
  if (bubble.dataset.open !== "true") return; // dismissed while speaking
  if (corgi.getMood() === "talking") corgi.setMood("idle");
  chipEls(bubbleChips, chips);
  announce(speakable(text));
  bubbleHideMs = autoHideMs;
  scheduleBubbleHide();
}
function scheduleBubbleHide(ms = bubbleHideMs) {
  clearTimeout(bubbleTimer);
  if (ms && bubble.dataset.open === "true") bubbleTimer = window.setTimeout(() => { if (!bubble.matches(":hover")) hideBubble(); }, ms);
}
function hideBubble() {
  clearTimeout(bubbleTimer);
  bubbleSpeaker?.stop();
  bubble.dataset.open = "false";
  if (corgi.getMood() === "talking" && !busy) corgi.setMood("idle");
}
bubble.addEventListener("mouseenter", () => clearTimeout(bubbleTimer));
bubble.addEventListener("mouseleave", () => scheduleBubbleHide(Math.min(bubbleHideMs || 4000, 4000)));
$("bubble-close").addEventListener("click", () => { hideBubble(); tips.snooze(performance.now()); });

function showTip(tip: Tip) {
  const actions: Record<string, () => void> = {
    "open-chat": () => openChat(),
    "open-settings": () => { openChat(false); setView("settings"); },
  };
  void say(tip.text, (tip.chips ?? []).map((c) => ({ label: c.label, primary: c.primary, run: actions[c.action] ?? hideBubble })), 11000);
}

// ------------------------------------------------------------------ chat card
let SUGGESTIONS = ["What can you do?", "Tell me a joke", "What time is it?"];

function setChips() {
  if (busy) { suggest.innerHTML = ""; return; }
  const labels = !history.length ? SUGGESTIONS : claude ? [] : ["Tell me another joke", "What can you do?"];
  chipEls(suggest, labels.map((label) => ({ label, run: () => void send(label) })));
}

function openChat(focus = true) {
  if (tucked) setTucked(false);
  hideBubble();
  if (!chatOpen) { chatOpen = true; card.dataset.open = "true"; sounds.pop(); setView("chat"); corgi.play("wag"); }
  setChips();
  if (focus) { host.focus(); requestAnimationFrame(() => input.focus()); }
  tips.snooze(performance.now());
  touch();
}
function closeChat() {
  if (!chatOpen) return;
  chatOpen = false; card.dataset.open = "false";
  input.blur(); host.blur();
  if (corgi.getMood() === "listening") corgi.setMood("idle");
  corgi.setGazeOverride(null);
}
function setView(v: "chat" | "settings") {
  card.dataset.view = v;
  cardTitle.textContent = v === "settings" ? "Settings" : "Corgi";
  (statusText.parentElement as HTMLElement).style.display = v === "settings" ? "none" : "";
  if (v === "settings") {
    renderSettings($("settings"), settings, onSetting, {
      shortcut, onQuit: () => host.quit(), launchAtLogin,
      brain: claude && claudeInfo
        ? `Thinking with <strong>Claude Code ${escapeHtml(claudeInfo.version ?? "")}</strong>. Chats are saved in <code>${escapeHtml(claudeInfo.workspace)}</code>: run <code>claude --resume</code> there to pick one up.`
        : claudeInfo?.error ? `Demo mode: ${escapeHtml(claudeInfo.error)} Install Claude Code and sign in to connect me.` : "Demo mode. Not connected to an AI model yet.",
      onLaunchAtLogin: (on) => { launchAtLogin = on; host.setLaunchAtLogin?.(on); },
      launchAtLoginNote: launchAtLogin === null
        ? (inElectron ? "Not supported on this system" : "Available in the desktop app")
        : `Be there when ${platform === "darwin" ? "you log in" : "Windows starts"}`,
      hideInFullscreen,
      onHideInFullscreen: (on) => { hideInFullscreen = on; host.setHideInFullscreen?.(on); },
    });
  } else if (chatOpen) {
    requestAnimationFrame(() => input.focus());
  }
}

// --- thread scrolling: stick to the bottom unless the user scrolled up to read
let pinned = true;
const nearBottom = () => thread.scrollHeight - thread.scrollTop - thread.clientHeight < 48;
function placeScrollDown() {
  scrollDown.style.top = `${thread.offsetTop + thread.clientHeight - 44}px`;
  scrollDown.classList.toggle("show", !pinned);
}
function toBottom(force = false) {
  if (force) pinned = true;
  if (pinned) thread.scrollTop = thread.scrollHeight;
  placeScrollDown();
}
thread.addEventListener("scroll", () => { pinned = nearBottom(); placeScrollDown(); }, { passive: true });
new ResizeObserver(() => { if (pinned && history.length) thread.scrollTop = thread.scrollHeight; placeScrollDown(); }).observe(thread);
scrollDown.addEventListener("click", () => { thread.scrollTo({ top: thread.scrollHeight, behavior: "smooth" }); pinned = true; scrollDown.classList.remove("show"); });

const timeFmt = new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" });

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = document.createElement("textarea"); ta.value = text; document.body.append(ta); ta.select();
    const ok = document.execCommand("copy"); ta.remove(); return ok;
  }
}

/** Appends a message row; Corgi's messages get a hover toolbar (copy + time). Returns the bubble element. */
function addMessage(role: ChatMessage["role"], html: string, getText?: () => string) {
  empty.remove();
  card.classList.add("has-messages");
  const row = document.createElement("div");
  row.className = `row ${role === "user" ? "user" : "corgi"}`;
  const el = document.createElement("div");
  el.className = `msg ${role === "user" ? "user" : "corgi"}`;
  el.innerHTML = html;
  const now = new Date();
  el.title = timeFmt.format(now);
  row.append(el);
  if (role === "assistant") {
    const bar = document.createElement("div");
    bar.className = "msg-actions";
    bar.innerHTML = `<button type="button" class="msg-act" aria-label="Copy message">${icons.copy}<span>Copy</span></button><time datetime="${now.toISOString()}">${timeFmt.format(now)}</time>`;
    const btn = bar.querySelector("button")!;
    btn.addEventListener("click", async () => {
      if (!(await copyText(speakable(getText?.() ?? el.innerText)))) return;
      btn.classList.add("done"); btn.innerHTML = `${icons.check}<span>Copied</span>`;
      setTimeout(() => { btn.classList.remove("done"); btn.innerHTML = `${icons.copy}<span>Copy</span>`; }, 1500);
    });
    row.append(bar);
  }
  thread.append(row);
  toBottom(role === "user");
  return el;
}

// --- sending / streaming / stopping
let busy: { ctrl: AbortController; speaker: Speaker } | null = null;

function setSendState() {
  const streaming = !!busy;
  sendBtn.classList.toggle("stop", streaming);
  sendBtn.innerHTML = streaming ? icons.stop : icons.send;
  sendBtn.setAttribute("aria-label", streaming ? "Stop" : "Send");
  sendBtn.title = streaming ? "Stop (Esc)" : "Send (Enter)";
  sendBtn.disabled = !streaming && !input.value.trim();
}

function stopReply() {
  if (!busy) return;
  busy.ctrl.abort();
  busy.speaker.stop();
}

async function send(text: string) {
  const q = text.trim();
  if (!q) return;
  stopReply();
  openChat(false);
  input.value = ""; autoGrow(); suggest.innerHTML = "";
  history.push({ role: "user", content: q });
  addMessage("user", formatMessage(q));
  saveChat(); setHeadActions();
  sounds.send();
  touch();

  const ctrl = new AbortController();
  let el: HTMLElement | null = null;
  const sp = new Speaker((t, typing) => {
    if (!el) return;
    el.innerHTML = formatMessage(balanced(t));
    el.classList.toggle("streaming", typing);
    toBottom();
  });
  const job = (busy = { ctrl, speaker: sp });
  speakers.add(sp);
  setSendState();
  corgi.setMood("thinking");
  corgi.setGazeOverride("up");
  if (q.includes("?")) corgi.react("curious");
  const typing = document.createElement("div");
  typing.className = "typing"; typing.setAttribute("aria-label", "Corgi is thinking"); typing.innerHTML = '<i></i><i></i><i></i><span class="typing-label"></span>';
  const sentAt = performance.now();
  const onStatus = (label: string | null) => {
    if (!label) return;
    if (/search|reading/i.test(label)) { corgi.setMood("searching"); corgi.setGazeOverride(null); }
    typing.classList.add("labelled");
    typing.querySelector(".typing-label")!.textContent = label;
    if (el) { typing.remove(); thread.append(typing); } // working again after some text: show it below
    else if (!typing.isConnected) thread.append(typing);
    toBottom();
  };
  thread.append(typing); toBottom();

  let full = "";
  let stopped = false;
  try {
    for await (const chunk of assistant.reply(history, ctrl.signal, { onStatus })) {
      if (typing.isConnected && el) typing.remove();
      if (!el) {
        typing.remove(); el = addMessage("assistant", "", () => sp.text); sounds.receive();
        corgi.setMood("talking"); corgi.setGazeOverride(null);
        if (performance.now() - sentAt > 1500) corgi.eureka(); // "got it!" after a real think, not on every quick reply
      } else if (corgi.getMood() === "searching") corgi.setMood("talking");
      full += chunk;
      sp.push(chunk);
    }
    await sp.end();
    stopped = ctrl.signal.aborted;
  } catch (e) {
    if ((e as Error).name === "AbortError") stopped = true;
    else {
      typing.remove();
      const msg = e instanceof AssistantError ? e.message : "Hmm, something got crumpled on my end. Mind trying that again?";
      if (!(e instanceof AssistantError)) console.error(e);
      if (el) { sp.stop(); el.innerHTML = formatMessage(balanced(sp.text)); el.classList.remove("streaming"); }
      el = addMessage("assistant", formatMessage(msg));
      el.classList.add("error");
      corgi.react("sad");
      full = "";
    }
  } finally {
    speakers.delete(sp);
    typing.remove();
  }

  const said = stopped ? sp.text : full;
  if (el && said) {
    history.push({ role: "assistant", content: said });
    saveChat();
    if (stopped) { el.insertAdjacentHTML("beforeend", '<span class="stopped">Stopped</span>'); toBottom(); }
    else { corgi.play(/joke|laugh|funny/i.test(q) ? "pant" : "wag"); announce(speakable(said)); }
  } else if (stopped && !el) {
    // stopped while still "thinking": leave a quiet trace instead of an empty gap
    addMessage("assistant", '<span class="stopped solo">Stopped before I could answer</span>');
  }
  if (busy === job) {
    busy = null;
    if (["thinking", "searching", "talking", "listening"].includes(corgi.getMood())) corgi.setMood(document.activeElement === input ? "listening" : "idle");
    corgi.setGazeOverride(null);
    setChips();
    setSendState();
    setHeadActions();
  }
}

// --- conversation: start over, or carry on in Claude Code
function newChat() {
  stopReply();
  history.length = 0;
  thread.querySelectorAll(".row, .typing").forEach((n) => n.remove());
  thread.prepend(empty);
  card.classList.remove("has-messages");
  claude?.reset();
  saveChat(); setChips(); setHeadActions();
  if (chatOpen) requestAnimationFrame(() => input.focus());
}
$("new-btn").addEventListener("click", newChat);
$("term-btn").addEventListener("click", async () => {
  const id = claude?.sessionId;
  if (!id || !host.claude) return;
  const ok = await host.claude.openInTerminal(id);
  flashStatus(ok ? "Opened in a terminal" : "Couldn't open a terminal");
});
let statusTimer = 0;
function flashStatus(text: string) {
  const base = claude ? "Claude Code" : "Demo mode";
  statusText.textContent = text;
  clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => (statusText.textContent = base), 2600);
}

/** Use the Claude Code CLI if it's installed; otherwise stay in demo mode and say how to fix it. */
async function connectClaude() {
  if (!host.claude) return;
  try { claudeInfo = await host.claude.status(); } catch (e) { console.warn("[corgi] claude status", e); return; }
  if (!claudeInfo.available) {
    emptyCopy.innerHTML = "Short for <em>corrugated</em>. I'm in demo mode: install <strong>Claude Code</strong> and sign in to give me a real brain.";
    (statusText.parentElement as HTMLElement).title = claudeInfo.error ?? "";
    return;
  }
  const saved = loadChat();
  claude = new ClaudeCliAssistant(host.claude, (fn) => host.on("claude-event", fn as never), saved.sessionId, () => { saveChat(); setHeadActions(); });
  assistant = claude;
  statusText.textContent = "Claude Code";
  (statusText.parentElement as HTMLElement).title = `Claude Code ${claudeInfo.version} · chats saved in ${claudeInfo.workspace}`;
  card.dataset.brain = "claude";
  emptyCopy.innerHTML = "Short for <em>corrugated</em>. Powered by Claude: ask me anything, and I can look things up on the web.";
  SUGGESTIONS = ["What can you do?", "Tell me a joke", "What's in the news today?"];
  // pick up where we left off
  if (saved.messages.length) {
    history.push(...saved.messages);
    for (const m of saved.messages) addMessage(m.role, formatMessage(m.content), () => m.content);
  }
  setChips(); setHeadActions();
}

// --- composer: auto-growing textarea, Enter to send, Shift+Enter newline, Up to recall
function autoGrow() {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 108)}px`;
  input.classList.toggle("scrolls", input.scrollHeight > 108);
}
composer.addEventListener("submit", (e) => {
  e.preventDefault();
  if (busy && !input.value.trim()) { stopReply(); return; }
  void send(input.value);
});
sendBtn.addEventListener("click", (e) => {
  if (busy && !input.value.trim()) { e.preventDefault(); stopReply(); }
});
input.addEventListener("input", () => { autoGrow(); setSendState(); touch(); });
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); composer.requestSubmit(); return; }
  if (e.key === "ArrowUp" && !input.value) {
    const last = [...history].reverse().find((m) => m.role === "user");
    if (last) { e.preventDefault(); input.value = last.content; autoGrow(); setSendState(); input.setSelectionRange(input.value.length, input.value.length); }
  }
});
input.addEventListener("focus", () => {
  if (!busy) corgi.setMood("listening");
  const r = input.getBoundingClientRect(), c = canvas.getBoundingClientRect();
  corgi.setGazeOverride({ x: r.left + r.width * 0.3 - c.left, y: r.top + r.height / 2 - c.top });
});
input.addEventListener("blur", () => { if (corgi.getMood() === "listening") corgi.setMood("idle"); if (!busy) corgi.setGazeOverride(null); });

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (busy) { stopReply(); return; }
  if (chatOpen && card.dataset.view === "settings") { setView("chat"); return; }
  if (chatOpen) { closeChat(); return; }
  if (bubble.dataset.open === "true") hideBubble();
});

let hintTimer = 0;
const hintDefault = hint.innerHTML;
$("mic-btn").addEventListener("click", () => {
  clearTimeout(hintTimer);
  hint.classList.add("note");
  hint.textContent = "Voice input is on its way. For now, type away!";
  hintTimer = window.setTimeout(() => { hint.classList.remove("note"); hint.innerHTML = hintDefault; }, 2600);
});
$("close-btn").addEventListener("click", closeChat);
$("settings-btn").addEventListener("click", () => setView("settings"));
$("back-btn").addEventListener("click", () => setView("chat"));
$("tuck-btn").addEventListener("click", () => setTucked(true));
$("tool-chat").addEventListener("click", () => (chatOpen ? closeChat() : openChat()));
$("tool-tuck").addEventListener("click", () => setTucked(true));
$("tool-trick").addEventListener("click", () => { touch(); if (corgi.getMood() === "idle") corgi.trick(); });
$("tool-hide").addEventListener("click", () => { closeChat(); hideBubble(); host.hide(); });

function onSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  settings[key] = value;
  saveSettings(settings);
  if (key === "dock") host.setDock(value as Dock);
  if (key === "size") host.setSize(value as Settings["size"]);
  if (key === "theme") applyTheme();
  if (key === "hat") corgi.setHatAllowed(hatAllowed(settings));
  if (key === "sounds") { sounds.enabled = value as boolean; if (value) sounds.pop(); }
  if (key === "tips" && !value) tips.snooze(performance.now());
}

// ------------------------------------------------------------------ tuck / sleep
function setTucked(t: boolean) {
  tucked = t;
  stage.classList.toggle("tucked", t);
  corgi.setTucked(t);
  if (t) { closeChat(); hideBubble(); stage.classList.remove("hover"); if (corgi.getMood() === "sleeping") wake(false); }
  else { corgi.play("poke"); }
  touch();
}

const NAP_AFTER_MS = 3 * 60_000;
function sleep() {
  hideBubble();
  corgi.setMood("sleeping");
  zzz.classList.add("on");
}
function wake(yawn = true) {
  zzz.classList.remove("on");
  corgi.setMood("idle");
  if (yawn) corgi.play("yawn");
}
function touch() {
  lastActivity = performance.now();
  if (corgi.getMood() === "sleeping") wake();
}
setInterval(() => {
  const now = performance.now();
  const idleFor = now - lastActivity;
  const calm = !chatOpen && !busy && !tucked && !dragging && corgi.getMood() === "idle";
  // "using him": the big tricks wait until none of this has been true for a while (his own tip
  // bubbles don't count, or a tip would hold the tricks back every time it shows)
  corgi.setEngaged(chatOpen || !!busy || dragging || stage.classList.contains("hover"));
  // naps only after a few quiet minutes: before that he entertains himself with tricks
  if (settings.napWhenIdle && calm && idleFor > NAP_AFTER_MS) { sleep(); return; }
  if (settings.tips) {
    const tip = tips.next({ now, idleMs: idleFor, blocked: !calm || bubble.dataset.open === "true" });
    if (tip) showTip(tip);
  }
}, 1000);

// ------------------------------------------------------------------ pointer: click-through, hover, drag, click
let interactive = false;
let hoverTimer = 0;
let overCorgi = false;
const stageRect = () => canvas.getBoundingClientRect();

function updatePointer(x: number, y: number) {
  const r = stageRect();
  const inStage = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  overCorgi = inStage && corgi.hitTest(x - r.left, y - r.top);
  const target = document.elementFromPoint(x, y);
  const overUi = !!target?.closest("[data-hit]") && !target.closest('[data-open="false"]');
  const overTools = !!target?.closest("#tools");
  canvas.style.pointerEvents = overCorgi ? "auto" : "none";
  stage.classList.toggle("grabbable", overCorgi);
  if ((overCorgi || overTools) && !tucked) {
    clearTimeout(hoverTimer); stage.classList.add("hover");
  } else if (stage.classList.contains("hover")) {
    clearTimeout(hoverTimer); hoverTimer = window.setTimeout(() => stage.classList.remove("hover"), 700);
  }
  const next = overCorgi || overUi || dragging;
  if (next !== interactive) { interactive = next; host.setIgnoreMouse(!next); }
}

document.addEventListener("mousemove", (e) => updatePointer(e.clientX, e.clientY));

let downAt: { x: number; y: number } | null = null;
let dragging = false;
let moodBeforeDrag: ReturnType<Corgi["getMood"]> = "idle";
canvas.addEventListener("pointerdown", (e) => {
  if (!overCorgi || e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  downAt = { x: e.screenX, y: e.screenY };
});
canvas.addEventListener("pointermove", (e) => {
  if (!downAt || dragging || !inElectron) return;
  if (Math.hypot(e.screenX - downAt.x, e.screenY - downAt.y) > 5) {
    dragging = true;
    stage.classList.add("dragging");
    closeChat(); hideBubble();
    moodBeforeDrag = corgi.getMood() === "sleeping" ? "idle" : corgi.getMood();
    zzz.classList.remove("on");
    corgi.setMood("dragging");
    host.dragStart();
  }
});
canvas.addEventListener("pointerup", (e) => {
  if (!downAt) return;
  canvas.releasePointerCapture(e.pointerId);
  downAt = null;
  if (dragging) { host.dragEnd(); return; }
  // click
  touch();
  if (tucked) { setTucked(false); corgi.play("greet"); return; }
  corgi.play("poke");
  if (chatOpen) closeChat(); else openChat();
});

host.on("falling", () => { /* keeps flapping in the dragging mood until we land */ });
host.on("landed", (strength: number) => {
  dragging = false;
  stage.classList.remove("dragging");
  corgi.setMood(moodBeforeDrag === "dragging" ? "idle" : moodBeforeDrag);
  if (strength > 0.05) { corgi.play("land", 0.5 + strength * 0.8); sounds.thud(0.4 + strength * 0.6); }
  else corgi.play("land-soft");
  touch();
});
host.on("dock", (d: Dock) => applyDock(d));
host.on("toggle-chat", (force?: boolean) => (force || !chatOpen ? openChat() : closeChat()));
host.on("tuck", (t: boolean) => setTucked(t));
host.on("summoned", () => { corgi.play("enter"); setTimeout(() => corgi.play("greet"), 750); });
host.on("init", (cfg: {
  dock: Dock; shortcut: string; size: Settings["size"]; platform?: string;
  launchAtLogin?: boolean; launchAtLoginSupported?: boolean; hideInFullscreen?: boolean;
}) => {
  shortcut = cfg.shortcut;
  settings.size = cfg.size;
  platform = cfg.platform ?? "";
  launchAtLogin = cfg.launchAtLoginSupported && host.setLaunchAtLogin ? !!cfg.launchAtLogin : null;
  hideInFullscreen = platform === "win32" && host.setHideInFullscreen ? cfg.hideInFullscreen !== false : null;
  applyDock(cfg.dock);
});
// The tray menu can change these too; keep an open settings view in sync.
const refreshSettings = () => { if (chatOpen && card.dataset.view === "settings") setView("settings"); };
host.on("launch-at-login", (on: boolean) => { if (launchAtLogin !== null) { launchAtLogin = on; refreshSettings(); } });
host.on("hide-in-fullscreen", (on: boolean) => { if (hideInFullscreen !== null) { hideInFullscreen = on; refreshSettings(); } });

// cursor feed: eyes follow the pointer anywhere on screen
function onCursor(p: { x: number; y: number }) {
  const moved = Math.hypot(p.x - cursor.x, p.y - cursor.y);
  cursor = p;
  const r = stageRect();
  if (settings.followCursor) corgi.lookAtCanvasPoint(p.x - r.left, p.y - r.top);
  else corgi.lookAtCanvasPoint(r.width / 2, r.height * 0.1);
  const cx = settings.dock === "right" ? r.right - 135 : r.left + 135; // Corgi sits in the docked-side 270 px
  const near = Math.hypot(p.x - cx, p.y - (r.top + r.height * 0.6)) < 260;
  if (near && moved > 2) touch();
  else if (moved > 40 && corgi.getMood() !== "sleeping") lastActivity = Math.max(lastActivity, performance.now() - 50_000);
}
if (inElectron) host.on("cursor", onCursor);
else document.addEventListener("mousemove", (e) => onCursor({ x: e.clientX, y: e.clientY }));

window.addEventListener("resize", () => corgi.resize());

// ------------------------------------------------------------------ boot
async function boot() {
  setSendState();
  const connecting = connectClaude();
  try {
    await corgi.load("./models/corgi.glb");
  } catch (e) {
    loading.textContent = "Couldn't load Corgi's model";
    console.error(e);
    return;
  }
  await connecting;
  loading.classList.add("done");
  corgi.start();
  corgi.play("enter");
  setTimeout(() => { corgi.play("greet"); sounds.thud(0.35); }, 650);
  corgi.setHatAllowed(hatAllowed(settings));
  // re-check hourly so "holidays" follows the calendar
  setInterval(() => corgi.setHatAllowed(hatAllowed(settings)), 3600_000);
  setTimeout(() => void say("Hi, I'm **Corgi**! I'll hang out down here on your taskbar. Click me whenever you need a hand.", [
    { label: "Say hello", primary: true, run: () => void send("Hello!") },
    { label: "Show me around", run: () => void send("Show me around") },
  ], 20000), 1700);
}
void boot();

// ------------------------------------------------------------------ demo hooks for screenshot capture
function seedConversation() {
  if (history.length) return;
  history.push({ role: "user", content: "What can you do?" });
  addMessage("user", formatMessage("What can you do?"));
  const a = "Here's the plan once my brain is plugged in:\n- **Answer questions** about whatever's on your screen\n- **Summarize** copied text and documents\n- **Draft** emails, notes and messages";
  history.push({ role: "assistant", content: a });
  addMessage("assistant", formatMessage(a), () => a);
  setChips();
}

window.__corgiDemo = (step: string) => {
  const finishSpeech = () => speakers.forEach((s) => s.flush());
  switch (step) {
    case "idle": hideBubble(); closeChat(); break;
    case "empty": hideBubble(); openChat(false); corgi.setMood("idle"); break;
    case "bubble": finishSpeech(); break;
    case "chat": hideBubble(); openChat(false); seedConversation(); corgi.setMood("idle"); break;
    case "listening": openChat(true); input.value = "Can you help me write an email to my landlord about the heating?"; autoGrow(); setSendState(); break;
    case "thinking": void send("Tell me a joke"); break;
    case "talking": break;
    case "streaming": hideBubble(); openChat(false); seedConversation(); void send("Show me around"); break;
    case "stop": stopReply(); break;
    case "copy-hover": {
      const rows = thread.querySelectorAll(".row.corgi");
      rows[rows.length - 1]?.classList.add("force-actions");
      break;
    }
    case "scrolled-up": thread.scrollTop = 0; break;
    case "settings": openChat(false); setView("settings"); break;
    // preview the Windows-only rows on any OS
    case "settings-scroll": $("settings").scrollTop = 9999; break;
    case "settings-win": platform = "win32"; launchAtLogin ??= false; hideInFullscreen ??= true; openChat(false); setView("settings"); break;
    case "sleep": closeChat(); hideBubble(); setView("chat"); sleep(); break;
    case "tuck": wake(false); setTucked(true); break;
    case "untuck": setTucked(false); break;
    case "dock-left": applyDock("left"); void say("I can sit on **either side** of your screen."); break;
    case "dock-right": applyDock("right"); break;
    case "theme-dark": settings.theme = "dark"; applyTheme(); break;
    case "theme-light": settings.theme = "light"; applyTheme(); break;
    case "tip": hideBubble(); closeChat(); showTip(TIPS[1]); break;
    case "greet": hideBubble(); corgi.play("greet"); break;
    case "hover": closeChat(); hideBubble(); stage.classList.add("hover"); break;
    case "drag": stage.classList.remove("hover"); corgi.setMood("dragging"); break;
    case "land": corgi.setMood("idle"); corgi.play("land", 1); break;
    case "ear-flick": hideBubble(); corgi.flickEar(); break;
    default:
      if (step.startsWith("pose=")) {
        finishSpeech(); hideBubble(); corgi.setMood("idle");
        const [name, at] = step.slice(5).split("@");
        if (name === "talk") { corgi.setMood("talking"); corgi.setMouth(1); corgi.debugPose(null, 0); }
        else corgi.debugPose(name as Parameters<typeof corgi.play>[0], Number(at ?? 1));
        break;
      }
      if (step.startsWith("play=")) { hideBubble(); corgi.play(step.slice(5) as Parameters<typeof corgi.play>[0]); break; }
      if (step === "hat-on") { corgi.setHat(true); corgi.play("dressUp"); break; }
      if (step === "hat-off") { corgi.setHat(false); corgi.play("undress"); break; }
      if (step === "hat-now") { corgi.setHat(true, false); break; }
      if (step === "eureka") { corgi.eureka(); break; }
      if (step === "trick") { hideBubble(); corgi.trick(); break; }
      if (step.startsWith("mood=")) { hideBubble(); corgi.setMood(step.slice(5) as Parameters<typeof corgi.setMood>[0]); break; }
      if (step.startsWith("ask=")) { hideBubble(); void send(step.slice(4)); break; }
      if (step === "new-chat") { newChat(); break; }
      if (step.startsWith("react=")) { hideBubble(); corgi.react(step.slice(6) as Parameters<typeof corgi.react>[0]); break; }
      if (step.startsWith("look=")) {
        const [tone, exposure, env, key] = step.slice(5).split("/");
        corgi.setLook({ tone: tone as "agx", exposure: +exposure, env: +env, key: +key });
      }
  }
};
