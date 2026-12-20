import {
  app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, screen, Tray, type Rectangle,
} from "electron";
import path from "node:path";
import fs from "node:fs";

// Base overlay size in DIPs at "medium" scale; the renderer lays out inside it.
const BASE_W = 460;
const BASE_H = 640;
const SIZES = { small: 0.82, medium: 1, large: 1.2 } as const;
type SizeKey = keyof typeof SIZES;
type Dock = "left" | "right";
const SHORTCUT = "CommandOrControl+Shift+Space";
const CLICK_THROUGH = process.platform === "win32" || process.platform === "darwin";

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let size: SizeKey = "medium";
let dock: Dock = "right";
let dragTimer: NodeJS.Timeout | null = null;
let fallTimer: NodeJS.Timeout | null = null;

const statePath = () => path.join(app.getPath("userData"), "window-state.json");
function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(statePath(), "utf8"));
    if (s.size in SIZES) size = s.size;
    if (s.dock === "left" || s.dock === "right") dock = s.dock;
    return s as { x?: number; displayId?: number };
  } catch { return {}; }
}
function saveState() {
  if (!win) return;
  const b = win.getBounds();
  const d = screen.getDisplayMatching(b);
  fs.mkdirSync(path.dirname(statePath()), { recursive: true });
  fs.writeFileSync(statePath(), JSON.stringify({ size, dock, x: b.x, displayId: d.id }));
}

const scale = () => SIZES[size];
const winSize = () => ({ width: Math.round(BASE_W * scale()), height: Math.round(BASE_H * scale()) });

function iconPath() {
  const packaged = path.join(process.resourcesPath, "icon.png");
  return fs.existsSync(packaged) ? packaged : path.join(app.getAppPath(), "build", "icon.png");
}

/** Keep the window on screen with Corgi sitting on the bottom of the work area (the taskbar). */
function restingBounds(x: number, display = screen.getDisplayNearestPoint({ x, y: 0 })): Rectangle {
  const wa = display.workArea;
  const { width, height } = winSize();
  const cx = Math.min(Math.max(x, wa.x), wa.x + wa.width - width);
  return { x: Math.round(cx), y: wa.y + wa.height - height, width, height };
}

function dockFor(bounds: Rectangle): Dock {
  const wa = screen.getDisplayMatching(bounds).workArea;
  return bounds.x + bounds.width / 2 < wa.x + wa.width / 2 ? "left" : "right";
}

function send(channel: string, ...args: unknown[]) {
  win?.webContents.send(channel, ...args);
}

function setDock(next: Dock, reposition: boolean) {
  dock = next;
  if (win && reposition) {
    const wa = screen.getDisplayMatching(win.getBounds()).workArea;
    const { width } = winSize();
    const x = next === "right" ? wa.x + wa.width - width - 8 : wa.x + 8;
    animateTo(restingBounds(x), 260);
  }
  send("dock", dock);
  saveState();
  rebuildTrayMenu();
}

function setSize(next: SizeKey) {
  if (!win) return;
  size = next;
  const b = win.getBounds();
  const anchorX = dock === "right" ? b.x + b.width : b.x;
  const { width } = winSize();
  win.setBounds(restingBounds(dock === "right" ? anchorX - width : anchorX));
  win.webContents.setZoomFactor(scale());
  saveState();
}

function animateTo(target: Rectangle, ms: number, ease = (t: number) => 1 - Math.pow(1 - t, 3), done?: () => void) {
  if (!win) return;
  if (fallTimer) clearInterval(fallTimer);
  const from = win.getBounds();
  const t0 = Date.now();
  fallTimer = setInterval(() => {
    if (!win) return;
    const t = Math.min(1, (Date.now() - t0) / ms);
    const k = ease(t);
    win.setBounds({
      x: Math.round(from.x + (target.x - from.x) * k), y: Math.round(from.y + (target.y - from.y) * k),
      width: target.width, height: target.height,
    });
    if (t >= 1) { clearInterval(fallTimer!); fallTimer = null; done?.(); }
  }, 1000 / 60);
}

function createWindow() {
  const saved = loadState();
  const display = screen.getAllDisplays().find((d) => d.id === saved.displayId) ?? screen.getPrimaryDisplay();
  const { width } = winSize();
  const startX = saved.x ?? (dock === "right" ? display.workArea.x + display.workArea.width - width - 8 : display.workArea.x + 8);
  const b = restingBounds(startX, display);

  win = new BrowserWindow({
    ...b,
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
    icon: iconPath(),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, "floating");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
  if (CLICK_THROUGH) win.setIgnoreMouseEvents(true, { forward: true });

  const dev = process.env.VITE_DEV_SERVER_URL;
  if (dev) win.loadURL(dev);
  else win.loadFile(path.join(__dirname, "..", "dist", "index.html"));

  win.webContents.on("did-finish-load", () => {
    win!.webContents.setZoomFactor(scale());
    send("init", { dock, size, platform: process.platform, clickThrough: CLICK_THROUGH, shortcut: SHORTCUT });
  });
  win.once("ready-to-show", () => win?.showInactive());
  win.on("closed", () => { win = null; });

  // Cursor feed for eye tracking + idle detection (window-relative CSS px).
  let last = { x: -1, y: -1 };
  setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    const p = screen.getCursorScreenPoint();
    if (p.x === last.x && p.y === last.y) return;
    last = p;
    const wb = win.getBounds();
    const z = scale();
    send("cursor", { x: (p.x - wb.x) / z, y: (p.y - wb.y) / z });
  }, 33);

  if (process.env.CORGI_CAPTURE_DIR) {
    win.webContents.on("console-message", (e) => console.log(`[renderer:${e.level}] ${e.message}`));
    runCapture(process.env.CORGI_CAPTURE_DIR);
  }
}

