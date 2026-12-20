export interface Settings {
  dock: "left" | "right";
  size: "small" | "medium" | "large";
  sounds: boolean;
  followCursor: boolean;
  napWhenIdle: boolean;
  tips: boolean;
  theme: "system" | "light" | "dark";
  /** Santa hat: he puts it on now and then, during the holidays (Dec 1 - Jan 6), any time, or never. */
  hat: "holidays" | "anytime" | "off";
}

export const DEFAULTS: Settings = { dock: "right", size: "medium", sounds: true, followCursor: true, napWhenIdle: true, tips: true, theme: "system", hat: "holidays" };

/** Whether Corgi may decide to put the Santa hat on right now. */
export function hatAllowed(s: Pick<Settings, "hat">, now = new Date()) {
  if (s.hat !== "holidays") return s.hat === "anytime";
  const m = now.getMonth(), d = now.getDate();
  return m === 11 || (m === 0 && d <= 6);
}
/** Earlier builds had auto/on/off (always-on); map them onto the new choices. */
const LEGACY_HAT: Record<string, Settings["hat"]> = { auto: "holidays", on: "anytime" };
const KEY = "corgi.settings.v1";

export function loadSettings(): Settings {
  try {
    const s: Settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
    s.hat = LEGACY_HAT[s.hat] ?? (["holidays", "anytime", "off"].includes(s.hat) ? s.hat : DEFAULTS.hat);
    return s;
  } catch { return { ...DEFAULTS }; }
}
export function saveSettings(s: Settings) { localStorage.setItem(KEY, JSON.stringify(s)); }

type Change = <K extends keyof Settings>(key: K, value: Settings[K]) => void;

/** Renders the settings view into `root` and calls `onChange` when the user edits something. */
export interface SettingsExtras {
  shortcut: string;
  onQuit: () => void;
  /** HTML sentence about the assistant backend (Claude Code or demo mode). */
  brain: string;
  /** null when the host can't manage login items (browser preview). */
  launchAtLogin: boolean | null;
  onLaunchAtLogin: (on: boolean) => void;
  /** Shown under the startup switch: why it's unavailable, or what it does. */
  launchAtLoginNote: string;
  /** null when the host can't detect fullscreen apps (anything but Windows). */
  hideInFullscreen: boolean | null;
  onHideInFullscreen: (on: boolean) => void;
}

export function renderSettings(root: HTMLElement, s: Settings, onChange: Change, extras: SettingsExtras) {
  const seg = <K extends keyof Settings>(key: K, opts: [Settings[K], string][]) =>
    `<div class="seg" role="group" data-key="${key}">${opts
      .map(([v, label]) => `<button type="button" data-value="${v}" aria-pressed="${s[key] === v}">${label}</button>`).join("")}</div>`;
  let rowId = 0;
  const sw = (key: string, on: boolean, disabled = false) =>
    `<button type="button" class="switch" role="switch" data-key="${key}" aria-checked="${on}" aria-labelledby="set-${rowId}"${disabled ? " disabled" : ""}></button>`;
  const row = (name: string, desc: string, control: string) => {
    const id = rowId++;
    return `<div class="set-row"><div class="txt"><span class="name" id="set-${id}">${name}</span>${desc ? `<span class="desc">${desc}</span>` : ""}</div>${control}</div>`;
  };
  // sw() runs before row() increments rowId, so aria-labelledby points at this row's name
  const swRow = (name: string, desc: string, key: string, on: boolean, disabled = false) => {
    const control = sw(key, on, disabled);
    return row(name, desc, control);
  };
  const login = extras.launchAtLogin;

  root.innerHTML = `
    <div class="set-group">
      <div class="set-label">Placement</div>
      ${row("Sit on", "Drag me anywhere along the taskbar too", seg("dock", [["left", "Left"], ["right", "Right"]]))}
      ${row("Size", "", seg("size", [["small", "S"], ["medium", "M"], ["large", "L"]]))}
      ${row("Theme", "", seg("theme", [["system", "Auto"], ["light", "Light"], ["dark", "Dark"]]))}
      ${row("Santa hat", "He puts it on now and then", seg("hat", [["holidays", "Holidays"], ["anytime", "Any time"], ["off", "Never"]]))}
    </div>
    <div class="set-group">
      <div class="set-label">Behaviour</div>
      ${swRow("Follow my cursor", "Eyes track the mouse pointer", "followCursor", s.followCursor)}
      ${swRow("Nap when idle", "Doze off after a few quiet minutes", "napWhenIdle", s.napWhenIdle)}
      ${swRow("Helpful tips", "The occasional suggestion, never spammy", "tips", s.tips)}
      ${swRow("Sounds", "Little cardboard thumps and pops", "sounds", s.sounds)}
      ${extras.hideInFullscreen === null ? "" : swRow("Step aside for fullscreen", "Hide while a game or fullscreen video is up", "hideInFullscreen", extras.hideInFullscreen)}
      ${swRow("Launch at startup", extras.launchAtLoginNote, "launchAtLogin", !!login, login === null)}
    </div>
    <div class="set-group">
      <div class="set-label">About</div>
      <p class="about"><strong>Corgi 0.1</strong> · ${extras.brain} Summon with <kbd>${extras.shortcut.replace("CommandOrControl", "Ctrl").split("+").join("</kbd> <kbd>")}</kbd>.</p>
      ${row("Quit Corgi", "", `<button type="button" class="chip danger" id="quit-btn">Quit</button>`)}
    </div>`;

  root.querySelectorAll<HTMLElement>(".seg").forEach((g) => {
    g.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("button"); if (!b) return;
      g.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      onChange(g.dataset.key as keyof Settings, b.dataset.value as never);
    });
  });
  root.querySelectorAll<HTMLButtonElement>(".switch").forEach((b) => {
    b.addEventListener("click", () => {
      if (b.disabled) return;
      const on = b.getAttribute("aria-checked") !== "true";
      b.setAttribute("aria-checked", String(on));
      if (b.dataset.key === "launchAtLogin") extras.onLaunchAtLogin(on);
      else if (b.dataset.key === "hideInFullscreen") extras.onHideInFullscreen(on);
      else onChange(b.dataset.key as keyof Settings, on as never);
    });
  });
  root.querySelector("#quit-btn")?.addEventListener("click", extras.onQuit);
}
