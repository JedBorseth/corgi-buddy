/**
 * Detect a fullscreen app/game in the foreground on Windows, so Corgi can step aside.
 *
 * Electron has no API for other processes' windows, so this calls user32/shell32 through
 * koffi (prebuilt N-API FFI; the win32_x64 binary ships inside the npm package, so
 * Windows builds package fine from Linux). Everything is wrapped so any failure simply
 * disables the feature: Corgi then behaves as if nothing is fullscreen.
 *
 * Signals (polled ~1 s, two consecutive readings needed to change state):
 *  - the foreground window's rect covers its whole monitor (borderless/fullscreen apps,
 *    browser video fullscreen) AND that monitor is the one Corgi is on;
 *    A maximized window that still has a title bar is never treated as fullscreen: with an
 *    auto-hiding taskbar it covers the monitor too, but it's just a big normal window;
 *  - SHQueryUserNotificationState reports exclusive D3D fullscreen or presentation mode
 *    (any monitor; exclusive fullscreen is also where overlays misbehave most).
 */

export interface WinRect { left: number; top: number; right: number; bottom: number }

/** Shell windows that cover the monitor but are not "an app in fullscreen". */
export const IGNORED_CLASSES = new Set([
  "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd",
  "Windows.UI.Core.CoreWindow", "XamlExplorerHostIslandWindow", "ForegroundStaging", "MultitaskingViewFrame",
]);

/** True when the window rect covers the monitor rect (1 px slack for rounding / DPI quirks). */
export function coversMonitor(win: WinRect, mon: WinRect, slack = 1): boolean {
  return win.left <= mon.left + slack && win.top <= mon.top + slack && win.right >= mon.right - slack && win.bottom >= mon.bottom - slack;
}

// SHQueryUserNotificationState results
export const QUNS = { NOT_PRESENT: 1, BUSY: 2, RUNNING_D3D_FULL_SCREEN: 3, PRESENTATION_MODE: 4, ACCEPTS_NOTIFICATIONS: 5, QUIET_TIME: 6, APP: 7 } as const;

// Window style bits (GetWindowLongW GWL_STYLE)
export const WS_CAPTION = 0x00c00000;
export const WS_MAXIMIZE = 0x01000000;
/** A maximized window with a title bar: a normal window, even when it covers the whole monitor. */
export const isFramedMaximized = (style: number) => (style & WS_MAXIMIZE) !== 0 && (style & WS_CAPTION) === WS_CAPTION;

export function decide(input: { fgClass: string; fgIsSelf: boolean; fgIconic: boolean; fgFramedMaximized?: boolean; sameMonitor: boolean; covers: boolean; quns: number }): boolean {
  if (input.quns === QUNS.RUNNING_D3D_FULL_SCREEN || input.quns === QUNS.PRESENTATION_MODE) return true;
  if (input.fgIsSelf || input.fgIconic || input.fgFramedMaximized || IGNORED_CLASSES.has(input.fgClass)) return false;
  return input.sameMonitor && input.covers;
}

/** Debounces a boolean signal: it must read the same `need` times in a row to flip. */
export class Hysteresis {
  private streak = 0;
  constructor(public state = false, private need = 2) {}
  push(v: boolean): boolean | null {
    if (v === this.state) { this.streak = 0; return null; }
    if (++this.streak >= this.need) { this.state = v; this.streak = 0; return v; }
    return null;
  }
}

export interface FullscreenWatcher { stop(): void; readonly active: boolean }

interface Win32 {
  probe(ownHwnd: bigint): boolean;
}

/** koffi type + prototype declarations (exported so tests can check they parse on any OS). */
export const WIN32_STRUCTS: [string, Record<string, string>][] = [
  ["CORGI_RECT", { left: "int32", top: "int32", right: "int32", bottom: "int32" }],
  ["CORGI_MONITORINFO", { cbSize: "uint32", rcMonitor: "CORGI_RECT", rcWork: "CORGI_RECT", dwFlags: "uint32" }],
];
export const WIN32_PROTOS = {
  GetForegroundWindow: ["user32", "uintptr_t __stdcall GetForegroundWindow()"],
  GetWindowRect: ["user32", "bool __stdcall GetWindowRect(uintptr_t hWnd, _Out_ CORGI_RECT *lpRect)"],
  IsIconic: ["user32", "bool __stdcall IsIconic(uintptr_t hWnd)"],
  GetWindowLongW: ["user32", "int32 __stdcall GetWindowLongW(uintptr_t hWnd, int nIndex)"],
  MonitorFromWindow: ["user32", "uintptr_t __stdcall MonitorFromWindow(uintptr_t hwnd, uint32 dwFlags)"],
  GetMonitorInfoW: ["user32", "bool __stdcall GetMonitorInfoW(uintptr_t hMonitor, _Inout_ CORGI_MONITORINFO *lpmi)"],
  GetClassNameW: ["user32", "int __stdcall GetClassNameW(uintptr_t hWnd, _Out_ uint16_t *lpClassName, int nMaxCount)"],
  SHQueryUserNotificationState: ["shell32", "int32 __stdcall SHQueryUserNotificationState(_Out_ int32 *pquns)"],
} as const;

