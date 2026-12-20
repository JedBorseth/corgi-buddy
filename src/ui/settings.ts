export interface Settings {
  dock: "left" | "right";
  size: "small" | "medium" | "large";
  sounds: boolean;
  followCursor: boolean;
  napWhenIdle: boolean;
  tips: boolean;
}

export const DEFAULTS: Settings = { dock: "right", size: "medium", sounds: true, followCursor: true, napWhenIdle: true, tips: true };
const KEY = "corgi.settings.v1";

export function loadSettings(): Settings {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return { ...DEFAULTS }; }
}
export function saveSettings(s: Settings) { localStorage.setItem(KEY, JSON.stringify(s)); }

type Change = <K extends keyof Settings>(key: K, value: Settings[K]) => void;

/** Renders the settings view into `root` and calls `onChange` when the user edits something. */
export function renderSettings(root: HTMLElement, s: Settings, onChange: Change, extras: { shortcut: string; onQuit: () => void }) {
  const seg = <K extends keyof Settings>(key: K, opts: [Settings[K], string][]) =>
    `<div class="seg" role="group" data-key="${key}">${opts
      .map(([v, label]) => `<button type="button" data-value="${v}" aria-pressed="${s[key] === v}">${label}</button>`).join("")}</div>`;
  const sw = (key: keyof Settings) => `<button type="button" class="switch" role="switch" data-key="${key}" aria-checked="${s[key]}" aria-label="${key}"></button>`;
  const row = (name: string, desc: string, control: string) =>
    `<div class="set-row"><div class="txt"><span class="name">${name}</span>${desc ? `<span class="desc">${desc}</span>` : ""}</div>${control}</div>`;

  root.innerHTML = `
    <div class="set-group">
      <div class="set-label">Placement</div>
      ${row("Sit on", "Drag me anywhere along the taskbar too", seg("dock", [["left", "Left"], ["right", "Right"]]))}
      ${row("Size", "", seg("size", [["small", "S"], ["medium", "M"], ["large", "L"]]))}
    </div>
    <div class="set-group">
      <div class="set-label">Behaviour</div>
      ${row("Follow my cursor", "Eyes track the mouse pointer", sw("followCursor"))}
      ${row("Nap when idle", "Doze off after a minute of quiet", sw("napWhenIdle"))}
      ${row("Helpful tips", "Pop up with the occasional suggestion", sw("tips"))}
      ${row("Sounds", "Little cardboard thumps and pops", sw("sounds"))}
    </div>
    <div class="set-group">
      <div class="set-label">About</div>
      <p class="about"><strong>Corgi 0.1</strong> · demo mode. Not connected to an AI model yet. Summon with <kbd>${extras.shortcut.replace("CommandOrControl", "Ctrl").split("+").join("</kbd> <kbd>")}</kbd>.</p>
      ${row("Quit Corgi", "", `<button type="button" class="chip danger" id="quit-btn">Quit</button>`)}
    </div>`;

  root.querySelectorAll<HTMLElement>(".seg").forEach((g) => {
    g.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("button"); if (!b) return;
      g.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      onChange(g.dataset.key as keyof Settings, b.dataset.value as never);
    });
  });
  root.querySelectorAll<HTMLElement>(".switch").forEach((b) => {
    b.addEventListener("click", () => {
      const on = b.getAttribute("aria-checked") !== "true";
      b.setAttribute("aria-checked", String(on));
      onChange(b.dataset.key as keyof Settings, on as never);
    });
  });
  root.querySelector("#quit-btn")?.addEventListener("click", extras.onQuit);
}
