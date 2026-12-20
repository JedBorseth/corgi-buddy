# Corgi

A 3D cardboard-box desktop buddy for Windows. *Corgi*: short for **corrugated**, and also a very good boy.

Corgi sits on your taskbar in a transparent, always-on-top overlay. He blinks, follows your cursor
with his eyes, wags, flicks his ear flaps, sticks his tongue out now and then, naps when you're idle,
peeks out from behind the taskbar when tucked away, and chats in a speech-bubble UI. He thinks with **Claude**, through the Claude Code CLI already installed on your
machine; without it he falls back to canned demo answers (`src/assistant/mock.ts`).

## Run

```bash
pnpm install
pnpm dev          # Vite + Electron with hot reload of the overlay UI
pnpm start        # production build, then Electron
pnpm test         # unit tests (vitest)
pnpm typecheck
```

## Windows build

```bash
pnpm dist:win     # NSIS installer + portable zip in release/
```

Builds fine from Linux (wine is used for exe resource editing). Output dir can be overridden with
`-c.directories.output=<dir>`. The installer is unsigned, so SmartScreen will warn on first run.

The only native dependency is [koffi](https://koffi.dev) (FFI with prebuilt binaries, so nothing is
compiled at build time). It reads the foreground window to notice fullscreen games and videos; if it
fails to load, that one feature switches itself off.

## Using it

- **Click** Corgi to open the chat; **drag** him anywhere: he drops back onto the taskbar and faces the screen centre.
- **Ctrl+Shift+Space** summons him and focuses the chat from anywhere.
- Hover for quick tools: chat, a trick (sparkle), tuck away (peeks from behind the taskbar), hide (tray icon brings him back).
- Chat header: pencil starts a new chat; the terminal button continues this conversation in Claude Code.
- Settings (slider icon in the chat card): side, size, theme (auto/light/dark), Santa hat (when he may
  decide to wear it), cursor following, naps, tips, sounds, stepping aside for fullscreen apps, and launch at startup.
- Corgi hides while a fullscreen game or video is in front and comes back when it closes. Summoning him
  with the shortcut or tray overrides that until the fullscreen app closes.
- Multiple monitors: he remembers which display he was on and re-seats himself when the resolution,
  scaling or taskbar changes, or when a monitor is unplugged.
- Transparent areas are click-through on Windows/macOS; only Corgi and his UI catch the mouse.

## Claude

Corgi doesn't bundle anything: it finds the `claude` CLI you already have (PATH, then the usual install
spots such as `%USERPROFILE%\.local\bin\claude.exe` and `%APPDATA%\npm\claude.cmd`; override with
`CORGI_CLAUDE_PATH`) and uses your existing sign-in. Install Claude Code and run `claude` once to log in.

- Each reply is one `claude -p --output-format stream-json` run; text streams into the chat as it arrives.
- Corgi is a chat buddy, not a coding agent: the only tools are **WebSearch** and **WebFetch**. No shell,
  no file access, no MCP servers.
- Conversations are ordinary Claude Code sessions, titled `Corgi: <first message>` and filed under
  **`~/Corgi`** (`CORGI_WORKSPACE` overrides it). Pick one up anywhere Claude Code sessions are listed:
  click the terminal button in the chat header, or run `claude --resume` in that folder. It's the same
  session, so if you carry on there and come back, Corgi's next reply has that context too.
- The current chat survives restarts; the pencil button starts a new one.

Code: `electron/claude.ts` (finding, running and parsing the CLI) and `src/assistant/claude.ts`
(the `Assistant` the chat uses). Lip sync follows the streamed text; for voice, `AudioMouth` in
`src/character/lipsync.ts` drives the jaw from a WebAudio source.

## Animations

- **While you use him** (chat open, hovering, dragging, waiting on a reply): small fidgets every 6 to 14 s:
  look around, ear flick, sniff, head tilt, blep, yawn, stretch, shake, waving a flap when your cursor is
  near, straightening his hat. Ears twitch at random, eyes wander when the cursor is still, and he
  gestures with a flap while talking.
- **When you're not using him** (20 s with none of the above): something every 4 to 9 s, mostly tricks:
  peekaboo (folds his lid shut, then pops open), spin, dance, chasing his tail until he's dizzy,
  sneezing, hiccups, diving into the floor, backflip, cartwheel, teetering on one edge, trying to fly,
  barking, nodding off and jolting awake, blowing a bubblegum bubble that pops, and moonwalking.
  After 3 quiet minutes (no mouse movement anywhere) he naps.
- **Santa hat:** one of those idle decisions. He looks up, the front and back flaps fold shut and the hat
  drops onto them (the side flaps stay up as ears); after at least 30 s he pushes it off again. Setting:
  Holidays (Dec 1 to Jan 6, the default), Any time, or Never.
- **Working:** thinking drums the flaps in a rolling wave; searching or reading the web brings out a
  magnifying glass that he sweeps across his face; a lightbulb pops when an answer starts after a wait.
- **Box folding:** naps fold the side flaps in and lay the front and back over them.
- The sparkle button in the hover tools plays a random trick.
- Capture steps for these (`scripts/capture.sh "trick:2000,eureka:600,..."`): `trick`, `eureka`, `hat-on`,
  `hat-off`, `mood=searching`, `pose=<clip>@<seconds>` (see `window.__corgiDemo` in `src/main.ts`).

## Layout

| Path | What |
| --- | --- |
| `electron/main.ts` | Overlay window, tray, global shortcut, drag + gravity drop, click-through, visibility, login item, capture mode |
| `electron/placement.ts` | Pure placement math (work-area docking, multi-monitor restore/re-anchor) |
| `electron/fullscreen.ts` | Windows fullscreen-app detection via user32/shell32 (koffi) |
| `electron/claude.ts` | Claude Code CLI bridge: discovery, streaming runs, sessions, terminal handoff, persona |
| `electron/preload.ts` | `window.corgiHost` bridge |
| `src/character/Corgi.ts` | three.js scene, lighting, procedural animation (moods, clips, springs, lip sync, gaze) |
| `src/character/personality.ts` | Dog clips (wag, pant, blep, tilt...), tricks, and the idle fidget scheduler |
| `src/character/props.ts` | Santa hat (skinned, springy tip), magnifying glass, lightbulb, bubblegum |
| `src/main.ts` | Overlay controller: bubble, chat, settings, sleep/tuck, pointer handling |
| `src/ui/*`, `src/styles.css` | UI pieces and styling |
| `public/models/corgi.glb` | Real-time model (baked PBR textures) |
| `tools/blender/` | Character build script, bake/export to GLB, icon render |
| `scripts/capture.sh` | Headless screenshots of each UI state (Xvfb) into `.capture/` |

## Rebuilding the model

```bash
blender -b --factory-startup --python tools/blender/build_character.py -- corgi.blend
blender -b corgi.blend --python tools/blender/export_glb.py -- public/models/corgi.glb
blender -b corgi.blend --python tools/blender/render_icon.py -- app.png app
blender -b corgi.blend --python tools/blender/render_icon.py -- face.png face
python3 build/make_icons.py app.png face.png   # icon.png, icon.ico, tray.ico, tray.png
```

Use an official Blender 4.5+ build (it needs OpenImageDenoise and GPU baking).
