import {
  app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, powerMonitor, screen, shell, Tray,
  type Display, type Rectangle,
} from "electron";
import path from "node:path";
import fs from "node:fs";
import { createFullscreenWatcher, hwndFromBuffer, type FullscreenWatcher } from "./fullscreen";
import { claudeStatus, ensureWorkspace, openInTerminal, runClaude, sessionName, systemPrompt, workspaceDir, type Run } from "./claude";
import { dockFor, edgeX, reanchorX, restingBounds, restorePlacement, type Dock, type SavedPlacement } from "./placement";

// Base overlay size in DIPs at "medium" scale; the renderer lays out inside it.
const BASE_W = 460;
const BASE_H = 640;
const SIZES = { small: 0.82, medium: 1, large: 1.2 } as const;
type SizeKey = keyof typeof SIZES;
const SHORTCUT = "CommandOrControl+Shift+Space";
const IS_WIN = process.platform === "win32";
const CLICK_THROUGH = IS_WIN || process.platform === "darwin";
const LOGIN_ITEMS = IS_WIN || process.platform === "darwin";

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let size: SizeKey = "medium";
let dock: Dock = "right";
let hideInFullscreen = true;
let displayId: number | null = null;
let lastWorkArea: Rectangle | undefined;
let dragTimer: NodeJS.Timeout | null = null;
let fallTimer: NodeJS.Timeout | null = null;
let cursorTimer: NodeJS.Timeout | null = null;
let fsWatcher: FullscreenWatcher | null = null;
let quitting = false;
let shortcutOk = false;

// Visibility is the user's choice unless a fullscreen app pushed Corgi aside.
let userHidden = false;
let autoHidden = false;
let fullscreenNow = false;
let summonedOverFullscreen = false;

// Separate profile dirs let several dev/capture instances run side by side (single-instance lock is per profile).
if (process.env.CORGI_USER_DATA) app.setPath("userData", process.env.CORGI_USER_DATA);

// ------------------------------------------------------------------ persisted state
interface State extends SavedPlacement { size?: SizeKey; hideInFullscreen?: boolean }
const statePath = () => path.join(app.getPath("userData"), "window-state.json");
function loadState(): State {
  try {
    const s = JSON.parse(fs.readFileSync(statePath(), "utf8")) as State;
    if (s.size && s.size in SIZES) size = s.size;
    if (s.dock === "left" || s.dock === "right") dock = s.dock;
    if (typeof s.hideInFullscreen === "boolean") hideInFullscreen = s.hideInFullscreen;
    return s;
  } catch { return {}; }
}
function saveState() {
  if (!win || win.isDestroyed()) return;
  const d = currentDisplay();
  const b = win.getBounds();
  const state: State = { size, dock, hideInFullscreen, displayId: d.id, offsetX: b.x - d.workArea.x };
  try {
    fs.mkdirSync(path.dirname(statePath()), { recursive: true });
    fs.writeFileSync(statePath(), JSON.stringify(state));
  } catch (e) { console.warn("[corgi] could not save state", e); }
}

const scale = () => SIZES[size];
const winSize = () => ({ width: Math.round(BASE_W * scale()), height: Math.round(BASE_H * scale()) });

function resource(name: string) {
  const packaged = path.join(process.resourcesPath, name);
  return app.isPackaged && fs.existsSync(packaged) ? packaged : path.join(app.getAppPath(), "build", name);
}
const windowIcon = () => resource(IS_WIN ? "icon.ico" : "icon.png");

// ------------------------------------------------------------------ displays
function currentDisplay(): Display {
  const all = screen.getAllDisplays();
  const byId = displayId !== null ? all.find((d) => d.id === displayId) : undefined;
  if (byId) return byId;
  return win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
}

