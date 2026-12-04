import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The snapshot service is plain CommonJS, driven the way main.ts drives it: a
// fake database exposing exportSnapshot/importSnapshot, and real files in a
// temp directory. The point of these tests is the contract the UI relies on —
// a written file can be inspected, restored, and refuses to load when damaged.
const { createCatalogSnapshot } = require("../../../services/catalogSnapshot.cjs") as {
  createCatalogSnapshot: (options: {
    resolveDatabase: () => unknown;
    isGentleUnlocked: () => boolean;
    isMovieAllowed?: (movie: { library_mode?: string }) => boolean;
  }) => {
    write: (request: { destination?: string; fileName?: string }) => Promise<{
      ok: boolean;
      path: string | null;
      bytes: number;
      movies: number;
      error: string | null;
    }>;
    inspect: (file: string) => Promise<{
      ok: boolean;
      error: string | null;
      summary: { movies: number; subtitles: number; gentleIncluded: boolean } | null;
    }>;
    restore: (request: { file: string }) => Promise<{
      ok: boolean;
      movies: number;
      subtitles: number;
      error: string | null;
      replaceScope?: "all" | "normal";
    }>;
    list: (folder: string) => Promise<Array<{ name: string; path: string; bytes: number }>>;
  };
};

function fakeDatabase(movies: Array<Record<string, unknown>>) {
  let stored = movies.map((movie) => ({ ...movie }));
  return {
    exportSnapshot: () => ({
      movies: stored,
      subtitles: stored.map((movie) => ({ id: `sub-${movie.id}`, movie_id: movie.id, language: "en", path: `/${movie.id}.srt` })),
      actressPhotos: [],
      actressGallery: [],
      actressProfiles: [],
      settings: { library_roots: '{"normal":[],"gentle":[]}' },
      strippedPosters: 1
    }),
    importSnapshot: (
      snapshot: { movies?: Array<Record<string, unknown>>; subtitles?: Array<Record<string, unknown>> },
      options?: { replaceScope?: "all" | "normal" }
    ) => {
      // Model the real import: "all" replaces everything, "normal" replaces
      // only Normal rows and must leave Gentle rows alone.
      const incoming = (snapshot.movies ?? []).map((movie) => ({ ...movie }));
      if (options?.replaceScope === "normal") {
        stored = [...stored.filter((movie) => movie.library_mode !== "normal"), ...incoming];
      } else {
        stored = incoming;
      }
      return { movies: stored.length, subtitles: (snapshot.subtitles ?? []).length };
    }
  };
}