// ------------------------------------------------------------------ IPC
ipcMain.on("set-ignore-mouse", (_e, ignore: boolean) => {
  if (!win || !CLICK_THROUGH) return;
  win.setIgnoreMouseEvents(ignore, { forward: true });
});
ipcMain.on("focus", () => { win?.focus(); });
ipcMain.on("blur", () => { win?.blur(); });

ipcMain.on("drag-start", () => {
  if (!win) return;
  if (fallTimer) { clearInterval(fallTimer); fallTimer = null; }
  const start = screen.getCursorScreenPoint();
  const b0 = win.getBounds();
  let lastDock = dock;
  dragTimer && clearInterval(dragTimer);
  dragTimer = setInterval(() => {
    if (!win) return;
    const p = screen.getCursorScreenPoint();
    win.setBounds({ ...b0, x: b0.x + p.x - start.x, y: b0.y + p.y - start.y });
    const d = dockFor(win.getBounds());
    if (d !== lastDock) { lastDock = d; dock = d; send("dock", d); }
  }, 1000 / 60);
});

ipcMain.on("drag-end", () => {
  if (!win) return;
  if (dragTimer) { clearInterval(dragTimer); dragTimer = null; }
  const b = win.getBounds();
  const target = restingBounds(b.x, screen.getDisplayMatching(b));
  const drop = target.y - b.y;
  if (Math.abs(drop) < 2 && Math.abs(target.x - b.x) < 2) { send("landed", 0); saveState(); return; }
  // Fall under "gravity" back onto the taskbar, then tell the renderer to squash on impact.
  const ms = Math.max(160, Math.min(700, Math.sqrt(Math.abs(drop)) * 26));
  send("falling", ms);
  animateTo(target, ms, (t) => t * t, () => {
    dock = dockFor(target);
    send("dock", dock);
    send("landed", Math.min(1, Math.abs(drop) / 500));
    saveState();
  });
});

ipcMain.on("set-dock", (_e, d: Dock) => setDock(d, true));
ipcMain.on("set-size", (_e, s: SizeKey) => { if (s in SIZES) setSize(s); });
ipcMain.on("hide", () => { win?.hide(); rebuildTrayMenu(); });
ipcMain.on("quit", () => app.quit());

// ------------------------------------------------------------------ tray + shortcut
function showWindow(openChat = false) {
  if (!win) return;
  if (!win.isVisible()) { win.showInactive(); send("summoned"); }
  if (openChat) { win.focus(); send("toggle-chat", true); }
  rebuildTrayMenu();
}

function rebuildTrayMenu() {
  if (!tray) return;
  const visible = !!win?.isVisible();
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Corgi", enabled: false },
    { type: "separator" },
    { label: visible ? "Hide Corgi" : "Show Corgi", click: () => (visible ? win?.hide() : showWindow()) },
    { label: "Open chat", accelerator: SHORTCUT, click: () => showWindow(true) },
    { label: "Tuck away", click: () => { showWindow(); send("tuck", true); } },
    { type: "separator" },
    { label: "Sit on the left", type: "radio", checked: dock === "left", click: () => setDock("left", true) },
    { label: "Sit on the right", type: "radio", checked: dock === "right", click: () => setDock("right", true) },
    { type: "separator" },
    { label: "Quit Corgi", click: () => app.quit() },
  ]));
}

function createTray() {
  const img = nativeImage.createFromPath(iconPath()).resize({ width: process.platform === "win32" ? 16 : 22, quality: "best" });
  tray = new Tray(img);
  tray.setToolTip("Corgi");
  tray.on("click", () => showWindow(true));
  rebuildTrayMenu();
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
// Separate profile dirs let several dev/capture instances run side by side (single-instance lock is per profile).
if (process.env.CORGI_USER_DATA) app.setPath("userData", process.env.CORGI_USER_DATA);
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => showWindow(true));
  app.whenReady().then(() => {
    if (process.platform === "win32") app.setAppUserModelId("com.corgi.buddy");
    createWindow();
    createTray();
    globalShortcut.register(SHORTCUT, () => {
      if (!win) return;
      if (!win.isVisible()) showWindow(true);
      else { win.focus(); send("toggle-chat"); }
    });
  });
  app.on("will-quit", () => globalShortcut.unregisterAll());
  app.on("window-all-closed", () => app.quit());
}