/** setBounds that survives mixed-DPI moves: Windows may rescale a window crossing monitors. */
function place(r: Rectangle) {
  if (!win || win.isDestroyed()) return;
  win.setBounds(r);
  const g = win.getBounds();
  if (g.width !== r.width || g.height !== r.height || g.x !== r.x || g.y !== r.y) win.setBounds(r);
}

function adoptDisplay(d: Display) {
  displayId = d.id;
  lastWorkArea = { ...d.workArea };
}

function send(channel: string, ...args: unknown[]) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
}

function setDockState(next: Dock) {
  if (next === dock) return;
  dock = next;
  send("dock", dock);
  rebuildTrayMenu();
}

/** Put Corgi back on the bottom of his display's work area (after resolution/taskbar/DPI changes). */
function reanchor() {
  if (!win || win.isDestroyed() || dragTimer || fallTimer) return;
  const all = screen.getAllDisplays();
  let d = displayId !== null ? all.find((x) => x.id === displayId) : undefined;
  const sz = winSize();
  let x: number;
  if (!d) {
    // our display went away: move to the primary display's docked edge
    d = screen.getPrimaryDisplay();
    x = edgeX(dock, d.workArea, sz);
  } else {
    x = reanchorX(win.getBounds(), lastWorkArea, d.workArea, sz);
  }
  place(restingBounds(x, d.workArea, sz));
  adoptDisplay(d);
  setDockState(dockFor(win.getBounds(), d.workArea));
  saveState();
}
let reanchorTimer: NodeJS.Timeout | null = null;
const reanchorSoon = (ms = 250) => {
  if (reanchorTimer) clearTimeout(reanchorTimer);
  reanchorTimer = setTimeout(() => { reanchorTimer = null; reanchor(); }, ms);
};

function setDock(next: Dock, reposition: boolean) {
  dock = next;
  if (win && reposition) {
    const d = currentDisplay();
    animateTo(restingBounds(edgeX(next, d.workArea, winSize()), d.workArea, winSize()), 260, undefined, () => { adoptDisplay(d); saveState(); });
  }
  send("dock", dock);
  saveState();
  rebuildTrayMenu();
}

function setSize(next: SizeKey) {
  if (!win) return;
  size = next;
  const b = win.getBounds();
  const d = currentDisplay();
  const { width } = winSize();
  const anchorX = dock === "right" ? b.x + b.width - width : b.x;
  place(restingBounds(anchorX, d.workArea, winSize()));
  win.webContents.setZoomFactor(scale());
  saveState();
}

function animateTo(target: Rectangle, ms: number, ease = (t: number) => 1 - Math.pow(1 - t, 3), done?: () => void) {
  if (!win) return;
  if (fallTimer) clearInterval(fallTimer);
  const from = win.getBounds();
  const t0 = Date.now();
  fallTimer = setInterval(() => {
    if (!win || win.isDestroyed()) { clearInterval(fallTimer!); fallTimer = null; return; }
    const t = Math.min(1, (Date.now() - t0) / ms);
    const k = ease(t);
    place({
      x: Math.round(from.x + (target.x - from.x) * k), y: Math.round(from.y + (target.y - from.y) * k),
      width: target.width, height: target.height,
    });
    if (t >= 1) { clearInterval(fallTimer!); fallTimer = null; done?.(); }
  }, 1000 / 60);
}

// ------------------------------------------------------------------ visibility
function showCorgi(opts: { focus?: boolean; announce?: boolean } = {}) {
  if (!win || win.isDestroyed()) return;
  userHidden = false;
  if (fullscreenNow) summonedOverFullscreen = true; // explicit summon wins over auto-hide
  autoHidden = false;
  const wasHidden = !win.isVisible();
  if (wasHidden) { win.showInactive(); win.setAlwaysOnTop(true, "floating"); }
  if (wasHidden && opts.announce !== false) send("summoned");
  if (opts.focus) win.focus();
  rebuildTrayMenu();
}
function hideCorgi() {
  if (!win || win.isDestroyed()) return;
  userHidden = true;
  autoHidden = false;
  win.hide();
  rebuildTrayMenu();
}

