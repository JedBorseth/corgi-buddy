import "@fontsource-variable/inter";
import "./styles.css";
import { Corgi, type Dock } from "./character/Corgi";
import { mouthFor, pauseFor } from "./character/lipsync";
import { MockAssistant } from "./assistant/mock";
import type { Assistant, ChatMessage } from "./assistant/types";
import { formatMessage } from "./ui/format";
import { icons } from "./ui/icons";
import { Sounds } from "./ui/sounds";
import { loadSettings, renderSettings, saveSettings, type Settings } from "./ui/settings";

// ------------------------------------------------------------------ host bridge (Electron preload, or a browser stub)
interface Host {
  on(ch: string, fn: (...a: never[]) => void): () => void;
  setIgnoreMouse(i: boolean): void; focus(): void; blur(): void;
  dragStart(): void; dragEnd(): void;
  setDock(d: Dock): void; setSize(s: Settings["size"]): void; hide(): void; quit(): void;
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
const composer = $<HTMLFormElement>("composer"), input = $<HTMLInputElement>("input"), sendBtn = $<HTMLButtonElement>("send-btn");
const zzz = $("zzz"), loading = $("loading"), statusText = $("status-text"), cardTitle = $("card-title");

const setIcon = (id: string, svg: string) => { $(id).innerHTML = svg; };
setIcon("bubble-close", icons.close); setIcon("settings-btn", icons.settings); setIcon("tuck-btn", icons.tuck);
setIcon("close-btn", icons.close); setIcon("back-btn", icons.back); setIcon("send-btn", icons.send); setIcon("mic-btn", icons.mic);
setIcon("tool-chat", icons.chat); setIcon("tool-tuck", icons.tuck); setIcon("tool-hide", icons.hide);
empty.querySelector(".empty-badge")!.innerHTML = icons.box;

// ------------------------------------------------------------------ state
const settings = loadSettings();
const sounds = new Sounds(); sounds.enabled = settings.sounds;
const assistant: Assistant = new MockAssistant();
const history: ChatMessage[] = [];
const corgi = new Corgi(canvas);
let shortcut = "CommandOrControl+Shift+Space";
let chatOpen = false;
let tucked = false;
let busy: AbortController | null = null;
let lastActivity = performance.now();
let cursor = { x: -9999, y: -9999 };
let bubbleTimer = 0;

statusText.textContent = assistant.connected ? "Online" : "Demo mode";

// ------------------------------------------------------------------ speaking (typewriter + lip sync)
/** Reveals text character by character while driving Corgi's jaw. */
class Speaker {
  private queue = "";
  private shown = "";
  private ended = false;
  private resolve: (() => void) | null = null;
  private timer = 0;
  constructor(private render: (text: string, typing: boolean) => void, private rate = 34) {}
  push(text: string) { this.queue += text; if (!this.timer) this.tick(); }
  end() { this.ended = true; if (!this.timer) this.tick(); return new Promise<void>((r) => (this.resolve = r)); }
  flush() {
    clearTimeout(this.timer); this.timer = 0;
    this.shown += this.queue; this.queue = "";
    this.render(this.shown, false); corgi.setMouth(0);
    if (this.ended) this.resolve?.();
  }
  private tick = () => {
    this.timer = 0;
    if (!this.queue) {
      corgi.setMouth(0);
      if (this.ended) { this.render(this.shown, false); this.resolve?.(); }
      return;
    }
    const ch = this.queue[0];
    this.queue = this.queue.slice(1);
    this.shown += ch;
    if (ch !== "*" && ch !== "`") corgi.setMouth(mouthFor(ch) * (0.75 + Math.random() * 0.25));
    this.render(this.shown, true);
    this.timer = window.setTimeout(this.tick, 1000 / this.rate + pauseFor(ch) * 1000);
  };
}

/** Close any half-typed markdown so partial text renders cleanly. */
function balanced(text: string) {
  let t = text;
  if ((t.match(/\*\*/g)?.length ?? 0) % 2) t += "**";
  if ((t.replace(/\*\*/g, "").match(/\*/g)?.length ?? 0) % 2) t += "*";
  if ((t.match(/`/g)?.length ?? 0) % 2) t += "`";
  return t;
}

// ------------------------------------------------------------------ dock / layout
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
  for (const c of chips) {
    const b = document.createElement("button");
    b.type = "button"; b.className = `chip${c.primary ? " primary" : ""}`; b.textContent = c.label;
    b.addEventListener("click", (e) => { e.stopPropagation(); c.run(); });
    container.append(b);
  }
}

async function say(text: string, chips: ChipDef[] = [], autoHideMs = 14000) {
  if (chatOpen || tucked) return;
  clearTimeout(bubbleTimer);
  chipEls(bubbleChips, []);
  bubble.dataset.open = "true";
  sounds.pop();
  corgi.setMood("talking");
  const sp = new Speaker((t, typing) => { bubbleText.innerHTML = `${formatInline(t)}${typing ? '<span class="caret"></span>' : ""}`; }, 30);
  speakers.add(sp);
  sp.push(text);
  await sp.end();
  speakers.delete(sp);
  if (corgi.getMood() === "talking") corgi.setMood("idle");
  chipEls(bubbleChips, chips);
  if (autoHideMs) bubbleTimer = window.setTimeout(() => { if (!bubble.matches(":hover")) hideBubble(); }, autoHideMs);
}
const speakers = new Set<Speaker>();
const formatInline = (t: string) => formatMessage(balanced(t)).replace(/^<p>|<\/p>$/g, "").replace(/<\/p><p>/g, "<br>");

function hideBubble() { clearTimeout(bubbleTimer); bubble.dataset.open = "false"; }
$("bubble-close").addEventListener("click", hideBubble);

// ------------------------------------------------------------------ chat card
const SUGGESTIONS = ["What can you do?", "Tell me a joke", "What time is it?"];

function setChips() {
  chipEls(suggest, (history.length ? ["Tell me another joke", "What can you do?"] : SUGGESTIONS).map((label) => ({ label, run: () => send(label) })));
}

function openChat(focus = true) {
  if (tucked) setTucked(false);
  hideBubble();
  if (!chatOpen) { chatOpen = true; card.dataset.open = "true"; sounds.pop(); setView("chat"); }
  setChips();
  if (focus) { host.focus(); requestAnimationFrame(() => input.focus()); }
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
  if (v === "settings") renderSettings($("settings"), settings, onSetting, { shortcut, onQuit: () => host.quit() });
}

function addMessage(role: ChatMessage["role"], html: string) {
  empty.remove();
  const el = document.createElement("div");
  el.className = `msg ${role === "user" ? "user" : "corgi"}`;
  el.innerHTML = html;
  thread.append(el);
  thread.scrollTop = thread.scrollHeight;
  return el;
}

async function send(text: string) {
  const q = text.trim();
  if (!q) return;
  if (busy) { busy.abort(); speakers.forEach((s) => s.flush()); }
  openChat(false);
  input.value = ""; sendBtn.disabled = true; suggest.innerHTML = "";
  history.push({ role: "user", content: q });
  addMessage("user", formatMessage(q));
  sounds.send();
  touch();

  const ctrl = new AbortController(); busy = ctrl;
  corgi.setMood("thinking");
  corgi.setGazeOverride("up");
  const typing = document.createElement("div");
  typing.className = "typing"; typing.innerHTML = "<i></i><i></i><i></i>";
  thread.append(typing); thread.scrollTop = thread.scrollHeight;

  let full = "";
  let el: HTMLElement | null = null;
  const sp = new Speaker((t) => { if (el) { el.innerHTML = formatMessage(balanced(t)); thread.scrollTop = thread.scrollHeight; } });
  speakers.add(sp);
  try {
    for await (const chunk of assistant.reply(history, ctrl.signal)) {
      if (!el) {
        typing.remove(); el = addMessage("assistant", ""); sounds.receive();
        corgi.setMood("talking"); corgi.setGazeOverride(null);
      }
      full += chunk;
      sp.push(chunk);
    }
    await sp.end();
    history.push({ role: "assistant", content: full });
    corgi.play(/joke|laugh|funny/i.test(q) ? "cheer" : "nod");
  } catch (e) {
    if ((e as Error).name !== "AbortError") {
      typing.remove();
      addMessage("assistant", formatMessage("Hmm, something got crumpled on my end. Mind trying that again?"));
    }
  } finally {
    speakers.delete(sp);
    typing.remove();
    if (busy === ctrl) {
      busy = null;
      if (["thinking", "talking", "listening"].includes(corgi.getMood())) corgi.setMood(document.activeElement === input ? "listening" : "idle");
      corgi.setGazeOverride(null);
      setChips();
    }
  }
}

composer.addEventListener("submit", (e) => { e.preventDefault(); void send(input.value); });
input.addEventListener("input", () => { sendBtn.disabled = !input.value.trim(); touch(); });
input.addEventListener("focus", () => {
  if (!busy) corgi.setMood("listening");
  const r = input.getBoundingClientRect(), c = canvas.getBoundingClientRect();
  corgi.setGazeOverride({ x: r.left + r.width * 0.3 - c.left, y: r.top + r.height / 2 - c.top });
});
input.addEventListener("blur", () => { if (corgi.getMood() === "listening") corgi.setMood("idle"); if (!busy) corgi.setGazeOverride(null); });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { if (card.dataset.view === "settings") setView("chat"); else closeChat(); }
});
$("close-btn").addEventListener("click", closeChat);
$("settings-btn").addEventListener("click", () => setView("settings"));
$("back-btn").addEventListener("click", () => setView("chat"));
$("tuck-btn").addEventListener("click", () => setTucked(true));
$("mic-btn").addEventListener("click", () => { void addMessage("assistant", formatMessage("Voice input is coming soon. For now, type away!")); });
$("tool-chat").addEventListener("click", () => (chatOpen ? closeChat() : openChat()));
$("tool-tuck").addEventListener("click", () => setTucked(true));
$("tool-hide").addEventListener("click", () => { closeChat(); hideBubble(); host.hide(); });

function onSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  settings[key] = value;
  saveSettings(settings);
  if (key === "dock") host.setDock(value as Dock);
  if (key === "size") host.setSize(value as Settings["size"]);
  if (key === "sounds") { sounds.enabled = value as boolean; if (value) sounds.pop(); }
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

function sleep() {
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
  const idleFor = performance.now() - lastActivity;
  if (settings.napWhenIdle && !chatOpen && !busy && !tucked && corgi.getMood() === "idle" && idleFor > 60_000) sleep();
  if (settings.tips && !chatOpen && !tucked && !busy && corgi.getMood() === "idle" && idleFor > 25_000 && idleFor < 26_000 && Math.random() < 0.5) {
    const tips = [
      "Psst! You can **drag me** anywhere along the taskbar.",
      "Need me? Press **Ctrl + Shift + Space** and I'll pop right up.",
      "I can tuck myself away if I'm in the way. Just hover me and hit the arrow.",
    ];
    void say(tips[Math.floor(Math.random() * tips.length)], [], 9000);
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
host.on("init", (cfg: { dock: Dock; shortcut: string; size: Settings["size"] }) => {
  shortcut = cfg.shortcut;
  settings.size = cfg.size;
  applyDock(cfg.dock);
});

// cursor feed: eyes follow the pointer anywhere on screen
function onCursor(p: { x: number; y: number }) {
  const moved = Math.hypot(p.x - cursor.x, p.y - cursor.y);
  cursor = p;
  const r = stageRect();
  if (settings.followCursor) corgi.lookAtCanvasPoint(p.x - r.left, p.y - r.top);
  else corgi.lookAtCanvasPoint(r.width / 2, r.height * 0.1);
  const near = Math.hypot(p.x - (r.left + r.width / 2), p.y - (r.top + r.height / 2)) < 260;
  if (near && moved > 2) touch();
  else if (moved > 40 && corgi.getMood() !== "sleeping") lastActivity = Math.max(lastActivity, performance.now() - 50_000);
}
if (inElectron) host.on("cursor", onCursor);
else document.addEventListener("mousemove", (e) => onCursor({ x: e.clientX, y: e.clientY }));

window.addEventListener("resize", () => corgi.resize());

// ------------------------------------------------------------------ boot
async function boot() {
  try {
    await corgi.load("./models/corgi.glb");
  } catch (e) {
    loading.textContent = "Couldn't load Corgi's model";
    console.error(e);
    return;
  }
  loading.classList.add("done");
  corgi.start();
  corgi.play("enter");
  setTimeout(() => { corgi.play("greet"); sounds.thud(0.35); }, 650);
  setTimeout(() => void say("Hi, I'm **Corgi**! I'll hang out down here on your taskbar. Click me whenever you need a hand.", [
    { label: "Say hello", primary: true, run: () => void send("Hello!") },
    { label: "Show me around", run: () => void send("Show me around") },
  ], 20000), 1700);
}
void boot();

// ------------------------------------------------------------------ demo hooks for screenshot capture
window.__corgiDemo = (step: string) => {
  const finishSpeech = () => speakers.forEach((s) => s.flush());
  switch (step) {
    case "idle": hideBubble(); closeChat(); break;
    case "bubble": finishSpeech(); break;
    case "chat": {
      hideBubble(); openChat(false);
      if (!history.length) {
        history.push({ role: "user", content: "What can you do?" });
        addMessage("user", formatMessage("What can you do?"));
        const a = "Here's the plan once my brain is plugged in:\n- **Answer questions** about whatever's on your screen\n- **Summarize** copied text and documents\n- **Draft** emails, notes and messages";
        history.push({ role: "assistant", content: a });
        addMessage("assistant", formatMessage(a));
        setChips();
      }
      corgi.setMood("idle");
      break;
    }
    case "listening": openChat(true); input.value = "Can you help me write an email?"; sendBtn.disabled = false; break;
    case "thinking": void send("Tell me a joke"); break;
    case "talking": break;
    case "settings": openChat(false); setView("settings"); break;
    case "sleep": closeChat(); hideBubble(); setView("chat"); sleep(); break;
    case "tuck": wake(false); setTucked(true); break;
    case "untuck": setTucked(false); break;
    case "dock-left": applyDock("left"); void say("I can sit on **either side** of your screen."); break;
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
      if (step.startsWith("react=")) { hideBubble(); corgi.react(step.slice(6) as Parameters<typeof corgi.react>[0]); break; }
      if (step.startsWith("look=")) {
        const [tone, exposure, env, key] = step.slice(5).split("/");
        corgi.setLook({ tone: tone as "agx", exposure: +exposure, env: +env, key: +key });
      }
  }
};
