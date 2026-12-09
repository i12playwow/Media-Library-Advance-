// @vitest-environment node
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);

type Probe = { valid: boolean; width?: number; height?: number; reason?: string };
type Validation = { ok: boolean; status?: string; reason?: string };

type ScanResult = {
  imported: number;
  skipped: number;
  invalidFiles: Array<{ path: string; reason: string; status: string }>;
};

type ScanOptions = {
  roots: string[];
  skipPortraitVideos?: boolean;
  validateComplete?: boolean;
  mode?: "normal" | "gentle";
  cancelToken: { cancelled: boolean };
  validateCompleteFile?: (file: string, options: object) => Promise<Validation>;
  probeFile?: (file: string) => Promise<Probe>;
};

const { scanWholeSystem } = require("../../../services/wholeSystemScan.cjs") as {
  scanWholeSystem: (database: unknown, options: ScanOptions) => Promise<ScanResult>;
};

// Every fixture needs a recognisable movie code: the scanner runs with
// javOnly on by default and would drop a plain "vertical.mp4" before the
// portrait check ever runs.
const PORTRAIT = "ABC-101.mp4";
const LANDSCAPE = "ABC-102.mp4";

let root: string;

function fakeDatabase() {
  let nextId = 0;
  return {
    findMovieIdBySourcePath: () => null,
    getMovie: () => null,
    listMovies: () => [],
    createMovieId: () => `movie-${++nextId}`,
    upsertMovie: vi.fn(),
    upsertSubtitle: vi.fn(),
    deleteMovie: vi.fn(),
    getScanImportHistory: () => [],
    saveScanImportHistory: vi.fn()
  };
}

async function seed(names: string[]): Promise<void> {
  for (const name of names) await fs.writeFile(path.join(root, name), "fake video bytes");
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "mla-plus-portrait-scan-"));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe("scanWholeSystem portrait filtering", () => {
  it("passes skipPortrait to the complete-video check so portrait files never import", async () => {
    await seed([PORTRAIT, LANDSCAPE]);
    const validateCompleteFile = vi.fn(async (file: string) =>
      file.endsWith(PORTRAIT)
        ? { ok: false, status: "portrait", reason: "Portrait video (1080x1920) — skipped" }
        : { ok: true }
    );

    const database = fakeDatabase();
    const result = await scanWholeSystem(database, {
      roots: [root],
      skipPortraitVideos: true,
      validateComplete: true,
      mode: "normal",
      cancelToken: { cancelled: false },
      validateCompleteFile
    });

    expect(validateCompleteFile).toHaveBeenCalledWith(
      expect.stringContaining(PORTRAIT),
      expect.objectContaining({ skipPortrait: true })
    );
    expect(database.upsertMovie).toHaveBeenCalledTimes(1);
    expect(database.upsertMovie.mock.calls[0][0].sourcePath).toContain(LANDSCAPE);
    expect(result.imported).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.invalidFiles[0].status).toBe("portrait");
  });

  it("does not ask for the portrait check when the option is off", async () => {
    await seed([PORTRAIT]);
    const validateCompleteFile = vi.fn(async () => ({ ok: true }));

    const database = fakeDatabase();
    await scanWholeSystem(database, {
      roots: [root],
      skipPortraitVideos: false,
      validateComplete: true,
      mode: "normal",
      cancelToken: { cancelled: false },
      validateCompleteFile
    });

    expect(validateCompleteFile).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ skipPortrait: false })
    );
    expect(database.upsertMovie).toHaveBeenCalledTimes(1);
  });

  it("probes orientation itself when the complete-video check is off", async () => {
    await seed([PORTRAIT, LANDSCAPE]);
    const probeFile = vi.fn(async (file: string) =>
      file.endsWith(PORTRAIT)
        ? { valid: true, width: 1080, height: 1920 }
        : { valid: true, width: 1920, height: 1080 }
    );
    const validateCompleteFile = vi.fn(async () => ({ ok: true }));

    const database = fakeDatabase();
    const result = await scanWholeSystem(database, {
      roots: [root],
      skipPortraitVideos: true,
      validateComplete: false,
      mode: "normal",
      cancelToken: { cancelled: false },
      validateCompleteFile,
      probeFile
    });

    expect(validateCompleteFile).not.toHaveBeenCalled();
    expect(database.upsertMovie).toHaveBeenCalledTimes(1);
    expect(database.upsertMovie.mock.calls[0][0].sourcePath).toContain(LANDSCAPE);
    expect(result.skipped).toBe(1);
    expect(result.invalidFiles[0].status).toBe("portrait");
  });

  it("keeps a file when the orientation probe fails", async () => {
    await seed([PORTRAIT]);
    const probeFile = vi.fn(async () => ({ valid: false, reason: "probe failed" }));

    const database = fakeDatabase();
    const result = await scanWholeSystem(database, {
      roots: [root],
      skipPortraitVideos: true,
      validateComplete: false,
      mode: "normal",
      cancelToken: { cancelled: false },
      probeFile
    });

    expect(database.upsertMovie).toHaveBeenCalledTimes(1);
    expect(result.imported).toBe(1);
    expect(result.invalidFiles).toHaveLength(0);
  });
});
