import type { ChildProcess } from "node:child_process";

/**
 * Central registry of long-running child processes spawned by the app
 * (Whisper/FWXXL transcription, ffmpeg MP4 conversion). Every process is
 * registered on spawn and unregistered on exit. When the app quits,
 * `killAllChildProcesses()` terminates anything still alive so closing
 * MLA+ never leaves orphaned binaries running in the background.
 */
const activeChildren = new Set<ChildProcess>();

export function trackChildProcess<T extends ChildProcess>(child: T): T {
  activeChildren.add(child);
  child.once("exit", () => activeChildren.delete(child));
  child.once("error", () => activeChildren.delete(child));
  return child;
}

export function killAllChildProcesses(): void {
  for (const child of activeChildren) {
    try {
      if (!child.killed) child.kill("SIGTERM");
    } catch {
      // Best-effort — the process may already be gone.
    }
  }
  activeChildren.clear();
}

/** True when any tracked child is still running. */
export function hasActiveChildProcesses(): boolean {
  return activeChildren.size > 0;
}