function onFullscreenChange(isFs: boolean) {
  fullscreenNow = isFs;
  if (!win || win.isDestroyed()) return;
  if (isFs) {
    if (!hideInFullscreen || summonedOverFullscreen || userHidden || !win.isVisible()) return;
    autoHidden = true;
    win.hide();
  } else {
    summonedOverFullscreen = false;
    if (autoHidden && !userHidden) {
      autoHidden = false;
      win.showInactive();
      win.setAlwaysOnTop(true, "floating");
      send("summoned");
    }
  }
  rebuildTrayMenu();
}

function setHideInFullscreen(on: boolean) {
  hideInFullscreen = on;
  // Turning it off while a fullscreen app has pushed Corgi aside brings him straight back.
  // (fullscreenNow is left alone: it mirrors the watcher, which only reports changes.)
  if (win && !win.isDestroyed()) {
    if (!on && autoHidden) {
      autoHidden = false;
      if (!userHidden) { win.showInactive(); win.setAlwaysOnTop(true, "floating"); send("summoned"); }
    } else if (on && fullscreenNow && !summonedOverFullscreen && !userHidden && win.isVisible()) {
      autoHidden = true;
      win.hide();
    }
  }
  saveState();
  send("hide-in-fullscreen", on);
  rebuildTrayMenu();
}

// ------------------------------------------------------------------ launch at login
function loginOptions() {
  // In dev the executable is electron itself, so the app path must be passed along.
  return app.isPackaged ? { path: process.execPath, args: [] as string[] } : { path: process.execPath, args: [path.resolve(app.getAppPath())] };
}
function getLaunchAtLogin(): boolean {
  if (!LOGIN_ITEMS) return false;
  try { return app.getLoginItemSettings(loginOptions()).openAtLogin; } catch { return false; }
}
function setLaunchAtLogin(on: boolean) {
  if (!LOGIN_ITEMS) return;
  try { app.setLoginItemSettings({ openAtLogin: on, ...loginOptions() }); } catch (e) { console.warn("[corgi] login item", e); }
  send("launch-at-login", getLaunchAtLogin());
  rebuildTrayMenu();
}

// ------------------------------------------------------------------ window
function createWindow() {
  const saved = loadState();
  const sz = winSize();
  const { display, bounds } = restorePlacement(saved, screen.getAllDisplays(), screen.getPrimaryDisplay(), sz, dock);
  adoptDisplay(display);
  dock = dockFor(bounds, display.workArea);

  win = new BrowserWindow({
    ...bounds,
    transparent: true,
    frame: false,
    resizable: false,
    movable: true,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    fullscreenable: false,
    maximizable: false,
    minimizable: false,
    backgroundColor: "#00000000",
    show: false,
    title: "Corgi",
    icon: windowIcon(),
    // Windows: a tool window has no taskbar button and is left out of Alt+Tab; no snap
    // frame or Win11 rounded corners clipping the transparent overlay.
    ...(IS_WIN ? { type: "toolbar", thickFrame: false, roundedCorners: false } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, "floating");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
  win.setMenu(null);
  if (CLICK_THROUGH) win.setIgnoreMouseEvents(true, { forward: true });

  // The overlay never navigates or opens windows; web links go to the default browser.
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });

  const dev = process.env.VITE_DEV_SERVER_URL;
  if (dev) void win.loadURL(dev);
  else void win.loadFile(path.join(__dirname, "..", "dist", "index.html"));

  win.webContents.on("did-finish-load", () => {
    win!.webContents.setZoomFactor(scale());
    send("init", {
      dock, size, platform: process.platform, clickThrough: CLICK_THROUGH, shortcut: SHORTCUT,
      launchAtLogin: getLaunchAtLogin(), launchAtLoginSupported: LOGIN_ITEMS, hideInFullscreen,
    });
  });
  // Reload a crashed renderer, but give up if it keeps dying (e.g. a broken GPU driver) instead of looping.
  let crashes: number[] = [];
  win.webContents.on("render-process-gone", (_e, details) => {
    console.warn("[corgi] renderer gone:", details.reason);
    if (quitting || details.reason === "clean-exit") return;
    const now = Date.now();
    crashes = [...crashes.filter((t) => now - t < 60_000), now];
    if (crashes.length <= 3) win?.reload();
    else console.error("[corgi] renderer crashed 4 times in a minute; not reloading");
  });
  win.once("ready-to-show", () => { if (!userHidden) win?.showInactive(); });
  win.on("closed", () => { win = null; });

  // Cursor feed for eye tracking + idle detection (window-relative CSS px).
  let last = { x: -1, y: -1 };
  cursorTimer = setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    const p = screen.getCursorScreenPoint();
    if (p.x === last.x && p.y === last.y) return;
    last = p;
    const wb = win.getBounds();
    const z = scale();
    send("cursor", { x: (p.x - wb.x) / z, y: (p.y - wb.y) / z });
  }, 33);

  if (IS_WIN && !process.env.CORGI_CAPTURE_DIR) {
    fsWatcher = createFullscreenWatcher({
      ownHwnd: () => (win && !win.isDestroyed() ? hwndFromBuffer(win.getNativeWindowHandle()) : null),
      onChange: onFullscreenChange,
    });
  }

  const captureDir = process.env.CORGI_CAPTURE_DIR;
  if (captureDir) {
    win.webContents.on("console-message", (e) => console.log(`[renderer:${e.level}] ${e.message}`));
    void runCapture(captureDir);
  }
}

