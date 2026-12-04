import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The backup service is plain CommonJS (like the other `require`d services),
// so the test drives it exactly the way main.ts does: a fake database with
// the two methods the service uses, and real files in a temp directory.
const { createLibraryBackup, planReleaseFolder } = require("../../../services/libraryBackup.cjs") as {
  createLibraryBackup: (options: {
    resolveDatabase: () => unknown;
    isGentleUnlocked: () => boolean;
    onProgress?: (progress: unknown) => void;
  }) => {
    run: (request: { destination?: string; movieIds?: string[] }) => Promise<{
      ok: boolean;
      cancelled: boolean;
      total: number;
      copied: number;
      skipped: number;
      missing: number;
      failed: Array<{ id: string; error: string }>;
      destination: string | null;
      message: string;
    }>;
    summary: (movieIds?: string[]) => { total: number; gentleUnlocked: boolean };
    cancel: () => void;
  };
  planReleaseFolder: (root: string, movie: { sourcePath: string; folderPath: string }) => string;
};

let root: string;
let library: string;
let target: string;

function movieFor(fileName: string, overrides: Record<string, unknown> = {}) {
  const folder = path.join(library, path.parse(fileName).name);
  const sourcePath = path.join(folder, fileName);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(sourcePath, `video:${fileName}`);
  return {
    id: path.basename(fileName),
    title: path.parse(fileName).name,
    displayName: null,
    sourcePath,
    folderPath: folder,
    libraryMode: "normal",
    subtitles: [],
    ...overrides
  };
}

