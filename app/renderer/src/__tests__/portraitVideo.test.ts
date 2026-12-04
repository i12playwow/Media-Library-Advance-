// @vitest-environment node
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const { isPortrait, findPortraitMovies } = require("../../../services/portraitVideo.cjs") as {
  isPortrait: (width: number | null | undefined, height: number | null | undefined) => boolean;
  findPortraitMovies: (options: {
    database: { listMovies: (options: object) => Array<{ id: string; sourcePath: string }> };
    probeVideoFile: (file: string) => Promise<{ valid: boolean; width?: number | null; height?: number | null }>;
    includeGentle?: boolean;
    concurrency?: number;
  }) => Promise<{ ids: string[]; total: number; probed: number; missing: number; unreadable: number }>;
};

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "mla-plus-portrait-"));
});

afterEach(async () => {
  await fs.rm(tempRoot, { recursive: true, force: true });
});

describe("isPortrait", () => {
  it("accepts only videos whose height exceeds their width", () => {
    expect(isPortrait(1080, 1920)).toBe(true);
    expect(isPortrait(1920, 1080)).toBe(false);
    expect(isPortrait(1080, 1080)).toBe(false);
  });

  it("never treats unknown or invalid dimensions as portrait", () => {
    expect(isPortrait(null, 1920)).toBe(false);
    expect(isPortrait(1080, null)).toBe(false);
    expect(isPortrait(undefined, undefined)).toBe(false);
    expect(isPortrait(0, 1920)).toBe(false);
    expect(isPortrait(Number.NaN, 1920)).toBe(false);
  });
});

describe("findPortraitMovies", () => {
  async function video(name: string): Promise<string> {
    const file = path.join(tempRoot, name);
    await fs.writeFile(file, "fake video bytes");
    return file;
  }

  it("reports only portrait entries and never deletes anything", async () => {
    const vertical = await video("vertical.mp4");
    const horizontal = await video("horizontal.mp4");
    const database = {
      listMovies: vi.fn(() => [
        { id: "vertical-id", sourcePath: vertical },
        { id: "horizontal-id", sourcePath: horizontal },
        { id: "gone-id", sourcePath: path.join(tempRoot, "missing.mp4") }
      ]),
      deleteMovie: vi.fn()
    };
    const probeVideoFile = vi.fn(async (file: string) =>
      file === vertical
        ? { valid: true, width: 1080, height: 1920 }
        : { valid: true, width: 1920, height: 1080 }
    );

    const result = await findPortraitMovies({ database, probeVideoFile, concurrency: 2 });

    expect(result.ids).toEqual(["vertical-id"]);
    expect(result.probed).toBe(2);
    expect(result.missing).toBe(1);
    expect(result.total).toBe(3);
    expect(database.deleteMovie).not.toHaveBeenCalled();
    await expect(fs.access(vertical)).resolves.toBeUndefined();
    await expect(fs.access(horizontal)).resolves.toBeUndefined();
  });

  it("skips unreadable files instead of guessing their orientation", async () => {
    const broken = await video("broken.mp4");
    const database = {
      listMovies: () => [{ id: "broken-id", sourcePath: broken }]
    };
    const probeVideoFile = vi.fn(async () => ({ valid: false, reason: "probe failed" }));

    const result = await findPortraitMovies({ database, probeVideoFile });

    expect(result.ids).toEqual([]);
    expect(result.unreadable).toBe(0);
    expect(result.probed).toBe(1);
  });

  it("reports a probe exception as unreadable without failing the sweep", async () => {
    const broken = await video("exception.mp4");
    const database = {
      listMovies: () => [{ id: "broken-id", sourcePath: broken }]
    };
    const probeVideoFile = vi.fn(async () => {
      throw new Error("ffprobe crashed");
    });

    const result = await findPortraitMovies({ database, probeVideoFile });

    expect(result.ids).toEqual([]);
    expect(result.unreadable).toBe(1);
    expect(result.probed).toBe(0);
  });
});