// ------------------------------------------------------------------ IPC
ipcMain.on("set-ignore-mouse", (_e, ignore: boolean) => {
  if (!win || !CLICK_THROUGH) return;
  win.setIgnoreMouseEvents(!!ignore, { forward: true });
});
ipcMain.on("focus", () => { win?.focus(); });
ipcMain.on("blur", () => { win?.blur(); });

ipcMain.on("drag-start", () => {
  if (!win) return;
  if (fallTimer) { clearInterval(fallTimer); fallTimer = null; }
  const start = screen.getCursorScreenPoint();
  const b0 = win.getBounds();
  const sz = winSize();
  if (dragTimer) clearInterval(dragTimer);
  dragTimer = setInterval(() => {
    if (!win || win.isDestroyed()) return;
    const p = screen.getCursorScreenPoint();
    // Always pass the DIP size so crossing a monitor with another scale factor can't resize the overlay.
    place({ x: b0.x + p.x - start.x, y: b0.y + p.y - start.y, width: sz.width, height: sz.height });
    const d = screen.getDisplayMatching(win.getBounds());
    setDockState(dockFor(win.getBounds(), d.workArea));
  }, 1000 / 60);
});

ipcMain.on("drag-end", () => {
  if (!win) return;
  if (dragTimer) { clearInterval(dragTimer); dragTimer = null; }
  const b = win.getBounds();
  const d = screen.getDisplayMatching(b);
  const target = restingBounds(b.x, d.workArea, winSize());
  const drop = target.y - b.y;
  const finish = (strength: number) => {
    adoptDisplay(d);
    setDockState(dockFor(target, d.workArea));
    send("dock", dock);
    send("landed", strength);
    saveState();
  };
  if (Math.abs(drop) < 2 && Math.abs(target.x - b.x) < 2) { place(target); finish(0); return; }
  // Fall under "gravity" back onto the taskbar, then tell the renderer to squash on impact.
  const ms = Math.max(160, Math.min(700, Math.sqrt(Math.abs(drop)) * 26));
  send("falling", ms);
  animateTo(target, ms, (t) => t * t, () => finish(Math.min(1, Math.abs(drop) / 500)));
});

