"use strict";

// scripts/lib/dev-state.cjs — "is `npm run dev` running right now?"
//
// The two suites need opposite ABIs against ONE physical file
// (node_modules/better-sqlite3/build/Release/better_sqlite3.node), so a running
// dev process and the database integration tests cannot coexist: dev holds the
// Electron-ABI binding, the tests need the Node-ABI one.
//
// The previous symptom was opaque — `npm test` failed deep inside
// better-sqlite3 with NODE_MODULE_VERSION 145 vs 127, naming neither dev nor
// the fix. This module gives the guards a way to say "dev is holding the
// binding" out loud.
//
// It is READ-ONLY: it inspects listening sockets and process command lines,
// never stops anything.

const net = require("node:net");
const { spawnSync } = require("node:child_process");
const { REPO_ROOT } = require("./abi-state.cjs");

// dev.cjs runs vite with `--strictPort`, so this exact port is the tell.
const DEV_PORT = 5173;
const DEV_HOST = "127.0.0.1";

function portInUse(port = DEV_PORT, host = DEV_HOST, timeoutMs = 400) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    let settled = false;
    const finish = (inUse) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(inUse);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

// Extra signal: processes whose command line mentions this repo and a dev-only
// marker. Conservative by design — it only *adds* evidence, it never decides
// on its own that dev is absent.
//
// The filter runs in Node rather than inside PowerShell so the script stays a
// single quoted-free statement: nested quoting inside spawnSync's argument was
// what silently produced an empty list the first time round.
function devProcesses(repoRoot = REPO_ROOT) {
  if (process.platform !== "win32") return [];
  const res = spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "Get-CimInstance Win32_Process -Filter \"Name='node.exe' OR Name='electron.exe'\" -ErrorAction SilentlyContinue | ForEach-Object { $_.ProcessId.ToString() + '|' + $_.Name + '|' + $_.CommandLine }",
    ],
    { encoding: "utf8", timeout: 15000, shell: false }
  );
  if (res.status !== 0 || !res.stdout) return [];

  const repo = repoRoot.toLowerCase();
  return res.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [pid, name, ...rest] = line.split("|");
      const command = rest.join("|").toLowerCase();
      return { pid, name, command };
    })
    .filter((proc) => proc.command.includes(repo))
    // tsc --watch alone is a build tool, not the dev app; vite and the electron
    // main binary are what actually hold the binding.
    .filter((proc) => /vite|dev\.cjs/.test(proc.command) || (proc.name === "electron.exe" && !/--type=/.test(proc.command)))
    .map((proc) => `${proc.pid}|${proc.name}`);
}

// Returns { running, byPort, processes }. `running` is true when either signal
// fires; `byPort` alone is enough (dev.cjs pins 5173 with --strictPort).
async function detectDev() {
  const byPort = await portInUse();
  const processes = devProcesses();
  return { running: byPort || processes.length > 0, byPort, processes, port: DEV_PORT };
}

module.exports = { detectDev, portInUse, devProcesses, DEV_PORT, DEV_HOST, REPO_ROOT };
