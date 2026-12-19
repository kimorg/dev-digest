#!/usr/bin/env node
/* next.mjs — `pnpm dev` / `pnpm start`: run the Next CLI on WEB_PORT.

   Next picks its port from the CLI (`-p`, else PORT, else its own 3000) BEFORE it
   loads `.env`, so the port cannot come from client/.env on its own. This wrapper
   loads client/.env first (already-exported values win — scripts/e2e.sh,
   worktree.sh and CI rely on that), requires WEB_PORT (no default) and passes it
   as `-p`. Extra arguments go to Next unchanged: `pnpm dev --turbopack`.

   Usage: node scripts/next.mjs <dev|start> [next args…] */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const COMMANDS = new Set(["dev", "start"]);
const fail = (message) => {
  console.error(`[devdigest/web] ${message}`);
  process.exit(2);
};

const [command, ...args] = process.argv.slice(2);
if (!COMMANDS.has(command)) fail(`usage: node scripts/next.mjs <dev|start> [next args…] (got "${command ?? ""}")`);
if (args.some((a) => a === "-p" || a === "--port" || a.startsWith("--port="))) {
  fail("the port comes from WEB_PORT (client/.env or the environment) — do not pass -p / --port");
}

const envFile = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile); // never overrides exported values

const port = process.env.WEB_PORT?.trim();
if (!port) fail("WEB_PORT not set — add it to client/.env (see client/.env.example) or export it");
if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65_535) fail(`WEB_PORT must be 1–65535, got "${port}"`);

const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, command, "-p", port, ...args], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  stdio: "inherit",
});

// Forward stop signals and exit only when Next has exited, so the port is free
// by the time this process is gone (Ctrl-C already reaches the whole group).
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    if (child.exitCode === null && child.signalCode === null) child.kill(signal);
  });
}
child.on("error", (err) => fail(`cannot start Next: ${err.message}`));
child.on("exit", (code, signal) => {
  if (!signal) process.exit(code ?? 1);
  // Re-raise so the parent sees the same signal; drop our forwarder first or it would swallow it.
  process.removeAllListeners(signal);
  process.kill(process.pid, signal);
});
