import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { coversMonitor, decide, Hysteresis, hwndFromBuffer, isFramedMaximized, QUNS, WS_CAPTION, WS_MAXIMIZE, WIN32_PROTOS, WIN32_STRUCTS } from "../electron/fullscreen";
import { dockFor, edgeX, reanchorX, restingBounds, restorePlacement } from "../electron/placement";

const size = { width: 460, height: 640 };
const primary = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1032 } };
const second = { id: 2, bounds: { x: 1920, y: -200, width: 2560, height: 1440 }, workArea: { x: 1920, y: -200, width: 2560, height: 1392 } };

describe("placement", () => {
  it("sits on the bottom of the work area (bottom taskbar)", () => {
    expect(restingBounds(1400, primary.workArea, size)).toEqual({ x: 1400, y: 392, width: 460, height: 640 });
  });
  it("clamps inside the work area when the taskbar is on the left", () => {
    const wa = { x: 62, y: 0, width: 1858, height: 1080 };
    expect(restingBounds(0, wa, size).x).toBe(62);
    expect(restingBounds(5000, wa, size).x).toBe(1920 - 460);
    expect(restingBounds(0, wa, size).y).toBe(1080 - 640);
  });
  it("docks toward the screen centre", () => {
    expect(dockFor({ x: 100, y: 0, ...size }, primary.workArea)).toBe("left");
    expect(dockFor({ x: 1400, y: 0, ...size }, primary.workArea)).toBe("right");
    expect(edgeX("right", primary.workArea, size)).toBe(1920 - 460 - 8);
  });
  it("restores onto the saved display only if it still exists", () => {
    const r = restorePlacement({ displayId: 2, offsetX: 300 }, [primary, second], primary, size, "right");
    expect(r.display.id).toBe(2);
    expect(r.bounds).toEqual({ x: 2220, y: -200 + 1392 - 640, width: 460, height: 640 });
    const gone = restorePlacement({ displayId: 2, offsetX: 300 }, [primary], primary, size, "right");
    expect(gone.display.id).toBe(1);
    expect(gone.bounds.x).toBe(1920 - 460 - 8);
  });
  it("keeps relative position when the work area changes", () => {
    const old = { x: 0, y: 0, width: 1920, height: 1032 };
    const now = { x: 0, y: 0, width: 1280, height: 672 };
    expect(reanchorX({ x: 1460, y: 0, ...size }, old, now, size)).toBeCloseTo(1280 - 460);
  });
});

describe("fullscreen detection", () => {
  const mon = { left: 0, top: 0, right: 1920, bottom: 1080 };
  it("recognises windows covering the monitor", () => {
    expect(coversMonitor({ left: 0, top: 0, right: 1920, bottom: 1080 }, mon)).toBe(true);
    expect(coversMonitor({ left: -8, top: -8, right: 1928, bottom: 1088 }, mon)).toBe(true);
    expect(coversMonitor({ left: 0, top: 0, right: 1920, bottom: 1032 }, mon)).toBe(false); // maximized, taskbar visible
  });
  it("ignores the desktop, itself and minimized windows; honours exclusive fullscreen", () => {
    const base = { fgClass: "UnityWndClass", fgIsSelf: false, fgIconic: false, sameMonitor: true, covers: true, quns: QUNS.ACCEPTS_NOTIFICATIONS };
    expect(decide(base)).toBe(true);
    expect(decide({ ...base, fgClass: "WorkerW" })).toBe(false);
    expect(decide({ ...base, fgIsSelf: true })).toBe(false);
    expect(decide({ ...base, sameMonitor: false })).toBe(false);
    expect(decide({ ...base, covers: false, quns: QUNS.RUNNING_D3D_FULL_SCREEN })).toBe(true);
  });
  it("treats a maximized window with a title bar as normal (auto-hide taskbar)", () => {
    const base = { fgClass: "Chrome_WidgetWin_1", fgIsSelf: false, fgIconic: false, sameMonitor: true, covers: true, quns: QUNS.ACCEPTS_NOTIFICATIONS };
    const maximized = 0x14cf0000 | WS_MAXIMIZE; // WS_OVERLAPPEDWINDOW | WS_VISIBLE | WS_MAXIMIZE
    expect(isFramedMaximized(maximized)).toBe(true);
    expect(isFramedMaximized(0x94000000 >>> 0)).toBe(false); // WS_POPUP | WS_VISIBLE: borderless fullscreen
    expect(isFramedMaximized(WS_CAPTION)).toBe(false); // not maximized
    expect(decide({ ...base, fgFramedMaximized: true })).toBe(false);
    expect(decide({ ...base, fgFramedMaximized: false })).toBe(true);
  });
  it("needs two readings in a row to flip", () => {
    const h = new Hysteresis(false, 2);
    expect(h.push(true)).toBeNull();
    expect(h.push(false)).toBeNull();
    expect(h.push(true)).toBeNull();
    expect(h.push(true)).toBe(true);
    expect(h.push(false)).toBeNull();
    expect(h.push(false)).toBe(false);
  });
  it("reads HWNDs from native handle buffers", () => {
    const b = Buffer.alloc(8); b.writeBigUInt64LE(0x1a2b3cn);
    expect(hwndFromBuffer(b)).toBe(0x1a2b3cn);
  });
  it("declares FFI prototypes koffi can parse", () => {
    const koffi = createRequire(import.meta.url)("koffi");
    for (const [name, def] of WIN32_STRUCTS) koffi.struct(name, def);
    for (const [, proto] of Object.values(WIN32_PROTOS)) expect(() => koffi.proto(proto)).not.toThrow();
  });
});
