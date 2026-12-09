"use strict";

// scripts/guard-dev-not-running.cjs — the `pretest` advisory guard.
//
// Why this exists: dev and the database integration tests need OPPOSITE ABIs
// against one physical better_sqlite3.node. With `npm run dev` up, `npm test`
// fails deep inside better-sqlite3 with "NODE_MODULE_VERSION 145 ... requires
// 127" — a message that names neither dev nor the fix, and that reads like a
// broken install rather than a live conflict.
//
// This guard turns that into one sentence at the top of the run. It is
// PURE, like the rest of `pretest` (docs/testing.md rule 3): it detects and
// reports, it never stops a process and never rebuilds a binding. Deciding
// what to do stays with the operator.
//
// Exit codes:
//   0 — dev is not running, or the caller asked only for a warning
//   1 — dev is running and the caller made that fatal (--strict)
//
// Default is non-fatal so a CI or headless machine with an unrelated service
// on 5173 degrades to a warning instead of a blocked suite.

const { detectDev } = require("./lib/dev-state.cjs");

async function main() {
  const strict = process.argv.includes("--strict");
  const state = await detectDev();

  if (!state.running) {
    process.exit(0);
  }

  const evidence = [];
  if (state.byPort) evidence.push(`port ${state.port} is listening`);
  if (state.processes.length > 0) evidence.push(`pids ${state.processes.join(", ")}`);

  const lines = [
    "guard-dev-not-running: `npm run dev` appears to be running " + `(${evidence.join("; ")}).`,
    "",
    "  Why this matters: dev holds the Electron-ABI better-sqlite3 binding, and the",
    "  database integration tests need the Node-ABI one. They share ONE file on disk,",
    "  so the tests would fail with NODE_MODULE_VERSION 145 vs 127 — not a broken",
    "  install, just a live conflict.",
    "",
    "  To run the suite anyway, stop dev first (Ctrl+C in its terminal), then:",
    "    npm run rebuild:node && npm test",
    "  and afterwards hand the binding back to the app with:",
    "    npm run ensure:abi",
    "",
    "  (An orphaned vite can outlive the npm parent and keep the port: if a restart",
    "  reports `Port 5173 is already in use`, find it with `netstat -ano | findstr 5173`.)",
  ].join("\n");

  if (strict) {
    process.stderr.write(`${lines}\n`);
    process.exit(1);
  }

  // Advisory only: a warning on the green path must not fail the suite.
  process.stderr.write(`${lines}\n\n  Continuing anyway — the ABI gate will report the real state.\n`);
  process.exit(0);
}

main().catch((error) => {
  // A guard that cannot inspect the machine must not block the suite.
  process.stderr.write(
    `guard-dev-not-running: could not inspect the machine (${error && error.message ? error.message : error}); continuing.\n`
  );
  process.exit(0);
});
