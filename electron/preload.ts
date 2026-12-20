import { contextBridge, ipcRenderer } from "electron";

type Handler = (...args: never[]) => void;
const EVENTS = ["init", "cursor", "dock", "falling", "landed", "toggle-chat", "tuck", "summoned"] as const;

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
  hide: () => ipcRenderer.send("hide"),
  quit: () => ipcRenderer.send("quit"),
});
