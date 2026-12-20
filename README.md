# Corgi

A 3D cardboard-box desktop buddy for Windows. *Corgi*: short for **corrugated**, and also a very good boy.

Corgi sits on your taskbar in a transparent, always-on-top overlay. He blinks, follows your cursor
with his eyes, naps when you're idle, peeks out from behind the taskbar when tucked away, and chats in
a speech-bubble UI. The AI is a stand-in for now (`src/assistant/mock.ts`); the front end is real.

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
`-c.directories.output=<dir>`.

## Using it

- **Click** Corgi to open the chat; **drag** him anywhere: he drops back onto the taskbar and faces the screen centre.
- **Ctrl+Shift+Space** summons him and focuses the chat from anywhere.
- Hover for quick tools: chat, tuck away (peeks from behind the taskbar), hide (tray icon brings him back).
- Settings (slider icon in the chat card): side, size, cursor following, naps, tips, sounds.
- Transparent areas are click-through on Windows/macOS; only Corgi and his UI catch the mouse.

## Hooking up an AI

Implement `Assistant` from `src/assistant/types.ts` (stream text chunks, honour the abort signal) and
swap it for `MockAssistant` in `src/main.ts`. Lip sync already follows the streamed text; for voice,
`AudioMouth` in `src/character/lipsync.ts` drives the jaw from a WebAudio source.

## Layout

| Path | What |
| --- | --- |
| `electron/main.ts` | Overlay window, tray, global shortcut, drag + gravity drop, click-through, capture mode |
| `electron/preload.ts` | `window.corgiHost` bridge |
| `src/character/Corgi.ts` | three.js scene, lighting, procedural animation (moods, clips, springs, lip sync, gaze) |
| `src/main.ts` | Overlay controller: bubble, chat, settings, sleep/tuck, pointer handling |
| `src/ui/*`, `src/styles.css` | UI pieces and styling |
| `public/models/corgi.glb` | Real-time model (baked PBR textures) |
| `tools/blender/` | Character build script, bake/export to GLB, icon render |
| `scripts/capture.sh` | Headless screenshots of each UI state (Xvfb) into `.capture/` |

## Rebuilding the model

```bash
blender -b --factory-startup --python tools/blender/build_character.py -- corgi.blend
blender -b corgi.blend --python tools/blender/export_glb.py -- public/models/corgi.glb
blender -b corgi.blend --python tools/blender/render_icon.py -- build/icon.png
```

Use an official Blender 4.5+ build (it needs OpenImageDenoise and GPU baking).