const movies = [
  { id: "a", title: "Alpha", source_path: "/lib/a.mp4", library_mode: "normal", poster_url: null },
  { id: "b", title: "Beta", source_path: "/lib/b.mp4", library_mode: "normal", poster_url: null }
];

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "mla-snapshot-"));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("catalog snapshot", () => {
  it("writes a small file that can be inspected and restored", async () => {
    const database = fakeDatabase(movies);
    const service = createCatalogSnapshot({ resolveDatabase: () => database, isGentleUnlocked: () => false });

    const write = await service.write({ destination: dir });
    expect(write.ok).toBe(true);
    expect(write.movies).toBe(2);
    expect(fs.existsSync(write.path as string)).toBe(true);

    const inspect = await service.inspect(write.path as string);
    expect(inspect.ok).toBe(true);
    expect(inspect.summary?.movies).toBe(2);
    expect(inspect.summary?.gentleIncluded).toBe(false);

    const restore = await service.restore({ file: write.path as string });
    expect(restore).toMatchObject({ ok: true, movies: 2, subtitles: 2 });
  });

  it("drops Gentle rows when the session is locked", async () => {
    const mixed = [...movies, { id: "c", title: "Secret", source_path: "/lib/c.mp4", library_mode: "gentle", poster_url: null }];
    const database = fakeDatabase(mixed);
    const service = createCatalogSnapshot({
      resolveDatabase: () => database,
      isGentleUnlocked: () => false,
      isMovieAllowed: (movie) => movie.library_mode !== "gentle"
    });

    const write = await service.write({ destination: dir });
    expect(write.movies).toBe(2);
    const inspect = await service.inspect(write.path as string);
    expect(inspect.summary?.movies).toBe(2);
  });

  // Regression: a locked-session snapshot holds Normal rows only. Restoring
  // it must not delete the Gentle half of the library — that would turn
  // "restore my backup" into silent data loss.
  it("does not wipe Gentle rows when restoring a locked-session snapshot", async () => {
    const mixed = [...movies, { id: "c", title: "Secret", source_path: "/lib/c.mp4", library_mode: "gentle", poster_url: null }];
    const database = fakeDatabase(mixed);
    const locked = createCatalogSnapshot({
      resolveDatabase: () => database,
      isGentleUnlocked: () => false,
      isMovieAllowed: (movie) => movie.library_mode !== "gentle"
    });

    const write = await locked.write({ destination: dir });
    expect(write.movies).toBe(2);

    // Restore while the session is locked again.
    const restore = await locked.restore({ file: write.path as string });
    expect(restore.ok).toBe(true);
    expect(restore.replaceScope).toBe("normal");

    // The Gentle row survived; the two Normal rows came back from the file.
    const after = database.exportSnapshot().movies;
    expect(after.map((movie) => movie.id).sort()).toEqual(["a", "b", "c"]);
    expect(after.find((movie) => movie.id === "c")?.library_mode).toBe("gentle");
  });

  it("rejects a file that is not a snapshot", async () => {
    const service = createCatalogSnapshot({ resolveDatabase: () => fakeDatabase(movies), isGentleUnlocked: () => false });
    const junk = path.join(dir, "junk.json.gz");
    fs.writeFileSync(junk, "definitely not gzip");
    const inspect = await service.inspect(junk);
    expect(inspect.ok).toBe(false);
    expect(inspect.error).toBeTruthy();
  });

  it("rejects a truncated snapshot instead of loading half a library", async () => {
    const service = createCatalogSnapshot({ resolveDatabase: () => fakeDatabase(movies), isGentleUnlocked: () => false });
    const write = await service.write({ destination: dir });
    const full = fs.readFileSync(write.path as string);
    const cut = path.join(dir, "cut.json.gz");
    fs.writeFileSync(cut, full.subarray(0, Math.floor(full.length / 2)));

    const inspect = await service.inspect(cut);
    expect(inspect.ok).toBe(false);
    const restore = await service.restore({ file: cut });
    expect(restore.ok).toBe(false);
  });

  it("detects tampering with the payload", async () => {
    const zlib = require("node:zlib");
    const service = createCatalogSnapshot({ resolveDatabase: () => fakeDatabase(movies), isGentleUnlocked: () => false });
    const write = await service.write({ destination: dir });

    const raw = JSON.parse(zlib.gunzipSync(fs.readFileSync(write.path as string)).toString("utf8"));
    raw.counts.movies = 999;
    const tampered = path.join(dir, "tampered.json.gz");
    fs.writeFileSync(tampered, zlib.gzipSync(Buffer.from(JSON.stringify(raw))));

    const inspect = await service.inspect(tampered);
    expect(inspect.ok).toBe(false);
    expect(inspect.error).toContain("checksum");
  });

  it("lists snapshots newest first", async () => {
    const service = createCatalogSnapshot({ resolveDatabase: () => fakeDatabase(movies), isGentleUnlocked: () => false });
    await service.write({ destination: dir, fileName: "mla-catalog-2026-01-01_00-00-00.json.gz" });
    await service.write({ destination: dir, fileName: "mla-catalog-2026-02-01_00-00-00.json.gz" });

    const list = await service.list(dir);
    expect(list.map((file) => file.name)).toEqual([
      "mla-catalog-2026-02-01_00-00-00.json.gz",
      "mla-catalog-2026-01-01_00-00-00.json.gz"
    ]);
  });

  it("refuses to write without a destination", async () => {
    const service = createCatalogSnapshot({ resolveDatabase: () => fakeDatabase(movies), isGentleUnlocked: () => false });
    const write = await service.write({});
    expect(write.ok).toBe(false);
    expect(write.error).toBeTruthy();
  });
});