function loadWin32(): Win32 {
  // Loaded lazily and only on Windows; koffi stays external to the esbuild bundle (native .node).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const koffi = require("koffi");
  const libs = { user32: koffi.load("user32.dll"), shell32: koffi.load("shell32.dll") };
  for (const [name, def] of WIN32_STRUCTS) koffi.struct(name, def);
  const fn = (k: keyof typeof WIN32_PROTOS) => libs[WIN32_PROTOS[k][0]].func(WIN32_PROTOS[k][1]);
  const GetForegroundWindow = fn("GetForegroundWindow");
  const GetWindowRect = fn("GetWindowRect");
  const IsIconic = fn("IsIconic");
  const GetWindowLongW = fn("GetWindowLongW");
  const GWL_STYLE = -16;
  const MonitorFromWindow = fn("MonitorFromWindow");
  const GetMonitorInfoW = fn("GetMonitorInfoW");
  const GetClassNameW = fn("GetClassNameW");
  const SHQueryUserNotificationState = fn("SHQueryUserNotificationState");
  const MONITOR_DEFAULTTONEAREST = 2;
  const MI_SIZE = koffi.sizeof("CORGI_MONITORINFO");

  return {
    probe(ownHwnd: bigint) {
      const quns = [0];
      const qOk = SHQueryUserNotificationState(quns) === 0;
      const fg = BigInt(GetForegroundWindow());
      if (fg === 0n) return decide({ fgClass: "", fgIsSelf: false, fgIconic: false, sameMonitor: false, covers: false, quns: qOk ? quns[0] : 0 });
      const buf = new Uint16Array(256);
      const n = GetClassNameW(fg, buf, 256);
      const fgClass = n > 0 ? String.fromCharCode(...buf.subarray(0, n)) : "";
      const rect: WinRect = { left: 0, top: 0, right: 0, bottom: 0 };
      const hasRect = GetWindowRect(fg, rect);
      const monFg = BigInt(MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST));
      const monSelf = BigInt(MonitorFromWindow(ownHwnd, MONITOR_DEFAULTTONEAREST));
      const mi = { cbSize: MI_SIZE, rcMonitor: { left: 0, top: 0, right: 0, bottom: 0 }, rcWork: { left: 0, top: 0, right: 0, bottom: 0 }, dwFlags: 0 };
      const miOk = monFg !== 0n && GetMonitorInfoW(monFg, mi);
      return decide({
        fgClass,
        fgIsSelf: fg === ownHwnd,
        fgIconic: !!IsIconic(fg),
        fgFramedMaximized: isFramedMaximized(GetWindowLongW(fg, GWL_STYLE) >>> 0),
        sameMonitor: monFg !== 0n && monFg === monSelf,
        covers: hasRect && miOk && coversMonitor(rect, mi.rcMonitor),
        quns: qOk ? quns[0] : 0,
      });
    },
  };
}

/** HWND from BrowserWindow.getNativeWindowHandle() (pointer-sized little-endian buffer). */
export function hwndFromBuffer(b: Buffer): bigint {
  return b.length >= 8 ? b.readBigUInt64LE(0) : BigInt(b.readUInt32LE(0));
}

export function createFullscreenWatcher(opts: { ownHwnd: () => bigint | null; onChange: (fullscreen: boolean) => void; intervalMs?: number; log?: (msg: string) => void }): FullscreenWatcher {
  const log = opts.log ?? ((m: string) => console.warn(m));
  if (process.platform !== "win32") return { stop() {}, active: false };
  let api: Win32;
  try {
    api = loadWin32();
  } catch (e) {
    log(`[corgi] fullscreen detection unavailable: ${(e as Error).message}`);
    return { stop() {}, active: false };
  }
  const hyst = new Hysteresis(false, 2);
  let failures = 0;
  const timer = setInterval(() => {
    const own = opts.ownHwnd();
    if (own === null) return;
    let fs = false;
    try {
      fs = api.probe(own);
      failures = 0;
    } catch (e) {
      if (++failures === 3) { log(`[corgi] fullscreen detection disabled: ${(e as Error).message}`); clearInterval(timer); }
      fs = false;
    }
    const flip = hyst.push(fs);
    if (flip !== null) opts.onChange(flip);
  }, opts.intervalMs ?? 1000);
  return { stop: () => clearInterval(timer), active: true };
}
