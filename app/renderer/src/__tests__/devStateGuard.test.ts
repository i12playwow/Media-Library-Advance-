// @vitest-environment node
import net from "node:net";
import { createRequire } from "node:module";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterAll, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);

const { detectDev, portInUse, devProcesses, DEV_PORT, DEV_HOST } = require(
  "../../../../scripts/lib/dev-state.cjs"
) as {
  detectDev: () => Promise<{ running: boolean; byPort: boolean; processes: string[]; port: number }>;
  portInUse: (port?: number, host?: string, timeoutMs?: number) => Promise<boolean>;
  devProcesses: (repoRoot?: string) => string[];
  DEV_PORT: number;
  DEV_HOST: string;
};

const repoRoot = path.resolve(__dirname, "..", "..", "..", "..");
const guardPath = path.join(repoRoot, "scripts", "guard-dev-not-running.cjs");

// Holding DEV_PORT is how a test fabricates the "dev is running" condition
// without launching Electron: dev.cjs pins 5173 with --strictPort, so a
// listener on 127.0.0.1:5173 is the exact tell dev-state looks for.
let heldPort = false;
let holder: net.Server | null = null;

async function holdDevPort(): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false)); // port already held (dev itself is running)
    server.listen(DEV_PORT, DEV_HOST, () => {
      holder = server;
      heldPort = true;
      resolve(true);
    });
  });
}

afterAll(() => {
  holder?.close();
});

function runGuard(args: string[] = []) {
  return spawnSync(process.execPath, [guardPath, ...args], {
    encoding: "utf8",
    timeout: 60000,
    windowsHide: true,
  });
}

describe("dev-state / the pretest dev guard (docs/testing.md rule 3b)", () => {
  it("portInUse tells a held port from a free one", async () => {
    expect(DEV_PORT).toBe(5173);
    expect(DEV_HOST).toBe("127.0.0.1");

    const free = await portInUse(await freeEphemeralPort());
    expect(free, "a just-freed port reads as not in use").toBe(false);

    const held = await holdDevPort();
    if (!held) {
      // dev itself (or a straggler) owns 5173 right now — the held case is
      // proven by the probe instead of by our own listener.
      expect(await portInUse(), "an externally held 5173 reads as in use").toBe(true);
      return;
    }
    expect(await portInUse(), "the test's own listener on 5173 reads as in use").toBe(true);
  });

  it("detectDev reports running when the dev port is held, and matches reality otherwise", async () => {
    const held = await holdDevPort();
    const state = await detectDev();
    if (held) {
      expect(state.running, "a held dev port means dev detection fires").toBe(true);
      expect(state.byPort).toBe(true);
    } else {
      // Port taken by something else: detection must still agree with itself.
      expect(state.running).toBe(state.byPort || state.processes.length > 0);
    }
    expect(state.port).toBe(DEV_PORT);
  }, 30000);

  it("devProcesses returns pid|name evidence without throwing", () => {
    const processes = devProcesses();
    expect(Array.isArray(processes)).toBe(true);
    for (const entry of processes) {
      expect(entry, "each entry is 'pid|name'").toMatch(/^\d+\|.+$/);
    }
  }, 30000);

  it("the guard is advisory by default: exit 0 no matter what dev is doing", () => {
    // The core contract: a warning must never fail the suite — even when dev
    // IS running (the advice prints, the exit code stays green).
    const run = runGuard();
    expect(run.status, `guard stderr: ${run.stderr}`).toBe(0);
  }, 60000);

  it("--strict mirrors detectDev's verdict: held port → 1, quiet machine → 0", async () => {
    const state = await detectDev();
    const run = runGuard(["--strict"]);
    expect(run.status, `strict guard must mirror detectDev (${JSON.stringify(state)})`).toBe(
      state.running ? 1 : 0
    );
    if (state.running) {
      // The advice names the conflict and both resolutions.
      const out = `${run.stderr}`;
      expect(out).toContain("guard-dev-not-running");
      expect(out).toContain("rebuild:node");
      expect(out).toContain("ensure:abi");
    }
  }, 60000);

  it("holding the dev port makes --strict fatal even with no real dev process", async () => {
    const held = await holdDevPort();
    if (!held) return; // externally held — the mirror test above covered it
    expect(runGuard(["--strict"]).status, "a held 5173 is enough evidence for strict").toBe(1);
  });
});

// Free an ephemeral port (bind 0, read the assigned port, release) so the
// false-case probe targets a port this process just proved bindable.
function freeEphemeralPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address && typeof address === "object") {
        const { port } = address;
        server.close(() => resolve(port));
      } else {
        server.close(() => reject(new Error("no ephemeral port")));
      }
    });
  });
}
