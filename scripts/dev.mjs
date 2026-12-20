// Dev loop: Vite dev server for the overlay UI + Electron pointed at it.
import { createServer } from "vite";
import { spawn, execFileSync } from "node:child_process";
import electronPath from "electron";

const server = await createServer({ configFile: "vite.config.ts" });
await server.listen();
const url = `http://localhost:${server.config.server.port}/`;
execFileSync(process.execPath, ["scripts/build-electron.mjs"], { stdio: "inherit" });
const child = spawn(electronPath, ["."], { stdio: "inherit", env: { ...process.env, VITE_DEV_SERVER_URL: url } });
child.on("exit", async (code) => { await server.close(); process.exit(code ?? 0); });
