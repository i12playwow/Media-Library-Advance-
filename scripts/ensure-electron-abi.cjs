"use strict";

// scripts/ensure-electron-abi.cjs — the `dev` preflight guard (package.json:
// predev).
//
// `npm run dev` always launches Electron, so it always needs the Electron-ABI
// binding. Running the unit suite leaves Node-ABI behind (npm test's pretest
// expects it), and an interrupted install can leave a third state entirely.
// Without this guard `npm run dev` fails inside the main process with an
// opaque NODE_MODULE_VERSION error that mentions neither ABI nor the fix.
//
// Asymmetric on purpose, exactly like pretest:e2e (docs/testing.md rule 3):
// `pretest` stays a pure gate, while an Electron-facing entrypoint is allowed
// to heal, because it can never run without the Electron ABI. The heal is
// CONDITIONAL: the binding is probed first and is only rebuilt when it is not
// already known to be the Electron ABI, so a correct tree pays one fast load
// and no rebuild.
//
// Exit 0 = ready for Electron (rebuilt, or already correct, or the Electron
// runtime cannot prove it here and the existing state is left as-is).

const {
  getVersions,
  electronRuntimePresent,
  getElectronAbi,
  runNpm,
} = require("./lib/abi-state.cjs");

// The probe runs in a CHILD process, never in this one. probeBinding() does a
// real require() of better_sqlite3.node, which maps the file into this process
// for its whole lifetime; on Windows the rebuild that follows then cannot
// replace it and electron-builder fails with a cryptic install error. This is
// the same hazard docs/testing.md documents for the drill, and the same fix:
// keep post-rebuild verdicts — and anything that maps the binding — in child
// processes.
function probeInChild() {
  const res = runNpm(["run", "diagnose:abi"], 120000, { stdio: "pipe" });
  const output = res.output || "";
  if (/state: Electron-ABI binding \(NODE_MODULE_VERSION (\d+)\)/.test(output)) {
    return { kind: "electron", abi: output.match(/state: Electron-ABI binding \(NODE_MODULE_VERSION (\d+)\)/)[1] };
  }
  const nodeReady = /state: Node-ABI ready/.test(output);
  if (nodeReady) return { kind: "node", abi: String(process.versions.modules) };
  const broken = output.match(/state: broken binding \(NODE_MODULE_VERSION (\d+)\)/);
  if (broken) return { kind: "abi", abi: broken[1] };
  return { kind: "unknown" };
}

const { electron } = getVersions();
const electronAbi = getElectronAbi(electron);
const probe = probeInChild();

function rebuild() {
  process.stdout.write("ensure-electron-abi: rebuilding better-sqlite3 for Electron...\n");
  const res = runNpm(["run", "rebuild:electron"], 600000, { stdio: "inherit" });
  if (res.status !== 0) {
    process.stderr.write(
      `ensure-electron-abi: rebuild:electron failed (exit ${res.status ?? "signal"}). ` +
        "Run `npm run doctor` to diagnose the toolchain.\n"
    );
    process.exit(res.status ?? 1);
  }
}

// Electron and Node ABIs can coincide on exotic version pairs; comparing the
// reported ABI to the expected one is the only check that stays honest then.
const alreadyElectron = probe.kind === "electron" && (!electronAbi || probe.abi === electronAbi);

if (!electronRuntimePresent()) {
  process.stdout.write(
    "ensure-electron-abi: Electron runtime not installed, so the ABI cannot be proven here; " +
      "leaving the binding untouched (run `npm run test:e2e` to install and probe the runtime).\n"
  );
  process.exit(0);
}

if (alreadyElectron) {
  // The common case after a packaged run or a successful dev start: nothing
  // to do, and no rebuild cost paid on every dev restart.
  process.stdout.write(
    `ensure-electron-abi: binding is already Electron-ABI (NODE_MODULE_VERSION ${probe.abi}).\n`
  );
  process.exit(0);
}

if (probe.kind === "node") {
  process.stdout.write(
    `ensure-electron-abi: binding is Node-ABI (NODE_MODULE_VERSION ${probe.abi}); ` +
      `dev needs Electron-ABI${electronAbi ? ` ${electronAbi}` : ""}.\n`
  );
} else if (probe.kind === "abi") {
  process.stdout.write(
    `ensure-electron-abi: binding has NODE_MODULE_VERSION ${probe.abi}, ` +
      `dev needs ${electronAbi ?? "the Electron ABI"}.\n`
  );
} else {
  process.stdout.write("ensure-electron-abi: binding state could not be read; rebuilding to be safe.\n");
}

rebuild();
process.exit(0);
