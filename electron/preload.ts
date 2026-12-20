import { contextBridge, ipcRenderer } from "electron";

type Handler = (...args: never[]) => void;

/**
 * Events from the main process:
 *  init             { dock, size, platform, clickThrough, shortcut, launchAtLogin, launchAtLoginSupported, hideInFullscreen }
 *  cursor           { x, y } window-relative CSS px (30 Hz while moving)
 *  dock             "left" | "right"
 *  falling          ms of the drop animation
 *  landed           impact strength 0..1
 *  toggle-chat      force?: boolean
 *  tuck             boolean
 *  summoned         (shown again: tray, shortcut, after a fullscreen app closes)
 *  launch-at-login  boolean (changed from the tray menu or after setLaunchAtLogin)
 *  hide-in-fullscreen boolean (changed from the tray menu)
 *  claude-event     (reqId, event) streamed reply events, see RunEvent in electron/claude.ts
 */
const EVENTS = ["init", "cursor", "dock", "falling", "landed", "toggle-chat", "tuck", "summoned", "launch-at-login", "hide-in-fullscreen", "claude-event"] as const;

contextBridge.exposeInMainWorld("corgiHost", {
  on(channel: (typeof EVENTS)[number], fn: Handler) {
    if (!EVENTS.includes(channel)) return () => {};
    const wrapped = (_e: unknown, ...args: unknown[]) => (fn as (...a: unknown[]) => void)(...args);
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.off(channel, wrapped);
  },
  setIgnoreMouse: (ignore: boolean) => ipcRenderer.send("set-ignore-mouse", ignore),
  focus: () => ipcRenderer.send("focus"),
  blur: () => ipcRenderer.send("blur"),
  dragStart: () => ipcRenderer.send("drag-start"),
  dragEnd: () => ipcRenderer.send("drag-end"),
  setDock: (d: "left" | "right") => ipcRenderer.send("set-dock", d),
  setSize: (s: "small" | "medium" | "large") => ipcRenderer.send("set-size", s),
  /** Start Corgi when the user signs in (Windows/macOS; no-op elsewhere). */
  setLaunchAtLogin: (on: boolean) => ipcRenderer.send("set-launch-at-login", !!on),
  /** Step aside (hide) while a fullscreen app or game is in front (Windows). */
  setHideInFullscreen: (on: boolean) => ipcRenderer.send("set-hide-in-fullscreen", !!on),
  hide: () => ipcRenderer.send("hide"),
  /** Corgi's brain: the Claude Code CLI installed on this machine (see electron/claude.ts). */
  claude: {
    status: (refresh?: boolean) => ipcRenderer.invoke("claude-status", !!refresh),
    send: (reqId: string, req: { prompt: string; sessionId?: string }) => ipcRenderer.send("claude-send", reqId, req),
    cancel: (reqId: string) => ipcRenderer.send("claude-cancel", reqId),
    openInTerminal: (sessionId: string) => ipcRenderer.invoke("claude-open-terminal", sessionId),
  },
  quit: () => ipcRenderer.send("quit"),
});