ipcMain.on("set-dock", (_e, d: Dock) => { if (d === "left" || d === "right") setDock(d, true); });
ipcMain.on("set-size", (_e, s: SizeKey) => { if (s in SIZES) setSize(s); });
ipcMain.on("set-launch-at-login", (_e, on: boolean) => setLaunchAtLogin(!!on));
ipcMain.on("set-hide-in-fullscreen", (_e, on: boolean) => setHideInFullscreen(!!on));
ipcMain.on("hide", () => hideCorgi());

// ------------------------------------------------------------------ Claude Code bridge
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const runs = new Map<string, Run>();
const promptFile = () => path.join(app.getPath("userData"), "claude-system-prompt.md");

ipcMain.handle("claude-status", (_e, refresh?: boolean) => claudeStatus(workspaceDir(), !!refresh));

ipcMain.on("claude-send", async (_e, reqId: unknown, req: { prompt?: unknown; sessionId?: unknown }) => {
  if (typeof reqId !== "string" || reqId.length > 64 || runs.has(reqId)) return;
  const reply = (ev: unknown) => send("claude-event", reqId, ev);
  const prompt = typeof req?.prompt === "string" ? req.prompt.slice(0, 200_000) : "";
  const sessionId = typeof req?.sessionId === "string" && UUID.test(req.sessionId) ? req.sessionId : undefined;
  if (!prompt.trim()) { reply({ type: "error", code: "failed", message: "Empty message." }); return; }
  const status = await claudeStatus(workspaceDir());
  if (!status.available || !status.path) { reply({ type: "error", code: "missing", message: status.error ?? "Claude Code isn't available." }); return; }
  try {
    ensureWorkspace(status.workspace);
    fs.writeFileSync(promptFile(), systemPrompt());
  } catch (e) { reply({ type: "error", code: "failed", message: `Couldn't prepare ${status.workspace}: ${(e as Error).message}` }); return; }
  const run = runClaude(status.path, { prompt, sessionId, name: sessionId ? undefined : sessionName(prompt) }, {
    workspace: status.workspace, systemPromptFile: promptFile(), onEvent: reply,
  });
  runs.set(reqId, run);
  void run.done.then(() => runs.delete(reqId));
});
ipcMain.on("claude-cancel", (_e, reqId: unknown) => { if (typeof reqId === "string") runs.get(reqId)?.cancel(); });
ipcMain.handle("claude-open-terminal", async (_e, sessionId: unknown) => {
  const status = await claudeStatus(workspaceDir());
  if (!status.path || typeof sessionId !== "string" || !UUID.test(sessionId)) return false;
  return openInTerminal(status.path, sessionId, status.workspace);
});
ipcMain.on("quit", () => app.quit());

// ------------------------------------------------------------------ tray + shortcut
function rebuildTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  const visible = !!win?.isVisible();
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Corgi", enabled: false },
    { type: "separator" },
    { label: visible ? "Hide Corgi" : "Show Corgi", click: () => (visible ? hideCorgi() : showCorgi()) },
    { label: "Open chat", accelerator: shortcutOk ? SHORTCUT : undefined, click: () => { showCorgi({ focus: true }); send("toggle-chat", true); } },
    { label: "Tuck away", click: () => { showCorgi({ announce: false }); send("tuck", true); } },
    { type: "separator" },
    { label: "Sit on the left", type: "radio", checked: dock === "left", click: () => setDock("left", true) },
    { label: "Sit on the right", type: "radio", checked: dock === "right", click: () => setDock("right", true) },
    { type: "separator" },
    ...(IS_WIN ? [{ label: "Step aside for fullscreen apps", type: "checkbox" as const, checked: hideInFullscreen,
      click: (item: Electron.MenuItem) => setHideInFullscreen(item.checked) }] : []),
    ...(LOGIN_ITEMS ? [{ label: IS_WIN ? "Start with Windows" : "Open at login", type: "checkbox" as const, checked: getLaunchAtLogin(),
      click: (item: Electron.MenuItem) => setLaunchAtLogin(item.checked) }] : []),
    { type: "separator" },
    { label: "Quit Corgi", click: () => app.quit() },
  ]));
}

