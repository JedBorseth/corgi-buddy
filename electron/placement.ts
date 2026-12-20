/** Pure window-placement math (no Electron imports, unit-tested). All values are DIPs. */

export interface Rect { x: number; y: number; width: number; height: number }
export interface Size { width: number; height: number }
export interface DisplayLike { id: number; bounds: Rect; workArea: Rect }
export type Dock = "left" | "right";

export const EDGE_MARGIN = 8;

const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), Math.max(a, b));

/**
 * Where Corgi rests: on the bottom edge of the work area (just above a bottom taskbar,
 * or on the screen edge when the taskbar is on the left/top/right or auto-hidden),
 * horizontally clamped so the whole overlay stays inside the work area.
 */
export function restingBounds(x: number, workArea: Rect, size: Size): Rect {
  return {
    x: Math.round(clamp(x, workArea.x, workArea.x + workArea.width - size.width)),
    y: Math.round(workArea.y + workArea.height - size.height),
    width: size.width,
    height: size.height,
  };
}

/** X for sitting against the left or right edge of a work area. */
export function edgeX(dock: Dock, workArea: Rect, size: Size): number {
  return dock === "right" ? workArea.x + workArea.width - size.width - EDGE_MARGIN : workArea.x + EDGE_MARGIN;
}

/** Corgi faces the centre of the screen: dock is the half of the work area his window centre is in. */
export function dockFor(bounds: Rect, workArea: Rect): Dock {
  return bounds.x + bounds.width / 2 < workArea.x + workArea.width / 2 ? "left" : "right";
}

export function center(r: Rect) { return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }

export function contains(r: Rect, p: { x: number; y: number }) {
  return p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;
}

/** The display whose bounds contain the point, else the nearest one by centre distance. */
export function displayForPoint<D extends DisplayLike>(displays: D[], p: { x: number; y: number }): D | undefined {
  const hit = displays.find((d) => contains(d.bounds, p));
  if (hit) return hit;
  let best: D | undefined; let bestD = Infinity;
  for (const d of displays) {
    const c = center(d.bounds);
    const dist = Math.hypot(c.x - p.x, c.y - p.y);
    if (dist < bestD) { bestD = dist; best = d; }
  }
  return best;
}

export interface SavedPlacement { displayId?: number; offsetX?: number; x?: number; dock?: Dock }

/**
 * Restore a saved placement. The saved display is used only if it still exists; its
 * offset from the work-area's left edge is re-clamped (resolution or taskbar may have changed).
 * Otherwise Corgi goes to the primary display's docked edge.
 */
export function restorePlacement<D extends DisplayLike>(saved: SavedPlacement, displays: D[], primary: D, size: Size, dock: Dock) {
  const d = saved.displayId !== undefined ? displays.find((x) => x.id === saved.displayId) : undefined;
  if (d) {
    const x = saved.offsetX !== undefined ? d.workArea.x + saved.offsetX : saved.x ?? edgeX(dock, d.workArea, size);
    return { display: d, bounds: restingBounds(x, d.workArea, size) };
  }
  return { display: primary, bounds: restingBounds(edgeX(dock, primary.workArea, size), primary.workArea, size) };
}

/** Keep Corgi's relative horizontal position when a work area changes size or moves. */
export function reanchorX(bounds: Rect, oldWorkArea: Rect | undefined, workArea: Rect, size: Size): number {
  if (!oldWorkArea || oldWorkArea.width <= size.width) return bounds.x;
  const t = (bounds.x - oldWorkArea.x) / (oldWorkArea.width - size.width);
  return workArea.x + clamp(t, 0, 1) * (workArea.width - size.width);
}
