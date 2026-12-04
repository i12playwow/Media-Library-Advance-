const net = require("node:net");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");

const rootDir = path.resolve(__dirname, "..");
const binDir = path.join(rootDir, "node_modules", ".bin");
const isWindows = process.platform === "win32";

// Node >= 18.20 / 20.12 / 22 refuses to spawn .cmd/.bat shims with
// shell:false (CVE-2024-27980), so on Windows every npm .bin shim needs
// shell:true. Node resolves the shim through cmd.exe; args stay literal.
function bin(name) {
  return path.join(binDir, `${name}${isWindows ? ".cmd" : ""}`);
}

function run(command, args, extraEnv = {}) {
  return spawn(command, args, {
    cwd: rootDir,
    env: {
      ...process.env,
      NODE_ENV: "development",
      ...extraEnv
    },
    shell: isWindows,
    stdio: "inherit"
  });
}

function waitForPort(host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;

    const probe = () => {
      const socket = net.connect(port, host);

      socket.once("connect", () => {
        socket.end();
        resolve();
      });

      socket.once("error", () => {
        socket.destroy();
        if (Date.now() >= deadline) {
          reject(new Error(`Timed out waiting for ${host}:${port}`));
          return;
        }

        setTimeout(probe, 250);
      });
    };

    probe();
  });
}

function shutdown(children, code = 0) {
  for (const child of children) {
    if (!child.killed) {
      child.kill();
    }
  }

  process.exit(code);
}

async function main() {
  const startOnly = process.argv.includes("--start");
  const children = [];
  let exiting = false;

  const watch = (child) => {
    children.push(child);
    child.on("error", (error) => {
      if (!exiting) {
        exiting = true;
        console.error(error.message);
        shutdown(children.filter((other) => other !== child), 1);
      }
    });
    child.on("exit", (code) => {
      if (!exiting) {
        exiting = true;
        shutdown(children.filter((other) => other !== child), code ?? 1);
      }
    });
  };

  const stop = () => {
    if (exiting) return;
    exiting = true;
    shutdown(children, 0);
  };

  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  // npm start launches the prebuilt app; only npm run dev needs build/watch.
  if (!startOnly) {
    const initialBuild = spawnSync(bin("tsc"), ["-b"], {
      cwd: rootDir,
      env: {
        ...process.env,
        NODE_ENV: "development"
      },
      shell: isWindows,
      stdio: "inherit"
    });

    if (initialBuild.error) throw initialBuild.error;
    if (initialBuild.status !== 0) {
      process.exit(initialBuild.status ?? 1);
    }

    watch(run(bin("tsc"), ["-b", "--watch", "--preserveWatchOutput"]));
    watch(run(bin("vite"), ["--host", "127.0.0.1", "--port", "5173", "--strictPort"]));
    await waitForPort("127.0.0.1", 5173, 30000);
  }

  // IDEs/agent hosts may force Electron into Node mode or inject Node hooks.
  // Strip those only from the desktop child; Node build tools keep their env.
  const electronEnv = { ...process.env };
  delete electronEnv.ELECTRON_RUN_AS_NODE;
  delete electronEnv.ELECTRON_NO_ATTACH_CONSOLE;
  delete electronEnv.NODE_OPTIONS;
  if (startOnly) {
    delete electronEnv.ELECTRON_RENDERER_URL;
  } else {
    electronEnv.NODE_ENV = "development";
    electronEnv.ELECTRON_RENDERER_URL = "http://127.0.0.1:5173";
  }

  // Resolve the executable directly so Windows needs no shell or .cmd shim.
  watch(spawn(require("electron"), [rootDir, ...process.argv.slice(2).filter((arg) => arg !== "--start")], {
    cwd: rootDir,
    env: electronEnv,
    shell: false,
    stdio: "inherit"
  }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
