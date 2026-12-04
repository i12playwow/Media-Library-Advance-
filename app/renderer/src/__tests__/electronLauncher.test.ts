// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const rootDir = path.resolve(__dirname, "../../../..");
const launcherPath = path.join(rootDir, "scripts", "dev.cjs");
const source = fs.readFileSync(launcherPath, "utf8");
const electronPath = path.join(rootDir, "node_modules", "electron", "dist", "electron");

function fakeChild() {
  const child = Object.assign(new EventEmitter(), { killed: false, kill: vi.fn() });
  child.kill.mockImplementation(() => {
    child.killed = true;
    return true;
  });
  return child;
}

async function launch(argv = ["--start"]) {
  const env = {
    ELECTRON_RUN_AS_NODE: "1",
    ELECTRON_NO_ATTACH_CONSOLE: "1",
    NODE_OPTIONS: "--require ./host-hook.cjs",
    ELECTRON_RENDERER_URL: "http://stale-server.invalid:5173",
    MLA_USER_DATA_DIR: path.join(rootDir, "diagnostics", "launcher-test-profile"),
    NODE_ENV: "production",
    PATH: "inherited-path"
  };
  const parent = Object.assign(new EventEmitter(), {
    argv: [process.execPath, launcherPath, ...argv],
    env,
    platform: process.platform,
    exit: vi.fn()
  });
  const children: ReturnType<typeof fakeChild>[] = [];
  const spawn = vi.fn((_command: string, _args: string[], _options: {
    cwd: string;
    env: Record<string, string>;
    shell: boolean;
    stdio: string;
  }) => {
    const child = fakeChild();
    children.push(child);
    return child;
  });
  const spawnSync = vi.fn(() => ({ status: 0 }));
  const connect = vi.fn(() => {
    const socket = Object.assign(new EventEmitter(), { end: vi.fn(), destroy: vi.fn() });
    queueMicrotask(() => socket.emit("connect"));
    return socket;
  });
  const error = vi.fn();
  const modules: Record<string, unknown> = {
    "node:net": { connect },
    "node:path": path,
    "node:child_process": { spawn, spawnSync },
    electron: electronPath
  };
  vm.runInNewContext(source, {
    __dirname: path.dirname(launcherPath),
    require: (name: string) => {
      if (!(name in modules)) throw new Error(`Unexpected module: ${name}`);
      return modules[name];
    },
    process: parent,
    console: { error },
    setTimeout
  }, { filename: launcherPath });
  // Let the dev server connection and async main continuation complete.
  await new Promise<void>((resolve) => setImmediate(resolve));
  return { parent, children, spawn, spawnSync, connect, error };
}

describe("Electron desktop launcher", () => {
  it("starts the prebuilt app with an isolated desktop environment and forwards arguments", async () => {
    const result = await launch(["--start", "--remote-debugging-port=0"]);
    expect(result.spawnSync).not.toHaveBeenCalled();
    expect(result.connect).not.toHaveBeenCalled();
    expect(result.spawn).toHaveBeenCalledTimes(1);
    const [command, args, options] = result.spawn.mock.calls[0];
    expect(command).toBe(electronPath);
    expect(args).toEqual([rootDir, "--remote-debugging-port=0"]);
    expect(options).toMatchObject({ cwd: rootDir, shell: false, stdio: "inherit" });
    for (const key of ["ELECTRON_RUN_AS_NODE", "ELECTRON_NO_ATTACH_CONSOLE", "NODE_OPTIONS", "ELECTRON_RENDERER_URL"]) {
      expect(options.env).not.toHaveProperty(key);
    }
    expect(options.env).toMatchObject({
      MLA_USER_DATA_DIR: result.parent.env.MLA_USER_DATA_DIR,
      NODE_ENV: "production",
      PATH: "inherited-path"
    });
    expect(result.parent.env.ELECTRON_RUN_AS_NODE).toBe("1");
    expect(result.parent.env.NODE_OPTIONS).toBe("--require ./host-hook.cjs");
    expect(result.parent.env.ELECTRON_RENDERER_URL).toBe("http://stale-server.invalid:5173");
  });

  it("keeps Node tooling settings while giving dev Electron its local renderer URL", async () => {
    const result = await launch([]);
    expect(result.spawnSync).toHaveBeenCalledTimes(1);
    expect(result.connect).toHaveBeenCalledWith(5173, "127.0.0.1");
    expect(result.spawn).toHaveBeenCalledTimes(3);
    for (const [, , options] of result.spawn.mock.calls.slice(0, 2)) {
      expect(options.env).toMatchObject({
        NODE_ENV: "development",
        NODE_OPTIONS: "--require ./host-hook.cjs",
        ELECTRON_RUN_AS_NODE: "1"
      });
    }
    const [command, args, options] = result.spawn.mock.calls[2];
    expect(command).toBe(electronPath);
    expect(args).toEqual([rootDir]);
    expect(options.env).toMatchObject({
      NODE_ENV: "development",
      ELECTRON_RENDERER_URL: "http://127.0.0.1:5173"
    });
    expect(options.env).not.toHaveProperty("ELECTRON_RUN_AS_NODE");
    expect(options.env).not.toHaveProperty("NODE_OPTIONS");
  });

  it.each([0, 7, null])("propagates Electron exit status %s", async (code) => {
    const result = await launch();
    result.children[0].emit("exit", code, code === null ? "SIGTERM" : null);
    expect(result.parent.exit).toHaveBeenCalledWith(code ?? 1);
  });

  it("reports a failed Electron spawn with a nonzero exit", async () => {
    const result = await launch();
    result.children[0].emit("error", new Error("Electron executable is unavailable"));
    expect(result.error).toHaveBeenCalledWith("Electron executable is unavailable");
    expect(result.parent.exit).toHaveBeenCalledWith(1);
  });

  it("stops both dev watchers when Electron fails", async () => {
    const result = await launch([]);
    result.children[2].emit("error", new Error("Electron launch failed"));
    expect(result.children[0].kill).toHaveBeenCalledTimes(1);
    expect(result.children[1].kill).toHaveBeenCalledTimes(1);
    expect(result.parent.exit).toHaveBeenCalledWith(1);
  });

  it("forwards launcher shutdown to the desktop child", async () => {
    const result = await launch();
    result.parent.emit("SIGTERM");
    expect(result.children[0].kill).toHaveBeenCalledTimes(1);
    expect(result.parent.exit).toHaveBeenCalledWith(0);
  });
});