function fakeDatabase(movies: Array<Record<string, unknown>>, roots: { normal: string[]; gentle: string[] } = { normal: [], gentle: [] }) {
  const byId = new Map(movies.map((movie) => [movie.id as string, movie]));
  return {
    getMovie: (id: string) => byId.get(id) ?? null,
    listMovies: () => movies,
    getRoots: () => roots
  };
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "mla-backup-"));
  library = path.join(root, "library");
  target = path.join(root, "backup");
  fs.mkdirSync(library, { recursive: true });
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("library backup", () => {
  it("copies each movie and its subtitle + nfo sidecars into its own subfolder", async () => {
    const movie = movieFor("ABC-123.mp4");
    const subtitles = path.join(movie.folderPath, "ABC-123.en.srt");
    const nfo = path.join(movie.folderPath, "ABC-123.nfo");
    fs.writeFileSync(subtitles, "subtitle");
    fs.writeFileSync(nfo, "<movie/>");
    movie.subtitles = [{ id: "s1", language: "en", path: subtitles }];

    const backup = createLibraryBackup({ resolveDatabase: () => fakeDatabase([movie]), isGentleUnlocked: () => true });
    const result = await backup.run({ destination: target });

    expect(result.ok).toBe(true);
    expect(result.copied).toBe(1);
    expect(fs.readFileSync(path.join(target, "ABC-123", "ABC-123.mp4"), "utf8")).toBe("video:ABC-123.mp4");
    expect(fs.readFileSync(path.join(target, "ABC-123", "ABC-123.en.srt"), "utf8")).toBe("subtitle");
    expect(fs.readFileSync(path.join(target, "ABC-123", "ABC-123.nfo"), "utf8")).toBe("<movie/>");
  });

  it("re-running skips already complete copies and copies only what is missing", async () => {
    const first = movieFor("AAA-001.mp4");
    const second = movieFor("BBB-002.mp4");
    const backup = createLibraryBackup({ resolveDatabase: () => fakeDatabase([first, second]), isGentleUnlocked: () => true });

    const initial = await backup.run({ destination: target });
    expect(initial.copied).toBe(2);

    const rerun = await backup.run({ destination: target });
    expect(rerun.copied).toBe(0);
    expect(rerun.skipped).toBe(2);

    // Losing one target file makes exactly that movie copy again.
    fs.rmSync(path.join(target, "BBB-002", "BBB-002.mp4"));
    const healed = await backup.run({ destination: target });
    expect(healed.copied).toBe(1);
    expect(healed.skipped).toBe(1);
    expect(fs.existsSync(path.join(target, "BBB-002", "BBB-002.mp4"))).toBe(true);
  });

  it("reports movies whose source file is gone instead of failing the run", async () => {
    const present = movieFor("CCC-003.mp4");
    const gone = movieFor("DDD-004.mp4");
    fs.rmSync(gone.sourcePath);

    const backup = createLibraryBackup({ resolveDatabase: () => fakeDatabase([present, gone]), isGentleUnlocked: () => true });
    const result = await backup.run({ destination: target });

    expect(result.ok).toBe(true);
    expect(result.copied).toBe(1);
    expect(result.missing).toBe(1);
  });

  it("refuses a destination inside a library root", async () => {
    const movie = movieFor("EEE-005.mp4");
    const backup = createLibraryBackup({
      resolveDatabase: () => fakeDatabase([movie], { normal: [library], gentle: [] }),
      isGentleUnlocked: () => true
    });
    const result = await backup.run({ destination: path.join(library, "backup") });

    expect(result.ok).toBe(false);
    expect(result.copied).toBe(0);
    expect(result.message).toMatch(/outside the library/i);
    expect(fs.existsSync(path.join(library, "backup"))).toBe(false);
  });

  it("refuses a destination that would contain the library", async () => {
    const movie = movieFor("EEE-006.mp4");
    const backup = createLibraryBackup({
      resolveDatabase: () => fakeDatabase([movie], { normal: [library], gentle: [] }),
      isGentleUnlocked: () => true
    });
    const result = await backup.run({ destination: root });

    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/outside the library/i);
  });

  it("refuses to run without a destination", async () => {
    const movie = movieFor("FFF-006.mp4");
    const backup = createLibraryBackup({ resolveDatabase: () => fakeDatabase([movie]), isGentleUnlocked: () => true });
    const result = await backup.run({});

    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/no backup folder/i);
  });

  it("stops on cancel and keeps the files already copied", async () => {
    const first = movieFor("GGG-007.mp4");
    const second = movieFor("HHH-008.mp4");
    let backup: ReturnType<typeof createLibraryBackup>;
    let cancelledAfterFirst = false;
    backup = createLibraryBackup({
      resolveDatabase: () => fakeDatabase([first, second]),
      isGentleUnlocked: () => true,
      onProgress: (progress) => {
        const update = progress as { processed: number; phase: string };
        if (update.phase === "copying" && update.processed === 1 && !cancelledAfterFirst) {
          cancelledAfterFirst = true;
          backup.cancel();
        }
      }
    });

    const result = await backup.run({ destination: target });
    expect(result.cancelled).toBe(true);
    expect(result.copied).toBe(1);
    expect(fs.existsSync(path.join(target, "GGG-007", "GGG-007.mp4"))).toBe(true);
    expect(fs.existsSync(path.join(target, "HHH-008", "HHH-008.mp4"))).toBe(false);
  });

  it("scopes the run to the supplied ids and reports the summary count", () => {
    const first = movieFor("III-009.mp4");
    const second = movieFor("JJJ-010.mp4");
    const database = fakeDatabase([first, second]);
    const backup = createLibraryBackup({ resolveDatabase: () => database, isGentleUnlocked: () => false });

    expect(backup.summary()).toEqual({ total: 2, gentleUnlocked: false });
    expect(backup.summary([first.id as string])).toEqual({ total: 1, gentleUnlocked: false });
  });

  it("writes a catalog-only manifest without copying any media", async () => {
    const movie = movieFor("KKK-011.mp4");
    const subtitles = path.join(movie.folderPath, "KKK-011.zh.srt");
    fs.writeFileSync(subtitles, "subs");
    movie.subtitles = [{ id: "s2", language: "zh", path: subtitles }];
    movie.displayName = "Custom name";

    const backup = createLibraryBackup({ resolveDatabase: () => fakeDatabase([movie]), isGentleUnlocked: () => false });
    const result = await backup.writeManifest({ destination: target });

    expect(result.ok).toBe(true);
    expect(result.movies).toBe(1);
    expect(result.path).toBe(path.join(target, "mla-library-manifest.json"));
    // Only the manifest exists — no video was copied.
    const entries = fs.readdirSync(target);
    expect(entries).toEqual(["mla-library-manifest.json"]);

    const manifest = JSON.parse(fs.readFileSync(result.path!, "utf8"));
    expect(manifest.count).toBe(1);
    expect(manifest.gentleUnlocked).toBe(false);
    expect(manifest.movies[0]).toMatchObject({
      title: "KKK-011",
      displayName: "Custom name",
      sourcePath: movie.sourcePath,
      libraryMode: "normal"
    });
    expect(manifest.movies[0].subtitles).toEqual([{ language: "zh", path: subtitles }]);
    // The manifest is orders of magnitude smaller than the media it describes.
    expect(result.bytes).toBeLessThan(4096);
  });

  it("sanitizes characters Windows rejects in a folder name", () => {
    const planned = planReleaseFolder(target, {
      sourcePath: path.join(library, "keep", "A:B?C.mp4"),
      folderPath: path.join(library, "keep")
    });
    expect(planned).toBe(path.join(target, "keep", "A_B_C"));
  });
});