function createTray() {
  const img = IS_WIN
    ? nativeImage.createFromPath(resource("tray.ico"))
    : nativeImage.createFromPath(resource("tray.png")).resize({ width: 22, quality: "best" });
  tray = new Tray(img.isEmpty() ? nativeImage.createFromPath(resource("icon.png")).resize({ width: 16 }) : img);
  tray.setToolTip("Corgi");
  tray.on("click", () => { showCorgi({ focus: true }); send("toggle-chat", true); });
  rebuildTrayMenu();
}

function registerShortcut() {
  if (globalShortcut.isRegistered(SHORTCUT)) return;
  shortcutOk = globalShortcut.register(SHORTCUT, () => {
    if (!win) return;
    if (!win.isVisible()) { showCorgi({ focus: true }); send("toggle-chat", true); }
    else { win.focus(); send("toggle-chat"); }
  });
  if (!shortcutOk) console.warn(`[corgi] ${SHORTCUT} is taken by another app`);
}

// ------------------------------------------------------------------ screenshot capture (dev/testing)
async function runCapture(dir: string) {
  const steps = (process.env.CORGI_CAPTURE_STEPS ?? "idle").split(",");
  fs.mkdirSync(dir, { recursive: true });
  await new Promise<void>((r) => win!.webContents.once("did-finish-load", () => r()));
  await new Promise((r) => setTimeout(r, 2500));
  for (const step of steps) {
    const [name, wait] = step.split(":");
    await win!.webContents.executeJavaScript(`window.__corgiDemo && window.__corgiDemo(${JSON.stringify(name)})`);
    await new Promise((r) => setTimeout(r, Number(wait ?? 1500)));
    const img = await win!.webContents.capturePage();
    fs.writeFileSync(path.join(dir, `${name.replace(/[^\w.=-]/g, "_")}.png`), img.toPNG());
    console.log("CAPTURED", name);
  }
  app.quit();
}

// ------------------------------------------------------------------ app lifecycle
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // A second launch (Start menu, login item race, double-click) just summons the running Corgi.
  app.on("second-instance", () => { showCorgi({ focus: true }); send("toggle-chat", true); });
  app.whenReady().then(() => {
    if (IS_WIN) app.setAppUserModelId("com.corgi.buddy");
    createWindow();
    createTray();
    registerShortcut();

    // Monitors plugged/unplugged, resolution, DPI or taskbar changes: sit back on the work area.
    screen.on("display-removed", () => reanchorSoon(100));
    screen.on("display-added", () => reanchorSoon(400));
    screen.on("display-metrics-changed", (_e, d, changed) => {
      if (d.id === displayId && changed.some((c) => c === "workArea" || c === "bounds" || c === "scaleFactor")) reanchorSoon();
    });
    // After sleep / lock the display layout may have changed and shortcuts can be dropped.
    const wake = () => setTimeout(() => {
      reanchor();
      registerShortcut();
      if (win && !userHidden && !autoHidden && !win.isVisible()) win.showInactive();
      win?.setAlwaysOnTop(true, "floating");
    }, 1500);
    powerMonitor.on("resume", wake);
    powerMonitor.on("unlock-screen", wake);
  });

  app.on("before-quit", () => {
    quitting = true;
    saveState();
    fsWatcher?.stop();
    for (const r of runs.values()) r.cancel();
    for (const t of [dragTimer, fallTimer]) if (t) clearInterval(t);
    if (cursorTimer) clearInterval(cursorTimer);
    if (reanchorTimer) clearTimeout(reanchorTimer);
  });
  app.on("will-quit", () => { globalShortcut.unregisterAll(); tray?.destroy(); tray = null; });
  app.on("window-all-closed", () => app.quit());
}
